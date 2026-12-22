/**
 * Application quality checklist (spec §11): what to verify before submitting.
 * It checks what CareerOS can see and asks the user about the rest. It never blocks or submits anything.
 */
import { mentionsSkill } from './skills';

export type QualityState = 'pass' | 'check' | 'fail' | 'na';
export interface QualityItem {
  key: string;
  label: string;
  state: QualityState;
  detail: string;
  /** The user looked at a "check" item and confirmed it. */
  confirmed: boolean;
}

interface Doc {
  approved: boolean;
  issues: string[];
  text: string;
}
export interface QualityInput {
  job: { title: string; company: string; requiredSkills: string[]; status: string | null; lastVerifiedAt: Date | string | null; urls: string[] } | null;
  company: string;
  destinationUrl: string | null;
  resume: (Doc & { name: string }) | null;
  coverLetter: Doc | null;
  answers: Doc | null;
  /** Required form questions still without an answer; null when the form's questions are not known. */
  unanswered: string[] | null;
  /** Files the form asks for; null when not known. */
  files: string[] | null;
  /** Set when the application goes out as a message from CareerOS: where it goes, how that address is known, and what is attached. */
  message?: { to: string | null; from: 'post' | 'contact' | 'typed'; attached: string[]; note: string; /** False when the message carries no file (LinkedIn). */ files?: boolean } | null;
  profile: { email: string | null; phone: string | null; verifiedSkills: string[] };
  duplicate: { title: string; company: string; status: string } | null;
  /** Items the user ticked, with the detail they saw. A tick lapses when the detail changes. */
  confirmations: Array<{ key: string; detail: string }>;
  now?: Date;
}

const host = (u: string | null | undefined) => {
  try {
    return new URL(u ?? '').hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
};
const list = (xs: string[], n = 6) => xs.slice(0, n).join(', ') + (xs.length > n ? ` and ${xs.length - n} more` : '');

export function applicationQuality(i: QualityInput): { items: QualityItem[]; ready: boolean; done: number; total: number } {
  const items: QualityItem[] = [];
  const add = (key: string, label: string, state: QualityState, detail: string) => items.push({ key, label, state, detail, confirmed: state === 'check' && i.confirmations.some((c) => c.key === key && c.detail === detail) });
  const r = i.resume;
  const now = i.now ?? new Date();

  const m = i.message ?? null;
  const need = i.job?.requiredSkills ?? [];
  if (!r && m?.files === false) add('resume_relevance', 'Resume fits the job', 'na', 'No resume goes with this message.');
  else if (!r) add('resume_relevance', 'Resume fits the job', 'fail', 'No resume version is chosen for this application.');
  else if (!need.length) add('resume_relevance', 'Resume fits the job', 'check', 'The post names no specific skills. Read it next to your resume.');
  else {
    const missing = need.filter((s) => !mentionsSkill(r.text, s));
    const yours = missing.filter((s) => i.profile.verifiedSkills.some((v) => mentionsSkill(v, s)));
    const shown = need.length - missing.length;
    const extra = yours.length ? ` You have ${list(yours)} in your profile, but this resume does not show it.` : '';
    add('resume_relevance', 'Resume fits the job', shown / need.length >= 0.5 && !yours.length ? 'pass' : 'check', `Shows ${shown} of ${need.length} required skills.${missing.length ? ` Not shown: ${list(missing)}.` : ''}${extra}`);
  }

  if (!r && m?.files === false) add('resume_correct', 'Resume is correct', 'na', 'No resume goes with this message.');
  else if (!r) add('resume_correct', 'Resume is correct', 'fail', 'No resume version is chosen.');
  else if (!r.approved) add('resume_correct', 'Resume is correct', 'fail', `“${r.name}” is not approved. Review and approve it in Resume Studio.`);
  else add('resume_correct', 'Resume is correct', r.issues.length ? 'check' : 'pass', r.issues.length ? `Claims to check: ${list(r.issues, 3)}` : `“${r.name}” is approved and every claim matches your profile.`);

  const c = i.coverLetter;
  if (!c) add('cover_letter', 'Cover letter fits the job', 'na', 'None prepared. Add one if the employer asks for it.');
  else if (!c.approved) add('cover_letter', 'Cover letter fits the job', 'fail', 'The cover letter is not approved yet.');
  else {
    const named = c.text.toLowerCase().includes(i.company.toLowerCase());
    add('cover_letter', 'Cover letter fits the job', named && !c.issues.length ? 'pass' : 'check', !named ? `It does not mention ${i.company}. Check that it is the right letter.` : c.issues.length ? `Claims to check: ${list(c.issues, 3)}` : `Approved and written to ${i.company}.`);
  }

  if (i.unanswered?.length) add('answers', 'Application answers', 'fail', `Required questions without an answer: ${list(i.unanswered, 4)}`);
  else if (i.answers && !i.answers.approved) add('answers', 'Application answers', 'fail', 'The prepared answers are not approved yet.');
  else if (i.answers || i.unanswered) add('answers', 'Application answers', i.answers?.issues.length ? 'check' : 'pass', i.answers?.issues.length ? `Claims to check: ${list(i.answers.issues, 3)}` : i.unanswered ? 'Every required question has an answer.' : 'Prepared and approved.');
  else add('answers', 'Application answers', 'na', 'No answers prepared, and the form’s questions are not known.');

  const missingContact = [!i.profile.email && 'email', !i.profile.phone && 'phone'].filter(Boolean) as string[];
  add('contact', 'Contact details', !i.profile.email ? 'fail' : missingContact.length ? 'check' : 'pass', missingContact.length ? `Your profile has no ${missingContact.join(' or ')}.` : 'Your email and phone are in your profile and on your exported documents.');

  if (m) add('attachments', 'Required attachments', m.attached.length ? 'pass' : 'check', m.attached.length ? `Attached: ${list(m.attached)}.` : m.note);
  else add('attachments', 'Required attachments', 'check', i.files?.length ? `The form asks for: ${list(i.files)}. Attach the approved files.` : 'CareerOS cannot see which files this form needs. Check the form.');

  const age = i.job?.lastVerifiedAt ? Math.floor((+now - +new Date(i.job.lastVerifiedAt)) / 86400_000) : null;
  if (i.job && ['closed', 'expired'].includes(i.job.status ?? '')) add('availability', 'Job is still open', 'fail', 'The post is marked closed or expired.');
  else if (age !== null && age <= 3) add('availability', 'Job is still open', 'pass', age === 0 ? 'Seen open today.' : `Seen open ${age} day${age > 1 ? 's' : ''} ago.`);
  else add('availability', 'Job is still open', 'check', age !== null ? 'Last seen open more than 3 days ago. Open the page to check.' : 'Not checked. Open the page to see if it still accepts applications.');

  add('duplicate', 'Not applied before', i.duplicate ? 'fail' : 'pass', i.duplicate ? `You already track ${i.duplicate.title} at ${i.duplicate.company} (${i.duplicate.status}).` : 'No other application for this role is tracked.');

  const to = m ? m.to : host(i.destinationUrl);
  const known = (i.job?.urls ?? []).map(host).filter(Boolean);
  if (m) add('destination', 'Correct destination', !to ? 'fail' : m.from === 'typed' ? 'check' : 'pass', !to ? 'No recipient yet.' : `Goes to ${to}, ${m.from === 'post' ? 'the address in the job post' : m.from === 'contact' ? 'as saved in your contacts' : 'which you typed yourself. Check it once more'}.`);
  else if (!to) add('destination', 'Correct destination', 'fail', 'No application link is saved.');
  else if (!/^https:/i.test(i.destinationUrl ?? '')) add('destination', 'Correct destination', 'check', `${to} does not use a secure (https) link.`);
  else if (known.length && !known.includes(to)) add('destination', 'Correct destination', 'check', `Goes to ${to}, but the job post links to ${list([...new Set(known as string[])], 2)}.`);
  else add('destination', 'Correct destination', known.length ? 'pass' : 'check', known.length ? `Goes to ${to}, as in the job post.` : `Goes to ${to}. Check that this is the employer’s own form.`);

  add('consent', 'Consent to share your data', 'check', `You agree to send your name, contact details and documents to ${to ?? 'this employer'}.`);

  const counted = items.filter((x) => x.state !== 'na');
  const done = counted.filter((x) => x.state === 'pass' || x.confirmed).length;
  return { items, ready: done === counted.length, done, total: counted.length };
}
