import { Stack } from 'expo-router';

// Reached from emailed links. Not behind the auth guard: these screens decide
// based on whether the link produced a valid session.
export default function AccountLinkLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
