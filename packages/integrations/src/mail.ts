/**
 * Emails about jobs: an email file, a job alert, a hiring email. Everything is read from the email itself. Links are cleaned and
 * kept, and never opened: most of these sites do not allow automated reading.
 */
import { platformLabel, platformOf, stripHtml } from '@careeros/shared';

export interface Mail {
  id: string | null;
  from: string | null;
  fromName: string | null;
  subject: string;
  date: Date | null;
  text: string;
  html: string;
}

// ---------- an email file ----------

const MAX_PARTS = 60;
const decodeWith = (b: Buffer, charset?: string | null): string => {
  try {
    return new TextDecoder((charset ?? 'utf-8').toLowerCase()).decode(b);
  } catch {
    return b.toString('utf8');
  }
};
const quoted = (s: string): Buffer => Buffer.from(s.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_m, h: string) => String.fromCharCode(parseInt(h, 16))), 'latin1');
/** "=?UTF-8?B?…?=" in a subject or a name. */
export const decodeWords = (s: string): string =>
  s.replace(/(=\?[^?]+\?[bq]\?[^?]*\?=)\s+(?==\?)/gi, '$1').replace(/=\?([^?*]+)(?:\*[^?]*)?\?([bq])\?([^?]*)\?=/gi, (_m, cs: string, enc: string, body: string) => decodeWith(enc.toLowerCase() === 'b' ? Buffer.from(body, 'base64') : quoted(body.replace(/_/g, ' ')), cs));

function headersOf(raw: string): { head: Map<string, string>; body: string } {
  const m = raw.match(/\r?\n\r?\n/);
  const at = m ? m.index! : raw.length;
  const head = new Map<string, string>();
  for (const line of raw.slice(0, at).replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0 && !head.has(line.slice(0, i).toLowerCase())) head.set(line.slice(0, i).trim().toLowerCase(), line.slice(i + 1).trim());
  }
  return { head, body: m ? raw.slice(at + m[0].length) : '' };
}

/** Null when the file is not an email. Attachments are not opened. */
export function parseEml(buf: Buffer): Mail | null {
  // Read byte by byte first: each part says itself how its letters are written.
  const { head, body } = headersOf(buf.toString('latin1'));
  if (!head.has('from') || !(head.has('subject') || head.has('date') || head.has('message-id'))) return null;
  const out = { text: '', html: '' };
  let parts = 0;
  const walk = (h: Map<string, string>, b: string, depth: number) => {
    if (++parts > MAX_PARTS || depth > 6) return;
    const type = h.get('content-type') ?? 'text/plain';
    const boundary = type.match(/boundary="?([^";]+)"?/i)?.[1];
    if (/^multipart\//i.test(type) && boundary) {
      for (const p of b.split(`--${boundary}`).slice(1)) {
        if (p.startsWith('--')) break;
        const x = headersOf(p.replace(/^\r?\n/, ''));
        walk(x.head, x.body, depth + 1);
      }
      return;
    }
    if (/^attachment/i.test(h.get('content-disposition') ?? '') || !/^text\/(plain|html)/i.test(type)) return;
    const enc = (h.get('content-transfer-encoding') ?? '').toLowerCase();
    const bytes = enc === 'base64' ? Buffer.from(b, 'base64') : enc === 'quoted-printable' ? quoted(b) : Buffer.from(b, 'latin1');
    const s = decodeWith(bytes, type.match(/charset="?([^";\s]+)"?/i)?.[1]);
    const k = /^text\/html/i.test(type) ? 'html' : 'text';
    out[k] ||= s;
  };
  walk(head, body, 0);
  const field = (k: string) => decodeWords(decodeWith(Buffer.from(head.get(k) ?? '', 'latin1')));
  const from = field('from');
  const date = head.get('date') ? new Date(head.get('date')!) : null;
  return { id: head.get('message-id') ?? null, from: from.match(/[^\s<>"]+@[^\s<>"]+/)?.[0]?.toLowerCase() ?? null, fromName: from.replace(/<[^>]*>/, '').replace(/"/g, '').trim() || null, subject: field('subject'), date: date && !Number.isNaN(+date) ? date : null, ...out };
}

export const mailText = (m: Pick<Mail, 'text' | 'html'>): string => (m.text.trim() ? m.text.replace(/\r\n?/g, '\n') : stripHtml(m.html)).trim();

// ---------- a job alert ----------

export interface AlertJob {
  title: string;
  company: string | null;
  location: string | null;
  salaryText: string | null;
  url: string;
  externalId: string;
  platform: string;
  /** The lines of the email this was read from. */
  text: string;
}

/** The address of a job page without the parts that identify you, and its number on that site. Null for any other address. */
export function jobAddress(raw: string): { url: string; id: string; platform: string } | null {
  let u: URL;
  try {
    u = new URL(raw.replace(/&amp;/g, '&'));
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol)) return null;
  const platform = platformOf(u.href);
  if (!platform || platform === 'web') return null;
  const p = u.pathname;
  const hit = (id: string | null | undefined, path: string) => (id ? { url: `https://${path}`, id, platform } : null);
  if (platform === 'linkedin') { const id = p.match(/\/jobs\/view\/(?:[^/]*-)?(\d{5,})/)?.[1] ?? (/\/jobs\//.test(p) ? u.searchParams.get('currentJobId') : null); return hit(id, `www.linkedin.com/jobs/view/${id}`); }
  if (platform === 'naukri') { const m = p.match(/^\/(job-listings-[\w-]*?(\d{6,}))\/?$/); return hit(m?.[2], `www.naukri.com/${m?.[1]}`); }
  if (platform === 'indeed') { const id = u.searchParams.get('jk') ?? u.searchParams.get('vjk'); return hit(id && /^[a-f0-9]{8,}$/i.test(id) ? id : null, `${u.hostname}/viewjob?jk=${id}`); }
  if (platform === 'foundit') { const m = p.match(/^\/(job\/[\w-]*?(\d{5,}))\/?$/) ?? p.match(/^\/(seeker\/job-details)$/); const id = m?.[2] ?? u.searchParams.get('id'); return hit(m && id, m?.[2] ? `www.foundit.in/${m[1]}` : `www.foundit.in/seeker/job-details?id=${id}`); }
  if (platform === 'glassdoor') { const id = u.searchParams.get('jl') ?? u.searchParams.get('jobListingId') ?? p.match(/JV_[\w,]*?KO.*?(\d{8,})/)?.[1]; return hit(id && /^\d+$/.test(id) ? id : null, `${u.hostname}/job-listing/?jl=${id}`); }
  const one: Record<string, RegExp> = { wellfound: /^\/(?:jobs|l)\/((\d+)[\w-]*)\/?$/, cutshort: /^\/job\/([\w-]*?-(\w{8}))\/?$/, instahyre: /^\/job-((\d+)-[\w-]*)\/?$/, internshala: /^\/(?:job|internship)\/detail\/([\w-]*?(\d{8,}))\/?$/ };
  const m = one[platform] && p.match(one[platform]!);
  return m ? hit(m[2], `${u.hostname}${p.replace(/\/$/, '')}`) : null;
}

const BUTTON = /^(?:view|see|apply|open|show|save|details|more|learn|read|easy apply|quick apply|start|check|get|visit|click|unsubscribe|manage|edit|all jobs|new|logo|image|share)\b.{0,40}$/i;
const NOISE = /\b(?:ago|applicants?|actively (?:hiring|recruiting)|easy apply|quick apply|promoted|early applicant|connections?|alumni|unsubscribe|manage alerts?|jobs? (?:alert|match)|recommended|just posted|be the first|new jobs?|fast growing|posted (?:on|today)|premium|responsive employer|school|see all|view job|top applicant|reviews?|rating|this message|privacy|help cent)\b|^[\d.]+\s?(?:★|stars?)?$|^[\s•·|*=_—–-]*$|^https?:/i;
const MONEY = /(?:₹|rs\.?|inr|\$|usd|€|eur|£|gbp)\s?\d|\d\s?(?:lpa|lacs?|lakhs?)\b|not disclosed/i;
const YEARS = /^\d+\s?(?:-|–|to)?\s?\d*\+?\s?(?:yrs?|years?)\b/i;
const MARK = /\u27e6([^\u27e7]*)\u27e7/;
const clean = (s: string) => s.replace(/\u27e6[^\u27e7]*\u27e7/g, '').replace(/[\u200b-\u200f\u034f\u00ad]/g, '').replace(/\s+/g, ' ').trim();

function details(lines: string[]): Pick<AlertJob, 'company' | 'location' | 'salaryText'> {
  let company: string | null = null;
  let location: string | null = null;
  let salaryText: string | null = null;
  for (const line of lines) {
    if (NOISE.test(line)) continue;
    for (const part of line.split(/\s+[·•|]\s+/)) {
      const x = part.trim();
      if (!x || x.length > 120 || NOISE.test(x) || YEARS.test(x)) continue;
      if (MONEY.test(x)) { if (!/not disclosed/i.test(x)) salaryText ??= x; }
      else if (!company) company = x;
      else if (!location) location = x;
    }
  }
  return { company, location, salaryText };
}

/** The jobs an alert email lists. Only what stands in the email: usually title, company and place. */
export function alertJobs(m: Pick<Mail, 'text' | 'html'>): AlertJob[] {
  const out = new Map<string, AlertJob>();
  if (m.html) {
    const marked = m.html.replace(/<(head|style|script)\b[\s\S]*?<\/\1>/gi, '').replace(/<a\b[^>]*?href\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>/gi, (_x, a: string | undefined, b: string | undefined, inner: string) => {
      const at = jobAddress(a ?? b ?? '');
      return at ? `<p>\u27e6${at.url}\u27e7${inner.replace(/<\/(?:p|div|td|tr|h\d|li)>|<br\s*\/?>/gi, ' \u2028 ')}</p>` : ` ${inner} `;
    });
    let cur: { at: NonNullable<ReturnType<typeof jobAddress>>; title: string; lines: string[] } | null = null;
    const done = () => {
      if (cur?.title && !out.has(cur.at.id)) out.set(cur.at.id, { title: cur.title, ...details(cur.lines), url: cur.at.url, externalId: cur.at.id, platform: cur.at.platform, text: [cur.title, ...cur.lines.filter((l) => !NOISE.test(l))].slice(0, 8).join('\n') });
    };
    for (const raw of stripHtml(marked.replace(/<\/(?:td|th|table)>/gi, '</p>')).split('\n')) {
      const mark = raw.match(MARK)?.[1];
      const words = raw.split('\u2028').map(clean).filter(Boolean);
      if (mark) {
        const at = jobAddress(mark)!;
        if (cur?.at.id !== at.id) { done(); cur = { at, title: '', lines: [] }; }
        const text = words.filter((w) => !BUTTON.test(w));
        if (!cur!.title && text[0] && text[0].length <= 160) { cur!.title = text[0]; cur!.lines.push(...text.slice(1)); }
        else if (cur!.title) cur!.lines.push(...text.filter((w) => w !== cur!.title));
      } else if (cur?.title && cur.lines.length < 12) cur.lines.push(...words);
    }
    done();
  }
  if (out.size) return [...out.values()].slice(0, 100);
  // The plain text form: the lines above an address belong to it.
  let block: string[] = [];
  for (const raw of m.text.split(/\r?\n/)) {
    const line = clean(raw);
    const link = line.match(/https?:\/\/\S+/)?.[0]?.replace(/[)>\].,]+$/, '');
    const at = link ? jobAddress(link) : null;
    if (at) {
      const before = clean(line.replace(/https?:\/\/\S+/, '')).replace(/[:(<-]+$/, '').trim();
      const lines = [...block, ...(before && !BUTTON.test(before) ? [before] : [])].filter((l) => !NOISE.test(l));
      if (lines[0] && lines[0].length <= 160 && !out.has(at.id)) out.set(at.id, { title: lines[0], ...details(lines.slice(1)), url: at.url, externalId: at.id, platform: at.platform, text: lines.slice(0, 8).join('\n') });
      block = [];
    } else if (/^[-=_*\s]{4,}$/.test(line)) block = [];
    else if (link) continue;
    else if (line) block.push(line);
    else if (block.length > 5) block = [];
  }
  return [...out.values()].slice(0, 100);
}

/** An answer to your own application, a sign-in notice or an invoice is not a source of openings. */
const NOT_JOBS = /\b(?:your application|application (?:was )?(?:sent|viewed|received|submitted|update)|applied to|you applied|thank(?:s| you) for (?:applying|your (?:application|interest))|verify|verification|password|sign[- ]?in|security|receipt|invoice|subscription|viewed your profile|who'?s viewed|interview (?:invitation|scheduled|confirmation)|invitation to connect|wants to connect|birthday|work anniversary)\b/i;
export type JobMail = { kind: 'alert'; platform: string; label: string; jobs: AlertJob[] } | { kind: 'text'; text: string } | { kind: 'other'; why: string };

export function readJobMail(m: Mail): JobMail {
  if (NOT_JOBS.test(m.subject)) return { kind: 'other', why: 'The subject says it is about something else' };
  const jobs = alertJobs(m);
  if (jobs.length) return { kind: 'alert', platform: jobs[0]!.platform, label: `${platformLabel(jobs[0]!.platform)} alert`, jobs };
  const text = mailText(m);
  return text.length >= 20 ? { kind: 'text', text: `${m.subject}\n\n${text}`.trim() } : { kind: 'other', why: 'The email has no readable text' };
}
