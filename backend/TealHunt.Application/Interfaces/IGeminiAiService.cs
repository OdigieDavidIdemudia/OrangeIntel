using System.Threading;
using System.Threading.Tasks;
using TealHunt.Application.DTOs;

namespace TealHunt.Application.Interfaces;

public interface IGeminiAiService
{
    Task<string> AnalyzeReportFormatAsync(string reportJson);

    /// <summary>True when an API key is available from settings or configuration.</summary>
    Task<bool> IsConfiguredAsync(CancellationToken cancellationToken = default);

    /// <summary>
    /// Extracts ATT&amp;CK techniques, IOCs and a normalized summary from a threat
    /// item. Returns null when the model is unavailable or the response cannot
    /// be parsed, so callers can retry later.
    /// </summary>
    Task<ThreatEnrichmentResult?> ExtractThreatDetailsAsync(
        ThreatEnrichmentRequest request,
        CancellationToken cancellationToken = default);
}
