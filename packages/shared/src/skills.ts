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
  CRM: { aliases: ['crm', 'customer relationship management', 'hubspot', 'salesforce crm', 'zoho crm'], category: 'Concepts' },
  'Role-Based Access Control': { aliases: ['rbac', 'role-based access', 'role based access', 'role-based permission', 'permissions'], category: 'Concepts' },
  'Real-time Systems': { aliases: ['real-time', 'realtime', 'real time'], category: 'Concepts' },
  'Event-Driven Architecture': { aliases: ['event-driven', 'event driven', 'event sourcing'], category: 'Concepts' },
  Agile: { aliases: ['agile', 'scrum', 'kanban'], category: 'Process' },
  // Non-technical and cross-field skills (multi-word aliases only, so ordinary prose does not count as a skill).
  Figma: { aliases: ['figma'], category: 'Design' },
  'Adobe XD': { aliases: ['adobe xd'], category: 'Design' },
  'Adobe Photoshop': { aliases: ['photoshop', 'adobe photoshop'], category: 'Design' },
  'Adobe Illustrator': { aliases: ['adobe illustrator'], category: 'Design' },
  'User Research': { aliases: ['user research', 'usability testing', 'user interviews'], category: 'Design' },
  Wireframing: { aliases: ['wireframing', 'wireframes'], category: 'Design' },
  Prototyping: { aliases: ['prototyping', 'interactive prototypes'], category: 'Design' },
  'Design Systems': { aliases: ['design systems', 'design system'], category: 'Design' },
  'Microsoft Excel': { aliases: ['microsoft excel', 'ms excel', 'advanced excel', 'excel modelling', 'excel modeling'], category: 'Data & Analytics' },
  'Power BI': { aliases: ['power bi', 'powerbi'], category: 'Data & Analytics' },
  Tableau: { aliases: ['tableau'], category: 'Data & Analytics' },
  'Google Analytics': { aliases: ['google analytics', 'ga4'], category: 'Data & Analytics' },
  'A/B Testing': { aliases: ['a/b testing', 'ab testing', 'experimentation'], category: 'Data & Analytics' },
  'Product Management': { aliases: ['product management', 'product strategy', 'product discovery'], category: 'Product' },
  Roadmapping: { aliases: ['roadmapping', 'product roadmap', 'roadmap planning'], category: 'Product' },
  'Requirements Gathering': { aliases: ['requirements gathering', 'requirements analysis', 'user stories'], category: 'Product' },
  'Project Management': { aliases: ['project management', 'project planning', 'pmp', 'prince2'], category: 'Management' },
  'Agile Coaching': { aliases: ['agile coaching', 'scrum master certification', 'csm certified'], category: 'Management' },
  'Stakeholder Management': { aliases: ['stakeholder management', 'stakeholder communication', 'managing stakeholders'], category: 'Management' },
  'People Management': { aliases: ['people management', 'line management', 'managing a team', 'direct reports'], category: 'Leadership' },
  'Team Leadership': { aliases: ['team leadership', 'leading teams', 'team lead experience'], category: 'Leadership' },
  Mentoring: { aliases: ['mentoring', 'mentorship', 'coaching junior'], category: 'Leadership' },
  Hiring: { aliases: ['technical hiring', 'interviewing candidates', 'hiring plan', 'hiring engineers', 'team hiring', 'hiring and mentoring', 'hiring and coaching', 'recruiting and hiring', 'full-cycle recruitment', 'end-to-end recruitment'], category: 'Leadership' },
  'Public Speaking': { aliases: ['public speaking', 'presentation skills', 'conference speaking'], category: 'Communication' },
  Negotiation: { aliases: ['negotiation', 'negotiating'], category: 'Business' },
  'Account Management': { aliases: ['account management', 'key account management'], category: 'Business' },
  'B2B Sales': { aliases: ['b2b sales', 'enterprise sales', 'saas sales'], category: 'Business' },
  'Lead Generation': { aliases: ['lead generation', 'prospecting', 'outbound prospecting'], category: 'Business' },
  'Business Analysis': { aliases: ['business analysis', 'process mapping', 'gap analysis'], category: 'Business' },
  SEO: { aliases: ['seo', 'search engine optimisation', 'search engine optimization'], category: 'Marketing' },
  'Content Marketing': { aliases: ['content marketing', 'content strategy', 'copywriting'], category: 'Marketing' },
  'Social Media Marketing': { aliases: ['social media marketing', 'social media management'], category: 'Marketing' },
  'Performance Marketing': { aliases: ['performance marketing', 'google ads', 'paid social', 'ppc'], category: 'Marketing' },
  'Financial Modelling': { aliases: ['financial modelling', 'financial modeling', 'dcf'], category: 'Finance' },
  Budgeting: { aliases: ['budgeting', 'forecasting', 'budget management'], category: 'Finance' },
  Accounting: { aliases: ['accounting', 'bookkeeping', 'ifrs', 'gaap', 'tally erp'], category: 'Finance' },
  'Supply Chain Management': { aliases: ['supply chain management', 'inventory management', 'demand planning'], category: 'Operations' },
  'Customer Support': { aliases: ['customer support', 'ticketing systems', 'zendesk', 'freshdesk'], category: 'Operations' },
  'Regulatory Compliance': { aliases: ['regulatory compliance', 'gdpr', 'hipaa', 'iso 27001', 'soc 2'], category: 'Domain' },
  Healthcare: { aliases: ['healthcare domain', 'healthcare industry', 'healthcare data', 'healthcare systems', 'ehr', 'emr', 'hl7', 'fhir'], category: 'Domain' },
  Fintech: { aliases: ['fintech', 'payments domain', 'banking domain'], category: 'Domain' },
  'E-commerce': { aliases: ['e-commerce', 'ecommerce', 'online retail'], category: 'Domain' },
};

const aliasIndex: Array<{ alias: string; canonical: string; re: RegExp }> = [];
for (const [canonical, { aliases }] of Object.entries(SKILL_TAXONOMY)) {
  for (const alias of new Set([canonical.toLowerCase(), ...aliases])) {
    const esc = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // “js” in “Node.js” is part of that name, not a mention of JavaScript.
    aliasIndex.push({ alias, canonical, re: new RegExp(`(^|[^a-z0-9+#${alias === 'js' ? '.' : ''}])${esc}(?![a-z0-9+#])`, 'i') });
  }
}
// Longest aliases first so "react native" style phrases win over single words.
aliasIndex.sort((a, b) => b.alias.length - a.alias.length);

// Ambiguous short aliases that only count when context makes them clearly technical.
const AMBIGUOUS = new Set(['go', 'ts', 'js', 'ml', 'sip', 'zoom', 'rest', 'git', 'cdc', 'gpt', 'llm']);

/** Names that are ordinary words in small letters. "Good Excel skills" names the program; "excel at sales" and a line that starts with "Excel in" do not. */
const CAPITAL = [{ canonical: 'Microsoft Excel', re: /(?<!(?:^|[.!?•*\n-])\s*)\bExcel\b|\bExcel\b(?!\s+(?:at|in|as|with|under|through)\b)/ }];

/** Aliases that are ordinary words, so prose containing them is not a mention of the skill. */
const WORDS = new Set(['go', 'ml', 'zoom']);

/** Does the text mention this skill, by any known alias, as a whole word ("Java" is not in "JavaScript")? */
export function mentionsSkill(text: string, skill: string): boolean {
  const hay = ` ${text} `;
  const canonical = canonicalSkill(skill);
  if (canonical) return aliasIndex.some((a) => a.canonical === canonical && !WORDS.has(a.alias) && a.re.test(hay)) || CAPITAL.some((c) => c.canonical === canonical && c.re.test(text));
  const k = skill.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return k.length > 1 && new RegExp(`(^|[^a-z0-9+#])${k}(?![a-z0-9+#])`, 'i').test(hay);
}

/** Skill names that posts mostly use for something else: "our hiring process", "healthcare benefits". Their other aliases still count. */
const BOILERPLATE = new Set(['hiring', 'healthcare']);

/** Words that name a skill only when they stand alone as one: in a sentence "excel" is mostly a verb. */
const ALONE: Record<string, string> = { excel: 'Microsoft Excel' };

/** Return a canonical skill name for any alias, or null if unknown. */
export function canonicalSkill(name: string): string | null {
  const n = name.trim().toLowerCase();
  if (!n) return null;
  if (Object.hasOwn(ALONE, n)) return ALONE[n];
  for (const [canonical, { aliases }] of Object.entries(SKILL_TAXONOMY)) {
    if (canonical.toLowerCase() === n || aliases.includes(n)) return canonical;
  }
  return null;
}

export function skillCategory(name: string): string {
  const c = canonicalSkill(name);
  return c ? SKILL_TAXONOMY[c].category : 'Other';
}

const TECHNICAL = ['AI', 'Backend', 'Concepts', 'Data & Analytics', 'Databases', 'DevOps', 'Frontend', 'Languages', 'Messaging', 'Testing', 'Tools'];
const TECH_WORDS = /\b(?:ai|ml|api|backend|frontend|front|back|cloud|data|databases?|devops|frameworks?|infrastructure|languages?|librar(?:y|ies)|programming|software|testing|tools?|web|message|broker|security)\b/i;
/** A skill with software or data, by the reference list, or by the group the user put it in when the list does not know it. */
export function isTechnicalSkill(name: string, category?: string | null): boolean {
  const c = canonicalSkill(name);
  return c ? TECHNICAL.includes(SKILL_TAXONOMY[c].category) : TECH_WORDS.test(category ?? '');
}

/** Normalise a free-text skill name: canonical if known, otherwise trimmed original. */
export function normalizeSkill(name: string): string {
  return canonicalSkill(name) ?? name.trim();
}

/** Other ways to write the very same name. The remaining aliases are related things, good for matching, wrong as a fact. */
const SAME_NAME = new Set(['js', 'ts', 'csharp', 'c sharp', 'golang', 'k8s', 'postgres', 'mongo', 'amazon web services', 'google cloud', 'google cloud platform', 'react query', 'react-query', 'excel', 'ms excel']);
const letters = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}+#]/gu, '').replace(/(?<=.{2})js$/, '');
/** The name to store and print: tidied spelling, never another skill. "reactjs" is React.js, but "Jenkins" stays Jenkins. */
export function skillName(name: string): string {
  const n = name.trim();
  const c = canonicalSkill(n);
  return c && (letters(c) === letters(n) || SAME_NAME.has(n.toLowerCase())) ? c : n;
}

/** Extract canonical skills mentioned in text. */
export function extractSkills(text: string): string[] {
  const found = new Set<string>();
  const hay = ` ${text} `;
  for (const { alias, canonical, re } of aliasIndex) {
    if (found.has(canonical) || BOILERPLATE.has(alias)) continue;
    if (AMBIGUOUS.has(alias)) {
      // only accept when written in a technical way (e.g. "Go," inside a skills list is too risky)
      if (alias === 'go' || alias === 'ml' || alias === 'zoom') continue;
    }
    if (re.test(hay)) found.add(canonical);
  }
  for (const c of CAPITAL) if (c.re.test(text)) found.add(c.canonical);
  return [...found].sort();
}

/**
 * Skills that a text names, in its own words: "Jenkins" is Jenkins and not CI/CD. A related word in small letters
 * ("deployment", "managed people") is not taken as the name of a skill.
 */
export function namedSkills(text: string): string[] {
  const found = new Map<string, string>();
  const hay = ` ${text} `;
  for (const { alias, canonical, re } of aliasIndex) {
    if (BOILERPLATE.has(alias) || WORDS.has(alias)) continue;
    const at = re.exec(hay);
    if (!at) continue;
    const said = hay.slice(at.index + at[1]!.length, at.index + at[0].length);
    const name = skillName(said);
    if (name !== canonical && !/^\p{Lu}/u.test(said)) continue;
    // "Native" inside "React Native" is part of the longer name that was found first.
    if ([...found.values()].some((n) => n !== name && n.toLowerCase().includes(said.toLowerCase()) && !new RegExp(re.source, 'i').test(hay.replaceAll(n, ' ')))) continue;
    if (!found.has(name.toLowerCase())) found.set(name.toLowerCase(), name);
  }
  for (const c of CAPITAL) if (c.re.test(text)) found.set(c.canonical.toLowerCase(), c.canonical);
  return [...found.values()].sort();
}

export function skillKey(name: string): string {
  return normalizeSkill(name).toLowerCase();
}
