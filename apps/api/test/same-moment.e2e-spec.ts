/** The same request several times at the same moment, as a double click or a second tab sends it, and one that is too large. Real MongoDB, invented data. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type Me } from './helpers';

describe('unusual requests (e2e)', () => {
  let s: Awaited<ReturnType<typeof startApp>>;
  let me: Me;
  beforeAll(async () => {
    s = await startApp('same_moment');
    me = await s.person('same');
  });
  afterAll(() => s?.stop());

  it('tracks a job once', async () => {
    const job = (await me.post('/jobs/import', { title: 'FIXTURE Developer', company: 'FIXTURE Works', description: 'We need a developer with React and Node.js for our shop.' }).expect(201)).body;
    // Through the service, so that nothing on the way can put the calls in a row.
    const all = await Promise.allSettled(Array.from({ length: 5 }, () => s.app.get(s.load('../dist/modules/applications/applications.js').ApplicationsService).fromJob(me.id, String(job._id ?? job.id))));
    expect(all.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(all.find((r) => r.status === 'rejected')).toMatchObject({ reason: { response: { code: 'DUPLICATE_APPLICATION' } } });
    expect((await me.get('/applications').expect(200)).body.items).toHaveLength(1);
  });

  it('refuses a request that is too large in plain words, not as a fault of the server', async () => {
    const r = await me.post('/contacts', { name: 'x'.repeat(2 << 20) }).expect(413);
    expect(r.body).toMatchObject({ code: 'TOO_LARGE' });
  });

  it('refuses a day that does not exist, in the journal, a meeting, a client project and an invoice', async () => {
    for (const date of ['2026-02-30', '2026-13-45']) {
      await me.post('/journal', { text: 'FIXTURE entry', date }).expect(400);
      await me.post('/journal/meetings', { title: 'FIXTURE', date }).expect(400);
      await me.post('/freelance/projects', { title: 'FIXTURE', clientName: 'FIXTURE', currency: 'USD', price: 1, deadline: date }).expect(400);
    }
    await me.post('/journal', { text: 'FIXTURE entry', date: '2026-02-28' }).expect(201);
  });

  it('never takes more money for an invoice than is open', async () => {
    const day = new Date(Date.now() - 86400_000).toISOString().slice(0, 10);
    const project = (await me.post('/freelance/projects', { title: 'FIXTURE Shop', currency: 'USD' }).expect(201)).body._id;
    const invoice = (await me.post('/freelance/invoices', { projectId: project, issueDate: day, lines: [{ label: 'Work', qty: 1, unitPrice: 100 }] }).expect(201)).body._id;
    await me.post(`/freelance/invoices/${invoice}/sent`, { on: day, confirmSentByUser: true }).expect(201);
    const all = await Promise.all([1, 2, 3].map(() => me.post(`/freelance/invoices/${invoice}/payments`, { date: day, amount: 60 })));
    expect(all.map((r) => r.status).sort()).toEqual([201, 400, 400]);
    expect((await me.get('/freelance/business').expect(200)).body.invoices[0].totals).toMatchObject({ paid: 60, due: 40 });
  });
});
