namespace TealHunt.Application.DTOs;

/// <summary>Connection + sync state surfaced to the admin UI.</summary>
public class MispStatusDto
{
    public bool Configured { get; set; }
    public string? BaseUrl { get; set; }
    public bool SyncEnabled { get; set; }
    public bool PublishOnApprove { get; set; }
    public int SyncIntervalMinutes { get; set; } = 60;
    public DateTime? LastSyncUtc { get; set; }
    public string? LastSyncStatus { get; set; }
    public int PublishedAdvisories { get; set; }
}

public class MispTestResultDto
{
    public bool Success { get; set; }
    public string Message { get; set; } = string.Empty;
}

public class MispPublishResultDto
{
    public int EventId { get; set; }
    public string EventUuid { get; set; } = string.Empty;
    public string Url { get; set; } = string.Empty;
    public bool Created { get; set; }
    public int AttributeCount { get; set; }
}

public class MispSyncResultDto
{
    public int EventsSeen { get; set; }
    public int ThreatsAdded { get; set; }
    public int ThreatsSkipped { get; set; }
    public string Message { get; set; } = string.Empty;
}
