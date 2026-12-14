import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';

import { Card, Chip, Txt } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import {
  applyDailyReminder,
  requestNotificationPermission,
  sendTestNotification,
  syncBillReminders,
} from '@/lib/notifications';
import { getSettings, updateSettings } from '@/lib/settings';

const HOURS = [
  { hour: 8, label: '8 AM' },
  { hour: 13, label: '1 PM' },
  { hour: 20, label: '8 PM' },
  { hour: 21, label: '9 PM' },
  { hour: 22, label: '10 PM' },
];

export default function Reminders() {
  const db = useSQLiteContext();
  const [settings, setSettings] = useState(getSettings());

  async function ensurePermission(): Promise<boolean> {
    const ok = await requestNotificationPermission();
    if (!ok) {
      Alert.alert('Notifications are off', 'Allow notifications for Money Manager in your phone settings first.');
    }
    return ok;
  }

  async function toggleDaily(on: boolean) {
    if (on && !(await ensurePermission())) return;
    setSettings(updateSettings({ dailyReminder: on }));
    await applyDailyReminder(on, settings.reminderHour);
  }

  async function pickHour(hour: number) {
    setSettings(updateSettings({ reminderHour: hour }));
    if (settings.dailyReminder) await applyDailyReminder(true, hour);
  }

  async function toggleBills(on: boolean) {
    if (on && !(await ensurePermission())) return;
    setSettings(updateSettings({ billReminders: on }));
    await syncBillReminders(db);
  }

  async function test() {
    if (await ensurePermission()) await sendTestNotification();
  }

  return (
    <ScrollView contentContainerStyle={styles.body}>
      <Card style={{ gap: 12 }}>
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Txt style={{ fontWeight: '600' }}>Daily reminder</Txt>
            <Txt dim style={{ fontSize: 12 }}>A nudge to log what you spent</Txt>
          </View>
          <Switch value={settings.dailyReminder} onValueChange={toggleDaily} trackColor={{ true: Colors.accent }} />
        </View>
        {settings.dailyReminder && (
          <View style={styles.wrap}>
            {HOURS.map((h) => (
              <Chip key={h.hour} label={h.label} selected={settings.reminderHour === h.hour} onPress={() => pickHour(h.hour)} />
            ))}
          </View>
        )}
      </Card>

      <Card style={styles.row}>
        <View style={{ flex: 1 }}>
          <Txt style={{ fontWeight: '600' }}>Upcoming bills</Txt>
          <Txt dim style={{ fontSize: 12 }}>9 AM the day before a recurring expense is due</Txt>
        </View>
        <Switch value={settings.billReminders} onValueChange={toggleBills} trackColor={{ true: Colors.accent }} />
      </Card>

      <Pressable onPress={test} style={styles.test}>
        <Txt style={{ color: Colors.accent, fontWeight: '800' }}>Send a test notification</Txt>
      </Pressable>

      <Txt dim style={styles.note}>
        On realme phones, also set Money Manager to “No restrictions” in Battery settings and allow auto-launch,
        or reminders can be delayed or skipped.
      </Txt>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { padding: Spacing.md, gap: Spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  test: { alignItems: 'center', paddingVertical: 14, borderRadius: Radius.pill, backgroundColor: Colors.cardAlt },
  note: { fontSize: 12, textAlign: 'center', marginTop: Spacing.sm },
});
