import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { supabase } from '@/lib/supabase';
import { syncNow } from '@/lib/sync/engine';

const MIN_GAP_MS = 60_000;

/** Renders nothing. Syncs (if signed in) when the app opens or returns to the foreground. */
export function AutoSync() {
  const db = useSQLiteContext();
  const lastTry = useRef(0);

  useEffect(() => {
    const client = supabase;
    if (!client) return;

    const onActive = async () => {
      client.auth.startAutoRefresh(); // keep the login token fresh only while the app is visible
      const { data } = await client.auth.getSession();
      if (!data.session || Date.now() - lastTry.current < MIN_GAP_MS) return;
      lastTry.current = Date.now();
      // Silent on purpose: failures (e.g. no signal) show up when the user taps "Sync now".
      syncNow(db).catch(() => {});
    };

    onActive();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') onActive();
      else client.auth.stopAutoRefresh();
    });
    return () => {
      sub.remove();
      client.auth.stopAutoRefresh();
    };
  }, [db]);

  return null;
}
