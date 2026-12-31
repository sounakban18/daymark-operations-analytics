import { useLocalSearchParams } from 'expo-router';
import { Check, Monitor, Moon, Sun, type LucideIcon } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Banner, Button, Card, PageHeader, Pressy, Screen, SectionTitle, Toggle, Txt, useToast } from '@/components/ui';
import { DoNotDisturbNotice } from '@/features/availability/availability';
import { NOTIFICATION_TYPES } from '@/features/notifications/api';
import { usePushSwitch, type PushState } from '@/features/notifications/push';
import { readPrefs, useUpdateProfile } from '@/features/profile/api';
import { errorMessage } from '@/lib/errors';
import { useAccount, useAuth } from '@/providers/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { COLOR_THEME_IDS, radius, space, themes, type ColorThemeId, type Palette, type ThemePreference } from '@/theme/tokens';

const APPEARANCES: { value: ThemePreference; label: string; icon: LucideIcon; hint: string }[] = [
  { value: 'system', label: 'System', icon: Monitor, hint: 'Match your device' },
  { value: 'light', label: 'Light', icon: Sun, hint: 'Bright surfaces' },
  { value: 'dark', label: 'Dark', icon: Moon, hint: 'Low-light surfaces' },
];

/** Mini rendering of a palette: canvas, card, text lines, accent bar, action pill. */
function Swatch({ p }: { p: Palette }) {
  return (
    <View style={[styles.preview, { backgroundColor: p.background, borderColor: p.borderSubtle }]}>
      <View style={[styles.previewCard, { backgroundColor: p.surface, borderColor: p.borderSubtle }]}>
        <View style={{ height: 6, width: '55%', borderRadius: 3, backgroundColor: p.text, opacity: 0.85 }} />
        <View style={{ height: 5, width: '80%', borderRadius: 3, backgroundColor: p.textSubtle, opacity: 0.6 }} />
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 3, marginTop: 2 }}>
          {[10, 16, 12].map((h, i) => (
            <View key={i} style={{ width: 6, height: h, borderRadius: 2, backgroundColor: p.accent, opacity: i === 1 ? 1 : 0.55 }} />
          ))}
          <View style={{ flex: 1 }} />
          <View style={{ height: 10, width: 24, borderRadius: 5, backgroundColor: p.primary }} />
        </View>
      </View>
    </View>
  );
}

function OptionCard({
  active,
  onPress,
  label,
  hint,
  icon: Icon,
  palette,
  a11y,
}: {
  active: boolean;
  onPress: () => void;
  label: string;
  hint: string;
  icon?: LucideIcon;
  palette: Palette;
  a11y: string;
}) {
  const { colors } = useTheme();
  return (
    <Pressy
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: active }}
      accessibilityLabel={a11y}
      focusRadius={radius.surface}
      style={({ hovered }) => [
        styles.theme,
        {
          borderColor: active ? colors.selected : colors.borderSubtle,
          backgroundColor: hovered ? colors.surfaceSubtle : colors.surface,
          borderWidth: active ? 2 : 1,
        },
      ]}
    >
      <Swatch p={palette} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {Icon ? <Icon size={16} color={active ? colors.text : colors.textMuted} /> : null}
        <Txt variant="label">{label}</Txt>
        {active ? <Check size={14} color={colors.text} /> : null}
      </View>
      <Txt variant="caption" tone="subtle">
        {hint}
      </Txt>
    </Pressy>
  );
}

function AppearancePicker() {
  const { preference, setPreference, scheme, theme } = useTheme();
  const { account } = useAuth();
  const update = useUpdateProfile(account?.userId ?? '');
  const [error, setError] = useState<string | null>(null);

  const choose = (p: ThemePreference) => {
    const prev = preference;
    setPreference(p, { announce: true }); // live preview + local persistence
    setError(null);
    if (!account) return;
    // Store the *choice* (incl. "system"), never the resolved scheme.
    update.mutateAsync({ theme_preference: p }).catch((e: unknown) => {
      setPreference(prev);
      setError(`Couldn't save your appearance: ${errorMessage(e)}`);
    });
  };

  return (
    <View style={{ gap: space.sm }}>
      <View style={styles.themes} accessibilityRole="radiogroup" accessibilityLabel="Appearance">
        {APPEARANCES.map((t) => (
          <OptionCard
            key={t.value}
            active={preference === t.value}
            onPress={() => choose(t.value)}
            label={t.label}
            hint={t.hint}
            icon={t.icon}
            palette={t.value === 'dark' || (t.value === 'system' && scheme === 'dark') ? theme.dark : theme.light}
            a11y={`${t.label} appearance. ${t.hint}`}
          />
        ))}
      </View>
      {error ? <Banner message={error} /> : null}
    </View>
  );
}

function ColorThemePicker() {
  const { colorTheme, setColorTheme, scheme } = useTheme();
  const { account } = useAuth();
  const update = useUpdateProfile(account?.userId ?? '');
  const [error, setError] = useState<string | null>(null);

  const choose = (t: ColorThemeId) => {
    const prev = colorTheme;
    setColorTheme(t, { announce: true });
    setError(null);
    if (!account) return;
    update.mutateAsync({ color_theme: t }).catch((e: unknown) => {
      setColorTheme(prev);
      setError(`Couldn't save your color theme: ${errorMessage(e)}`);
    });
  };

  return (
    <View style={{ gap: space.sm }}>
      <View style={styles.themes} accessibilityRole="radiogroup" accessibilityLabel="Color theme">
        {COLOR_THEME_IDS.map((id) => (
          <OptionCard
            key={id}
            active={colorTheme === id}
            onPress={() => choose(id)}
            label={themes[id].label}
            hint={themes[id].description}
            palette={scheme === 'dark' ? themes[id].dark : themes[id].light}
            a11y={`${themes[id].label} color theme. ${themes[id].description}`}
          />
        ))}
      </View>
      {error ? <Banner message={error} /> : null}
    </View>
  );
}

const PUSH_HINT: Record<PushState, string> = {
  unsupported: '',
  checking: 'Checking this device…',
  unavailable: 'Daymark could not reach its push service. Check your connection and reopen the app.',
  failed: 'This device could not be registered. Turn on push to retry.',
  install: 'On iPhone or iPad, add Daymark to your Home Screen first (Share, then Add to Home Screen), and open it from there.',
  blocked: "Notifications are blocked for Daymark in this browser's settings. Allow them there, then come back to this page.",
  off: 'Alerts say what kind of thing happened, never the message or task itself.',
  on: 'Alerts say what kind of thing happened, never the message or task itself.',
};

export default function Preferences() {
  const account = useAccount();
  const update = useUpdateProfile(account.userId);
  const prefs = readPrefs(account.profile?.notification_prefs);
  const [error, setError] = useState<string | null>(null);
  const push = usePushSwitch();
  const [testResult, setTestResult] = useState<string | null>(null);
  const toast = useToast();
  const savePref = (type: string, value: boolean) => {
    setError(null);
    update
      .mutateAsync({ notification_prefs: { ...prefs, [type]: value } })
      .then(() => toast('Saved'))
      .catch((e: unknown) => setError(errorMessage(e)));
  };
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  // My account opens one section; the plain address still shows both.
  const { section } = useLocalSearchParams<{ section?: string }>();
  const showLook = section !== 'notifications';
  const showNotifications = section !== 'look';

  return (
    <Screen
      maxWidth={640}
      header={<PageHeader title={!showNotifications ? 'Look' : !showLook ? 'Notifications' : 'Look & notifications'} back="/profile" />}
    >
      {showLook ? (
        <View>
          <SectionTitle title="Light or dark" />
          <AppearancePicker />
        </View>
      ) : null}

      {showLook ? (
        <View>
          <SectionTitle title="Color theme" />
          <ColorThemePicker />
        </View>
      ) : null}

      {showNotifications ? <DoNotDisturbNotice /> : null}

      {showNotifications && push.state !== 'unsupported' ? (
        <View>
          <SectionTitle title="On this device" />
          <Card>
            {push.state === 'install' || push.state === 'unavailable' ? (
              <Txt variant="bodySmall" tone="subtle">
                {PUSH_HINT[push.state]}
              </Txt>
            ) : (
              <View style={styles.toggle}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt>Push notifications on this device</Txt>
                  <Txt variant="bodySmall" tone="subtle">
                    {PUSH_HINT[push.state]}
                  </Txt>
                </View>
                <Toggle
                  value={push.state === 'on'}
                  label="Push notifications on this device"
                  disabled={push.pending || push.state === 'blocked'}
                  onValueChange={(v) => {
                    setError(null);
                    setTestResult(null);
                    (v ? push.turnOn() : push.turnOff()).catch((e: unknown) => setError(errorMessage(e)));
                  }}
                />
              </View>
            )}
            {push.state === 'on' ? (
              <View style={{ gap: space.sm, marginVertical: space.sm }}>
                <Button
                  size="sm"
                  variant="ghost"
                  label="Send test notification"
                  loading={push.pending}
                  onPress={() => {
                    setTestResult(null);
                    push
                      .testPush()
                      .then(() =>
                        setTestResult('Test sent. If no banner appears, check the notification shade and Chrome’s notification settings.'),
                      )
                      .catch((e: unknown) => setTestResult(errorMessage(e)));
                  }}
                />
                {testResult ? (
                  <Txt variant="bodySmall" tone="subtle">
                    {testResult}
                  </Txt>
                ) : null}
              </View>
            ) : null}
            {push.state === 'on' ? (
              <View style={styles.toggle}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt>Every new chat message</Txt>
                  <Txt variant="bodySmall" tone="subtle">
                    When this is off, only mentions and replies send a push.
                  </Txt>
                </View>
                <Toggle
                  value={prefs.message !== false}
                  label="Every new chat message"
                  disabled={update.isPending}
                  onValueChange={(v) => savePref('message', v)}
                />
              </View>
            ) : null}
          </Card>
        </View>
      ) : null}

      {showNotifications ? (
        <View>
          <SectionTitle title="What you're told about" />
          <Card>
            <Txt variant="bodySmall" tone="subtle">
              Choose what Daymark tells you about.{push.state === 'unsupported' ? '' : ' These choices also apply to push notifications.'}
            </Txt>
            {error ? <Banner message={error} /> : null}
            {NOTIFICATION_TYPES.map((t) => (
              <View key={t.type} style={styles.toggle}>
                <Txt style={{ flex: 1 }}>{t.label}</Txt>
                <Toggle
                  value={prefs[t.type] !== false}
                  label={t.label}
                  disabled={update.isPending}
                  onValueChange={(v) => savePref(t.type, v)}
                />
              </View>
            ))}
          </Card>
        </View>
      ) : null}

      {showNotifications ? (
        <View>
          <SectionTitle title="Time" />
          <Card>
            <Txt variant="bodySmall" tone="muted">
              Dates and times are shown in your device's time zone: {tz}.
            </Txt>
          </Card>
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  themes: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
  theme: { flex: 1, minWidth: 96, borderRadius: radius.surface, padding: space.md, gap: 6 },
  preview: { height: 72, borderRadius: radius.control, borderWidth: 1, padding: space.sm, justifyContent: 'center' },
  previewCard: { borderRadius: 8, borderWidth: 1, padding: 6, gap: 4 },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44 },
});
