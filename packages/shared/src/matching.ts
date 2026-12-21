import {
  DEFAULT_MATCH_WEIGHTS,
  SENIORITY_LEVELS,
  type LocationTier,
  type MatchWeights,
  type Seniority,
  type WorkMode,
} from './constants';
import type { ExtractedRequirements } from './requirements';
import { skillKey } from './skills';
import { clamp, cosineBow } from './text';

export interface MatchProfileInput {
  /** Verified (or user-entered) skills with evidence counts. */
  skills: Array<{ name: string; evidenceCount: number; verified: boolean }>;
  totalYears: number;
  seniority: Seniority;
  experienceTexts: Array<{ id: string; text: string; label: string }>;
  projects: Array<{ id: string; name: string; text: string; skills: string[] }>;
  preferredTiers: LocationTier[];
  preferredWorkModes: WorkMode[];
  hasDegree: boolean;
  certifications: string[];
  expectedSalaryMin?: number | null;
  salaryCurrency?: string | null;
  /** Titles you target (preferences, headline, past roles). Used for the role-fit check. */
  targetTitles?: string[];
}

export interface MatchJobInput {
  title: string;
  description: string;
  locationTier: LocationTier;
  workMode: WorkMode;
  indiaEligible: boolean;
  requirements: ExtractedRequirements;
}

export interface FactorScore {
  key: keyof MatchWeights;
  label: string;
  weight: number;
  /** 0..1 raw factor score */
  score: number;
  /** contribution to the 0..100 total */
  points: number;
  detail: string;
}

export interface MatchResult {
  score: number;
  factors: FactorScore[];
  matchedSkills: string[];
  matchedPreferredSkills: string[];
  missingSkills: string[];
  missingPreferredSkills: string[];
  unverifiedSkillMatches: string[];
  relevantProjects: Array<{ id: string; name: string; similarity: number; sharedSkills: string[] }>;
  relevantExperience: Array<{ id: string; label: string; similarity: number }>;
  experienceGap: string | null;
  locationCompatibility: string;
  concerns: string[];
  reasonsToApply: string[];
  reasonsNotToApply: string[];
  nextSteps: string[];
  weights: MatchWeights;
  algorithmVersion: string;
}

export type SimilarityFn = (a: string, b: string) => number;

export const MATCH_ALGORITHM_VERSION = 'v2-deterministic';

const TECH_ROLE = /\b(develop(er|ment)|engineer(ing)?|software|programmer|coder|full[- ]?stack|front[- ]?end|back[- ]?end|web|mobile|android|ios|devops|sre|cloud|data|machine learning|ml|ai|llm|architect|sde|qa|test automation|mern|mean|react|node|python|java|typescript|javascript|php|golang|\.net|technical lead|tech lead|cto)\b/i;
const TITLE_STOP = new Set(['senior', 'junior', 'jr', 'sr', 'lead', 'principal', 'staff', 'associate', 'intern', 'remote', 'the', 'and', 'of', 'for', 'with', 'in', 'a', 'mid', 'level', 'i', 'ii', 'iii', 'f', 'm', 'd', 'w', 'x']);
const titleTokens = (t: string) => t.toLowerCase().split(/[^a-z0-9.+#]+/).filter((w) => w.length > 1 && !TITLE_STOP.has(w));

/**
 * Role fit (0.3–1): is this job in the same field as the roles you target? Deterministic:
 * shared title words with your target titles, a recognised technical role, or strong skill overlap.
 */
export function roleFit(jobTitle: string, targetTitles: string[], matchedSkillCount: number): { fit: number; detail: string } {
  const jt = new Set(titleTokens(jobTitle));
  const targets = targetTitles.filter(Boolean);
  const best = targets.reduce((m, t) => Math.max(m, titleTokens(t).filter((w) => jt.has(w)).length), 0);
  const targetsAreTech = !targets.length || targets.some((t) => TECH_ROLE.test(t));
  if (best >= 2) return { fit: 1, detail: 'Title matches your target roles' };
  if (targetsAreTech && TECH_ROLE.test(jobTitle)) return { fit: best >= 1 ? 1 : 0.9, detail: 'Technical role in your field' };
  if (best === 1) return { fit: 0.75, detail: 'Title partly matches your target roles' };
  if (matchedSkillCount >= 3) return { fit: 0.7, detail: 'Title is outside your target roles, but the skills overlap' };
  return { fit: 0.3, detail: 'Role appears to be outside your field' };
}

export function normalizeWeights(w: Partial<MatchWeights> | null | undefined): MatchWeights {
  const merged = { ...DEFAULT_MATCH_WEIGHTS, ...(w ?? {}) } as MatchWeights;
  const total = Object.values(merged).reduce((a, b) => a + Math.max(0, b), 0);
  if (!total) return { ...DEFAULT_MATCH_WEIGHTS };
  const out = {} as MatchWeights;
  for (const k of Object.keys(merged) as Array<keyof MatchWeights>) out[k] = (Math.max(0, merged[k]) / total) * 100;
  return out;
}

const LABELS: Record<keyof MatchWeights, string> = {
  skills: 'Skills match',
  experience: 'Experience match',
  projects: 'Project relevance',
  responsibilities: 'Responsibilities match',
  seniority: 'Seniority match',
  location: 'Location & work mode',
  other: 'Other requirements',
};

/**
 * Explainable, deterministic match score (0-100). This is a profile-fit indicator, NOT a
 * probability of being hired. An LLM may later add narrative text but never changes the number.
 */
export function computeMatch(
  profile: MatchProfileInput,
  job: MatchJobInput,
  weightsIn?: Partial<MatchWeights> | null,
  similarity: SimilarityFn = cosineBow,
): MatchResult {
  const weights = normalizeWeights(weightsIn);
  const req = job.requirements;
  const mySkills = new Map(profile.skills.map((s) => [skillKey(s.name), s]));

  // --- Skills (required count double vs preferred) ---
  const matchedSkills: string[] = [];
  const missingSkills: string[] = [];
  const unverified: string[] = [];
  for (const s of req.requiredSkills) {
    const mine = mySkills.get(skillKey(s));
    if (mine) {
      matchedSkills.push(s);
      if (!mine.verified) unverified.push(s);
    } else missingSkills.push(s);
  }
  const matchedPreferred = req.preferredSkills.filter((s) => mySkills.has(skillKey(s)));
  const missingPreferred = req.preferredSkills.filter((s) => !mySkills.has(skillKey(s)));
  const reqTotal = req.requiredSkills.length * 2 + req.preferredSkills.length;
  let skillScore: number;
  if (!reqTotal) skillScore = 0.5; // no skills detected: neutral, flagged as concern
  else {
    const verifiedReq = matchedSkills.filter((s) => !unverified.includes(s)).length;
    const unverifiedReq = unverified.length;
    const rawSkill = (verifiedReq * 2 + unverifiedReq * 1.2 + matchedPreferred.length) / reqTotal;
    // Few detected skills = weak evidence: blend toward a low prior so one generic match cannot dominate.
    const evidence = Math.min(1, (req.requiredSkills.length + req.preferredSkills.length) / 4);
    skillScore = rawSkill * evidence + 0.3 * (1 - evidence);
  }
  const role = roleFit(job.title, profile.targetTitles ?? [], matchedSkills.length + matchedPreferred.length);

  // --- Experience years ---
  let expScore = 0.7;
  let experienceGap: string | null = null;
  const yrs = profile.totalYears;
  if (req.minYears !== null) {
    if (yrs >= req.minYears) {
      expScore = 1;
      if (req.maxYears !== null && yrs > req.maxYears + 2) {
        expScore = 0.75;
        experienceGap = `You have ${yrs} years; the role asks for ${req.minYears}-${req.maxYears}. You may be over-qualified.`;
      }
    } else {
      const gap = req.minYears - yrs;
      expScore = clamp(1 - gap / Math.max(req.minYears, 3));
      experienceGap = `Role asks for ${req.minYears}+ years; you have ${yrs}. Gap of ${gap.toFixed(1)} years.`;
    }
  }

  // --- Projects relevance ---
  const reqKeys = new Set([...req.requiredSkills, ...req.preferredSkills].map(skillKey));
  const projectScores = profile.projects
    .map((p) => {
      const shared = p.skills.filter((s) => reqKeys.has(skillKey(s)));
      const sim = similarity(`${job.title}\n${job.description}`, p.text);
      const skillOverlap = reqKeys.size ? shared.length / reqKeys.size : 0;
      return { id: p.id, name: p.name, similarity: clamp(0.6 * sim + 0.4 * skillOverlap * 1.5), sharedSkills: shared };
    })
    .sort((a, b) => b.similarity - a.similarity);
  const topProj = projectScores.slice(0, 3);
  const projScore = topProj.length
    ? clamp((topProj.reduce((a, b) => a + b.similarity, 0) / topProj.length) * 2.2) * role.fit
    : 0;

  // --- Responsibilities ---
  const respText = req.responsibilities.join('\n') || job.description.slice(0, 3000);
  const expScores = profile.experienceTexts
    .map((e) => ({ id: e.id, label: e.label, similarity: similarity(respText, e.text) }))
    .sort((a, b) => b.similarity - a.similarity);
  const respScore = expScores.length ? clamp((expScores[0].similarity - 0.05) / 0.45) * role.fit : 0;

  // --- Seniority ---
  let senScore = 0.7;
  if (req.seniority) {
    const d = SENIORITY_LEVELS.indexOf(req.seniority) - SENIORITY_LEVELS.indexOf(profile.seniority);
    senScore = d === 0 ? 1 : d === 1 ? 0.65 : d === -1 ? 0.8 : d > 1 ? 0.25 : 0.5;
  }

  // Years and level only count fully when the role is in your field.
  expScore *= role.fit;
  senScore *= role.fit;

  // --- Location & work mode ---
  let locScore = 0.3;
  let locationCompatibility = 'Location outside your preferred areas.';
  if (profile.preferredTiers.includes(job.locationTier)) {
    const rank = profile.preferredTiers.indexOf(job.locationTier);
    locScore = clamp(1 - rank * 0.08);
    locationCompatibility = `Matches preferred location priority #${rank + 1}.`;
  }
  if (job.workMode === 'remote' && !job.indiaEligible && job.locationTier === 6) {
    locScore = Math.min(locScore, 0.4);
    locationCompatibility = 'Remote role, but the posting does not clearly accept candidates in India.';
  }
  if (job.workMode !== 'unknown' && profile.preferredWorkModes.length && !profile.preferredWorkModes.includes(job.workMode)) {
    locScore *= 0.6;
    locationCompatibility += ` Work mode "${job.workMode}" is not in your preferences.`;
  }

  // --- Other requirements ---
  const otherParts: number[] = [];
  const concerns: string[] = [];
  if (req.degreeRequired) otherParts.push(profile.hasDegree ? 1 : 0.2);
  if (req.certifications.length) {
    const have = req.certifications.filter((c) => profile.certifications.some((m) => m.toLowerCase().includes(c.toLowerCase())));
    otherParts.push(have.length / req.certifications.length);
    if (have.length < req.certifications.length) concerns.push(`Asks for certifications you have not listed: ${req.certifications.join(', ')}.`);
  }
  if (req.salary && profile.expectedSalaryMin && req.salary.currency === (profile.salaryCurrency ?? 'INR') && req.salary.period === 'year') {
    const max = req.salary.max ?? req.salary.min ?? 0;
    otherParts.push(max >= profile.expectedSalaryMin ? 1 : 0.3);
    if (max < profile.expectedSalaryMin) concerns.push('Posted salary is below your expected minimum.');
  }
  const otherScore = otherParts.length ? otherParts.reduce((a, b) => a + b, 0) / otherParts.length : 0.8;

  const raw: Record<keyof MatchWeights, [number, string]> = {
    skills: [skillScore, `${matchedSkills.length}/${req.requiredSkills.length} required, ${matchedPreferred.length}/${req.preferredSkills.length} preferred`],
    experience: [expScore, req.minYears === null ? 'No explicit years requirement found' : `Needs ${req.minYears}${req.maxYears ? `-${req.maxYears}` : '+'} yrs, you have ${yrs}`],
    projects: [projScore, topProj[0] ? `Best: ${topProj[0].name}` : 'No projects in profile'],
    responsibilities: [respScore, expScores[0] ? `Closest: ${expScores[0].label}` : 'No experience entries'],
    seniority: [senScore, `${req.seniority ? `Role level: ${req.seniority}, yours: ${profile.seniority}` : 'Level not stated'}${role.fit < 1 ? ` · ${role.detail}` : ''}`],
    location: [locScore, locationCompatibility],
    other: [otherScore, otherParts.length ? 'Degree / certifications / salary checked' : 'No extra requirements detected'],
  };
  const factors: FactorScore[] = (Object.keys(raw) as Array<keyof MatchWeights>).map((k) => ({
    key: k,
    label: LABELS[k],
    weight: Math.round(weights[k] * 10) / 10,
    score: Math.round(raw[k][0] * 1000) / 1000,
    points: Math.round(raw[k][0] * weights[k] * 10) / 10,
    detail: raw[k][1],
  }));
  const score = Math.round(factors.reduce((a, f) => a + f.points, 0));

  if (role.fit < 0.75) concerns.push(`${role.detail}: experience, seniority, projects and responsibilities are scaled by ${role.fit}.`);
  if (!req.requiredSkills.length) concerns.push('Could not detect specific skills in the description; skill score is neutral.');
  if (unverified.length) concerns.push(`Some matched skills are not yet verified in your profile: ${unverified.join(', ')}.`);
  if (experienceGap) concerns.push(experienceGap);
  if (missingSkills.length) concerns.push(`Missing required skills: ${missingSkills.join(', ')}.`);

  const reasonsToApply: string[] = [];
  if (matchedSkills.length) reasonsToApply.push(`You match ${matchedSkills.length} required skill(s): ${matchedSkills.slice(0, 8).join(', ')}.`);
  if (topProj[0] && topProj[0].similarity > 0.25) reasonsToApply.push(`Your project "${topProj[0].name}" is relevant (${topProj[0].sharedSkills.join(', ') || 'similar domain'}).`);
  if (expScore >= 1 && req.minYears !== null) reasonsToApply.push('Your experience meets the stated years requirement.');
  if (locScore >= 0.9) reasonsToApply.push(locationCompatibility);

  const reasonsNotToApply: string[] = [];
  if (missingSkills.length > Math.max(2, matchedSkills.length)) reasonsNotToApply.push('More required skills are missing than matched.');
  if (senScore <= 0.25) reasonsNotToApply.push('Role seniority is well above your current level.');
  if (locScore < 0.4) reasonsNotToApply.push('Location or work mode does not fit your preferences.');
  if (expScore < 0.5 && role.fit >= 0.75) reasonsNotToApply.push('Significant experience gap.');
  if (role.fit < 0.5) reasonsNotToApply.push('The role appears to be outside your field.');

  const nextSteps: string[] = [];
  if (score >= 70) nextSteps.push('Shortlist and generate a tailored resume and cover letter.');
  else if (score >= 50) nextSteps.push('Review the missing skills; apply if you can show related experience.');
  else nextSteps.push('Low fit: consider skipping unless the company is a priority.');
  if (missingSkills.length) nextSteps.push(`Prepare to address: ${missingSkills.slice(0, 5).join(', ')}.`);
  if (unverified.length) nextSteps.push('Verify the unverified skills in Career Profile (add evidence).');

  return {
    score,
    factors,
    matchedSkills,
    matchedPreferredSkills: matchedPreferred,
    missingSkills,
    missingPreferredSkills: missingPreferred,
    unverifiedSkillMatches: unverified,
    relevantProjects: topProj.filter((p) => p.similarity > 0.05),
    relevantExperience: expScores.slice(0, 3),
    experienceGap,
    locationCompatibility,
    concerns,
    reasonsToApply,
    reasonsNotToApply,
    nextSteps,
    weights,
    algorithmVersion: MATCH_ALGORITHM_VERSION,
  };
}

export function seniorityFromYears(years: number): Seniority {
  if (years < 1) return 'junior';
  if (years < 5) return 'mid';
  if (years < 9) return 'senior';
  return 'lead';
}
