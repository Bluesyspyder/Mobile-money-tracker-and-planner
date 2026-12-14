import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';

import { ColorPicker, DangerLink, Field, PrimaryButton } from '@/components/form';
import { Chip, Txt } from '@/components/ui';
import { PALETTE, Spacing } from '@/constants/theme';
import { getAccountById, saveAccount, setAccountArchived, type AccountType } from '@/db/queries';
import { parseMoneyOrZero } from '@/lib/money';

const TYPES: { value: AccountType; label: string; icon: string }[] = [
  { value: 'upi', label: 'UPI', icon: '📱' },
  { value: 'cash', label: 'Cash', icon: '💵' },
  { value: 'bank', label: 'Bank', icon: '🏦' },
  { value: 'card', label: 'Card', icon: '💳' },
];

export default function AccountEdit() {
  const db = useSQLiteContext();
  const { id } = useLocalSearchParams<{ id: string }>();
  const accountId = id === 'new' ? null : Number(id);

  const [name, setName] = useState('');
  const [type, setType] = useState<AccountType>('bank');
  const [icon, setIcon] = useState('🏦');
  const [color, setColor] = useState<string>(PALETTE[1]);
  const [opening, setOpening] = useState('');
  const [archived, setArchived] = useState(false);

  useEffect(() => {
    if (accountId === null) return;
    getAccountById(db, accountId).then((a) => {
      if (!a) return;
      setName(a.name);
      setType(a.type as AccountType);
      setIcon(a.icon);
      setColor(a.color);
      setOpening(a.initial_balance ? String(a.initial_balance / 100) : '');
      setArchived(a.archived === 1);
    });
  }, [db, accountId]);

  async function save() {
    const openingPaise = parseMoneyOrZero(opening);
    if (!name.trim()) return Alert.alert('Give the account a name');
    if (!icon.trim()) return Alert.alert('Pick an emoji for the account');
    if (openingPaise === null) return Alert.alert('Enter a valid opening balance', 'Leave it empty for 0.');
    await saveAccount(db, { id: accountId, name: name.trim(), type, icon: icon.trim(), color, initialBalance: openingPaise });
    router.back();
  }

  async function toggleArchive() {
    await setAccountArchived(db, accountId!, !archived);
    router.back();
  }

  return (
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: accountId === null ? 'New account' : 'Edit account' }} />
      <Field label="Name" value={name} onChangeText={setName} placeholder="e.g. HDFC Savings" />

      <View style={{ gap: 6 }}>
        <Txt dim style={{ fontSize: 13 }}>Type</Txt>
        <View style={styles.wrap}>
          {TYPES.map((t) => (
            <Chip
              key={t.value}
              label={`${t.icon} ${t.label}`}
              selected={type === t.value}
              onPress={() => {
                setType(t.value);
                if (accountId === null) setIcon(t.icon);
              }}
            />
          ))}
        </View>
      </View>

      <Field label="Emoji" value={icon} onChangeText={setIcon} maxLength={4} />
      <ColorPicker value={color} onChange={setColor} />
      <Field
        label="Opening balance (₹)"
        value={opening}
        onChangeText={setOpening}
        keyboardType="decimal-pad"
        placeholder="0"
      />

      <PrimaryButton label="Save account" onPress={save} />
      {accountId !== null && (
        <DangerLink
          label={archived ? 'Restore account' : 'Archive account'}
          onPress={() => (archived ? toggleArchive() : confirmArchive(toggleArchive))}
        />
      )}
    </ScrollView>
  );
}

function confirmArchive(go: () => void) {
  Alert.alert(
    'Archive this account?',
    'It disappears from the pickers but keeps its history and balance. You can restore it later.',
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Archive', style: 'destructive', onPress: go },
    ],
  );
}

const styles = StyleSheet.create({
  body: { padding: Spacing.md, gap: Spacing.md, paddingBottom: 60 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
