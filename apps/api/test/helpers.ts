/** Starts one app on its own database for a test file. All persons and companies in these tests are invented. */
import type { INestApplication } from '@nestjs/common';
import mongoose from 'mongoose';
import { rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createRequire } from 'node:module';
import request from 'supertest';

const load = createRequire(__filename);

export interface Me {
  id: string;
  get: (u: string) => request.Test;
  post: (u: string, b?: object) => request.Test;
  put: (u: string, b?: object) => request.Test;
  patch: (u: string, b?: object) => request.Test;
  del: (u: string) => request.Test;
  file: (u: string, buf: Buffer, name: string, type?: string) => request.Test;
  /** The bytes of a download. */
  bytes: (u: string) => Promise<{ status: number; body: Buffer; headers: Record<string, string> }>;
}

export async function startApp(slot: string) {
  const uri = (process.env.E2E_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/careeros_e2e').trim().replace(/careeros_e2e/, `careeros_${slot}_e2e`);
  process.env.MONGODB_URI = uri;
  process.env.NODE_ENV = 'test';
  process.env.ENABLE_QUEUES = 'false';
  process.env.STORAGE_DIR = `${__dirname}/../.e2e-storage-${slot}`;
  process.env.OLLAMA_URL = 'http://127.0.0.1:9';
  const c = await mongoose.createConnection(uri).asPromise();
  await c.dropDatabase();
  await c.close();
  const { createApp } = load('../dist/main.js');
  const { DbService } = load('../dist/database/database.module.js');
  const app: INestApplication = await createApp();
  await app.init();
  const db = app.get(DbService) as any;
  const person = async (key: string, name = 'FIXTURE Person'): Promise<Me> => {
    const a = request.agent(app.getHttpServer());
    const email = `${key}@example.com`;
    const csrf = (await a.post('/api/v1/auth/register').send({ name, email, password: 'Correct-Horse-9-Battery' }).expect(201)).body.csrfToken;
    const id = String((await db.users.findOne({ email }).lean())._id);
    const p = (u: string) => `/api/v1${u}`;
    return {
      id,
      get: (u) => a.get(p(u)),
      post: (u, b = {}) => a.post(p(u)).set('x-csrf-token', csrf).send(b),
      put: (u, b = {}) => a.put(p(u)).set('x-csrf-token', csrf).send(b),
      patch: (u, b = {}) => a.patch(p(u)).set('x-csrf-token', csrf).send(b),
      del: (u) => a.delete(p(u)).set('x-csrf-token', csrf),
      file: (u, buf, filename, contentType = 'application/octet-stream') => a.post(p(u)).set('x-csrf-token', csrf).attach('file', buf, { filename, contentType }),
      bytes: async (u) => {
        const r = await a.get(p(u)).buffer(true).parse((res, cb) => {
          const parts: Buffer[] = [];
          res.on('data', (x: Buffer) => parts.push(x));
          res.on('end', () => cb(null, Buffer.concat(parts)));
        });
        return { status: r.status, body: r.body as Buffer, headers: r.headers as Record<string, string> };
      },
    };
  };
  return { app, db, person, load, stop: async () => { await app.close(); rmSync(process.env.STORAGE_DIR!, { recursive: true, force: true }); } };
}

/** A stand-in for a language model. It answers what a test tells it to, and keeps what it was asked. */
export async function fakeModel() {
  const asked: string[] = [];
  const state: { reply: unknown } = { reply: {} };
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      asked.push(body);
      const r = typeof state.reply === 'function' ? state.reply(body) : state.reply;
      const content = typeof r === 'string' ? r : JSON.stringify(r);
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ model: 'fake', message: { role: 'assistant', content }, done: true, choices: [{ message: { content } }] }));
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const provider = { id: 'fake', kind: 'ollama', label: 'FAKE', baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, model: 'fake', enabled: true, allowPersonalData: true };
  return { asked, state, provider, stop: () => server.close() };
}
