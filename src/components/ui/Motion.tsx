import { CheckCircle2, Info } from 'lucide-react-native';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '@/theme/ThemeProvider';
import { motion, radius, space } from '@/theme/tokens';

import { Glass } from './Glass';
import { Txt } from './Text';

/** iOS's long, soft landing curve (same as motion.easing). */
export const iosEase = Easing.bezier(0.32, 0.72, 0, 1);
/** Gentle spring for things that "arrive" (toasts, sliding thumbs). */
export const softSpring = { damping: 20, stiffness: 240, mass: 0.9, useNativeDriver: true } as const;

/**
 * One-time fade + 8px rise when a screen's content mounts. Opacity/transform
 * only (GPU-friendly, no layout work); skipped entirely under reduced motion.
 */
export function Entrance({ children, style, delay = 0 }: { children: ReactNode; style?: StyleProp<ViewStyle>; delay?: number }) {
  const { reduceMotion } = useTheme();
  const [v] = useState(() => new Animated.Value(reduceMotion ? 1 : 0));
  useEffect(() => {
    if (reduceMotion) return;
    Animated.timing(v, { toValue: 1, duration: motion.base + 80, delay, easing: iosEase, useNativeDriver: true }).start();
  }, [v, reduceMotion, delay]);
  return (
    <Animated.View style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }]}>
      {children}
    </Animated.View>
  );
}

type Toast = { id: number; message: string; tone: 'success' | 'info' };
const ToastContext = createContext<(message: string, tone?: Toast['tone']) => void>(() => undefined);

/** Short confirmation after a successful change ("Saved", "Invitation sent"). */
export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const seq = useRef(0);
  const show = useCallback((message: string, tone: Toast['tone'] = 'success') => {
    seq.current += 1;
    setToast({ id: seq.current, message, tone });
  }, []);
  const clear = useCallback(() => setToast(null), []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      {toast ? <ToastView key={toast.id} toast={toast} onDone={clear} /> : null}
    </ToastContext.Provider>
  );
}

/** Dynamic-Island-style glass capsule: springs down from the top, then slips away. */
function ToastView({ toast, onDone }: { toast: Toast; onDone: () => void }) {
  const { colors, reduceMotion } = useTheme();
  const insets = useSafeAreaInsets();
  const [v] = useState(() => new Animated.Value(reduceMotion ? 1 : 0));
  useEffect(() => {
    const seqAnim = Animated.sequence([
      reduceMotion
        ? Animated.timing(v, { toValue: 1, duration: 0, useNativeDriver: true })
        : Animated.spring(v, { toValue: 1, ...softSpring }),
      Animated.timing(v, { toValue: 0, duration: reduceMotion ? 0 : motion.base, delay: 2400, easing: iosEase, useNativeDriver: true }),
    ]);
    seqAnim.start(({ finished }) => finished && onDone());
    return () => seqAnim.stop();
  }, [v, reduceMotion, onDone]);
  const Icon = toast.tone === 'success' ? CheckCircle2 : Info;
  return (
    <View pointerEvents="none" style={[styles.wrap, { top: Math.max(insets.top, space.md) }]}>
      <Animated.View
        accessibilityLiveRegion="polite"
        aria-live="polite"
        role="status"
        style={{
          opacity: v,
          transform: [
            { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [-24, 0] }) },
            { scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] }) },
          ],
        }}
      >
        <Glass elevated style={styles.toast}>
          <Icon size={18} color={toast.tone === 'success' ? colors.success : colors.primary} strokeWidth={2.2} />
          <Txt variant="label" style={{ flexShrink: 1 }}>
            {toast.message}
          </Txt>
        </Glass>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', paddingHorizontal: space.lg, zIndex: 1000 },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg + 2,
    paddingVertical: space.md,
    borderRadius: radius.pill,
    maxWidth: 480,
  },
});
