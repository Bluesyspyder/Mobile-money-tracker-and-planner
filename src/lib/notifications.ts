import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';

import { getRecurringList } from '@/db/queries';
import { formatMoney } from '@/lib/money';
import { getSettings } from '@/lib/settings';

const CHANNEL = 'reminders';
const DAILY_ID = 'daily-reminder';
const BILL_PREFIX = 'bill-';
const BILL_HORIZON_DAYS = 14;

/** Call once at startup so notifications are shown even while the app is open. */
export function configureNotifications() {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

async function ensureChannel() {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: 'Reminders',
      importance: AndroidImportance.DEFAULT,
    });
  }
}

/** Asks for notification permission (Android 13+ shows a prompt only after a channel exists). */
export async function requestNotificationPermission(): Promise<boolean> {
  await ensureChannel();
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  return (await Notifications.requestPermissionsAsync()).granted;
}

/** (Re)schedules or cancels the "log your spending" reminder. */
export async function applyDailyReminder(enabled: boolean, hour: number): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(DAILY_ID);
  if (!enabled) return;
  await ensureChannel();
  await Notifications.scheduleNotificationAsync({
    identifier: DAILY_ID,
    content: {
      title: 'Log today’s spending',
      body: 'Take ten seconds to add what you spent today.',
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour, minute: 0, channelId: CHANNEL },
  });
}

/**
 * Schedules a 9:00 reminder the day before each recurring expense is due (or on the day itself
 * if that is already too late). Re-run whenever the app opens, since due dates move forward.
 */
export async function syncBillReminders(db: SQLiteDatabase): Promise<void> {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    scheduled
      .filter((n) => n.identifier.startsWith(BILL_PREFIX))
      .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)),
  );
  if (!getSettings().billReminders) return;

  await ensureChannel();
  const now = Date.now();
  const horizon = now + BILL_HORIZON_DAYS * 86_400_000;
  for (const rule of await getRecurringList(db)) {
    if (rule.type !== 'expense') continue;
    const [y, m, d] = rule.next_run_date.split('-').map(Number);
    const dayBefore = new Date(y, m - 1, d - 1, 9, 0);
    const dueDay = new Date(y, m - 1, d, 9, 0);
    const when = dayBefore.getTime() > now ? dayBefore : dueDay;
    if (when.getTime() <= now || when.getTime() > horizon) continue;

    await Notifications.scheduleNotificationAsync({
      identifier: `${BILL_PREFIX}${rule.id}-${rule.next_run_date}`,
      content: {
        title: `${rule.category_icon} ${rule.note || rule.category_name} due ${when === dueDay ? 'today' : 'tomorrow'}`,
        body: `${formatMoney(rule.amount)} from ${rule.account_name}`,
      },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: when, channelId: CHANNEL },
    });
  }
}

/** Fires one notification immediately (used by the "Send test" button). */
export async function sendTestNotification(): Promise<void> {
  await ensureChannel();
  await Notifications.scheduleNotificationAsync({
    content: { title: 'Money Manager', body: 'Reminders are working.' },
    trigger: null,
  });
}
