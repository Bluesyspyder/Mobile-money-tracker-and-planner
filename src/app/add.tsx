import { Image } from 'expo-image';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { Chip, Txt } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import {
  addRecurring,
  addTransaction,
  deleteTransaction,
  getAccounts,
  getBudgetStatus,
  getCategories,
  getTransaction,
  updateTransaction,
  type Account,
  type Category,
  type TxType,
} from '@/db/queries';
import { collectBudgetAlerts } from '@/lib/budgets';
import { matchByName, pickAccount } from '@/lib/detect/match';
import { resolveDetected } from '@/lib/detect/store';
import { refreshWidget } from '@/lib/widget';
import { formatDayHeading, isValidISODate, parseMoney, toISODate } from '@/lib/money';
import { deleteReceipt, pickReceipt, type ReceiptSource } from '@/lib/receipts';
import { FREQUENCIES, processDueRecurring, type Frequency } from '@/lib/recurring';

function shiftDay(iso: string, delta: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return toISODate(new Date(y, m - 1, d + delta));
}

export default function AddTransaction() {
  const db = useSQLiteContext();
  // /add               new one-off transaction
  // /add?recurring=1   new repeating rule (rent, subscription, salary…)
  // /add?id=12         edit transaction 12
  // /add?detected=5&amount=24900&type=expense&note=Swiggy&date=2026-12-05&categoryName=Food&accountName=UPI
  //                    prefilled from a payment spotted in a notification (amount in paise); saving accepts it
  const params = useLocalSearchParams<{
    recurring?: string;
    id?: string;
    type?: string;
    detected?: string;
    amount?: string;
    note?: string;
    date?: string;
    categoryName?: string;
    accountName?: string;
  }>();
  const isRecurring = params.recurring === '1';
  const editId = params.id ? Number(params.id) : null;
  const isEdit = editId !== null;
  const detectedId = params.detected ? Number(params.detected) : null;
  const prefillPaise = Number(params.amount);

  const [frequency, setFrequency] = useState<Frequency>('monthly');
  const [type, setType] = useState<TxType>(params.type === 'income' ? 'income' : 'expense');
  const [amount, setAmount] = useState(Number.isInteger(prefillPaise) && prefillPaise > 0 ? String(prefillPaise / 100) : '');
  const [note, setNote] = useState(params.note ?? '');
  const [categories, setCategories] = useState<Category[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [accountId, setAccountId] = useState<number | null>(null);
  const [date, setDate] = useState(params.date && isValidISODate(params.date) ? params.date : toISODate());
  // Suggested names are applied once, on the first load; after that the user's own choices win.
  const prefillCategory = useRef<string | null>(params.categoryName ?? null);
  const [receipt, setReceipt] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(!isEdit);

  // Receipt bookkeeping: files picked during this visit are ours to clean up if the user walks away;
  // the receipt a transaction already had is only deleted once the edit is saved.
  const originalReceipt = useRef<string | null>(null);
  const originalPath = useRef<string | null>(null);
  const pickedThisVisit = useRef<string[]>([]);
  const receiptRef = useRef<string | null>(null);
  const savedRef = useRef(false);

  useEffect(
    () => () => {
      if (!savedRef.current) pickedThisVisit.current.forEach(deleteReceipt);
    },
    [],
  );

  // Load the transaction being edited.
  useEffect(() => {
    if (editId === null) return;
    getTransaction(db, editId).then((tx) => {
      if (!tx) {
        router.back();
        return;
      }
      setType(tx.type);
      setAmount(String(tx.amount / 100));
      setNote(tx.note ?? '');
      setCategoryId(tx.category_id);
      setAccountId(tx.account_id);
      setDate(tx.date);
      setReceipt(tx.receipt_uri);
      receiptRef.current = tx.receipt_uri;
      originalReceipt.current = tx.receipt_uri;
      originalPath.current = tx.receipt_path;
      setLoaded(true);
    });
  }, [db, editId]);

  useEffect(() => {
    if (!loaded) return;
    getAccounts(db, accountId ?? -1).then((a) => {
      setAccounts(a);
      setAccountId((cur) => cur ?? pickAccount(a, params.accountName)?.id ?? null);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, loaded]);

  useEffect(() => {
    if (!loaded) return;
    getCategories(db, type, categoryId ?? -1).then((c) => {
      setCategories(c);
      const suggested = matchByName(c, prefillCategory.current);
      prefillCategory.current = null;
      // A suggestion wins once; otherwise keep the current pick if it belongs to this type, else the first category.
      setCategoryId((cur) => suggested?.id ?? (c.some((x) => x.id === cur) ? cur : (c[0]?.id ?? null)));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, type, loaded]);

  async function attach(source: ReceiptSource) {
    const uri = await pickReceipt(source);
    if (!uri) return;
    // Replacing a photo picked earlier in this visit: that one is now garbage.
    if (receiptRef.current && pickedThisVisit.current.includes(receiptRef.current)) {
      deleteReceipt(receiptRef.current);
      pickedThisVisit.current = pickedThisVisit.current.filter((u) => u !== receiptRef.current);
    }
    pickedThisVisit.current.push(uri);
    receiptRef.current = uri;
    setReceipt(uri);
  }

  function removeReceipt() {
    if (receiptRef.current && pickedThisVisit.current.includes(receiptRef.current)) {
      deleteReceipt(receiptRef.current);
      pickedThisVisit.current = pickedThisVisit.current.filter((u) => u !== receiptRef.current);
    }
    receiptRef.current = null;
    setReceipt(null);
  }

  async function save() {
    const paise = parseMoney(amount);
    if (!paise) return Alert.alert('Enter a valid amount', 'Use numbers only, up to 2 decimals.');
    if (categoryId == null || accountId == null) return;

    if (isRecurring) {
      await addRecurring(db, { amount: paise, type, categoryId, accountId, note, frequency, startDate: date });
      await processDueRecurring(db); // a start date of today/past creates its first transaction right away
      router.back();
      return;
    }

    const month = date.slice(0, 7);
    const before = type === 'expense' ? await getBudgetStatus(db, month) : [];

    if (isEdit) {
      const receiptChanged = receipt !== originalReceipt.current;
      await updateTransaction(db, editId, {
        amount: paise,
        type,
        categoryId,
        accountId,
        date,
        note,
        receiptUri: receipt,
        // A new/removed photo invalidates the cloud copy; sync re-uploads (or clears) it.
        receiptPath: receiptChanged ? null : originalPath.current,
      });
      savedRef.current = true;
      refreshWidget(db);
      if (receiptChanged) deleteReceipt(originalReceipt.current);
    } else {
      await addTransaction(db, { amount: paise, type, categoryId, accountId, date, note, receiptUri: receipt });
      if (detectedId !== null) await resolveDetected(db, detectedId, 'accepted');
      savedRef.current = true;
      refreshWidget(db);
    }

    const after = type === 'expense' ? await getBudgetStatus(db, month) : [];
    const alerts = collectBudgetAlerts(before, after, categoryId);
    if (alerts.length > 0) {
      let closed = false;
      const close = () => {
        if (!closed) {
          closed = true;
          router.back();
        }
      };
      Alert.alert('Budget alert', alerts.join('\n\n'), [{ text: 'OK', onPress: close }], {
        cancelable: true,
        onDismiss: close,
      });
      return;
    }
    router.back();
  }

  function confirmDelete() {
    if (!isEdit) return;
    Alert.alert('Delete transaction?', 'This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteTransaction(db, editId);
          refreshWidget(db);
          savedRef.current = true; // nothing of this visit needs cleaning up separately
          deleteReceipt(originalReceipt.current);
          pickedThisVisit.current.forEach(deleteReceipt);
          router.back();
        },
      },
    ]);
  }

  const accent = type === 'expense' ? Colors.expense : Colors.income;
  const title = isRecurring ? 'New recurring entry' : isEdit ? 'Edit transaction' : 'New transaction';
  const today = toISODate();

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title }} />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <View style={styles.toggle}>
          {(['expense', 'income'] as const).map((t) => (
            <Pressable
              key={t}
              onPress={() => setType(t)}
              style={[styles.toggleBtn, type === t && { backgroundColor: t === 'expense' ? Colors.expense : Colors.income }]}>
              <Txt style={{ fontWeight: '700', color: type === t ? '#0B0B0F' : Colors.text }}>
                {t === 'expense' ? 'Expense' : 'Income'}
              </Txt>
            </Pressable>
          ))}
        </View>

        <View style={styles.amountRow}>
          <Txt style={{ fontSize: 40, color: accent }}>₹</Txt>
          <TextInput
            value={amount}
            onChangeText={setAmount}
            placeholder="0"
            placeholderTextColor={Colors.textDim}
            keyboardType="decimal-pad"
            autoFocus={!isEdit}
            style={[styles.amountInput, { color: accent }]}
          />
        </View>

        <Txt dim style={styles.label}>Category</Txt>
        <View style={styles.wrap}>
          {categories.map((c) => (
            <Chip key={c.id} label={`${c.icon} ${c.name}`} selected={categoryId === c.id} color={c.color} onPress={() => setCategoryId(c.id)} />
          ))}
        </View>

        <Txt dim style={styles.label}>Paid via</Txt>
        <View style={styles.wrap}>
          {accounts.map((a) => (
            <Chip key={a.id} label={`${a.icon} ${a.name}`} selected={accountId === a.id} color={a.color} onPress={() => setAccountId(a.id)} />
          ))}
        </View>

        {isRecurring && (
          <>
            <Txt dim style={styles.label}>Repeats</Txt>
            <View style={styles.wrap}>
              {FREQUENCIES.map((f) => (
                <Chip key={f} label={f[0].toUpperCase() + f.slice(1)} selected={frequency === f} onPress={() => setFrequency(f)} />
              ))}
            </View>
          </>
        )}

        <Txt dim style={styles.label}>{isRecurring ? 'Starts' : 'Date'}</Txt>
        <View style={styles.dateRow}>
          <Pressable hitSlop={12} onPress={() => setDate(shiftDay(date, -1))}>
            <Txt style={styles.arrow}>‹</Txt>
          </Pressable>
          <Txt style={{ fontWeight: '700', minWidth: 130, textAlign: 'center' }}>{formatDayHeading(date)}</Txt>
          <Pressable hitSlop={12} onPress={() => setDate(shiftDay(date, 1))} disabled={!isRecurring && date >= today}>
            <Txt style={[styles.arrow, !isRecurring && date >= today && { opacity: 0.3 }]}>›</Txt>
          </Pressable>
          {date !== today && <Chip label="Today" selected={false} onPress={() => setDate(today)} />}
        </View>

        <Txt dim style={styles.label}>Note (optional)</Txt>
        <TextInput
          value={note}
          onChangeText={setNote}
          placeholder="e.g. Swiggy dinner"
          placeholderTextColor={Colors.textDim}
          style={styles.noteInput}
        />

        {!isRecurring && (
          <>
            <Txt dim style={styles.label}>Receipt (optional)</Txt>
            {receipt ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Pressable onPress={() => router.push({ pathname: '/receipt', params: { uri: receipt } })}>
                  <Image source={{ uri: receipt }} style={{ width: 72, height: 72, borderRadius: Radius.sm }} />
                </Pressable>
                <Chip label="Remove" selected={false} onPress={removeReceipt} />
              </View>
            ) : (
              <View style={styles.wrap}>
                <Chip label="📷 Take photo" selected={false} onPress={() => attach('camera')} />
                <Chip label="🖼️ Choose photo" selected={false} onPress={() => attach('library')} />
              </View>
            )}
          </>
        )}

        <Pressable onPress={save} style={[styles.save, { backgroundColor: accent }]}>
          <Txt style={{ color: '#0B0B0F', fontWeight: '800', fontSize: 16 }}>
            {isRecurring ? 'Save recurring' : isEdit ? 'Save changes' : 'Save'}
          </Txt>
        </Pressable>
        {isEdit && (
          <Pressable onPress={confirmDelete} style={{ alignItems: 'center', paddingVertical: 14 }}>
            <Txt style={{ color: Colors.expense, fontWeight: '700' }}>Delete transaction</Txt>
          </Pressable>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  body: { padding: Spacing.md, gap: Spacing.sm, paddingBottom: Spacing.xl },
  toggle: { flexDirection: 'row', backgroundColor: Colors.card, borderRadius: Radius.pill, padding: 4 },
  toggleBtn: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: Radius.pill },
  amountRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: Spacing.md },
  amountInput: { fontSize: 56, fontWeight: '700', minWidth: 80 },
  label: { marginTop: Spacing.sm, fontSize: 13 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  arrow: { fontSize: 28, paddingHorizontal: 8 },
  noteInput: {
    backgroundColor: Colors.card,
    color: Colors.text,
    borderRadius: Radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
  },
  save: { marginTop: Spacing.md, alignItems: 'center', paddingVertical: 16, borderRadius: Radius.pill },
});
