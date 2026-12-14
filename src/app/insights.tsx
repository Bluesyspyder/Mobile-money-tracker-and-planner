import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Card, Txt } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { getInsights, loadInsightInput } from '@/db/insights';
import { buildSummaryRequest, type StoredSummary } from '@/lib/ai-summary';
import { getStoredSummary, requestSummary } from '@/lib/ai-summary-client';
import type { Insight } from '@/lib/insights';
import { toISODate } from '@/lib/money';
import { getSettings, updateSettings } from '@/lib/settings';
import { isSyncConfigured, supabase } from '@/lib/supabase';

const TONE_COLOR = { warn: Colors.expense, good: Colors.income, info: Colors.accent } as const;

const CONSENT_TITLE = 'Send this month’s totals to Claude?';
const CONSENT_BODY =
  'Only totals are sent: spending per category per month (with the category names) and your monthly budget, through your own Supabase project to Claude, which writes the summary.\n\n' +
  'Notes, merchants, receipts and individual transactions stay on your phone. You can ask for up to 10 summaries a day.';

export default function Insights() {
  const db = useSQLiteContext();
  const [items, setItems] = useState<Insight[] | null>(null);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [summary, setSummary] = useState<StoredSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      const today = toISODate();
      getInsights(db, today).then(setItems);
      setSummary(getStoredSummary(today.slice(0, 7)));
      supabase?.auth.getSession().then(({ data }) => setSignedIn(Boolean(data.session)));
    }, [db]),
  );

  const generate = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const input = await loadInsightInput(db, toISODate());
      setSummary(await requestSummary(buildSummaryRequest(input)));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }, [db]);

  const onSummarise = () => {
    if (getSettings().aiConsent) {
      void generate();
      return;
    }
    Alert.alert(CONSENT_TITLE, CONSENT_BODY, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Allow and summarise',
        onPress: () => {
          updateSettings({ aiConsent: true });
          void generate();
        },
      },
    ]);
  };

  return (
    <ScrollView contentContainerStyle={styles.body}>
      {items?.length === 0 && (
        <Card style={{ gap: 6 }}>
          <Txt style={{ fontWeight: '700' }}>Nothing to flag yet</Txt>
          <Txt dim>
            Insights appear as you log more. After a few days you will see how the month is pacing; after a couple of months,
            unusual spending and repeating charges.
          </Txt>
        </Card>
      )}

      {items?.map((i) => (
        <Card key={i.id} style={[styles.card, { borderLeftColor: TONE_COLOR[i.tone] }]}>
          <Txt style={{ fontWeight: '700' }}>{i.title}</Txt>
          <Txt dim style={{ fontSize: 13 }}>{i.detail}</Txt>
          {i.addRecurring && (
            <Pressable
              onPress={() => router.push({ pathname: '/add', params: i.addRecurring })}
              style={styles.action}>
              <Txt style={{ color: Colors.accent, fontWeight: '800' }}>Add as recurring</Txt>
            </Pressable>
          )}
        </Card>
      ))}

      <Card style={{ gap: 8 }}>
        <Txt style={{ fontWeight: '700' }}>Written summary (optional)</Txt>

        {summary && (
          <>
            <Txt selectable>{summary.text}</Txt>
            <Txt dim style={{ fontSize: 12 }}>Written {new Date(summary.at).toLocaleString()} by Claude</Txt>
          </>
        )}

        {!isSyncConfigured ? (
          <Txt dim style={{ fontSize: 13 }}>Needs cloud sync to be set up first (see Settings → Cloud sync).</Txt>
        ) : signedIn === false ? (
          <>
            <Txt dim style={{ fontSize: 13 }}>Sign in under Cloud sync to ask Claude for a written summary.</Txt>
            <Pressable onPress={() => router.push('/sync')} style={styles.action}>
              <Txt style={{ color: Colors.accent, fontWeight: '800' }}>Open cloud sync</Txt>
            </Pressable>
          </>
        ) : (
          <Pressable onPress={onSummarise} disabled={busy || signedIn === null} style={[styles.action, busy && { opacity: 0.6 }]}>
            {busy ? (
              <ActivityIndicator color={Colors.accent} />
            ) : (
              <Txt style={{ color: Colors.accent, fontWeight: '800' }}>{summary ? 'Write a new summary' : 'Summarise this month'}</Txt>
            )}
          </Pressable>
        )}

        {error && <Txt style={{ color: Colors.expense, fontSize: 13 }}>{error}</Txt>}
        <Txt dim style={{ fontSize: 12 }}>
          Sends only monthly totals per category (no notes, merchants or photos) to Claude through your Supabase project, and only when you press the button.
        </Txt>
      </Card>

      <View style={{ marginTop: Spacing.sm }}>
        <Txt dim style={styles.note}>The cards above are worked out on your phone from your own entries. Nothing is sent anywhere unless you ask for a written summary.</Txt>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { padding: Spacing.md, gap: Spacing.sm, paddingBottom: 60 },
  card: { gap: 6, borderLeftWidth: 4 },
  action: { alignSelf: 'flex-start', paddingVertical: 8, paddingHorizontal: 16, borderRadius: Radius.pill, backgroundColor: Colors.cardAlt, marginTop: 4 },
  note: { fontSize: 12, textAlign: 'center' },
});
