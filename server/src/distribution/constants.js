/**
 * Domain constants of the Syno Distribution API.
 *
 * Terminology bridge (the docs use the left term, the API uses the right):
 *   Project = "sample"   — top-level container; its limit caps completes
 *                          across ALL surveys under it combined.
 *   Survey  = "subset"   — one distribution with targeting, quotas, providers.
 *
 * Everything here reflects the API's documented behavior; treat the live API
 * as authoritative if values ever drift.
 */

/**
 * Survey (subset) lifecycle statuses.
 * A new survey starts in DRAFT (1). Launch it by PATCHing status to LIVE (3).
 * NEW (2) is a transitional state: launched, invitations going out, no
 * responses yet. PAUSED (4) is set by you, or automatically (soft limit or
 * limit reached, or its providers halted). HALTED (7) is a PROVIDER status
 * (`providers[].status`, e.g. too-low incidence or a pending repricing) — a
 * survey whose providers halt shows PAUSED. STOPPED (5) means fieldwork
 * stopped (cannot be restarted). CLOSED (6) is final and starts invoicing.
 */
export const SURVEY_STATUS = {
  DRAFT: 1,
  NEW: 2,
  LIVE: 3,
  PAUSED: 4,
  STOPPED: 5,
  CLOSED: 6,
  HALTED: 7,
  CANCELLED: 8,
};

// Fallback labels only — the authoritative display names come from
// GET /reference/statuses. The frontend fetches that endpoint and
// overrides these.
export const SURVEY_STATUS_LABELS = {
  1: 'Draft',
  2: 'New',
  3: 'Live',
  4: 'Paused',
  5: 'Stopped',
  6: 'Closed',
  7: 'Halted',
  8: 'Cancelled',
};

/**
 * What each survey status means for a consumer. Display names come from
 * GET /reference/statuses; these explanations accompany them in the UI.
 */
export const SURVEY_STATUS_DESCRIPTIONS = {
  1: 'Created, not launched; freely modifiable. No invitations are sent.',
  2: 'Launched, invitations going out, no responses yet (transitional).',
  3: 'Fieldwork running, collecting responses. The only status you can set from Draft.',
  4: 'Paused by you, or automatically (soft limit or limit reached, or its providers halted); invitations stop. Resume by setting Live.',
  5: 'Fieldwork stopped; cannot be restarted. Also set automatically when the quota limits are reached and the survey (subset) is finished.',
  6: 'Final. Invoicing starts; response statuses can no longer be changed.',
  7: 'Halted by the platform — shown per provider (low incidence/quality or a pending repricing); the survey itself then shows Paused.',
  8: 'Cancelled.',
};

/**
 * Statuses a client SETS via PATCH …/subsets/{id}/status: the documented
 * values [3, 4, 6] (Live, Paused, Closed), along allowed transitions.
 * (The API also accepts 5 Stopped along a transition, but it is not part of
 * the documented contract, so the demo does not offer it.)
 */
export const SETTABLE_SURVEY_STATUSES = [
  SURVEY_STATUS.LIVE,
  SURVEY_STATUS.PAUSED,
  SURVEY_STATUS.CLOSED,
];

/**
 * Allowed status transitions, as enforced by the API.
 * Key = current status, value = statuses reachable from it.
 */
export const SURVEY_STATUS_TRANSITIONS = {
  [SURVEY_STATUS.DRAFT]: [SURVEY_STATUS.LIVE],
  [SURVEY_STATUS.LIVE]: [SURVEY_STATUS.PAUSED, SURVEY_STATUS.STOPPED, SURVEY_STATUS.CLOSED],
  [SURVEY_STATUS.PAUSED]: [SURVEY_STATUS.LIVE, SURVEY_STATUS.STOPPED, SURVEY_STATUS.CLOSED],
  [SURVEY_STATUS.HALTED]: [SURVEY_STATUS.LIVE, SURVEY_STATUS.PAUSED, SURVEY_STATUS.STOPPED, SURVEY_STATUS.CLOSED],
  [SURVEY_STATUS.STOPPED]: [SURVEY_STATUS.CLOSED],
  [SURVEY_STATUS.CLOSED]: [],
};

/**
 * Per-response (respondent attempt) statuses. A response is created when a
 * panelist clicks the survey link; its GUID replaces the [ID] placeholder in
 * the survey URL. The client tracks these for reconciliation.
 */
export const RESPONSE_STATUS = {
  NEW: 0,
  IN_SURVEY: 1,
  SCREEN_OUT: 2,
  QUOTA_FULL: 3,
  QUALITY_TERMINATE: 4,
  COMPLETED: 5,
  TIMED_OUT: 6,
  GROUP_QUOTA_FULL: 11,
  // The panelist clicked in while the target group was paused / halted /
  // stopped / closed.
  TARGET_GROUP_PAUSED: 13,
  TARGET_GROUP_HALTED: 14,
  TARGET_GROUP_STOPPED: 15,
  TARGET_GROUP_CLOSED: 16,
};

// Fallback labels only — GET /reference/response-statuses is the
// authoritative list ({id, name, changeable}); `changeable` marks the
// statuses a response can be changed to.

export const RESPONSE_STATUS_LABELS = {
  0: 'New',
  1: 'In survey',
  2: 'Screen-out',
  3: 'Quota full',
  4: 'Quality terminate',
  5: 'Completed',
  6: 'Timed out',
  11: 'Group quota full',
  13: 'Target group paused',
  14: 'Target group halted',
  15: 'Target group stopped',
  16: 'Target group closed',
};

/**
 * Statuses a client may set during reconciliation via
 * PATCH …/responses/{guid}/status — e.g. reject a complete for bad quality
 * (QUALITY_TERMINATE) or compensate a wrongly screened respondent
 * (COMPLETED). Allowed until the survey is Closed (422 afterwards).
 * Rejecting completes is capped: by default at most 50% of the survey's
 * completes can be moved away from Completed (422 "Completes rejection
 * limit reached: …" beyond that).
 */
export const SETTABLE_RESPONSE_STATUSES = [
  RESPONSE_STATUS.SCREEN_OUT,
  RESPONSE_STATUS.QUOTA_FULL,
  RESPONSE_STATUS.QUALITY_TERMINATE,
  RESPONSE_STATUS.COMPLETED,
  RESPONSE_STATUS.GROUP_QUOTA_FULL,
];

/**
 * Supply-source providers (sample marketplaces) selectable in a survey's
 * providers[] array. Percentages across one survey should total 100.
 * The authoritative list of providers available to YOUR account always
 * comes from GET /reference/providers.
 */
export const PROVIDERS = {
  CINT: 2,
  SYNO: 3,
  REP_DATA: 14,
  PURE_SPECTRUM: 15,
};

/** Gender targeting values (zero-based by API convention). */
export const GENDER = { ANY: 0, MALE: 1, FEMALE: 2 };

export const GENDER_LABELS = { 0: 'Any', 1: 'Male', 2: 'Female' };

/**
 * Where the CLIENT's survey must redirect panelists when they finish, for
 * any outcome. Registering the outcome at Syno drives respondent
 * remuneration and invoicing — skipping these redirects breaks billing.
 */
export const PANELIST_REDIRECTS = {
  complete: 'https://r.synoint.com/response/complete',
  screenout: 'https://r.synoint.com/response/screenout',
  quotaFull: 'https://r.synoint.com/response/quota_full',
  qualityScreenout: 'https://r.synoint.com/response/quality_screenout',
};

/**
 * Literal placeholder that must appear in a survey's url/testUrl. The API
 * replaces it with the response GUID (alphanumeric, ≤ 40 chars, unique per
 * response within one survey) when sending a panelist in. Capture and store
 * the GUID on survey entry — it is required later for reconciliation.
 */
export const SURVEY_URL_ID_PLACEHOLDER = '[ID]';

/**
 * Repricing statuses (GET /subsets/{id}/repricings[?status=]). Only a
 * PENDING repricing can be accepted or declined; SUPERSEDED means a newer
 * price replaced it before a decision was made.
 */
export const REPRICING_STATUSES = ['pending', 'accepted', 'declined', 'superseded'];

/**
 * Why a launched provider stopped collecting — the read-only `statusReason`
 * on each subset provider (null when it is collecting normally).
 */
export const PROVIDER_STATUS_REASON_LABELS = {
  repricing_pending: 'New price awaits your decision',
  low_quality: 'Halted for low quality',
};

/**
 * Most GUIDs one bulk status change may carry
 * (PATCH /samples/{id}/responses/statuses).
 */
export const BULK_RESPONSE_STATUS_MAX_GUIDS = 500;

/**
 * Survey (subset) event types — GET /subsets/{id}/events[?event=]. Logged
 * from the launch on; `launched` lists every field as launched, the later
 * events change them. Labels are the demo's own wording.
 */
export const SUBSET_EVENT_LABELS = {
  launched: 'Launched',
  launched_fully: 'Launched fully',
  status_changed: 'Status changed',
  limit_changed: 'Limit changed',
  soft_limit_changed: 'Soft limit changed',
  field_period_changed: 'Field period changed',
  name_changed: 'Name changed',
  quota_limit_changed: 'Quota limit changed',
  provider_added: 'Provider added',
  provider_launched: 'Provider launched',
  repricing_accepted: 'Repricing accepted',
  repricing_declined: 'Repricing declined',
};
export const SUBSET_EVENT_TYPES = Object.keys(SUBSET_EVENT_LABELS);

/**
 * Why a status changed — `data.reason` of a `status_changed` event; null
 * when the status was changed directly (by you, via PATCH …/status).
 */
export const SUBSET_EVENT_REASON_LABELS = {
  limit_reached: 'the limit was reached',
  soft_limit_reached: 'the soft limit was reached',
  providers: 'its providers changed status',
  sample_closed: 'the project was closed',
  tracker_paused: 'the tracker was paused',
  tracker_resumed: 'the tracker was resumed',
  tracker_stopped: 'the tracker was stopped',
  tracker_window_ended: 'the tracker window ended',
};
