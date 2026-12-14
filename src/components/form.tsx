import { Pressable, StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { Txt } from '@/components/ui';
import { Colors, PALETTE, Radius, Spacing } from '@/constants/theme';

/** Dark rounded text field with a small label above it. */
export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Txt dim style={{ fontSize: 13 }}>{label}</Txt>
      <TextInput placeholderTextColor={Colors.textDim} style={styles.input} {...props} />
    </View>
  );
}

export function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <View style={{ gap: 6 }}>
      <Txt dim style={{ fontSize: 13 }}>Colour</Txt>
      <View style={styles.swatches}>
        {PALETTE.map((c) => (
          <Pressable
            key={c}
            onPress={() => onChange(c)}
            accessibilityLabel={`Colour ${c}`}
            style={[styles.swatch, { backgroundColor: c }, value === c && styles.swatchOn]}
          />
        ))}
      </View>
    </View>
  );
}

export function PrimaryButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} style={[styles.primary, disabled && { opacity: 0.5 }]}>
      <Txt style={{ color: '#0B0B0F', fontWeight: '800', fontSize: 16 }}>{label}</Txt>
    </Pressable>
  );
}

export function DangerLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={{ alignItems: 'center', paddingVertical: 14 }}>
      <Txt style={{ color: Colors.expense, fontWeight: '700' }}>{label}</Txt>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  input: {
    backgroundColor: Colors.card,
    color: Colors.text,
    borderRadius: Radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
  },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  swatch: { width: 34, height: 34, borderRadius: 17, borderWidth: 2, borderColor: 'transparent' },
  swatchOn: { borderColor: Colors.text },
  primary: {
    marginTop: Spacing.md,
    alignItems: 'center',
    paddingVertical: 16,
    borderRadius: Radius.pill,
    backgroundColor: Colors.accent,
  },
});
