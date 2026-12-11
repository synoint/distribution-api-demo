<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute } from 'vue-router';
import { api } from '@/api';
import { useAsync } from '@/composables/useAsync';
import { useConstants } from '@/composables/useConstants';
import EndpointBadge from '@/components/EndpointBadge.vue';
import StatusBadge from '@/components/StatusBadge.vue';
import StatsGrid from '@/components/StatsGrid.vue';
import JsonPreview from '@/components/JsonPreview.vue';
import ConfirmDialog from '@/components/ConfirmDialog.vue';
import TestModeDisclaimer from '@/components/TestModeDisclaimer.vue';
import ApiErrorMessage from '@/components/ApiErrorMessage.vue';
import PanelPickerDialog from '@/components/PanelPickerDialog.vue';
import ResponsesPanel from '@/components/ResponsesPanel.vue';
import SoftLaunchPanel from '@/components/SoftLaunchPanel.vue';
import SurveyEvents from '@/components/SurveyEvents.vue';

/**
 * Survey (subset) detail — lifecycle, quotas, providers, responses,
 * statistics. Each tab is annotated with the endpoints it uses.
 */
const props = defineProps({
  sampleId: { type: String, required: true },
  subsetId: { type: String, required: true },
});
const constants = useConstants();
// Set when opened from a closed/archived project: the API then rejects
// status and limit changes for every survey of that project (409).
const route = useRoute();
const projectState = route.query.project;

const TABS = ['Overview', 'Status', 'Quotas', 'Providers', 'Repricing', 'Responses', 'Activity', 'Statistics'];
const tab = ref('Overview');

const survey = useAsync(() => api.get(`/samples/${props.sampleId}/subsets/${props.subsetId}`));
const feasibility = useAsync(() => api.get(`/subsets/${props.subsetId}/feasibility`));
// The provider catalog names providers in the repricing banner and tables.
// `?tab=Providers` (e.g. right after creating a survey) opens that tab.
onMounted(() => {
  survey.run();
  providerCatalog.run();
  if (TABS.includes(route.query.tab)) openTab(route.query.tab);
});

// Closed is final: the API rejects limit, provider and response-status
// changes on a closed survey, so the UI doesn't offer them.
const isClosed = computed(
  () => survey.data.value?.status === constants.value?.surveyStatus?.CLOSED,
);
// Limits are frozen once the survey is Stopped (5) or Closed (6).
const limitsLocked = computed(() =>
  [constants.value?.surveyStatus?.STOPPED, constants.value?.surveyStatus?.CLOSED]
    .includes(survey.data.value?.status));
const isDraft = computed(
  () => survey.data.value?.status === constants.value?.surveyStatus?.DRAFT,
);

/* ---------- Status tab ---------- */
// Transitions allowed FROM the current status, intersected with what a
// client may SET at all ([3 Live, 4 Paused, 6 Closed]).
const statusOptions = computed(() => {
  if (!constants.value || !survey.data.value) return [];
  const fromCurrent = constants.value.surveyStatusTransitions[survey.data.value.status] ?? [];
  return fromCurrent.filter((status) => constants.value.settableSurveyStatuses.includes(status));
});
const pendingStatus = ref(null);
const statusDialog = ref(null);
const changeStatus = useAsync(async () => {
  const result = await api.patch(
    `/samples/${props.sampleId}/subsets/${props.subsetId}/status`,
    { status: pendingStatus.value },
  );
  await survey.run();
  return result;
});
function askStatus(status) {
  pendingStatus.value = status;
  statusDialog.value.open();
}

/* ---------- Quotas tab ---------- */
const quotaGroups = useAsync(() => api.get(`/subsets/${props.subsetId}/global-quota-groups`));
const quotasByGroup = ref({});
async function loadQuotas(groupId) {
  quotasByGroup.value[groupId] = await api.get(`/global-quota-groups/${groupId}/global-quotas`);
}
async function loadAllQuotas() {
  await quotaGroups.run();
  await Promise.all(
    (quotaGroups.data.value?.globalQuotaGroups ?? []).map((group) => loadQuotas(group.id)),
  );
}

/**
 * PATCH …/subsets/{id}/limit — limits are edited PER QUOTA (each quota
 * carries its own limit), but the API requires the FULL structure on every
 * call: all groups with all their quotas (anything omitted is deleted), and
 * within each group the quota limits must sum to the survey limit.
 * The inputs below bind straight to the loaded quota data; Apply sends it.
 */
const newLimit = ref(null);
const groupSum = (groupId) =>
  (quotasByGroup.value[groupId]?.globalQuotas ?? [])
    .reduce((sum, quota) => sum + Number(quota.limit || 0), 0);
const sumsValid = computed(() =>
  (quotaGroups.data.value?.globalQuotaGroups ?? [])
    .every((group) => groupSum(group.id) === Number(newLimit.value)));

const changeLimit = useAsync(async () => {
  const groups = quotaGroups.data.value?.globalQuotaGroups ?? [];
  const result = await api.patch(`/samples/${props.sampleId}/subsets/${props.subsetId}/limit`, {
    limit: Number(newLimit.value),
    globalQuotaGroups: groups.map((group) => ({
      id: group.id,
      globalQuotas: quotasByGroup.value[group.id].globalQuotas.map((quota) => ({
        id: quota.id,
        limit: Number(quota.limit),
      })),
    })),
  });
  // Reload the survey and all quota data so the tab reflects the values the
  // API actually stored.
  await survey.run();
  await loadAllQuotas();
  return result;
});

/* ---------- Providers tab ---------- */
const providerAllocation = useAsync(() => api.get(`/subsets/${props.subsetId}/providers`));
const providerCatalog = useAsync(() => api.get('/reference/providers'));
const providerName = (id) =>
  providerCatalog.data.value?.providers?.find((provider) => provider.id === id)?.name ?? `#${id}`;
// Only providers flagged `supportsPanelSelection` (currently Syno) have an
// available-panels list.
const supportsPanelSelection = (id) =>
  providerCatalog.data.value?.providers?.find((provider) => provider.id === id)?.supportsPanelSelection ?? false;
// Each provider can be allocated once per survey.
const addableProviders = computed(() => {
  const taken = new Set((providerAllocation.data.value?.subsetProviders ?? []).map((a) => a.provider));
  return (providerCatalog.data.value?.providers ?? []).filter((provider) => !taken.has(provider.id));
});

/**
 * POST /subsets/{id}/providers — `percentage` is optional: left empty, the
 * API applies a default share.
 */
const newAllocation = reactive({ provider: null, percentage: '' });
const addProvider = useAsync(async () => {
  const body = { provider: Number(newAllocation.provider) };
  if (newAllocation.percentage !== '') body.percentage = Number(newAllocation.percentage);
  const created = await api.post(`/subsets/${props.subsetId}/providers`, body);
  newAllocation.provider = null;
  newAllocation.percentage = '';
  await providerAllocation.run();
  return created;
});

/**
 * GET /subsets/{id}/providers/{allocationId} — one allocation, addressed by
 * its own `id` (the provider id was accepted until 13 Nov 2026; deprecated).
 */
const providerDetail = useAsync((allocation) =>
  api.get(`/subsets/${props.subsetId}/providers/${allocation.id}`));

/**
 * Panels: GET …/providers/{allocationId}/available-panels lists what this
 * survey may use (with CPI), PATCH …/providers/{allocationId} saves the
 * choice. The dialog does both; the table reloads after a save.
 */
const panelPicker = ref(null);
const panelsSaved = ref(null);
function choosePanels(allocation) {
  panelsSaved.value = null;
  panelPicker.value.open(allocation);
}
async function onPanelsSaved(saved) {
  panelsSaved.value = saved;
  await providerAllocation.run();
}

/**
 * DELETE /subsets/{id}/providers/{allocationId} — Draft only. Addressed by
 * the allocation's own `id`, not the provider id.
 */
const pendingRemoval = ref(null);
const removeDialog = ref(null);
function askRemove(allocation) {
  pendingRemoval.value = allocation;
  removeDialog.value.open();
}
const removeProvider = useAsync(async () => {
  await api.delete(`/subsets/${props.subsetId}/providers/${pendingRemoval.value.id}`);
  await providerAllocation.run();
  return { removed: pendingRemoval.value };
});

/* ---------- Repricing tab ---------- */
// Every provider on the survey resource carries a read-only
// `pendingRepricing` ({id, currentCpi, newCpi, currency, createdAt} or null) — enough
// to flag a waiting decision without calling the repricings endpoint.
const pendingProviders = computed(() =>
  (survey.data.value?.providers ?? []).filter((provider) => provider.pendingRepricing));

const repricingFilter = ref('');
const repricings = useAsync(() => api.get(
  `/subsets/${props.subsetId}/repricings${repricingFilter.value ? `?status=${repricingFilter.value}` : ''}`,
));

/**
 * PATCH /subsets/{id}/repricings/{repricingId}/accept|decline — body-less.
 * Only a `pending` repricing can be decided (409 otherwise, also once the
 * survey is Closed). The provider's status and the survey's status are
 * re-derived upstream, so reload everything that shows them.
 */
const pendingDecision = ref(null); // {repricing, action: 'accept' | 'decline'}
const decisionDialog = ref(null);
function askDecision(repricing, action) {
  pendingDecision.value = { repricing, action };
  decisionDialog.value.open();
}
const decide = useAsync(async () => {
  const { repricing, action } = pendingDecision.value;
  const result = await api.patch(`/subsets/${props.subsetId}/repricings/${repricing.id}/${action}`);
  await Promise.all([
    repricings.run(),
    survey.run(),
    providerAllocation.data.value ? providerAllocation.run() : null,
  ]);
  return result;
});

/* Responses (incl. bulk reconciliation) → ResponsesPanel; activity → SurveyEvents. */

/* ---------- Statistics tab ---------- */
const stats = useAsync(() => api.get(`/subsets/${props.subsetId}/statistics`));

function openTab(next) {
  tab.value = next;
  if (next === 'Quotas' && !quotaGroups.data.value) {
    newLimit.value ??= survey.data.value?.limit;
    loadAllQuotas();
  }
  if (next === 'Providers' && !providerAllocation.data.value) {
    providerAllocation.run();
  }
  if (next === 'Repricing') repricings.run();
  if (next === 'Statistics') stats.run();
}
</script>

<template>
  <div class="page">
    <p><RouterLink :to="{ name: 'project-detail', params: { sampleId } }">← Back to project</RouterLink></p>

    <!-- Only on first load: reloads keep the page (and open panels) in place. -->
    <p v-if="survey.loading.value && !survey.data.value" class="muted">Loading survey…</p>
    <p v-else-if="survey.error.value && !survey.data.value" class="error-text">{{ survey.error.value.message }}</p>

    <template v-else-if="survey.data.value">
      <div class="spread">
        <h1>{{ survey.data.value.name }} <span class="muted">— survey #{{ survey.data.value.id }} (subset)</span></h1>
        <StatusBadge :status="survey.data.value.status" />
      </div>

      <p v-if="projectState" class="warn-banner">
        The parent project is <strong>{{ projectState }}</strong> — the API rejects status and limit
        changes for its surveys with <code>409</code>.
      </p>

      <p v-if="pendingProviders.length" class="warn-banner">
        <strong>{{ pendingProviders.length }} provider{{ pendingProviders.length > 1 ? 's' : '' }}
        stopped collecting</strong> — a new price awaits your decision
        ({{ pendingProviders.map((p) => providerName(p.provider)).join(', ') }}).
        <a href="#" @click.prevent="openTab('Repricing')">Review in the Repricing tab →</a>
      </p>

      <nav class="tabs">
        <button
          v-for="name in TABS"
          :key="name"
          class="secondary"
          :class="{ active: tab === name }"
          @click="openTab(name)"
        >{{ name }}</button>
      </nav>

      <!-- Overview -->
      <div v-if="tab === 'Overview'" class="card">
        <EndpointBadge method="GET" path="/samples/{sampleId}/subsets/{id}" />
        <dl class="props">
          <dt>Name</dt><dd>{{ survey.data.value.name }}</dd>
          <dt>Created</dt><dd>{{ survey.data.value.createdAt ?? '—' }}</dd>
          <dt>Limit</dt><dd>{{ survey.data.value.limit }}</dd>
          <template v-if="survey.data.value.isSoftLaunch">
            <dt>Soft limit</dt><dd>{{ survey.data.value.softLimit }} <span class="muted">(soft-launched — see the Status tab)</span></dd>
          </template>
          <dt>Field period</dt><dd>{{ survey.data.value.fieldPeriod }} days</dd>
          <dt>Country</dt><dd>{{ survey.data.value.countryId }}</dd>
          <dt>Language</dt><dd>{{ survey.data.value.languageId }}</dd>
          <dt>LOI</dt><dd>{{ survey.data.value.loi }}</dd>
          <dt>IR</dt><dd>{{ survey.data.value.ir }}%</dd>
          <dt>Live URL</dt><dd>{{ survey.data.value.url }}</dd>
          <dt>Test URL</dt><dd>{{ survey.data.value.testUrl }}</dd>
          <dt>Gender</dt><dd>{{ constants?.genderLabels[survey.data.value.gender] ?? survey.data.value.gender ?? '—' }}</dd>
          <dt>Age</dt><dd>{{ survey.data.value.minAge ?? 'any' }}–{{ survey.data.value.maxAge ?? 'any' }}</dd>
          <dt>Regions</dt><dd>{{ survey.data.value.regionIds?.join(', ') || 'nationwide' }}</dd>
          <dt>Profiling</dt><dd>{{ survey.data.value.profilingIds?.join(', ') || '—' }}</dd>
        </dl>

        <h3>Feasibility <span class="muted">(pre-launch cost estimate)</span></h3>
        <EndpointBadge method="GET" path="/subsets/{id}/feasibility" />
        <button class="secondary" :disabled="feasibility.loading.value" @click="feasibility.run">
          {{ feasibility.loading.value ? 'Calculating…' : 'Run feasibility check' }}
        </button>
        <p v-if="feasibility.error.value" class="error-text">{{ feasibility.error.value.message }}</p>
        <dl v-if="feasibility.data.value" class="props">
          <dt>Feasible completes</dt><dd>{{ feasibility.data.value.feasible }}</dd>
          <dt>Estimated CPI</dt><dd>{{ feasibility.data.value.estimatedCpi }}</dd>
          <dt>Estimated cost</dt><dd>{{ feasibility.data.value.estimatedCost }}</dd>
          <template v-if="feasibility.data.value.totalProviderCount">
            <dt>Priced providers</dt>
            <dd>
              {{ feasibility.data.value.pricedProviderCount }} of {{ feasibility.data.value.totalProviderCount }}
              <span
                v-if="feasibility.data.value.pricedProviderCount < feasibility.data.value.totalProviderCount"
                class="muted"
              >— not all providers are included in the estimate yet, so it may change</span>
            </dd>
          </template>
        </dl>
        <template v-if="Object.keys(feasibility.data.value?.providers ?? {}).length">
          <p class="muted">Per-allocation breakdown (keyed by allocation id — see the Providers tab):</p>
          <table>
            <thead><tr><th>Allocation ID</th><th>Est. completes</th><th>Est. CPI</th><th>Est. cost</th></tr></thead>
            <tbody>
              <tr v-for="(estimate, allocationId) in feasibility.data.value.providers" :key="allocationId">
                <td>{{ allocationId }}</td>
                <td>{{ estimate.estimatedCompletes }}</td>
                <td>{{ estimate.estimatedCpi }}</td>
                <td>{{ estimate.estimatedCost }}</td>
              </tr>
            </tbody>
          </table>
        </template>

        <JsonPreview title="Full survey resource" :value="survey.data.value" />
      </div>

      <!-- Status -->
      <div v-if="tab === 'Status'" class="card">
        <EndpointBadge method="PATCH" path="/samples/{sampleId}/subsets/{id}/status" />
        <p class="muted">
          Lifecycle: Draft → Live (or a capped <em>soft launch</em>, below) → (Paused ⇄ Live) →
          Stopped/Closed. A client may only set
          <strong>Live (3)</strong>, <strong>Paused (4)</strong> or <strong>Closed (6)</strong>.
          The survey also pauses automatically (limit reached, or its providers halted on low
          incidence or a pending repricing) — resume with Live. Closed is final and starts
          invoicing. On launch, every provider <em>you</em> chose must support the survey's
          country/language (<code>422</code> otherwise); default providers that can't are skipped
          (<code>422</code> only if none can). Going Live is also refused while the survey or
          project limit is already reached.
        </p>
        <p v-if="!statusOptions.length" class="muted">
          No transitions available from the current status.
        </p>
        <div class="row">
          <button
            v-for="status in statusOptions"
            :key="status"
            :class="{ danger: status === constants?.surveyStatus.LIVE }"
            @click="askStatus(status)"
          >
            Set {{ constants?.surveyStatusLabels[status] }}
          </button>
        </div>
        <p v-if="changeStatus.error.value" class="error-text">{{ changeStatus.error.value.message }}</p>
        <JsonPreview v-if="changeStatus.data.value" title="Response from PATCH …/status" :value="changeStatus.data.value" />

        <ConfirmDialog
          ref="statusDialog"
          :title="`Set survey to ${constants?.surveyStatusLabels[pendingStatus] ?? ''}?`"
          :confirm-label="`Yes, set ${constants?.surveyStatusLabels[pendingStatus] ?? ''}`"
          :danger="pendingStatus === constants?.surveyStatus.LIVE"
          @confirm="changeStatus.run"
        >
          <p v-if="pendingStatus === constants?.surveyStatus.LIVE">
            <strong>This launches real fieldwork on the production platform — panelists will be
            invited and every complete is billable.</strong>
          </p>
          <p v-else-if="pendingStatus === constants?.surveyStatus.CLOSED">
            Closing is final: fieldwork ends, invoicing starts, and response statuses can no longer
            be changed.
          </p>
          <p v-else>Invitations stop while the survey is paused; resume any time with Live.</p>
        </ConfirmDialog>

        <SoftLaunchPanel
          v-if="!isClosed"
          :sample-id="sampleId"
          :subset-id="subsetId"
          :survey="survey.data.value"
          @changed="survey.run"
        />
      </div>

      <!-- Quotas -->
      <div v-if="tab === 'Quotas'" class="card">
        <EndpointBadge method="GET" path="/subsets/{id}/global-quota-groups" />
        <EndpointBadge method="GET" path="/global-quota-groups/{groupId}/global-quotas" />
        <p class="muted">
          Groups combine cumulatively (AND). Limits are edited <strong>per quota</strong> — type
          directly into the Limit column. Rules enforced by the API: every call to
          <code>PATCH …/subsets/{id}/limit</code> must include all groups with all their quotas,
          each group's quota limits must sum to the survey limit, and after launch the floor is
          the completes already achieved.
        </p>

        <p v-if="limitsLocked" class="muted">
          This survey is <strong>{{ constants?.surveyStatusLabels[survey.data.value.status] }}</strong>
          — limits can no longer be changed (the API rejects the request with 409).
        </p>
        <form v-else class="row" @submit.prevent="changeLimit.run">
          <label class="field"><span>Survey limit</span>
            <input v-model="newLimit" type="number" min="1" required style="max-width: 9rem" />
          </label>
          <button :disabled="changeLimit.loading.value || !sumsValid">
            <span style="font-weight: 600">Apply via PATCH …/limit</span>
          </button>
        </form>
        <p v-if="!limitsLocked && !sumsValid" class="error-text">
          Each group's quota limits must sum to the survey limit ({{ newLimit }}).
        </p>
        <p v-if="changeLimit.error.value" class="error-text">{{ changeLimit.error.value.message }}</p>
        <JsonPreview v-if="changeLimit.data.value" title="Response from PATCH …/limit" :value="changeLimit.data.value" />

        <p v-if="quotaGroups.loading.value" class="muted">Loading…</p>
        <div v-for="group in quotaGroups.data.value?.globalQuotaGroups ?? []" :key="group.id">
          <h3>
            {{ group.name }} <span class="muted">#{{ group.id }}</span>
            <span class="muted" :class="{ 'error-text': groupSum(group.id) !== Number(newLimit) }" style="margin-left: 0.6rem">
              Σ {{ groupSum(group.id) }} / {{ newLimit }}
            </span>
          </h3>
          <table v-if="quotasByGroup[group.id]">
            <thead><tr><th>ID</th><th>Name</th><th>Limit</th><th>Gender</th><th>Age</th><th>Regions</th></tr></thead>
            <tbody>
              <tr v-for="quota in quotasByGroup[group.id].globalQuotas" :key="quota.id">
                <td>{{ quota.id }}</td>
                <td>{{ quota.name }}</td>
                <td>
                  <input
                    v-model="quota.limit"
                    type="number"
                    min="1"
                    :disabled="limitsLocked"
                    style="max-width: 6rem"
                  />
                </td>
                <td>{{ quota.gender != null ? constants?.genderLabels[quota.gender] : '—' }}</td>
                <td>{{ quota.ageFrom ?? '—' }}–{{ quota.ageTo ?? '—' }}</td>
                <td>{{ quota.regionIds?.join(', ') || '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Providers -->
      <div v-if="tab === 'Providers'" class="card">
        <EndpointBadge method="GET" path="/subsets/{id}/providers" />
        <EndpointBadge method="POST" path="/subsets/{id}/providers" />
        <EndpointBadge method="GET" path="/subsets/{id}/providers/{allocationId}" />
        <EndpointBadge method="GET" path="/subsets/{id}/providers/{allocationId}/available-panels" />
        <EndpointBadge method="PATCH" path="/subsets/{id}/providers/{allocationId}" />
        <EndpointBadge method="DELETE" path="/subsets/{id}/providers/{allocationId}" />
        <p class="muted">
          <code>status</code>, <code>statusReason</code> and <code>pendingRepricing</code> are
          read-only: they show what each launched provider is doing (empty before launch).
          Providers can be added until the survey is Closed (on a Live survey a new provider starts
          fielding right away) but only <strong>removed while it is Draft</strong>. A survey with no
          providers gets default ones assigned automatically when it is launched.
        </p>
        <p class="muted">
          <strong>Panels</strong> (providers with panel selection, currently Syno): add the provider,
          then <em>Choose panels</em> lists the panels this survey may use with their CPI and saves
          your pick with <code>PATCH</code> — Draft only. Every <code>…/providers/{allocationId}</code>
          route takes the allocation's own <code>id</code>, not the provider id.
        </p>
        <TestModeDisclaimer>
          for test accounts the allocation may differ from what was submitted — non-test providers
          are skipped on creation.
        </TestModeDisclaimer>
        <p v-if="providerAllocation.loading.value" class="muted">Loading…</p>
        <p v-else-if="providerAllocation.error.value" class="error-text">{{ providerAllocation.error.value.message }}</p>
        <!-- Note the upstream collection key: `subsetProviders` -->
        <table v-else-if="providerAllocation.data.value">
          <thead><tr><th>Allocation ID</th><th>Provider</th><th>Percentage</th><th>Panels</th><th>Status</th><th>Reason</th><th></th></tr></thead>
          <tbody>
            <tr v-if="!providerAllocation.data.value.subsetProviders?.length">
              <td colspan="7" class="muted">No providers allocated — defaults will be assigned at launch.</td>
            </tr>
            <tr v-for="alloc in providerAllocation.data.value.subsetProviders" :key="alloc.id ?? alloc.provider">
              <td>{{ alloc.id }}</td>
              <td>{{ providerName(alloc.provider) }} <span class="muted">(id {{ alloc.provider }})</span></td>
              <td>{{ alloc.percentage }}%</td>
              <td>
                <span v-if="alloc.panelIds?.length">{{ alloc.panelIds.join(', ') }}</span>
                <span v-else class="muted" :title="supportsPanelSelection(alloc.provider) ? 'No panels chosen — the provider uses every panel available to this survey' : undefined">
                  {{ supportsPanelSelection(alloc.provider) ? 'all' : '—' }}
                </span>
                <div v-if="supportsPanelSelection(alloc.provider)">
                  <a href="#" @click.prevent="choosePanels(alloc)">{{ isDraft ? 'Choose panels…' : 'View panels…' }}</a>
                </div>
              </td>
              <td>
                <StatusBadge v-if="alloc.status != null" :status="alloc.status" />
                <span v-else class="muted" title="Set once the survey is launched">—</span>
              </td>
              <td>
                <a
                  v-if="alloc.statusReason === 'repricing_pending'"
                  href="#"
                  @click.prevent="openTab('Repricing')"
                >{{ constants?.providerStatusReasonLabels[alloc.statusReason] }}</a>
                <span v-else-if="alloc.statusReason">
                  {{ constants?.providerStatusReasonLabels[alloc.statusReason] ?? alloc.statusReason }}
                </span>
                <span v-else class="muted">—</span>
              </td>
              <td class="actions-cell">
                <button
                  class="secondary"
                  :disabled="providerDetail.loading.value"
                  title="GET /subsets/{id}/providers/{allocationId}"
                  @click="providerDetail.run(alloc).catch(() => {})"
                >Details</button>
                <button
                  class="secondary"
                  :disabled="!isDraft || removeProvider.loading.value"
                  :title="isDraft ? undefined : 'Only possible while the survey is Draft (409 otherwise)'"
                  @click="askRemove(alloc)"
                >Remove</button>
              </td>
            </tr>
          </tbody>
        </table>
        <p v-if="removeProvider.error.value" class="error-text">{{ removeProvider.error.value.message }}</p>
        <p v-if="panelsSaved" class="ok-text">
          ✅ Panels saved for allocation #{{ panelsSaved.allocation.id }}:
          {{ panelsSaved.panelIds.length ? panelsSaved.panelIds.join(', ') : 'none (all panels)' }}.
        </p>
        <ApiErrorMessage :error="providerDetail.error.value" />
        <JsonPreview
          v-if="providerDetail.data.value"
          :title="`Response from GET …/providers/${providerDetail.data.value.id}`"
          :value="providerDetail.data.value"
          open
        />

        <form v-if="!isClosed" class="row" style="margin-top: 1rem" @submit.prevent="addProvider.run">
          <label class="field"><span>Add provider</span>
            <select v-model="newAllocation.provider" required>
              <option v-for="provider in addableProviders" :key="provider.id" :value="provider.id">
                {{ provider.name }} (id {{ provider.id }})
              </option>
            </select>
          </label>
          <label class="field"><span>Percentage (optional)</span>
            <input v-model="newAllocation.percentage" type="number" min="1" max="100" placeholder="default" style="max-width: 8rem" />
          </label>
          <button :disabled="!newAllocation.provider || addProvider.loading.value">Add via POST</button>
        </form>
        <p v-if="!isClosed && providerCatalog.data.value && !addableProviders.length" class="muted">
          Every available provider is already allocated.
        </p>
        <ApiErrorMessage :error="addProvider.error.value" />
        <p
          v-if="addProvider.data.value && isDraft && supportsPanelSelection(addProvider.data.value.provider)
            && panelsSaved?.allocation.id !== addProvider.data.value.id"
        >
          Added. Next step:
          <button class="secondary" type="button" @click="choosePanels(addProvider.data.value)">
            Choose panels for {{ providerName(addProvider.data.value.provider) }}…
          </button>
        </p>
        <JsonPreview v-if="addProvider.data.value" title="Response from POST …/providers (201)" :value="addProvider.data.value" />

        <PanelPickerDialog
          ref="panelPicker"
          :subset-id="subsetId"
          :editable="isDraft"
          :provider-name="providerName"
          @saved="onPanelsSaved"
        />

        <ConfirmDialog
          ref="removeDialog"
          title="Remove this provider?"
          confirm-label="Yes, remove"
          danger
          @confirm="removeProvider.run"
        >
          <p v-if="pendingRemoval">
            Removes allocation <strong>#{{ pendingRemoval.id }}</strong>
            ({{ providerName(pendingRemoval.provider) }}, {{ pendingRemoval.percentage }}%) from this
            survey. Remaining percentages are not rebalanced automatically.
          </p>
        </ConfirmDialog>
        <JsonPreview v-if="providerAllocation.data.value" title="Raw response" :value="providerAllocation.data.value" />
      </div>

      <!-- Repricing -->
      <div v-if="tab === 'Repricing'" class="card">
        <EndpointBadge method="GET" path="/subsets/{id}/repricings" />
        <EndpointBadge method="PATCH" path="/subsets/{id}/repricings/{repricingId}/accept" />
        <EndpointBadge method="PATCH" path="/subsets/{id}/repricings/{repricingId}/decline" />
        <p class="muted">
          As completes come in, Syno re-evaluates each launched provider's CPI from the survey's
          actual LOI and incidence rate. When the price rises, that provider
          <strong>stops collecting</strong> (status Halted, reason <code>repricing_pending</code>)
          until you decide: <strong>accept</strong> and it resumes at the new CPI, or
          <strong>decline</strong> and it stops for good. Other providers keep collecting; the
          survey pauses only if the repriced provider was the last one collecting. Only a
          <code>pending</code> repricing can be decided — a newer price <em>supersedes</em> it, and
          closing the survey declines it (both answer <code>409</code> afterwards).
        </p>

        <div class="spread">
          <label class="field"><span>Status filter (<code>?status=</code>)</span>
            <select v-model="repricingFilter" @change="repricings.run">
              <option value="">all</option>
              <option v-for="status in constants?.repricingStatuses ?? []" :key="status" :value="status">
                {{ status }}
              </option>
            </select>
          </label>
          <button class="secondary" :disabled="repricings.loading.value" @click="repricings.run">Refresh</button>
        </div>

        <p v-if="repricings.loading.value" class="muted">Loading…</p>
        <p v-else-if="repricings.error.value" class="error-text">{{ repricings.error.value.message }}</p>
        <p v-else-if="repricings.data.value && !repricings.data.value.repricings?.length" class="muted">
          No repricings{{ repricingFilter ? ` with status “${repricingFilter}”` : '' }} — prices change
          only for launched providers, once completes come in.
        </p>
        <table v-else-if="repricings.data.value">
          <thead>
            <tr>
              <th>ID</th><th>Provider</th><th>Allocation ID</th><th>Current CPI</th><th>New CPI</th>
              <th>Status</th><th>Created</th><th>Resolved</th><th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="repricing in repricings.data.value.repricings" :key="repricing.id">
              <td>{{ repricing.id }}</td>
              <td>{{ providerName(repricing.provider) }} <span class="muted">(id {{ repricing.provider }})</span></td>
              <td>{{ repricing.subsetProviderId ?? '—' }}</td>
              <td>{{ repricing.currentCpi ?? '—' }} {{ repricing.currentCpi != null ? repricing.currency : '' }}</td>
              <td><strong>{{ repricing.newCpi }} {{ repricing.currency }}</strong></td>
              <td><StatusBadge :status="repricing.status" kind="repricing" /></td>
              <td>{{ repricing.createdAt }}</td>
              <td>{{ repricing.resolvedAt ?? '—' }}</td>
              <td>
                <div v-if="repricing.status === 'pending'" class="row" style="flex-wrap: nowrap">
                  <button
                    :disabled="isClosed || decide.loading.value"
                    :title="isClosed ? 'A Closed survey can no longer decide (409)' : undefined"
                    @click="askDecision(repricing, 'accept')"
                  >Accept</button>
                  <button
                    class="secondary"
                    :disabled="isClosed || decide.loading.value"
                    :title="isClosed ? 'A Closed survey can no longer decide (409)' : undefined"
                    @click="askDecision(repricing, 'decline')"
                  >Decline</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <p v-if="decide.error.value" class="error-text">{{ decide.error.value.message }}</p>
        <JsonPreview
          v-if="decide.data.value"
          title="Response from PATCH …/repricings/{id}/accept|decline"
          :value="decide.data.value"
        />

        <ConfirmDialog
          ref="decisionDialog"
          :title="pendingDecision?.action === 'accept' ? 'Accept the new price?' : 'Decline the new price?'"
          :confirm-label="pendingDecision?.action === 'accept' ? 'Yes, accept' : 'Yes, decline'"
          danger
          @confirm="decide.run"
        >
          <p v-if="pendingDecision?.action === 'accept'">
            <strong>{{ providerName(pendingDecision.repricing.provider) }} resumes collecting at
            CPI {{ pendingDecision.repricing.newCpi }} {{ pendingDecision.repricing.currency }}</strong>
            (currently {{ pendingDecision.repricing.currentCpi ?? '—' }}). Every further complete from
            this provider is billed at the new price.
          </p>
          <p v-else-if="pendingDecision">
            <strong>{{ providerName(pendingDecision.repricing.provider) }} stops collecting for
            good</strong> on this survey. This cannot be undone; other providers are not affected.
          </p>
        </ConfirmDialog>
        <JsonPreview v-if="repricings.data.value" title="Raw response" :value="repricings.data.value" />
      </div>

      <!-- Responses -->
      <div v-if="tab === 'Responses'" class="card">
        <ResponsesPanel :sample-id="sampleId" :subset-id="subsetId" :is-closed="isClosed" />
      </div>

      <!-- Activity -->
      <div v-if="tab === 'Activity'" class="card">
        <SurveyEvents :subset-id="subsetId" :provider-name="providerName" />
      </div>

      <!-- Statistics -->
      <div v-if="tab === 'Statistics'" class="card">
        <div class="spread">
          <EndpointBadge method="GET" path="/subsets/{id}/statistics" />
          <button class="secondary" :disabled="stats.loading.value" @click="stats.run">Refresh</button>
        </div>
        <p v-if="stats.error.value" class="error-text">{{ stats.error.value.message }}</p>
        <StatsGrid v-if="stats.data.value" :stats="stats.data.value" />
      </div>
    </template>
  </div>
</template>

<style scoped>
.warn-banner {
  background: var(--warn-bg);
  border: 1px solid var(--warn-border);
  border-radius: var(--radius);
  padding: 0.75rem 1rem;
  font-size: 0.92rem;
}
.tabs { display: flex; gap: 0.4rem; flex-wrap: wrap; margin: 1rem 0; }
.tabs button.active { background: var(--accent); color: #fff; }
.actions-cell { white-space: nowrap; }
.actions-cell button + button { margin-left: 0.4rem; }
.ok-text { color: var(--ok); }
</style>
