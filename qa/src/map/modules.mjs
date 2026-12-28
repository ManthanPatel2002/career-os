/**
 * The 18 areas of the command. Each says which routes, pages, source files and existing test files belong to it.
 * A route or page that fits nowhere is shown as "without an area" in the map, and a unit test fails then.
 */
const r = (...p) => p.map((x) => new RegExp(`^/${x}(/|$)`));
const M = (key, letter, name, what, { routes, pages = [], tests = [], packages = [], sources = [] }) => ({ key, letter, name, what, routes, pages, tests, packages, sources });

export const MODULES = [
  M('auth', 'A', 'Login', 'Accounts, login, sessions and the lock when nobody is there', { routes: r('auth', 'mcp-tokens', 'health', 'audit-logs'), pages: ['/login', '/'], tests: ['api/app', 'web/journey'], sources: ['auth'] }),
  M('dashboard', 'B', 'Home', 'What is due today, the numbers of the menu and the first setup', { routes: r('dashboard', 'home', 'settings/onboarding'), pages: ['/dashboard', '/onboarding'], tests: ['web/ui', 'web/setup', 'api/setup'], sources: ['home'] }),
  M('profile', 'C', 'Career profile', 'Facts about the person: roles, skills, education, projects and the proof for them', { routes: r('profile', 'experience', 'skills', 'education', 'certifications', 'projects', 'achievements', 'evidence', 'skill-intelligence', 'knowledge'), pages: ['/profile', '/timeline', '/skills', '/evidence', '/evidence/new', '/evidence/[id]'], tests: ['api/career', 'api/evidence', 'web/career'], packages: ['shared'], sources: ['profile', 'evidence', 'skills', 'knowledge'] }),
  M('resume', 'D', 'Resume studio', 'Resumes from facts, their check, fixed versions and files', { routes: r('resumes', 'resume-templates', 'resume-exports', 'resume-checks', 'resume-suggestions', 'career-documents', 'library', 'application-documents'), pages: ['/resume-studio', '/resume-studio/[id]', '/resume-studio/[id]/tailor', '/documents'], tests: ['api/resume', 'api/resume-builder', 'api/resume-check', 'api/resume-connections', 'api/resume-exports', 'api/resume-files', 'api/resume-import', 'api/resume-suggest', 'web/resume', 'web/resume-check', 'web/resume-files', 'web/resume-links', 'web/resume-tailor'], packages: ['document-engine'], sources: ['resume', 'documents', 'system'] }),
  M('researcher', 'E', 'AI Job Researcher', 'A sentence becomes a plan, asks the sources and reports what is new', { routes: r('research'), pages: ['/researcher', '/researcher/[id]'], tests: ['api/research', 'api/research-ai', 'api/research-attacks', 'api/research-connect', 'api/research-run', 'api/research-schedule', 'web/researcher', 'web/researcher-ai'], sources: ['research'] }),
  M('ai', 'F', 'AI models', 'OpenRouter: key, free models, quota, the assistant and its agents', { routes: r('ai', 'settings/ai', 'agents'), pages: ['/ai-models', '/assistant', '/agents'], tests: ['api/ai', 'web/ai-models'], packages: ['ai'], sources: ['ai', 'agents'] }),
  M('sources', 'G', 'Job sources', 'Job boards, scans, openings and the search', { routes: r('job-sources', 'job-search', 'jobs', 'job-status', 'companies'), pages: ['/integrations', '/jobs', '/jobs/[segment]', '/job/[id]', '/companies', '/companies/[id]'], tests: ['api/sources', 'web/sources', 'web/find-work'], packages: ['integrations'], sources: ['job-sources', 'jobs', 'companies'] }),
  M('social', 'H', 'Hiring feed', 'Posts of people who hire: paste, browser button, alerts, public posts', { routes: r('posts', 'capture', 'email/gmail/alerts'), pages: ['/hiring-feed', '/hiring-posts'], tests: ['api/posts', 'web/hiring'], sources: ['posts'] }),
  M('matching', 'I', 'Matching', 'The score of an opening against the profile, in eight parts', { routes: r('job-matches'), pages: ['/matches'], tests: ['web/ui'], packages: ['shared'], sources: ['matching'] }),
  M('recruiters', 'J', 'Contacts', 'Recruiters and other contacts, their history and follow-ups', { routes: r('contacts', 'recruiters', 'communications'), pages: ['/contacts', '/contacts/[id]', '/recruiters', '/recruiters/[id]'], tests: ['api/redesign', 'web/find-work'], sources: ['recruiters', 'communications'] }),
  M('applications', 'K', 'Applications', 'The pipeline, the application assistant and what was sent', { routes: r('applications', 'apply'), pages: ['/applications', '/applications/[id]', '/apply', '/apply/[id]'], tests: ['api/apply', 'web/journey', 'web/resume-links'], sources: ['applications', 'apply'] }),
  M('email', 'L', 'Messages and email', 'Drafts, approvals, sending through Gmail, the inbox', { routes: r('messages', 'outreach', 'email', 'approvals', 'inbox', 'templates'), pages: ['/messages', '/email', '/inbox', '/approvals', '/templates'], tests: ['web/communicate', 'api/v3'], packages: ['ai'], sources: ['messages', 'email', 'approvals', 'inbox', 'templates'] }),
  M('github', 'M', 'GitHub and portfolio', 'Repositories, portfolio entries and texts for public profiles', { routes: r('github', 'portfolio', 'presence'), pages: ['/github', '/portfolio', '/brand'], tests: ['api/setup', 'web/setup'], sources: ['github', 'portfolio'] }),
  M('integrations', 'N', 'Connections and settings', 'Accounts, MCP servers, settings, backup and deletion', { routes: r('accounts', 'mcp', 'settings', 'backup', 'data', 'retention'), pages: ['/accounts', '/mcp', '/settings'], tests: ['api/settings', 'api/v2', 'web/settings'], packages: ['mcp-client', 'mcp-servers', 'config'], sources: ['accounts', 'mcp', 'backup', 'system'] }),
  M('scheduler', 'O', 'Schedule and notices', 'Planned work, missed runs and notifications', { routes: r('automation', 'notifications'), pages: ['/automation', '/notifications'], tests: ['api/workflows', 'web/scenarios'], sources: ['automation', 'notifications'] }),
  M('freelance', '+', 'Freelance', 'Leads, proposals, client projects, hours and invoices', { routes: r('freelance'), pages: ['/freelance', '/jobs/freelance'], tests: ['api/business', 'web/business'], sources: ['freelance'] }),
  M('growth', '+', 'Growth', 'Interviews, goals, learning, work journal, reviews, reports', { routes: r('growth', 'journal', 'interviews', 'analytics', 'reports'), pages: ['/goals', '/learning', '/journal', '/reviews', '/interviews', '/interviews/[id]', '/analytics', '/reports'], tests: ['api/growth', 'web/growth'], sources: ['growth', 'journal', 'interviews', 'analytics'] }),
  M('security', '+', 'Security', 'Checks across all areas: who may see what, and what is refused', { routes: [], pages: [], tests: ['api/research-attacks', 'api/app', 'web/scenarios'], sources: ['auth'] }),
];
export const MODULE_KEYS = MODULES.map((m) => m.key);
export const moduleOf = (key) => MODULES.find((m) => m.key === key);

/** The longest fitting address wins, so /email/gmail/alerts belongs to the hiring feed and the rest of /email does not. */
export function moduleOfRoute(path) {
  let best = null;
  for (const m of MODULES) for (const re of m.routes) if (re.test(path) && (!best || re.source.length > best.len)) best = { key: m.key, len: re.source.length };
  return best?.key ?? null;
}
export const moduleOfPage = (page) => MODULES.find((m) => m.pages.includes(page))?.key ?? null;

/** apps/api/test/resume-check.e2e-spec.ts → api/resume-check */
export const testKey = (file) => {
  const m = file.match(/^apps\/(api\/test|web\/e2e)\/([\w-]+)\.e2e/);
  return m ? `${m[1].startsWith('api') ? 'api' : 'web'}/${m[2]}` : null;
};
/** Areas of an existing test file. Files that cover several areas count for each of them. */
export function modulesOfTest(file) {
  const k = testKey(file);
  if (k) return MODULES.filter((m) => m.tests.includes(k)).map((m) => m.key);
  const pkg = file.match(/^packages\/([\w-]+)\//)?.[1];
  if (pkg) return MODULES.filter((m) => m.packages.includes(pkg)).map((m) => m.key);
  const src = file.match(/^apps\/api\/src\/modules\/([\w-]+)\//)?.[1];
  return src ? MODULES.filter((m) => m.sources.includes(src)).map((m) => m.key) : [];
}
export function modulesOfSource(file) {
  const src = file.match(/^apps\/api\/src\/modules\/([\w-]+)\//)?.[1];
  if (src) return MODULES.filter((m) => m.sources.includes(src)).map((m) => m.key);
  const page = file.match(/^apps\/web\/src\/app\/(?:\(app\)\/)?(.*?)\/?page\.tsx$/)?.[1];
  if (page !== undefined) return [moduleOfPage(`/${page}`)].filter(Boolean);
  const pkg = file.match(/^packages\/([\w-]+)\/src/)?.[1];
  if (pkg) return modulesOfTest(`packages/${pkg}/`);
  // Shared parts of the server or the website can touch everything.
  return /^(apps\/(api|web)\/src|packages)\//.test(file) ? MODULE_KEYS : [];
}
