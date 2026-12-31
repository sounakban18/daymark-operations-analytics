import { useFonts } from 'expo-font';

// One variable face for all weights. Keep it out of the iOS and web bundles.
export function useAppFonts() {
  const [loaded, error] = useFonts({ Inter: require('../../assets/fonts/Inter.ttf') });
  return loaded || !!error;
}
