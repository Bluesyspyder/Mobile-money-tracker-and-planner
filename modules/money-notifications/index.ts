import { requireNativeModule } from 'expo';

export type QueuedNotification = { package: string; title: string; text: string; postTime: number };

type Native = {
  isListenerEnabled(): boolean;
  openListenerSettings(): void;
  openAppSettings(): void;
  drainQueue(): string;
};

// Null in Expo Go, on non-Android, or in a build made before this module existed: callers must cope.
const native: Native | null = (() => {
  try {
    return requireNativeModule<Native>('MoneyNotifications');
  } catch {
    return null;
  }
})();

export const isDetectionAvailable = native !== null;
export const isListenerEnabled = (): boolean => native?.isListenerEnabled() ?? false;
export const openListenerSettings = () => native?.openListenerSettings();
export const openAppSettings = () => native?.openAppSettings();

/** Everything the listener queued since last time (and clears it). */
export function drainQueue(): QueuedNotification[] {
  if (!native) return [];
  try {
    return JSON.parse(native.drainQueue()) as QueuedNotification[];
  } catch {
    return [];
  }
}
