import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { McpTokensTab } from './mcp-tokens';
import { mockApi, renderWithQuery } from '@/test/render';

describe('MCP access tokens form', () => {
  it('defaults to read only, needs a name, and shows a new token once', async () => {
    const calls = mockApi([
      { path: '/mcp-tokens', body: [] },
      { method: 'POST', path: '/mcp-tokens', status: 201, body: { id: 't1', prefix: 'cos_pat_abc', scopes: ['read', 'prepare'], token: 'cos_pat_FIXTURE_raw_token' } },
    ]);
    renderWithQuery(<McpTokensTab />);
    expect(screen.getByLabelText('Scope read')).toBeChecked();
    expect(screen.getByLabelText('Scope prepare')).not.toBeChecked();
    expect(screen.getByLabelText('Scope send_approved')).not.toBeChecked();
    const create = screen.getByRole('button', { name: /Create token/ });
    expect(create).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'FIXTURE laptop' } });
    fireEvent.click(screen.getByLabelText('Scope prepare'));
    expect(create).toBeEnabled();
    fireEvent.click(create);
    const dialog = await screen.findByRole('dialog', { name: 'Copy your token now' });
    expect(within(dialog).getByTestId('new-token')).toHaveTextContent('cos_pat_FIXTURE_raw_token');
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ name: 'FIXTURE laptop', scopes: ['read', 'prepare'], expiresInDays: 90 });
    fireEvent.click(within(dialog).getByRole('button', { name: 'I have copied it' }));
    await waitFor(() => expect(screen.queryByTestId('new-token')).toBeNull());
    expect(screen.queryByText('cos_pat_FIXTURE_raw_token')).toBeNull();
  });

  it('lists tokens without their secret and offers revoke only for active ones', async () => {
    const future = new Date(Date.now() + 86400000).toISOString();
    mockApi([{ path: '/mcp-tokens', body: [
      { _id: 'a', name: 'Active', prefix: 'cos_pat_aaa', scopes: ['read'], expiresAt: future },
      { _id: 'b', name: 'Old', prefix: 'cos_pat_bbb', scopes: ['read'], expiresAt: future, revokedAt: future },
    ] }]);
    renderWithQuery(<McpTokensTab />);
    expect(await screen.findByRole('button', { name: 'Revoke Active' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Revoke Old' })).toBeNull();
    expect(screen.getByText('revoked')).toBeInTheDocument();
  });
});
