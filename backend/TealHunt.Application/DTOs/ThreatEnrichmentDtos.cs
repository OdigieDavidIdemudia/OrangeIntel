namespace TealHunt.Application.DTOs;

/// <summary>Input handed to the LLM for one threat item.</summary>
public class ThreatEnrichmentRequest
{
    public string Title { get; set; } = string.Empty;
    public string Summary { get; set; } = string.Empty;
    public string Source { get; set; } = string.Empty;
}

/// <summary>Structured result the LLM must return (see responseSchema in GeminiAiService).</summary>
public class ThreatEnrichmentResult
{
    public string? Summary { get; set; }
    public string? AttackVector { get; set; }
    public string? MalwareFamily { get; set; }
    public string? Category { get; set; }
    public List<string> MitreTechniques { get; set; } = new();
    public List<string> Iocs { get; set; } = new();
}

public class EnrichmentBatchResult
{
    public int Processed { get; set; }
    public int Succeeded { get; set; }
    public int Failed { get; set; }
    public int Remaining { get; set; }
    public string Message { get; set; } = string.Empty;
}
