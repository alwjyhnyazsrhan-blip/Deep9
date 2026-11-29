import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://hiaxhimwqfxilfbgleyr.supabase.co';
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhpYXhoaW13cWZ4aWxmYmdsZXlyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU5NTk3NjksImV4cCI6MjExMTUzNTc2OX0.zpKstej5FpIU7g762D6j_5rjg0eKqOH8Cim7SzwG-Bo';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
  },
  realtime: {
    params: {
      eventsPerSecond: 10,
    },
  },
});

// Test Supabase connection on startup and log any error explicitly without hiding
export async function testSupabaseConnection() {
  try {
    console.log('[Supabase] Testing primary database connection to:', SUPABASE_URL);
    const { data, error } = await supabase.from('users').select('id').limit(1);
    if (error) {
      console.error('[Supabase Connection Error]:', JSON.stringify(error, null, 2));
    } else {
      console.log('[Supabase Connection Success!]: Connected to Supabase primary database successfully. Sample:', data);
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

export function handleSupabaseError(error: unknown, operationType: OperationType, table: string | null): SupabaseErrorInfo {
  const errInfo: SupabaseErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    table,
  };
  console.error('[Supabase Database Error]:', JSON.stringify(errInfo, null, 2), error);
  return errInfo;
}
