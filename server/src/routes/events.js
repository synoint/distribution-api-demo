import { Router } from 'express';
import { SUBSET_EVENT_TYPES } from '../distribution/constants.js';

/**
 * Survey (subset) events — what happened to a survey since it was launched.
 *
 * GET /subsets/{subsetId}/events[?since=ISO-8601][&event=type]
 * Response: {events: [{id, event, initiator: "user" | "system", data,
 *                      createdAt (ISO 8601)}]}, newest first, not paginated.
 *   initiator  user = someone's request; system = done automatically (limit
 *              reached, providers changed status, a tracker window ended…)
 *   data       depends on `event` — e.g. status_changed {from, to, reason},
 *              limit_changed {from, to}, provider_added {subsetProviderId,
 *              provider, percentage, cpi, currency, launched},
 *              launched_fully {failedProviders: [{subsetProviderId,
 *              provider, error}]}. Prices are in the `currency` named.
 * Nothing is logged before the launch.
 *
 * Polling: ask for the events since the newest `createdAt` you saw
 * (`since` is inclusive) and skip the ids you already have.
 * Upstream answers 422 for a malformed `since` or unknown `event`; we
 * pre-validate `event` locally and pass `since` through.
 */
export function eventsRouter(api) {
  const router = Router();

  router.get('/subsets/:subsetId/events', async (req, res) => {
    const { since, event } = req.query;
    if (event !== undefined && event !== '' && !SUBSET_EVENT_TYPES.includes(event)) {
      return res.status(400).json({
        source: 'demo-backend',
        detail: `event must be one of ${SUBSET_EVENT_TYPES.join(', ')}`,
      });
    }
    res.json(await api.get(`/subsets/${req.params.subsetId}/events`, { query: { since, event } }));
  });

  return router;
}
