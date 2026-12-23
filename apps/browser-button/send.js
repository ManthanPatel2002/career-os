/** Talks to CareerOS on this computer. Nothing else is ever contacted. */
export const DEFAULT_ADDRESS = 'http://localhost:3000';

/** Only this computer: "http://localhost:3000". Null for any other address. */
export function cleanAddress(raw) {
  try {
    const u = new URL(String(raw || DEFAULT_ADDRESS).trim());
    return u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname) ? u.origin : null;
  } catch {
    return null;
  }
}

/** What goes out for one click: the selected text and the address of the page. Null when there is nothing to send. */
export function bodyFor(info) {
  const text = (info.selectionText || '').trim();
  const page = info.pageUrl || '';
  let url = null;
  try {
    const u = new URL(page);
    if (/^https?:$/.test(u.protocol)) url = u.href;
  } catch { /* no address */ }
  if (text && text.length < 20) return null;
  if (!text && !url) return null;
  return { ...(text ? { text: text.slice(0, 60000) } : {}), ...(url && url.length <= 2000 ? { url } : {}) };
}

async function call(settings, path, init) {
  const address = cleanAddress(settings.address);
  if (!settings.key || !address) return { ok: false, setup: true, message: 'First open the settings of this button and paste your key.' };
  let res;
  try {
    // No cookies: the key alone says who asks, and it can only add posts.
    res = await fetch(`${address}/api/v1${path}`, { ...init, credentials: 'omit', headers: { 'content-type': 'application/json', authorization: `Bearer ${settings.key}` }, signal: AbortSignal.timeout(30000) });
  } catch {
    return { ok: false, message: 'CareerOS does not answer. Start it, then try again. Nothing was saved.' };
  }
  const body = await res.json().catch(() => ({}));
  if (res.ok) return { ok: true, body };
  if (res.status === 401 || res.status === 403) return { ok: false, setup: true, message: 'CareerOS does not accept this key. Make a new one there and paste it in the settings.' };
  return { ok: false, message: typeof body.message === 'string' ? body.message : `CareerOS answered with error ${res.status}. Nothing was saved.` };
}

export const test = (settings) => call(settings, '/capture/check', { method: 'GET' });

export async function send(settings, info) {
  const body = bodyFor(info);
  if (!body) return { ok: false, message: 'Select the whole text of the post first.' };
  const r = await call(settings, '/capture', { method: 'POST', body: JSON.stringify(body) });
  if (!r.ok) return r;
  return { ok: true, message: r.body.known ? 'CareerOS has this post already.' : r.body.needsText ? 'The address is saved. CareerOS needs the text too: select it and send it again.' : 'Added to your Hiring feed. Check there what was read.' };
}
