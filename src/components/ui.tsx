import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type TextProps, type ViewStyle } from 'react-native';

import { Colors, Radius, Spacing } from '@/constants/theme';
import type { TransactionRow } from '@/db/queries';
import { formatMoney } from '@/lib/money';

export function Txt({ dim, style, ...rest }: TextProps & { dim?: boolean }) {
  return <Text style={[{ color: dim ? Colors.textDim : Colors.text, fontSize: 15 }, style]} {...rest} />;
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Chip({
  label,
  selected,
  onPress,
  color,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  color?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.chip, selected && { backgroundColor: color ?? Colors.accent, borderColor: 'transparent' }]}>
      <Txt style={[{ fontSize: 14 }, selected && { color: '#0B0B0F', fontWeight: '700' }]}>{label}</Txt>
    </Pressable>
  );
}

export function TransactionItem({ tx, onLongPress }: { tx: TransactionRow; onLongPress?: () => void }) {
  const isExpense = tx.type === 'expense';
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/add', params: { id: String(tx.id) } })}
      onLongPress={onLongPress}
      style={styles.txRow}>
      <View style={[styles.txIcon, { backgroundColor: tx.category_color + '33' }]}>
        <Text style={{ fontSize: 20 }}>{tx.category_icon}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Txt style={{ fontWeight: '600' }}>{tx.note || tx.category_name}</Txt>
        <Txt dim style={{ fontSize: 12 }}>
          {tx.category_name} · {tx.account_name}
          {tx.receipt_uri || tx.receipt_path ? ' · 📎' : ''}
        </Txt>
      </View>
      <Txt style={{ fontWeight: '700', color: isExpense ? Colors.expense : Colors.income }}>
        {isExpense ? '-' : '+'}
        {formatMoney(tx.amount)}
      </Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: Colors.card, borderRadius: Radius.lg, padding: Spacing.md },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: Radius.pill,
    backgroundColor: Colors.cardAlt,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  txRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  txIcon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});

/** ratio 0..1+ ; turns amber at 80% and red at 100%. */
export function ProgressBar({ ratio }: { ratio: number }) {
  const color = ratio >= 1 ? Colors.expense : ratio >= 0.8 ? Colors.warn : Colors.accent;
  return (
    <View style={{ height: 8, borderRadius: 4, backgroundColor: Colors.cardAlt, overflow: 'hidden' }}>
      <View style={{ height: 8, borderRadius: 4, width: `${Math.min(100, Math.max(2, ratio * 100))}%`, backgroundColor: color }} />
    </View>
  );
}
