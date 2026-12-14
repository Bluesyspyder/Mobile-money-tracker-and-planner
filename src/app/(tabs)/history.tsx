import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, SectionList, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Chip, Txt, TransactionItem } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import {
  deleteTransaction,
  getAccounts,
  getAllCategories,
  getTransactions,
  type Account,
  type Category,
  type TransactionRow,
  type TxType,
} from '@/db/queries';
import { formatDayHeading, formatMoney, monthKey, shiftMonth } from '@/lib/money';
import { deleteReceipt } from '@/lib/receipts';

export default function History() {
  const db = useSQLiteContext();
  const [month, setMonth] = useState(monthKey());
  const [search, setSearch] = useState('');
  const [type, setType] = useState<TxType | null>(null);
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [accountId, setAccountId] = useState<number | null>(null);
  const [rows, setRows] = useState<TransactionRow[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);

  const load = useCallback(() => {
    getTransactions(db, { month: search ? undefined : month, search, type, categoryId, accountId }).then(setRows);
    getAllCategories(db).then(setCategories);
    getAccounts(db).then(setAccounts);
  }, [db, month, search, type, categoryId, accountId]);

  useFocusEffect(load);

  const sections = useMemo(() => {
    const byDay = new Map<string, TransactionRow[]>();
    for (const r of rows) byDay.set(r.date, [...(byDay.get(r.date) ?? []), r]);
    return [...byDay.entries()].map(([date, data]) => ({
      title: formatDayHeading(date),
      total: data.reduce((s, t) => s + (t.type === 'expense' ? -t.amount : t.amount), 0),
      data,
    }));
  }, [rows]);

  const filtering = type !== null || categoryId !== null || accountId !== null;
  const shownCategories = categories.filter((c) => type === null || c.type === type);

  function clearFilters() {
    setType(null);
    setCategoryId(null);
    setAccountId(null);
  }

  function confirmDelete(tx: TransactionRow) {
    Alert.alert('Delete transaction?', `${tx.note || tx.category_name} · ${formatMoney(tx.amount)}`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          deleteTransaction(db, tx.id).then(() => {
            deleteReceipt(tx.receipt_uri); // don't leave the photo orphaned on disk
            load();
          }),
      },
    ]);
  }

  const label = new Date(`${month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  const total = rows.reduce((s, t) => s + (t.type === 'expense' ? -t.amount : t.amount), 0);

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['top']}>
      <View style={styles.header}>
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search notes or categories"
          placeholderTextColor={Colors.textDim}
          style={styles.search}
        />
        {!search && (
          <View style={styles.monthRow}>
            <Pressable hitSlop={12} onPress={() => setMonth(shiftMonth(month, -1))}>
              <Txt style={styles.arrow}>‹</Txt>
            </Pressable>
            <Txt style={{ fontWeight: '700' }}>{label}</Txt>
            <Pressable hitSlop={12} onPress={() => setMonth(shiftMonth(month, 1))}>
              <Txt style={styles.arrow}>›</Txt>
            </Pressable>
          </View>
        )}

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          <Chip label="All" selected={type === null} onPress={() => setType(null)} />
          <Chip label="Expenses" selected={type === 'expense'} color={Colors.expense} onPress={() => setType('expense')} />
          <Chip label="Income" selected={type === 'income'} color={Colors.income} onPress={() => setType('income')} />
          <View style={styles.divider} />
          {accounts.map((a) => (
            <Chip
              key={a.id}
              label={`${a.icon} ${a.name}`}
              selected={accountId === a.id}
              color={a.color}
              onPress={() => setAccountId(accountId === a.id ? null : a.id)}
            />
          ))}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {shownCategories.map((c) => (
            <Chip
              key={c.id}
              label={`${c.icon} ${c.name}`}
              selected={categoryId === c.id}
              color={c.color}
              onPress={() => setCategoryId(categoryId === c.id ? null : c.id)}
            />
          ))}
        </ScrollView>

        <View style={styles.summaryRow}>
          <Txt dim style={{ fontSize: 12 }}>
            {rows.length} transaction{rows.length === 1 ? '' : 's'} · net {formatMoney(total)}
          </Txt>
          {filtering && (
            <Pressable hitSlop={10} onPress={clearFilters}>
              <Txt style={{ color: Colors.accent, fontSize: 12, fontWeight: '700' }}>Clear filters</Txt>
            </Pressable>
          )}
        </View>
      </View>

      <SectionList
        sections={sections}
        keyExtractor={(t) => String(t.id)}
        contentContainerStyle={{ padding: Spacing.md, paddingBottom: 120 }}
        ListEmptyComponent={<Txt dim style={{ textAlign: 'center', marginTop: 40 }}>Nothing here yet.</Txt>}
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHeader}>
            <Txt dim style={{ fontWeight: '700' }}>{section.title}</Txt>
            <Txt dim>{formatMoney(section.total)}</Txt>
          </View>
        )}
        renderItem={({ item }) => <TransactionItem tx={item} onLongPress={() => confirmDelete(item)} />}
        stickySectionHeadersEnabled={false}
      />
      <Txt dim style={styles.hint}>Tap to edit · long-press to delete</Txt>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: Spacing.md, paddingTop: Spacing.sm, gap: Spacing.sm },
  search: {
    backgroundColor: Colors.card,
    color: Colors.text,
    borderRadius: Radius.pill,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 15,
  },
  monthRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 8 },
  arrow: { fontSize: 28, paddingHorizontal: 8 },
  chips: { gap: 8, alignItems: 'center' },
  divider: { width: 1, height: 20, backgroundColor: Colors.border },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', marginTop: Spacing.md },
  hint: { position: 'absolute', bottom: 96, alignSelf: 'center', fontSize: 11 },
});
