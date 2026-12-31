import { PERMISSION_GROUPS, type OrgRole } from '@/lib/permissions';
import type { Json } from '@/types/database';

import { ROLE_LABEL } from './api';

// Turns an audit_logs row into one plain sentence. Only whitelisted fields are
// read from metadata; names come from lookups the viewer is allowed to read
// (RLS), and anything unknown is described generically.

export type AuditRow = { action: string; entity_type: string; metadata: Json; actor?: { display_name: string } | null };
export type Names = { person: (id?: unknown) => string; chat: (id?: unknown) => string; department: (id?: unknown) => string };

const PERM_LABEL = new Map<string, string>(PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => [i.key, i.label] as const)));
const role = (r: unknown) => ROLE_LABEL[r as OrgRole] ?? String(r ?? '');
const obj = (j: Json | undefined) => (j && typeof j === 'object' && !Array.isArray(j) ? (j as Record<string, Json>) : {});

export function describeAudit(e: AuditRow, n: Names): string {
  const who = e.actor?.display_name ?? 'System';
  const op = e.action.split('.').pop() ?? '';
  const m = obj(e.metadata);
  const before = obj(m.before);
  const after = op === 'update' ? obj(m.after) : m;
  const changed = (k: string) => op === 'update' && JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null);

  switch (e.entity_type) {
    case 'organization_members': {
      const target = n.person(after.user_id);
      if (e.action === 'super_admin.provision')
        return `${who} set up ${target === 'someone' ? 'an administrator' : target} as an administrator`;
      if (op === 'insert') return `${target} joined as ${role(after.role)}${after.status === 'pending' ? ' (waiting for activation)' : ''}`;
      if (changed('status')) return after.status === 'deactivated' ? `${who} deactivated ${target}` : `${who} activated ${target}`;
      if (changed('role')) return `${who} changed ${target}'s role from ${role(before.role)} to ${role(after.role)}`;
      if (changed('job_title'))
        return after.job_title
          ? `${who} set ${target}'s job title to "${String(after.job_title)}"`
          : `${who} cleared ${target}'s job title`;
      return `${who} updated ${target}'s membership`;
    }
    case 'permission_grants': {
      const label = PERM_LABEL.get(String(after.permission)) ?? String(after.permission ?? 'a permission');
      const where = after.group_id ? ` in ${n.chat(after.group_id)}` : '';
      return op === 'delete'
        ? `${who} removed "${label}"${where} from ${n.person(after.user_id)}`
        : `${who} gave ${n.person(after.user_id)} "${label}"${where}`;
    }
    case 'group_members':
      return op === 'delete'
        ? `${who} removed ${n.person(after.user_id)} from ${n.chat(after.group_id)}`
        : `${who} added ${n.person(after.user_id)} to ${n.chat(after.group_id)}`;
    case 'department_members':
      return op === 'delete'
        ? `${who} removed ${n.person(after.user_id)} from ${n.department(after.department_id)}`
        : `${who} added ${n.person(after.user_id)} to ${n.department(after.department_id)}`;
    case 'departments':
    case 'groups': {
      const kind = e.entity_type === 'groups' ? 'chat' : 'department';
      const name = `the ${kind} "${String(after.name ?? before.name ?? '')}"`;
      if (op === 'insert') return `${who} created ${name}`;
      if (op === 'export') return `${who} exported the messages of ${name}`;
      if (op === 'delete') return `${who} deleted ${name}`;
      if (changed('archived_at')) return after.archived_at ? `${who} archived ${name}` : `${who} restored ${name}`;
      if (changed('name')) return `${who} renamed the ${kind} "${String(before.name)}" to "${String(after.name)}"`;
      return `${who} edited ${name}`;
    }
    case 'invitations': {
      const email = String(after.email ?? before.email ?? 'someone');
      if (op === 'insert') return `${who} invited ${email} as ${role(after.role)}`;
      if (changed('status') && after.status === 'cancelled') return `${who} cancelled the invitation for ${email}`;
      if (changed('status') && after.status === 'accepted') return `${email} accepted their invitation`;
      return `${who} updated the invitation for ${email}`;
    }
    case 'task_reviews': {
      const a = String(after.action ?? '');
      if (a === 'approved') return `${who} approved a task`;
      if (a === 'changes_requested') return `${who} sent a task back with changes`;
      if (a === 'submitted') return `${who} asked for approval on a task`;
      return `${who} recorded an approval step`;
    }
    case 'chats': {
      const count = Number(m.messages ?? 0);
      const messages = `${count} message${count === 1 ? '' : 's'}`;
      if (e.action === 'chats.backup') return `${who} downloaded a backup of all chats`;
      if (e.action === 'chats.restore_undo') return `${who} undid a chat restore, removing ${messages}`;
      return `${who} restored ${messages} from a backup`;
    }
    case 'messages':
      return `${who} deleted a message from ${n.person(m.author_id)} in ${n.chat(m.group_id)}`;
    case 'task_series': {
      const title = `"${String(m.title ?? '')}"`;
      if (op === 'create') return `${who} set up the repeating task ${title}`;
      if (op === 'stop') return `${who} stopped the repeating task ${title}`;
      return `${who} changed the repeating task ${title}`;
    }
    case 'platform_owners':
      return `${n.person(after.user_id)} became the workspace owner`;
    default: {
      const verb = op === 'insert' ? 'created' : op === 'delete' ? 'removed' : 'changed';
      return `${who} ${verb} ${e.entity_type.replace(/_/g, ' ')}`;
    }
  }
}
