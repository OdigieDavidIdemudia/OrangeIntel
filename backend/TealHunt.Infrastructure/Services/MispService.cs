using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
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

/// <summary>
/// MISP integration. Advisories are pushed out as MISP events (attributes built
/// from the advisory IOC list) and shared MISP events can be pulled back into
/// the threat queue. All connection details live in system_settings so admins
/// can change them without a redeploy.
/// </summary>
public class MispService : IMispService
{
    public const string SettingBaseUrl = "misp_base_url";
    public const string SettingApiKey = "misp_api_key";
    public const string SettingVerifyTls = "misp_verify_tls";
    public const string SettingDistribution = "misp_distribution";
    public const string SettingThreatLevel = "misp_threat_level";
    public const string SettingSyncEnabled = "misp_sync_enabled";
    public const string SettingSyncInterval = "misp_sync_interval_minutes";
    public const string SettingSyncDays = "misp_sync_days";
    public const string SettingPublishOnApprove = "misp_publish_on_approve";
    public const string SettingLastSyncUtc = "misp_last_sync_utc";
    public const string SettingLastSyncStatus = "misp_last_sync_status";

    private const string MisptSourceName = "MISP";

    private readonly ISystemSettingService _settings;
    private readonly ApplicationDbContext _db;
    private readonly ILogger<MispService> _logger;

    public MispService(ISystemSettingService settings, ApplicationDbContext db, ILogger<MispService> logger)
    {
        _settings = settings;
        _db = db;
        _logger = logger;
    }

    // ── Connection plumbing ────────────────────────────────────────────────

    private async Task<(string BaseUrl, string ApiKey, bool VerifyTls)> GetConnectionAsync()
    {
        var baseUrl = (await _settings.GetSettingAsync(SettingBaseUrl)).Trim().TrimEnd('/');
        var apiKey = (await _settings.GetSettingAsync(SettingApiKey)).Trim();
        var verifyTls = await _settings.GetBoolSettingAsync(SettingVerifyTls, true);
        return (baseUrl, apiKey, verifyTls);
    }

    private static HttpClient CreateClient(string baseUrl, string apiKey, bool verifyTls)
    {
        var handler = new HttpClientHandler();
        if (!verifyTls)
        {
            handler.ServerCertificateCustomValidationCallback =
                HttpClientHandler.DangerousAcceptAnyServerCertificateValidator;
        }

        var client = new HttpClient(handler)
        {
            BaseAddress = new Uri(baseUrl + "/"),
            Timeout = TimeSpan.FromSeconds(45)
        };

        // MISP expects the raw API key in the Authorization header.
        client.DefaultRequestHeaders.TryAddWithoutValidation("Authorization", apiKey);
        client.DefaultRequestHeaders.TryAddWithoutValidation("Accept", "application/json");
        client.DefaultRequestHeaders.TryAddWithoutValidation("User-Agent", "OrangeIntel/1.0");
        return client;
    }

    private static void EnsureConfigured(string baseUrl, string apiKey)
    {
        if (string.IsNullOrWhiteSpace(baseUrl) || string.IsNullOrWhiteSpace(apiKey))
        {
            throw new InvalidOperationException(
                "MISP is not configured. Set the MISP base URL and API key in Settings → Global Integrations.");
        }
    }

    // ── Status / test ──────────────────────────────────────────────────────

    public async Task<MispStatusDto> GetStatusAsync(CancellationToken cancellationToken = default)
    {
        var (baseUrl, apiKey, _) = await GetConnectionAsync();
        var lastSyncRaw = await _settings.GetSettingAsync(SettingLastSyncUtc);

        return new MispStatusDto
        {
            Configured = !string.IsNullOrWhiteSpace(baseUrl) && !string.IsNullOrWhiteSpace(apiKey),
            BaseUrl = string.IsNullOrWhiteSpace(baseUrl) ? null : baseUrl,
            SyncEnabled = await _settings.GetBoolSettingAsync(SettingSyncEnabled, false),
            PublishOnApprove = await _settings.GetBoolSettingAsync(SettingPublishOnApprove, false),
            SyncIntervalMinutes = await _settings.GetIntSettingAsync(SettingSyncInterval, 60),
            LastSyncUtc = DateTime.TryParse(lastSyncRaw, CultureInfo.InvariantCulture,
                DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out var parsed)
                ? parsed
                : null,
            LastSyncStatus = await _settings.GetSettingAsync(SettingLastSyncStatus),
            PublishedAdvisories = await _db.Advisories.CountAsync(a => a.MispEventId != null, cancellationToken)
        };
    }

    public async Task<MispTestResultDto> TestConnectionAsync(CancellationToken cancellationToken = default)
    {
        try
        {
            var (baseUrl, apiKey, verifyTls) = await GetConnectionAsync();
            EnsureConfigured(baseUrl, apiKey);

            using var client = CreateClient(baseUrl, apiKey, verifyTls);
            using var response = await client.GetAsync("users/view/me", cancellationToken);
            var body = await response.Content.ReadAsStringAsync(cancellationToken);

            if (!response.IsSuccessStatusCode)
            {
                return new MispTestResultDto
                {
                    Success = false,
                    Message = $"MISP returned {(int)response.StatusCode}. Check the URL and API key. {Truncate(body, 200)}"
                };
            }

            // A valid response echoes the user; an auth failure usually returns 403 or an error object.
            var node = TryParse(body);
            var email = node?["User"]?["email"]?.ToString() ?? node?["email"]?.ToString();
            return new MispTestResultDto
            {
                Success = true,
                Message = string.IsNullOrEmpty(email)
                    ? "Connected to MISP successfully."
                    : $"Connected to MISP as {email}."
            };
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "MISP connection test failed");
            return new MispTestResultDto { Success = false, Message = ex.Message };
        }
    }

    // ── Publish: advisory → MISP event ─────────────────────────────────────

    public async Task<MispPublishResultDto> PublishAdvisoryAsync(Guid advisoryId, CancellationToken cancellationToken = default)
    {
        var advisory = await _db.Advisories.FirstOrDefaultAsync(a => a.Id == advisoryId, cancellationToken)
            ?? throw new InvalidOperationException("Advisory not found.");

        var (baseUrl, apiKey, verifyTls) = await GetConnectionAsync();
        EnsureConfigured(baseUrl, apiKey);

        var distribution = await _settings.GetIntSettingAsync(SettingDistribution, 1);
        var threatLevel = await _settings.GetIntSettingAsync(SettingThreatLevel, 3);

        var eventNode = BuildEventNode(advisory, distribution, threatLevel);
        var payload = new JsonObject { ["Event"] = eventNode };
        var content = new StringContent(payload.ToJsonString(), Encoding.UTF8, "application/json");

        var wasCreated = advisory.MispEventId == null;
        var endpoint = wasCreated ? "events/add" : $"events/edit/{advisory.MispEventId}";

        using var client = CreateClient(baseUrl, apiKey, verifyTls);
        using var response = await client.PostAsync(endpoint, content, cancellationToken);
        var responseBody = await response.Content.ReadAsStringAsync(cancellationToken);

        if (!response.IsSuccessStatusCode)
        {
            throw new InvalidOperationException(
                $"MISP rejected the advisory ({(int)response.StatusCode}). {Truncate(responseBody, 300)}");
        }

        var parsed = TryParse(responseBody);
        var returnedEvent = parsed?["Event"];
        var eventId = ToInt(returnedEvent?["id"], advisory.MispEventId ?? 0);
        var eventUuid = returnedEvent?["uuid"]?.ToString() ?? advisory.MispEventUuid ?? string.Empty;

        if (eventId <= 0)
        {
            throw new InvalidOperationException(
                $"MISP accepted the request but returned no event id. {Truncate(responseBody, 300)}");
        }

        advisory.MispEventId = eventId;
        advisory.MispEventUuid = eventUuid;
        advisory.MispPublishedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync(cancellationToken);

        _logger.LogInformation("Published advisory {AdvisoryId} to MISP event {EventId} ({Mode})",
            advisory.Id, eventId, wasCreated ? "created" : "updated");

        return new MispPublishResultDto
        {
            EventId = eventId,
            EventUuid = eventUuid,
            Url = $"{baseUrl}/events/view/{eventId}",
            Created = wasCreated,
            AttributeCount = eventNode["Attribute"]?.AsArray().Count ?? 0
        };
    }

    private static JsonObject BuildEventNode(Advisory advisory, int distribution, int threatLevel)
    {
        var attributes = new JsonArray();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (var raw in (advisory.IOCs ?? new List<string>())
                     .Select(Refang)
                     .Where(v => !string.IsNullOrWhiteSpace(v)))
        {
            var value = raw.Trim();
            if (value.Length > 255 || !seen.Add(value)) continue;

            var (type, category) = MapAttributeType(value);
            if (type == null) continue;

            attributes.Add(new JsonObject
            {
                ["type"] = type,
                ["category"] = category,
                ["value"] = value,
                ["to_ids"] = true,
                ["distribution"] = distribution
            });
        }

        var note = new StringBuilder();
        if (!string.IsNullOrWhiteSpace(advisory.ExecutiveSummary))
        {
            note.AppendLine(advisory.ExecutiveSummary.Trim());
            note.AppendLine();
        }
        if (!string.IsNullOrWhiteSpace(advisory.ConfidenceStatement))
        {
            note.AppendLine($"Confidence: {advisory.ConfidenceStatement.Trim()}");
        }

        var extended = advisory.TechnicalDetails ?? string.Empty;
        var combined = string.IsNullOrWhiteSpace(extended) ? note.ToString() : extended.Trim();
        if (combined.Length > 20000) combined = combined[..20000];

        var eventNode = new JsonObject
        {
            ["info"] = Truncate(advisory.Title?.Trim() is { Length: > 0 } t ? t : "OrangeIntel advisory", 255),
            ["distribution"] = distribution.ToString(CultureInfo.InvariantCulture),
            ["threat_level_id"] = threatLevel.ToString(CultureInfo.InvariantCulture),
            ["analysis"] = "2",
            ["date"] = (advisory.MispPublishedAt ?? DateTime.UtcNow).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            ["published"] = true,
            ["comment"] = $"OrangeIntel advisory {advisory.Id}",
            ["extended"] = combined,
            ["Attribute"] = attributes,
            ["Tag"] = new JsonArray { new JsonObject { ["name"] = NormaliseTlp(advisory.Classification) } }
        };

        if (advisory.MispEventId is > 0)
        {
            eventNode["id"] = advisory.MispEventId.Value.ToString(CultureInfo.InvariantCulture);
        }
        if (!string.IsNullOrWhiteSpace(advisory.MispEventUuid))
        {
            eventNode["uuid"] = advisory.MispEventUuid;
        }

        return eventNode;
    }

    // ── Sync: MISP events → threat queue ───────────────────────────────────

    public async Task<MispSyncResultDto> SyncAsync(CancellationToken cancellationToken = default)
    {
        var (baseUrl, apiKey, verifyTls) = await GetConnectionAsync();
        if (string.IsNullOrWhiteSpace(baseUrl) || string.IsNullOrWhiteSpace(apiKey))
        {
            throw new InvalidOperationException("MISP is not configured. Set the base URL and API key first.");
        }

        var days = Math.Clamp(await _settings.GetIntSettingAsync(SettingSyncDays, 7), 1, 90);
        var requestBody = new JsonObject
        {
            ["returnFormat"] = "json",
            ["published"] = true,
            ["last"] = $"{days}d",
            ["limit"] = 200,
            ["page"] = 1,
            ["to_ids"] = 1
        };

        var result = new MispSyncResultDto();

        try
        {
            using var client = CreateClient(baseUrl, apiKey, verifyTls);
            using var response = await client.PostAsync(
                "events/restSearch",
                new StringContent(requestBody.ToJsonString(), Encoding.UTF8, "application/json"),
                cancellationToken);

            var body = await response.Content.ReadAsStringAsync(cancellationToken);
            if (!response.IsSuccessStatusCode)
            {
                throw new InvalidOperationException(
                    $"MISP search failed ({(int)response.StatusCode}). {Truncate(body, 300)}");
            }

            var root = TryParse(body);
            var events = root?["response"] as JsonArray
                         ?? root?["Event"] as JsonArray
                         ?? root as JsonArray
                         ?? new JsonArray();

            var eventNodes = events
                .Select(e => e?["Event"] ?? e)
                .OfType<JsonNode>()
                .Where(e => e is JsonObject)
                .ToList();

            result.EventsSeen = eventNodes.Count;

            var source = await GetOrCreateMispSourceAsync(cancellationToken);

            var uuids = eventNodes
                .Select(e => e?["uuid"]?.ToString())
                .Where(u => !string.IsNullOrWhiteSpace(u))
                .Select(u => $"MISP-{u}")
                .ToList();

            var existingKeys = uuids.Count == 0
                ? new HashSet<string>()
                : (await _db.ThreatItems
                        .Where(t => uuids.Contains(t.HashDedup))
                        .Select(t => t.HashDedup)
                        .ToListAsync(cancellationToken))
                    .ToHashSet(StringComparer.OrdinalIgnoreCase);

            foreach (var ev in eventNodes)
            {
                var uuid = ev["uuid"]?.ToString();
                var dedupKey = string.IsNullOrWhiteSpace(uuid) ? null : $"MISP-{uuid}";

                if (dedupKey != null && existingKeys.Contains(dedupKey))
                {
                    result.ThreatsSkipped++;
                    continue;
                }

                try
                {
                    var threat = MapEventToThreat(ev, source.Id, baseUrl, dedupKey);
                    if (threat == null)
                    {
                        result.ThreatsSkipped++;
                        continue;
                    }

                    _db.ThreatItems.Add(threat);
                    if (dedupKey != null) existingKeys.Add(dedupKey);
                    result.ThreatsAdded++;
                }
                catch (Exception mapEx)
                {
                    // One malformed event should not abort the whole sync.
                    _logger.LogWarning(mapEx, "Skipping MISP event {Uuid} that could not be mapped", uuid);
                    result.ThreatsSkipped++;
                }
            }

            await _db.SaveChangesAsync(cancellationToken);

            result.Message = $"Pulled {result.EventsSeen} MISP events: {result.ThreatsAdded} new, {result.ThreatsSkipped} already known.";
            await RecordSyncAsync(result.Message);
            return result;
        }
        catch (Exception ex)
        {
            await RecordSyncAsync($"Sync failed: {ex.Message}");
            _logger.LogError(ex, "MISP sync failed");
            throw;
        }
    }

    private async Task RecordSyncAsync(string status)
    {
        await _settings.SetSettingAsync(SettingLastSyncUtc, DateTime.UtcNow.ToString("o", CultureInfo.InvariantCulture));
        await _settings.SetSettingAsync(SettingLastSyncStatus, Truncate(status, 500));
    }

    private async Task<ThreatSource> GetOrCreateMispSourceAsync(CancellationToken cancellationToken)
    {
        var source = await _db.ThreatSources.FirstOrDefaultAsync(s => s.Name == MisptSourceName, cancellationToken);
        if (source == null)
        {
            source = new ThreatSource
            {
                Name = MisptSourceName,
                Type = "Threat Sharing",
                PollIntervalMinutes = 60,
                Enabled = true
            };
            _db.ThreatSources.Add(source);
        }

        source.LastFetchedAt = DateTime.UtcNow;
        return source;
    }

    private static ThreatItem? MapEventToThreat(JsonNode ev, Guid sourceId, string baseUrl, string? dedupKey)
    {
        var info = StrippedText(ev["info"]?.ToString());
        if (string.IsNullOrWhiteSpace(info) && string.IsNullOrWhiteSpace(dedupKey)) return null;

        var eventId = ToInt(ev["id"], 0);
        var eventUuid = ev["uuid"]?.ToString() ?? string.Empty;
        var org = ev["Orgc"]?["name"]?.ToString();
        var tags = (ev["Tag"] as JsonArray)
            ?.Select(t => t?["name"]?.ToString())
            .Where(t => !string.IsNullOrWhiteSpace(t))
            .Select(t => t!)
            .ToList() ?? new List<string>();

        var summary = StrippedText(ev["extended"]?.ToString());
        if (string.IsNullOrWhiteSpace(summary)) summary = StrippedText(ev["comment"]?.ToString());

        var indicators = new List<Indicator>();
        foreach (var attribute in (ev["Attribute"] as JsonArray) ?? new JsonArray())
        {
            var value = attribute?["value"]?.ToString()?.Trim();
            if (string.IsNullOrWhiteSpace(value) || value.Length > 255) continue;
            if (value.Equals("0", StringComparison.Ordinal)) continue;

            var comp = attribute?["composite"] != null
                ? attribute["composite"]?["value"]?.ToString()
                : null;
            var storedValue = string.IsNullOrWhiteSpace(comp) ? value : comp!;

            indicators.Add(new Indicator
            {
                IndicatorType = MapIndicatorLabel(attribute?["type"]?.ToString()),
                IndicatorValue = storedValue,
                Confidence = 60,
                CreatedAt = DateTime.UtcNow
            });
        }

        if (string.IsNullOrWhiteSpace(summary))
        {
            summary = indicators.Count == 0
                ? info
                : $"MISP event shared by {org ?? "the MISP community"} with {indicators.Count} indicator(s).";
        }

        var timestamp = ev["timestamp"]?.ToString();
        var firstSeen = long.TryParse(timestamp, out var unix) && unix > 0
            ? DateTimeOffset.FromUnixTimeSeconds(unix).UtcDateTime
            : (DateTime?)null;

        var metadata = new JsonObject
        {
            ["Link"] = eventId > 0 ? $"{baseUrl}/events/view/{eventId}" : baseUrl,
            ["tags"] = new JsonArray(tags.Select(t => (JsonNode)JsonValue.Create(t)!).ToArray()),
            ["misp_uuid"] = eventUuid,
            ["author_name"] = org
        };

        return new ThreatItem
        {
            SourceId = sourceId,
            Title = Truncate(string.IsNullOrWhiteSpace(info) ? "MISP event" : info, 250),
            OriginalTitle = info,
            ThreatType = "MISP Event",
            AttackVector = string.Join(", ", tags.Take(5)),
            Summary = Truncate(summary, 2000),
            OriginalSummary = summary,
            Confidence = ConfidenceFromThreatLevel(ev["threat_level_id"]?.ToString()),
            Category = CategoryFromTags(tags),
            FirstSeen = firstSeen,
            HashDedup = dedupKey ?? $"MISP-{Guid.NewGuid()}",
            IngestedAt = DateTime.UtcNow,
            Status = ThreatStatus.New,
            MetadataJson = metadata.ToJsonString(),
            Indicators = indicators
        };
    }

    // ── Helpers ────────────────────────────────────────────────────────────

    private static JsonNode? TryParse(string json)
    {
        try { return string.IsNullOrWhiteSpace(json) ? null : JsonNode.Parse(json); }
        catch { return null; }
    }

    private static int ToInt(JsonNode? node, int fallback)
    {
        var raw = node?.ToString();
        return int.TryParse(raw, NumberStyles.Integer, CultureInfo.InvariantCulture, out var value) ? value : fallback;
    }

    private static string Truncate(string value, int max)
    {
        if (string.IsNullOrEmpty(value)) return string.Empty;
        return value.Length <= max ? value : value[..max];
    }

    private static readonly Regex HtmlTags = new("<[^>]+>", RegexOptions.Compiled);
    private static string StrippedText(string? value)
        => string.IsNullOrWhiteSpace(value) ? string.Empty : HtmlTags.Replace(value, " ").Trim();

    private static string NormaliseTlp(string? classification)
    {
        var value = (classification ?? string.Empty).ToLowerInvariant();
        if (value.Contains("clear") || value.Contains("white")) return "tlp:clear";
        if (value.Contains("green")) return "tlp:green";
        if (value.Contains("amber")) return "tlp:amber";
        if (value.Contains("red")) return "tlp:red";
        return "tlp:amber";
    }

    private static int ConfidenceFromThreatLevel(string? level) => level switch
    {
        "1" => 90,
        "2" => 75,
        "3" => 55,
        "4" => 35,
        _ => 50
    };

    private static string CategoryFromTags(IEnumerable<string> tags)
    {
        var joined = string.Join(' ', tags).ToLowerInvariant();
        if (joined.Contains("ransomware") || joined.Contains("malware") || joined.Contains("trojan")
            || joined.Contains("rat-") || joined.Contains("stealer")) return "Malware";
        if (joined.Contains("apt") || joined.Contains("threat-actor") || joined.Contains("actor")) return "Threat Actor Activity";
        if (joined.Contains("cve") || joined.Contains("vulnerab") || joined.Contains("exploit")) return "Vulnerability/CVE";
        if (joined.Contains("phish")) return "Email & Phishing";
        if (joined.Contains("bank") || joined.Contains("fraud") || joined.Contains("financ")) return "Financial Systems";
        if (joined.Contains("scam") || joined.Contains("fraud")) return "Financial Systems";
        return "Uncategorized";
    }

    private static string MapIndicatorLabel(string? mispType) => mispType switch
    {
        "ip-dst" or "ip-src" => "IP",
        "domain" or "hostname" => "Domain",
        "url" or "uri" or "link" => "URL",
        "md5" or "sha1" or "sha256" or "sha512" or "filename|md5" or "filename|sha256" => "Hash",
        "email-src" or "email-dst" => "Email",
        "vulnerability" => "CVE",
        _ => "Other"
    };

    private static (string? Type, string Category) MapAttributeType(string value)
    {
        if (value.StartsWith("CVE-", StringComparison.OrdinalIgnoreCase))
            return ("vulnerability", "External analysis");

        if (IPAddress.TryParse(value, out _))
            return ("ip-dst", "Network activity");

        if (value.StartsWith("http://", StringComparison.OrdinalIgnoreCase)
            || value.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
            return ("url", "Network activity");

        if (value.Contains('@') && !value.Contains(' '))
            return ("email-src", "Payload delivery");

        if (Regex.IsMatch(value, "^[a-fA-F0-9]{32}$")) return ("md5", "Payload delivery");
        if (Regex.IsMatch(value, "^[a-fA-F0-9]{40}$")) return ("sha1", "Payload delivery");
        if (Regex.IsMatch(value, "^[a-fA-F0-9]{64}$")) return ("sha256", "Payload delivery");

        if (!value.Contains(' ') && Regex.IsMatch(value, @"^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$",
                RegexOptions.IgnoreCase))
            return ("domain", "Network activity");

        return (null, "Other");
    }

    private static string Refang(string value)
    {
        if (string.IsNullOrWhiteSpace(value)) return value;
        return value
            .Replace("[.]", ".", StringComparison.Ordinal)
            .Replace("(.)", ".", StringComparison.Ordinal)
            .Replace("[dot]", ".", StringComparison.OrdinalIgnoreCase)
            .Replace("[:]", ":", StringComparison.Ordinal)
            .Replace("hxxps", "https", StringComparison.OrdinalIgnoreCase)
            .Replace("hxxp", "http", StringComparison.OrdinalIgnoreCase)
            .Replace("[@]", "@", StringComparison.Ordinal)
            .Replace("[at]", "@", StringComparison.OrdinalIgnoreCase)
            .Trim();
    }
}
