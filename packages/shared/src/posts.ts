/**
 * Reads a hiring post: what it is, and what it says. Rules only, no model.
 * Every value comes with the words it was read from. What the post does not say stays empty.
 */
import type { EmploymentType, Seniority, WorkMode } from './constants';
import { durationIn } from './leads';
import { CITIES, COUNTRIES, NOT_A_NAME, PLAIN_WORDS, POST_SKILLS, REGIONS, ROLE_HEADS, ROLE_MODIFIERS, STACKS, TITLE_NOISE } from './post-words';
import { detectSeniority } from './requirements';
import { extractSalary, type Salary } from './salary';
import { extractSkills } from './skills';

/** Raise when the reader changes. Stored readings keep the version they were made with. */
export const POST_READER_VERSION = 1;

export const POST_KINDS = ['opening', 'project', 'referral', 'closed', 'not_opening', 'unclear'] as const;
export type PostKind = (typeof POST_KINDS)[number];
export const POST_KIND_LABELS: Record<PostKind, string> = { opening: 'Job opening', project: 'Freelance project', referral: 'Referral offer', closed: 'Already closed', not_opening: 'Not an opening', unclear: 'Unclear' };
/** Kinds that become openings in the list. */
export const LISTED_KINDS = ['opening', 'project', 'referral'] as const;

export const AUTHOR_TYPES = ['hr', 'recruiter', 'founder', 'employee', 'agency', 'individual', 'unknown'] as const;
export type AuthorType = (typeof AUTHOR_TYPES)[number];
export const AUTHOR_TYPE_LABELS: Record<AuthorType, string> = { hr: 'HR', recruiter: 'Recruiter', founder: 'Founder', employee: 'Employee', agency: 'Agency', individual: 'Individual', unknown: 'Not known' };
export const CONTACT_WAYS = ['email', 'whatsapp', 'phone', 'link', 'dm', 'comment'] as const;
export type ContactWay = (typeof CONTACT_WAYS)[number];
export const CONTACT_WAY_LABELS: Record<ContactWay, string> = { email: 'By email', whatsapp: 'By WhatsApp', phone: 'By phone', link: 'Through a link', dm: 'By direct message', comment: 'By a comment' };

/** Longer texts are read up to here. The original is kept in full. */
export const MAX_POST = 12_000;

export type Sure = 'high' | 'medium' | 'low';
export interface Fact<T = string> {
  value: T;
  /** The words of the post this was read from. Empty only when you entered the value yourself. */
  quote: string;
  sure: Sure;
  by: 'rules' | 'ai' | 'you';
}
export interface OpeningFacts {
  title: Fact | null;
  seniority: Seniority | null;
  company: Fact | null;
  industry: Fact | null;
  skills: Fact<string[]> | null;
  preferred: Fact<string[]> | null;
  years: Fact<{ min: number | null; max: number | null }> | null;
  education: Fact | null;
  employment: Fact<EmploymentType> | null;
  work: Fact<WorkMode> | null;
  places: Fact<string[]> | null;
  /** Remote work is limited to this country or region. */
  remoteFrom: Fact | null;
  pay: Fact<Salary> | null;
  /** The day as YYYY-MM-DD. */
  deadline: Fact | null;
  joining: Fact | null;
  duration: Fact | null;
  duties: Fact<string[]> | null;
}
export interface PublisherFacts {
  name: Fact | null;
  type: Fact<AuthorType> | null;
  profileUrl: string | null;
  headline: string | null;
  email: Fact | null;
  phone: Fact | null;
  link: Fact | null;
  how: Fact<ContactWay[]> | null;
}
export interface PostReading {
  version: number;
  kind: PostKind;
  sure: Sure;
  /** Why it was read as this kind, with a quote each. */
  reasons: Array<{ why: string; quote: string }>;
  /** Further labels: remote, contract, startup, … */
  tags: string[];
  openings: OpeningFacts[];
  publisher: PublisherFacts;
  /** Set when several openings share the years written once for all of them. */
  shared: { years: boolean };
}
export interface PostContext {
  now?: Date;
  platform?: string | null;
  authorName?: string | null;
  authorHeadline?: string | null;
  authorUrl?: string | null;
}

// ---------- text ----------

/** Fancy letters (𝗛𝗶𝗿𝗶𝗻𝗴), full-width signs and odd spaces become plain ones. Quotes are taken from this text. */
export const plainPost = (text: string): string => text.normalize('NFKC').replace(/[\u200b-\u200f\u2060\ufeff\ufe0f]/g, '').replace(/[\u00a0\u2000-\u200a\u202f]/g, ' ').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').trim();
/** Do these words stand in the post? */
export const quoteStands = (text: string, quote: string): boolean => {
  const f = (s: string) => plainPost(s).toLowerCase().replace(/\s+/g, ' ').trim();
  const q = f(quote);
  return q.length > 0 && f(text).includes(q);
};

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The sentence or line around a place in the text, at most 180 signs. */
function around(t: string, at: number, len = 1): string {
  let from = t.lastIndexOf('\n', Math.max(0, at - 1)) + 1;
  let to = t.indexOf('\n', at + len);
  if (to < 0) to = t.length;
  const line = t.slice(from, to);
  for (const m of line.matchAll(/[.!?]\s+(?=[\p{Lu}\d*•#@"])/gu)) {
    const end = from + m.index! + 1;
    if (end <= at) from = end;
    else if (end >= at + len) { to = end; break; }
  }
  if (to - from > 180) {
    from = Math.max(from, at - 60);
    to = Math.min(to, from + 180);
  }
  return t.slice(from, to).trim();
}
const fact = <T>(value: T, quote: string, sure: Sure = 'high'): Fact<T> => ({ value, quote, sure, by: 'rules' });
interface Line { text: string; at: number }
const linesOf = (t: string): Line[] => { let at = 0; return t.split('\n').map((text) => { const l = { text, at }; at += text.length + 1; return l; }).filter((l) => l.text.trim()); };
const sentencesOf = (t: string): Line[] => linesOf(t).flatMap((l) => { const out: Line[] = []; let from = 0; for (const m of l.text.matchAll(/[.!?]+(?:\s+|$)/g)) { const to = m.index! + m[0].length; if (/\b(?:e\.g|i\.e|etc|Dr|Mr|Mrs|Ms|St|No|Rs|Min|Exp|B|M|Ph|D|Sr|Jr|approx)\.\s*$/i.test(l.text.slice(from, to))) continue; out.push({ text: l.text.slice(from, to), at: l.at + from }); from = to; } if (l.text.slice(from).trim()) out.push({ text: l.text.slice(from), at: l.at + from }); return out; });

// ---------- lines such as "Location: Pune" ----------

const LABELS: Record<string, RegExp> = {
  title: /^(?:job |open |current )?(?:role|position|title|designation|vacancy|opening|vacancies|openings|job opening|hiring|job opportunity|job post)(?: name| title| for| open)?$/i,
  company: /^(?:company|organi[sz]ation|employer|client|firm|bank|hospital|clinic|school|hotel|restaurant|shop|store|startup)(?: name)?$/i,
  place: /^(?:job |work |office )?(?:location|place|city|loc|based in|base location|venue)s?$/i,
  years: /^(?:min\.? |minimum |total |work |relevant |required )*(?:experience|exp|years of experience|yoe)\.?(?: required| needed)?$/i,
  skills: /^(?:key |mandatory |required |primary |must[- ]have |technical |core )*(?:skills?(?: ?set)?|tech(?:nology)?(?: stack)?|stack|tools|must know|must[- ]haves?|requirements?|technologies)(?: required| needed)?$/i,
  pay: /^(?:monthly |annual )?(?:salary|ctc|pay|package|compensation|budget|stipend|remuneration|rate|in-hand|salary range|pay range)(?: range| offered)?$/i,
  education: /^(?:education(?:al qualification)?|qualifications?|eligibility|degree)$/i,
  deadline: /^(?:deadline|last date(?: to apply)?|apply (?:by|before)|closing date|applications? close[s]?)$/i,
  joining: /^(?:notice(?: period)?|joining(?: time| date)?|availability|start(?: date)?)$/i,
  duration: /^(?:project |contract )?(?:duration|contract length|timeline|length|tenure)$/i,
  type: /^(?:job |employment |work )?(?:type|employment|engagement|nature of (?:job|work))$/i,
};
type Label = keyof typeof LABELS;
interface Labelled { value: string; quote: string; at: number }
const WORK_CELL = /\b(?:remote|hybrid|on-?site|in[- ](?:person|office)|full[- ]?time|part[- ]?time|contract|freelance|intern(?:ship)?)\b/i;
/**
 * A listing in the short form of job feeds: "💼 Accountant @ Tidewell", "Accountant - Tidewell - Remote",
 * or a role in one line and "🏢 Tidewell" in the next.
 */
function cardIn(t: string): { title: Line; company: Line } | null {
  const lines = linesOf(t).filter((l) => l.text.trim()).slice(0, 8);
  const part = (l: Line, text: string): Line => ({ text: text.trim(), at: l.at + l.text.indexOf(text) });
  for (const [i, l] of lines.entries()) {
    const at = l.text.match(/^[^\p{L}\p{N}]*(\p{L}.{2,120}?)\s+@\s+(\p{L}[^@|]{1,60}?)\s*$/u);
    if (at && titlesIn(at[1]!).length) return { title: part(l, at[1]!), company: part(l, at[2]!) };
    // "⚡ Remote Account Manager, Canada at Fogwich Labs." and nothing more in the line.
    const by = l.text.match(/^[^\p{L}\p{N}]*(\p{L}[^.!?]{2,120}?)\s+at\s+(\p{Lu}[^@|.,!?#:\n]{1,50}?(?:\.(?:com|io|ai|org|net))?)\s*(?:\.\s*$|\||,\s*\p{Lu}|👉|➡|$)/u);
    if (i < 2 && by && titlesIn(by[1]!).length && !/\b(?:hiring|looking|is|are|we|i|you|join|need\w*|role|position|openings?|opportunity)\b/i.test(by[1]!) && !placesIn(by[2]!).length) return { title: part(l, by[1]!), company: part(l, by[2]!) };
    // "Product Designer · Fogwich · Remote", or the role in one line and "Fogwich · Leeds (Remote)" in the next.
    const dots = l.text.split(/\s+·\s+/);
    if (dots.length > 2 && titlesIn(dots[0]!).length && dots.slice(2).some((x) => WORK_CELL.test(x) || placesIn(x).length) && !WORK_CELL.test(dots[1]!) && !placesIn(dots[1]!).length && /\p{L}/u.test(dots[1]!)) return { title: part(l, dots[0]!), company: part(l, dots[1]!) };
    if (i === 1 && dots.length === 2 && titlesIn(lines[0]!.text).length && /^[\p{L}\p{N}][\p{L}\p{N} &.-]{1,40}$/u.test(dots[0]!) && /\((?:remote|hybrid|on-?site)\)/i.test(dots[1]!)) return { title: part(lines[0]!, lines[0]!.text.replace(/^\W*(?:hiring\W+)?/i, '')), company: part(l, dots[0]!) };
    const house = l.text.match(/^\s*🏢\s*(\p{L}[^:|]{1,60}?)\s*$/u);
    const role = house && lines.slice(0, i).reverse().find((x) => titlesIn(x.text).length > 0);
    if (house && role) return { title: part(role, role.text.replace(/^[^\p{L}\p{N}]+/u, '').replace(/^.{2,60}? is hiring /i, '')), company: part(l, house[1]!) };
  }
  const cells = lines[0]?.text.split(/\s[-–—]\s/) ?? [];
  if (cells.length > 2 && cells.length < 6 && /^\W*(?:remote|hybrid|on-?site)\b/i.test(cells.at(-1)!) && titlesIn(cells[0]!).length && /^\s*\p{Lu}[^:]{1,50}$/u.test(cells.at(-2)!) && !WORK_CELL.test(cells.at(-2)!) && !placesIn(cells.at(-2)!).length) return { title: part(lines[0]!, cells[0]!), company: part(lines[0]!, cells.at(-2)!) };
  return null;
}
/** Does the post open like a listing? Then words further down ("how we work", "Series B") do not make it an article. */
function listingHead(t: string): Line | null {
  if (cardIn(t)) return linesOf(t).find((l) => l.text.trim()) ?? null;
  const head = linesOf(t)[0]!;
  const cells = head.text.length < 300 ? head.text.split(/\s+\|\s+/) : [];
  return cells.length > 2 && !/\b(?:seeking work|for hire|available)\b/i.test(head.text) && cells.some((x) => WORK_CELL.test(x) || placesIn(x).length > 0) ? head : null;
}
/** "Exp - 2 to 3 yrs", "📍 Pune": label, value and the whole line. */
function labelled(t: string): Partial<Record<Label, Labelled>> {
  const out: Partial<Record<Label, Labelled>> = {};
  const put = (k: Label, value: string, line: Line) => { if (!out[k] && value.trim()) out[k] = { value: value.trim(), quote: line.text.trim(), at: line.at }; };
  const parts = linesOf(t).flatMap((l) => (l.text.split(/\s\|\s/).length > 2 ? l.text.split(/\s\|\s/).map((text) => ({ text, at: l.at + l.text.indexOf(text) })) : [l]));
  for (const l of parts) {
    const m = l.text.match(/^[^\p{L}\p{N}]*([\p{L}][\p{L} .-]{1,32}?)\s*(?::|\s[-–—]|=)\s*(.+)$/u);
    if (m) for (const [k, re] of Object.entries(LABELS)) if (re.test(m[1]!.trim())) put(k as Label, m[2]!, l);
    const icon = l.text.match(/^\s*(📍|💰|💼|🎓|⏳|🛠)\s*(.+)$/u);
    if (icon && !/^[\p{L} ]{2,30}:/u.test(icon[2]!) && !(icon[1] === '💼' && !yearsIn(icon[2]!))) put(({ '📍': 'place', '💰': 'pay', '💼': 'years', '🎓': 'education', '⏳': 'duration', '🛠': 'skills' } as Record<string, Label>)[icon[1]!]!, icon[2]!, l);
  }
  const card = cardIn(t);
  if (card) { put('title', card.title.text, card.title); put('company', card.company.text, card.company); }
  // "Fogwich Labs | Backend Engineer | Remote (EU) | Full-time": the first line of many forum posts.
  const head = linesOf(t)[0];
  const cells = head && head.text.length < 300 ? head.text.split(/\s+\|\s+/).map((x) => x.trim()).filter(Boolean) : [];
  if (cells.length > 2 && !cells.some((x) => /^(?!https?:|roles?:)[\p{L} ]{2,30}:/iu.test(x))) {
    const later = cells.findIndex((x, i) => i > 0 && titlesIn(x).length > 0);
    const role = later > 0 ? later : titlesIn(cells[0]!).length ? 0 : -1;
    if (role >= 0 || cells.some((x) => WORK_CELL.test(x))) {
      if (role >= 0) put('title', cells[role]!, head!);
      const name = cells[0]!.replace(/\s*\([^)]*\)\s*$/, '');
      const nameless = /\bstealth\b/i.test(cells[0]!);
      const other = /\b(?:remote|hybrid|on-?site|full[- ]?time|part[- ]?time|contract|freelanc\w*|intern\w*|seeking|hiring)\b/i;
      if (role !== 0 && !nameless && /\p{L}/u.test(name) && name.length <= 60 && !other.test(name) && !placesIn(name).length && !/https?:|@/.test(name)) put('company', name, head!);
      const place = cells.find((x, i) => i !== role && (i > 0 || role === 0) && placesIn(x).length > 0);
      if (place) put('place', place, head!);
    }
  }
  return out;
}

// ---------- titles ----------

interface Word { w: string; low: string; at: number; end: number }
const wordsIn = (s: string): Word[] => [...s.matchAll(/\.?[\p{L}\p{N}][\p{L}\p{N}.+#&'/-]*/gu)].map((m) => { const w = m[0].replace(/[.'/&-]+$/, ''); return { w, low: w.toLowerCase(), at: m.index!, end: m.index! + w.length }; });
const single = (low: string) => (ROLE_HEADS.has(low) ? low : low.endsWith('sses') ? low.slice(0, -2) : low.endsWith('ies') ? `${low.slice(0, -3)}y` : low.endsWith('men') ? `${low.slice(0, -3)}man` : low.endsWith('s') ? low.slice(0, -1) : low);
/** "iOS/Android developer", "translator" and "waiters" end a title; "Lead generation" does not. */
const isHead = (w: Word) => ROLE_HEADS.has(single(w.low)) || ROLE_HEADS.has(single(w.low.split(/[/-]/).pop()!));
const capital = (w: string) => /^[.\d]*\p{Lu}|\p{Ll}\p{Lu}/u.test(w);
/** Words that end a loose title to the left. */
const SMALL = new Set('a an the for to who with and or of in on at by from is are was be as our your my his her their this that it we you i us me any some into about than then but not no need needed looking hiring seek seeks seeking want wants experienced required more most every also only just now join joins find found good knows know talented grow growing help helps candidate candidates role position post'.split(' '));
const PLACE_WORDS = new Set([...CITIES, ...COUNTRIES, ...REGIONS].map((p) => p.toLowerCase()));

export interface TitleHit { title: string; at: number; end: number; loose: boolean }
/** Every job title in a piece of text. `loose` also takes unknown small words, for text right behind "hiring a …". */
export function titlesIn(s: string, loose = false): TitleHit[] {
  // The words of a web address are no title.
  const ws = wordsIn(s.replace(LINK, (x) => ' '.repeat(x.length)));
  const out: TitleHit[] = [];
  const next = (i: number) => { const gap = s.slice(ws[i]!.end, ws[i + 1]!.at); return /^\s$/.test(gap) || (gap === '. ' && /^(?:sr|jr|asst|snr|exec)$/.test(ws[i]!.low)); };
  const mod = (w: Word) => !SMALL.has(w.low) && (ROLE_MODIFIERS.has(w.low) || (w.low.includes('/') && w.low.split('/').every((x) => ROLE_MODIFIERS.has(x))) || isHead(w) || (capital(w.w) && !NOT_A_NAME.has(w.low)) || (loose && /^\p{L}/u.test(w.w)));
  for (let i = 0; i < ws.length; i++) {
    if (!isHead(ws[i]!) || s[ws[i]!.at - 1] === '#') continue;
    let end = i;
    // "Data Analyst Intern", "Support Engineer Lead": the last such word closes the title.
    for (let j = i; j + 1 < ws.length && j - i < 3 && next(j) && (ROLE_MODIFIERS.has(ws[j + 1]!.low) || isHead(ws[j + 1]!)) && !SMALL.has(ws[j + 1]!.low); j++) if (isHead(ws[j + 1]!)) end = j + 1;
    let from = i;
    while (from > 0 && i - from < 5 && next(from - 1) && mod(ws[from - 1]!)) from--;
    while (from < end && (TITLE_NOISE.has(ws[from]!.low) || (NOT_A_NAME.has(ws[from]!.low) && !ROLE_MODIFIERS.has(ws[from]!.low)) || PLACE_WORDS.has(ws[from]!.low) || (/^(?:part|full|time)$/.test(ws[from]!.low) && (ws[from]!.low === 'time' || ws[from + 1]!.low === 'time')))) from++;
    if (from === i && /^(?:director|head|lead|leader|officer|planner|fellow|operator|agent|associate|specialist|executive|manager|rider|representative|organizer|partner|leads|heads|model|author|principal|faculty|guard|promoter|help|cook|buyer)s?$/i.test(ws[i]!.w) && end === i && !/^\s+of\s+\p{Lu}/u.test(s.slice(ws[i]!.end))) { i = end; continue; }
    let stop = ws[end]!.end;
    const tail = s.slice(stop).match(/^(?: (?:I{1,3}|IV|[1-4])\b(?!\s*(?:years|yrs|months|positions|\+|-|–|to))| of (?:\p{Lu}[\p{L}&]+(?: (?:and |& )?\p{Lu}[\p{L}&]+){0,2})| de \p{Lu}\p{L}+)/u);
    if (tail) stop += tail[0].length;
    const raw = s.slice(ws[from]!.at, stop);
    const title = raw.replace(new RegExp(`${esc(ws[end]!.w)}(?=$| (?:I|[1-4]|of|de))`), (w) => (single(w.toLowerCase()) === w.toLowerCase() || !/s$|men$/i.test(w) ? w : w.toLowerCase().endsWith('ies') ? `${w.slice(0, -3)}y` : w.toLowerCase().endsWith('men') ? `${w.slice(0, -3)}man` : w.slice(0, -1)));
    out.push({ title: title[0]!.toUpperCase() + title.slice(1), at: ws[from]!.at, end: stop, loose });
    i = end;
  }
  return out;
}

const TRIGGER = /\b(?:(?:hiring|recruiting|recruit|hire)(?: for| our| now)?|looking (?:for|to hire|to bring in|to add)|look for|on the (?:lookout|hunt) for|search(?:ing)? for|in search of|seek(?:s|ing)?|needs?|requires?|wants? to (?:hire|bring in)|(?:openings?|vacanc(?:y|ies)|opportunit(?:y|ies)|requirement|position|role|roles) (?:for|of|as)|applications for(?: the (?:post|position|role) of)?|(?:post|position|role) of|opening for|to join us as|knows? a|refer)(?=[\s:]|$)/gi;
const AFTER = /\b(?:needed|required|wanted|requires|vacancy|position is open|opening|to join)\b/i;

/** The titles a post offers, with the place each was found. */
function offered(t: string, lab: ReturnType<typeof labelled>): Array<TitleHit & { sure: Sure; line: Line }> {
  const lines = linesOf(t);
  const hit = (h: TitleHit, line: Line, sure: Sure) => ({ ...h, at: h.at + line.at, end: h.end + line.at, sure, line });
  if (lab.title) {
    const at = t.indexOf(lab.title.value, lab.title.at);
    const found = titlesIn(lab.title.value, true);
    const line = { text: lab.title.value, at };
    if (found.length) return dedupe(found.filter((x, i) => i === 0 || /^\s*(?:,|\/|&|and)\s*$/.test(lab.title!.value.slice(found[i - 1]!.end, x.at))).map((x) => hit(x, line, 'high')));
    const value = lab.title.value.split(/\s[-–|(]|[,.(]/)[0]!.trim();
    if (value.split(' ').length <= 5 && !/^\d+$/.test(value)) return [hit({ title: value, at: 0, end: value.length, loose: true }, line, 'medium')];
  }
  // A list of roles.
  const chief = t.match(/\bchief of staff\b/i);
  if (chief && lines.length) return [{ title: 'Chief of Staff', at: chief.index!, end: chief.index! + chief[0].length, loose: false, sure: 'high', line: lines.find((l) => l.at <= chief.index! && l.at + l.text.length > chief.index!)! }];
  const items = lines.flatMap((l) => {
    const m = l.text.match(/^\s*(?:[-–*•·▪●○◦►▶➤👉✔✅☑➡🔹🔸◆■]+|\(?\d{1,2}[.)]?(?=\s))\s*(.+)$/u);
    if (!m) return [];
    const body = m[1]!;
    const found = titlesIn(body)[0];
    const lead = found ? body.slice(0, found.at).trim() : '';
    if (!found || (lead && !lead.split(' ').every((w) => TITLE_NOISE.has(w.toLowerCase()) || NOT_A_NAME.has(w.toLowerCase())))) return [];
    const offset = l.text.length - body.length;
    return [hit({ ...found, at: found.at + offset, end: found.end + offset }, l, 'high')];
  });
  if (items.length > 1) return dedupe(items);
  // Roles one below the other, without a sign in front.
  const plain = lines.map((l) => { const x = titlesIn(l.text)[0]; return x && l.text.length < 70 && /^[^\p{L}\p{N}]*$/u.test(l.text.slice(0, x.at)) && /^\s*(?:$|[-–—|(,/])/.test(l.text.slice(x.end)) ? hit(x, l, 'high') : null; });
  const run = plain.filter((x, i) => x && (plain[i - 1] || plain[i + 1])) as Array<TitleHit & { sure: Sure; line: Line }>;
  if (run.length > 1 && dedupe(run).length > 1) return dedupe(run);
  // "hiring a …", also several in one sentence.
  for (const l of sentencesOf(t)) {
    for (const m of l.text.matchAll(TRIGGER)) {
      const from = m.index! + m[0].length;
      const rest = l.text.slice(from).replace(/^[\s:]+/, (x) => ' '.repeat(x.length));
      const found = titlesIn(rest, true);
      const first = found[0];
      if (!first || wordsIn(rest.slice(0, first.at)).length > 5 || /[.!?;]|\b(?:who|where|because|so that|for (?:a|our|my|its|their)|with|to (?:the|our))\b/.test(rest.slice(0, first.at))) continue;
      const all = [first];
      for (const x of found.slice(1)) { if (/^\s*(?:\([^)]*\))?\s*(?:,|\/|&|\+|and|or|, and)\s*(?:an?\s+|\d+\s+)?(?:[\w-]+\s+)?$/i.test(rest.slice(all.at(-1)!.end, x.at))) all.push(x); else break; }
      return dedupe([...all.map((x) => hit({ ...x, at: x.at + from, end: x.end + from }, l, 'high')), ...items]);
    }
  }
  if (items.length) return items;
  // "Accountant required", "Cloud Architect | Dubai", a line of its own.
  for (const l of lines) {
    const found = titlesIn(l.text)[0];
    if (!found) continue;
    if (AFTER.test(l.text.slice(found.end, found.end + 30)) || /^[^\p{L}]*$/u.test(l.text.slice(0, found.at)) || /(?:hiring|opening|vacancy|requirement|role|position)\W+$/i.test(l.text.slice(0, found.at))) return [hit(found, l, 'medium')];
  }
  const loose = sentencesOf(t).flatMap((l) => { const m = titlesIn(l.text, true)[0]; return m && AFTER.test(l.text.slice(m.end, m.end + 14)) ? [hit(m, l, 'medium')] : []; })[0];
  if (loose) return [loose];
  const any = lines.flatMap((l) => titlesIn(l.text).slice(0, 1).map((x) => hit(x, l, 'low')))[0];
  return any ? [any] : [];
}
const titleKey = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}+#]/gu, '');
const dedupe = <T extends { title: string }>(xs: T[]) => xs.filter((x, i) => xs.findIndex((y) => titleKey(y.title) === titleKey(x.title)) === i).slice(0, 12);

// ---------- what is it? ----------

const CLOSED: RegExp[] = [
  /\b(?:positions?|roles?|vacanc(?:y|ies)|jobs?|seats?|openings?|applications?|hiring|requirement)\b[^.!?\n]{0,28}\b(?:(?:is|are|has been|have been|was|now|been) (?:now )?(?:closed|filled|taken|on hold|paused)|on hold|no (?:more|longer) (?:available|open|accepting))\b/i,
  /\b(?:no longer accepting|not accepting|stopped accepting|closing the) (?:any |new |more |further )*applications\b/i, /^\W*(?:update\W+)?(?:applications? |hiring |positions? |role |vacancy )?(?:closed|filled)\b/im, /\b(?:position|role|vacancy|job|hiring|applications?) (?:closed|filled)\b(?! (?:by|on) (?:us|our))/i,
  /\bwe(?:'ve| have) (?:already )?(?:found (?:someone|our|the right)|filled (?:the|this|our)|made an offer|closed (?:the|this) (?:role|position))/i, /\bthis (?:job|role|position|post) is (?:no longer|not) (?:open|available|active)\b/i, /\bpaus(?:ing|ed) (?:the )?(?:hiring|recruitment)\b/i,
];
/** What a person looks for when they look for work. */
const WORK = '(?:an? |any |some |my |the |your |her |his )?(?:[\\w-]+ ){0,4}?(?:job|jobs|role|roles|position|positions|opportunit(?:y|ies)|internships?|employment|challenge|gigs?|work|projects?)';
const SEEKER: RegExp[] = [
  /\bin search of (?:employment|work|a (?:new )?job)\b/i, /\blooking for (?:our|my) next (?:opportunity|role|job|challenge)\b/i, /\b(?:restart|start|continue|begin)\w* (?:the|my) job (?:hunt|search)\b/i, /\bif any(?:one|body) (?:is|needs?)\b[^.!?\n]{0,80}[.!]?\s*(?:please )?(?:ping|dm|message|contact|hire) me\b/i,
  /\b(?:i|i've|i was|i got|i have)\b[^.!?\n]{0,40}\blaid off\b|(?:^|[.!?\n]\s*)(?:well[.,]? )?got laid off\b/i, /\bif (?:you|anyone)\b[^.!?\n]{0,40}\bknows? of (?:a|an|any)\b[^.!?\n]{0,60}\b(?:in need of|that needs?|who needs?|looking for|hiring)\b/i,
  /^\W*willing to relocate\s*:/im, /^\W*seeking work\b/im,
  /\bwho(?:'s| is) hiring\b(?! \()/i, /\bI(?:'ve| have)(?: got)? \d+\+? years?\b[^\n]{0,80}\b(?:can join|looking for|available)\b/i,
  /#?open ?to ?(?:new )?(?:work|opportunities)\b/i, /\[?\bfor hire\]?\b/i, /\b(?:available for|open for) (?:work|hire|new projects|freelance)/i, /\bfreelancer available\b/i, /\bopen to (?:contract|full[- ]time|freelance|remote|new)\b/i,
  new RegExp(`\\b(?:I(?:'m| am| was|'ve been)?|and am|also|student|friend|brother|sister|wife|husband|daughter|son|she|he|colleague|candidate)\\b[^.!?\\n]{0,70}?\\b(?:looking|searching|seeking|hunting)(?: (?:for|out for))? (${WORK})\\b`, 'i'),
  new RegExp(`^\\W*(?:actively )?(?:looking|searching|seeking)(?: for)? (${WORK})\\b(?! for)`, 'im'),
];
const CONTENT: Array<[string, RegExp]> = [
  ['advice or a list', /\b(?:\d+|five|ten|three|seven) (?:\w+ )?(?:lessons?|tips|red flags|questions|tools|things|reasons|ways|mistakes|signs|habits|rules)\b/i], ['advice or a list', /\bhow (?:to|we|i)\b/i], ['advice or a list', /\b(?:interview|career|resume|cv) (?:tips?|advice)\b/i],
  ['an opinion or a story', /\b(?:unpopular opinion|hot take|thoughts\?|agree\?|who else|change my mind|here(?:'s| is) (?:why|what)|the post\.|i learned|lessons? i|my story|throwback|years? ago|years? later|anniversary|never give up)\b/i],
  ['an opinion or a story', /\b(?:stop|never|please stop|we need to stop) (?:saying|asking|hir\w+|telling)\b/i],
  ['news', /\b(?:excited|thrilled|happy|proud|delighted|glad) to (?:share|announce) (?:that )?(?!we(?:'re| are) (?:hiring|looking))/i], ['news', /\b(?:congratulations|welcome aboard|last day at|joined (?:our|the|us|as)|has raised|series [a-d]\b|great place to work|laid off|layoffs|certified)\b/i], ['news', /\b(?:i|we)(?:'ve| have)? (?:just )?(?:hired|joined|signed|completed|finished|passed|graduated)\b/i],
  ['advertising', /\b(?:webinar|masterclass|course|enrol+ now|register (?:here|now)|book a (?:demo|call)|free (?:quote|trial)|our platform|% off|newsletter|blog post|full article|read it on|link in (?:the )?comments|do you need|vetted)\b/i],
  ['a warning about others', /\b(?:beware|fake (?:job|offer|recruiter)s?|scam alert|using our (?:company )?name)\b/i], ['a poll or a question', /^\W*poll\b|\bvote below\b|\bis it just me\b/i], ['a question to others', /\blooking for (?:recommendations?|advice|feedback|suggestions|the right people|a co-?founder)\b/i],
];
const NOT_HIRING = /\b(?:agents? in|used in|tools? for|if|when|while|everyone|nobody|companies|who|people|were|was|before|after|start|stop|better at|about|to)\b[^.!?\n]{0,22}$/i;
/** Sentences in which the author says that someone is wanted. */
const HIRE = /\b(?:hiring|recruiting|looking (?:for|to hire|to bring in|to add)|on the (?:lookout|hunt) for|search(?:ing)? for|in search of|seek(?:s|ing)?|(?:urgent |immediate |job |current |open |have an? |has an? )(?:requirement|openings?|vacanc(?:y|ies)|positions?|roles?)|openings? for|vacanc(?:y|ies)|invites applications|wants? to (?:hire|bring in)|first (?:\w+ )?hire|walk-?in|recruitment 20\d\d|want to hear from you|(?:we|i|you|company|clinic|us) needs?|needs?|need|needed|required|requires|wanted|expanding|job openings?|openings?|knows? a|join (?:us|our team)|referral alert)\b/gi;
const APPLY = /\b(?:(?:send|share|mail|e-?mail|drop|forward|submit|whats ?app|dm)\b[^.!?\n]{0,30}\b(?:cv|cvs|resumes?|résumé|profile|portfolio|samples|application|past work|examples)|apply (?:here|now|by|before|at|through|via|to|:|→|->)|how to apply|application form|fill in this form|interested (?:candidates|folks|people)|dm (?:me|us|for)|dms? (?:is|are|open)|(?:send|drop) (?:me |us )?an? (?:dm|message)|(?:call|contact|phone|whats ?app|text|reach|write to|mail|email|tel|cvs?|cv to|resume)\b[^\n]{0,45}(?:@|\+?\d[\d -]{7,}))|\b(?:message|inbox|ping) me\b|\bcomment (?:"|below|and|or)|\bmy dms are open|\btag (?:someone|them)\b/i;
const VAGUE = /\b(?:hiring|recruiting|opportunit(?:y|ies)|earn|income|looking for a change|join us|growing (?:the|our) [\w ]*team|need people|people urgently|multiple positions|future roles|new roles|rockstar)\b/i;

function classify(t: string, titles: ReturnType<typeof offered>, lab: ReturnType<typeof labelled>, facts: { contact: boolean; details: number }): Pick<PostReading, 'kind' | 'sure' | 'reasons'> {
  const reasons: PostReading['reasons'] = [];
  const say = (why: string, m: RegExpMatchArray | null, sure: Sure = 'high') => { if (m) reasons.push({ why, quote: around(t, m.index ?? 0, m[0].length) }); return sure; };
  const closed = CLOSED.map((re) => t.match(re)).find((m) => m && !/\b(?:if|until|when|before|not|once|will be)\b[^.!?\n]*$/i.test(t.slice(Math.max(0, m.index! - 25), m.index!)));
  if (closed) return { kind: 'closed', sure: say('It says that the place is taken or closed', closed), reasons };
  const seeker = SEEKER.map((re) => t.match(re)).find((m) => m && !(m[1] && titlesIn(m[1], true).length) && !/\b(?:refer|we(?:'re| are) hiring)\b/i.test(t));
  // What somebody else is quoted as saying, and questions, do not count as an offer.
  const own = t.replace(/"[^"\n]{12,}"/g, (q) => ' '.repeat(q.length));
  const now = sentencesOf(own).filter((x) => !/\?\s*$/.test(x.text)).map((x) => x.text).join('\n').replace(/\b(?:not|isn't|aren't|no longer|stopped)\s+(?:\w+\s+)?(?:hiring|recruiting)\b|\bhiring managers?\b/gi, ' ');
  const offer = sentencesOf(own).flatMap((s) => [...s.text.matchAll(HIRE)].filter((m) => !(/\?\s*$/.test(s.text) && !/^\W*(?:looking for|need|who knows)/i.test(s.text)) && !NOT_HIRING.test(s.text.slice(0, m.index!)) && !/^\s*(?:managers?|decisions?|process|season|is broken|for (?:culture|attitude)|year|platform|team this|tips?)\b/i.test(s.text.slice(m.index! + m[0].length)) && !/\b(?:not|never|don't|doesn't|does not|nobody|no one|stop)\b[^.,]{0,20}$/i.test(s.text.slice(0, m.index!))).map((m) => Object.assign(m, { index: s.at + m.index! })));
  const near = titles.length ? offer.find((m) => titles.some((x) => Math.abs(x.at - m.index!) < 160)) ?? offer[0] : offer[0];
  const labels = Object.keys(lab).length;
  const apply = own.match(APPLY);
  const content = CONTENT.map(([why, re]) => [why, t.match(re)] as const).find(([, m]) => m);
  const listing = listingHead(t);
  if (seeker && !listing) return { kind: 'not_opening', sure: say('The author looks for work, or somebody they know does', seeker), reasons };
  const strong = labels >= 3 || (labels >= 2 && titles.length > 0) || (!!apply && facts.contact && facts.details >= 1);
  if (listing && titles.length) {
    reasons.push({ why: 'It names a role and its conditions', quote: listing.text.trim().slice(0, 180) });
    if (/\bfreelanc\w*\b/i.test(listing.text)) return { kind: 'project', sure: 'high', reasons };
    return { kind: 'opening', sure: titles[0]!.sure === 'low' ? 'medium' : 'high', reasons };
  }
  if (listing) { reasons.push({ why: 'Somebody may be wanted, but no role is named', quote: listing.text.trim().slice(0, 180) }); return { kind: 'unclear', sure: 'medium', reasons }; }
  if (content && !(titles.length && near && (apply || strong))) return { kind: 'not_opening', sure: say(`It reads as ${content[0]}`, content[1]!, near ? 'medium' : 'high'), reasons };
  if (titles.length && (near || (strong && (facts.details >= 2 || labels >= 2)) || (apply && facts.contact && facts.details >= 1))) {
    const first = titles[0]!;
    if (near) say('Somebody is wanted', near);
    else if (apply) say('It says how to apply', apply);
    else reasons.push({ why: 'It names a role and its conditions', quote: around(t, first.at, first.end - first.at) });
    const refer = own.match(/\b(?:(?:happy|glad|can|able|love) to refer|i can refer|can refer you|(?:internal |a )?referral\b(?! bonus)|(?:to|i'll|will|me to) refer you)\b/i);
    if (refer) return { kind: 'referral', sure: say('An employee offers to recommend you', refer), reasons };
    const project = own.match(/\b(?:freelanc\w*|gig|one-?off|project[- ]based|(?:short|small|side|client|new) projects?|for (?:a|my|our) (?:[\w-]+ )?project)\b/i);
    const sure: Sure = near && (first.sure === 'high' || facts.details >= 2) ? 'high' : 'medium';
    if (project && !/\bnot? (?:a )?freelanc/i.test(own)) { say('It is work on a project', project); return { kind: 'project', sure, reasons }; }
    return { kind: 'opening', sure, reasons };
  }
  // Only a role and the hashtags of job posts: most likely an opening. You decide.
  const tag = t.match(/#(?:now ?hiring|hiring|job ?(?:opening|alert|vacancy)s?|vacancy|we ?are ?hiring)\b/i);
  if (tag && !content && titles[0]?.line && /^[^\p{L}]*(?:remote )?$/iu.test(t.slice(0, titles[0].at)) && !/\?/.test(titles[0].line.text)) return { kind: 'opening', sure: say('It names a role and carries the hashtags of a job post', tag, 'medium'), reasons };
  const vague = now.match(VAGUE);
  if ((offer.length || vague) && !content && !/\?\s*$/.test(own.trim())) return { kind: 'unclear', sure: say(titles.length ? 'It names a role, but does not clearly offer it' : 'Somebody may be wanted, but no role is named', offer[0] ?? own.match(VAGUE), 'medium'), reasons };
  if (/\b(?:connect|follow me|ping me|let me know)\b/i.test(own) && /\brecruit\w*|\bchange\b|\broles\b/i.test(own)) return { kind: 'unclear', sure: say('A recruiter offers contact, but no opening', own.match(/\b(?:connect|follow me|ping me|let me know)\b/i), 'medium'), reasons };
  reasons.push({ why: 'Nothing in it offers a job or a project', quote: around(t, 0, 1) });
  return { kind: 'not_opening', sure: 'medium', reasons };
}

// ---------- single details ----------

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9](?:[A-Z0-9.-]*[A-Z0-9])?\.[A-Z]{2,}/i;
const PHONE = /(?<![\p{L}\d@.,/-])(?:\+|00)?\d(?:[\s().-]{0,2}\d){7,13}(?!\d|[,.]\d|\s?(?:lpa|inr|usd|rs|%|k\b))/giu;
const LINK = /https?:\/\/[^\s<>"')\]]+/gi;
/** Months and number words of a deadline or a duration. */
const NUMBERS: Record<string, string> = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', twelve: '12' };
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** A day written in the text as YYYY-MM-DD. A day without a year is the next one. */
export function dayWritten(s: string, now = new Date()): string | null {
  const iso = s.match(/\b(20\d\d)-(\d\d)-(\d\d)\b/);
  if (iso) return iso[0];
  const month = `(${MONTHS.join('|')})[a-z]*\\.?`;
  const a = s.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${month}(?:,?\\s+(20\\d\\d))?\\b`, 'i'));
  const b = a ? null : s.match(new RegExp(`\\b${month}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(20\\d\\d))?\\b`, 'i'));
  const c = s.match(/\b(\d{1,2})[/.](\d{1,2})[/.](20\d\d)\b/);
  const [d, m, y] = a ? [+a[1]!, MONTHS.indexOf(a[2]!.toLowerCase()) + 1, a[3] ? +a[3] : 0] : b ? [+b[2]!, MONTHS.indexOf(b[1]!.toLowerCase()) + 1, b[3] ? +b[3] : 0] : c && +c[1]! > 12 ? [+c[1]!, +c[2]!, +c[3]!] : [0, 0, 0];
  const out = (yy: number) => `${yy}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  if (d >= 1 && d <= 31 && m >= 1 && m <= 12) {
    if (y) return out(y);
    const today = now.toISOString().slice(0, 10);
    return out(now.getUTCFullYear()) >= today ? out(now.getUTCFullYear()) : out(now.getUTCFullYear() + 1);
  }
  const wd = DAYS.findIndex((x) => new RegExp(`\\b${x}\\b`, 'i').test(s));
  if (wd >= 0) return new Date(+now + (((wd - now.getUTCDay() + 7) % 7 || 7) * 86400_000)).toISOString().slice(0, 10);
  return null;
}

/** Skills a post names, short forms such as MERN included. */
export function postSkills(text: string): string[] {
  const out = new Set(extractSkills(text).filter((s) => !PLAIN_WORDS[s] || PLAIN_WORDS[s]!.test(text)));
  for (const [stack, skills] of Object.entries(STACKS)) if (new RegExp(`\\b${stack}\\b`).test(text) || new RegExp(`\\b${stack}[- ]stack\\b`, 'i').test(text)) skills.forEach((s) => out.add(s));
  for (const [name, re] of Object.entries(POST_SKILLS)) if (new RegExp(`(?<![\\p{L}\\p{N}])(?:${re})(?![\\p{L}\\p{N}+#])`, /\p{Lu}/u.test(re) ? 'u' : 'iu').test(text)) out.add(name);
  if (out.has('React Native') && !/\breact(?:\.?js)?\b(?![- ]native)/i.test(text)) out.delete('React.js');
  return [...out].sort();
}
const PLUS = /\b(?:is|are|would be|as) (?:a |an )?(?:big |strong |definite )?(?:plus|bonus|advantage)\b|\bnice to have\b|\bgood to have\b|\bpreferred\b|\boptional\b|\b(?:experience )?helps\b/i;

const DEGREE = "(?:B\\.? ?Ed|M\\.? ?Ed|B\\.? ?Sc|M\\.? ?Sc|B\\.? ?Tech|M\\.? ?Tech|B\\.E\\.?|M\\.E\\.|B\\.? ?Com|M\\.? ?Com|B\\.? ?Pharm(?:a|acy)?|M\\.? ?Pharm(?:a|acy)?|D\\.? ?Pharm(?:a|acy)?|B\\.? ?Arch|M\\.? ?Arch|BBA|MBA|BCA|MCA|BPT|MPT|LL\\.?B|LL\\.?M|MBBS|BDS|MDS|GNM|ANM|DMLT|BMLT|NTT|ITI|CPA|ACCA|CMA|CA(?= (?:or|and|/)|/|,|\\.|$)|CFA|Ph\\.?D|Diploma|Bachelor(?:'?s)?(?: degree)?|Master(?:'?s)?(?: degree)|(?:any )?graduate(?!s? (?:trainee|engineer))|post ?graduate|12th(?: pass)?|10th(?: pass)?|HSC|SSC)";
const EDUCATION = new RegExp(`(?<![\\p{L}\\p{N}])${DEGREE}(?![\\p{L}\\p{N}])(?: (?:in )?(?:Nursing|Civil|Mechanical|Electrical|Electronics|Computer Science|Computers?|IT|Commerce|Finance|Accounting|Biology|Chemistry|Physics|Marketing|Design|Law))?(?:\\s*(?:,|/|or|and)\\s*${DEGREE}(?![\\p{L}\\p{N}])(?: (?:in )?(?:Nursing|Civil|Mechanical|Electrical|Electronics|Computer Science|Commerce))?)*`, 'iu');

export function yearsIn(s: string): { min: number | null; max: number | null; at: number; len: number } | null {
  const t = s.replace(/[–—]/g, '-').replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)(?= (?:\+ )?years?)/gi, (w) => NUMBERS[w.toLowerCase()]!.padEnd(w.length));
  const Y = '(?:years?|yrs?|yr)\\b';
  const both = t.match(/\bfreshers?\b[^.\n]{0,25}\bexperienced\b|\bexperienced\b[^.\n]{0,25}\bfreshers?\b/i);
  if (both) return { min: 0, max: null, at: both.index!, len: both[0].length };
  const range = t.match(new RegExp(`(\\d{1,2})(?:\\.\\d)?\\s*(?:${Y})?\\s*(?:-|to)\\s*(\\d{1,2})(?:\\.\\d)?\\s*\\+?\\s*${Y}`, 'i'));
  if (range) return { min: +range[1]!, max: +range[2]!, at: range.index!, len: range[0].length };
  const upTo = t.match(new RegExp(`\\b(?:up to|upto|max(?:imum)?\\.?|less than)\\s*(\\d{1,2})\\s*${Y}`, 'i'));
  if (upTo) return { min: 0, max: +upTo[1]!, at: upTo.index!, len: upTo[0].length };
  const plus = t.match(new RegExp(`(\\d{1,2})\\s*\\+\\s*${Y}`, 'i')) ?? t.match(new RegExp(`\\b(?:min(?:imum)?\\.?|at least|over|more than)[^\\d\\n]{0,24}(\\d{1,2})\\s*${Y}`, 'i')) ?? t.match(new RegExp(`(\\d{1,2})\\s*${Y}'?\\s*(?:of\\s+)?(?:[\\w-]+\\s+){0,2}(?:experience|exp\\b|in\\b)`, 'i'));
  if (plus) return { min: +plus[1]!, max: null, at: plus.index!, len: plus[0].length };
  const after = t.match(new RegExp(`(\\d{1,2})\\s*${Y}\\s*(?:min(?:imum)?\\b|and above|or more)`, 'i')) ?? t.match(new RegExp(`^\\W*(\\d{1,2})\\s*${Y}\\W*$`, 'i'));
  if (after) return { min: +after[1]!, max: null, at: after.index!, len: after[0].length };
  const fresh = t.match(/\bfreshers?\b(?![^.\n]{0,20}\b(?:not|don't|please)\b)/i);
  if (fresh && !/\b(?:no|not for)\s*$/i.test(t.slice(0, fresh.index!))) return { min: 0, max: null, at: fresh.index!, len: fresh[0].length };
  return null;
}

/** Pay or budget, read line by line. The words "budget" and "stipend" mean pay here; for a formal job they do not. */
export function payIn(t: string): Fact<Salary> | null {
  for (const l of sentencesOf(t)) {
    if (/\b(?:fees?|deposit|raised|funding|revenue)\b/i.test(l.text)) continue;
    const s = l.text.replace(/\b(?:stipend|budget)\b/gi, (w) => 'pay'.padEnd(w.length)).replace(/\brupees\b/gi, 'INR   ').replace(/\brs\.? ?(?=\d)/gi, (w) => 'INR'.padEnd(w.length)).replace(/(\d)\s?rs\b\.?/gi, '$1 INR').replace(/\/-/g, '').replace(/\band\b/gi, 'to ').replace(/\b(\d+(?:\.\d+)?)( ?(?:-|to) ?)(\d+(?:\.\d+)?) lakhs?\b/gi, '$1$2$3 lakh').replace(/(?<=\d)(k?)\s+INR\/(?=month|year|day|hour)/gi, '$1 INR / ');
    const line = s.length < 90 && !/\b(?:pay|salary|ctc|package)\b/i.test(s) && /[₹$€£]|\b(?:INR|USD|EUR|GBP|AED|SGD|CAD|LPA|lakhs?)\b/i.test(s) ? `pay ${s}` : s;
    const pay = extractSalary(line) ?? loosePay(s);
    if (pay) return fact({ ...pay, period: periodFor(s, pay) }, around(t, l.at + Math.max(0, l.text.search(/[₹$€£]|\d[\d,.]*\s?(?:k|lpa|inr|rs|rupees|lakh)|\b(?:INR|USD|EUR|GBP|AED|SGD|CAD|Rs)\b/i)), 1));
  }
  return null;
}
function loosePay(s: string): Salary | null {
  const lakh = s.match(/(?<![\d.]|(?:-|–|to) ?)(\d{1,3}(?:\.\d+)?)\s?(lpa|lakhs?|lacs?|L)(?![\p{L}])/iu);
  if (lakh) {
    const v = Math.round(Number(lakh[1]) * 100_000);
    return { min: /\b(?:up ?to|max\.?)(?: ctc| salary| pay)?\s*(?:INR|₹)?\s*$/i.test(s.slice(0, lakh.index!)) ? null : v, max: v, currency: 'INR', period: /lpa/i.test(lakh[2]!) ? 'year' : null };
  }
  const m = s.match(/(₹|\$|€|£|\bINR|\bUSD|\bEUR|\bGBP)\s?(\d[\d,]*(?:\.\d+)?)\s?(k\b)?|(\d[\d,]*(?:\.\d+)?)\s?(k)?\s?(INR|USD|EUR|GBP|€)(?![\p{L}])/iu);
  if (!m) return null;
  const n = Number((m[2] ?? m[4])!.replace(/,/g, '')) * (m[3] || m[5] ? 1000 : 1);
  const cur = (m[1] ?? m[6])!.toUpperCase();
  return n > 0 ? { min: n, max: n, currency: ({ '₹': 'INR', $: 'USD', '€': 'EUR', '£': 'GBP' } as Record<string, string>)[cur] ?? cur, period: null } : null;
}
/** The period only when it is written: "per video" or a fixed price has none. */
function periodFor(s: string, p: Salary): Salary['period'] {
  const unit = periodSaid(s, p);
  // "$76k-98k / $22-27/h" names two rates: the unit of the second is not the unit of the first.
  return (unit === 'hour' || unit === 'day') && p.currency !== 'INR' && (p.max ?? p.min ?? 0) >= 10_000 ? null : unit;
}
function periodSaid(s: string, p: Salary): Salary['period'] {
  const next = s.match(/\d\s?(?:k|lakhs?)?\s?(?:INR|USD|EUR|GBP|AED|SGD|€)?\s?(?:\/|per|an?)\s?(h|hr|hour|day|week|wk|month|mo|mth|year|yr)\b/i)?.[1]?.toLowerCase();
  if (next) return next[0] === 'h' ? 'hour' : next[0] === 'd' ? 'day' : next[0] === 'w' ? 'week' : next[0] === 'm' ? 'month' : 'year';
  if (/\b(?:lpa|ctc|per annum|p\.a|a year|per year|\/ ?ye?a?r)\b/i.test(s)) return 'year';
  if (/(?:per|\/|an?|every) ?(?:recorded )?(?:hour|hr)\b|\bhourly\b/i.test(s)) return 'hour';
  if (/(?:per|\/|an?|every) ?(?:day)\b|\bdaily\b/i.test(s)) return 'day';
  if (/(?:per|\/|a|every) ?week\b|\bweekly\b/i.test(s)) return 'week';
  if (/(?:per|\/|a|every) ?(?:month|mo|mth)\b|\bmonthly\b|\bp\.?m\.?\b/i.test(s) && !/\bpm to\b/i.test(s)) return 'month';
  if (/\b(?:pay|project|fixed|in total|per (?:video|word|post|article|piece))\b/i.test(s) && (p.max ?? 0) < 1_000_000) return null;
  return p.period;
}

/** Every city, country and region the reader knows by name. */
export const PLACE_NAMES: string[] = [...CITIES, ...COUNTRIES, ...REGIONS];
const isPlace = (s: string) => PLACE_WORDS.has(s.toLowerCase());
const PLACE_RE = new RegExp(`(?<![\\p{L}\\p{N}@./])(?:${[...CITIES, ...COUNTRIES, ...REGIONS].sort((a, b) => b.length - a.length).map(esc).join('|')})(?![\\p{L}\\p{N}@]|\\.\\p{L})`, 'gu');
export function placesIn(s: string): Array<{ name: string; at: number }> {
  return [...s.matchAll(PLACE_RE)].filter((m) => !/^ (?:and |& )?\p{Lu}\p{Ll}+ (?:is|has|said|joined)\b/u.test(s.slice(m.index! + m[0].length))).map((m) => ({ name: m[0], at: m.index! }));
}
/** "Dubai, UAE" is Dubai. */
function cityFirst(xs: string[]): string[] {
  const uniq = [...new Set(xs)];
  const cities = uniq.filter((x) => CITIES.includes(x) || !isPlace(x));
  return cities.length ? cities : uniq;
}

const PROPER = "(?:(?:Dr|St|Mr|Mrs|Ms|Pvt|Ltd)\\.|[\\p{Lu}\\d](?:[\\p{L}\\p{N}'&-]|\\.(?=[\\p{L}\\p{N}]))*)";
/** "Peoria, IL" and "DaytonOH" are places. */
const STATES = 'A[LKZR]|C[AOT]|D[CE]|FL|GA|I[DLA]|K[SY]|LA|M[DAINSOT]|N[EVHJMYCD]|O[HK]|PA|RI|S[CD]|T[NX]|UT|V[TA]|W[AVIY]';
const STATES_END = `\\p{Lu}\\p{Ll}{3,}(?:${STATES})`;
const NAME = `(?:${PROPER})(?:[ ](?:(?:&|of|and)[ ])?${PROPER}){0,4}`;
const PHONE_LINE = /@|\d[\d\s().-]{7,}\d/;
const VERB = "(?:is|are|has|have|needs?|seeks?|invites|requires?|wants?|was)";
function companyIn(t: string, lab: ReturnType<typeof labelled>, titles: TitleHit[]): Fact | null {
  const clean = (raw: string, at: number): string | null => {
    let ws = raw.trim().replace(/^The /, '').replace(/[.,'-]+$/, '').split(' ');
    while (ws.length && NOT_A_NAME.has(ws[0]!.toLowerCase())) ws = ws.slice(1);
    while (ws.length && (NOT_A_NAME.has(ws.at(-1)!.toLowerCase()) || /^(?:&|of|and)$/.test(ws.at(-1)!) || (ws.length > 2 && isPlace(ws.at(-1)!)))) ws = ws.slice(0, -1);
    const name = ws.join(' ');
    if (name.length < 2 || new RegExp(`^(?:${STATES}|Puerto Rico)$`).test(name) || /^\p{Lu}-\p{Lu}$/u.test(name) || new RegExp(`${esc(name)},? ?(?:${STATES})\\b`).test(t) || new RegExp(`^${STATES_END}$`, 'u').test(name) || /^(?:we|i|you|they)(?:'|$)|^(?:AI-powered|APIs?|Finance|America|ICD-[\w-]+)$|\bICD-/i.test(name) || /^AI Systems$/i.test(name) || !/\p{L}/u.test(name) || isPlace(name) || (ws.filter((w) => !/^(?:&|and|of)$/.test(w)).every((w) => postSkills(w).length > 0 || /^(?:Go|R|C|Swift|Rust|Scala|Express|Spring|Spark)$/.test(w))) || /^\d|\s\d+$/.test(name) || /@|\d{4,}/.test(name)) return null;
    if (titles.some((x) => (x.at <= at && x.end > at) || titleKey(x.title) === titleKey(name)) || (titlesIn(name).some((x) => x.end === name.length) && !/&/.test(name))) return null;
    if (new RegExp(`^(?:${DEGREE})$`, 'iu').test(name) || /^(?:CV|CTC|LPA|HR|CEO|CTO|B2B|IT|AI|QA|UX|UI|API|GST|DM|ASAP|Exp|WFO|WFH|CVs|DMs?|Resumes?|YouTube|Instagram|LinkedIn|WhatsApp|Telegram|Facebook|Twitter|Google|Zoom|Excel|English|Hindi)$|^(?:Rs|INR|USD|EUR)\b/i.test(name)) return null;
    return name;
  };
  if (lab.company) { const v = lab.company.value.split(/\s[|(–-]/)[0]!.trim(); if (v.length <= 70 && !/^(?:confidential|stealth|our client|undisclosed)/i.test(v)) return fact(v, lab.company.quote); }
  const tries: Array<[RegExp, Sure]> = [
    [new RegExp(`(?:^|[.!?\\n] ?|\\W{2,})(?:We at |Here at |My (?:company|employer),? |Our (?:company|agency),? )?(?:The )?(${NAME})(?: \\([^)\\n]*\\)|, (?:my|our) [\\w ]+,|, ${NAME},?)? (?:clinic |school |salon |agency |(?:[\\w-]+ )?in ${NAME} )?${VERB} (?:\\w+ ){0,3}?(?:hiring|recruiting|looking|searching|an?\\b|\\d|openings?|invit|applications|growing|expanding|open|to|on the|needed|making|Drivers?|Sales|\\p{Lu})`, 'gmu'), 'high'],
    [new RegExp(`\\b(?:We at|here at|team at|company|employer|(?:manager|HR|specialist|partner|founder|co-founder|CEO|CTO|lead|recruiter|works?|executive|acquisition|hiring|engineers?|developers?|openings?|Engineers|Manager|refer(?:ral)?) (?:at|of|with|for)|building|to join|positions? at|roles? at|join) (?:the )?(${NAME})`, 'gu'), 'high'],
    [new RegExp(`\\b(?:for|at) (${NAME})(?=[\\s,.(!]|$)`, 'gmu'), 'medium'],
    [new RegExp(`^[^\\p{L}\\n]*(${NAME})(?: ?\\((?:[^)\\n]*)\\))?,? (?:needs|seeks|wants|requires|invites|has)\\b`, 'gmu'), 'high'],
  ];
  for (const [re, sure] of tries) for (const m of t.matchAll(re)) {
    const at = m.index! + m[0].indexOf(m[1]!);
    if (/\b(?:client|agency|clients) (?:is|in|won)\b/i.test(m[0]) || /(?:thanks|great|knowledge|experience|index|head|post|plenty|time zone)\s(?:of|for|at) $/i.test(t.slice(Math.max(0, at - 14), at))) continue;
    const name = clean(m[1]!, at);
    if (name) return fact(name, around(t, at, name.length), sure);
  }
  // "Office Assistant wanted. Patel & Associates, Anand." and a post without capitals.
  for (const m of t.matchAll(new RegExp(`(?:^|(?<!\\b(?:St|Dr|Mr|Ms))[.!?\\n] ?)(${NAME}),? \\(?(${NAME})`, 'gmu'))) {
    const at = m.index! + m[0].indexOf(m[1]!);
    const name = placesIn(m[2]!)[0]?.at === 0 ? clean(m[1]!, at) : null;
    if (name && name.includes(' ')) return fact(name, around(t, at, name.length), 'medium');
  }
  const plain = t.match(/^\W*([a-z][\w&-]+(?: [a-z][\w&-]+)?) (?:is|are) (?:hiring|looking for|recruiting)\b/);
  if (plain && !/\b(?:we|i|who|which|he|she|it|they|company|team|client|startup|friend|agency|my|our|the|this|everyone|nobody|anyone)\b/.test(plain[1]!)) return fact(plain[1]!.replace(/(?<![\w&-])\w/g, (x) => x.toUpperCase()), around(t, plain.index!, plain[0].length), 'medium');
  // "Civil Site Engineer - Stonebridge Infra", "Role: Accountant | Shree Traders", or a first line that is only a name.
  for (const l of linesOf(t).slice(0, 5)) {
    // What stands before a colon is a label, and a hashtag is no name.
    const parts = l.text.replace(/\([^)]*\)|#[\p{L}\p{N}_]+|^[^\p{L}]*\p{L}[\p{L} ]{1,30}:/gu, ' ').split(/\s[-–—|]\s|,\s|\s\(|:\s/).map((x) => x.replace(/[()!*]/g, '').trim());
    const only = parts.length === 1;
    if (titles.length > 1 && titles.some((x) => x.at >= l.at && x.at < l.at + l.text.length)) continue;
    if (only && l.at > 0 && !linesOf(t).slice(0, 1).includes(l) && !titles.length) continue;
    if (only && !/^[^\p{L}]*$/u.test(l.text.replace(new RegExp(NAME, 'u'), ''))) continue;
    for (const p of parts) {
      const m = p.match(new RegExp(`^[^\\p{L}\\d]*(${NAME})[^\\p{L}\\d]*$`, 'u'));
      if (!m) continue;
      const at = l.at + l.text.indexOf(m[1]!);
      // A name above a phone number or a mail address is the person to ask.
      if (only && l.at > 0 && (PHONE_LINE.test(t.slice(l.at + l.text.length + 1).split('\n').slice(0, 2).join('\n')))) continue;
      if (only && (m[1]!.split(' ').length < 2 || (l.at > 0 && !titles.some((x) => x.at < l.at + 200)))) continue;
      const name = clean(m[1]!, at);
      if (name && !placesIn(name).length && !yearsIn(p) && !/^#/.test(p) && !/\b(?:nights?|shift|interns?|hours?|joiner|requirement|hiring|alert|opening|skills?|family|senior|junior|staff|director|remote|fully|role|jobs?|platform|security|engineering|infrastructure|integrations?|operations|analytics|support|vehicles|personali[sz]ation|time|day|week|person|worldwide)\b/i.test(name)) return fact(name, l.text.trim().slice(0, 180), 'medium');
    }
  }
  return null;
}

const INDUSTRIES: Array<[string, RegExp]> = [['Healthcare', /\b(?:clinic|hospital|pharmac|diagnostics|dental|healthcare|patients?)\b/i], ['Education', /\b(?:school|preschool|university|college|edtech|students)\b/i], ['Hospitality', /\b(?:hotel|restaurant|resort|cafe|kitchen)\b/i], ['Finance', /\b(?:bank(?:ing)?|fintech|insurance|audit firm)\b/i], ['Retail and e-commerce', /\b(?:retail|e-?commerce|online shop)\b/i], ['Logistics', /\b(?:logistics|warehouse|courier|shipping)\b/i], ['Construction', /\b(?:construction|infra(?:structure projects)?|real estate)\b/i], ['Manufacturing', /\b(?:manufacturing|factory|plant)\b/i], ['Games', /\b(?:game studio|puzzle game|gaming)\b/i], ['Non-profit', /\b(?:ngo|non-?profit|charity)\b/i], ['Law', /\blaw (?:firm|chambers)\b/i]];

function publisherIn(t: string, ctx: PostContext, kind: PostKind): PublisherFacts {
  const mail = t.match(EMAIL);
  const phones = [...t.matchAll(PHONE)].filter((m) => { const d = m[0].replace(/\D/g, ''); const near = t.slice(Math.max(0, m.index! - 14), m.index!); return d.length >= 8 && d.length <= 13 && !/[₹$€£]\s*$|(?:rs|inr|usd|id|ref|no\. of)\.?\s*$|\b(?:salary|pay|ctc|stipend|budget|wages?|rate|package)\b[^\n]*$/i.test(near) && !/\d(?:19|20)\d\d$|^(?:19|20)\d\d ?[-–] ?(?:19|20)\d\d$/.test(m[0]) && !/^\d{1,3}(?:[\s,]?\d{3})? ?[-–] ?\d/.test(m[0].length < 14 && /\s[-–]\s/.test(m[0]) ? m[0] : 'x'); });
  const phone = phones[0] ?? null;
  const links = [...t.matchAll(LINK)].map((m) => ({ url: m[0].replace(/[.,;:!?]+$/, ''), at: m.index! }));
  const link = links.find((l) => /\b(?:apply|form|details|application|link|here|job)\b/i.test(t.slice(Math.max(0, l.at - 60), l.at))) ?? links[0] ?? null;
  const ways: Array<[ContactWay, RegExpMatchArray | null]> = [
    ['dm', t.match(/\b(?:dms?\b(?: me| us| for| is| are| open| samples| your)?|direct message|inbox me|message me|send me an? (?:dm|message)|drop (?:me )?a message|ping me|msg me)/i)], ['comment', t.match(/\bcomment (?:"|below|and|or|here|if|interested)|\bdrop a comment\b|\bin the comments\b|\btag (?:someone|them|anyone)\b/i)],
    ['email', mail ?? t.match(/\b(?:contact|reach|write)[^.\n]{0,16}\b(?:on|by|via|through) e-?mail\b/i)], ['whatsapp', phone && /whats ?app/i.test(t) ? t.match(/whats ?app/i) : null], ['phone', phone as RegExpMatchArray | null], ['link', link ? ({ 0: link.url, index: link.at } as unknown as RegExpMatchArray) : null],
  ];
  const how = ways.filter(([, m]) => m) as Array<[ContactWay, RegExpMatchArray]>;
  const line = `${ctx.authorHeadline ?? ''}`;
  const types: Array<[AuthorType, RegExp]> = [
    ['founder', /\b(?:my (?:own )?(?:startup|company is a startup)|I(?:'m| am) (?:the |a )?(?:co-?)?founder|(?:as |the )?(?:co-?)?founder (?:of|here|at)|I(?:'m| am) building)\b/i],
    ['agency', /\b(?:staffing|manpower|placement (?:agency|services)|recruitment (?:agency|firm)|consultancy|our agency)\b/i],
    ['recruiter', /\b(?:for (?:one of )?(?:our|my) clients?|my client is|talent acquisition|I(?:'m| am) a recruiter|I recruit|technical recruiter|IT recruiter|headhunter)\b/i],
    ['hr', /\b(?:I(?:'m| am) the HR|HR (?:manager|executive|lead|generalist|head) (?:at|with|of) )/i],
    ['employee', /\b(?:my (?:company|current employer|team at)|where I work|our team at|at my (?:company|workplace)|(?:we(?:'re| are) hiring[^.\n]{0,60}(?:refer))|I can refer|happy to refer)\b/i],
  ];
  let type: Fact<AuthorType> | null = null;
  for (const [k, re] of types) { const m = (line && line.match(re)) || t.match(re); if (m) { type = fact(k, line.match(re) ? line : around(t, m.index!, m[0].length), 'high'); break; } }
  if (!type && kind === 'referral') type = fact('employee', '', 'medium');
  // Pasted from LinkedIn: name, headline and age of the post stand above the text.
  const top = linesOf(t).slice(0, 5);
  const age = top.findIndex((l, i) => i > 0 && /^\W*\d+\s?(?:m|h|d|w|mo|yr|hrs?|days?|weeks?|months?)\b\s*(?:•|·|$|ago)/i.test(l.text));
  const first = top[0]?.text.trim() ?? '';
  const name = ctx.authorName?.trim() ? fact(ctx.authorName.trim(), ctx.authorName.trim()) : age > 0 && new RegExp(`^${PROPER}(?: ${PROPER}){1,3}$`, 'u').test(first) && !titlesIn(first).length ? fact(first, first) : null;
  return {
    name, type, profileUrl: ctx.authorUrl ?? null, headline: ctx.authorHeadline ?? (name && age > 1 ? top[1]!.text.trim() : null),
    email: mail ? fact(mail[0].toLowerCase(), around(t, mail.index!, mail[0].length)) : null, phone: phone ? fact(phone[0].trim(), around(t, phone.index!, phone[0].length)) : null, link: link ? fact(link.url, around(t, link.at, link.url.length)) : null,
    how: how.length ? fact(how.map(([k]) => k), around(t, how[0]![1].index!, how[0]![1][0].length)) : null,
  };
}

/** The header that LinkedIn puts above a copied post: name, headline, age. It says nothing about the job. */
function withoutHeader(t: string): string {
  const top = linesOf(t).slice(0, 5);
  const i = top.findIndex((l, n) => n > 0 && /^\W*\d+\s?(?:m|h|d|w|mo|yr|hrs?|days?|weeks?|months?)\b\s*(?:•|·|$|ago)/i.test(l.text));
  return i > 0 ? t.slice(top[i]!.at + top[i]!.text.length).trim() : t;
}

// ---------- all together ----------

export function readPost(text: string, ctx: PostContext = {}): PostReading {
  const now = ctx.now ?? new Date();
  const whole = plainPost(text.slice(0, MAX_POST));
  const t = withoutHeader(whole);
  const lab = labelled(t);
  const titles = offered(t, lab);

  const find = (re: RegExp, s = t) => s.match(re);
  const q = (m: RegExpMatchArray) => around(t, m.index!, m[0].length);
  const work = ((): Fact<WorkMode> | null => {
    const hybrid = find(/\bhybrid\b/i);
    if (hybrid) return fact('hybrid', q(hybrid));
    const onsite = find(/\b(?:on-?site|on site|wfo|(?:work|working) from (?:the )?office|in[- ]office(?: only)?|office[- ]based|factory based|no remote|not (?:a )?remote)\b/i);
    const remote = find(/\b(?:remote(?:ly)?|work(?:ing)? from (?:home|anywhere)|wfh|telecommute|work-from-home)\b/i);
    if (onsite && !(remote && remote.index! < onsite.index!)) return fact('onsite', q(onsite));
    if (remote) return fact('remote', q(remote));
    const office = find(/\b(?:our|at (?:the|our)|its)? ?(?:\p{Lu}\p{L}+ )?office\b(?=\s*[.,]|$)/mu);
    return office && /night shift|at (?:the|our) office/i.test(t) ? fact('onsite', q(office), 'medium') : null;
  })();
  const employment = ((): Fact<EmploymentType> | null => {
    const kinds: Array<[EmploymentType, RegExp]> = [['freelance', /\bfreelanc\w*|\bone-?off\b[^.\n]{0,12}\bgig\b|\bgig\b/i], ['contract', /\bcontract(?:ual|or)?\b(?! (?:management|manager|law))|\bc2h\b/i], ['internship', /\bintern(?:s|ships?)?\b/i], ['part_time', /\bpart[- ]?time\b/i], ['temporary', /\btemporary\b/i], ['full_time', /\bfull[- ]?time\b|\bpermanent (?:role|position|job)\b/i]];
    for (const [k, re] of kinds) { const m = find(re); if (m) return fact(k, q(m)); }
    return null;
  })();
  const company = companyIn(t, lab, titles);
  const outside = company ? t.replaceAll(company.value, ' '.repeat(company.value.length)) : t;
  const workIn = (s: string): WorkMode | null => (/\bhybrid\b/i.test(s) ? 'hybrid' : /\bremote\b|\bwfh\b|work from home/i.test(s) ? 'remote' : /\bon-?site\b|\bwfo\b|\boffice\b/i.test(s) ? 'onsite' : null);
  const places = ((): Fact<string[]> | null => {
    if (lab.place) {
      const known = placesIn(lab.place.value).map((p) => p.name);
      const free = lab.place.value.split(/[,/|(&]|\band\b|\s-\s/).map((x) => x.replace(/\b(?:remote|hybrid|on-?site|on site|wfo|wfh|work from (?:home|office)|office|only|\d+ days?)\b/gi, '').replace(/[^\p{L} .]/gu, '').trim()).filter((x) => /^\p{Lu}/u.test(x) && x.length > 2);
      const list = cityFirst(known.length ? known : free.slice(0, 1));
      if (list.length) return fact(list, lab.place.quote);
    }
    const found = placesIn(outside);
    // The first sentence that names places decides; a later one may speak of something else.
    if (found.length) {
      const first = found[0]!;
      const near = found.filter((p) => p.at - first.at < 60 && !/\n\s*\n/.test(t.slice(first.at, p.at)));
      return fact(cityFirst(near.map((p) => p.name)), around(t, first.at, first.name.length));
    }
    const m = [...outside.matchAll(new RegExp(`(?:\\b(?:in|based (?:in|out of))|,) (\\p{Lu}\\p{Ll}{3,}(?: \\p{Lu}\\p{Ll}{2,})?)(?=[\\s,.!(]|$)`, 'gmu'))].find((x) => !NOT_A_NAME.has(x[1]!.toLowerCase()) && !titlesIn(x[1]!).length && !postSkills(x[1]!).length && !new RegExp(`^${DEGREE}`, 'iu').test(x[1]!) && /\bin /.test(x[0]) && !/\b(?:experience|knowledge|skills?|expert|strong|proficient|degree)\s*$/i.test(outside.slice(0, x.index!)));
    return m ? fact([m[1]!], q(m), 'low') : null;
  })();
  const remoteFrom = work?.value === 'remote' && places && places.value.every((p) => !CITIES.includes(p)) && !/worldwide/i.test(places.value.join()) ? fact(places.value.join(', '), places.quote, places.sure) : null;

  const pay = payIn(t);
  const yrs = (s: string, base: number) => { const y = yearsIn(s); return y ? fact({ min: y.min, max: y.max }, around(t, base + y.at, y.len)) : null; };
  const yearsAll = (lab.years && yrs(lab.years.value, t.indexOf(lab.years.value, lab.years.at))) || (() => { for (const s of sentencesOf(t)) { if (/\b(?:in business|since|anniversary|years old)\b/i.test(s.text)) continue; const y = yrs(s.text, s.at); if (y) return y; } return null; })();
  const education = ((): Fact | null => {
    const m = lab.education ? lab.education.value.match(EDUCATION) : null;
    if (m) return fact(m[0].trim(), lab.education!.quote);
    const s = find(EDUCATION);
    return s ? fact(s[0].trim(), q(s)) : null;
  })();
  const deadline = ((): Fact | null => {
    const m = lab.deadline ? null : [...t.matchAll(/\b(?:apply (?:by|before|until|till)|last date|deadline|closing date|applications? (?:by|close|until|before)|open until)\b[^.!\n]{0,45}/gi)].find((x) => dayWritten(x[0], now)) ?? null;
    const s = lab.deadline?.value ?? m?.[0];
    const day = s ? dayWritten(s, now) : null;
    return day ? fact(day, lab.deadline?.quote ?? q(m!)) : null;
  })();
  const joining = ((): Fact | null => {
    const now_ = find(/\bimmediate(?:ly)? (?:join\w*|start|availab\w+)|\bjoin(?:ing)? immediate(?:ly)?\b|\bjoin(?:ing)? asap\b|\bstart immediately\b/i);
    if (now_) return fact('immediate', q(now_));
    const m = find(/\bnotice(?: period)?\b[^\d\n]{0,18}(\d{1,3})\s*(days?|weeks?|months?)|\bjoin(?:ing)? within (\d{1,3})\s*(days?|weeks?|months?)/i);
    if (m) return fact(`${m[1] ?? m[3]} ${m[2] ?? m[4]}`, q(m));
    return lab.joining && /immediate/i.test(lab.joining.value) ? fact('immediate', lab.joining.quote) : null;
  })();
  const duration = ((): Fact | null => {
    const s = (lab.duration?.value ?? t).replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|twelve)(?=[ -](?:days?|weeks?|months?))/gi, (w) => NUMBERS[w.toLowerCase()]!.padEnd(w.length)).replace(/\bnotice\b[^\n.]*/gi, (x) => ' '.repeat(x.length)).replace(/\b\d+ days?(?= (?:wfo|in (?:the )?office|on[- ]?site|a week|per week|work))/gi, (x) => ' '.repeat(x.length));
    const fits = employment && ['freelance', 'contract', 'internship', 'temporary'].includes(employment.value);
    for (const l of lab.duration ? [{ text: s, at: 0 }] : sentencesOf(s)) {
      if (/\b(?:reply|post(?:ed)?|ago|probation|bond|last|past)\b/i.test(l.text)) continue;
      const d = durationIn(l.text.replace(/[–—]/g, '-').replace(/(\d)\s{2,}/g, '$1 '));
      if (d && !/hour|hr/i.test(d) && (fits || lab.duration)) return fact(d.replace(/\s*[–]\s*/g, '-').replace(/(\d)-(?=[a-z])/i, '$1 ').replace(/(?<=(?:[2-9]|\d\d) (?:day|week|month))$/i, 's'), lab.duration?.quote ?? around(t, l.at, Math.min(40, l.text.length)));
    }
    return null;
  })();
  const industry = INDUSTRIES.map(([name, re]) => [name, find(re)] as const).find(([, m]) => m);

  const skillsOf = (s: string) => {
    const plus: string[] = [];
    const must: string[] = [];
    for (const l of sentencesOf(s)) for (const part of l.text.split(/,(?= [^,]*\b(?:plus|bonus|helps|nice to have)\b)/i)) (PLUS.test(part) ? plus : must).push(part);
    const a = postSkills(must.join('\n'));
    return { must: a, plus: postSkills(plus.join('\n')).filter((x) => !a.includes(x)) };
  };
  const free = lab.skills ? lab.skills.value.replace(/\([^)]*\)/g, ',').split(/[,;•|]|\band\b/).flatMap((x) => (postSkills(x).length ? [x] : x.split('/'))).map((x) => x.replace(/[^\p{L}\p{N}+#. -]/gu, '').trim()).filter((x) => /\p{L}/u.test(x) && x.length > 1 && x.split(' ').length <= 3 && !/\b(?:good|strong|excellent|knowledge|experience|years?|etc|communication|delivery)\b/i.test(x) && !postSkills(x).length) : [];
  const nameless = company ? t.replaceAll(company.value, ' ') : t;
  const all = skillsOf(nameless.replace(EMAIL, ' ').replace(LINK, ' '));
  const skillQuote = (names: string[]) => lab.skills?.quote ?? sentencesOf(t).map((l) => ({ l, n: postSkills(l.text).filter((s) => names.includes(s)).length })).sort((a, b) => b.n - a.n)[0]?.l.text.trim().slice(0, 180) ?? '';
  const duties = linesOf(t).map((l) => l.text.replace(/^[^\p{L}]+/u, '').trim()).filter((l) => /^(?:you(?:'ll| will) |responsib|build|develop|design|implement|maintain|collaborate|write|own|lead|manage|create|integrate|deploy|test|ensure|support|handle|prepare|coordinate|teach|assist)\w*\b/i.test(l) && l.split(' ').length > 3 && !titlesIn(l).length).slice(0, 8);

  const details = [yearsAll, pay, education, employment, work, places, all.must.length ? 1 : null, joining, deadline].filter(Boolean).length;
  const publisher0 = publisherIn(whole, ctx, 'opening');
  const c = classify(t, titles, lab, { contact: !!(publisher0.email || publisher0.phone || publisher0.link || publisher0.how), details });
  const publisher = c.kind === 'referral' ? publisherIn(whole, ctx, 'referral') : publisher0;

  const many = titles.length > 1;
  const openings: OpeningFacts[] = titles.map((x) => {
    // In a list, what stands in the line of a role belongs to that role.
    const own = many ? x.line.text : '';
    const ownSkills = many ? skillsOf(own) : null;
    const listed = many && titles.some((y) => { const s = skillsOf(y.line.text); return y !== x && s.must.length > 0; }) && titles.every((y) => y.line !== x.line || y === x);
    const s = ownSkills && ownSkills.must.length && listed ? { must: [...new Set([...ownSkills.must, ...postSkills(titles.reduce((r, y) => r.replace(y.line.text, ' '), nameless))])], plus: all.plus } : listed ? { must: postSkills(titles.reduce((r, y) => r.replace(y.line.text, ' '), nameless)), plus: all.plus } : { must: [...all.must, ...free], plus: all.plus };
    const lineYears = many ? yrs(own, x.line.at) : null;
    const anyLineYears = many && titles.some((y) => yearsIn(y.line.text));
    // What only some lines of the list say is not true for the others.
    const apart = many && titles.every((y) => y.line !== x.line || y === x);
    const mine = <T,>(all: Fact<T> | null, read: (line: string) => T | null): Fact<T> | null => { if (!apart || !titles.some((y) => read(y.line.text) != null)) return all; const v = read(own); return v == null ? null : fact(v, own.trim().slice(0, 180)); };
    const placeOf = (l: string) => { const f = placesIn(l).map((p) => p.name); return f.length ? cityFirst(f) : null; };
    return {
      title: fact(x.title, around(t, x.at, x.end - x.at), x.sure), seniority: detectSeniority(x.title), company, industry: industry?.[1] ? fact(industry[0], q(industry[1]), 'medium') : null,
      skills: s.must.length ? fact(s.must, ownSkills?.must.length && listed ? own.trim() : skillQuote(s.must)) : null, preferred: s.plus.length ? fact(s.plus, skillQuote(s.plus)) : null,
      years: lineYears ?? (anyLineYears ? null : yearsAll), education, employment, work: mine(work, workIn), places: mine(places, placeOf), remoteFrom: many ? null : remoteFrom, pay: mine(pay, (l) => payIn(l)?.value ?? null), deadline, joining, duration, duties: duties.length ? fact(duties, duties[0]!, 'medium') : null,
    };
  });
  const tags = [
    employment?.value.replace('_', '-'), work?.value === 'onsite' ? 'on-site' : work?.value, find(/\bstart-?up\b|\bseed[- ]funded\b|\bfounding (?:engineer|designer|team)\b/i) ? 'startup' : null, c.kind === 'referral' ? 'referral' : null, c.kind === 'project' ? 'freelance-project' : null,
    c.kind === 'unclear' && publisher.type?.value === 'recruiter' ? 'recruiter-networking' : null, publisher.how?.value.some((w) => ['dm', 'comment'].includes(w)) ? 'asks-to-contact' : null,
  ].filter((x): x is string => !!x);
  return { version: POST_READER_VERSION, ...c, tags: [...new Set(tags)], openings: c.kind === 'not_opening' ? [] : openings, publisher, shared: { years: !many || !titles.some((y) => yearsIn(y.line.text)) } };
}

/** The eight facts that a match rests on. */
export const MATCH_FACTS = { title: 'the role', skills: 'skills', years: 'experience', place: 'place or remote', employment: 'type of employment', pay: 'pay', company: 'company', duties: 'tasks' } as const;
export type MatchFact = keyof typeof MATCH_FACTS;
export function knownFacts(o: OpeningFacts): { known: MatchFact[]; missing: MatchFact[] } {
  const has: Record<MatchFact, unknown> = { title: o.title, skills: o.skills, years: o.years, place: o.places ?? o.work, employment: o.employment, pay: o.pay, company: o.company, duties: o.duties };
  const keys = Object.keys(MATCH_FACTS) as MatchFact[];
  return { known: keys.filter((k) => has[k]), missing: keys.filter((k) => !has[k]) };
}

// ---------- what a model adds ----------

/** One detail as a model gives it: the value and the words of the post it comes from. */
export interface AiFact { value: string; quote: string }
export interface AiReading {
  kind?: PostKind | null;
  kindQuote?: string | null;
  openings?: Array<{ title?: AiFact | null; company?: AiFact | null; place?: AiFact | null; work?: AiFact | null; employment?: AiFact | null; years?: AiFact | null; pay?: AiFact | null; education?: AiFact | null; duration?: AiFact | null; skills?: AiFact[] | null }> | null;
}
const EMPTY: OpeningFacts = { title: null, seniority: null, company: null, industry: null, skills: null, preferred: null, years: null, education: null, employment: null, work: null, places: null, remoteFrom: null, pay: null, deadline: null, joining: null, duration: null, duties: null };
export const emptyOpening = (): OpeningFacts => ({ ...EMPTY });

/**
 * Fills gaps of a reading with what a model found. A value counts only when its quote stands in the post and holds the value.
 * What the rules read stays. A post the rules read as closed, or as somebody looking for work, never becomes an opening.
 * Contact details are never taken from a model.
 */
export function withAi(r: PostReading, ai: AiReading, text: string): { reading: PostReading; used: number; refused: number } {
  let used = 0;
  let refused = 0;
  const holds = (f: AiFact | null | undefined, contains = true): f is AiFact => {
    if (!f?.value?.trim() || !f.quote?.trim()) return false;
    const ok = f.quote.length <= 400 && quoteStands(text, f.quote) && (!contains || quoteStands(f.quote, f.value));
    if (!ok) refused++;
    return ok;
  };
  const given = <T>(value: T, quote: string): Fact<T> => { used++; return { value, quote: quote.trim().slice(0, 180), sure: 'medium', by: 'ai' }; };
  const out: PostReading = { ...r, reasons: [...r.reasons], openings: r.openings.map((o) => ({ ...o })) };
  const firm = r.kind === 'closed' || (r.kind === 'not_opening' && r.sure === 'high');
  if (firm) return { reading: r, used, refused };
  if (ai.kind && ai.kind !== r.kind && r.sure !== 'high') {
    if (ai.kindQuote && quoteStands(text, ai.kindQuote)) {
      // A model may raise doubts about an opening, but it cannot put a post into the list alone.
      const listed = (LISTED_KINDS as readonly string[]).includes(ai.kind);
      out.kind = listed && !(LISTED_KINDS as readonly string[]).includes(r.kind) ? 'unclear' : ai.kind;
      out.reasons.push({ why: `The AI model reads it as: ${POST_KIND_LABELS[ai.kind]}`, quote: ai.kindQuote.slice(0, 180) });
      out.sure = 'medium';
      used++;
    } else refused++;
  }
  (ai.openings ?? []).slice(0, 12).forEach((a, i) => {
    const key = a.title?.value ? titleKey(a.title.value) : '';
    let o = out.openings.find((x) => x.title && key && (titleKey(x.title.value) === key || titleKey(x.title.value).includes(key) || key.includes(titleKey(x.title.value)))) ?? (ai.openings!.length === 1 && out.openings.length === 1 ? out.openings[0] : undefined);
    if (!o) {
      if (out.kind === 'not_opening' || !holds(a.title)) return;
      if (r.openings.length && i < r.openings.length && r.openings[i]!.title?.sure === 'high') return;
      o = { ...emptyOpening(), title: given(a.title.value.trim().slice(0, 120), a.title.quote) };
      o.seniority = detectSeniority(o.title!.value);
      out.openings.push(o);
    } else if (!o.title && holds(a.title)) o.title = given(a.title.value.trim().slice(0, 120), a.title.quote);
    if (!o.company && holds(a.company)) o.company = given(a.company.value.trim().slice(0, 120), a.company.quote);
    if (!o.places && holds(a.place)) o.places = given([a.place.value.trim().slice(0, 80)], a.place.quote);
    if (!o.education && holds(a.education)) o.education = given(a.education.value.trim().slice(0, 160), a.education.quote);
    if (!o.duration && holds(a.duration)) o.duration = given(a.duration.value.trim().slice(0, 60), a.duration.quote);
    // Numbers are read again from the quote by the rules, never taken as the model wrote them.
    if (!o.years && holds(a.years, false)) { const y = yearsIn(a.years.quote); if (y) o.years = given({ min: y.min, max: y.max }, a.years.quote); else refused++; }
    if (!o.pay && holds(a.pay, false)) { const p = payIn(plainPost(a.pay.quote)); if (p) o.pay = given(p.value, a.pay.quote); else refused++; }
    if (!o.work && a.work && ['remote', 'hybrid', 'onsite'].includes(a.work.value) && holds(a.work, false)) o.work = given(a.work.value as WorkMode, a.work.quote);
    if (!o.employment && a.employment && ['full_time', 'part_time', 'contract', 'freelance', 'internship', 'temporary'].includes(a.employment.value) && holds(a.employment, false)) o.employment = given(a.employment.value as EmploymentType, a.employment.quote);
    const have = new Set([...(o.skills?.value ?? []), ...(o.preferred?.value ?? [])].map((s) => s.toLowerCase()));
    const more = (a.skills ?? []).slice(0, 30).filter((s) => !have.has((postSkills(s.value)[0] ?? s.value).toLowerCase()) && holds(s)).map((s) => ({ name: postSkills(s.value)[0] ?? s.value.trim().slice(0, 40), quote: s.quote })).filter((s) => !have.has(s.name.toLowerCase()));
    if (more.length) o.skills = o.skills ? { ...o.skills, value: [...o.skills.value, ...new Set(more.map((m) => m.name))] } : given([...new Set(more.map((m) => m.name))], more[0]!.quote);
    if (more.length) used++;
  });
  return { reading: out, used, refused };
}

/** Email addresses, phone numbers and profile links are hidden before a post goes to an online model. */
export const hideContacts = (text: string): string => text.replace(new RegExp(EMAIL.source, 'gi'), '[email]').replace(/https?:\/\/(?:[\w-]+\.)*(?:linkedin\.com\/in|wa\.me|t\.me|x\.com|twitter\.com|instagram\.com|facebook\.com)\/\S+/gi, '[profile link]').replace(PHONE, '[phone]');
