import { ArrowUp, Check, CornerUpLeft, FileText, Paperclip, Pencil, Smile, X } from 'lucide-react-native';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, Platform, StyleSheet, TextInput, View, type TextInputKeyPressEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar, IconButton, Pressy, Txt } from '@/components/ui';
import { Glass } from '@/components/ui/Glass';
import { errorMessage } from '@/lib/errors';
import { validateMessage } from '@/lib/validation';
import { useTheme } from '@/theme/ThemeProvider';
import { curve, radius, space, type as typeScale } from '@/theme/tokens';

import { discardUpload, formatBytes, pickAttachment, savingLabel, typeLabel, uploadAttachment, type Attachment } from './attachments';
import { EmojiPicker } from './EmojiPicker';

type Member = { id: string; name: string; avatar?: string | null };

type Props = {
  members: Member[];
  replyTo: { id: string; author: string; body: string } | null;
  onCancelReply: () => void;
  onSend: (body: string, mentions: string[], attachment: Attachment | null) => void;
  /** Editing a sent message: the bar holds its text and saves instead of sending. */
  editing?: { id: string; body: string; mentions: string[]; hasFile: boolean } | null;
  onCancelEdit?: () => void;
  onSaveEdit?: (body: string, mentions: string[]) => Promise<unknown>;
  disabled?: boolean;
  groupName: string;
  groupId: string;
};

export function Composer({
  members,
  replyTo,
  onCancelReply,
  onSend,
  editing,
  onCancelEdit,
  onSaveEdit,
  disabled,
  groupName,
  groupId,
}: Props) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [text, setText] = useState('');
  const [mentioned, setMentioned] = useState<Member[]>([]);
  const [error, setError] = useState<string>();
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [file, setFile] = useState<Attachment | null>(null);
  const [uploading, setUploading] = useState<string | null>(null); // file name while uploading
  const [stage, setStage] = useState('Uploading…');
  // A file that was uploaded but never sent is removed when the composer goes away.
  const unsent = useRef<Attachment | null>(null);
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
      if (unsent.current) void discardUpload(unsent.current.path);
      unsent.current = null;
    };
  }, []);
  const [cursor, setCursor] = useState({ start: 0, end: 0 });
  const [saving, setSaving] = useState(false);
  // Entering edit mode swaps the draft out; leaving it brings the draft back.
  const [editId, setEditId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  if ((editing?.id ?? null) !== editId) {
    setEditId(editing?.id ?? null);
    setError(undefined);
    if (editing) {
      if (!editId) setDraft(text);
      setText(editing.body);
      setCursor({ start: editing.body.length, end: editing.body.length });
      setMentioned(members.filter((m) => editing.mentions.includes(m.id)));
    } else {
      setText(draft);
      setCursor({ start: draft.length, end: draft.length });
      setMentioned([]);
    }
  }

  const attach = async () => {
    setError(undefined);
    try {
      const picked = await pickAttachment();
      if (!picked) return;
      setUploading(picked.name);
      setStage('Uploading…');
      const up = await uploadAttachment(groupId, picked, setStage);
      if (left.current) return void discardUpload(up.path); // left the chat while it was uploading
      if (file) void discardUpload(file.path); // replaced before sending
      unsent.current = up;
      setFile(up);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setUploading(null);
    }
  };

  const removeFile = () => {
    if (file) void discardUpload(file.path);
    unsent.current = null;
    setFile(null);
  };

  const insertEmoji = (emoji: string) => {
    const at = Math.min(cursor.start, text.length);
    setText(text.slice(0, at) + emoji + text.slice(Math.min(cursor.end, text.length)));
    setCursor({ start: at + emoji.length, end: at + emoji.length });
  };

  // Typing at the end stays at the end even if the selection event arrives late.
  const changeText = (t: string) => {
    if (cursor.start >= text.length) setCursor({ start: t.length, end: t.length });
    setText(t);
  };

  // "@query" being typed where the cursor is → suggestions.
  const beforeCursor = text.slice(0, Math.min(cursor.start, text.length));
  const match = /(^|\s)@([^\s@]{0,30})$/.exec(beforeCursor);
  const suggestions = match ? members.filter((m) => m.name.toLowerCase().includes(match[2].toLowerCase())).slice(0, 5) : [];

  const pick = (m: Member) => {
    const before = beforeCursor.replace(/@([^\s@]{0,30})$/, `@${m.name} `);
    setText(before + text.slice(beforeCursor.length));
    setCursor({ start: before.length, end: before.length });
    setMentioned((list) => (list.some((x) => x.id === m.id) ? list : [...list, m]));
    inputRef.current?.focus();
  };

  const saveEdit = async () => {
    if (!editing || saving) return;
    const e = editing.hasFile && !text.trim() ? undefined : validateMessage(text);
    setError(e);
    if (e) return;
    setSaving(true);
    try {
      await onSaveEdit?.(
        text,
        mentioned.filter((m) => text.includes(`@${m.name}`)).map((m) => m.id),
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const send = () => {
    if (editing) return void saveEdit();
    if (disabled || uploading) return;
    // A file can be sent on its own; text is then an optional caption.
    const e = file && !text.trim() ? undefined : validateMessage(text);
    setError(e && text.length ? e : undefined);
    if (e) return;
    // Only keep mentions whose "@Name" is still in the text.
    const ids = mentioned.filter((m) => text.includes(`@${m.name}`)).map((m) => m.id);
    onSend(text, ids, file);
    unsent.current = null;
    setText('');
    setCursor({ start: 0, end: 0 });
    setMentioned([]);
    setFile(null);
    setEmojiOpen(false);
  };

  const onKeyPress = (e: TextInputKeyPressEvent) => {
    // Web: Enter sends, Shift+Enter adds a new line.
    // shiftKey exists on web key events (react-native-web) but isn't in RN's types.
    if (Platform.OS === 'web' && e.nativeEvent.key === 'Enter' && !(e.nativeEvent as { shiftKey?: boolean }).shiftKey) {
      e.preventDefault();
      send();
    }
  };

  return (
    <Glass edge="top" style={[styles.wrap, { paddingBottom: Math.max(insets.bottom, space.md) }]}>
      {suggestions.length ? (
        <View style={[styles.suggest, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]} accessibilityRole="menu">
          {suggestions.map((m) => (
            <Pressy
              key={m.id}
              onPress={() => pick(m)}
              accessibilityRole="menuitem"
              accessibilityLabel={`Mention ${m.name}`}
              style={({ hovered }) => [styles.suggestRow, hovered && { backgroundColor: colors.surfaceMuted }]}
            >
              <Avatar name={m.name} path={m.avatar} size={24} />
              <Txt>{m.name}</Txt>
            </Pressy>
          ))}
        </View>
      ) : null}
      {editing ? (
        <View style={[styles.reply, { backgroundColor: colors.surfaceMuted }]}>
          <Pencil size={14} color={colors.textSubtle} />
          <Txt variant="caption" tone="muted" style={{ flex: 1 }} numberOfLines={1}>
            Editing your message
          </Txt>
          <IconButton icon={X} label="Cancel editing" onPress={() => onCancelEdit?.()} />
        </View>
      ) : replyTo ? (
        <View style={[styles.reply, { backgroundColor: colors.surfaceMuted }]}>
          <CornerUpLeft size={14} color={colors.textSubtle} />
          <Txt variant="caption" tone="muted" style={{ flex: 1 }} numberOfLines={1}>
            Replying to {replyTo.author}: {replyTo.body}
          </Txt>
          <IconButton icon={X} label="Cancel reply" onPress={onCancelReply} />
        </View>
      ) : null}
      {file || uploading ? (
        <View style={[styles.reply, { backgroundColor: colors.surfaceMuted, paddingVertical: 6 }]}>
          {uploading ? <ActivityIndicator size="small" color={colors.textSubtle} /> : <FileText size={16} color={colors.textMuted} />}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt variant="label" numberOfLines={1}>
              {uploading ?? file?.name}
            </Txt>
            <Txt variant="caption" tone="subtle" numberOfLines={1}>
              {uploading
                ? stage
                : [typeLabel(file?.type), formatBytes(file?.size), file ? savingLabel(file) : '', 'add a message or press send']
                    .filter(Boolean)
                    .join(' · ')}
            </Txt>
          </View>
          {file ? <IconButton icon={X} label={`Remove ${file.name}`} onPress={removeFile} /> : null}
        </View>
      ) : null}
      {emojiOpen && !disabled ? <EmojiPicker onPick={insertEmoji} /> : null}
      {error ? (
        <Txt variant="caption" tone="danger" style={{ paddingHorizontal: space.sm }}>
          {error}
        </Txt>
      ) : null}
      <View style={[styles.box, { backgroundColor: colors.card, borderColor: colors.glassBorder, borderTopColor: colors.glassHighlight }]}>
        <IconButton icon={Paperclip} label="Attach a file" onPress={() => void attach()} disabled={disabled || !!uploading || !!editing} />
        <IconButton
          icon={Smile}
          label={emojiOpen ? 'Close emoji' : 'Add emoji'}
          onPress={() => setEmojiOpen((o) => !o)}
          disabled={disabled}
        />
        <TextInput
          ref={inputRef}
          value={text}
          onChangeText={changeText}
          onKeyPress={onKeyPress}
          onSelectionChange={(e) => setCursor(e.nativeEvent.selection)}
          placeholder={disabled ? 'You can read but not send messages here' : file ? 'Add a caption (optional)' : 'Type a message or @name'}
          placeholderTextColor={colors.textSubtle}
          editable={!disabled}
          multiline
          maxLength={4000}
          accessibilityLabel={`Message ${groupName}`}
          accessibilityHint={
            Platform.OS === 'web' ? 'Enter to send, Shift+Enter for a new line. Type @ to mention someone.' : 'Type @ to mention someone.'
          }
          style={[typeScale.body, styles.input, { color: colors.text }, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]}
        />
        <Pressy
          onPress={send}
          disabled={disabled || !!uploading || saving || (!text.trim() && !file && !editing?.hasFile)}
          accessibilityRole="button"
          hitSlop={5}
          accessibilityLabel={editing ? 'Save changes' : 'Send message'}
          style={[
            styles.send,
            {
              backgroundColor: colors.selected,
              opacity: disabled || !!uploading || saving || (!text.trim() && !file && !editing?.hasFile) ? 0.35 : 1,
            },
          ]}
        >
          {editing ? (
            <Check size={19} color={colors.onSelected} strokeWidth={2.8} />
          ) : (
            <ArrowUp size={19} color={colors.onSelected} strokeWidth={2.8} />
          )}
        </Pressy>
      </View>
    </Glass>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingTop: space.sm, paddingHorizontal: space.md, gap: space.xs },
  box: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 22,
    padding: 4,
    paddingLeft: 0,
    gap: 2,
    ...curve,
  },
  input: { flex: 1, minHeight: 36, maxHeight: 160, paddingHorizontal: space.xs, paddingVertical: 7 },
  send: { width: 34, height: 34, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', margin: 1 },
  reply: { flexDirection: 'row', alignItems: 'center', gap: space.sm, borderRadius: radius.control, paddingLeft: space.md },
  suggest: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.control, overflow: 'hidden', ...curve },
  suggestRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, minHeight: 44 },
});
