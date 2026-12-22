/**
 * Suggested answers to a message someone sent. They hold recorded facts only; what CareerOS does not know (current pay,
 * free times) stays in [brackets] for the user to write.
 */
import { noticeText } from './templates';

const ASKS = {
  current_pay: /\b(?:current|present|last)\b[^.?!\n]{0,25}\b(?:ctc|salary|pay|compensation|package|drawn)\b/i,
  expected_pay: /\b(?:expected|expectations?|desired)\b[^.?!\n]{0,25}\b(?:ctc|salary|pay|compensation|package|rate)\b|\b(?:salary|pay|ctc|compensation)\s+expectations?\b|\bECTC\b/i,
  rate: /\b(?:your|hourly|daily|day)\s+(?:rate|charges?)\b|\bhow much (?:do|would) you charge\b|\b(?:quote|quotation)\b/i,
  notice: /\bnotice\b|\bhow soon\b|\b(?:when|how early) can you (?:join|start)\b|\bearliest (?:start|joining)\b/i,
  resume: /\b(?:resume|résumé|cv)\b/i,
  portfolio: /\b(?:portfolio|github|work samples?|previous work)\b/i,
  location: /\b(?:where are you (?:based|located)|current(?:ly)? (?:based|located|location)|relocat)/i,
  experience: /\b(?:years of experience|how many years|total experience)\b/i,
  call: /\b(?:call|talk|speak|meet|chat|interview|free on|available|availability|slot)\b/i,
} as const;
export type Ask = keyof typeof ASKS;
/** What the message asks for, by its words. Used to order the answer, never to answer on the user's behalf. */
export const asksIn = (text: string): Ask[] => (Object.keys(ASKS) as Ask[]).filter((k) => ASKS[k].test(text));

export interface ReplyFacts {
  /** Their name as recorded. */
  name: string | null;
  myName: string | null;
  /** Their last message. */
  text: string;
  freelance: boolean;
  city: string | null;
  years: number | null;
  noticePeriodDays: number | null;
  expectedPay: string | null;
  rate: string | null;
  links: Array<{ label: string; url: string }>;
  resumeAvailable: boolean;
  /** What the post already says, so it is not asked again. */
  knows: { pay: boolean; workMode: boolean };
}
export interface SuggestedReply {
  key: 'details' | 'questions' | 'call';
  label: string;
  body: string;
}

const lines = (...xs: Array<string | null | false>) => xs.filter(Boolean).join('\n');
const para = (...xs: Array<string | null | false>) => xs.filter(Boolean).join('\n\n');

export function suggestReplies(f: ReplyFacts): SuggestedReply[] {
  const asks = new Set(asksIn(f.text));
  const thanks = `Thanks${f.name ? `, ${f.name.trim().split(/\s+/)[0]}` : ''}!`;
  const sign = f.myName ?? null;
  const pay = /\bctc\b/i.test(f.text) ? 'CTC' : 'pay';
  const years = Math.floor(f.years ?? 0);
  const link = f.links.find((l) => l.label === 'Portfolio') ?? f.links.find((l) => l.label === 'GitHub');
  const nothing = ![...asks].some((a) => a !== 'call');
  const notice = noticeText(f.noticePeriodDays);
  const details = [
    asks.has('experience') && `- Experience: ${years >= 1 ? `${years} ${years === 1 ? 'year' : 'years'}` : '[years]'}`,
    asks.has('current_pay') && `- Current ${pay}: [current ${pay}]`,
    asks.has('expected_pay') && `- Expected ${pay}: ${f.expectedPay ?? `[expected ${pay}]`}`,
    asks.has('rate') && `- Rate: ${f.rate ?? '[your rate]'}`,
    (asks.has('notice') || (nothing && !f.freelance)) && `- ${notice === 'available now' ? 'Available now' : `Notice period: ${notice ?? '[notice period]'}`}`,
    (asks.has('location') || (nothing && !f.freelance)) && `- Location: ${f.city ?? '[city]'}`,
    (asks.has('portfolio') || (nothing && f.freelance)) && `- Work samples: ${link?.url ?? '[link]'}`,
    asks.has('resume') && `- Resume: ${f.resumeAvailable ? 'attached' : '[attach your resume]'}`,
  ].filter(Boolean) as string[];
  const questions = f.freelance
    ? ['What should be ready in the first version?', 'When do you need it?', !f.knows.pay && 'What budget do you have in mind?', 'Who decides, and who will I work with?']
    : ['What would this person work on in the first months?', !f.knows.workMode && 'Is the role remote, hybrid or on-site?', !f.knows.pay && 'What is the pay range for the role?', 'How many interview rounds are there?'];
  return [
    { key: 'details', label: 'Share details and availability', body: para(details.length ? `${thanks} Here are the details:\n${details.join('\n')}` : thanks, 'I\'m free for a first call on [days and times].', sign) },
    { key: 'questions', label: f.freelance ? 'Ask about the project first' : 'Ask about the role first', body: para(`${thanks} Before we go on, could you tell me a little more?`, lines(...questions.filter(Boolean).map((q) => `- ${q}`)), sign) },
    { key: 'call', label: 'Propose a call', body: para(`${thanks} Shall we talk it through on a 20-minute call? I'm free on [days and times].`, 'If another time suits you better, tell me and I\'ll fit in.', sign) },
  ];
}
