/**
 * The version of each prompt. It is saved with every model call, so an answer can be traced to the wording behind it.
 * `fingerprint` is a hash of the prompt rendered with fixed sample input: changing the wording without raising the version
 * fails a test.
 */
export const PROMPTS = {
  agent_routing: { version: 1, fingerprint: 'ffc3cea2916d' },
  chat: { version: 2, fingerprint: 'ca2c0105a9cb' },
  company_brief: { version: 1, fingerprint: '07693867aef9' },
  resume_extraction: { version: 1, fingerprint: '8012605fd88b' },
  job_extraction: { version: 1, fingerprint: '91e8fedd8f37' },
  hiring_post_extraction: { version: 1, fingerprint: 'f2097f778979' },
  resume_tailoring: { version: 1, fingerprint: '18533d6a9fca' },
  cover_letter: { version: 1, fingerprint: 'd9f38e7065bb' },
  application_answers: { version: 1, fingerprint: '5893d3071975' },
  outreach: { version: 1, fingerprint: 'a172d444a028' },
  message_variants: { version: 1, fingerprint: '10bcc23f6a73' },
  interview_prep: { version: 1, fingerprint: '33425e549338' },
  interview_feedback: { version: 1, fingerprint: '6e79d4c581f8' },
  achievement_assist: { version: 1, fingerprint: 'f233400d970b' },
} as const satisfies Record<string, { version: number; fingerprint: string }>;

/** `chat@2`, or null for a call without a CareerOS prompt (a health check). */
export const promptId = (name: string): string | null => {
  const p = (PROMPTS as Record<string, { version: number }>)[name];
  return p ? `${name}@${p.version}` : null;
};
