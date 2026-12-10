using System;
using System.Threading;
using System.Threading.Tasks;
using TealHunt.Application.DTOs;

namespace TealHunt.Application.Interfaces;

/// <summary>
/// Bridges OrangeIntel with a MISP instance: pushes approved advisories out as
/// MISP events and pulls shared events back into the threat queue.
/// </summary>
public interface IMispService
{
    Task<MispStatusDto> GetStatusAsync(CancellationToken cancellationToken = default);

    Task<MispTestResultDto> TestConnectionAsync(CancellationToken cancellationToken = default);

    Task<MispPublishResultDto> PublishAdvisoryAsync(Guid advisoryId, CancellationToken cancellationToken = default);

    Task<MispSyncResultDto> SyncAsync(CancellationToken cancellationToken = default);
}
