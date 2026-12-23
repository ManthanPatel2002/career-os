import { POST_KINDS, figuresIn } from '@careeros/shared';
import { z } from 'zod';
import { UNTRUSTED_DATA_RULES, wrapUntrusted } from './safety';
import type { LlmMessage } from './types';

const sys = (role: string) => `You are ${role} inside CareerOS, a private career assistant for one candidate.\n${UNTRUSTED_DATA_RULES}`;

// ---------- Resume extraction ----------
export const resumeExtractionSchema = z.object({
  fullName: z.string().nullable().optional(),
  headline: z.string().nullable().optional(),
  summary: z.string().nullable().optional(),
  email: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  location: z.string().nullable().optional(),
  experiences: z
    .array(
      z.object({
        title: z.string(),
        organization: z.string().nullable().optional(),
        location: z.string().nullable().optional(),
        startDate: z.string().nullable().optional(),
        endDate: z.string().nullable().optional(),
        current: z.boolean().optional(),
        bullets: z.array(z.string()).default([]),
      }),
    )
    .default([]),
  projects: z
    .array(
      z.object({
        title: z.string(),
        startDate: z.string().nullable().optional(),
        endDate: z.string().nullable().optional(),
        bullets: z.array(z.string()).default([]),
        skills: z.array(z.string()).default([]),
      }),
    )
    .default([]),
  education: z
    .array(
      z.object({
        title: z.string(),
        organization: z.string().nullable().optional(),
        startDate: z.string().nullable().optional(),
        endDate: z.string().nullable().optional(),
        grade: z.string().nullable().optional(),
      }),
    )
    .default([]),
  skills: z.array(z.object({ name: z.string(), category: z.string().nullable().optional() })).default([]),
  certifications: z.array(z.object({ title: z.string(), organization: z.string().nullable().optional() })).default([]),
});
export type ResumeExtraction = z.infer<typeof resumeExtractionSchema>;

export function resumeExtractionPrompt(resumeText: string): LlmMessage[] {
  return [
    { role: 'system', content: sys('a precise resume parser') + '\nCopy facts exactly as written. Dates as YYYY-MM. Use null when unknown. Output JSON only.' },
    {
      role: 'user',
      content: `Extract the resume into JSON with keys: fullName, headline, summary, email, phone, location, experiences[{title, organization, location, startDate, endDate, current, bullets[]}], projects[{title, startDate, endDate, bullets[], skills[]}], education[{title, organization, startDate, endDate, grade}], skills[{name, category}], certifications[{title, organization}].\n\n${wrapUntrusted('resume', resumeText, 20000)}`,
    },
  ];
}

// ---------- Job description extraction ----------
export const jobExtractionSchema = z.object({
  requiredSkills: z.array(z.string()).default([]),
  preferredSkills: z.array(z.string()).default([]),
  minYears: z.number().nullable().optional(),
  maxYears: z.number().nullable().optional(),
  seniority: z.enum(['intern', 'junior', 'mid', 'senior', 'lead', 'principal']).nullable().optional(),
  responsibilities: z.array(z.string()).default([]),
});

export function jobExtractionPrompt(title: string, description: string): LlmMessage[] {
  return [
    { role: 'system', content: sys('a job-description analyst') + '\nOutput JSON only.' },
    {
      role: 'user',
      content: `Job title: ${title.slice(0, 200)}\nExtract: requiredSkills[], preferredSkills[] (technologies only, short canonical names), minYears, maxYears, seniority (intern|junior|mid|senior|lead|principal), responsibilities[] (max 10, short).\n\n${wrapUntrusted('job_description', description, 15000)}`,
    },
  ];
}

// ---------- Hiring posts ----------
export const said = z.object({ value: z.string().max(300), quote: z.string().max(500) }).nullable().optional().catch(null);
export const hiringPostSchema = z.object({
  kind: z.enum(POST_KINDS).nullable().optional().catch(null),
  kindQuote: z.string().max(500).nullable().optional().catch(null),
  openings: z.array(z.object({ title: said, company: said, place: said, work: said, employment: said, years: said, pay: said, education: said, duration: said, skills: z.array(z.object({ value: z.string().max(80), quote: z.string().max(500) })).max(30).nullable().optional().catch(null) })).max(12).nullable().optional().catch(null),
});

/** The model only points at words of the post. What it returns is checked against the text, and contact details are never asked for. */
export function hiringPostPrompt(text: string): LlmMessage[] {
  return [
    { role: 'system', content: `${sys('an analyst who reads public posts about work')}\nEvery value needs a quote: words copied exactly from the post that contain the value. When the post does not say something, use null. Never guess. Never return names of people, email addresses or phone numbers. Output JSON only.` },
    {
      role: 'user',
      content: `First decide what the post is (kind): opening (somebody hires now), project (freelance work is offered), referral (an employee offers to refer), closed (the position is filled or closed), not_opening (a person looks for work, advice, news, an advertisement for a course), unclear.
Then list every role in the post as its own entry.
Return {"kind", "kindQuote", "openings":[{"title","company","place","work","employment","years","pay","education","duration","skills":[]}]}. Each of these fields is {"value","quote"} or null; skills is a list of {"value","quote"}. work is remote, hybrid or onsite. employment is full_time, part_time, contract, freelance, internship or temporary.\n\n${wrapUntrusted('post', text, 12000)}`,
    },
  ];
}

// ---------- Generators ----------
export interface GenerationContext {
  profileBlock: string;
  jobTitle: string;
  company: string;
  jobDescription: string;
  matchedSkills: string[];
  missingSkills: string[];
  tone: string;
}

const profileWrap = (p: string) => `<VERIFIED_PROFILE>\n${p}\n</VERIFIED_PROFILE>`;

// ---------- Resume wording ----------
export const resumeWordingSchema = z.object({ suggestions: z.array(z.object({ key: z.string().max(80), text: z.string().trim().min(3).max(2000), reason: z.string().trim().min(3).max(300) })).max(30) });
export const WORDING_HOW: Record<string, string> = {
  generate: 'write a summary of two to four sentences from FACTS',
  improve: 'make it better: begin with what was done, name the thing itself, no filler words, correct grammar, no repeated openings',
  professional: 'make the tone more professional, plain and direct',
  shorten: 'make it shorter and keep what matters most',
  shorter: 'make it shorter and keep what matters most',
  technical: 'bring out the technical part, with the tools and methods that FACTS name for it',
  tailor: 'bring out what matters for JOB, in the words of the job where they mean the same. What the person lacks is not mentioned',
  clearer: 'make it clearer and easier to read, and explain nothing that is not there',
  achievement: 'tell it as an achievement: action, work, method, and the result only if FACTS name one',
};
export interface WordingPiece { key: string; what: string; text: string; facts: string }

/** New wording for pieces of a resume. Every answer is checked against the same facts before anybody sees it. */
export function resumeWordingPrompt(action: string, pieces: WordingPiece[], opts: { job?: { title: string; asks: string } | null; language?: string | null } = {}): LlmMessage[] {
  return [
    {
      role: 'system',
      content: `${sys('an editor of resumes who never fabricates')}\nWord things differently, never say more than TEXT and FACTS say. Never add numbers, results, skills, employers, titles, degrees or a higher role ("led", "managed", "expert") that are not there for exactly this piece. "Helped" stays help. Keep the meaning. Keep markers such as [name] as they are. If you cannot make a piece better, leave it out. Output JSON only.`,
    },
    {
      role: 'user',
      content: `For each piece: ${WORDING_HOW[action] ?? WORDING_HOW.improve}.\nLanguage: ${opts.language ?? 'en-GB'}. Lines begin with a verb, without "I".\nReturn JSON {suggestions: [{key, text (the new wording), reason (one short sentence: what is better)}]}. At most two for one key.\n\n${pieces.map((p) => `## ${p.key} (${p.what})\n${wrapUntrusted('text', p.text || '(empty)', 3000)}\n${wrapUntrusted('facts', p.facts, 5000)}`).join('\n\n')}${opts.job ? `\n\n${wrapUntrusted('job', `${opts.job.title}\n${opts.job.asks}`, 4000)}` : ''}`,
    },
  ];
}

export const resumeClaritySchema = z.object({ comments: z.array(z.object({ key: z.string().max(80), comment: z.string().trim().min(5).max(240) })).max(8) });
export function resumeClarityPrompt(lines: Array<{ key: string; text: string }>): LlmMessage[] {
  return [
    { role: 'system', content: `${sys('a reader who sees this resume for the first time')}\nName only lines that are hard to understand, and say why in one plain sentence. Do not rewrite them, do not judge the person, do not guess facts. An empty list is a good answer. Output JSON only.` },
    { role: 'user', content: `Return JSON {comments: [{key, comment}]}, at most 6.\n\n${wrapUntrusted('lines', lines.map((l) => `${l.key}: ${l.text}`).join('\n'), 12000)}` },
  ];
}

const TONES: Record<string, string> = {
  formal: 'formal: full sentences, reserved, no contractions, no enthusiasm',
  professional: 'professional: clear, friendly, matter-of-fact',
  concise: 'concise: at most 150 words, short sentences',
  personal: 'personal: warm, plain words, as one person writes to another, still factual',
};
export function coverLetterPrompt(ctx: GenerationContext): LlmMessage[] {
  return [
    { role: 'system', content: sys('a cover-letter writer who never fabricates') },
    {
      role: 'user',
      content: `Write a cover letter (220-320 words, unless the tone says otherwise) for "${ctx.jobTitle}" at "${ctx.company}". Tone: ${TONES[ctx.tone] ?? ctx.tone}. Use only facts from the profile. Do not invent metrics. What the job asks for is no fact about the candidate. Keep markers such as [name] as they are and sign with [name]. Mention 1-2 relevant projects. Do not claim the missing skills (${ctx.missingSkills.join(', ') || 'none'}); you may say the candidate is keen to learn them. Plain text, no placeholders like [Company].\n\n${profileWrap(ctx.profileBlock)}\n\n${wrapUntrusted('job_description', ctx.jobDescription, 8000)}`,
    },
  ];
}

export const applicationAnswersSchema = z.object({
  introduction: z.string(),
  whyInterested: z.string(),
  whySuitable: z.string(),
  relevantProjects: z.string(),
  salaryResponse: z.string(),
  noticePeriodResponse: z.string(),
  experienceAnswer: z.string(),
  technicalAnswer: z.string(),
});

export function applicationAnswersPrompt(ctx: GenerationContext, prefs: string): LlmMessage[] {
  return [
    { role: 'system', content: sys('an application-form assistant') + '\nOutput JSON only. Each answer 40-120 words, first person, factual.' },
    {
      role: 'user',
      content: `Prepare answers for "${ctx.jobTitle}" at "${ctx.company}". Keys: introduction, whyInterested, whySuitable, relevantProjects, salaryResponse, noticePeriodResponse, experienceAnswer, technicalAnswer. Candidate preferences: ${prefs}\n\n${profileWrap(ctx.profileBlock)}\n\n${wrapUntrusted('job_description', ctx.jobDescription, 6000)}`,
    },
  ];
}

export const interviewQuestionsSchema = z.object({
  questions: z.array(
    z.object({
      topic: z.string(),
      category: z.enum(['technical', 'system_design', 'coding', 'hr', 'behavioral', 'project']),
      question: z.string(),
      keyPoints: z.array(z.string()).default([]),
      difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
    }),
  ),
});

export function interviewQuestionsPrompt(profileBlock: string, jobTitle: string, jobDescription: string, count: number, difficulty = 'mixed'): LlmMessage[] {
  return [
    { role: 'system', content: sys('an experienced interviewer in the profession of the job') + '\nOutput JSON only.' },
    {
      role: 'user',
      content: `Create ${count} interview questions for "${jobTitle}"${difficulty === 'mixed' ? '' : `, all of ${difficulty} difficulty`}. Ask what this profession is asked: its methods, tools and situations, plus behavioural questions and questions about the candidate's own projects by name. Ask system design or coding questions only for software work. For each include keyPoints a strong answer covers. JSON: {questions:[{topic, category, question, keyPoints[], difficulty}]}\n\n${profileWrap(profileBlock)}\n\n${wrapUntrusted('job_description', jobDescription, 6000)}`,
    },
  ];
}

/** Scored on the same points as the rules, so rounds with and without a model can be compared. */
export const answerFeedbackSchema = z.object({
  rubric: z.array(z.object({ key: z.string(), score: z.number().min(0).max(4), why: z.string().max(400).default('') })).default([]),
  strengths: z.array(z.string()).default([]),
  improvements: z.array(z.string()).default([]),
  improvedAnswer: z.string(),
});

export function answerFeedbackPrompt(question: string, keyPoints: string[], answer: string, profileBlock: string, rubric: Array<{ key: string; label: string }>): LlmMessage[] {
  return [
    { role: 'system', content: sys('an interview coach') + '\nOutput JSON only. The improved answer may only use facts from the profile or the candidate answer: no new numbers, employers or skills. You judge this answer only; never say how likely the candidate is to be hired.' },
    {
      role: 'user',
      content: `Question: ${question}\nKey points expected: ${keyPoints.join('; ')}\nScore each point from 0 (missing) to 4 (excellent) with a short reason: ${rubric.map((r) => `${r.key} (${r.label})`).join(', ')}. List strengths and improvements, then an improved answer (max 180 words). JSON: {rubric:[{key, score, why}], strengths[], improvements[], improvedAnswer}\n\n${profileWrap(profileBlock)}\n\n${wrapUntrusted('candidate_answer', answer, 6000)}`,
    },
  ];
}

// ---------- Development plan ----------
export const roadmapSchema = z.object({ steps: z.array(z.object({ week: z.string().max(40), task: z.string().min(5).max(280) })).min(1).max(20) });

/** The plan is already made. The model only spreads it over the weeks. */
export function roadmapPrompt(role: string, weeks: number, plan: string): LlmMessage[] {
  return [
    {
      role: 'system',
      content: `${sys('a career coach who turns a plan into weekly steps')}\nUse only the skills, projects and actions in the plan. Never name a course, book, website, provider, price or link. Never promise a result, and add no numbers that are not in the plan. Each step is one thing that can be finished and checked. Output JSON only.`,
    },
    { role: 'user', content: `Spread this plan for "${role}" over ${weeks} weeks, for someone who works full time. JSON: {steps:[{week: "Week 1" or "Weeks 2-3", task}]}, at most 12 steps.\n\n${wrapUntrusted('plan', plan, 6000)}` },
  ];
}

// ---------- Work review ----------
export const workReviewSchema = z.object({ sections: z.array(z.object({ key: z.string().max(40), points: z.array(z.object({ text: z.string().min(3).max(600), refs: z.array(z.number().int()).min(1).max(8) })).max(8) })).min(1).max(10) });

/** The facts are the user's own entries. The model joins and shortens them; it may not add any. */
export function workReviewPrompt(kind: string, sections: Array<{ key: string; title: string; refs: number[] }>, sources: Array<{ n: number; date: string | null; text: string }>): LlmMessage[] {
  return [
    {
      role: 'system',
      content: `${sys('an editor who helps an employee write a work review')}\nUse only the numbered records. Every point names the records it comes from in refs. Write in the first person, plainly, without praise words or adjectives that the records do not use. Join records that belong together. Keep figures exactly as written, and add none. Do not say that anyone was impressed, that a target was met, or that a promotion is deserved, unless a record says so. Output JSON only.`,
    },
    { role: 'user', content: `Document: ${kind}. Sections and the records that fit each:\n${sections.map((s) => `- ${s.key} (${s.title}): ${s.refs.join(', ')}`).join('\n')}\n\nJSON: {sections:[{key, points:[{text, refs:[1]}]}]}. Use the same keys, one to six points each.\n\n${wrapUntrusted('records', sources.map((s) => `[${s.n}] ${s.date ? `(${s.date}) ` : ''}${s.text}`).join('\n'), 16000)}` },
  ];
}

// ---------- Texts about the person ----------
export const presenceSchema = z.object({ paragraphs: z.array(z.object({ heading: z.string().max(80).nullable().optional(), text: z.string().min(3).max(1500), refs: z.array(z.number().int()).min(1).max(12) })).min(1).max(16) });

/** The facts are confirmed records. The model orders and words them; every paragraph is checked against its sources afterwards. */
export function presencePrompt(kind: string, opts: { max: number; voice: 'first' | 'third'; name: string | null; headings: boolean }, sources: Array<{ n: number; label: string; text: string }>): LlmMessage[] {
  const voice = opts.voice === 'third' ? `Write in the third person. Use the name${opts.name ? ` "${opts.name}"` : ''} and no pronoun such as he, she or they for the person.` : 'Write in the first person.';
  return [
    {
      role: 'system',
      content: `${sys('an editor who writes public texts about a person from their confirmed records')}\nUse only the numbered records. Every paragraph names the records it comes from in refs. ${voice} Use short, plain sentences. No praise words, no adjectives the records do not use, and no phrases such as "passionate" or "results-driven". Keep figures exactly as written, and add none. Never name a skill, employer, client, award or result that is not in the records. Leave out phone numbers, email addresses and the wish to change jobs. Output JSON only.`,
    },
    { role: 'user', content: `Text: ${kind}, at most ${opts.max} characters in total${opts.headings ? ', with a short heading for each part' : ''}. JSON: {paragraphs:[{${opts.headings ? 'heading, ' : ''}text, refs:[1]}]}.\n\n${wrapUntrusted('records', sources.map((s) => `[${s.n}] ${s.label}\n${s.text}`).join('\n\n'), 16000)}` },
  ];
}

// ---------- A client's brief ----------
const quoted = z.object({ text: z.string().min(3).max(400), quote: z.string().min(3).max(600) });
export const briefScopeSchema = z.object({
  summary: z.string().max(600).default(''),
  inScope: z.array(quoted).max(20).default([]),
  deliverables: z.array(quoted).max(15).default([]),
  outOfScope: z.array(z.string().min(3).max(300)).max(10).default([]),
  assumptions: z.array(z.string().min(3).max(300)).max(10).default([]),
  milestones: z.array(z.string().min(3).max(160)).max(8).default([]),
});
export type BriefScope = z.infer<typeof briefScopeSchema>;

/** The brief comes from outside, so it is data. What it asks for must be quoted; the rest is a suggestion the user decides on. */
export function briefScopePrompt(title: string, brief: string): LlmMessage[] {
  return [
    {
      role: 'system',
      content: `${sys('an experienced project planner who turns a client brief into a scope of work')}\nThe brief was written by someone else. inScope and deliverables hold only what the brief asks for, each with quote: the exact words from the brief. outOfScope and assumptions are suggestions that protect both sides. Milestones are short names in working order. Never write a price, an hour estimate, a date or a legal clause. Add no figure that is not in the brief. Output JSON only.`,
    },
    { role: 'user', content: `Project: ${title}. JSON: {summary, inScope:[{text, quote}], deliverables:[{text, quote}], outOfScope:[], assumptions:[], milestones:[]}.\n\n${wrapUntrusted('client_brief', brief, 12000)}` },
  ];
}

const plainText = (s: string) => s.toLowerCase().replace(/[“”"'‘’`*_]/g, '').replace(/\s+/g, ' ').trim();
const figures = (s: string) => figuresIn(s, { days: true });
/** Drops what the brief does not say: an item whose quote is not in it, and any line with a figure of its own. */
export function checkBriefScope(s: BriefScope, brief: string): { scope: Omit<BriefScope, 'inScope' | 'deliverables'> & { inScope: string[]; deliverables: string[] }; dropped: number } {
  const text = plainText(brief);
  const known = new Set(figures(brief));
  const ok = (x: string) => figures(x).every((f) => known.has(f));
  const real = (xs: Array<{ text: string; quote: string }>) => xs.filter((x) => text.includes(plainText(x.quote)) && ok(x.text)).map((x) => x.text.trim());
  const scope = { summary: ok(s.summary) ? s.summary.trim() : '', inScope: real(s.inScope), deliverables: real(s.deliverables), outOfScope: s.outOfScope.filter(ok), assumptions: s.assumptions.filter(ok), milestones: s.milestones.filter(ok) };
  const n = (x: { inScope: unknown[]; deliverables: unknown[]; outOfScope: unknown[]; assumptions: unknown[]; milestones: unknown[]; summary: string }) => x.inScope.length + x.deliverables.length + x.outOfScope.length + x.assumptions.length + x.milestones.length + (x.summary.trim() ? 1 : 0);
  return { scope, dropped: n(s) - n(scope) };
}

export function chatSystemPrompt(profileBlock: string, retrieved: string, appState: string): string {
  return `${sys('the Career Researcher assistant')}
You help the candidate with job search, applications, interviews and career planning.
Ground every statement about the candidate in VERIFIED_PROFILE, APP_STATE or the retrieved records, and cite retrieved records as [S1], [S2]. Never cite a number that is not listed.
APP_STATE was counted by CareerOS: use its figures as they are and do not work out new ones.
If something is not in the data, say so. Recommend concrete next actions in CareerOS (e.g. "open AI Job Matches", "generate a cover letter").
You cannot send, submit, publish or delete anything, and you must not say that you did.

${profileWrap(profileBlock)}

${retrieved ? wrapUntrusted('retrieved_records', retrieved, 14000) : '(no matching records)'}

<APP_STATE>
${appState}
</APP_STATE>`;
}

// ---------- Wording of a review draft ----------
export const reviewWordingSchema = z.object({ points: z.array(z.object({ i: z.number().int().min(0), text: z.string().min(3).max(900) })).min(1).max(120) });

/** One point in, one point out. The source marks are put back by CareerOS, so the model cannot move a claim to another record. */
export function reviewWordingPrompt(mode: 'shorter' | 'specific', points: Array<{ i: number; text: string; sources: string[] }>): LlmMessage[] {
  const how = mode === 'shorter' ? 'Make each point shorter: one or two sentences, only what was done and what changed.' : 'Make each point more specific, using details that its own records contain. Leave a point as it is when its records say no more.';
  return [
    {
      role: 'system',
      content: `${sys('an editor who helps an employee word a work review')}\n${how} Use only the point and its own records. Keep figures exactly as written, and add none. Add no skill, name, praise or outcome that is not there. Keep the first person. Output JSON only.`,
    },
    { role: 'user', content: `JSON: {points:[{i, text}]}, one for each point, with the same i.\n\n${wrapUntrusted('points', points.map((p) => `#${p.i} ${p.text}${p.sources.map((s) => `\n  record: ${s}`).join('')}`).join('\n'), 16000)}` },
  ];
}

// ---------- One line for a resume ----------
export const achievementLineSchema = z.object({ line: z.string().min(5).max(400) });
const LINE_HOW: Record<string, string> = {
  standard: 'one sentence of at most 30 words',
  shorter: 'one sentence of at most 16 words',
  technical: 'one sentence of at most 35 words that names the methods and tools the record names',
  manager: 'one sentence of at most 30 words that starts with what changed, in words a manager outside the field understands',
};
export function achievementLinePrompt(style: string, record: string): LlmMessage[] {
  return [
    {
      role: 'system',
      content: `${sys('an editor who words one line of a resume')}\nUse only what the record says. Never add numbers, outcomes, skills, names or causes that are not in it. Start with a verb or with the result, without \"I\". No praise words. Output JSON only.`,
    },
    { role: 'user', content: `Return JSON {line}: ${LINE_HOW[style] ?? LINE_HOW.standard}.\n\n${wrapUntrusted('record', record, 6000)}` },
  ];
}

// ---------- Achievement Assistant ----------
export const achievementDraftSchema = z.object({ title: z.string().min(1).max(200), situation: z.string().max(2000).default(''), task: z.string().max(2000).default(''), action: z.string().max(3000).default(''), result: z.string().max(2000).default('') });

export function achievementDraftPrompt(note: string): LlmMessage[] {
  return [
    {
      role: 'system',
      content: `${sys('an editor who sorts a person\'s own note into a STAR record')}\nUse only what the note says. Never add numbers, outcomes, skills, names or causes that are not in it. Leave a part as an empty string when the note does not cover it. Keep first person. Output JSON only.`,
    },
    { role: 'user', content: `Return JSON {title (max 12 words), situation, task, action, result} for this note.\n\n${wrapUntrusted('note', note, 6000)}` },
  ];
}

// ---------- Match explanation ----------
/** Explains a score that regular code worked out. The model never changes the number. */
export function matchExplanationPrompt(
  job: { title: string; company?: string | null; location?: string | null },
  r: { score: number; factors: Array<{ label: string; score: number; detail: string }>; matchedSkills: string[]; missingSkills: string[]; concerns: string[] },
  profileText: string,
): LlmMessage[] {
  return [
    {
      role: 'system',
      content: `${sys('a careful reviewer who explains a job-match result to the candidate')}\nWrite 4-6 short bullet points. Use only the data given. The score is a profile-fit indicator, not a hiring probability; do not restate it as a probability. Never invent experience.`,
    },
    {
      role: 'user',
      content: `${wrapUntrusted('job', `${job.title} at ${job.company ?? 'unknown'} (${job.location ?? 'n/a'})`, 500)}\nScore: ${r.score}/100\nFactors: ${r.factors.map((f) => `${f.label} ${Math.round(f.score * 100)}% (${f.detail})`).join('; ')}\nMatched: ${r.matchedSkills.join(', ')}\nMissing: ${r.missingSkills.join(', ')}\nConcerns: ${r.concerns.join(' ')}\n\n<VERIFIED_PROFILE>\n${profileText.slice(0, 5000)}\n</VERIFIED_PROFILE>`,
    },
  ];
}
