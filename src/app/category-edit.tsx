import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet } from 'react-native';

import { ColorPicker, DangerLink, Field, PrimaryButton } from '@/components/form';
import { PALETTE, Spacing } from '@/constants/theme';
import { getCategoryById, saveCategory, setCategoryArchived, type TxType } from '@/db/queries';

export default function CategoryEdit() {
  const db = useSQLiteContext();
  const { id, type: typeParam } = useLocalSearchParams<{ id: string; type?: TxType }>();
  const categoryId = id === 'new' ? null : Number(id);

  const [type, setType] = useState<TxType>(typeParam === 'income' ? 'income' : 'expense');
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('🏷️');
  const [color, setColor] = useState<string>(PALETTE[0]);
  const [archived, setArchived] = useState(false);

  useEffect(() => {
    if (categoryId === null) return;
    getCategoryById(db, categoryId).then((c) => {
      if (!c) return;
      setType(c.type);
      setName(c.name);
      setIcon(c.icon);
      setColor(c.color);
      setArchived(c.archived === 1);
    });
  }, [db, categoryId]);

  async function save() {
    if (!name.trim()) return Alert.alert('Give the category a name');
    if (!icon.trim()) return Alert.alert('Pick an emoji for the category');
    await saveCategory(db, { id: categoryId, name: name.trim(), type, icon: icon.trim(), color });
    router.back();
  }

  async function toggleArchive() {
    await setCategoryArchived(db, categoryId!, !archived);
    router.back();
  }

  return (
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      <Stack.Screen
        options={{
          title: categoryId === null ? `New ${type} category` : 'Edit category',
        }}
      />
      <Field label="Name" value={name} onChangeText={setName} placeholder="e.g. Pets" />
      <Field label="Emoji" value={icon} onChangeText={setIcon} maxLength={4} />
      <ColorPicker value={color} onChange={setColor} />
      <PrimaryButton label="Save category" onPress={save} />
      {categoryId !== null && (
        <DangerLink
          label={archived ? 'Restore category' : 'Archive category'}
          onPress={() =>
            archived
              ? toggleArchive()
              : Alert.alert('Archive this category?', 'Existing transactions keep it. It just stops appearing when you add new ones.', [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Archive', style: 'destructive', onPress: toggleArchive },
                ])
          }
        />
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({ body: { padding: Spacing.md, gap: Spacing.md, paddingBottom: 60 } });
