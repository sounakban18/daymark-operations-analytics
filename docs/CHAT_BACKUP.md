# Chat backup and restore

Administration → Chat backup. Workspace owner and administrators only, in a web browser.

**Keep the ZIP private.** A signature checks integrity. The contents are unencrypted, so anyone holding a copy can read them. Store backups in a restricted, encrypted location. Check for missing attachments and test recovery before relying on a copy. Arrange separate backups for tasks, other database records and stored files.

## What a backup contains

Every chat in the workspace, including private chats the administrator isn't in, with messages in their original order. It appears in the audit log. Passwords, PINs, biometric registrations, sessions, roles and permissions are never read or written by this feature.

## ZIP format (version 1)

| Path | Contents |
|---|---|
| `manifest.json` | `format`, `version`, `backup_id`, `organization_id`, `organization_name`, `exported_at`, `exported_by`, `complete`, `counts`, `chats[]`, `attachments[]`, `missing_attachments[]` |
| `manifest.sig` | HMAC-SHA-256 of the exact text of `manifest.json` |
| `chats/<chat id>.json` | `chat` (details), `members` (user ids), `authors` (id → name), `messages[]`, oldest first: `id`, `group_id`, `author_id`, `body`, `reply_to_id`, `mentions`, `client_id`, `created_at`, `edited_at`, `attachment_path`, `attachment_name` |
| `attachments/<chat id>/<file id>/<name>` | The files themselves |
| `README.txt` | A plain description for whoever finds the file |

Each `chats[]` entry has `id`, `file`, `sha256`, `bytes`, `messages`. Each `attachments[]` entry has `path`, `storage_path`, `sha256`, `size`. If a file can't be saved it goes in `missing_attachments`, `complete` is `false`, and the file name ends in `-incomplete`.

## How it's built

Edge Functions are limited to 256 MB of memory and 2 s of CPU per request, so the ZIP is assembled in the browser (`fflate`). The server stays in charge:

- `chat_backup_begin` / `chat_backup_chat` / `chat_backup_finish` check the administrator, supply each chat's exact text with its checksum, and sign the contents list.
- The signing key is in Supabase Vault and never leaves the database. Nothing else can produce a valid signature, so an edited ZIP can't plant messages under someone else's name.
- Extra access to request chat files lasts while the administrator's audited backup is open, up to one hour. A signed file link already issued can remain valid for one hour from creation if the file still exists.

A file's checksum comes from the browser that downloaded it, because the server can't hash large files within its limits. An administrator could therefore alter a file's bytes before finishing a backup. Messages can't be altered this way, since the server hashes those.

## Restore

Adds back only what's missing. Nothing already in the workspace is changed or removed.

1. **Checks in the browser, before anything is sent** (`features/backup/archive.ts`): every entry's name must match the format exactly, which rules out path tricks. Sizes and expansion ratios are checked before inflating, to stop ZIP bombs. The inventory, checksums and record counts must all match.
2. **Checks on the server:** signature, version, same workspace, not already restored, and each chat's checksum and fields.
3. **Preview:** what will be added, what stays, chats to recreate, messages skipped because their author was removed, and messages an administrator deleted on purpose (they count as missing, so they come back). Every file this restore needs is checked against its signed checksum first, so a damaged one is reported here. A damaged file the restore doesn't need changes nothing and isn't reported.
4. **Apply:** the administrator types `RESTORE`. Missing files go back first, each re-checked against its signed checksum, and the bucket's type and size rules still apply. Then one transaction adds the chats and messages, with their original ids, authors and times, so they return to their place in the timeline. Nobody is notified. If anything fails, chats are unchanged and uploaded files are removed.
5. **Undo:** restored rows are tagged with their restore, so "Undo last restore" takes out exactly those.

A backup can be restored once; undoing it allows another try.

## Limits

- Backups over 1 GB can't be opened for restore: that's what a browser can safely hold in memory. Downloads have no fixed limit, but memory on the administrator's computer applies.
- Database calls have an 8-second limit for signed-in users. A very large restore fails safely (nothing changes) rather than partly applying.
- Replies and task links cleared when a message was deleted aren't re-linked on existing messages, because existing messages are never changed.
- WebAuthn and app-lock data aren't part of a backup, by design.
