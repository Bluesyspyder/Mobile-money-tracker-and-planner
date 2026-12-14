import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card, ProgressBar, Txt } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import { getBudgetStatus, getCategories, type BudgetStatus, type Category } from '@/db/queries';
import { formatMoney, monthKey } from '@/lib/money';

export default function Budgets() {
  const db = useSQLiteContext();
  const [budgets, setBudgets] = useState<BudgetStatus[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);

  useFocusEffect(
    useCallback(() => {
      Promise.all([getBudgetStatus(db, monthKey()), getCategories(db, 'expense')]).then(([b, c]) => {
        setBudgets(b);
        setCategories(c);
      });
    }, [db]),
  );

  const overall = budgets.find((b) => b.category_id === null);
  const edit = (category: string) => router.push({ pathname: '/budget-edit', params: { category } });

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['top']}>
      <ScrollView contentContainerStyle={styles.body}>
        <Txt style={styles.title}>Budgets</Txt>
        <Txt dim>Resets every month. You get an alert when you pass 80% and 100%.</Txt>

        <Pressable onPress={() => edit('all')}>
          <Card style={{ gap: 8 }}>
            <Txt dim style={{ fontSize: 13 }}>Overall monthly budget</Txt>
            {overall ? (
              <>
                <View style={styles.row}>
                  <Txt style={styles.big}>{formatMoney(overall.spent)}</Txt>
                  <Txt dim>of {formatMoney(overall.amount)}</Txt>
                </View>
                <ProgressBar ratio={overall.spent / overall.amount} />
                <Txt dim style={{ fontSize: 12 }}>
                  {overall.spent > overall.amount
                    ? `Over by ${formatMoney(overall.spent - overall.amount)}`
                    : `${formatMoney(overall.amount - overall.spent)} left`}
                </Txt>
              </>
            ) : (
              <Txt style={{ color: Colors.accent, fontWeight: '700' }}>+ Set a monthly budget</Txt>
            )}
          </Card>
        </Pressable>

        <Txt style={styles.heading}>By category</Txt>
        {categories.map((c) => {
          const b = budgets.find((x) => x.category_id === c.id);
          return (
            <Pressable key={c.id} onPress={() => edit(String(c.id))}>
              <Card style={{ gap: 8 }}>
                <View style={styles.row}>
                  <Txt>{c.icon} {c.name}</Txt>
                  {b ? (
                    <Txt dim>{formatMoney(b.spent)} / {formatMoney(b.amount)}</Txt>
                  ) : (
                    <Txt style={{ color: Colors.accent }}>Set budget</Txt>
                  )}
                </View>
                {b && <ProgressBar ratio={b.spent / b.amount} />}
              </Card>
            </Pressable>
          );
        })}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  body: { padding: Spacing.md, gap: Spacing.sm, paddingBottom: 120 },
  title: { fontSize: 28, fontWeight: '800' },
  heading: { fontSize: 18, fontWeight: '700', marginTop: Spacing.sm },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  big: { fontSize: 26, fontWeight: '800' },
});
