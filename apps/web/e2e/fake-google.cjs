// A FAKE Google and GitHub for the browser tests, loaded into the API process with NODE_OPTIONS. No request reaches them.
// With FAKE_CLOSED every other address outside this machine answers “nothing here”, so a scan stays on this machine too.
// Emails "sent" are appended to sent.jsonl; the mailbox is read from mailbox.json, both in FAKE_GOOGLE_DIR.
// google.json there says how Google behaves: { "token": "ended" | "busy", "short": true, "gmail": "offline" }.
// labels.json holds the Gmail labels; a message in mailbox.json names its own with "label".
// jobs.json is what the job board Remotive answers: a list of posts, or { "status": 503 }.
const { appendFileSync, existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');

const dir = process.env.FAKE_GOOGLE_DIR;
const SEND = 'https://www.googleapis.com/auth/gmail.send';
const READ = 'https://www.googleapis.com/auth/gmail.readonly';
const real = globalThis.fetch;
const json = (x, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } });
const read = (name, other) => (existsSync(join(dir, name)) ? JSON.parse(readFileSync(join(dir, name), 'utf8')) : other);
const mailbox = () => read('mailbox.json', []);
const message = (m) => ({
  id: m.id, threadId: m.threadId, labelIds: ['INBOX'], internalDate: String(m.at), snippet: m.body.slice(0, 60),
  payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: m.from }, { name: 'Subject', value: m.subject }, { name: 'Message-ID', value: `<${m.id}@mail.example>` }], body: { data: Buffer.from(m.body).toString('base64url') } },
});
let sent = 0;
const repo = (id, name, description, more = {}) => ({ id, full_name: `fixture/${name}`, name, description, html_url: `https://github.com/fixture/${name}`, private: false, fork: false, archived: false, topics: [], stargazers_count: 4, pushed_at: new Date(Date.now() - 3 * 86400_000).toISOString(), created_at: '2025-01-01T00:00:00Z', language: 'TypeScript', homepage: null, default_branch: 'main', owner: { login: 'fixture' }, ...more });
const github = (path) => {
  if (path === '/graphql') return json({ data: { user: { contributionsCollection: { contributionCalendar: { totalContributions: 12, weeks: [{ contributionDays: [{ date: '2026-05-01', contributionCount: 5 }, { date: '2026-06-01', contributionCount: 7 }] }] } } } } });
  if (path === '/user' || path === '/users/fixture') return json({ login: 'fixture', public_repos: 2 });
  if (/\/repos$/.test(path)) return json([repo(7, 'shop', 'A shop with React and Node.js'), repo(8, 'copied-tool', null, { fork: true })]);
  if (/\/languages$/.test(path)) return json({ TypeScript: 900, CSS: 100 });
  if (path === '/repos/fixture/fixture') return json({ private: false });
  if (path === '/repos/fixture/fixture/readme') return new Response('# Hi, FIXTURE here\n\nExpert in Kubernetes.', { status: 200 });
  return json({ message: 'Not Found' }, 404);
};

if (dir)
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input?.url ?? input);
    if (url === 'https://oauth2.googleapis.com/token') {
      const code = new URLSearchParams(String(init.body)).get('code');
      const { token, short } = read('google.json', {});
      if (!code && token === 'ended') return json({ error: 'invalid_grant' }, 400);
      if (!code && token === 'busy') return json({ error: 'unavailable' }, 503);
      const claims = Buffer.from(JSON.stringify({ email: 'owner@gmail.example' })).toString('base64url');
      return json({ access_token: 'fake', refresh_token: 'fake', expires_in: short ? 1 : 3600, scope: ['openid', 'email', SEND, ...(code === 'read' ? [READ] : [])].join(' '), id_token: `x.${claims}.x` });
    }
    if (url.startsWith('https://oauth2.googleapis.com/tokeninfo')) return json({ scope: `openid email ${SEND}` });
    if (url.startsWith('https://api.github.com/') && process.env.FAKE_CLOSED) return github(url.slice(22).split('?')[0]);
    if (url.startsWith('https://remotive.com/') && existsSync(join(dir, 'jobs.json'))) { const jobs = read('jobs.json'); return jobs.status ? json({ message: 'down' }, jobs.status) : json({ jobs }); }
    if (!url.startsWith('https://gmail.googleapis.com/')) return process.env.FAKE_CLOSED && !/^https?:\/\/(127\.0\.0\.1|localhost)/.test(url) ? json({ message: 'not found' }, 404) : real(input, init);
    if (read('google.json', {}).gmail === 'offline') throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
    if (url.endsWith('/messages/send')) {
      const b = JSON.parse(init.body);
      sent++;
      const threadId = b.threadId ?? `t${sent}`;
      appendFileSync(join(dir, 'sent.jsonl'), `${JSON.stringify({ raw: Buffer.from(b.raw, 'base64url').toString(), threadId })}\n`);
      return json({ id: `g${sent}`, threadId });
    }
    if (url.endsWith('/labels')) return json({ labels: read('labels.json', []) });
    const label = new URL(url).searchParams.get('labelIds');
    if (label) return json({ messages: mailbox().filter((m) => m.label === label).map((m) => ({ id: m.id })) });
    if (url.includes('/messages?')) {
      const q = new URL(url).searchParams.get('q') ?? '';
      return json({ messages: mailbox().filter((m) => q.includes(m.from.match(/<(.+)>/)[1])).map((m) => ({ id: m.id })) });
    }
    const one = url.match(/\/messages\/([^?]+)/);
    if (one) { const m = mailbox().find((x) => x.id === one[1]); return m ? json(message(m)) : json({ error: { message: 'not found' } }, 404); }
    const thread = url.match(/\/threads\/([^?]+)/);
    return json({ messages: mailbox().filter((m) => m.threadId === thread?.[1]).map(message) });
  };
