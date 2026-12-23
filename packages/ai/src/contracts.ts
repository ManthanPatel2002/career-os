import type { AgentKey } from './agents';
import type { PROMPTS } from './prompt-registry';
import type { AiWork, TextClass } from './types';

/**
 * What each agent of a research has to do, written down once and used by the code that runs it: which steps it does, which
 * tools it has, how long it may take, how often it may ask a model, and what happens when it fails. The page Agents shows it.
 */
export interface AgentContract {
  /** The number in the plan of the owner. */
  no: number;
  agent: AgentKey;
  when: 'research' | 'asked';
  /** Steps of a research that belong to it. */
  steps: string[];
  task: string;
  input: string;
  output: string;
  /** Names as they stand in the activity list. No other tool may be used. */
  tools: string[];
  /** Null: this agent never asks a model. */
  model: { work: AiWork; data: TextClass; prompts: Array<keyof typeof PROMPTS | 'research_sort'> } | null;
  /** Who does the work when no model is ready. */
  without: string;
  /** Time for the whole part, in milliseconds. */
  timeMs: number;
  /** Requests for one question to a model, all models together. */
  tries: number;
  log: string;
  onFailure: string;
}

const MIN = 60_000;
const LOG = 'Step, result and time in the research, and the call in the activity list. Never the text itself.';

export const CONTRACTS: AgentContract[] = [
  { no: 1, agent: 'orchestrator', when: 'research', steps: ['order'], task: 'Starts the steps, stops them when you cancel, and puts the results in order.', input: 'The search plan and the results of all agents', output: 'Results in a fixed order: what fits, then the match, then the date', tools: ['research.order'], model: null, without: 'Rules only', timeMs: MIN, tries: 0, log: LOG, onFailure: 'The research is marked as failed. Everything found so far stays and you can go on.' },
  { no: 2, agent: 'planner', when: 'research', steps: ['profile', 'plan', 'words'], task: 'Turns your sentence into a search plan, with your profile where the sentence says nothing.', input: 'Your sentence, your choices, target roles, places', output: 'Roles, skills, places, kind of work, time, and the words nobody understood', tools: ['research.profile', 'research.plan', 'research.words'], model: { work: 'understand', data: 'public', prompts: ['research_plan'] }, without: 'Rules read the sentence and name what they did not understand', timeMs: 45_000, tries: 2, log: LOG, onFailure: 'The plan of the rules is used. Unknown words are shown to you.' },
  { no: 3, agent: 'discovery', when: 'research', steps: ['sources'], task: 'Asks the job sources you switched on, four at a time, each within its limits.', input: 'Search words, places, time', output: 'Listings with address, source and the three times', tools: ['research.sources'], model: null, without: 'Rules only', timeMs: 15 * MIN, tries: 0, log: LOG, onFailure: 'The source is named with the reason. The other sources go on, and you can ask the failed one again.' },
  { no: 4, agent: 'hiring_posts', when: 'research', steps: ['posts'], task: 'Finds posts in which people offer work, and decides what each post is.', input: 'Open places with posts', output: 'Openings with quotes, or a post that waits for you', tools: ['research.posts', 'posts.classify', 'posts.extract', 'research.sort'], model: { work: 'sort', data: 'public', prompts: ['research_sort'] }, without: 'Rules read the posts. Unclear ones wait for you', timeMs: 15 * MIN, tries: 2, log: LOG, onFailure: 'The post stays in the hiring feed as unclear. No post is lost.' },
  { no: 5, agent: 'web_research', when: 'research', steps: ['web'], task: 'Asks a real search service and opens the original pages that allow it.', input: 'Search words and your own key for the search service', output: 'Openings read from original pages, and links to the pages that may not be read', tools: ['research.web'], model: null, without: 'Without a key this step is left out, and the report says so', timeMs: 10 * MIN, tries: 0, log: LOG, onFailure: 'The report names the search service as not answered.' },
  { no: 6, agent: 'job_intelligence', when: 'research', steps: ['read'], task: 'Reads details that the rules left open, ten openings in one request.', input: 'Public text of listings, without contact details', output: 'Details, each with a quote from the same listing', tools: ['research.read'], model: { work: 'read', data: 'public', prompts: ['research_read'] }, without: 'Rules read the listings. What they leave open is shown as not stated', timeMs: 6 * MIN, tries: 2, log: LOG, onFailure: 'The openings stay as the rules read them, and the reading waits or is left out.' },
  { no: 7, agent: 'matching', when: 'research', steps: ['match'], task: 'Compares each opening with your confirmed record. The score is counted by the program.', input: 'Details of the opening, your confirmed skills and wishes', output: 'A score with its parts, and one sentence for the best ten', tools: ['research.match', 'research.explain'], model: { work: 'explain', data: 'profile', prompts: ['research_explain'] }, without: 'Rules name what matches and what is missing', timeMs: 5 * MIN, tries: 2, log: LOG, onFailure: 'The score stays. Only the sentence is missing.' },
  { no: 8, agent: 'lifecycle', when: 'research', steps: ['duplicates'], task: 'Joins what is surely the same, and offers doubtful pairs to you.', input: 'New openings and your list', output: 'Joined openings that can be undone, and pairs to decide', tools: ['research.duplicates', 'lifecycle.round', 'lifecycle.join', 'research.sort'], model: { work: 'sort', data: 'public', prompts: ['research_sort'] }, without: 'Rules compare company, title, place and words', timeMs: 5 * MIN, tries: 2, log: LOG, onFailure: 'Both openings stay. A model never joins anything.' },
  { no: 9, agent: 'company', when: 'asked', steps: [], task: 'Gathers public facts about a company, each with its source, and keeps the person who wrote a post as a contact when you say so.', input: 'The company of an opening', output: 'Facts with source, for you to accept', tools: ['companies.research', 'companies.brief'], model: { work: 'short', data: 'public', prompts: ['company_brief'] }, without: 'The facts are listed without a summary', timeMs: 2 * MIN, tries: 2, log: LOG, onFailure: 'The page says which source did not answer. Nothing is filled in.' },
  { no: 10, agent: 'risk_check', when: 'research', steps: ['risk'], task: 'Names signs that are worth checking before you answer.', input: 'Text and contact details of the opening', output: 'A level with reasons and quotes', tools: ['research.risk', 'risk.assess'], model: null, without: 'Rules only', timeMs: MIN, tries: 0, log: LOG, onFailure: 'The opening is shown without a level.' },
  { no: 11, agent: 'outreach', when: 'asked', steps: [], task: 'Drafts a message or an email about an opening. You approve and send it.', input: 'The opening, the recipient, your confirmed facts', output: 'A draft that waits for you', tools: ['messages.compose'], model: { work: 'write', data: 'private', prompts: ['message_variants'] }, without: 'Templates write the draft', timeMs: MIN, tries: 2, log: LOG, onFailure: 'A template is used. Nothing is ever sent without you.' },
  { no: 12, agent: 'resume', when: 'asked', steps: [], task: 'Says which resume version fits an opening, and prepares a version for it from confirmed facts.', input: 'The opening and your resume versions', output: 'A recommended version, or a new draft version', tools: ['resume.tailor'], model: { work: 'write', data: 'private', prompts: ['resume_wording'] }, without: 'Rules choose and order your own lines', timeMs: 2 * MIN, tries: 2, log: LOG, onFailure: 'Your versions stay unchanged.' },
  { no: 13, agent: 'report', when: 'research', steps: ['report'], task: 'Writes what was found, what was not covered and what to do next.', input: 'Numbers counted by the program, and titles', output: 'The report, and a short text about it', tools: ['research.report', 'research.words_of_report'], model: { work: 'report', data: 'public', prompts: ['research_report'] }, without: 'The report is written by rules', timeMs: 2 * MIN, tries: 2, log: LOG, onFailure: 'The report of the rules stands alone.' },
];
export const contractOf = (agent: string): AgentContract | undefined => CONTRACTS.find((c) => c.agent === agent);
