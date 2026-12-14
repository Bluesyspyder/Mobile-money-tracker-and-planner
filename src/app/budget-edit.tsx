import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { Txt } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { deleteBudget, getBudgetStatus, setBudget } from '@/db/queries';
import { monthKey, parseMoney } from '@/lib/money';

export default function BudgetEdit() {
  const db = useSQLiteContext();
  const { category } = useLocalSearchParams<{ category: string }>();
  const categoryId = category === 'all' ? null : Number(category);
  const [amount, setAmount] = useState('');
  const [existing, setExisting] = useState(false);

  useEffect(() => {
    getBudgetStatus(db, monthKey()).then((list) => {
      const b = list.find((x) => x.category_id === categoryId);
      if (b) {
        setExisting(true);
        setAmount(String(b.amount / 100));
      }
    });
  }, [db, categoryId]);

  async function save() {
    const paise = parseMoney(amount);
    if (!paise) return Alert.alert('Enter a valid amount', 'Use numbers only, up to 2 decimals.');
    await setBudget(db, categoryId, paise);
    router.back();
  }

  async function remove() {
    await deleteBudget(db, categoryId);
    router.back();
  }

  return (
    <View style={styles.body}>
      <Stack.Screen options={{ title: categoryId === null ? 'Monthly budget' : 'Category budget' }} />
      <Txt dim>Limit per month</Txt>
      <View style={styles.amountRow}>
        <Txt style={{ fontSize: 40, color: Colors.accent }}>₹</Txt>
        <TextInput
          value={amount}
          onChangeText={setAmount}
          placeholder="0"
          placeholderTextColor={Colors.textDim}
          keyboardType="decimal-pad"
          autoFocus
          style={styles.input}
        />
      </View>
      <Pressable onPress={save} style={styles.save}>
        <Txt style={{ color: '#0B0B0F', fontWeight: '800', fontSize: 16 }}>Save budget</Txt>
      </Pressable>
      {existing && (
        <Pressable onPress={remove} style={styles.remove}>
          <Txt style={{ color: Colors.expense, fontWeight: '700' }}>Remove budget</Txt>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: Spacing.md, gap: Spacing.md },
  amountRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: Spacing.md },
  input: { fontSize: 56, fontWeight: '700', minWidth: 80, color: Colors.accent },
  save: { alignItems: 'center', paddingVertical: 16, borderRadius: Radius.pill, backgroundColor: Colors.accent },
  remove: { alignItems: 'center', paddingVertical: 14 },
});
