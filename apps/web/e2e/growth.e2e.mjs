// Browser end-to-end tests for growth and presence: a learning plan from skill gaps, interview preparation and practice,
// texts for public profiles, and the document library. Google and GitHub are FAKES (fake-google.cjs), speech recognition is a
// FAKE in the page; all people, jobs and files are FIXTURES. No request leaves this machine.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { call, register, toastOf, useStack } from './harness.mjs';

const google = mkdtempSync(join(tmpdir(), 'careeros-fake-google-'));
const x = useStack('growth', 7, { env: { NODE_OPTIONS: `--require ${join(import.meta.dirname, 'fake-google.cjs')}`, FAKE_GOOGLE_DIR: google, FAKE_CLOSED: '1' } });
const { WEB, OWNER } = x;
let page;
let appId;
const toast = (text) => toastOf(page, text);
const api = async (method, path, data, status = method === 'POST' ? 201 : 200) => {
  const r = await call(page, WEB, method, path, data);
  assert.equal(r.status, status, `${method} ${path}: ${JSON.stringify(r.body).slice(0, 300)}`);
  return r.body;
};
const button = (name, on = page) => on.getByRole('button', { name, exact: typeof name === 'string' });
const dialog = () => page.getByRole('dialog');
const region = (name) => page.getByRole('region', { name, exact: true });
const card = (title) => page.locator('section', { has: page.getByRole('heading', { name: title, exact: true }) }).last();
const at = (n) => new Date(Date.now() + n * 86_400_000).toISOString();
const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
const file = (name, text) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(text) });

describe('Learning, interviews, public texts and documents', () => {
  before(async () => {
    ({ page } = x);
    const ctx = page.context();
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: WEB });
    for (const host of ['www.linkedin.com', 'github.com']) await ctx.route(`https://${host}/**`, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<title>FIXTURE profile page</title>' }));
    await ctx.addInitScript(() => {
      // A stand-in for the browser's own speech recognition: it hears one sentence and keeps listening until it is stopped.
      window.webkitSpeechRecognition = class {
        start() { window.heard = (window.heard ?? 0) + 1; setTimeout(() => this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: 'I made the report fast.' }], { isFinal: true })] }), 50); }
        stop() { this.onend?.(); }
        abort() { this.onend?.(); }
      };
      delete window.SpeechRecognition;
    });
    await register(page, WEB, OWNER, true);
    await api('PUT', '/profile', { fullName: 'FIXTURE Owner', headline: 'Full-stack developer', email: 'owner@gmail.example', summary: 'I build web apps for small teams.' });
    for (const title of ['React.js', 'MongoDB']) await api('POST', '/profile/items', { type: 'skill', title });
    await api('POST', '/profile/items', { type: 'experience', title: 'Web Developer', organization: 'FIXTURE Agency', startDate: '2021-03', current: true, description: 'Built the stock dashboard with React and MongoDB.' });
    const a = await api('POST', '/evidence/achievements', { title: 'FIXTURE stock report on demand', situation: 'The stock report ran only at night.', task: 'Make it run when asked.', action: 'I added indexes in MongoDB and kept the result per shop.', result: 'The report now runs on demand.', skills: ['MongoDB'], visibility: 'shareable' });
    await api('POST', `/evidence/achievements/${a._id}/ready`, { ready: true });
    for (const company of ['FIXTURE North', 'FIXTURE South']) await api('POST', '/jobs/import', { title: 'Full-stack Developer', company, location: 'Remote', description: 'Requirements:\n- React and MongoDB\n- Docker\n- 3 years of experience\n\nResponsibilities:\n- Work closely with the support team on slow reports', url: `https://jobs.example/${company.slice(-5)}` });
    const job = (await api('GET', '/jobs?limit=5')).items.find((j) => j.company === 'FIXTURE North');
    appId = (await api('POST', '/applications', { jobId: job._id, title: job.title, company: job.company }))._id;
  });
  after(() => rmSync(google, { recursive: true, force: true }));

  test('empty pages say what to do and show no numbers that are not there', async () => {
    for (const [path, text] of [['/interviews', 'No interviews yet'], ['/brand', 'Paste the text that is public today.']]) {
      await page.goto(`${WEB}${path}`);
      await page.getByText(text).first().waitFor();
      assert.equal(await page.getByText(/\d+\s?%/).count(), 0, `${path} shows a percentage without data`);
    }
    await page.goto(`${WEB}/learning`);
    await page.getByText('0 min').first().waitFor();
  });

  test('learning: a plan from the gaps of saved jobs, only the ticked steps, and no invented course', async () => {
    await button('Build plan from gaps').first().click();
    await dialog().getByText(/From 2 saved job posts by 2 employers, which is few, so read it as a hint/).waitFor();
    const docker = dialog().getByRole('checkbox', { name: /Docker/ });
    assert.ok((await docker.count()) >= 1);
    for (const link of await dialog().getByRole('link').all()) assert.match(await link.getAttribute('href'), /^https:\/\/docs\.docker\.com/, 'only the official documentation is linked');
    const boxes = await dialog().getByRole('checkbox').all();
    for (const b of boxes.slice(1)) await b.uncheck();
    await button('Add 1 step', dialog()).click();
    await toast('1 step added with a new goal').waitFor();
    await page.getByRole('heading', { name: /^Current learning plan · Docker/ }).waitFor();
    const { items, plans } = await api('GET', '/growth/learning');
    assert.deepEqual([items.length, plans.length], [1, 1]);
    // The same gaps again: the step is already there and cannot be added twice.
    await button('Build plan from gaps').first().click();
    await dialog().getByText('Already in your learning').first().waitFor();
    await page.keyboard.press('Escape');
  });

  test('learning: study days fill the week, logged time counts, finished without proof stays “no proof yet”', async () => {
    await button('Add resource').click();
    await dialog().getByLabel('Title').fill('FIXTURE Testing handbook');
    await dialog().getByLabel(/^Skills/).fill('Jest');
    await dialog().getByLabel('Of', { exact: true }).fill('4');
    await button('Save', dialog()).click();
    await dialog().waitFor({ state: 'detached' });
    const id = (await api('GET', '/growth/learning')).items.find((i) => i.title === 'FIXTURE Testing handbook')._id;
    await api('PATCH', `/growth/learning/${id}`, { days: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, minutes: 30 })), status: 'in_progress' });
    await page.goto(`${WEB}/learning?open=${id}`);
    await page.getByText('of 3 h 30 min planned').waitFor();
    assert.equal(await card('This week').getByText(/FIXTURE Testing handbook/).count(), 7);
    await button('Log time').click();
    await dialog().getByLabel('Minutes').fill('30');
    await button('Log', dialog()).click();
    await toast('Time logged').waitFor();
    await page.getByText('30 min', { exact: true }).first().waitFor();
    await button('Finished').click();
    await page.getByText('No proof yet', { exact: true }).waitFor();
    await page.getByText('Finishing it does not prove the skill yet.', { exact: false }).waitFor();
  });

  test('interviews: logging one moves the application and fills the pack from the post and your own records', async () => {
    await page.goto(`${WEB}/interviews?applicationId=${appId}`);
    await dialog().getByLabel(/^When/).fill(`${at(1).slice(0, 10)}T15:30`);
    await dialog().getByLabel(/^Type/).selectOption('technical');
    await dialog().getByLabel(/^Rounds in total/).fill('3');
    await button('Save', dialog()).click();
    await toast('Interview logged').waitFor();
    await button(/^Open the interview with FIXTURE North/).waitFor();
    assert.match(await button(/^Open the interview with FIXTURE North/).innerText(), /round 1 of 3/);
    assert.equal((await api('GET', `/applications/${appId}`)).status ?? (await api('GET', `/applications/${appId}`)).application?.status, 'interview');
    const post = region('From the job description');
    await post.getByText(/Must-haves you meet: .*MongoDB/).waitFor();
    await post.getByText(/Gap: Docker\. Say that/).waitFor();
    await region('Your stories (STAR)').getByRole('link', { name: 'FIXTURE stock report on demand' }).waitFor();
    await region('Company').getByText('FIXTURE North is not on your list.').waitFor();
    const ask = region('Questions to ask them');
    await ask.getByLabel('Your own question').fill('How do you release?');
    await button('Add', ask).click();
    await button('Remove “How do you release?”', ask).waitFor();
    await ask.getByRole('list', { name: 'Suggestions' }).getByRole('button').first().click();
    await ask.getByText('2 chosen').waitFor();
    const [cal] = await Promise.all([page.waitForEvent('download'), button('Calendar file').click()]);
    const ics = readFileSync(await cal.path(), 'utf8');
    assert.match(ics, /BEGIN:VEVENT[\s\S]*FIXTURE North/);
    assert.doesNotMatch(ics, /ATTENDEE|ORGANIZER/, 'the file invites nobody');
  });

  test('practice: the pack starts a round, voice asks first and lands in the answer box, feedback is guidance only', async () => {
    await region('Technical practice').getByRole('button', { name: /^Practi[sc]e/ }).click();
    await page.getByText(/^Question 1 of \d/).waitFor();
    assert.equal(await page.getByText('What a strong answer covers', { exact: true }).count(), 0, 'the key points stay hidden before the answer');
    const answer = page.getByRole('textbox', { name: /^Your answer/ });
    await answer.fill('At my last job');
    await button('Use voice').click();
    await dialog().getByText(/Chrome to Google, Edge to Microsoft/).waitFor();
    assert.equal(await page.evaluate(() => window.heard ?? 0), 0, 'nothing listens before the yes');
    await button('Start listening').click();
    await page.getByText('Listening…').waitFor();
    await page.getByText('9 words', { exact: false }).waitFor();
    await button('Stop listening').click();
    await page.getByText('Listening…').waitFor({ state: 'detached' });
    assert.equal(await answer.inputValue(), 'At my last job I made the report fast.');
    await button('Get feedback').click();
    await page.getByRole('heading', { name: /^Feedback: [\d.]+ of 10/ }).waitFor();
    await page.getByText(/not a prediction of any hiring decision/).waitFor();
    await page.getByRole('list').getByText('Add detail', { exact: true }).first().waitFor();
    const rounds = (await api('GET', '/interviews/preps')).length;
    assert.equal(rounds, 1);
  });

  test('interviews: feedback of round one is kept and shown while preparing round two', async () => {
    const first = (await api('GET', '/interviews'))[0];
    await api('PATCH', `/interviews/${first._id}`, { scheduledAt: at(-1), outcome: 'passed', feedback: 'Go deeper on testing.' });
    await api('POST', '/interviews', { applicationId: appId, type: 'managerial', scheduledAt: at(3), rounds: 3, meetingUrl: 'https://meet.example/x' });
    await page.goto(`${WEB}/interviews/${first._id}`);
    await page.waitForURL(new RegExp(`/interviews\\?open=${first._id}`));
    await page.goto(`${WEB}/interviews`);
    await page.getByText('Feedback from round 1 logged').waitFor();
    await page.getByText(/Go deeper on testing\./).first().waitFor();
    await page.getByText(/^All interviews \(2\)/).click();
    await page.getByLabel(/^Outcome of Full-stack Developer/).first().waitFor();
  });

  test('brand: written from records, compared with the pasted text, approved and copied, published only by you', async () => {
    await page.goto(`${WEB}/brand`);
    await button('Paste current text').click();
    await page.getByLabel('Your current text').fill('Passionate developer. Expert in AWS. I saved 45% of the costs.');
    await card('Current').getByRole('button', { name: 'Save' }).click();
    await toast('Saved for comparison').waitFor();
    await button('Write from my records').click();
    await toast('Written from your records').waitFor();
    await page.getByText(/Your current version says .*AWS/).waitFor();
    await page.getByText(/Your current version says .*45/).waitFor();
    // A figure that is in no record cannot be approved.
    await button('Edit').click();
    const box = page.getByLabel('Suggested text');
    const before = await box.inputValue();
    await box.fill(`${before}\n\nI cut costs by 45%.`);
    assert.equal(await button(/^Approve, copy and open/).isDisabled(), true);
    await page.getByRole('tab', { name: 'LinkedIn headline' }).click();
    await button('Write from my records').waitFor();
    await page.getByRole('tab', { name: 'LinkedIn About' }).click();
    assert.match(await box.inputValue(), /45%/, 'the unsaved text is still there after a look at another tab');
    await button('Save version').click();
    await toast('Saved. The version before is kept.').waitFor();
    await page.getByText('Fix the red points in the checks first.').waitFor();
    assert.equal(await button(/^Approve, copy and open/).isDisabled(), true);
    await button('History (1)').click();
    await button('Restore version 1', dialog()).click();
    await toast('Restored').waitFor();
    const [opened] = await Promise.all([page.context().waitForEvent('page'), button(/^Approve, copy and open LinkedIn/).click()]);
    assert.match(opened.url(), /^https:\/\/www\.linkedin\.com\//);
    await opened.close();
    await toast('Approved').waitFor();
    assert.equal((await clipboard()).trim(), before.trim());
    const about = () => api('GET', '/presence/studio/linkedin_about');
    assert.match((await about()).current.text, /^Passionate/, 'approving does not claim that it is published');
    await button('I have published it').click();
    await page.getByText(/^You published this version/).waitFor();
    assert.equal((await about()).current.from, 'published');
  });

  test('brand: the GitHub profile is read only on request, and old links still open the right text', async () => {
    await page.goto(`${WEB}/brand?tab=github_profile`);
    await page.getByRole('link', { name: 'Set your GitHub name to read it' }).waitFor();
    await api('PUT', '/github/settings', { username: 'fixture' });
    await page.reload();
    await button('Read from GitHub').click();
    await card('Current').getByText(/Expert in Kubernetes/).waitFor();
    await page.getByText(/Your current version says .*Kubernetes/).waitFor();
    await page.goto(`${WEB}/resume-studio?tab=texts`);
    await page.waitForURL(/\/brand\?view=texts/);
    await page.getByRole('heading', { name: 'Your texts' }).waitFor();
    await button(/^LinkedIn .*Approved/).click();
    await page.waitForURL(/\/brand\?text=/);
    await page.getByLabel('New text').waitFor();
  });

  test('documents: upload, search inside the text, new version, history, and a clear warning before deleting', async () => {
    await page.goto(`${WEB}/documents`);
    await page.getByRole('row', { name: /LinkedIn .*Published by you/ }).waitFor();
    await button('Upload').click();
    await dialog().getByLabel(/^File/).setInputFiles(file('first-aid.txt', 'FIXTURE course for first responders, finished in May.'));
    await dialog().getByLabel(/^Title/).fill('FIXTURE First aid');
    await dialog().getByLabel(/^Tags/).fill('health, 2026');
    await dialog().getByLabel('The assistant may look things up in it').uncheck();
    await button('Upload', dialog()).click();
    await toast('Stored on this computer').waitFor();
    const panel = region('File');
    await panel.getByRole('heading', { name: 'FIXTURE First aid' }).waitFor();
    const row = page.getByRole('row', { name: /FIXTURE First aid/ });
    assert.match(await row.innerText(), /health[\s\S]*2026[\s\S]*Private/);
    await page.getByLabel('Search files and text').fill('first responders');
    await page.getByText(/“.*first responders.*”/).waitFor();
    assert.equal(await page.getByRole('row').count(), 2, 'the heading and one hit');
    await page.getByLabel('Search files and text').fill('');
    await panel.getByLabel('New version of FIXTURE First aid').setInputFiles(file('first-aid-2.txt', 'FIXTURE course, second page added.'));
    await toast('Saved as version 2').waitFor();
    await panel.getByText(/second page added/).waitFor();
    await button('History', panel).click();
    await button('Show version 1', dialog()).click();
    await panel.getByText('You see version 1 of 2.').waitFor();
    await panel.getByText(/first responders/).waitFor();
    await button('Show the newest', panel).click();
    const [d] = await Promise.all([page.waitForEvent('download'), button('Download', panel).click()]);
    assert.match(readFileSync(await d.path(), 'utf8'), /second page added/);
    await button('Edit', panel).click();
    await dialog().getByLabel('Title').fill('FIXTURE First aid course');
    await button('Save', dialog()).click();
    await panel.getByRole('heading', { name: 'FIXTURE First aid course' }).waitFor();
    // Used as proof: the dialog says what is lost.
    const doc = (await api('GET', '/career-documents')).find((q) => q.title === 'FIXTURE First aid course');
    const a = (await api('GET', '/evidence/achievements'))[0];
    await api('PATCH', `/evidence/achievements/${a._id}`, { evidenceRefs: [{ kind: 'document', id: doc._id, label: 'Course' }] });
    await page.reload();
    await button('Delete…', panel).click();
    await dialog().getByText('A record that uses it as proof loses that proof.').waitFor();
    await dialog().getByText('The file and all its versions are removed from this computer.').waitFor();
    await button('Keep it', dialog()).click();
    assert.equal((await api('GET', '/library')).rows.some((r) => r.name === 'FIXTURE First aid course'), true);
    await button('Delete…', panel).click();
    await button('Delete', dialog()).click();
    await toast('Deleted').waitFor();
    await row.first().waitFor({ state: 'detached' });
    assert.equal((await api('GET', '/library')).rows.some((r) => r.name === 'FIXTURE First aid course'), false);
  });

  test('another account sees none of it, and the pages fit a phone', async () => {
    const ctx = await x.browser.newContext();
    const other = await ctx.newPage();
    await register(other, WEB, { name: 'FIXTURE Other', email: 'other@e2e.local', password: 'E2e-Passw0rd-2026' });
    assert.equal((await call(other, WEB, 'GET', '/library')).body.total, 0);
    assert.equal((await call(other, WEB, 'GET', '/growth/learning')).body.items.length, 0);
    assert.equal((await call(other, WEB, 'GET', `/interviews/${(await api('GET', '/interviews'))[0]._id}`)).status, 404);
    assert.equal((await call(other, WEB, 'GET', '/presence/studio/linkedin_about')).body.current, null);
    await ctx.close();
    const phone = await x.browser.newContext({ viewport: { width: 390, height: 844 }, storageState: await page.context().storageState() });
    const p = await phone.newPage();
    const wide = [];
    for (const path of ['/learning', '/interviews', '/interviews?tab=mock', '/brand', '/brand?view=texts', '/documents']) {
      await p.goto(`${WEB}${path}`, { waitUntil: 'networkidle' });
      const w = await p.evaluate(() => document.documentElement.scrollWidth);
      if (w > 390) wide.push(`${path} ${w}: ${await p.evaluate(() => [...document.querySelectorAll('main *')].filter((e) => e.getBoundingClientRect().right > 391).map((e) => `${e.tagName} ${(e.getAttribute('aria-label') ?? e.textContent ?? '').slice(0, 40)}`).slice(0, 6).join(' | '))}`);
    }
    await phone.close();
    assert.deepEqual(wide, []);
  });
});
