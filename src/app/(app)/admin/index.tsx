import { useRouter } from 'expo-router';
import { Activity, Building2, DatabaseBackup, Hash, ScrollText, Users } from 'lucide-react-native';

import { TopActions } from '@/components/AppShell';
import { Card, ListRow, PageHeader, Screen, SectionTitle, Txt } from '@/components/ui';
import { isOrgAdmin } from '@/features/admin/members';
import { useAccount, useAuth } from '@/providers/AuthProvider';

export default function AdminHome() {
  const { can } = useAuth();
  const router = useRouter();
  const account = useAccount();
  return (
    <Screen header={<PageHeader title="Administration" subtitle="People, chats and monitoring" back actions={<TopActions />} />}>
      {can('admin.members.read') || can('admin.departments.manage') ? <SectionTitle title="People" /> : null}
      <Card list>
        {can('admin.members.read') ? (
          <ListRow
            icon={Users}
            title="Members"
            subtitle="Invite people, roles, activation and access"
            onPress={() => router.push('/admin/members')}
            chevron
          />
        ) : null}
        {can('admin.departments.manage') ? (
          <ListRow
            icon={Building2}
            title="Departments"
            subtitle="Organize people into teams"
            onPress={() => router.push('/admin/departments')}
            chevron
          />
        ) : null}
      </Card>
      {can('admin.groups.manage') || isOrgAdmin(account) ? <SectionTitle title="Chats" /> : null}
      <Card list>
        {can('admin.groups.manage') ? (
          <ListRow
            icon={Hash}
            title="Manage chats"
            subtitle="All chats, their members and archived chats"
            onPress={() => router.push('/admin/groups')}
            chevron
          />
        ) : null}
        {isOrgAdmin(account) ? (
          <ListRow
            icon={DatabaseBackup}
            title="Chat backup"
            subtitle="Download and restore your team's chats"
            onPress={() => router.push('/admin/chat-backup')}
            chevron
          />
        ) : null}
      </Card>
      {isOrgAdmin(account) || can('admin.audit.read') ? <SectionTitle title="Monitoring" /> : null}
      <Card list>
        {isOrgAdmin(account) ? (
          <ListRow
            icon={Activity}
            title="Online now"
            subtitle="Who is online in Daymark right now"
            onPress={() => router.push('/admin/active-users')}
            chevron
          />
        ) : null}
        {can('admin.audit.read') ? (
          <ListRow
            icon={ScrollText}
            title="Audit log"
            subtitle="Who changed what"
            onPress={() => router.push('/admin/audit-log')}
            chevron
          />
        ) : null}
      </Card>
      <Txt variant="bodySmall" tone="subtle">
        Roles, departments, chat membership and permissions are separate, and people see only what they&apos;ve been given access to. The
        workspace owner and administrators can also join any chat, include it in a backup, and view every task.
      </Txt>
    </Screen>
  );
}
