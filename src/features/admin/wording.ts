// What people are told about privacy and administrator access, in one place so
// it can't drift from what the database allows (docs/SECURITY_MODEL.md).

export const CHAT_PRIVACY =
  'Only members see this chat in Daymark. The workspace owner and administrators can join any chat and can include it in a backup.';

/** The same, on a page about all chats. */
export const CHATS_PRIVACY =
  "Only a chat's members see it in Daymark. The workspace owner and administrators can join any chat and can include it in a backup.";

export const TASK_OVERSIGHT = 'They can also view every task, including private ones.';

export const ADMIN_POWERS =
  'They can manage people, departments, chats, access and the audit log. They can also join any chat, include it in a backup, and view every task.';
