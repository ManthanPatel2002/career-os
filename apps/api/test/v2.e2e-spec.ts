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

let sent: string[] = [];
function startMcp(): Promise<{ http: Server; url: string }> {
  const http = createServer(async (req, res) => {
    const server = new McpServer({ name: 'fixture-jobs', version: '1.0.0' });
    server.registerTool('search_jobs', { description: 'Search FIXTURE jobs', inputSchema: { q: z.string().optional() }, annotations: { readOnlyHint: true } }, async () => ({
      content: [{ type: 'text', text: JSON.stringify({ jobs: [{ id: 'f1', title: 'FIXTURE Node.js Developer', link: 'https://example.com/f1', place: 'Remote' }] }) }],
    }));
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
