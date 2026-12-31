import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Platform, useColorScheme } from 'react-native';

import {
  isColorThemeId,
  isThemePreference,
  resolveScheme,
  themes,
  type ColorScheme,
  type ColorThemeId,
  type Palette,
  type ThemeDefinition,
  type ThemePreference,
} from './tokens';

export const THEME_STORAGE_KEY = 'daymark.theme';
export const COLOR_THEME_STORAGE_KEY = 'daymark.colorTheme';

type ThemeContextValue = {
  /** Appearance choice: system | light | dark (stored as chosen, never resolved). */
  preference: ThemePreference;
  scheme: ColorScheme;
  colorTheme: ColorThemeId;
  theme: ThemeDefinition;
  colors: Palette;
  /** Local choices (persisted on device). Callers sync to the profile separately. */
  setPreference: (p: ThemePreference, opts?: { announce?: boolean }) => void;
  setColorTheme: (t: ColorThemeId, opts?: { announce?: boolean }) => void;
  /** OS/browser accessibility settings. */
  reduceMotion: boolean;
  reduceTransparency: boolean;
  ready: boolean;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

// On web, localStorage is synchronous: reading it during the first render avoids
// a flash of the wrong theme. public/index.html applies the same rules before JS loads.
function readSync<T>(key: string, guard: (v: unknown) => v is T): T | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  try {
    const v = window.localStorage.getItem(key);
    return guard(v) ? v : null;
  } catch {
    return null;
  }
}

function useMediaFlag(query: string, native: () => Promise<boolean>, event?: 'reduceMotionChanged' | 'reduceTransparencyChanged') {
  // Web reads the media query synchronously on first render; native resolves async.
  const [on, setOn] = useState(() =>
    Platform.OS === 'web' && typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query).matches : false,
  );
  useEffect(() => {
    if (Platform.OS === 'web') {
      if (typeof window === 'undefined' || !window.matchMedia) return;
      const mq = window.matchMedia(query);
      const handler = (e: MediaQueryListEvent) => setOn(e.matches);
      mq.addEventListener('change', handler);
      return () => mq.removeEventListener('change', handler);
    }
    native()
      .then(setOn)
      .catch(() => undefined);
    if (!event) return;
    const sub = AccessibilityInfo.addEventListener(event, setOn);
    return () => sub.remove();
  }, [query, native, event]);
  return on;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const initialPref = readSync(THEME_STORAGE_KEY, isThemePreference);
  const initialTheme = readSync(COLOR_THEME_STORAGE_KEY, isColorThemeId);
  const [preference, setPref] = useState<ThemePreference>(initialPref ?? 'system');
  const [colorTheme, setTheme] = useState<ColorThemeId>(initialTheme ?? 'daymark');
  const [ready, setReady] = useState(Platform.OS === 'web');
  const reduceMotion = useMediaFlag('(prefers-reduced-motion: reduce)', AccessibilityInfo.isReduceMotionEnabled, 'reduceMotionChanged');
  const reduceTransparency = useMediaFlag(
    '(prefers-reduced-transparency: reduce)',
    AccessibilityInfo.isReduceTransparencyEnabled,
    'reduceTransparencyChanged',
  );

  useEffect(() => {
    if (ready) return;
    AsyncStorage.multiGet([THEME_STORAGE_KEY, COLOR_THEME_STORAGE_KEY])
      .then(([[, p], [, t]]) => {
        if (isThemePreference(p)) setPref(p);
        if (isColorThemeId(t)) setTheme(t);
      })
      .catch((e: unknown) => console.warn('Could not read theme preferences', e))
      .finally(() => setReady(true));
  }, [ready]);

  const scheme = resolveScheme(preference, system);
  const theme = themes[colorTheme];
  const colors = useMemo(() => {
    const base = theme[scheme];
    return reduceTransparency ? { ...base, card: base.surface, glass: base.glassFallback, fill: base.surfaceMuted } : base;
  }, [theme, scheme, reduceTransparency]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const root = document.documentElement;
    if (preference === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', preference);
    root.setAttribute('data-color-theme', colorTheme);
    root.style.colorScheme = scheme;
    root.style.backgroundColor = colors.background;
    document.body.style.backgroundColor = colors.background;
  }, [scheme, preference, colorTheme, colors.background]);

  const setPreference = useCallback((p: ThemePreference, opts?: { announce?: boolean }) => {
    setPref(p);
    AsyncStorage.setItem(THEME_STORAGE_KEY, p).catch((e: unknown) => console.warn('Could not save theme preference', e));
    if (opts?.announce) AccessibilityInfo.announceForAccessibility(`Appearance set to ${p}`);
  }, []);

  const setColorTheme = useCallback((t: ColorThemeId, opts?: { announce?: boolean }) => {
    setTheme(t);
    AsyncStorage.setItem(COLOR_THEME_STORAGE_KEY, t).catch((e: unknown) => console.warn('Could not save color theme', e));
    if (opts?.announce) AccessibilityInfo.announceForAccessibility(`${themes[t].label} theme selected`);
  }, []);

  const value = useMemo(
    () => ({ preference, scheme, colorTheme, theme, colors, setPreference, setColorTheme, reduceMotion, reduceTransparency, ready }),
    [preference, scheme, colorTheme, theme, colors, setPreference, setColorTheme, reduceMotion, reduceTransparency, ready],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
