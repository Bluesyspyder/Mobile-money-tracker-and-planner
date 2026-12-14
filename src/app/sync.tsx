import type { Session } from '@supabase/supabase-js';
import { useSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, Share, StyleSheet, TextInput, View } from 'react-native';

import { Card, Txt } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { getLastSync, syncNow } from '@/lib/sync/engine';
import {
  createHousehold,
  createInvite,
  getActiveSpace,
  joinHousehold,
  leaveHousehold,
  listMembers,
  listSpaces,
  type Member,
  type SpaceInfo,
} from '@/lib/sync/spaces';
import { formatInviteCode } from '@/lib/sync/spaces-local';
import { isSyncConfigured, supabase } from '@/lib/supabase';

/** Which household (if any) this phone is syncing with, and who is in it. */
async function fetchHousehold(db: SQLiteDatabase): Promise<{ household: SpaceInfo | null; members: Member[] }> {
  try {
    const [active, spaces] = await Promise.all([getActiveSpace(db), listSpaces()]);
    const household = spaces.find((s) => s.id === active && !s.is_personal) ?? null;
    return { household, members: household ? await listMembers(household.id) : [] };
  } catch {
    // Not signed in yet, or 002_phase3.sql has not been run: the Sync button reports the real problem.
    return { household: null, members: [] };
  }
}

export default function CloudSync() {
  const db = useSQLiteContext();
  const [session, setSession] = useState<Session | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [lastSync, setLastSync] = useState<string | null>(null);
  const [household, setHousehold] = useState<SpaceInfo | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [houseName, setHouseName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [invite, setInvite] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    getLastSync(db).then(setLastSync);
  }, [db]);

  const loadHousehold = useCallback(async () => {
    const r = await fetchHousehold(db);
    setHousehold(r.household);
    setMembers(r.members);
  }, [db]);

  useEffect(() => {
    if (!session) return;
    fetchHousehold(db).then((r) => {
      setHousehold(r.household);
      setMembers(r.members);
    });
  }, [session, db]);

  async function runSync() {
    setBusy(true);
    try {
      const r = await syncNow(db);
      setLastSync(r.at);
      const photos = r.photos > 0 ? `, ${r.photos} photo${r.photos === 1 ? '' : 's'}` : '';
      const failed = r.photoFailures > 0 ? ` ${r.photoFailures} photo${r.photoFailures === 1 ? '' : 's'} could not be synced and will be retried.` : '';
      setStatus(`Downloaded ${r.pulled} change${r.pulled === 1 ? '' : 's'}, uploaded ${r.pushed}${photos}.${failed}`);
    } catch (e) {
      Alert.alert('Sync failed', (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  /** Runs a household action that changes where this phone syncs, then syncs straight away. */
  async function changeHousehold(action: () => Promise<unknown>, failTitle: string) {
    setBusy(true);
    try {
      await action();
      setInvite(null);
      await loadHousehold();
    } catch (e) {
      Alert.alert(failTitle, (e as Error).message);
      setBusy(false);
      return;
    }
    setBusy(false);
    await runSync();
    await loadHousehold();
  }

  function create() {
    if (!houseName.trim()) return Alert.alert('Name your household', 'For example “Home” or “Sharma family”.');
    Alert.alert(
      `Create “${houseName.trim()}”?`,
      'Everything on this phone is uploaded to the new household so you can share it. Bill-splitting records are not shared; they stay with your personal account.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Create', onPress: () => changeHousehold(async () => { await createHousehold(db, houseName); setHouseName(''); }, 'Could not create household') },
      ],
    );
  }

  function join() {
    if (!joinCode.trim()) return;
    Alert.alert(
      'Join this household?',
      'The data on this phone is merged with the household’s, and everyone in it will see it. You can leave later; this phone keeps its own copy.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Join', onPress: () => changeHousehold(async () => { await joinHousehold(db, joinCode); setJoinCode(''); }, 'Could not join') },
      ],
    );
  }

  async function makeInvite() {
    if (!household) return;
    try {
      const code = formatInviteCode(await createInvite(household.id));
      setInvite(code);
      await Share.share({ message: `Join my household on Money Manager. Invite code: ${code} (single use, valid for 48 hours).` });
    } catch (e) {
      Alert.alert('Could not create an invite', (e as Error).message);
    }
  }

  function leave() {
    if (!household) return;
    const last = household.member_count <= 1;
    Alert.alert(
      `Leave “${household.name}”?`,
      last
        ? 'You are the last member, so the shared copy in the cloud is deleted. This phone keeps its data.'
        : 'You stop sharing with the household. This phone keeps its data, and it goes back to syncing with your personal account.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Leave', style: 'destructive', onPress: () => changeHousehold(() => leaveHousehold(db, household.id), 'Could not leave') },
      ],
    );
  }

  async function authenticate(mode: 'in' | 'up') {
    if (!supabase) return;
    if (!email.trim() || password.length < 6) {
      return Alert.alert('Check your details', 'Enter your email and a password of at least 6 characters.');
    }
    setBusy(true);
    try {
      const creds = { email: email.trim(), password };
      const { data, error } =
        mode === 'in' ? await supabase.auth.signInWithPassword(creds) : await supabase.auth.signUp(creds);
      if (error) throw error;
      setPassword('');
      if (!data.session) {
        Alert.alert('Check your email', 'Confirm your address from the email we sent, then sign in.');
        return;
      }
    } catch (e) {
      Alert.alert(mode === 'in' ? 'Could not sign in' : 'Could not create account', (e as Error).message);
      return;
    } finally {
      setBusy(false);
    }
    await runSync(); // first sync right after signing in
  }

  if (!isSyncConfigured) {
    return (
      <ScrollView contentContainerStyle={styles.body}>
        <Card style={{ gap: 8 }}>
          <Txt style={{ fontWeight: '700' }}>Cloud sync is not set up yet</Txt>
          <Txt dim>
            1. Create a free project at supabase.com.{'\n'}
            2. In its SQL Editor, run supabase/schema.sql and then supabase/002_phase3.sql from this project.{'\n'}
            3. Copy the Project URL and publishable key into a file named .env.local in the project folder:
          </Txt>
          <Txt style={styles.code}>
            EXPO_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co{'\n'}
            EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_…
          </Txt>
          <Txt dim>4. Rebuild the app. This screen then lets you sign in.</Txt>
        </Card>
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      {session ? (
        <>
          <Card style={{ gap: 4 }}>
            <Txt dim style={{ fontSize: 12 }}>Signed in as</Txt>
            <Txt style={{ fontWeight: '700' }}>{session.user.email}</Txt>
            <Txt dim style={{ fontSize: 12, marginTop: 8 }}>
              {lastSync ? `Last synced ${new Date(lastSync).toLocaleString('en-IN')}` : 'Not synced yet'}
            </Txt>
            {status && <Txt style={{ fontSize: 12, color: Colors.accent }}>{status}</Txt>}
          </Card>
          <Pressable onPress={runSync} disabled={busy} style={[styles.primary, busy && { opacity: 0.5 }]}>
            <Txt style={styles.primaryText}>{busy ? 'Syncing…' : 'Sync now'}</Txt>
          </Pressable>

          <Card style={{ gap: 10 }}>
            <Txt style={{ fontWeight: '700' }}>Household</Txt>
            {household ? (
              <>
                <Txt>Sharing with “{household.name}”</Txt>
                {members.map((m) => (
                  <View key={m.user_id} style={styles.memberRow}>
                    <Txt style={{ flex: 1 }}>{m.email}{m.user_id === session.user.id ? ' (you)' : ''}</Txt>
                    <Txt dim style={{ fontSize: 12 }}>{m.role === 'owner' ? 'Owner' : 'Member'}</Txt>
                  </View>
                ))}
                {invite && (
                  <View style={styles.codeBox}>
                    <Txt dim style={{ fontSize: 12 }}>Invite code (single use, 48 hours)</Txt>
                    <Txt selectable style={{ fontSize: 22, fontWeight: '800', letterSpacing: 2 }}>{invite}</Txt>
                  </View>
                )}
                <Pressable onPress={makeInvite} disabled={busy} style={styles.chipBtn}>
                  <Txt style={{ color: Colors.accent, fontWeight: '800' }}>Invite someone</Txt>
                </Pressable>
                <Pressable onPress={leave} disabled={busy} style={styles.secondary}>
                  <Txt style={{ color: Colors.expense, fontWeight: '700' }}>Leave household</Txt>
                </Pressable>
              </>
            ) : (
              <>
                <Txt dim style={{ fontSize: 13 }}>
                  Share budgets, accounts and spending with a partner or family. Everyone in a household sees and can edit the same data.
                  Bill-splitting records stay private.
                </Txt>
                <TextInput value={houseName} onChangeText={setHouseName} placeholder="Name a new household" placeholderTextColor={Colors.textDim} style={styles.input} />
                <Pressable onPress={create} disabled={busy} style={styles.chipBtn}>
                  <Txt style={{ color: Colors.accent, fontWeight: '800' }}>Create household</Txt>
                </Pressable>
                <TextInput
                  value={joinCode}
                  onChangeText={setJoinCode}
                  placeholder="…or enter an invite code"
                  placeholderTextColor={Colors.textDim}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  style={styles.input}
                />
                <Pressable onPress={join} disabled={busy} style={styles.chipBtn}>
                  <Txt style={{ color: Colors.accent, fontWeight: '800' }}>Join household</Txt>
                </Pressable>
              </>
            )}
          </Card>

          <Pressable onPress={() => supabase?.auth.signOut()} style={styles.secondary}>
            <Txt style={{ color: Colors.expense, fontWeight: '700' }}>Sign out</Txt>
          </Pressable>
          <Txt dim style={styles.note}>
            Your data stays on this phone and is copied to your private cloud account, receipt photos included.
          </Txt>
        </>
      ) : (
        <>
          <Txt dim>Sign in to keep your data backed up and in step across devices.</Txt>
          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder="Email"
            placeholderTextColor={Colors.textDim}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            style={styles.input}
          />
          <TextInput
            value={password}
            onChangeText={setPassword}
            placeholder="Password (6+ characters)"
            placeholderTextColor={Colors.textDim}
            secureTextEntry
            autoCapitalize="none"
            style={styles.input}
          />
          <Pressable onPress={() => authenticate('in')} disabled={busy} style={[styles.primary, busy && { opacity: 0.5 }]}>
            <Txt style={styles.primaryText}>Sign in</Txt>
          </Pressable>
          <Pressable onPress={() => authenticate('up')} disabled={busy} style={styles.secondary}>
            <Txt style={{ color: Colors.accent, fontWeight: '700' }}>Create account</Txt>
          </Pressable>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { padding: Spacing.md, gap: Spacing.sm },
  input: {
    backgroundColor: Colors.card,
    color: Colors.text,
    borderRadius: Radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
  },
  primary: { alignItems: 'center', paddingVertical: 16, borderRadius: Radius.pill, backgroundColor: Colors.accent },
  primaryText: { color: '#0B0B0F', fontWeight: '800', fontSize: 16 },
  secondary: { alignItems: 'center', paddingVertical: 14 },
  chipBtn: { alignItems: 'center', paddingVertical: 12, borderRadius: Radius.pill, backgroundColor: Colors.cardAlt },
  memberRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  codeBox: { gap: 2, alignItems: 'center', padding: 12, borderRadius: Radius.md, backgroundColor: Colors.cardAlt },
  note: { fontSize: 12, textAlign: 'center', marginTop: Spacing.sm },
  code: { fontSize: 12, backgroundColor: Colors.cardAlt, padding: 10, borderRadius: Radius.sm },
});
