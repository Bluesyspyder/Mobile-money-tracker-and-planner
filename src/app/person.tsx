import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { DangerLink, Field, PrimaryButton } from '@/components/form';
import { Card, Txt } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import {
  addSettlement,
  archivePerson,
  deleteSettlement,
  deleteSharedExpense,
  getBalance,
  getLedger,
  type LedgerEntry,
  type PersonBalance,
} from '@/db/splits';
import { describeBalance } from '@/lib/splits';
import { formatMoney, parseMoney, toISODate } from '@/lib/money';

export default function PersonScreen() {
  const db = useSQLiteContext();
  const { id } = useLocalSearchParams<{ id: string }>();
  const personId = Number(id);

  const [person, setPerson] = useState<PersonBalance | null>(null);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [amount, setAmount] = useState('');

  const load = useCallback(async () => {
    const [p, l] = await Promise.all([getBalance(db, personId), getLedger(db, personId)]);
    setPerson(p);
    setLedger(l);
    // Suggest settling the whole balance; the user can lower it for a part payment.
    setAmount(p && p.balance !== 0 ? String(Math.abs(p.balance) / 100) : '');
  }, [db, personId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  if (!person) return <Stack.Screen options={{ title: 'Person' }} />;

  const theyOweMe = person.balance > 0;

  async function settle() {
    const paise = parseMoney(amount);
    if (!paise) return Alert.alert('Enter a valid amount');
    await addSettlement(db, {
      personId,
      amount: paise,
      direction: theyOweMe ? 'received' : 'paid',
      date: toISODate(),
    });
    await load();
  }

  function confirmDelete(e: LedgerEntry) {
    const isExpense = e.kind === 'expense';
    Alert.alert(
      isExpense ? `Delete “${e.title}”?` : 'Delete this settlement?',
      isExpense
        ? 'This removes the whole shared expense, for everyone it was split with. An expense you added for your own share stays in History.'
        : 'The balance goes back to what it was before this payment.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            await (isExpense ? deleteSharedExpense(db, e.id) : deleteSettlement(db, e.id));
            await load();
          },
        },
      ],
    );
  }

  function confirmArchive() {
    Alert.alert('Remove this person?', 'They disappear from the pickers. Their history is kept, and adding the same name again brings them back.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          await archivePerson(db, personId);
          router.back();
        },
      },
    ]);
  }

  return (
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: person.name }} />
      <Card style={{ gap: 4, alignItems: 'center' }}>
        <Txt
          style={{
            fontSize: 18,
            fontWeight: '800',
            color: person.balance > 0 ? Colors.income : person.balance < 0 ? Colors.expense : Colors.text,
          }}>
          {describeBalance(person.name, person.balance, formatMoney)}
        </Txt>
      </Card>

      {person.balance !== 0 && (
        <Card style={{ gap: 8 }}>
          <Txt style={{ fontWeight: '700' }}>{theyOweMe ? `${person.name} paid you back` : `You paid ${person.name}`}</Txt>
          <Field label="Amount (₹)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
          <PrimaryButton label={theyOweMe ? 'Record payment received' : 'Record payment made'} onPress={settle} />
          <Txt dim style={{ fontSize: 12 }}>
            Enter less than the full amount for a part payment. This only updates what you owe each other; it does not
            move money in your accounts.
          </Txt>
        </Card>
      )}

      <Txt style={styles.heading}>History</Txt>
      <Card>
        {ledger.length === 0 && <Txt dim>Nothing yet.</Txt>}
        {ledger.map((e) => (
          <Pressable key={`${e.kind}-${e.id}`} onLongPress={() => confirmDelete(e)} style={styles.row}>
            <View style={{ flex: 1 }}>
              <Txt style={{ fontWeight: '600' }}>{e.title}</Txt>
              <Txt dim style={{ fontSize: 12 }}>
                {e.date}
                {e.kind === 'expense' ? ` · total ${formatMoney(e.total)}` : ''}
              </Txt>
            </View>
            <Txt style={{ color: e.delta > 0 ? Colors.income : Colors.expense, fontWeight: '700' }}>
              {e.delta > 0 ? '+' : '−'}
              {formatMoney(Math.abs(e.delta))}
            </Txt>
          </Pressable>
        ))}
        {ledger.length > 0 && <Txt dim style={styles.hint}>Green: they owe you more. Red: you owe them more. Long-press to delete.</Txt>}
      </Card>

      {person.balance === 0 && <DangerLink label="Remove person" onPress={confirmArchive} />}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { padding: Spacing.md, gap: Spacing.sm, paddingBottom: 60 },
  heading: { fontSize: 18, fontWeight: '700', marginTop: Spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  hint: { fontSize: 11, marginTop: 6, textAlign: 'center' },
});
