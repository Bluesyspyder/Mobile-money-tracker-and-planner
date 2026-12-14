import * as LocalAuthentication from 'expo-local-authentication';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Pressable, StyleSheet, View } from 'react-native';

import { Txt } from '@/components/ui';
import { Colors, Radius } from '@/constants/theme';
import { isAppLockEnabled, setAppLockEnabled } from '@/lib/app-lock';

/**
 * Keeps the app mounted but covers it with an opaque lock screen until the user
 * authenticates. Re-locks whenever the app goes to the background.
 */
export function LockGate({ children }: { children: ReactNode }) {
  const [locked, setLocked] = useState(true);
  const lockedRef = useRef(true);
  const busy = useRef(false);

  useEffect(() => {
    lockedRef.current = locked;
  }, [locked]);

  const unlock = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const result = await LocalAuthentication.authenticateAsync({ promptMessage: 'Unlock Money Manager' });
      if (result.success) {
        setLocked(false);
      } else if (result.error === 'not_enrolled') {
        // The phone no longer has any screen lock/biometrics: don't lock the user out of their data.
        await setAppLockEnabled(false);
        setLocked(false);
      }
    } finally {
      busy.current = false;
    }
  }, []);

  useEffect(() => {
    isAppLockEnabled().then((on) => (on ? unlock() : setLocked(false)));
    const sub = AppState.addEventListener('change', async (state) => {
      if (state === 'background') {
        if (await isAppLockEnabled()) setLocked(true);
      } else if (state === 'active' && lockedRef.current) {
        unlock();
      }
    });
    return () => sub.remove();
  }, [unlock]);

  return (
    <View style={{ flex: 1 }}>
      {children}
      {locked && (
        <View style={styles.overlay}>
          <Txt style={{ fontSize: 48 }}>🔒</Txt>
          <Txt style={{ fontSize: 20, fontWeight: '700' }}>Money Manager is locked</Txt>
          <Pressable style={styles.btn} onPress={unlock}>
            <Txt style={{ color: '#0B0B0F', fontWeight: '800' }}>Unlock</Txt>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: Colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    zIndex: 100,
  },
  btn: { backgroundColor: Colors.accent, paddingHorizontal: 32, paddingVertical: 14, borderRadius: Radius.pill },
});
