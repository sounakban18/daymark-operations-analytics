import { X } from 'lucide-react-native';
import { useEffect, useState, type ReactNode } from 'react';
import {
  useWindowDimensions,
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { errorMessage } from '@/lib/errors';
import { useTheme } from '@/theme/ThemeProvider';
import { curve, radius, space } from '@/theme/tokens';

import { Button, IconButton } from './Button';
import { Banner } from './Feedback';
import { SUBHEADING, useLayout } from './Layout';
import { softSpring } from './Motion';
import { Txt } from './Text';

type SheetProps = { visible: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode };

/** iOS 26 sheet on phones (floating, springs up), centered dialog on wider screens. Never nested. */
export function Sheet({ visible, onClose, title, children, footer }: SheetProps) {
  const { colors, reduceMotion } = useTheme();
  const { isMobile, width } = useLayout();
  const insets = useSafeAreaInsets();
  const [rise] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (!visible) return;
    rise.setValue(reduceMotion ? 0 : 1);
    if (!reduceMotion) Animated.spring(rise, { toValue: 0, ...softSpring }).start();
  }, [visible, rise, reduceMotion]);
  const gap = space.sm;
  const { height, fontScale } = useWindowDimensions();
  const scrollFooter = height < 480 || fontScale > 1.4;
  const actions = footer ? <View style={[styles.footer, isMobile && styles.footerStacked]}>{footer}</View> : null;
  return (
    <Modal visible={visible} transparent animationType={reduceMotion ? 'none' : 'fade'} onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[
          styles.backdrop,
          isMobile
            ? { justifyContent: 'flex-end', padding: gap, paddingBottom: Math.max(insets.bottom, gap) }
            : { justifyContent: 'center', padding: space.lg },
          { paddingTop: Math.max(insets.top, gap), paddingHorizontal: Math.max(insets.left, insets.right, isMobile ? gap : space.lg) },
        ]}
      >
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay }]}
          onPress={onClose}
          accessibilityLabel="Close dialog"
          accessibilityRole="button"
        />
        <Animated.View
          accessibilityViewIsModal
          aria-modal
          role="dialog"
          aria-label={title}
          style={[
            styles.panel,
            {
              backgroundColor: colors.glassFallback,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: colors.glassBorder,
              borderTopColor: colors.glassHighlight,
              paddingHorizontal: width < 380 ? space.lg : space.xl,
              boxShadow: Platform.OS === 'android' ? undefined : `0 8px 24px ${colors.shadow}`,
            },
            isMobile ? { maxHeight: '92%' } : { width: '100%', maxWidth: 540, alignSelf: 'center', maxHeight: '85%', borderRadius: 28 },
            { transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [0, isMobile ? 420 : 24] }) }] },
          ]}
        >
          {isMobile ? <View style={[styles.grabber, { backgroundColor: colors.border }]} /> : null}
          <View style={styles.head}>
            <View style={styles.headSide} />
            <Txt variant="heading" accessibilityRole="header" {...SUBHEADING} numberOfLines={2} style={styles.headTitle}>
              {title}
            </Txt>
            <View style={[styles.headSide, { alignItems: 'flex-end' }]}>
              <IconButton icon={X} label="Close" onPress={onClose} variant="surface" />
            </View>
          </View>
          <ScrollView contentContainerStyle={{ gap: space.lg, paddingBottom: space.sm }} keyboardShouldPersistTaps="handled">
            {children}
            {scrollFooter && actions}
          </ScrollView>
          {!scrollFooter && actions}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

type ConfirmProps = {
  visible: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => Promise<unknown>;
  onClose: () => void;
};

/** Confirmation for destructive/irreversible actions, with pending + error state. */
export function ConfirmDialog({ visible, title, body, confirmLabel, destructive, onConfirm, onClose }: ConfirmProps) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    if (pending) return;
    setError(null);
    onClose();
  };
  return (
    <Sheet
      visible={visible}
      onClose={close}
      title={title}
      footer={
        <>
          <Button label="Cancel" variant="secondary" onPress={close} disabled={pending} />
          <Button
            label={confirmLabel}
            variant={destructive ? 'destructive' : 'primary'}
            loading={pending}
            onPress={async () => {
              setPending(true);
              setError(null);
              try {
                await onConfirm();
                onClose();
              } catch (e) {
                setError(errorMessage(e));
              } finally {
                setPending(false);
              }
            }}
          />
        </>
      }
    >
      <Txt tone="muted" style={{ textAlign: 'center' }}>
        {body}
      </Txt>
      {error ? <Banner message={error} /> : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1 },
  panel: {
    borderRadius: radius.sheet,
    paddingHorizontal: space.xl,
    paddingTop: space.md,
    paddingBottom: space.xl,
    gap: space.md,
    ...curve,
  },
  grabber: { width: 36, height: 5, borderRadius: 3, alignSelf: 'center', opacity: 0.8 },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44 },
  headSide: { width: 44 },
  headTitle: { flex: 1, textAlign: 'center' },
  footer: { flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm, flexWrap: 'wrap' },
  footerStacked: { flexDirection: 'column-reverse', alignItems: 'stretch', flexWrap: 'nowrap' },
});
