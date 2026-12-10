using System;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using TealHunt.Application.Interfaces;

namespace TealHunt.Infrastructure.Services;

/// <summary>
/// Periodically pulls shared MISP events into the threat queue when the admin
/// has enabled MISP sync in Settings → Global Integrations.
/// </summary>
public class MispSyncWorker : BackgroundService
{
    private static readonly TimeSpan CheckInterval = TimeSpan.FromMinutes(5);

    private readonly IServiceProvider _serviceProvider;
    private readonly ILogger<MispSyncWorker> _logger;
    private DateTime _lastAttemptUtc = DateTime.MinValue;

    public MispSyncWorker(IServiceProvider serviceProvider, ILogger<MispSyncWorker> logger)
    {
        _serviceProvider = serviceProvider;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        // Give the app time to finish startup migrations before touching MISP.
        try { await Task.Delay(TimeSpan.FromMinutes(2), stoppingToken); }
        catch (OperationCanceledException) { return; }

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                using var scope = _serviceProvider.CreateScope();
                var settings = scope.ServiceProvider.GetRequiredService<ISystemSettingService>();

                var enabled = await settings.GetBoolSettingAsync(MispService.SettingSyncEnabled, false);
                if (!enabled || string.IsNullOrWhiteSpace(await settings.GetSettingAsync(MispService.SettingBaseUrl)))
                {
                    await Task.Delay(CheckInterval, stoppingToken);
                    continue;
                }

                var intervalMinutes = Math.Clamp(
                    await settings.GetIntSettingAsync(MispService.SettingSyncInterval, 60), 5, 1440);

                if (DateTime.UtcNow - _lastAttemptUtc < TimeSpan.FromMinutes(intervalMinutes))
                {
                    await Task.Delay(CheckInterval, stoppingToken);
                    continue;
                }

                _lastAttemptUtc = DateTime.UtcNow;
                var misp = scope.ServiceProvider.GetRequiredService<IMispService>();
                var result = await misp.SyncAsync(stoppingToken);
                _logger.LogInformation("Scheduled MISP sync finished: {Message}", result.Message);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Scheduled MISP sync attempt failed");
            }

            try { await Task.Delay(CheckInterval, stoppingToken); }
            catch (OperationCanceledException) { break; }
        }
    }
}
