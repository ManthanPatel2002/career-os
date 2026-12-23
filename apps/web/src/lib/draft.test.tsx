import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mergeDraft, useDraft } from './draft';

describe('a form filled from a record', () => {
  it('keeps what was typed and takes over the rest', () => {
    const base = { notes: '', salary: '10', deep: { a: 1, b: [1] } };
    expect(mergeDraft(base, { ...base, notes: 'typed' }, { notes: '', salary: '12', deep: { a: 2, b: [1, 2] } })).toEqual({ notes: 'typed', salary: '12', deep: { a: 2, b: [1, 2] } });
    expect(mergeDraft(base, { ...base, deep: { a: 1, b: [9] } }, { notes: 'n', salary: '10', deep: { a: 5, b: [1, 2] } })).toEqual({ notes: 'n', salary: '10', deep: { a: 5, b: [9] } });
    // A field you emptied stays empty.
    expect(mergeDraft(base, { ...base, salary: '' }, { ...base, notes: 'x' })).toMatchObject({ salary: '', notes: 'x' });
    // Added and removed fields of a map.
    expect(mergeDraft<Record<string, string>>({ a: '1', b: '2' }, { a: '1', b: '2', mine: 'x' }, { a: '1', c: '3' })).toEqual({ a: '1', c: '3', mine: 'x' });
  });

  it('follows the record when it is read again, and starts anew for another record', () => {
    const { result, rerender } = renderHook(({ data, id }) => useDraft(data, (d) => ({ notes: d.notes, pay: d.pay }), id), { initialProps: { data: undefined as any, id: 'a' } });
    expect(result.current[0]).toBeNull();
    rerender({ data: { notes: '', pay: '1' }, id: 'a' });
    act(() => result.current[1]({ notes: 'typed ', pay: '1' }));
    rerender({ data: { notes: '', pay: '2' }, id: 'a' });
    expect(result.current[0]).toEqual({ notes: 'typed ', pay: '2' });
    // Stored: from now on the server's way of writing it counts.
    act(() => result.current[2]({ notes: 'typed ', pay: '2' }));
    rerender({ data: { notes: 'typed', pay: '2' }, id: 'a' });
    expect(result.current[0]).toEqual({ notes: 'typed', pay: '2' });
    act(() => result.current[1]({ notes: 'more', pay: '2' }));
    rerender({ data: { notes: 'other record', pay: '9' }, id: 'b' });
    expect(result.current[0]).toEqual({ notes: 'other record', pay: '9' });
  });
});
