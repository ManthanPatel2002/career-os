export const median = (a) => { if (!a?.length) return null; const s = [...a].sort((x, y) => x - y); return Math.round(s[Math.floor(s.length / 2)]); };
export const slowest = (list, n, key = 'ms') => list.filter((x) => x[key] != null).sort((a, b) => b[key] - a[key]).slice(0, n);
export const sum = (a) => a.reduce((x, y) => x + y, 0);
