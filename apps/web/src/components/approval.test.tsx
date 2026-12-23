import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApprovalDialog, PayloadView } from './approval';
import { mockApi, renderWithQuery } from '@/test/render';

const approval = { id: 'a1', tier: 'external', platform: 'gmail', target: 'recruiter@example.com', requestedBy: 'ai', summary: 'Send an email to recruiter@example.com', payload: { to: 'recruiter@example.com', subject: 'Hello', body: '<img src=x onerror=alert(1)>Hi' } };
const detail = { path: '/approvals/a1', body: { ...approval, status: 'pending', expiresAt: null, detail: { kind: 'Email', tone: 'blue', title: 'Send an email', exactAction: 'Send one email', destination: 'recruiter@example.com', account: 'me@example.com', how: 'Gmail', content: { subject: 'Hello', body: 'Hi' }, shared: ['name'], attachments: [], expected: 'The email is sent', approveLabel: 'Send now', blocked: null } } };

describe('approval components', () => {
  it('shows the exact payload as text, never as HTML', () => {
    const { container } = renderWithQuery(<PayloadView payload={approval.payload} />);
    expect(screen.getByText('<img src=x onerror=alert(1)>Hi')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
  });

  it('approving posts the decision and hands back the one-time code', async () => {
    const calls = mockApi([detail, { method: 'POST', path: '/approvals/a1/decision', status: 201, body: { status: 'approved', approvalToken: 'one-time-code' } }]);
    const onApproved = vi.fn();
    renderWithQuery(<ApprovalDialog approval={approval} onClose={() => {}} onApproved={onApproved} />);
    expect(await screen.findByText(/Prepared by an AI assistant/i)).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Send now' }));
    await waitFor(() => expect(onApproved).toHaveBeenCalledWith('one-time-code', expect.objectContaining({ id: 'a1' })));
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ approve: true });
  });

  it('rejecting sends approve:false and never calls onApproved', async () => {
    const calls = mockApi([detail, { method: 'POST', path: '/approvals/a1/decision', status: 201, body: { status: 'rejected' } }]);
    const onApproved = vi.fn();
    const onClose = vi.fn();
    renderWithQuery(<ApprovalDialog approval={approval} onClose={onClose} onApproved={onApproved} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ approve: false });
    expect(onApproved).not.toHaveBeenCalled();
  });

  it('cannot be approved before its content is on the screen', async () => {
    const calls = mockApi([detail, { method: 'POST', path: '/approvals/a1/decision', status: 201, body: { status: 'approved', approvalToken: 'one-time-code' } }]);
    const onApproved = vi.fn();
    renderWithQuery(<ApprovalDialog approval={{ id: 'a1' }} onClose={() => {}} onApproved={onApproved} />);
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
    fireEvent.click(await screen.findByRole('button', { name: 'Send now' }));
    await waitFor(() => expect(onApproved).toHaveBeenCalledWith('one-time-code', expect.objectContaining({ payload: approval.payload })));
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
  });

  it('says it when the content does not load, and still cannot be approved', async () => {
    mockApi([{ path: '/approvals/a1', status: 404, body: { message: 'Approval not found' } }]);
    renderWithQuery(<ApprovalDialog approval={{ id: 'a1' }} onClose={() => {}} onApproved={() => {}} />);
    await screen.findByText(/Approval not found/);
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
  });
});
