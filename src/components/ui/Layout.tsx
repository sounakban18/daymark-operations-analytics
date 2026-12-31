import { useFocusEffect, useRouter, type Href } from 'expo-router';
import { ChevronLeft, ChevronRight, type LucideIcon } from 'lucide-react-native';
import { Children, createContext, Fragment, isValidElement, useCallback, useContext, useState, type ReactNode } from 'react';
import { Animated, Platform, RefreshControl, StyleSheet, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/theme/ThemeProvider';
import { breakpoints, curve, radius, space, type Palette } from '@/theme/tokens';

import { Canvas } from './Backdrop';
import { IconButton } from './Button';
import { Glass } from './Glass';
import { Pressy } from './Pressy';
import { Txt } from './Text';

/** Space reserved at the bottom by floating chrome (the mobile glass tab bar). */
export const BottomInsetContext = createContext(0);

export function useLayout() {
  const { width } = useWindowDimensions();
  return {
    width,
    isMobile: width < breakpoints.tablet,
    isTablet: width >= breakpoints.tablet && width < breakpoints.desktop,
    isDesktop: width >= breakpoints.desktop,
    gutter: width < 360 ? space.md : width < breakpoints.tablet ? space.lg : width < breakpoints.desktop ? space.xl : space.xxl,
  };
}

// iOS navigation: Screen renders the page header twice, as the sticky nav bar
// ("bar") and as the large title that scrolls under it ("title"). Scroll
// position drives the bar's glass and the compact title on the native driver.
type HeaderPart = 'bar' | 'title' | 'inline';
const HeaderPartContext = createContext<HeaderPart>('inline');
const ScrollContext = createContext<Animated.Value | null>(null);
const FrameContext = createContext({ maxWidth: 880, gutter: space.lg as number });

type ScreenProps = {
  children: ReactNode;
  scroll?: boolean;
  maxWidth?: number;
  header?: ReactNode;
  footer?: ReactNode;
  onRefresh?: () => void;
  refreshing?: boolean;
};

/** Page container: grouped background, comfortable max width, gutters per breakpoint. */
export function Screen({ children, scroll = true, maxWidth = 880, header, footer, onRefresh, refreshing = false }: ScreenProps) {
  const { colors } = useTheme();
  const { gutter } = useLayout();
  const insets = useSafeAreaInsets();
  const bottomInset = Math.max(useContext(BottomInsetContext), footer ? 0 : insets.bottom);
  const [scrollY] = useState(() => new Animated.Value(0));
  const inner: StyleProp<ViewStyle> = { width: '100%', maxWidth, alignSelf: 'center', paddingHorizontal: gutter };
  // Only the PageHeader becomes the sticky bar; extras (filters, search) scroll with the large title.
  const bar = findPageHeader(header);
  if (!scroll) {
    return (
      <FrameContext.Provider value={{ maxWidth, gutter }}>
        <Canvas main>
          {header}
          <View style={[inner, { flex: 1, paddingBottom: bottomInset }]}>{children}</View>
          {footer}
        </Canvas>
      </FrameContext.Provider>
    );
  }
  return (
    <FrameContext.Provider value={{ maxWidth, gutter }}>
      <ScrollContext.Provider value={scrollY}>
        <Canvas main>
          <Animated.ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingBottom: space.xxl + bottomInset }}
            onScroll={bar ? Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true }) : undefined}
            scrollEventThrottle={16}
            stickyHeaderIndices={bar ? [0] : undefined}
            keyboardShouldPersistTaps="handled"
            refreshControl={
              onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.textSubtle} /> : undefined
            }
          >
            {bar ? <HeaderPartContext.Provider value="bar">{bar}</HeaderPartContext.Provider> : null}
            <View style={[inner, { gap: space.lg }]}>
              {header ? <HeaderPartContext.Provider value="title">{header}</HeaderPartContext.Provider> : null}
              {children}
            </View>
          </Animated.ScrollView>
          {footer}
        </Canvas>
      </ScrollContext.Provider>
    </FrameContext.Provider>
  );
}

type HeaderProps = {
  title: string;
  subtitle?: string;
  /** Small uppercase line above the large title (e.g. today's date, Health-app style). */
  eyebrow?: string;
  back?: Href | true;
  /** Replaces the default back behavior, for example to ask about unsaved work. */
  onBack?: () => void;
  actions?: ReactNode;
  /** Outside a scrolling Screen (custom lists): keep the large title under the bar. */
  large?: boolean;
};

function findPageHeader(node: ReactNode): ReactNode {
  if (!isValidElement<{ children?: ReactNode }>(node)) return null;
  if (node.type === PageHeader) return node;
  if (node.type !== Fragment) return null;
  for (const child of Children.toArray(node.props.children)) {
    const found = findPageHeader(child);
    if (found) return found;
  }
  return null;
}

/** Large title (top-level pages) or title-1 (detail pages) with an iOS nav bar above it. */
export function PageHeader({ title, subtitle, eyebrow, back, onBack, actions, large }: HeaderProps) {
  const { colors } = useTheme();
  const part = useContext(HeaderPartContext);
  // The browser tab and screen readers name the page (on focus, so going back restores it).
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS === 'web') document.title = `${title} · Daymark`;
    }, [title]),
  );
  if (part === 'bar') return <NavBar title={title} back={back} onBack={onBack} actions={actions} />;
  if (part === 'title' || large) {
    const block = (
      <View style={styles.large}>
        {eyebrow ? (
          <Txt variant="caption" style={[styles.eyebrow, { color: colors.textSubtle }]} numberOfLines={1}>
            {eyebrow.toUpperCase()}
          </Txt>
        ) : null}
        <Txt variant={back ? 'display' : 'hero'} accessibilityRole="header" numberOfLines={3}>
          {title}
        </Txt>
        {subtitle ? (
          <Txt variant="bodySmall" tone="subtle" numberOfLines={2}>
            {subtitle}
          </Txt>
        ) : null}
      </View>
    );
    if (part === 'title') return block;
    // Static large header (no scroll context): plain bar for back/actions, title below.
    return (
      <View>
        <NavBar title={title} back={back} onBack={onBack} actions={actions} hideTitle />
        <View style={{ paddingHorizontal: space.sm, paddingBottom: space.sm }}>{block}</View>
      </View>
    );
  }
  return <NavBar title={title} subtitle={subtitle} back={back} onBack={onBack} actions={actions} inline />;
}

function NavBar({ title, subtitle, back, onBack, actions, inline, hideTitle }: HeaderProps & { inline?: boolean; hideTitle?: boolean }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const scrollY = useContext(ScrollContext);
  const { maxWidth, gutter } = useContext(FrameContext);
  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace(back === true || !back ? '/home' : back);
  };
  // Glass fades in as content scrolls under the bar; the compact title follows
  // once the large title has scrolled away. Inline bars show both at once.
  const glass = hideTitle
    ? 0
    : inline || !scrollY
      ? 1
      : scrollY.interpolate({ inputRange: [4, 32], outputRange: [0, 1], extrapolate: 'clamp' });
  const compact = hideTitle
    ? 0
    : inline || !scrollY
      ? 1
      : scrollY.interpolate({ inputRange: [30, 54], outputRange: [0, 1], extrapolate: 'clamp' });
  return (
    <View style={{ paddingTop: insets.top }}>
      {!hideTitle && (
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: glass }]}>
          <Glass fading={!inline && !!scrollY} edge="bottom" style={StyleSheet.absoluteFill} />
        </Animated.View>
      )}
      <View style={[styles.bar, { maxWidth, paddingHorizontal: gutter }]}>
        <View style={[styles.barSide, !back && !!actions && { minWidth: 0 }]}>
          {back ? <IconButton icon={ChevronLeft} label="Back" onPress={onBack ?? goBack} variant="surface" /> : null}
        </View>
        <Animated.View pointerEvents="none" style={[styles.barTitle, { opacity: compact, paddingHorizontal: space.xs }]}>
          <Txt
            variant="heading"
            numberOfLines={1}
            accessibilityRole={inline ? 'header' : undefined}
            importantForAccessibility={inline ? 'auto' : 'no-hide-descendants'}
            accessibilityElementsHidden={!inline}
          >
            {title}
          </Txt>
          {inline && subtitle ? (
            <Txt variant="caption" tone="subtle" numberOfLines={1}>
              {subtitle}
            </Txt>
          ) : null}
        </Animated.View>
        <View style={[styles.barSide, styles.barActions]}>{actions}</View>
      </View>
    </View>
  );
}

/** Sections sit under the page title: h2 on web. Native has no heading levels. */
export const SUBHEADING = { 'aria-level': 2 } as object;

// Rows inside a Card know their position (for separators) and the card style.
const CardContext = createContext<{ list: boolean } | null>(null);
const RowIndexContext = createContext(0);

/** Inset grouped surface. `list` makes rows run edge to edge with inset separators (Settings style). */
/**
 * Frosted-glass card style without blur: a translucent fill over the soft
 * wallpaper, hairline edge, bright top highlight and a soft shadow (Android
 * skips the shadow; it's the platform where shadows cost the most).
 */
export function glassCard(colors: Palette): ViewStyle {
  return {
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.glassBorder,
    borderTopColor: colors.glassHighlight,
    ...(Platform.OS === 'android' ? null : { boxShadow: `0 2px 9px ${colors.shadow}` }),
  };
}

export function Card({ children, style, list }: { children: ReactNode; style?: StyleProp<ViewStyle>; list?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.card, list && styles.cardList, glassCard(colors), style]}>
      <CardContext.Provider value={{ list: !!list }}>
        {Children.toArray(children).map((child, i) => (
          <RowIndexContext.Provider key={i} value={i}>
            {child}
          </RowIndexContext.Provider>
        ))}
      </CardContext.Provider>
    </View>
  );
}

export function SectionTitle({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <View style={styles.section}>
      <Txt variant="title" accessibilityRole="header" {...SUBHEADING} style={styles.sectionText}>
        {title}
      </Txt>
      {action}
    </View>
  );
}

type RowProps = {
  title: string;
  subtitle?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  meta?: ReactNode;
  onPress?: () => void;
  icon?: LucideIcon;
  accessibilityLabel?: string;
  selected?: boolean;
  chevron?: boolean;
  titleStrike?: boolean;
  emphasize?: boolean;
  /** Removes or ends something: red tile and title, so it never looks like the actions around it. */
  destructive?: boolean;
};

/** iOS list row: Settings-style icon tile, title + subtitle, trailing detail, chevron, inset separator. */
export function ListRow({
  title,
  subtitle,
  leading,
  trailing,
  meta,
  onPress,
  icon: Icon,
  accessibilityLabel,
  selected,
  chevron,
  titleStrike,
  emphasize,
  destructive,
}: RowProps) {
  const { colors } = useTheme();
  const card = useContext(CardContext);
  const index = useContext(RowIndexContext);
  const frame = card ? [styles.rowInCard, !card.list && styles.rowBleed] : [styles.rowBare, { borderBottomColor: colors.borderSubtle }];
  const separator =
    card && index > 0 ? (
      <View
        pointerEvents="none"
        style={[styles.separator, { left: space.lg + (Icon ? 34 + space.md : 0), backgroundColor: colors.borderSubtle }]}
      />
    ) : null;
  const body = (
    <>
      {separator}
      {Icon ? (
        <View style={[styles.tile, { backgroundColor: destructive ? colors.dangerSurface : colors.primarySurface }]}>
          <Icon size={19} color={destructive ? colors.danger : colors.primary} strokeWidth={2} />
        </View>
      ) : null}
      {leading}
      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
        <Txt
          variant={emphasize ? 'heading' : 'body'}
          numberOfLines={2}
          strike={titleStrike}
          tone={destructive ? 'danger' : titleStrike ? 'subtle' : 'default'}
        >
          {title}
        </Txt>
        {subtitle ? (
          <Txt variant="bodySmall" tone="subtle" numberOfLines={2}>
            {subtitle}
          </Txt>
        ) : null}
        {meta}
      </View>
      {trailing}
      {chevron ? <ChevronRight size={16} color={colors.textSubtle} strokeWidth={2.3} /> : null}
    </>
  );
  if (!onPress) return <View style={[styles.row, frame]}>{body}</View>;
  return (
    <Pressy
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ selected }}
      style={({ hovered, pressed }) => [
        styles.row,
        frame,
        (hovered || selected) && { backgroundColor: colors.surfaceMuted },
        pressed && { backgroundColor: colors.surfaceRaised },
      ]}
      focusRadius={radius.control}
    >
      {body}
    </Pressy>
  );
}

const styles = StyleSheet.create({
  bar: { width: '100%', alignSelf: 'center', minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  barSide: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minWidth: 44, zIndex: 1 },
  barActions: { justifyContent: 'flex-end', flexShrink: 1, flexWrap: 'wrap' },
  barTitle: { flex: 1, minWidth: 0, alignItems: 'center' },
  large: { gap: 2, paddingBottom: space.xs },
  eyebrow: { fontSize: 13, lineHeight: 18, fontWeight: '600', letterSpacing: 0.4 },
  card: { borderRadius: radius.surface, padding: space.lg, gap: space.md, overflow: 'hidden', ...curve },
  cardList: { paddingHorizontal: 0, paddingVertical: 0, gap: 0 },
  section: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: space.sm,
    marginBottom: space.sm,
    minHeight: 32,
  },
  sectionText: { flexShrink: 1, fontSize: 20, lineHeight: 25 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 52, paddingVertical: space.sm + 2 },
  rowInCard: { paddingHorizontal: space.lg },
  rowBleed: { marginHorizontal: -space.lg },
  rowBare: { paddingHorizontal: space.sm, borderBottomWidth: StyleSheet.hairlineWidth },
  separator: { position: 'absolute', top: 0, right: 0, height: StyleSheet.hairlineWidth },
  tile: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', ...curve },
});
