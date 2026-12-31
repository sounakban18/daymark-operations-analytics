import { useState } from 'react';

import { Banner, Button, Sheet, TextField, Txt } from '@/components/ui';
import { errorMessage } from '@/lib/errors';

/** Request-changes dialog: a comment is required (server enforces it too). */
export function RequestChangesSheet({
  visible,
  onClose,
  comment,
  setComment,
  onSubmit,
}: {
  visible: boolean;
  onClose: () => void;
  comment: string;
  setComment: (v: string) => void;
  onSubmit: () => Promise<void>;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const empty = !comment.trim();
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Send back with changes"
      footer={
        <>
          <Button label="Cancel" variant="secondary" onPress={onClose} disabled={pending} />
          <Button
            label="Send back"
            loading={pending}
            onPress={async () => {
              setTouched(true);
              if (empty || pending) return;
              setPending(true);
              setError(null);
              try {
                await onSubmit();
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
      <Txt tone="muted">The task returns to In progress. Your comment is saved in the approval history.</Txt>
      {error ? <Banner message={error} /> : null}
      <TextField
        label="What needs to change?"
        value={comment}
        onChangeText={setComment}
        multiline
        maxLength={2000}
        error={touched && empty ? 'A comment is required.' : undefined}
        autoFocus
      />
    </Sheet>
  );
}
