# AI enrichment (Gemini)

The enrichment pass reads each queued threat item and asks Gemini for structured
output: MITRE ATT&CK techniques, IOCs present in the text, a normalized category,
attack vector and malware family. It runs in small background batches so it
never blocks ingestion, and analysts can trigger it on demand.

## Where it shows up

- **Threat Queue** — technique IDs render as chips linking to attack.mitre.org.
- **Advisory Builder** — promoting an enriched threat writes an ATT&CK section
  (and reference links) into the advisory's technical details, and the extracted
  indicators flow into the advisory IOC list.
- **MISP** — published advisories therefore carry the techniques as tags/context
  via the advisory body.

## Configuration

Settings → Global Integrations → **AI Enrichment (Gemini)**:

| Key | Default | Meaning |
| --- | --- | --- |
| `gemini_api_key` | — | Overrides `Gemini:ApiKey` from appsettings/env |
| `gemini_model` | `gemini-2.5-flash` | Any model supporting `generateContent` |
| `ai_enrichment_enabled` | `true` | Background worker switch |

The key can also come from `Gemini:ApiKey` (environment `Gemini__ApiKey`), which
is what the report formatter already used. The settings value takes precedence.

## Behaviour

- Worker runs every 10 minutes, 3 items per pass, newest pending first.
- Only items with `EnrichedAt = null` are processed; failed calls leave the marker
  empty so they are retried later (and stop entirely if no key is configured).
- Existing analyst data is never overwritten: `AttackVector` and `Category` are
  only filled when empty/`Uncategorized`; the original summary is preserved.
- IOCs are de-duplicated against indicators already on the item.
- Model output is validated: technique IDs must match `T\d{4}(\.\d{3})?`, IOCs are
  trimmed/deduped and capped at 25.

## API

| Method | Route | Notes |
| --- | --- | --- |
| `POST` | `/api/threats/{id}/enrich` | Enrich one item |
| `POST` | `/api/threats/enrich-pending?limit=5` | Batch enrich (max 25) |

Both require authentication.

## Cost / rate control

One short request per item at `temperature: 0.1` with a fixed JSON schema. The
worker caps throughput at ~18 items/hour by default; lower the batch or disable
the worker if you run on a tight free tier.

## Implementation

- `Application/Services/GeminiAiService.cs` — REST call (`v1beta/models/{model}:generateContent`),
  `x-goog-api-key` header, `responseMimeType: application/json` + `responseSchema`.
- `Infrastructure/Services/AIEnrichmentService.cs` — backlog selection, validation, persistence.
- `Infrastructure/Services/AIEnrichmentWorker.cs` — scheduled drain.
