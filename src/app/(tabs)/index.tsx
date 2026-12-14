import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card, ProgressBar, Txt, TransactionItem } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import {
  getBudgetStatus,
  getExpenseByCategory,
  getMonthSummary,
  getRecentTransactions,
  getTodaySpend,
  type BudgetStatus,
  type CategoryTotal,
  type MonthSummary,
  type TransactionRow,
} from '@/db/queries';
import { getInsights } from '@/db/insights';
import { collectDetected } from '@/lib/detect/collect';
import type { Insight } from '@/lib/insights';
import { formatMoney, monthKey, toISODate } from '@/lib/money';
import { processDueRecurring } from '@/lib/recurring';

export default function Home() {
  const db = useSQLiteContext();
  const [summary, setSummary] = useState<MonthSummary>({ expense: 0, income: 0 });
  const [today, setToday] = useState(0);
  const [cats, setCats] = useState<CategoryTotal[]>([]);
  const [recent, setRecent] = useState<TransactionRow[]>([]);
  const [budget, setBudget] = useState<BudgetStatus | null>(null);
  const [detected, setDetected] = useState(0);
  const [topInsight, setTopInsight] = useState<Insight | null>(null);

  const load = useCallback(() => {
    const m = monthKey();
    // Log any recurring entries that came due, then read fresh totals.
    processDueRecurring(db)
      .then(() =>
        Promise.all([
          getMonthSummary(db, m),
          getTodaySpend(db, toISODate()),
          getExpenseByCategory(db, m),
          getRecentTransactions(db, 5),
          getBudgetStatus(db, m),
          collectDetected(db),
          getInsights(db, toISODate()),
        ]),
      )
      .then(([s, t, c, r, b, d, insights]) => {
        setTopInsight(insights.find((i) => i.tone === 'warn') ?? null);
        setSummary(s);
        setToday(t);
        setCats(c);
        setRecent(r);
        setBudget(b.find((x) => x.category_id === null) ?? null);
        setDetected(d);
      });
  }, [db]);

  // Reload whenever the tab gains focus (e.g. after saving from the add modal)…
  useFocusEffect(load);

  // …and when the app is brought back to the front, which does not count as a focus change.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && load());
    return () => sub.remove();
  }, [load]);

  const balance = summary.income - summary.expense;
  const monthName = new Date().toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['top']}>
      <ScrollView contentContainerStyle={styles.body}>
        <Txt dim>{monthName}</Txt>
        <Card style={{ gap: 4 }}>
          <Txt dim style={{ fontSize: 13 }}>Balance this month</Txt>
          <Text style={[styles.big, { color: balance < 0 ? Colors.expense : Colors.text }]}>{formatMoney(balance)}</Text>
          <View style={styles.row}>
            <View>
              <Txt dim style={{ fontSize: 12 }}>Income</Txt>
              <Txt style={{ color: Colors.income, fontWeight: '700' }}>{formatMoney(summary.income)}</Txt>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Txt dim style={{ fontSize: 12 }}>Spent</Txt>
              <Txt style={{ color: Colors.expense, fontWeight: '700' }}>{formatMoney(summary.expense)}</Txt>
            </View>
          </View>
        </Card>

        {detected > 0 && (
          <Pressable onPress={() => router.push('/detected')}>
            <Card style={[styles.row, { borderColor: Colors.accent, borderWidth: 1 }]}>
              <View style={{ flex: 1 }}>
                <Txt style={{ fontWeight: '700' }}>
                  {detected === 1 ? '1 payment detected' : `${detected} payments detected`}
                </Txt>
                <Txt dim style={{ fontSize: 12 }}>Tap to review and add them</Txt>
              </View>
              <Txt style={{ color: Colors.accent, fontWeight: '800' }}>Review ›</Txt>
            </Card>
          </Pressable>
        )}

        {topInsight && (
          <Pressable onPress={() => router.push('/insights')}>
            <Card style={{ gap: 4, borderLeftWidth: 4, borderLeftColor: Colors.expense }}>
              <Txt style={{ fontWeight: '700' }}>{topInsight.title}</Txt>
              <Txt dim style={{ fontSize: 12 }}>Tap for more insights</Txt>
            </Card>
          </Pressable>
        )}

        <Card style={styles.row}>
          <Txt dim>Spent today</Txt>
          <Txt style={{ fontWeight: '700' }}>{formatMoney(today)}</Txt>
        </Card>

        {budget && (
          <Card style={{ gap: 8 }}>
            <View style={styles.row}>
              <Txt dim>Monthly budget</Txt>
              <Txt dim>{formatMoney(budget.spent)} / {formatMoney(budget.amount)}</Txt>
            </View>
            <ProgressBar ratio={budget.spent / budget.amount} />
          </Card>
        )}

        <Card style={{ gap: 4 }}>
          {([
            ['🏦 Accounts', '/accounts'],
            ['💡 Insights', '/insights'],
            ['📊 Reports', '/reports'],
            ['🎯 Savings goals', '/goals'],
            ['🤝 Split bills', '/split'],
            ['🔁 Recurring', '/recurring'],
          ] as const).map(([label, href]) => (
            <Pressable key={href} onPress={() => router.push(href)} style={[styles.row, { paddingVertical: 8 }]}>
              <Txt>{label}</Txt>
              <Txt dim>›</Txt>
            </Pressable>
          ))}
        </Card>

        <Txt style={styles.heading}>Where it went</Txt>
        <Card style={{ gap: 12 }}>
          {cats.length === 0 && <Txt dim>No expenses yet this month.</Txt>}
          {cats.map((c) => (
            <View key={c.id} style={{ gap: 4 }}>
              <View style={styles.row}>
                <Txt>{c.icon} {c.name}</Txt>
                <Txt dim>{formatMoney(c.total)}</Txt>
              </View>
              <View style={styles.track}>
                <View style={[styles.fill, { width: `${Math.max(4, (c.total / summary.expense) * 100)}%`, backgroundColor: c.color }]} />
              </View>
            </View>
          ))}
        </Card>

        <Txt style={styles.heading}>Recent</Txt>
        <Card>
          {recent.length === 0 && <Txt dim>Tap + to add your first transaction.</Txt>}
          {recent.map((t) => (
            <TransactionItem key={t.id} tx={t} />
          ))}
        </Card>
      </ScrollView>

      <Pressable style={styles.fab} onPress={() => router.push('/add')} accessibilityLabel="Add transaction">
        <Text style={{ fontSize: 32, color: '#0B0B0F', marginTop: -2 }}>+</Text>
      </Pressable>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  body: { padding: Spacing.md, gap: Spacing.md, paddingBottom: 160 },
  big: { fontSize: 36, fontWeight: '800', color: Colors.text },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  heading: { fontSize: 18, fontWeight: '700', marginTop: Spacing.sm },
  track: { height: 6, borderRadius: 3, backgroundColor: Colors.cardAlt, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3 },
  fab: {
    position: 'absolute',
    right: Spacing.lg,
    bottom: 110,
    width: 60,
    height: 60,
    borderRadius: Radius.pill,
    backgroundColor: Colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
  },
});
