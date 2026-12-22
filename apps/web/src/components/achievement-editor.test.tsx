import { describe, expect, it } from 'vitest';
import { sameCall } from '@/lib/hooks';
import { BLANK, dropRef, keepQualitative } from './achievement-editor';
import { goalState } from './goal-card';

describe('removing evidence', () => {
  it('keeps every number pointing at the right proof', () => {
    const refs = [{ kind: 'link', url: 'https://a.example' }, { kind: 'link', url: 'https://b.example' }, { kind: 'link', url: 'https://c.example' }];
    const r = dropRef(refs, [{ claim: '1 %', evidenceIndex: 0 }, { claim: '2 %', evidenceIndex: 1 }, { claim: '3 %', evidenceIndex: 2 }, { claim: '4 %', basis: 'told' }], 1);
    expect(r.refs.map((x) => x.url)).toEqual(['https://a.example', 'https://c.example']);
    expect(r.metrics.map((m) => m.evidenceIndex)).toEqual([0, null, 1, undefined]);
  });
});

describe('leaving a number out', () => {
  it('takes it out of every box and keeps the rest of the words', () => {
    const r = keepQualitative({ ...BLANK, title: 'Cut planning time by 60%', result: 'Planning time fell by 60%.', line: 'Built a sheet. Planning time fell by 60%.', metrics: [{ claim: '60%' }] }, '60%');
    expect(r).toMatchObject({ left: false, form: { title: 'Cut planning time', result: 'Planning time fell.', line: 'Built a sheet. Planning time fell.', metrics: [] } });
  });
});

describe('the state of a goal', () => {
  const g = (status: string, pct: number, state: string) => goalState({ status, progress: { pct }, pace: { state } }).label;
  it('says what is true now', () => {
    expect(g('active', 0, 'on_track')).toBe('Not started');
    expect(g('active', 40, 'on_track')).toBe('On track');
    expect(g('active', 0, 'overdue')).not.toBe('Not started');
    expect(g('achieved', 100, 'on_track')).toBe('Achieved');
  });
});

describe('a double click', () => {
  it('is the same call; other values and files are not', () => {
    expect(sameCall({ a: 1 })).toBe(sameCall({ a: 1 }));
    expect(sameCall({ a: 1 })).not.toBe(sameCall({ a: 2 }));
    expect(sameCall(undefined)).toBe('');
    expect(sameCall({ file: new Blob(['x']) })).toBeNull();
    const loop: any = {}; loop.me = loop;
    expect(sameCall(loop)).toBeNull();
  });
});
