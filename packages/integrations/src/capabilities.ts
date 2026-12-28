/**
 * Capability matrix: what CareerOS can honestly do on each platform, and by which method.
 *
 * Methods, in order of preference (the Application Assistant picks the first available):
 *   A official_api   — the platform's documented API, with your credentials
 *   B mcp_tool       — a verified MCP tool from the platform's official server
 *   C assisted       — CareerOS opens the real page and prefills fields; YOU click Submit
 *   D manual         — CareerOS prepares everything and opens the link; you apply yourself
 * "none" means the action is not available at all for that platform.
 */
export type Method = 'official_api' | 'mcp_tool' | 'assisted' | 'manual' | 'none';

export interface PlatformCapability {
  key: string;
  label: string;
  /** How CareerOS can find jobs here. */
  discover: Method;
  /** How an application can be made. */
  apply: Method;
  /** How a message to a recruiter/client can be sent. */
  message: Method;
  /** How an email can be sent (Gmail with your approval, or opening your mail client). */
  email: Method;
  /** Whether the assisted browser may prefill a form. Never on LinkedIn, Naukri or Indeed. */
  assistedFill: boolean;
  /** Honest note shown in the UI. */
  note: string;
  /** Official MCP server, if one exists (verified by CareerOS before use). */
  officialMcp?: { url: string | null; auth: 'none' | 'oauth'; status: 'verified' | 'needs_verification' };
}

export const PLATFORM_CAPABILITIES: PlatformCapability[] = [
  { key: 'linkedin', label: 'LinkedIn', discover: 'manual', apply: 'manual', message: 'manual', email: 'manual', assistedFill: false, note: 'No official job-seeker API or MCP. CareerOS builds searches, drafts messages and tracks what you do; you apply and send on LinkedIn yourself. No scraping, no stored password.' },
  { key: 'naukri', label: 'Naukri', discover: 'manual', apply: 'manual', message: 'manual', email: 'manual', assistedFill: false, note: 'No official public API or MCP. Assisted mode: saved searches, pasted posts, drafts and tracking.' },
  { key: 'indeed', label: 'Indeed', discover: 'mcp_tool', apply: 'manual', message: 'none', email: 'manual', assistedFill: false, note: 'Official Indeed MCP (OAuth, beta) offers job search and job details. Applying stays on Indeed.', officialMcp: { url: 'https://mcp.indeed.com/claude/mcp', auth: 'oauth', status: 'needs_verification' } },
  { key: 'dice', label: 'Dice', discover: 'mcp_tool', apply: 'manual', message: 'none', email: 'manual', assistedFill: false, note: 'Official Dice MCP (no sign-in) for search. Apply on Dice.', officialMcp: { url: 'https://mcp.dice.com/mcp', auth: 'none', status: 'needs_verification' } },
  { key: 'upwork', label: 'Upwork', discover: 'mcp_tool', apply: 'mcp_tool', message: 'mcp_tool', email: 'none', assistedFill: false, note: 'Official Upwork MCP (OAuth 2.1 with your Upwork account). Endpoint and sign-in metadata checked; its tools are listed only after you sign in. Proposals and messages only through tools CareerOS has verified, each one approved by you.', officialMcp: { url: 'https://mcp.upwork.com/mcp', auth: 'oauth', status: 'needs_verification' } },
  { key: 'freelancer', label: 'Freelancer.com', discover: 'official_api', apply: 'manual', message: 'manual', email: 'none', assistedFill: false, note: 'Official Freelancer.com API with your own access token finds projects. You bid and write to clients on Freelancer.com yourself.' },
  { key: 'wellfound', label: 'Wellfound', discover: 'manual', apply: 'manual', message: 'manual', email: 'manual', assistedFill: false, note: 'No public API. Assisted mode with drafts and tracking.' },
  { key: 'greenhouse', label: 'Greenhouse (company boards)', discover: 'official_api', apply: 'assisted', message: 'none', email: 'official_api', assistedFill: true, note: 'Public Job Board API for reading. Submitting through the API needs the employer’s key, so CareerOS uses assisted fill on the company page and you click Submit.' },
  { key: 'lever', label: 'Lever (company boards)', discover: 'official_api', apply: 'assisted', message: 'none', email: 'official_api', assistedFill: true, note: 'Public Postings API for reading; assisted fill on the company’s Lever page.' },
  { key: 'ashby', label: 'Ashby (company boards)', discover: 'official_api', apply: 'assisted', message: 'none', email: 'official_api', assistedFill: true, note: 'Public job board API for reading; assisted fill on the company’s page.' },
  { key: 'workable', label: 'Workable (company boards)', discover: 'official_api', apply: 'assisted', message: 'none', email: 'official_api', assistedFill: true, note: 'Public widget API for reading; assisted fill on apply.workable.com.' },
  { key: 'smartrecruiters', label: 'SmartRecruiters', discover: 'official_api', apply: 'assisted', message: 'none', email: 'official_api', assistedFill: true, note: 'Public Posting API for reading; assisted fill on the company page.' },
  { key: 'recruitee', label: 'Recruitee', discover: 'official_api', apply: 'assisted', message: 'none', email: 'official_api', assistedFill: true, note: 'Public careers-site API for reading; assisted fill on the company page.' },
  { key: 'company_site', label: 'Company careers page', discover: 'official_api', apply: 'assisted', message: 'none', email: 'official_api', assistedFill: false, note: 'Reads schema.org job data the employer publishes. Unknown forms are not prefilled: CareerOS prepares everything and opens the page.' },
  { key: 'email', label: 'Email to recruiter', discover: 'none', apply: 'official_api', message: 'none', email: 'official_api', assistedFill: false, note: 'Gmail API (your OAuth, approval per email) or open in your mail client. Only addresses you entered or that a public posting shows.' },
  { key: 'remote_boards', label: 'Remote job boards (Remotive, Remote OK, Himalayas, Jobicy, Arbeitnow, WWR)', discover: 'official_api', apply: 'manual', message: 'none', email: 'manual', assistedFill: false, note: 'Read-only public APIs/feeds. Applying happens on the employer’s page linked from the listing.' },
  { key: 'aggregators', label: 'Aggregators (Adzuna, Jooble, The Muse, Findwork, Reed, USAJobs)', discover: 'official_api', apply: 'manual', message: 'none', email: 'manual', assistedFill: false, note: 'Search APIs with your free keys; they link to the original posting.' },
  { key: 'github', label: 'GitHub', discover: 'none', apply: 'none', message: 'none', email: 'none', assistedFill: false, note: 'Read your repositories. Portfolio changes are published only as a pull request you approve.' },
];

export const CAPABILITY_MAP = new Map(PLATFORM_CAPABILITIES.map((c) => [c.key, c]));

const ATS_HOST: Array<[RegExp, string]> = [
  [/greenhouse\.io$/, 'greenhouse'],
  [/lever\.co$/, 'lever'],
  [/ashbyhq\.com$/, 'ashby'],
  [/workable\.com$/, 'workable'],
  [/smartrecruiters\.com$/, 'smartrecruiters'],
  [/recruitee\.com$/, 'recruitee'],
  [/linkedin\.com$/, 'linkedin'],
  [/naukri\.com$/, 'naukri'],
  [/indeed\.[a-z.]+$/, 'indeed'],
  [/dice\.com$/, 'dice'],
  [/upwork\.com$/, 'upwork'],
  [/freelancer\.com$/, 'freelancer'],
  [/wellfound\.com$|angel\.co$/, 'wellfound'],
];

/** Which platform an apply URL belongs to (by host). Unknown hosts are company sites. */
export function platformForUrl(url: string | null | undefined): string {
  if (!url) return 'company_site';
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return 'company_site';
  }
  return ATS_HOST.find(([re]) => re.test(host))?.[1] ?? 'company_site';
}

export interface ApplyPlan {
  platform: PlatformCapability;
  method: Exclude<Method, 'none'>;
  letter: 'A' | 'B' | 'C' | 'D';
  why: string;
}

/**
 * Choose the application method A→D for a job. `available` lists what is actually connected
 * right now (e.g. an MCP server that passed verification). Nothing is ever chosen just because
 * it would be convenient: if no verified channel exists, the answer is D (manual).
 */
export function chooseApplyMethod(applyUrl: string | null, available: { officialApi?: boolean; mcpToolVerified?: boolean; email?: string | null; gmailConnected?: boolean } = {}): ApplyPlan {
  const key = platformForUrl(applyUrl);
  const platform = CAPABILITY_MAP.get(key) ?? CAPABILITY_MAP.get('company_site')!;
  if (platform.apply === 'official_api' && available.officialApi) return { platform, method: 'official_api', letter: 'A', why: `${platform.label} has an official application API and it is connected.` };
  if (platform.apply === 'mcp_tool' && available.mcpToolVerified) return { platform, method: 'mcp_tool', letter: 'B', why: `${platform.label}'s official MCP server is connected and its apply tool is verified. You approve before it runs.` };
  // A company form is what the employer asked for, so it wins over an email address found in the text.
  if (platform.assistedFill && applyUrl) return { platform, method: 'assisted', letter: 'C', why: `${platform.label} is a company application form. CareerOS can prefill your details in your own browser; you review, attach your resume and click Submit yourself.` };
  const email = CAPABILITY_MAP.get('email')!;
  if (available.email && available.gmailConnected && (key === 'company_site' || !applyUrl)) return { platform: email, method: 'official_api', letter: 'A', why: `The posting asks for applications by email (${available.email}) and Gmail is connected. CareerOS sends exactly the email you approve, through the Gmail API.` };
  if (available.email && (key === 'company_site' || !applyUrl)) return { platform: email, method: 'manual', letter: 'D', why: `The posting gives an application email (${available.email}), but Gmail is not connected. CareerOS prepares the email; send it from your mail client.` };
  return { platform, method: 'manual', letter: 'D', why: `${platform.label}: ${platform.note}` };
}
