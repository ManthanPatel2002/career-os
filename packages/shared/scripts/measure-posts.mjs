#!/usr/bin/env node
/**
 * Measures how well hiring posts are read, against labelled examples.
 *   node scripts/measure-posts.mjs            the 120 posts used for building
 *   node scripts/measure-posts.mjs --final    the 80 posts kept for the last measurement
 *   node scripts/measure-posts.mjs --old      the reader as it was before
 *   node scripts/measure-posts.mjs --file F   your own labelled posts
 *   --wrong lists every difference, --json prints the numbers for a program
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const NOW = new Date('2026-12-23T06:00:00Z');
export const REAL = ['opening', 'project', 'referral'];
const at = (f) => fileURLToPath(new URL(`../test-data/posts/${f}`, import.meta.url));

export function parseSet(raw) {
  return raw.split(/^=== /m).slice(1).map((block) => {
    const [head, ...rest] = block.split('\n');
    const [id, kind, platform] = head.trim().split(/\s+/);
    const cut = rest.indexOf('---');
    const labels = Object.fromEntries(rest.slice(0, cut).filter(Boolean).map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).trim()]));
    return { id, kind, platform, labels, text: rest.slice(cut + 1).join('\n').trim() };
  });
}

const low = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}+#]+/gu, ' ').trim();
const title = (s) => low(s).split(' ').map((w) => w.replace(/(?<=[a-z]{3})s$/, '')).join(' ').replace('full stack', 'fullstack').replace('react j', 'react').replace(/\bjs\b/g, '').replace(/\s+/g, ' ').trim();
const split = (s, by = '|') => s.split(by).map((x) => x.trim()).filter(Boolean);
const sameSet = (a, b, f = low) => a.length === b.length && [...a].map(f).sort().join('|') === [...b].map(f).sort().join('|');
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
const span = (s) => low(s).replace(/\b(one|two|three|four|five|six)\b/g, (w) => WORDS[w]).replace(/s\b/g, '').replace(/ (to|or) /g, ' ');

/** How a value is compared. A label that is missing expects nothing. */
const FIELDS = {
  t: ['Title(s)', (l, v) => sameSet(split(l), v, title)],
  c: ['Company', (l, v) => low(l) === low(v)],
  name: ['Author name', (l, v) => low(l) === low(v)],
  pub: ['Type of author', (l, v) => l === v],
  y: ['Years of experience', (l, v) => l === v],
  w: ['Remote, hybrid, on-site', (l, v) => l === v],
  p: ['Place', (l, v) => sameSet(split(l), v)],
  e: ['Employment type', (l, v) => l === v],
  pay: ['Pay', (l, v) => { const [cur, a, b, per] = l.split(' '); return v.currency === cur && (v.min ?? v.max) === Number(a) && (v.max ?? v.min) === Number(b) && (v.period ?? '-') === per; }],
  em: ['Email', (l, v) => low(l) === low(v)],
  ph: ['Phone', (l, v) => l.replace(/\D/g, '') === v.replace(/\D/g, '')],
  link: ['Application link', (l, v) => l === v],
  how: ['How to apply', (l, v) => v.includes(l)],
  d: ['Duration', (l, v) => span(l) === span(v)],
  by: ['Deadline', (l, v) => l === v],
  join: ['Joining time', (l, v) => low(l) === low(v)],
  edu: ['Education', (l, v) => low(v).includes(low(l).split(' ')[0]) || low(l).includes(low(v))],
};
const none = (v) => v == null || v === '' || (Array.isArray(v) && !v.length);

export function measure(posts, read) {
  const fields = Object.fromEntries(Object.keys(FIELDS).map((k) => [k, { right: 0, wrong: 0, missed: 0, invented: 0, empty: 0 }]));
  const kinds = {};
  const skills = { right: 0, missed: 0, extra: 0 };
  const wrong = [];
  let kindRight = 0;
  let realAsReal = 0;
  let notAsReal = 0;
  for (const p of posts) {
    const r = read(p.text, p);
    kinds[p.kind] ??= { n: 0, right: 0 };
    kinds[p.kind].n++;
    if (r.kind === p.kind) { kindRight++; kinds[p.kind].right++; } else wrong.push(`${p.id} kind: ${p.kind} read as ${r.kind}`);
    const real = REAL.includes(p.kind);
    if (REAL.includes(r.kind)) real ? realAsReal++ : notAsReal++;
    if (!real) continue;
    for (const [k, [, same]] of Object.entries(FIELDS)) {
      const [l, v, f] = [p.labels[k], r[k], fields[k]];
      if (l == null) none(v) ? f.empty++ : (f.invented++, wrong.push(`${p.id} ${k}: nothing expected, got ${JSON.stringify(v)}`));
      else if (none(v)) { f.missed++; wrong.push(`${p.id} ${k}: missed ${l}`); }
      else if (same(l, v)) f.right++;
      else { f.wrong++; wrong.push(`${p.id} ${k}: ${l} read as ${JSON.stringify(v)}`); }
    }
    const want = split(p.labels.s ?? '', ',').map(low);
    const got = (r.s ?? []).map(low);
    const miss = want.filter((x) => !got.includes(x));
    const extra = got.filter((x) => !want.includes(x));
    skills.right += want.length - miss.length;
    skills.missed += miss.length;
    skills.extra += extra.length;
    if (miss.length || extra.length) wrong.push(`${p.id} skills: missed [${miss}] extra [${extra}]`);
  }
  return { posts: posts.length, kindRight, kinds, real: posts.filter((p) => REAL.includes(p.kind)).length, realAsReal, notAsReal, fields, skills, wrong };
}

/** The new reader's answer in the shape of the labels. */
export function flat(r) {
  const o = r.openings[0] ?? {};
  const v = (f) => f?.value ?? null;
  const y = v(o.years);
  return {
    kind: r.kind, t: r.openings.map((x) => x.title?.value).filter(Boolean), s: [...new Set(r.openings.flatMap((x) => [...(v(x.skills) ?? []), ...(v(x.preferred) ?? [])]))],
    c: v(o.company), name: v(r.publisher.name), pub: v(r.publisher.type), y: r.openings.length > 1 && !r.shared?.years ? null : y && `${y.min ?? ''}-${y.max ?? ''}`, w: v(o.work), p: v(o.places), e: v(o.employment), pay: v(o.pay),
    em: v(r.publisher.email), ph: v(r.publisher.phone), link: v(r.publisher.link), how: v(r.publisher.how), d: v(o.duration), by: v(o.deadline), join: v(o.joining), edu: v(o.education),
  };
}

async function main() {
  const args = process.argv.slice(2);
  const file = args.includes('--file') ? args[args.indexOf('--file') + 1] : at(args.includes('--final') ? 'final.txt' : 'build.txt');
  const posts = parseSet(readFileSync(file, 'utf8'));
  const old = args.includes('--old');
  const read = old ? (await import('./legacy-post-reader.mjs')).readOld : await import('../dist/index.js').then((m) => (text, p) => flat(m.readPost(text, { now: NOW, platform: p.platform })));
  const m = measure(posts, read);
  if (args.includes('--json')) return console.log(JSON.stringify(m, null, 1));
  const pct = (a, b) => (b ? `${Math.round((100 * a) / b)} %` : '-');
  console.log(`${m.posts} posts, ${m.real} of them real openings. Reader: ${old ? 'before' : 'now'}.\n`);
  console.log(`Kind right: ${m.kindRight} of ${m.posts} (${pct(m.kindRight, m.posts)}). ${Object.entries(m.kinds).map(([k, x]) => `${k} ${x.right}/${x.n}`).join(', ')}`);
  console.log(`Real openings kept: ${m.realAsReal} of ${m.real}. Taken for an opening although it is none: ${m.notAsReal} of ${m.posts - m.real}\n`);
  console.log('| Field | Right | Wrong | Missed | Made up | Rightly empty |\n| --- | --- | --- | --- | --- | --- |');
  for (const [k, [name]] of Object.entries(FIELDS)) { const f = m.fields[k]; console.log(`| ${name} | ${f.right} of ${f.right + f.wrong + f.missed} | ${f.wrong} | ${f.missed} | ${f.invented} | ${f.empty} |`); }
  console.log(`| Skills, one by one | ${m.skills.right} of ${m.skills.right + m.skills.missed} | - | ${m.skills.missed} | ${m.skills.extra} | - |`);
  if (args.includes('--wrong')) console.log(`\n${m.wrong.join('\n')}`);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
