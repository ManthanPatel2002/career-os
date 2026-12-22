/** What a hiring post says about money and time, quoted as written. Nothing is estimated. */

const CUR = '(?:₹|rs\\.?|inr|\\$|usd|€|eur|£|gbp)';
const NUM = '\\d[\\d,.]*\\s?(?:k|lpa|lakhs?|l\\b)?';
const PER = '(?:\\s?(?:\\/|per |an |a )\\s?(?:hr|hour|day|week|month|mo|project)\\b)?';
const BUDGET = new RegExp(`(?<![\\p{L}\\p{N}])${CUR}\\s?${NUM}(?:\\s?(?:-|–|to)\\s?${CUR}?\\s?${NUM})?${PER}(?:\\s?fixed\\b)?`, 'iu');
const DURATION = /\b(\d+)(\s?(?:-|–|to)\s?\d+)?\+?[\s-]?(hours?|hrs?|days?|weeks?|months?)\b(\s?(?:per|a|\/)\s?(?:day|week|month)\b)?/gi;

export const budgetIn = (text: string): string | null => text.match(BUDGET)?.[0].replace(/\s+/g, ' ').replace(/[\s,.–-]+$/, '').trim() || null;

/** How long the work takes, or how many hours a week. Notice periods, holidays and "2 hours ago" are not that. */
export function durationIn(text: string): string | null {
  for (const m of text.matchAll(DURATION)) {
    const [all, , range, unit, per] = m;
    const before = text.slice(Math.max(0, m.index - 40), m.index);
    const after = text.slice(m.index + all.length, m.index + all.length + 24);
    if (/^\s*(?:of\s+)?(?:experience|exp\b|ago|notice|probation|old|shift|work\s?day|overlap|paid|pto|off\b|leave|holiday|vacation)/i.test(after)) continue;
    if (/\b(?:reply|respond|answer|notice|every|last|past)\b[^.]*$/i.test(before)) continue;
    // A single number of hours or days says how long the work is only when the sentence says so.
    if (/^(?:h|d)/i.test(unit!) && !range && !per && !/\b(?:work|project|job|task|duration|takes?|need(?:s|ed)?|deliver\w*|done|timeline)\b[^.]*$/i.test(before)) continue;
    if (per && /^d/i.test(unit!)) continue;
    return all.replace(/\s+/g, ' ');
  }
  return null;
}
