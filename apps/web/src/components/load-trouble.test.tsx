import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useApi } from '@/lib/hooks';
import { mockApi, renderWithQuery } from '@/test/render';
import { LoadTrouble } from './load-trouble';
import { ErrorBox } from './ui';

const Silent = () => <p>{useApi<string[]>(['a'], '/a').data?.join(', ') ?? 'No entries yet'}</p>;
const Loud = () => {
  const q = useApi(['b'], '/b');
  return q.isError ? <ErrorBox error={q.error} back={{ href: '/things', label: 'All things' }} retry={() => q.refetch()} /> : null;
};

describe('a part of the page that did not load', () => {
  it('is said once at the top, and goes away when it loads after all', async () => {
    const routes = [{ path: '/a', status: 400, body: { message: 'FIXTURE went wrong' } }] as any[];
    mockApi(routes);
    renderWithQuery(<><LoadTrouble /><Silent /></>);
    expect(await screen.findByRole('alert')).toHaveTextContent('A part of this page did not load, so it can look emptier than it is. FIXTURE went wrong');
    routes[0] = { path: '/a', body: ['one', 'two'] };
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findByText('one, two');
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });
  it('is not said twice when the page shows it itself; a deleted record leads back instead of asking again', async () => {
    mockApi([{ path: '/b', status: 404, body: { message: 'Thing not found' } }]);
    renderWithQuery(<><LoadTrouble /><Loud /></>);
    await screen.findByText('Thing not found. It may have been deleted, or the address is wrong.');
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'All things' })).toHaveAttribute('href', '/things');
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });
});
