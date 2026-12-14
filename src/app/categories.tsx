import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Card, Txt } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { getAllCategories, type Category, type TxType } from '@/db/queries';

type Row = Category & { archived: number };

export default function Categories() {
  const db = useSQLiteContext();
  const [rows, setRows] = useState<Row[]>([]);
  useFocusEffect(
    useCallback(() => {
      getAllCategories(db).then(setRows);
    }, [db]),
  );

  const edit = (id: string, type?: TxType) =>
    router.push({ pathname: '/category-edit', params: type ? { id, type } : { id } });

  const section = (title: string, type: TxType) => {
    const list = rows.filter((r) => r.type === type);
    return (
      <>
        <View style={styles.headRow}>
          <Txt style={styles.heading}>{title}</Txt>
          <Pressable onPress={() => edit('new', type)} hitSlop={10}>
            <Txt style={{ color: Colors.accent, fontWeight: '800' }}>+ Add</Txt>
          </Pressable>
        </View>
        <Card style={{ gap: 2 }}>
          {list.map((c) => (
            <Pressable key={c.id} onPress={() => edit(String(c.id))} style={[styles.row, c.archived === 1 && { opacity: 0.5 }]}>
              <View style={[styles.icon, { backgroundColor: c.color + '33' }]}>
                <Text style={{ fontSize: 18 }}>{c.icon}</Text>
              </View>
              <Txt style={{ flex: 1 }}>{c.name}</Txt>
              {c.archived === 1 && <Txt dim style={{ fontSize: 12 }}>archived</Txt>}
              <Txt dim>›</Txt>
            </Pressable>
          ))}
        </Card>
      </>
    );
  };

  return (
    <ScrollView contentContainerStyle={styles.body}>
      {section('Expense categories', 'expense')}
      {section('Income categories', 'income')}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { padding: Spacing.md, gap: Spacing.sm, paddingBottom: 60 },
  headRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: Spacing.sm },
  heading: { fontSize: 18, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  icon: { width: 36, height: 36, borderRadius: Radius.sm, alignItems: 'center', justifyContent: 'center' },
});
