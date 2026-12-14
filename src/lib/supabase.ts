import 'react-native-url-polyfill/auto';
import 'expo-sqlite/localStorage/install';

import { createClient } from '@supabase/supabase-js';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

/** True once the Supabase project URL + publishable key are provided in `.env.local`. */
export const isSyncConfigured = Boolean(url && publishableKey);

/**
 * The publishable key is designed to be public: what protects the data is Row Level Security
 * on the server (see supabase/schema.sql), not secrecy of this key. Never put the secret /
 * service-role key in the app.
 */
export const supabase = isSyncConfigured
  ? createClient(url!, publishableKey!, {
      auth: {
        storage: localStorage, // from expo-sqlite's localStorage polyfill
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false, // native app: there is no URL to read a session from
      },
    })
  : null;
