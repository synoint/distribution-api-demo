<script setup>
import { useConstants } from '@/composables/useConstants';
import EndpointBadge from '@/components/EndpointBadge.vue';

/**
 * The business-logic narrative of the Distribution API — everything a
 * consumer must understand beyond raw endpoint shapes.
 */
const constants = useConstants();
</script>

<template>
  <div class="page guide">
    <h1>Distribution API — consumer guide</h1>
    <p class="page-intro">
      How the API works end to end. The demo's backend (<code>server/src</code>) implements
      everything described here — each section names the endpoints involved.
    </p>

    <div class="card">
      <h2 style="margin-top: 0">1 · Authentication</h2>
      <p>
        Every request carries your access token in the <code>Access-token</code> header. The token
        (~140 characters) is issued by Syno International when your account is created and is tied
        to invoicing. It cannot be recovered if lost — only reissued — and must be kept secret:
        a leaked key can generate real fieldwork costs.
      </p>
      <p>
        In this demo the key lives only in <code>server/.env</code>; the browser never sees it.
        Auth failures return <code>401</code> with <code>Full authentication is required…</code>
        (missing header), <code>Access token invalid</code> (malformed) or
        <code>Access token incorrect</code> (unknown).
      </p>
    </div>

    <div class="card">
      <h2 style="margin-top: 0">2 · Terminology</h2>
      <table>
        <thead><tr><th>Docs / UI term</th><th>API term</th><th>Meaning</th></tr></thead>
        <tbody>
          <tr>
            <td>Project</td><td><code>sample</code></td>
            <td>Top-level container. Its <code>limit</code> caps completes across ALL its surveys combined — the cost control.</td>
          </tr>
          <tr>
            <td>Survey</td><td><code>subset</code></td>
            <td>One distribution: metadata (LOI, IR, field period, URLs, country, language) + targeting, quotas, providers.</td>
          </tr>
        </tbody>
      </table>
      <p class="muted">
        Limits cascade: project limit ≥ combined survey completes; a survey's limit caps its quotas.
      </p>
    </div>

    <div class="card">
      <h2 style="margin-top: 0">3 · The workflow</h2>
      <ol>
        <li>
          <strong>Look up reference data</strong> — every id used in a survey payload comes from
          <EndpointBadge method="GET" path="/reference/*" />: <code>countryId</code>,
          <code>languageId</code>, <code>regionIds</code> (from the country detail),
          <code>profilingIds</code> (answer ids from the questions list), provider and panel ids.
          See the <RouterLink to="/reference">Reference data</RouterLink> page.
        </li>
        <li>
          <strong>Create a project</strong> — <EndpointBadge method="POST" path="/samples" />
          with <code>{name, limit}</code>.
        </li>
        <li>
          <strong>Create a survey</strong> — <EndpointBadge method="POST" path="/samples/{id}/subsets" />
          with a mandatory <code>Global Quota name</code>, metadata, targeting (<code>countryId</code>, <code>languageId</code>, <code>gender</code>,
          ages, <code>regionIds</code>, <code>profilingIds</code>), quotas and providers.
          The survey starts in <strong>Draft</strong>. Providers are optional — without them,
          defaults are assigned at launch. Only possible while the project is active (409 once it is
          closed or archived).
        </li>
        <li>
          <strong>Choose panels</strong> (optional, Syno) — while the survey is Draft, list the panels
          it may use with <EndpointBadge method="GET" path="/subsets/{id}/providers/{allocationId}/available-panels" />
          and save the ones you want with
          <EndpointBadge method="PATCH" path="/subsets/{id}/providers/{allocationId}" />. See
          <em>Choosing panels</em> below.
        </li>
        <li>
          <strong>Check feasibility</strong> — <EndpointBadge method="GET" path="/subsets/{id}/feasibility" />
          returns achievable completes, estimated CPI and total cost. CPI falls with higher
          incidence rate and rises with longer interviews.
        </li>
        <li>
          <strong>Launch</strong> — <EndpointBadge method="PATCH" path="…/subsets/{id}/status" />
          with <code>{status: 3}</code> (Live). Invitations start going out; fieldwork is billable.
          Or launch carefully with a <strong>soft launch</strong> — collect a small part of the limit
          first, check the data, then continue (see Soft launch below).
        </li>
        <li>
          <strong>Monitor</strong> — poll <EndpointBadge method="GET" path="/subsets/{id}/statistics" />
          and <EndpointBadge method="GET" path="/subsets/{id}/responses" />; adjust limits via
          <EndpointBadge method="PATCH" path="…/subsets/{id}/limit" /> (allowed after launch; the
          floor is the completes already achieved). If a provider's price rises during fieldwork it
          stops collecting until you accept or decline the new price (see Repricing below). To know
          <em>what happened and why</em> (e.g. paused because the limit was reached), read
          <EndpointBadge method="GET" path="/subsets/{id}/events" /> (see Survey activity below).
        </li>
        <li>
          <strong>Reconcile</strong> — correct response statuses via
          <EndpointBadge method="PATCH" path="…/responses/{guid}/status" /> (e.g. reject a complete
          that failed your quality checks), or many at once — up to 500 GUIDs from any survey of the
          project — with <EndpointBadge method="PATCH" path="/samples/{id}/responses/statuses" />.
          The statuses you can set are the ones flagged <code>changeable</code> in
          <EndpointBadge method="GET" path="/reference/response-statuses" />. Rejecting completes is
          capped per company — by default
          at half of the survey's completes (<code>422</code> "Completes rejection limit reached"
          beyond that).
        </li>
        <li>
          <strong>Close</strong> — set <code>{status: 6}</code>. Final: invoicing starts, and the
          API rejects any further change to the survey (limits, providers, modification) with
          <code>409</code>; response status changes are refused with <code>422</code>.
        </li>
        <li>
          <strong>Close the project</strong> — once all fieldwork is done,
          <EndpointBadge method="PATCH" path="/samples/{id}/close" /> closes the whole project in
          one call (see Project lifecycle below), and
          <EndpointBadge method="PATCH" path="/samples/{id}/archive" /> archives it afterwards.
        </li>
      </ol>
    </div>

    <div class="card">
      <h2 style="margin-top: 0">4 · Project lifecycle</h2>
      <p>
        Once fieldwork ends, a project (sample) moves through two further states, one step at a
        time. You drive the transitions with body-less <code>PATCH</code> actions that answer
        <code>{id, closedAt, archivedAt}</code>:
      </p>
      <table>
        <thead><tr><th>Action</th><th>From → to</th><th>Effect</th></tr></thead>
        <tbody>
          <tr>
            <td><EndpointBadge method="PATCH" path="/samples/{id}/close" /></td>
            <td>Active → Closed</td>
            <td>
              Every launched survey is closed (final, invoicing starts); every
              <strong>Draft survey is deleted</strong>.
            </td>
          </tr>
          <tr>
            <td><EndpointBadge method="PATCH" path="/samples/{id}/archive" /></td>
            <td>Closed → Archived</td>
            <td>Statistics are frozen as a snapshot.</td>
          </tr>
          <tr>
            <td><EndpointBadge method="PATCH" path="/samples/{id}/restore" /></td>
            <td>Archived → Closed, Closed → Active</td>
            <td>
              One step back. Surveys stay closed and deleted drafts don't return. Re-activating can
              be refused if your account already has its maximum of active projects.
            </td>
          </tr>
        </tbody>
      </table>
      <p>
        Any step not allowed from the current state (e.g. archiving an active project, restoring an
        active one) is rejected with <code>409 Conflict</code>. Each state has a dedicated read
        endpoint that returns only that cohort:
      </p>
      <table>
        <thead>
          <tr><th>State</th><th>Endpoint</th><th>Meaning</th><th>Statistics</th></tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>Closed</strong></td>
            <td><EndpointBadge method="GET" path="/samples/closed" /></td>
            <td>All surveys closed; invoicing started. No further edits.</td>
            <td>Live (real-time)</td>
          </tr>
          <tr>
            <td><strong>Archived</strong></td>
            <td><EndpointBadge method="GET" path="/samples/archived" /></td>
            <td>Fully archived historical record.</td>
            <td>Snapshot (frozen at archive time)</td>
          </tr>
        </tbody>
      </table>
      <p>
        The closed and archived endpoints are <strong>paginated</strong> (15 per page). Pass
        <code>?page=N</code> and read the <code>meta</code> key in the response:
      </p>
      <pre v-pre><code>GET /samples/closed?page=2
{ "samples": [...], "meta": { "total": 42, "page": 2, "perPage": 15, "pages": 3 } }</code></pre>
      <p>
        While a project is closed or archived the API rejects with <strong>409 Conflict</strong>:
        editing it (<code>PATCH /samples/{id}</code>), adding surveys to it, and changing the
        status or limits of its surveys. The <RouterLink to="/">Projects</RouterLink> page
        demonstrates this live: open a Closed project and submit the edit form to see the
        rejection, or use its lifecycle buttons.
      </p>
      <p class="muted">
        The response includes <code>closedAt</code> (closed and archived) and
        <code>archivedAt</code> (archived only) — timestamp fields not present on the general
        <code>GET /samples</code> collection.
      </p>
    </div>

    <div class="card">
      <h2 style="margin-top: 0">5 · Survey link &amp; GUID</h2>
      <p>
        Your survey's <code>url</code> and <code>testUrl</code> must contain the literal placeholder
        <code>{{ constants?.surveyUrlIdPlaceholder ?? '[ID]' }}</code>. For each panelist entering,
        the API replaces it with the response <strong>GUID</strong> (alphanumeric, ≤ 40 chars).
      </p>
      <p>
        The GUID identifies a <em>response within one survey</em> — the same person gets a different
        GUID in another survey. <strong>Capture and store it on survey entry</strong>: it is the key
        for reconciliation later.
      </p>
    </div>

    <div class="card">
      <h2 style="margin-top: 0">6 · Redirects (your survey → Syno)</h2>
      <p>
        When a respondent finishes — whatever the outcome — your survey must redirect them back to
        Syno. This registers the attempt, drives respondent remuneration and your invoicing.
        Skipping redirects breaks billing.
      </p>
      <table v-if="constants">
        <thead><tr><th>Outcome</th><th>Redirect to</th></tr></thead>
        <tbody>
          <tr><td>Completed the survey</td><td><code>{{ constants.panelistRedirects.complete }}</code></td></tr>
          <tr><td>Screened out</td><td><code>{{ constants.panelistRedirects.screenout }}</code></td></tr>
          <tr><td>Quota already full</td><td><code>{{ constants.panelistRedirects.quotaFull }}</code></td></tr>
          <tr><td>Quality screen-out</td><td><code>{{ constants.panelistRedirects.qualityScreenout }}</code></td></tr>
        </tbody>
      </table>
    </div>

    <div class="card">
      <h2 style="margin-top: 0">7 · Survey lifecycle</h2>
      <p class="muted">
        Status names below come live from <code>GET /reference/statuses</code>.
      </p>
      <table v-if="constants">
        <thead><tr><th>ID</th><th>Status</th><th>Meaning</th></tr></thead>
        <tbody>
          <tr v-for="(label, id) in constants.surveyStatusLabels" :key="id">
            <td>{{ id }}</td><td>{{ label }}</td><td>{{ constants.surveyStatusDescriptions?.[id] }}</td>
          </tr>
        </tbody>
      </table>
      <p class="muted">
        Clients may only SET Live (3), Paused (4) or Closed (6), and only along allowed transitions
        — see <code>SURVEY_STATUS_TRANSITIONS</code> in <code>server/src/distribution/constants.js</code>.
      </p>

      <h3>Soft launch</h3>
      <p>
        Launch a Draft survey for only part of its limit first — a <strong>soft limit</strong> — to
        check the early data (drop-outs, incidence, answers) before committing the whole budget:
      </p>
      <ol>
        <li>
          <EndpointBadge method="PATCH" path="…/subsets/{id}/soft-launch" /> with
          <code>{softLimit: 20}</code> (≥ 1, below the survey limit). The survey goes Live, each
          provider gets its share of the soft limit, and the survey <strong>pauses</strong> once it
          is collected. The answer carries <code>warning</code> (providers skipped at launch, or
          null).
        </li>
        <li>
          Optionally move the cap with
          <EndpointBadge method="PATCH" path="…/subsets/{id}/soft-limit" /> (≥ the completes already
          collected, below the full limit). A survey paused at its soft limit stays paused — set it
          Live to continue up to the new cap.
        </li>
        <li>
          Continue to the full limit with the body-less
          <EndpointBadge method="PATCH" path="…/subsets/{id}/launch-fully" /> (Live or Paused; a
          paused survey goes Live). If a provider fails, the others still continue and the API
          answers <code>422</code> "Could not launch fully: … Launch fully again to retry." —
          calling it again retries only the failed ones.
        </li>
      </ol>
      <p>
        The survey shows the state in <code>isSoftLaunch</code>, <code>softLimit</code> and
        <code>canLaunchFully</code> (true while launching fully is possible, including a retry).
      </p>

      <h3>Survey activity</h3>
      <p>
        <EndpointBadge method="GET" path="/subsets/{id}/events" /> lists what happened to a survey
        since it was launched, newest first: <code>{events: [{id, event, initiator, data,
        createdAt}]}</code>. <code>initiator</code> is <code>user</code> (a request) or
        <code>system</code> (done automatically). Event types: <code>launched</code> (every field as
        launched), <code>launched_fully</code>, <code>status_changed</code> (<code>from</code>,
        <code>to</code> and a <code>reason</code> such as <code>limit_reached</code>,
        <code>soft_limit_reached</code> or <code>providers</code>; null when changed directly),
        <code>limit_changed</code>, <code>soft_limit_changed</code>,
        <code>field_period_changed</code>, <code>name_changed</code>,
        <code>quota_limit_changed</code>, <code>provider_added</code>,
        <code>provider_launched</code>, <code>repricing_accepted</code> and
        <code>repricing_declined</code>. Filter with <code>?event=</code> and
        <code>?since=</code> (ISO 8601, inclusive).
      </p>
      <p>
        <strong>Polling:</strong> ask for the events since the newest <code>createdAt</code> you
        have and skip the ids you already know — <code>since</code> is inclusive, so the last event
        comes back again. The survey's <em>Activity</em> tab does exactly this.
      </p>
    </div>

    <div class="card">
      <h2 style="margin-top: 0">8 · Quotas</h2>
      <p>
        A quota targets quantity (limit) by gender, age range, regions and profiling answers.
        Two modes when creating a survey:
      </p>
      <ul>
        <li>
          <strong>Automatic</strong> (recommended) — send <code>globalQuotaGroups: []</code>; the
          API builds one group per targeting dimension. Groups combine cumulatively (AND): a
          respondent must match every group.
        </li>
        <li>
          <strong>Custom</strong> — define groups yourself. Constraints (422 on violation): across
          groups only one may target regions, one gender, one age; within a group no two quotas may
          share a gender or overlap age ranges, and all must use the same targeting properties.
        </li>
      </ul>
      <p>
        Editing while in <strong>Draft</strong>: a survey modify (<code>PATCH …/subsets/{id}</code>)
        REPLACES quotas — include an existing <code>id</code> to update, omit <code>id</code> to
        create, omit the object to delete.
      </p>
      <p>
        Changing <strong>limits</strong> (allowed after launch, until Closed) via
        <code>PATCH …/subsets/{id}/limit</code>:
      </p>
      <ul>
        <li>Each quota carries its <em>own</em> limit — quotas can differ (e.g. Male 6 / Female 4).</li>
        <li>The payload must always contain the FULL structure: every group with every quota.</li>
        <li>Within each group the quota limits must <strong>sum to the survey limit</strong> (each group fully partitions it).</li>
        <li>After launch the floor is the completes already achieved; limits can never be 0.</li>
      </ul>
    </div>

    <div class="card">
      <h2 style="margin-top: 0">9 · Providers &amp; costs</h2>
      <p>
        Providers are sample marketplaces differing in country coverage and pricing. Allocate the
        survey limit across them with percentages totalling 100; optionally narrow fieldwork to
        specific <em>panels</em> (dedicated panelist pools, only for providers with
        <code>supportsPanelSelection</code> — see <em>Choosing panels</em> below).
      </p>
      <p>
        Manage the allocation of an existing survey with
        <EndpointBadge method="POST" path="/subsets/{id}/providers" /> (until the survey is Closed;
        the provider must support the survey's country and language, and <code>percentage</code>
        falls back to a default share when omitted) and
        <EndpointBadge method="DELETE" path="/subsets/{id}/providers/{allocationId}" /> (only while
        Draft). A survey without providers gets defaults assigned when it is launched; at launch,
        default providers that can't field the survey's country/language are skipped (the survey
        then carries a <code>warning</code>), while a provider <em>you</em> chose that can't field
        it makes the launch fail with <code>422</code>. Creating or modifying a survey also answers
        with a <code>warning</code> (null, or which providers don't support the country/language).
      </p>
      <p>
        Every <code>/subsets/{id}/providers/{allocationId}</code> route takes the
        <strong>allocation's own <code>id</code></strong> — the <code>id</code> of an entry in
        <EndpointBadge method="GET" path="/subsets/{id}/providers" /> (collection key
        <code>subsetProviders</code>) or of the <code>POST</code> response — never the provider id.
        That includes <EndpointBadge method="GET" path="/subsets/{id}/providers/{allocationId}" />:
        it used to take the provider id, which is deprecated (sunset 13 Nov 2026; such responses
        carry <code>Deprecation</code> and <code>Sunset</code> headers). The collection returns
        only public fields: <code>id</code>, <code>provider</code>, <code>percentage</code>,
        <code>panelIds</code>, the CPI fields, <code>linkTemplate</code> /
        <code>testLinkTemplate</code> and the read-only status fields.
      </p>
      <h3>Choosing panels</h3>
      <p>
        Providers with panel selection (currently Syno) can be limited to specific panels, each
        priced separately. Which panels a survey may use depends on your account and on the
        survey's country, LOI and IR, so the list is per survey and only exists once the survey
        and its provider do:
      </p>
      <ol>
        <li>
          <strong>Add the provider</strong> —
          <EndpointBadge method="POST" path="/subsets/{id}/providers" /> with
          <code>{provider}</code> (or include it when creating the survey). Note the
          <code>id</code> of the new allocation.
        </li>
        <li>
          <strong>Get its available panels</strong> —
          <EndpointBadge method="GET" path="/subsets/{id}/providers/{allocationId}/available-panels" />
          answers <code>{panelGroups: [{title, panels: [{id, name, cpi, currency, selected}]}]}</code>.
          <code>cpi</code> is that panel's price per complete for this survey, in your account's
          currency; <code>selected</code> marks panels already saved. Providers without panel
          selection answer <code>400</code>.
        </li>
        <li>
          <strong>Save the chosen ones</strong> —
          <EndpointBadge method="PATCH" path="/subsets/{id}/providers/{allocationId}" /> with
          <code>{panelIds: [41, 764]}</code> (the panels' <code>id</code>s; <code>[]</code> clears
          the choice so all panels are used). Answers <code>204</code>; the provider's CPI is
          re-estimated for the new selection. The same call also updates
          <code>percentage</code> and the per-provider links <code>linkTemplate</code> /
          <code>testLinkTemplate</code>. Only while the survey is <strong>Draft</strong>
          (<code>409</code> otherwise).
        </li>
      </ol>
      <pre v-pre><code>PATCH /subsets/151/providers/88
Content-Type: application/merge-patch+json

{ "panelIds": [41, 764] }</code></pre>
      <p>
        <code>panelIds</code> must come from the available-panels list — on <code>PATCH</code>,
        on <code>POST …/providers</code> and in a survey's <code>providers[]</code>. Anything else
        is rejected with <code>422</code> (see Errors below). Panels saved earlier may stay even
        if they have since left the list. In this demo, a survey's <em>Providers</em> tab walks
        through the whole flow.
      </p>
      <p>
        Cost per interview is not fixed: it decreases with a higher incidence rate and increases
        with a longer interview. Estimate before launching with the feasibility endpoint
        (<code>feasible</code>, <code>estimatedCpi</code>, <code>estimatedCost</code>, plus a
        per-allocation breakdown and <code>pricedProviderCount</code> /
        <code>totalProviderCount</code> — when not every provider is included yet, the estimate
        may still change) and track the
        accrued total in <code>statistics.currentCost</code> during fieldwork. All prices are in
        your company's currency: CPIs come as numbers with a <code>currency</code> field
        (repricings, responses, available panels), totals as strings with the currency appended
        (<code>"12.5EUR"</code> — <code>estimatedCpi</code>, <code>estimatedCost</code>,
        <code>currentCost</code>). Each response also carries its own <code>cpi</code>. For commercial terms
        and provider pricing, contact your Syno International representative.
      </p>
      <h3>Repricing</h3>
      <p>
        During fieldwork the CPI of a launched provider is re-evaluated from the survey's actual
        LOI and incidence rate. When it rises, that provider <strong>stops collecting</strong> —
        its read-only <code>status</code> becomes Halted, <code>statusReason</code> is
        <code>repricing_pending</code> and <code>pendingRepricing</code> carries
        <code>{id, currentCpi, newCpi, currency, createdAt}</code> (visible in
        <EndpointBadge method="GET" path="/subsets/{id}/providers" /> and on the survey). Other
        providers keep collecting; the survey pauses only if it was the last one collecting.
      </p>
      <p>
        List the history with <EndpointBadge method="GET" path="/subsets/{id}/repricings" />
        (newest first, optional <code>?status=pending|accepted|declined|superseded</code>), then
        decide with the body-less
        <EndpointBadge method="PATCH" path="/subsets/{id}/repricings/{repricingId}/accept" /> (the
        provider resumes at the new CPI) or
        <EndpointBadge method="PATCH" path="/subsets/{id}/repricings/{repricingId}/decline" /> (it
        stops for good). Only the pending repricing can be decided: one already decided, replaced
        by a newer price (<em>superseded</em>) or on a Closed survey answers <code>409</code>.
        Closing the survey declines any pending repricing.
      </p>
    </div>

    <div class="card">
      <h2 style="margin-top: 0">10 · Errors</h2>
      <p>
        The API is a standard JSON REST API: errors come back as JSON with the appropriate HTTP
        status code. Validation failures (422) include a <code>detail</code> message and a
        <code>violations</code> array naming each invalid field; auth failures (401) carry a
        <code>message</code>. The demo backend passes these through unchanged
        (<code>source: "distribution-api"</code>) so you always see the API's own response.
      </p>
      <p>Panel errors to handle when saving <code>panelIds</code>:</p>
      <table>
        <thead><tr><th>Status</th><th><code>detail</code></th><th>Meaning · what to do</th></tr></thead>
        <tbody>
          <tr>
            <td><code>422</code></td>
            <td><code>Panels are not available for this subset: 41, 764.</code></td>
            <td>The listed panels are not in the survey's available-panels list. Reload the list and pick again.</td>
          </tr>
          <tr>
            <td><code>422</code></td>
            <td><code>Panels are not available for distribution: 41.</code></td>
            <td>The provider no longer offers these panels. Unselect them.</td>
          </tr>
          <tr>
            <td><code>422</code></td>
            <td><code>Panel IDs must be positive integers.</code></td>
            <td>Send numeric panel <code>id</code>s only.</td>
          </tr>
          <tr>
            <td><code>400</code></td>
            <td><code>Panel selection is not available for this provider.</code></td>
            <td>Available panels requested for a provider without panel selection. Leave <code>panelIds</code> empty for it.</td>
          </tr>
          <tr>
            <td><code>409</code></td>
            <td><code>Providers can only be updated on a not-launched subset.</code></td>
            <td><code>PATCH …/providers/{allocationId}</code> on a launched survey. Panels are fixed after launch.</td>
          </tr>
        </tbody>
      </table>
      <p class="muted">
        The demo turns these into plain messages that name the rejected panels — see
        <code>client/src/api/errors.js</code>.
      </p>
    </div>
  </div>
</template>

<style scoped>
.guide ol li, .guide ul li { margin: 0.45rem 0; }
</style>
