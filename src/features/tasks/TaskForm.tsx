import { ChevronDown, ChevronUp, Plus, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Banner, Button, ChipSelect, ConfirmDialog, DateField, Entrance, IconButton, TextField, Txt } from '@/components/ui';
import { PeoplePickerField, PickerField } from '@/components/ui/Picker';
import { errorMessage } from '@/lib/errors';
import { validateTitle } from '@/lib/validation';
import { useAccount, useAuth } from '@/providers/AuthProvider';
import { space } from '@/theme/tokens';

import { RepeatField } from './RepeatField';
import { NO_REPEAT, repeatProblem, type RepeatRule } from './recurrence';
import {
  PRIORITY_LABEL,
  STATUS_LABEL,
  TASK_PRIORITIES,
  usePeople,
  useMyGroups,
  type TaskInput,
  type TaskPriority,
  type TaskStatus,
} from './api';

type Props = {
  initial: TaskInput;
  /** 'series' edits a repeating task's template and schedule. */
  mode: 'create' | 'edit' | 'series';
  lockGroup?: boolean; // converted tasks stay in the message's group
  /** Shows the Repeat control when a rule is given (new tasks and series). */
  repeat?: RepeatRule;
  onSubmit: (input: TaskInput, rule: RepeatRule) => Promise<void>;
  onCancel: () => void;
  /** Lets the screen ask before leaving with unsaved work. */
  onDirtyChange?: (dirty: boolean) => void;
};

/** Asks before discarding what someone has typed, from Cancel and from the back button. */
export function useDiscardGuard(leave: () => void) {
  const [dirty, setDirty] = useState(false);
  const [asking, setAsking] = useState(false);
  return {
    setDirty,
    attempt: () => (dirty ? setAsking(true) : leave()),
    dialog: (
      <ConfirmDialog
        visible={asking}
        title="Discard your changes?"
        body="What you've entered won't be saved."
        confirmLabel="Discard"
        destructive
        onClose={() => setAsking(false)}
        onConfirm={async () => leave()}
      />
    ),
  };
}

export function TaskForm({ initial, mode, lockGroup, repeat, onSubmit, onCancel, onDirtyChange }: Props) {
  const account = useAccount();
  const { can } = useAuth();
  const [v, setV] = useState<TaskInput>({ ...initial, checklist: initial.checklist ?? [] });
  const [titleError, setTitleError] = useState<string>();
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [newItem, setNewItem] = useState('');
  const [rule, setRule] = useState<RepeatRule>(repeat ?? NO_REPEAT);
  const [peopleNotice, setPeopleNotice] = useState<string | null>(null);
  // Most tasks only need what / who / when; the rest waits behind "More details"
  // (open straight away when editing or when something is already filled in).
  const [more, setMore] = useState(mode !== 'create' || !!initial.description || (!!initial.group_id && !lockGroup));

  const groups = useMyGroups();
  const people = usePeople(v.group_id);
  // Mirrors the server rule: assigning to others needs tasks.assign for the scope
  // (org-wide for personal tasks). The trigger re-checks this on save.
  const canAssign = can('tasks.assign', v.group_id, v.group_id === null);
  const canCreateInScope = (gid: string | null) => can('tasks.create', gid, gid === null);
  // The chat must be chosen up front when it is locked, or when private tasks aren't allowed.
  const chatUpfront = !!lockGroup || !canCreateInScope(null);
  const set = <K extends keyof TaskInput>(k: K, val: TaskInput[K]) => setV((s) => ({ ...s, [k]: val }));
  // A different chat has different people: only you can stay on the task, and you're told if anyone came off.
  const changeGroup = (g: string | null) => {
    const chosen = [v.assignee_id, ...v.co_assignees].filter((p): p is string => !!p);
    const removed = chosen.filter((p) => p !== account.userId).length;
    setPeopleNotice(
      g !== v.group_id && removed
        ? `Changing the chat took ${removed === 1 ? '1 person' : `${removed} people`} off this task. Choose again from this chat's members.`
        : null,
    );
    setV((s) => ({
      ...s,
      group_id: g,
      assignee_id: chosen.includes(account.userId) ? account.userId : null,
      co_assignees: [],
    }));
  };

  const snapshot = JSON.stringify({ v, rule, newItem });
  const [saved] = useState(snapshot);
  const dirty = snapshot !== saved;
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);

  const submit = async () => {
    if (pending) return;
    const e = validateTitle(v.title);
    setTitleError(e);
    setFormError(null);
    if (e) return;
    const problem = repeatProblem(rule, v.due_at);
    if (problem) return setFormError(problem);
    setPending(true);
    try {
      await onSubmit({ ...v, title: v.title.trim(), checklist: mode === 'edit' ? undefined : v.checklist }, rule);
    } catch (err) {
      setFormError(errorMessage(err)); // form keeps the entered values
    } finally {
      setPending(false);
    }
  };

  const groupOptions = (groups.data ?? [])
    .filter((g) => canCreateInScope(g.id) || g.id === v.group_id)
    .map((g) => ({ value: g.id, label: g.name }));
  const peopleOptions = (people.data ?? []).map((p) => ({
    value: p.id,
    label: p.id === account.userId ? `${p.name} (you)` : p.name,
    avatar: p.avatar,
  }));
  const statusOptions: TaskStatus[] =
    mode === 'create' ? ['todo', 'in_progress', 'blocked'] : ['todo', 'in_progress', 'blocked', 'completed'];

  return (
    <View style={{ gap: space.lg }}>
      {formError ? <Banner message={formError} /> : null}
      <TextField
        label="Title"
        value={v.title}
        onChangeText={(t) => set('title', t)}
        error={titleError}
        maxLength={200}
        autoFocus={mode === 'create' && !initial.title}
      />
      {chatUpfront ? (
        <PickerField
          label="Chat"
          value={v.group_id}
          options={groupOptions}
          allowNone={canCreateInScope(null) ? 'No chat' : undefined}
          onChange={changeGroup}
          disabled={lockGroup || mode === 'series'}
          disabledReason={lockGroup ? 'Tasks made from a message stay in that chat.' : undefined}
        />
      ) : null}
      {peopleNotice ? <Banner tone="info" message={peopleNotice} /> : null}
      <PeoplePickerField
        label="Who's doing it"
        value={[v.assignee_id, ...v.co_assignees].filter((p): p is string => !!p)}
        options={canAssign ? peopleOptions : peopleOptions.filter((p) => p.value === account.userId)}
        onChange={([lead = null, ...others]) => setV((s) => ({ ...s, assignee_id: lead, co_assignees: others }))}
        leadLabel="Leads this task"
      />
      {!canAssign ? (
        <Txt variant="caption" tone="subtle">
          You can give this task to yourself. To assign work to others, ask an administrator.
        </Txt>
      ) : null}
      {repeat ? <RepeatField value={rule} onChange={setRule} /> : null}
      <DateField
        label={rule.frequency === 'none' ? 'Due' : 'First one is due (optional)'}
        value={v.due_at}
        onChange={(d) => set('due_at', d)}
      />
      <Button
        label={more ? 'Fewer details' : 'More details'}
        icon={more ? ChevronUp : ChevronDown}
        variant="ghost"
        size="sm"
        onPress={() => setMore((m) => !m)}
        accessibilityHint="Shows description, chat, priority and checklist"
        style={{ alignSelf: 'flex-start' }}
      />
      {more ? (
        <Entrance style={{ gap: space.lg }}>
          <TextField
            label="Description"
            value={v.description}
            onChangeText={(t) => set('description', t)}
            multiline
            maxLength={5000}
            placeholder="Add details (optional)"
          />
          {!chatUpfront ? (
            <PickerField
              label="Chat"
              value={v.group_id}
              options={groupOptions}
              allowNone={canCreateInScope(null) ? 'No chat' : undefined}
              onChange={changeGroup}
              disabled={lockGroup || mode === 'series'}
              disabledReason={lockGroup ? 'Tasks made from a message stay in that chat.' : undefined}
            />
          ) : null}
          {v.group_id === null && canCreateInScope(null) ? (
            <Txt variant="caption" tone="subtle">
              Without a chat, only the people on this task can see it, along with the workspace owner and administrators.
            </Txt>
          ) : null}
          <ChipSelect
            label="Priority"
            value={v.priority}
            onChange={(p: TaskPriority) => set('priority', p)}
            options={TASK_PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABEL[p] }))}
          />
          {mode === 'edit' && v.status !== 'in_review' ? (
            <ChipSelect
              label="Status"
              value={v.status}
              onChange={(s: TaskStatus) => set('status', s)}
              options={statusOptions.map((s) => ({ value: s, label: STATUS_LABEL[s] }))}
            />
          ) : null}
          {mode !== 'edit' ? (
            <View style={{ gap: space.sm }}>
              <Txt variant="label" tone="muted">
                Checklist
              </Txt>
              {(v.checklist ?? []).map((item, i) => (
                <View key={`${i}-${item}`} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                  <Txt style={{ flex: 1 }}>• {item}</Txt>
                  <IconButton
                    icon={X}
                    label={`Remove ${item}`}
                    onPress={() =>
                      set(
                        'checklist',
                        (v.checklist ?? []).filter((_, j) => j !== i),
                      )
                    }
                  />
                </View>
              ))}
              <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-end' }}>
                <View style={{ flex: 1 }}>
                  <TextField
                    label="Add checklist item"
                    hideLabel
                    placeholder="Add a checklist item"
                    value={newItem}
                    onChangeText={setNewItem}
                    maxLength={200}
                    onSubmitEditing={() => {
                      if (newItem.trim()) set('checklist', [...(v.checklist ?? []), newItem.trim()]);
                      setNewItem('');
                    }}
                  />
                </View>
                <IconButton
                  icon={Plus}
                  label="Add checklist item"
                  disabled={!newItem.trim()}
                  onPress={() => {
                    set('checklist', [...(v.checklist ?? []), newItem.trim()]);
                    setNewItem('');
                  }}
                />
              </View>
            </View>
          ) : null}
        </Entrance>
      ) : null}
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm, flexWrap: 'wrap' }}>
        <Button label="Cancel" variant="secondary" onPress={onCancel} disabled={pending} />
        <Button
          label={mode !== 'create' ? 'Save changes' : rule.frequency === 'none' ? 'Create task' : 'Schedule task'}
          onPress={submit}
          loading={pending}
        />
      </View>
    </View>
  );
}
