using System;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using TealHunt.Application.Interfaces;

namespace TealHunt.Infrastructure.Services;

/// <summary>
/// Slowly drains the enrichment backlog so the LLM never blocks ingestion.
/// Gated by the ai_enrichment_enabled system setting.
/// </summary>
public class AIEnrichmentWorker : BackgroundService
{
    private static readonly TimeSpan Interval = TimeSpan.FromMinutes(10);
    private const int BatchSize = 3;

    private readonly IServiceProvider _serviceProvider;
    private readonly ILogger<AIEnrichmentWorker> _logger;

    public AIEnrichmentWorker(IServiceProvider serviceProvider, ILogger<AIEnrichmentWorker> logger)
    {
        _serviceProvider = serviceProvider;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try { await Task.Delay(TimeSpan.FromMinutes(3), stoppingToken); }
        catch (OperationCanceledException) { return; }

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                using var scope = _serviceProvider.CreateScope();
                var settings = scope.ServiceProvider.GetRequiredService<ISystemSettingService>();

                if (await settings.GetBoolSettingAsync(AIEnrichmentService.SettingEnabled, true))
                {
                    var enrichment = scope.ServiceProvider.GetRequiredService<IAIEnrichmentService>();
                    var result = await enrichment.EnrichPendingAsync(BatchSize, stoppingToken);
                    if (result.Processed > 0)
                    {
                        _logger.LogInformation("AI enrichment: {Message}", result.Message);
                    }
                }
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Scheduled AI enrichment failed");
            }

            try { await Task.Delay(Interval, stoppingToken); }
            catch (OperationCanceledException) { break; }
        }
    }
}
