# Labelled example posts

200 posts written for this project, in the style of LinkedIn, X, Mastodon, WhatsApp groups and job forums. Names are invented, addresses use `example.com`, phone numbers are placeholders. **No post of a real person is in here.** Posts written on purpose are easier to read than real ones, so real results will be lower.

- `build.txt`: 120 posts used while building the reader.
- `final.txt`: 80 posts that stay untouched until the last measurement. Do not tune the reader on them.

Format: a head line `=== id kind platform`, labels, `---`, then the text. A label that is missing means: the post does not say it, and the reader must leave it empty.

| Label | Meaning |
| --- | --- |
| kind | `opening`, `project`, `referral`, `closed`, `not_opening`, `unclear` |
| t | titles, one per opening, split by `\|` |
| c, name, pub | company, author, type of author |
| s | skills |
| y | years: `2-` is 2 or more, `0-1`, `3-5` |
| w, p | work arrangement; place |
| e | employment type |
| pay | currency, lowest, highest, period (`-` when not stated) |
| em, ph, link, how | email, phone, application link, contact way (`email`, `phone`, `link`, `dm`, `comment`, `whatsapp`) |
| d, by, join, edu | project duration, deadline, joining time, education |

The day of capture for relative dates is 2026-12-23. Measure with `pnpm --filter @careeros/shared measure-posts`. Your own posts: `pnpm --filter @careeros/shared measure-posts --file /path/to/my-posts.txt`; that file stays on your computer.

Checksum of `final.txt`, fixed on 2026-12-23 before the new reader was written: `63e37d1019ff8b5c80194d1c0bf2b18bca44b34a870357c1dfa153ad6bbd0d64`
