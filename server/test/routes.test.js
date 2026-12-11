import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import { DistributionApiError } from '../src/distribution/client.js';
import { appWith, stubApi } from './helpers.js';

describe('reference routes', () => {
  it('proxies collection and single-item lookups', async () => {
    const { app, api } = appWith();
    await request(app).get('/api/reference/countries').expect(200);
    expect(api.get).toHaveBeenLastCalledWith('/reference/countries');

    await request(app).get('/api/reference/countries/7').expect(200);
    expect(api.get).toHaveBeenLastCalledWith('/reference/countries/7');

    await request(app).get('/api/reference/providers/3/countries/1/languages').expect(200);
    expect(api.get).toHaveBeenLastCalledWith('/reference/providers/3/countries/1/languages');

    await request(app).get('/api/reference/countries/7/languages').expect(200);
    expect(api.get).toHaveBeenLastCalledWith('/reference/countries/7/languages');
  });

  it('forwards query params for panels and questions', async () => {
    const { app, api } = appWith();
    await request(app).get('/api/reference/panels?country=1&provider=3').expect(200);
    expect(api.get).toHaveBeenLastCalledWith('/reference/panels', { query: { country: '1', provider: '3' } });

    await request(app).get('/api/reference/questions?countryId=2').expect(200);
    expect(api.get).toHaveBeenLastCalledWith('/reference/questions', { query: { countryId: '2' } });

  });
});

describe('project (sample) routes', () => {
  it('lists, creates (201), reads, patches and reads statistics', async () => {
    const { app, api } = appWith();

    await request(app).get('/api/samples').expect(200);
    expect(api.get).toHaveBeenLastCalledWith('/samples');

    await request(app).post('/api/samples').send({ name: 'Demo', limit: 10 }).expect(201);
    expect(api.post).toHaveBeenLastCalledWith('/samples', { name: 'Demo', limit: 10 });

    await request(app).get('/api/samples/6017').expect(200);
    expect(api.get).toHaveBeenLastCalledWith('/samples/6017');

    await request(app).patch('/api/samples/6017').send({ limit: 12 }).expect(200);
    expect(api.patch).toHaveBeenLastCalledWith('/samples/6017', { limit: 12 });

    await request(app).get('/api/samples/6017/statistics').expect(200);
    expect(api.get).toHaveBeenLastCalledWith('/samples/6017/statistics');
  });
});

describe('project lifecycle action routes', () => {
  it.each(['close', 'archive', 'restore'])('proxies PATCH /samples/{id}/%s without a body', async (action) => {
    const { app, api } = appWith();
    await request(app).patch(`/api/samples/6017/${action}`).expect(200);
    expect(api.patch).toHaveBeenLastCalledWith(`/samples/6017/${action}`);
  });

  it('passes an upstream 409 through unchanged', async () => {
    const problem = { status: 409, detail: 'Sample "X" must be closed before it can be archived.' };
    const { app } = appWith(stubApi({
      patch: vi.fn().mockRejectedValue(new DistributionApiError(409, problem)),
    }));
    const res = await request(app).patch('/api/samples/6017/archive');
    expect(res.status).toBe(409);
    expect(res.body.detail).toBe(problem.detail);
  });
});

describe('project status collection routes', () => {
  it('proxies closed and archived endpoints and forwards page param', async () => {
    const { app, api } = appWith();

    await request(app).get('/api/samples/closed').expect(200);
    expect(api.get).toHaveBeenLastCalledWith('/samples/closed', { query: { page: undefined } });

    await request(app).get('/api/samples/closed?page=2').expect(200);
    expect(api.get).toHaveBeenLastCalledWith('/samples/closed', { query: { page: '2' } });

    await request(app).get('/api/samples/archived').expect(200);
    expect(api.get).toHaveBeenLastCalledWith('/samples/archived', { query: { page: undefined } });

    await request(app).get('/api/samples/archived?page=3').expect(200);
    expect(api.get).toHaveBeenLastCalledWith('/samples/archived', { query: { page: '3' } });
  });
});

describe('survey (subset) routes', () => {
  it('lists, creates (201), reads, modifies and changes limits', async () => {
    const { app, api } = appWith();

    await request(app).get('/api/samples/1/subsets').expect(200);
    expect(api.get).toHaveBeenLastCalledWith('/samples/1/subsets');

    const body = { limit: 100, countryId: 1 };
    await request(app).post('/api/samples/1/subsets').send(body).expect(201);
    expect(api.post).toHaveBeenLastCalledWith('/samples/1/subsets', body);

    await request(app).get('/api/samples/1/subsets/151').expect(200);
    expect(api.get).toHaveBeenLastCalledWith('/samples/1/subsets/151');

    await request(app).patch('/api/samples/1/subsets/151').send({ ir: 80 }).expect(200);
    expect(api.patch).toHaveBeenLastCalledWith('/samples/1/subsets/151', { ir: 80 });

    const limits = { limit: 120, globalQuotaGroups: [] };
    await request(app).patch('/api/samples/1/subsets/151/limit').send(limits).expect(200);
    expect(api.patch).toHaveBeenLastCalledWith('/samples/1/subsets/151/limit', limits);
  });

  it('accepts only settable statuses (3, 4, 6) and rejects others locally', async () => {
    const { app, api } = appWith();

    await request(app).patch('/api/samples/1/subsets/151/status').send({ status: 4 }).expect(200);
    expect(api.patch).toHaveBeenLastCalledWith('/samples/1/subsets/151/status', { status: 4 });

    const res = await request(app).patch('/api/samples/1/subsets/151/status').send({ status: 99 });
    expect(res.status).toBe(400);
    expect(res.body.detail).toContain('3, 4, 6');
    expect(api.patch).toHaveBeenCalledTimes(1); // upstream not called for invalid input
  });
});

describe('survey provider routes', () => {
  it('lists, adds (201) and reads allocations', async () => {
    const { app, api } = appWith();

    await request(app).get('/api/subsets/151/providers').expect(200);
    expect(api.get).toHaveBeenLastCalledWith('/subsets/151/providers');

    const body = { provider: 3, percentage: 100 };
    await request(app).post('/api/subsets/151/providers').send(body).expect(201);
    expect(api.post).toHaveBeenLastCalledWith('/subsets/151/providers', body);

    // Single allocation by its own (subset provider) id, not the provider id
    await request(app).get('/api/subsets/151/providers/88').expect(200);
    expect(api.get).toHaveBeenLastCalledWith('/subsets/151/providers/88');
  });

  it('lists the available panels of an allocation', async () => {
    const panelGroups = [{ title: 'Syno', panels: [{ id: 41, name: 'Panel A', cpi: 2.5, currency: 'EUR', selected: false }] }];
    const { app, api } = appWith(stubApi({ get: vi.fn().mockResolvedValue({ panelGroups }) }));
    const res = await request(app).get('/api/subsets/151/providers/88/available-panels').expect(200);
    expect(res.body.panelGroups).toEqual(panelGroups);
    expect(api.get).toHaveBeenLastCalledWith('/subsets/151/providers/88/available-panels');
  });

  it('updates an allocation via PATCH and answers 204 when upstream has no body', async () => {
    const { app, api } = appWith(stubApi({ patch: vi.fn().mockResolvedValue(null) }));
    const body = { panelIds: [41, 764] };
    const res = await request(app).patch('/api/subsets/151/providers/88').send(body).expect(204);
    expect(res.text).toBe('');
    expect(api.patch).toHaveBeenLastCalledWith('/subsets/151/providers/88', body);
  });

  it('passes a panel availability error through unchanged', async () => {
    const problem = { status: 422, detail: 'Panels are not available for this subset: 764.' };
    const { app } = appWith(stubApi({
      patch: vi.fn().mockRejectedValue(new DistributionApiError(422, problem)),
    }));
    const res = await request(app).patch('/api/subsets/151/providers/88').send({ panelIds: [764] }).expect(422);
    expect(res.body).toEqual({ source: 'distribution-api', ...problem });
  });

  it('removes an allocation by its id and answers 204', async () => {
    const { app, api } = appWith();
    const res = await request(app).delete('/api/subsets/151/providers/88').expect(204);
    expect(res.text).toBe('');
    expect(api.delete).toHaveBeenLastCalledWith('/subsets/151/providers/88');
  });
});

describe('repricing routes', () => {
  it('lists repricings and forwards a valid status filter', async () => {
    const { app, api } = appWith();

    await request(app).get('/api/subsets/151/repricings').expect(200);
    expect(api.get).toHaveBeenLastCalledWith('/subsets/151/repricings', { query: { status: undefined } });

    await request(app).get('/api/subsets/151/repricings?status=pending').expect(200);
    expect(api.get).toHaveBeenLastCalledWith('/subsets/151/repricings', { query: { status: 'pending' } });
  });

  it('rejects an unknown status filter locally', async () => {
    const { app, api } = appWith();
    const res = await request(app).get('/api/subsets/151/repricings?status=open');
    expect(res.status).toBe(400);
    expect(res.body.detail).toContain('pending, accepted, declined, superseded');
    expect(api.get).not.toHaveBeenCalled();
  });

  it.each(['accept', 'decline'])('proxies PATCH /subsets/{id}/repricings/{rid}/%s without a body', async (action) => {
    const { app, api } = appWith();
    await request(app).patch(`/api/subsets/151/repricings/12/${action}`).expect(200);
    expect(api.patch).toHaveBeenLastCalledWith(`/subsets/151/repricings/12/${action}`);
  });

  it('passes an upstream 409 (no longer pending) through unchanged', async () => {
    const problem = { status: 409, detail: 'Repricing event was superseded by a newer price.' };
    const { app } = appWith(stubApi({
      patch: vi.fn().mockRejectedValue(new DistributionApiError(409, problem)),
    }));
    const res = await request(app).patch('/api/subsets/151/repricings/12/accept');
    expect(res.status).toBe(409);
    expect(res.body.detail).toBe(problem.detail);
  });
});

describe('quota routes', () => {
  it('reads groups, quotas and quota statistics', async () => {
    const { app, api } = appWith();

    await request(app).get('/api/subsets/151/global-quota-groups').expect(200);
    expect(api.get).toHaveBeenLastCalledWith('/subsets/151/global-quota-groups');

    await request(app).get('/api/global-quota-groups/9/global-quotas').expect(200);
    expect(api.get).toHaveBeenLastCalledWith('/global-quota-groups/9/global-quotas');

    await request(app).get('/api/global-quotas/42/statistics').expect(200);
    expect(api.get).toHaveBeenLastCalledWith('/global-quotas/42/statistics');
  });
});

describe('response routes', () => {
  it('reads responses by guid and by survey', async () => {
    const { app, api } = appWith();

    await request(app).get('/api/responses/abc123').expect(200);
    expect(api.get).toHaveBeenLastCalledWith('/responses/abc123');

    await request(app).get('/api/subsets/151/responses').expect(200);
    expect(api.get).toHaveBeenLastCalledWith('/subsets/151/responses');
  });

  it('reconciles with settable statuses only', async () => {
    const { app, api } = appWith();

    await request(app).patch('/api/subsets/151/responses/abc/status').send({ status: 5 }).expect(200);
    expect(api.patch).toHaveBeenLastCalledWith('/subsets/151/responses/abc/status', { status: 5 });

    const res = await request(app).patch('/api/subsets/151/responses/abc/status').send({ status: 1 });
    expect(res.status).toBe(400); // IN_SURVEY is not manually settable
    expect(api.patch).toHaveBeenCalledTimes(1);
  });
});

describe('statistics routes', () => {
  it('reads statistics and feasibility', async () => {
    const { app, api } = appWith();

    await request(app).get('/api/subsets/151/statistics').expect(200);
    expect(api.get).toHaveBeenLastCalledWith('/subsets/151/statistics');

    await request(app).get('/api/subsets/151/feasibility').expect(200);
    expect(api.get).toHaveBeenLastCalledWith('/subsets/151/feasibility');
  });
});

describe('response statuses reference', () => {
  it('proxies the response status list', async () => {
    const { app, api } = appWith();
    await request(app).get('/api/reference/response-statuses').expect(200);
    expect(api.get).toHaveBeenLastCalledWith('/reference/response-statuses');
  });
});

describe('bulk response status change', () => {
  it('forwards status and guids and returns the per-GUID array', async () => {
    const results = [
      { guid: 'abc', status: 4, result: 'success', error: null },
      { guid: 'zzz', status: null, result: 'failure', error: 'Response not found.' },
    ];
    const { app, api } = appWith(stubApi({ patch: vi.fn().mockResolvedValue(results) }));
    const body = { status: 4, guids: ['abc', 'zzz'] };
    const res = await request(app).patch('/api/samples/7/responses/statuses').send(body).expect(200);
    expect(res.body).toEqual(results);
    expect(api.patch).toHaveBeenLastCalledWith('/samples/7/responses/statuses', body);
  });

  it('rejects a non-settable status or a bad GUID list without calling upstream', async () => {
    const { app, api } = appWith();
    await request(app).patch('/api/samples/7/responses/statuses').send({ status: 1, guids: ['a'] }).expect(400);
    await request(app).patch('/api/samples/7/responses/statuses').send({ status: 4, guids: [] }).expect(400);
    const tooMany = Array.from({ length: 501 }, (_, i) => `g${i}`);
    await request(app).patch('/api/samples/7/responses/statuses').send({ status: 4, guids: tooMany }).expect(400);
    expect(api.patch).not.toHaveBeenCalled();
  });
});

describe('survey events', () => {
  it('forwards the since and event filters', async () => {
    const { app, api } = appWith();
    await request(app).get('/api/subsets/151/events?since=2026-12-03T10:00:00Z&event=status_changed').expect(200);
    expect(api.get).toHaveBeenLastCalledWith('/subsets/151/events', {
      query: { since: '2026-12-03T10:00:00Z', event: 'status_changed' },
    });
  });

  it('rejects an unknown event type locally', async () => {
    const { app, api } = appWith();
    const res = await request(app).get('/api/subsets/151/events?event=nope').expect(400);
    expect(res.body.detail).toContain('status_changed');
    expect(api.get).not.toHaveBeenCalled();
  });
});

describe('soft launch routes', () => {
  it('soft-launches and changes the soft limit with only {softLimit}', async () => {
    const { app, api } = appWith();
    await request(app).patch('/api/samples/7/subsets/151/soft-launch').send({ softLimit: 20, extra: 1 }).expect(200);
    expect(api.patch).toHaveBeenLastCalledWith('/samples/7/subsets/151/soft-launch', { softLimit: 20 });
    await request(app).patch('/api/samples/7/subsets/151/soft-limit').send({ softLimit: 30 }).expect(200);
    expect(api.patch).toHaveBeenLastCalledWith('/samples/7/subsets/151/soft-limit', { softLimit: 30 });
  });

  it('launches fully without a body and passes a partial failure through', async () => {
    const problem = { status: 422, detail: 'Could not launch fully: … Launch fully again to retry.' };
    const { app, api } = appWith(stubApi({
      patch: vi.fn().mockRejectedValue(new DistributionApiError(422, problem)),
    }));
    const res = await request(app).patch('/api/samples/7/subsets/151/launch-fully').expect(422);
    expect(api.patch).toHaveBeenLastCalledWith('/samples/7/subsets/151/launch-fully');
    expect(res.body.detail).toContain('Launch fully again');
  });
});
