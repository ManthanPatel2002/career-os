import { skillKey } from './skills';

/**
 * Curated starter question bank so interview preparation works without any LLM.
 * Each question carries the key points a good answer should cover (used for offline self-review).
 */
export interface BankQuestion {
  topic: string;
  category: 'technical' | 'system_design' | 'coding' | 'hr' | 'behavioral' | 'project' | 'case';
  question: string;
  keyPoints: string[];
  difficulty: 'easy' | 'medium' | 'hard';
  /** Only fits software work, whatever its category. */
  software?: boolean;
}

const q = (
  topic: string,
  category: BankQuestion['category'],
  difficulty: BankQuestion['difficulty'],
  question: string,
  keyPoints: string[],
  software = ['technical', 'system_design', 'coding'].includes(category),
): BankQuestion => ({ topic, category, difficulty, question, keyPoints, ...(software ? { software } : {}) });

export const INTERVIEW_BANK: BankQuestion[] = [
  // JavaScript
  q('JavaScript', 'technical', 'easy', 'Explain the event loop, the call stack, and the difference between microtasks and macrotasks.', ['call stack', 'task queue', 'microtask queue (promises)', 'setTimeout is a macrotask', 'microtasks drain before next macrotask']),
  q('JavaScript', 'technical', 'medium', 'What is a closure? Give a practical use and a common pitfall.', ['function + lexical scope', 'data privacy / factories', 'stale closures in loops or React hooks']),
  q('JavaScript', 'technical', 'medium', 'Compare == and ===, and explain how `this` is determined.', ['type coercion', 'strict equality', 'call-site binding', 'arrow functions capture lexical this', 'bind/call/apply']),
  q('JavaScript', 'technical', 'medium', 'How do Promise.all, Promise.allSettled, Promise.race and Promise.any differ?', ['fail-fast vs settle all', 'first settled', 'first fulfilled', 'error aggregation']),
  q('JavaScript', 'technical', 'hard', 'How would you debounce and throttle a function? When do you use each?', ['timer reset', 'leading/trailing', 'search input vs scroll handler']),
  // TypeScript
  q('TypeScript', 'technical', 'easy', 'Difference between `interface` and `type`, and when you would use each.', ['declaration merging', 'unions/intersections', 'extends', 'consistency']),
  q('TypeScript', 'technical', 'medium', 'Explain generics with a constraint and a real example from your code.', ['type parameters', 'extends constraint', 'inference', 'reusable typed utilities']),
  q('TypeScript', 'technical', 'medium', 'What are `unknown`, `any` and `never`? How do you narrow types safely?', ['unknown requires narrowing', 'any disables checks', 'never for exhaustive checks', 'type guards', 'discriminated unions']),
  q('TypeScript', 'technical', 'hard', 'How do you keep API types in sync between backend and frontend?', ['shared package', 'zod schemas / codegen', 'OpenAPI', 'runtime validation']),
  // React
  q('React.js', 'technical', 'easy', 'How does React reconciliation work and why are keys important?', ['virtual DOM diff', 'stable keys', 'index keys break reordering']),
  q('React.js', 'technical', 'medium', 'Explain useEffect dependencies, cleanup, and common bugs.', ['dependency array', 'cleanup on unmount/re-run', 'stale closures', 'infinite loops', 'strict mode double-invoke']),
  q('React.js', 'technical', 'medium', 'When would you use useMemo, useCallback and React.memo? When is it premature?', ['referential equality', 'expensive computation', 'profiling first', 'cost of memoization']),
  q('React.js', 'technical', 'medium', 'Server state vs client state: how do TanStack Query and Redux differ?', ['caching', 'stale-while-revalidate', 'invalidation', 'global UI state']),
  q('React.js', 'technical', 'hard', 'How would you render and keep responsive a grid of 50,000 rows (e.g. AG Grid)?', ['virtualization', 'server-side row model', 'pagination', 'memoized cell renderers']),
  q('React.js', 'technical', 'medium', 'How do you handle forms with validation at scale?', ['React Hook Form', 'uncontrolled inputs', 'schema validation (zod/yup)', 'field arrays', 'error display']),
  // Node
  q('Node.js', 'technical', 'easy', 'Why is Node.js good for I/O-bound work and bad for CPU-bound work? How do you handle CPU work?', ['single-threaded event loop', 'libuv thread pool', 'worker threads', 'offload to queues']),
  q('Node.js', 'technical', 'medium', 'How do you structure error handling in an Express or NestJS API?', ['central error middleware / exception filters', 'operational vs programmer errors', 'async errors', 'consistent error shape']),
  q('Node.js', 'technical', 'medium', 'Explain streams and backpressure with an example.', ['readable/writable', 'pipe/pipeline', 'highWaterMark', 'large file uploads']),
  q('Node.js', 'technical', 'hard', 'How would you design idempotent webhook handling (e.g. Twilio status callbacks)?', ['signature verification', 'idempotency keys', 'dedupe store', 'retries', 'async processing via queue']),
  q('Node.js', 'technical', 'medium', 'How do you secure a Node.js API?', ['input validation', 'authn/authz', 'rate limiting', 'helmet headers', 'secrets management', 'dependency audit']),
  // NestJS
  q('NestJS', 'technical', 'easy', 'Explain modules, providers and dependency injection in NestJS.', ['@Module', 'providers/exports', 'DI container', 'scopes']),
  q('NestJS', 'technical', 'medium', 'Order of guards, interceptors, pipes and exception filters in a request.', ['middleware → guards → interceptors(before) → pipes → handler → interceptors(after) → filters']),
  q('NestJS', 'technical', 'medium', 'How do you implement role-based access control in NestJS?', ['custom decorator with metadata', 'Reflector', 'guard', 'JWT/session user']),
  // MongoDB
  q('MongoDB', 'technical', 'easy', 'When would you embed documents vs reference them?', ['access patterns', '16MB limit', 'unbounded arrays', 'consistency needs']),
  q('MongoDB', 'technical', 'medium', 'How do indexes work in MongoDB? Explain compound index order (ESR rule).', ['B-tree', 'equality-sort-range', 'covered queries', 'explain()']),
  q('MongoDB', 'technical', 'medium', 'Walk through an aggregation pipeline you have written.', ['$match early', '$group', '$lookup', '$facet', 'performance']),
  q('MongoDB', 'technical', 'hard', 'How do transactions work in MongoDB and when do you need them?', ['replica set required', 'multi-document atomicity', 'performance cost', 'schema design to avoid them']),
  // SQL / PostgreSQL
  q('SQL', 'technical', 'easy', 'Explain the different JOIN types with examples.', ['inner', 'left', 'right', 'full', 'cross']),
  q('SQL', 'technical', 'medium', 'What is an index, and when can an index hurt performance?', ['B-tree', 'write overhead', 'low selectivity', 'EXPLAIN ANALYZE']),
  q('SQL', 'technical', 'medium', 'Explain transaction isolation levels and a real anomaly you prevented.', ['read committed', 'repeatable read', 'serializable', 'dirty/non-repeatable/phantom reads']),
  q('SQL', 'technical', 'hard', 'How does a distributed Postgres (e.g. Citus) shard data and what changes for queries?', ['distribution column', 'co-location', 'reference tables', 'cross-shard joins']),
  // Kafka / events
  q('Kafka', 'technical', 'medium', 'Explain topics, partitions, consumer groups and ordering guarantees in Kafka.', ['ordering per partition', 'partition key', 'consumer group rebalancing', 'offsets']),
  q('Kafka', 'technical', 'hard', 'How does CDC with Debezium work, and how would you build a timeline from it?', ['WAL/binlog', 'change events', 'schema evolution', 'stream processing (Flink)', 'idempotent sinks']),
  // Redis
  q('Redis', 'technical', 'medium', 'Common Redis use-cases and how you handle cache invalidation.', ['cache-aside', 'TTL', 'pub/sub', 'rate limiting', 'queues (BullMQ)', 'stampede protection']),
  // AI
  q('RAG', 'technical', 'medium', 'Explain how a RAG pipeline works end to end.', ['chunking', 'embeddings', 'vector/hybrid search', 'reranking', 'grounded prompt', 'citations', 'evaluation']),
  q('RAG', 'technical', 'hard', 'How do you evaluate and improve retrieval quality?', ['golden set', 'recall@k / MRR', 'hybrid dense+sparse', 'chunk size tuning', 'metadata filters']),
  q('AI Agents', 'technical', 'hard', 'How would you design a multi-agent system that is reliable and safe?', ['orchestrator + specialists', 'structured outputs', 'validation', 'tool permissions', 'human approval', 'cost limits', 'evaluation']),
  q('LLM Integration', 'technical', 'medium', 'How do you defend an LLM feature against prompt injection?', ['treat retrieved text as data', 'delimiters', 'least-privilege tools', 'output validation', 'human-in-the-loop']),
  // Real-time
  q('WebRTC', 'technical', 'hard', 'Explain how a WebRTC call is established (signaling, ICE, STUN/TURN).', ['SDP offer/answer', 'signaling server', 'ICE candidates', 'STUN for NAT', 'TURN relay']),
  q('Twilio', 'technical', 'medium', 'How did you integrate SMS and calling in a CRM, and how do you handle delivery status?', ['webhooks', 'status callbacks', 'retries', 'A2P 10DLC registration', 'logging']),
  // System design
  q('System Design', 'system_design', 'hard', 'Design an activity timeline for a CRM that shows every change across entities in real time.', ['event sourcing / CDC', 'Kafka', 'write model vs read model', 'pagination', 'fan-out', 'permissions']),
  q('System Design', 'system_design', 'hard', 'Design a notification service (email, SMS, in-app) with retries and user preferences.', ['queue', 'templates', 'provider abstraction', 'idempotency', 'rate limits', 'DLQ']),
  q('System Design', 'system_design', 'medium', 'Design a URL shortener.', ['ID generation', 'storage', 'caching', 'redirects', 'analytics']),
  q('System Design', 'system_design', 'hard', 'Design a multi-tenant SaaS backend. How do you isolate tenant data?', ['shared schema with tenantId', 'schema per tenant', 'row-level security', 'noisy neighbours']),
  // API design
  q('REST APIs', 'technical', 'medium', 'How do you design pagination, filtering and versioning for a REST API?', ['cursor vs offset', 'consistent query params', '/v1 prefix', 'backward compatibility']),
  q('REST APIs', 'technical', 'medium', 'REST vs GraphQL vs WebSockets: when do you choose each?', ['request/response', 'flexible queries', 'push/real-time']),
  // Coding
  q('Coding', 'coding', 'easy', 'Write a function that groups an array of objects by a key.', ['reduce', 'Map vs object', 'immutability']),
  q('Coding', 'coding', 'medium', 'Implement an LRU cache with O(1) get and put.', ['Map insertion order or hashmap + doubly linked list', 'eviction']),
  q('Coding', 'coding', 'medium', 'Implement a retry with exponential backoff for an async function.', ['attempts', 'delay * 2^n', 'jitter', 'abort on non-retryable errors']),
  q('Coding', 'coding', 'medium', 'Find the first non-repeating character in a string.', ['frequency map', 'two passes', 'O(n)']),
  // HR
  q('HR', 'hr', 'easy', 'Tell me about yourself.', ['current role', 'key projects', 'strengths', 'why this role']),
  q('HR', 'hr', 'easy', 'Why are you looking for a change?', ['growth', 'positive framing', 'no criticism of employer']),
  q('HR', 'hr', 'easy', 'What are your salary expectations and notice period?', ['researched range', 'flexibility', 'exact notice period']),
  q('HR', 'hr', 'easy', 'Where do you see yourself in 3 years?', ['skills growth', 'alignment with company']),
  // Behavioral
  q('Behavioral', 'behavioral', 'medium', 'Tell me about a production incident you handled.', ['STAR', 'impact', 'root cause', 'prevention'], true),
  q('Behavioral', 'behavioral', 'medium', 'Describe a time you disagreed with a technical decision.', ['STAR', 'data-driven', 'respectful', 'outcome'], true),
  q('Behavioral', 'behavioral', 'medium', 'Tell me about a feature you owned end to end.', ['STAR', 'requirements', 'design', 'delivery', 'result'], true),
  q('Behavioral', 'behavioral', 'easy', 'How do you handle tight deadlines?', ['prioritisation', 'communication', 'scope trade-offs']),
  q('Behavioral', 'behavioral', 'easy', 'Tell me about something you did recently that you are proud of.', ['situation', 'your own part', 'result']),
  q('Behavioral', 'behavioral', 'medium', 'Tell me about a time something went wrong at work. What did you do?', ['situation', 'your own part', 'what you changed afterwards']),
  q('Behavioral', 'behavioral', 'medium', 'Describe a time you had to work with someone difficult.', ['situation', 'what you did', 'how it ended']),
  q('Behavioral', 'behavioral', 'medium', 'Tell me about a time you had to learn something quickly.', ['why it was needed', 'how you learned it', 'what you used it for']),
  q('Behavioral', 'behavioral', 'hard', 'Tell me about a decision you made that turned out to be wrong.', ['what you knew then', 'when you noticed', 'what you did', 'what you do differently now']),
  q('Behavioral', 'behavioral', 'hard', 'Tell me about a time you had to convince people who did not agree with you.', ['their view', 'your argument', 'what was agreed', 'result']),
  q('HR', 'hr', 'medium', 'Why should we choose you for this role?', ['what the role needs', 'matching evidence', 'motivation']),
  q('HR', 'hr', 'medium', 'What is one thing you are working on improving?', ['a real weakness', 'what you do about it', 'progress so far']),
  q('HR', 'hr', 'hard', 'We have a candidate with more experience than you. Why would you still be a good choice?', ['calm, no criticism', 'specific strength', 'evidence']),
];

export const INTERVIEW_TOPICS = [...new Set(INTERVIEW_BANK.map((b) => b.topic))];

/** A question about any skill, for work the bank does not cover. The answer is judged as a story, not on facts. */
export function skillQuestion(skill: string, difficulty: BankQuestion['difficulty']): BankQuestion {
  const by = {
    easy: `Where have you used ${skill}, and what for?`,
    medium: `Tell me about a time you used ${skill}. What did you decide, and what changed?`,
    hard: `Tell me about something that went wrong while you were using ${skill}. How did you find out, and what did you do?`,
  };
  return { topic: skill, category: 'behavioral', difficulty, question: by[difficulty], keyPoints: ['where and when', 'what you did yourself', 'what changed because of it'] };
}

/** Whether these skills are software work: at least one of them has technical questions in the bank. */
export const isSoftwareWork = (skills: string[]): boolean => {
  const keys = new Set(skills.map((s) => skillKey(s)));
  return INTERVIEW_BANK.some((b) => b.category === 'technical' && keys.has(skillKey(b.topic)));
};

export interface QuestionPick {
  topics: string[];
  /** Skills the job asks for, most important first. */
  jobSkills: string[];
  /** Skills in the user's profile. */
  mySkills: string[];
  difficulty: BankQuestion['difficulty'] | 'mixed';
  count: number;
  /** Questions answered before, so new ones come first. */
  seen?: string[];
}

/**
 * Questions for one round: about the job's skills first, then your own, with a share of general ones.
 * Software questions appear only for skills the job, your profile or your topics name.
 */
export function pickQuestions(p: QuestionPick): BankQuestion[] {
  const key = (s: string) => skillKey(s);
  const topics = p.topics.map(key);
  const job = p.jobSkills.map(key);
  const mine = p.mySkills.map(key);
  const seen = new Set(p.seen ?? []);
  const level = (d: BankQuestion['difficulty']) => p.difficulty === 'mixed' || d === p.difficulty;
  // The job decides whether this is software work; your own skills only when no job is given.
  const technical = isSoftwareWork(topics.length ? p.topics : job.length ? p.jobSkills : p.mySkills);
  const rank = (b: BankQuestion): number | null => {
    const k = key(b.topic);
    if (topics.length) return topics.includes(k) ? 0 : null;
    if (job.includes(k)) return 1 + job.indexOf(k) / 100;
    if (!job.length && mine.includes(k)) return 2 + mine.indexOf(k) / 100;
    if (b.category === 'system_design' || b.category === 'coding') return technical ? 3 : null;
    return null;
  };
  const by = (xs: Array<{ b: BankQuestion; r: number }>) => xs.sort((x, y) => Number(!level(x.b.difficulty)) - Number(!level(y.b.difficulty)) || Number(seen.has(x.b.question)) - Number(seen.has(y.b.question)) || x.r - y.r).map((x) => x.b);
  const named = by(INTERVIEW_BANK.flatMap((b) => { const r = rank(b); return r === null ? [] : [{ b, r }]; }));
  // One question at a time per topic, so a round does not turn into five questions about one tool.
  const spread: BankQuestion[] = [];
  for (let left = named; left.length; ) {
    const used = new Set<string>();
    const next = left.filter((b) => (used.has(b.topic) ? false : !!used.add(b.topic)));
    spread.push(...next);
    left = left.filter((b) => !next.includes(b));
  }
  const inBank = new Set(INTERVIEW_BANK.map((b) => key(b.topic)));
  const others = (topics.length ? p.topics : job.length ? p.jobSkills : p.mySkills).filter((s) => !inBank.has(key(s))).slice(0, 6).map((s) => skillQuestion(s, p.difficulty === 'mixed' ? 'medium' : p.difficulty));
  const general = by(INTERVIEW_BANK.filter((b) => ['hr', 'behavioral'].includes(b.category) && (!b.software || technical)).map((b, i) => ({ b, r: i })));
  const onlyGeneral = topics.length > 0 && topics.every((t) => ['hr', 'behavioral'].includes(t));
  const share = onlyGeneral ? p.count : Math.max(2, Math.round(p.count / 3));
  // Skills with and without bank questions take turns.
  const about: BankQuestion[] = [];
  for (let i = 0; i < Math.max(spread.length, others.length); i++) about.push(...[spread[i], others[i]].filter(Boolean));
  const picked = [...new Map([...(onlyGeneral ? [] : about.slice(0, Math.max(0, p.count - share))), ...general.filter((g) => !topics.length || onlyGeneral ? !onlyGeneral || topics.includes(key(g.topic)) : true)].map((b) => [b.question, b])).values()];
  return picked.slice(0, p.count);
}
