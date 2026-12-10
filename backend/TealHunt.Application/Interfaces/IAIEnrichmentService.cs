using System;
using System.Threading;
using System.Threading.Tasks;
using TealHunt.Application.DTOs;

namespace TealHunt.Application.Interfaces;

/// <summary>
/// Runs LLM enrichment over queued threat items: ATT&amp;CK techniques, a normalized
/// category/attack vector and any IOCs the model could confirm from the text.
/// </summary>
public interface IAIEnrichmentService
{
    Task<bool> EnrichThreatAsync(Guid threatId, CancellationToken cancellationToken = default);

    Task<EnrichmentBatchResult> EnrichPendingAsync(int limit = 5, CancellationToken cancellationToken = default);
}
