import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import * as LocalAuthentication from 'expo-local-authentication';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Card, Txt } from '@/components/ui';
import { Colors, Spacing } from '@/constants/theme';
import { isAppLockEnabled, setAppLockEnabled } from '@/lib/app-lock';
import { restoreBackup, shareBackup, shareCsv } from '@/lib/backup';
import { isEncryptedBackup } from '@/lib/backup-crypto';

function Row({ title, subtitle, onPress }: { title: string; subtitle: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.row}>
      <View style={{ flex: 1 }}>
        <Txt style={{ fontWeight: '600' }}>{title}</Txt>
        <Txt dim style={{ fontSize: 12 }}>{subtitle}</Txt>
      </View>
      <Txt dim>›</Txt>
    </Pressable>
  );
}

export default function Settings() {
  const db = useSQLiteContext();
  const [lock, setLock] = useState(false);

  useEffect(() => {
    isAppLockEnabled().then(setLock);
  }, []);

  async function toggleLock(on: boolean) {
    if (on) {
      const result = await LocalAuthentication.authenticateAsync({ promptMessage: 'Confirm to turn on app lock' });
      if (!result.success) {
        if (result.error === 'not_enrolled') {
          Alert.alert('No screen lock set up', 'Add a fingerprint or PIN in your phone settings first.');
        }
        return;
      }
    }
    await setAppLockEnabled(on);
    setLock(on);
  }

  const run = (fn: () => Promise<void>) => fn().catch((e: Error) => Alert.alert('Something went wrong', e.message));

  async function restore() {
    const picked = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
    if (picked.canceled) return;
    const text = await new File(picked.assets[0].uri).text();
    if (isEncryptedBackup(text)) {
      Alert.alert('This backup is encrypted', 'Restore it from “Encrypted backup & restore”, where you can enter its passphrase.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Open', onPress: () => router.push('/backup') },
      ]);
      return;
    }
    Alert.alert(
      'Replace all data?',
      'Restoring deletes everything currently in the app and replaces it with the backup. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Restore',
          style: 'destructive',
          onPress: () =>
            run(async () => {
              const count = await restoreBackup(db, text);
              Alert.alert('Backup restored', `${count} transactions loaded.`);
            }),
        },
      ],
    );
  }

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['top']}>
      <ScrollView contentContainerStyle={styles.body}>
        <Txt style={styles.title}>Settings</Txt>

        <Txt dim style={styles.section}>Security</Txt>
        <Card style={styles.row}>
          <View style={{ flex: 1 }}>
            <Txt style={{ fontWeight: '600' }}>App lock</Txt>
            <Txt dim style={{ fontSize: 12 }}>Ask for fingerprint / PIN when opening the app</Txt>
          </View>
          <Switch value={lock} onValueChange={toggleLock} trackColor={{ true: Colors.accent }} />
        </Card>

        <Txt dim style={styles.section}>Data</Txt>
        <Card style={{ gap: 4 }}>
          <Row title="Accounts & balances" subtitle="Cash, UPI, bank, card and transfers" onPress={() => router.push('/accounts')} />
          <Row title="Categories" subtitle="Add, rename or archive" onPress={() => router.push('/categories')} />
          <Row title="Reminders" subtitle="Daily nudge and upcoming bills" onPress={() => router.push('/reminders')} />
          <Row title="Payment detection" subtitle="Add GPay, PhonePe and bank payments in one tap" onPress={() => router.push('/detection')} />
          <Row title="Cloud sync" subtitle="Back up and sync across devices" onPress={() => router.push('/sync')} />
          <Row title="Recurring entries" subtitle="Rent, subscriptions, salary" onPress={() => router.push('/recurring')} />
          <Row title="Export to CSV" subtitle="Open in Excel or Google Sheets" onPress={() => run(() => shareCsv(db))} />
          <Row title="Encrypted backup & restore" subtitle="Locked with a passphrase, safe to store anywhere" onPress={() => router.push('/backup')} />
          <Row title="Back up data (unencrypted)" subtitle="Plain JSON file; anyone with it can read it" onPress={() => run(() => shareBackup(db))} />
          <Row title="Restore from backup" subtitle="Replaces everything in the app" onPress={() => run(restore)} />
        </Card>

        <Txt dim style={styles.footer}>
          All data stays on this phone. Back up regularly, because uninstalling the app deletes it.
        </Txt>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  body: { padding: Spacing.md, gap: Spacing.sm, paddingBottom: 120 },
  title: { fontSize: 28, fontWeight: '800' },
  section: { marginTop: Spacing.sm, fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  footer: { fontSize: 12, textAlign: 'center', marginTop: Spacing.md },
});
