import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as DocumentPicker from 'expo-document-picker';
import { Download, MonitorSmartphone, Undo2, Upload } from 'lucide-react-native';
import { useState } from 'react';
import { Platform, View } from 'react-native';

import { NoAccess } from '@/components/Guard';
import {
  Banner,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  PageHeader,
  Screen,
  SectionTitle,
  TextField,
  Txt,
  useToast,
} from '@/components/ui';
import { isOrgAdmin } from '@/features/admin/members';
import {
  applyRestore,
  cancelRestore,
  downloadBackup,
  lastRestore,
  prepareRestore,
  undoRestore,
  type BackupResult,
  type PreparedRestore,
} from '@/features/backup/api';
import { formatDue } from '@/lib/dates';
import { errorMessage } from '@/lib/errors';
import { useAccount } from '@/providers/AuthProvider';
import { space } from '@/theme/tokens';

const n = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

function DownloadCard() {
  const toast = useToast();
  const [progress, setProgress] = useState<string | null>(null);
  const [result, setResult] = useState<BackupResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <View>
      <SectionTitle title="Download a backup" />
      <Card>
        <Txt variant="bodySmall" tone="muted">
          Saves every chat and its files as a ZIP on this computer, including chats you aren&apos;t in. It appears in the audit log, so keep
          the file safe. To save one chat as text, use Export in that chat&apos;s details.
        </Txt>
        {error ? <Banner message={error} /> : null}
        {result ? (
          result.complete ? (
            <Banner tone="success" message={`Saved ${result.fileName}: ${n(result.chats, 'chat')} and ${n(result.messages, 'message')}.`} />
          ) : (
            <Banner
              tone="warning"
              message={`Saved ${result.fileName}, but it's incomplete: ${n(result.missing, 'file')} couldn't be saved. Messages are all there. Try again for a complete backup.`}
            />
          )
        ) : null}
        <Button
          label={progress ?? 'Download backup'}
          icon={Download}
          loading={!!progress}
          onPress={async () => {
            setError(null);
            setResult(null);
            setProgress('Starting…');
            try {
              const r = await downloadBackup(setProgress);
              setResult(r);
              if (r.complete) toast('Backup saved');
            } catch (e) {
              setError(errorMessage(e));
            } finally {
              setProgress(null);
            }
          }}
        />
      </Card>
    </View>
  );
}

function RestoreCard() {
  const toast = useToast();
  const qc = useQueryClient();
  const last = useQuery({ queryKey: ['chat-backup', 'last-restore'], queryFn: lastRestore });
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [prepared, setPrepared] = useState<PreparedRestore | null>(null);
  const [typed, setTyped] = useState('');
  const [confirmUndo, setConfirmUndo] = useState(false);
  const p = prepared?.preview;

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['chat-backup'] });
    void qc.invalidateQueries({ queryKey: ['messages'] });
    void qc.invalidateQueries({ queryKey: ['groups'] });
  };

  const choose = async () => {
    setError(null);
    const picked = await DocumentPicker.getDocumentAsync({ type: ['application/zip', 'application/x-zip-compressed'], multiple: false });
    const file = picked.canceled ? null : picked.assets[0]?.file;
    if (!file) return;
    setProgress('Checking the file…');
    try {
      setPrepared(await prepareRestore(file, setProgress));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setProgress(null);
    }
  };

  const cancel = async () => {
    if (prepared) await cancelRestore(prepared.restoreId).catch(() => undefined);
    setPrepared(null);
    setTyped('');
  };

  return (
    <View>
      <SectionTitle title="Restore from a backup" />
      <Card>
        <Txt variant="bodySmall" tone="muted">
          Adds back only what&apos;s missing, in its original place. Nothing else changes, nobody is notified, and you&apos;ll see what will
          happen first. Passwords, PINs, roles and permissions are never part of a backup.
        </Txt>
        {error ? <Banner message={error} /> : null}
        {!prepared ? (
          <Button
            label={progress ?? 'Choose backup file'}
            icon={Upload}
            variant="secondary"
            loading={!!progress}
            onPress={() => void choose()}
          />
        ) : null}
        {p ? (
          <View style={{ gap: space.md }}>
            <Txt variant="heading">Backup from {formatDue(p.exported_at)}</Txt>
            {!p.complete ? <Banner tone="warning" message="This backup is incomplete: some files weren't saved when it was made." /> : null}
            <Txt>
              {p.to_add
                ? `${n(p.to_add, 'missing message')} will be added. ${n(p.already_here, 'message')} already here will stay as they are.`
                : `Nothing is missing: all ${n(p.total, 'message')} from this backup are already here.`}
            </Txt>
            {p.chats
              .filter((c) => c.is_new || c.to_add)
              .map((c) => (
                <Txt key={c.id} variant="bodySmall" tone="muted">
                  • {c.name}: {c.is_new ? 'chat will be recreated, ' : ''}
                  {n(c.to_add, 'message')}
                </Txt>
              ))}
            {p.deleted_on_purpose ? (
              <Banner
                tone="warning"
                message={`${p.deleted_on_purpose} of these ${p.deleted_on_purpose === 1 ? 'was' : 'were'} deleted on purpose by an administrator and will come back.`}
              />
            ) : null}
            {p.skipped_removed_people ? (
              <Banner
                tone="info"
                message={`${n(p.skipped_removed_people, 'message')} will be skipped because the people who wrote them are no longer in Daymark${p.removed_people.length ? `: ${p.removed_people.join(', ')}` : ''}.`}
              />
            ) : null}
            {p.messages_without_file ? (
              <Banner
                tone="info"
                message={`${n(p.messages_without_file, 'message')} will come back without a file the backup doesn't have.`}
              />
            ) : null}
            {p.to_add ? (
              <TextField
                label="Type RESTORE to confirm"
                value={typed}
                onChangeText={setTyped}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={7}
              />
            ) : null}
            <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
              <Button label={p.to_add ? 'Cancel' : 'Done'} variant="secondary" onPress={() => void cancel()} disabled={!!progress} />
              {p.to_add ? (
                <Button
                  label={progress ?? 'Restore'}
                  disabled={typed !== 'RESTORE'}
                  loading={!!progress}
                  onPress={async () => {
                    setError(null);
                    setProgress('Starting…');
                    try {
                      const r = await applyRestore(prepared as PreparedRestore, setProgress);
                      setPrepared(null);
                      setTyped('');
                      refresh();
                      toast(`Restored ${n(r.messages, 'message')}`);
                    } catch (e) {
                      setError(`${errorMessage(e)} Your chats were not changed.`);
                    } finally {
                      setProgress(null);
                    }
                  }}
                />
              ) : null}
            </View>
          </View>
        ) : null}
        {last.data && !prepared ? (
          <View style={{ gap: space.sm }}>
            <Txt variant="bodySmall" tone="subtle">
              Last restore: {formatDue(last.data.applied_at)}, {n(last.data.result.messages, 'message')} added.
            </Txt>
            <Button
              label="Undo last restore"
              icon={Undo2}
              variant="ghost"
              size="sm"
              style={{ alignSelf: 'flex-start' }}
              onPress={() => setConfirmUndo(true)}
            />
          </View>
        ) : null}
      </Card>
      <ConfirmDialog
        visible={confirmUndo}
        title="Undo the last restore?"
        body="The messages and chats it added will be removed again. Everything else stays as it is."
        confirmLabel="Undo restore"
        destructive
        onClose={() => setConfirmUndo(false)}
        onConfirm={async () => {
          const r = await undoRestore((last.data as { id: string }).id);
          refresh();
          toast(`Removed ${n(r.messages, 'message')}`);
        }}
      />
    </View>
  );
}

export default function ChatBackupRoute() {
  const account = useAccount();
  // UI gate; every server function refuses everyone else.
  if (!isOrgAdmin(account)) return <NoAccess what="page" />;
  return (
    <Screen maxWidth={720} header={<PageHeader title="Chat backup" subtitle="Download and restore your team's chats" back="/admin" />}>
      {Platform.OS === 'web' ? (
        <>
          <DownloadCard />
          <RestoreCard />
        </>
      ) : (
        <EmptyState
          icon={MonitorSmartphone}
          title="Use a computer for this"
          body="Backups can be large, so they're made and restored in Daymark in a web browser. Sign in on a computer to continue."
        />
      )}
    </Screen>
  );
}
