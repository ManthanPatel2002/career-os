import { send } from './send.js';

const MENUS = [
  { id: 'text', title: 'Send selected text to CareerOS', contexts: ['selection'] },
  { id: 'page', title: 'Send the address of this page to CareerOS', contexts: ['page'] },
];

chrome.runtime.onInstalled.addListener(({ reason }) => {
  chrome.contextMenus.removeAll(() => MENUS.forEach((m) => chrome.contextMenus.create({ ...m, documentUrlPatterns: ['http://*/*', 'https://*/*'] })));
  if (reason === 'install') chrome.runtime.openOptionsPage();
});
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());

const tell = (message, ok) => chrome.notifications.create({ type: 'basic', iconUrl: 'icon-128.png', title: ok ? 'CareerOS' : 'CareerOS: not added', message });

// The browser itself hands over the text and the address. No code runs in the page.
chrome.contextMenus.onClicked.addListener(async (info) => {
  const settings = await chrome.storage.local.get(['address', 'key']);
  const r = await send(settings, info.menuItemId === 'text' ? info : { pageUrl: info.pageUrl });
  await chrome.storage.local.set({ last: { at: Date.now(), ok: r.ok, message: r.message } });
  tell(r.message, r.ok);
  if (r.setup) chrome.runtime.openOptionsPage();
});
