/**
 * Turns Distribution API error responses into messages a person can act on.
 *
 * The API's panel checks answer with plain `detail` strings that list panel
 * ids. This module recognizes them, swaps the ids for panel names where the
 * caller knows them, and says what to do next. Anything it doesn't recognize
 * falls back to the API's own message, so no error is ever hidden.
 *
 *   explainApiError(err, { panelNames: {41: 'Panel A'} })
 *   → {title, message, hint, panelIds, status, detail}
 */

// "Panels are not available for this subset: 41, 764." — new panels outside
// GET /subsets/{id}/providers/{id}/available-panels.
const NOT_FOR_SUBSET = /Panels are not available for this subset: ([\d,\s]+)\.?/;
// "Panels are not available for distribution: 41." — the provider no longer
// offers these panels (or they were deleted).
const NOT_FOR_DISTRIBUTION = /Panels are not available for distribution: ([\d,\s]+)\.?/;

function parseIds(list) {
  return list.split(',').map((id) => Number(id.trim())).filter(Boolean);
}

function nameList(ids, panelNames) {
  return ids.map((id) => (panelNames[id] ? `${panelNames[id]} (id ${id})` : `id ${id}`)).join(', ');
}

/** Every message the API returned: `detail` plus each violation's message. */
function messagesOf(problem, fallback) {
  const messages = [problem?.detail, problem?.message, problem?.title, fallback];
  for (const violation of problem?.violations ?? []) messages.push(violation.message);
  return messages.filter(Boolean);
}

export function explainApiError(err, { panelNames = {} } = {}) {
  const problem = err?.problem ?? null;
  const status = err?.status ?? problem?.status ?? null;
  const detail = problem?.detail ?? err?.message ?? 'Request failed';
  const messages = messagesOf(problem, err?.message);
  const base = { status, detail, panelIds: [] };
  const find = (test) => messages.find((message) => test(message));

  let match = messages.map((m) => m.match(NOT_FOR_SUBSET)).find(Boolean);
  if (match) {
    const panelIds = parseIds(match[1]);
    return {
      ...base,
      panelIds,
      title: panelIds.length > 1 ? 'These panels are not available for this survey' : 'This panel is not available for this survey',
      message: nameList(panelIds, panelNames),
      hint: 'Only panels from the available-panels list can be saved. That list depends on the survey\'s '
        + 'country, LOI and IR, so reload it and pick again.',
    };
  }

  match = messages.map((m) => m.match(NOT_FOR_DISTRIBUTION)).find(Boolean);
  if (match) {
    const panelIds = parseIds(match[1]);
    return {
      ...base,
      panelIds,
      title: panelIds.length > 1 ? 'These panels are no longer offered' : 'This panel is no longer offered',
      message: nameList(panelIds, panelNames),
      hint: 'The provider has stopped offering them for distribution. Unselect them and pick other panels.',
    };
  }

  if (find((m) => m.includes('Panel selection is not available for this provider'))) {
    return {
      ...base,
      title: 'This provider has no panel selection',
      message: 'Only providers with panel selection (currently Syno) have an available-panels list.',
      hint: 'Leave panelIds empty for this provider.',
    };
  }

  if (find((m) => m.includes('Panel IDs must be positive integers'))) {
    return {
      ...base,
      title: 'Invalid panel ids',
      message: 'Panel ids must be positive whole numbers.',
      hint: 'Send the `id` of each panel from the available-panels list.',
    };
  }

  if (find((m) => m.includes('Panel was not found'))) {
    return {
      ...base,
      title: 'Unknown panel',
      message: 'One or more panel ids do not belong to this provider.',
      hint: 'Pick panels from the available-panels list instead of typing ids.',
    };
  }

  if (find((m) => m.includes('Providers can only be updated on a not-launched subset'))) {
    return {
      ...base,
      title: 'The survey is already launched',
      message: 'Panels, percentage and links of a provider can only be changed while the survey is Draft.',
      hint: null,
    };
  }

  return { ...base, title: null, message: detail, hint: null };
}
