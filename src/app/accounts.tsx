import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Card, Txt } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import {
  deleteTransfer,
  getAccountBalances,
  getTransfers,
  type AccountWithBalance,
  type TransferRow,
} from '@/db/queries';
import { formatDayHeading, formatMoney } from '@/lib/money';

export default function Accounts() {
  const db = useSQLiteContext();
  const [accounts, setAccounts] = useState<AccountWithBalance[]>([]);
  const [transfers, setTransfers] = useState<TransferRow[]>([]);

  const load = useCallback(() => {
    getAccountBalances(db).then(setAccounts);
    getTransfers(db).then(setTransfers);
  }, [db]);
  useFocusEffect(load);

  const active = accounts.filter((a) => !a.archived);
  const archived = accounts.filter((a) => a.archived);
  const total = active.reduce((s, a) => s + a.balance, 0);

  function confirmDeleteTransfer(t: TransferRow) {
    Alert.alert('Delete transfer?', `${t.from_name} → ${t.to_name} · ${formatMoney(t.amount)}`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => deleteTransfer(db, t.id).then(load) },
    ]);
  }

  const edit = (id: string) => router.push({ pathname: '/account-edit', params: { id } });

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={styles.body}>
        <Card style={{ gap: 4 }}>
          <Txt dim style={{ fontSize: 13 }}>Total across accounts</Txt>
          <Text style={[styles.big, { color: total < 0 ? Colors.expense : Colors.text }]}>{formatMoney(total)}</Text>
        </Card>

        {active.map((a) => (
          <Pressable key={a.id} onPress={() => edit(String(a.id))}>
            <Card style={styles.row}>
              <View style={[styles.icon, { backgroundColor: a.color + '33' }]}>
                <Text style={{ fontSize: 20 }}>{a.icon}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Txt style={{ fontWeight: '600' }}>{a.name}</Txt>
                <Txt dim style={{ fontSize: 12 }}>{a.type.toUpperCase()}</Txt>
              </View>
              <Txt style={{ fontWeight: '700', color: a.balance < 0 ? Colors.expense : Colors.text }}>
                {formatMoney(a.balance)}
              </Txt>
            </Card>
          </Pressable>
        ))}

        <View style={styles.buttons}>
          <Pressable style={styles.btn} onPress={() => edit('new')}>
            <Txt style={styles.btnText}>+ Account</Txt>
          </Pressable>
          <Pressable style={styles.btn} onPress={() => router.push('/transfer')} disabled={active.length < 2}>
            <Txt style={[styles.btnText, active.length < 2 && { opacity: 0.4 }]}>⇄ Transfer</Txt>
          </Pressable>
        </View>

        {transfers.length > 0 && (
          <>
            <Txt style={styles.heading}>Recent transfers</Txt>
            <Card style={{ gap: 4 }}>
              {transfers.map((t) => (
                <Pressable key={t.id} onLongPress={() => confirmDeleteTransfer(t)} style={styles.tRow}>
                  <View style={{ flex: 1 }}>
                    <Txt>{t.from_icon} {t.from_name} → {t.to_icon} {t.to_name}</Txt>
                    <Txt dim style={{ fontSize: 12 }}>
                      {formatDayHeading(t.date)}{t.note ? ` · ${t.note}` : ''}
                    </Txt>
                  </View>
                  <Txt style={{ fontWeight: '700' }}>{formatMoney(t.amount)}</Txt>
                </Pressable>
              ))}
              <Txt dim style={{ fontSize: 11, textAlign: 'center', marginTop: 4 }}>Long-press a transfer to delete it</Txt>
            </Card>
          </>
        )}

        {archived.length > 0 && (
          <>
            <Txt style={styles.heading}>Archived</Txt>
            {archived.map((a) => (
              <Pressable key={a.id} onPress={() => edit(String(a.id))}>
                <Card style={[styles.row, { opacity: 0.6 }]}>
                  <Text style={{ fontSize: 20 }}>{a.icon}</Text>
                  <Txt style={{ flex: 1 }}>{a.name}</Txt>
                  <Txt dim>{formatMoney(a.balance)}</Txt>
                </Card>
              </Pressable>
            ))}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: Spacing.md, gap: Spacing.sm, paddingBottom: 80 },
  big: { fontSize: 32, fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  buttons: { flexDirection: 'row', gap: Spacing.sm },
  btn: { flex: 1, alignItems: 'center', paddingVertical: 14, borderRadius: Radius.pill, backgroundColor: Colors.cardAlt },
  btnText: { color: Colors.accent, fontWeight: '800' },
  heading: { fontSize: 18, fontWeight: '700', marginTop: Spacing.sm },
  tRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
});
