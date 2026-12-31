import { ScrollText } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';

import { RequirePermission } from '@/components/Guard';
import { Button, ChipSelect, EmptyState, ErrorState, ListRow, LoadingState, PageHeader, Screen, Txt } from '@/components/ui';
import { PickerField } from '@/components/ui/Picker';
import { useQuery } from '@tanstack/react-query';

import { useAuditLog } from '@/features/admin/api';
import { describeAudit, type Names } from '@/features/admin/audit';
import { usePeople } from '@/features/tasks/api';
import { unwrap } from '@/lib/errors';
import { db } from '@/lib/supabase';
import { formatDue } from '@/lib/dates';
import { space } from '@/theme/tokens';

const FILTERS = [
  { value: '', label: 'All' },
  { value: 'organization_members', label: 'Members' },
  { value: 'permission_grants', label: 'Access' },
  { value: 'group_members', label: 'Chat members' },
  { value: 'department_members', label: 'Department members' },
  { value: 'invitations', label: 'Invitations' },
  { value: 'task_reviews', label: 'Approvals' },
  { value: 'groups', label: 'Chats' },
  { value: 'departments', label: 'Departments' },
  { value: 'messages', label: 'Deleted messages' },
  { value: 'chats', label: 'Backups and restores' },
  { value: 'task_series', label: 'Repeating tasks' },
];

const PERIODS = [
  { value: 'all', label: 'Any time' },
  { value: '1', label: 'Today' },
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
];

/** RLS-limited name lookups for sentences; unknown ids read as "someone" / "a chat". */
function useNames(): Names {
  const q = useQuery({
    queryKey: ['admin', 'audit-names'],
    queryFn: async () => {
      const c = db();
      const [people, depts, chats] = await Promise.all([
        c.from('profiles').select('id, display_name').then(unwrap),
        c.from('departments').select('id, name').then(unwrap),
        c.from('groups').select('id, name').then(unwrap),
      ]);
      return {
        people: new Map(people.map((p) => [p.id, p.display_name])),
        depts: new Map(depts.map((d) => [d.id, d.name])),
        chats: new Map(chats.map((g) => [g.id, g.name])),
      };
    },
  });
  const d = q.data;
  return {
    person: (id) => d?.people.get(String(id)) || 'someone',
    chat: (id) => (d?.chats.get(String(id)) ? `the chat "${d.chats.get(String(id))}"` : 'a chat'),
    department: (id) => (d?.depts.get(String(id)) ? `the department "${d.depts.get(String(id))}"` : 'a department'),
  };
}

function AuditScreen() {
  const [filter, setFilter] = useState('');
  const [person, setPerson] = useState<string | null>(null);
  const [period, setPeriod] = useState('all');
  const q = useAuditLog(filter, person, period === 'all' ? null : Number(period));
  const people = usePeople(null);
  const names = useNames();
  const items = q.data?.pages.flat() ?? [];
  return (
    <Screen
      onRefresh={() => q.refetch()}
      refreshing={q.isRefetching && !q.isFetchingNextPage}
      header={
        <>
          <PageHeader title="Audit log" subtitle="Who changed roles, access, chats and departments, and when" back="/admin" />
          <View style={{ paddingBottom: space.md, gap: space.md }}>
            <PickerField label="Show" value={filter} onChange={(v) => setFilter(v ?? '')} options={FILTERS} />
            <PickerField
              label="Changed by"
              people
              value={person}
              onChange={setPerson}
              allowNone="Anyone"
              options={(people.data ?? []).map((p) => ({ value: p.id, label: p.name, avatar: p.avatar }))}
            />
            <ChipSelect label="When" value={period} onChange={setPeriod} options={PERIODS} />
          </View>
        </>
      }
    >
      {q.isLoading ? (
        <LoadingState />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !items.length ? (
        <EmptyState
          icon={ScrollText}
          title={filter || person || period !== 'all' ? 'Nothing matches' : 'No events'}
          body={filter || person || period !== 'all' ? 'Try a different filter.' : undefined}
        />
      ) : (
        <View>
          {items.map((e) => {
            return (
              <ListRow
                key={e.id}
                title={describeAudit(e, names)}
                meta={
                  <Txt variant="caption" tone="subtle" numeric>
                    {formatDue(e.created_at)}
                  </Txt>
                }
              />
            );
          })}
          {q.hasNextPage ? (
            <Button
              label="Load more"
              variant="secondary"
              onPress={() => q.fetchNextPage()}
              loading={q.isFetchingNextPage}
              style={{ marginTop: space.lg }}
            />
          ) : null}
        </View>
      )}
    </Screen>
  );
}

export default function AuditRoute() {
  return (
    <RequirePermission perm="admin.audit.read">
      <AuditScreen />
    </RequirePermission>
  );
}
