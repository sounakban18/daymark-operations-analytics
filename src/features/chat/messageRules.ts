// UI mirror of edit_message / admin_delete_message. The database decides, on its
// own clock; these only choose which actions to offer.
export const EDIT_WINDOW_MS = 15 * 60_000;

export function canEditMessage(m: { author_id: string; created_at: string; pending?: unknown }, me: string, now = Date.now()) {
  return m.author_id === me && !m.pending && now - Date.parse(m.created_at) < EDIT_WINDOW_MS;
}

/** Where the "New messages" line goes: the first message from someone else since I last read the chat. */
export function isFirstUnread(
  m: { author_id: string; created_at: string },
  older: { created_at: string } | undefined,
  lastRead: string | null | undefined,
  me: string,
) {
  if (!lastRead || m.author_id === me) return false;
  const read = Date.parse(lastRead);
  return Date.parse(m.created_at) > read && (!older || Date.parse(older.created_at) <= read);
}
