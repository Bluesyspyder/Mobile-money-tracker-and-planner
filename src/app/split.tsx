import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { PrimaryButton } from '@/components/form';
import { Card, Txt } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import {
  addPerson,
  deleteSharedExpense,
  getBalances,
  getRecentShared,
  type PersonBalance,
  type RecentShared,
} from '@/db/splits';
import { describeBalance } from '@/lib/splits';
import { formatMoney } from '@/lib/money';

export default function Split() {
  const db = useSQLiteContext();
  const [balances, setBalances] = useState<PersonBalance[]>([]);
  const [recent, setRecent] = useState<RecentShared[]>([]);
  const [name, setName] = useState('');

  const load = useCallback(async () => {
    const [b, r] = await Promise.all([getBalances(db), getRecentShared(db, 15)]);
    setBalances(b);
    setRecent(r);
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const owedToMe = balances.reduce((s, b) => s + Math.max(b.balance, 0), 0);
  const iOwe = balances.reduce((s, b) => s + Math.max(-b.balance, 0), 0);

  async function add() {
    if (!name.trim()) return;
    await addPerson(db, name);
    setName('');
    await load();
  }

  function confirmDelete(e: RecentShared) {
    Alert.alert(
      `Delete “${e.description}”?`,
      'This removes it from everyone’s balance. If you also added your share to your expenses, that entry stays in History.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await deleteSharedExpense(db, e.id);
            await load();
          },
        },
      ],
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      <Card style={styles.totals}>
        <View style={{ flex: 1 }}>
          <Txt dim style={{ fontSize: 12 }}>You are owed</Txt>
          <Txt style={{ color: Colors.income, fontWeight: '800', fontSize: 20 }}>{formatMoney(owedToMe)}</Txt>
        </View>
        <View style={{ flex: 1, alignItems: 'flex-end' }}>
          <Txt dim style={{ fontSize: 12 }}>You owe</Txt>
          <Txt style={{ color: Colors.expense, fontWeight: '800', fontSize: 20 }}>{formatMoney(iOwe)}</Txt>
        </View>
      </Card>

      <PrimaryButton label="Split a new expense" onPress={() => router.push('/split-add')} />

      <Txt style={styles.heading}>People</Txt>
      <Card style={{ gap: 4 }}>
        {balances.length === 0 && <Txt dim>Add the friends you share costs with.</Txt>}
        {balances.map((b) => (
          <Pressable
            key={b.id}
            onPress={() => router.push({ pathname: '/person', params: { id: String(b.id) } })}
            style={styles.personRow}>
            <Txt style={{ flex: 1 }}>{describeBalance(b.name, b.balance, formatMoney)}</Txt>
            <Txt dim>›</Txt>
          </Pressable>
        ))}
        <View style={styles.addRow}>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Add a person"
            placeholderTextColor={Colors.textDim}
            onSubmitEditing={add}
            returnKeyType="done"
            style={styles.input}
          />
          <Pressable onPress={add} style={styles.addBtn}>
            <Txt style={{ color: '#0B0B0F', fontWeight: '800' }}>Add</Txt>
          </Pressable>
        </View>
      </Card>

      <Txt style={styles.heading}>Recent shared expenses</Txt>
      <Card>
        {recent.length === 0 && <Txt dim>Nothing split yet.</Txt>}
        {recent.map((e) => (
          <Pressable key={e.id} onLongPress={() => confirmDelete(e)} style={styles.recentRow}>
            <View style={{ flex: 1 }}>
              <Txt style={{ fontWeight: '600' }}>{e.description}</Txt>
              <Txt dim style={{ fontSize: 12 }}>
                {e.date} · {e.paid_by ? `${e.paid_by} paid` : 'You paid'} · {e.people} {e.people === 1 ? 'person' : 'people'}
              </Txt>
            </View>
            <Txt>{formatMoney(e.amount)}</Txt>
          </Pressable>
        ))}
        {recent.length > 0 && <Txt dim style={styles.hint}>Long-press an entry to delete it.</Txt>}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { padding: Spacing.md, gap: Spacing.sm, paddingBottom: 60 },
  totals: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heading: { fontSize: 18, fontWeight: '700', marginTop: Spacing.sm },
  personRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
  addRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  input: {
    flex: 1,
    backgroundColor: Colors.cardAlt,
    color: Colors.text,
    borderRadius: Radius.md,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
  },
  addBtn: { backgroundColor: Colors.accent, borderRadius: Radius.pill, paddingHorizontal: 18, justifyContent: 'center' },
  recentRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  hint: { fontSize: 11, marginTop: 6, textAlign: 'center' },
});
