import { DEFAULT_ADDRESS, cleanAddress, test } from './send.js';

const $ = (id) => document.getElementById(id);
const say = (text, ok) => { $('state').textContent = text; $('state').className = ok ? '' : 'bad'; };

const saved = await chrome.storage.local.get(['address', 'key', 'last']);
$('address').value = saved.address || DEFAULT_ADDRESS;
if (saved.key) $('key').placeholder = 'A key is saved. Leave empty to keep it.';
if (saved.last) $('last').textContent = `Last click, ${new Date(saved.last.at).toLocaleString()}: ${saved.last.message}`;

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const address = cleanAddress($('address').value);
  if (!address) return say('Use an address on this computer, such as http://localhost:3000.', false);
  const key = $('key').value.trim() || saved.key;
  if (!key) return say('Paste the key from CareerOS.', false);
  say('Testing', true);
  const r = await test({ address, key });
  if (r.ok) {
    await chrome.storage.local.set({ address, key });
    saved.key = key;
    $('key').value = '';
    $('key').placeholder = 'A key is saved. Leave empty to keep it.';
  }
  say(r.ok ? 'It works. The key is saved in this browser.' : `${r.message} Nothing was changed here.`, r.ok);
});
