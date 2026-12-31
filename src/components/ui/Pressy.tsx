import { forwardRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Platform, Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';

export type PressState = { pressed: boolean; hovered: boolean; focused: boolean };

// Show focus rings for keyboard users only (like :focus-visible). We track the
// last input modality on web; native relies on platform focus handling.
let keyboardMode = false;
if (Platform.OS === 'web' && typeof document !== 'undefined') {
  document.addEventListener(
    'keydown',
    (e) => {
      // Browser autofill fires keydown events without a `key`; ignore anything that isn't a real key press.
      const key: unknown = (e as Partial<KeyboardEvent>).key;
      if (typeof key !== 'string') return;
      if (key === 'Tab' || key.startsWith('Arrow') || key === 'Enter' || key === ' ') keyboardMode = true;
    },
    true,
  );
  document.addEventListener('pointerdown', () => (keyboardMode = false), true);
}

type Props = Omit<PressableProps, 'style' | 'children'> & {
  style?: StyleProp<ViewStyle> | ((s: PressState) => StyleProp<ViewStyle>);
  children?: ReactNode | ((s: PressState) => ReactNode);
  focusRadius?: number;
};

/** Pressable with hover + keyboard-focus state and a visible focus ring. */
export const Pressy = forwardRef<ComponentRef<typeof Pressable>, Props>(function Pressy(
  { style, children, focusRadius = 10, ...rest },
  ref,
) {
  const { colors, reduceMotion } = useTheme();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  // react-native-web no longer turns accessibilityState into aria-* attributes,
  // so mirror it here: every tab, switch, checkbox, radio and button announces
  // its state on the web too (native accepts the same aria-* props).
  const s = rest.accessibilityState;
  const aria = s
    ? {
        'aria-checked': s.checked,
        'aria-selected': s.selected,
        'aria-disabled': s.disabled,
        'aria-busy': s.busy,
        'aria-expanded': s.expanded,
      }
    : null;
  return (
    <Pressable
      ref={ref}
      {...aria}
      {...rest}
      onHoverIn={(e) => {
        setHovered(true);
        rest.onHoverIn?.(e);
      }}
      onHoverOut={(e) => {
        setHovered(false);
        rest.onHoverOut?.(e);
      }}
      onFocus={(e) => {
        setFocused(keyboardMode || Platform.OS !== 'web');
        rest.onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        rest.onBlur?.(e);
      }}
      style={({ pressed }) => {
        const s = { pressed, hovered: hovered && !rest.disabled, focused };
        return [
          typeof style === 'function' ? style(s) : style,
          // Apple-style press: a slight shrink (eased by CSS on web; skipped with reduced motion).
          pressed && !rest.disabled && !reduceMotion ? { transform: [{ scale: 0.97 }] } : null,
          focused && Platform.OS === 'web'
            ? { outlineColor: colors.focus, outlineStyle: 'solid', outlineWidth: 2, outlineOffset: 2, borderRadius: focusRadius }
            : null,
        ];
      }}
    >
      {({ pressed }) => (typeof children === 'function' ? children({ pressed, hovered: hovered && !rest.disabled, focused }) : children)}
    </Pressable>
  );
});
