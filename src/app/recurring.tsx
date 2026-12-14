import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Card, Txt } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { deleteRecurring, getRecurringList, type RecurringRow } from '@/db/queries';
import { formatDayHeading, formatMoney } from '@/lib/money';

export default function Recurring() {
  const db = useSQLiteContext();
  const [rules, setRules] = useState<RecurringRow[]>([]);

  const load = useCallback(() => {
    getRecurringList(db).then(setRules);
  }, [db]);
  useFocusEffect(load);

  function confirmDelete(r: RecurringRow) {
    Alert.alert('Stop this recurring entry?', 'Past transactions it created are kept.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Stop', style: 'destructive', onPress: () => deleteRecurring(db, r.id).then(load) },
    ]);
  }

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={styles.body}>
        {rules.length === 0 && (
          <Card>
            <Txt dim>
              Nothing yet. Add rent, subscriptions or salary once and they are logged automatically on each due date.
            </Txt>
          </Card>
        )}
        {rules.map((r) => (
          <Pressable key={r.id} onLongPress={() => confirmDelete(r)}>
            <Card style={styles.row}>
              <Text style={{ fontSize: 24 }}>{r.category_icon}</Text>
              <View style={{ flex: 1 }}>
                <Txt style={{ fontWeight: '600' }}>{r.note || r.category_name}</Txt>
                <Txt dim style={{ fontSize: 12 }}>
                  {r.frequency} · next {formatDayHeading(r.next_run_date)} · {r.account_name}
                </Txt>
              </View>
              <Txt style={{ fontWeight: '700', color: r.type === 'expense' ? Colors.expense : Colors.income }}>
                {r.type === 'expense' ? '-' : '+'}
                {formatMoney(r.amount)}
              </Txt>
            </Card>
          </Pressable>
        ))}
        {rules.length > 0 && <Txt dim style={{ textAlign: 'center', fontSize: 11 }}>Long-press an entry to stop it</Txt>}
      </ScrollView>

      <Pressable style={styles.add} onPress={() => router.push({ pathname: '/add', params: { recurring: '1' } })}>
        <Txt style={{ color: '#0B0B0F', fontWeight: '800' }}>+ Add recurring</Txt>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: Spacing.md, gap: Spacing.sm, paddingBottom: 120 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  add: {
    position: 'absolute',
    bottom: 32,
    alignSelf: 'center',
    backgroundColor: Colors.accent,
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: Radius.pill,
    elevation: 6,
  },
});
