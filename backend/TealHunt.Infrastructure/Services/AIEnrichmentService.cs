using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using TealHunt.Application.DTOs;
using TealHunt.Application.Interfaces;
using TealHunt.Domain.Entities;
using TealHunt.Domain.Enums;
using TealHunt.Infrastructure.Data;

namespace TealHunt.Infrastructure.Services;

public class AIEnrichmentService : IAIEnrichmentService
{
    public const string SettingEnabled = "ai_enrichment_enabled";

    private static readonly string[] KnownCategories =
    {
        "Browsers", "Network Infrastructure", "Operating Systems", "Identity & Authentication",
        "Email & Phishing", "Cloud Services", "Endpoints", "Web Applications", "Mobile",
        "Financial Systems", "Vulnerability/CVE", "Malware", "Threat Actor Activity"
    };

    private readonly ApplicationDbContext _db;
    private readonly IGeminiAiService _gemini;
    private readonly ISystemSettingService _settings;
    private readonly ILogger<AIEnrichmentService> _logger;

    public AIEnrichmentService(
        ApplicationDbContext db,
        IGeminiAiService gemini,
        ISystemSettingService settings,
        ILogger<AIEnrichmentService> logger)
    {
        _db = db;
        _gemini = gemini;
        _settings = settings;
        _logger = logger;
    }

    public async Task<bool> EnrichThreatAsync(Guid threatId, CancellationToken cancellationToken = default)
    {
        if (!await _gemini.IsConfiguredAsync(cancellationToken)) return false;

        var threat = await _db.ThreatItems
            .Include(t => t.Source)
            .Include(t => t.Indicators)
            .FirstOrDefaultAsync(t => t.Id == threatId, cancellationToken);

        if (threat == null) return false;

        var result = await _gemini.ExtractThreatDetailsAsync(new ThreatEnrichmentRequest
        {
            Title = threat.Title,
            Summary = threat.Summary,
            Source = threat.Source?.Name ?? "unknown"
        }, cancellationToken);

        if (result == null) return false;

        ApplyEnrichment(threat, result);
        await _db.SaveChangesAsync(cancellationToken);
        return true;
    }

    public async Task<EnrichmentBatchResult> EnrichPendingAsync(int limit = 5, CancellationToken cancellationToken = default)
    {
        var result = new EnrichmentBatchResult();

        if (!await _settings.GetBoolSettingAsync(SettingEnabled, true))
        {
            result.Message = "AI enrichment is disabled in Settings → Global Integrations.";
            return result;
        }

        if (!await _gemini.IsConfiguredAsync(cancellationToken))
        {
            result.Message = "No Gemini API key configured. Add one in Settings → Global Integrations.";
            return result;
        }

        var pending = await _db.ThreatItems
            .Where(t => t.EnrichedAt == null && t.Status != ThreatStatus.Archived)
            .OrderByDescending(t => t.IngestedAt)
            .Take(Math.Clamp(limit, 1, 25))
            .Select(t => t.Id)
            .ToListAsync(cancellationToken);

        foreach (var id in pending)
        {
            result.Processed++;
            if (await EnrichThreatAsync(id, cancellationToken)) result.Succeeded++;
            else result.Failed++;
        }

        result.Remaining = await _db.ThreatItems
            .CountAsync(t => t.EnrichedAt == null && t.Status != ThreatStatus.Archived, cancellationToken);

        result.Message = result.Processed == 0
            ? "Nothing left to enrich."
            : $"Enriched {result.Succeeded}/{result.Processed} items. {result.Remaining} remaining.";

        return result;
    }

    private void ApplyEnrichment(ThreatItem threat, ThreatEnrichmentResult result)
    {
        if (result.MitreTechniques.Count > 0)
        {
            threat.MitreTechniques = string.Join(",", result.MitreTechniques);
        }

        if (string.IsNullOrWhiteSpace(threat.AttackVector) && !string.IsNullOrWhiteSpace(result.AttackVector))
        {
            threat.AttackVector = result.AttackVector.Trim();
        }

        if ((string.IsNullOrWhiteSpace(threat.Category) || threat.Category == "Uncategorized")
            && !string.IsNullOrWhiteSpace(result.Category)
            && KnownCategories.Contains(result.Category.Trim(), StringComparer.OrdinalIgnoreCase))
        {
            threat.Category = KnownCategories.First(c => c.Equals(result.Category.Trim(), StringComparison.OrdinalIgnoreCase));
        }

        if (string.IsNullOrWhiteSpace(threat.Summary) && !string.IsNullOrWhiteSpace(result.Summary))
        {
            threat.Summary = result.Summary.Trim();
        }

        AddIndicators(threat, result.Iocs);
        MergeMetadata(threat, result);
        threat.EnrichedAt = DateTime.UtcNow;
    }

    private static void AddIndicators(ThreatItem threat, IEnumerable<string> iocs)
    {
        var existing = threat.Indicators
            .Select(i => i.IndicatorValue)
            .ToHashSet(StringComparer.OrdinalIgnoreCase);

        foreach (var ioc in iocs)
        {
            var value = ioc.Trim();
            if (value.Length < 4 || !existing.Add(value)) continue;

            threat.Indicators.Add(new Indicator
            {
                IndicatorType = DetermineIndicatorType(value),
                IndicatorValue = value,
                Confidence = 55,
                CreatedAt = DateTime.UtcNow
            });
        }
    }

    private static void MergeMetadata(ThreatItem threat, ThreatEnrichmentResult result)
    {
        JsonObject metadata;
        try
        {
            metadata = JsonNode.Parse(string.IsNullOrWhiteSpace(threat.MetadataJson) ? "{}" : threat.MetadataJson)
                           as JsonObject ?? new JsonObject();
        }
        catch
        {
            metadata = new JsonObject();
        }

        if (!string.IsNullOrWhiteSpace(result.MalwareFamily))
        {
            metadata["malware_family"] = result.MalwareFamily.Trim();
        }

        if (result.MitreTechniques.Count > 0)
        {
            metadata["mitre_techniques"] = new JsonArray(
                result.MitreTechniques.Select(t => (JsonNode)JsonValue.Create(t)!).ToArray());
        }

        metadata["ai_enriched_at"] = DateTime.UtcNow.ToString("o");
        threat.MetadataJson = metadata.ToJsonString();
    }

    private static string DetermineIndicatorType(string value)
    {
        if (value.StartsWith("CVE-", StringComparison.OrdinalIgnoreCase)) return "CVE";
        if (IPAddress.TryParse(value, out _)) return "IP";
        if (Regex.IsMatch(value, "^[a-fA-F0-9]{32}$")) return "Hash";
        if (Regex.IsMatch(value, "^[a-fA-F0-9]{40}$")) return "Hash";
        if (Regex.IsMatch(value, "^[a-fA-F0-9]{64}$")) return "Hash";
        if (value.Contains('@') && !value.Contains(' ')) return "Email";
        if (value.StartsWith("http://", StringComparison.OrdinalIgnoreCase)
            || value.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) return "URL";
        return "Domain";
    }
}
