<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { api } from '@/api';
import { useAsync } from '@/composables/useAsync';
import { useConstants } from '@/composables/useConstants';
import ApiErrorMessage from '@/components/ApiErrorMessage.vue';
import EndpointBadge from '@/components/EndpointBadge.vue';
import JsonPreview from '@/components/JsonPreview.vue';

/**
 * Activity of one survey: GET /subsets/{id}/events[?since=&event=].
 *
 * Events are logged from the launch on, newest first. Each is turned into a
 * sentence here; the raw `data` is one click away. "Check for new events"
 * shows the recommended polling pattern: ask for the events since the newest
 * `createdAt` already seen (`since` is inclusive) and skip known ids.
 */
const props = defineProps({
  subsetId: { type: String, required: true },
  providerName: { type: Function, default: (id) => `#${id}` },
});

const constants = useConstants();
const eventLabels = computed(() => constants.value?.subsetEventLabels ?? {});

const filterEvent = ref('');
const filterSince = ref(''); // datetime-local value, local time

function query(since) {
  const params = new URLSearchParams();
  if (since) params.set('since', since);
  if (filterEvent.value) params.set('event', filterEvent.value);
  return params.size ? `?${params}` : '';
}

const events = ref([]);
const lastRequest = ref('');
const newIds = ref(new Set());

const load = useAsync(async () => {
  const since = filterSince.value ? new Date(filterSince.value).toISOString() : '';
  lastRequest.value = `GET /subsets/${props.subsetId}/events${query(since)}`;
  const result = await api.get(`/subsets/${props.subsetId}/events${query(since)}`);
  events.value = result.events ?? [];
  newIds.value = new Set();
  return result;
});

// Poll: only what happened since the newest event we have.
const poll = useAsync(async () => {
  const newest = events.value[0]?.createdAt;
  if (!newest) return load.run();
  lastRequest.value = `GET /subsets/${props.subsetId}/events${query(newest)}`;
  const result = await api.get(`/subsets/${props.subsetId}/events${query(newest)}`);
  const known = new Set(events.value.map((event) => event.id));
  const fresh = (result.events ?? []).filter((event) => !known.has(event.id));
  events.value = [...fresh, ...events.value];
  newIds.value = new Set(fresh.map((event) => event.id));
  return { fresh: fresh.length };
});

onMounted(load.run);
watch(filterEvent, () => load.run());

const autoRefresh = ref(false);
let timer = null;
watch(autoRefresh, (on) => {
  clearInterval(timer);
  if (on) timer = setInterval(() => { if (!poll.loading.value) poll.run().catch(() => {}); }, 30000);
});
onUnmounted(() => clearInterval(timer));

/* ---------- Event → sentence ---------- */
const statusLabel = (id) => constants.value?.surveyStatusLabels?.[id] ?? `#${id}`;
const money = (amount, currency) => (amount == null ? '—' : `${amount} ${currency ?? ''}`.trim());
const change = (data) => `${data.from ?? '—'} → ${data.to ?? '—'}`;
const provider = (data) => (data.provider != null ? props.providerName(data.provider) : `allocation #${data.subsetProviderId}`);

function describe(event) {
  const data = event.data ?? {};
  switch (event.event) {
    case 'launched':
      return data.isSoftLaunch
        ? `Survey soft-launched with a soft limit of ${data.softLimit} (full limit ${data.limit}).`
        : `Survey launched with a limit of ${data.limit}.`;
    case 'launched_fully': {
      const failed = data.failedProviders ?? [];
      if (!failed.length) return 'Launched fully — every provider continues to the full limit.';
      return `Launched fully, but ${failed.length} provider${failed.length > 1 ? 's' : ''} failed: `
        + failed.map((item) => `${provider(item)} (${item.error})`).join('; ')
        + '. Launch fully again to retry.';
    }
    case 'status_changed': {
      const reason = data.reason
        ? `because ${constants.value?.subsetEventReasonLabels?.[data.reason] ?? data.reason}`
        : 'changed directly';
      return `Status ${statusLabel(data.from)} → ${statusLabel(data.to)} (${reason}).`;
    }
    case 'limit_changed': return `Limit ${change(data)}.`;
    case 'soft_limit_changed': return `Soft limit ${change(data)}.`;
    case 'field_period_changed': return `Field period ${change(data)} days.`;
    case 'name_changed': return `Renamed “${data.from}” → “${data.to}”.`;
    case 'quota_limit_changed':
      return `Quota #${data.globalQuotaId} (group #${data.globalQuotaGroupId}) limit ${change(data)}.`;
    case 'provider_added':
      return `${provider(data)} added with ${data.percentage}% at CPI ${money(data.cpi, data.currency)}`
        + (data.launched ? ' — started fielding right away.' : '.');
    case 'provider_launched':
      return `${provider(data)} launched (${data.mode === 'soft' ? 'soft launch share' : 'full limit'}).`;
    case 'repricing_accepted':
      return `${provider(data)}: new price accepted — CPI ${money(data.oldCpi, data.currency)} → ${money(data.newCpi, data.currency)}.`;
    case 'repricing_declined':
      return `${provider(data)}: new price declined ${data.reason === 'closed' ? '(the survey was closed)' : 'by you'} — the provider stopped.`;
    default:
      return event.event;
  }
}

function formatTime(iso) {
  return new Date(iso).toLocaleString();
}
</script>

<template>
  <EndpointBadge method="GET" path="/subsets/{id}/events" />
  <p class="muted">
    What happened to this survey since it was launched, newest first: status changes and
    <em>why</em> (e.g. the soft limit was reached), limit and quota changes, providers added or
    launched, repricing decisions. <code>initiator</code> says whether a person or the platform did
    it. Nothing is logged before the launch.
  </p>

  <div class="row filters">
    <label class="field"><span>Event type (<code>?event=</code>)</span>
      <select v-model="filterEvent">
        <option value="">all</option>
        <option v-for="(label, type) in eventLabels" :key="type" :value="type">{{ label }}</option>
      </select>
    </label>
    <label class="field"><span>Since (<code>?since=</code>, inclusive)</span>
      <input v-model="filterSince" type="datetime-local" style="max-width: 15rem" />
    </label>
    <button class="secondary" :disabled="load.loading.value" @click="load.run().catch(() => {})">Apply</button>
    <button :disabled="poll.loading.value || load.loading.value" @click="poll.run().catch(() => {})">
      Check for new events
    </button>
    <label class="radio"><input v-model="autoRefresh" type="checkbox" /> every 30 s</label>
  </div>
  <p v-if="lastRequest" class="muted request"><code>{{ lastRequest }}</code></p>
  <p v-if="poll.data.value && !poll.loading.value" class="muted">
    {{ poll.data.value.fresh ? `${poll.data.value.fresh} new event(s).` : 'No new events.' }}
  </p>

  <ApiErrorMessage :error="load.error.value ?? poll.error.value" />
  <p v-if="load.loading.value" class="muted">Loading…</p>
  <p v-else-if="load.data.value && !events.length" class="muted">
    No events{{ filterEvent || filterSince ? ' match these filters' : ' — they start once the survey is launched' }}.
  </p>

  <ol v-else class="timeline">
    <li v-for="event in events" :key="event.id" :class="{ fresh: newIds.has(event.id) }">
      <div class="meta">
        <span class="time">{{ formatTime(event.createdAt) }}</span>
        <span class="type">{{ eventLabels[event.event] ?? event.event }}</span>
        <span class="initiator" :data-initiator="event.initiator">{{ event.initiator === 'system' ? 'automatic' : 'by a user' }}</span>
      </div>
      <p class="text">{{ describe(event) }}</p>
      <JsonPreview :title="`data (#${event.id})`" :value="event.data" />
    </li>
  </ol>
</template>

<style scoped>
.filters { align-items: flex-end; }
.radio { display: inline-flex; align-items: center; gap: 0.35rem; margin-bottom: 0.9rem; font-size: 0.9rem; }
.radio input { width: auto; }
.request { font-size: 0.8rem; }
.timeline { list-style: none; padding: 0; margin: 0.75rem 0 0; }
.timeline li {
  border-left: 3px solid var(--border);
  padding: 0.35rem 0 0.35rem 0.9rem;
  margin-bottom: 0.4rem;
}
.timeline li.fresh { border-left-color: var(--accent); background: var(--accent-soft); }
.meta { display: flex; gap: 0.6rem; align-items: baseline; flex-wrap: wrap; font-size: 0.8rem; }
.time { color: var(--text-soft); font-variant-numeric: tabular-nums; }
.type { font-weight: 600; }
.initiator { border-radius: 999px; padding: 0 0.5rem; background: var(--border); }
.initiator[data-initiator="system"] { background: var(--warn-bg); }
.text { margin: 0.15rem 0 0; }
.timeline :deep(.json-preview) { margin: 0.2rem 0 0; }
</style>
