import { api } from './api';

/** One request as the API lists it. `detail` is what it does, in plain words. */
export interface ApprovalDetail {
  kind: string; tone: 'blue' | 'amber' | 'default'; title: string; exactAction: string; destination: string; account: string; how: string;
  content: { subject: string | null; body: string } | null; shared: string[]; attachments: string[]; /** The attached files, as they will be sent. */ files?: Array<{ name: string; exportId: string; version: number | null }>; expected: string; editable: boolean; blocked: string | null; approveLabel: string; sendAt: string | null;
}
export interface Approval {
  id: string; action: string; status: string; tier: string; platform: string | null; target: string | null; summary: string; requestedBy: string; payload: any; createdAt: string; decidedAt?: string | null; expiresAt?: string | null; result?: any; detail: ApprovalDetail;
  /** Set when documents would go to a contact whose opening looks suspicious. */
  caution?: { level: string; label: string; title: string; reasons: string[] } | null;
}

/** Run an approved action, once, with exactly the content that was approved. Returns what to tell the user. */
export async function runApproval(a: Approval, approvalToken: string): Promise<{ message: string; result: any }> {
  const id = a.id;
  const p = a.payload ?? {};
  if (a.action === 'email.send') return { message: `Sent to ${p.to}`, result: await api('/email/send', { body: { approvalId: id, approvalToken, to: p.to, subject: p.subject, body: p.body, attachmentIds: p.attachmentIds ?? [] } }) };
  if (a.action === 'email.schedule') return { message: `Scheduled for ${p.sendAtText}`, result: await api('/email/schedule/confirm', { body: { approvalId: id, approvalToken } }) };
  if (a.action === 'portfolio.open_pr') return { message: 'Pull request opened', result: await api('/portfolio/publish/execute', { body: { approvalId: id, approvalToken } }) };
  if (a.action === 'mcp.call') return { message: `“${p.tool}” ran`, result: await api(`/mcp/servers/${p.serverId}/tools/${encodeURIComponent(p.tool)}/call`, { body: { arguments: p.arguments ?? {}, approvalId: id, approvalToken } }) };
  throw new Error('CareerOS cannot run this action itself. Give the code to the app that asked for it.');
}
export const RUNNABLE = ['email.send', 'email.schedule', 'portfolio.open_pr', 'mcp.call'];
