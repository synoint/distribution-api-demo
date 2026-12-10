# Distribution API — Client Demo

A demo-purpose client application for the **Syno Distribution API** (`https://distribution-api.synoint.com`). It shows, from a consumer's perspective, how to correctly use every client-facing endpoint: creating projects (samples) and surveys (subsets), targeting & quotas, providers, feasibility & costs, the survey lifecycle, and response reconciliation.

The codebase is the documentation: the backend wraps each endpoint in a small, heavily-commented module, and the frontend shows on every screen exactly which API call it makes.

```
┌──────────────┐   /api/* (JSON)   ┌──────────────────┐  Access-token   ┌────────────────────────┐
│ Vue 3 client │ ────────────────► │ Node.js backend  │ ──────────────► │ Distribution API (prod)│
│  (browser)   │                   │ (reference       │                 │ distribution-api.      │
│              │                   │  API consumer)   │                 │ synoint.com            │
└──────────────┘                   └──────────────────┘                 └────────────────────────┘
```

The API key lives only on the backend (`server/.env`) — never in the browser.

> ⚠️ **This demo talks to the production Distribution API.** Launching a survey (status → Live) starts real, billable fieldwork. The UI warns before any status change; during development never set a survey Live.

## The API flow in 60 seconds

1. **Look up ids** — countries, languages, regions, profiling answers and providers come from `GET /reference/*`.
2. **Create a project** (`POST /samples`) — the top-level container; its `limit` hard-caps completes across all its surveys (your cost control).
3. **Create a survey** (`POST /samples/{id}/subsets`) — metadata (LOI, IR, field period), targeting, quotas (send `globalQuotaGroups: []` for automatic ones), provider split, and your survey URLs containing the literal `[ID]` placeholder.
   *Optional — panels:* for a Syno provider, `GET /subsets/{id}/providers/{allocationId}/available-panels` lists the panels the survey may use with their CPI; save the chosen ones with `PATCH /subsets/{id}/providers/{allocationId}` `{panelIds}` (Draft only).
4. **Check feasibility** (`GET /subsets/{id}/feasibility`) — achievable completes + estimated CPI/cost, before spending anything.
5. **Launch** — `PATCH …/status` with `{status: 3}` (Live), or **soft launch** (`PATCH …/soft-launch` `{softLimit}`) to collect only part of the limit first, then `PATCH …/launch-fully`. Panelists start arriving at your URL with `[ID]` replaced by a per-response **GUID** — store it.
6. **Field** — your survey must redirect every finished respondent back to Syno (complete / screen-out / quota-full / quality screen-out URLs); poll statistics and responses; adjust limits if needed. `GET /subsets/{id}/events` tells you what happened and why (e.g. paused: soft limit reached).
7. **Reconcile** — correct response statuses by GUID (e.g. reject bad completes), one at a time or up to 500 at once (`PATCH /samples/{id}/responses/statuses`); settable statuses are the `changeable` ones in `GET /reference/response-statuses`.
8. **Close** — `{status: 6}`. Final: invoicing starts, all further changes are rejected.
9. **Close / archive the project** — `PATCH /samples/{id}/close` closes every launched survey and deletes drafts; `PATCH /samples/{id}/archive` archives it; `PATCH /samples/{id}/restore` steps back one state.

The in-app **API Guide** page explains each step in depth.

## Prerequisites

- **[nvm](https://github.com/nvm-sh/nvm)** — used to select the right Node.js version
- **Node.js ≥ 22.12** (the repo pins **Node 24 LTS** via `.nvmrc`)
- **npm ≥ 10** (bundled with Node 24)

## Setup

```bash
nvm install        # reads .nvmrc → installs/activates Node 24
npm install        # installs server + client workspaces

cp server/.env.example server/.env
# edit server/.env and paste your Access-token (issued by Syno International)
```

## Running

```bash
npm run dev        # starts backend (http://localhost:3001) + frontend (Vite, http://localhost:5173)
```

## Testing

```bash
npm test           # server tests (Vitest) — mocked HTTP, never hits production
```

## Project layout

| Path | Purpose |
|---|---|
| `server/` | Node.js (Express 5) backend — the reference Distribution API consumer |
| `server/src/distribution/` | The core: API client (auth, content types, errors) + domain constants |
| `server/src/routes/` | Each client-facing endpoint group, re-exposed 1:1 under `/api` with contract docs |
| `client/` | Vue 3 (Vite) frontend — interactive guide and workflow UI |

## Endpoint catalog

Demo routes mirror the upstream Distribution API 1:1 (same path under `/api`):

| Area | Endpoints |
|---|---|
| Reference data | `GET /reference/countries[/{id}]` · `countries/{id}/languages` · `languages[/{id}]` · `genders[/{id}]` · `statuses[/{id}]` · `response-statuses` · `providers[/{id}]` · `providers/{id}/countries[/{cid}/languages]` · `panels?country=&provider=` · `questions?countryId=` |
| Projects (samples) | `GET\|POST /samples` · `GET /samples/closed[?page=N]` · `GET /samples/archived[?page=N]` · `GET\|PATCH /samples/{id}` · `PATCH /samples/{id}/close` · `PATCH /samples/{id}/archive` · `PATCH /samples/{id}/restore` · `GET /samples/{id}/statistics` |
| Surveys (subsets) | `GET\|POST /samples/{id}/subsets` · `GET\|PATCH /samples/{id}/subsets/{sid}` · `PATCH …/{sid}/status` (3 Live · 4 Paused · 6 Closed) · `PATCH …/{sid}/limit` (per-quota limits; full structure required; each group must sum to the survey limit) · `PATCH …/{sid}/soft-launch` · `PATCH …/{sid}/soft-limit` · `PATCH …/{sid}/launch-fully` · `GET /subsets/{id}/events[?since=&event=]` |
| Providers | `GET\|POST /subsets/{id}/providers` · `GET /subsets/{id}/providers/{allocationId}` · `GET /subsets/{id}/providers/{allocationId}/available-panels` · `PATCH /subsets/{id}/providers/{allocationId}` (Draft only) · `DELETE /subsets/{id}/providers/{allocationId}` (Draft only) |
| Repricing | `GET /subsets/{id}/repricings[?status=pending\|accepted\|declined\|superseded]` · `PATCH /subsets/{id}/repricings/{rid}/accept` · `PATCH /subsets/{id}/repricings/{rid}/decline` |
| Quotas (read) | `GET /subsets/{id}/global-quota-groups[/{gid}]` · `GET /global-quota-groups/{gid}/global-quotas[/{qid}]` · `GET /global-quotas/{qid}/statistics` |
| Responses | `GET /responses/{guid}` · `GET /subsets/{id}/responses` · `PATCH /subsets/{id}/responses/{guid}/status` (2·3·4·5·11) · `PATCH /samples/{id}/responses/statuses` (bulk, ≤ 500 GUIDs) |
| Monitoring | `GET /subsets/{id}/statistics` · `GET /subsets/{id}/feasibility` |
| Demo-only | `GET /api/health` · `GET /api/meta/constants` |

Behaviors worth knowing (verified against the live API): `feasibility` and `responses` may answer **500** for draft surveys that were never launched; the subset-providers collection key is **`subsetProviders`**; `GET /samples/{id}` returns `subsets` as IRI strings (use `GET /samples/{id}/subsets` for objects); the questions collection key is **`profilingQuestions`** (answers carry `label`); `PATCH …/limit` without `globalQuotaGroups` returns 422 "Quota groups are required"; **Closed surveys reject limit/provider/modify changes with 409** (limits also once Stopped) and response status changes with 422. **`PATCH /samples/{id}` returns 409** when the sample itself is not active (closed or archived) — and so do creating a survey in it and changing its surveys' status or limits. **Project lifecycle**: `close` (Active → Closed; closes launched surveys, **deletes Draft surveys**), `archive` (Closed → Archived), `restore` (one step back); all body-less PATCHes returning `{id, closedAt, archivedAt}`, 409 for a disallowed step. **Providers**: `DELETE /subsets/{id}/providers/{allocationId}` takes the allocation's own `id` (not the provider id), only while Draft (409 otherwise), answers 204; on `POST`, `percentage` is optional (a default share applies) and the provider must support the survey's country/language (422). Providers are optional on survey creation — defaults are assigned at launch, and launch skips incompatible *default* providers (named in the survey's `warning`) — but if a provider you chose can't field the country/language, launch fails with 422. `POST`/draft `PATCH` of a survey answer with `warning` (null or a provider country/language notice). Every `…/providers/{id}` route takes the **allocation's own `id`** — including the single `GET`, which used to take the provider id (deprecated, sunset 13 Nov 2026, flagged with `Deprecation`/`Sunset` headers); the collection returns public fields only. **Panels** (providers with `supportsPanelSelection`, currently Syno): add the provider, `GET …/providers/{allocationId}/available-panels` → `{panelGroups: [{title, panels: [{id, name, cpi, currency, selected}]}]}`, then `PATCH …/providers/{allocationId}` with `{panelIds}` (also `percentage`, `linkTemplate`, `testLinkTemplate`; Draft only, 409 otherwise; answers 204, re-estimates the CPI). `panelIds` must come from that list — on PATCH, POST and survey creation — else 422 `Panels are not available for this subset: …` (or `… for distribution: …` when the provider dropped them); non-Syno providers answer 400 on available-panels. **Repricing**: when a launched provider's CPI rises it stops collecting (provider `status` 7, `statusReason: "repricing_pending"`, `pendingRepricing: {id, currentCpi, newCpi, currency, createdAt}`) until the body-less `accept` (resumes at the new CPI) or `decline` (stops for good); only a `pending` repricing can be decided — already decided, superseded by a newer price, or a Closed survey answer 409; closing the survey declines it. Feasibility adds `pricedProviderCount`, `totalProviderCount` and a per-allocation `providers` breakdown; statistics rates/LOI are integers or `null`. **Currency**: prices are in your company's currency — CPIs as numbers with a `currency` field (repricings, responses, available panels), totals as strings like `"12.5EUR"` (`estimatedCpi`, `estimatedCost`, `currentCost`, which is `""` before any responses). **Responses** carry `cpi` and `currency`; statuses 13–16 mean the panelist arrived while the target group was paused/halted/stopped/closed (`GET /reference/response-statuses` lists all, `changeable` marks settable ones). Changing a response status after Close answers **422**; rejecting completes is capped per company (default 50% of the survey's completes, 422 "Completes rejection limit reached"). A survey whose providers halt shows **Paused**; Halted (7) appears per provider. **Soft launch**: `PATCH …/soft-launch` `{softLimit}` (Draft only; 1 ≤ softLimit < limit) launches with the cap — each provider gets its share and the survey pauses at the soft limit; `PATCH …/soft-limit` moves it (≥ completes, < limit; a survey paused at its soft limit stays paused until set Live); body-less `PATCH …/launch-fully` lifts it (Live or Paused) — a provider failure answers 422 "… Launch fully again to retry." and `canLaunchFully` stays true; the survey exposes `isSoftLaunch`, `softLimit`, `canLaunchFully`. **Events**: `GET /subsets/{id}/events` → `{events: [{id, event, initiator, data, createdAt}]}`, newest first, from the launch on; `?since=` is inclusive (poll from the newest `createdAt`, skip known ids), `?event=` takes one of 12 types (422 otherwise). **Bulk reconciliation**: `PATCH /samples/{id}/responses/statuses` `{status, guids}` answers an array `[{guid, status, result: success|failure, error}]` in request order — one failure doesn't stop the rest. **`GET /samples/closed` and `GET /samples/archived`** return a `meta` envelope `{total, page, perPage, pages}` alongside `samples` (15 per page); pass `?page=N` to paginate. **Test accounts**: panel filters are skipped (always the dedicated test panel), the provider list contains only the test provider, and non-test providers in a survey payload are silently skipped on creation.

## How to read this codebase

1. `server/src/distribution/client.js` — the minimal correct way to call the API (auth header, `merge-patch+json` for PATCH, JSON error normalization).
2. `server/src/distribution/constants.js` — statuses, transitions, providers, redirect URLs.
3. `server/src/routes/*.js` — endpoint-by-endpoint contracts.
4. The running app's **API Guide** page — the business-logic narrative (terminology, workflow, GUIDs, redirects, costs).
