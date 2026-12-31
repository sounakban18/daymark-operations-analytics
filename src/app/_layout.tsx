import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider as NavThemeProvider, type ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo } from 'react';
import { Platform, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { LogoMark } from '@/components/Logo';
import { Backdrop, nativeOnly } from '@/components/ui/Backdrop';
import { Banner, Screen, ToastProvider, Txt } from '@/components/ui';
import { useReducedMotion } from '@/lib/a11y';
import { configError } from '@/lib/supabase';
import { AuthProvider, useAuth } from '@/providers/AuthProvider';
import { ThemeProvider, useTheme } from '@/theme/ThemeProvider';
import { light, type as typeScale } from '@/theme/tokens';
import { useAppFonts } from '@/theme/useAppFonts';

SplashScreen.preventAutoHideAsync().catch(() => undefined);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Permission errors won't fix themselves; don't hammer the API.
      retry: (count, err) => count < 2 && !/permission|row-level|JWT/i.test(String((err as Error)?.message)),
    },
  },
});

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <ToastProvider>
              <RootNavigator />
            </ToastProvider>
          </AuthProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

function RootNavigator() {
  const { colors, scheme, ready: themeReady } = useTheme();
  const { configured, initializing, session } = useAuth();
  const reduceMotion = useReducedMotion();
  const fontsReady = useAppFonts();
  const loaded = themeReady && fontsReady && !initializing;

  useEffect(() => {
    if (loaded) SplashScreen.hideAsync().catch(() => undefined);
  }, [loaded]);

  const navTheme = useMemo(() => {
    const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        background: nativeOnly(colors.background),
        card: colors.surface,
        text: colors.text,
        border: colors.borderSubtle,
        primary: colors.primary,
      },
    };
  }, [scheme, colors]);

  if (!loaded) return null;
  if (!configured) return <SetupRequired />;

  const signedIn = !!session;
  return (
    <NavThemeProvider value={navTheme}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      {/* Web: one wallpaper for the whole app, painted once (native screens paint their own). */}
      {Platform.OS === 'web' ? <Backdrop /> : null}
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: nativeOnly(colors.background) },
          animation: reduceMotion ? 'none' : 'default',
        }}
      >
        <Stack.Protected guard={signedIn} redirectTo="/sign-in">
          <Stack.Screen name="(app)" />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn} redirectTo="/home">
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
        <Stack.Screen name="account" />
        <Stack.Screen name="index" />
      </Stack>
    </NavThemeProvider>
  );
}

function SetupRequired() {
  return (
    <Screen maxWidth={560}>
      <View style={{ alignItems: 'center', gap: 12, paddingTop: 64 }}>
        <LogoMark size={48} />
        <Txt variant="title" accessibilityRole="header">
          Daymark needs to be configured
        </Txt>
      </View>
      <Banner tone="warning" message={configError ?? ''} />
      <Txt tone="muted">See docs/SETUP.md for the full setup steps.</Txt>
    </Screen>
  );
}

// Last-resort boundary: rendered outside providers, so it uses static tokens.
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  console.error(error);
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24, backgroundColor: light.background }}>
      <Text style={[typeScale.title, { color: light.text }]}>Something went wrong</Text>
      <Text style={[typeScale.body, { color: light.textMuted, textAlign: 'center' }]}>
        The app hit an unexpected error. Your data is safe.
      </Text>
      <Text accessibilityRole="button" onPress={retry} style={[typeScale.heading, { color: light.primary, padding: 12 }]}>
        Try again
      </Text>
    </View>
  );
}
