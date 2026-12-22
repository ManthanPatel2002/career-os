import { describe, expect, it } from 'vitest';
import { dropRef } from './achievement-editor';

describe('removing evidence', () => {
  it('keeps every number pointing at the right proof', () => {
    const refs = [{ kind: 'link', url: 'https://a.example' }, { kind: 'link', url: 'https://b.example' }, { kind: 'link', url: 'https://c.example' }];
    const r = dropRef(refs, [{ claim: '1 %', evidenceIndex: 0 }, { claim: '2 %', evidenceIndex: 1 }, { claim: '3 %', evidenceIndex: 2 }, { claim: '4 %', basis: 'told' }], 1);
    expect(r.refs.map((x) => x.url)).toEqual(['https://a.example', 'https://c.example']);
    expect(r.metrics.map((m) => m.evidenceIndex)).toEqual([0, null, 1, undefined]);
  });
});
