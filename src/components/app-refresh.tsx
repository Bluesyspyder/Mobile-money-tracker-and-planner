import { useSQLiteContext } from 'expo-sqlite';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { collectDetected } from '@/lib/detect/collect';
import { syncBillReminders } from '@/lib/notifications';
import { refreshWidget } from '@/lib/widget';

/**
 * Renders nothing. Whenever the app opens or resumes it keeps the home-screen widget and bill reminders
 * current, and files any payments the notification listener spotted while the app was closed.
 */
export function AppRefresh() {
  const db = useSQLiteContext();

  useEffect(() => {
    const run = () => {
      refreshWidget(db);
      syncBillReminders(db).catch(() => {});
      collectDetected(db).catch(() => {});
    };
    run();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') run();
    });
    return () => sub.remove();
  }, [db]);

  return null;
}
