/**
 * How skills relate. This is a small hand-made map by CareerOS, not ESCO or O*NET data, and it is a hint, not a rule:
 * "builds on" means people usually learn the other one first; "similar" means experience with one helps with the other.
 */
import { SKILL_TAXONOMY, canonicalSkill } from './skills';

export const BUILDS_ON: Record<string, string[]> = {
  TypeScript: ['JavaScript'],
  'React.js': ['JavaScript', 'HTML', 'CSS'],
  'Vue.js': ['JavaScript', 'HTML', 'CSS'],
  Angular: ['TypeScript', 'HTML', 'CSS'],
  'Next.js': ['React.js'],
  Redux: ['React.js'],
  'React Router': ['React.js'],
  'React Hook Form': ['React.js'],
  'TanStack Query': ['React.js'],
  'Tailwind CSS': ['CSS'],
  'Node.js': ['JavaScript'],
  'Express.js': ['Node.js'],
  NestJS: ['Node.js', 'TypeScript'],
  Prisma: ['Node.js', 'SQL'],
  Sequelize: ['Node.js', 'SQL'],
  TypeORM: ['TypeScript', 'SQL'],
  Mongoose: ['Node.js', 'MongoDB'],
  FastAPI: ['Python'],
  Django: ['Python'],
  PostgreSQL: ['SQL'],
  MySQL: ['SQL'],
  Citus: ['PostgreSQL'],
  GraphQL: ['REST APIs'],
  Microservices: ['REST APIs', 'Docker'],
  'Event-Driven Architecture': ['Microservices'],
  Kubernetes: ['Docker', 'Linux'],
  Docker: ['Linux'],
  'CI/CD': ['Git'],
  BullMQ: ['Node.js', 'Redis'],
  Vitest: ['JavaScript'],
  Jest: ['JavaScript'],
  'Machine Learning': ['Python'],
  RAG: ['LLM Integration'],
  'AI Agents': ['LLM Integration'],
  LangChain: ['LLM Integration'],
  LangGraph: ['LangChain', 'AI Agents'],
  'Prompt Engineering': ['LLM Integration'],
  'Design Systems': ['Figma'],
  Prototyping: ['Wireframing'],
  'Power BI': ['Microsoft Excel'],
  'Financial Modelling': ['Microsoft Excel', 'Accounting'],
  Roadmapping: ['Product Management'],
  'People Management': ['Team Leadership'],
  'Team Leadership': ['Mentoring'],
  'Agile Coaching': ['Agile'],
  'Performance Marketing': ['Google Analytics'],
};

const SIMILAR: string[][] = [
  ['React.js', 'Vue.js', 'Angular'],
  ['Java', 'C#', 'Go'],
  ['Express.js', 'NestJS', 'FastAPI', 'Django'],
  ['PostgreSQL', 'MySQL'],
  ['MongoDB', 'DynamoDB'],
  ['Prisma', 'Sequelize', 'TypeORM', 'Mongoose'],
  ['Kafka', 'RabbitMQ', 'BullMQ'],
  ['AWS', 'GCP', 'Azure'],
  ['Jest', 'Vitest'],
  ['Playwright', 'Cypress'],
  ['Twilio', 'Telnyx', 'RingCentral'],
  ['Figma', 'Adobe XD'],
  ['Power BI', 'Tableau'],
  ['Adobe Photoshop', 'Adobe Illustrator'],
  ['Account Management', 'B2B Sales'],
  ['Budgeting', 'Financial Modelling'],
  ['SEO', 'Content Marketing'],
];

export const prerequisites = (skill: string): string[] => BUILDS_ON[canonicalSkill(skill) ?? skill] ?? [];
/** Other skills in the same group, and those that build on this one. */
export function relatedSkills(skill: string): string[] {
  const s = canonicalSkill(skill) ?? skill;
  const next = Object.keys(BUILDS_ON).filter((k) => BUILDS_ON[k].includes(s));
  return [...new Set([...SIMILAR.filter((g) => g.includes(s)).flat(), ...prerequisites(s), ...next])].filter((x) => x !== s);
}
export const similarSkills = (skill: string): string[] => {
  const s = canonicalSkill(skill) ?? skill;
  return [...new Set(SIMILAR.filter((g) => g.includes(s)).flat())].filter((x) => x !== s);
};
/** Names used in the map that the taxonomy does not have (checked by a test). */
export const unknownGraphSkills = () => [...new Set([...Object.keys(BUILDS_ON), ...Object.values(BUILDS_ON).flat(), ...SIMILAR.flat()])].filter((s) => !(s in SKILL_TAXONOMY));
