import { describe, expect, it } from 'vitest';
import { applyAdvice, wordCount, type AdviceInput } from './apply-advice';
import { applicationQuality, type QualityInput } from './application-quality';
import { keywordDemand } from './keywords';

const base: AdviceInput = {
  channel: 'email', subject: 'Application: Web developer', body: 'Hello', matched: ['React', 'Node.js'], missing: ['Jest'], noticePeriodDays: 30, city: 'Pune',
  job: { title: 'Web developer', company: 'Nimbus', source: 'LinkedIn', city: 'Pune', required: ['React', 'Node.js', 'Jest'], onSite: true },
  project: { name: 'Stockroom', skills: ['React'] },
};
const keys = (x: Partial<AdviceInput>) => applyAdvice({ ...base, ...x }).map((a) => a.key);

describe('tips for an application message', () => {
  it('drops a tip once the draft does what it says', () => {
    expect(keys({})).toEqual(['source', 'company', 'project', 'skills', 'gap', 'notice']);
    expect(keys({ body: 'I saw the Web developer role at Nimbus on LinkedIn. I use React; Stockroom is one example. Notice period: 30 days.' })).toEqual(['gap']);
  });
  it('warns when the draft names a skill the profile does not confirm', () => {
    expect(applyAdvice({ ...base, body: 'I write tests with Jest.' }).find((a) => a.key === 'overclaim')?.text).toContain('Jest');
  });
  it('counts words and keeps email tips out of short notes', () => {
    expect(wordCount('One, two · three\n\n4')).toBe(4);
    expect(keys({ body: 'word '.repeat(160) })).toContain('length');
    expect(keys({ channel: 'linkedin', body: 'word '.repeat(160) })).not.toContain('length');
  });
});

describe('keywords across posts', () => {
  it('counts posts, not mentions, and says what the document has', () => {
    expect(keywordDemand('React and NodeJS', [['React', 'react.js', 'Docker'], ['Node.js', 'React'], ['Docker', 'React']], 3)).toEqual([
      { skill: 'React', posts: 3, has: true },
      { skill: 'Docker', posts: 2, has: false },
      { skill: 'Node.js', posts: 1, has: true },
    ]);
    expect(keywordDemand('x', [])).toEqual([]);
  });
});

describe('checklist of an application sent as a message', () => {
  const q: QualityInput = { job: null, company: 'Nimbus', destinationUrl: 'https://nimbus.example/1', resume: null, coverLetter: null, answers: null, unanswered: null, files: null, profile: { email: 'a@b.c', phone: '1', verifiedSkills: [] }, duplicate: null, confirmations: [] };
  const item = (m: QualityInput['message'], key: string) => applicationQuality({ ...q, message: m }).items.find((x) => x.key === key)!;
  it('checks the address and the attachments instead of a form', () => {
    expect(item({ to: 'jobs@nimbus.example', from: 'post', attached: ['Resume: Main'], note: '' }, 'destination')).toMatchObject({ state: 'pass', detail: 'Goes to jobs@nimbus.example, the address in the job post.' });
    expect(item({ to: 'x@y.z', from: 'typed', attached: [], note: 'Nothing is attached.' }, 'destination').state).toBe('check');
    expect(item({ to: null, from: 'typed', attached: [], note: 'Nothing is attached.' }, 'destination').state).toBe('fail');
    expect(item({ to: 'x@y.z', from: 'typed', attached: [], note: 'Nothing is attached.' }, 'attachments')).toMatchObject({ state: 'check', detail: 'Nothing is attached.' });
  });
});
