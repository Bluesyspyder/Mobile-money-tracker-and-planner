import * as SecureStore from 'expo-secure-store';

const KEY = 'app_lock_enabled';

export async function isAppLockEnabled(): Promise<boolean> {
  return (await SecureStore.getItemAsync(KEY)) === '1';
}

export async function setAppLockEnabled(on: boolean): Promise<void> {
  if (on) await SecureStore.setItemAsync(KEY, '1');
  else await SecureStore.deleteItemAsync(KEY);
}
