import type { Mail } from '@careeros/integrations';

/** Reading single Gmail messages: only what a search for known addresses returns, as plain text. */
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';

export interface ReceivedMail {
  gmailId: string;
  threadId: string | null;
  from: string;
  fromName: string | null;
  subject: string;
  body: string;
  at: Date;
  messageIdHeader: string | null;
  /** True for messages the user wrote. */
  own: boolean;
}

export async function gmailGet(token: string, path: string): Promise<any> {
  const r = await fetch(`${API}${path}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Gmail API ${r.status}: ${j?.error?.message ?? 'read failed'}`);
  return j;
}

/** `from:(a OR b)` searches of at most `size` addresses, so the query stays short. */
export function searchesFor(addresses: string[], after: Date, size = 20): string[] {
  const safe = [...new Set(addresses.map((a) => a.trim().toLowerCase()))].filter((a) => /^[^\s@(){}"]+@[^\s@(){}"]+$/.test(a));
  const out: string[] = [];
  for (let i = 0; i < safe.length; i += size) out.push(`from:(${safe.slice(i, i + size).join(' OR ')}) after:${Math.floor(+after / 1000)} -in:spam -in:trash`);
  return out;
}

const decode = (d?: string) => (d ? Buffer.from(d, 'base64url').toString('utf8') : '');
const unescape = (s: string) => s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const plain = (html: string) => unescape(html.replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, ''));

const find = (x: any, mime: string): string => (x?.mimeType === mime && x.body?.data ? decode(x.body.data) : (x?.parts ?? []).map((y: any) => find(y, mime)).find(Boolean) ?? '');

function textPart(p: any): string {
  return find(p, 'text/plain') || plain(find(p, 'text/html'));
}

/** The new text of an answer, without the older messages quoted under it. */
export function withoutQuote(s: string): string {
  const text = s.replace(/\r/g, '');
  const cut = [/^On .{5,200}wrote:\s*$/m, /^-{2,}\s*Original Message\s*-{2,}/im, /^From: .+\n(?:Sent|Date): .+/m].map((r) => text.search(r)).filter((i) => i > 0);
  const head = cut.length ? text.slice(0, Math.min(...cut)) : text;
  const kept = head.replace(/(?:^>.*\n?)+\s*$/m, '').trim();
  return (kept || text.trim()).replace(/\n{3,}/g, '\n\n').slice(0, 20000);
}

export function parseMail(m: any): ReceivedMail {
  const h = (n: string) => m.payload?.headers?.find((x: any) => x.name?.toLowerCase() === n)?.value ?? null;
  const from = String(h('from') ?? '');
  const addr = from.match(/<([^<>\s]+@[^<>\s]+)>/)?.[1] ?? from.trim();
  const name = from.includes('<') ? from.slice(0, from.indexOf('<')).replace(/"/g, '').trim() : '';
  return {
    gmailId: m.id,
    threadId: m.threadId ?? null,
    from: addr.toLowerCase(),
    fromName: name || null,
    subject: String(h('subject') ?? '(no subject)').slice(0, 300),
    body: withoutQuote(textPart(m.payload) || String(m.snippet ?? '')),
    at: new Date(Number(m.internalDate) || Date.now()),
    messageIdHeader: h('message-id'),
    own: (m.labelIds ?? []).some((l: string) => l === 'SENT' || l === 'DRAFT'),
  };
}

/** A whole message in the form an email file has too, so both are read, and recognised, the same way. Attachments are not fetched. */
export function wholeMail(m: any): Mail & { own: boolean } {
  const p = parseMail(m);
  return { id: p.messageIdHeader ?? `gmail:${m.id}`, from: p.from || null, fromName: p.fromName, subject: p.subject, date: p.at, text: find(m.payload, 'text/plain'), html: find(m.payload, 'text/html'), own: p.own };
}
