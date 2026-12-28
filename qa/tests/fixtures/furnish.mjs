/**
 * Fills the account of a person with one record of every kind, through the server as the pages do it, and gives back a number (id)
 * for each place in an address. With it every page and every route can be opened with something real behind it.
 */
import { deflateSync } from 'node:zlib';
import { until } from './qa.mjs';

export const JOB = { title: 'Full Stack Developer', company: 'qa_opportunity_001 Labs', location: 'Ahmedabad, Gujarat', description: 'We need a full stack developer with React, Node.js, TypeScript and MongoDB. 3+ years of experience. Build REST APIs. Contact hr@labs.example.com.' };
const crc = (b) => { let c, r = 0xffffffff; for (const x of b) { c = (r ^ x) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; r = (r >>> 8) ^ c; } return (r ^ 0xffffffff) >>> 0; };
/** A real picture without any library. */
export function png(w = 64, h = 64, rgb = [40, 90, 160]) {
  const part = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const body = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(body)); return Buffer.concat([len, body, c]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.concat(Array.from({ length: w }, () => Buffer.from(rgb)))]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))), part('IEND', Buffer.alloc(0))]);
}
export const day = (n = 0) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

export async function profile(me) {
  const add = (b) => me.ok('POST', '/profile/items', b);
  await me.ok('PUT', '/profile', { headline: 'Full stack developer', city: 'Ahmedabad', country: 'India', phone: '+91 98765 43210' });
  const work = await add({ type: 'experience', title: 'Software Developer', organization: 'qa Example Works', startDate: '2021-04', current: true, bullets: ['Built a booking system with React and Node.js for 40 clinics'], skills: ['React.js', 'Node.js'] });
  const skills = [];
  for (const title of ['React.js', 'Node.js', 'TypeScript', 'MongoDB']) skills.push(await add({ type: 'skill', title }));
  const project = await add({ type: 'project', title: 'qa Clinic Booking', description: 'Booking system for clinics', skills: ['React.js'], url: 'https://example.com/qa-booking' });
  const education = await add({ type: 'education', title: 'B.E. Computer Engineering', organization: 'qa Example University', startDate: '2017-06', endDate: '2021-05' });
  const certification = await add({ type: 'certification', title: 'qa Cloud Certificate', organization: 'qa Example Institute' });
  const achievement = await add({ type: 'achievement', title: 'qa Employee of the year' });
  return { work, skills, project, education, certification, achievement };
}

/** One of everything. Takes about two seconds. */
export async function furnish(me) {
  const o = (m, p, b, x) => me.ok(m, p, b, x);
  const id = (r) => String(r?._id ?? r?.id ?? r?.item?._id ?? r?.doc?._id ?? r?.job?._id ?? '');
  const p = await profile(me);
  const x = { item: id(p.work), skill: id(p.skills[0]), education: id(p.education), certification: id(p.certification), project: id(p.project), achievementItem: id(p.achievement) };
  const job = await o('POST', '/jobs/import', JOB); x.job = id(job);
  x.job2 = id(await o('POST', '/jobs/import', { ...JOB, title: 'React Developer', company: 'qa_opportunity_002 Works', location: 'Remote, India', description: `${JOB.description} Remote work from India.` }));
  x.lead = id((await o('POST', '/freelance', { title: 'qa_opportunity_003 web shop', platform: 'direct', description: 'A small web shop with React and Node.js. Budget 500 USD. Four weeks.', url: 'https://example.com/lead' })));
  x.resume = id(await o('POST', '/resumes/versions/from-profile', {}));
  x.achievement = id(await o('POST', '/evidence/achievements', { title: 'qa Faster booking page', action: 'Rewrote the page', result: 'It loads in half the time', date: day(-30) }));
  x.goal = id(await o('POST', '/growth/goals', { title: 'qa Learn system design', targetDate: day(60) }));
  x.learning = id(await o('POST', '/growth/learning', { title: 'qa Course about queues', type: 'course' }));
  x.meeting = id(await o('POST', '/journal/meetings', { title: 'qa Planning', date: day(-1), actions: [{ text: 'Write the plan' }] }));
  x.entry = id(await o('POST', '/journal', { text: 'qa Repaired the export', date: day(-1) }));
  x.review = id(await o('POST', '/journal/reviews', { type: 'self_assessment', from: day(-90), to: day() }));
  x.recruiter = id(await o('POST', '/recruiters', { name: 'qa_recruiter_001', company: JOB.company, email: 'qa_recruiter_001@example.com' }));
  x.contact = id(await o('POST', '/contacts', { name: 'qa_mentor_001', category: 'mentor', company: JOB.company }));
  x.company = id(await o('POST', '/companies', { name: JOB.company }));
  x.company2 = id(await o('POST', '/companies', { name: 'qa_opportunity_002 Works' }));
  x.application = id(await o('POST', `/applications/from-job/${x.job}`, {}));
  x.interview = id(await o('POST', '/interviews', { applicationId: x.application, title: 'qa First talk', at: `${day(3)}T10:00:00.000Z`, scheduledAt: `${day(3)}T10:00:00.000Z` }));
  x.template = (await o('POST', '/templates', { name: 'qa Template', channel: 'email', subject: 'Hello', body: 'Hello {{name}}, this is a qa text.' })).key;
  const picture = await me.upload('/profile/photo', 'qa.png', 'image/png', png(200, 200)); x.picture = picture.body?.key?.key ?? picture.body?.key ?? picture.body?.photo?.key ?? '';
  x.document = id((await me.upload('/career-documents?category=other&title=qa%20note', 'qa-note.txt', 'text/plain', Buffer.from('qa note about work'))).body);
  x.client = id(await o('POST', '/freelance/projects', { title: 'qa Web shop', currency: 'USD', client: 'qa_client_001', clientName: 'qa_client_001' }));
  x.token = id(await o('POST', '/mcp-tokens', { name: 'qa token' }));
  x.captureKey = id(await o('POST', '/capture/keys', {}));
  x.search = id(await o('POST', '/jobs/searches', { name: 'qa search', params: { q: 'react' } }));
  x.rule = id(await o('POST', '/automation/rules', { name: 'qa rule', cron: '0 3 1 1 *', task: 'daily_report' }));
  x.post = id(await o('POST', '/posts', { text: 'We are hiring a React developer in Ahmedabad. 3 years of experience. Send your CV to jobs@tidewell.example. Tidewell Clinic' }));
  x.presence = id(await o('POST', '/presence', { type: 'linkedin_headline' }));
  x.action = String((await o('GET', `/journal/meetings?from=${day(-9)}`))[0].actions[0]._id);
  x.finding = id((await o('POST', `/companies/${x.company}/research`, { topic: 'overview', text: 'qa note', url: 'https://labs.example.com/about' })));
  x.notification = id(await o('POST', '/notifications', { title: 'qa notice' }));
  x.session = id(await o('POST', '/apply/sessions', { jobId: x.job }));
  x.outreach = id(await o('POST', '/messages/drafts', { type: 'recruiter_email', subject: 'qa', body: 'Hello, this is a qa text.', recruiterId: x.recruiter, jobId: x.job }));
  x.portfolio = id(await o('POST', '/portfolio/items', { profileItemId: x.project }));
  x.tailored = id(await o('POST', `/resumes/${x.resume}/tailor`, { jobId: x.job }));
  x.check = id(await o('POST', `/resumes/${x.resume}/check`, {}));
  await o('POST', `/resumes/${x.resume}/approve`, {});
  x.version = 1; x.state = String((await o('GET', `/resumes/${x.resume}/versions`)).states[0].id);
  x.invoice = id(await o('POST', '/freelance/invoices', { projectId: x.client, lines: [{ label: 'qa work', qty: 1, unitPrice: 100 }] }));
  x.prep = id(await o('POST', '/interviews/preps', { interviewId: x.interview }));
  x.letter = id(await o('POST', '/application-documents/cover-letter', { jobId: x.job }));
  x.conversation = (await o('POST', '/agents/chat', { message: 'What is due today?' })).conversationId;
  x.approval = id((await o('POST', '/email/preview', { to: 'qa_recruiter_001@example.com', subject: 'qa', body: 'qa text' }))?.approval) || '';
  x.export = id(await o('POST', `/resumes/${x.resume}/exports`, { format: 'pdf' }));
  await until('The PDF of the resume', async () => ['ready', 'done', 'kept', 'failed'].includes((await o('GET', `/resume-exports/${x.export}`)).state));
  // A research without any source looks only at what is stored already. It asks nobody outside.
  await o('PUT', '/job-sources/remotive', { enabled: true });
  const run = await research(me, { sentence: 'React developer', sources: ['remotive'] });
  x.research = run.id;
  x.saved = (await o('POST', `/research/${run.id}/save`, { name: 'qa saved research' })).id;
  x.server = id(await o('POST', '/mcp/servers', { name: 'qa server', url: 'http://127.0.0.1:4990/mcp', transport: 'streamable_http', acknowledge: true }));
  return x;
}
/** Which record belongs into an address. The longest beginning wins. Null: this route needs its own test. */
export const IDS = {
  '/notifications/:id': 'notification', '/profile/items/:id': 'item', '/experience/:id': 'item', '/skills/:id': 'skill', '/education/:id': 'education', '/certifications/:id': 'certification', '/projects/:id': 'project', '/achievements/:id': 'achievementItem',
  '/evidence/achievements/:id': 'achievement', '/growth/goals/:id': 'goal', '/growth/learning/:id': 'learning', '/journal/meetings/:id': 'meeting', '/journal/reviews/:id': 'review', '/journal/:id': 'entry', '/jobs/searches/:id': 'search', '/jobs/:id': 'job',
  '/resumes/versions/:id': 'resume', '/resumes/versions/:a': 'resume', '/resumes/:id': 'resume', '/profile/pictures/:key': 'picture', '/resume-exports/:id': 'export', '/resume-checks/:id': 'check', '/job-matches/:jobId': 'job', '/posts/:id': 'post', '/contacts/from-job/:id': 'job', '/recruiters/from-job/:id': 'job',
  '/contacts/:id': 'contact', '/recruiters/:id': 'recruiter', '/research/saved/:id': 'saved', '/research/:id': 'research', '/application-documents/:id': 'letter', '/applications/from-job/:jobId': 'job2', '/applications/:id': 'application', '/approvals/:id': 'approval', '/email/pending/:approvalId': 'approval', '/capture/keys/:id': 'captureKey',
  '/companies/:id': 'company', '/interviews/preps/:id': 'prep', '/interviews/:id': 'interview', '/freelance/projects/:id': 'client', '/freelance/invoices/:id': 'invoice', '/freelance/:id': 'lead', '/outreach/:id': 'outreach', '/messages/drafts/:id': 'outreach', '/portfolio/items/:id': 'portfolio', '/portfolio/for-job/:jobId': 'job', '/presence/:id': 'presence',
  '/agents/conversations/:id': 'conversation', '/automation/rules/:id': 'rule', '/mcp/servers/:id': 'server', '/apply/sessions/:id': 'session', '/job-status/:jobId': 'job', '/templates/:id': 'template', '/templates/:key': 'template', '/career-documents/:id': 'document', '/mcp-tokens/:id': 'token', '/library/:kind/:id': 'resume',
};
const REST = { actionId: 'action', noteId: 'finding', n: 'version', state: 'state', version: 'version', b: 'resume', item: 'item' };
export function fill(path, x) {
  const base = Object.keys(IDS).filter((k) => path === k || path.startsWith(`${k}/`)).sort((a, b) => b.length - a.length)[0];
  if (!base) return null;
  let missing = false;
  const out = path.replace(base, base.replace('/:kind', '/resume').replace(/:\w+/, () => x[IDS[base]] ?? ((missing = true), ''))).replace(/:(\w+)/g, (_m, k) => x[REST[k]] ?? ((missing = true), ''));
  return missing ? null : out;
}
/** Starts a research with the stand-in world and waits for its end. */
export async function research(me, body, { ms = 60_000 } = {}) {
  const r = await me.ok('POST', '/research', body);
  return until('The research', async () => { const x = await me.ok('GET', `/research/${r.id}`); return x.status !== 'running' ? x : null; }, { ms });
}
/** The openings the stand-in job sites have: { site: { jobs } }. */
export const opening = (id, more = {}) => ({ id: String(id), title: 'React Developer', company: `qa_opportunity_${String(id).padStart(3, '0')}`, place: 'India', hours: 3, text: 'We are a small team. You work with React and Node.js every day and build APIs. Requirements: 3+ years of experience with React, Node.js and MongoDB.', ...more });
export { until };

/** A client project, an invoice over 100 and one that is marked as sent. */
export const project = async (me, more = {}) => (await me.ok('POST', '/freelance/projects', { title: 'qa Web shop', clientName: 'qa_client_001', currency: 'USD', price: 1000, ...more }))._id;
export const invoice = (me, projectId, more = {}) => me.ok('POST', '/freelance/invoices', { projectId, lines: [{ label: 'Work', qty: 1, unitPrice: 100 }], ...more });
export const sent = async (me, projectId, more) => { const i = await invoice(me, projectId, more); await me.ok('POST', `/freelance/invoices/${i._id}/sent`, { on: day(), confirmSentByUser: true }); return i; };
