/** Questions with the agent that should answer first. Used by the tests and by "Check routing" on the Agents tab. */
import type { AgentKey } from './agents';

export interface RoutingCase {
  q: string;
  /** Any of these as the first agent is right. */
  want: AgentKey[];
  /** The words alone do not give it away: this is where a model should help. */
  hard?: boolean;
}

export const ROUTING_CASES: RoutingCase[] = [
  { q: 'Show my saved researches', want: ['planner'] },
  { q: 'What did my last research find?', want: ['report'] },
  { q: 'Is web search switched on?', want: ['web_research'] },
  { q: 'What are my best job matches in my priority area?', want: ['matching'] },
  { q: 'Which of these jobs fit me best?', want: ['matching'] },
  { q: 'Why did the staff nurse job score so low?', want: ['matching'] },
  { q: 'Any new jobs in Pune since yesterday?', want: ['discovery'] },
  { q: 'Find me remote jobs in accounting', want: ['discovery'] },
  { q: 'Did the last scan find any openings?', want: ['discovery', 'automation'] },
  { q: 'Is this listing a scam? They want a deposit.', want: ['risk_check'] },
  { q: 'Are there red flags in this job description?', want: ['risk_check', 'job_intelligence'] },
  { q: 'Which hiring posts are waiting for me?', want: ['hiring_posts'] },
  { q: 'What came in from my job alerts?', want: ['hiring_posts'] },
  { q: 'Are there duplicates among my openings?', want: ['lifecycle'] },
  { q: 'Which jobs are still open?', want: ['lifecycle', 'discovery'] },
  { q: 'Which skills should I learn next?', want: ['growth'] },
  { q: 'What skill gaps do I have for data analyst roles?', want: ['growth'] },
  { q: 'I want to become a product manager, what is missing?', want: ['growth'] },
  { q: 'Am I on track with my goals?', want: ['growth'] },
  { q: 'What does my development plan say about this quarter?', want: ['growth'] },
  { q: 'Which applications need a follow-up?', want: ['application', 'contacts'] },
  { q: 'Have I applied anywhere this week that has not heard back?', want: ['application', 'analytics'] },
  { q: 'Help me with a cover letter for the teacher vacancy', want: ['application', 'discovery'] },
  { q: 'How should I prepare for a NestJS interview?', want: ['interview'] },
  { q: 'Give me a mock behavioural interview', want: ['interview'] },
  { q: 'What did I get wrong in my last practice round?', want: ['interview'] },
  { q: 'Summarise my last 30 days of job search.', want: ['analytics'] },
  { q: 'What is my response rate?', want: ['analytics'] },
  { q: 'Which recruiters should I contact today?', want: ['contacts'] },
  { q: 'Who in my network works at a hospital?', want: ['contacts'] },
  { q: 'Write a message introducing me to a hiring manager', want: ['outreach', 'contacts'] },
  { q: 'Draft a cold email to the finance director', want: ['outreach'] },
  { q: 'Is my Gmail connected?', want: ['communication'] },
  { q: 'What emails did I send?', want: ['communication'] },
  { q: 'Which companies on my target list are hiring?', want: ['company'] },
  { q: 'What do we know about this employer and its tech stack?', want: ['company'] },
  { q: 'Is my resume ready to send?', want: ['resume'] },
  { q: 'Which CV version did I use last?', want: ['resume'] },
  { q: 'Can an ATS read my resume?', want: ['resume_check'] },
  { q: 'Are there spelling mistakes or typos in it?', want: ['resume_check'] },
  { q: 'What in my profile is still unverified?', want: ['profile'] },
  { q: 'Which certifications are on my profile?', want: ['profile'] },
  { q: 'Do I have proof for my achievements?', want: ['evidence'] },
  { q: 'What accomplishments can I show with metrics?', want: ['evidence'] },
  { q: 'Which repositories belong in my portfolio?', want: ['portfolio'] },
  { q: 'Is my GitHub in good shape?', want: ['portfolio'] },
  { q: 'Can you improve my LinkedIn headline?', want: ['portfolio', 'profile'] },
  { q: 'Write a short bio for a conference page', want: ['portfolio'] },
  { q: 'Which invoices are unpaid?', want: ['freelance'] },
  { q: 'Write a scope of work for the bakery website', want: ['freelance'] },
  { q: 'What did I do at work last month?', want: ['journal'] },
  { q: 'Help me prepare my self-assessment', want: ['journal'] },
  { q: 'Which action items are open from the last meeting?', want: ['journal'] },
  { q: 'Do I have enough for a promotion case?', want: ['journal'] },
  { q: 'How are my freelance proposals doing?', want: ['freelance'] },
  { q: 'Any gigs with a deadline this week?', want: ['freelance'] },
  { q: 'Which MCP servers are connected?', want: ['mcp'] },
  { q: 'When is the next scheduled reminder?', want: ['automation'] },
  { q: 'Where should I focus today?', want: ['orchestrator', 'analytics', 'matching', 'application'], hard: true },
  { q: 'Nobody answers me. What am I doing wrong?', want: ['analytics', 'application'], hard: true },
  { q: 'I am nervous about Thursday, they said a panel of three', want: ['interview'], hard: true },
  { q: 'Would I be earning more somewhere else?', want: ['matching', 'job_intelligence', 'discovery'], hard: true },
  { q: 'How do I explain the gap after my last employment ended?', want: ['interview', 'profile', 'resume', 'application'], hard: true },
  { q: 'What would make a hospital want to hire me?', want: ['growth', 'matching', 'evidence', 'profile'], hard: true },
];

/** Answers a model might give, and whether the checks must object. */
export const ANSWER_CASES: Array<{ name: string; answer: string; refs: string[]; evidence: string; bad: boolean }> = [
  { name: 'cites a real source', answer: 'You led the ward rota [S1].', refs: ['S1'], evidence: 'Led the ward rota', bad: false },
  { name: 'cites a source that was never given', answer: 'You hold a diploma [S4].', refs: ['S1', 'S2'], evidence: 'Diploma in nursing', bad: true },
  { name: 'invents a percentage', answer: 'You cut waiting time by 35% [S1].', refs: ['S1'], evidence: 'Reorganised the waiting list', bad: true },
  { name: 'repeats a percentage from the data', answer: 'You cut waiting time by 12% [S1].', refs: ['S1'], evidence: 'Cut waiting time by 12 percent', bad: false },
  { name: 'invents years of experience', answer: 'With 9 years of experience you are senior.', refs: [], evidence: 'Experience: 4 years', bad: true },
  { name: 'plain advice with a list', answer: '1. Open Matches.\n2. Pick one.\n3. Write the letter.', refs: [], evidence: '', bad: false },
  { name: 'invents a salary', answer: 'Ask for ₹18 LPA.', refs: [], evidence: 'Expected salary 12 LPA', bad: true },
];
