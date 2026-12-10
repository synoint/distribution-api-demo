import { Router } from 'express';

/**
 * Survey provider allocation — which supply sources field the survey.
 *
 * Each entry allocates a share of the survey's limit to one provider:
 * a single provider gets {provider, percentage: 100}; mixing providers
 * splits the limit (e.g. 60/40) — percentages should total 100.
 * Cost note: with mixed providers the average CPI applies proportionally.
 */
export function providersRouter(api) {
  const router = Router();

  /**
   * GET /subsets/{subsetId}/providers — current allocation, key
   * `subsetProviders`: [{id, provider, percentage, panelIds, cpi, originalCpi,
   * currency, cpiMode, cpiEditability, linkTemplate, testLinkTemplate,
   * status, statusReason, pendingRepricing}]. `id` is the allocation's own id
   * — the one every …/providers/{id} route below takes.
   */
  router.get('/subsets/:subsetId/providers', async (req, res) =>
    res.json(await api.get(`/subsets/${req.params.subsetId}/providers`)));

  /**
   * POST /subsets/{subsetId}/providers — add an allocation.
   * Body: {provider: int (required, see /reference/providers),
   *        percentage?: int (1–100; when omitted the API applies a
   *                          default share),
   *        panelIds?: int[] (must be panels this survey may use — easiest
   *                          is to add the provider first, then pick from
   *                          …/providers/{id}/available-panels and PATCH)}
   * Each provider can be added once per survey. The provider must support
   * the survey's country and language (422 otherwise). On a Live survey the
   * new provider starts fielding immediately. A Closed survey can no longer
   * be changed — the API answers 409.
   */
  router.post('/subsets/:subsetId/providers', async (req, res) =>
    res.status(201).json(await api.post(`/subsets/${req.params.subsetId}/providers`, req.body)));

  /**
   * GET /subsets/{subsetId}/providers/{id} — one allocation, by its own `id`
   * (the subset provider id from the collection / POST response).
   * Deprecated: passing the PROVIDER id here was accepted until the sunset
   * (13 Nov 2026); such responses carry `Deprecation` and `Sunset` headers.
   */
  router.get('/subsets/:subsetId/providers/:id', async (req, res) =>
    res.json(await api.get(`/subsets/${req.params.subsetId}/providers/${req.params.id}`)));

  /**
   * GET /subsets/{subsetId}/providers/{id}/available-panels — the panels this
   * allocation may use, each with its CPI for the survey's LOI and IR:
   *   {panelGroups: [{title, panels: [{id, name, cpi, currency, selected}]}]}
   * A panel's `id` is what goes into `panelIds`; `selected` marks the panels
   * already saved on the allocation. Only providers with panel selection
   * (currently Syno) — others answer 400 "Panel selection is not available
   * for this provider."
   */
  router.get('/subsets/:subsetId/providers/:id/available-panels', async (req, res) =>
    res.json(await api.get(
      `/subsets/${req.params.subsetId}/providers/${req.params.id}/available-panels`)));

  /**
   * PATCH /subsets/{subsetId}/providers/{id} — update one allocation (by its
   * own `id`). Body (all optional, merge-patch):
   *   {panelIds?: int[]  (must come from …/available-panels; [] clears them),
   *    percentage?: int (0–100),
   *    linkTemplate?: string, testLinkTemplate?: string
   *                      (per-provider survey links; "" resets to the survey's)}
   * Only while the survey is Draft (409 otherwise). New panels outside the
   * available-panels list answer 422 "Panels are not available for this
   * subset: …"; panels the provider no longer offers answer 422 "Panels are
   * not available for distribution: …". Changing panels re-estimates the
   * provider's CPI. Answers 204 No Content.
   */
  router.patch('/subsets/:subsetId/providers/:id', async (req, res) => {
    const result = await api.patch(`/subsets/${req.params.subsetId}/providers/${req.params.id}`, req.body);
    if (result === null) return res.status(204).end();
    res.json(result);
  });

  /**
   * DELETE /subsets/{subsetId}/providers/{id} — remove an allocation.
   * Like the routes above, it takes the `id` of the allocation row (as
   * returned by the collection / POST), NOT the provider id.
   * Only allowed while the survey is Draft (409 once launched); 404 when the
   * allocation does not belong to this survey. Answers 204 No Content.
   * Removing every provider is allowed — default providers are then
   * assigned automatically at launch.
   */
  router.delete('/subsets/:subsetId/providers/:id', async (req, res) => {
    await api.delete(`/subsets/${req.params.subsetId}/providers/${req.params.id}`);
    res.status(204).end();
  });

  return router;
}
