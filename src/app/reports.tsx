import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { Card, Txt } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import { getCategoryComparison, getMonthlyTotals, type CategoryComparison, type MonthTotals } from '@/db/queries';
import { formatMoney, monthKey, shiftMonth } from '@/lib/money';

const MONTHS = 6;
const BAR_AREA = 120;

const shortMonth = (key: string) =>
  new Date(`${key}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short' });

export default function Reports() {
  const db = useSQLiteContext();
  const [totals, setTotals] = useState<MonthTotals[]>([]);
  const [cats, setCats] = useState<CategoryComparison[]>([]);

  const thisMonth = monthKey();
  const lastMonth = shiftMonth(thisMonth, -1);

  useFocusEffect(
    useCallback(() => {
      const cur = monthKey();
      Promise.all([
        getMonthlyTotals(db, shiftMonth(cur, -(MONTHS - 1))),
        getCategoryComparison(db, cur, shiftMonth(cur, -1)),
      ]).then(([t, c]) => {
        setTotals(t);
        setCats(c);
      });
    }, [db]),
  );

  // Always show MONTHS columns, even for months with no activity.
  const months = Array.from({ length: MONTHS }, (_, i) => shiftMonth(thisMonth, i - (MONTHS - 1)));
  const rows = months.map((m) => totals.find((t) => t.month === m) ?? { month: m, expense: 0, income: 0 });
  const max = Math.max(1, ...rows.flatMap((r) => [r.expense, r.income]));
  const spentNow = rows[rows.length - 1].expense;
  const spentPrev = rows[rows.length - 2].expense;
  const diff = spentNow - spentPrev;

  return (
    <ScrollView contentContainerStyle={styles.body}>
      <Card style={{ gap: 4 }}>
        <Txt dim style={{ fontSize: 13 }}>Spent this month vs last month</Txt>
        <Txt style={styles.big}>{formatMoney(spentNow)}</Txt>
        <Txt style={{ color: diff > 0 ? Colors.expense : Colors.income, fontWeight: '600' }}>
          {spentPrev === 0 && spentNow === 0
            ? 'No spending recorded yet'
            : diff === 0
              ? 'Same as last month'
              : `${formatMoney(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than last month (${formatMoney(spentPrev)})`}
        </Txt>
      </Card>

      <Txt style={styles.heading}>Last {MONTHS} months</Txt>
      <Card>
        <View style={styles.chart}>
          {rows.map((r) => (
            <View key={r.month} style={styles.col}>
              <View style={styles.bars}>
                <View style={[styles.bar, { height: Math.max(2, (r.income / max) * BAR_AREA), backgroundColor: Colors.income }]} />
                <View style={[styles.bar, { height: Math.max(2, (r.expense / max) * BAR_AREA), backgroundColor: Colors.expense }]} />
              </View>
              <Txt dim style={{ fontSize: 11 }}>{shortMonth(r.month)}</Txt>
            </View>
          ))}
        </View>
        <View style={styles.legend}>
          <Txt style={{ fontSize: 12, color: Colors.income }}>■ Income</Txt>
          <Txt style={{ fontSize: 12, color: Colors.expense }}>■ Spent</Txt>
        </View>
      </Card>

      <Txt style={styles.heading}>Categories: {shortMonth(thisMonth)} vs {shortMonth(lastMonth)}</Txt>
      <Card style={{ gap: 14 }}>
        {cats.length === 0 && <Txt dim>No expenses in the last two months yet.</Txt>}
        {cats.map((c) => {
          const d = c.cur - c.prev;
          return (
            <View key={c.id} style={styles.catRow}>
              <View style={{ flex: 1 }}>
                <Txt>{c.icon} {c.name}</Txt>
                <Txt dim style={{ fontSize: 12 }}>was {formatMoney(c.prev)}</Txt>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Txt style={{ fontWeight: '700' }}>{formatMoney(c.cur)}</Txt>
                <Txt style={{ fontSize: 12, color: d > 0 ? Colors.expense : d < 0 ? Colors.income : Colors.textDim }}>
                  {d === 0 ? '—' : `${d > 0 ? '▲' : '▼'} ${formatMoney(Math.abs(d))}`}
                </Txt>
              </View>
            </View>
          );
        })}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { padding: Spacing.md, gap: Spacing.md, paddingBottom: 60 },
  big: { fontSize: 32, fontWeight: '800' },
  heading: { fontSize: 18, fontWeight: '700', marginTop: Spacing.sm },
  chart: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  col: { flex: 1, alignItems: 'center', gap: 6 },
  bars: { height: BAR_AREA, flexDirection: 'row', alignItems: 'flex-end', gap: 3 },
  bar: { width: 11, borderRadius: 3 },
  legend: { flexDirection: 'row', justifyContent: 'center', gap: 20, marginTop: Spacing.sm },
  catRow: { flexDirection: 'row', alignItems: 'center' },
});
