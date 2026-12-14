import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { DangerLink } from '@/components/form';
import { Card, Txt } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { addTransaction, getAccounts, getCategories } from '@/db/queries';
import { collectDetected } from '@/lib/detect/collect';
import { pickAccount, pickCategory, sourceLabel } from '@/lib/detect/match';
import {
  dismissAllDetected,
  getPendingDetected,
  resolveDetected,
  type DetectedRow,
} from '@/lib/detect/store';
import { formatMoney, toISODate } from '@/lib/money';
import { refreshWidget } from '@/lib/widget';

const when = (ms: number) =>
  new Date(ms).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export default function Detected() {
  const db = useSQLiteContext();
  const [rows, setRows] = useState<DetectedRow[] | null>(null);

  const load = useCallback(async () => {
    await collectDetected(db);
    setRows(await getPendingDetected(db));
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  /** One tap: save it with the suggested category/account (or sensible fallbacks). */
  async function quickAdd(row: DetectedRow) {
    const [cats, accts] = await Promise.all([getCategories(db, row.type), getAccounts(db)]);
    const category = pickCategory(cats, row.type, row.suggested_category);
    const account = pickAccount(accts, row.suggested_account);
    if (!category || !account) {
      Alert.alert('Nothing to file it under', 'Create a category and an account first, then try again.');
      return;
    }
    await addTransaction(db, {
      amount: row.amount,
      type: row.type,
      categoryId: category.id,
      accountId: account.id,
      date: toISODate(new Date(row.posted_at)),
      note: row.merchant ?? '',
      receiptUri: null,
    });
    await resolveDetected(db, row.id, 'accepted');
    refreshWidget(db);
    await load();
  }

  function edit(row: DetectedRow) {
    const params: Record<string, string> = {
      detected: String(row.id),
      amount: String(row.amount),
      type: row.type,
      date: toISODate(new Date(row.posted_at)),
    };
    if (row.merchant) params.note = row.merchant;
    if (row.suggested_category) params.categoryName = row.suggested_category;
    if (row.suggested_account) params.accountName = row.suggested_account;
    router.push({ pathname: '/add', params });
  }

  async function dismiss(row: DetectedRow) {
    await resolveDetected(db, row.id, 'dismissed');
    await load();
  }

  function dismissAll() {
    Alert.alert('Dismiss all?', 'None of these will be added to your transactions.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Dismiss all',
        style: 'destructive',
        onPress: async () => {
          await dismissAllDetected(db);
          await load();
        },
      },
    ]);
  }

  return (
    <ScrollView contentContainerStyle={styles.body}>
      {rows !== null && rows.length === 0 && (
        <Card style={{ gap: 8 }}>
          <Txt style={{ fontWeight: '700' }}>Nothing waiting</Txt>
          <Txt dim>
            When Google Pay, PhonePe, Paytm or a bank SMS reports a payment, it shows up here for you to add with one tap.
          </Txt>
          <Pressable onPress={() => router.push('/detection')} style={styles.setup}>
            <Txt style={{ color: Colors.accent, fontWeight: '800' }}>Set up payment detection</Txt>
          </Pressable>
        </Card>
      )}

      {rows?.map((row) => {
        const color = row.type === 'expense' ? Colors.expense : Colors.income;
        return (
          <Card key={row.id} style={{ gap: 10 }}>
            <View style={styles.top}>
              <View style={{ flex: 1 }}>
                <Txt style={{ fontWeight: '700' }}>{row.merchant ?? (row.type === 'expense' ? 'Payment' : 'Money received')}</Txt>
                <Txt dim style={{ fontSize: 12 }}>
                  {sourceLabel(row.source)} · {when(row.posted_at)}
                  {row.suggested_category ? ` · ${row.suggested_category}` : ''}
                </Txt>
              </View>
              <Txt style={{ color, fontWeight: '800', fontSize: 18 }}>
                {row.type === 'expense' ? '−' : '+'}
                {formatMoney(row.amount)}
              </Txt>
            </View>
            <View style={styles.actions}>
              <Pressable onPress={() => quickAdd(row)} style={[styles.btn, { backgroundColor: Colors.accent }]}>
                <Txt style={{ color: '#0B0B0F', fontWeight: '800' }}>Add</Txt>
              </Pressable>
              <Pressable onPress={() => edit(row)} style={[styles.btn, { backgroundColor: Colors.cardAlt }]}>
                <Txt style={{ fontWeight: '700' }}>Edit</Txt>
              </Pressable>
              <Pressable onPress={() => dismiss(row)} style={[styles.btn, { backgroundColor: Colors.cardAlt }]}>
                <Txt dim style={{ fontWeight: '700' }}>Dismiss</Txt>
              </Pressable>
            </View>
          </Card>
        );
      })}

      {rows && rows.length > 1 && <DangerLink label="Dismiss all" onPress={dismissAll} />}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { padding: Spacing.md, gap: Spacing.sm },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  actions: { flexDirection: 'row', gap: 8 },
  btn: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: Radius.pill },
  setup: { alignItems: 'center', paddingVertical: 12, borderRadius: Radius.pill, backgroundColor: Colors.cardAlt, marginTop: 4 },
});
