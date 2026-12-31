import { Download, Lock, LogOut, UserMinus, UserPlus } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';

import {
  Avatar,
  Banner,
  Button,
  Card,
  ConfirmDialog,
  ErrorState,
  IconButton,
  ListRow,
  LoadingState,
  SectionTitle,
  TextField,
  Txt,
  useToast,
} from '@/components/ui';
import { PeoplePickerField, PickerField } from '@/components/ui/Picker';
import { useDepartments, useGroupMutations } from '@/features/admin/api';
import { isOrgAdmin } from '@/features/admin/members';
import { CHAT_PRIVACY, TASK_OVERSIGHT } from '@/features/admin/wording';
import { usePeople } from '@/features/tasks/api';
import { errorMessage } from '@/lib/errors';
import { useAccount, useAuth } from '@/providers/AuthProvider';
import { space } from '@/theme/tokens';

import { useGroup, useGroupMembers } from './api';
import { exportChat } from './export';

/** Group details + membership. Used by chat "Chat details" and admin "Manage chats". */
export function GroupSettings({ groupId }: { groupId: string }) {
  const account = useAccount();
  const { can } = useAuth();
  const group = useGroup(groupId);
  const members = useGroupMembers(groupId);
  const people = usePeople(null);
  const m = useGroupMutations();
  const isAdmin = can('admin.groups.manage');
  const isMember = (members.data ?? []).some((x) => x.id === account.userId);
  // UI hints only; RLS on groups/group_members enforces the same rules.
  const canEdit = isAdmin || (isMember && can('chat.manage_groups', groupId));
  // Name/description and export: workspace owner or administrator only (groups_admin_guard, export_chat_history).
  const orgAdmin = isOrgAdmin(account);
  const toast = useToast();
  const [exporting, setExporting] = useState(false);
  const canManageMembers = isAdmin || (isMember && can('chat.manage_members', groupId));
  const departments = useDepartments();

  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [departmentId, setDepartmentId] = useState<string | null>(null);
  const [adding, setAdding] = useState<string[]>([]);
  const [addPending, setAddPending] = useState(false);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (group.isLoading) return <LoadingState />;
  if (group.error) return <ErrorState error={group.error} onRetry={() => group.refetch()} />;
  if (!group.data) return null;
  const g = group.data;
  const memberIds = new Set((members.data ?? []).map((x) => x.id));
  const addable = (people.data ?? []).filter((p) => !memberIds.has(p.id)).map((p) => ({ value: p.id, label: p.name, avatar: p.avatar }));
  const leaving = removing?.id === account.userId;
  const canExport = orgAdmin && isMember;

  const addPeople = async () => {
    setError(null);
    setAddPending(true);
    const results = await Promise.allSettled(adding.map((userId) => m.addMember.mutateAsync({ groupId, userId })));
    setAddPending(false);
    const failed = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
    const added = results.length - failed.length;
    if (failed.length)
      setError(`${failed.length === 1 ? '1 person' : `${failed.length} people`} couldn't be added: ${errorMessage(failed[0].reason)}`);
    if (added) toast(`Added ${added === 1 ? '1 person' : `${added} people`}`);
    setAdding([]);
    void members.refetch();
  };

  return (
    <View style={{ gap: space.lg }}>
      {error ? <Banner message={error} /> : null}
      <Card>
        {editing ? (
          <>
            <TextField label="Name" value={name} onChangeText={setName} maxLength={80} />
            <TextField label="Description" value={description} onChangeText={setDescription} maxLength={500} multiline />
            {isAdmin ? (
              <PickerField
                label="Department"
                value={departmentId}
                allowNone="No department"
                onChange={setDepartmentId}
                options={(departments.data ?? []).filter((d) => !d.archived_at).map((d) => ({ value: d.id, label: d.name }))}
              />
            ) : null}
            <View style={{ flexDirection: 'row', gap: space.sm, justifyContent: 'flex-end' }}>
              <Button label="Cancel" variant="secondary" onPress={() => setEditing(false)} />
              <Button
                label="Save"
                disabled={!name.trim()}
                loading={m.update.isPending}
                onPress={async () => {
                  setError(null);
                  try {
                    await m.update.mutateAsync({
                      id: groupId,
                      name: name.trim(),
                      description: description.trim() || null,
                      ...(isAdmin ? { department_id: departmentId } : {}),
                    });
                    setEditing(false);
                    toast('Chat details saved');
                  } catch (e) {
                    setError(errorMessage(e));
                  }
                }}
              />
            </View>
          </>
        ) : (
          <>
            <Txt variant="title">{g.name}</Txt>
            {g.description ? <Txt tone="muted">{g.description}</Txt> : null}
            {g.department ? (
              <Txt variant="caption" tone="subtle">
                Department: {g.department.name}
              </Txt>
            ) : null}
            {g.archived_at ? <Banner tone="warning" message="This chat is archived. You can read it but not post." /> : null}
            <View style={{ flexDirection: 'row', gap: 6, alignItems: 'flex-start' }}>
              <Lock size={14} style={{ marginTop: 2 }} />
              <Txt variant="caption" tone="subtle" style={{ flex: 1 }}>
                {CHAT_PRIVACY} {TASK_OVERSIGHT}
              </Txt>
            </View>
            {orgAdmin ? (
              <Button
                label="Edit details"
                variant="secondary"
                size="sm"
                style={{ alignSelf: 'flex-start' }}
                onPress={() => {
                  setName(g.name);
                  setDescription(g.description ?? '');
                  setDepartmentId(g.department_id);
                  setEditing(true);
                }}
              />
            ) : null}
          </>
        )}
      </Card>

      <View>
        <SectionTitle title={`Members${members.data ? ` · ${members.data.length}` : ''}`} />
        {canManageMembers ? (
          <View style={{ gap: space.sm, marginBottom: space.sm }}>
            <PeoplePickerField label="Add people" value={adding} onChange={setAdding} options={addable} emptyLabel="Choose colleagues" />
            {adding.length ? (
              <Button
                label={adding.length === 1 ? 'Add 1 person' : `Add ${adding.length} people`}
                icon={UserPlus}
                loading={addPending}
                onPress={() => void addPeople()}
              />
            ) : null}
          </View>
        ) : null}
        {members.isLoading ? <LoadingState /> : null}
        {(members.data ?? []).map((p) => (
          <ListRow
            key={p.id}
            leading={<Avatar name={p.name} path={p.avatar} />}
            title={p.id === account.userId ? `${p.name} (you)` : p.name}
            trailing={
              canManageMembers ? (
                <IconButton
                  icon={p.id === account.userId ? LogOut : UserMinus}
                  label={p.id === account.userId ? 'Leave this chat' : `Remove ${p.name}`}
                  onPress={() => setRemoving(p)}
                />
              ) : null
            }
          />
        ))}
      </View>

      {canExport || canEdit ? (
        <View>
          <SectionTitle title="More" />
          <Card>
            {canExport ? (
              <Txt variant="bodySmall" tone="muted">
                Export saves this chat&apos;s messages as a text file. To save every chat with its files, use Chat backup in Administration.
              </Txt>
            ) : null}
            <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
              {canExport ? (
                <Button
                  label="Export chat"
                  icon={Download}
                  variant="secondary"
                  size="sm"
                  loading={exporting}
                  accessibilityHint="Saves this chat's messages as a text file. Exports are recorded in the audit log."
                  onPress={async () => {
                    setError(null);
                    setExporting(true);
                    try {
                      const n = await exportChat(groupId, g.name);
                      toast(`Exported ${n} message${n === 1 ? '' : 's'}`);
                    } catch (e) {
                      setError(errorMessage(e));
                    } finally {
                      setExporting(false);
                    }
                  }}
                />
              ) : null}
              {canEdit ? (
                <Button
                  label={g.archived_at ? 'Unarchive' : 'Archive chat'}
                  variant="ghost"
                  size="sm"
                  onPress={() => setArchiveOpen(true)}
                />
              ) : null}
            </View>
          </Card>
        </View>
      ) : null}

      <ConfirmDialog
        visible={!!removing}
        title={leaving ? 'Leave this chat?' : `Remove ${removing?.name}?`}
        body={
          leaving
            ? 'You will immediately lose access to this chat, its messages and its tasks.'
            : 'They will immediately lose access to this chat, its messages and its tasks.'
        }
        confirmLabel={leaving ? 'Leave chat' : 'Remove'}
        destructive
        onClose={() => setRemoving(null)}
        onConfirm={async () => {
          if (!removing) return;
          await m.removeMember.mutateAsync({ groupId, userId: removing.id });
          toast(removing.id === account.userId ? 'You left the chat' : `Removed ${removing.name}`);
          void members.refetch();
        }}
      />
      <ConfirmDialog
        visible={archiveOpen}
        title={g.archived_at ? 'Unarchive chat?' : 'Archive chat?'}
        body={
          g.archived_at
            ? 'Members will be able to send messages again.'
            : 'The chat becomes read-only and leaves members’ chat lists. Messages and tasks are kept.'
        }
        confirmLabel={g.archived_at ? 'Unarchive' : 'Archive'}
        onClose={() => setArchiveOpen(false)}
        onConfirm={async () => {
          await m.update.mutateAsync({ id: groupId, archived_at: g.archived_at ? null : new Date().toISOString() });
          toast(g.archived_at ? 'Chat unarchived' : 'Chat archived');
        }}
      />
    </View>
  );
}
