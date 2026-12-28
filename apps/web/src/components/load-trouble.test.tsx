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
  it('keeps the page and what is typed when only a refresh fails', async () => {
    const routes = [{ path: '/b', body: ['one'] }] as any[];
    mockApi(routes);
    const Page = () => {
      const q = useApi<string[]>(['b'], '/b');
      return q.isError ? <ErrorBox error={q.error} /> : q.data ? <><p>{q.data.join()}</p><input aria-label="Text" /><button type="button" onClick={() => void q.refetch()}>Again</button></> : null;
    };
    renderWithQuery(<><LoadTrouble /><Page /></>);
    fireEvent.change(await screen.findByLabelText('Text'), { target: { value: 'typed' } });
    routes[0] = { path: '/b', status: 502, body: null };
    fireEvent.click(screen.getByRole('button', { name: 'Again' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This page could not be refreshed, so it can be out of date. CareerOS does not answer.');
    expect(screen.getByLabelText('Text')).toHaveValue('typed');
    // A clear answer is shown: the record is gone.
    routes[0] = { path: '/b', status: 404, body: { message: 'Thing not found' } };
    fireEvent.click(screen.getByRole('button', { name: 'Again' }));
    await screen.findByText(/^Thing not found/);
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
  it('a complete sentence of the server is shown as it is', async () => {
    mockApi([{ path: '/b', status: 404, body: { message: 'This resume was not made for a job.' } }]);
    renderWithQuery(<Loud />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/^This resume was not made for a job\.All things$/);
  });
});
