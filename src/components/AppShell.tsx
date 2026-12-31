import { usePathname, useRouter, type Href } from 'expo-router';
import {
  Bell,
  CalendarDays,
  CircleCheckBig,
  House,
  LayoutGrid,
  LogOut,
  MessageCircle,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  Stamp,
  type LucideIcon,
} from 'lucide-react-native';
import { useEffect, useState, type ReactNode } from 'react';
import { Animated, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isOrgAdmin } from '@/features/admin/members';
import { useReviewQueue } from '@/features/approvals/api';
import { SignOutConfirm } from '@/features/auth/SignOutConfirm';
import { useAvailabilityStream } from '@/features/availability/availability';
import { useGroups } from '@/features/chat/api';
import { useInboxStream, useUnreadCount } from '@/features/notifications/api';
import { usePush } from '@/features/notifications/push';
import { usePresenceHeartbeat } from '@/features/presence/presence';
import { tapSelection } from '@/lib/haptics';
import type { NavKey } from '@/lib/permissions';
import { useAccount } from '@/providers/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { LogoMark } from './Logo';
import { Avatar, IconButton, Pressy, Txt, useLayout } from './ui';
import { nativeOnly } from './ui/Backdrop';
import { Glass } from './ui/Glass';
import { BottomInsetContext } from './ui/Layout';
import { softSpring } from './ui/Motion';

/** Floating tab bar height (tabs 54 + 2×4 padding). */
const NAV_HEIGHT = 62;

type NavItem = { key: NavKey | 'more'; label: string; href: Href; icon: LucideIcon; match: string };

const ITEMS: Record<NavKey, NavItem> = {
  home: { key: 'home', label: 'Home', href: '/home', icon: House, match: '/home' },
  chats: { key: 'chats', label: 'Chats', href: '/chats', icon: MessageCircle, match: '/chats' },
  tasks: { key: 'tasks', label: 'Tasks', href: '/tasks', icon: CircleCheckBig, match: '/tasks' },
  calendar: { key: 'calendar', label: 'Calendar', href: '/calendar', icon: CalendarDays, match: '/calendar' },
  approvals: { key: 'approvals', label: 'Approvals', href: '/approvals', icon: Stamp, match: '/approvals' },
  notifications: { key: 'notifications', label: 'Notifications', href: '/notifications', icon: Bell, match: '/notifications' },
  admin: { key: 'admin', label: 'Administration', href: '/admin', icon: ShieldCheck, match: '/admin' },
};
const MORE: NavItem = { key: 'more', label: 'More', href: '/more', icon: LayoutGrid, match: '/more' };

const TAB_KEYS: NavKey[] = ['home', 'chats', 'tasks', 'calendar'];
// Bottom tabs only on top-level screens; detail routes get the full height.
const TOP_LEVEL = ['/home', '/chats', '/tasks', '/calendar', '/more', '/approvals', '/notifications'];

function useBadges(nav: NavKey[], userId: string) {
  const unread = useUnreadCount(nav.includes('notifications'));
  const reviews = useReviewQueue(userId, nav.includes('approvals'));
  const groups = useGroups(nav.includes('chats'));
  const chatUnread = nav.includes('chats') ? (groups.data ?? []).reduce((n, g) => n + (g.unread_count > 0 ? 1 : 0), 0) : 0;
  const approvals = reviews.data?.length ?? 0;
  // Phones: Approvals live under More, so More carries that count. Notifications have the bell.
  return { notifications: unread.data ?? 0, chats: chatUnread, approvals, more: approvals };
}

export function AppShell({ children }: { children: ReactNode }) {
  const account = useAccount();
  const { isMobile, isTablet } = useLayout();
  const pathname = usePathname();
  useInboxStream(account.userId);
  usePush(account.userId);
  // Only active members reach the shell; the server ignores everyone else too.
  usePresenceHeartbeat(true);
  useAvailabilityStream(isOrgAdmin(account) ? account.userId : null);
  const badges = useBadges(account.nav, account.userId);
  const { colors } = useTheme();
  const [collapsed, setCollapsed] = useState(false);
  const insets = useSafeAreaInsets();
  const { height, width, fontScale } = useWindowDimensions();
  const compactTabs = height < 480 || width < 300 || fontScale > 1.25;
  const bottomGap = Math.max(insets.bottom, compactTabs ? space.xs : space.md);
  const safeSides = { paddingLeft: insets.left, paddingRight: insets.right };

  if (isMobile) {
    const showTabs = TOP_LEVEL.includes(pathname);
    // The glass bar floats over content; screens pad their scroll content by
    // this inset so nothing is ever hidden behind it.
    const inset = showTabs ? (compactTabs ? 52 : NAV_HEIGHT) + bottomGap + space.sm : 0;
    return (
      <BottomInsetContext.Provider value={inset}>
        <View style={{ flex: 1, backgroundColor: nativeOnly(colors.background) }}>
          <View style={[{ flex: 1 }, safeSides]}>{children}</View>
          {showTabs ? (
            <TabBar
              compact={compactTabs}
              nav={account.nav}
              chatBadge={badges.chats}
              moreBadge={badges.more}
              pathname={pathname}
              bottomGap={bottomGap}
            />
          ) : null}
        </View>
      </BottomInsetContext.Provider>
    );
  }
  return (
    <View style={{ flex: 1, ...safeSides, flexDirection: 'row', backgroundColor: nativeOnly(colors.background) }}>
      <Sidebar
        nav={account.nav}
        badges={badges}
        pathname={pathname}
        compact={isTablet || collapsed}
        onToggle={isTablet ? undefined : () => setCollapsed((c) => !c)}
      />
      <View style={{ flex: 1, minWidth: 0 }}>{children}</View>
    </View>
  );
}

/** macOS / iPadOS sidebar: tinted symbols, accent-filled selection, capsule counts. */
function Sidebar({
  nav,
  badges,
  pathname,
  compact,
  onToggle,
}: {
  nav: NavKey[];
  badges: { notifications: number; chats: number; approvals: number };
  pathname: string;
  compact: boolean;
  onToggle?: () => void;
}) {
  const { colors } = useTheme();
  const router = useRouter();
  const account = useAccount();
  const [signingOut, setSigningOut] = useState(false);
  const insets = useSafeAreaInsets();
  const name = account.profile?.display_name || account.email;
  const main = nav.filter((k) => k !== 'admin');
  return (
    <View
      accessibilityRole="navigation"
      style={[
        styles.sidebar,
        {
          paddingTop: Math.max(insets.top, space.lg),
          paddingBottom: insets.bottom,
          width: compact ? 76 : 256,
          backgroundColor: colors.card,
          borderRightColor: colors.glassBorder,
        },
      ]}
    >
      <View style={[styles.brand, compact && { justifyContent: 'center' }]}>
        <LogoMark size={34} />
        {!compact ? (
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt variant="heading" numberOfLines={1}>
              Daymark
            </Txt>
            <Txt variant="caption" tone="subtle" numberOfLines={1}>
              {account.orgName ?? 'Workspace'}
            </Txt>
          </View>
        ) : null}
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 2 }} showsVerticalScrollIndicator={false}>
        {main.map((k) => (
          <SideLink
            key={k}
            item={ITEMS[k]}
            active={pathname.startsWith(ITEMS[k].match)}
            compact={compact}
            badge={k === 'notifications' ? badges.notifications : k === 'chats' ? badges.chats : k === 'approvals' ? badges.approvals : 0}
          />
        ))}
        {nav.includes('admin') ? (
          <>
            {!compact ? (
              <Txt variant="caption" tone="subtle" style={styles.sectionLabel}>
                Workspace
              </Txt>
            ) : (
              <View style={{ height: space.lg }} />
            )}
            <SideLink item={ITEMS.admin} active={pathname.startsWith('/admin')} compact={compact} />
          </>
        ) : null}
      </ScrollView>
      <View style={[styles.user, { borderTopColor: colors.borderSubtle }, compact && { flexDirection: 'column' }]}>
        <Pressy
          onPress={() => router.push('/profile')}
          accessibilityRole="button"
          accessibilityLabel={`My account, ${name}`}
          style={({ hovered }) => [styles.userBtn, hovered && { backgroundColor: colors.surfaceMuted }]}
        >
          <Avatar name={name} path={account.profile?.avatar_path} size={34} />
          {!compact ? (
            <View style={{ flex: 1, minWidth: 0 }}>
              <Txt variant="label" numberOfLines={1}>
                {name}
              </Txt>
              <Txt variant="caption" tone="subtle" numberOfLines={1}>
                {account.membership?.job_title || 'My account'}
              </Txt>
            </View>
          ) : null}
        </Pressy>
        {onToggle ? (
          <IconButton
            icon={compact ? PanelLeftOpen : PanelLeftClose}
            label={compact ? 'Expand sidebar' : 'Collapse sidebar'}
            onPress={onToggle}
          />
        ) : null}
        <IconButton icon={LogOut} label="Sign out" onPress={() => setSigningOut(true)} />
      </View>
      <SignOutConfirm visible={signingOut} onClose={() => setSigningOut(false)} />
    </View>
  );
}

function SideLink({ item, active, compact, badge = 0 }: { item: NavItem; active: boolean; compact: boolean; badge?: number }) {
  const { colors } = useTheme();
  const router = useRouter();
  const Icon = item.icon;
  const fg = active ? colors.onPrimary : colors.text;
  return (
    <Pressy
      onPress={() => router.navigate(item.href)}
      accessibilityRole="link"
      accessibilityLabel={badge ? `${item.label}, ${badge} unread` : item.label}
      accessibilityState={{ selected: active }}
      style={({ hovered }) => [
        styles.link,
        compact && { justifyContent: 'center', paddingHorizontal: 0 },
        { backgroundColor: active ? colors.primary : hovered ? colors.surfaceMuted : 'transparent' },
      ]}
      focusRadius={radius.control}
    >
      <Icon size={19} color={active ? colors.onPrimary : colors.primary} strokeWidth={2} />
      {!compact ? (
        <Txt variant="bodySmall" style={{ flex: 1, color: fg, fontWeight: active ? '600' : '500' }}>
          {item.label}
        </Txt>
      ) : null}
      {badge > 0 ? (
        <View style={[styles.count, { backgroundColor: active ? colors.onPrimary : colors.primary }, compact && styles.countCompact]}>
          <Txt variant="caption" numeric style={{ color: active ? colors.primary : colors.onPrimary, fontSize: 11, fontWeight: '600' }}>
            {badge > 99 ? '99+' : badge}
          </Txt>
        </View>
      ) : null}
    </Pressy>
  );
}

/** iOS 26 floating glass tab bar with a selection pill that springs between tabs. */
function TabBar({
  compact,
  nav,
  chatBadge,
  moreBadge,
  pathname,
  bottomGap,
}: {
  nav: NavKey[];
  compact: boolean;
  chatBadge: number;
  moreBadge: number;
  pathname: string;
  bottomGap: number;
}) {
  const { colors, reduceMotion } = useTheme();
  const router = useRouter();
  const tabs: NavItem[] = [...TAB_KEYS.filter((k) => nav.includes(k)).map((k) => ITEMS[k]), MORE];
  const activeIndex = Math.max(
    0,
    tabs.findIndex((t) => pathname.startsWith(t.match)),
  );
  // Approvals open from More on phones, so More stays selected there. Notifications open from the bell: no tab.
  const selected = tabs.some((t) => pathname.startsWith(t.match))
    ? activeIndex
    : pathname.startsWith('/notifications')
      ? -1
      : tabs.length - 1;
  const [tabWidth, setTabWidth] = useState(0);
  const [x] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!tabWidth || selected < 0) return;
    if (reduceMotion) x.setValue(selected * tabWidth);
    else Animated.spring(x, { toValue: selected * tabWidth, ...softSpring }).start();
  }, [selected, tabWidth, x, reduceMotion]);

  return (
    <View accessibilityRole="tablist" style={[styles.tabWrap, { bottom: bottomGap }]}>
      <Glass elevated style={styles.tabs} onLayout={(e) => setTabWidth((e.nativeEvent.layout.width - 8) / tabs.length)}>
        {tabWidth && selected >= 0 ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.pill,
              {
                width: tabWidth,
                backgroundColor: colors.primarySurface,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: colors.glassHighlight,
                transform: [{ translateX: x }],
              },
            ]}
          />
        ) : null}
        {tabs.map((t, i) => {
          const active = i === selected;
          const Icon = t.icon;
          const badge = t.key === 'chats' ? chatBadge : t.key === 'more' ? moreBadge : 0;
          const color = active ? colors.primary : colors.text;
          return (
            <Pressy
              key={t.key}
              onPress={() => {
                if (!active) tapSelection();
                router.navigate(t.href);
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={badge ? `${t.label}, ${badge} ${t.key === 'more' ? 'waiting' : 'unread'}` : t.label}
              style={[styles.tab, compact && { minHeight: 44 }]}
              focusRadius={radius.pill}
            >
              <View>
                <Icon
                  size={24}
                  color={color}
                  fill={active && (t.key === 'chats' || t.key === 'more') ? color : 'none'}
                  strokeWidth={active ? 2.25 : 1.85}
                />
                {badge && t.key === 'more' ? (
                  <View style={[styles.tabCount, { backgroundColor: colors.primary }]}>
                    <Txt variant="caption" numeric style={{ color: colors.onPrimary, fontSize: 10, lineHeight: 12, fontWeight: '700' }}>
                      {badge > 9 ? '9+' : badge}
                    </Txt>
                  </View>
                ) : badge ? (
                  <View style={[styles.tabDot, { backgroundColor: colors.primary }]} />
                ) : null}
              </View>
              {!compact && (
                <Txt
                  variant="caption"
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  style={{ color, fontSize: 10, lineHeight: 12, fontWeight: active ? '700' : '600' }}
                >
                  {t.label}
                </Txt>
              )}
            </Pressy>
          );
        })}
      </Glass>
    </View>
  );
}

/** Nav-bar actions for top-level screens on phones: inbox + account. */
export function TopActions() {
  const { isMobile } = useLayout();
  const account = useAccount();
  const router = useRouter();
  const unread = useUnreadCount(account.nav.includes('notifications'));
  if (!isMobile) return null;
  return (
    <>
      {account.nav.includes('notifications') ? (
        <IconButton
          icon={Bell}
          label="Notifications"
          badge={unread.data ?? 0}
          onPress={() => router.push('/notifications')}
          variant="surface"
        />
      ) : null}
      <Pressy
        onPress={() => router.push('/profile')}
        accessibilityRole="button"
        accessibilityLabel="My account"
        focusRadius={radius.pill}
        style={styles.account}
      >
        <Avatar name={account.profile?.display_name || account.email} path={account.profile?.avatar_path} size={38} />
      </Pressy>
    </>
  );
}

const styles = StyleSheet.create({
  sidebar: { borderRightWidth: StyleSheet.hairlineWidth, paddingHorizontal: space.md, paddingTop: space.lg, gap: space.lg },
  brand: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.xs, minHeight: 44 },
  sectionLabel: { marginTop: space.lg, marginBottom: space.xs, paddingHorizontal: space.md, fontWeight: '600' },
  link: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44, paddingHorizontal: space.md, borderRadius: 14 },
  count: { minWidth: 22, height: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  countCompact: { position: 'absolute', top: 0, right: 8, minWidth: 18, height: 18 },
  user: { flexDirection: 'row', alignItems: 'center', gap: space.xs, borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: space.md },
  userBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    flex: 1,
    padding: space.xs,
    borderRadius: radius.control,
    minHeight: 44,
  },
  account: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  tabWrap: { position: 'absolute', left: space.lg, right: space.lg, alignItems: 'center' },
  tabs: { flexDirection: 'row', borderRadius: radius.pill, padding: 4, width: '100%', maxWidth: 480 },
  pill: { position: 'absolute', top: 4, bottom: 4, left: 4, borderRadius: radius.pill },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: 54, borderRadius: radius.pill },
  tabCount: {
    position: 'absolute',
    top: -5,
    right: -10,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabDot: { position: 'absolute', top: -2, right: -4, width: 9, height: 9, borderRadius: 5 },
});
