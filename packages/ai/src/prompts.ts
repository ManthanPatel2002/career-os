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

// ---------- Hiring post extraction ----------
export const hiringPostSchema = z.object({
  title: z.string(),
  company: z.string().nullable().optional(),
  authorName: z.string().nullable().optional(),
  description: z.string(),
  skills: z.array(z.string()).default([]),
  experience: z.string().nullable().optional(),
  budget: z.string().nullable().optional(),
  paymentType: z.string().nullable().optional(),
  duration: z.string().nullable().optional(),
  location: z.string().nullable().optional(),
  remote: z.boolean().nullable().optional(),
  deadline: z.string().nullable().optional(),
  contact: z.string().nullable().optional(),
  kind: z.enum(['job', 'freelance', 'contract', 'hiring_post']).default('hiring_post'),
});

export function hiringPostPrompt(text: string): LlmMessage[] {
  return [
    { role: 'system', content: sys('an analyst extracting hiring requirements from public posts') + '\nOnly copy contact details that are written in the post. Output JSON only.' },
    {
      role: 'user',
      content: `Extract JSON with keys: title, company, authorName, description (clean summary of the requirement, max 1200 chars), skills[], experience, budget, paymentType, duration, location, remote, deadline (YYYY-MM-DD or null), contact (only if explicitly written), kind (job|freelance|contract|hiring_post).\n\n${wrapUntrusted('post', text, 12000)}`,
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

export const tailoredResumeSchema = z.object({
  headline: z.string(),
  summary: z.string(),
  skills: z.array(z.string()),
  experienceBullets: z.record(z.string(), z.array(z.string())),
  projectBullets: z.record(z.string(), z.array(z.string())),
});

export function tailoredResumePrompt(ctx: GenerationContext): LlmMessage[] {
  return [
    { role: 'system', content: sys('a resume writer who never fabricates') + '\nRewrite only using facts in VERIFIED_PROFILE. You may reorder, rephrase and emphasise. Do not add numbers that are not present. Output JSON only.' },
    {
      role: 'user',
      content: `Tailor the resume for "${ctx.jobTitle}" at "${ctx.company}". Tone: ${ctx.tone}.\nMatched skills to emphasise: ${ctx.matchedSkills.join(', ') || 'none'}.\nReturn JSON: headline, summary (max 70 words), skills[] (only skills present in the profile, most relevant first), experienceBullets {<experience id>: [max 6 bullets]}, projectBullets {<project id>: [max 5 bullets]}. Use the ids shown in the profile.\n\n${profileWrap(ctx.profileBlock)}\n\n${wrapUntrusted('job_description', ctx.jobDescription, 8000)}`,
    },
  ];
}

export function coverLetterPrompt(ctx: GenerationContext): LlmMessage[] {
  return [
    { role: 'system', content: sys('a cover-letter writer who never fabricates') },
    {
      role: 'user',
      content: `Write a ${ctx.tone} cover letter (220-320 words) for "${ctx.jobTitle}" at "${ctx.company}". Use only facts from the profile. Do not invent metrics. Mention 1-2 relevant projects. Do not claim the missing skills (${ctx.missingSkills.join(', ') || 'none'}); you may say the candidate is keen to learn them. Plain text, no placeholders like [Company].\n\n${profileWrap(ctx.profileBlock)}\n\n${wrapUntrusted('job_description', ctx.jobDescription, 8000)}`,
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
