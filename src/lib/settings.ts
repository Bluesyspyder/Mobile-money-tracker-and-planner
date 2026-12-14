import Storage from 'expo-sqlite/kv-store';

/** Small on-device preferences. Kept outside the main database so restoring a backup or switching sync accounts never resets them. */
export type Settings = {
  dailyReminder: boolean;
  reminderHour: number; // 0-23, local time
  billReminders: boolean;
  /** The user has read what the optional AI summary sends and agreed to it. */
  aiConsent: boolean;
};

const KEY = 'settings_v1';
const DEFAULTS: Settings = { dailyReminder: false, reminderHour: 21, billReminders: false, aiConsent: false };

export function getSettings(): Settings {
  try {
    const raw = Storage.getItemSync(KEY);
    return raw ? { ...DEFAULTS, ...JSON.parse(raw) } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}

export function updateSettings(patch: Partial<Settings>): Settings {
  const next = { ...getSettings(), ...patch };
  Storage.setItemSync(KEY, JSON.stringify(next));
  return next;
}
