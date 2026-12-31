import { Camera, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { Image, View } from 'react-native';

import { Avatar, Banner, Button, ConfirmDialog, Sheet, Txt } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { useAccount } from '@/providers/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';

import { pickPhoto, useProfilePhoto, type PickedPhoto } from './photo';

/** Upload / preview / change / remove the signed-in user's own photo. */
export function ProfilePhoto() {
  const account = useAccount();
  const { colors } = useTheme();
  const name = account.profile?.display_name || account.email;
  const current = account.profile?.avatar_path ?? null;
  const { save, remove } = useProfilePhoto(account.userId, current);
  const [picked, setPicked] = useState<PickedPhoto | null>(null);
  const [picking, setPicking] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [status, setStatus] = useState<{ tone: 'success' | 'danger'; msg: string } | null>(null);

  const choose = async () => {
    if (picking || save.isPending) return;
    setStatus(null);
    setPicking(true);
    try {
      const res = await pickPhoto();
      if (res && 'error' in res) setStatus({ tone: 'danger', msg: res.error });
      else if (res) setPicked(res.photo);
    } catch (e) {
      setStatus({ tone: 'danger', msg: errorMessage(e) });
    } finally {
      setPicking(false);
    }
  };

  const closePreview = () => {
    if (save.isPending) return;
    picked?.release(); // cancel leaves the saved photo untouched
    setPicked(null);
  };

  return (
    <View style={{ alignItems: 'center', gap: space.md }}>
      <View style={{ borderRadius: 999, borderWidth: 3, borderColor: colors.surface }}>
        <Avatar name={name} path={current} size={96} label={current ? 'Your profile photo' : `Your initials, ${name}`} />
      </View>
      <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap', justifyContent: 'center' }}>
        <Button
          label={current ? 'Change photo' : 'Upload photo'}
          icon={Camera}
          size="sm"
          variant="secondary"
          loading={picking}
          onPress={choose}
          accessibilityHint="Choose a JPEG, PNG or WebP image up to 5 MB"
        />
        {current ? <Button label="Remove" icon={Trash2} size="sm" variant="ghost" onPress={() => setConfirmRemove(true)} /> : null}
      </View>
      <Txt variant="caption" tone="subtle" style={{ textAlign: 'center' }}>
        JPEG, PNG or WebP, up to 5 MB. Shown to people in your workspace.
      </Txt>
      {status ? <Banner tone={status.tone} message={status.msg} /> : null}

      <Sheet
        visible={!!picked}
        onClose={closePreview}
        title="New profile photo"
        footer={
          <>
            <Button label="Cancel" variant="secondary" onPress={closePreview} disabled={save.isPending} />
            <Button
              label={save.isPending ? 'Uploading…' : 'Save photo'}
              loading={save.isPending}
              onPress={async () => {
                if (!picked || save.isPending) return;
                try {
                  await save.mutateAsync(picked);
                  picked.release();
                  setPicked(null);
                  setStatus({ tone: 'success', msg: 'Profile photo updated.' });
                } catch (e) {
                  setStatus({ tone: 'danger', msg: `Upload failed: ${errorMessage(e)} Your previous photo is unchanged.` });
                  picked.release();
                  setPicked(null);
                }
              }}
            />
          </>
        }
      >
        <View style={{ alignItems: 'center', gap: space.md }}>
          {picked ? (
            <Image
              source={{ uri: picked.previewUri }}
              accessibilityLabel="Preview of your new profile photo"
              style={{ width: 180, height: 180, borderRadius: 90, backgroundColor: colors.surfaceMuted }}
              resizeMode="cover"
            />
          ) : null}
          <Txt tone="muted" style={{ textAlign: 'center' }}>
            This is how your photo will appear. It's cropped to a square and shown as a circle.
          </Txt>
        </View>
      </Sheet>

      <ConfirmDialog
        visible={confirmRemove}
        title="Remove your photo?"
        body="Your initials will be shown instead."
        confirmLabel="Remove photo"
        destructive
        onClose={() => setConfirmRemove(false)}
        onConfirm={async () => {
          await remove.mutateAsync();
          setStatus({ tone: 'success', msg: 'Profile photo removed.' });
        }}
      />
    </View>
  );
}
