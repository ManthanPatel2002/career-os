# CareerOS button

A small extension for Chrome, Edge and Brave. Select the text of a post, right-click, *Send selected text to CareerOS*.

1. In CareerOS open **Accounts & capabilities → Browser button → Make a key** and copy the key.
2. In the browser open `chrome://extensions` (Edge: `edge://extensions`, Brave: `brave://extensions`).
3. Switch on **Developer mode**, press **Load unpacked** and choose this folder (`apps/browser-button`).
4. A settings page opens. Paste the key and press **Save and test**.

What it may do: show an entry in the right-click menu, keep your key in this browser, show a short message, and talk to
CareerOS on this computer (`localhost`). It puts no code into pages and has no permission for cookies, tabs or history.
The key can only add posts. Remove it in CareerOS at any time.

LinkedIn does not like extensions in general. This one does not touch its pages, but copy and paste stays the safest way there.

`send.js` holds what is sent; its tests are in `apps/web/e2e/browser-button.e2e.mjs`.
