<script setup>
import { computed, ref, watch } from 'vue';
import { api } from '@/api';
import { useAsync } from '@/composables/useAsync';
import { useConstants } from '@/composables/useConstants';
import ApiErrorMessage from '@/components/ApiErrorMessage.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import EndpointBadge from '@/components/EndpointBadge.vue';
import JsonPreview from '@/components/JsonPreview.vue';

/**
 * Soft launch: field a Draft survey for only part of its limit first, check
 * the early data, then continue.
 *
 *   PATCH …/subsets/{id}/soft-launch   {softLimit}  Draft → Live, capped
 *   PATCH …/subsets/{id}/soft-limit    {softLimit}  move the cap
 *   PATCH …/subsets/{id}/launch-fully  (no body)    lift the cap
 *
 * The survey shows `isSoftLaunch`, `softLimit` and `canLaunchFully`.
 */
const props = defineProps({
  sampleId: { type: String, required: true },
  subsetId: { type: String, required: true },
  survey: { type: Object, required: true },
});
const emit = defineEmits(['changed']);
const constants = useConstants();

const base = computed(() => `/samples/${props.sampleId}/subsets/${props.subsetId}`);
const status = computed(() => props.survey.status);
const isDraft = computed(() => status.value === constants.value?.surveyStatus?.DRAFT);
const liveOrPaused = computed(() =>
  [constants.value?.surveyStatus?.LIVE, constants.value?.surveyStatus?.PAUSED].includes(status.value));
const completed = computed(() => props.survey.statistics?.completed ?? 0);
const limit = computed(() => Number(props.survey.limit));
const progress = computed(() =>
  (props.survey.softLimit ? Math.min(100, Math.round((completed.value / props.survey.softLimit) * 100)) : 0));
const pausedAtSoftLimit = computed(() =>
  status.value === constants.value?.surveyStatus?.PAUSED && completed.value >= (props.survey.softLimit ?? Infinity));

/* ---------- Soft launch (Draft) ---------- */
const softLimit = ref(null);
watch(() => props.survey.limit, (value) => {
  softLimit.value ??= Math.max(1, Math.min(Number(value) - 1, Math.round(Number(value) * 0.1)));
}, { immediate: true });
const softLimitValid = computed(() =>
  Number.isInteger(Number(softLimit.value)) && Number(softLimit.value) >= 1 && Number(softLimit.value) < limit.value);

const launchDialog = ref(null);
const softLaunch = useAsync(async () => {
  const result = await api.patch(`${base.value}/soft-launch`, { softLimit: Number(softLimit.value) });
  emit('changed');
  return result;
});

/* ---------- Change soft limit (Live/Paused, soft-launched) ---------- */
const newSoftLimit = ref(null);
watch(() => props.survey.softLimit, (value) => { newSoftLimit.value = value; }, { immediate: true });
const newSoftLimitValid = computed(() => {
  const value = Number(newSoftLimit.value);
  return Number.isInteger(value) && value >= Math.max(1, completed.value) && value < limit.value
    && value !== props.survey.softLimit;
});
const changeSoftLimit = useAsync(async () => {
  const result = await api.patch(`${base.value}/soft-limit`, { softLimit: Number(newSoftLimit.value) });
  emit('changed');
  return result;
});

/* ---------- Launch fully ---------- */
const fullyDialog = ref(null);
const launchFully = useAsync(async () => {
  try {
    return await api.patch(`${base.value}/launch-fully`);
  } finally {
    // Also after a partial failure: the providers that worked are launched.
    emit('changed');
  }
});
</script>

<template>
  <section class="soft-launch">
    <h3>Soft launch</h3>

    <!-- Draft: offer a soft launch -->
    <template v-if="isDraft">
      <EndpointBadge method="PATCH" path="/samples/{sampleId}/subsets/{id}/soft-launch" />
      <p class="muted">
        Instead of going Live for the whole limit, launch for a smaller <strong>soft limit</strong>
        first. Each provider gets its share of it, and the survey pauses once it is collected —
        check the early data, then <em>launch fully</em> (or raise the soft limit and set Live).
      </p>
      <form class="row" @submit.prevent="softLimitValid && launchDialog.open()">
        <label class="field"><span>Soft limit (completes)</span>
          <input v-model="softLimit" type="number" min="1" :max="limit - 1" style="max-width: 9rem" />
          <span class="hint">At least 1 and below the survey limit ({{ limit }}).</span>
        </label>
        <button class="danger" :disabled="!softLimitValid || softLaunch.loading.value">Soft launch…</button>
      </form>
      <ConfirmDialog
        ref="launchDialog"
        title="Soft launch this survey?"
        :confirm-label="`Yes, soft launch for ${softLimit}`"
        danger
        @confirm="softLaunch.run().catch(() => {})"
      >
        <p>
          <strong>This launches real fieldwork on the production platform — panelists will be invited
          and every complete is billable.</strong> Fieldwork stops at {{ softLimit }} completes until
          you continue.
        </p>
      </ConfirmDialog>
    </template>

    <!-- Soft-launched: progress, change the cap, launch fully -->
    <template v-else-if="survey.isSoftLaunch || survey.canLaunchFully">
      <EndpointBadge method="PATCH" path="/samples/{sampleId}/subsets/{id}/soft-limit" />
      <EndpointBadge method="PATCH" path="/samples/{sampleId}/subsets/{id}/launch-fully" />
      <template v-if="survey.isSoftLaunch">
        <p>
          Soft-launched: <strong>{{ completed }} / {{ survey.softLimit }}</strong> completes of the soft
          limit <span class="muted">(full limit {{ limit }})</span>
        </p>
        <div class="bar" role="progressbar" :aria-valuenow="progress" aria-valuemin="0" aria-valuemax="100">
          <div class="fill" :style="{ width: `${progress}%` }" />
        </div>
        <p v-if="pausedAtSoftLimit" class="muted">
          Paused at the soft limit. Review the data, then launch fully — or raise the soft limit and set
          the survey Live again.
        </p>

        <form v-if="liveOrPaused" class="row" @submit.prevent="changeSoftLimit.run().catch(() => {})">
          <label class="field"><span>New soft limit</span>
            <input v-model="newSoftLimit" type="number" :min="Math.max(1, completed)" :max="limit - 1" style="max-width: 9rem" />
            <span class="hint">At least the completes collected ({{ completed }}), below the full limit.</span>
          </label>
          <button class="secondary" :disabled="!newSoftLimitValid || changeSoftLimit.loading.value">Change soft limit</button>
        </form>
        <p v-if="changeSoftLimit.data.value && pausedAtSoftLimit" class="muted">
          Soft limit changed. A survey paused at its soft limit stays paused — set it Live above to continue.
        </p>
        <ApiErrorMessage :error="changeSoftLimit.error.value" />
      </template>
      <p v-else class="muted">
        A previous <em>launch fully</em> left some providers behind — launching fully again retries
        only those.
      </p>

      <button
        :disabled="!survey.canLaunchFully || !liveOrPaused || launchFully.loading.value"
        :title="liveOrPaused ? undefined : 'Only a Live or Paused survey can be launched fully'"
        @click="fullyDialog.open()"
      >{{ survey.isSoftLaunch ? 'Launch fully…' : 'Retry launch fully…' }}</button>
      <ConfirmDialog
        ref="fullyDialog"
        title="Launch fully?"
        confirm-label="Yes, launch fully"
        danger
        @confirm="launchFully.run().catch(() => {})"
      >
        <p>
          Lifts the soft limit: providers continue up to the full limit of <strong>{{ limit }}</strong>
          completes, and a paused survey goes Live. Every further complete is billable.
        </p>
      </ConfirmDialog>
      <ApiErrorMessage :error="launchFully.error.value" />
      <p v-if="launchFully.error.value && survey.canLaunchFully" class="muted">
        The providers that could launch are fielding; launch fully again to retry the others.
      </p>
      <p v-if="launchFully.data.value" class="ok-text">✅ Launched fully — the soft limit is lifted.</p>
    </template>

    <p v-else class="muted">
      Not soft-launched. A soft launch is only possible from Draft
      (<code>PATCH …/subsets/{id}/soft-launch</code>).
    </p>

    <template v-if="softLaunch.data.value">
      <p v-if="softLaunch.data.value.warning" class="warn-banner">⚠️ {{ softLaunch.data.value.warning }}</p>
      <JsonPreview title="Response from PATCH …/soft-launch" :value="softLaunch.data.value" />
    </template>
    <ApiErrorMessage :error="softLaunch.error.value" />
    <JsonPreview v-if="changeSoftLimit.data.value" title="Response from PATCH …/soft-limit" :value="changeSoftLimit.data.value" />
    <JsonPreview v-if="launchFully.data.value" title="Response from PATCH …/launch-fully" :value="launchFully.data.value" />
  </section>
</template>

<style scoped>
.soft-launch { border-top: 1px solid var(--border); margin-top: 1.25rem; padding-top: 0.25rem; }
.bar { height: 0.6rem; background: var(--border); border-radius: 999px; overflow: hidden; max-width: 28rem; margin: 0.3rem 0 0.6rem; }
.fill { height: 100%; background: var(--accent); }
.ok-text { color: var(--ok); }
.warn-banner {
  background: var(--warn-bg);
  border: 1px solid var(--warn-border);
  border-radius: var(--radius);
  padding: 0.75rem 1rem;
}
</style>
