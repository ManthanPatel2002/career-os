/**
 * Practice scores by fixed rules. They look at what an answer contains, not at whether it is right, and say so.
 * A model, when allowed, scores the same four points, so results stay comparable. None of this predicts an interview.
 */
import { claimsIn, draftAchievement } from './evidence';
import { extractSkills } from './skills';
import { tokenize } from './text';

export const RUBRIC = {
  points: { label: 'Covers what was asked', tip: 'Before you answer, name the two or three points the question is really about.' },
  reasoning: { label: 'Explains why', tip: 'Say why you chose this and what you would lose with the other option.' },
  story: { label: 'Tells it in order', tip: 'Go through situation, task, what you did, and what changed.' },
  own: { label: 'Shows your own part', tip: 'Say “I” for what you did yourself, and name the thing you worked on.' },
  concrete: { label: 'Gives a concrete example', tip: 'Add one real example with a name, a tool or a figure you can defend.' },
  length: { label: 'Right length', tip: 'Aim for one to two minutes: roughly 100 to 250 words.' },
} as const;
export type RubricKey = keyof typeof RUBRIC;

/** The four points that count for a question. */
export const rubricFor = (category: string): RubricKey[] => (['technical', 'system_design', 'coding', 'case'].includes(category) ? ['points', 'reasoning', 'concrete', 'length'] : ['story', 'own', 'concrete', 'length']);

export interface RubricScore {
  key: RubricKey;
  /** 0 to 4. */
  score: number;
  why: string;
}

/** Key points whose words appear in the answer. */
export function pointsCovered(answer: string, keyPoints: string[]): { covered: string[]; missed: string[] } {
  const said = new Set(tokenize(answer));
  const covered: string[] = [];
  const missed: string[] = [];
  for (const kp of keyPoints) {
    const words = tokenize(kp).filter((t) => t.length > 2);
    const hit = words.length ? words.filter((t) => said.has(t)).length / words.length : 0;
    (hit >= 0.5 ? covered : missed).push(kp);
  }
  return { covered, missed };
}

const REASONS = /\b(because|so that|therefore|which means|trade[- ]?offs?|instead of|rather than|compared (?:to|with)|the downside|the cost|depends on|however|on the other hand|unless|otherwise)\b/gi;
const EXAMPLE = /\b(for example|for instance|in my (?:last |current |previous )?(?:project|job|role|team|work)|at my (?:last |current |previous )?(?:job|company)|when i|we had|i (?:once|recently)|in one (?:project|case))\b/i;
const scale = (n: number) => Math.max(0, Math.min(4, Math.round(n)));

/** Score an answer by rules. `score` is the average on a scale of 10. */
export function scoreAnswer(i: { category: string; keyPoints: string[]; answer: string }): { rubric: RubricScore[]; score: number; covered: string[]; missed: string[] } {
  const text = i.answer.trim();
  const words = text.split(/\s+/).filter(Boolean).length;
  const { covered, missed } = pointsCovered(text, i.keyPoints);
  const reasons = new Set((text.match(REASONS) ?? []).map((x) => x.toLowerCase())).size;
  const star = draftAchievement(text).draft;
  const parts = (['situation', 'task', 'action', 'result'] as const).filter((k) => star[k]?.trim());
  const mine = (text.match(/\b(I|my|myself)\b/g) ?? []).length;
  const ours = (text.match(/\b(we|our|us)\b/gi) ?? []).length;
  const named = extractSkills(text).length;
  const figures = claimsIn(text).length;
  const example = EXAMPLE.test(text);
  const by: Record<RubricKey, () => [number, string]> = {
    points: () => (i.keyPoints.length ? [(covered.length / i.keyPoints.length) * 4, covered.length === i.keyPoints.length ? 'Every expected point is there.' : `${covered.length} of ${i.keyPoints.length} expected points found.`] : [2, 'No expected points are listed for this question.']),
    reasoning: () => [reasons * 1.5, reasons ? `Gives ${reasons === 1 ? 'one reason or comparison' : `${reasons} reasons or comparisons`}.` : 'No “because”, no comparison.'],
    story: () => [parts.length, parts.length === 4 ? 'Situation, task, action and result are all there.' : `Missing: ${(['situation', 'task', 'action', 'result'] as const).filter((k) => !parts.includes(k)).join(', ')}.`],
    own: () => (mine + ours === 0 ? [0, 'It does not say who did it.'] : [(mine / (mine + ours)) * 4, mine >= ours ? 'You say what you did yourself.' : 'It says “we” more than “I”.']),
    concrete: () => [(example ? 2 : 0) + Math.min(1, named) + Math.min(1, figures), [example ? 'Points to a real case.' : 'No real case.', named ? '' : 'No tool or method named.', figures ? '' : 'No figure.'].filter(Boolean).join(' ')],
    length: () => [words < 25 ? 0 : words < 50 ? 2 : words < 80 ? 3 : words <= 280 ? 4 : words <= 400 ? 3 : 1, `${words} words.`],
  };
  const rubric = rubricFor(i.category).map((key): RubricScore => {
    const [score, why] = by[key]();
    return { key, score: scale(score), why };
  });
  return { rubric, score: rubricTotal(rubric), covered, missed };
}

export const rubricTotal = (r: RubricScore[]) => (r.length ? Math.round((r.reduce((n, x) => n + x.score, 0) / (r.length * 4)) * 100) / 10 : 0);

export interface PracticeSummary {
  answered: number;
  of: number;
  score: number;
  rubric: Array<{ key: RubricKey; average: number }>;
  topics: Array<{ topic: string; score: number; answered: number }>;
  advice: string[];
}

/** What a finished round shows: the weakest points first, with one piece of advice each. */
export function practiceSummary(answers: Array<{ topic: string; score: number; rubric?: RubricScore[] }>, of: number): PracticeSummary {
  const mean = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : 0);
  const keys = (Object.keys(RUBRIC) as RubricKey[]).map((key) => ({ key, xs: answers.flatMap((a) => (a.rubric ?? []).filter((r) => r.key === key).map((r) => r.score)) })).filter((k) => k.xs.length);
  const rubric = keys.map((k) => ({ key: k.key, average: mean(k.xs) })).sort((a, b) => a.average - b.average);
  const names = [...new Set(answers.map((a) => a.topic))];
  const topics = names.map((topic) => ({ topic, answered: answers.filter((a) => a.topic === topic).length, score: mean(answers.filter((a) => a.topic === topic).map((a) => a.score)) })).sort((a, b) => a.score - b.score);
  return { answered: answers.length, of, score: mean(answers.map((a) => a.score)), rubric, topics, advice: rubric.filter((r) => r.average < 3).slice(0, 3).map((r) => RUBRIC[r.key].tip) };
}
