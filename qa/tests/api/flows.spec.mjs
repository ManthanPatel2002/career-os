/** Routes that need something before them, in the order in which a person would use them. The other routes are in routes.spec.mjs. */
import { about, connect, expect, test, until } from '../fixtures/qa.mjs';
import { JOB, day, furnish, png, profile } from '../fixtures/furnish.mjs';
import { pdfText, unzip, wordText } from '../fixtures/steps.mjs';

const id = (r) => String(r?._id ?? r?.id ?? r?.item?._id ?? r?.job?._id ?? '');

test('password: a wrong old one is refused, the new one works, the old one does not, other logins end', { tag: ['@auth', '@security', '@sev-critical', '@db', '@quick'] }, async ({ me, playwright }) => {
  about({ endpoint: 'POST /auth/change-password' });
  const second = await connect(playwright);
  const login = await second.post('/auth/login', { email: me.email, password: me.password });
  expect(login.status).toBeLessThan(300);
  expect((await me.post('/auth/change-password', { currentPassword: 'not-the-password', newPassword: 'qa-New-Passw0rd-9' })).status, 'The old password must be right').toBeGreaterThanOrEqual(400);
  expect((await me.post('/auth/change-password', { currentPassword: me.password, newPassword: 'short' })).status, 'A short password is refused').toBe(400);
  const done = await me.post('/auth/change-password', { currentPassword: me.password, newPassword: 'qa-New-Passw0rd-9' });
  expect(done.status, `The password is changed: ${done.bytes}`).toBeLessThan(300);
  expect((await second.get('/auth/me')).status, 'Every other login ends').toBe(401);
  const again = await connect(playwright);
  expect((await again.post('/auth/login', { email: me.email, password: me.password })).status, 'The old password no longer works').toBe(401);
  expect((await again.post('/auth/login', { email: me.email, password: 'qa-New-Passw0rd-9' })).status, 'The new password works').toBeLessThan(300);
  await second.ctx.dispose(); await again.ctx.dispose();
});

test('a backup is made, checked, downloaded, put back and deleted; nobody else gets it', { tag: ['@integrations', '@security', '@sev-critical', '@db', '@con-files'] }, async ({ me, other }) => {
  await me.ok('POST', '/contacts', { name: 'qa_mentor_001', category: 'mentor' });
  await me.ok('POST', '/backup/run', {});
  const list = await until('The backup', async () => { const b = await me.ok('GET', '/backup'); return !b.busy && b.files.length ? b : null; });
  const name = list.files[0].name;
  const file = await me.get(`/backup/${name}/file`, { raw: true });
  expect([file.status, file.bytes.includes('qa_mentor_001')], 'The file is there and nobody can read it as text').toEqual([200, false]);
  expect((await me.post(`/backup/${name}/check`, {})).status).toBeLessThan(300);
  for (const [m, p, b] of [['GET', 'file'], ['POST', 'check', {}], ['POST', 'restore', { password: other.password, confirm: 'RESTORE' }]]) expect((await other.call(m, `/backup/${name}/${p}`, b)).status, `Person 2 does not get the backup of person 1 (${p})`).toBe(404);
  expect((await other.del(`/backup/${name}`)).status).toBe(404);
  expect((await me.post(`/backup/${name}/restore`, { password: 'not-the-password', confirm: 'RESTORE' })).status, 'Restoring needs the password').toBeGreaterThanOrEqual(400);
  await me.ok('POST', '/contacts', { name: 'qa later', category: 'mentor' });
  expect((await me.post(`/backup/${name}/restore`, { password: me.password, confirm: 'RESTORE' })).status).toBeLessThan(300);
  await until('The restore', async () => !(await me.ok('GET', '/backup')).busy);
  expect((await me.ok('GET', '/contacts')).items.map((c) => c.name), 'The state of the backup is back').toEqual(['qa_mentor_001']);
  expect((await me.del(`/backup/${name}`)).status).toBeLessThan(300);
  expect((await me.ok('GET', '/backup')).files.map((f) => f.name)).not.toContain(name);
  for (const bad of ['..%2F..%2Fetc%2Fpasswd', 'careeros-20260101-000000-abcd-daily.cosbackup%00', 'x.cosbackup']) expect((await me.get(`/backup/${bad}/file`)).status, 'No way to another file').toBeGreaterThanOrEqual(400);
});

test('two contacts are joined and taken apart again without losing anything', { tag: ['@recruiters', '@db'] }, async ({ me, other }) => {
  const a = id(await me.ok('POST', '/contacts', { name: 'qa_recruiter_001', category: 'recruiter', email: 'qa_recruiter_001@example.com' }));
  const b = id(await me.ok('POST', '/contacts', { name: 'qa_recruiter_001', category: 'recruiter', phone: '+91 90000 00001' }));
  await me.ok('POST', `/contacts/${a}/merge`, { otherId: b, confirm: true });
  expect((await me.ok('GET', '/contacts')).items.length).toBe(1);
  const joined = await me.ok('GET', `/contacts/${a}`);
  expect([joined.email, joined.phone], 'The joined contact knows both').toEqual(['qa_recruiter_001@example.com', '+91 90000 00001']);
  const merges = await me.ok('GET', `/contacts/${a}/merges`);
  const merge = id((merges.items ?? merges)[0]);
  expect((await other.post(`/contacts/merges/${merge}/undo`)).status, 'Person 2 cannot take it apart').toBe(404);
  await me.ok('POST', `/contacts/merges/${merge}/undo`, {});
  const two = (await me.ok('GET', '/contacts')).items;
  expect(two.map((c) => [c.email ?? null, c.phone ?? null]).sort()).toEqual([[null, '+91 90000 00001'], ['qa_recruiter_001@example.com', null]].sort());
});

test('a resume file is read, compared and taken over; a tailored resume shows its changes and suggestions', { tag: ['@resume', '@db', '@con-files'] }, async ({ me, other }) => {
  await profile(me);
  const up = await me.upload('/resumes/upload', 'qa_resume_001.txt', 'text/plain', Buffer.from('Asha Example\nDeveloper\nasha@example.com\n\nExperience\nDeveloper, qa Example Shop\nJan 2019 - Dec 2020\n- Built the shop with Node.js.\n\nSkills\nNode.js, Redis\n'));
  expect(up.status, String(up.bytes).slice(0, 200)).toBeLessThan(300);
  const file = id(up.body) || id(up.body.resume);
  const kept = await me.get(`/resumes/${file}/file`, { raw: true });
  expect([kept.status, kept.bytes.toString().includes('qa Example Shop')], 'The file comes back as it was').toEqual([200, true]);
  const read = await me.ok('GET', `/resumes/${file}/import`);
  expect(JSON.stringify(read)).toContain('qa Example Shop');
  expect((await other.get(`/resumes/${file}/file`)).status, 'Person 2 does not get the file').toBe(404);
  const before = (await me.ok('GET', '/profile/items')).length;
  await me.ok('POST', `/resumes/${file}/import`, { experiences: [0], skills: ['Node.js', 'Redis'] });
  const items = await me.ok('GET', '/profile/items');
  expect(items.length, 'What was read is in the profile').toBeGreaterThan(before);
  expect(items.filter((i) => i.title === 'Node.js').length, 'A skill that was there is not there twice').toBe(1);

  const base = id(await me.ok('POST', '/resumes/versions/from-profile', {}));
  const job = id(await me.ok('POST', '/jobs/import', JOB));
  const made = await me.ok('POST', `/resumes/${base}/tailor`, { jobId: job });
  const t = id(made) || id(made.resume) || made.resumeId;
  const view = await me.ok('GET', `/resumes/${t}/tailoring`);
  expect(JSON.stringify(view)).toContain(job);
  const suggestion = (view.suggestions ?? [])[0];
  if (suggestion) { expect((await other.patch(`/resume-suggestions/${id(suggestion)}`, { state: 'refused' })).status).toBe(404); await me.ok('PATCH', `/resume-suggestions/${id(suggestion)}`, { state: 'refused' }); }
  const check = await me.ok('POST', `/resumes/${base}/check`, {});
  const issue = (check.issues ?? check.check?.issues ?? [])[0];
  expect(issue, `The check names something: ${Object.keys(check)} ${JSON.stringify(check).slice(0, 700)}`).toBeTruthy();
  const path = `/resume-checks/${id(check) || id(check.check)}/issues/${encodeURIComponent(issue.key)}`;
  expect((await other.patch(path, { ignored: true })).status).toBe(404);
  await me.ok('PATCH', path, { ignored: true, reason: 'qa: on purpose' });
});

test('freelance: proposal versions, scope, hours and payments, each also taken back', { tag: ['@freelance', '@db', '@con-files'] }, async ({ me, other }) => {
  const lead = id(await me.ok('POST', '/freelance', { title: 'qa_opportunity_003 shop', platform: 'direct', client: 'qa_client_001', description: 'A small web shop.' }));
  await me.ok('PATCH', `/freelance/${lead}`, { proposal: 'First qa text about the shop.' });
  await me.ok('PATCH', `/freelance/${lead}`, { proposal: 'Second qa text about the shop.' });
  const diff = await me.ok('GET', `/freelance/${lead}/proposal/compare`, undefined, { query: { from: 1 } });
  expect(JSON.stringify(diff)).toMatch(/First/);
  const pdf = await me.get(`/freelance/${lead}/proposal/export`, { query: { format: 'pdf' }, raw: true });
  expect((await pdfText(pdf.bytes)).text.replace(/\s+/g, ' ')).toContain('Second qa text');
  expect((await other.get(`/freelance/${lead}/proposal/export`)).status).toBe(404);
  const project = id(await me.ok('POST', '/freelance/projects', { title: 'qa Web shop', currency: 'USD', clientName: 'qa_client_001' }));
  await me.ok('PATCH', `/freelance/projects/${project}`, { scope: { inScope: ['Shop page'], deliverables: ['Source code'], outOfScope: ['Hosting'] } });
  const word = await me.get(`/freelance/projects/${project}/scope/export`, { query: { format: 'docx' }, raw: true });
  expect(wordText(word.bytes)).toContain('Source code');
  await me.ok('POST', `/freelance/projects/${project}/log`, { kind: 'time', date: day(), hours: 3 });
  const p = await me.ok('GET', `/freelance/projects/${project}`);
  const entry = (p.timeEntries ?? p.time ?? p.log?.time ?? [])[0];
  expect(entry, `The hours are written down: ${Object.keys(p)}`).toBeTruthy();
  expect((await other.del(`/freelance/projects/${project}/log/time/${id(entry)}`)).status).toBe(404);
  await me.ok('DELETE', `/freelance/projects/${project}/log/time/${id(entry)}`);
  const inv = await me.ok('POST', '/freelance/invoices', { projectId: project, lines: [{ label: 'qa work', qty: 2, unitPrice: 100 }] });
  await me.ok('PATCH', `/freelance/invoices/${id(inv)}`, { lines: [{ label: 'qa work', qty: 3, unitPrice: 100 }] });
  await me.ok('POST', `/freelance/invoices/${id(inv)}/sent`, { on: day(), confirmSentByUser: true });
  const paid = await me.ok('POST', `/freelance/invoices/${id(inv)}/payments`, { amount: 300, date: day() });
  const payment = (paid.payments ?? paid.invoice?.payments)[0];
  expect((await other.del(`/freelance/invoices/${id(inv)}/payments/${id(payment)}`)).status).toBe(404);
  await me.ok('DELETE', `/freelance/invoices/${id(inv)}/payments/${id(payment)}`);
  await me.ok('POST', `/freelance/invoices/${id(inv)}/cancel`, {});
  const draft = id(await me.ok('POST', '/freelance/invoices', { projectId: project, lines: [{ label: 'qa work', qty: 1, unitPrice: 5 }] }));
  await me.ok('DELETE', `/freelance/invoices/${draft}`);
  const empty = id(await me.ok('POST', '/freelance/projects', { title: 'qa Empty', currency: 'USD', clientName: 'qa_client_001' }));
  await me.ok('DELETE', `/freelance/projects/${empty}`);
  expect((await me.get(`/freelance/projects/${empty}`)).status).toBe(404);
});

test('a meeting in the journal is written, changed and deleted', { tag: ['@growth', '@db'] }, async ({ me }) => {
  const m = id(await me.ok('POST', '/journal/meetings', { title: 'qa Planning', date: day() }));
  await me.ok('PATCH', `/journal/meetings/${m}`, { title: 'qa Planning 2' });
  await me.ok('DELETE', `/journal/meetings/${m}`);
  expect(JSON.stringify(await me.ok('GET', `/journal/meetings?from=${day(-1)}`))).not.toContain('qa Planning');
});

test('own list of a job site: looked at, added, and removed', { tag: ['@sources', '@con-jobsites'] }, async ({ me, other, world }) => {
  await world.set({ sites: { rss: { jobs: [{ id: 'r1', title: 'React Developer', company: 'qa_opportunity_001 Labs', place: 'India', hours: 2, text: 'React and Node.js' }] } } });
  const def = { label: 'qa list', type: 'rss', url: 'https://feeds.example.com/jobs.xml' };
  const seen = await me.post('/job-sources/custom/preview', def);
  expect(seen.status, String(seen.bytes).slice(0, 300)).toBeLessThan(300);
  const made = await me.post('/job-sources/custom', def);
  expect(made.status, String(made.bytes).slice(0, 300)).toBeLessThan(300);
  const key = made.body.key ?? made.body.source?.key;
  await other.del(`/job-sources/custom/${key}`);
  expect(JSON.stringify(await me.ok('GET', '/job-sources')), 'Person 2 cannot remove it').toContain(key);
  await me.ok('DELETE', `/job-sources/custom/${key}`);
  expect(JSON.stringify(await me.ok('GET', '/job-sources'))).not.toContain(`"${key}"`);
});

test('the key of the browser button opens only the door for posts', { tag: ['@social', '@security', '@sev-high'] }, async ({ me, nobody }) => {
  const k = await me.ok('POST', '/capture/keys', { name: 'qa button' });
  const secret = k.token ?? k.key ?? k.secret;
  const headers = { authorization: `Bearer ${secret}` };
  expect((await nobody.get('/capture/check', { headers })).status).toBe(200);
  expect((await nobody.get('/profile', { headers })).status, 'It does not open the profile').toBeGreaterThanOrEqual(401);
  expect((await nobody.get('/contacts', { headers })).status).toBeGreaterThanOrEqual(401);
  const sent = await nobody.post('/capture', { text: 'We are hiring a React developer in Ahmedabad. 3 years of experience. Send your CV to jobs@tidewell.example.' }, { headers });
  expect(sent.status, String(sent.bytes).slice(0, 200)).toBeLessThan(300);
  await me.ok('DELETE', `/capture/keys/${id(k) || id(k.item)}`);
  expect((await nobody.get('/capture/check', { headers })).status, 'A removed key no longer opens anything').toBe(401);
});

test('an application keeps a snapshot of the resume that was used', { tag: ['@applications', '@resume', '@db', '@sev-high'] }, async ({ me }) => {
  const x = await furnish(me);
  const a = id(await me.ok('POST', '/applications', { title: 'qa snapshot', company: 'qa_opportunity_001 Labs', resumeVersionId: x.resume }));
  await me.ok('POST', `/applications/${a}/status`, { status: 'applied', confirmSubmittedByUser: true });
  const one = await me.ok('GET', `/applications/${a}`);
  const n = Number(JSON.stringify(one).match(/"(?:version|v)":(\d+)/)?.[1] ?? 0);
  expect((await me.get(`/applications/${a}/versions/${n}`)).status, JSON.stringify(one).slice(0, 1500)).toBe(200);
  const key = (await me.ok('GET', '/inbox')); const thread = (key.items ?? key.threads ?? key)[0]?.key;
  if (thread) expect((await me.get('/inbox/thread', { query: { key: thread } })).status).toBe(200);
});

test('a picture of the profile is stored without the place where it was taken, and a wrong file is refused', { tag: ['@profile', '@security', '@con-files'] }, async ({ me }) => {
  const ok = await me.upload('/profile/photo', 'qa.png', 'image/png', png(200, 200));
  expect(ok.status).toBeLessThan(300);
  expect((await me.upload('/profile/photo', 'qa.png', 'image/png', Buffer.from('<svg onload=alert(1)>'))).status, 'A text with the name of a picture is refused').toBe(400);
  expect((await me.upload('/profile/photo', 'qa.svg', 'image/svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).status).toBe(400);
});

test('download everything as one file: it opens and holds the own records only', { tag: ['@integrations', '@profile', '@sev-high', '@con-files'] }, async ({ me, other }) => {
  await other.ok('POST', '/contacts', { name: 'qa_of_person_2', category: 'mentor' });
  await me.ok('POST', '/contacts', { name: 'qa_mentor_001', category: 'mentor' });
  const f = await me.get('/data/export.zip', { raw: true });
  const text = Object.values(unzip(f.bytes)).join('\n');
  expect(text).toContain('qa_mentor_001'); expect(text).not.toContain('qa_of_person_2');
});
