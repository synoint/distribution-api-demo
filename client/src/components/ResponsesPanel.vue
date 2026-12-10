<script setup>
import { computed, onMounted, ref } from 'vue';
import { api } from '@/api';
import { useAsync } from '@/composables/useAsync';
import { useConstants } from '@/composables/useConstants';
import ApiErrorMessage from '@/components/ApiErrorMessage.vue';
import EndpointBadge from '@/components/EndpointBadge.vue';
import JsonPreview from '@/components/JsonPreview.vue';
import StatusBadge from '@/components/StatusBadge.vue';

/**
 * Responses of one survey and their reconciliation:
 *
 *  - one at a time:  PATCH /subsets/{id}/responses/{guid}/status  {status}
 *  - in bulk:        PATCH /samples/{id}/responses/statuses  {status, guids}
 *    (project-wide: GUIDs of any survey of the project, up to 500 per call;
 *    answers one {guid, status, result, error} per GUID — a failure for one
 *    GUID does not stop the others).
 *
 * Settable statuses and labels come from GET /reference/response-statuses
 * (`changeable`), loaded by useConstants().
 */
const props = defineProps({
  sampleId: { type: String, required: true },
  subsetId: { type: String, required: true },
  isClosed: { type: Boolean, default: false },
});

const constants = useConstants();
const maxGuids = computed(() => constants.value?.bulkResponseStatusMaxGuids ?? 500);

const responses = useAsync(() => api.get(`/subsets/${props.subsetId}/responses`));
onMounted(responses.run);
const rows = computed(() => responses.data.value?.responses ?? []);

/* ---------- One at a time ---------- */
const reconcileError = ref(null);
async function reconcile(guid, status) {
  reconcileError.value = null;
  try {
    await api.patch(`/subsets/${props.subsetId}/responses/${guid}/status`, { status: Number(status) });
    await responses.run();
  } catch (e) {
    reconcileError.value = e;
  }
}

/* ---------- Bulk ---------- */
const selected = ref([]);
const allSelected = computed(() => rows.value.length > 0 && selected.value.length === rows.value.length);
function toggleAll() {
  selected.value = allSelected.value ? [] : rows.value.map((response) => response.guid);
}

// GUIDs can also be pasted — e.g. the list your own quality checks flagged.
const pasted = ref('');
const pastedGuids = computed(() =>
  [...new Set(pasted.value.split(/[\s,;]+/).map((guid) => guid.trim()).filter(Boolean))]);

const bulkSource = ref('selection'); // 'selection' | 'pasted'
const bulkGuids = computed(() => (bulkSource.value === 'pasted' ? pastedGuids.value : selected.value));
const bulkStatus = ref('');
const bulkBody = computed(() => ({
  status: bulkStatus.value === '' ? null : Number(bulkStatus.value),
  guids: bulkGuids.value,
}));
const bulkProblem = computed(() => {
  if (!bulkGuids.value.length) return bulkSource.value === 'pasted' ? 'Paste at least one GUID.' : 'Select at least one response.';
  if (bulkGuids.value.length > maxGuids.value) return `At most ${maxGuids.value} GUIDs per request (${bulkGuids.value.length} given).`;
  if (bulkStatus.value === '') return 'Choose the new status.';
  return null;
});

const bulk = useAsync(async () => {
  const results = await api.patch(`/samples/${props.sampleId}/responses/statuses`, bulkBody.value);
  selected.value = [];
  await responses.run();
  return results;
});
const bulkSummary = computed(() => {
  const results = bulk.data.value ?? [];
  return {
    succeeded: results.filter((item) => item.result === 'success').length,
    failed: results.filter((item) => item.result === 'failure').length,
  };
});
</script>

<template>
  <EndpointBadge method="GET" path="/subsets/{id}/responses" />
  <EndpointBadge method="PATCH" path="/subsets/{id}/responses/{guid}/status" />
  <EndpointBadge method="PATCH" path="/samples/{id}/responses/statuses" />
  <p class="muted">
    One row per respondent attempt, keyed by GUID (the value substituted for
    <code>[ID]</code> in your survey URL), with its <code>cpi</code> in your company's
    <code>currency</code>. Reconcile by changing statuses — one at a time, or many at once with the
    bulk endpoint. Allowed until the survey is Closed (<code>422</code> afterwards). Rejecting
    completes is capped per company (by default half of the survey's completes).
  </p>

  <p v-if="responses.loading.value" class="muted">Loading…</p>
  <p v-else-if="responses.error.value" class="error-text">
    {{ responses.error.value.message }}
    <span class="muted">(the API currently answers 500 for surveys that were never launched)</span>
  </p>
  <p v-else-if="!rows.length" class="muted">
    No responses yet — they appear once the survey is Live and panelists enter.
  </p>
  <table v-else>
    <thead>
      <tr>
        <th style="width: 2rem">
          <input type="checkbox" :checked="allSelected" :disabled="isClosed" title="Select all" @change="toggleAll" />
        </th>
        <th>GUID</th><th>Status</th><th>Provider</th><th>CPI</th><th>Created</th><th>Set status…</th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="response in rows" :key="response.guid" :class="{ checked: selected.includes(response.guid) }">
        <td><input v-model="selected" type="checkbox" :value="response.guid" :disabled="isClosed" /></td>
        <td class="guid">{{ response.guid }}</td>
        <td><StatusBadge :status="response.status" kind="response" /></td>
        <td>{{ response.provider }}</td>
        <td>{{ response.cpi != null ? `${response.cpi} ${response.currency ?? ''}` : '—' }}</td>
        <td>{{ response.created }}</td>
        <td>
          <select :disabled="isClosed" @change="reconcile(response.guid, $event.target.value)">
            <option value="" disabled selected>{{ isClosed ? 'survey closed' : 'change…' }}</option>
            <option v-for="status in constants?.settableResponseStatuses ?? []" :key="status" :value="status">
              {{ constants?.responseStatusLabels[status] }}
            </option>
          </select>
        </td>
      </tr>
    </tbody>
  </table>
  <ApiErrorMessage :error="reconcileError" />

  <fieldset v-if="!isClosed" class="bulk">
    <legend>Bulk status change <span class="muted">— whole project, up to {{ maxGuids }} GUIDs per call</span></legend>
    <div class="row">
      <label class="radio"><input v-model="bulkSource" type="radio" value="selection" /> Selected rows ({{ selected.length }})</label>
      <label class="radio"><input v-model="bulkSource" type="radio" value="pasted" /> Pasted GUIDs ({{ pastedGuids.length }})</label>
    </div>
    <label v-if="bulkSource === 'pasted'" class="field">
      <span>GUIDs</span>
      <textarea v-model="pasted" rows="4" placeholder="One per line, or separated by commas — e.g. the list your quality checks flagged" />
      <span class="hint">GUIDs of any survey in this project. Duplicates are removed before sending.</span>
    </label>
    <form class="row" @submit.prevent="bulk.run().catch(() => {})">
      <label class="field"><span>New status</span>
        <select v-model="bulkStatus" style="max-width: 14rem">
          <option value="" disabled>choose…</option>
          <option v-for="status in constants?.settableResponseStatuses ?? []" :key="status" :value="status">
            {{ constants?.responseStatusLabels[status] }}
          </option>
        </select>
      </label>
      <button :disabled="!!bulkProblem || bulk.loading.value">
        {{ bulk.loading.value ? 'Applying…' : `Apply to ${bulkGuids.length} response${bulkGuids.length === 1 ? '' : 's'}` }}
      </button>
    </form>
    <p v-if="bulkProblem && (bulkGuids.length || bulkStatus !== '')" class="muted">{{ bulkProblem }}</p>
    <JsonPreview title="PATCH body" :value="bulkBody" />
    <ApiErrorMessage :error="bulk.error.value" />

    <template v-if="bulk.data.value">
      <p>
        <strong class="ok-text">{{ bulkSummary.succeeded }} changed</strong>
        <template v-if="bulkSummary.failed">
          · <strong class="error-text">{{ bulkSummary.failed }} not changed</strong> — the others went through.
        </template>
      </p>
      <table>
        <thead><tr><th>GUID</th><th>Result</th><th>Status now</th><th>Reason</th></tr></thead>
        <tbody>
          <tr v-for="item in bulk.data.value" :key="item.guid" :class="item.result">
            <td class="guid">{{ item.guid }}</td>
            <td>{{ item.result === 'success' ? '✅ changed' : '✖ not changed' }}</td>
            <td>
              <StatusBadge v-if="item.status != null" :status="item.status" kind="response" />
              <span v-else class="muted">—</span>
            </td>
            <td>{{ item.error ?? '' }}</td>
          </tr>
        </tbody>
      </table>
      <JsonPreview title="Response (200, one item per GUID)" :value="bulk.data.value" />
    </template>
  </fieldset>
</template>

<style scoped>
.guid { font-family: var(--mono); font-size: 0.8rem; }
td input { width: auto; }
th input { width: auto; }
tr.checked td { background: var(--accent-soft); }
tr.failure td { background: var(--danger-soft); }
.bulk {
  margin-top: 1.25rem;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 0.5rem 1rem 0.75rem;
}
.bulk legend { font-weight: 600; padding: 0 0.3rem; }
.radio { display: inline-flex; align-items: center; gap: 0.35rem; margin: 0.5rem 0; font-size: 0.9rem; }
.radio input { width: auto; }
.ok-text { color: var(--ok); }
</style>
