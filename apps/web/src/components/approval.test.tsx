import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApprovalDialog, PayloadView } from './approval';
import { mockApi, renderWithQuery } from '@/test/render';

const approval = { id: 'a1', tier: 'external', platform: 'gmail', target: 'recruiter@example.com', requestedBy: 'ai', summary: 'Send an email to recruiter@example.com', payload: { to: 'recruiter@example.com', subject: 'Hello', body: '<img src=x onerror=alert(1)>Hi' } };

describe('approval components', () => {
  it('shows the exact payload as text, never as HTML', () => {
    const { container } = renderWithQuery(<PayloadView payload={approval.payload} />);
    expect(screen.getByText('<img src=x onerror=alert(1)>Hi')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
  });

  it('approving posts the decision and hands back the one-time code', async () => {
    const calls = mockApi([{ method: 'POST', path: '/approvals/a1/decision', status: 201, body: { status: 'approved', approvalToken: 'one-time-code' } }]);
    const onApproved = vi.fn();
    renderWithQuery(<ApprovalDialog approval={approval} onClose={() => {}} onApproved={onApproved} />);
    expect(screen.getByText('requested by ai')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Approve and run/ }));
    await waitFor(() => expect(onApproved).toHaveBeenCalledWith('one-time-code'));
    expect(calls[0].body).toEqual({ approve: true });
  });

  it('rejecting sends approve:false and never calls onApproved', async () => {
    const calls = mockApi([{ method: 'POST', path: '/approvals/a1/decision', status: 201, body: { status: 'rejected' } }]);
    const onApproved = vi.fn();
    const onClose = vi.fn();
    renderWithQuery(<ApprovalDialog approval={approval} onClose={onClose} onApproved={onApproved} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(calls[0].body).toEqual({ approve: false });
    expect(onApproved).not.toHaveBeenCalled();
  });
});
