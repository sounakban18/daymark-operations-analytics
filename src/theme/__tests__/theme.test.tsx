import AsyncStorage from '@react-native-async-storage/async-storage';
import { readFileSync } from 'fs';
import { join } from 'path';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';

import { COLOR_THEME_STORAGE_KEY, THEME_STORAGE_KEY, ThemeProvider, useTheme } from '../ThemeProvider';
import { COLOR_THEME_IDS, isColorThemeId, resolveScheme, themes, type Palette } from '../tokens';

// WCAG relative luminance / contrast.
function lum(hex: string) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string) {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

const PALETTES: [string, Palette][] = COLOR_THEME_IDS.flatMap((id) => [
  [`${id} light`, themes[id].light] as [string, Palette],
  [`${id} dark`, themes[id].dark] as [string, Palette],
]);

describe.each(PALETTES)('%s palette contrast (WCAG AA)', (_name, c: Palette) => {
  const text: [keyof Palette, keyof Palette][] = [
    ['text', 'background'],
    ['text', 'surface'],
    ['textMuted', 'surface'],
    ['textSubtle', 'surface'],
    ['textSubtle', 'background'],
    ['textSubtle', 'surfaceMuted'],
    ['onPrimary', 'primary'],
    ['primary', 'surface'],
    ['primary', 'primarySurface'],
    ['danger', 'dangerSurface'],
    ['success', 'successSurface'],
    ['warning', 'warningSurface'],
    ['secondary', 'secondarySurface'],
    ['info', 'infoSurface'],
    ['onSelected', 'selected'],
    ['textMuted', 'surfaceMuted'],
    ['text', 'surfaceRaised'],
    ['danger', 'surface'],
    ['warning', 'surfaceSubtle'],
    ['text', 'inputBackground'],
    ['textSubtle', 'inputBackground'],
    ['success', 'surface'],
    ['info', 'surface'],
  ];
  it.each(text)('%s on %s ≥ 4.5:1', (fg, bg) => {
    expect(contrast(c[fg], c[bg])).toBeGreaterThanOrEqual(4.5);
  });
  // Accent is for graphics and display-size text only: WCAG 3:1 (non-text / large text).
  it.each([
    ['accent', 'surface'],
    ['accent', 'background'],
  ] as [keyof Palette, keyof Palette][])('%s on %s ≥ 3:1', (fg, bg) => {
    expect(contrast(c[fg], c[bg])).toBeGreaterThanOrEqual(3);
  });
});

// Translucent layers: blend rgba() over an opaque color, as the screen does.
function over(top: string, base: string): string {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/.exec(top);
  if (!m) return top; // already opaque hex
  const a = m[4] === undefined ? 1 : Number(m[4]);
  const b = [1, 3, 5].map((i) => parseInt(base.slice(i, i + 2), 16));
  const mix = [m[1], m[2], m[3]].map((v, i) => Math.round(Number(v) * a + b[i] * (1 - a)));
  return `#${mix.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

// Text sits on the wallpaper (worst case: the center of a tint blob) and on
// translucent cards and fills over it, so check the blended colors too.
describe.each(PALETTES)('%s wallpaper + glass contrast (WCAG AA)', (_name, c: Palette) => {
  const grounds = [c.background, c.ambientA, c.ambientB, c.ambientC];
  it.each(grounds.map((g) => [g]))('large-title and subtle text on wallpaper %s', (g) => {
    expect(contrast(c.text, g)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(c.textSubtle, g)).toBeGreaterThanOrEqual(4.5);
  });
  it.each(grounds.map((g) => [g]))('text, links and status colors on a glass card over %s', (g) => {
    const card = over(c.card, g);
    for (const fg of [c.text, c.textMuted, c.textSubtle, c.primary, c.danger, c.success]) {
      expect(contrast(fg, card)).toBeGreaterThanOrEqual(4.5);
    }
    // Controls drawn with the translucent system fill (search, segmented, keypad).
    const control = over(c.fill, card);
    expect(contrast(c.text, control)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(c.textSubtle, control)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('theme registry', () => {
  it('every theme has both variants with the identical token contract', () => {
    const keys = Object.keys(themes.daymark.light).sort();
    for (const id of COLOR_THEME_IDS) {
      expect(Object.keys(themes[id].light).sort()).toEqual(keys);
      expect(Object.keys(themes[id].dark).sort()).toEqual(keys);
    }
  });
  it('validates ids', () => {
    expect(isColorThemeId('yy')).toBe(true);
    expect(isColorThemeId('daymark')).toBe(true);
    expect(isColorThemeId('neon')).toBe(false);
    expect(isColorThemeId('toString')).toBe(false);
  });
});

describe('theme preference', () => {
  it('resolves system/light/dark', () => {
    expect(resolveScheme('system', 'dark')).toBe('dark');
    expect(resolveScheme('system', null)).toBe('light');
    expect(resolveScheme('light', 'dark')).toBe('light');
    expect(resolveScheme('dark', 'light')).toBe('dark');
  });

  function Probe() {
    const t = useTheme();
    return (
      <>
        <Text testID="pref">{t.preference}</Text>
        <Text testID="scheme">{t.scheme}</Text>
        <Text testID="set-dark" onPress={() => t.setPreference('dark')}>
          dark
        </Text>
        <Text testID="theme">{t.colorTheme}</Text>
        <Text testID="bg">{t.colors.background}</Text>
        <Text testID="set-yy" onPress={() => t.setColorTheme('yy')}>
          yy
        </Text>
        <Text testID="set-system" onPress={() => t.setPreference('system')}>
          system
        </Text>
      </>
    );
  }

  beforeEach(() => AsyncStorage.clear());

  it('defaults to System and persists the choice, not the resolved scheme', async () => {
    await render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('pref')).toHaveTextContent('system'));
    await act(async () => screen.getByTestId('set-dark').props.onPress());
    expect(screen.getByTestId('scheme')).toHaveTextContent('dark');
    await waitFor(async () => expect(await AsyncStorage.getItem(THEME_STORAGE_KEY)).toBe('dark'));
    await act(async () => screen.getByTestId('set-system').props.onPress());
    await waitFor(async () => expect(await AsyncStorage.getItem(THEME_STORAGE_KEY)).toBe('system'));
  });

  it('restores a saved preference on launch', async () => {
    await AsyncStorage.setItem(THEME_STORAGE_KEY, 'dark');
    await render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('scheme')).toHaveTextContent('dark'));
  });

  it('switches color theme independently of appearance and persists it', async () => {
    await render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('theme')).toHaveTextContent('daymark'));
    await act(async () => screen.getByTestId('set-dark').props.onPress());
    await act(async () => screen.getByTestId('set-yy').props.onPress());
    expect(screen.getByTestId('theme')).toHaveTextContent('yy');
    expect(screen.getByTestId('bg')).toHaveTextContent(themes.yy.dark.background);
    await waitFor(async () => expect(await AsyncStorage.getItem(COLOR_THEME_STORAGE_KEY)).toBe('yy'));
    expect(await AsyncStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
  });
});

describe('no-flash script (public/theme-init.js)', () => {
  it('knows every color theme and its light/dark backgrounds', () => {
    const script = readFileSync(join(__dirname, '../../../public/theme-init.js'), 'utf8');
    for (const id of COLOR_THEME_IDS) {
      expect(script).toContain(`${id}: ['${themes[id].light.background}', '${themes[id].dark.background}']`);
    }
  });

  it('loads before the app, from a file, so the security policy can forbid inline scripts', () => {
    const html = readFileSync(join(__dirname, '../../../public/index.html'), 'utf8');
    expect(html).toContain('<script src="/theme-init.js"></script>');
    expect(html).not.toMatch(/<script>/);
  });
});
