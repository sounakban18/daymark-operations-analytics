import { Platform, Share } from 'react-native';

import { unwrap } from '@/lib/errors';
import { db } from '@/lib/supabase';

export type ExportRow = { created_at: string; author: string; body: string; attachment_name: string | null };

/** Plain-text transcript, oldest first: "[2026-10-28 09:05] Grace: Ready? (file: plan.pdf)". */
export function formatTranscript(rows: ExportRow[], chatName: string, exportedAt = new Date()): string {
  const stamp = (iso: string) => {
    const d = new Date(iso);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  };
  const lines = rows.map((r) => {
    const file = r.attachment_name ? `${r.body ? ' ' : ''}(file: ${r.attachment_name})` : '';
    return `[${stamp(r.created_at)}] ${r.author}: ${r.body}${file}`.replace(/\r?\n/g, '\n    ');
  });
  return [`Chat: ${chatName}`, `Exported: ${stamp(exportedAt.toISOString())}`, `Messages: ${rows.length}`, '', ...lines, ''].join('\n');
}

export const exportFileName = (chatName: string, d = new Date()) =>
  `${chatName.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'chat'}-${d.toISOString().slice(0, 10)}.txt`;

/** Server checks owner/administrator + membership and audits the export; this only formats and saves. */
export async function exportChat(groupId: string, chatName: string): Promise<number> {
  const rows = unwrap(await db().rpc('export_chat_history', { p_group_id: groupId })) as ExportRow[];
  const text = formatTranscript(rows, chatName);
  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = exportFileName(chatName);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } else {
    await Share.share({ title: exportFileName(chatName), message: text });
  }
  return rows.length;
}
