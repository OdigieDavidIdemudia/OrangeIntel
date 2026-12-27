# TealHunt / OrangeIntel — PM & QA Audit (UI/UX, mobile, functional)

**Date:** 27 December 2026
**Auditor:** PM/QA pass (live production: `https://app.tealhunt.com.ng`)
**Scope:** Public feed, Login, Dashboard, Threat Queue (Pending + Actioning), Daily Activity Report, Advisory builder, IOC Lookup, Settings, SOC Wallboard, responsive behaviour (390 / 320 / 1440), accessibility basics, role gating and dead controls.
**Method:** Playwright browser at 1440×900 and 390×844 (DOM measurements + screenshots), live API read-only probes, source review of `OrangeIntel/frontend` and `tealhunt/backend`.
**Evidence:** Screenshots in `OrangeIntel/audits/2026-12-27/` (`desktop-*.png`, `mobile-*.png`). No production data was modified during this audit.

> **Overall verdict:** Desktop works and looks clean, but the authenticated app is **effectively unusable on phones** (fixed 260px sidebar + fixed 260px main-content margin, no mobile nav), and the audit found **role-gating and missing-endpoint defects** that are release blockers under the CheckMoto design standard (`design/standard.json`, `mobile-standard.json`).

---

## 1. Severity summary

| Severity | Count | Meaning |
|---|---|---|
| **P0 — release blocker** | 4 | Broken core experience on phones, critical security/QA defects, standards M1/M2 fail |
| **P1 — high** | 6 | Broken/meaningless controls, accessibility floors, performance budget breaches |
| **P2 — medium** | 6 | Product/IA inconsistencies, copy, UX friction |
| **P3 — polish** | 3 | Visual/consistency clean-ups |

---

## 2. P0 — blockers

### P0-01 · Authenticated app is unusable on mobile (layout does not collapse)
**Standard:** M1 (no horizontal scroll at 320/390), M11 (bottom nav 3–5 labelled items), `standard.json` 3_responsive.

**Evidence (390×844 viewport, live):**
- Sidebar renders at **260px fixed**, always visible (`Sidebar.module.css`: `width: 260px; position: fixed; height: 100vh`, no media queries).
- Main content keeps **`margin-left: 260px`** (`MainLayout.module.css`), pushing it off-screen; `.pageContent` has `padding: 2rem; max-width: 1600px` with no collapse.
- Measured horizontal overflow:
  | Route | scrollWidth | Overflow at 390px |
  |---|---|---|
  | `/threats` | 1074px | **+684px** |
  | `/reports` | 1065px | **+675px** |
  | `/settings` | 1141px | **+751px** |
  | `/ioc` | 763px | **+373px** |
- 278 elements off-viewport on `/threats` at 390px; only sidebar text visible; content/CTA pushed to x≈324–1000px.
- No hamburger/drawer or bottom navigation exists anywhere in `MainLayout`/`Sidebar`; `Topbar` is only theme toggle.
- `index.html` viewport is `width=device-width, initial-scale=1.0` — **no `viewport-fit=cover`**, so safe-area insets are not respected; `MainLayout` uses `min-height: 100vh` (not `100dvh`).

**Fix (must):**
1. Under `max-width: 1023px`: hide desktop sidebar; set `.mainContent { margin-left: 0 }`; add a 3–5 item bottom tab bar (icon + label, active state via shape/word, `env(safe-area-inset-bottom)`), plus a drawer for the rest (Reports, IOC Lookup, Settings, Sign out, SOC Wallboard).
2. Remove horizontal overflow at 320px/360px/390px: `overflow-x: hidden` is not a fix — collapse multi-column grids/toolbars to one column, `min-width: 0` on flex/grid children, wrap header `h1`/actions.
3. Replace `100vh` with `100dvh`, add `viewport-fit=cover` + safe-area padding.
4. Acceptance: zero horizontal scroll and every primary action reachable at 320/360/390 in light and dark.

### P0-02 · Touch targets systematically below 44×44px (all screens, desktop too)
**Standard:** M2 / `standard.json` 5_components.button `minHeight: 44px`, S8 touchTargets. Primary actions 48px.

**Measured visible interactive elements under 44px (examples):**
| Screen | Element | Size |
|---|---|---|
| Global sidebar | Sign Out icon button | 32×32 |
| Topbar | Toggle Theme button | 36×36 |
| Threat Queue header | Refresh / Clean DB / Sync from MISP / AI enrich (icon buttons) | 32×32 / 31×32 |
| Threat Queue header | Ingest Live Data | 146×28 (28px tall) |
| Threat Queue | Sort dropdown “Newest First” | 153×34 |
| Reports | Production History search input | 194×**17** |
| Reports | Download DOCX/PDF icon buttons | 32×32 |
| Reports | Mode tabs | ~30px tall |
| IOC Lookup | Single/Bulk mode tabs | 124×30 / 113×30 |
| IOC Lookup | Enrich button | 99×38 |
| Settings | Tab buttons | height 36 |
| Login | Theme toggle 40×40, password eye 26×26, checkbox 16×16, “Forgot?” 44×18, Privacy/Terms links 18px tall |
| Public feed | Theme toggle 27×32, Sign in 118×34, sort/filters 34px tall |

**Fix:** global control minimum `min-height: 44px` (48px for primary CTAs); icon buttons 44×44 hit area (visual can stay 20px via padding/pseudo-element); ensure ≥8px spacing between adjacent targets; enlarge checkbox/label hit area (label wraps checkbox, min-height 44px).

### P0-03 · Public feed mobile layout is broken/awkward (P0 on phone)
**Evidence (390px, anonymous):** page has no horizontal scroll (`scrollWidth 384`) — good — but:
- “Threat Intelligence Feed” heading wraps into **3 lines** because refresh + Analyst sign-in buttons sit beside it; “Analyst **sign in**” wraps onto 2 lines in a narrow button.
- In feed cards, `Indicators` / `N Found` spans overflow the card (6 clipped elements measured); source badge (`BLEEPINGCOMPUTER`) touches/overlaps the right edge and meta row wraps awkwardly (see `mobile-public-feed.png`).
- Duplicate sign-in CTA (header “Sign in”, body “Analyst sign in”), footer Privacy/Terms 18px hit height.
- Tap targets under 44px (theme toggle 27×32, sort 153×34, filter 88×34).

**Fix:** stack header title/actions under 640px; let actions wrap; move secondary “Analyst sign in” out of the heading area (keep one primary CTA); make card meta a wrapping `flex-wrap` row with badges truncating safely (`min-width:0; max-width:100%`); 44px controls.

### P0-04 · Role gating & missing auth on admin controls (security / QA blocker)
This is beyond pure UI/UX but is a QA release blocker; no destructive request was sent during audit.
- **Backend:** `ThreatsController` is class-level `[AllowAnonymous]`.
  - `GET /api/threats` returns **2.69 MB** of pending threat data **without authentication** (HTTP 200, verified read-only).
  - `GET /api/threats/acknowledged` returns **563 KB** including acknowledger names/notes **without authentication** (HTTP 200).
  - Mutating endpoints `POST /api/threats/ingest`, `POST /api/threats/purge-irrelevant`, `POST /api/threats/discard` have **no admin/auth guard** in the controller (code review). `discard` calls `CurrentUserId()` (null for anonymous) and only checks ownership for InReview/PendingClosure, so an unauthenticated request could archive a New/Analyzing item; `purge-irrelevant` deletes data.
- **Frontend:** Threat Queue header shows **Clean DB, Sync from MISP, AI enrich pending threats, Ingest Live Data to every analyst** — no `isAdmin` guard in `ThreatsView.jsx` (verified as `david.odigie`; visible admin controls). “Clean DB” executes immediately on click with **no confirmation dialog** (`handlePurge`).
- `/api/reports` returns 200 empty for anonymous (reports are user-scoped but endpoint isn't `[Authorize]`).

**Fix:**
1. Remove class-level `[AllowAnonymous]`; mark only genuinely public read endpoints (`/api/intelligence/public`, login/refresh/forgot) anonymous. Require `[Authorize]` on `/api/threats*`, `/api/reports*`, `/api/settings*`, `/api/admin*`.
2. Add `IsAdmin()` checks to `ingest`, `ingest/twitter`, `purge-irrelevant`, `discard` (and existing `purge-before` is already protected).
3. UI: hide admin actions behind `isAdmin`; wrap “Clean DB/purge” in a typed/confirm dialog showing counts and scope.

---

## 3. P1 — high

### P1-05 · Reports: two broken/meaningless controls
- **Production History search input does nothing** — `ReportBuilder.jsx` renders `<input placeholder="Filter report archives..." />` with no `value`/`onChange`/filter logic (lines ~280–282). It looks functional but filters nothing.
- **Advisory Report Generator is broken/empty** — `ReportBuilder.jsx` fetches `/api/advisories` (line 30), but there is **no `AdvisoriesController` in the backend**; live console shows `404 /api/advisories` + “Failed to fetch advisories”. The source dropdown therefore has no options and “Live Preview / Generate & Log Report” cannot be used.
- Reports table: Download icon-only 32px buttons; table header text 11px; no sort/empty differentiation.
- Fix: implement a client filter (title/type/classification) or remove the input; add the missing advisories list endpoint or point to the existing advisories/drafts source; ensure the generator displays a real empty/error state with retry if the API fails.

### P1-06 · Login UX defects
- **“Forgot?” is a dead link** — `LoginScreen.jsx` line 137: `<a href="#" ...>Forgot?</a>` with no handler, no route, no password-reset flow. Users cannot recover a password.
- **Slow sign-in feedback:** on live test the button sat at “Authenticating...” for >4s and completed after ~8–12s (HIBP check + cold backend); no timeout/retry guidance. Consider a spinner + timer or skip/make HIBP check non-blocking.
- **iOS zoom risk:** input font-size measured **14px** (<16px) on login and body base is 14px (`index.css` line ~172). iOS Safari zooms the page on focus of inputs <16px.
- Password reveal eye is 26×26, checkbox 16×16; Forgot link 18px tall (P0-02).
- No visible field-level error text; errors are toast-only (`toast.error`), which screen readers may miss unless `aria-live` is present.

### P1-07 · Typography below standard
- Body base font is **14px** (`frontend/src/index.css:172`), below the 16px minimum body floor.
- Labels/controls set to 13px (`--ctrl-font-size: 13px`) and many labels rendered 11px; measured **47 text nodes <12px on Threat Queue**, **20 on Reports**, 9 on Settings, plus sidebar tagline at **8.96px**.
- Sample: `TLP:AMBER` 10–11px, `Moderate Confidence` 11px, `BleepingComputer` 11.52px, table headers 11px, Settings form labels 11px.
- Fix: base 16px, tables/body ≥14–16, labels/floors ≥12px; use `rem`/`clamp()`; verify 200% zoom has no clipping (not verified in this pass).

### P1-08 · Initial load / latency feels “down” on slower links
Measured on live (fast connection, warm-ish): Dashboard main content absent at 5s (only sidebar text) and fully rendered by ~9s; API latencies observed: `/api/metrics/dashboard` 4.2s, `/api/threats/closed` 3.7s, `/api/intelligence/queue` 3.3s, `/api/users/profile` 1.1s, login up to ~8–12s first attempt. Vite production build still warns of a **>500 kB JS chunk**.
- This is likely the cause of users reporting “app down” during cold starts / first login.
- Fix: code-split the globe/3D dashboard and advisory builder; server-side cache for dashboard metrics; return a cached/last-known metrics snapshot; skeleton + `aria-busy`; lazy-load charts; measure LCP (<2.5s target) with throttled 4G.

### P1-09 · Threat Queue admin controls and destructive action safety
- “Clean DB” icon-only button triggers `POST /api/threats/purge-irrelevant` immediately with no confirmation, preview of what will be removed, or undo; tooltip only appears on hover (not discoverable on touch).
- Admin/ingestion actions appear for analysts too (P0-04).
- Fix: admin-only, labelled buttons (or overflow menu with text), confirmation modal showing scope/counts, explicit destructive styling and result summary.

### P1-10 · Accessibility semantics gaps (sampled)
- `/monitor` (SOC Wallboard) has **no `<h1>`** (measured `h1: []`) — violates one-h1/landmarks; wallboard also reloads/updates every second with no pause/reduced-motion handling documented.
- Public/login pages: footer links and “Forgot?” hit height 18px; login inputs 14px.
- Icon-only controls rely mostly on `title`; ensure `aria-label` everywhere (e.g., sidebar sign-out icon, theme toggle, queue header icons — samples show buttons with empty visible text; some have `title`, verify accessible name).
- Most forms lack visible inline error text/`aria-describedby` (login is toast-only).
- Dark-mode contrast not fully audited in this pass (toggle exists; needs a measured pass in both themes, target 4.5:1 text / 3:1 UI).
- Good: new modals use `useDialogFocus` focus trap + Escape; queue has real `<button>`/tab roles; most icons are Lucide (one family); `prefers-reduced-motion` rule exists in `index.css`.

---

## 4. P2 — medium (product / IA / copy / polish)

1. **P2-11 · “Threat Advisories” is a blank builder with legacy client branding.** Sidebar link opens `/advisories/new` labelled “ADVISORIES / NEW • Threat Intelligence Advisory” and shows **“GTBank Threat Advisory Framework v1.0”** — a specific bank name hard-coded in a multi-tenant product; no list of existing advisories/drafts to resume; “Publish to MISP” action offered on a blank form. Product question: should `/advisories` show a list/index with New/Edit/Drafts? Remove hard-coded GTBank framework name or make it a template setting.
2. **P2-12 · Raw email addresses/identifiers shown as display names.** Queue cards, closure/audit metadata and Daily Activity “From:” show e.g. `david.odigie@orangeintel.com` or `admin@tealhunt.local` instead of the person’s full name; analyst dropdown truncates “Myself (admin@tealhunt.loc...”. Replace `assignedToName`/closedBy/acknowledgedBy with `fullName` (fallback to username, last resort email).
3. **P2-13 · Date/format inconsistency.** Native date input renders US `12/27/2026` while the generated DOCX prints `dd/MM/yyyy` (`Date: 17/12/2026`) and cards show `Dec 27, 2026, 05:40 PM`; login/subject placeholder language is mixed. Pick one company locale (en-GB/NG format) and document it.
4. **P2-14 · IOC Lookup iconography violates one-family/no-emoji rule.** `getTypeIcon` and provider badges use emoji (`🌐 🔗 #️⃣ 📎 🛡️ 💻`, “🟢 VirusTotal” etc.) while the rest of the app uses Lucide; the design standard bans emoji as icons. Replace with Lucide icons/coloured status labels; add aria-labels.
5. **P2-15 · Public feed duplicate/competing CTAs & unclear read-only state.** “Sign in” in header + “Analyst sign in” beside title + “Read-only public view” label; users can’t tell what they can do anonymously. Simplify to one primary “Sign in to triage” after cards/pagination; keep “Read-only public view” as a subtle banner.
6. **P2-16 · No offline/PWA fallback.** No service worker/manifest/safe-area handling; offline load shows browser error rather than an in-app “You’re offline — reconnect to load the queue” state (M5/M9). Lower priority than shell fixes but part of the mobile standard if phone-first is a goal.

---

## 5. P3 — polish

- Sidebar tagline “THREAT INTELLIGENCE PLATFORM” at 8.96px is barely legible; bump to ≥10–12px or hide on small screens (with mobile nav).
- Reports form uses native date/time inputs with mixed 12h/24h display; “Shift start 08:00 AM” + label says 24h — standardise.
- Empty states / microcopy: “Report Builder” production history table shows raw `TLP:AMBER` etc., table row numbers tiny 11px; align spacing with 12/16/24px scale and raise table text to ≥12–13px.
- Sidebar active state uses orange right border + tint — good; ensure active state isn’t colour-only (add aria-current=“page”, which NavLink provides).

---

## 6. What works well (keep)

- Desktop layout is calm, consistent orange brand (#C2410C family, dark-mode toggle present); tables/cards have clear hierarchy.
- Skeleton loaders exist for cards, reports, dashboard, IOC; empty states are designed; no broken images on tested pages.
- Queue counts are now accurate and server-side paged; metrics tiles are clickable and filter views correctly; modals have focus trap/Escape handling.
- Public feed loads anonymously and does not overflow the page horizontally at 390px (the layout inside cards needs polish but page-level scroll is fine).
- No JavaScript console errors on Dashboard, Threat Queue, IOC Lookup, Settings, SOC Wallboard; only Reports logs `/api/advisories 404`.

---

## 7. Mobile standard scorecard (CheckMoto `mobile-standard.json`)

| Item | Status | Note |
|---|---|---|
| M1 no horizontal scroll at 320/390 | **FAIL** | Authenticated routes overflow 373–751px at 390px |
| M2 44×44 targets / 48 primary | **FAIL** | Header icons 31–36px, inputs 17–42px, tabs 30px, links 18px |
| M3 safe areas / keyboard | **FAIL** | No `viewport-fit=cover`, `100vh` not `100dvh`; no keyboard tests possible while layout broken |
| M4 body 16px / labels 12px / 200% zoom | **FAIL** | Base 14px, 47 nodes <12px; zoom not verified |
| M5 offline or clear message | **UNVERIFIED/FAIL** | No offline handling/state |
| M6–M8 camera/offline queue | **N/A** | Not in scope of this app |
| M9 LCP ≤2.5s throttled | **UNVERIFIED / at risk** | Dashboard first render 5–9s warm; bundle >500 kB |
| M10 form validation/errors announced | **FAIL** | Login errors toast-only; no field-level errors/aria-live seen |
| M11 bottom nav 3–5 labelled items | **FAIL** | No mobile navigation; fixed 260px sidebar |
| M12 Android back closes sheets | **UNVERIFIED** | No device pass performed |
| M13 install prompt | **N/A** | No PWA manifest |
| M14 rotation/dark state | **UNVERIFIED** | Screens not device-tested |
| M15 TalkBack pass | **NOT RUN** | Needs device/screen-reader pass |

---

## 8. Recommended fix order & definition of done

1. **Day 1 — Mobile shell** (P0-01, P0-02, P0-03): responsive layout + bottom nav + drawer; 44px targets; fix public feed header/cards; `100dvh`/safe areas. DoD: Playwright checks at 320/360/390/1440 show no horizontal scroll, all targets ≥44px, nav usable, light + dark screenshots.
2. **Day 1 — Security/role gating** (P0-04, P1-09): tighten `[AllowAnonymous]`, admin guards, hide admin actions from analysts, confirmation for Clean DB/purge. DoD: anonymous GET/POST checks return 401/403; analyst UI has no admin buttons.
3. **Day 2 — Broken controls** (P1-05, P1-06): Reports filter or remove; add `/api/advisories` (or switch generator to existing advisory store); implement password reset or remove “Forgot?”; field-level login errors; 16px inputs; loading timeout copy.
4. **Day 2–3 — Typography & performance** (P1-07, P1-08): 16px base, ≥12px labels, code-split + cache dashboard metrics, lazy globe, LCP profile.
5. **Day 3 — Accessibility & product polish** (P1-10, P2 items): h1 on monitor, aria-labels, emoji→Lucide, names instead of emails, date format, advisories index, public CTA simplification.

---

## 9. Screenshot evidence

- `desktop-threats.png` — desktop Threat Queue (healthy baseline)
- `desktop-reports.png` — Daily Activity Report builder
- `desktop-dashboard.png` — Global Threat Index
- `mobile-threats.png` — **P0-01**: sidebar occupies left 260px; app content pushed off-screen (skeleton visible at right edge)
- `mobile-dashboard.png` — same overflow on dashboard
- `mobile-reports.png` — same overflow on Reports
- `mobile-public-feed.png` — public feed at 390px: 3-line heading wrapped by CTAs, crowded card badges
- `mobile-login.png` — login at 390px

---

## 10. Remediation status — 27 Dec 2026 (implemented after audit)

**Fixed in OrangeIntel commit series + 	ealhunt 178467f (deployed live):**
- **P0-01 mobile shell:** off-canvas sidebar (<1024px) with overlay/Escape/close, hamburger in topbar, fixed 5-item bottom tab bar (icons + labels + non-colour active indicator), margin-left:0, 100dvh, iewport-fit=cover, responsive page padding. Verified: /threats at 390px and 320px scrollWidth 384/314, no main overflow, 0 small targets, bottom nav 59px, drawer opens/closes and navigates.
- **P0-02 touch targets:** global inputs/selects 44px + 16px mobile font; icon buttons 44×44; queue header/toolbar/card actions 44px; Reports/IOC/Settings/Login controls raised to ≥44px; map controls 44px, origin rows 44px. Verified 0 targets <44px on main content of Threat Queue, Reports, IOC Lookup, Settings, Dashboard, Login at 390px.
- **P0-03 public feed:** header stacks on mobile, duplicate sign-in CTA removed from page header, card metadata wraps (0 clipped elements measured), source badge no longer collides. Verified 390px with screenshot mobile-public-fixed.png.
- **P0-04 auth/role gating:** ThreatsController and ReportsController now [Authorize]; ingest, ingest/twitter, purge-irrelevant require admin; anonymous /api/threats, /api/threats/acknowledged, /api/reports, /api/advisories return **401**; public feed still 200. Threat Queue admin actions hidden for analysts; “Clean DB” now asks for confirmation.
- **P1-05 Reports:** Production History search now filters and shows “No reports match …”; GET /api/advisories implemented (advisories list/detail/draft read) so the Advisory Report Generator loads sources with **0 console errors**; empty-source helper text added.
- **P1-06 Login:** “Forgot?” now shows an actionable inline alert (admin-managed reset), password toggle has aria-label, inputs 16px, legal links 44px, error role=alert.
- **P1-07 Typography:** body base 16px, mobile inputs 16px, control height 44px, headings clamped; several small labels raised in map/dashboard/queue.
- **P1-10 / P2:** off-canvas sidebar removed from focus/tab order while closed; map controls labels; logout/topbar aria-labels; clean-DB confirm.

**Still open (documented, not yet done):**
- Performance: initial dashboard still takes ~6–9s warm on live network; dashboard metrics API ~4s; Vite chunk still >500 kB — needs code-splitting + metrics cache/read model.
- Reports Production History table scrolls horizontally inside its wrapper on 390px (page itself does not scroll); consider card layout for rows on phones.
- P2 items: hard-coded GTBank framework name on advisories builder; raw emails used as display names; date format inconsistency; emoji icons in IOC Lookup; no offline/PWA state.
- Dark-mode measured contrast pass and device/TalkBack pass not performed.