<script setup>
import { computed, ref } from 'vue';
import { api } from '@/api';
import { explainApiError } from '@/api/errors';
import { useAsync } from '@/composables/useAsync';
import ApiErrorMessage from '@/components/ApiErrorMessage.vue';
import EndpointBadge from '@/components/EndpointBadge.vue';
import JsonPreview from '@/components/JsonPreview.vue';

/**
 * Panel picker for one provider allocation of a survey:
 *
 *   1. GET   /subsets/{id}/providers/{allocationId}/available-panels
 *            → panels grouped by title, each with its CPI; `selected` marks
 *              the ones already saved.
 *   2. PATCH /subsets/{id}/providers/{allocationId}  {panelIds: [...]}
 *            → saves the choice (Draft only). Panels outside the list are
 *              rejected with 422, shown in plain words below.
 *
 * Both calls take the allocation's own `id`, not the provider id.
 */
const props = defineProps({
  subsetId: { type: String, required: true },
  // Changing panels is only allowed while the survey is Draft (409 otherwise).
  editable: { type: Boolean, default: true },
  providerName: { type: Function, default: (id) => `#${id}` },
});
const emit = defineEmits(['saved']);

const dialog = ref(null);
const allocation = ref(null);
const selection = ref([]);

const available = useAsync(() =>
  api.get(`/subsets/${props.subsetId}/providers/${allocation.value.id}/available-panels`));
const save = useAsync(async () => {
  await api.patch(`/subsets/${props.subsetId}/providers/${allocation.value.id}`, patchBody.value);
  emit('saved', { allocation: allocation.value, panelIds: patchBody.value.panelIds });
  dialog.value.close();
  return patchBody.value;
});

const groups = computed(() => available.data.value?.panelGroups ?? []);
const listedPanels = computed(() => groups.value.flatMap((group) => group.panels));
const panelNames = computed(() =>
  Object.fromEntries(listedPanels.value.map((panel) => [panel.id, panel.name])));
// Panels saved earlier that the list no longer offers. The API lets them
// stay, so they're kept unless the user removes them.
const unlistedSaved = computed(() => {
  const listed = new Set(listedPanels.value.map((panel) => panel.id));
  return selection.value.filter((id) => !listed.has(id));
});
// Panel ids the last save was rejected for, to highlight them in the list.
const rejectedIds = computed(() =>
  new Set(save.error.value ? explainApiError(save.error.value).panelIds : []));

const patchBody = computed(() => ({ panelIds: [...selection.value].sort((a, b) => a - b) }));
const unchanged = computed(() => {
  const saved = [...(allocation.value?.panelIds ?? [])].map(Number).sort((a, b) => a - b);
  return JSON.stringify(saved) === JSON.stringify(patchBody.value.panelIds);
});

function formatCpi(panel) {
  return panel.cpi == null ? '—' : `${Number(panel.cpi).toFixed(2)} ${panel.currency ?? ''}`.trim();
}

async function open(target) {
  allocation.value = target;
  selection.value = (target.panelIds ?? []).map(Number);
  save.error.value = null;
  available.data.value = null;
  dialog.value.showModal();
  try {
    const result = await available.run();
    // Trust the API's `selected` flags for listed panels; keep unlisted saved ones.
    const listed = new Set(result.panelGroups.flatMap((group) => group.panels.map((panel) => panel.id)));
    selection.value = [
      ...selection.value.filter((id) => !listed.has(id)),
      ...result.panelGroups.flatMap((group) => group.panels.filter((panel) => panel.selected).map((panel) => panel.id)),
    ];
  } catch {
    // shown via available.error
  }
}

function unselect(id) {
  selection.value = selection.value.filter((selected) => selected !== id);
}

defineExpose({ open });
</script>

<template>
  <dialog ref="dialog" class="panel-picker">
    <template v-if="allocation">
      <h3 style="margin-top: 0">
        Panels for {{ providerName(allocation.provider) }}
        <span class="muted">— allocation #{{ allocation.id }}</span>
      </h3>
      <EndpointBadge method="GET" path="/subsets/{id}/providers/{allocationId}/available-panels" />
      <EndpointBadge method="PATCH" path="/subsets/{id}/providers/{allocationId}" />
      <p class="muted">
        CPI is per panel for this survey's LOI and IR. Leave everything unselected and the
        provider uses every panel available to this survey. Saving a new selection re-estimates the provider's CPI.
      </p>
      <p v-if="!editable" class="muted">
        <strong>Read-only:</strong> panels can only be changed while the survey is Draft (the API
        answers <code>409</code> otherwise).
      </p>

      <div class="picker-body">
        <p v-if="available.loading.value" class="muted">Loading available panels…</p>
        <ApiErrorMessage :error="available.error.value" />
        <p v-if="available.data.value && !listedPanels.length" class="muted">
          No panels are available for this survey with this provider.
        </p>

        <div v-for="group in groups" :key="group.title">
          <p class="group-title">{{ group.title }}</p>
          <table>
            <thead><tr><th></th><th>Panel</th><th>ID</th><th class="num">CPI</th></tr></thead>
            <tbody>
              <tr
                v-for="panel in group.panels"
                :key="panel.id"
                :class="{ checked: selection.includes(panel.id), rejected: rejectedIds.has(panel.id) }"
              >
                <td style="width: 2rem">
                  <input
                    :id="`panel-${panel.id}`"
                    v-model="selection"
                    type="checkbox"
                    :value="panel.id"
                    :disabled="!editable"
                  />
                </td>
                <td><label :for="`panel-${panel.id}`">{{ panel.name }}</label></td>
                <td class="muted">{{ panel.id }}</td>
                <td class="num">{{ formatCpi(panel) }}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-if="available.data.value && unlistedSaved.length" class="unlisted">
          <p class="muted" style="margin: 0 0 0.3rem">
            Saved earlier but no longer in the list. The API keeps them while they stay selected; once
            removed they can't be added back.
          </p>
          <span v-for="id in unlistedSaved" :key="id" class="chip" :class="{ rejected: rejectedIds.has(id) }">
            id {{ id }}
            <button v-if="editable" type="button" class="link" @click="unselect(id)">remove</button>
          </span>
        </div>
      </div>

      <ApiErrorMessage :error="save.error.value" :panel-names="panelNames" />
      <JsonPreview title="PATCH body" :value="patchBody" />

      <div class="picker-actions">
        <span class="muted">{{ selection.length }} selected</span>
        <span class="buttons">
          <button class="secondary" type="button" @click="dialog.close()">{{ editable ? 'Cancel' : 'Close' }}</button>
          <button
            v-if="editable"
            type="button"
            :disabled="save.loading.value || available.loading.value || !!available.error.value || unchanged"
            @click="save.run().catch(() => {})"
          >{{ save.loading.value ? 'Saving…' : 'Save panels' }}</button>
        </span>
      </div>
    </template>
  </dialog>
</template>

<style scoped>
.panel-picker {
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 1.25rem 1.5rem;
  width: min(46rem, 94vw);
  box-shadow: 0 12px 40px rgb(0 0 0 / 0.18);
}
.panel-picker::backdrop { background: rgb(15 20 30 / 0.45); }
.picker-body { max-height: 50vh; overflow: auto; padding-right: 0.5rem; margin-top: 0.5rem; }
.picker-actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.6rem;
  margin-top: 1rem;
}
.buttons { display: flex; gap: 0.6rem; }
.group-title { font-weight: 600; margin: 0.8rem 0 0.2rem; }
.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
td input { width: auto; }
td label { cursor: pointer; }
tr.checked td { background: var(--accent-soft); }
tr.rejected td { background: var(--danger-soft); }
.unlisted { margin-top: 0.8rem; }
.chip {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 0.1rem 0.6rem;
  margin: 0 0.3rem 0.3rem 0;
  font-size: 0.82rem;
}
.chip.rejected { border-color: var(--danger); background: var(--danger-soft); }
button.link {
  background: none;
  border: none;
  color: var(--accent);
  padding: 0;
  font-weight: 400;
  font-size: 0.8rem;
  cursor: pointer;
}
</style>
