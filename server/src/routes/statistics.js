import { Router } from 'express';

/**
 * Survey statistics & feasibility.
 *
 * Statistics (live counters, poll during fieldwork):
 *   {inSurvey, completed, screenOut, qualityTerminate, quotaFull, timedOut,
 *    dropoutRate, incidenceRate, lengthOfInterview, currentCost}
 *   `dropoutRate`, `incidenceRate` (%) and `lengthOfInterview` (minutes)
 *   are integers, or null until there is data to compute them.
 *   `currentCost` is the accrued fieldwork cost so far, a string with your
 *   company's currency appended (e.g. "12.5EUR"; "" before any responses).
 *
 * Feasibility (run BEFORE launching!):
 *   {feasible, estimatedCpi, estimatedCost,
 *    pricedProviderCount, totalProviderCount, providers}
 *   feasible      — completes realistically achievable with this targeting
 *   estimatedCpi  — cost per complete (falls with higher IR, rises with LOI)
 *   estimatedCost — projected total for the survey's limit
 *                   (both strings in your company's currency, e.g. "1.85USD")
 *   pricedProviderCount / totalProviderCount — how many of the providers
 *                   considered are included in the estimate; when not all
 *                   are, the estimate may still change
 *   providers     — per-allocation breakdown keyed by the allocation `id`
 *                   (not the provider id): {estimatedCpi, estimatedCost,
 *                   estimatedCompletes}
 */
export function statisticsRouter(api) {
  const router = Router();

  /** GET /subsets/{subsetId}/statistics — live fieldwork counters. */
  router.get('/subsets/:subsetId/statistics', async (req, res) =>
    res.json(await api.get(`/subsets/${req.params.subsetId}/statistics`)));

  /** GET /subsets/{subsetId}/feasibility — pre-launch cost & reach estimate. */
  router.get('/subsets/:subsetId/feasibility', async (req, res) =>
    res.json(await api.get(`/subsets/${req.params.subsetId}/feasibility`)));

  return router;
}
