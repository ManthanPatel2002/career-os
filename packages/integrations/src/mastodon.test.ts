import { describe, expect, it } from 'vitest';
import { bluesky, hackerNews, mastodon, rss, type AdapterContext, type SearchQuery } from './adapters';

const q = (titles: string[]): SearchQuery => ({ titles, locations: [], remote: true, limit: 50, includeFreelance: true });
const web = (answers: Record<string, unknown>, options: Record<string, unknown> = {}) => {
  const asked: string[] = [];
  const ctx: AdapterContext = { credentials: {}, options, fetch: (async (u: any) => {
    asked.push(String(u));
    const key = Object.keys(answers).find((k) => String(u).includes(k));
    const a = key ? answers[key] : [];
    return a instanceof Response ? a.clone() : new Response(typeof a === 'string' ? a : JSON.stringify(a));
  }) as typeof fetch };
  return { ctx, asked };
};
/** FIXTURE posts, written for this test. */
const status = (id: string, content: string, extra: object = {}) => ({ id, uri: `https://social.example/users/mira/statuses/${id}`, url: `https://social.example/@mira/${id}`, visibility: 'public', created_at: '2026-12-20T09:00:00.000Z', content, reblog: null, in_reply_to_id: null, account: { username: 'mira', display_name: 'Mira Fixture :verified:', url: 'https://social.example/@mira', noindex: false }, ...extra });

describe('Mastodon', () => {
  it('reads the public list of each hashtag and keeps the words, the author and the address', async () => {
    const { ctx, asked } = web({ '/tag/hiring': [
      status('1', '<p>We are hiring a React developer in Pune.</p><p>Write to <a href="https://fogwich.example/jobs"><span class="invisible">https://</span><span class="">fogwich.example/jobs</span></a></p>'),
      status('2', '<p>We are hiring a React developer, but this is an answer.</p>', { in_reply_to_id: '9' }),
      status('3', '<p>We are hiring a React developer. Please do not index me.</p>', { account: { username: 'x', url: 'https://social.example/@x', noindex: true } }),
      status('4', '<p>We are hiring a React developer for friends only.</p>', { visibility: 'unlisted' }),
    ], '/tag/': [status('1', '<p>We are hiring a React developer in Pune.</p>')] }, { server: 'https://social.example/', hashtags: '#hiring, jobs' });
    const r = await mastodon.search(q(['React Developer']), ctx);
    expect(asked).toEqual(['https://social.example/api/v1/timelines/tag/hiring?limit=40', 'https://social.example/api/v1/timelines/tag/jobs?limit=40']);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ url: 'https://social.example/@mira/1', post: { authorName: 'Mira Fixture', authorUrl: 'https://social.example/@mira', platform: 'mastodon' } });
  });
  it('keeps a hidden part of a link, so the address is whole', async () => {
    const { ctx } = web({ '/tag/': [status('1', '<p>Hiring a nurse. <a href="https://clinic.example/jobs"><span class="invisible">https://</span><span class="ellipsis">clinic.example/jo</span><span class="invisible">bs</span></a></p>')] }, { hashtags: 'jobs' });
    expect((await mastodon.search(q(['Nurse']), ctx))[0]!.post!.text).toContain('https://clinic.example/jobs');
  });
  it('a server that is closed to guests is named, never worked around; a wrong server name is refused', async () => {
    const closed = web({ '/tag/': new Response('{"error":"This method requires an authenticated user"}', { status: 422 }) });
    await expect(mastodon.healthCheck(closed.ctx)).rejects.toThrow(/422.*authenticated user/);
    const bad = web({}, { server: '127.0.0.1:4000/x' });
    await expect(mastodon.search(q([]), bad.ctx)).rejects.toThrow(/server must be a name/);
    expect(bad.asked).toEqual([]);
  });
  it('is switched on by the user only', () => expect(mastodon.info.optIn).toBe(true));
});

describe('posts of other sources', () => {
  it('Hacker News gives the whole comment and its author', async () => {
    const { ctx } = web({ search_by_date: { hits: [{ objectID: '77', title: 'Who is hiring?' }] }, story_77: { hits: [{ objectID: '78', parent_id: 77, author: 'fixture_user', created_at: '2026-12-01T10:00:00Z', comment_text: 'Fogwich Labs | React Engineer | Remote<p>Write to jobs@fogwich.example.com' }] } });
    const [r] = await hackerNews.search({ ...q(['React Developer']), includeFreelance: false }, ctx);
    expect(r).toMatchObject({ externalId: '78', url: 'https://news.ycombinator.com/item?id=78', post: { authorName: 'fixture_user', authorUrl: 'https://news.ycombinator.com/user?id=fixture_user', platform: 'hackernews' } });
    expect(r!.post!.text).toContain('jobs@fogwich.example.com');
  });
  it('a feed with news is read as posts, a feed with jobs as listings; with only news feeds the default list is not asked', async () => {
    const xml = (title: string) => `<rss><channel><item><title>${title}</title><link>https://x.example/1</link><guid>1</guid><description>Join us.</description></item></channel></rss>`;
    const both = web({ 'jobs.xml': xml('Fogwich: React Developer'), 'news.xml': xml('We are hiring a React developer') }, { feeds: 'https://x.example/jobs.xml', postFeeds: 'https://x.example/news.xml' });
    const r = await rss.search(q(['React Developer']), both.ctx);
    expect(r.map((x) => [x.title, !!x.post])).toEqual([['React Developer', false], ['We are hiring a React developer', true]]);
    const news = web({ 'news.xml': xml('Our summer party') }, { postFeeds: 'https://x.example/news.xml' });
    expect(await rss.search(q(['React Developer']), news.ctx)).toEqual([]);
    expect(news.asked).toEqual(['https://x.example/news.xml']);
  });
});

describe('Bluesky', () => {
  const post = (id: string, text: string, extra: object = {}, author: object = {}) => ({ uri: `at://did:plc:fixture/app.bsky.feed.post/${id}`, author: { did: 'did:plc:fixture', handle: 'mira.example.com', displayName: 'Mira Fixture', labels: [], ...author }, record: { text, createdAt: '2026-12-20T09:00:00Z', ...extra }, indexedAt: '2026-12-20T09:00:01Z', labels: [] });
  it('keeps the words with whole links, and leaves out answers and people who want signed-in readers only', async () => {
    const text = '🚀 Hiring a React developer: fogwich.example/jo...';
    const at = Buffer.byteLength('🚀 Hiring a React developer: ');
    const { ctx, asked } = web({ searchPosts: { posts: [
      post('1', text, { facets: [{ index: { byteStart: at, byteEnd: Buffer.byteLength(text) }, features: [{ uri: 'https://fogwich.example/jobs/12' }] }] }),
      post('2', 'We are hiring a React developer, as an answer', { reply: { parent: {}, root: {} } }),
      post('3', 'We are hiring a React developer, for members', {}, { labels: [{ val: '!no-unauthenticated' }] }),
    ] } }, { hashtags: 'hiring' });
    const r = await bluesky.search(q(['React Developer']), ctx);
    expect(asked).toEqual(['https://api.bsky.app/xrpc/app.bsky.feed.searchPosts?q=%23hiring&sort=latest&limit=100']);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ url: 'https://bsky.app/profile/did:plc:fixture/post/1', post: { text: '🚀 Hiring a React developer: https://fogwich.example/jobs/12', authorName: 'Mira Fixture', platform: 'bluesky' } });
  });
});
