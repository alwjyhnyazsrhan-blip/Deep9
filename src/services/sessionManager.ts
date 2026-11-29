import { auth } from '../firebase';
import { getUserDoc, upsertUserDoc, subscribeToUserDoc } from './supabaseDb';

export interface ActiveSessionInfo {
  sessionId: string;
  deviceId: string;
  deviceInfo: string;
  sessionStatus: 'ACTIVE' | 'EXPIRED';
  createdAt: string;
  lastActiveAt: string;
}

export interface DeviceDetails {
  deviceId: string;
  deviceType: string;
  browserName: string;
  formatted: string;
}

const SESSION_STORAGE_KEY = 'pirate_game_active_session_id';
const DEVICE_STORAGE_KEY = 'pirate_game_device_id';
const SESSION_DEVICE_KEY = 'pirate_game_device_name';
const SESSION_STATUS_KEY = 'pirate_game_session_status';

let lastSessionVerifyAt = 0;
const SESSION_VERIFY_TTL_MS = 3 * 60 * 1000;

function generateUUID(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
}

export function getOrCreateDeviceId(): string {
  try {
    let devId = localStorage.getItem(DEVICE_STORAGE_KEY);
    if (!devId || devId.trim() === '') {
      devId = `dev_${Date.now()}_${generateUUID()}`;
      localStorage.setItem(DEVICE_STORAGE_KEY, devId);
    }
    return devId;
  } catch {
    return `dev_fallback_${Date.now()}`;
  }
}

export function getDeviceDetails(): DeviceDetails {
  const deviceId = getOrCreateDeviceId();
  if (typeof navigator === 'undefined') {
    return {
      deviceId,
      deviceType: 'جهاز غير معروف',
      browserName: 'متصفح ويب',
      formatted: 'جهاز غير معروف (متصفح ويب)',
    };
  }

  const ua = navigator.userAgent || '';
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);

  let browserName = 'متصفح ويب';
  if (/Edg/i.test(ua)) browserName = 'Edge';
  else if (/Chrome/i.test(ua)) browserName = 'Chrome';
  else if (/Safari/i.test(ua) && !/Chrome/i.test(ua)) browserName = 'Safari';
  else if (/Firefox/i.test(ua)) browserName = 'Firefox';
  else if (/Opera|OPR/i.test(ua)) browserName = 'Opera';

  let deviceType = 'كمبيوتر';
  if (/Android/i.test(ua)) deviceType = 'هاتف أندرويد';
  else if (/iPhone/i.test(ua)) deviceType = 'هاتف آيفون';
  else if (/iPad/i.test(ua)) deviceType = 'آيباد';
  else if (/Windows/i.test(ua)) deviceType = 'كمبيوتر (Windows)';
  else if (/Macintosh/i.test(ua)) deviceType = 'ماك';
  else if (/Linux/i.test(ua)) deviceType = 'لينكس';

  const formatted = `${isMobile ? '📱' : '💻'} ${deviceType} (${browserName})`;

  return {
    deviceId,
    deviceType,
    browserName,
    formatted,
  };
}

export function getClientDeviceInfo(): string {
  return getDeviceDetails().formatted;
}

export function generateSessionId(): string {
  return `sess_${Date.now()}_${generateUUID()}`;
}

export function getLocalSessionId(): string | null {
  try {
    return localStorage.getItem(SESSION_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setLocalSessionId(sessionId: string): void {
  try {
    localStorage.setItem(SESSION_STORAGE_KEY, sessionId);
    localStorage.setItem(SESSION_DEVICE_KEY, getClientDeviceInfo());
    localStorage.setItem(SESSION_STATUS_KEY, 'ACTIVE');
  } catch (e) {
    console.warn('Failed to store session ID in localStorage', e);
  }
}

export function clearLocalSessionId(): void {
  try {
    localStorage.removeItem(SESSION_STORAGE_KEY);
    localStorage.removeItem(SESSION_DEVICE_KEY);
    localStorage.setItem(SESSION_STATUS_KEY, 'EXPIRED');
  } catch (e) {
    console.warn('Failed to clear session ID from localStorage', e);
  }
}

/**
 * Registers a new session in Supabase `users` table when the user logs in from this device.
 */
export async function registerNewUserSession(userId: string): Promise<{ sessionId: string; deviceId: string }> {
  const newSessionId = generateSessionId();
  const deviceId = getOrCreateDeviceId();
  const deviceInfo = getClientDeviceInfo();
  const now = new Date().toISOString();

  setLocalSessionId(newSessionId);
  lastSessionVerifyAt = Date.now();

  try {
    await upsertUserDoc(userId, {
      currentSessionId: newSessionId,
      currentDeviceId: deviceId,
      sessionStatus: 'ACTIVE',
      lastLoginDevice: deviceInfo,
      lastLoginAt: now,
      sessionUpdatedAt: now,
      updatedAt: now,
    });
  } catch (error: any) {
    console.error('[SESSION] Error registering session in Supabase:', error?.message || error);
  }

  return { sessionId: newSessionId, deviceId };
}

/**
 * Recovers an expired session from this device in Supabase `users` table.
 */
export async function recoverSessionFromDevice(
  userId: string
): Promise<{ sessionId: string; deviceId: string; userDocData?: any }> {
  const newSessionId = generateSessionId();
  const deviceId = getOrCreateDeviceId();
  const deviceInfo = getClientDeviceInfo();
  const now = new Date().toISOString();

  setLocalSessionId(newSessionId);
  lastSessionVerifyAt = Date.now();

  const saved = await upsertUserDoc(userId, {
    currentSessionId: newSessionId,
    currentDeviceId: deviceId,
    sessionStatus: 'ACTIVE',
    lastLoginDevice: deviceInfo,
    lastLoginAt: now,
    sessionUpdatedAt: now,
    updatedAt: now,
  });

  return { sessionId: newSessionId, deviceId, userDocData: saved };
}

/**
 * Verifies if the current browser/device holds the active session recorded in Supabase.
 */
export async function verifyActiveSession(
  userId?: string,
  force: boolean = false
): Promise<{
  isValid: boolean;
  activeSessionId?: string;
  localSessionId?: string | null;
  deviceInfo?: string;
  isSameDevice?: boolean;
  error?: string;
}> {
  const now = Date.now();
  if (!force && now - lastSessionVerifyAt < SESSION_VERIFY_TTL_MS) {
    return { isValid: true, isSameDevice: true };
  }

  const targetUid = userId || auth.currentUser?.uid;
  if (!targetUid) {
    return { isValid: true };
  }

  lastSessionVerifyAt = now;
  const localDeviceId = getOrCreateDeviceId();
  const localSessionId = getLocalSessionId();

  try {
    const data = await getUserDoc(targetUid);
    if (!data) {
      return { isValid: true };
    }

    const serverDeviceId = data.currentDeviceId;
    const serverSessionId = data.currentSessionId;
    const serverStatus = data.sessionStatus;
    const deviceInfo = data.lastLoginDevice || 'جهاز / متصفح آخر';

    if (!serverDeviceId || !serverSessionId) {
      const newSessionId = localSessionId || generateSessionId();
      await upsertUserDoc(targetUid, {
        currentSessionId: newSessionId,
        currentDeviceId: localDeviceId,
        sessionStatus: 'ACTIVE',
        lastLoginDevice: getClientDeviceInfo(),
        sessionUpdatedAt: new Date().toISOString(),
      }).catch(() => {});
      setLocalSessionId(newSessionId);
      return { isValid: true, activeSessionId: newSessionId, isSameDevice: true };
    }

    if (serverDeviceId === localDeviceId) {
      if (serverSessionId && (!localSessionId || localSessionId !== serverSessionId)) {
        setLocalSessionId(serverSessionId);
      }
      return {
        isValid: serverStatus !== 'EXPIRED',
        activeSessionId: serverSessionId,
        localSessionId: serverSessionId,
        deviceInfo,
        isSameDevice: true,
      };
    }

    return {
      isValid: false,
      activeSessionId: serverSessionId,
      localSessionId,
      deviceInfo,
      isSameDevice: false,
    };
  } catch (error: any) {
    console.warn('[SESSION] Note while checking session status in Supabase:', error?.message || error);
    return {
      isValid: true,
      localSessionId,
      isSameDevice: true,
      error: error?.message,
    };
  }
}

/**
 * Listens in real-time to the user row in Supabase to detect if a newer session was registered elsewhere.
 */
export function listenToActiveSession(
  userId: string,
  onTerminated: (info: { newDevice: string; lastLoginAt?: string; browser?: string }) => void
): () => void {
  return subscribeToUserDoc(
    userId,
    (data) => {
      const serverDeviceId = data?.currentDeviceId;
      const serverSessionId = data?.currentSessionId;
      const sessionStatus = data?.sessionStatus;
      const localDeviceId = getOrCreateDeviceId();
      const localSessionId = getLocalSessionId();

      if (serverDeviceId && localDeviceId && serverDeviceId !== localDeviceId) {
        console.warn(`[SESSION CONFLICT] Active session transferred to another device: ${serverDeviceId}`);
        onTerminated({
          newDevice: data?.lastLoginDevice || 'جهاز أو متصفح آخر',
          lastLoginAt: data?.lastLoginAt,
        });
        return;
      }

      if (sessionStatus === 'EXPIRED') {
        console.warn('[SESSION EXPIRED] Session status is EXPIRED on server');
        onTerminated({
          newDevice: data?.lastLoginDevice || 'جهاز أو متصفح آخر',
          lastLoginAt: data?.lastLoginAt,
        });
        return;
      }

      if (serverDeviceId === localDeviceId && (!localSessionId || localSessionId !== serverSessionId)) {
        if (serverSessionId) {
          setLocalSessionId(serverSessionId);
        }
      }
    },
    (err) => {
      console.warn('[SESSION] Real-time Supabase session listener error:', err);
    }
  );
}
