import { Platform } from 'react-native';

// Daymark design tokens, Apple style: iOS system neutrals (grouped background,
// secondary grouped surfaces, label colors) with one tint per color theme.
// Components read semantic roles only; nothing outside this file may hard-code
// a color. Contrast for every palette is asserted in src/theme/__tests__/theme.test.tsx
// (values are the WCAG-AA-safe neighbours of Apple's system colors).
//
// Roles: text / textMuted / textSubtle = label / secondary / tertiary label.
// primary = tint (buttons, links, selection); accent = tint for graphics (charts,
// progress; never small body text); selected = selected fills (outgoing bubbles,
// active chips).

export type Palette = {
  background: string;
  surface: string;
  surfaceSubtle: string;
  surfaceMuted: string;
  surfaceRaised: string;
  text: string;
  textMuted: string;
  textSubtle: string;
  border: string;
  borderSubtle: string;
  primary: string;
  onPrimary: string;
  primaryHover: string;
  primarySurface: string;
  accent: string;
  accentSurface: string;
  secondary: string;
  secondarySurface: string;
  success: string;
  successSurface: string;
  warning: string;
  warningSurface: string;
  danger: string;
  dangerSurface: string;
  info: string;
  infoSurface: string;
  selected: string;
  onSelected: string;
  disabled: string;
  focus: string;
  overlay: string;
  inputBackground: string;
  /** Liquid glass: translucent fill + hairline edge; fallback is opaque. */
  glass: string;
  glassBorder: string;
  /** Bright inner edge that makes glass read as glass. */
  glassHighlight: string;
  glassFallback: string;
  chartGrid: string;
  chartTrack: string;
  shadow: string;
  /** iOS switch "on" track (system green). */
  toggleOn: string;
  /** Contact-style monogram behind white initials. */
  monogram: string;
  /** Translucent card over the wallpaper: reads as frosted glass with no blur cost. */
  card: string;
  /** Apple's systemFill: translucent gray for controls on cards (search, segmented, keypad). */
  fill: string;
  /** Wallpaper: three soft tint blobs over the background color (see components/ui/Backdrop.tsx). */
  ambientA: string;
  ambientB: string;
  ambientC: string;
};

type Tint = Pick<Palette, 'primary' | 'onPrimary' | 'primaryHover' | 'primarySurface' | 'accent' | 'secondary' | 'secondarySurface'> & {
  ambient: [string, string, string];
};

const neutralLight = {
  background: '#F2F2F7',
  surface: '#FFFFFF',
  surfaceSubtle: '#F9F9FB',
  surfaceMuted: '#EEEEF0',
  surfaceRaised: '#E3E3E8',
  text: '#1D1D1F',
  textMuted: '#3A3A3C',
  textSubtle: '#636366',
  border: '#C6C6C8',
  borderSubtle: '#E3E3E8',
  success: '#16732F',
  successSurface: '#E6F4EA',
  warning: '#A04A00',
  warningSurface: '#FFF2E0',
  danger: '#D70015',
  dangerSurface: '#FFEDEE',
  info: '#0058B9',
  infoSurface: '#E8F1FC',
  disabled: '#C7C7CC',
  overlay: 'rgba(0, 0, 0, 0.28)',
  inputBackground: '#EEEEF0',
  glass: 'rgba(255, 255, 255, 0.76)',
  glassBorder: 'rgba(0, 0, 0, 0.07)',
  glassHighlight: 'rgba(255, 255, 255, 0.7)',
  glassFallback: '#FBFBFD',
  chartGrid: '#E5E5EA',
  chartTrack: '#EEEEF0',
  shadow: 'rgba(0, 0, 0, 0.10)',
  toggleOn: '#34C759',
  monogram: '#9A9FAB',
  card: 'rgba(255, 255, 255, 0.78)',
  fill: 'rgba(120, 120, 128, 0.12)',
};

const neutralDark = {
  background: '#000000',
  surface: '#1C1C1E',
  surfaceSubtle: '#161618',
  surfaceMuted: '#2C2C2E',
  surfaceRaised: '#3A3A3C',
  text: '#F5F5F7',
  textMuted: '#C7C7CC',
  textSubtle: '#A1A1A9',
  border: '#48484A',
  borderSubtle: '#2C2C2E',
  success: '#30D158',
  successSurface: '#0F2A17',
  warning: '#FF9F0A',
  warningSurface: '#33240A',
  danger: '#FF6B63',
  dangerSurface: '#3A1513',
  info: '#64B5FF',
  infoSurface: '#0F2840',
  disabled: '#48484A',
  overlay: 'rgba(0, 0, 0, 0.55)',
  inputBackground: '#2C2C2E',
  glass: 'rgba(28, 28, 32, 0.8)',
  glassBorder: 'rgba(255, 255, 255, 0.12)',
  glassHighlight: 'rgba(255, 255, 255, 0.22)',
  glassFallback: '#1C1C1E',
  chartGrid: '#2C2C2E',
  chartTrack: '#2C2C2E',
  shadow: 'rgba(0, 0, 0, 0.55)',
  toggleOn: '#30D158',
  monogram: '#6E6E76',
  card: 'rgba(32, 32, 36, 0.84)',
  fill: 'rgba(120, 120, 128, 0.18)',
};

function palette(neutral: typeof neutralLight, { ambient, ...t }: Tint): Palette {
  return {
    ...neutral,
    ...t,
    ambientA: ambient[0],
    ambientB: ambient[1],
    ambientC: ambient[2],
    accentSurface: t.primarySurface,
    selected: t.primary,
    onSelected: t.onPrimary,
    focus: t.primary,
  };
}

// Daymark: the brand red (default).
export const light = palette(neutralLight, {
  primary: '#C1272D',
  onPrimary: '#FFFFFF',
  primaryHover: '#A61F25',
  primarySurface: '#FDECEC',
  accent: '#E5484D',
  secondary: '#5856D6',
  secondarySurface: '#EEEEFC',
  ambient: ['#FFDCD8', '#E4E2FF', '#FFEBD6'],
});
export const dark = palette(neutralDark, {
  primary: '#FF8A8E',
  onPrimary: '#3D0A0D',
  primaryHover: '#FFA3A6',
  primarySurface: '#3A1517',
  accent: '#FF6B70',
  secondary: '#A5A3FF',
  secondarySurface: '#22214A',
  ambient: ['#4A1020', '#2A1F6B', '#3C220A'],
});

export type ColorThemeId = 'daymark' | 'yy' | 'ocean' | 'forest' | 'dusk';

export type ThemeDefinition = {
  label: string;
  description: string;
  light: Palette;
  dark: Palette;
  /** Status chips: tinted fill, or outlined (Graphite). */
  badge: 'tint' | 'outline';
};

/** Theme registry (ids are stored in profiles.color_theme; keep them stable). */
export const themes: Record<ColorThemeId, ThemeDefinition> = {
  daymark: { label: 'Daymark', description: 'Brand red tint', light, dark, badge: 'tint' },
  yy: {
    label: 'Graphite',
    description: 'Black and white, orange highlights',
    badge: 'outline',
    light: palette(neutralLight, {
      primary: '#1D1D1F',
      onPrimary: '#FFFFFF',
      primaryHover: '#3A3A3C',
      primarySurface: '#EEEEF0',
      accent: '#E35A00',
      secondary: '#B34700',
      secondarySurface: '#FFF0E5',
      ambient: ['#E3E3EA', '#F7E4D2', '#E1E7EE'],
    }),
    dark: palette(neutralDark, {
      primary: '#F5F5F7',
      onPrimary: '#000000',
      primaryHover: '#D1D1D6',
      primarySurface: '#2C2C2E',
      accent: '#FF9F0A',
      secondary: '#FFB766',
      secondarySurface: '#3A2410',
      ambient: ['#2E2E38', '#3C220A', '#1C2A40'],
    }),
  },
  ocean: {
    label: 'Blue',
    description: 'Classic system blue',
    badge: 'tint',
    light: palette(neutralLight, {
      primary: '#0066CC',
      onPrimary: '#FFFFFF',
      primaryHover: '#0058B0',
      primarySurface: '#E8F2FD',
      accent: '#0A84FF',
      secondary: '#5856D6',
      secondarySurface: '#EEEEFC',
      ambient: ['#D7E9FF', '#DCF1FA', '#E4E2FF'],
    }),
    dark: palette(neutralDark, {
      primary: '#4DA3FF',
      onPrimary: '#001833',
      primaryHover: '#70B6FF',
      primarySurface: '#0F2840',
      accent: '#0A84FF',
      secondary: '#A5A3FF',
      secondarySurface: '#22214A',
      ambient: ['#0A2D62', '#053338', '#2A1F6B'],
    }),
  },
  forest: {
    label: 'Green',
    description: 'Calm system green',
    badge: 'tint',
    light: palette(neutralLight, {
      primary: '#16732F',
      onPrimary: '#FFFFFF',
      primaryHover: '#115F26',
      primarySurface: '#E6F4EA',
      accent: '#249A3E',
      secondary: '#5856D6',
      secondarySurface: '#EEEEFC',
      ambient: ['#D9F2DF', '#E5F3D4', '#DDEFEF'],
    }),
    dark: palette(neutralDark, {
      primary: '#4CD964',
      onPrimary: '#062A10',
      primaryHover: '#6FE07F',
      primarySurface: '#123020',
      accent: '#30D158',
      secondary: '#A5A3FF',
      secondarySurface: '#22214A',
      ambient: ['#0A361A', '#1F2E0A', '#073236'],
    }),
  },
  dusk: {
    label: 'Indigo',
    description: 'Deep system indigo',
    badge: 'tint',
    light: palette(neutralLight, {
      primary: '#5856D6',
      onPrimary: '#FFFFFF',
      primaryHover: '#4846B8',
      primarySurface: '#EEEEFC',
      accent: '#7D7AFF',
      secondary: '#AF2E8C',
      secondarySurface: '#FBE9F5',
      ambient: ['#E4E2FF', '#F6DFF0', '#DDE6FF'],
    }),
    dark: palette(neutralDark, {
      primary: '#A5A3FF',
      onPrimary: '#15134A',
      primaryHover: '#BDBBFF',
      primarySurface: '#22214A',
      accent: '#7D7AFF',
      secondary: '#FF8AD0',
      secondarySurface: '#3D1B33',
      ambient: ['#2A1F6B', '#4A1446', '#1A2370'],
    }),
  },
};

export const COLOR_THEME_IDS = Object.keys(themes) as ColorThemeId[];

export function isColorThemeId(v: unknown): v is ColorThemeId {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(themes, v);
}

export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 8, control: 15, surface: 24, sheet: 32, pill: 999 } as const;
export const size = { touch: 44, controlSm: 36, iconSm: 16, icon: 20, iconLg: 24 } as const;
/** iOS-like timing: quick, with a long soft landing. */
export const motion = { fast: 150, base: 260, chart: 480, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' } as const;
export const glassBlur = { nav: 16 } as const;
/** Apple's continuous ("squircle") corners where the platform supports them. */
export const curve = Platform.OS === 'ios' ? ({ borderCurve: 'continuous' } as const) : null;

// iOS uses the system font with automatic optical sizing. Android bundles
// Inter, and web uses the local variable font when SF isn't available.
const stack = (face: 'Text' | 'Display') => `-apple-system, BlinkMacSystemFont, "SF Pro ${face}", "Daymark Inter", system-ui, sans-serif`;
const nativeFont = Platform.OS === 'android' ? 'Inter' : undefined;
export const fonts = {
  text: Platform.OS === 'web' ? stack('Text') : nativeFont,
  display: Platform.OS === 'web' ? stack('Display') : nativeFont,
} as const;

// Apple's tracking is tuned for SF; other system fonts read better slightly tighter.
const ios = Platform.OS === 'ios' || Platform.OS === 'macos';
const track = (apple: number, other: number) => (ios ? apple : other);

/** Apple type scale: Large Title, Title 1, Title 2, Headline, Body, Subheadline, Subheadline-semibold, Caption. */
export const type = {
  hero: { fontFamily: fonts.display, fontSize: 34, lineHeight: 41, fontWeight: '700', letterSpacing: track(0.37, -1.05) },
  display: { fontFamily: fonts.display, fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: track(0.36, -0.8) },
  title: { fontFamily: fonts.display, fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: track(0.35, -0.5) },
  heading: { fontFamily: fonts.text, fontSize: 17, lineHeight: 22, fontWeight: '600', letterSpacing: track(-0.43, -0.35) },
  body: { fontFamily: fonts.text, fontSize: 17, lineHeight: 22, fontWeight: '400', letterSpacing: track(-0.43, -0.3) },
  bodySmall: { fontFamily: fonts.text, fontSize: 15, lineHeight: 20, fontWeight: '400', letterSpacing: track(-0.23, -0.18) },
  label: { fontFamily: fonts.text, fontSize: 15, lineHeight: 20, fontWeight: '600', letterSpacing: track(-0.23, -0.18) },
  caption: { fontFamily: fonts.text, fontSize: 12, lineHeight: 16, fontWeight: '500', letterSpacing: 0 },
} as const;

export type TypeVariant = keyof typeof type;

export type ThemePreference = 'system' | 'light' | 'dark';
export type ColorScheme = 'light' | 'dark';

export function resolveScheme(pref: ThemePreference, system: ColorScheme | null | undefined): ColorScheme {
  if (pref === 'light' || pref === 'dark') return pref;
  return system === 'dark' ? 'dark' : 'light';
}

export function isThemePreference(v: unknown): v is ThemePreference {
  return v === 'system' || v === 'light' || v === 'dark';
}

// Breakpoints: <768 mobile, 768–1279 tablet, ≥1280 desktop.
export const breakpoints = { tablet: 768, desktop: 1280 } as const;
