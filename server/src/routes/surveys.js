import { Router } from 'express';
import {
  SETTABLE_SURVEY_STATUSES,
  SURVEY_STATUS_LABELS,
} from '../distribution/constants.js';

/**
 * Surveys — upstream term: "subset". A survey belongs to one project
 * (sample) and carries the fieldwork definition: metadata (LOI, IR, field
 * period, URLs, country, language), targeting (gender, age, regions,
 * profiling), quotas and provider allocation.
 */
export function surveysRouter(api) {
  const router = Router();

  /** GET /samples/{sampleId}/subsets — surveys of a project. */
  router.get('/samples/:sampleId/subsets', async (req, res) =>
    res.json(await api.get(`/samples/${req.params.sampleId}/subsets`)));

  /**
   * POST /samples/{sampleId}/subsets — create a survey. ALL fields required:
   * {
   *   name:         string — mandatory, unique within the project
   *   limit:        int    — completes wanted (never 0; capped by project limit)
   *   fieldPeriod:  int    — fieldwork days
   *   countryId:    int    — from /reference/countries
   *   loi:          int    — expected length of interview
   *   ir:           int    — expected incidence rate, %
   *   url:          string — live survey URL, MUST contain the literal "[ID]"
   *                          placeholder (replaced with the response GUID)
   *   testUrl:      string — test link, same placeholder rule
   *   languageId:   int    — from /reference/languages
   *   gender:       int    — 0 Any · 1 Male · 2 Female
   *   minAge:       int|null, maxAge: int|null
   *   regionIds:    int[]  — regions of the chosen country ([] = nationwide)
   *   profilingIds: int[]  — profiling ANSWER ids from /reference/questions
   *   globalQuotaGroups: [] — empty array ⇒ AUTOMATIC quotas (one group per
   *                          targeting dimension, cumulative AND); or pass
   *                          custom groups: [{name, globalQuotas: [{name,
   *                          limit, gender, ageFrom, ageTo, regionIds,
   *                          profilingIds}]}]
   *   providers:    [{provider, percentage, panelIds?}] — percentages total
   *                   100, each ≤ 100. Optional: send [] (or omit) and no
   *                   provider is stored now — default providers are
   *                   assigned automatically when the survey is launched.
   *                   `panelIds` must be panels this survey may use (see
   *                   …/providers/{id}/available-panels) — easiest is to
   *                   pick them after creation (422 otherwise).
   * }
   * Returns 201 with the survey plus `warning`: null, or a message when some
   * providers don't support the chosen country/language (they would be
   * skipped) — show it to the user. Created survey starts in status 1 (Draft). 422 with
   * violation details on validation failure. 409 when the project is closed
   * or archived — surveys can only be added to an active project.
   * TEST accounts: providers outside the test provider are silently skipped.
   */
  router.post('/samples/:sampleId/subsets', async (req, res) =>
    res.status(201).json(await api.post(`/samples/${req.params.sampleId}/subsets`, req.body)));

  /**
   * GET /samples/{sampleId}/subsets/{id} — one survey with quotas, providers,
   * statistics. Besides everything sent on creation (incl. gender, minAge,
   * maxAge) it carries read-only `createdAt`, and the soft-launch fields
   * `isSoftLaunch`, `softLimit` and `canLaunchFully`.
   */
  router.get('/samples/:sampleId/subsets/:subsetId', async (req, res) =>
    res.json(await api.get(`/samples/${req.params.sampleId}/subsets/${req.params.subsetId}`)));

  /**
   * PATCH /samples/{sampleId}/subsets/{id} — modify a survey. Only allowed
   * BEFORE launch (while Draft). The payload is a FULL REPLACEMENT for
   * quotas: include an existing quota/group `id` to update it, omit `id` to
   * create a new one, omit the object entirely to DELETE it.
   * The patch is merged onto the stored survey first and the merged result
   * is validated, so you may send only the fields you change.
   * A Closed survey can no longer be modified — the API answers 409.
   * Like creation, answers with a `warning` (null or a provider
   * country/language notice).
   */
  router.patch('/samples/:sampleId/subsets/:subsetId', async (req, res) =>
    res.json(await api.patch(`/samples/${req.params.sampleId}/subsets/${req.params.subsetId}`, req.body)));

  /**
   * PATCH /samples/{sampleId}/subsets/{id}/status — drive the lifecycle.
   * Body: {status} — documented values 3 (Live), 4 (Paused), 6 (Closed),
   * only along allowed transitions (see SURVEY_STATUS_TRANSITIONS).
   * Setting 3 (Live) on a Draft LAUNCHES fieldwork — real cost!
   * On launch: if you chose the providers yourself, ALL of them must support
   * the survey's country/language — otherwise 422 "Cannot launch: some of
   * the selected providers do not support …". Default providers (assigned
   * because none were chosen) that can't field it are skipped instead;
   * 422 if none of them is compatible.
   * Going Live is also refused (422) while the survey or project limit is
   * already reached — raise the limit first.
   * 409 when the project is closed or archived.
   * We pre-validate the enum locally to demonstrate the rule, then pass
   * through so the upstream API stays authoritative on transitions.
   */
  router.patch('/samples/:sampleId/subsets/:subsetId/status', async (req, res) => {
    const { status } = req.body ?? {};
    if (!SETTABLE_SURVEY_STATUSES.includes(status)) {
      return res.status(400).json({
        source: 'demo-backend',
        detail: `status must be one of ${SETTABLE_SURVEY_STATUSES.join(', ')} ` +
          `(${SETTABLE_SURVEY_STATUSES.map((s) => SURVEY_STATUS_LABELS[s]).join(', ')})`,
      });
    }
    res.json(await api.patch(
      `/samples/${req.params.sampleId}/subsets/${req.params.subsetId}/status`, { status }));
  });

  /**
   * PATCH /samples/{sampleId}/subsets/{id}/limit — change survey/quota
   * limits. Unlike a full modify, this IS allowed after launch.
   * Body: {limit, globalQuotaGroups: [{id, globalQuotas: [{id, limit}]}]}
   * Rules (verified against the live API):
   *  - Limits are PER QUOTA: each quota in the payload carries its own
   *    limit, so quotas within a group may differ (e.g. Male 6 / Female 4).
   *  - The FULL structure is required on every call — all groups with all
   *    their quotas. Omitting `globalQuotaGroups` returns 422 "Quota groups
   *    are required"; omitting individual quotas fails the group count check.
   *  - Within each group the quota limits must SUM to the survey limit
   *    (422 "Quota group limit must match subset limit" otherwise).
   *  - After launch the floor is the highest completes already achieved.
   *  - A Stopped (5) or Closed (6) survey can no longer be changed, and
   *    neither can any survey of a closed/archived project — 409.
   */
  router.patch('/samples/:sampleId/subsets/:subsetId/limit', async (req, res) =>
    res.json(await api.patch(
      `/samples/${req.params.sampleId}/subsets/${req.params.subsetId}/limit`, req.body)));

  /**
   * Soft launch — launch a Draft survey for only part of its limit first,
   * check the early data, then continue to the full limit.
   *
   * PATCH …/subsets/{id}/soft-launch  Body: {softLimit: int, 1 ≤ softLimit <
   * the survey limit}. LAUNCHES fieldwork (real cost) like setting Live, but
   * each provider only gets its share of the soft limit; the survey pauses
   * once the soft limit is collected. Only from Draft. Answers the survey
   * (`isSoftLaunch: true`, `softLimit`, `canLaunchFully`) plus `warning`
   * (providers skipped at launch, or null). 422 e.g. "Soft launch limit must
   * be less than the Global Quota limit."; same provider country/language
   * rules as a normal launch.
   */
  router.patch('/samples/:sampleId/subsets/:subsetId/soft-launch', async (req, res) =>
    res.json(await api.patch(
      `/samples/${req.params.sampleId}/subsets/${req.params.subsetId}/soft-launch`,
      { softLimit: req.body?.softLimit })));

  /**
   * PATCH …/subsets/{id}/launch-fully — body-less. Lifts the soft limit of a
   * soft-launched survey that is Live or Paused: providers continue up to the
   * full limit, a Paused survey goes Live. If a provider fails, the API
   * answers 422 "Could not launch fully: … Launch fully again to retry." —
   * the others are launched, and `canLaunchFully` stays true so calling it
   * again retries only the failed ones.
   */
  router.patch('/samples/:sampleId/subsets/:subsetId/launch-fully', async (req, res) =>
    res.json(await api.patch(
      `/samples/${req.params.sampleId}/subsets/${req.params.subsetId}/launch-fully`)));

  /**
   * PATCH …/subsets/{id}/soft-limit — Body: {softLimit: int}. Changes the
   * soft limit of a soft-launched Live or Paused survey. Must be ≥ the
   * completes already collected and < the full limit (use launch-fully to go
   * all the way). A survey paused for reaching its soft limit STAYS paused:
   * set status Live to continue.
   */
  router.patch('/samples/:sampleId/subsets/:subsetId/soft-limit', async (req, res) =>
    res.json(await api.patch(
      `/samples/${req.params.sampleId}/subsets/${req.params.subsetId}/soft-limit`,
      { softLimit: req.body?.softLimit })));

  return router;
}
