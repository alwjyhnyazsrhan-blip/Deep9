import { runTransaction, doc } from 'firebase/firestore';
import { db, auth, handleFirestoreError, OperationType } from '../firebase';
import { ShipState, CrewMember } from '../types';
import { getLocalSessionId, getOrCreateDeviceId } from './sessionManager';

/**
 * Checks if the browser currently has an active internet connection.
 */
export const isNetworkOnline = (): boolean => {
  if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
    return navigator.onLine;
  }
  return true;
};

/**
 * Dispatches a global event when a financial operation is blocked due to offline status.
 */
export const notifyOfflineBlocked = (actionDescription?: string): void => {
  const message = actionDescription 
    ? `⚠️ تعذر إتمام [${actionDescription}] لعدم وجود اتصال نشط بالإنترنت!\nتم إيقاف العملية فوراً لحماية أصولك ورصيدك من التضارب.`
    : `⚠️ لا يوجد اتصال نشط بالإنترنت!\nتم إيقاف العملية المالية تماماً لمنع التضارب وضمان مزامنة رصيدك مع السيرفر السحابي. يرجى التحقق من اتصالك والمحاولة مجدداً.`;

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('financial-offline-blocked', {
      detail: { message, timestamp: Date.now() }
    }));
  }
};

// Per-UID serialized async queue so concurrent writes / transactions to users/{uid}
// never collide on the same optimistic-concurrency base version.
const userDocQueues = new Map<string, Promise<void>>();
const userDocActiveCounts = new Map<string, number>();

export const isUserDocBusy = (uid?: string | null): boolean => {
  if (!uid) return false;
  return (userDocActiveCounts.get(uid) || 0) > 0;
};

export const runSerializedUserDocOp = async <T>(
  uid: string,
  op: () => Promise<T>
): Promise<T> => {
  if (!uid) {
    return op();
  }

  const prev = userDocQueues.get(uid) || Promise.resolve();
  userDocActiveCounts.set(uid, (userDocActiveCounts.get(uid) || 0) + 1);

  const run = prev.then(
    () => op(),
    () => op()
  );

  const settled = run.then(
    () => undefined,
    () => undefined
  );
  userDocQueues.set(uid, settled);

  try {
    return await run;
  } finally {
    const remaining = Math.max(0, (userDocActiveCounts.get(uid) || 1) - 1);
    if (remaining === 0) {
      userDocActiveCounts.delete(uid);
      if (userDocQueues.get(uid) === settled) {
        userDocQueues.delete(uid);
      }
    } else {
      userDocActiveCounts.set(uid, remaining);
    }
  }
};

export const isVersionConflictError = (error: any): boolean => {
  const code = String(error?.code || '').toLowerCase();
  const msg = String(error?.message || error || '').toLowerCase();
  return (
    code === 'aborted' ||
    code === 'failed-precondition' ||
    msg.includes('stored version') ||
    msg.includes('required base version') ||
    msg.includes('does not match the required base version') ||
    msg.includes('transaction lock') ||
    msg.includes('contention')
  );
};

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

export interface FinancialTransactionParams {
  /** Gold delta: negative to deduct (spend/buy/upgrade), positive to add (sell/reward) */
  goldDelta?: number;
  /** Gems delta: negative to deduct, positive to add */
  gemsDelta?: number;
  /** Optional red gems delta */
  redGemsDelta?: number;
  /** Direct ship array modification */
  ships?: ShipState[];
  /** Updated crew array modification */
  crew?: CrewMember[];
  /** Updated crew services modification */
  crewServices?: Record<string, any>;
  /** Updated crew inventory stocks */
  crewInventory?: Record<string, number>;
  /** Updated shield inventory stocks */
  shieldInventory?: Record<string, number>;
  /** Updated fish inventory */
  fishInventory?: Record<string, number>;
  /** Updated ship tower level */
  shipTowerLevel?: number;
  /** Updated fish storage level */
  fishStorageLevel?: number;
  /** Updated weapons arsenal */
  weapons?: Record<string, number>;
  /** Description for logging and user messages */
  reason: string;
  /** Verified gateway payment reference for one-time anti-replay fulfillment */
  paymentOrderId?: string;
  /** Fallback local state callbacks if necessary */
  onLocalApply?: (result: {
    newGold: number;
    newGems: number;
  }) => void;
}

export interface FinancialTransactionResult {
  success: boolean;
  newGold?: number;
  newGems?: number;
  error?: string;
  isOffline?: boolean;
}

/**
 * Executes a financial transaction atomically using Firebase Firestore runTransaction
 * with per-UID serialization, version-conflict retry/backoff, and strict online checks.
 */
export const executeFinancialTransaction = async (
  params: FinancialTransactionParams
): Promise<FinancialTransactionResult> => {
  // 1. Strict internet connectivity pre-check
  if (!isNetworkOnline()) {
    notifyOfflineBlocked(params.reason);
    return {
      success: false,
      isOffline: true,
      error: 'الإنترنت مفصول. تم إيقاف العملية لمنع التضارب.'
    };
  }

  const user = auth.currentUser;

  // 2. If user is authenticated in Firebase: Execute Serialized Atomic Firestore Transaction
  if (user) {
    const userDocRef = doc(db, 'users', user.uid);
    const MAX_CONFLICT_RETRIES = 6;

    try {
      const result = await runSerializedUserDocOp(user.uid, async () => {
        let lastError: any = null;

        for (let attempt = 1; attempt <= MAX_CONFLICT_RETRIES; attempt++) {
          try {
            return await runTransaction(
              db,
              async (transaction) => {
                const userDocSnap = await transaction.get(userDocRef);

                if (!userDocSnap.exists()) {
                  throw new Error('لم يتم العثور على ملف المستخدم في قاعدة البيانات.');
                }

                const data = userDocSnap.data() || {};

                // Concurrent multi-device session check
                const serverDeviceId = data.currentDeviceId;
                const localDeviceId = getOrCreateDeviceId();
                const sessionStatus = data.sessionStatus;

                if ((serverDeviceId && localDeviceId && serverDeviceId !== localDeviceId) || sessionStatus === 'EXPIRED') {
                  if (typeof window !== 'undefined') {
                    window.dispatchEvent(new CustomEvent('session-terminated-by-other-device', {
                      detail: {
                        message: 'تم تسجيل الدخول إلى هذا الحساب من جهاز أو متصفح آخر.',
                        device: data.lastLoginDevice || 'جهاز آخر',
                        lastLoginAt: data.lastLoginAt
                      }
                    }));
                  }
                  throw new Error('SESSION_TERMINATED_BY_OTHER_DEVICE: تم تسجيل الدخول إلى حسابك من جهاز آخر. تم إنهاء جلستك الحالية ومنع هذه العملية.');
                }

                const currentGold = typeof data.gold === 'number' ? data.gold : 0;
                const currentGems = typeof data.gems === 'number' ? data.gems : 0;
                const currentRedGems = typeof data.redGems === 'number' ? data.redGems : 0;

                const goldDelta = Math.round(params.goldDelta || 0);
                const gemsDelta = Math.round(params.gemsDelta || 0);
                const redGemsDelta = Math.round(params.redGemsDelta || 0);

                // Enforce balance sufficiency on the server side
                if (goldDelta < 0 && currentGold < Math.abs(goldDelta)) {
                  throw new Error(`⚠️ الذهب غير كافٍ لإتمام هذه العملية! الرصيد الفعلي المتوفر: ${currentGold.toLocaleString('en-US')} 🪙 ذهب.`);
                }

                if (gemsDelta < 0 && currentGems < Math.abs(gemsDelta)) {
                  throw new Error(`⚠️ الجواهر غير كافية لإتمام هذه العملية! الرصيد الفعلي المتوفر: ${currentGems.toLocaleString('en-US')} 💎 جوهرة.`);
                }

                const calculatedGold = Math.max(0, currentGold + goldDelta);
                const calculatedGems = Math.max(0, currentGems + gemsDelta);
                const calculatedRedGems = Math.max(0, currentRedGems + redGemsDelta);

                const committedFields: Record<string, any> = {
                  gold: calculatedGold,
                  gems: calculatedGems,
                  redGems: calculatedRedGems,
                };

                if (params.ships !== undefined) {
                  committedFields.ships = params.ships;
                }

                if (params.fishInventory !== undefined) {
                  committedFields.fishInventory = params.fishInventory;
                }

                if (typeof params.shipTowerLevel === 'number') {
                  committedFields.shipTowerLevel = params.shipTowerLevel;
                }

                if (typeof params.fishStorageLevel === 'number') {
                  committedFields.fishStorageLevel = params.fishStorageLevel;
                }

                if (params.weapons !== undefined) {
                  committedFields.weapons = params.weapons;
                }

                if (params.crew !== undefined) {
                  committedFields.crew = params.crew;
                }

                if (params.crewServices !== undefined) {
                  committedFields.crewServices = params.crewServices;
                }

                if (params.crewInventory !== undefined) {
                  committedFields.crewInventory = params.crewInventory;
                }

                if (params.shieldInventory !== undefined) {
                  committedFields.shieldInventory = params.shieldInventory;
                }

                if (params.paymentOrderId) {
                  const fulfilledIds: string[] = Array.isArray(data.fulfilledPaymentIds)
                    ? data.fulfilledPaymentIds.filter((id: unknown): id is string => typeof id === 'string')
                    : [];
                  if (fulfilledIds.includes(params.paymentOrderId)) {
                    throw new Error('⚠️ تم استلام مكافأة عملية الدفع هذه مسبقاً ولا يمكن صرفها مرة أخرى.');
                  }
                  committedFields.fulfilledPaymentIds = [...fulfilledIds, params.paymentOrderId].slice(-100);
                }

                const updatePayload: Record<string, any> = {
                  ...committedFields,
                  updatedAt: new Date().toISOString()
                };

                // Atomic commit to Firestore
                transaction.update(userDocRef, updatePayload);

                return {
                  newGold: calculatedGold,
                  newGems: calculatedGems,
                  committedFields
                };
              },
              { maxAttempts: 10 }
            );
          } catch (attemptErr: any) {
            lastError = attemptErr;
            if (isVersionConflictError(attemptErr) && attempt < MAX_CONFLICT_RETRIES) {
              const backoffMs = 140 * attempt + Math.floor(Math.random() * 140);
              await sleep(backoffMs);
              continue;
            }
            throw attemptErr;
          }
        }

        throw lastError || new Error('تعذر إتمام المعاملة بعد عدة محاولات.');
      });

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('financial-transaction-committed', {
          detail: {
            uid: user.uid,
            patch: result.committedFields,
            timestamp: Date.now()
          }
        }));
      }

      return {
        success: true,
        newGold: result.newGold,
        newGems: result.newGems
      };
    } catch (error: any) {
      // Check for offline / network errors during execution
      const errMsg = error?.message || String(error);
      const isNetworkErr = 
        errMsg.includes('offline') || 
        errMsg.includes('unavailable') || 
        errMsg.includes('network') ||
        errMsg.includes('failed to fetch');

      if (isNetworkErr || !isNetworkOnline()) {
        notifyOfflineBlocked(params.reason);
        return {
          success: false,
          isOffline: true,
          error: 'انقطع الاتصال بالإنترنت أثناء تنفيذ العملية. تم إلغاء المعاملة بأمان.'
        };
      }

      const isConflictErr = isVersionConflictError(error);
      if (isConflictErr) {
        console.warn('Financial transaction conflict after retries:', errMsg);
      } else {
        console.error('Financial transaction failed:', error);
      }

      // Handle standard Firestore error tracking if needed
      try {
        handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
      } catch (e) {}

      const userFacingMsg = isConflictErr
        ? '⚠️ حدث تزامن مزدوج مع السحابة أثناء حفظ العملية، يرجى المحاولة مرة أخرى.'
        : errMsg.startsWith('⚠️')
          ? errMsg
          : `❌ تعذر إتمام العملية: ${errMsg}`;

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('financial-transaction-error', {
          detail: {
            message: userFacingMsg,
            reason: params.reason,
            timestamp: Date.now()
          }
        }));
      }

      return {
        success: false,
        error: userFacingMsg
      };
    }
  }

  // 3. Guest / Local session (when online)
  if (params.paymentOrderId) {
    return {
      success: false,
      error: '⚠️ يجب تسجيل الدخول بحساب حقيقي مرتبط بالسحابة لإتمام عمليات الشحن المالي.'
    };
  }

  // Still strictly verifies navigator.onLine
  if (params.onLocalApply) {
    params.onLocalApply({
      newGold: 0,
      newGems: 0
    });
  }

  return {
    success: true
  };
};
