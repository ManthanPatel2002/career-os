/**
 * Skill taxonomy: canonical name -> aliases (lowercase). Used to extract skills from resumes and
 * job descriptions deterministically, and to compare them without caring about spelling variants.
 */
export const SKILL_TAXONOMY: Record<string, { aliases: string[]; category: string }> = {
  JavaScript: { aliases: ['javascript', 'js', 'es6', 'ecmascript'], category: 'Languages' },
  TypeScript: { aliases: ['typescript', 'ts'], category: 'Languages' },
  Python: { aliases: ['python', 'python3'], category: 'Languages' },
  Java: { aliases: ['java'], category: 'Languages' },
  Go: { aliases: ['golang', 'go lang'], category: 'Languages' },
  'C#': { aliases: ['c#', 'csharp', '.net', 'dotnet'], category: 'Languages' },
  PHP: { aliases: ['php', 'laravel'], category: 'Languages' },
  SQL: { aliases: ['sql'], category: 'Databases' },
  HTML: { aliases: ['html', 'html5'], category: 'Frontend' },
  CSS: { aliases: ['css', 'css3', 'scss', 'sass'], category: 'Frontend' },
  'React.js': { aliases: ['react', 'react.js', 'reactjs', 'react js'], category: 'Frontend' },
  'Next.js': { aliases: ['next.js', 'nextjs', 'next js'], category: 'Frontend' },
  Redux: { aliases: ['redux', 'redux toolkit', 'rtk'], category: 'Frontend' },
  'React Router': { aliases: ['react router', 'react-router'], category: 'Frontend' },
  'React Hook Form': { aliases: ['react hook form', 'react-hook-form'], category: 'Frontend' },
  'TanStack Query': { aliases: ['tanstack query', 'react query', 'react-query', 'tanstack'], category: 'Frontend' },
  'Tailwind CSS': { aliases: ['tailwind', 'tailwindcss', 'tailwind css'], category: 'Frontend' },
  'Angular': { aliases: ['angular', 'angularjs'], category: 'Frontend' },
  'Vue.js': { aliases: ['vue', 'vue.js', 'vuejs', 'nuxt'], category: 'Frontend' },
  'AG Grid': { aliases: ['ag grid', 'ag-grid'], category: 'Frontend' },
  Syncfusion: { aliases: ['syncfusion'], category: 'Frontend' },
  Vite: { aliases: ['vite'], category: 'Frontend' },
  'Node.js': { aliases: ['node', 'node.js', 'nodejs', 'node js'], category: 'Backend' },
  'Express.js': { aliases: ['express', 'express.js', 'expressjs'], category: 'Backend' },
  NestJS: { aliases: ['nestjs', 'nest.js', 'nest js'], category: 'Backend' },
  FastAPI: { aliases: ['fastapi', 'fast api'], category: 'Backend' },
  Django: { aliases: ['django'], category: 'Backend' },
  'REST APIs': { aliases: ['rest', 'rest api', 'rest apis', 'restful', 'restful api', 'restful apis'], category: 'Backend' },
  GraphQL: { aliases: ['graphql', 'apollo'], category: 'Backend' },
  WebSockets: { aliases: ['websocket', 'websockets', 'socket.io', 'socketio'], category: 'Backend' },
  Microservices: { aliases: ['microservices', 'microservice', 'micro-services'], category: 'Backend' },
  Prisma: { aliases: ['prisma'], category: 'Backend' },
  Sequelize: { aliases: ['sequelize'], category: 'Backend' },
  Mongoose: { aliases: ['mongoose'], category: 'Backend' },
  TypeORM: { aliases: ['typeorm'], category: 'Backend' },
  MongoDB: { aliases: ['mongodb', 'mongo', 'mongo db'], category: 'Databases' },
  PostgreSQL: { aliases: ['postgresql', 'postgres', 'psql', 'postgre'], category: 'Databases' },
  MySQL: { aliases: ['mysql'], category: 'Databases' },
  Redis: { aliases: ['redis'], category: 'Databases' },
  Citus: { aliases: ['citus'], category: 'Databases' },
  Elasticsearch: { aliases: ['elasticsearch', 'elastic search', 'opensearch'], category: 'Databases' },
  DynamoDB: { aliases: ['dynamodb'], category: 'Databases' },
  Qdrant: { aliases: ['qdrant'], category: 'AI' },
  Kafka: { aliases: ['kafka', 'apache kafka'], category: 'Messaging' },
  RabbitMQ: { aliases: ['rabbitmq', 'rabbit mq', 'amqp'], category: 'Messaging' },
  Debezium: { aliases: ['debezium', 'cdc', 'change data capture'], category: 'Messaging' },
  Flink: { aliases: ['flink', 'apache flink'], category: 'Messaging' },
  BullMQ: { aliases: ['bullmq', 'bull queue'], category: 'Messaging' },
  Twilio: { aliases: ['twilio'], category: 'Communication' },
  Telnyx: { aliases: ['telnyx'], category: 'Communication' },
  RingCentral: { aliases: ['ringcentral', 'ring central'], category: 'Communication' },
  Zoom: { aliases: ['zoom api', 'zoom sdk', 'zoom'], category: 'Communication' },
  WebRTC: { aliases: ['webrtc'], category: 'Communication' },
  SIP: { aliases: ['sip', 'voip'], category: 'Communication' },
  Docker: { aliases: ['docker', 'docker compose', 'containers'], category: 'DevOps' },
  Kubernetes: { aliases: ['kubernetes', 'k8s'], category: 'DevOps' },
  AWS: { aliases: ['aws', 'amazon web services', 'ec2', 's3', 'lambda'], category: 'DevOps' },
  GCP: { aliases: ['gcp', 'google cloud'], category: 'DevOps' },
  Azure: { aliases: ['azure'], category: 'DevOps' },
  'CI/CD': { aliases: ['ci/cd', 'cicd', 'github actions', 'gitlab ci', 'jenkins'], category: 'DevOps' },
  Git: { aliases: ['git', 'github', 'gitlab', 'bitbucket'], category: 'Tools' },
  Linux: { aliases: ['linux', 'ubuntu'], category: 'Tools' },
  Jira: { aliases: ['jira'], category: 'Tools' },
  Postman: { aliases: ['postman'], category: 'Tools' },
  Sentry: { aliases: ['sentry'], category: 'Tools' },
  SonarQube: { aliases: ['sonarqube', 'sonar'], category: 'Tools' },
  Jest: { aliases: ['jest'], category: 'Testing' },
  Vitest: { aliases: ['vitest'], category: 'Testing' },
  Playwright: { aliases: ['playwright'], category: 'Testing' },
  Cypress: { aliases: ['cypress'], category: 'Testing' },
  'Unit Testing': { aliases: ['unit testing', 'unit tests', 'tdd'], category: 'Testing' },
  Zod: { aliases: ['zod'], category: 'Backend' },
  'LLM Integration': { aliases: ['llm', 'llms', 'large language model', 'openai', 'gpt', 'claude', 'anthropic', 'gemini', 'ollama'], category: 'AI' },
  RAG: { aliases: ['rag', 'retrieval augmented generation', 'retrieval-augmented generation', 'vector search', 'vector database', 'embeddings'], category: 'AI' },
  'AI Agents': { aliases: ['ai agent', 'ai agents', 'agentic', 'agentic ai', 'multi-agent', 'multi agent', 'autonomous agents'], category: 'AI' },
  LangChain: { aliases: ['langchain', 'lang chain'], category: 'AI' },
  LangGraph: { aliases: ['langgraph', 'lang graph'], category: 'AI' },
  'Prompt Engineering': { aliases: ['prompt engineering', 'prompting'], category: 'AI' },
  'Machine Learning': { aliases: ['machine learning', 'ml', 'pytorch', 'tensorflow', 'scikit-learn'], category: 'AI' },
  'System Design': { aliases: ['system design', 'distributed systems', 'scalable systems', 'scalability'], category: 'Concepts' },
  'SaaS': { aliases: ['saas', 'multi-tenant', 'multitenant'], category: 'Concepts' },
  CRM: { aliases: ['crm', 'customer relationship management'], category: 'Concepts' },
  'Role-Based Access Control': { aliases: ['rbac', 'role-based access', 'role based access', 'role-based permission', 'permissions'], category: 'Concepts' },
  'Real-time Systems': { aliases: ['real-time', 'realtime', 'real time'], category: 'Concepts' },
  'Event-Driven Architecture': { aliases: ['event-driven', 'event driven', 'event sourcing'], category: 'Concepts' },
  Agile: { aliases: ['agile', 'scrum', 'kanban'], category: 'Process' },
};

const aliasIndex: Array<{ alias: string; canonical: string; re: RegExp }> = [];
for (const [canonical, { aliases }] of Object.entries(SKILL_TAXONOMY)) {
  for (const alias of new Set([canonical.toLowerCase(), ...aliases])) {
    const esc = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    aliasIndex.push({ alias, canonical, re: new RegExp(`(^|[^a-z0-9+#])${esc}(?![a-z0-9+#])`, 'i') });
  }
}
// Longest aliases first so "react native" style phrases win over single words.
aliasIndex.sort((a, b) => b.alias.length - a.alias.length);

// Ambiguous short aliases that only count when context makes them clearly technical.
const AMBIGUOUS = new Set(['go', 'ts', 'js', 'ml', 'sip', 'zoom', 'rest', 'git', 'cdc', 'gpt', 'llm']);

/** Return a canonical skill name for any alias, or null if unknown. */
export function canonicalSkill(name: string): string | null {
  const n = name.trim().toLowerCase();
  if (!n) return null;
  for (const [canonical, { aliases }] of Object.entries(SKILL_TAXONOMY)) {
    if (canonical.toLowerCase() === n || aliases.includes(n)) return canonical;
  }
  return null;
}

export function skillCategory(name: string): string {
  const c = canonicalSkill(name);
  return c ? SKILL_TAXONOMY[c].category : 'Other';
}

/** Normalise a free-text skill name: canonical if known, otherwise trimmed original. */
export function normalizeSkill(name: string): string {
  return canonicalSkill(name) ?? name.trim();
}

/** Extract canonical skills mentioned in text. */
export function extractSkills(text: string): string[] {
  const found = new Set<string>();
  const hay = ` ${text} `;
  for (const { alias, canonical, re } of aliasIndex) {
    if (found.has(canonical)) continue;
    if (AMBIGUOUS.has(alias)) {
      // only accept when written in a technical way (e.g. "Go," inside a skills list is too risky)
      if (alias === 'go' || alias === 'ml' || alias === 'zoom') continue;
    }
    if (re.test(hay)) found.add(canonical);
  }
  return [...found].sort();
}

export function skillKey(name: string): string {
  return normalizeSkill(name).toLowerCase();
}
