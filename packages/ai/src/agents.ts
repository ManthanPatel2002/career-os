/**
 * The specialist agents, how a question reaches them, and the checks on what a model answers.
 *
 * Routing is by rules first. A model is asked only when the rules find nothing or too much, and its choice is limited to
 * this list. Agents read and draft; an `external` tool has no way to run here and always goes through Approvals.
 */
import { figuresIn } from '@careeros/shared';
import { z } from 'zod';
import { UNTRUSTED_DATA_RULES, wrapUntrusted } from './safety';
import type { LlmMessage } from './types';

/** read: looks things up. prepare: writes a draft or a record in CareerOS. external: changes something outside CareerOS. */
export type ToolLevel = 'read' | 'prepare' | 'external';

export interface AgentDef {
  key: string;
  name: string;
  role: string;
  usesLlm: 'no' | 'optional' | 'wording only';
  page: { label: string; href: string };
  /** Words that point at this agent. Each distinct word found counts once. */
  words?: RegExp;
}

export const AGENTS = [
  { key: 'orchestrator', name: 'Career Researcher', role: 'Reads your question, picks the specialists it needs, and answers with sources.', usesLlm: 'optional', page: { label: 'Open Dashboard', href: '/dashboard' } },
  { key: 'planner', name: 'Research Planner', role: 'Turns your sentence into a search plan and says which words it did not understand.', usesLlm: 'optional', page: { label: 'Open AI Job Researcher', href: '/researcher' }, words: /\b(search plans?|saved research(?:es)?|research plans?|plan (?:a|my) (?:search|research))\b/gi },
  { key: 'profile', name: 'Career Profile', role: 'Keeps your professional record and what is still unconfirmed.', usesLlm: 'no', page: { label: 'Open Career Profile', href: '/profile' }, words: /\b(profile|verif(?:y|ied)|unverified|unconfirmed|education|certificat(?:e|es|ion|ions)|headline|summary)\b/gi },
  { key: 'resume', name: 'Resume', role: 'Reads uploaded resumes, helps with the wording and builds versions from confirmed facts only.', usesLlm: 'optional', page: { label: 'Open Resume Studio', href: '/resume-studio' }, words: /\b(resumes?|cv|cvs|bullets?)\b/gi },
  { key: 'resume_check', name: 'Resume Check', role: 'Makes the files of a resume, reads them back and names what to repair. It works apart from the agent that writes.', usesLlm: 'wording only', page: { label: 'Open the check', href: '/resume-studio?tab=check' }, words: /\b(ats|applicant tracking|resume check|(?:check|scan|test|read) (?:my |the |this )?(?:resume|cv)|(?:resume|cv) (?:score|check|errors?)|machine[- ]readable|spelling|typos?)\b/gi },
  { key: 'evidence', name: 'Career Evidence', role: 'Sorts achievements and shows which skills your work backs up.', usesLlm: 'optional', page: { label: 'Open Evidence Vault', href: '/evidence' }, words: /\b(achievements?|accomplish(?:ed|ments?)|evidence|proof|star (?:story|stories|format)|back(?:ed)? up|metrics?|impact)\b/gi },
  { key: 'discovery', name: 'Job Discovery', role: 'Searches the job sources you enabled and removes duplicates.', usesLlm: 'no', page: { label: 'Open Job Research', href: '/jobs' }, words: /\b(openings?|vacanc(?:y|ies)|new jobs|job sources?|scan(?:s|ned)?|listings|find (?:me )?(?:\w+ )?(?:jobs|roles|work)|remote jobs|jobs? (?:in|near|from))\b/gi },
  { key: 'web_research', name: 'Web Research', role: 'Asks a real search service with your own key and reads the original pages that allow it.', usesLlm: 'no', page: { label: 'Open Job Sources', href: '/job-sources' }, words: /\b(web search(?:es)?|brave(?: search)?|search(?:ed)? the (?:web|internet))\b/gi },
  { key: 'hiring_posts', name: 'Hiring Posts', role: 'Decides what a post is and reads its details, each with the words it comes from. Unclear posts wait for you.', usesLlm: 'optional', page: { label: 'Open Hiring Feed', href: '/hiring-feed' }, words: /\b(hiring (?:posts?|feed)|(?:linkedin|social|mastodon|bluesky) (?:posts?|feed)|posts? (?:to check|waiting|i (?:added|saved|pasted))|job alerts?)\b/gi },
  { key: 'risk_check', name: 'Risk Check', role: 'Names what in an opening is worth checking before you answer, with quotes. It never says that somebody is a fraud.', usesLlm: 'no', page: { label: 'Open Job Research', href: '/jobs?risk=ask' }, words: /\b(scams?|suspicious|fake|frauds?|risk(?:y|s| level)?|red flags?|too good to be true|deposit|registration fee|safe to (?:apply|answer))\b/gi },
  { key: 'lifecycle', name: 'Opportunity Lifecycle', role: 'Joins openings that are the same, notices reposts and updates, and closes what is over. A join can be undone.', usesLlm: 'optional', page: { label: 'Open Job Research', href: '/jobs' }, words: /\b(duplicates?|among my (?:openings|jobs)|repost(?:s|ed)?|same (?:job|opening|role)|still open|(?:already |now )?(?:closed|expired) (?:jobs?|openings?|posts?)|joined openings?)\b/gi },
  { key: 'job_intelligence', name: 'Job Intelligence', role: 'Checks what a listing says, what it leaves out, and what to ask.', usesLlm: 'optional', page: { label: 'Open Job Research', href: '/jobs' }, words: /\b(legit(?:imate)?|listing quality|job (?:descriptions?|posts?)|salary|pay range)\b/gi },
  { key: 'matching', name: 'Job Matching', role: 'Scores jobs against your confirmed record and explains the score.', usesLlm: 'wording only', page: { label: 'Open AI Job Matches', href: '/matches' }, words: /\b(match(?:es|ed|ing)?|scores?|fit|fits|suit(?:s|able)|best jobs?|qualif(?:y|ied)|right for me|what are my best)\b/gi },
  { key: 'company', name: 'Company Research', role: 'Gathers public facts about target companies, each with its source, for you to accept.', usesLlm: 'wording only', page: { label: 'Open Target Companies', href: '/companies' }, words: /\b(compan(?:y|ies)|employers?|tech stack|target list|who should i work for)\b/gi },
  { key: 'portfolio', name: 'Portfolio and GitHub', role: 'Checks how your projects are presented, prepares portfolio entries for a pull request you approve, and drafts texts about you such as LinkedIn or a biography.', usesLlm: 'optional', page: { label: 'Open Portfolio', href: '/portfolio' }, words: /\b(portfolio|linkedin (?:profile|headline|about|summary|bio)|(?:my|a|short) bio|biograph(?:y|ies)|readme|github|repos?|repositor(?:y|ies)|case stud(?:y|ies)|side projects?|open source)\b/gi },
  { key: 'application', name: 'Application', role: 'Prepares letters and answers and tracks applications. Never submits.', usesLlm: 'optional', page: { label: 'Open Applications', href: '/applications' }, words: /\b(appl(?:y|ied|ications?|ying)|cover letters?|tracker|submitted|heard back|rejections?|rejected)\b/gi },
  { key: 'contacts', name: 'Contacts', role: 'Keeps your professional relationships and who is due a follow-up.', usesLlm: 'no', page: { label: 'Open Contacts', href: '/contacts' }, words: /\b(contacts?|recruiters?|network(?:ing)?|mentors?|referrals?|hiring managers?|follow(?:ing)?[- ]?ups?|people i know)\b/gi },
  { key: 'outreach', name: 'Outreach', role: 'Drafts messages from confirmed facts. You send them.', usesLlm: 'optional', page: { label: 'Open Message Generator', href: '/messages' }, words: /\b(outreach|messages?|introduc(?:e|tion)|connection request|cold (?:email|message)|reach out|thank[- ]you note|write to)\b/gi },
  { key: 'communication', name: 'Email', role: 'Shows your connected mailbox and what was sent. Sending needs your approval each time.', usesLlm: 'no', page: { label: 'Open Email Center', href: '/email' }, words: /\b(e-?mails?|gmail|inbox|mailbox)\b/gi },
  { key: 'interview', name: 'Interview Coach', role: 'Prepares questions and reviews your practice answers.', usesLlm: 'optional', page: { label: 'Open Interview Prep', href: '/interviews' }, words: /\b(interviews?|mock|practi[cs]e|system design|hr round|behaviou?ral|whiteboard|questions? (?:will|might|would) they ask)\b/gi },
  { key: 'growth', name: 'Career Growth', role: 'Compares your skills with your target roles, and follows your goals, learning and certificates.', usesLlm: 'optional', page: { label: 'Open Goals', href: '/goals' }, words: /\b(goals?|objectives?|development plan|career plan|certificates? (?:expire|run)|learn(?:ing)?|skill gaps?|skills?|missing skills?|courses?|upskill|grow(?:th)?|improve|become an?|switch(?:ing)? (?:to|into))\b/gi },
  { key: 'journal', name: 'Work Journal', role: 'Keeps your private work journal and meeting notes, and drafts reviews from them.', usesLlm: 'optional', page: { label: 'Open Work Journal', href: '/journal' }, words: /\b(journal|work log|meetings?(?: notes?)?|action items?|self[- ]?(?:assessment|review|evaluation)|(?:performance|annual|quarterly|year[- ]end) reviews?|apprais(?:al|e)|promotion (?:packet|case)|promot(?:ed|ion)|(?:did i|i) (?:do|did|done|work(?:ed)?) (?:on )?(?:at work|this week|last week|this month|last month))\b/gi },
  { key: 'freelance', name: 'Freelance Business', role: 'Tracks freelance leads, client projects and invoices, and drafts proposals and scopes. You send them.', usesLlm: 'optional', page: { label: 'Open Freelance Pipeline', href: '/freelance' }, words: /\b(freelanc(?:e|ing|er)|invoices?|scopes? of work|client projects?|billable|unpaid|gigs?|proposals?|clients?|upwork|fiverr|side income)\b/gi },
  { key: 'report', name: 'Research Report', role: 'Sums up a research: what was found, what was not covered and what to do next.', usesLlm: 'wording only', page: { label: 'Open the history', href: '/researcher?tab=history' }, words: /\b(research reports?|(?:last|latest|my) research(?:es)?|results of (?:the|my) research)\b/gi },
  { key: 'analytics', name: 'Career Analytics', role: 'Counts applications, answers and interviews from your own records.', usesLlm: 'no', page: { label: 'Open Analytics', href: '/analytics' }, words: /\b(analytics|stat(?:s|istics)|response rate|reports?|how many|progress|last (?:\d+ days|week|month)|this (?:week|month)|summari[sz]e my)\b/gi },
  { key: 'mcp', name: 'MCP Integrations', role: 'Shows the MCP servers you connected and the tools you allowed.', usesLlm: 'no', page: { label: 'Open MCP Manager', href: '/mcp' }, words: /\b(mcp|integrations?|connected (?:servers?|tools?)|claude desktop)\b/gi },
  { key: 'automation', name: 'Automation', role: 'Runs scheduled scans, expiry checks and reminders.', usesLlm: 'no', page: { label: 'Open Automation', href: '/automation' }, words: /\b(automat(?:ion|ions|ed|ic)|schedule[sd]?|cron|reminders?|last run|nightly)\b/gi },
] as const satisfies readonly AgentDef[];

export type AgentKey = (typeof AGENTS)[number]['key'];
export const AGENT_KEYS = AGENTS.map((a) => a.key) as [AgentKey, ...AgentKey[]];
export const agentDef = (key: string): AgentDef | undefined => AGENTS.find((a) => a.key === key);

const MAX_AGENTS = 3;

export interface Route {
  agents: AgentKey[];
  /** False when the words found nothing, or pointed at more agents than one question should need. */
  sure: boolean;
}

const PERIOD = /^(?:last (?:\d+ days|week|month)|this (?:week|month))$/;

/** Pick agents by the words in the question: the one with the most distinct words first. */
export function routeByRules(message: string): Route {
  const text = message.slice(0, 4000);
  const found = AGENTS.map((a, i) => ({ key: a.key, i, n: 'words' in a ? new Set((text.match(a.words) ?? []).map((w) => w.toLowerCase())) : new Set<string>() }))
    .map(({ n, ...h }) => ({ ...h, n: n.size, periodOnly: h.key === 'analytics' && [...n].every((w) => PERIOD.test(w)) }))
    .filter((h) => h.n);
  // "last month" says when, not what: it calls for statistics only if nobody else was asked for.
  const hits = (found.length > 1 ? found.filter((h) => !h.periodOnly) : found).sort((a, b) => b.n - a.n || a.i - b.i);
  if (!hits.length) return { agents: ['orchestrator'], sure: false };
  return { agents: hits.slice(0, MAX_AGENTS).map((h) => h.key), sure: hits.length <= MAX_AGENTS };
}

export const routingSchema = z.object({ agents: z.array(z.enum(AGENT_KEYS)).min(1).max(MAX_AGENTS) });

export function routingPrompt(message: string): LlmMessage[] {
  return [
    { role: 'system', content: `You choose which specialists should look up data for a question in a private career app. You do not answer the question.\n${UNTRUSTED_DATA_RULES}\nPick the fewest that are needed, at most ${MAX_AGENTS}, most important first. Use orchestrator alone when none fits. Output JSON only.` },
    { role: 'user', content: `Specialists:\n${AGENTS.map((a) => `- ${a.key}: ${a.role}`).join('\n')}\n\nReturn {"agents": ["key"]} for this question.\n\n${wrapUntrusted('question', message, 2000)}` },
  ];
}

// ---------- Context ----------

/** Keep whole parts, first ones first, until the budget is used. A part is never cut in half. */
export function fitContext<T>(parts: Array<{ key: string; value: T }>, maxChars: number): { parts: Record<string, T>; dropped: string[] } {
  const out: Record<string, T> = {};
  const dropped: string[] = [];
  let used = 0;
  for (const p of parts) {
    const size = JSON.stringify(p.value ?? null).length + p.key.length + 4;
    if (used + size > maxChars) dropped.push(p.key);
    else {
      out[p.key] = p.value;
      used += size;
    }
  }
  return { parts: out, dropped };
}

// ---------- Checks on an answer ----------

export interface AnswerCheck {
  text: string;
  /** Sources the answer points at, in the order first used. */
  cited: string[];
  warnings: string[];
}

/** Figures that read as facts: percentages, money, and counts of something. */
const CLAIMED = /(?:[₹$€£]\s?\d[\d,.]*\s?(?:k|m|lakhs?|lpa|crore)?|\b\d[\d,.]*\s?(?:%|percent|lpa|lakhs?|years?|months?|users?|clients?|customers?|employees|applications|interviews|offers|jobs|x\b))/gi;

/**
 * Remove references to sources that were never given, and name figures that appear in none of the data the model was
 * given. It cannot prove an answer true; it catches the two mistakes that can be checked.
 */
export function checkAnswer(answer: string, refs: string[], evidence: string): AnswerCheck {
  const known = new Set(refs);
  const cited: string[] = [];
  const invented = new Set<string>();
  const text = answer
    .replace(/\[((?:S\d+)(?:\s*,\s*S\d+)*)\]/g, (_m, group: string) => {
      const ids = group.split(/\s*,\s*/);
      for (const id of ids) {
        if (!known.has(id)) invented.add(id);
        else if (!cited.includes(id)) cited.push(id);
      }
      return ids.filter((id) => known.has(id)).map((id) => `[${id}]`).join('');
    })
    .replace(/[ \t]+([.,;:])/g, '$1');
  const given = new Set(figuresIn(evidence));
  const unsupported = [...new Set((text.match(CLAIMED) ?? []).map((m) => m.trim()))].filter((m) => !figuresIn(m).every((d) => given.has(d)));
  const warnings: string[] = [];
  if (invented.size) warnings.push(`The answer pointed at sources that do not exist (${[...invented].join(', ')}). Those references were removed.`);
  if (unsupported.length) warnings.push(`Not found in your data, so check before using: ${unsupported.slice(0, 6).join(', ')}.`);
  return { text, cited, warnings };
}

// ---------- Company brief ----------

export interface BriefSource {
  n: number;
  topic: string;
  text: string;
}
export const companyBriefSchema = z.object({ points: z.array(z.object({ text: z.string().min(3).max(400), refs: z.array(z.number().int()).min(1).max(6) })).min(1).max(8) });

export function companyBriefPrompt(company: string, sources: BriefSource[]): LlmMessage[] {
  return [
    { role: 'system', content: `You summarise research notes about a company for a job seeker.\n${UNTRUSTED_DATA_RULES}\nUse only the numbered notes. Every point names the notes it comes from in refs. Do not add anything you know about the company from elsewhere. Do not judge whether it is a good employer. Output JSON only.` },
    { role: 'user', content: `Company: ${company}\nReturn {"points":[{"text":"one short sentence","refs":[1]}]} with 3 to 6 points.\n\n${wrapUntrusted('notes', sources.map((s) => `[${s.n}] (${s.topic}) ${s.text}`).join('\n'), 12000)}` },
  ];
}

/** Keep the points whose notes exist and contain every figure the point states. */
export function checkBrief(points: Array<{ text: string; refs: number[] }>, sources: BriefSource[]): { points: Array<{ text: string; refs: number[] }>; dropped: number } {
  const by = new Map(sources.map((s) => [s.n, s.text]));
  const kept = points
    .map((p) => ({ text: p.text.trim(), refs: [...new Set(p.refs)].filter((r) => by.has(r)) }))
    .filter((p) => {
      if (!p.refs.length) return false;
      const given = new Set(p.refs.flatMap((r) => figuresIn(by.get(r)!, { days: true })));
      return figuresIn(p.text, { days: true }).every((d) => given.has(d));
    });
  return { points: kept, dropped: points.length - kept.length };
}
