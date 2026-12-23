/**
 * The plan of a research: your own sentence, read by rules. Nothing is guessed. Words that were not understood are kept in
 * `unread`, so the page can show them. A model may only help with those words, and its help is marked.
 */
import { fieldOf } from './fields';
import { COUNTRY_PRESETS, type LocationPreferences } from './location';
import { PLACE_NAMES, payIn, titlesIn, yearsIn, type AuthorType } from './posts';
import { annualPay, type Salary } from './salary';
import { mentions } from './scan';
import { canonicalSkill, extractSkills, mentionsSkill, skillCategory } from './skills';

export const RESEARCH_MODES = ['all', 'new', 'day', 'week', 'dates'] as const;
export type ResearchMode = (typeof RESEARCH_MODES)[number];
export const RESEARCH_MODE_LABELS: Record<ResearchMode, string> = { all: 'Everything', new: 'Only new', day: 'Last 24 hours', week: 'Last 7 days', dates: 'Own dates' };
export const PLAN_KINDS = ['job', 'contract', 'freelance', 'internship'] as const;
export type PlanKind = (typeof PLAN_KINDS)[number];

export interface ResearchPlan {
  /** Roles to look for. Empty means: the ones of your profile. */
  titles: string[];
  skills: string[];
  places: string[];
  /** Remote only, on site only, or no wish. */
  work: 'remote' | 'hybrid' | 'onsite' | null;
  /** Outside your home country. */
  abroad: boolean;
  kinds: PlanKind[];
  partTime: boolean;
  /** Only posts by people, or only formal listings. */
  origin: 'post' | 'listing' | null;
  authors: AuthorType[];
  years: { min: number | null; max: number | null } | null;
  pay: Salary | null;
  companies: string[];
  without: string[];
  /** Published in the last hours. */
  hours: number | null;
  onlyNew: boolean;
  minScore: number | null;
  /** "my resume", "my skills": roles and skills come from the profile. */
  profile: boolean;
  /** Words nobody understood. */
  unread: string[];
  /** Which parts a model added. */
  byAi: string[];
}
export const emptyResearch = (): ResearchPlan => ({ titles: [], skills: [], places: [], work: null, abroad: false, kinds: [], partTime: false, origin: null, authors: [], years: null, pay: null, companies: [], without: [], hours: null, onlyNew: false, minScore: null, profile: false, unread: [], byAi: [] });

/** Short names of whole kinds of work, with the title to search for and the skills that show it in a listing. */
const STACKS: Array<[RegExp, string, string[]]> = [
  [/\bmern(?:[- ]stack)?\b/i, 'MERN Stack Developer', ['MongoDB', 'Express.js', 'React.js', 'Node.js']],
  [/\bmean(?:[- ]stack)\b/i, 'MEAN Stack Developer', ['MongoDB', 'Express.js', 'Angular', 'Node.js']],
  [/\bfull[- ]?stack\b/i, 'Full Stack Developer', []],
  [/\bfront[- ]?end\b/i, 'Frontend Developer', []],
  [/\bback[- ]?end\b/i, 'Backend Developer', []],
  [/\bdev[- ]?ops\b/i, 'DevOps Engineer', ['Docker', 'Kubernetes', 'AWS']],
  [/\bdata science\b/i, 'Data Scientist', []],
  [/\b(?:ui ?\/ ?ux|ux ?\/ ?ui)\b/i, 'UI/UX Designer', ['Figma']],
];
const CODE = ['Languages', 'Frontend', 'Backend'];
const JOB_NOUN = '(?:jobs?|roles?|openings?|vacanc(?:y|ies)|positions?|opportunit(?:y|ies)|work|projects?|gigs?|internships?|posts?)';
const NUMBER: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };
/** Words of an instruction that say nothing about the opening. */
const FILLER = new Set(
  ('a an the i me my we us our you your please can could would will shall should want wants wanted need needs like looking look find finding search searching show showing get give list see fetch collect research scan check for of to in on at by with and or & from near around within inside across all any every some more most only just also too very that this these those which who whom what where when there here is are am be been being was were it its as about into over under than then so if but not no do does did have has had having' +
    ' new newest latest recent recently fresh current currently now today open available active good great best suitable relevant matching matched match matches fit fits fitting real right actively urgently immediate immediately hiring hire hires hired recruiting job jobs role roles opening openings vacancy vacancies position positions opportunity opportunities work working works project projects gig gigs post posts posted posting listing listings company companies people person someone skill skills stack experience experienced exp year years yrs profile resume cv me everything anything something kind kinds type types' +
    ' developer engineer sites site internet online web source sources candidate candidates career careers level based related using use requirements requirement salary pay package minimum maximum min max least high low per along other others etc tell possible really actually').split(' '),
);

export interface PlanContext {
  prefs?: LocationPreferences;
  /** Your roles and companies, so your own words are known. */
  titles?: string[];
}

const uniq = (xs: string[]) => { const seen = new Set<string>(); return xs.map((x) => x.trim()).filter((x) => x && !seen.has(x.toLowerCase()) && !!seen.add(x.toLowerCase())); };
const title = (s: string) => s.replace(/(^|[\s/-])\p{Ll}/gu, (m) => m.toUpperCase()).replace(/\b(?:hr|qa|ui|ux|seo|it|ai|ml|bi|ios|php|sql|aws)\b/gi, (m) => (/^ios$/i.test(m) ? 'iOS' : m.toUpperCase()));
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Reads your sentence. The same sentence always gives the same plan. */
export function readInstruction(sentence: string, ctx: PlanContext = {}): ResearchPlan {
  const p = emptyResearch();
  // What is understood is replaced by blanks, so nothing is read twice and the rest can be shown.
  let s = ` ${sentence.normalize('NFKC').replace(/[\r\n]+/g, ' . ').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').slice(0, 1000)} `;
  const take = (re: RegExp, use: (m: RegExpMatchArray) => void | false) => {
    for (const m of [...s.matchAll(new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`))]) if (use(m) !== false) s = s.slice(0, m.index!) + m[0].replace(/[^\n]/g, '\u0001') + s.slice(m.index! + m[0].length);
  };

  // When
  take(/\b(?:since|after) (?:my |the )?(?:last|previous) (?:scan|search|research|run|visit|time)\b|\bonly (?:the )?new(?: ones)?\b|\bnot (?:yet )?seen\b|\bi have not seen\b/i, () => void (p.onlyNew = true));
  take(/\b(?:(?:in|from|within|during|over)\s+)?(?:the\s+)?(?:last|past|previous)\s+(?:(\d{1,3}|an?|one|two|three|four|five|six|seven|eight|nine|ten|twelve)\s+)?(hour|day|week|month)s?\b/i, (m) => {
    const n = m[1] ? (NUMBER[m[1].toLowerCase()] ?? Number(m[1])) : 1;
    p.hours = Math.min(24 * 90, n * { hour: 1, day: 24, week: 168, month: 720 }[m[2]!.toLowerCase() as 'hour']!);
  });
  take(/\b(?:posted |published )?(?:today|since yesterday|in 24 ?h(?:ours)?|24 ?h)\b/i, () => void (p.hours ??= 24));
  take(/\b(?:posted |published )?this week\b/i, () => void (p.hours ??= 168));
  take(/\b(?:posted |published )?this month\b/i, () => void (p.hours ??= 720));

  // The score, before other numbers
  take(/\b(?:(?:match(?:es|ing)?|score|fit)\s*)?(?:above|over|at least|min(?:imum)?|more than|>=?)\s*(\d{2})\s*(?:%|percent)(?:\s*(?:match|score|fit))?|\b(\d{2})\s*(?:%|percent)\s*(?:or (?:more|better|higher)|\+|match)/i, (m) => void (p.minScore = Number(m[1] ?? m[2])));

  // Your own profile
  take(/\b(?:(?:that |which )?(?:match(?:es|ing)?|fit(?:s|ting)?|suit(?:s|ed|ing|able)?|based on|related to|according to|for|with|using|to)\s+)?(?:for |to )?my\s+(?:own\s+)?(?:resume|cv|profile|skills?|skill ?set|experience|background|career|stack|qualifications?)\b/i, () => void (p.profile = true));

  // Money and years
  const pay = payIn(s.replace(/\u0001/g, ' '));
  if (pay && /[₹$€£]|\b(?:lpa|lakhs?|lacs?|inr|usd|eur|gbp|aed|rs|ctc|salary|pay|budget)\b/i.test(sentence)) {
    p.pay = pay.value;
    take(/\b(?:(?:with |and )?(?:a |the )?(?:salary|pay|ctc|budget|package)\s*(?:of|is)?\s*)?(?:(?:above|over|at least|min(?:imum)?|more than|from|between|up ?to|around|of)\s*)?(?:(?:₹|\$|€|£|rs\.?|inr|usd|eur|gbp|aed)\s*\d[\d,.]*\s*(?:k|lpa|lakhs?|lacs?|cr)?|\d[\d,.]*\s*(?:k|lpa|lakhs?|lacs?|cr|inr|usd|eur|gbp|aed)\b)(?:\s*(?:-|to|and)\s*(?:₹|\$|€|£|rs\.?)?\s*\d[\d,.]*\s*(?:k|lpa|lakhs?|lacs?|cr|inr|usd)?)?(?:\s*(?:\/|per|a|an)\s*(?:hour|hr|day|week|month|year|annum))?/i, () => undefined);
  }
  const years = yearsIn(s.replace(/\u0001/g, ' ')) ?? (() => { const m = s.match(/\b(\d{1,2})\s*(?:years?|yrs?)\b/i); return m ? { min: Number(m[1]), max: null, at: m.index!, len: m[0].length } : null; })();
  if (years) {
    p.years = { min: years.min, max: years.max };
    s = s.slice(0, years.at) + '\u0001'.repeat(years.len) + s.slice(years.at + years.len);
    take(/\b(?:for )?freshers?\b/i, () => undefined);
  }

  // What you do not want
  take(/\b(?:without|except|excluding|exclude|no|not|don't (?:want|show))\s+(?:any\s+|the\s+|an?\s+)?((?:[\p{L}\d+#.-]+)(?:(?:\s*,\s*|\s+(?:or|and|nor)\s+)[\p{L}\d+#.-]+){0,4}(?=\s*(?:jobs?|roles?|posts?|ones|openings|companies|agencies|work)?\s*(?:[.,;!?]|$|\u0001|\s))(?:\s+(?:agencies|companies|jobs|roles))?)/iu, (m) => {
    const words = m[1]!.split(/\s*,\s*|\s+(?:or|and|nor)\s+/i).map((w) => w.replace(/\s+(?:jobs?|roles?|posts?|companies)$/i, '').trim()).filter((w) => w && !/^(?:only|just|yet|more|seen|than|matter)$/i.test(w));
    if (!words.length) return false;
    p.without.push(...words.map((w) => w.toLowerCase().replace(/^(intern|senior|junior|manager|agenc(?:y|ie))s?(?:hips?)?$/, (x) => (x.startsWith('agenc') ? 'agency' : x.startsWith('intern') ? 'intern' : x.replace(/s$/, '')))));
  });

  // Where and how
  take(/\b(?:fully[- ]|100% )?remote(?:ly)?(?:[- ]only)?\b|\bwork(?:ing)? from (?:home|anywhere)\b|\bwfh\b|\bhome[- ]?office\b/i, () => void (p.work = 'remote'));
  take(/\bhybrid\b/i, () => void (p.work ??= 'hybrid'));
  take(/\b(?:on-?site|on site|in[- ]office|office[- ]based|wfo|work from office)\b/i, () => void (p.work ??= 'onsite'));
  const home = ctx.prefs?.homeCountry;
  take(new RegExp(`\\b(?:international(?:ly)?|world ?wide|abroad|overseas|global(?:ly)?|foreign|outside (?:of )?(?:my country|home${home ? `|${esc(home.name)}` : ''}))\\b`, 'i'), () => void (p.abroad = true));

  // Kind of work
  take(/\b(?:freelanc(?:e|ers?|ing)|gigs?)\b/i, () => void p.kinds.push('freelance'));
  take(/\b(?:contract(?:ual|ors?)?|c2h|temporary)\b/i, () => void p.kinds.push('contract'));
  take(/\b(?:intern(?:ships?|s)?|trainees?)\b/i, () => void p.kinds.push('internship'));
  take(/\b(?:full[- ]?time|permanent)\b/i, () => void p.kinds.push('job'));
  take(/\bpart[- ]?time\b/i, () => void (p.partTime = true));

  // Who wrote it
  const by = (re: RegExp, a: AuthorType) => take(re, () => { p.origin = 'post'; p.authors.push(a); });
  by(/\b(?:hr(?: (?:managers?|people|teams?|professionals?|persons?))?|human resources|talent (?:acquisition|partners?))\b(?!\s+(?:jobs?|roles?|openings?|manager|executive|generalist))/i, 'hr');
  by(/\brecruiters?\b(?!\s+(?:jobs?|roles?|openings?))/i, 'recruiter');
  by(/\b(?:start-?up )?(?:co-?)?founders?\b|\bceos?\b|\bctos?\b(?!\s+(?:jobs?|roles?))/i, 'founder');
  take(/\bhiring posts?\b|\b(?:linkedin |social )?posts? (?:by|from)\b|\bsocial (?:media )?posts?\b|\breferrals?\b/i, () => void (p.origin = 'post'));
  take(/\b(?:formal|official) (?:jobs?|listings?|openings?|vacancies)\b|\bjob boards?\b/i, () => void (p.origin ??= 'listing'));

  // Places: your own areas first, then every place the reader knows. In small letters only where a place is expected.
  const own = new Map<string, string>();
  for (const a of ctx.prefs?.areas ?? []) for (const t of [a.label, ...a.terms]) own.set(t.toLowerCase(), a.terms[0]?.toLowerCase() === t.toLowerCase() || a.label.toLowerCase() === t.toLowerCase() ? a.label : title(t));
  for (const c of [...(home ? [home] : []), ...COUNTRY_PRESETS]) for (const t of [c.name, ...c.terms]) if (t.length > 3 && !own.has(t.toLowerCase())) own.set(t.toLowerCase(), t.toLowerCase() === c.name.toLowerCase() ? c.name : title(t));
  for (const n of PLACE_NAMES) if (!own.has(n.toLowerCase())) own.set(n.toLowerCase(), n);
  const names = [...own.keys()].filter((n) => n.length > 1).sort((a, b) => b.length - a.length);
  const anyPlace = new RegExp(`(?<![\\p{L}\\p{N}.@/])(${names.map(esc).join('|')})(?![\\p{L}\\p{N}@])`, 'giu');
  let end = -1;
  take(anyPlace, (m) => {
    const word = m[1]!;
    const before = s.slice(0, m.index!);
    const asPlace = /\b(?:in|near|around|from|at|across|within|outside|for|of)\s+(?:the\s+)?$/i.test(before) || (end >= 0 && /^[\s,&/]*(?:and|or)?[\s,&/]*$/.test(s.slice(end, m.index!)));
    const written = PLACE_NAMES.includes(word) || (/^\p{Lu}/u.test(word) && word.length > 3);
    if (!asPlace && !written && !(ctx.prefs?.areas ?? []).some((a) => a.terms.includes(word.toLowerCase()) && word.length > 3)) return false;
    if (/^us$/.test(word)) return false;
    end = m.index! + word.length;
    p.places.push(own.get(word.toLowerCase())!);
  });

  // Companies: "at Tidewell Labs"
  take(/\b(?:at|with|from)\s+((?:\p{Lu}[\p{L}\d&.-]*)(?:\s+\p{Lu}[\p{L}\d&.-]*){0,3})/gu, (m) => {
    if (canonicalSkill(m[1]!) || extractSkills(m[1]!).length || titlesIn(m[1]!).length) return false;
    p.companies.push(m[1]!.replace(/[.,]+$/, ''));
  });

  // Roles. "A pastry chef job" names one even when nobody ever wrote it down here.
  s = s.replace(/\b(?:new|newest|latest|recent|good|best|top|some|suitable|relevant|matching|open|current|currently|real|fresh|urgent|please|find|show|search|give|get|list|collect|scan|research|want|need|start|run|look|looking|actively|who|are|is|hiring|hire)\b/gi, (w) => '\u0002'.repeat(w.length));
  for (const t of ctx.titles ?? []) if (t.length > 3) take(new RegExp(`(?<![\\p{L}\\p{N}])${esc(t)}s?(?![\\p{L}\\p{N}])`, 'iu'), () => void p.titles.push(t));
  const readable = s.replace(/[\u0001\u0002]+/g, (x) => '.'.repeat(x.length));
  for (const h of [...titlesIn(readable, true)].reverse()) {
    p.titles.unshift(title(h.title.replace(/^(?:for|a|an|the|as)\s+/i, '')));
    p.skills.push(...extractSkills(h.title));
    s = s.slice(0, h.at) + '\u0001'.repeat(h.end - h.at) + s.slice(h.end);
  }
  for (const [re, name] of STACKS) take(new RegExp(`${re.source}(?:\\s+(?:web\\s+)?(?:dev(?:elopment)?|developer|engineer(?:ing)?))?`, 'i'), () => void p.titles.push(name));
  // Skills
  const words = s.replace(/[\u0001\u0002]/g, ' ');
  const asked = extractSkills(words);
  p.skills.push(...asked);
  for (const k of asked) for (const w of words.match(/[\p{L}\d][\p{L}\d.+#/-]*(?: [\p{L}\d][\p{L}\d.+#/-]*){0,3}/gu) ?? []) {
    const parts = w.split(' ');
    for (let n = Math.min(4, parts.length); n > 0; n--) for (let i = 0; i + n <= parts.length; i++) {
      const x = parts.slice(i, i + n).join(' ').replace(/[.,]+$/, '');
      if (canonicalSkill(x) === k || extractSkills(x).includes(k) && n === 1) take(new RegExp(`(?<![\\p{L}\\p{N}])${esc(x)}(?![\\p{L}\\p{N}])`, 'iu'), () => undefined);
    }
  }
  if (!p.titles.length) for (const k of asked) if (CODE.includes(skillCategory(k))) p.titles.push(`${k.replace(/\.js$/, k === 'Node.js' ? '.js' : '')} Developer`);
  if (!p.titles.length) p.titles.push(...asked.slice(0, 3));
  // "Pastry chef jobs", "yoga openings": what stands before the word "jobs" is what is looked for.
  take(new RegExp(`((?:[\\p{L}\\d+#/&.-]+ ){1,4})(?=${JOB_NOUN}\\b)`, 'giu'), (m) => {
    const w = m[1]!.trim().split(' ').filter((x) => !FILLER.has(x.toLowerCase()) && !/[\u0001\u0002]/.test(x));
    if (!w.length) return false;
    p.titles.push(title(w.join(' ')));
  });
  // "Social worker in Kerala": without a known role, what stands before the place is what is looked for.
  if (!p.titles.length && p.places.length) take(/((?:[\p{L}\d+#/&.-]+ ){1,4})(?=(?:in|near|around|at) \u0001)/iu, (m) => {
    const w = m[1]!.trim().split(' ').filter((x) => !FILLER.has(x.toLowerCase()));
    if (!w.length || p.titles.length) return false;
    p.titles.push(title(w.join(' ')));
  });
  const field = s.replace(/[\u0001\u0002]+/g, ' . ').match(/[\p{L}][\p{L} ]{2,40}/gu)?.map((x) => x.trim().split(' ').filter((w) => !FILLER.has(w.toLowerCase())).join(' ')).find((x) => x && !p.titles.length && fieldOf(x));
  if (field) { p.titles.push(title(field)); take(new RegExp(esc(field), 'i'), () => undefined); }

  p.unread = uniq((s.replace(/[\u0001\u0002]+/g, ' ').match(/[\p{L}\d][\p{L}\d+#'.%-]*/gu) ?? []).map((w) => w.replace(/['.-]+$/, '')).filter((w) => w.length > 1 && !FILLER.has(w.toLowerCase()) && !/^\d+$/.test(w)));
  p.titles = uniq(p.titles).slice(0, 8);
  p.skills = uniq(p.skills).slice(0, 15);
  p.places = uniq(p.places).slice(0, 8);
  p.kinds = [...new Set(p.kinds)];
  p.authors = [...new Set(p.authors)];
  p.companies = uniq(p.companies).slice(0, 8);
  p.without = uniq(p.without).slice(0, 15);
  return p;
}

/** The skills that show a wanted role in a listing: the ones you named and those of a known stack. */
const shows = (p: ResearchPlan): string[] => uniq([...p.skills, ...STACKS.filter(([, name]) => p.titles.some((t) => t.toLowerCase() === name.toLowerCase())).flatMap(([, , k]) => k)]);

const WORK_LABEL = { remote: 'Remote', hybrid: 'Hybrid', onsite: 'On site' };
const KIND_LABEL: Record<PlanKind, string> = { job: 'Job', contract: 'Contract', freelance: 'Freelance', internship: 'Internship' };
/** 6 -> "6 hours", 168 -> "7 days" */
export const hoursText = (h: number) => (h <= 48 ? `${h} hour${h === 1 ? '' : 's'}` : `${Math.round(h / 24)} days`);
/** The plan in words, for the page and the report. */
export function planLines(p: ResearchPlan): Array<{ key: keyof ResearchPlan; label: string; value: string }> {
  const out: Array<{ key: keyof ResearchPlan; label: string; value: string }> = [];
  const add = (key: keyof ResearchPlan, label: string, value: string | null | false | undefined) => { if (value) out.push({ key, label, value }); };
  add('titles', 'Roles', p.titles.join(', '));
  add('skills', 'Skills', p.skills.join(', '));
  add('places', 'Places', p.places.join(', '));
  add('work', 'Way of working', p.work && WORK_LABEL[p.work]);
  add('abroad', 'Country', p.abroad && 'Outside your country');
  add('kinds', 'Kind', [...p.kinds.map((k) => KIND_LABEL[k]), ...(p.partTime ? ['Part time'] : [])].join(', '));
  add('origin', 'Where from', p.origin === 'post' ? `Posts by people${p.authors.length ? `: ${p.authors.map((a) => ({ hr: 'HR', recruiter: 'recruiters', founder: 'founders' })[a as 'hr'] ?? a).join(', ')}` : ''}` : p.origin === 'listing' && 'Formal listings');
  add('years', 'Experience', p.years && (p.years.max != null ? `${p.years.min ?? 0} to ${p.years.max} years` : p.years.min === 0 ? 'Beginners' : `${p.years.min} years`));
  add('pay', 'Pay', p.pay && `From ${p.pay.currency ?? ''} ${(p.pay.min ?? p.pay.max ?? 0).toLocaleString('en-US')}${p.pay.period ? ` a ${p.pay.period}` : ''}`.replace(/\s+/g, ' '));
  add('companies', 'Companies', p.companies.join(', '));
  add('without', 'Not wanted', p.without.join(', '));
  add('hours', 'Published', p.hours != null && `In the last ${hoursText(p.hours)}`);
  add('onlyNew', 'Only new', p.onlyNew && 'Not seen by this research before');
  add('minScore', 'Lowest match', p.minScore != null && `${p.minScore}%`);
  return out;
}

export interface ResearchFitJob {
  title: string;
  company?: string | null;
  location?: string | null;
  city?: string | null;
  description?: string | null;
  workMode?: string | null;
  locationTier?: number | null;
  indiaEligible?: boolean | null;
  kind?: string | null;
  employmentType?: string | null;
  origin?: string | null;
  authorType?: string | null;
  requirements?: { minYears?: number | null; maxYears?: number | null; requiredSkills?: string[]; preferredSkills?: string[]; titleSkills?: string[] } | null;
  salary?: Salary | null;
  postedAt?: Date | string | null;
}
export interface PlanFit {
  group: 'fits' | 'check' | 'other';
  /** How many of your wishes the listing meets, of those you named: 0 to 100. */
  fit: number;
  /** What does not fit, or is not said. Plain sentences. */
  why: string[];
}

const GENERIC = new Set('developer engineer manager specialist executive assistant officer associate consultant analyst senior junior lead principal staff head intern trainee expert professional worker member team remote the and of for with in stack jr sr ii iii i'.split(' '));
const words = (s: string) => s.toLowerCase().replace(/\.js\b/g, '').split(/[^\p{L}\p{N}+#]+/u).filter((w) => w.length > 1 || /[+#]/.test(w)).map((w) => (w.length > 4 ? w.replace(/s$/, '') : w));

/** Is this the wanted role? Its own words count, not only general ones such as "manager". */
export function roleFits(have: string, wanted: string[], text = '', skills: string[] = []): 'yes' | 'near' | 'no' {
  if (!wanted.length) return 'yes';
  const h = new Set(words(have.replace(/\b(full|front|back)[- ](stack|end)\b/gi, '$1$2')));
  for (const w of wanted) {
    const all = words(w.replace(/\b(full|front|back)[- ](stack|end)\b/gi, '$1$2'));
    const special = all.filter((x) => !GENERIC.has(x));
    if (special.length ? special.every((x) => h.has(x)) : all.every((x) => h.has(x))) return 'yes';
  }
  const field = fieldOf(have);
  if (!field || !wanted.some((w) => fieldOf(w)?.key === field.key)) return 'no';
  return skills.length && skills.some((k) => mentionsSkill(`${have}\n${text}`, k)) ? 'yes' : 'near';
}

/** Does a listing meet what the sentence asks? Rules only. What a listing does not say is said, never guessed. */
export function planFit(j: ResearchFitJob, p: ResearchPlan, ctx: { prefs?: LocationPreferences; now?: Date; from?: Date | null; to?: Date | null } = {}): PlanFit {
  const no: string[] = [];
  const open: string[] = [];
  const said: string[] = [];
  let yes = 0;
  const text = `${j.title}\n${j.description ?? ''}`;
  const check = (r: boolean | null, bad: string, unknown: string, weak = false) => { if (r) yes++; else if (r === false) no.push(bad); else (weak ? said : open).push(unknown); };

  if (p.titles.length) {
    const r = roleFits(j.title, p.titles, j.description ?? '', shows(p));
    check(r === 'yes' ? true : r === 'near' ? null : false, `Another role: ${j.title}`, 'A role of the same field, but not the one you named');
  }
  if (p.skills.length) {
    const has = p.skills.filter((k) => mentionsSkill(text, k) || mentions(text, k));
    const long = (j.description ?? '').length > 400;
    check(has.length ? true : long ? false : null, `None of these is named: ${p.skills.join(', ')}`, `The text is short and does not name ${p.skills.join(', ')}`);
    if (has.length && has.length < p.skills.length) said.push(`Not named: ${p.skills.filter((k) => !has.includes(k)).join(', ')}`);
  }
  if (p.work) {
    const w = j.workMode && j.workMode !== 'unknown' ? j.workMode : null;
    check(w ? w === p.work : null, `It is ${w === 'onsite' ? 'on site' : w}`, 'It does not say whether it is remote');
  }
  const remote = j.workMode === 'remote';
  if (p.places.length) {
    const loc = `${j.location ?? ''} ${j.city ?? ''}`.trim();
    const home = ctx.prefs?.homeCountry;
    const hit = p.places.some((name) => {
      const area = ctx.prefs?.areas.find((a) => a.label.toLowerCase() === name.toLowerCase());
      const country = [...(home ? [home] : []), ...COUNTRY_PRESETS].find((c) => c.name.toLowerCase() === name.toLowerCase());
      if ([name, ...(area?.terms ?? []), ...(country?.terms ?? [])].some((t) => mentions(loc, t))) return true;
      return !!home && country?.code === home.code && !!j.indiaEligible;
    });
    check(hit ? true : !loc || (remote && p.work === 'remote' && /world|anywhere|global/i.test(loc)) ? null : false, `${remote ? 'Remote' : 'In'}${remote && !loc.replace(/remote/gi, '').trim() ? '' : ` ${loc}`}, not in ${p.places.join(' or ')}`.slice(0, 160), 'It does not name a place');
  }
  // No place named, and the listing is open to other countries only.
  else if (!p.abroad && remote && !j.indiaEligible && [6, 7].includes(j.locationTier ?? -1)) {
    const loc = (j.location ?? '').replace(/\bHQ\b.*$/i, '').replace(/[^\p{L}]+/gu, ' ').replace(/\bremote\b/gi, '').trim();
    open.push(loc ? `Remote, but it names ${(j.location ?? '').replace(/^remote[\s,:–-]*/i, '').slice(0, 80)}. Ask whether your country is possible` : 'Remote, but it does not say from which countries');
  }
  if (p.abroad) check(j.locationTier === 6 || j.locationTier === 8 || (j.locationTier === 7 && remote) ? true : j.locationTier === 0 || j.locationTier == null || j.locationTier === 7 ? null : false, 'It is in your own country', 'It does not name a country');
  if (p.kinds.length || p.partTime) {
    const own: PlanKind = j.employmentType === 'internship' ? 'internship' : j.kind === 'freelance' || j.kind === 'contract' ? j.kind : 'job';
    const kind = !p.kinds.length || p.kinds.includes(own) || (own === 'contract' && p.kinds.includes('freelance'));
    check(kind && (!p.partTime || j.employmentType === 'part_time'), `It is ${own === 'job' ? 'a job' : own}${p.partTime ? ', not part time' : ''}`, '');
  }
  if (p.origin) check((j.origin ?? 'listing') === p.origin, p.origin === 'post' ? 'It is a listing, not a post by a person' : 'It is a post by a person', '');
  if (p.authors.length && j.origin === 'post') check(p.authors.includes(j.authorType as AuthorType) ? true : !j.authorType || j.authorType === 'unknown' ? null : false, 'Somebody else wrote it', 'It does not say who the writer is', true);
  if (p.years) {
    const [lo, hi] = [j.requirements?.minYears ?? null, j.requirements?.maxYears ?? null];
    const [a, b] = [p.years.min ?? 0, p.years.max ?? p.years.min ?? 99];
    check(lo == null && hi == null ? null : (lo ?? 0) <= b && (hi ?? 99) >= a, `It asks for ${lo ?? 0}${hi != null ? ` to ${hi}` : '+'} years`, 'It does not say how many years', true);
  }
  if (p.pay) {
    const [want, has] = [annualPay(p.pay), annualPay(j.salary)];
    const same = p.pay.currency === j.salary?.currency;
    const low = want?.min ?? want?.max;
    check(low == null || !same || (has?.max ?? has?.min) == null ? null : (has!.max ?? has!.min)! >= low, 'It pays less', j.salary ? 'Its pay cannot be compared' : 'It names no pay', true);
  }
  if (p.companies.length) check(!j.company ? null : p.companies.some((c) => mentions(j.company!, c)), `Another company: ${j.company}`, 'It names no company');
  for (const w of p.without) if (mentions(j.title, w) || (w === 'intern' ? j.employmentType === 'internship' : w === 'agency' ? /\bagency\b/i.test(j.authorType ?? '') : w.length > 3 && !/^(?:senior|junior|manager|lead)$/.test(w) && mentions(text, w))) no.push(`You do not want: ${w}`);
  const from = ctx.from ?? (p.hours ? new Date((ctx.now ?? new Date()).getTime() - p.hours * 3_600_000) : null);
  if (from || ctx.to) {
    const at = j.postedAt ? new Date(j.postedAt) : null;
    check(at ? (!from || at >= from) && (!ctx.to || at <= ctx.to) : null, 'Published at another time', 'It gives no date');
  }
  const asked = yes + no.length + open.length + said.filter((x) => !x.startsWith('Not named')).length;
  return { group: no.length ? 'other' : open.length ? 'check' : 'fits', fit: asked ? Math.round((yes / asked) * 100) : 100, why: [...no, ...open, ...said].slice(0, 6) };
}

/** The part of the freshness that is shown beside a result. It never goes into the match score. */
export function freshness(postedAt: Date | string | null | undefined, now = new Date()): { label: string; hours: number | null } {
  if (!postedAt) return { label: 'No date given', hours: null };
  const h = Math.max(0, (now.getTime() - new Date(postedAt).getTime()) / 3_600_000);
  return { label: h < 24 ? 'Today' : h < 72 ? 'Last 3 days' : h < 168 ? 'This week' : h < 720 ? 'This month' : 'Older than a month', hours: Math.round(h) };
}

/** The order on the page: what fits first, then the match, then the newest. The same input gives the same order. */
export function orderResults<T extends { group: 'fits' | 'check' | 'other'; score: number | null; postedAt?: Date | string | null; jobId: string }>(xs: T[]): T[] {
  const g = { fits: 0, check: 1, other: 2 };
  return [...xs].sort((a, b) => g[a.group] - g[b.group] || (b.score ?? -1) - (a.score ?? -1) || +new Date(b.postedAt ?? 0) - +new Date(a.postedAt ?? 0) || a.jobId.localeCompare(b.jobId));
}
