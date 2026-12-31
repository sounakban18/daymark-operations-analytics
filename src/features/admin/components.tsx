import { ArrowRight, Crown, ShieldCheck } from 'lucide-react-native';
import { Fragment } from 'react';
import { StyleSheet, View } from 'react-native';

import type { BadgeTone } from '@/components/ui';
import { Badge, Txt } from '@/components/ui';
import type { OrgRole } from '@/lib/permissions';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { ROLE_LABEL, type AdminMember } from './api';

const STATUS: Record<AdminMember['status'], { label: string; tone: BadgeTone }> = {
  active: { label: 'Active', tone: 'success' },
  pending: { label: 'Waiting for activation', tone: 'warning' },
  deactivated: { label: 'Deactivated', tone: 'neutral' },
};

export function MemberStatusBadge({ status }: { status: AdminMember['status'] }) {
  return <Badge label={STATUS[status].label} tone={STATUS[status].tone} />;
}

export function RoleBadge({ role, owner }: { role: OrgRole; owner?: boolean }) {
  if (owner) return <Badge label="Workspace owner" tone="primary" icon={Crown} />;
  return (
    <Badge
      label={ROLE_LABEL[role]}
      tone={role === 'super_admin' ? 'primary' : role === 'manager' ? 'info' : 'neutral'}
      icon={role === 'super_admin' ? ShieldCheck : undefined}
    />
  );
}

const TIERS: { key: string; label: string; text: string }[] = [
  { key: 'owner', label: 'Workspace owner', text: 'Owns the workspace. Nobody else can change their role or status.' },
  {
    key: 'super',
    label: 'Administrator',
    text: 'Can manage people, departments, chats and access. Only administrators can make someone an administrator, or change an administrator’s status.',
  },
  {
    key: 'manager',
    label: 'Manager',
    text: 'A label with baseline access. Anything more is an explicit permission from someone who holds it.',
  },
  { key: 'member', label: 'Member', text: 'Baseline access only: home, notifications and their own profile.' },
];

/** Accurate summary of the role model (src/lib/permissions.ts + org_members_guard). */
export function AccessHierarchy() {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space.md }}>
      <View style={styles.chain} accessibilityRole="list">
        {TIERS.map((t, i) => (
          <Fragment key={t.key}>
            {i ? <ArrowRight size={14} color={colors.textSubtle} /> : null}
            <View accessibilityRole="text" style={[styles.tier, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
              <View style={[styles.dot, { backgroundColor: i === 0 ? colors.accent : i === 1 ? colors.primary : colors.textSubtle }]} />
              <Txt variant="label">{t.label}</Txt>
            </View>
          </Fragment>
        ))}
      </View>
      <View style={{ gap: 4 }}>
        {TIERS.map((t) => (
          <Txt key={t.key} variant="bodySmall" tone="muted">
            <Txt variant="bodySmall" style={{ fontWeight: '600' }}>
              {t.label}:{' '}
            </Txt>
            {t.text}
          </Txt>
        ))}
        <Txt variant="caption" tone="subtle" style={{ marginTop: 2 }}>
          Nobody can change their own role or status. Departments organize people; they never give access to a chat’s messages or tasks.
        </Txt>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  chain: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  tier: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    minHeight: 30,
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
});
