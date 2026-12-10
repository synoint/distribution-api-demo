import { Router } from 'express';
import {
  BULK_RESPONSE_STATUS_MAX_GUIDS,
  SETTABLE_RESPONSE_STATUSES,
  RESPONSE_STATUS_LABELS,
} from '../distribution/constants.js';

function invalidStatus(res) {
  return res.status(400).json({
    source: 'demo-backend',
    detail: `status must be one of ${SETTABLE_RESPONSE_STATUSES.join(', ')} ` +
      `(${SETTABLE_RESPONSE_STATUSES.map((s) => RESPONSE_STATUS_LABELS[s]).join(', ')})`,
  });
}

/**
 * Responses — one record per respondent attempt, identified by a GUID
 * (alphanumeric ≤ 40 chars, unique per survey — the value substituted for
 * the [ID] placeholder in your survey URL; capture it on survey entry).
 *
 * Reconciliation: after fieldwork you may correct statuses — e.g. reject a
 * complete that failed your quality checks (→ 4 Quality terminate) or
 * compensate a respondent (→ 5 Completed). Only allowed until the survey is
 * Closed; Closed starts invoicing and freezes everything. Rejecting
 * completes is capped per company (default 50% of the survey's completes).
 */
export function responsesRouter(api) {
  const router = Router();

  /**
   * GET /responses/{guid} — look up one of your responses by GUID (404 for
   * unknown GUIDs and GUIDs of other companies). Response shape (also per
   * item of the survey list below):
   *   {subset, guid, provider, panelistId, panelId, statusChangedManuallyBy,
   *    status, cpi, currency, created}
   * `cpi` is what this response costs, in `currency` (your company's);
   * null when no price applies (e.g. test links). `status` ids include
   * 13–16 (panelist arrived while the target group was paused / halted /
   * stopped / closed) — see GET /reference/response-statuses.
   */
  router.get('/responses/:guid', async (req, res) =>
    res.json(await api.get(`/responses/${req.params.guid}`)));

  /** GET /subsets/{subsetId}/responses — all responses of a survey. */
  router.get('/subsets/:subsetId/responses', async (req, res) =>
    res.json(await api.get(`/subsets/${req.params.subsetId}/responses`)));

  /**
   * PATCH /subsets/{subsetId}/responses/{guid}/status — reconcile one
   * response. Body: {status} ∈ [2 Screen-out, 3 Quota full, 4 Quality
   * terminate, 5 Completed, 11 Group quota full]. Pre-validated
   * locally to demonstrate the rule; upstream stays authoritative.
   * 422 once the survey is Closed ("Status change for this response is no
   * longer available"), and when rejecting completes beyond the company's
   * limit (default 50% of the survey's completes): "Completes rejection
   * limit reached: …".
   */
  router.patch('/subsets/:subsetId/responses/:guid/status', async (req, res) => {
    const { status } = req.body ?? {};
    if (!SETTABLE_RESPONSE_STATUSES.includes(status)) return invalidStatus(res);
    res.json(await api.patch(
      `/subsets/${req.params.subsetId}/responses/${req.params.guid}/status`, { status }));
  });

  /**
   * PATCH /samples/{sampleId}/responses/statuses — bulk reconciliation for a
   * whole PROJECT (GUIDs of any of its surveys).
   * Body: {status ∈ [2,3,4,5,11], guids: string[] (1–500, unique, matched
   * ignoring case)}.
   * Answers 200 with an ARRAY, one item per GUID in request order:
   *   [{guid, status (after the attempt; null if not found),
   *     result: "success" | "failure", error: string | null}]
   * One failure does not stop the others. Typical per-GUID errors:
   * "Response not found." (also another company's GUID), "Response status
   * cannot be changed to existing status", the completes-rejection limit,
   * and a closed survey. Request-level problems (bad status, empty/duplicate
   * /too many GUIDs) answer 422 with `violations`.
   * We pre-validate status and list size locally; upstream stays
   * authoritative on the rest.
   */
  router.patch('/samples/:sampleId/responses/statuses', async (req, res) => {
    const { status, guids } = req.body ?? {};
    if (!SETTABLE_RESPONSE_STATUSES.includes(status)) return invalidStatus(res);
    if (!Array.isArray(guids) || guids.length < 1 || guids.length > BULK_RESPONSE_STATUS_MAX_GUIDS) {
      return res.status(400).json({
        source: 'demo-backend',
        detail: `guids must be an array of 1–${BULK_RESPONSE_STATUS_MAX_GUIDS} response GUIDs`,
      });
    }
    res.json(await api.patch(`/samples/${req.params.sampleId}/responses/statuses`, { status, guids }));
  });

  return router;
}
