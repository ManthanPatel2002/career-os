// A FAKE Google for the browser tests, loaded into the API process with NODE_OPTIONS. No request reaches Google.
// Emails "sent" are appended to sent.jsonl; the mailbox is read from mailbox.json, both in FAKE_GOOGLE_DIR.
const { appendFileSync, existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');

const dir = process.env.FAKE_GOOGLE_DIR;
const SEND = 'https://www.googleapis.com/auth/gmail.send';
const READ = 'https://www.googleapis.com/auth/gmail.readonly';
const real = globalThis.fetch;
const json = (x, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } });
const mailbox = () => (existsSync(join(dir, 'mailbox.json')) ? JSON.parse(readFileSync(join(dir, 'mailbox.json'), 'utf8')) : []);
const message = (m) => ({
  id: m.id, threadId: m.threadId, labelIds: ['INBOX'], internalDate: String(m.at), snippet: m.body.slice(0, 60),
  payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: m.from }, { name: 'Subject', value: m.subject }, { name: 'Message-ID', value: `<${m.id}@mail.example>` }], body: { data: Buffer.from(m.body).toString('base64url') } },
});
let sent = 0;

if (dir)
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input?.url ?? input);
    if (url === 'https://oauth2.googleapis.com/token') {
      const code = new URLSearchParams(String(init.body)).get('code');
      const claims = Buffer.from(JSON.stringify({ email: 'owner@gmail.example' })).toString('base64url');
      return json({ access_token: 'fake', refresh_token: 'fake', expires_in: 3600, scope: ['openid', 'email', SEND, ...(code === 'read' ? [READ] : [])].join(' '), id_token: `x.${claims}.x` });
    }
    if (!url.startsWith('https://gmail.googleapis.com/')) return real(input, init);
    if (url.endsWith('/messages/send')) {
      const b = JSON.parse(init.body);
      sent++;
      const threadId = b.threadId ?? `t${sent}`;
      appendFileSync(join(dir, 'sent.jsonl'), `${JSON.stringify({ raw: Buffer.from(b.raw, 'base64url').toString(), threadId })}\n`);
      return json({ id: `g${sent}`, threadId });
    }
    if (url.includes('/messages?')) {
      const q = new URL(url).searchParams.get('q') ?? '';
      return json({ messages: mailbox().filter((m) => q.includes(m.from.match(/<(.+)>/)[1])).map((m) => ({ id: m.id })) });
    }
    const one = url.match(/\/messages\/([^?]+)/);
    if (one) { const m = mailbox().find((x) => x.id === one[1]); return m ? json(message(m)) : json({ error: { message: 'not found' } }, 404); }
    const thread = url.match(/\/threads\/([^?]+)/);
    return json({ messages: mailbox().filter((m) => m.threadId === thread?.[1]).map(message) });
  };
