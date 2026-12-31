import { Building2, Plus, X } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';

import { RequirePermission } from '@/components/Guard';
import {
  Avatar,
  Badge,
  Banner,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  IconButton,
  ListRow,
  LoadingState,
  PageHeader,
  Screen,
  SectionTitle,
  Sheet,
  TextField,
  Txt,
  useToast,
} from '@/components/ui';
import { PickerField } from '@/components/ui/Picker';
import { useDepartmentMemberMutations, useDepartmentMembers, useDepartmentMutations, useDepartments } from '@/features/admin/api';
import { usePeople } from '@/features/tasks/api';
import { errorMessage } from '@/lib/errors';
import { space } from '@/theme/tokens';

type Dept = { id?: string; name: string; description: string | null; archived_at?: string | null };

function DepartmentsScreen() {
  const q = useDepartments();
  const [editing, setEditing] = useState<Dept | null>(null);
  return (
    <Screen
      header={
        <PageHeader
          title="Departments"
          subtitle="Departments organize people. They never give access to chats or other parts of Daymark."
          back="/admin"
          actions={<Button label="New department" icon={Plus} size="sm" onPress={() => setEditing({ name: '', description: null })} />}
        />
      }
    >
      {q.isLoading ? (
        <LoadingState />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !q.data?.length ? (
        <EmptyState
          icon={Building2}
          title="No departments yet"
          action={{ label: 'Create a department', onPress: () => setEditing({ name: '', description: null }) }}
        />
      ) : (
        <View>
          {q.data.map((d) => (
            <ListRow
              key={d.id}
              icon={Building2}
              title={d.name}
              subtitle={d.description ?? undefined}
              trailing={
                <View style={{ alignItems: 'flex-end', gap: 4 }}>
                  <Txt variant="caption" tone="subtle" numeric>
                    {d.department_members[0]?.count === 1 ? '1 person' : `${d.department_members[0]?.count ?? 0} people`}
                  </Txt>
                  {d.archived_at ? <Badge label="Archived" /> : null}
                </View>
              }
              onPress={() => setEditing(d)}
              chevron
            />
          ))}
        </View>
      )}
      {editing ? <DepartmentSheet dept={editing} onClose={() => setEditing(null)} /> : null}
    </Screen>
  );
}

function DepartmentSheet({ dept, onClose }: { dept: Dept; onClose: () => void }) {
  const m = useDepartmentMutations();
  const toast = useToast();
  const [name, setName] = useState(dept.name);
  const [description, setDescription] = useState(dept.description ?? '');
  const [error, setError] = useState<string | null>(null);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const save = async (archived_at?: string | null) => {
    setError(null);
    try {
      await m.save.mutateAsync({ id: dept.id, name: name.trim(), description: description.trim() || null, archived_at });
      toast('Department saved');
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <Sheet
      visible
      onClose={onClose}
      title={dept.id ? 'Edit department' : 'New department'}
      footer={
        <>
          {dept.id ? (
            <Button
              label={dept.archived_at ? 'Unarchive' : 'Archive'}
              variant="ghost"
              onPress={() => (dept.archived_at ? void save(null) : setConfirmArchive(true))}
            />
          ) : null}
          <Button label="Save" disabled={!name.trim()} loading={m.save.isPending} onPress={() => save(dept.archived_at)} />
        </>
      }
    >
      {error ? <Banner message={error} /> : null}
      <TextField label="Name" value={name} onChangeText={setName} maxLength={80} />
      <TextField label="Description (optional)" value={description} onChangeText={setDescription} maxLength={500} multiline />
      {dept.id ? <DepartmentPeople id={dept.id} /> : null}
      <ConfirmDialog
        visible={confirmArchive}
        title="Archive this department?"
        body="It disappears from the lists used to organize people. Nobody loses access to anything, and you can unarchive it later."
        confirmLabel="Archive"
        onClose={() => setConfirmArchive(false)}
        onConfirm={() => save(new Date().toISOString())}
      />
    </Sheet>
  );
}

function DepartmentPeople({ id }: { id: string }) {
  const members = useDepartmentMembers(id);
  const people = usePeople(null);
  const m = useDepartmentMemberMutations(id);
  const toast = useToast();
  const [adding, setAdding] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ids = new Set((members.data ?? []).map((p) => p.id));
  return (
    <View style={{ gap: space.sm }}>
      <SectionTitle title="People" />
      <Txt variant="caption" tone="subtle">
        People are added and removed straight away. Save applies to the name and description.
      </Txt>
      {error ? <Banner message={error} /> : null}
      {(members.data ?? []).map((p) => (
        <ListRow
          key={p.id}
          leading={<Avatar name={p.name} path={p.avatar} />}
          title={p.name}
          trailing={
            <IconButton
              icon={X}
              label={`Remove ${p.name}`}
              onPress={() =>
                m.remove
                  .mutateAsync(p.id)
                  .then(() => toast(`Removed ${p.name}`))
                  .catch((e: unknown) => setError(errorMessage(e)))
              }
            />
          }
        />
      ))}
      <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-end' }}>
        <View style={{ flex: 1 }}>
          <PickerField
            label="Add person"
            people
            value={adding}
            onChange={setAdding}
            options={(people.data ?? []).filter((p) => !ids.has(p.id)).map((p) => ({ value: p.id, label: p.name, avatar: p.avatar }))}
          />
        </View>
        <Button
          label="Add"
          disabled={!adding}
          loading={m.add.isPending}
          onPress={() =>
            m.add
              .mutateAsync(adding!)
              .then(() => {
                setAdding(null);
                toast('Added');
              })
              .catch((e: unknown) => setError(errorMessage(e)))
          }
        />
      </View>
      <Txt variant="caption" tone="subtle">
        Adding someone to a department doesn't add them to any chat.
      </Txt>
    </View>
  );
}

export default function DepartmentsRoute() {
  return (
    <RequirePermission perm="admin.departments.manage">
      <DepartmentsScreen />
    </RequirePermission>
  );
}
