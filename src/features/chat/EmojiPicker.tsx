import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Entrance, Pressy, Segmented, Txt } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

// A small built-in set (no extra dependency, works offline and on every platform).
const SETS = {
  smileys:
    '😀 😃 😄 😁 😆 😅 😂 🙂 😉 😊 😇 🥰 😍 😘 😋 😜 🤗 🤔 🤨 😐 😑 😶 🙄 😏 😬 😌 😴 😷 🤒 🤯 😎 🥳 😕 😟 😮 😲 😳 🥺 😢 😭 😤 😡 🙃 🫡',
  gestures: '👍 👎 👌 ✌️ 🤞 🤝 👏 🙌 🙏 💪 👋 ✋ 👉 👈 👆 👇 ☝️ ✍️ 🤙 🫶',
  work: '✅ ☑️ ❌ ⚠️ ❗ ❓ 📌 📎 📝 📄 📊 📈 📉 📅 ⏰ ⏳ 🔔 📣 💡 🔧 🛠️ 🚚 📦 🏭 💼 🧾 💬 📞 ✉️ 🚀',
  symbols: '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 💯 🔥 ⭐ 🌟 ✨ 🎉 🎊 🏆 🥇 👀 💤 ☕ 🍕 🎂 🌞 🌧️ 🌈',
} as const;
type SetKey = keyof typeof SETS;
const LABEL: Record<SetKey, string> = { smileys: 'Smileys', gestures: 'Hands', work: 'Work', symbols: 'Symbols' };
const NAMES: Partial<Record<string, string>> = {
  '👍': 'thumbs up',
  '✅': 'done',
  '🙏': 'thanks',
  '🎉': 'celebrate',
  '❤️': 'heart',
  '😂': 'laughing',
};

export const EMOJIS = Object.fromEntries(Object.entries(SETS).map(([k, v]) => [k, v.split(' ')])) as Record<SetKey, string[]>;

export function EmojiPicker({ onPick }: { onPick: (emoji: string) => void }) {
  const { colors } = useTheme();
  const [set, setSet] = useState<SetKey>('smileys');
  return (
    <Entrance style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.borderSubtle }]}>
      <Segmented
        label="Emoji categories"
        value={set}
        onChange={setSet}
        options={(Object.keys(SETS) as SetKey[]).map((k) => ({ value: k, label: LABEL[k] }))}
      />
      <ScrollView style={{ maxHeight: 180 }} keyboardShouldPersistTaps="always">
        <View style={styles.grid} accessibilityRole="list">
          {EMOJIS[set].map((e) => (
            <Pressy
              key={e}
              onPress={() => onPick(e)}
              accessibilityRole="button"
              accessibilityLabel={`Insert ${NAMES[e] ?? e}`}
              focusRadius={radius.sm}
              style={({ hovered }) => [styles.cell, hovered && { backgroundColor: colors.surfaceMuted }]}
            >
              <Txt style={{ fontSize: 22, lineHeight: 28 }}>{e}</Txt>
            </Pressy>
          ))}
        </View>
      </ScrollView>
    </Entrance>
  );
}

const styles = StyleSheet.create({
  panel: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.surface, padding: space.sm, gap: space.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm },
});
