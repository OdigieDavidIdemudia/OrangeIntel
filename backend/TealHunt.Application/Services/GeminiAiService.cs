using System;
using System.Collections.Generic;
using System.Linq;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using TealHunt.Application.DTOs;
using TealHunt.Application.Interfaces;

namespace TealHunt.Application.Services;

public class GeminiAiService : IGeminiAiService
{
    private const string DefaultModel = "gemini-2.5-flash";
    private const string ApiBase = "https://generativelanguage.googleapis.com/v1beta/models";

    private static readonly Regex TechniqueId = new(@"^T\d{4}(\.\d{3})?$", RegexOptions.Compiled);

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true
    };

    private readonly HttpClient _httpClient;
    private readonly IConfiguration _configuration;
    private readonly ISystemSettingService _settings;
    private readonly ILogger<GeminiAiService> _logger;

    public GeminiAiService(
        HttpClient httpClient,
        IConfiguration configuration,
        ISystemSettingService settings,
        ILogger<GeminiAiService> logger)
    {
        _httpClient = httpClient;
        _configuration = configuration;
        _settings = settings;
        _logger = logger;
    }

    private async Task<string?> GetApiKeyAsync()
    {
        var fromSettings = await _settings.GetSettingAsync("gemini_api_key");
        if (!string.IsNullOrWhiteSpace(fromSettings)) return fromSettings.Trim();

        var fromConfig = _configuration["Gemini:ApiKey"];
        return string.IsNullOrWhiteSpace(fromConfig) ? null : fromConfig.Trim();
    }

    private async Task<string> GetModelAsync()
    {
        var fromSettings = await _settings.GetSettingAsync("gemini_model");
        if (!string.IsNullOrWhiteSpace(fromSettings)) return fromSettings.Trim();

        var fromConfig = _configuration["Gemini:Model"];
        return string.IsNullOrWhiteSpace(fromConfig) ? DefaultModel : fromConfig.Trim();
    }

    // ── Report formatting (existing behaviour) ─────────────────────────────

    public async Task<string> AnalyzeReportFormatAsync(string reportJson)
    {
        try
        {
            var apiKey = await GetApiKeyAsync();
            if (string.IsNullOrEmpty(apiKey))
            {
                _logger.LogWarning("Gemini API key is not configured.");
                return reportJson;
            }

            var prompt = "You are a cyber threat intelligence report formatting assistant. " +
                         "Please review the following JSON report data for correctness and professional formatting. " +
                         "Correct any obvious formatting errors, typos, or tone issues. " +
                         "Return ONLY the corrected JSON without any markdown formatting or extra text.\n\n" +
                         reportJson;

            var text = await SendAsync(apiKey, await GetModelAsync(), prompt, temperature: 0.2, cancellationToken: default);
            return text ?? reportJson;
        }
        catch (Exception ex)
        {
            _logger.LogError(ex, "Failed to analyze report format with Gemini AI.");
            return reportJson;
        }
    }

    // ── Threat enrichment ──────────────────────────────────────────────────

    public async Task<bool> IsConfiguredAsync(CancellationToken cancellationToken = default)
        => !string.IsNullOrEmpty(await GetApiKeyAsync());

    public async Task<ThreatEnrichmentResult?> ExtractThreatDetailsAsync(
        ThreatEnrichmentRequest request,
        CancellationToken cancellationToken = default)
    {
        try
        {
            var apiKey = await GetApiKeyAsync();
            if (string.IsNullOrEmpty(apiKey))
            {
                _logger.LogDebug("Skipping threat enrichment: no Gemini API key configured.");
                return null;
            }

            var prompt =
                "You are a threat intelligence analyst. Read the item below and return structured JSON.\n" +
                "Rules:\n" +
                "- Only include MITRE ATT&CK technique IDs (e.g. T1566 or T1566.001) you are confident the source supports.\n" +
                "- Only include indicators of compromise that appear verbatim in the text (IPs, domains, URLs, hashes, emails, CVEs).\n" +
                "- Use an empty array when nothing applies. Never invent values.\n" +
                "- summary: 2-3 plain-text sentences, no markdown, no HTML.\n" +
                "- category: one of Browsers, Network Infrastructure, Operating Systems, Identity & Authentication, " +
                "Email & Phishing, Cloud Services, Endpoints, Web Applications, Mobile, Financial Systems, " +
                "Vulnerability/CVE, Malware, Threat Actor Activity, Uncategorized.\n\n" +
                $"Title: {request.Title}\nSource: {request.Source}\nText: {request.Summary}";

            var schema = new
            {
                type = "OBJECT",
                properties = new
                {
                    summary = new { type = "STRING" },
                    attackVector = new { type = "STRING" },
                    malwareFamily = new { type = "STRING" },
                    category = new { type = "STRING" },
                    mitreTechniques = new { type = "ARRAY", items = new { type = "STRING" } },
                    iocs = new { type = "ARRAY", items = new { type = "STRING" } }
                },
                required = new[] { "summary", "mitreTechniques", "iocs" }
            };

            var text = await SendAsync(
                apiKey,
                await GetModelAsync(),
                prompt,
                temperature: 0.1,
                cancellationToken,
                responseSchema: schema);

            if (string.IsNullOrWhiteSpace(text)) return null;

            var result = JsonSerializer.Deserialize<ThreatEnrichmentResult>(SanitizeJson(text), JsonOptions);
            if (result == null) return null;

            result.MitreTechniques = result.MitreTechniques
                .Where(t => !string.IsNullOrWhiteSpace(t))
                .Select(t => t.Trim().ToUpperInvariant())
                .Where(t => TechniqueId.IsMatch(t))
                .Distinct()
                .Take(10)
                .ToList();

            result.Iocs = result.Iocs
                .Where(i => !string.IsNullOrWhiteSpace(i))
                .Select(i => i.Trim())
                .Where(i => i.Length is > 3 and <= 255)
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .Take(25)
                .ToList();

            return result;
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Gemini threat enrichment failed for '{Title}'", request.Title);
            return null;
        }
    }

    // ── HTTP plumbing ──────────────────────────────────────────────────────

    private async Task<string?> SendAsync(
        string apiKey,
        string model,
        string prompt,
        double temperature,
        CancellationToken cancellationToken,
        object? responseSchema = null)
    {
        var generationConfig = new Dictionary<string, object?>
        {
            ["temperature"] = temperature
        };

        if (responseSchema != null)
        {
            generationConfig["responseMimeType"] = "application/json";
            generationConfig["responseSchema"] = responseSchema;
        }

        var requestBody = new
        {
            contents = new[]
            {
                new { parts = new[] { new { text = prompt } } }
            },
            generationConfig
        };

        using var message = new HttpRequestMessage(HttpMethod.Post, $"{ApiBase}/{Uri.EscapeDataString(model)}:generateContent")
        {
            Content = JsonContent.Create(requestBody)
        };
        // Google's current REST guidance uses the header instead of a query parameter.
        message.Headers.TryAddWithoutValidation("x-goog-api-key", apiKey);

        using var response = await _httpClient.SendAsync(message, cancellationToken);
        var body = await response.Content.ReadAsStringAsync(cancellationToken);

        if (!response.IsSuccessStatusCode)
        {
            _logger.LogError("Gemini API error ({Status}): {Body}", (int)response.StatusCode, body);
            return null;
        }

        using var doc = JsonDocument.Parse(body);
        if (doc.RootElement.TryGetProperty("candidates", out var candidates)
            && candidates.GetArrayLength() > 0
            && candidates[0].TryGetProperty("content", out var content)
            && content.TryGetProperty("parts", out var parts)
            && parts.GetArrayLength() > 0
            && parts[0].TryGetProperty("text", out var textNode))
        {
            return textNode.GetString();
        }

        return null;
    }

    private static string SanitizeJson(string text)
    {
        var trimmed = text.Trim();
        if (trimmed.StartsWith("```json", StringComparison.OrdinalIgnoreCase)) trimmed = trimmed[7..];
        else if (trimmed.StartsWith("```")) trimmed = trimmed[3..];
        if (trimmed.EndsWith("```")) trimmed = trimmed[..^3];
        return trimmed.Trim();
    }
}
