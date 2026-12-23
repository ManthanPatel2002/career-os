/** One approval request in plain words: what happens, where, with which account, and what leaves CareerOS. */
export interface ApprovalContext {
  gmail: string | null;
  profile: { fullName?: string | null; phone?: string | null; email?: string | null; links?: Record<string, string | null | undefined> } | null;
}
export interface ApprovalDetail {
  kind: string;
  tone: 'blue' | 'amber' | 'default';
  title: string;
  exactAction: string;
  destination: string;
  account: string;
  how: string;
  content: { subject: string | null; body: string } | null;
  shared: string[];
  attachments: string[];
  /** The attached files themselves, to be opened before the decision. */
  files?: Array<{ name: string; exportId: string; version: number | null }>;
  expected: string;
  /** The text can be changed before approving. The old request ends and a new one takes its place. */
  editable: boolean;
  /** Why it cannot run now, when that is known. */
  blocked: string | null;
  /** What the approve button says. */
  approveLabel: string;
  sendAt: string | null;
}

const LINKS: Record<string, string> = { linkedin: 'LinkedIn link', github: 'GitHub link', portfolio: 'portfolio link', website: 'website link' };

/** What of the user's own data stands in a text. */
export function personalDataIn(text: string, p: ApprovalContext['profile']): string[] {
  if (!p) return [];
  const digits = (s: string) => s.replace(/\D/g, '');
  const low = text.toLowerCase();
  return [
    p.fullName && low.includes(p.fullName.toLowerCase()) && 'your name',
    p.phone && digits(p.phone).length >= 7 && digits(text).includes(digits(p.phone).slice(-10)) && 'your phone number',
    p.email && low.includes(p.email.toLowerCase()) && 'your email address',
    ...Object.entries(LINKS).map(([k, label]) => p.links?.[k] && low.includes(String(p.links[k]).toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '')) && `your ${label}`),
  ].filter(Boolean) as string[];
}

export function describeApproval(d: any, ctx: ApprovalContext): ApprovalDetail {
  const p = d.payload ?? {};
  if (d.action === 'email.send' || d.action === 'email.schedule') {
    const later = d.action === 'email.schedule';
    const files: string[] = p.attachments ?? [];
    return {
      kind: later ? 'Send email later' : 'Send email',
      tone: 'blue',
      title: p.subject || 'Email',
      exactAction: `Send 1 email${later ? ` on ${p.sendAtText}` : ''}${p.inThread ? ', as an answer in the same conversation' : ''}`,
      destination: p.to ?? d.target ?? '',
      account: later ? p.from : (ctx.gmail ?? 'your Gmail (not connected)'),
      how: later || ctx.gmail ? 'Gmail API, with your sign-in' : 'Gmail is not connected. Connect it in Accounts first.',
      content: { subject: p.subject ?? null, body: p.body ?? '' },
      shared: ['this text', ...personalDataIn(`${p.subject ?? ''}\n${p.body ?? ''}`, ctx.profile), ...(files.length ? ['the attached documents'] : [])],
      attachments: files,
      files: (p.files ?? []).map((f: any) => ({ name: f.name, exportId: f.exportId, version: f.version ?? null })),
      expected: later ? 'It waits until then. If you change the draft, the attachments or the account, or CareerOS is off at that time, it is not sent and you are asked again.' : 'Gmail confirms the email as sent. It is filed under the contact and the application, with a follow-up a week later.',
      editable: true,
      blocked: !ctx.gmail ? 'Gmail is not connected, so this cannot be sent yet.' : later && ctx.gmail !== p.from ? `You are connected as ${ctx.gmail} now. Edit the email to prepare it for this account.` : null,
      approveLabel: later ? 'Approve & schedule' : 'Approve & send',
      sendAt: p.sendAt ?? null,
    };
  }
  if (d.action === 'mcp.call')
    return {
      kind: 'Run a tool',
      tone: 'amber',
      title: d.summary ?? p.tool,
      exactAction: `Run “${p.tool}” once`,
      destination: d.platform ?? 'a connected MCP server',
      account: `The sign-in saved for ${d.platform ?? 'this server'}`,
      how: 'MCP tool call',
      content: { subject: null, body: JSON.stringify(p.arguments ?? {}, null, 2) },
      shared: Object.keys(p.arguments ?? {}).length ? Object.keys(p.arguments).map((k) => `“${k}”`) : ['no data'],
      attachments: [],
      expected: 'The tool answers once. The answer is shown and written to the MCP log.',
      editable: false,
      blocked: null,
      approveLabel: 'Approve & run',
      sendAt: null,
    };
  if (d.action === 'portfolio.open_pr')
    return {
      kind: 'Publish portfolio',
      tone: 'amber',
      title: p.prTitle ?? d.summary,
      exactAction: 'Open 1 pull request. Nothing is merged.',
      destination: `${p.repo ?? d.target} (${p.path ?? 'file'})`,
      account: 'Your saved GitHub token',
      how: 'GitHub API',
      content: { subject: p.prTitle ?? null, body: p.prBody ?? '' },
      shared: [...(p.added ?? []), ...(p.updated ?? [])].map((x: string) => `“${x}”`),
      attachments: [],
      expected: 'A pull request opens on GitHub. The website changes only when you merge it.',
      editable: false,
      blocked: null,
      approveLabel: 'Approve & open',
      sendAt: null,
    };
  return {
    kind: String(d.action).replace(/[._]/g, ' '),
    tone: 'default',
    title: d.summary ?? d.action,
    exactAction: d.summary ?? d.action,
    destination: d.target ?? 'outside CareerOS',
    account: d.platform ?? 'not named',
    how: d.platform ?? 'not named',
    content: { subject: null, body: typeof p === 'string' ? p : JSON.stringify(p, null, 2) },
    shared: ['the content above'],
    attachments: [],
    expected: 'The result is written to the history.',
    editable: false,
    blocked: null,
    approveLabel: 'Approve',
    sendAt: null,
  };
}
