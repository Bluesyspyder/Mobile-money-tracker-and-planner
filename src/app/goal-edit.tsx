import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { Txt } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { deleteGoal, getGoal, saveGoal } from '@/db/queries';
import { isValidISODate, parseMoney, parseMoneyOrZero } from '@/lib/money';

export default function GoalEdit() {
  const db = useSQLiteContext();
  const { id } = useLocalSearchParams<{ id: string }>();
  const goalId = id === 'new' ? null : Number(id);

  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [saved, setSaved] = useState('');
  const [deadline, setDeadline] = useState('');

  useEffect(() => {
    if (goalId === null) return;
    getGoal(db, goalId).then((g) => {
      if (!g) return;
      setName(g.name);
      setTarget(String(g.target_amount / 100));
      setSaved(String(g.saved_amount / 100));
      setDeadline(g.deadline ?? '');
    });
  }, [db, goalId]);

  async function save() {
    const targetPaise = parseMoney(target);
    const savedPaise = parseMoneyOrZero(saved);
    if (!name.trim()) return Alert.alert('Give the goal a name');
    if (!targetPaise) return Alert.alert('Enter a valid target amount');
    if (savedPaise === null) return Alert.alert('Enter a valid saved amount', 'Leave it empty for 0.');
    const dl = deadline.trim();
    if (dl && !isValidISODate(dl)) return Alert.alert('Deadline must look like 2027-03-31', 'Or leave it empty.');
    await saveGoal(db, { id: goalId, name: name.trim(), target: targetPaise, saved: savedPaise, deadline: dl || null });
    router.back();
  }

  function confirmDelete() {
    Alert.alert('Delete this goal?', 'Your transactions are not affected.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteGoal(db, goalId!);
          router.back();
        },
      },
    ]);
  }

  return (
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: goalId === null ? 'New goal' : 'Edit goal' }} />

      <Txt dim>Name</Txt>
      <TextInput value={name} onChangeText={setName} placeholder="e.g. New phone" placeholderTextColor={Colors.textDim} style={styles.input} />

      <Txt dim>Target amount (₹)</Txt>
      <TextInput value={target} onChangeText={setTarget} placeholder="0" placeholderTextColor={Colors.textDim} keyboardType="decimal-pad" style={styles.input} />

      <Txt dim>Saved so far (₹)</Txt>
      <TextInput value={saved} onChangeText={setSaved} placeholder="0" placeholderTextColor={Colors.textDim} keyboardType="decimal-pad" style={styles.input} />

      <Txt dim>Deadline (optional, YYYY-MM-DD)</Txt>
      <TextInput value={deadline} onChangeText={setDeadline} placeholder="2027-03-31" placeholderTextColor={Colors.textDim} style={styles.input} />

      <Pressable onPress={save} style={styles.save}>
        <Txt style={{ color: '#0B0B0F', fontWeight: '800', fontSize: 16 }}>Save goal</Txt>
      </Pressable>
      {goalId !== null && (
        <Pressable onPress={confirmDelete} style={{ alignItems: 'center', paddingVertical: 14 }}>
          <Txt style={{ color: Colors.expense, fontWeight: '700' }}>Delete goal</Txt>
        </Pressable>
      )}
      <View style={{ height: 40 }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { padding: Spacing.md, gap: Spacing.sm },
  input: {
    backgroundColor: Colors.card,
    color: Colors.text,
    borderRadius: Radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
  },
  save: { marginTop: Spacing.md, alignItems: 'center', paddingVertical: 16, borderRadius: Radius.pill, backgroundColor: Colors.accent },
});
