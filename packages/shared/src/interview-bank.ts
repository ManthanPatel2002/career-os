/**
 * Curated starter question bank so interview preparation works without any LLM.
 * Each question carries the key points a good answer should cover (used for offline self-review).
 */
export interface BankQuestion {
  topic: string;
  category: 'technical' | 'system_design' | 'coding' | 'hr' | 'behavioral' | 'project';
  question: string;
  keyPoints: string[];
  difficulty: 'easy' | 'medium' | 'hard';
}

const q = (
  topic: string,
  category: BankQuestion['category'],
  difficulty: BankQuestion['difficulty'],
  question: string,
  keyPoints: string[],
): BankQuestion => ({ topic, category, difficulty, question, keyPoints });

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
  q('Behavioral', 'behavioral', 'medium', 'Tell me about a production incident you handled.', ['STAR', 'impact', 'root cause', 'prevention']),
  q('Behavioral', 'behavioral', 'medium', 'Describe a time you disagreed with a technical decision.', ['STAR', 'data-driven', 'respectful', 'outcome']),
  q('Behavioral', 'behavioral', 'medium', 'Tell me about a feature you owned end to end.', ['STAR', 'requirements', 'design', 'delivery', 'result']),
  q('Behavioral', 'behavioral', 'easy', 'How do you handle tight deadlines?', ['prioritisation', 'communication', 'scope trade-offs']),
];

export const INTERVIEW_TOPICS = [...new Set(INTERVIEW_BANK.map((b) => b.topic))];
