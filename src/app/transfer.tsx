import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { Field, PrimaryButton } from '@/components/form';
import { Chip, Txt } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import { addTransfer, getAccountBalances, type AccountWithBalance } from '@/db/queries';
import { formatMoney, parseMoney, toISODate } from '@/lib/money';

export default function Transfer() {
  const db = useSQLiteContext();
  const [accounts, setAccounts] = useState<AccountWithBalance[]>([]);
  const [fromId, setFromId] = useState<number | null>(null);
  const [toId, setToId] = useState<number | null>(null);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');

  useEffect(() => {
    getAccountBalances(db).then((all) => {
      const a = all.filter((x) => !x.archived);
      setAccounts(a);
      setFromId(a[0]?.id ?? null);
      setToId(a[1]?.id ?? null);
    });
  }, [db]);

  async function save() {
    const paise = parseMoney(amount);
    if (!paise) return Alert.alert('Enter a valid amount');
    if (fromId == null || toId == null || fromId === toId) {
      return Alert.alert('Pick two different accounts');
    }
    await addTransfer(db, { amount: paise, fromId, toId, date: toISODate(), note });
    router.back();
  }

  const from = accounts.find((a) => a.id === fromId);

  return (
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      <Txt dim>Move money between your own accounts. It changes balances but is not counted as spending.</Txt>

      <View style={styles.amountRow}>
        <Txt style={{ fontSize: 40, color: Colors.accent }}>₹</Txt>
        <TextInput
          value={amount}
          onChangeText={setAmount}
          placeholder="0"
          placeholderTextColor={Colors.textDim}
          keyboardType="decimal-pad"
          autoFocus
          style={styles.amountInput}
        />
      </View>

      <Txt dim style={styles.label}>From</Txt>
      <View style={styles.wrap}>
        {accounts.map((a) => (
          <Chip key={a.id} label={`${a.icon} ${a.name}`} selected={fromId === a.id} color={a.color} onPress={() => setFromId(a.id)} />
        ))}
      </View>
      {from && <Txt dim style={{ fontSize: 12 }}>Balance: {formatMoney(from.balance)}</Txt>}

      <Txt dim style={styles.label}>To</Txt>
      <View style={styles.wrap}>
        {accounts.map((a) => (
          <Chip key={a.id} label={`${a.icon} ${a.name}`} selected={toId === a.id} color={a.color} onPress={() => setToId(a.id)} />
        ))}
      </View>

      <Field label="Note (optional)" value={note} onChangeText={setNote} placeholder="e.g. ATM withdrawal" />
      <PrimaryButton label="Transfer" onPress={save} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { padding: Spacing.md, gap: Spacing.sm, paddingBottom: 60 },
  amountRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: Spacing.md },
  amountInput: { fontSize: 56, fontWeight: '700', minWidth: 80, color: Colors.accent },
  label: { marginTop: Spacing.sm, fontSize: 13 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
