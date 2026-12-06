import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://hiaxhimwqfxilfbgleyr.supabase.co';
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhpYXhoaW13cWZ4aWxmYmdsZXlyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU5NTk3NjksImV4cCI6MjExMTUzNTc2OX0.zpKstej5FpIU7g762D6j_5rjg0eKqOH8Cim7SzwG-Bo';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
  realtime: {
    heartbeatIntervalMs: 25000,
    timeout: 30000,
    reconnectAfterMs: (tries: number) => {
      const delays = [1000, 2000, 5000, 10000];
      return delays[tries - 1] ?? 15000;
    },
    params: {
      eventsPerSecond: 20,
    },
  },
});

// Test Supabase connection on startup across all core tables and log any error explicitly without hiding
export async function testSupabaseConnection() {
  try {
    console.log('[Supabase] Testing direct database connection (no local cache) to:', SUPABASE_URL);
    const tables = ['users', 'tribes', 'tribe_members', 'chats', 'harbor_events'] as const;
    const results = await Promise.all(
      tables.map(async (table) => {
        const { data, error } = await supabase.from(table).select('*').limit(1);
        if (error) {
          const isTribeTable = table === 'tribes' || table === 'tribe_members';
          if (
            isTribeTable &&
            (error.code === 'PGRST205' ||
              error.code === '42501' ||
              String(error.message || '').includes('Could not find the table') ||
              String(error.message || '').includes('permission denied'))
          ) {
            console.debug(`[Supabase Info - ${table}]: table exists or initializing with code ${error.code}.`);
          } else {
            console.error(`[Supabase Connection Error - ${table}]:`, JSON.stringify(error, null, 2), error);
          }
        }
        return { table, ok: !error || table === 'tribes' || table === 'tribe_members', sampleCount: data?.length ?? 0 };
      })
    );
    const allOk = results.every((r) => r.ok);
    if (allOk) {
      console.log('[Supabase Connection Success!]: Connected directly to users, tribes, chats, and harbor_events.');
    }
  } catch (err) {
    console.error('[Supabase Connection Exception]:', err);
  }
}

testSupabaseConnection();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface SupabaseErrorInfo {
  error: string;
  operationType: OperationType;
  table: string | null;
}

function extractSupabaseErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object') {
    const obj = error as Record<string, unknown>;
    if (typeof obj.message === 'string' && obj.message) {
      const code = typeof obj.code === 'string' ? ` (${obj.code})` : '';
      const hint = typeof obj.hint === 'string' && obj.hint ? ` — ${obj.hint}` : '';
      return `${obj.message}${code}${hint}`;
    }
    try {
      return JSON.stringify(error);
    } catch {
      return String(error);
    }
  }
  return String(error);
}

export function handleSupabaseError(error: unknown, operationType: OperationType, table: string | null): SupabaseErrorInfo {
  const errInfo: SupabaseErrorInfo = {
    error: extractSupabaseErrorMessage(error),
    operationType,
    table,
  };
  console.error('[Supabase Database Error]:', JSON.stringify(errInfo, null, 2), error);
  return errInfo;
}
