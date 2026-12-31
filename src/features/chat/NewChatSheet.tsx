import { useState } from 'react';

import { Banner, Button, Sheet, TextField, Txt, useToast } from '@/components/ui';
import { PeoplePickerField, PickerField } from '@/components/ui/Picker';
import { useDepartments, useGroupMutations } from '@/features/admin/api';
import { CHAT_PRIVACY } from '@/features/admin/wording';
import { usePeople } from '@/features/tasks/api';
import { errorMessage } from '@/lib/errors';
import { useAccount, useAuth } from '@/providers/AuthProvider';

/** One form wherever a chat is created. Only the owner and administrators get here (groups_admin_guard enforces it). */
export function NewChatSheet({ visible, onClose, onCreated }: { visible: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const account = useAccount();
  const { can } = useAuth();
  const m = useGroupMutations();
  const toast = useToast();
  const departments = useDepartments();
  const people = usePeople(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [departmentId, setDepartmentId] = useState<string | null>(null);
  const [members, setMembers] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const departmentOptions = (departments.data ?? []).filter((d) => !d.archived_at).map((d) => ({ value: d.id, label: d.name }));

  const create = async () => {
    setError(null);
    setPending(true);
    try {
      const g = await m.create.mutateAsync({ name: name.trim(), description: description.trim() || null, department_id: departmentId });
      // The chat exists now: someone who can't be added shouldn't undo it, but you're told.
      const added = await Promise.allSettled(members.map((userId) => m.addMember.mutateAsync({ groupId: g.id, userId })));
      const failed = added.filter((r) => r.status === 'rejected').length;
      toast(
        failed
          ? `Chat created, but ${failed === 1 ? '1 person' : `${failed} people`} couldn't be added. Try again from Chat details.`
          : 'Chat created',
      );
      setName('');
      setDescription('');
      setDepartmentId(null);
      setMembers([]);
      onClose();
      onCreated(g.id);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="New chat"
      footer={
        <>
          <Button label="Cancel" variant="secondary" onPress={onClose} disabled={pending} />
          <Button label="Create chat" loading={pending} disabled={!name.trim()} onPress={() => void create()} />
        </>
      }
    >
      {error ? <Banner message={error} /> : null}
      <TextField label="Name" value={name} onChangeText={setName} maxLength={80} autoFocus />
      <PeoplePickerField
        label="Who's in it? (optional)"
        value={members}
        onChange={setMembers}
        emptyLabel="Just you for now"
        options={(people.data ?? []).filter((p) => p.id !== account.userId).map((p) => ({ value: p.id, label: p.name, avatar: p.avatar }))}
      />
      <TextField label="Description (optional)" value={description} onChangeText={setDescription} maxLength={500} multiline />
      {can('admin.groups.manage') && departmentOptions.length ? (
        <PickerField
          label="Department (optional)"
          value={departmentId}
          onChange={setDepartmentId}
          allowNone="No department"
          options={departmentOptions}
        />
      ) : null}
      <Txt variant="bodySmall" tone="muted">
        {CHAT_PRIVACY} You&apos;ll be added as the first member.
      </Txt>
    </Sheet>
  );
}
