/** The reader as it was before the hiring feed, kept only so that the starting point can be measured again. */
import { budgetIn, classifyLocation, detectEmploymentType, durationIn, extractSalary, extractSkills, extractYears } from '../dist/index.js';

export function readOld(text) {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const titleLine = lines.find((l) => /(hiring|looking for|need|seeking|wanted|opening)/i.test(l)) ?? lines[0] ?? 'Hiring post';
  const role = titleLine.match(/(?:hiring|looking for|need|seeking)\s+(?:an?\s+)?(.{3,80}?)(?:[.!,:]|$| to | for | who )/i)?.[1] ?? titleLine.slice(0, 100);
  const freelance = /(freelanc|contract|project basis|part[\s-]time|gig|one[\s-]time)/i.test(text);
  const loc = classifyLocation({ location: text.slice(0, 500), description: text });
  const type = detectEmploymentType(text);
  const years = extractYears(text);
  budgetIn(text);
  return {
    kind: freelance ? 'project' : 'opening',
    t: [role.replace(/^(a|an)\s/i, '').trim()],
    s: extractSkills(text),
    y: years.min == null ? null : `${years.min}-${years.max ?? ''}`,
    w: loc.workMode === 'unknown' ? null : loc.workMode,
    p: loc.city ? [loc.city] : null,
    e: type === 'unknown' ? null : type,
    pay: extractSalary(text),
    em: text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] ?? null,
    d: durationIn(text),
  };
}
