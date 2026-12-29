import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

// Load .env from the repo root or the app folder (Node 22 built-in; no dotenv dependency).
for (const p of [resolve(process.cwd(), '.env'), resolve(__dirname, '../../../.env'), resolve(__dirname, '../.env')]) {
  if (existsSync(p)) {
    try {
      process.loadEnvFile(p);
    } catch {
      /* ignore malformed */
    }
    break;
  }
}

/** A name in .env without a value means the same as no line at all. */
const filled = (v: unknown) => (typeof v === 'string' && !v.trim() ? undefined : v);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().default(4000),
  API_HOST: z.string().default('127.0.0.1'),
  WEB_ORIGIN: z.string().default('http://localhost:3000'),
  MONGODB_URI: z.string().default('mongodb://127.0.0.1:27017/careeros'),
  REDIS_URL: z.string().default('redis://127.0.0.1:6379'),
  /** 32+ char secret used to derive the AES-256-GCM key for stored credentials. */
  CAREEROS_MASTER_KEY: z.string().min(32, 'CAREEROS_MASTER_KEY must be at least 32 characters').default('dev-only-master-key-change-me-0123456789'),
  SESSION_TTL_DAYS: z.coerce.number().default(14),
  /** auto = Secure cookies in production. Set false only for plain-HTTP access on a trusted LAN. */
  COOKIE_SECURE: z.enum(['auto', 'true', 'false']).default('auto'),
  STORAGE_DIR: z.preprocess(filled, z.string().default(resolve(__dirname, '../../../storage'))),
  /** Where backups go. Default: STORAGE_DIR/backups. Another disk is safer. */
  BACKUP_DIR: z.preprocess(filled, z.string().optional()),
  /** How that folder is called for the user, when it has another name outside the container. */
  BACKUP_DIR_NAME: z.preprocess(filled, z.string().optional()),
  MAX_BACKUP_MB: z.coerce.number().default(2048),
  MAX_UPLOAD_MB: z.coerce.number().default(5),
  ALLOW_REGISTRATION: z
    .string()
    .default('true')
    .transform((v) => v === 'true'),
  ENABLE_QUEUES: z
    .string()
    .default('true')
    .transform((v) => v === 'true'),
  RUN_WORKER_IN_API: z
    .string()
    .default('true')
    .transform((v) => v === 'true'),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_REDIRECT_URI: z.string().default('http://localhost:3000/api/v1/email/gmail/callback'),
  GITHUB_TOKEN: z.string().optional(),
  /** AI goes through OpenRouter only. A key entered in the app is used before this one. */
  OPENROUTER_API_KEY: z.string().trim().optional(),
  OPENROUTER_BASE_URL: z.string().trim().optional(),
  OPENROUTER_APP_TITLE: z.string().trim().max(60).default('CareerOS'),
  /** Makes the app appear in OpenRouter's public list. Empty: it does not. */
  OPENROUTER_APP_URL: z.string().trim().optional(),
  /** Web search for the researcher. Can also be entered in the app. */
  BRAVE_SEARCH_API_KEY: z.string().trim().optional(),
  ADZUNA_APP_ID: z.string().trim().optional(),
  ADZUNA_APP_KEY: z.string().trim().optional(),
  JOOBLE_API_KEY: z.string().trim().optional(),
  FREELANCER_TOKEN: z.string().trim().optional(),
  FINDWORK_API_KEY: z.string().trim().optional(),
  REED_API_KEY: z.string().trim().optional(),
  USAJOBS_API_KEY: z.string().trim().optional(),
  USAJOBS_EMAIL: z.string().trim().optional(),
  THEMUSE_API_KEY: z.string().trim().optional(),
  HTTP_USER_AGENT: z.string().default('CareerOS/0.1 (personal job research; respects robots.txt)'),
  TZ_DEFAULT: z.string().default('Asia/Kolkata'),
  /** Allow local STDIO MCP servers (runs programs on this machine). Off by default. */
  MCP_ALLOW_STDIO: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),
  MCP_OAUTH_REDIRECT_URI: z.string().default('http://localhost:3000/api/v1/mcp/oauth/callback'),
});

export type AppConfig = z.infer<typeof schema>;

let cached: AppConfig | null = null;
export function config(): AppConfig {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(`Invalid environment: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  }
  if (parsed.data.NODE_ENV === 'production' && parsed.data.CAREEROS_MASTER_KEY.startsWith('dev-only')) {
    throw new Error('Set a real CAREEROS_MASTER_KEY in production.');
  }
  openRouterUrl();
  cached = parsed.data;
  return cached;
}

const OPENROUTER = 'https://openrouter.ai/api/v1';
/** The address of OpenRouter. It is fixed, so the key cannot be sent anywhere else; tests may use a stand-in on this computer. */
export function openRouterUrl(): string {
  const url = (process.env.OPENROUTER_BASE_URL ?? '').trim().replace(/\/+$/, '');
  if (!url || url === OPENROUTER) return OPENROUTER;
  if (process.env.NODE_ENV === 'test' && /^http:\/\/127\.0\.0\.1:\d+\/api\/v1$/.test(url)) return url;
  throw new Error(`OPENROUTER_BASE_URL must be ${OPENROUTER}. The key is sent nowhere else.`);
}

export function resetConfigForTests() {
  cached = null;
}
