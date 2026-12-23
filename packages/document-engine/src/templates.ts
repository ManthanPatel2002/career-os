/**
 * Templates are settings for one engine, not separate programs. `ats` groups them: "first" is one column with known headings and
 * nothing in the way of a reading program; the label is only shown while the reading test in templates.test.ts passes.
 */
import type { ResumeDesign } from '@careeros/shared';
import type { FontKey } from './fonts';

export type HeadingStyle = 'rule' | 'caps' | 'bar' | 'plain' | 'box';
export interface Template {
  key: string;
  name: string;
  about: string;
  for: string;
  ats: 'first' | 'visual';
  font: FontKey;
  size: number;
  spacing: number;
  /** Points on each side of the page. */
  margin: number;
  accent: string;
  heading: HeadingStyle;
  header: 'left' | 'center' | 'band';
  nameSize: number;
  /** `line`: title, company and dates in one line. `stacked`: the company stands under the title. */
  entry: 'line' | 'stacked';
  order: string[];
  /** Sections of the narrow column. Empty: one column. */
  side: string[];
  sideOn?: 'left' | 'right';
  photo: boolean;
  pictures: boolean;
}
const FIRST: Pick<Template, 'ats' | 'side' | 'photo' | 'pictures'> = { ats: 'first', side: [], photo: false, pictures: false };
const VISUAL = { ats: 'visual' } as const;

export const TEMPLATES: Template[] = [
  { ...FIRST, key: 'classic-professional', name: 'Classic professional', about: 'Serif letters, centred name, thin lines.', for: 'Any profession, formal employers', font: 'tinos', size: 10.5, spacing: 1, margin: 54, accent: '#1f3a5f', heading: 'rule', header: 'center', nameSize: 21, entry: 'line', order: ['summary', 'experience', 'education', 'skills', 'projects', 'certifications'] },
  { ...FIRST, key: 'modern-single-column', name: 'Modern single column', about: 'Clear letters, the company under the title.', for: 'Any profession', font: 'carlito', size: 10.5, spacing: 1.02, margin: 50, accent: '#0b5f4f', heading: 'rule', header: 'left', nameSize: 24, entry: 'stacked', order: ['summary', 'skills', 'experience', 'projects', 'education', 'certifications'] },
  { ...FIRST, key: 'software-developer', name: 'Software developer', about: 'Skills in groups first, then work and projects.', for: 'Developers and testers', font: 'carlito', size: 10.2, spacing: 0.98, margin: 46, accent: '#1d4ed8', heading: 'rule', header: 'left', nameSize: 22, entry: 'line', order: ['summary', 'skills', 'experience', 'projects', 'open_source', 'education', 'certifications'] },
  { ...FIRST, key: 'technical-specialist', name: 'Technical specialist', about: 'Skills and certificates before the work history.', for: 'Technicians, engineers, laboratory work', font: 'arimo', size: 9.6, spacing: 1, margin: 50, accent: '#334155', heading: 'bar', header: 'left', nameSize: 20, entry: 'line', order: ['summary', 'skills', 'certifications', 'experience', 'projects', 'education'] },
  { ...FIRST, key: 'entry-level', name: 'Entry level', about: 'Education and projects first.', for: 'Students, first job, internship', font: 'carlito', size: 11, spacing: 1.06, margin: 56, accent: '#7c2d12', heading: 'rule', header: 'center', nameSize: 24, entry: 'stacked', order: ['summary', 'education', 'projects', 'skills', 'experience', 'volunteering', 'certifications'] },
  { ...FIRST, key: 'experienced-professional', name: 'Experienced professional', about: 'The work history leads, with room to read.', for: 'Ten years and more', font: 'carlito', size: 10.8, spacing: 1.05, margin: 56, accent: '#374151', heading: 'caps', header: 'left', nameSize: 24, entry: 'stacked', order: ['summary', 'experience', 'leadership', 'education', 'skills', 'certifications', 'projects'] },
  { ...FIRST, key: 'senior-engineer', name: 'Senior engineer', about: 'Compact, for a long history on two pages.', for: 'Senior and lead engineers', font: 'arimo', size: 9.2, spacing: 0.96, margin: 46, accent: '#0f766e', heading: 'rule', header: 'left', nameSize: 20, entry: 'line', order: ['summary', 'experience', 'projects', 'skills', 'open_source', 'patent', 'education', 'certifications'] },
  { ...FIRST, key: 'minimalist', name: 'Minimalist', about: 'Black on white, no lines, wide margins.', for: 'Any profession', font: 'arimo', size: 9.8, spacing: 1.08, margin: 68, accent: '#111111', heading: 'plain', header: 'left', nameSize: 18, entry: 'line', order: ['summary', 'experience', 'projects', 'education', 'skills', 'certifications'] },
  { ...VISUAL, key: 'modern-professional', name: 'Modern professional', about: 'Contact, skills and education in a tinted column.', for: 'Sending to a person', font: 'carlito', size: 10.2, spacing: 1.02, margin: 40, accent: '#0b5f4f', heading: 'rule', header: 'left', nameSize: 26, entry: 'stacked', order: ['summary', 'experience', 'projects', 'certifications'], side: ['contact', 'skills', 'education', 'language', 'interest'], sideOn: 'left', photo: true, pictures: false },
  { ...VISUAL, key: 'creative', name: 'Creative', about: 'Coloured top, narrow column on the right.', for: 'Design, media, marketing', font: 'arimo', size: 9.4, spacing: 1.05, margin: 42, accent: '#9d174d', heading: 'caps', header: 'band', nameSize: 28, entry: 'stacked', order: ['summary', 'experience', 'projects', 'education'], side: ['skills', 'certifications', 'award', 'language', 'interest'], sideOn: 'right', photo: true, pictures: true },
  { ...VISUAL, key: 'portfolio', name: 'Portfolio', about: 'Projects with a picture come first.', for: 'Showing finished work', font: 'carlito', size: 10.5, spacing: 1.05, margin: 48, accent: '#4c1d95', heading: 'box', header: 'band', nameSize: 26, entry: 'stacked', order: ['summary', 'projects', 'skills', 'experience', 'education', 'certifications'], side: [], photo: false, pictures: true },
  { ...VISUAL, key: 'freelance-profile', name: 'Freelance profile', about: 'What you offer beside what you built.', for: 'Clients', font: 'carlito', size: 10.4, spacing: 1.04, margin: 42, accent: '#b45309', heading: 'bar', header: 'left', nameSize: 26, entry: 'stacked', order: ['summary', 'projects', 'experience'], side: ['contact', 'skills', 'certifications', 'education', 'language'], sideOn: 'right', photo: true, pictures: true },
  { ...VISUAL, key: 'executive', name: 'Executive', about: 'Serif letters on a dark top, with a photo.', for: 'Directors and boards', font: 'tinos', size: 11, spacing: 1.08, margin: 58, accent: '#1e293b', heading: 'rule', header: 'band', nameSize: 26, entry: 'stacked', order: ['summary', 'experience', 'leadership', 'education', 'membership', 'award', 'certifications', 'skills'], side: [], photo: true, pictures: false },
];
export const DEFAULT_TEMPLATE = 'modern-single-column';
export const templateOf = (key?: string | null): Template => TEMPLATES.find((t) => t.key === key) ?? TEMPLATES.find((t) => t.key === DEFAULT_TEMPLATE)!;

/** Every setting with a value. This is what a fixed version keeps, so a later change of a template does not touch it. */
export interface Look extends Omit<Template, 'name' | 'about' | 'for'> {
  template: string;
  pageSize: 'A4' | 'LETTER';
  pageNumbers: boolean;
  breakBefore: string[];
}
const LETTER_COUNTRIES = /^(us|usa|united states.*|canada|ca|mexico|philippines|colombia|chile|venezuela)$/i;
export const pageSizeFor = (country?: string | null): 'A4' | 'LETTER' => (country && LETTER_COUNTRIES.test(country.trim()) ? 'LETTER' : 'A4');

/** Contrast of a colour on white. A light accent would make headings hard to read. */
export function contrast(hex: string): number {
  const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 1.05 / (0.2126 * v[0]! + 0.7152 * v[1]! + 0.0722 * v[2]! + 0.05);
}

export function resolveLook(template?: string | null, design?: ResumeDesign | null, country?: string | null, language?: string | null): Look {
  const { name: _n, about: _a, for: _f, ...t } = templateOf(template);
  const d = design ?? {};
  return {
    ...t,
    template: t.key,
    font: d.font === 'carlito' || d.font === 'arimo' || d.font === 'tinos' ? d.font : t.font,
    size: d.size ?? t.size,
    spacing: d.spacing ?? t.spacing,
    margin: d.margin ?? t.margin,
    accent: d.accent && contrast(d.accent) >= 4.5 ? d.accent : t.accent,
    // A photo or picture is only possible where the template has a place for it.
    photo: t.photo && d.photo !== false,
    pictures: t.pictures && d.pictures !== false,
    pageSize: d.pageSize ?? pageSizeFor(country ?? (language === 'en-US' ? 'us' : null)),
    pageNumbers: d.pageNumbers ?? false,
    breakBefore: d.breakBefore ?? [],
  };
}

/** What the reading test covers. templates.test.ts fails if a template that is called ATS-first does not pass all of it. */
export const ATS_TEST = { samples: 6, formats: ['PDF', 'Word'] } as const;
