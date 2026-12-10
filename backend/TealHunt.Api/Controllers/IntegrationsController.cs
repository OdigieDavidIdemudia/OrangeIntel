using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using TealHunt.Application.DTOs;
using TealHunt.Application.Interfaces;

namespace TealHunt.Api.Controllers;

[ApiController]
[Route("api/integrations")]
[Authorize]
public class IntegrationsController : ControllerBase
{
    private readonly IMispService _misp;

    public IntegrationsController(IMispService misp)
    {
        _misp = misp;
    }

    [HttpGet("misp/status")]
    public async Task<ActionResult<MispStatusDto>> GetMispStatus(CancellationToken cancellationToken)
        => Ok(await _misp.GetStatusAsync(cancellationToken));

    [HttpPost("misp/test")]
    [Authorize(Roles = "admin,super_admin")]
    public async Task<ActionResult<MispTestResultDto>> TestMisp(CancellationToken cancellationToken)
        => Ok(await _misp.TestConnectionAsync(cancellationToken));

    [HttpPost("misp/sync")]
    public async Task<ActionResult<MispSyncResultDto>> SyncFromMisp(CancellationToken cancellationToken)
    {
        try
        {
            return Ok(await _misp.SyncAsync(cancellationToken));
        }
        catch (InvalidOperationException ex)
        {
            return BadRequest(new { message = ex.Message });
        }
        catch (Exception ex)
        {
            return StatusCode(500, new { message = $"MISP sync failed: {ex.Message}" });
        }
    }

    [HttpPost("misp/publish/{advisoryId:guid}")]
    public async Task<ActionResult<MispPublishResultDto>> PublishToMisp(Guid advisoryId, CancellationToken cancellationToken)
    {
        try
        {
            return Ok(await _misp.PublishAdvisoryAsync(advisoryId, cancellationToken));
        }
        catch (InvalidOperationException ex)
        {
            return BadRequest(new { message = ex.Message });
        }
        catch (Exception ex)
        {
            return StatusCode(500, new { message = $"MISP publish failed: {ex.Message}" });
        }
    }
}
