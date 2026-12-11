import { ref } from 'vue';
import { api } from '@/api';

/**
 * Domain constants shared by all components, fetched once.
 *
 * Structural facts (status ids, allowed transitions, settable enums,
 * redirect URLs) come from the demo backend (/meta/constants). Display
 * LABELS for survey statuses, response statuses and genders come live from
 * the API's own reference endpoints — GET /reference/statuses,
 * GET /reference/response-statuses and GET /reference/genders — so the UI
 * always shows exactly what the API calls each value. Which response
 * statuses can be SET also comes from the API (`changeable`). The backend
 * values are only a fallback if those lookups fail.
 */
const constants = ref(null);
let pending = null;

export function useConstants() {
  if (!constants.value && !pending) {
    pending = Promise.all([
      api.get('/meta/constants'),
      api.get('/reference/statuses').catch(() => null),
      api.get('/reference/genders').catch(() => null),
      api.get('/reference/response-statuses').catch(() => null),
    ]).then(([meta, statuses, genders, responseStatuses]) => {
      if (statuses?.statuses) {
        meta.surveyStatusLabels = Object.fromEntries(
          statuses.statuses.map((status) => [status.id, status.name]),
        );
      }
      if (genders?.genders) {
        meta.genderLabels = Object.fromEntries(
          genders.genders.map((gender) => [gender.id, gender.name]),
        );
      }
      if (responseStatuses?.responseStatuses) {
        meta.responseStatusLabels = Object.fromEntries(
          responseStatuses.responseStatuses.map((status) => [status.id, status.name]),
        );
        meta.settableResponseStatuses = responseStatuses.responseStatuses
          .filter((status) => status.changeable)
          .map((status) => status.id);
      }
      constants.value = meta;
      pending = null;
    });
  }
  return constants;
}
