import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Card, Txt } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { requestNotificationPermission } from '@/lib/notifications';
import {
  isDetectionAvailable,
  isListenerEnabled,
  openAppSettings,
  openListenerSettings,
} from '../../modules/money-notifications';

const MONITORED = ['Google Pay', 'PhonePe', 'Paytm', 'BHIM', 'Messages (bank SMS)'];

function Step({ n, title, body, action, onPress }: { n: number; title: string; body: string; action: string; onPress: () => void }) {
  return (
    <Card style={{ gap: 8 }}>
      <View style={styles.stepHead}>
        <View style={styles.badge}>
          <Txt style={{ color: '#0B0B0F', fontWeight: '800', fontSize: 13 }}>{n}</Txt>
        </View>
        <Txt style={{ fontWeight: '700', flex: 1 }}>{title}</Txt>
      </View>
      <Txt dim style={{ fontSize: 13 }}>{body}</Txt>
      <Pressable onPress={onPress} style={styles.stepBtn}>
        <Txt style={{ color: Colors.accent, fontWeight: '800' }}>{action}</Txt>
      </Pressable>
    </Card>
  );
}

export default function Detection() {
  const [enabled, setEnabled] = useState(isListenerEnabled());

  // The user leaves for system settings and comes back: re-check when the app is active again.
  const refresh = useCallback(() => setEnabled(isListenerEnabled()), []);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refresh());
    return () => sub.remove();
  }, [refresh]);

  async function allowAlerts() {
    const ok = await requestNotificationPermission();
    if (!ok) Alert.alert('Notifications are off', 'Allow notifications for Money Manager in your phone settings to get “Payment detected” alerts.');
  }

  if (!isDetectionAvailable) {
    return (
      <ScrollView contentContainerStyle={styles.body}>
        <Card style={{ gap: 6 }}>
          <Txt style={{ fontWeight: '700' }}>Not available in this build</Txt>
          <Txt dim>
            Payment detection needs the installed Money Manager app (a development or release build). It does not work
            inside Expo Go.
          </Txt>
        </Card>
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.body}>
      <Card style={styles.status}>
        <View style={[styles.dot, { backgroundColor: enabled ? Colors.income : Colors.expense }]} />
        <View style={{ flex: 1 }}>
          <Txt style={{ fontWeight: '700' }}>{enabled ? 'Detection is on' : 'Detection is off'}</Txt>
          <Txt dim style={{ fontSize: 12 }}>
            {enabled ? 'Payments will appear in your inbox.' : 'Follow the steps below to switch it on.'}
          </Txt>
        </View>
        {enabled && (
          <Pressable onPress={() => router.push('/detected')}>
            <Txt style={{ color: Colors.accent, fontWeight: '800' }}>Inbox ›</Txt>
          </Pressable>
        )}
      </Card>

      <Step
        n={1}
        title="Allow restricted settings"
        body={
          'Android blocks apps installed outside the Play Store from reading notifications. Open App info, tap the ⋮ menu at the top right, and choose “Allow restricted settings”. (If you do not see that menu, skip to step 2.)'
        }
        action="Open App info"
        onPress={openAppSettings}
      />
      <Step
        n={2}
        title="Turn on notification access"
        body="Find Money Manager in the list and switch it on. This is what lets the app see payment alerts."
        action="Open notification access"
        onPress={openListenerSettings}
      />
      <Step
        n={3}
        title="Allow alerts from this app"
        body="So Money Manager can tell you “Payment detected” when something needs your review."
        action="Allow notifications"
        onPress={allowAlerts}
      />

      <Card style={{ gap: 6 }}>
        <Txt style={{ fontWeight: '700' }}>What it looks at</Txt>
        <Txt dim style={{ fontSize: 13 }}>Only notifications from: {MONITORED.join(', ')}.</Txt>
        <Txt dim style={{ fontSize: 13 }}>
          Everything else is ignored, even though the permission is broad. A message must contain an amount and a word
          like “paid” or “debited” to be kept. OTPs, failed payments and requests are skipped.
        </Txt>
        <Txt dim style={{ fontSize: 13 }}>
          Nothing is added without your tap, and the message text is erased as soon as you accept or dismiss it. It
          never leaves your phone, and it is not included in cloud sync or backups.
        </Txt>
      </Card>

      <Txt dim style={styles.note}>
        On realme phones, also set Money Manager to “No restrictions” in Battery settings and allow auto-launch, or the
        system may stop listening in the background.
      </Txt>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { padding: Spacing.md, gap: Spacing.sm },
  status: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  stepHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  badge: { width: 24, height: 24, borderRadius: 12, backgroundColor: Colors.accent, alignItems: 'center', justifyContent: 'center' },
  stepBtn: { alignItems: 'center', paddingVertical: 12, borderRadius: Radius.pill, backgroundColor: Colors.cardAlt },
  note: { fontSize: 12, textAlign: 'center', marginTop: Spacing.sm },
});
