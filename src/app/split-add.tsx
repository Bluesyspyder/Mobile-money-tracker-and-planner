import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from 'react-native';

import { Field, PrimaryButton } from '@/components/form';
import { Card, Chip, Txt } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { getAccounts, getCategories, type Account, type Category } from '@/db/queries';
import { addPerson, addSharedExpense, getPeople, type Person } from '@/db/splits';
import { pickAccount, pickCategory } from '@/lib/detect/match';
import { formatDayHeading, formatMoney, parseMoney, parseMoneyOrZero, toISODate } from '@/lib/money';
import { splitEqually, unassigned } from '@/lib/splits';
import { refreshWidget } from '@/lib/widget';

function shiftDay(iso: string, delta: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return toISODate(new Date(y, m - 1, d + delta));
}

const keyOf = (id: number | null) => (id === null ? 'me' : String(id));

export default function SplitAdd() {
  const db = useSQLiteContext();
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(toISODate());
  const [paidBy, setPaidBy] = useState<number | null>(null); // null = I paid
  const [includeMe, setIncludeMe] = useState(true);
  const [picked, setPicked] = useState<number[]>([]);
  const [mode, setMode] = useState<'equal' | 'custom'>('equal');
  const [custom, setCustom] = useState<Record<string, string>>({});
  const [people, setPeople] = useState<Person[]>([]);
  const [newName, setNewName] = useState('');
  const [recordMine, setRecordMine] = useState(true);
  const [categories, setCategories] = useState<Category[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [accountId, setAccountId] = useState<number | null>(null);

  useEffect(() => {
    getPeople(db).then(setPeople);
    getCategories(db, 'expense').then((c) => {
      setCategories(c);
      setCategoryId(pickCategory(c, 'expense', 'Food')?.id ?? null);
    });
    getAccounts(db).then((a) => {
      setAccounts(a);
      setAccountId(pickAccount(a, 'UPI')?.id ?? null);
    });
  }, [db]);

  // "Me" always comes first: in an equal split the leftover paise go to the first people in the list.
  const participants: (number | null)[] = [...(includeMe ? [null] : []), ...people.filter((p) => picked.includes(p.id)).map((p) => p.id)];
  const nameOf = (id: number | null) => (id === null ? 'You' : (people.find((p) => p.id === id)?.name ?? '?'));

  const total = parseMoney(amount);
  const equalShares = total && participants.length > 0 ? splitEqually(total, participants.length) : [];
  const shares: (number | null)[] =
    mode === 'equal' ? equalShares : participants.map((p) => parseMoneyOrZero(custom[keyOf(p)] ?? ''));
  const left = total ? unassigned(total, shares.map((s) => s ?? 0)) : 0;
  const myShare = includeMe ? (shares[0] ?? 0) : 0;

  function toggle(id: number) {
    setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  }

  function switchMode(next: 'equal' | 'custom') {
    if (next === 'custom') {
      // Start from the equal split so the user only has to adjust what differs.
      setCustom(Object.fromEntries(participants.map((p, i) => [keyOf(p), equalShares[i] != null ? String(equalShares[i] / 100) : ''])));
    }
    setMode(next);
  }

  async function createPerson() {
    if (!newName.trim()) return;
    const id = await addPerson(db, newName);
    setNewName('');
    setPeople(await getPeople(db));
    setPicked((cur) => (cur.includes(id) ? cur : [...cur, id]));
  }

  async function save() {
    if (!total) return Alert.alert('Enter a valid amount', 'Use numbers only, up to 2 decimals.');
    if (participants.length === 0) return Alert.alert('Pick who you are splitting with');
    if (shares.some((s) => s === null)) return Alert.alert('Check the amounts', 'One of the shares is not a valid number.');
    try {
      await addSharedExpense(db, {
        description,
        amount: total,
        paidByPersonId: paidBy,
        date,
        splits: participants.map((p, i) => ({ personId: p, share: shares[i] as number })),
        myExpense: includeMe && recordMine && categoryId != null && accountId != null ? { categoryId, accountId } : null,
      });
      refreshWidget(db);
      router.back();
    } catch (e) {
      Alert.alert('Could not save', e instanceof Error ? e.message : String(e));
    }
  }

  const today = toISODate();

  return (
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      <Field label="What was it for?" value={description} onChangeText={setDescription} placeholder="e.g. Dinner at Barbeque Nation" />
      <Field label="Total (₹)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0" />

      <Txt dim style={styles.label}>Date</Txt>
      <View style={styles.dateRow}>
        <Pressable hitSlop={12} onPress={() => setDate(shiftDay(date, -1))}>
          <Txt style={styles.arrow}>‹</Txt>
        </Pressable>
        <Txt style={{ fontWeight: '700', minWidth: 130, textAlign: 'center' }}>{formatDayHeading(date)}</Txt>
        <Pressable hitSlop={12} onPress={() => setDate(shiftDay(date, 1))} disabled={date >= today}>
          <Txt style={[styles.arrow, date >= today && { opacity: 0.3 }]}>›</Txt>
        </Pressable>
      </View>

      <Txt dim style={styles.label}>Who paid?</Txt>
      <View style={styles.wrap}>
        <Chip label="You" selected={paidBy === null} onPress={() => setPaidBy(null)} />
        {people.map((p) => (
          <Chip key={p.id} label={p.name} selected={paidBy === p.id} onPress={() => setPaidBy(p.id)} />
        ))}
      </View>

      <Txt dim style={styles.label}>Split between</Txt>
      <View style={styles.wrap}>
        <Chip label="You" selected={includeMe} onPress={() => setIncludeMe((v) => !v)} />
        {people.map((p) => (
          <Chip key={p.id} label={p.name} selected={picked.includes(p.id)} onPress={() => toggle(p.id)} />
        ))}
      </View>
      <View style={styles.addRow}>
        <TextInput
          value={newName}
          onChangeText={setNewName}
          placeholder="Someone new?"
          placeholderTextColor={Colors.textDim}
          onSubmitEditing={createPerson}
          returnKeyType="done"
          style={styles.input}
        />
        <Pressable onPress={createPerson} style={styles.addBtn}>
          <Txt style={{ color: '#0B0B0F', fontWeight: '800' }}>Add</Txt>
        </Pressable>
      </View>

      <Txt dim style={styles.label}>How to split</Txt>
      <View style={styles.wrap}>
        <Chip label="Equally" selected={mode === 'equal'} onPress={() => switchMode('equal')} />
        <Chip label="Custom amounts" selected={mode === 'custom'} onPress={() => switchMode('custom')} />
      </View>

      {total !== null && participants.length > 0 && (
        <Card style={{ gap: 8 }}>
          {participants.map((p, i) => (
            <View key={keyOf(p)} style={styles.shareRow}>
              <Txt style={{ flex: 1 }}>{nameOf(p)}</Txt>
              {mode === 'equal' ? (
                <Txt style={{ fontWeight: '700' }}>{formatMoney(equalShares[i])}</Txt>
              ) : (
                <TextInput
                  value={custom[keyOf(p)] ?? ''}
                  onChangeText={(v) => setCustom((cur) => ({ ...cur, [keyOf(p)]: v }))}
                  keyboardType="decimal-pad"
                  placeholder="0"
                  placeholderTextColor={Colors.textDim}
                  style={styles.shareInput}
                />
              )}
            </View>
          ))}
          {mode === 'custom' && (
            <Txt style={{ color: left === 0 ? Colors.income : Colors.expense, fontSize: 13 }}>
              {left === 0 ? 'Adds up to the total ✓' : left > 0 ? `${formatMoney(left)} still to assign` : `${formatMoney(-left)} over the total`}
            </Txt>
          )}
        </Card>
      )}

      {includeMe && (
        <Card style={{ gap: 10 }}>
          <View style={styles.shareRow}>
            <View style={{ flex: 1 }}>
              <Txt style={{ fontWeight: '600' }}>Add my share to my expenses</Txt>
              <Txt dim style={{ fontSize: 12 }}>
                {total ? `Logs ${formatMoney(myShare)} so reports show what this really cost you` : 'So reports show what this really cost you'}
              </Txt>
            </View>
            <Switch value={recordMine} onValueChange={setRecordMine} trackColor={{ true: Colors.accent }} />
          </View>
          {recordMine && (
            <>
              <View style={styles.wrap}>
                {categories.map((c) => (
                  <Chip key={c.id} label={`${c.icon} ${c.name}`} selected={categoryId === c.id} color={c.color} onPress={() => setCategoryId(c.id)} />
                ))}
              </View>
              <View style={styles.wrap}>
                {accounts.map((a) => (
                  <Chip key={a.id} label={`${a.icon} ${a.name}`} selected={accountId === a.id} color={a.color} onPress={() => setAccountId(a.id)} />
                ))}
              </View>
            </>
          )}
        </Card>
      )}

      <PrimaryButton label="Save split" onPress={save} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { padding: Spacing.md, gap: Spacing.sm, paddingBottom: 60 },
  label: { marginTop: Spacing.sm, fontSize: 13 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  arrow: { fontSize: 28, paddingHorizontal: 8 },
  addRow: { flexDirection: 'row', gap: 8 },
  input: {
    flex: 1,
    backgroundColor: Colors.card,
    color: Colors.text,
    borderRadius: Radius.md,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
  },
  addBtn: { backgroundColor: Colors.accent, borderRadius: Radius.pill, paddingHorizontal: 18, justifyContent: 'center' },
  shareRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  shareInput: {
    minWidth: 100,
    textAlign: 'right',
    backgroundColor: Colors.cardAlt,
    color: Colors.text,
    borderRadius: Radius.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 15,
  },
});
