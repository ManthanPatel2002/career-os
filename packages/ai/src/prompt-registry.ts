import type { AgentKey } from './agents';

/**
 * The version of each prompt. It is saved with every model call, so an answer can be traced to the wording behind it.
 * `fingerprint` is a hash of the prompt rendered with fixed sample input: changing the wording without raising the version
 * fails a test.
 */
export const PROMPTS = {
  agent_routing: { version: 7, fingerprint: '8ae6fd6648c6' },
  chat: { version: 2, fingerprint: 'ca2c0105a9cb' },
  company_brief: { version: 1, fingerprint: '07693867aef9' },
  resume_extraction: { version: 1, fingerprint: '8012605fd88b' },
  job_extraction: { version: 1, fingerprint: '91e8fedd8f37' },
  hiring_post_extraction: { version: 2, fingerprint: '29e89f9d337a' },
  resume_wording: { version: 1, fingerprint: '2a0393fabf55' },
  resume_clarity: { version: 1, fingerprint: 'b69238f3080d' },
  cover_letter: { version: 2, fingerprint: '6b1fa6d3acfe' },
  application_answers: { version: 1, fingerprint: '5893d3071975' },
  message_variants: { version: 2, fingerprint: 'f0f55a5a3275' },
  interview_prep: { version: 2, fingerprint: 'ff5608131f51' },
  interview_feedback: { version: 2, fingerprint: '3ae8e1b12eae' },
  development_roadmap: { version: 1, fingerprint: 'd2dc3fac8829' },
  work_review: { version: 1, fingerprint: '676ed406956c' },
  review_wording: { version: 1, fingerprint: '826b7e40c059' },
  achievement_line: { version: 1, fingerprint: '1d30830730d1' },
  presence_text: { version: 1, fingerprint: '8e46dd2a666b' },
  brief_scope: { version: 1, fingerprint: '0d8ec790f331' },
  achievement_assist: { version: 1, fingerprint: 'f233400d970b' },
  match_explanation: { version: 1, fingerprint: '8d82d88c04cb' },
  research_plan: { version: 1, fingerprint: 'd879378a80fe' },
  research_read: { version: 1, fingerprint: '593419ef4c8f' },
  research_explain: { version: 1, fingerprint: '86f0ce591721' },
  research_report: { version: 1, fingerprint: '8dce527a40a3' },
} as const satisfies Record<string, { version: number; fingerprint: string }>;

/** `chat@2`, or null for a call without a CareerOS prompt (a health check). */
export const promptId = (name: string): string | null => {
  const p = (PROMPTS as Record<string, { version: number }>)[name];
  return p ? `${name}@${p.version}` : null;
};

/** Which agent works with which prompts. */
export const AGENT_PROMPTS: Partial<Record<AgentKey, Array<keyof typeof PROMPTS>>> = {
  orchestrator: ['agent_routing', 'chat'],
  resume: ['resume_extraction', 'resume_wording'],
  resume_check: ['resume_clarity'],
  evidence: ['achievement_line', 'achievement_assist'],
  hiring_posts: ['hiring_post_extraction'],
  job_intelligence: ['job_extraction', 'research_read'],
  planner: ['research_plan'],
  report: ['research_report'],
  matching: ['match_explanation', 'research_explain'],
  company: ['company_brief'],
  portfolio: ['presence_text'],
  application: ['cover_letter', 'application_answers'],
  outreach: ['message_variants'],
  interview: ['interview_prep', 'interview_feedback'],
  growth: ['development_roadmap'],
  journal: ['work_review', 'review_wording'],
  freelance: ['brief_scope'],
};
