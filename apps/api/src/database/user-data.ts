/** Which collections hold one person's data, and which fields are secrets. Used by the export, the backup and “Delete everything”. */
export const USER_COLLECTIONS = ['profiles', 'items', 'achievements', 'companies', 'resumes', 'resumeVersions', 'resumeExports', 'resumeChecks', 'resumeSuggestions', 'documents', 'repos', 'sources', 'searches', 'jobs', 'records', 'jobMerges', 'matches', 'applications', 'appVersions', 'appDocs', 'recruiters', 'contactMerges', 'outreach', 'emails', 'interviews', 'preps', 'conversations', 'aiUsage', 'agentRuns', 'chunks', 'rules', 'runs', 'notifications', 'reports', 'settings', 'cursors', 'mcpServers', 'mcpTools', 'mcpLogs', 'accounts', 'approvals', 'portfolio', 'freelance', 'applySessions', 'apiTokens', 'goals', 'learning', 'journal', 'journalDrafts', 'meetings', 'reviews', 'promotions', 'presence', 'clientProjects', 'invoices', 'savedSearches', 'templates', 'scheduled', 'inboxMarks', 'researchRuns', 'researchEvents', 'researchSync', 'rawItems', 'llmCache'] as const;
export type UserCollection = (typeof USER_COLLECTIONS)[number];

/** Keys, tokens and sign-ins. They never leave the database, not even in a backup. */
export const SIGN_IN_FIELDS = ['tokenEnc', 'apiKeyEnc', 'credentialsEnc', 'approvalTokenHash', 'oauthState', 'authEnc', 'headersEnc', 'tokenHash', 'githubTokenEnc', 'keyEnc'];
const SECRET_FIELDS = new Set(['storagePath', 'embedding', ...SIGN_IN_FIELDS]);

const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !(v instanceof Date) && v.constructor?.name !== 'ObjectId' && !Buffer.isBuffer(v);

/** A copy without the given fields, at any depth. */
export function without(v: unknown, fields: Set<string>): any {
  if (Array.isArray(v)) return v.map((x) => without(x, fields));
  return plain(v) ? Object.fromEntries(Object.entries(v).filter(([k]) => !fields.has(k)).map(([k, x]) => [k, without(x, fields)])) : v;
}
export const scrub = (v: unknown) => without(v, SECRET_FIELDS);

/** A copy with every `storagePath` changed, at any depth. */
export function mapPaths(v: unknown, f: (path: string) => string | null): any {
  if (Array.isArray(v)) return v.map((x) => mapPaths(x, f));
  return plain(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'storagePath' && typeof x === 'string' ? f(x) : mapPaths(x, f)])) : v;
}
