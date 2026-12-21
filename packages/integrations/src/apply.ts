/**
 * Application Assistant helpers (v2 M7). Pure functions plus small fetches against public APIs.
 *
 * - Is the job still open? Asked of the ATS's public API where one exists (Greenhouse, Lever,
 *   Ashby); otherwise the page is only checked for being reachable, and reported as such.
 * - The application form's real questions, read from Greenhouse's public Job Board API
 *   (`?questions=true`). Other ATSs publish no form schema, so only standard fields are known.
 * - Answers come only from verified profile data. Sensitive questions (work authorization,
 *   sponsorship, demographic and legal questions) are NEVER answered automatically.
 * - The assisted-fill bookmarklet fills fields in the user's own visible browser, on company ATS
 *   pages only, and never clicks Submit or touches file inputs.
 */
import { CAPABILITY_MAP, platformForUrl } from './capabilities';

type Fetch = typeof fetch;

export interface JobRef {
  source: string;
  externalId?: string | null;
  url?: string | null;
  applyUrl?: string | null;
}

export interface AtsRef {
  ats: 'greenhouse' | 'lever' | 'ashby';
  board: string;
  id: string;
}

/** Find the ATS board and posting id for a job, from its source id or its URLs. */
export function atsRefFor(job: JobRef): AtsRef | null {
  if ((job.source === 'greenhouse' || job.source === 'lever' || job.source === 'ashby') && job.externalId?.includes(':')) {
    const i = job.externalId.indexOf(':');
    return { ats: job.source, board: job.externalId.slice(0, i), id: job.externalId.slice(i + 1) };
  }
  for (const u of [job.applyUrl, job.url]) {
    if (!u) continue;
    let url: URL;
    try {
      url = new URL(u);
    } catch {
      continue;
    }
    const parts = url.pathname.split('/').filter(Boolean);
    if (/(^|\.)greenhouse\.io$/.test(url.hostname)) {
      const gh = url.searchParams.get('gh_jid');
      const j = parts.indexOf('jobs');
      if (j > 0 && parts[j + 1]) return { ats: 'greenhouse', board: parts[j - 1], id: parts[j + 1] };
      if (gh && url.searchParams.get('for')) return { ats: 'greenhouse', board: url.searchParams.get('for')!, id: gh };
    }
    if (url.hostname === 'jobs.lever.co' && parts.length >= 2) return { ats: 'lever', board: parts[0], id: parts[1] };
    if (url.hostname === 'jobs.ashbyhq.com' && parts.length >= 2) return { ats: 'ashby', board: parts[0], id: parts[1] };
  }
  return null;
}

export type OpenState = 'open' | 'closed' | 'reachable' | 'unknown';
export interface OpenCheck {
  state: OpenState;
  detail: string;
  via: string;
}

/**
 * Check whether a posting is still open. "open"/"closed" only when an ATS API says so;
 * "reachable" means the page loads, which does not prove the job is still open.
 */
export async function checkJobOpen(fetchFn: Fetch, job: JobRef & { status?: string | null; deadline?: Date | string | null }, userAgent = 'CareerOS'): Promise<OpenCheck> {
  if (job.deadline && new Date(job.deadline).getTime() < Date.now()) return { state: 'closed', detail: `Deadline passed (${new Date(job.deadline).toISOString().slice(0, 10)})`, via: 'deadline' };
  const ref = atsRefFor(job);
  const get = (u: string) => fetchFn(u, { headers: { 'user-agent': userAgent, accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  try {
    if (ref?.ats === 'greenhouse') {
      const r = await get(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(ref.board)}/jobs/${encodeURIComponent(ref.id)}`);
      if (r.status === 404) return { state: 'closed', detail: 'Greenhouse no longer lists this job', via: 'greenhouse_api' };
      if (r.ok) return { state: 'open', detail: 'Listed on the company’s Greenhouse board', via: 'greenhouse_api' };
      return { state: 'unknown', detail: `Greenhouse API answered HTTP ${r.status}`, via: 'greenhouse_api' };
    }
    if (ref?.ats === 'lever') {
      const r = await get(`https://api.lever.co/v0/postings/${encodeURIComponent(ref.board)}/${encodeURIComponent(ref.id)}`);
      if (r.status === 404) return { state: 'closed', detail: 'Lever no longer lists this job', via: 'lever_api' };
      if (r.ok) return { state: 'open', detail: 'Listed on the company’s Lever board', via: 'lever_api' };
      return { state: 'unknown', detail: `Lever API answered HTTP ${r.status}`, via: 'lever_api' };
    }
    if (ref?.ats === 'ashby') {
      const r = await get(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(ref.board)}`);
      if (r.ok) {
        const j: any = await r.json().catch(() => null);
        const found = (j?.jobs ?? []).some((x: any) => String(x.id) === ref.id);
        return found ? { state: 'open', detail: 'Listed on the company’s Ashby board', via: 'ashby_api' } : { state: 'closed', detail: 'The company’s Ashby board no longer lists this job', via: 'ashby_api' };
      }
      return { state: 'unknown', detail: `Ashby API answered HTTP ${r.status}`, via: 'ashby_api' };
    }
    const url = job.applyUrl ?? job.url;
    if (!url) return { state: 'unknown', detail: 'No link to check', via: 'none' };
    const r = await fetchFn(url, { headers: { 'user-agent': userAgent }, redirect: 'follow', signal: AbortSignal.timeout(15000) });
    if (r.status === 404 || r.status === 410) return { state: 'closed', detail: `The posting page returns HTTP ${r.status}`, via: 'page' };
    if (r.ok) return { state: 'reachable', detail: 'The posting page loads. That does not prove the job is still open: check the page.', via: 'page' };
    return { state: 'unknown', detail: `The site answered HTTP ${r.status}${r.status === 403 || r.status === 429 ? ' (it blocks automated checks; open it yourself)' : ''}`, via: 'page' };
  } catch (e) {
    return { state: 'unknown', detail: `Could not check: ${(e as Error).message.slice(0, 120)}`, via: 'error' };
  }
}

export type QuestionKind = 'first_name' | 'last_name' | 'full_name' | 'email' | 'phone' | 'location' | 'linkedin' | 'github' | 'website' | 'resume' | 'cover_letter' | 'notice_period' | 'salary' | 'years_experience' | 'sensitive' | 'other';

export interface FormQuestion {
  /** Field name on the form (e.g. "first_name", "question_123456"). */
  name: string;
  label: string;
  required: boolean;
  type: 'text' | 'textarea' | 'select' | 'multi_select' | 'file' | 'boolean';
  options: Array<{ label: string; value: string }>;
  kind: QuestionKind;
}

const SENSITIVE = /authori[sz]ed to work|work authori[sz]ation|visa|sponsor|citizen|nationality|gender|pronoun|race|ethnic|hispanic|latin[oa]|veteran|disab|sexual orientation|transgender|date of birth|\bage\b|criminal|convict|felony|background check|religio|marital|security clearance|accommodat|reasonable adjustment|accessib/i;

/** Decide what a form question asks for, by field name and label. Sensitive questions win. */
export function classifyQuestion(name: string, label: string): QuestionKind {
  const n = name.toLowerCase();
  const l = label.toLowerCase();
  if (SENSITIVE.test(l)) return 'sensitive';
  if (n === 'first_name' || /^first name|given name/.test(l)) return 'first_name';
  if (n === 'last_name' || /^last name|surname|family name/.test(l)) return 'last_name';
  if (n === 'name' || /^(full )?name\b/.test(l)) return 'full_name';
  if (n === 'email' || /e-?mail/.test(l)) return 'email';
  if (n === 'phone' || /phone|mobile/.test(l)) return 'phone';
  if (n === 'resume' || n === 'resume_text' || /resume|\bcv\b/.test(l)) return 'resume';
  if (n === 'cover_letter' || n === 'cover_letter_text' || /cover letter/.test(l)) return 'cover_letter';
  if (/linkedin/.test(l) || /linkedin/.test(n)) return 'linkedin';
  if (/github/.test(l) || /github/.test(n)) return 'github';
  if (/website|portfolio|personal (site|url)/.test(l)) return 'website';
  if (/notice period|earliest start|when can you start|availability to start/.test(l)) return 'notice_period';
  if (/salary|compensation|ctc|pay expectation/.test(l)) return 'salary';
  if (/years of (professional )?experience|how many years/.test(l)) return 'years_experience';
  if (/^(current )?location|city|where are you (based|located)/.test(l) || n === 'location') return 'location';
  return 'other';
}

/** Read a Greenhouse posting's application questions from the public Job Board API. */
export async function fetchGreenhouseQuestions(fetchFn: Fetch, ref: AtsRef, userAgent = 'CareerOS'): Promise<FormQuestion[]> {
  const r = await fetchFn(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(ref.board)}/jobs/${encodeURIComponent(ref.id)}?questions=true`, { headers: { 'user-agent': userAgent, accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`Greenhouse API HTTP ${r.status}`);
  const j: any = await r.json();
  return parseGreenhouseQuestions(j);
}

export function parseGreenhouseQuestions(j: any): FormQuestion[] {
  const out: FormQuestion[] = [];
  const all = [...(j?.questions ?? []), ...(j?.location_questions ?? []), ...(j?.compliance ?? []).flatMap((c: any) => c.questions ?? [])];
  for (const q of all) {
    const f = (q.fields ?? [])[0];
    if (!f?.name) continue;
    const t = String(f.type ?? 'input_text');
    const type: FormQuestion['type'] = t === 'input_file' ? 'file' : t === 'textarea' ? 'textarea' : t === 'multi_value_single_select' ? 'select' : t === 'multi_value_multi_select' ? 'multi_select' : 'text';
    const label = String(q.label ?? f.name).replace(/\s+/g, ' ').trim().slice(0, 300);
    out.push({ name: String(f.name), label, required: !!q.required, type, options: (f.values ?? []).map((v: any) => ({ label: String(v.label), value: String(v.value) })).slice(0, 100), kind: classifyQuestion(String(f.name), label) });
  }
  // Compliance (EEOC) questions are demographic by definition.
  for (const q of out) if ((j?.compliance ?? []).some((c: any) => (c.questions ?? []).some((x: any) => x.fields?.[0]?.name === q.name))) q.kind = 'sensitive';
  return dedupeBy(out, (q) => q.name);
}

/** Standard fields every ATS form has, used when the form schema is not published. */
export function standardQuestions(): FormQuestion[] {
  const q = (name: string, label: string, required: boolean, type: FormQuestion['type'] = 'text'): FormQuestion => ({ name, label, required, type, options: [], kind: classifyQuestion(name, label) });
  return [q('first_name', 'First name', true), q('last_name', 'Last name', true), q('email', 'Email', true), q('phone', 'Phone', false), q('location', 'Location', false), q('resume', 'Resume/CV', true, 'file'), q('linkedin', 'LinkedIn profile', false), q('github', 'GitHub', false), q('website', 'Website / portfolio', false)];
}

export interface ProfileFacts {
  fullName?: string | null;
  email?: string | null;
  phone?: string | null;
  location?: string | null;
  links?: { linkedin?: string | null; github?: string | null; portfolio?: string | null; website?: string | null } | null;
  noticePeriodDays?: number | null;
  expectedSalary?: string | null;
  yearsExperience?: number | null;
}

export interface Answer {
  name: string;
  value: string;
  source: 'profile' | 'document' | 'user' | null;
  /** Why the user must answer it themselves (sensitive, unknown, file). */
  needsUser: string | null;
}

/** Answer what can be answered from verified profile facts; everything else is left for the user. */
export function answerFromProfile(q: FormQuestion, p: ProfileFacts): Answer {
  const [first, ...rest] = (p.fullName ?? '').trim().split(/\s+/);
  const v = (value: string | null | undefined): Answer => (value ? { name: q.name, value, source: 'profile', needsUser: null } : { name: q.name, value: '', source: null, needsUser: 'Not in your profile yet' });
  switch (q.kind) {
    case 'sensitive':
      return { name: q.name, value: '', source: null, needsUser: 'Sensitive question: CareerOS never answers this for you' };
    case 'first_name':
      return v(first || null);
    case 'last_name':
      return v(rest.join(' ') || null);
    case 'full_name':
      return v(p.fullName);
    case 'email':
      return v(p.email);
    case 'phone':
      return v(p.phone);
    case 'location':
      return v(p.location);
    case 'linkedin':
      return v(p.links?.linkedin);
    case 'github':
      return v(p.links?.github);
    case 'website':
      return v(p.links?.portfolio || p.links?.website);
    case 'notice_period':
      return v(p.noticePeriodDays != null ? `${p.noticePeriodDays} days` : null);
    case 'salary':
      return v(p.expectedSalary);
    case 'years_experience':
      return v(p.yearsExperience != null ? String(p.yearsExperience) : null);
    case 'resume':
    case 'cover_letter':
      return { name: q.name, value: '', source: null, needsUser: q.type === 'file' ? 'Attach the file yourself (browsers do not let scripts attach files)' : 'Paste the approved text from step 5' };
    default:
      return { name: q.name, value: '', source: null, needsUser: 'Answer this yourself (or paste from your approved answers)' };
  }
}

/** Hosts where assisted fill may run: company ATS pages whose capability allows it. */
export const ASSISTED_FILL_HOSTS = ['greenhouse.io', 'lever.co', 'ashbyhq.com', 'workable.com', 'smartrecruiters.com', 'recruitee.com'];

export function assistedFillAllowed(url: string | null | undefined): boolean {
  return !!CAPABILITY_MAP.get(platformForUrl(url))?.assistedFill;
}

/**
 * Build a bookmarklet the user runs on the company's application page in their own browser.
 * It fills text fields and selects by name or label, highlights what it filled, lists what is
 * left, and stops. It refuses to run on any host outside ASSISTED_FILL_HOSTS (so never on
 * LinkedIn, Naukri or Indeed), never clicks a button and never touches file inputs.
 */
export function buildFillBookmarklet(fields: Array<{ name: string; label: string; value: string }>): string {
  const data = JSON.stringify({ hosts: ASSISTED_FILL_HOSTS, fields: fields.filter((f) => f.value).map((f) => ({ n: f.name, l: f.label, v: f.value })) });
  const body = `(function(D){var h=location.hostname;if(!D.hosts.some(function(x){return h===x||h.endsWith('.'+x)})){alert('CareerOS assisted fill only runs on company application forms (Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Recruitee). Nothing was filled.');return}
var norm=function(s){return String(s||'').toLowerCase().replace(/[*:]/g,'').replace(/\\s+/g,' ').trim()};
var labelOf=function(el){var t='';if(el.id){var lb=document.querySelector('label[for="'+CSS.escape(el.id)+'"]');if(lb)t=lb.textContent}if(!t){var p=el.closest('label');if(p)t=p.textContent}return norm(t||el.getAttribute('aria-label')||el.placeholder||'')};
var els=[].slice.call(document.querySelectorAll('input,textarea,select')).filter(function(e){var t=(e.type||'').toLowerCase();return t!=='file'&&t!=='hidden'&&t!=='submit'&&t!=='button'&&t!=='checkbox'&&t!=='radio'&&!e.disabled&&!e.readOnly});
var setVal=function(el,v){var proto=el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:el.tagName==='SELECT'?HTMLSelectElement.prototype:HTMLInputElement.prototype;var d=Object.getOwnPropertyDescriptor(proto,'value');d.set.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));el.style.outline='2px solid #8b5cf6'};
var filled=0,missed=[];D.fields.forEach(function(f){var el=els.find(function(e){return e.name===f.n||e.id===f.n})||els.find(function(e){var l=labelOf(e);return l&&(l===norm(f.l)||l.indexOf(norm(f.l))===0)});if(!el){missed.push(f.l);return}if(el.value&&el.value.trim()){return}
if(el.tagName==='SELECT'){var o=[].slice.call(el.options).find(function(o){return norm(o.textContent)===norm(f.v)||o.value===f.v});if(!o){missed.push(f.l);return}setVal(el,o.value)}else setVal(el,f.v);filled++});
var req=els.filter(function(e){return(e.required||e.getAttribute('aria-required')==='true')&&!String(e.value||'').trim()}).map(labelOf);
var box=document.createElement('div');box.setAttribute('style','position:fixed;z-index:2147483647;right:16px;bottom:16px;max-width:360px;background:#16131f;color:#eee;border:1px solid #8b5cf6;border-radius:12px;padding:12px;font:13px/1.4 system-ui');
var add=function(t,b){var p=document.createElement('div');p.textContent=t;if(b)p.style.fontWeight='600';p.style.marginTop='4px';box.appendChild(p)};
add('CareerOS filled '+filled+' field(s), outlined in purple.',1);add('Review every field, attach your resume yourself, then click Submit yourself. CareerOS did not submit anything.');if(req.length)add('Still required: '+req.slice(0,8).join(', '));if(missed.length)add('Not found on this page: '+missed.slice(0,6).join(', '));
var x=document.createElement('button');x.textContent='Close';x.setAttribute('style','margin-top:8px;padding:2px 10px;border:1px solid #555;border-radius:6px;background:none;color:#eee');x.onclick=function(){box.remove()};box.appendChild(x);document.body.appendChild(box)})(${data})`;
  return `javascript:${encodeURIComponent(body.replace(/\n/g, ''))}`;
}

/** Find an email address a public posting gives for applications (never guessed). */
export function applyEmailFrom(job: { contact?: string | null; description?: string | null }): { email: string; from: 'contact' | 'description' } | null {
  const re = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
  const c = job.contact?.match(re)?.[0];
  if (c) return { email: c.toLowerCase(), from: 'contact' };
  const d = job.description ?? '';
  const m = d.match(new RegExp(`(?:apply|send|email|mail|cv|resume|reach)[^\\n]{0,80}?(${re.source})`, 'i'));
  return m ? { email: m[1].toLowerCase(), from: 'description' } : null;
}

function dedupeBy<T>(xs: T[], key: (x: T) => string): T[] {
  const seen = new Set<string>();
  return xs.filter((x) => (seen.has(key(x)) ? false : (seen.add(key(x)), true)));
}
