# Backup, restore, lock and your data (R7)

Everything here is on the page **Settings**.

## Backup

| | |
| --- | --- |
| What is in it | All records of your account and your uploaded files |
| What is **not** in it | Your login, passwords, API keys, tokens and sign-ins to other services. After a restore on another computer you sign in to them again. To take everything along, keys included: [MOVE_TO_ANOTHER_PC.md](MOVE_TO_ANOTHER_PC.md) |
| Format | One `.cosbackup` file: compressed, then encrypted with AES-256-GCM. Each file has its own key, locked with the master key of this installation and, if you set one, with your backup password (scrypt). Changing one character makes the file unreadable instead of wrong |
| Check | Each new backup is read back before it counts as made |
| Daily backup | Off until you switch it on. You choose the time and how many to keep (the last 7 unless you change it). If the computer was off, it is made when CareerOS starts. If it fails, CareerOS tells you and tries again; nothing old is deleted until a new one works |
| By hand | *Back up now*. These stay until you delete them |
| Where | `STORAGE_DIR/backups`, or `BACKUP_DIR`. An empty value means the first. With Docker this is inside the volume `careeros_storage` |

A backup without a password opens only with the master key of this installation. **Set a backup password** if you want to open it on another computer or after a new installation. Nobody can recover that password.

A broken disk takes the backups on it along. Download one now and then and keep it somewhere else.

### A normal folder instead of the Docker volume

```yaml
# docker-compose.override.yml
services:
  api: &backup-folder
    volumes: ["${HOME}/CareerOS-backups:/data/backups"]
    environment: { BACKUP_DIR: /data/backups, BACKUP_DIR_NAME: "~/CareerOS-backups" }
  worker: *backup-folder
```

The containers run as user 10001, so that user must be able to write there. `BACKUP_DIR_NAME` is only the name the page shows.

## Restore

1. Choose a backup, or add a `.cosbackup` file. The page shows how many records it has next to what you have now.
2. Type `RESTORE` and your password.
3. CareerOS first saves how things are now, so the restore itself can be undone. Then it replaces your records and files.
4. If anything goes wrong, or the computer stops in the middle, CareerOS puts everything back as it was.

Emails planned in the backup are cancelled and never sent. What you decided about privacy, backups and connected accounts stays as it is now. While a restore runs you can read, but not change anything.

`infrastructure/scripts/backup.sh` still exists. It copies the whole database, all accounts and the encrypted keys, for moving a complete installation. `restore.sh` first reads the backup to its end, then empties the database, then fills it. So nothing of a newer version stays behind when you go back.

## Lock

Off until you switch it on. After 15, 30, 60 or 120 minutes without a click or a key, CareerOS covers the page and the server refuses every request with `423` until you type your password. Text you were writing stays where it was. All open tabs lock together. Wrong passwords count toward the same limit as at the login. *Lock now* is always there.

## Export

- **Export ZIP:** profile as JSON Resume and Word, evidence, applications and other records as tables (CSV) and JSON, and your files.
- **One JSON file:** all records in one file.
- **Export profile only:** JSON Resume.

Passwords, keys and file paths are not in any of them. Resumes with their fixed versions, checks, suggestions and the list of downloads are in the backup and in the ZIP.

Resume files that belong to no application or email are deleted after 30 days. The entry in the history stays, and the file can be made again.

## Old records

Two choices are off until you make them: delete closed jobs after some time, and keep the log of agents and tools for a shorter time. A third one starts at 30 days: the text of posts that you dismissed or that were no openings is deleted; its address stays, so the post does not come back. Before you choose, the page says how many records go. Jobs you saved, applied to, added yourself or linked to a contact always stay. Your change history always stays.

## Delete everything

Needs the word `DELETE` and your password. It makes a backup first unless you say no. It removes every record and file and disconnects accounts. Your login stays.

## What an AI service gets

- Nothing until you set one up, and nothing while *AI service* is *Off*.
- Without your permission: only texts without personal data, such as a job post.
- With it: resume text, profile facts and short excerpts. Never a file.
- Help with a resume or letter: name, email, phone and address are always taken out first and put back in the answer.
- *Hide my pay and phone number* replaces both before a text is sent and puts them back in the answer.
- *Keep all data on this computer* (page Accounts) stops every online service.
- The assistant shows this for each conversation: *What this conversation shares*.
