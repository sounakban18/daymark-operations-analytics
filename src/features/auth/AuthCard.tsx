import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Linking from 'expo-linking';
import { Lock } from 'lucide-react-native';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';

import { LogoMark } from '@/components/Logo';
import { Canvas, Card, Entrance, Txt } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';

export function AuthCard({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  useEffect(() => {
    if (Platform.OS === 'web') document.title = `${title} · Daymark`;
  }, [title]);
  return (
    <Canvas main>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: 'center',
            padding: space.lg,
            paddingTop: insets.top + space.lg,
            paddingBottom: insets.bottom + space.lg,
          }}
          keyboardShouldPersistTaps="handled"
        >
          <Entrance style={{ width: '100%', maxWidth: 420, alignSelf: 'center', gap: space.xl }}>
            {/* Apple sign-in sheet: app icon, large name, quiet tagline. */}
            <View style={{ alignItems: 'center', gap: space.sm }}>
              <LogoMark size={76} />
              <Txt variant="hero" style={{ marginTop: space.sm }}>
                Daymark
              </Txt>
              <Txt variant="bodySmall" tone="subtle" style={{ textAlign: 'center' }}>
                Team communication and operational tasks
              </Txt>
            </View>
            <Card style={{ padding: space.xl, gap: space.lg }}>
              <View style={{ gap: 4 }}>
                <Txt variant="title" accessibilityRole="header">
                  {title}
                </Txt>
                {subtitle ? (
                  <Txt variant="bodySmall" tone="subtle">
                    {subtitle}
                  </Txt>
                ) : null}
              </View>
              {children}
            </Card>
            <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6 }}>
              <Lock size={13} color={colors.textSubtle} strokeWidth={2.2} />
              <Txt variant="caption" tone="subtle" style={{ flexShrink: 1, textAlign: 'center' }}>
                Access is by invitation from your administrator.
              </Txt>
            </View>
          </Entrance>
        </ScrollView>
      </KeyboardAvoidingView>
    </Canvas>
  );
}

/** Where Supabase email links should land (must be in Auth → URL configuration). */
export function authRedirect(path: '/account/reset-password' | '/account/accept-invitation'): string {
  return Linking.createURL(path);
}

/**
 * Recovery/invite links carry tokens in the URL fragment. On web supabase-js
 * consumes them (detectSessionInUrl). On native we read the deep link and set
 * the session ourselves. Returns an error message if the link was rejected.
 */
export function useSessionFromLink(): string | null {
  const url = Linking.useLinkingURL();
  const params = useMemo(() => {
    if (Platform.OS === 'web') {
      if (typeof window === 'undefined') return new URLSearchParams();
      return new URLSearchParams(window.location.hash.slice(1) || window.location.search.slice(1));
    }
    return new URLSearchParams(url?.split('#')[1] ?? '');
  }, [url]);
  const [sessionError, setSessionError] = useState<string | null>(null);
  useEffect(() => {
    if (Platform.OS === 'web' || !supabase) return;
    const access_token = params.get('access_token');
    const refresh_token = params.get('refresh_token');
    if (access_token && refresh_token) {
      supabase.auth.setSession({ access_token, refresh_token }).then(({ error }) => setSessionError(error ? error.message : null));
    }
  }, [params]);
  return params.get('error_description') ?? sessionError;
}
