# MISP integration

OrangeIntel can share advisory output with, and consume intelligence from, a
MISP instance. MISP stays a separate service — OrangeIntel calls it over HTTP,
so nothing from MISP is vendored into this repository.

## What it does

| Direction | Behaviour |
| --- | --- |
| Publish | An advisory is sent to MISP as an event (`events/add`, then `events/edit` on re-publish). One attribute per IOC, tagged with the advisory TLP, using the configured distribution and threat level. |
| Sync | Published/shared MISP events from the last *N* days are pulled into the threat queue as `MISP Event` items with their indicators. Events already seen (matched on the MISP event UUID) are skipped. |
| Auto-publish | Optionally publish an advisory the moment it is approved. Failures never block the save. |

## Configuration

Everything lives in `system_settings` (category `integration`), editable from
**Settings → Global Integrations → MISP Threat Sharing**:

| Key | Default | Meaning |
| --- | --- | --- |
| `misp_base_url` | — | e.g. `https://misp.example.org` |
| `misp_api_key` | — | MISP auth key (raw value in the `Authorization` header) |
| `misp_verify_tls` | `true` | Set `false` only for self-signed instances |
| `misp_distribution` | `1` | 0 org only, 1 community, 2 connected, 3 all |
| `misp_threat_level` | `3` | 1 high … 4 undefined |
| `misp_publish_on_approve` | `false` | Auto-publish on approval |
| `misp_sync_enabled` | `false` | Enable scheduled pull |
| `misp_sync_interval_minutes` | `60` | Worker interval (clamped 5–1440) |
| `misp_sync_days` | `7` | Look-back window for pull (clamped 1–90) |
| `misp_last_sync_utc` | — | Written by the service |
| `misp_last_sync_status` | — | Written by the service |

Advisories store the resulting event in `MispEventId`, `MispEventUuid` and
`MispPublishedAt`, so repeated publishes update the same event.

## API

All endpoints require authentication.

| Method | Route | Notes |
| --- | --- | --- |
| `GET` | `/api/integrations/misp/status` | Configured flag, last sync, published count |
| `POST` | `/api/integrations/misp/test` | Admin only; verifies URL + key against `/users/view/me` |
| `POST` | `/api/integrations/misp/sync` | Pull shared events into the queue |
| `POST` | `/api/integrations/misp/publish/{advisoryId}` | Publish or update the advisory's MISP event |

## UI

- **Threat Queue** → "Sync from MISP" button (analyst view only).
- **Advisory Builder** → "Publish to MISP" button; persists the advisory first,
  then shares it. Shows the event id once published.
- **Settings → Global Integrations** → connection, distribution, TLS and sync
  controls, plus "Test Connection" and "Sync Now".

## IOC → MISP attribute mapping

| Detected value | MISP type | Category |
| --- | --- | --- |
| IPv4/IPv6 | `ip-dst` | Network activity |
| URL (`http(s)://`) | `url` | Network activity |
| Domain | `domain` | Network activity |
| 32/40/64 hex chars | `md5` / `sha1` / `sha256` | Payload delivery |
| Email address | `email-src` | Payload delivery |
| `CVE-…` | `vulnerability` | External analysis |

Defanged indicators (`hxxp://`, `[.]`, `[@]`) are refanged before publishing.

## Operational notes

- Create a dedicated MISP user + auth key with permission to add events and
  search events.
- If the MISP instance uses a private CA/self-signed certificate, either install
  the CA in the container trust store (preferred) or disable TLS verification.
- The pull is limited to 200 events per run; increase `misp_sync_days` only if
  you need a wider backfill.
- MISP is AGPL: call it over the network (as done here); do not copy its code
  into this application.
