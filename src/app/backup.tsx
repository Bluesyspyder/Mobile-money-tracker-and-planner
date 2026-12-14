import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, ScrollView, StyleSheet } from 'react-native';

import { Field, PrimaryButton } from '@/components/form';
import { Card, Txt } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { openBackupText, restoreBackup, shareEncryptedBackup } from '@/lib/backup';
import { checkPassphrase, isEncryptedBackup } from '@/lib/backup-crypto';
import { refreshWidget } from '@/lib/widget';

export default function EncryptedBackup() {
  const db = useSQLiteContext();
  const [pass, setPass] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<{ text: string; encrypted: boolean; name: string } | null>(null);
  const [restorePass, setRestorePass] = useState('');

  async function create() {
    const problem = checkPassphrase(pass);
    if (problem) return Alert.alert('Choose a stronger passphrase', problem);
    if (pass !== confirm) return Alert.alert('The passphrases do not match', 'Type the same passphrase in both boxes.');
    setBusy(true);
    try {
      await shareEncryptedBackup(db, pass);
      setPass('');
      setConfirm('');
    } catch (e) {
      Alert.alert('Could not create the backup', (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function choose() {
    const result = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
    if (result.canceled) return;
    const asset = result.assets[0];
    try {
      const text = await new File(asset.uri).text();
      setPicked({ text, encrypted: isEncryptedBackup(text), name: asset.name });
      setRestorePass('');
    } catch (e) {
      Alert.alert('Could not read that file', (e as Error).message);
    }
  }

  async function unlockAndRestore() {
    if (!picked) return;
    setBusy(true);
    let plain: string;
    try {
      plain = await openBackupText(picked.text, restorePass);
    } catch (e) {
      setBusy(false);
      return Alert.alert('Could not open the backup', (e as Error).message);
    }
    setBusy(false);
    Alert.alert(
      'Replace all data?',
      'Restoring deletes everything currently in the app and replaces it with this backup. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Restore',
          style: 'destructive',
          onPress: async () => {
            try {
              const count = await restoreBackup(db, plain);
              refreshWidget(db);
              Alert.alert('Backup restored', `${count} transactions loaded.`, [{ text: 'OK', onPress: () => router.back() }]);
            } catch (e) {
              Alert.alert('Could not restore', (e as Error).message);
            }
          },
        },
      ],
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      <Card style={{ gap: 10 }}>
        <Txt style={{ fontWeight: '700' }}>Create an encrypted backup</Txt>
        <Txt dim style={{ fontSize: 13 }}>
          Locks your data with a passphrase before it leaves the app, so it is safe to put in Drive, email or WhatsApp.
          Nobody can open it without the passphrase, and we cannot recover it for you. If you forget it, the backup is gone.
        </Txt>
        <Field label="Passphrase" value={pass} onChangeText={setPass} secureTextEntry autoCapitalize="none" autoCorrect={false} placeholder="At least 8 characters" />
        <Field label="Repeat passphrase" value={confirm} onChangeText={setConfirm} secureTextEntry autoCapitalize="none" autoCorrect={false} />
        <PrimaryButton label={busy ? 'Working…' : 'Encrypt and save'} onPress={create} disabled={busy} />
        <Txt dim style={{ fontSize: 12 }}>Encrypting takes a few seconds on purpose: it makes guessing the passphrase slow.</Txt>
      </Card>

      <Card style={{ gap: 10 }}>
        <Txt style={{ fontWeight: '700' }}>Restore from a backup</Txt>
        <Txt dim style={{ fontSize: 13 }}>Works with encrypted backups and with the plain ones from “Back up data”.</Txt>
        <PrimaryButton label="Choose backup file" onPress={choose} disabled={busy} />
        {picked && (
          <>
            <Txt dim style={{ fontSize: 12 }}>
              {picked.name} · {picked.encrypted ? 'encrypted' : 'not encrypted'}
            </Txt>
            {picked.encrypted && (
              <Field label="Passphrase" value={restorePass} onChangeText={setRestorePass} secureTextEntry autoCapitalize="none" autoCorrect={false} />
            )}
            <PrimaryButton
              label={busy ? 'Unlocking…' : picked.encrypted ? 'Unlock and restore' : 'Restore'}
              onPress={unlockAndRestore}
              disabled={busy || (picked.encrypted && restorePass.length === 0)}
            />
          </>
        )}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { padding: Spacing.md, gap: Spacing.md, paddingBottom: 60 },
});
