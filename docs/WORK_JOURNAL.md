# Work journal, meetings and reviews (V3-M7, redesigned in R4)

Pages: **Work journal** (`/journal`) with the tabs Journal, Meetings & decisions and OKRs, and **Review & promotion** (`/reviews`). Older links to `/journal?tab=reviews` still work.

Everything here is optional and private. CareerOS records nothing by itself: no meetings, no calls, no screen. Your employer may have rules about what you keep outside its systems.

## Journal

An entry has a day, a kind (accomplishment, project work, outcome, problem solved, decision, working with others, something learned, challenge), what you did, and what changed because of it. Skills, people, a goal, a project and evidence are optional.

- **The day form** has five fields: what you did, decisions and problems solved, learned, blockers, what changed because of it. It saves a draft while you type, also across tabs. Saving turns each filled field into one entry; the same text on the same day is added once.
- **Save + suggest achievement** also starts a private draft in the Evidence vault.
- **This week** counts entries by kind, names those without a result, and lists figures that no evidence backs.
- **Turn into achievement** starts a private draft in the Evidence Vault. It has to pass the vault's checks like any other. An entry by itself does not count as proof of a skill.
- **Sensitive** entries stay in the journal: never searched, never sent to an AI provider, never used in a draft or as an achievement.
- Deleting is final. There is no bin.

## Meetings

Type notes, or paste them (or choose a .txt or .md file) and let CareerOS sort them by headings such as Attendees, Decisions and Actions. You see the result first; nothing is stored until you save. Lines that fit nowhere stay in the notes.

- An action without a person is yours. You are reminded of it the day before it is due, and of a follow-up date the same way.
- Participants whose names match a contact exactly are linked.

## Objectives (OKRs)

An objective is a [goal](GROWTH.md) of the kind "Objective at work". Its criteria are the key results.

## Reviews

Self-assessment, quarterly review, annual review, achievement summary, promotion packet and growth plan, for any period.

| Source | Included when |
| --- | --- |
| Journal entries | in the period and not sensitive |
| Meeting decisions | same; worded "Decided in “…”", because the decision may not be yours |
| Achievements | marked ready. An entry that became a ready achievement is told once |
| Objectives at work | running in the period, with today's progress |
| Finished learning, certificates | in the period |

- Each point carries the number of its source. "Copy" leaves the numbers out.
- **Make it shorter** and **More specific** change the wording with fixed rules: words are cut, or details of the same record are added. Your AI provider does it only if you tick that each time.
- **Versions:** each *Save version* keeps the text before it (up to 30). *Bring back* loads one; it counts once you save.
- **Export:** Word, PDF or plain text of the last saved version, without source numbers.
- **Gaps noticed** names empty sections, entries without a result, figures you should be able to show, and months with nothing recorded.
- After an edit, figures that no source contains are listed.
- Goals about finding another job, pay or freelance work never appear in a draft. A growth plan also takes skill and leadership goals.
- **AI wording** is off until you tick it, each time. It gets the numbered records only, without sensitive entries or achievements you keep private. A point is dropped when it cites no source, or contains a figure or skill that its sources do not. If nothing is left in a section, your own sentences stay.

## Promotion

You write what your employer expects at the next level and link records that show it. CareerOS suggests records that share words or skills; you decide. Five areas (scope, impact, leadership, depth, work across teams) sort the last two years by wording.

**Promotion readiness** counts your records per area. There is no readiness score. CareerOS cannot tell whether an employer will promote anyone.

## Talking points for a 1:1

Up to five points from your own records of the last five weeks: results to bring up, what blocks you, expectations without an example. Sensitive entries are left out.

## Who can read it

- The assistant sees counts only. If you turn on "Work journal" under **Career AI Assistant → What it can look up**, it can read entries that are not sensitive.
- An access token with the `prepare` scope can add entries and meeting notes (MCP tools `add_journal_entry`, `add_meeting_note`). No token can read them.
- The data export contains all of it, including sensitive entries.

## Reminders

`follow_up_reminders` also covers your own meeting actions and follow-up dates. `journal_weekly` (Fridays at 17:05) sums up the week in one notification, without quoting entries. It stays silent if you have written nothing for 60 days.
