import { describe, expect, it } from 'vitest';
import { threadState, type ThreadFacts } from './threads';

const now = new Date('2026-12-22T10:00:00Z');
const end = new Date('2026-12-22T23:59:59Z');
const ago = (d: number) => new Date(+now - d * 86400_000);
const state = (t: Partial<ThreadFacts>) => threadState({ last: null, handledAt: null, followUpAt: null, applicationStatus: null, doNotContact: false, ...t }, now, end);

describe('state of a conversation', () => {
  it('waits for the user when the other person wrote last', () => {
    expect(state({ last: { own: false, at: ago(2) } })).toBe('needs_reply');
    expect(state({ last: { own: false, at: ago(2) }, followUpAt: ago(1) })).toBe('needs_reply');
    expect(state({ last: { own: false, at: ago(90) } })).toBe('done');
  });
  it('lets go once the user marked it, until a new message comes', () => {
    expect(state({ last: { own: false, at: ago(2) }, handledAt: ago(1) })).toBe('done');
    expect(state({ last: { own: false, at: ago(1) }, handledAt: ago(2) })).toBe('needs_reply');
  });
  it('is due on the planned day and waiting before it', () => {
    const last = { own: true, at: ago(7) };
    expect(state({ last, followUpAt: new Date('2026-12-22T20:00:00Z') })).toBe('follow_up');
    expect(state({ last, followUpAt: new Date('2026-12-23T01:00:00Z') })).toBe('waiting');
    expect(state({ followUpAt: ago(1) })).toBe('follow_up');
    expect(state({ last: { own: true, at: ago(60) } })).toBe('done');
  });
  it('asks nothing after a rejection or for someone not to be contacted', () => {
    expect(state({ last: { own: false, at: ago(1) }, applicationStatus: 'rejected' })).toBe('done');
    expect(state({ followUpAt: ago(1), doNotContact: true })).toBe('done');
  });
});
