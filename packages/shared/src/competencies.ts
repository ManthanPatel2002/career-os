/**
 * Working skills beyond tools: leading people, planning, clients and so on. They are read from wording, in English, both in
 * job posts and in your confirmed work. A match shows that the words are there, not how good anyone is at it.
 */
export interface Competency {
  key: string;
  label: string;
  /** Wording in a job post that asks for it. */
  asks: RegExp;
  /** Wording in a record of work that shows it. */
  shows: RegExp;
  /** One piece of work that would show it. */
  idea: string;
}

export const COMPETENCIES: Competency[] = [
  { key: 'leadership', label: 'Leading people', asks: /\b(lead(?:ing)? (?:a |an |the |our |your )?(?:\w+ )?(?:team|squad|group|engineers|developers|nurses|staff|people)|mentor(?:ing|ship)?|coach(?:ing)?|people management|line manage\w*|direct reports|team lead(?:er)?(?:ship)?|manage (?:a |the )?team|supervis\w+)\b/i, shows: /\b(led (?:a |an |the )?(?:\w+ )?(?:team|squad|group|engineers|developers|nurses|staff|people)|mentored|coached|supervised|line[- ]managed|managed (?:a |the )?(?:\w+ )?team|onboarded|trained (?:\w+ ){0,3}(?:colleagues|staff|team|developers|people|nurses))\b/i, idea: 'Mentor one colleague, or lead one small piece of work from start to end' },
  { key: 'design', label: 'Designing solutions', asks: /\b(architect(?:ure|ing)?|system design|solution design|technical design|design(?:ing)? (?:scalable|complex|robust|end-to-end)|technical direction|service design)\b/i, shows: /\b(architected|architecture|designed (?:a |an |the )?(?:\w+ ){0,3}(?:system|platform|service|architecture|solution|process|api|database|schema|workflow|model))\b/i, idea: 'Write down one design you made: the options, what you chose and why' },
  { key: 'delivery', label: 'Planning and delivery', asks: /\b(project (?:planning|management|delivery)|deliver(?:ing)? (?:projects|on time|end-to-end)|roadmaps?|prioriti[sz]\w+|deadlines|sprint planning|own(?:ing)? (?:the )?(?:delivery|roadmap|end-to-end)|time management)\b/i, shows: /\b(delivered|launched|released|shipped|planned|scheduled|coordinated|roadmap|on time|end[- ]to[- ]end)\b/i, idea: 'Record one piece of work you planned and finished, with its dates' },
  { key: 'stakeholders', label: 'Working across teams', asks: /\b(stakeholders?|cross[- ]functional|collaborat\w+ (?:with|across)|work(?:ing)? closely with|across (?:teams|departments|functions))\b/i, shows: /\b(stakeholders?|cross[- ]functional|collaborated with|worked (?:closely )?with (?:the |our )?\w+|across (?:teams|departments)|liaised|partnered with)\b/i, idea: 'Record one result you reached together with another team, and your part in it' },
  { key: 'clients', label: 'Working with clients', asks: /\b(clients?[- ]facing|customer[- ]facing|client (?:communication|management|relationships?|meetings)|customer (?:relationships?|needs)|patient care|account management)\b/i, shows: /\b(clients?|customers?|patients?|users)\b[^.]{0,60}\b(met|advised|requirements|demo|feedback|relationship|supported|trained|presented)\b|\b(met|advised|supported|trained|presented to|gathered requirements from)\b[^.]{0,60}\b(clients?|customers?|patients?|users)\b/i, idea: 'Record one problem you solved for a client, and what they said or did after it' },
  { key: 'quality', label: 'Quality and testing', asks: /\b(quality (?:assurance|control|standards?|improvement)|code reviews?|testing|test automation|audits?|best practices|attention to detail)\b/i, shows: /\b(test(?:s|ed|ing)?|code reviews?|quality|audit(?:s|ed)?|reviewed)\b/i, idea: 'Add checks or tests to one piece of work and record what they caught' },
  { key: 'improvement', label: 'Improving how work is done', asks: /\b(process improvement|continuous improvement|improv(?:e|ing) (?:processes|efficiency|performance|workflows)|optimi[sz](?:e|ing|ation)|automat(?:e|ing|ion)|streamlin\w+)\b/i, shows: /\b(improved|reduced|cut|automated|optimi[sz]ed|streamlined|simplified|sped up|faster)\b/i, idea: 'Measure one slow step before and after you change it' },
  { key: 'evidence', label: 'Deciding from data', asks: /\b(data[- ]driven|metrics|kpis?|analytical (?:skills|thinking|mindset)|analy[sz](?:e|ing) data|reporting|insights?)\b/i, shows: /\b(analy[sz]ed|metrics|kpis?|dashboards?|measured|reports?|a\/b test\w*|insights?)\b/i, idea: 'Record one decision you made from numbers, and where the numbers came from' },
  { key: 'communication', label: 'Writing and presenting', asks: /\b((?:written|verbal|excellent|strong|good) (?:and \w+ )?communication|communication skills|present(?:ing|ation)s?|documentation|technical writing|public speaking)\b/i, shows: /\b(presented|wrote|documented|documentation|published|spoke at|talk|trained|report(?:ed)? to)\b/i, idea: 'Write or present one thing others can use, and keep a copy' },
  { key: 'risk', label: 'Security, safety and rules', asks: /\b(compliance|regulat(?:ory|ions?)|hipaa|gdpr|iso ?\d{4,5}|soc ?2|security (?:best practices|standards)|health and safety|patient safety|risk (?:management|assessment)|data protection)\b/i, shows: /\b(compliance|compliant|hipaa|gdpr|iso ?\d{4,5}|soc ?2|security|safety|risk assessment|encrypt\w+|access control)\b/i, idea: 'Record one risk you found and what you changed because of it' },
];

export interface CompetencyRow {
  key: string;
  label: string;
  /** Employers whose post asks for it, of all counted. */
  employers: number;
  of: number;
  pct: number;
  /** Your records with wording that shows it. */
  shown: Array<{ kind: string; id: string; label: string; quote: string }>;
  idea: string;
}

/** The sentence or line around a match, short enough to quote. */
function quoteAt(text: string, re: RegExp): string | null {
  for (const part of text.split(/(?<=[.!?])\s+|\n+/)) if (re.test(part)) return part.trim().length > 180 ? `${part.trim().slice(0, 180).replace(/\s+\S*$/, '')}…` : part.trim();
  return null;
}

/** What the posts ask for beyond skills, next to your own records. One employer counts once. */
export function competencyGaps(posts: Array<{ company: string | null; text: string }>, work: Array<{ kind: string; id: string; label: string; text: string }>): CompetencyRow[] {
  const who = (p: { company: string | null }, i: number) => p.company?.toLowerCase().trim() || `#${i}`;
  const of = new Set(posts.map(who)).size;
  return COMPETENCIES.map((c) => {
    const employers = new Set(posts.flatMap((p, i) => (c.asks.test(p.text) ? [who(p, i)] : []))).size;
    const shown = work.flatMap((w) => {
      const quote = quoteAt(w.text, c.shows);
      return quote ? [{ kind: w.kind, id: w.id, label: w.label, quote }] : [];
    });
    return { key: c.key, label: c.label, employers, of, pct: of ? Math.round((employers / of) * 100) : 0, shown: shown.slice(0, 3), idea: c.idea };
  })
    .filter((r) => r.employers >= 2 && r.employers / of >= 0.1)
    .sort((a, b) => b.employers - a.employers || a.label.localeCompare(b.label));
}
