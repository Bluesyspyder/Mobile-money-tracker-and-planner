import { Stack } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';

import { AppRefresh } from '@/components/app-refresh';
import { AutoSync } from '@/components/auto-sync';
import { LockGate } from '@/components/lock-gate';
import { Colors } from '@/constants/theme';
import { DATABASE_NAME, migrateDbIfNeeded } from '@/db/schema';
import { configureNotifications } from '@/lib/notifications';

configureNotifications();

const header = { headerStyle: { backgroundColor: Colors.card }, headerTintColor: Colors.text };

export default function RootLayout() {
  return (
    <SQLiteProvider databaseName={DATABASE_NAME} onInit={migrateDbIfNeeded}>
      <StatusBar style="light" />
      <AutoSync />
      <AppRefresh />
      <LockGate>
        <Stack screenOptions={{ contentStyle: { backgroundColor: Colors.bg } }}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="add" options={{ presentation: 'modal', title: 'New transaction', ...header }} />
          <Stack.Screen name="budget-edit" options={{ presentation: 'modal', ...header }} />
          <Stack.Screen name="recurring" options={{ title: 'Recurring', ...header }} />
          <Stack.Screen name="sync" options={{ title: 'Cloud sync', ...header }} />
          <Stack.Screen name="accounts" options={{ title: 'Accounts', ...header }} />
          <Stack.Screen name="account-edit" options={{ presentation: 'modal', ...header }} />
          <Stack.Screen name="transfer" options={{ presentation: 'modal', title: 'Transfer', ...header }} />
          <Stack.Screen name="categories" options={{ title: 'Categories', ...header }} />
          <Stack.Screen name="category-edit" options={{ presentation: 'modal', ...header }} />
          <Stack.Screen name="reminders" options={{ title: 'Reminders', ...header }} />
          <Stack.Screen name="backup" options={{ title: 'Encrypted backup', ...header }} />
          <Stack.Screen name="insights" options={{ title: 'Insights', ...header }} />
          <Stack.Screen name="split" options={{ title: 'Split bills', ...header }} />
          <Stack.Screen name="split-add" options={{ presentation: 'modal', title: 'Split an expense', ...header }} />
          <Stack.Screen name="person" options={{ title: 'Person', ...header }} />
          <Stack.Screen name="detected" options={{ title: 'Detected payments', ...header }} />
          <Stack.Screen name="detection" options={{ title: 'Payment detection', ...header }} />
          <Stack.Screen name="reports" options={{ title: 'Reports', ...header }} />
          <Stack.Screen name="goals" options={{ title: 'Savings goals', ...header }} />
          <Stack.Screen name="goal-edit" options={{ presentation: 'modal', ...header }} />
          <Stack.Screen name="receipt" options={{ presentation: 'modal', title: 'Receipt', ...header }} />
        </Stack>
      </LockGate>
    </SQLiteProvider>
  );
}
