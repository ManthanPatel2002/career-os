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
  STORAGE_DIR: z.string().default(resolve(__dirname, '../../../storage')),
  /** Where backups go. Default: STORAGE_DIR/backups. Another disk is safer. */
  BACKUP_DIR: z.string().optional(),
  /** How that folder is called for the user, when it has another name outside the container. */
  BACKUP_DIR_NAME: z.string().optional(),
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
  OLLAMA_URL: z.string().default('http://127.0.0.1:11434'),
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
  cached = parsed.data;
  return cached;
}

export function resetConfigForTests() {
  cached = null;
}
