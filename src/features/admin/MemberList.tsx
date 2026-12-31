import { MoreHorizontal } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { Avatar, Badge, glassCard, IconButton, Pressy, Txt } from '@/components/ui';
import { formatRelative } from '@/lib/dates';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import type { AdminMember } from './api';
import { MemberStatusBadge, RoleBadge } from './components';

type Props = {
  members: AdminMember[];
  onOpen: (m: AdminMember) => void;
  /** Undefined for rows where the viewer has no quick actions. */
  moreFor: (m: AdminMember) => (() => void) | undefined;
};

const lastSeen = (m: AdminMember) => (m.last_sign_in_at ? `Last sign-in: ${formatRelative(m.last_sign_in_at)}` : 'Never signed in');

function Departments({ list }: { list: string[] }) {
  if (!list.length) {
    return (
      <Txt variant="bodySmall" tone="subtle">
        —
      </Txt>
    );
  }
  return (
    <View style={styles.wrap}>
      <Badge label={list[0]} />
      {list.length > 1 ? <Badge label={`+${list.length - 1}`} /> : null}
    </View>
  );
}

function Identity({ m, onOpen }: { m: AdminMember; onOpen: () => void }) {
  const { colors } = useTheme();
  const name = m.display_name || m.email;
  return (
    <Pressy
      onPress={onOpen}
      accessibilityRole="link"
      accessibilityLabel={`Open ${name}`}
      focusRadius={radius.control}
      style={({ hovered }) => [styles.identity, hovered && { backgroundColor: colors.surfaceSubtle }]}
    >
      <Avatar name={name} path={m.avatar_path} size={36} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt variant="label" numberOfLines={1} style={{ fontSize: 14 }}>
          {name}
        </Txt>
        <Txt variant="caption" tone="subtle" numberOfLines={1}>
          {m.email}
        </Txt>
      </View>
    </Pressy>
  );
}

function More({ name, onPress }: { name: string; onPress?: () => void }) {
  // Keep the column aligned when a row has no quick actions.
  return onPress ? (
    <IconButton icon={MoreHorizontal} label={`More actions for ${name}`} onPress={onPress} />
  ) : (
    <View style={{ width: 44 }} />
  );
}

/** Desktop: a real table. Row actions never conflict with opening the row. */
export function MemberTable({ members, onOpen, moreFor }: Props) {
  const { colors } = useTheme();
  const head = (label: string, style: object) => (
    <Txt variant="caption" tone="muted" style={[styles.th, style]} numberOfLines={1}>
      {label}
    </Txt>
  );
  return (
    <View style={[styles.table, glassCard(colors)]} accessibilityRole="list">
      <View style={[styles.tr, { backgroundColor: colors.surfaceSubtle, borderBottomColor: colors.borderSubtle, minHeight: 40 }]}>
        {head('Member', styles.cMember)}
        {head('Department', styles.cDept)}
        {head('Job title', styles.cTitle)}
        {head('Role', styles.cRole)}
        {head('Status', styles.cStatus)}
        {head('Actions', styles.cActions)}
      </View>
      {members.map((m, i) => {
        const name = m.display_name || m.email;
        return (
          <View
            key={m.user_id}
            accessibilityRole="none"
            style={[styles.tr, i < members.length - 1 && { borderBottomColor: colors.borderSubtle, borderBottomWidth: 1 }]}
          >
            <View style={styles.cMember}>
              <Identity m={m} onOpen={() => onOpen(m)} />
            </View>
            <View style={styles.cDept}>
              <Departments list={m.departments} />
            </View>
            <Txt variant="bodySmall" tone={m.job_title ? 'default' : 'subtle'} numberOfLines={2} style={styles.cTitle}>
              {m.job_title || '—'}
            </Txt>
            <View style={[styles.cRole, styles.wrap]}>
              <RoleBadge role={m.role} owner={m.is_platform_owner} />
            </View>
            <View style={[styles.cStatus, { gap: 2, alignItems: 'flex-start' }]}>
              <MemberStatusBadge status={m.status} />
              <Txt variant="caption" tone="subtle" numberOfLines={1}>
                {lastSeen(m)}
              </Txt>
            </View>
            <View style={[styles.cActions, styles.actions]}>
              <More name={name} onPress={moreFor(m)} />
            </View>
          </View>
        );
      })}
    </View>
  );
}

/** Phones and tablets: compact cards instead of a squeezed table. */
export function MemberCards({ members, onOpen, moreFor }: Props) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space.sm }} accessibilityRole="list">
      {members.map((m) => {
        const name = m.display_name || m.email;
        const sub = [m.job_title, m.departments.join(', ')].filter(Boolean).join(' · ');
        return (
          <View key={m.user_id} style={[styles.card, glassCard(colors)]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Identity m={m} onOpen={() => onOpen(m)} />
              </View>
              <More name={name} onPress={moreFor(m)} />
            </View>
            <View style={[styles.wrap, { paddingHorizontal: space.xs }]}>
              <RoleBadge role={m.role} owner={m.is_platform_owner} />
              <MemberStatusBadge status={m.status} />
            </View>
            <Txt variant="caption" tone="subtle" style={{ paddingHorizontal: space.xs }} numberOfLines={2}>
              {[sub, lastSeen(m)].filter(Boolean).join(' · ')}
            </Txt>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  table: { borderRadius: radius.surface, overflow: 'hidden' },
  tr: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md, minHeight: 64 },
  th: { textTransform: 'uppercase', letterSpacing: 0.6 },
  cMember: { flex: 2.4, minWidth: 0 },
  cDept: { flex: 1.4, minWidth: 0 },
  cTitle: { flex: 1.3, minWidth: 0 },
  cRole: { flex: 1.1, minWidth: 0 },
  cStatus: { flex: 1.3, minWidth: 0 },
  cActions: { width: 52 },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 2 },
  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: 6,
    paddingHorizontal: 6,
    borderRadius: radius.control,
  },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  card: { borderRadius: radius.surface, padding: space.sm, gap: space.xs + 2 },
});
