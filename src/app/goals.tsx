import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Card, ProgressBar, Txt } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { getGoals, type Goal } from '@/db/queries';
import { formatMoney, toISODate } from '@/lib/money';

/** Whole days from today until the ISO date (negative once passed). */
function daysUntil(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  const [ty, tm, td] = toISODate().split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(ty, tm - 1, td)) / 86_400_000);
}

function hint(g: Goal): string {
  const remaining = g.target_amount - g.saved_amount;
  if (remaining <= 0) return 'Goal reached 🎉';
  if (!g.deadline) return `${formatMoney(remaining)} to go`;
  const days = daysUntil(g.deadline);
  if (days < 0) return `${formatMoney(remaining)} to go · deadline passed`;
  const perMonth = Math.ceil(remaining / Math.max(1, days / 30));
  return `${formatMoney(remaining)} to go · ${days} days left · save ~${formatMoney(perMonth)}/month`;
}

export default function Goals() {
  const db = useSQLiteContext();
  const [goals, setGoals] = useState<Goal[]>([]);

  useFocusEffect(
    useCallback(() => {
      getGoals(db).then(setGoals);
    }, [db]),
  );

  const open = (id: string) => router.push({ pathname: '/goal-edit', params: { id } });

  return (
    <View style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={styles.body}>
        {goals.length === 0 && (
          <Card>
            <Txt dim>No goals yet. Add one (a phone, a trip, an emergency fund) and track how close you are.</Txt>
          </Card>
        )}
        {goals.map((g) => (
          <Pressable key={g.id} onPress={() => open(String(g.id))}>
            <Card style={{ gap: 8 }}>
              <View style={styles.row}>
                <Txt style={{ fontWeight: '700' }}>🎯 {g.name}</Txt>
                <Txt dim>{formatMoney(g.saved_amount)} / {formatMoney(g.target_amount)}</Txt>
              </View>
              <ProgressBar ratio={g.saved_amount / g.target_amount} />
              <Txt dim style={{ fontSize: 12 }}>{hint(g)}</Txt>
            </Card>
          </Pressable>
        ))}
      </ScrollView>
      <Pressable style={styles.add} onPress={() => open('new')}>
        <Txt style={{ color: '#0B0B0F', fontWeight: '800' }}>+ New goal</Txt>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { padding: Spacing.md, gap: Spacing.sm, paddingBottom: 120 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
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
