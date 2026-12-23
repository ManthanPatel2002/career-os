import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dayWritten, hideContacts, knownFacts, quoteStands, readPost, withAi } from './posts';
import { assessRisk } from './post-risk';
import { findSame, sameOpening, type OpeningLike } from './post-same';
// @ts-expect-error a plain script
import { measure, parseSet, flat, NOW } from '../scripts/measure-posts.mjs';

const now = new Date('2026-12-23T06:00:00Z');
const read = (t: string) => readPost(t, { now });
const one = (t: string) => read(t).openings[0]!;

describe('the owner’s five example posts', () => {
  it('reads a MERN post in full', () => {
    const r = read('We are hiring MERN Stack Developers. Remote India. 2+ years experience. Send resume to hr@example.com.');
    const o = r.openings[0]!;
    expect(r).toMatchObject({ kind: 'opening', sure: 'high' });
    expect(o.title!.value).toBe('MERN Stack Developer');
    expect(o.skills!.value).toEqual(['Express.js', 'MongoDB', 'Node.js', 'React.js']);
    expect(o.years!.value).toEqual({ min: 2, max: null });
    expect(o.work!.value).toBe('remote');
    expect(o.remoteFrom!.value).toBe('India');
    expect(r.publisher.email!.value).toBe('hr@example.com');
    expect([o.company, o.pay, o.deadline, r.publisher.phone]).toEqual([null, null, null, null]);
  });
  it('knows a freelance project, its length and “DM me”', () => {
    const r = read('Looking for a React developer for a freelance project. Three months contract. DM me.');
    expect(r.kind).toBe('project');
    expect(r.openings[0]).toMatchObject({ title: { value: 'React developer' }, employment: { value: 'freelance' }, duration: { value: '3 months' } });
    expect(r.publisher.how!.value).toEqual(['dm']);
  });
  it('keeps the dot of Node.js and sees the founder', () => {
    const r = read('My startup is hiring a Node.js developer. Remote opportunity. Contact me on email.');
    expect(r.openings[0]!.title!.value).toBe('Node.js developer');
    expect(r.publisher).toMatchObject({ type: { value: 'founder' }, email: null, how: { value: ['email'] } });
    expect(r.tags).toContain('startup');
  });
  it('reads freshers and experienced as zero years and more', () => {
    const o = one('Urgently hiring full-stack developers. Ahmedabad preferred. Freshers and experienced candidates can apply.');
    expect(o).toMatchObject({ title: { value: 'Full-stack developer' }, places: { value: ['Ahmedabad'] }, years: { value: { min: 0, max: null } }, preferred: null });
  });
  it('reads a short project post', () => {
    const r = read('Need a freelance backend developer with Node.js, PostgreSQL and Redis experience.');
    expect(r).toMatchObject({ kind: 'project', openings: [{ title: { value: 'Backend developer' }, skills: { value: ['Node.js', 'PostgreSQL', 'Redis'] } }] });
  });
});

describe('what is not an opening', () => {
  it.each([
    ['I am looking for a new job as a React developer', 'not_opening'], ['Hiring is broken. Here are 5 lessons I learned from 100 interviews.', 'not_opening'], ['UPDATE: position closed', 'closed'], ['We are not hiring at the moment, but follow our page.', 'not_opening'],
    ['We are hiring! DM me for details.', 'unclear'], ['[For Hire] Web developer, 7 years experience, $40/hr. DM me.', 'not_opening'],
  ])('%s', (text, kind) => expect(read(text).kind).toBe(kind));
});

describe('several roles in one post', () => {
  it('gives each role its own opening, with only its own details', () => {
    const r = read('We are hiring in Pune:\n- React Developer (3+ years, ₹12-15 LPA)\n- QA Engineer (1+ years)\nMail jobs@example.com');
    expect(r.openings.map((o) => o.title!.value)).toEqual(['React Developer', 'QA Engineer']);
    expect(r.openings.map((o) => o.years!.value.min)).toEqual([3, 1]);
    expect(r.openings[0]!.pay!.value.max).toBe(1_500_000);
    expect(r.openings[1]!.pay).toBeNull();
    expect(r.openings.every((o) => o.places!.value[0] === 'Pune')).toBe(true);
  });
});

describe('values and quotes', () => {
  it('every quote of the build set stands in its post', () => {
    for (const p of parseSet(readFileSync(`${__dirname}/../test-data/posts/build.txt`, 'utf8'))) {
      const r = readPost(p.text, { now });
      const facts = [...Object.values(r.publisher), ...r.openings.flatMap((o) => Object.values(o))].filter((f): f is { quote: string } => !!f && typeof f === 'object' && 'quote' in f && !!f.quote);
      for (const f of [...facts, ...r.reasons.filter((x) => x.quote)]) expect(quoteStands(p.text, f.quote), `${p.id}: ${f.quote}`).toBe(true);
    }
  });
  it('does not take pay for a phone number, or a salary range for one', () => expect(read('Hiring sales officers in Nashik. Salary 15000-20000. Bike needed.').publisher.phone).toBeNull());
  it('reads fancy letters', () => expect(one('𝗪𝗲 𝗮𝗿𝗲 𝗵𝗶𝗿𝗶𝗻𝗴 𝗮 𝗦𝗲𝗻𝗶𝗼𝗿 𝗥𝗲𝗮𝗰𝘁 𝗗𝗲𝘃𝗲𝗹𝗼𝗽𝗲𝗿!').title!.value).toBe('Senior React Developer'));
  it('reads days with and without a year', () => {
    expect(['10 January 2027', 'Jan 5', '31 Dec', 'Friday', 'soon'].map((s) => dayWritten(s, now))).toEqual(['2027-01-10', '2027-01-05', '2026-12-31', '2026-12-25', null]);
  });
  it('counts what is known', () => expect(knownFacts(one('Need a freelance backend developer with Node.js, PostgreSQL and Redis experience.')).known).toEqual(['title', 'skills', 'employment']));
  it('stays quick on hostile text', () => {
    const from = Date.now();
    for (const t of ['A'.repeat(20000), 'hiring '.repeat(3000), 'a.b@'.repeat(5000), '1 2 '.repeat(5000)]) read(t);
    expect(Date.now() - from).toBeLessThan(5000);
  });
});

describe('accuracy on the posts used for building', () => {
  const m = measure(parseSet(readFileSync(`${__dirname}/../test-data/posts/build.txt`, 'utf8')), (t: string) => flat(readPost(t, { now: NOW })));
  it('does not fall behind', () => {
    expect(m.kindRight).toBeGreaterThanOrEqual(118);
    expect(m.notAsReal).toBe(0);
    for (const f of Object.values(m.fields) as Array<{ invented: number; wrong: number }>) expect(f.invented + f.wrong).toBeLessThanOrEqual(2);
  });
});

describe('what a model adds', () => {
  const text = 'We are hiring a wizard for our growing bakery chain. You know sourdough. Write to us.';
  it('counts only with a quote that stands in the post', () => {
    const base = read('Hiring a Baker. Our shop sits near the old harbour of Fogwich.');
    const { reading, used, refused } = withAi(base, { openings: [{ title: { value: 'Baker', quote: 'Hiring a Baker' }, place: { value: 'Fogwich', quote: 'the old harbour of Fogwich' }, pay: { value: '50000 EUR', quote: 'pays 50000 EUR' }, company: { value: 'Bread Ltd', quote: 'Our shop' } }] }, 'Hiring a Baker. Our shop sits near the old harbour of Fogwich.');
    expect(reading.openings[0]).toMatchObject({ places: { value: ['Fogwich'], by: 'ai' }, pay: null, company: null });
    expect([used, refused]).toEqual([1, 2]);
  });
  it('cannot put a post into the list alone, nor change a clear reading', () => {
    expect(withAi(read(text), { kind: 'opening', kindQuote: 'We are hiring a wizard' }, text).reading.kind).toBe('unclear');
    const closed = 'UPDATE: position closed. React developer in Pune.';
    expect(withAi(read(closed), { kind: 'opening', kindQuote: 'position closed' }, closed).reading.kind).toBe('closed');
  });
  it('hides contacts before a post leaves', () => expect(hideContacts('Mail hr@example.com or +91 90000 00011, https://www.linkedin.com/in/asha. 5-8 years, 10 - 14 LPA')).toBe('Mail [email] or [phone], [profile link] 5-8 years, 10 - 14 LPA'));
});

describe('risk', () => {
  const level = (text: string, more = {}) => assessRisk({ text, company: 'Bluefin', ...more });
  it('needs a reason for every level, and quotes it', () => {
    expect(level('We are hiring a nurse. Apply on our site.')).toEqual({ level: 'low', reasons: [] });
    expect(level('Registration fee of Rs 999 must be paid first.')).toMatchObject({ level: 'high', reasons: [{ key: 'payment', quote: 'Registration fee of Rs 999 must be paid first.' }] });
    expect(level('Share your Aadhaar card and bank details to get the offer.').level).toBe('high');
    expect(level('Unlimited income, be your own boss!').level).toBe('suspicious');
    expect(level('We are hiring.', { company: null })).toMatchObject({ level: 'check', reasons: [{ key: 'no_company' }] });
  });
  it('does not warn about a warning', () => expect(level('We never ask for a registration fee. Beware of fake offers.').level).toBe('low'));
  it('sees a name at a free mail service and odd links', () => {
    expect(level('x', { email: 'bluefin.hr@mail.example' }).reasons[0]!.key).toBe('imitation');
    expect(level('x', { email: 'offer@bluefin-careers.example' }).reasons[0]!.key).toBe('imitation');
    expect(level('x', { email: 'jobs@bluefin.example' }).level).toBe('low');
    expect(level('x', { links: ['https://apply-now.xyz/a'] }).level).toBe('suspicious');
  });
  it('calls pay unusual only with ten comparable openings', () => {
    const pay = { min: 6_000_000, max: 6_000_000, currency: 'INR', period: 'year' as const };
    const comparable = Array.from({ length: 10 }, (_, i) => 600_000 + i * 50_000);
    expect(level('x', { pay, comparable: comparable.slice(0, 9) }).level).toBe('low');
    expect(level('x', { pay, comparable }).reasons[0]!.key).toBe('pay_unusual');
    expect(level('x', { pay: { ...pay, min: 1_200_000, max: 1_200_000 }, comparable }).level).toBe('low');
  });
});

describe('the same opening', () => {
  const base: OpeningLike = { id: '1', title: 'React Developer', company: 'Bluefin Labs', places: ['Pune'], text: 'Bluefin Labs is hiring a React Developer in Pune. Two years of experience, TypeScript. Send your CV to jobs@example.com today.', email: 'jobs@example.com', authorName: 'Asha Rao', at: '2026-12-01' };
  const vs = (x: Partial<OpeningLike>) => sameOpening({ ...base, id: undefined, ...x }, base);
  it('joins the same post and calls a later one a repost', () => {
    expect(vs({ urls: [] })).toMatchObject({ relation: 'same', sure: true });
    expect(vs({ at: '2026-12-15' })).toMatchObject({ relation: 'repost', sure: true });
    expect(vs({ authorName: 'Ravi Shah', at: '2026-12-15' })).toMatchObject({ relation: 'same', sure: true });
  });
  it('leaves doubt to you', () => {
    expect(vs({ authorName: null, email: null, text: 'React Developer wanted at Bluefin Labs, Pune. Call us.' })).toMatchObject({ relation: 'same', sure: false });
    expect(vs({ company: 'Other Corp', authorName: 'X Y' })).toMatchObject({ relation: 'similar', sure: false });
  });
  it('keeps other roles and other places apart', () => {
    expect(vs({ title: 'QA Engineer' })).toBeNull();
    expect(vs({ places: ['Delhi'], email: null, authorName: null, text: 'React Developer in Delhi for Bluefin Labs.' })).toBeNull();
    expect(findSame({ ...base, title: 'Nurse' }, [base])).toBeNull();
  });
});

describe('the first line of a forum post', () => {
  it('"company | role | place" is read in its parts', () => {
    const r = readPost('Fogwich Labs | Senior Backend Engineer | Remote (EU) | Full-time | https://fogwich.example.com\n\nWe build tools for small bakeries. You will work with Go and PostgreSQL. $120k-$150k. Email jobs@fogwich.example.com');
    expect(r.kind).toBe('opening');
    expect(r.openings).toHaveLength(1);
    expect(r.openings[0]).toMatchObject({ title: { value: 'Senior Backend Engineer', sure: 'high' }, company: { value: 'Fogwich Labs' }, work: { value: 'remote' }, employment: { value: 'full_time' }, pay: { value: { min: 120000, max: 150000, currency: 'USD' } } });
  });
  it('several roles in one part give several openings', () => {
    const r = readPost('Tidewell (YC S21) | Founding Engineer, Product Designer | San Francisco, CA | ONSITE | Full-time\n\nTidewell makes scheduling simple for clinics.\nApply: https://tidewell.example.com/jobs');
    expect(r.openings.map((o) => [o.title?.value, o.company?.value])).toEqual([['Founding Engineer', 'Tidewell'], ['Product Designer', 'Tidewell']]);
  });
  it('a language is not a company', () => {
    expect(readPost('We are hiring a backend engineer. You will work with Go and PostgreSQL. Send your CV to jobs@fogwich.example.com').openings[0]?.company).toBeNull();
  });
});

describe('the short form of job feeds and forums', () => {
  const first = (text: string) => { const r = readPost(text); const o = r.openings[0]; return [r.kind, o?.title?.value ?? null, o?.company?.value ?? null]; };
  it.each([
    ['💰 $95,000 - $99,000 / yr | 🌍 Remote (USA)\n💼 Payroll Accountant @ Tidewell Clinic\nKey Focus: Healthcare', ['opening', 'Payroll Accountant', 'Tidewell Clinic']],
    ['🎯 Staff Software Engineer (Go), Security Platform (Remote)\n🏢 Fogwich Labs\n\n#RemoteJobs #Hiring #DevOps', ['opening', 'Staff Software Engineer', 'Fogwich Labs']],
    ['Data Engineer - Harbour Mills - Remote\nConnecting people with opportunities #DevJobs', ['opening', 'Data Engineer', 'Harbour Mills']],
    ['Fogwich Labs | Senior Nurse, Night Nurse | Leeds, UK | ONSITE | Full-time\n\nHow we work: Series B, 40 people. Email jobs@fogwich.example.com', ['opening', 'Senior Nurse', 'Fogwich Labs']],
    ['Fogwich Labs (4M teachers) | Product Designer | Remote (EU) | Full-time', ['opening', 'Product Designer', 'Fogwich Labs']],
    ['Fogwich Labs | https://fogwich.example.com/engineer | Multiple roles | Full-time', ['unclear', null, null]],
    ['⚡ Remote Account Manager, Canada at Fogwich for Good.\n✅ Apply here: https://jobs.example.com/1', ['opening', 'Account Manager', 'Fogwich for Good']],
    ['Product Designer · Fogwich · Remote · Full Time https://jobs.example.com/2', ['opening', 'Product Designer', 'Fogwich']],
    ['[Hiring] Commercial Account Executive\nfogwich · Leeds (Remote)\nhttps://jobs.example.com/3', ['opening', 'Commercial Account Executive', 'fogwich']],
    ['Claims Underwriter - Peoria, IL #Hiring #JobOpening', ['opening', 'Claims Underwriter', null]],
    ["We're hiring a Nurse in the Bronx! $20/hr, M-F, with great benefits. hr@example.com", ['opening', 'Nurse', null]],
    ["We're hiring a Structural Engineer!\nMira Fixture\n312-555-0100", ['opening', 'Structural Engineer', null]],
    ['Quiet shop (stealth name) | Barista | Pune | Part-time', ['opening', 'Barista', null]],
    ['🔥 Hiring Alert! | AI Quality Analyst, Turkish Personalization\nRemote contract, $15/hr', ['opening', 'AI Quality Analyst', null]],
  ])('%s', (text, want) => expect(first(text)).toEqual(want));
  it.each([
    'Location: Nagpur, India\nRemote: Yes\nWilling to relocate: Yes\nTechnologies: React Native, Node.js\nI was an engineer at Fogwich Labs.',
    'Well. Got laid off this week. If anyone is looking for a front-end engineer with 12 years of experience, ping me.',
    'If you know of a business that needs an experienced tech leader, I am in search of employment!',
    'We are two software engineers with 11 years behind us, now looking for our next opportunity.',
  ])('is somebody who looks for work: %s', (text) => expect(readPost(text).kind).toBe('not_opening'));
});

it('two rates in one line do not make a yearly pay an hourly one, and a closed post is closed', () => {
  expect(readPost('Fogwich Labs | Software Engineer | REMOTE | Full-time | $76k-98k / $22-27/h').openings[0]!.pay?.value).toMatchObject({ min: 76_000, max: 98_000, period: null });
  expect(readPost('*No longer accepting new applications*\n\nFogwich Labs | Software Engineer | REMOTE | Full-time').kind).toBe('closed');
});

it('advice about recruiting is no opening', () => {
  expect(readPost('AI agents in recruiting work best as coordinators: scheduling interviews and chasing scorecards.\n\nKeep hiring decisions with people.').kind).not.toBe('opening');
});
