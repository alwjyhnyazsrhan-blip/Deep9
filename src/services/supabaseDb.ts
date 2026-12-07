import { supabase, OperationType, handleSupabaseError } from '../supabase';
import {
  applyMonsterAttackToState,
  MonsterAttackWeaponKey,
  normalizeTribeMonster,
} from '../utils/tribeProgression';

/**
 * Generates a valid UUID v4 string (compatible with both PostgreSQL `uuid` and `text` columns).
 */
export function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Validates whether a given string is a valid UUID v4 (or valid UUID format).
 */
export function isUuid(str: unknown): boolean {
  if (typeof str !== 'string' || !str) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str.trim());
}

export function isTransientRealtimeError(err: unknown, status?: string): boolean {
  if (status === 'TIMED_OUT' || status === 'CLOSED') {
    if (!err) return true;
  }
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : err && typeof err === 'object' && typeof (err as any).message === 'string'
          ? String((err as any).message)
          : '';
  const lower = msg.toLowerCase();
  if (!lower && (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED')) {
    return true;
  }
  return (
    lower.includes('heartbeat') ||
    lower.includes('timeout') ||
    lower.includes('socket closed') ||
    lower.includes('closed') ||
    lower.includes('aborted') ||
    lower.includes('1006') ||
    lower.includes('1001') ||
    lower.includes('1000') ||
    lower.includes('transport failure') ||
    lower.includes('connection lost') ||
    lower.includes('timed_out') ||
    lower.includes('timed out') ||
    lower.includes('channel_error') ||
    lower.includes('realtime channel') ||
    lower.includes('websocket') ||
    lower.includes('network') ||
    lower.includes('42501') ||
    lower.includes('permission denied') ||
    lower.includes('pgrst205')
  );
}

// Track write timestamps originated by this browser tab per UID so our own Realtime echoes
// do not overwrite in-flight local edits or trigger redundant React re-renders.
const recentOwnUserWriteTimestamps = new Map<string, Set<string>>();

export function markOwnUserWrite(uid: string, updatedAt: string): void {
  if (!uid || !updatedAt) return;
  let set = recentOwnUserWriteTimestamps.get(uid);
  if (!set) {
    set = new Set<string>();
    recentOwnUserWriteTimestamps.set(uid, set);
  }
  set.add(updatedAt);
  setTimeout(() => {
    set?.delete(updatedAt);
    if (set && set.size === 0) {
      recentOwnUserWriteTimestamps.delete(uid);
    }
  }, 15000);
}

export function isOwnUserWriteEcho(uid: string, updatedAt?: string): boolean {
  if (!uid || !updatedAt) return false;
  return Boolean(recentOwnUserWriteTimestamps.get(uid)?.has(updatedAt));
}

export function rowToUserDoc(row: any): Record<string, any> | null {
  if (!row) return null;
  const jsonData = row.data && typeof row.data === 'object' ? { ...row.data } : {};

  const topGold = row.gold !== undefined && row.gold !== null && !isNaN(Number(row.gold)) ? Number(row.gold) : undefined;
  const topGems = row.gems !== undefined && row.gems !== null && !isNaN(Number(row.gems)) ? Number(row.gems) : undefined;
  const topLevel = row.level !== undefined && row.level !== null && !isNaN(Number(row.level)) ? Number(row.level) : undefined;
  const topName = row.name ? String(row.name) : undefined;
  const topAvatar = row.avatar ? String(row.avatar) : undefined;
  const topEmail = row.email ? String(row.email) : undefined;
  const topTribeId = row.tribe_id !== undefined ? row.tribe_id : undefined;

  const gold = topGold !== undefined ? topGold : (typeof jsonData.gold === 'number' && !isNaN(jsonData.gold) ? jsonData.gold : 0);
  const gems = topGems !== undefined ? topGems : (typeof jsonData.gems === 'number' && !isNaN(jsonData.gems) ? jsonData.gems : 0);
  const level = topLevel !== undefined ? topLevel : (typeof jsonData.level === 'number' && !isNaN(jsonData.level) ? jsonData.level : undefined);
  const username = topName !== undefined ? topName : (jsonData.username || jsonData.displayName || jsonData.name || '');
  const avatar = topAvatar !== undefined ? topAvatar : (jsonData.avatar || jsonData.photoURL || '⚓');
  const email = topEmail !== undefined ? topEmail : (jsonData.email || '');
  const tribeId = topTribeId !== undefined ? topTribeId : jsonData.tribeId;

  jsonData.gold = gold;
  jsonData.gems = gems;
  if (level !== undefined) jsonData.level = level;
  if (username) jsonData.username = username;
  if (avatar) jsonData.avatar = avatar;
  if (email) jsonData.email = email;
  if (tribeId !== undefined) jsonData.tribeId = tribeId;

  return {
    ...jsonData,
    id: String(row.id),
    userId: jsonData.userId || String(row.id),
    username,
    email: String(email).toLowerCase().trim(),
    avatar,
    gold,
    gems,
    level,
    tribeId: tribeId || '',
    updatedAt: jsonData.updatedAt || row.updated_at || new Date().toISOString(),
  };
}

export function userDocToRow(uid: string, docData: Record<string, any>): Record<string, any> {
  const nowIso = docData.updatedAt || new Date().toISOString();
  const cleanEmail = String(docData.email || '').toLowerCase().trim();
  const displayName = String(docData.username || docData.displayName || docData.name || 'قبطان').trim();
  const expVal = typeof docData.exp === 'number' ? docData.exp : 0;
  const computedLevel =
    typeof docData.level === 'number' && !isNaN(docData.level)
      ? Math.round(docData.level)
      : Math.max(1, Math.floor(Math.sqrt(Math.max(0, expVal)) / 10) + 1);

  const goldVal = docData.gold !== undefined && docData.gold !== null && !isNaN(Number(docData.gold))
    ? Math.max(0, Math.round(Number(docData.gold)))
    : 500;
  const gemsVal = docData.gems !== undefined && docData.gems !== null && !isNaN(Number(docData.gems))
    ? Math.max(0, Math.round(Number(docData.gems)))
    : 25;

  const normalizedData = {
    ...docData,
    userId: uid,
    email: cleanEmail,
    username: docData.username ?? displayName,
    gold: goldVal,
    gems: gemsVal,
    level: computedLevel,
    updatedAt: nowIso,
  };

  return {
    id: uid,
    name: displayName,
    email: cleanEmail,
    avatar: String(docData.avatar || docData.photoURL || '⚓'),
    gold: goldVal,
    gems: gemsVal,
    level: computedLevel,
    tribe_id: docData.tribeId ? String(docData.tribeId) : null,
    data: normalizedData,
    updated_at: nowIso,
  };
}

export async function getUserDoc(uid: string): Promise<Record<string, any> | null> {
  if (!uid) return null;
  const { data, error } = await supabase.from('users').select('*').eq('id', uid).maybeSingle();
  if (error) {
    handleSupabaseError(error, OperationType.GET, 'users');
    throw error;
  }
  return rowToUserDoc(data);
}

export async function findUsersByEmail(email: string, max = 10): Promise<Record<string, any>[]> {
  const cleanEmail = String(email || '').toLowerCase().trim();
  if (!cleanEmail) return [];

  const { data, error } = await supabase
    .from('users')
    .select('*')
    .eq('email', cleanEmail)
    .limit(max);

  if (error) {
    handleSupabaseError(error, OperationType.LIST, 'users');
    throw error;
  }

  let rows = data || [];
  if (rows.length === 0) {
    const { data: jsonRows, error: jsonErr } = await supabase
      .from('users')
      .select('*')
      .filter('data->>email', 'eq', cleanEmail)
      .limit(max);
    if (jsonErr) {
      handleSupabaseError(jsonErr, OperationType.LIST, 'users');
    } else if (Array.isArray(jsonRows)) {
      rows = jsonRows;
    }
  }

  return rows.map((r) => rowToUserDoc(r)).filter(Boolean) as Record<string, any>[];
}

export async function findUsersByUsername(username: string, max = 5): Promise<Record<string, any>[]> {
  const cleanName = String(username || '').trim();
  if (!cleanName) return [];

  const { data, error } = await supabase
    .from('users')
    .select('*')
    .eq('name', cleanName)
    .limit(max);

  if (error) {
    handleSupabaseError(error, OperationType.LIST, 'users');
    throw error;
  }

  let rows = data || [];
  if (rows.length === 0) {
    const { data: jsonRows, error: jsonErr } = await supabase
      .from('users')
      .select('*')
      .filter('data->>username', 'eq', cleanName)
      .limit(max);
    if (jsonErr) {
      handleSupabaseError(jsonErr, OperationType.LIST, 'users');
    } else if (Array.isArray(jsonRows)) {
      rows = jsonRows;
    }
  }

  return rows.map((r) => rowToUserDoc(r)).filter(Boolean) as Record<string, any>[];
}

export async function listAllUsers(): Promise<Record<string, any>[]> {
  const { data, error } = await supabase
    .from('users')
    .select('*')
    .order('gold', { ascending: false });

  if (error) {
    handleSupabaseError(error, OperationType.LIST, 'users');
    throw error;
  }
  return (data || []).map((r) => rowToUserDoc(r)).filter(Boolean) as Record<string, any>[];
}

/**
 * Merges `patch` into the existing `users` row in Supabase (preserving nested JSONB fields,
 * session metadata, and fulfilledPaymentIds unless explicitly overridden) and writes the updated row.
 */
export async function upsertUserDoc(
  uid: string,
  patch: Record<string, any>,
  options?: {
    fullPayload?: boolean;
    increments?: Record<string, number>;
    skipReadIfAbsent?: boolean;
    mustExist?: boolean;
  }
): Promise<Record<string, any>> {
  if (!uid) throw new Error('Missing uid for upsertUserDoc');

  let existingDoc: Record<string, any> = {};
  if (!options?.skipReadIfAbsent) {
    const { data: existingRow, error: readErr } = await supabase
      .from('users')
      .select('*')
      .eq('id', uid)
      .maybeSingle();

    if (readErr) {
      handleSupabaseError(readErr, OperationType.GET, 'users');
      throw readErr;
    }
    if (existingRow) {
      existingDoc = rowToUserDoc(existingRow) || {};
    } else if (options?.mustExist) {
      throw new Error(`[Supabase upsertUserDoc] Row for user ${uid} does not exist in public.users.`);
    }
  }

  const nowIso = patch.updatedAt || new Date().toISOString();
  const merged: Record<string, any> = {
    ...existingDoc,
    ...patch,
    userId: uid,
    updatedAt: nowIso,
  };

  if (options?.increments) {
    for (const [field, delta] of Object.entries(options.increments)) {
      const base = typeof existingDoc[field] === 'number' ? existingDoc[field] : 0;
      const nextVal = base + delta;
      merged[field] = field === 'gold' || field === 'gems' || field === 'redGems' ? Math.max(0, nextVal) : nextVal;
    }
  }

  markOwnUserWrite(uid, nowIso);
  const row = userDocToRow(uid, merged);

  const { data: savedRow, error: writeErr } = await supabase
    .from('users')
    .upsert(row, { onConflict: 'id' })
    .select('*')
    .single();

  if (writeErr) {
    handleSupabaseError(writeErr, OperationType.WRITE, 'users');
    throw writeErr;
  }

  return rowToUserDoc(savedRow) || merged;
}

export async function deleteUserDoc(uid: string): Promise<void> {
  if (!uid) return;
  const { error } = await supabase.from('users').delete().eq('id', uid);
  if (error) {
    handleSupabaseError(error, OperationType.DELETE, 'users');
    throw error;
  }
}

export function subscribeToUserDoc(
  uid: string,
  onData: (data: Record<string, any>) => void,
  onError?: (err: any) => void,
  onDelete?: () => void
): () => void {
  if (!uid) return () => {};

  let isMounted = true;
  let hadDisconnect = false;
  const channelName = `user-doc-${uid}-${Math.random().toString(36).slice(2, 8)}`;
  const channel = supabase
    .channel(channelName)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'users',
        filter: `id=eq.${uid}`,
      },
      (payload) => {
        if (!isMounted) return;
        if (payload.eventType === 'DELETE') {
          console.warn(`[Supabase UserDoc Realtime] User doc ${uid} was DELETED from database.`);
          if (onDelete) {
            onDelete();
          }
          return;
        }
        const row = payload.new as any;
        if (!row) return;
        const parsed = rowToUserDoc(row);
        if (!parsed) return;
        if (isOwnUserWriteEcho(uid, parsed.updatedAt)) {
          return;
        }
        onData(parsed);
      }
    )
    .subscribe((status, err) => {
      if (!isMounted) return;
      if (status === 'SUBSCRIBED') {
        if (hadDisconnect) {
          hadDisconnect = false;
          void getUserDoc(uid)
            .then((fresh) => {
              if (!isMounted) return;
              if (!fresh) {
                onDelete?.();
                return;
              }
              if (!isOwnUserWriteEcho(uid, fresh.updatedAt)) {
                onData(fresh);
              }
            })
            .catch((resyncErr) => {
              console.debug('[Supabase UserDoc Resync Info]:', resyncErr);
            });
        }
        return;
      }
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        hadDisconnect = true;
        console.debug(`[Supabase UserDoc Realtime Info] Status: ${status}`, err);
        if (!isTransientRealtimeError(err, status) && onError) {
          onError(err || new Error(`UserDoc realtime ${status}`));
        }
      }
    });

  return () => {
    isMounted = false;
    supabase.removeChannel(channel);
  };
}

export function subscribeToAllUsers(
  onList: (users: Record<string, any>[]) => void,
  onError?: (err: any) => void,
  onUserDeleted?: (deletedId: string) => void
): () => void {
  let isMounted = true;
  let hadDisconnect = false;
  const usersMap = new Map<string, Record<string, any>>();

  const emit = () => {
    if (!isMounted) return;
    onList(Array.from(usersMap.values()));
  };

  const loadInitial = async () => {
    try {
      const list = await listAllUsers();
      if (!isMounted) return;
      usersMap.clear();
      list.forEach((u) => {
        usersMap.set(u.id, u);
      });
      emit();
    } catch (err) {
      if (isMounted && onError) onError(err);
    }
  };

  void loadInitial();

  const channel = supabase
    .channel(`public-users-feed-${Math.random().toString(36).slice(2, 8)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'users' }, (payload) => {
      if (!isMounted) return;
      if (payload.eventType === 'DELETE') {
        const oldId = (payload.old as any)?.id;
        if (oldId) {
          usersMap.delete(String(oldId));
          if (onUserDeleted) {
            onUserDeleted(String(oldId));
          }
        }
        emit();
        return;
      }
      const parsed = rowToUserDoc(payload.new);
      if (parsed) {
        usersMap.set(parsed.id, parsed);
        emit();
      }
    })
    .subscribe((status, err) => {
      if (!isMounted) return;
      if (status === 'SUBSCRIBED') {
        if (hadDisconnect) {
          hadDisconnect = false;
          void loadInitial();
        }
        return;
      }
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        hadDisconnect = true;
        console.debug(`[Supabase Users Realtime Info] Status: ${status}`, err);
        if (!isTransientRealtimeError(err, status) && onError) {
          onError(err || new Error(`Users realtime channel ${status}`));
        }
      }
    });

  return () => {
    isMounted = false;
    supabase.removeChannel(channel);
  };
}

// ============================================================================
// TRIBES
// ============================================================================

let tribesHasTopLevelColumns: boolean | null = null;

function isMissingTribeColumnError(err: any): boolean {
  const code = String(err?.code || '').toUpperCase();
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
}

export function rowToTribe(row: any): Record<string, any> | null {
  if (!row) return null;
  const jsonData = row.data && typeof row.data === 'object' ? row.data : {};
  const resolvedId = row.id || jsonData.id || '';
  if (!resolvedId) return null;

  const members = Array.isArray(jsonData.members)
    ? jsonData.members
    : Array.isArray(row.members)
      ? row.members
      : [];

  return {
    ...jsonData,
    id: String(resolvedId),
    name: jsonData.name || row.name || 'تحالف بلا اسم',
    description: jsonData.description !== undefined ? jsonData.description : row.description || '',
    emblem: jsonData.emblem || row.badge || '🏴‍☠️',
    leaderId: jsonData.leaderId || row.leader_id || '',
    leaderName: jsonData.leaderName || 'قائد التحالف',
    level: typeof jsonData.level === 'number' ? jsonData.level : 1,
    power: typeof jsonData.power === 'number' ? jsonData.power : 0,
    donations: typeof jsonData.donations === 'number' ? jsonData.donations : 0,
    members,
    membersCount: typeof jsonData.membersCount === 'number' ? jsonData.membersCount : members.length || 1,
    createdAt: jsonData.createdAt || row.updated_at || new Date().toISOString(),
    lastUpdated: jsonData.lastUpdated || row.updated_at || new Date().toISOString(),
  };
}

export function tribeToRow(tribeObj: Record<string, any>): Record<string, any> {
  const nowIso = tribeObj.lastUpdated || tribeObj.updatedAt || new Date().toISOString();
  const rawId = String(tribeObj.id || '').trim();
  const id = isUuid(rawId) ? rawId : generateUuid();
  const members = Array.isArray(tribeObj.members) ? tribeObj.members : [];
  const requests = Array.isArray(tribeObj.requests) ? tribeObj.requests : [];
  const fullData = {
    ...tribeObj,
    id,
    members,
    membersCount: typeof tribeObj.membersCount === 'number' ? tribeObj.membersCount : members.length,
    lastUpdated: nowIso,
  };

  return {
    id,
    name: String(tribeObj.name || 'تحالف بلا اسم'),
    leader_id: String(tribeObj.leaderId || tribeObj.leader_id || ''),
    badge: String(tribeObj.emblem || tribeObj.badge || '🏴‍☠️'),
    description: String(tribeObj.description || ''),
    members,
    requests,
    data: fullData,
    updated_at: nowIso,
  };
}

function tribeToCompactRow(tribeObj: Record<string, any>): Record<string, any> {
  const full = tribeToRow(tribeObj);
  return {
    badge: full.badge,
    members: full.members,
    requests: full.requests,
    data: full.data,
    updated_at: full.updated_at,
  };
}

async function writeTribeRecord(
  tribeObj: Record<string, any>,
  operationType: OperationType
): Promise<Record<string, any>> {
  let row = tribeToRow(tribeObj);

  if (tribesHasTopLevelColumns !== false) {
    let { data, error } = await supabase.from('tribes').upsert(row, { onConflict: 'id' }).select('*').single();
    if (error && (error.code === '22P02' || String(error.message || '').includes('uuid'))) {
      // Fallback if live tribes.id column is UUID type and preferredId was non-UUID string
      row = tribeToRow({ ...tribeObj, id: generateUuid() });
      const retry = await supabase.from('tribes').upsert(row, { onConflict: 'id' }).select('*').single();
      data = retry.data;
      error = retry.error;
    }

    if (!error) {
      tribesHasTopLevelColumns = true;
      return rowToTribe(data) || row.data;
    }

    if (!isMissingTribeColumnError(error)) {
      handleSupabaseError(error, operationType, 'tribes');
      throw error;
    }

    tribesHasTopLevelColumns = false;
  }

  const compactRow = tribeToCompactRow(tribeObj);
  const targetId = String(compactRow.data?.id || tribeObj.id || '');

  if (targetId) {
    const { data: updatedRows, error: updateErr } = await supabase
      .from('tribes')
      .update(compactRow)
      .filter('data->>id', 'eq', targetId)
      .select('*');

    if (updateErr) {
      handleSupabaseError(updateErr, operationType, 'tribes');
      throw updateErr;
    }

    if (Array.isArray(updatedRows) && updatedRows.length > 0) {
      return rowToTribe(updatedRows[0]) || compactRow.data;
    }
  }

  const { data: insertedRow, error: insertErr } = await supabase
    .from('tribes')
    .insert(compactRow)
    .select('*')
    .single();

  if (insertErr) {
    handleSupabaseError(insertErr, operationType, 'tribes');
    throw insertErr;
  }

  return rowToTribe(insertedRow) || compactRow.data;
}

export async function getTribeMembersMap(): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  try {
    const { data, error } = await supabase.from('tribe_members').select('*');
    if (!error && Array.isArray(data)) {
      data.forEach((row: any) => {
        const tid = String(row.tribe_id || row.tribeId || '').trim();
        const uid = String(row.user_id || row.userId || row.id || '').trim();
        if (tid && uid) {
          const list = map.get(tid) || [];
          if (!list.includes(uid)) list.push(uid);
          map.set(tid, list);
        }
      });
    }
  } catch (err) {
    console.debug('[Supabase getTribeMembersMap Info]:', err);
  }
  return map;
}

export async function addTribeMemberInDb(
  tribeId: string,
  userId: string,
  role: string = 'member'
): Promise<void> {
  const cleanTid = String(tribeId || '').trim();
  const cleanUid = String(userId || '').trim();
  if (!cleanTid || !cleanUid) return;

  const row = {
    id: `${cleanTid}_${cleanUid}`,
    tribe_id: cleanTid,
    user_id: cleanUid,
    role,
    joined_at: new Date().toISOString(),
  };

  try {
    const { error } = await supabase.from('tribe_members').upsert(row, { onConflict: 'id' });
    if (error) {
      if (error.code === '22P02') {
        // If tribe_members.id is UUID column in Supabase
        try {
          if (isUuid(cleanTid)) {
            await supabase.from('tribe_members').delete().match({ tribe_id: cleanTid, user_id: cleanUid });
            await supabase.from('tribe_members').insert({
              id: generateUuid(),
              tribe_id: cleanTid,
              user_id: cleanUid,
              role,
              joined_at: new Date().toISOString(),
            });
          }
        } catch {}
      } else if (error.code !== '42501' && error.code !== 'PGRST205') {
        console.debug('[Supabase addTribeMemberInDb Info]:', error.message);
      }
    }
  } catch (err) {
    console.debug('[Supabase addTribeMemberInDb Error]:', err);
  }
}

export async function removeTribeMemberInDb(tribeId: string, userId: string): Promise<void> {
  const cleanTid = String(tribeId || '').trim();
  const cleanUid = String(userId || '').trim();
  if (!cleanTid || !cleanUid) return;

  try {
    const { error } = await supabase
      .from('tribe_members')
      .delete()
      .match({ tribe_id: cleanTid, user_id: cleanUid });
    if (error && error.code !== '42501' && error.code !== 'PGRST205' && error.code !== '22P02') {
      console.debug('[Supabase removeTribeMemberInDb Info]:', error.message);
    }
  } catch (err) {
    console.debug('[Supabase removeTribeMemberInDb Error]:', err);
  }
}

export async function listTribes(): Promise<Record<string, any>[]> {
  const { data, error } = await supabase.from('tribes').select('*');
  if (error) {
    if (
      error.code === 'PGRST205' ||
      error.code === '42501' ||
      String(error.message || '').includes('Could not find the table') ||
      String(error.message || '').includes('permission denied')
    ) {
      return [];
    }
    handleSupabaseError(error, OperationType.LIST, 'tribes');
    throw error;
  }

  if (!data || data.length === 0) {
    return [];
  }

  // Calculate real member counts from public.tribe_members
  const membersByTribe = await getTribeMembersMap();

  const byId = new Map<string, Record<string, any>>();
  for (const r of data) {
    const parsed = rowToTribe(r);
    if (!parsed || !parsed.id) continue;

    const dbMembers = membersByTribe.get(parsed.id);
    if (dbMembers) {
      parsed.members = dbMembers;
      parsed.membersCount = dbMembers.length;
    } else {
      const existingMembers = Array.isArray(parsed.members) ? parsed.members : [];
      parsed.members = existingMembers;
      parsed.membersCount = existingMembers.length;
    }

    const prev = byId.get(parsed.id);
    if (!prev) {
      byId.set(parsed.id, parsed);
    } else {
      const prevTime = new Date(prev.lastUpdated || 0).getTime() || 0;
      const nextTime = new Date(parsed.lastUpdated || 0).getTime() || 0;
      if (nextTime >= prevTime) {
        byId.set(parsed.id, parsed);
      }
    }
  }
  return Array.from(byId.values()).sort((a: any, b: any) => (b.power || 0) - (a.power || 0));
}

export async function getTribeDoc(tribeId: string): Promise<Record<string, any> | null> {
  if (!tribeId) return null;

  let resultTribe: Record<string, any> | null = null;

  if (tribesHasTopLevelColumns !== false && isUuid(tribeId)) {
    const { data, error } = await supabase.from('tribes').select('*').eq('id', tribeId).maybeSingle();
    if (!error) {
      tribesHasTopLevelColumns = true;
      resultTribe = rowToTribe(data);
    } else if (
      error.code === 'PGRST205' ||
      error.code === '42501' ||
      error.code === '22P02' ||
      String(error.message || '').includes('Could not find the table') ||
      String(error.message || '').includes('permission denied') ||
      String(error.message || '').includes('uuid')
    ) {
      return null;
    } else if (!isMissingTribeColumnError(error)) {
      handleSupabaseError(error, OperationType.GET, 'tribes');
      throw error;
    } else {
      tribesHasTopLevelColumns = false;
    }
  }

  if (!resultTribe) {
    const { data: jsonRows, error: jsonErr } = await supabase
      .from('tribes')
      .select('*')
      .filter('data->>id', 'eq', tribeId)
      .limit(1);

    if (jsonErr) {
      if (
        jsonErr.code === 'PGRST205' ||
        jsonErr.code === '42501' ||
        jsonErr.code === '22P02' ||
        String(jsonErr.message || '').includes('Could not find the table') ||
        String(jsonErr.message || '').includes('permission denied') ||
        String(jsonErr.message || '').includes('uuid')
      ) {
        return null;
      }
      handleSupabaseError(jsonErr, OperationType.GET, 'tribes');
      throw jsonErr;
    }
    resultTribe = Array.isArray(jsonRows) && jsonRows.length > 0 ? rowToTribe(jsonRows[0]) : null;
  }

  if (resultTribe) {
    try {
      if (isUuid(tribeId)) {
        const { data: memberRows } = await supabase
          .from('tribe_members')
          .select('user_id')
          .eq('tribe_id', tribeId);
        if (Array.isArray(memberRows) && memberRows.length > 0) {
          const uids = memberRows.map((m: any) => String(m.user_id || m.userId || '')).filter(Boolean);
          resultTribe.members = uids;
          resultTribe.membersCount = uids.length;
        }
      }
    } catch {}
  }

  return resultTribe;
}

export async function findTribeByName(name: string): Promise<Record<string, any> | null> {
  const clean = String(name || '').trim();
  if (!clean) return null;

  if (tribesHasTopLevelColumns !== false) {
    const { data, error } = await supabase.from('tribes').select('*').eq('name', clean).limit(1);
    if (!error) {
      tribesHasTopLevelColumns = true;
      return data && data.length > 0 ? rowToTribe(data[0]) : null;
    }
    if (
      error.code === 'PGRST205' ||
      error.code === '42501' ||
      String(error.message || '').includes('Could not find the table') ||
      String(error.message || '').includes('permission denied')
    ) {
      return null;
    }
    if (!isMissingTribeColumnError(error)) {
      handleSupabaseError(error, OperationType.LIST, 'tribes');
      throw error;
    }
    tribesHasTopLevelColumns = false;
  }

  const { data: jsonRows, error: jsonErr } = await supabase
    .from('tribes')
    .select('*')
    .filter('data->>name', 'eq', clean)
    .limit(1);

  if (jsonErr) {
    if (
      jsonErr.code === 'PGRST205' ||
      jsonErr.code === '42501' ||
      String(jsonErr.message || '').includes('Could not find the table') ||
      String(jsonErr.message || '').includes('permission denied')
    ) {
      return null;
    }
    handleSupabaseError(jsonErr, OperationType.LIST, 'tribes');
    throw jsonErr;
  }
  return Array.isArray(jsonRows) && jsonRows.length > 0 ? rowToTribe(jsonRows[0]) : null;
}

export async function createTribeDoc(tribeData: Record<string, any>): Promise<Record<string, any>> {
  const preferredId =
    tribeData.id && typeof tribeData.id === 'string' && isUuid(tribeData.id)
      ? tribeData.id
      : generateUuid();
  const leaderId = String(tribeData.leaderId || tribeData.leader_id || '').trim();

  // 1. Insert row into public.tribes
  const savedTribe = await writeTribeRecord({ ...tribeData, id: preferredId }, OperationType.CREATE);

  // 2. Automatically insert leader into public.tribe_members
  const tribeId = savedTribe?.id || preferredId;
  if (leaderId && tribeId) {
    await addTribeMemberInDb(tribeId, leaderId, 'leader');
  }

  return savedTribe;
}

export async function updateTribeDoc(
  tribeId: string,
  patch: Record<string, any>,
  increments?: Record<string, number>
): Promise<Record<string, any> | null> {
  if (!tribeId) return null;
  const existing = await getTribeDoc(tribeId);
  if (!existing) return null;

  const nowIso = patch.lastUpdated || new Date().toISOString();
  const merged: Record<string, any> = {
    ...existing,
    ...patch,
    id: tribeId,
    lastUpdated: nowIso,
  };

  if (increments) {
    for (const [field, delta] of Object.entries(increments)) {
      const base = typeof existing[field] === 'number' ? existing[field] : 0;
      merged[field] = Math.max(0, base + delta);
    }
  }

  return writeTribeRecord(merged, OperationType.UPDATE);
}

export async function recordTribeMonsterContributionInDb(params: {
  tribeId: string;
  attackerId: string;
  attackerName: string;
  attackerAvatar?: string;
  weaponKey: MonsterAttackWeaponKey;
  weaponLabel: string;
  damage: number;
  pointsEarned: number;
  applyHpDamage?: boolean;
  isKillOverride?: boolean;
  expectedMonsterLevel?: number;
}): Promise<Record<string, any> | null> {
  const { tribeId } = params;
  if (!tribeId) return null;

  const existing = await getTribeDoc(tribeId);
  if (!existing) return null;

  const { nextMonster } = applyMonsterAttackToState({
    rawMonster: existing.monster,
    attackerId: params.attackerId,
    attackerName: params.attackerName,
    attackerAvatar: params.attackerAvatar,
    weaponKey: params.weaponKey,
    weaponLabel: params.weaponLabel,
    damage: params.damage,
    pointsEarned: params.pointsEarned,
    applyHpDamage: params.applyHpDamage,
    isKillOverride: params.isKillOverride,
    expectedMonsterLevel: params.expectedMonsterLevel,
  });

  const nowIso = new Date().toISOString();
  const baseDonations = typeof existing.donations === 'number' ? existing.donations : 0;
  const merged: Record<string, any> = {
    ...existing,
    monster: nextMonster,
    donations: Math.max(0, baseDonations + Math.max(0, params.pointsEarned)),
    id: tribeId,
    lastUpdated: nowIso,
  };

  return writeTribeRecord(merged, OperationType.UPDATE);
}

export async function commitTribeMonsterMemberShipInDb(params: {
  tribeId: string;
  memberId: string;
  shipId: string;
  expectedMonsterLevel?: number;
}): Promise<Record<string, any> | null> {
  const tribeId = String(params.tribeId || '').trim();
  const memberId = String(params.memberId || '').trim();
  const shipId = String(params.shipId || '').trim();
  if (!tribeId || !memberId || !shipId) return null;

  const existing = await getTribeDoc(tribeId);
  if (!existing) return null;

  const monster = normalizeTribeMonster(existing.monster);
  if (typeof params.expectedMonsterLevel === 'number' && monster.level > params.expectedMonsterLevel) {
    return existing;
  }

  const currentMap = { ...(monster.currentRoundMemberShips || {}) };
  if (currentMap[memberId]) {
    return existing;
  }

  currentMap[memberId] = shipId;
  const nextMonster = {
    ...monster,
    currentRoundMemberShips: currentMap,
  };

  const nowIso = new Date().toISOString();
  const merged: Record<string, any> = {
    ...existing,
    monster: nextMonster,
    id: tribeId,
    lastUpdated: nowIso,
  };

  return writeTribeRecord(merged, OperationType.UPDATE);
}

export async function deleteTribeDoc(tribeId: string): Promise<void> {
  if (!tribeId) return;

  // 1. Delete associated tribe members from public.tribe_members
  try {
    if (isUuid(tribeId)) {
      await supabase.from('tribe_members').delete().eq('tribe_id', tribeId);
    } else {
      await supabase.from('tribe_members').delete().filter('tribe_id', 'eq', tribeId);
    }
  } catch (err: any) {
    if (err?.code !== 'PGRST205' && err?.code !== '42501' && err?.code !== '22P02') {
      console.warn('[Supabase tribe_members cleanup error]', err);
    }
  }

  // 2. Delete from public.tribes
  if (tribesHasTopLevelColumns !== false && isUuid(tribeId)) {
    const { error } = await supabase.from('tribes').delete().eq('id', tribeId);
    if (!error) {
      tribesHasTopLevelColumns = true;
      return;
    }
    if (error.code === '22P02') {
      return;
    }
    if (!isMissingTribeColumnError(error)) {
      handleSupabaseError(error, OperationType.DELETE, 'tribes');
      return;
    }
    tribesHasTopLevelColumns = false;
  }

  try {
    const { error: jsonErr } = await supabase.from('tribes').delete().filter('data->>id', 'eq', tribeId);
    if (jsonErr && jsonErr.code !== '22P02' && jsonErr.code !== 'PGRST205' && jsonErr.code !== '42501') {
      handleSupabaseError(jsonErr, OperationType.DELETE, 'tribes');
    }
  } catch {}
}

export function subscribeToTribes(
  onList: (tribes: Record<string, any>[]) => void,
  onError?: (err: any) => void
): () => void {
  let isMounted = true;
  let hadDisconnect = false;

  const emitList = async () => {
    try {
      const list = await listTribes();
      if (!isMounted) return;
      onList(list);
    } catch (err) {
      if (isMounted && onError) onError(err);
    }
  };

  void emitList();

  const channel = supabase
    .channel(`public-tribes-feed-${Math.random().toString(36).slice(2, 8)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'tribes' }, () => {
      if (!isMounted) return;
      void emitList();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'tribe_members' }, () => {
      if (!isMounted) return;
      void emitList();
    })
    .subscribe((status, err) => {
      if (!isMounted) return;
      if (status === 'SUBSCRIBED') {
        if (hadDisconnect) {
          hadDisconnect = false;
          void emitList();
        }
        return;
      }
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        hadDisconnect = true;
        console.debug(`[Supabase Tribes Realtime Info] Status: ${status}`, err);
        if (!isTransientRealtimeError(err, status) && onError) {
          onError(err || new Error(`Tribes realtime channel ${status}`));
        }
      }
    });

  return () => {
    isMounted = false;
    supabase.removeChannel(channel);
  };
}

// ============================================================================
// HARBOR EVENTS (Combat, Social, Friend Requests, Global Notifications, Tickets)
// ============================================================================

export function rowToHarborEvent(row: any): Record<string, any> | null {
  if (!row) return null;
  const jsonData = row.data && typeof row.data === 'object' ? row.data : {};
  const payloadObj =
    jsonData.payload && typeof jsonData.payload === 'object' ? jsonData.payload : jsonData;

  return {
    ...jsonData,
    id: String(row.id),
    type: row.type || jsonData.type || '',
    attackerId: jsonData.attackerId || row.attacker_id || '',
    defenderId: jsonData.defenderId || row.target_id || '',
    attackerName: jsonData.attackerName || '',
    attackerAvatar: jsonData.attackerAvatar || '⚓',
    payload: payloadObj,
    status: jsonData.status || 'PENDING',
    createdAt: jsonData.createdAt || row.created_at || row.updated_at || new Date().toISOString(),
  };
}

let harborEventsSupportsUpdatedAt = true;

function isMissingHarborColumnError(err: any, columnName = 'updated_at'): boolean {
  const code = String(err?.code || '').toUpperCase();
  const msg = String(err?.message || '').toLowerCase();
  const col = columnName.toLowerCase();
  if (code === 'PGRST204') return msg.includes(col) || msg.includes('schema cache');
  if (code === '42703') return msg.includes(col) || msg.includes('does not exist');
  return msg.includes(col) && (msg.includes('schema cache') || msg.includes('does not exist'));
}

export async function insertHarborEvent(params: {
  id?: string;
  type: string;
  attackerId?: string;
  attackerName?: string;
  attackerAvatar?: string;
  defenderId?: string;
  payload?: Record<string, any>;
  status?: string;
  extra?: Record<string, any>;
}): Promise<{ id: string; event: Record<string, any> }> {
  const eventId = params.id || generateUuid();
  const nowIso = new Date().toISOString();

  const fullData: Record<string, any> = {
    ...(params.extra || {}),
    type: params.type,
    attackerId: params.attackerId || '',
    attackerName: params.attackerName || '',
    attackerAvatar: params.attackerAvatar || '⚓',
    defenderId: params.defenderId || '',
    payload: params.payload || {},
    status: params.status || 'PENDING',
    createdAt: nowIso,
  };

  const baseRow: Record<string, any> = {
    id: eventId,
    type: params.type,
    attacker_id: params.attackerId || null,
    target_id: params.defenderId || null,
    data: fullData,
  };

  const rowToInsert: Record<string, any> = harborEventsSupportsUpdatedAt
    ? { ...baseRow, updated_at: nowIso }
    : baseRow;

  let { data, error } = await supabase
    .from('harbor_events')
    .insert([rowToInsert])
    .select('*')
    .single();

  if (error && harborEventsSupportsUpdatedAt && isMissingHarborColumnError(error, 'updated_at')) {
    harborEventsSupportsUpdatedAt = false;
    const retry = await supabase
      .from('harbor_events')
      .insert([baseRow])
      .select('*')
      .single();
    data = retry.data;
    error = retry.error;
  }

  if (error) {
    handleSupabaseError(error, OperationType.CREATE, 'harbor_events');
    throw error;
  }

  return {
    id: String(data?.id || eventId),
    event: rowToHarborEvent(data) || { id: eventId, ...fullData },
  };
}

export async function updateHarborEvent(eventId: string, patch: Record<string, any>): Promise<void> {
  if (!eventId) return;
  const { data: existing, error: readErr } = await supabase
    .from('harbor_events')
    .select('*')
    .eq('id', eventId)
    .maybeSingle();

  if (readErr) {
    handleSupabaseError(readErr, OperationType.GET, 'harbor_events');
    throw readErr;
  }
  if (!existing) return;

  const existingData = existing.data && typeof existing.data === 'object' ? existing.data : {};
  const nextData = {
    ...existingData,
    ...patch,
  };

  const { error: updErr } = await supabase
    .from('harbor_events')
    .update({ data: nextData })
    .eq('id', eventId);

  if (updErr) {
    handleSupabaseError(updErr, OperationType.UPDATE, 'harbor_events');
    throw updErr;
  }
}

export async function deleteHarborEvent(eventId: string): Promise<void> {
  if (!eventId) return;
  const { error } = await supabase.from('harbor_events').delete().eq('id', eventId);
  if (error) {
    handleSupabaseError(error, OperationType.DELETE, 'harbor_events');
    throw error;
  }
}

async function safeSelectHarborEvents(
  buildQuery: (withOrder: boolean) => any
): Promise<Record<string, any>[]> {
  let { data, error } = await buildQuery(harborEventsSupportsUpdatedAt);
  if (error && harborEventsSupportsUpdatedAt && isMissingHarborColumnError(error, 'updated_at')) {
    harborEventsSupportsUpdatedAt = false;
    const retry = await buildQuery(false);
    data = retry.data;
    error = retry.error;
  }
  if (error) {
    handleSupabaseError(error, OperationType.LIST, 'harbor_events');
    throw error;
  }
  const mapped = (data || []).map((r: any) => rowToHarborEvent(r)).filter(Boolean) as Record<string, any>[];
  mapped.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  return mapped;
}

export async function listHarborEventsByDefender(
  defenderIds: string[],
  limitCount = 30
): Promise<Record<string, any>[]> {
  const cleanIds = Array.from(new Set(defenderIds.filter(Boolean)));
  if (cleanIds.length === 0) return [];

  return safeSelectHarborEvents((withOrder) => {
    let q = supabase.from('harbor_events').select('*').in('target_id', cleanIds);
    if (withOrder) q = q.order('updated_at', { ascending: false });
    return q.limit(limitCount);
  });
}

export async function listHarborEventsByAttacker(
  attackerId: string,
  limitCount = 30
): Promise<Record<string, any>[]> {
  if (!attackerId) return [];

  return safeSelectHarborEvents((withOrder) => {
    let q = supabase.from('harbor_events').select('*').eq('attacker_id', attackerId);
    if (withOrder) q = q.order('updated_at', { ascending: false });
    return q.limit(limitCount);
  });
}

export async function listHarborEventsByTypes(
  types: string[],
  limitCount = 25
): Promise<Record<string, any>[]> {
  if (!types || types.length === 0) return [];

  return safeSelectHarborEvents((withOrder) => {
    let q = supabase.from('harbor_events').select('*').in('type', types);
    if (withOrder) q = q.order('updated_at', { ascending: false });
    return q.limit(limitCount);
  });
}

interface HarborEventsSubscriber {
  id: string;
  channelName: string;
  onChange: (eventType: 'INSERT' | 'UPDATE' | 'DELETE', ev: Record<string, any> | null, rawRow?: any) => void;
  onError?: (err: any) => void;
  onReconnect?: () => void;
}

const harborEventsSubscribers = new Map<string, HarborEventsSubscriber>();
let harborEventsChannel: ReturnType<typeof supabase.channel> | null = null;
let harborEventsHadDisconnect = false;
let harborEventsChannelSeq = 0;

function ensureHarborEventsChannel() {
  if (harborEventsChannel) return;
  harborEventsHadDisconnect = false;
  harborEventsChannelSeq += 1;
  const activeChannel = supabase
    .channel(`harbor-events-hub-${harborEventsChannelSeq}-${Math.random().toString(36).slice(2, 8)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'harbor_events' }, (payload) => {
      if (harborEventsSubscribers.size === 0) return;
      if (payload.eventType === 'DELETE') {
        harborEventsSubscribers.forEach((sub) => {
          try {
            sub.onChange('DELETE', null, payload.old);
          } catch (cbErr) {
            console.error(`[Supabase HarborEvents Listener Error] (${sub.channelName}):`, cbErr);
          }
        });
        return;
      }
      const ev = rowToHarborEvent(payload.new);
      harborEventsSubscribers.forEach((sub) => {
        try {
          sub.onChange(payload.eventType as 'INSERT' | 'UPDATE', ev, payload.new);
        } catch (cbErr) {
          console.error(`[Supabase HarborEvents Listener Error] (${sub.channelName}):`, cbErr);
        }
      });
    })
    .subscribe((status, err) => {
      if (harborEventsChannel !== activeChannel) return;
      if (status === 'SUBSCRIBED') {
        if (harborEventsHadDisconnect) {
          harborEventsHadDisconnect = false;
          harborEventsSubscribers.forEach((sub) => {
            try {
              sub.onReconnect?.();
            } catch (reconnectErr) {
              console.debug(`[Supabase HarborEvents Reconnect Info] (${sub.channelName}):`, reconnectErr);
            }
          });
        }
        return;
      }
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        harborEventsHadDisconnect = true;
        console.debug(`[Supabase HarborEvents Realtime Info] Status: ${status}`, err);
        if (!isTransientRealtimeError(err, status)) {
          harborEventsSubscribers.forEach((sub) => {
            sub.onError?.(err || new Error(`HarborEvents realtime ${status}`));
          });
        }
      }
    });
  harborEventsChannel = activeChannel;
}

export function subscribeToHarborEvents(
  channelName: string,
  onChange: (eventType: 'INSERT' | 'UPDATE' | 'DELETE', ev: Record<string, any> | null, rawRow?: any) => void,
  onError?: (err: any) => void,
  onReconnect?: () => void
): () => void {
  const subId = `${channelName}-${Math.random().toString(36).slice(2, 10)}`;
  harborEventsSubscribers.set(subId, {
    id: subId,
    channelName,
    onChange,
    onError,
    onReconnect,
  });
  ensureHarborEventsChannel();

  return () => {
    harborEventsSubscribers.delete(subId);
    if (harborEventsSubscribers.size === 0 && harborEventsChannel) {
      const ch = harborEventsChannel;
      harborEventsChannel = null;
      harborEventsHadDisconnect = false;
      supabase.removeChannel(ch);
    }
  };
}

// ============================================================================
// CHATS
// ============================================================================

export async function insertChatMessage(params: {
  userId: string;
  userName: string;
  userAvatar: string;
  message: string;
  channel?: string;
  createdAt?: string;
}) {
  const nowIso = params.createdAt || new Date().toISOString();
  const chatId = generateUuid();
  const { data, error } = await supabase
    .from('chats')
    .insert([
      {
        id: chatId,
        user_id: params.userId,
        user_name: params.userName,
        user_avatar: params.userAvatar,
        message: params.message,
        channel: params.channel || 'global',
        created_at: nowIso,
      },
    ])
    .select()
    .single();

  if (error) {
    console.error('[Supabase Chat Insert Error]:', error);
    throw error;
  }

  return data;
}

interface ChatsSubscriber {
  id: string;
  channelName: string;
  onChange: (eventType: 'INSERT' | 'UPDATE' | 'DELETE', newRow: any, oldRow?: any) => void;
  onError?: (err: any) => void;
  onReconnect?: () => void;
}

const chatsSubscribers = new Map<string, ChatsSubscriber>();
let chatsChannel: ReturnType<typeof supabase.channel> | null = null;
let chatsHadDisconnect = false;
let chatsChannelSeq = 0;

function ensureChatsChannel() {
  if (chatsChannel) return;
  chatsHadDisconnect = false;
  chatsChannelSeq += 1;
  const activeChannel = supabase
    .channel(`chats-hub-${chatsChannelSeq}-${Math.random().toString(36).slice(2, 8)}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'chats' }, (payload) => {
      if (chatsSubscribers.size === 0) return;
      chatsSubscribers.forEach((sub) => {
        try {
          sub.onChange(payload.eventType as 'INSERT' | 'UPDATE' | 'DELETE', payload.new, payload.old);
        } catch (cbErr) {
          console.error(`[Supabase Chats Listener Error] (${sub.channelName}):`, cbErr);
        }
      });
    })
    .subscribe((status, err) => {
      if (chatsChannel !== activeChannel) return;
      if (status === 'SUBSCRIBED') {
        if (chatsHadDisconnect) {
          chatsHadDisconnect = false;
          chatsSubscribers.forEach((sub) => {
            try {
              sub.onReconnect?.();
            } catch (reconnectErr) {
              console.debug(`[Supabase Chats Reconnect Info] (${sub.channelName}):`, reconnectErr);
            }
          });
        }
        return;
      }
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        chatsHadDisconnect = true;
        console.debug(`[Supabase Chats Realtime Info] Status: ${status}`, err);
        if (!isTransientRealtimeError(err, status)) {
          chatsSubscribers.forEach((sub) => {
            sub.onError?.(err || new Error(`Chats realtime ${status}`));
          });
        }
      }
    });
  chatsChannel = activeChannel;
}

export function subscribeToChats(
  channelName: string,
  onChange: (eventType: 'INSERT' | 'UPDATE' | 'DELETE', newRow: any, oldRow?: any) => void,
  onError?: (err: any) => void,
  onReconnect?: () => void
): () => void {
  const subId = `${channelName}-${Math.random().toString(36).slice(2, 10)}`;
  chatsSubscribers.set(subId, {
    id: subId,
    channelName,
    onChange,
    onError,
    onReconnect,
  });
  ensureChatsChannel();

  return () => {
    chatsSubscribers.delete(subId);
    if (chatsSubscribers.size === 0 && chatsChannel) {
      const ch = chatsChannel;
      chatsChannel = null;
      chatsHadDisconnect = false;
      supabase.removeChannel(ch);
    }
  };
}
