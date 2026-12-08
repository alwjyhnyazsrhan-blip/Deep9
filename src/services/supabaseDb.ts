import {
  supabase,
  OperationType,
  handleSupabaseError,
  extractSupabaseErrorMessage,
  isMissingTableError,
} from '../supabase';
import {
  applyMonsterAttackToState,
  createTribeMonster,
  getTribeLevelFromPower,
  getTribeMaxMembers,
  mergeTribeMonsterStates,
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

export function isUuid(str: unknown): boolean {
  if (typeof str !== 'string' || !str) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(str.trim());
}

export function formatSupabaseError(err: unknown): string {
  return extractSupabaseErrorMessage(err);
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
    lower.includes('network')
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
// TRIBES (public.tribes & public.tribe_members)
// ============================================================================

let warnedMissingTribeMembers = false;

function warnMissingTribeMembersOnce(err: unknown): void {
  if (warnedMissingTribeMembers) return;
  warnedMissingTribeMembers = true;
  console.warn(
    '[Supabase] Table public.tribe_members is not created yet (PGRST205/42P01). Falling back to leader_id from public.tribes until tribe_members is created.',
    err
  );
}

function toDbIdValue(id: unknown): string | number {
  const clean = String(id ?? '').trim();
  if (/^\d+$/.test(clean)) {
    const num = Number(clean);
    if (Number.isSafeInteger(num)) return num;
  }
  return clean;
}

export function rowToTribe(row: any, membersFromDb?: string[]): Record<string, any> | null {
  if (!row || row.id === undefined || row.id === null) return null;
  const level = Math.max(1, Number(row.level) || 1);
  const power = Math.max(0, Number(row.power) || 0);
  const maxMembers = Math.max(1, Number(row.max_members) || Math.max(10, level * 5));
  const members = Array.isArray(membersFromDb) ? membersFromDb : [];

  return {
    id: String(row.id),
    name: String(row.name || '').trim(),
    leaderId: String(row.leader_id || '').trim(),
    leaderName: String(row.leader_name || '').trim(),
    level,
    power,
    maxMembers,
    members,
    membersCount: members.length,
    createdAt: row.created_at || new Date().toISOString(),
    lastUpdated: row.created_at || new Date().toISOString(),
    emblem: '🏴‍☠️',
    description: String(row.description || '').trim(),
    donations: power,
    monster: normalizeTribeMonster(row.monster),
  };
}

export function tribeToRow(tribeObj: Record<string, any>, includeId: boolean = false): Record<string, any> {
  const level = Math.max(1, Number(tribeObj.level) || 1);
  const power = Math.max(0, Number(tribeObj.power) || 0);
  const maxMembers = Math.max(1, Number(tribeObj.maxMembers || tribeObj.max_members) || 10);
  const createdAt = tribeObj.createdAt || tribeObj.created_at || new Date().toISOString();

  const row: Record<string, any> = {
    name: String(tribeObj.name || '').trim(),
    leader_id: String(tribeObj.leaderId || tribeObj.leader_id || '').trim(),
    leader_name: String(tribeObj.leaderName || tribeObj.leader_name || '').trim(),
    level,
    power,
    max_members: maxMembers,
    created_at: createdAt,
  };

  if (includeId && tribeObj.id !== undefined && tribeObj.id !== null && String(tribeObj.id).trim() !== '') {
    row.id = toDbIdValue(tribeObj.id);
  }

  return row;
}

export async function addTribeMemberInDb(
  tribeId: string,
  userId: string,
  role: string = 'member',
  options?: { skipExistingCheck?: boolean }
): Promise<void> {
  const cleanTid = String(tribeId || '').trim();
  const cleanUid = String(userId || '').trim();
  if (!cleanTid) {
    throw new Error('معرف القبيلة (tribe_id) مطلوب للإضافة في tribe_members.');
  }
  if (!cleanUid) {
    throw new Error('معرف اللاعب المسجل (user_id) مطلوب للإضافة في tribe_members.');
  }

  const dbTid = toDbIdValue(cleanTid);

  if (!options?.skipExistingCheck) {
    const { data: existing, error: checkErr } = await supabase
      .from('tribe_members')
      .select('id, role')
      .eq('tribe_id', dbTid)
      .eq('user_id', cleanUid)
      .maybeSingle();

    if (checkErr) {
      if (isMissingTableError(checkErr)) {
        warnMissingTribeMembersOnce(checkErr);
        throw checkErr;
      }
      if (checkErr.code === '22P02' && String(checkErr.message || '').toLowerCase().includes('uuid')) {
        throw new Error(
          `نوع عمود tribe_id في جدول public.tribe_members هو uuid بينما id في public.tribes هو bigint (${cleanTid}). يرجى تعديل tribe_id إلى bigint في Supabase SQL Editor.`
        );
      }
      handleSupabaseError(checkErr, OperationType.GET, 'tribe_members');
      throw checkErr;
    }

    if (existing?.id !== undefined && existing?.id !== null) {
      if (existing.role !== role) {
        const { error: updErr } = await supabase
          .from('tribe_members')
          .update({ role })
          .eq('id', existing.id);
        if (updErr) {
          handleSupabaseError(updErr, OperationType.UPDATE, 'tribe_members');
          throw updErr;
        }
      }
      return;
    }
  }

  const baseRow = {
    tribe_id: dbTid,
    user_id: cleanUid,
    role,
    joined_at: new Date().toISOString(),
  };

  let { error: insertErr } = await supabase
    .from('tribe_members')
    .insert(baseRow);

  if (insertErr && insertErr.code === '23502' && String(insertErr.message || '').toLowerCase().includes('id')) {
    const retryRes = await supabase
      .from('tribe_members')
      .insert({ ...baseRow, id: Date.now() });
    insertErr = retryRes.error;
  }

  if (insertErr) {
    if (insertErr.code === '22P02' && String(insertErr.message || '').toLowerCase().includes('uuid')) {
      throw new Error(
        `نوع عمود tribe_id في جدول public.tribe_members هو uuid بينما id في public.tribes هو bigint (${cleanTid}). يرجى تعديل tribe_id إلى bigint في Supabase SQL Editor.`
      );
    }
    handleSupabaseError(insertErr, OperationType.CREATE, 'tribe_members');
    throw insertErr;
  }
}

export async function removeTribeMemberInDb(tribeId: string, userId: string): Promise<void> {
  const cleanTid = String(tribeId || '').trim();
  const cleanUid = String(userId || '').trim();
  if (!cleanTid || !cleanUid) return;

  const { error } = await supabase
    .from('tribe_members')
    .delete()
    .eq('tribe_id', toDbIdValue(cleanTid))
    .eq('user_id', cleanUid);

  if (error) {
    if (isMissingTableError(error)) {
      warnMissingTribeMembersOnce(error);
      return;
    }
    if (error.code === '22P02') return;
    handleSupabaseError(error, OperationType.DELETE, 'tribe_members');
    throw error;
  }
}

export async function saveTribeMonsterStateToDb(
  tribeId: string,
  monster: any,
  tribeCreatedAt?: string
): Promise<void> {
  const cleanTid = String(tribeId || '').trim();
  if (!cleanTid || !monster) return;

  const norm = normalizeTribeMonster(monster);
  const nowIso = new Date().toISOString();
  const cachedPayload: Record<string, any> = {
    monster: norm,
    cachedAt: Date.now(),
    ...(tribeCreatedAt ? { tribeCreatedAt } : {}),
  };

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(`tribe_monster_cache_${cleanTid}`, JSON.stringify(cachedPayload));
    }
  } catch {
    // Ignore storage errors
  }

  try {
    await supabase.from('harbor_events').upsert({
      id: `tribe_monster_${cleanTid}`,
      type: 'TRIBE_MONSTER_STATE',
      target_id: cleanTid,
      data: {
        monster: norm,
        ...(tribeCreatedAt ? { tribeCreatedAt } : {}),
      },
      created_at: nowIso,
    }, { onConflict: 'id' });
  } catch (err) {
    console.error('[Supabase saveTribeMonsterStateToDb Error]:', err);
  }
}

export function getCachedTribeMonster(tribeId: string, tribeCreatedAt?: string): any | null {
  const cleanTid = String(tribeId || '').trim();
  if (!cleanTid) return null;
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(`tribe_monster_cache_${cleanTid}`);
      if (!saved) return null;
      const parsed = JSON.parse(saved);
      if (!parsed || typeof parsed !== 'object') return null;
      if (parsed.monster) {
        if (tribeCreatedAt) {
          const tribeMs = new Date(tribeCreatedAt).getTime();
          if (parsed.tribeCreatedAt) {
            const cacheTribeMs = new Date(parsed.tribeCreatedAt).getTime();
            if (Number.isFinite(tribeMs) && Number.isFinite(cacheTribeMs) && Math.abs(cacheTribeMs - tribeMs) > 5000) {
              return null;
            }
          } else if (typeof parsed.cachedAt === 'number' && Number.isFinite(tribeMs) && parsed.cachedAt < tribeMs - 5000) {
            return null;
          }
        }
        return parsed.monster;
      }
      // Legacy un-wrapped cache format: ignore for freshly created tribes to prevent stale inheritance
      if (tribeCreatedAt) {
        const tribeMs = new Date(tribeCreatedAt).getTime();
        if (Number.isFinite(tribeMs) && Date.now() - tribeMs < 300_000) {
          return null;
        }
      }
      return parsed;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function isMonsterEventValidForTribe(
  eventRow: { data?: any; created_at?: string } | null | undefined,
  tribeCreatedAt?: string
): boolean {
  if (!eventRow?.data?.monster) return false;
  if (!tribeCreatedAt) return true;
  const tribeMs = new Date(tribeCreatedAt).getTime();
  if (!Number.isFinite(tribeMs)) return true;

  const evTribeCreatedAt = eventRow.data?.tribeCreatedAt;
  if (evTribeCreatedAt) {
    const evTribeMs = new Date(evTribeCreatedAt).getTime();
    if (Number.isFinite(evTribeMs) && Math.abs(evTribeMs - tribeMs) > 5000) {
      return false;
    }
  }
  if (eventRow.created_at) {
    const evMs = new Date(eventRow.created_at).getTime();
    if (Number.isFinite(evMs) && evMs < tribeMs - 5000) {
      return false;
    }
  }
  return true;
}

export async function listTribes(): Promise<Record<string, any>[]> {
  const [tribesRes, membersRes, monstersRes] = await Promise.all([
    supabase.from('tribes').select('*'),
    supabase.from('tribe_members').select('*'),
    supabase.from('harbor_events').select('target_id, data, created_at').eq('type', 'TRIBE_MONSTER_STATE'),
  ]);

  if (tribesRes.error) {
    handleSupabaseError(tribesRes.error, OperationType.LIST, 'tribes');
    throw tribesRes.error;
  }

  const membersByTribe = new Map<string, string[]>();
  let useLeaderFallback = false;

  if (membersRes.error) {
    if (isMissingTableError(membersRes.error)) {
      warnMissingTribeMembersOnce(membersRes.error);
      useLeaderFallback = true;
    } else {
      handleSupabaseError(membersRes.error, OperationType.LIST, 'tribe_members');
      throw membersRes.error;
    }
  } else {
    for (const m of membersRes.data || []) {
      const tid = String(m.tribe_id ?? '').trim();
      const uid = String(m.user_id ?? '').trim();
      if (tid && uid) {
        const list = membersByTribe.get(tid) || [];
        if (!list.includes(uid)) list.push(uid);
        membersByTribe.set(tid, list);
      }
    }
  }

  const monsterRowByTribe = new Map<string, any>();
  if (Array.isArray(monstersRes.data)) {
    for (const row of monstersRes.data) {
      const tid = String(row.target_id || '').trim();
      if (tid && row.data?.monster) {
        monsterRowByTribe.set(tid, row);
      }
    }
  }

  const list: Record<string, any>[] = [];
  for (const r of tribesRes.data || []) {
    const tid = String(r.id ?? '').trim();
    if (!tid) continue;
    const fallbackMembers = r.leader_id ? [String(r.leader_id).trim()] : [];
    const members = useLeaderFallback ? fallbackMembers : (membersByTribe.get(tid) || []);
    const parsed = rowToTribe(r, members);
    if (parsed) {
      const mRow = monsterRowByTribe.get(tid);
      const validDbMonster = isMonsterEventValidForTribe(mRow, r.created_at) ? mRow.data.monster : null;
      const savedM = validDbMonster || getCachedTribeMonster(tid, r.created_at);
      if (savedM) {
        parsed.monster = normalizeTribeMonster(savedM);
      }
      list.push(parsed);
    }
  }

  return list.sort((a, b) => (b.power || 0) - (a.power || 0));
}

export async function getTribeDoc(tribeId: string): Promise<Record<string, any> | null> {
  const cleanTid = String(tribeId || '').trim();
  if (!cleanTid) return null;

  const dbTid = toDbIdValue(cleanTid);
  const { data, error } = await supabase
    .from('tribes')
    .select('*')
    .eq('id', dbTid)
    .maybeSingle();

  if (error) {
    if (error.code === '22P02') return null;
    handleSupabaseError(error, OperationType.GET, 'tribes');
    throw error;
  }
  if (!data) return null;

  const [memberRowsRes, monsterRes] = await Promise.all([
    supabase
      .from('tribe_members')
      .select('user_id')
      .eq('tribe_id', toDbIdValue(data.id)),
    supabase
      .from('harbor_events')
      .select('data, created_at')
      .eq('id', `tribe_monster_${cleanTid}`)
      .maybeSingle(),
  ]);

  let members: string[] = [];
  if (memberRowsRes.error) {
    if (isMissingTableError(memberRowsRes.error) || memberRowsRes.error.code === '22P02') {
      if (isMissingTableError(memberRowsRes.error)) {
        warnMissingTribeMembersOnce(memberRowsRes.error);
      }
      members = data.leader_id ? [String(data.leader_id).trim()] : [];
    } else {
      handleSupabaseError(memberRowsRes.error, OperationType.LIST, 'tribe_members');
      throw memberRowsRes.error;
    }
  } else {
    members = (memberRowsRes.data || [])
      .map((m: any) => String(m.user_id || '').trim())
      .filter(Boolean);
  }

  const parsed = rowToTribe(data, members);
  if (parsed) {
    const validDbMonster = isMonsterEventValidForTribe(monsterRes.data, data.created_at)
      ? monsterRes.data?.data?.monster
      : null;
    const savedMonster = validDbMonster || getCachedTribeMonster(cleanTid, data.created_at);
    if (savedMonster) {
      parsed.monster = normalizeTribeMonster(savedMonster);
    }
  }

  return parsed;
}

export async function findTribeByName(name: string): Promise<Record<string, any> | null> {
  const clean = String(name || '').trim();
  if (!clean) return null;

  const { data, error } = await supabase
    .from('tribes')
    .select('*')
    .eq('name', clean)
    .limit(1);

  if (error) {
    handleSupabaseError(error, OperationType.LIST, 'tribes');
    throw error;
  }

  if (!Array.isArray(data) || data.length === 0) return null;
  const row = data[0];
  const { data: memberRows, error: memErr } = await supabase
    .from('tribe_members')
    .select('user_id')
    .eq('tribe_id', toDbIdValue(row.id));

  let members: string[] = [];
  if (memErr) {
    if (isMissingTableError(memErr) || memErr.code === '22P02') {
      if (isMissingTableError(memErr)) {
        warnMissingTribeMembersOnce(memErr);
      }
      members = row.leader_id ? [String(row.leader_id).trim()] : [];
    } else {
      handleSupabaseError(memErr, OperationType.LIST, 'tribe_members');
      throw memErr;
    }
  } else {
    members = (memberRows || [])
      .map((m: any) => String(m.user_id || '').trim())
      .filter(Boolean);
  }

  return rowToTribe(row, members);
}

export async function tribeNameExists(name: string): Promise<boolean> {
  const clean = String(name || '').trim();
  if (!clean) return false;
  const { data, error } = await supabase
    .from('tribes')
    .select('id')
    .eq('name', clean)
    .limit(1);
  if (error) {
    handleSupabaseError(error, OperationType.LIST, 'tribes');
    throw error;
  }
  return Array.isArray(data) && data.length > 0;
}

export async function createTribeDoc(tribeData: Record<string, any>): Promise<Record<string, any>> {
  const leaderId = String(tribeData.leaderId || tribeData.leader_id || '').trim();
  if (!leaderId) {
    throw new Error('معرف قائد القبيلة (leader_id) غير موجود. يرجى تسجيل الدخول أولاً.');
  }
  const cleanName = String(tribeData.name || '').trim();
  if (!cleanName) {
    throw new Error('اسم القبيلة مطلوب.');
  }

  const row = tribeToRow(
    {
      ...tribeData,
      name: cleanName,
      leaderId,
      leaderName: String(tribeData.leaderName || tribeData.leader_name || '').trim() || 'قبطان',
    },
    false
  );

  // Remove user from any previous tribe memberships before creating a new tribe
  try {
    await supabase.from('tribe_members').delete().eq('user_id', leaderId);
  } catch {
    // Ignore if table missing
  }

  let { data, error } = await supabase
    .from('tribes')
    .insert(row)
    .select('*')
    .single();

  if (error && error.code === '23502' && String(error.message || '').toLowerCase().includes('id')) {
    const retryRes = await supabase
      .from('tribes')
      .insert({ ...row, id: Date.now() })
      .select('*')
      .single();
    data = retryRes.data;
    error = retryRes.error;
  }

  if (error) {
    handleSupabaseError(error, OperationType.CREATE, 'tribes');
    throw error;
  }

  const createdId = String(data?.id ?? '');
  if (!createdId) {
    throw new Error('لم يرجع Supabase معرّف القبيلة بعد الإنشاء.');
  }

  // Purge any old monster state, orphan members, old tribe chats, or join/invite events for this tribe ID
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(`tribe_monster_cache_${createdId}`);
    }
    await Promise.all([
      supabase.from('tribe_members').delete().eq('tribe_id', toDbIdValue(createdId)),
      supabase.from('chats').delete().eq('channel', `tribe_${createdId}`),
      supabase.from('harbor_events').delete().eq('id', `tribe_monster_${createdId}`),
      supabase.from('harbor_events').delete().eq('target_id', createdId),
      supabase.from('harbor_events').delete().filter('data->payload->>tribeId', 'eq', createdId),
      supabase.from('users').update({ tribe_id: null }).eq('tribe_id', createdId).neq('id', leaderId),
    ]);
  } catch {
    // Ignore cleanup errors
  }

  const tribeCreatedIso = String(data?.created_at || row.created_at || new Date().toISOString());

  // Initialize pristine level 1 Tribe Monster with 0 points and empty logs
  const pristineMonster = createTribeMonster(1, 0);
  await saveTribeMonsterStateToDb(createdId, pristineMonster, tribeCreatedIso);

  try {
    await addTribeMemberInDb(createdId, leaderId, 'leader', { skipExistingCheck: true });
  } catch (memberErr) {
    if (isMissingTableError(memberErr)) {
      warnMissingTribeMembersOnce(memberErr);
    } else {
      await supabase.from('tribes').delete().eq('id', toDbIdValue(createdId));
      throw memberErr;
    }
  }

  const freshTribeObj = rowToTribe(data, [leaderId]) || {
    id: createdId,
    name: row.name,
    leaderId,
    leaderName: row.leader_name,
    level: 1,
    power: 0,
    maxMembers: row.max_members,
    members: [leaderId],
    membersCount: 1,
    createdAt: tribeCreatedIso,
  };

  freshTribeObj.monster = pristineMonster;
  freshTribeObj.power = 0;
  freshTribeObj.donations = 0;
  freshTribeObj.level = 1;
  return freshTribeObj;
}

export async function updateTribeDoc(
  tribeId: string,
  patch: Record<string, any>,
  increments?: Record<string, number>
): Promise<Record<string, any> | null> {
  const cleanTid = String(tribeId || '').trim();
  if (!cleanTid) return null;

  const updatePayload: Record<string, any> = {};
  if (patch.name !== undefined) updatePayload.name = String(patch.name).trim();
  if (patch.leaderId !== undefined || patch.leader_id !== undefined) {
    updatePayload.leader_id = String(patch.leaderId ?? patch.leader_id ?? '').trim();
  }
  if (patch.leaderName !== undefined || patch.leader_name !== undefined) {
    updatePayload.leader_name = String(patch.leaderName ?? patch.leader_name ?? '').trim();
  }
  if (patch.level !== undefined) updatePayload.level = Math.max(1, Number(patch.level) || 1);
  if (patch.power !== undefined) updatePayload.power = Math.max(0, Number(patch.power) || 0);
  if (patch.maxMembers !== undefined || patch.max_members !== undefined) {
    updatePayload.max_members = Math.max(1, Number(patch.maxMembers ?? patch.max_members) || 10);
  }
  if (patch.monster !== undefined) {
    updatePayload.monster = patch.monster;
    void saveTribeMonsterStateToDb(cleanTid, patch.monster);
  }

  let existingMembers: string[] | undefined;
  if (increments && (typeof increments.power === 'number' || typeof increments.level === 'number')) {
    const existing = await getTribeDoc(cleanTid);
    if (existing) {
      existingMembers = existing.members;
      if (typeof increments.power === 'number') {
        updatePayload.power = Math.max(0, (Number(existing.power) || 0) + increments.power);
      }
      if (typeof increments.level === 'number') {
        updatePayload.level = Math.max(1, (Number(existing.level) || 1) + increments.level);
      }
    }
  }

  if (Object.keys(updatePayload).length === 0) {
    return null;
  }

  const dbId = toDbIdValue(cleanTid);
  let { data, error } = await supabase
    .from('tribes')
    .update(updatePayload)
    .eq('id', dbId)
    .select('*')
    .maybeSingle();

  if (!data && !error) {
    const altId = typeof dbId === 'number' ? String(cleanTid) : Number(cleanTid);
    if (!isNaN(Number(altId)) || typeof altId === 'string') {
      const retryAlt = await supabase
        .from('tribes')
        .update(updatePayload)
        .eq('id', altId)
        .select('*')
        .maybeSingle();
      data = retryAlt.data;
      error = retryAlt.error;
    }
  }

  if (error && (error.code === '42703' || String(error.message || '').includes('monster'))) {
    delete updatePayload.monster;
    const retryRes = await supabase
      .from('tribes')
      .update(updatePayload)
      .eq('id', dbId)
      .select('*')
      .maybeSingle();
    data = retryRes.data;
    error = retryRes.error;
  }

  if (error) {
    if (error.code === 'PGRST116') {
      return null;
    }
    handleSupabaseError(error, OperationType.UPDATE, 'tribes');
    return null;
  }

  if (!data) return null;

  return rowToTribe(data, existingMembers) || null;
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
  rawMonster?: any;
  tribeDonationsDelta?: number;
}): Promise<Record<string, any> | null> {
  const { tribeId } = params;
  if (!tribeId) return null;

  const existing: any = await getTribeDoc(tribeId);
  const mergedPreHitMonster =
    existing?.monster && params.rawMonster
      ? mergeTribeMonsterStates(existing.monster, params.rawMonster)
      : existing?.monster ?? params.rawMonster;

  const { nextMonster, tribeDonationsDelta, killerPointsEarned } = applyMonsterAttackToState({
    rawMonster: mergedPreHitMonster,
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

  const resolvedTribeBonus = Math.max(0, Number(tribeDonationsDelta) || 0);

  const nextPower = Math.max(0, (Number(existing?.power) || 0) + resolvedTribeBonus);
  const nextLevel = getTribeLevelFromPower(nextPower);
  const nextMaxMembers = getTribeMaxMembers(nextLevel);

  const dbId = toDbIdValue(tribeId);
  const rowToUpsert: Record<string, any> = {
    id: dbId,
    name: existing?.name || 'القبيلة',
    leader_id: existing?.leaderId || params.attackerId,
    leader_name: existing?.leaderName || params.attackerName,
    level: nextLevel,
    power: nextPower,
    max_members: nextMaxMembers,
    monster: nextMonster,
  };

  let { data, error } = await supabase
    .from('tribes')
    .upsert(rowToUpsert, { onConflict: 'id' })
    .select('*')
    .maybeSingle();

  if (error && (error.code === '42703' || String(error.message || '').includes('monster'))) {
    delete rowToUpsert.monster;
    const retry = await supabase
      .from('tribes')
      .upsert(rowToUpsert, { onConflict: 'id' })
      .select('*')
      .maybeSingle();
    data = retry.data;
    error = retry.error;
  }

  if (error && error.code !== 'PGRST116') {
    handleSupabaseError(error, OperationType.UPDATE, 'tribes');
  }

  await saveTribeMonsterStateToDb(tribeId, nextMonster, existing?.createdAt);

  const parsedReturned = data ? rowToTribe(data, existing?.members) : null;
  return {
    ...(parsedReturned || existing || {
      id: tribeId,
      name: rowToUpsert.name,
      leaderId: rowToUpsert.leader_id,
      leaderName: rowToUpsert.leader_name,
      members: existing?.members || [params.attackerId],
    }),
    level: nextLevel,
    power: nextPower,
    donations: nextPower,
    maxMembers: nextMaxMembers,
    monster: nextMonster,
    lastAppliedKillerPoints: Math.max(0, Number(killerPointsEarned) || 0),
  };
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

  await saveTribeMonsterStateToDb(tribeId, nextMonster);

  return {
    ...existing,
    monster: nextMonster,
  };
}

export async function deleteTribeDoc(tribeId: string, requesterUserId: string): Promise<void> {
  const cleanTid = String(tribeId || '').trim();
  const cleanRequester = String(requesterUserId || '').trim();
  if (!cleanTid) return;
  if (!cleanRequester) {
    throw new Error('⛔ غير مصرح: شيخ القبيلة فقط هو من يستطيع حذف القبيلة.');
  }

  const dbTid = toDbIdValue(cleanTid);

  const { data: tribeRow, error: fetchErr } = await supabase
    .from('tribes')
    .select('id, leader_id')
    .eq('id', dbTid)
    .maybeSingle();

  if (fetchErr) {
    if (fetchErr.code === '22P02') return;
    handleSupabaseError(fetchErr, OperationType.GET, 'tribes');
    throw fetchErr;
  }

  if (!tribeRow) return;

  if (String(tribeRow.leader_id || '').trim() !== cleanRequester) {
    throw new Error('⛔ غير مصرح: لا يمكن لأي عضو حذف القبيلة، شيخ القبيلة فقط هو من يستطيع حذفها.');
  }

  const { error: memErr } = await supabase
    .from('tribe_members')
    .delete()
    .eq('tribe_id', dbTid);

  if (memErr) {
    if (isMissingTableError(memErr)) {
      warnMissingTribeMembersOnce(memErr);
    } else if (memErr.code !== '22P02') {
      handleSupabaseError(memErr, OperationType.DELETE, 'tribe_members');
      throw memErr;
    }
  }

  const { error: tribeErr } = await supabase
    .from('tribes')
    .delete()
    .eq('id', dbTid)
    .eq('leader_id', cleanRequester);

  if (tribeErr) {
    if (tribeErr.code === '22P02') return;
    handleSupabaseError(tribeErr, OperationType.DELETE, 'tribes');
    throw tribeErr;
  }

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(`tribe_monster_cache_${cleanTid}`);
    }
    await Promise.all([
      supabase.from('chats').delete().eq('channel', `tribe_${cleanTid}`),
      supabase.from('harbor_events').delete().eq('id', `tribe_monster_${cleanTid}`),
      supabase.from('harbor_events').delete().eq('target_id', cleanTid),
      supabase.from('harbor_events').delete().filter('data->payload->>tribeId', 'eq', cleanTid),
      supabase.from('users').select('id, data').eq('tribe_id', cleanTid).then(async ({ data: staleUsers }) => {
        if (!Array.isArray(staleUsers) || staleUsers.length === 0) return;
        await Promise.all(
          staleUsers.map((u: any) => {
            const nextJson = u.data && typeof u.data === 'object' ? { ...u.data } : {};
            nextJson.tribeId = '';
            nextJson.tribeName = '';
            nextJson.tribeDonations = 0;
            nextJson.donations = 0;
            return supabase
              .from('users')
              .update({ tribe_id: null, data: nextJson, updated_at: new Date().toISOString() })
              .eq('id', u.id);
          })
        );
      }),
    ]);
  } catch {
    // Ignore cleanup errors
  }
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
