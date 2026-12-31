import { AuthCard } from '@/features/auth/AuthCard';
import { SignInForm } from '@/features/auth/SignInForm';
import { supabase } from '@/lib/supabase';

export default function SignIn() {
  return (
    <AuthCard title="Sign in" subtitle="Use the email your administrator invited.">
      <SignInForm
        onSubmit={async (email, password) => {
          const { error } = await supabase!.auth.signInWithPassword({ email, password });
          if (error) throw error;
          // Navigation happens automatically: the auth guard flips to the app.
        }}
      />
    </AuthCard>
  );
}
