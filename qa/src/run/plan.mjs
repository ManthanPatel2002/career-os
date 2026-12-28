/** Which tests belong to which kind of run. */
import { MODULES } from '../map/modules.mjs';

export const PROFILES = { complete: 'Complete run', quick: 'Quick run', full: 'Full run', module: 'One area', regression: 'Earlier bugs', daily: 'Daily run' };
/** Areas that the daily run always looks at. */
export const CRITICAL = ['auth', 'security', 'applications', 'resume', 'researcher'];

export function planOf({ profile, options, changedModules = [] }) {
  const all = { profile, name: PROFILES[profile], scope: null, folders: null, grep: null, existing: true };
  if (profile === 'quick') return { ...all, folders: ['pages', 'journeys', 'api', 'security'], grep: '@quick', existing: false, tag: 'quick' };
  if (profile === 'regression') return { ...all, folders: ['regression'], existing: false };
  if (profile === 'module') return { ...all, name: `One area: ${options.module}`, scope: [options.module], grep: `@${options.module}\\b` };
  if (profile === 'daily') { const scope = [...new Set([...CRITICAL, ...changedModules])]; return { ...all, scope: scope.length >= MODULES.length ? null : scope, grep: null, daily: true, existing: true, changed: changedModules }; }
  return all;
}
/** The rule for one existing test file. The daily run takes the existing tests of the changed areas and of login only. */
export function wantExisting(plan, modulesOfTest) {
  if (!plan.existing) return () => false;
  if (plan.daily) { const s = new Set(['auth', ...plan.changed]); return (f) => modulesOfTest(f).some((m) => s.has(m)); }
  if (plan.scope) return (f) => modulesOfTest(f).some((m) => plan.scope.includes(m));
  return () => true;
}
/** Daily: critical and quick tests, the earlier bugs, the journeys, and everything of the changed areas. */
export function grepFor(plan, folder) {
  if (plan.daily) return ['journeys', 'regression'].includes(folder) ? null : `@quick\\b|${plan.changed.map((m) => `@${m}\\b`).join('|') || '@quick\\b'}`;
  return folder === 'regression' && plan.profile === 'regression' ? null : plan.grep;
}
