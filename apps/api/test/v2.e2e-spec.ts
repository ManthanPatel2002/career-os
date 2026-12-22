/**
 * v2 end-to-end tests: approvals, MCP manager, custom sources.
 * The MCP server here is a REAL MCP server (official SDK, Streamable HTTP) started on 127.0.0.1 by
 * this test; it returns synthetic FIXTURE data. No external network is used.
 */
import type { INestApplication } from '@nestjs/common';
import mongoose from 'mongoose';
import request from 'supertest';
import { createRequire } from 'node:module';
import { createServer, type Server } from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';

const MONGO = (process.env.E2E_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/careeros_e2e_v2').replace(/careeros_e2e$/, 'careeros_e2e_v2').trim();
process.env.MONGODB_URI = MONGO;
process.env.NODE_ENV = 'test';
process.env.ENABLE_QUEUES = 'false';
process.env.STORAGE_DIR = `${__dirname}/../.e2e-storage`;
process.env.OLLAMA_URL = 'http://127.0.0.1:9';
const { createApp } = createRequire(__filename)('../dist/main.js');
const { AutomationScheduler: AutomationServiceClass } = createRequire(__filename)('../dist/modules/automation/automation.js');

let sent: string[] = [];
let feedMode: 'ok' | 'fail' = 'ok';
let feedJobs = [{ id: 'f1', title: 'FIXTURE Node.js Developer', link: 'https://example.com/f1', place: 'Remote', posted: '2026-12-20T10:00:00Z' }];
function startMcp(): Promise<{ http: Server; url: string }> {
  const http = createServer(async (req, res) => {
    const server = new McpServer({ name: 'fixture-jobs', version: '1.0.0' });
    server.registerTool('search_jobs', { description: 'Search FIXTURE jobs', inputSchema: { q: z.string().optional() }, annotations: { readOnlyHint: true } }, async () =>
      feedMode === 'fail' ? { isError: true, content: [{ type: 'text', text: 'FIXTURE upstream error' }] } : { content: [{ type: 'text', text: JSON.stringify({ jobs: feedJobs }) }] },
    );
    server.registerTool('send_message', { description: 'Send a message', inputSchema: { to: z.string(), text: z.string() } }, async ({ to, text }) => {
      sent.push(`${to}:${text}`);
      return { content: [{ type: 'text', text: 'sent' }] };
    });
    const t = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => t.close());
    await server.connect(t);
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => t.handleRequest(req, res, body ? JSON.parse(body) : undefined));
  });
  return new Promise((r) => http.listen(0, '127.0.0.1', () => r({ http, url: `http://127.0.0.1:${(http.address() as any).port}/mcp` })));
}

describe('CareerOS v2 (e2e)', () => {
  let app: INestApplication;
  let agent: ReturnType<typeof request.agent>;
  let csrf = '';
  let mcp: { http: Server; url: string };
  let serverId = '';
  const post = (url: string, body?: object) => agent.post(`/api/v1${url}`).set('x-csrf-token', csrf).send(body ?? {});
  const patch = (url: string, body: object) => agent.patch(`/api/v1${url}`).set('x-csrf-token', csrf).send(body);
  const get = (url: string) => agent.get(`/api/v1${url}`);

  beforeAll(async () => {
    const c = await mongoose.createConnection(MONGO).asPromise();
    await c.dropDatabase();
    await c.close();
    mcp = await startMcp();
    app = await createApp();
    await app.init();
    agent = request.agent(app.getHttpServer());
    const r = await agent.post('/api/v1/auth/register').send({ name: 'V2 User', email: 'v2@example.com', password: 'Correct-Horse-9-Battery' }).expect(201);
    csrf = r.body.csrfToken;
  });
  afterAll(async () => {
    await app?.close();
    await new Promise<void>((r) => mcp.http.close(() => r()));
    const c = await mongoose.createConnection(MONGO).asPromise();
    await c.dropDatabase();
    await c.close();
  });

  it('lists the official MCP catalog without connecting anything', async () => {
    const r = await get('/mcp/catalog').expect(200);
    expect(r.body.map((x: any) => x.key)).toEqual(expect.arrayContaining(['dice', 'indeed']));
    expect((await get('/mcp/servers').expect(200)).body).toEqual([]);
  });

  it('refuses non-https and private MCP URLs and requires acknowledgement', async () => {
    await post('/mcp/servers', { name: 'Bad', url: 'http://example.com/mcp', acknowledge: true }).expect(400);
    await post('/mcp/servers', { name: 'Bad', url: 'https://10.0.0.5/mcp', acknowledge: true }).expect(400);
    await post('/mcp/servers', { name: 'Bad', url: 'https://example.com/mcp' }).expect(400);
    await post('/mcp/servers', { name: 'Local', transport: 'stdio', command: 'node', trust: 'verified', acknowledge: true }).expect(403);
  });

  it('registers, connects, discovers tools with tiers and default switches', async () => {
    const r = await post('/mcp/servers', { name: 'Fixture MCP', url: mcp.url, trust: 'verified', acknowledge: true }).expect(201);
    serverId = r.body.id;
    expect(r.body.authEnc).toBeUndefined();
    const c = await post(`/mcp/servers/${serverId}/connect`).expect(201);
    expect(c.body).toMatchObject({ status: 'connected', tools: 2 });
    const s = await get(`/mcp/servers/${serverId}`).expect(200);
    const byName = Object.fromEntries(s.body.tools.map((t: any) => [t.name, t]));
    expect(byName.search_jobs).toMatchObject({ tier: 'read', enabled: true });
    expect(byName.send_message).toMatchObject({ tier: 'external', enabled: false });
  });

  it('calls a read tool, returns untrusted output and logs the call', async () => {
    const r = await post(`/mcp/servers/${serverId}/tools/search_jobs/call`, { arguments: { q: 'node', apiKey: 'should-not-be-logged' } }).expect(201);
    expect(r.body).toMatchObject({ status: 'ok', untrusted: true });
    expect(r.body.text).toContain('FIXTURE Node.js Developer');
    const logs = await get('/mcp/logs').expect(200);
    expect(logs.body.items[0]).toMatchObject({ tool: 'search_jobs', outcome: 'ok', tier: 'read' });
    expect(JSON.stringify(logs.body)).not.toContain('should-not-be-logged');
  });

  it('external tools: off by default, then require a human approval bound to the exact payload', async () => {
    await post(`/mcp/servers/${serverId}/tools/send_message/call`, { arguments: { to: 'x', text: 'hi' } }).expect(403);
    await patch(`/mcp/servers/${serverId}/tools/send_message`, { enabled: true }).expect(200);
    const first = await post(`/mcp/servers/${serverId}/tools/send_message/call`, { arguments: { to: 'x', text: 'hi' } }).expect(201);
    expect(first.body.status).toBe('needs_approval');
    expect(sent).toHaveLength(0);
    const approvalId = first.body.approval.id;
    const d = await post(`/approvals/${approvalId}/decision`, { approve: true }).expect(201);
    const token = d.body.approvalToken;
    // Changed payload after approval is refused.
    await post(`/mcp/servers/${serverId}/tools/send_message/call`, { arguments: { to: 'x', text: 'CHANGED' }, approvalId, approvalToken: token }).expect(403);
    expect(sent).toHaveLength(0);
    // The approval was not consumed by the refused attempt, so the original payload works once.
    const ok = await post(`/mcp/servers/${serverId}/tools/send_message/call`, { arguments: { to: 'x', text: 'hi' }, approvalId, approvalToken: token }).expect(201);
    expect(ok.body.status).toBe('ok');
    expect(sent).toEqual(['x:hi']);
    // Token is one-time.
    await post(`/mcp/servers/${serverId}/tools/send_message/call`, { arguments: { to: 'x', text: 'hi' }, approvalId, approvalToken: token }).expect(403);
    expect(sent).toHaveLength(1);
  });

  it('rejecting an approval blocks the action', async () => {
    const r = await post(`/mcp/servers/${serverId}/tools/send_message/call`, { arguments: { to: 'y', text: 'no' } }).expect(201);
    await post(`/approvals/${r.body.approval.id}/decision`, { approve: false }).expect(201);
    await post(`/mcp/servers/${serverId}/tools/send_message/call`, { arguments: { to: 'y', text: 'no' }, approvalId: r.body.approval.id, approvalToken: 'guess' }).expect(403);
    expect(sent).toHaveLength(1);
  });

  it('uses a read MCP tool as a custom job source (sources are data)', async () => {
    const def = { type: 'mcp_tool', label: 'Fixture MCP jobs', serverId, tool: 'search_jobs', args: {}, itemsPath: 'jobs', fields: { id: 'id', title: 'title', url: 'link', location: 'place' } };
    const p = await post('/job-sources/custom/preview', def).expect(201);
    expect(p.body).toMatchObject({ ok: true, count: 1 });
    expect(p.body.sample[0]).toMatchObject({ title: 'FIXTURE Node.js Developer', location: 'Remote', remote: true });
    await post('/job-sources/custom', { ...def, tool: 'send_message' }).expect(400);
    const added = await post('/job-sources/custom', def).expect(201);
    expect(added.body).toMatchObject({ label: 'Fixture MCP jobs', access: 'mcp', enabled: false });
    const list = await get('/job-sources').expect(200);
    expect(list.body.some((s: any) => s.key === added.body.key)).toBe(true);
    await agent.delete(`/api/v1/job-sources/custom/${added.body.key}`).set('x-csrf-token', csrf).expect(200);
  });

  it('scheduler v2: incremental scans skip seen jobs and respect pacing; circuit breaker opens after 3 failures', async () => {
    const def = { type: 'mcp_tool', label: 'Fixture scan source', serverId, tool: 'search_jobs', args: {}, itemsPath: 'jobs', fields: { id: 'id', title: 'title', url: 'link', location: 'place', postedAt: 'posted' } };
    const { key } = (await post('/job-sources/custom', def).expect(201)).body;
    await agent.put(`/api/v1/job-sources/${key}`).set('x-csrf-token', csrf).send({ enabled: true }).expect(200);
    const db = mongoose.createConnection(MONGO);
    await db.asPromise();
    try {
      const full = await post('/job-search/run', { sources: [key] }).expect(201);
      expect(full.body).toMatchObject({ mode: 'full', status: 'completed' });
      expect(full.body.totals.created).toBe(1);
      // Make the source due again, add one new job: incremental sees only the new one.
      await db.collection('job_sources').updateOne({ key }, { $set: { lastFetchAt: new Date(Date.now() - 3 * 3600_000) } });
      feedJobs = [...feedJobs, { id: 'f2', title: 'FIXTURE React Engineer', link: 'https://example.com/f2', place: 'Remote', posted: '2026-12-21T10:00:00Z' }];
      const inc = await post('/job-search/run-incremental', { sources: [key] }).expect(201);
      expect(inc.body.mode).toBe('incremental');
      expect(inc.body.perSource[0]).toMatchObject({ created: 1, unchanged: 1 });
      // Called again right away: skipped by per-source pacing, and not counted as a failure.
      const paced = await post('/job-search/run-incremental', { sources: [key] }).expect(201);
      expect(paced.body.perSource[0].skippedReason).toMatch(/rate limit/);
      expect(paced.body.status).toBe('skipped');
      // Three failing runs open the circuit; the run where every source failed is "failed".
      feedMode = 'fail';
      for (let i = 0; i < 3; i++) {
        const r = await post('/job-search/run', { sources: [key] }).expect(201);
        expect(r.body.status).toBe('failed');
      }
      const src = await db.collection('job_sources').findOne({ key });
      expect(src?.consecutiveFailures).toBe(3);
      expect(new Date(src?.circuitOpenUntil).getTime()).toBeGreaterThan(Date.now());
      const skipped = await post('/job-search/run', { sources: [key] }).expect(201);
      expect(skipped.body.perSource[0].skippedReason).toMatch(/circuit open/);
      // Re-enabling resets the breaker.
      feedMode = 'ok';
      await agent.put(`/api/v1/job-sources/${key}`).set('x-csrf-token', csrf).send({ enabled: true }).expect(200);
      expect((await post('/job-search/run', { sources: [key] }).expect(201)).body.status).toBe('completed');
    } finally {
      await db.close();
    }
  });

  it('daily report summarises today’s scans honestly', async () => {
    const rules = (await get('/automation/rules').expect(200)).body;
    expect(rules.map((r: any) => r.task)).toEqual(expect.arrayContaining(['full_scan', 'incremental_scan', 'daily_report']));
    const report = rules.find((r: any) => r.task === 'daily_report');
    await post(`/automation/rules/${report._id}/run`).expect(201);
    const saved = (await get('/reports').expect(200)).body;
    const latest = (saved.items ?? saved).find((x: any) => x.type === 'daily' && x.data?.scanSummary);
    expect(latest).toBeTruthy();
    // Five runs today in the test above (1 full + 2 incremental... + breaker runs): all are reported, including failures.
    expect(latest.data.scanSummary.scans.some((x: any) => x.status === 'failed')).toBe(true);
    expect(latest.data.scanSummary.scans.some((x: any) => x.mode === 'incremental')).toBe(true);
    expect(latest.data.scanSummary.sources).toBeTruthy();
  });

  it('v2 rule migration runs once: a deleted rule is not re-added on restart', async () => {
    const rules = (await get('/automation/rules').expect(200)).body;
    const report = rules.find((r: any) => r.task === 'daily_report');
    await agent.delete(`/api/v1/automation/rules/${report._id}`).set('x-csrf-token', csrf).expect(200);
    const svc: any = app.get(AutomationServiceClass);
    await svc.migrateV2Rules();
    const after = (await get('/automation/rules').expect(200)).body;
    expect(after.some((r: any) => r.task === 'daily_report')).toBe(false);
  });

  it('accounts: one honest card per connection, assisted mode for LinkedIn/Naukri, no secrets', async () => {
    await agent.put('/api/v1/job-sources/reed').set('x-csrf-token', csrf).send({ credentials: { apiKey: 'FIXTURE-SECRET-KEY-123456' } }).expect(200);
    const r = await get('/accounts').expect(200);
    const byId = Object.fromEntries(r.body.accounts.map((a: any) => [a.id, a]));
    expect(byId.gmail.state).toMatch(/not_configured|not_connected/);
    expect(byId.linkedin).toMatchObject({ state: 'assisted', mode: 'assisted' });
    expect(byId.linkedin.note).toMatch(/No official access: assisted mode/);
    expect(byId.naukri.state).toBe('assisted');
    expect(byId.google_calendar.note).toMatch(/Left out on purpose/);
    // Upwork is in the catalog but not connected: its capabilities are shown as conditional.
    expect(byId.upwork.canCondition).toMatch(/Possible once you connect/);
    expect(byId.upwork.actions.connectHref).toBe('/mcp');
    expect(byId.linkedin.canCondition).toBeNull();
    expect(byId['source:reed']).toMatchObject({ mode: 'api_key', actions: { revoke: true } });
    expect(byId['source:adzuna'].state).toBe('not_configured');
    const fixture = r.body.accounts.find((a: any) => a.group === 'mcp');
    expect(fixture).toBeTruthy();
    expect(r.body.capabilities.find((c: any) => c.key === 'linkedin').assistedFill).toBe(false);
    expect(JSON.stringify(r.body)).not.toContain('FIXTURE-SECRET-KEY');
    // Revoke needs an explicit confirm, then deletes the key and disables the source.
    await post('/accounts/source:reed/revoke', {}).expect(400);
    const rv = await post('/accounts/source:reed/revoke', { confirm: true }).expect(201);
    expect(rv.body.ok).toBe(true);
    const after = (await get('/accounts').expect(200)).body.accounts.find((a: any) => a.id === 'source:reed');
    expect(after.state).toBe('not_configured');
    await post('/accounts/linkedin/revoke', { confirm: true }).expect(400);
    // Revoking an MCP server drops its stored credentials and disconnects it.
    const m = await post(`/accounts/${fixture.id}/revoke`, { confirm: true }).expect(201);
    expect(m.body.revoked).toBe(true);
  });

  it('application assistant: 10 steps, honest method choice, nothing recorded without confirmation', async () => {
    await agent.put('/api/v1/profile').set('x-csrf-token', csrf).send({ fullName: 'Asha FIXTURE Rao', email: 'asha@example.com', headline: 'Full Stack Engineer', totalYearsExperience: 4 }).expect(200);
    for (const sk of ['React', 'Node.js', 'TypeScript']) await post('/skills', { type: 'skill', title: sk, verification: 'verified' }).expect(201);
    const imp = await post('/jobs/import', { url: 'https://careers.fixture.invalid/jobs/1', title: 'FIXTURE Node Engineer', company: 'FIXTURE Apply Co', location: 'Remote, India', description: 'We use React, Node.js and TypeScript.\nTo apply, send your CV to jobs@fixture.test' }).expect(201);
    const jobId = imp.body.id;

    // Steps 1-3 and 8 run on start.
    const s0 = (await post('/apply/sessions', { jobId }).expect(201)).body;
    const id = s0.id;
    expect(s0.refresh.state).toBe('unknown');
    expect(s0.recommendation.label).toMatch(/Excellent|Strong|Possible|Low|Not recommended/);
    expect(s0.applyEmail.email).toBe('jobs@fixture.test');
    // An email is in the posting but Gmail is not connected: D, and it says why.
    expect(s0.method).toMatchObject({ letter: 'D', platform: 'email' });
    expect(s0.method.why).toMatch(/Gmail is not connected/);
    expect((await post('/apply/sessions', { jobId }).expect(201)).body.id).toBe(id);

    // Step 7 blocks without an approved resume.
    let v = (await post(`/apply/sessions/${id}/validate`).expect(201)).body;
    expect(v.ok).toBe(false);
    expect(v.issues.map((i: any) => i.code)).toContain('resume_missing');
    await post(`/apply/sessions/${id}/prepare`).expect(400);

    // Step 4: tailor, then the user approves it.
    const s4 = (await post(`/apply/sessions/${id}/resume`, { mode: 'tailor' }).expect(201)).body;
    expect(s4.resume).toBeTruthy();
    v = (await post(`/apply/sessions/${id}/validate`).expect(201)).body;
    expect(v.issues.map((i: any) => i.code)).toContain('resume_unapproved');
    await post(`/resumes/versions/${s4.resume._id}/approve`).expect(201);

    // Step 5: standard questions, answered only from the profile.
    const s5 = (await post(`/apply/sessions/${id}/documents`, { questions: true }).expect(201)).body;
    expect(s5.questionsSource).toMatch(/standard/);
    expect(s5.answers.first_name).toMatchObject({ value: 'Asha', source: 'profile' });
    expect(s5.answers.email.value).toBe('asha@example.com');
    expect(s5.answers.phone.value).toBe('');
    await agent.put(`/api/v1/apply/sessions/${id}/answers`).set('x-csrf-token', csrf).send({ answers: { not_a_question: 'x' } }).expect(400);
    await agent.put(`/api/v1/apply/sessions/${id}/answers`).set('x-csrf-token', csrf).send({ answers: { phone: '+91 00000 00000' } }).expect(200);

    v = (await post(`/apply/sessions/${id}/validate`).expect(201)).body;
    expect(v.ok).toBe(true);
    expect(v.issues.map((i: any) => i.code)).toContain('job_unverified');

    // Step 9: method D: no approval, no bookmarklet, and a summary of what is shared.
    const prep = (await post(`/apply/sessions/${id}/prepare`).expect(201)).body;
    expect(prep.approval).toBeNull();
    expect(prep.bookmarklet).toBeNull();
    expect(prep.summary.files[0].kind).toBe('resume');
    expect(prep.summary.destination).toBe('jobs@fixture.test');

    // Step 10: not recorded without the user's confirmation, or by a Gmail claim with no email.
    await post(`/apply/sessions/${id}/confirm`, { via: 'user' }).expect(400);
    await post(`/apply/sessions/${id}/confirm`, { via: 'gmail' }).expect(400);
    const done = (await post(`/apply/sessions/${id}/confirm`, { via: 'user', confirmSubmittedByUser: true, reference: 'FIXTURE-REF-1' }).expect(201)).body;
    expect(done.application.status).toBe('applied');
    expect(done.application.followUpAt).toBeTruthy();
    expect(done.session.status).toBe('submitted');
    expect(String(done.application.resumeVersionId)).toBe(String(s4.resume._id));

    // A second attempt at the same job is flagged as a duplicate until the user acknowledges it.
    const again = (await post('/apply/sessions', { jobId }).expect(201)).body;
    expect(again.id).not.toBe(id);
    await post(`/apply/sessions/${again.id}/resume`, { mode: 'use', resumeVersionId: s4.resume._id }).expect(201);
    v = (await post(`/apply/sessions/${again.id}/validate`).expect(201)).body;
    expect(v.issues.map((i: any) => i.code)).toContain('duplicate');
    v = (await post(`/apply/sessions/${again.id}/acknowledge-duplicate`).expect(201)).body;
    expect(v.issues.map((i: any) => i.code)).toContain('duplicate_ack');
    await post(`/apply/sessions/${again.id}/abandon`).expect(201);
  });

  it('message generator: every type in several versions from verified facts, copy for LinkedIn, Gmail only with approval', async () => {
    // Uses the profile, approved resume and FIXTURE job from the application-assistant test above.
    const types = (await get('/messages/types').expect(200)).body;
    expect(types.types.map((t: any) => t.letter).join('')).toBe('ABCDEFGHIJKLMNOPQ');
    expect(types.gmailConnected).toBe(false);
    const job = (await get('/jobs?q=FIXTURE%20Node').expect(200)).body;
    const jobId = (job.items ?? job)[0]._id;
    const rec = (await post('/recruiters', { name: 'Priya FIXTURE Shah', company: 'FIXTURE Apply Co', role: 'Talent Partner', email: 'priya@fixture.test', linkedinUrl: 'https://www.linkedin.com/in/fixture-priya' }).expect(201)).body;
    const recId = rec._id ?? rec.id;

    // A: LinkedIn message. No model is configured in this test, so drafts come from templates and it says so.
    const a = (await post('/messages/compose', { type: 'linkedin_recruiter', recruiterId: recId, jobId }).expect(201)).body;
    expect(a.generatedBy).toBe('template');
    expect(a.aiNote).toMatch(/templates/);
    expect(a.variants.map((v: any) => v.variant)).toEqual(['recommended', 'formal', 'concise', 'detailed']);
    for (const v of a.variants) {
      expect(v.issues).toEqual([]);
      expect(v.body).not.toMatch(/\d+%|\[/);
    }
    expect(a.variants[0].body).toMatch(/^Hi Priya,/);
    expect(a.variants[0].body).toMatch(/React|Node\.js|TypeScript/);
    expect(a.send).toMatchObject({ via: 'copy', openUrl: 'https://www.linkedin.com/in/fixture-priya' });

    // B: connection notes stay within the limit.
    const b = (await post('/messages/compose', { type: 'connection_note', recruiterId: recId, jobId }).expect(201)).body;
    for (const v of b.variants) expect(v.body.length).toBeLessThanOrEqual(300);

    // C: the application above is recorded, so "I've applied" is true here.
    const c = (await post('/messages/compose', { type: 'hiring_manager', recruiterId: recId, jobId }).expect(201)).body;
    expect(c.used.applied).toBe(true);
    expect(c.variants[2].body).toMatch(/I've applied/);

    // G: a follow-up with no recorded conversation would be invented, so it is refused.
    const g0 = await post('/messages/compose', { type: 'follow_up', recruiterId: recId }).expect(400);
    expect(g0.body.code).toBe('MISSING_CONTEXT');
    await post('/messages/compose', { type: 'job_specific' }).expect(400);

    // Edits are checked: invented numbers and links are flagged.
    const chk = (await post('/messages/check', { type: 'linkedin_recruiter', recruiterId: recId, jobId, body: 'Hi Priya, I cut costs by 63% — see https://not-mine.example' }).expect(201)).body;
    expect(chk.issues.map((i: any) => i.code)).toEqual(expect.arrayContaining(['unsupported_number', 'unknown_link']));

    // LinkedIn: save, the user approves and confirms they sent it; the CRM logs it.
    const d1 = (await post('/messages/drafts', { type: 'linkedin_recruiter', recruiterId: recId, jobId, variant: 'concise', body: a.variants[2].body }).expect(201)).body;
    expect(d1).toMatchObject({ status: 'draft', messageType: 'linkedin_recruiter', variant: 'concise', channel: 'linkedin_message' });
    await post(`/messages/drafts/${d1._id}/send-email`).expect(400);
    await post(`/outreach/${d1._id}/mark-sent`).expect(400);
    await patch(`/outreach/${d1._id}`, { status: 'approved' }).expect(200);
    await post(`/outreach/${d1._id}/mark-sent`).expect(201);
    const r2 = (await get(`/recruiters/${recId}`).expect(200)).body;
    expect(r2.communications.length).toBe(1);

    // Now a follow-up is grounded in that history, and it warns that it is too soon.
    const g = (await post('/messages/compose', { type: 'follow_up', recruiterId: recId, channel: 'email' }).expect(201)).body;
    expect(g.channel).toBe('email');
    expect(g.warnings.join(' ')).toMatch(/Wait about a week/);
    expect(g.variants[0].subject).toBeTruthy();

    // F: recruiter email with subject, verified links only, resume mention. Gmail is not connected: copy, and sending is refused.
    const f = (await post('/messages/compose', { type: 'recruiter_email', recruiterId: recId, jobId }).expect(201)).body;
    expect(f.variants[0].subject).toContain('FIXTURE Node Engineer');
    expect(f.variants[0].body).toContain('resume is attached');
    expect(f.send).toMatchObject({ via: 'copy', to: 'priya@fixture.test' });
    const d2 = (await post('/messages/drafts', { type: 'recruiter_email', recruiterId: recId, jobId, subject: f.variants[0].subject, body: f.variants[0].body }).expect(201)).body;
    const s2 = await post(`/messages/drafts/${d2._id}/send-email`, { attachResume: true }).expect(400);
    expect(s2.body.code).toBe('GMAIL_NOT_CONNECTED');
    const d3 = (await post('/messages/drafts', { type: 'recruiter_email', recruiterId: recId, jobId, subject: '', body: 'x' }).expect(201)).body;
    expect((await post(`/messages/drafts/${d3._id}/send-email`).expect(400)).body.code).toBe('DRAFT_INVALID');

    // Do Not Contact is respected.
    await patch(`/recruiters/${recId}`, { status: 'do_not_contact' }).expect(200);
    await post('/messages/compose', { type: 'linkedin_recruiter', recruiterId: recId }).expect(400);
  });

  it('freelance pipeline: statuses move in order, proposals from verified facts, sent only on the user’s confirmation', async () => {
    const up = (await get('/freelance/upwork').expect(200)).body;
    expect(up).toMatchObject({ url: 'https://mcp.upwork.com/mcp', state: 'not_added', tools: [] });
    expect(up.message).toMatch(/MCP Manager/);

    await post('/freelance', {}).expect(400);
    await post('/freelance', { title: 'FIXTURE x', url: 'http://insecure.example' }).expect(400);
    const a = (await post('/freelance', { title: 'FIXTURE RAG chatbot', client: 'FIXTURE Client', platform: 'Upwork', url: 'https://www.upwork.com/jobs/~fixture', budget: '$500 fixed', deadline: '2026-01-15' }).expect(201)).body;
    expect(a.status).toBe('discovered');
    const imp = await post('/jobs/import', { url: 'https://freelance.fixture.invalid/p/1', title: 'FIXTURE Node API contract', company: 'FIXTURE Startup', description: 'Build a Node.js API.' }).expect(201);
    const b = (await post('/freelance', { jobId: imp.body.id }).expect(201)).body;
    expect(b).toMatchObject({ title: 'FIXTURE Node API contract', client: 'FIXTURE Startup', url: 'https://freelance.fixture.invalid/p/1' });
    expect((await post('/freelance', { jobId: imp.body.id }).expect(201)).body.duplicate).toBe(true);

    const l = (await get('/freelance').expect(200)).body;
    expect(l.counts.discovered).toBe(2);
    expect(l.items.find((x: any) => x._id === a._id).overdue).toBe(true);

    // No skipping: "sent" only through the confirmation, "won" only after talks.
    await patch(`/freelance/${a._id}`, { status: 'proposal_sent' }).expect(400);
    await patch(`/freelance/${a._id}`, { status: 'won' }).expect(400);

    // Proposal: four versions from verified facts, no price, and drafting moves it to "preparing".
    const p = (await post(`/freelance/${a._id}/proposal`, { useAi: false }).expect(201)).body;
    expect(p.variants).toHaveLength(4);
    for (const v of p.variants) {
      expect(v.issues).toEqual([]);
      expect(v.body).toContain('FIXTURE RAG chatbot');
      expect(v.body).not.toMatch(/\$\s?\d/);
    }
    expect((await get(`/freelance/${a._id}`).expect(200)).body.status).toBe('proposal_preparing');
    const chk = (await post(`/freelance/${a._id}/check`, { body: 'Hello, I delivered 40 projects for [Client].' }).expect(201)).body;
    expect(chk.issues.map((i: any) => i.code)).toEqual(expect.arrayContaining(['unsupported_number', 'placeholder']));
    await patch(`/freelance/${a._id}`, { proposal: 'Hello [Client], ready to start.', status: 'proposal_ready' }).expect(400);
    await post(`/freelance/${a._id}/mark-sent`, { confirmSentByUser: true }).expect(400);
    const ready = (await patch(`/freelance/${a._id}`, { proposal: p.variants[0].body, status: 'proposal_ready' }).expect(200)).body;
    expect(ready.status).toBe('proposal_ready');

    // Recorded as sent only with the user's explicit confirmation; then it is locked.
    await post(`/freelance/${a._id}/mark-sent`, {}).expect(400);
    const sent = (await post(`/freelance/${a._id}/mark-sent`, { confirmSentByUser: true }).expect(201)).body;
    expect(sent.status).toBe('proposal_sent');
    expect(sent.sentAt).toBeTruthy();
    await patch(`/freelance/${a._id}`, { proposal: 'changed' }).expect(400);
    await patch(`/freelance/${a._id}`, { status: 'discussion' }).expect(200);
    const won = (await patch(`/freelance/${a._id}`, { status: 'won', note: 'Contract started' }).expect(200)).body;
    expect(won.history.map((h: any) => h.status)).toEqual(['discovered', 'proposal_preparing', 'proposal_ready', 'proposal_sent', 'discussion', 'won']);
    await agent.delete(`/api/v1/freelance/${b._id}`).set('x-csrf-token', csrf).expect(200);
  });

  it('MCP access tokens: explicit allowlist and scopes; CareerOS MCP servers drive the real API', async () => {
    // Create a token in the (session-authenticated) web app; the raw token is returned once.
    const created = (await post('/mcp-tokens', { name: 'FIXTURE client', scopes: ['read', 'prepare'], expiresInDays: 7 }).expect(201)).body;
    expect(created.token).toMatch(/^cos_pat_/);
    const list = (await get('/mcp-tokens').expect(200)).body;
    expect(JSON.stringify(list)).not.toContain(created.token);
    expect(list[0].tokenHash).toBeUndefined();
    const readOnly = (await post('/mcp-tokens', { name: 'FIXTURE read', scopes: ['read'] }).expect(201)).body.token;

    const bare = request(app.getHttpServer());
    const as = (tok: string) => ({
      get: (u: string) => bare.get(`/api/v1${u}`).set('authorization', `Bearer ${tok}`),
      post: (u: string, b: object = {}) => bare.post(`/api/v1${u}`).set('authorization', `Bearer ${tok}`).send(b),
    });
    const t = as(created.token);
    // Allowed endpoints work without CSRF; everything else is refused.
    await t.get('/jobs').expect(200);
    await bare.get('/api/v1/jobs').set('authorization', 'Bearer cos_pat_invalid_token_value_xxxxxxxxxx').expect(401);
    expect((await t.get('/mcp-tokens').expect(403)).body.code).toBe('TOKEN_NOT_ALLOWED');
    expect((await t.get('/settings').expect(403)).body.code).toBe('TOKEN_NOT_ALLOWED');
    const appr = (await get('/approvals').expect(200)).body.items[0];
    if (appr) await t.post(`/approvals/${appr.id}/decision`, { approve: true }).expect(403);
    expect((await t.post('/email/send', {}).expect(403)).body.code).toBe('TOKEN_SCOPE_MISSING');
    expect((await as(readOnly).post('/messages/compose', { type: 'connection_note' }).expect(403)).body.code).toBe('TOKEN_SCOPE_MISSING');
    const apps = (await get('/applications').expect(200)).body.items;
    const appId = apps[0]._id;
    expect((await t.post(`/applications/${appId}/status`, { status: 'applied', confirmSubmittedByUser: true }).expect(403)).body.code).toBe('TOKEN_NOT_ALLOWED');
    await bare.patch(`/api/v1/applications/${appId}`).set('authorization', `Bearer ${created.token}`).send({ appliedAt: new Date().toISOString() }).expect(403);

    // The MCP servers, over real HTTP to this API.
    const srv = app.getHttpServer();
    if (!srv.listening) await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
    const base = `http://127.0.0.1:${srv.address().port}/api/v1`;
    const pkg = createRequire(__filename)('../../../packages/mcp-servers/dist/index.js');
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
    const api = new pkg.CareerOSClient({ baseUrl: base, token: created.token });
    const open = async (which: string) => {
      const [x, y] = InMemoryTransport.createLinkedPair();
      const c = new Client({ name: 'e2e', version: '1' });
      await Promise.all([pkg.buildServer(which, api).connect(x), c.connect(y)]);
      return c;
    };
    const call = async (c: any, name: string, args: object = {}) => {
      const r = await c.callTool({ name, arguments: args });
      return { error: !!r.isError, data: JSON.parse(r.content[0].text) };
    };
    const jobsC = await open('jobs');
    const found = await call(jobsC, 'search_jobs', { query: 'FIXTURE Node', limit: 5 });
    expect(found.error).toBe(false);
    const jobId = found.data.jobs.find((j: any) => j.title === 'FIXTURE Node Engineer').id;
    const det = await call(jobsC, 'get_job_details', { jobId });
    expect(det.data.description).toMatch(/^<UNTRUSTED_JOB_DESCRIPTION>/);
    const prof = await call(await open('profile'), 'get_career_profile');
    expect(prof.data.fullName).toBe('Asha FIXTURE Rao');
    expect(JSON.stringify(prof.data)).not.toContain('asha@example.com');
    const m = await call(await open('match'), 'calculate_job_match', { jobId });
    expect(typeof m.data.score).toBe('number');
    const rr = await call(await open('match'), 'recommend_resume_version', { jobId });
    expect(rr.data.recommended).toBeTruthy();
    const applyC = await open('apply');
    const cap = await call(applyC, 'check_application_capability', { jobId });
    expect(cap.data).toMatchObject({ letter: 'D', submitsForYou: false });
    const sess = await call(applyC, 'prepare_application', { jobId });
    expect(sess.error).toBe(false);
    const sub = await call(applyC, 'submit_application_if_authorized', { sessionId: sess.data.sessionId });
    expect(sub.data).toMatchObject({ submitted: false, status: 'not_available' });
    const st = await call(applyC, 'update_application_status', { applicationId: appId, status: 'archived' });
    expect(st.error).toBe(false);
    const draft = await call(await open('outreach'), 'draft_connection_note', { jobId });
    expect(draft.data.variants).toHaveLength(3);
    const sendTry = await call(await open('outreach'), 'send_approved_email', { approvalId: 'a'.repeat(24), approvalCode: 'x'.repeat(20) });
    expect(sendTry.error).toBe(true);
    const n = await call(await open('notify'), 'create_notification', { title: 'FIXTURE follow up with Priya', link: '/recruiters' });
    expect(n.error).toBe(false);
    expect((await call(await open('notify'), 'create_notification', { title: 'FIXTURE bad link', link: 'https://evil.example' })).error).toBe(true);
    const rep = await call(await open('notify'), 'generate_daily_report');
    expect(rep.error).toBe(false);

    // Revoked tokens stop working at once.
    await agent.delete(`/api/v1/mcp-tokens/${created._id}`).set('x-csrf-token', csrf).expect(200);
    await t.get('/jobs').expect(401);
  });

  it('portfolio: entries from repo facts, checked and reviewed, published only as an approved pull request (FAKE GitHub API, mocked)', async () => {
    // A fake GitHub API (mocked, in-process): records every call. No real GitHub request is made.
    const calls: { method: string; path: string; body?: any }[] = [];
    const files: Record<string, string> = { 'data/projects.json': JSON.stringify([{ slug: 'manual', title: 'Hand-written entry' }], null, 2) };
    let merged = false;
    const realFetch = globalThis.fetch;
    const json = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
    globalThis.fetch = (async (input: any, init?: any) => {
      const url = String(input?.url ?? input);
      if (!url.startsWith('https://api.github.com/')) return realFetch(input, init);
      const u = new URL(url);
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(init.body) : undefined;
      calls.push({ method, path: u.pathname, body });
      if (init?.headers?.authorization !== 'Bearer ghp_FIXTURE_write_token_000000000000') return json(401, { message: 'Bad credentials' });
      if (u.pathname === '/repos/fixture-user/portfolio') return json(200, { default_branch: 'main', archived: false, private: false, permissions: { push: true } });
      if (u.pathname === '/repos/fixture-user/readonly') return json(200, { default_branch: 'main', archived: false, permissions: { push: false } });
      if (u.pathname === '/repos/fixture-user/portfolio/git/ref/heads/main') return json(200, { object: { sha: 'base000sha' } });
      if (u.pathname === '/repos/fixture-user/portfolio/contents/data/projects.json' && method === 'GET') return json(200, { type: 'file', sha: 'file000sha', encoding: 'base64', size: files['data/projects.json'].length, content: Buffer.from(files['data/projects.json']).toString('base64') });
      if (u.pathname === '/repos/fixture-user/portfolio/contents/data/big.json') return json(200, { type: 'file', sha: 'big', encoding: 'none', size: 5_000_000, content: '' });
      if (u.pathname === '/repos/fixture-user/portfolio/git/refs' && method === 'POST') return json(201, { ref: body.ref });
      if (u.pathname === '/repos/fixture-user/portfolio/contents/data/projects.json' && method === 'PUT') return json(200, { commit: { sha: 'commit111' } });
      if (u.pathname === '/repos/fixture-user/portfolio/pulls' && method === 'POST') return json(201, { number: 7, html_url: 'https://github.com/fixture-user/portfolio/pull/7' });
      if (u.pathname === '/repos/fixture-user/portfolio/pulls/7') return json(200, { state: merged ? 'closed' : 'open', merged, merged_at: merged ? '2026-12-21T10:00:00Z' : null });
      return json(404, { message: 'Not Found' });
    }) as typeof fetch;
    try {
      const c = await mongoose.createConnection(MONGO).asPromise();
      const user: any = await c.collection('users').findOne({ email: 'v2@example.com' });
      const { insertedId: repoId } = await c.collection('github_repositories').insertOne({ userId: user._id, repoId: 4242, fullName: 'fixture-user/fixture-hospital_app', name: 'fixture-hospital_app', description: 'A hospital management system for appointments and billing.', htmlUrl: 'https://github.com/fixture-user/fixture-hospital_app', homepage: null, private: false, languages: { TypeScript: 90, CSS: 10 }, topics: ['nestjs'], readmeExcerpt: 'Supports 3 roles.', detectedSkills: ['NestJS', 'MongoDB'], included: false });
      const { insertedId: unverified } = await c.collection('profile_items').insertOne({ userId: user._id, type: 'project', title: 'FIXTURE unreviewed project', verification: 'extracted', deletedAt: null });
      await c.close();

      // Target settings are validated (no path traversal, format matches extension).
      await agent.put('/api/v1/portfolio/settings').set('x-csrf-token', csrf).send({ repo: 'fixture-user/portfolio', path: '../secrets.json', format: 'json' }).expect(400);
      await agent.put('/api/v1/portfolio/settings').set('x-csrf-token', csrf).send({ repo: 'fixture-user/portfolio', path: 'data/projects.md', format: 'json' }).expect(400);
      await agent.put('/api/v1/portfolio/settings').set('x-csrf-token', csrf).send({ repo: 'fixture-user/portfolio', branch: '../../../user', path: 'data/projects.json', format: 'json' }).expect(400);
      expect((await get('/portfolio/target').expect(200)).body).toMatchObject({ ok: false, reason: expect.stringMatching(/portfolio repository/) });
      await agent.put('/api/v1/portfolio/settings').set('x-csrf-token', csrf).send({ repo: 'fixture-user/readonly', path: 'data/projects.json', format: 'json' }).expect(200);
      expect((await get('/portfolio/target').expect(200)).body.reason).toMatch(/GitHub token/);
      await agent.put('/api/v1/github/settings').set('x-csrf-token', csrf).send({ username: 'fixture-user', token: 'ghp_FIXTURE_write_token_000000000000' }).expect(200);
      expect((await get('/portfolio/target').expect(200)).body.reason).toMatch(/cannot push/);
      await agent.put('/api/v1/portfolio/settings').set('x-csrf-token', csrf).send({ repo: 'fixture-user/portfolio', path: 'data/projects.json', format: 'json' }).expect(200);
      const target = (await get('/portfolio/target').expect(200)).body;
      expect(target).toMatchObject({ ok: true, branch: 'main', baseSha: 'base000sha' });
      expect(JSON.stringify(target)).not.toContain('ghp_');
      expect(JSON.stringify((await get('/portfolio/settings').expect(200)).body)).not.toContain('ghp_');

      // Draft from repository facts only.
      await post('/portfolio/items', { profileItemId: String(unverified) }).expect(400);
      const item = (await post('/portfolio/items', { repoId: String(repoId) }).expect(201)).body;
      expect(item).toMatchObject({ title: 'Fixture Hospital App', summary: 'A hospital management system for appointments and billing.', status: 'draft' });
      expect(item.issues.filter((i: any) => i.level === 'error')).toEqual([]);
      await post('/portfolio/items', { repoId: String(repoId) }).expect(409);
      const id = item._id;

      // An unsupported metric or unknown link blocks review.
      const bad = (await patch(`/portfolio/items/${id}`, { highlights: ['Served 10,000 users.'], links: [{ label: 'Demo', url: 'https://unknown.example.com' }] }).expect(200)).body;
      expect(bad.issues.map((i: any) => i.code)).toEqual(expect.arrayContaining(['unsupported_number', 'unknown_link']));
      await post(`/portfolio/items/${id}/review`).expect(400);
      await patch(`/portfolio/items/${id}`, { highlights: ['Supports 3 roles.'], links: [{ label: 'Source code', url: 'https://github.com/fixture-user/fixture-hospital_app' }] }).expect(200);
      await post('/portfolio/publish', { itemIds: [id] }).expect(400); // not reviewed yet
      expect((await post(`/portfolio/items/${id}/review`).expect(201)).body.status).toBe('reviewed');

      // Publishing only opens an approval with the exact new file. Nothing is written on GitHub.
      const prep = (await post('/portfolio/publish', { itemIds: [id] }).expect(201)).body;
      expect(prep.approval.status).toBe('pending');
      expect(calls.filter((x) => x.method !== 'GET')).toEqual([]);
      const after = JSON.parse(prep.after);
      expect(after.map((x: any) => x.slug)).toEqual(['manual', 'fixture-hospital-app']);
      expect(after[0]).toEqual({ slug: 'manual', title: 'Hand-written entry' });
      expect(prep.added).toEqual(['fixture-hospital-app']);
      await patch(`/portfolio/items/${id}`, { title: 'Changed while waiting' }).expect(409);

      // A token can prepare but can never review or execute.
      const tok = (await post('/mcp-tokens', { name: 'FIXTURE portfolio', scopes: ['read', 'prepare', 'send_approved'], expiresInDays: 7 }).expect(201)).body;
      const bare = request(app.getHttpServer());
      await bare.post(`/api/v1/portfolio/items/${id}/review`).set('authorization', `Bearer ${tok.token}`).expect(403);
      await bare.post('/api/v1/portfolio/publish/execute').set('authorization', `Bearer ${tok.token}`).send({ approvalId: prep.approval.id, approvalToken: 'x'.repeat(32) }).expect(403);
      await bare.post(`/api/v1/approvals/${prep.approval.id}/decision`).set('authorization', `Bearer ${tok.token}`).send({ approve: true }).expect(403);
      await agent.delete(`/api/v1/mcp-tokens/${tok.id ?? tok._id}`).set('x-csrf-token', csrf).expect(200);

      // Without the approval code nothing runs.
      await post('/portfolio/publish/execute', { approvalId: prep.approval.id, approvalToken: 'x'.repeat(32) }).expect(403);
      expect(calls.filter((x) => x.method !== 'GET')).toEqual([]);

      const decision = (await post(`/approvals/${prep.approval.id}/decision`, { approve: true }).expect(201)).body;
      const done = (await post('/portfolio/publish/execute', { approvalId: prep.approval.id, approvalToken: decision.approvalToken }).expect(201)).body;
      expect(done).toMatchObject({ status: 'pr_open', prNumber: 7, prUrl: 'https://github.com/fixture-user/portfolio/pull/7' });
      const writes = calls.filter((x) => x.method !== 'GET');
      expect(writes.map((x) => `${x.method} ${x.path}`)).toEqual(['POST /repos/fixture-user/portfolio/git/refs', 'PUT /repos/fixture-user/portfolio/contents/data/projects.json', 'POST /repos/fixture-user/portfolio/pulls']);
      expect(writes[0].body).toEqual({ ref: expect.stringMatching(/^refs\/heads\/careeros\/portfolio-/), sha: 'base000sha' });
      expect(Buffer.from(writes[1].body.content, 'base64').toString('utf8')).toBe(prep.after); // exactly what was approved
      expect(writes[1].body.sha).toBe('file000sha');
      expect(writes[2].body.body).toContain('never merges');
      expect(calls.some((x) => /merge/.test(x.path))).toBe(false); // CareerOS never merges
      await post('/portfolio/publish/execute', { approvalId: prep.approval.id, approvalToken: decision.approvalToken }).expect(403); // one time

      expect((await post('/portfolio/refresh').expect(201)).body).toMatchObject({ checked: 1, published: 0 });
      merged = true;
      files['data/projects.json'] = prep.after; // the merge lands on main in the fake
      expect((await post('/portfolio/refresh').expect(201)).body).toMatchObject({ published: 1 });
      expect((await get(`/portfolio/items/${id}`).expect(200)).body.status).toBe('published');

      // A rejected publish returns the entry to "reviewed".
      await patch(`/portfolio/items/${id}`, { summary: 'A hospital management system for appointments and billing, updated.' }).expect(200);
      await post(`/portfolio/items/${id}/review`).expect(201);
      // A file GitHub returns without content (over 1 MB) is refused, never overwritten.
      await agent.put('/api/v1/portfolio/settings').set('x-csrf-token', csrf).send({ repo: 'fixture-user/portfolio', path: 'data/big.json', format: 'json' }).expect(200);
      expect((await post('/portfolio/publish', { itemIds: [id] }).expect(400)).body.message).toMatch(/too large/);
      await agent.put('/api/v1/portfolio/settings').set('x-csrf-token', csrf).send({ repo: 'fixture-user/portfolio', path: 'data/projects.json', format: 'json' }).expect(200);
      const prep2 = (await post('/portfolio/publish', { itemIds: [id] }).expect(201)).body;
      expect(prep2.updated).toEqual(['fixture-hospital-app']);
      await post(`/approvals/${prep2.approval.id}/decision`, { approve: false }).expect(201);
      const listed = (await get('/portfolio/items').expect(200)).body;
      expect(listed.items[0]).toMatchObject({ status: 'reviewed', note: expect.stringMatching(/not approved/) });
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('custom sources refuse non-https and internal URLs', async () => {
    await post('/job-sources/custom/preview', { type: 'rss', label: 'Bad feed', url: 'http://example.com/feed' }).expect(400);
    const r = await post('/job-sources/custom/preview', { type: 'rss', label: 'Internal feed', url: 'https://127.0.0.1/feed' }).expect(201);
    expect(r.body.ok).toBe(false);
  });

  it('revoking clears stored credentials and removal deletes tools', async () => {
    await post(`/mcp/servers/${serverId}/disconnect`, { revoke: true }).expect(201);
    await agent.delete(`/api/v1/mcp/servers/${serverId}`).set('x-csrf-token', csrf).expect(200);
    expect((await get('/mcp/servers').expect(200)).body).toEqual([]);
  });
});
