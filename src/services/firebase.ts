import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  initializeFirestore,
  getFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  setLogLevel,
  doc,
  collection,
  setDoc,
  deleteDoc,
  getDoc,
  getDocs,
  getDocFromServer,
  getDocsFromServer,
  onSnapshot,
  query,
  where,
  orderBy,
  limit,
  Unsubscribe,
} from 'firebase/firestore';
import { getAuth } from 'firebase/auth';
import { getAnalytics, isSupported } from 'firebase/analytics';
import { User, Transaction, ReferralRecord, DepositRequest, CompanyAccount, CommunityLinks, AppNotification, SafeWithdrawalAccount, AppPricing, DevicePushBroadcast, DeviceSubscriber, AdminQuickCode, SupportChatMessage, SupportChatThread } from '../types/index.ts';
import { sortTransactionsNewestFirst } from '../utils/transactionSort.ts';
import { extractReferralCodeFromEmail } from '../utils/referral.ts';
import { isGmailAddress } from '../utils/emailValidation.ts';
// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
export const firebaseConfig = {
  apiKey: "AIzaSyD2t6CeOvXrLlbBrZ2HcTJStLG2UdKfeLc",
  authDomain: "nexplay-c19dc.firebaseapp.com",
  projectId: "nexplay-c19dc",
  storageBucket: "nexplay-c19dc.firebasestorage.app",
  messagingSenderId: "773636004337",
  appId: "1:773636004337:web:4f0b6a7846e24fa9bfcc50",
  measurementId: "G-V8B5KM4G34"
};

// Initialize Firebase
export const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

export let analytics: ReturnType<typeof getAnalytics> | null = null;
if (typeof window !== 'undefined') {
  try {
    analytics = getAnalytics(app);
  } catch {
    isSupported().then((supported) => {
      if (supported) {
        analytics = getAnalytics(app);
      }
    }).catch(() => {});
  }
}

// Silence internal offline retry and backoff logs to keep console clean
try {
  setLogLevel('silent');
} catch {
  // Ignore in environments where setLogLevel is restricted
}

// Configure Firestore with persistent IndexedDB cache (fallback to memory cache in private browsing)
// Persistent cache dramatically cuts daily read usage across page refreshes & keeps settings available offline
function initFirestoreInstance() {
  try {
    return initializeFirestore(app, {
      experimentalAutoDetectLongPolling: true,
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    });
  } catch {
    try {
      return initializeFirestore(app, {
        experimentalAutoDetectLongPolling: true,
        localCache: memoryLocalCache(),
      });
    } catch {
      return getFirestore(app);
    }
  }
}

export const db = initFirestoreInstance();
export const auth = getAuth(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

let isQuotaExhaustedState = false;
let quotaResetTimer: any = null;

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('firestore_read_timeout'));
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export function isFirestoreQuotaExhausted(): boolean {
  return isQuotaExhaustedState;
}

export function setFirestoreQuotaExhausted(val: boolean = true) {
  if (isQuotaExhaustedState !== val) {
    isQuotaExhaustedState = val;
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('9jacash_quota_status_change', { detail: { exceeded: val } }));
    }
  }

  if (val) {
    if (quotaResetTimer) clearTimeout(quotaResetTimer);
    // Automatically attempt reconnection after a 20s cooldown so operations don't freeze indefinitely
    quotaResetTimer = setTimeout(() => {
      isQuotaExhaustedState = false;
    }, 20000);
  }
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): FirestoreErrorInfo {
  const errMsg = error instanceof Error ? error.message : String(error);
  const isQuota =
    errMsg.toLowerCase().includes('quota') ||
    errMsg.includes('resource-exhausted') ||
    errMsg.includes('Resource has been exhausted');

  if (isQuota) {
    setFirestoreQuotaExhausted(true);
  }

  const errInfo: FirestoreErrorInfo = {
    error: errMsg,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((p) => ({
          providerId: p.providerId,
          email: p.email,
        })) || [],
    },
    operationType,
    path,
  };

  // If transient network offline, backend unavailable, or quota notification, handle gracefully without console spam
  if (
    isQuota ||
    errMsg.includes('unavailable') ||
    errMsg.includes('offline') ||
    errMsg.includes('Could not reach') ||
    errMsg.includes('connection failed') ||
    errMsg.includes('Failed to get document')
  ) {
    return errInfo;
  }

  console.warn('Firestore Operation Notice: ', JSON.stringify(errInfo));
  return errInfo;
}

/**
 * Sanitizes an object before writing to Firestore, stripping `undefined` fields
 * which Firestore rejects as unsupported values.
 */
export function sanitizeForFirestore<T>(data: T): T {
  if (data === null || data === undefined) {
    return null as any;
  }
  if (Array.isArray(data)) {
    return data.map((item) => sanitizeForFirestore(item)) as any;
  }
  if (typeof data === 'object') {
    const sanitized: Record<string, any> = {};
    for (const [key, value] of Object.entries(data as Record<string, any>)) {
      if (value !== undefined) {
        sanitized[key] = sanitizeForFirestore(value);
      }
    }
    return sanitized as T;
  }
  return data;
}

// -------------------------------------------------------------
// FIRESTORE REAL-TIME SYNCHRONIZATION HELPERS
// -------------------------------------------------------------

const USERS_COLLECTION = 'users';
const TRANSACTIONS_COLLECTION = 'transactions';
const REFERRALS_COLLECTION = 'referrals';
const DEPOSITS_COLLECTION = 'deposit_requests';
const SETTINGS_COLLECTION = 'app_settings';
const NOTIFICATIONS_COLLECTION = 'notifications';
const SAFE_PAYOUTS_COLLECTION = 'safe_payout_accounts';

// Track recently attempted non-Gmail purges so transient quota limits don't cause tight retry loops
const nonGmailPurgeAttempts = new Map<string, number>();

/**
 * Permanently deletes a non-@gmail.com user account and its associated documents from Firestore.
 */
export async function purgeNonGmailUserFromFirestore(
  userId?: string,
  firestoreDocId?: string
): Promise<boolean> {
  const ids = Array.from(
    new Set([userId, firestoreDocId].map((v) => String(v || '').trim()).filter(Boolean))
  );
  if (ids.length === 0) return false;
  if (isFirestoreQuotaExhausted()) return false;

  const now = Date.now();
  const dedupeKey = ids.join('|');
  const lastAttempt = nonGmailPurgeAttempts.get(dedupeKey) || 0;
  if (now - lastAttempt < 25000) {
    return false;
  }
  nonGmailPurgeAttempts.set(dedupeKey, now);

  let deletedAny = false;
  for (const id of ids) {
    try {
      await deleteDoc(doc(db, USERS_COLLECTION, id));
      deletedAny = true;
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${USERS_COLLECTION}/${id}`);
    }
    try {
      await deleteDoc(doc(db, SUPPORT_CHATS_COLLECTION, id));
    } catch {
      // Ignore missing support chat doc
    }
  }

  // Clean up any associated collections for the primary userId
  const primaryId = ids[0];
  if (primaryId && !isFirestoreQuotaExhausted()) {
    const relatedCleanups: Array<Promise<void>> = [
      (async () => {
        try {
          const snap = await getDocs(query(collection(db, TRANSACTIONS_COLLECTION), where('userId', '==', primaryId)));
          await Promise.allSettled(snap.docs.map((d) => deleteDoc(doc(db, TRANSACTIONS_COLLECTION, d.id))));
        } catch {}
      })(),
      (async () => {
        try {
          const snap = await getDocs(query(collection(db, DEPOSITS_COLLECTION), where('userId', '==', primaryId)));
          await Promise.allSettled(snap.docs.map((d) => deleteDoc(doc(db, DEPOSITS_COLLECTION, d.id))));
        } catch {}
      })(),
      (async () => {
        try {
          const snap = await getDocs(query(collection(db, SAFE_PAYOUTS_COLLECTION), where('userId', '==', primaryId)));
          await Promise.allSettled(snap.docs.map((d) => deleteDoc(doc(db, SAFE_PAYOUTS_COLLECTION, d.id))));
        } catch {}
      })(),
      (async () => {
        try {
          const snap = await getDocs(query(collection(db, NOTIFICATIONS_COLLECTION), where('targetUserId', '==', primaryId)));
          await Promise.allSettled(snap.docs.map((d) => deleteDoc(doc(db, NOTIFICATIONS_COLLECTION, d.id))));
        } catch {}
      })(),
      (async () => {
        try {
          const [asReferred, asReferrer] = await Promise.allSettled([
            getDocs(query(collection(db, REFERRALS_COLLECTION), where('referredUserId', '==', primaryId))),
            getDocs(query(collection(db, REFERRALS_COLLECTION), where('referrerId', '==', primaryId))),
          ]);
          const docIds = new Set<string>();
          if (asReferred.status === 'fulfilled') asReferred.value.docs.forEach((d) => docIds.add(d.id));
          if (asReferrer.status === 'fulfilled') asReferrer.value.docs.forEach((d) => docIds.add(d.id));
          await Promise.allSettled(Array.from(docIds).map((id) => deleteDoc(doc(db, REFERRALS_COLLECTION, id))));
        } catch {}
      })(),
    ];
    await Promise.allSettled(relatedCleanups);
  }

  return deletedAny;
}

// 1. User Profiles & Balance Sync
export async function saveUserToFirestore(
  user: User,
  options?: { forceAttempt?: boolean }
): Promise<{ ok: boolean; error?: string; quotaExceeded?: boolean }> {
  if (!user?.id) return { ok: false, error: 'Invalid user ID.' };
  // Strictly forbid non-@gmail.com accounts from existing in Firestore: delete immediately instead of saving
  if (!isGmailAddress(user.email)) {
    purgeNonGmailUserFromFirestore(user.id).catch(() => {});
    return { ok: false, error: 'Only @gmail.com email addresses are allowed.' };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, error: 'You are offline. Connect to the internet and try again.' };
  }
  if (!options?.forceAttempt && isFirestoreQuotaExhausted()) {
    return { ok: false, error: 'Database daily quota exceeded.', quotaExceeded: true };
  }
  const path = `${USERS_COLLECTION}/${user.id}`;
  const updatedAtIso = user.updatedAt || new Date().toISOString();
  try {
    // Keep at most 4 recent submittedRequests with compact thumbnails on the user document
    // so profilePicture, balances, and withdrawal state never approach Firestore's 1MB limit.
    const trimmedUser: User = {
      ...user,
      ...(Array.isArray(user.submittedRequests)
        ? {
            submittedRequests: user.submittedRequests.slice(0, 4).map((r) => ({
              ...r,
              receiptUrl: r.receiptUrl && r.receiptUrl.length > 45000 ? '' : r.receiptUrl,
            })),
          }
        : {}),
      ...(user.supportChat && Array.isArray(user.supportChat.messages)
        ? {
            supportChat: {
              ...user.supportChat,
              userProfilePicture: '',
              messages: user.supportChat.messages.slice(-40),
            },
          }
        : {}),
    };
    const sanitized = sanitizeForFirestore({
      ...trimmedUser,
      updatedAt: updatedAtIso,
    });
    await setDoc(doc(db, USERS_COLLECTION, user.id), sanitized, { merge: true });
    return { ok: true };
  } catch (error) {
    // Fallback: strip embedded receipts & bulky chat history so core balance, withdrawal & profilePicture always save
    try {
      const lightUser = sanitizeForFirestore({
        ...user,
        submittedRequests: (user.submittedRequests || []).slice(0, 4).map((r) => ({
          ...r,
          receiptUrl: '',
        })),
        supportChat: user.supportChat
          ? {
              ...user.supportChat,
              userProfilePicture: '',
              messages: (user.supportChat.messages || []).slice(-15),
            }
          : user.supportChat,
        updatedAt: updatedAtIso,
      });
      await setDoc(doc(db, USERS_COLLECTION, user.id), lightUser, { merge: true });
      return { ok: true };
    } catch (retryErr) {
      const info = handleFirestoreError(retryErr, OperationType.WRITE, path);
      const errText = info.error || 'Failed to save user to server.';
      const quotaExceeded =
        errText.toLowerCase().includes('quota') ||
        errText.toLowerCase().includes('resource-exhausted') ||
        errText.toLowerCase().includes('resource has been exhausted');
      return { ok: false, error: errText, quotaExceeded };
    }
  }
}

function validateOrPurgeCloudUser(data: User, docId: string): User | null {
  if (!data || !isGmailAddress(data.email)) {
    purgeNonGmailUserFromFirestore(data?.id || docId, docId).catch(() => {});
    return null;
  }
  return {
    ...data,
    id: data.id || docId,
    referralCode: data.referralCode || extractReferralCodeFromEmail(data.email || ''),
  };
}

export type ServerUserVerifyResult =
  | { status: 'exists'; user: User }
  | { status: 'not_found' }
  | { status: 'error'; quotaExceeded?: boolean; error?: string };

/**
 * Authoritatively checks the LIVE Firestore server (never local IndexedDB cache)
 * to confirm whether a user's email/data actually exists on the Admin Dashboard.
 */
export async function verifyUserExistsOnServerInFirestore(
  userId?: string,
  email?: string
): Promise<ServerUserVerifyResult> {
  const cleanUid = (userId || '').trim();
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanUid && !cleanEmail) {
    return { status: 'not_found' };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { status: 'error', error: 'offline' };
  }
  if (isFirestoreQuotaExhausted()) {
    return { status: 'error', quotaExceeded: true, error: 'Quota exceeded.' };
  }

  let confirmedServerReachable = false;

  try {
    // 1. Direct single-doc lookup by userId against LIVE Firestore server (never stale IndexedDB cache)
    if (cleanUid) {
      const directSnap = await withTimeout(getDocFromServer(doc(db, USERS_COLLECTION, cleanUid)), 5000);
      confirmedServerReachable = true;
      if (directSnap.exists()) {
        const valid = validateOrPurgeCloudUser(directSnap.data() as User, directSnap.id);
        if (valid) {
          return { status: 'exists', user: valid };
        }
        return { status: 'not_found' };
      }
    }

    // 2. Fallback query by email against LIVE Firestore server (only if direct doc ID didn't exist, bounded to 1 doc)
    if (cleanEmail) {
      const qEmail = query(collection(db, USERS_COLLECTION), where('email', '==', cleanEmail), limit(1));
      const snapEmail = await withTimeout(getDocsFromServer(qEmail), 5000);
      confirmedServerReachable = true;
      if (!snapEmail.empty) {
        const d = snapEmail.docs[0];
        const valid = validateOrPurgeCloudUser(d.data() as User, d.id);
        if (valid) {
          return { status: 'exists', user: valid };
        }
        return { status: 'not_found' };
      }
    }

    if (confirmedServerReachable) {
      return { status: 'not_found' };
    }
    return { status: 'error', error: 'Could not reach server' };
  } catch (error) {
    const info = handleFirestoreError(error, OperationType.GET, `${USERS_COLLECTION}/${cleanUid || cleanEmail}`);
    const errText = info.error || 'Server verification failed';
    const quotaExceeded =
      errText.toLowerCase().includes('quota') ||
      errText.toLowerCase().includes('resource-exhausted') ||
      errText.toLowerCase().includes('resource has been exhausted');
    return { status: 'error', quotaExceeded, error: errText };
  }
}

/**
 * Fast, bounded email duplicate check used during registration so users never wait on slow server probes.
 */
export async function checkEmailExistsFastInFirestore(
  email: string,
  timeoutMs = 1400
): Promise<'exists' | 'not_found' | 'timeout_or_error'> {
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail) return 'not_found';
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'timeout_or_error';
  if (isFirestoreQuotaExhausted()) return 'timeout_or_error';

  const lookup = (async (): Promise<'exists' | 'not_found' | 'timeout_or_error'> => {
    try {
      const qEmail = query(collection(db, USERS_COLLECTION), where('email', '==', cleanEmail), limit(1));
      const snap = await getDocs(qEmail);
      if (snap.empty) return 'not_found';
      const d = snap.docs[0];
      const valid = validateOrPurgeCloudUser(d.data() as User, d.id);
      return valid ? 'exists' : 'not_found';
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `${USERS_COLLECTION}/${cleanEmail}`);
      return 'timeout_or_error';
    }
  })();

  const timer = new Promise<'timeout_or_error'>((resolve) =>
    setTimeout(() => resolve('timeout_or_error'), timeoutMs)
  );

  return Promise.race([lookup, timer]);
}

export async function findUserByEmailOrIdInFirestore(identifier: string): Promise<User | null> {
  if (!identifier || isFirestoreQuotaExhausted()) return null;
  const clean = identifier.trim().toLowerCase();
  const raw = identifier.trim();

  try {
    // 1. If identifier looks like an email, run a single bounded email query first (1 read)
    if (clean.includes('@')) {
      const qEmail = query(collection(db, USERS_COLLECTION), where('email', '==', clean), limit(1));
      const snapEmail = await withTimeout(getDocs(qEmail), 4500);
      if (!snapEmail.empty) {
        const d = snapEmail.docs[0];
        return validateOrPurgeCloudUser(d.data() as User, d.id);
      }

      if (raw !== clean) {
        const qEmailRaw = query(collection(db, USERS_COLLECTION), where('email', '==', raw), limit(1));
        const snapEmailRaw = await withTimeout(getDocs(qEmailRaw), 4500);
        if (!snapEmailRaw.empty) {
          const d = snapEmailRaw.docs[0];
          return validateOrPurgeCloudUser(d.data() as User, d.id);
        }
      }
      return null;
    }

    // 2. Direct document lookup by ID (1 read)
    const directSnap = await withTimeout(getDoc(doc(db, USERS_COLLECTION, raw)), 4500);
    if (directSnap.exists()) {
      return validateOrPurgeCloudUser(directSnap.data() as User, directSnap.id);
    }

    // 3. Query by id field (bounded to 1 doc; never scan entire users collection)
    const qId = query(collection(db, USERS_COLLECTION), where('id', '==', raw), limit(1));
    const snapId = await withTimeout(getDocs(qId), 4500);
    if (!snapId.empty) {
      const d = snapId.docs[0];
      return validateOrPurgeCloudUser(d.data() as User, d.id);
    }

    return null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `${USERS_COLLECTION}/${identifier}`);
    return null;
  }
}

export async function getUserFromFirestore(userId: string): Promise<User | null> {
  if (!userId) return null;
  return findUserByEmailOrIdInFirestore(userId);
}

export async function deleteUserFromFirestore(userId: string): Promise<boolean> {
  const path = `${USERS_COLLECTION}/${userId}`;
  try {
    await deleteDoc(doc(db, USERS_COLLECTION, userId));
    try {
      await deleteDoc(doc(db, SUPPORT_CHATS_COLLECTION, userId));
    } catch {}
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
    return false;
  }
}

export async function getAllUsersFromFirestore(): Promise<User[]> {
  if (isFirestoreQuotaExhausted()) return [];
  const path = USERS_COLLECTION;
  try {
    const snap = await getDocs(collection(db, USERS_COLLECTION));
    const validUsers: User[] = [];
    for (const d of snap.docs) {
      const data = d.data() as User;
      const valid = validateOrPurgeCloudUser(data, d.id);
      if (valid) {
        validUsers.push(valid);
      }
    }
    return validUsers;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
    return [];
  }
}

/**
 * Fast, parallel indexed lookup for a referrer by referralCode, email, or membershipId.
 * Avoids full collection scans and uses a tight timeout so registration stays snappy.
 */
export async function findUserByReferralCodeInFirestore(
  code: string,
  timeoutMs = 1500
): Promise<User | null> {
  if (!code || isFirestoreQuotaExhausted()) return null;
  const clean = code.trim().toLowerCase();
  const cleanHandle = clean.includes('@') ? extractReferralCodeFromEmail(clean) : clean;

  const searchOperation = (async (): Promise<User | null> => {
    try {
      const queries = [
        getDocs(query(collection(db, USERS_COLLECTION), where('referralCode', '==', cleanHandle), limit(1))),
      ];

      if (clean.includes('@')) {
        queries.push(
          getDocs(query(collection(db, USERS_COLLECTION), where('email', '==', clean), limit(1)))
        );
      } else {
        queries.push(
          getDocs(query(collection(db, USERS_COLLECTION), where('email', '==', `${cleanHandle}@gmail.com`), limit(1)))
        );
        queries.push(
          getDocs(query(collection(db, USERS_COLLECTION), where('membershipId', '==', clean.toUpperCase()), limit(1)))
        );
      }

      const settled = await Promise.allSettled(queries);
      for (const res of settled) {
        if (res.status === 'fulfilled' && !res.value.empty) {
          const docSnap = res.value.docs[0];
          const valid = validateOrPurgeCloudUser(docSnap.data() as User, docSnap.id);
          if (valid) return valid;
        }
      }
      return null;
    } catch (err) {
      console.warn('Failed to query referrer from Firestore:', err);
      return null;
    }
  })();

  const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs));
  return Promise.race([searchOperation, timeoutPromise]);
}

export function subscribeToAllUsers(
  onUpdate: (users: User[], meta: { fromCache: boolean }) => void
): Unsubscribe {
  const path = USERS_COLLECTION;
  try {
    return onSnapshot(
      collection(db, USERS_COLLECTION),
      (snap) => {
        try {
          const validUsers: User[] = [];
          for (const d of snap.docs) {
            const data = d.data() as User;
            const valid = validateOrPurgeCloudUser(data, d.id);
            if (valid) {
              validUsers.push(valid);
            }
          }
          onUpdate(validUsers, { fromCache: Boolean(snap.metadata?.fromCache) });
        } catch (e) {
          console.warn('Error processing users snapshot', e);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );
  } catch {
    return () => {};
  }
}

/**
 * Direct, lightweight Firestore write for toggling P Center (Partners Cashout Line)
 * so the user's dashboard receives the update immediately without waiting on full-doc writes
 * or being blocked by transient read-quota cooldowns.
 */
export async function updateUserPartnerCenterInFirestore(
  userId: string,
  email: string,
  enabled: boolean,
  partnerCenterStatus?: User['partnerCenterStatus']
): Promise<{ ok: boolean; error?: string; quotaExceeded?: boolean }> {
  const cleanUid = (userId || '').trim();
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanUid || !isGmailAddress(cleanEmail)) {
    return { ok: false, error: 'Invalid Gmail user record.' };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, error: 'Offline. Connect to the internet to sync P Center.' };
  }

  const nowIso = new Date().toISOString();
  const patch = sanitizeForFirestore({
    id: cleanUid,
    email: cleanEmail,
    isPartnerCenterEnabled: Boolean(enabled),
    ...(partnerCenterStatus ? { partnerCenterStatus } : {}),
    updatedAt: nowIso,
  });

  try {
    // 1. Always write directly to primary doc users/{userId}
    await setDoc(doc(db, USERS_COLLECTION, cleanUid), patch, { merge: true });

    // 2. Also patch any legacy doc whose Firestore doc ID differs from user.id
    try {
      const qEmail = query(collection(db, USERS_COLLECTION), where('email', '==', cleanEmail));
      const snap = await getDocs(qEmail);
      const extraWrites: Promise<void>[] = [];
      snap.docs.forEach((d) => {
        if (d.id !== cleanUid) {
          extraWrites.push(setDoc(doc(db, USERS_COLLECTION, d.id), patch, { merge: true }));
        }
      });
      if (extraWrites.length > 0) {
        await Promise.allSettled(extraWrites);
      }
    } catch {
      // Primary doc already succeeded
    }

    return { ok: true };
  } catch (error) {
    const info = handleFirestoreError(error, OperationType.WRITE, `${USERS_COLLECTION}/${cleanUid}`);
    const errText = info.error || 'Failed to sync P Center status.';
    const quotaExceeded =
      errText.toLowerCase().includes('quota') ||
      errText.toLowerCase().includes('resource-exhausted') ||
      errText.toLowerCase().includes('resource has been exhausted');
    return { ok: false, error: errText, quotaExceeded };
  }
}

/**
 * Direct real-time listener for a single logged-in user's Firestore document (plus email match)
 * so admin toggles like P Center appear immediately on the user's dashboard without waiting
 * for full collection broadcasts.
 */
export function subscribeToUserProfile(
  userId: string,
  email: string | undefined,
  onUpdate: (cloudUser: User, meta: { fromCache: boolean }) => void,
  onDeleted?: () => void
): Unsubscribe {
  const cleanUid = (userId || '').trim();
  const cleanEmail = (email || '').trim().toLowerCase();
  const unsubs: Unsubscribe[] = [];

  if (cleanUid) {
    try {
      const unsubDoc = onSnapshot(
        doc(db, USERS_COLLECTION, cleanUid),
        (snap) => {
          const fromCache = Boolean(snap.metadata?.fromCache);
          if (!snap.exists()) {
            if (!fromCache && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
              onDeleted?.();
            }
            return;
          }
          const valid = validateOrPurgeCloudUser(snap.data() as User, snap.id);
          if (valid) {
            onUpdate(valid, { fromCache });
          } else if (!fromCache && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
            onDeleted?.();
          }
        },
        (error) => {
          handleFirestoreError(error, OperationType.GET, `${USERS_COLLECTION}/${cleanUid}`);
        }
      );
      unsubs.push(unsubDoc);
    } catch {
      // Ignore listener setup error
    }
  } else if (cleanEmail && isGmailAddress(cleanEmail)) {
    // Only fall back to an email query listener when userId is unavailable (saves 1 listener per user)
    try {
      const qEmail = query(collection(db, USERS_COLLECTION), where('email', '==', cleanEmail), limit(1));
      const unsubEmail = onSnapshot(
        qEmail,
        (snap) => {
          const fromCache = Boolean(snap.metadata?.fromCache);
          if (snap.empty) {
            if (!fromCache && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
              onDeleted?.();
            }
            return;
          }
          const chosen = snap.docs[0];
          const valid = validateOrPurgeCloudUser(chosen.data() as User, chosen.id);
          if (valid) {
            onUpdate(valid, { fromCache });
          } else if (!fromCache && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
            onDeleted?.();
          }
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, `${USERS_COLLECTION}?email=${cleanEmail}`);
        }
      );
      unsubs.push(unsubEmail);
    } catch {
      // Ignore listener setup error
    }
  }

  return () => {
    unsubs.forEach((fn) => {
      try {
        fn();
      } catch {}
    });
  };
}

// 2. Transactions Sync
export async function saveTransactionToFirestore(tx: Transaction, userId: string): Promise<void> {
  if (isFirestoreQuotaExhausted()) return;
  const path = `${TRANSACTIONS_COLLECTION}/${tx.id}`;
  try {
    const sanitized = sanitizeForFirestore({
      ...tx,
      userId,
      createdAt: tx.createdAt || new Date().toISOString(),
      timestamp: tx.timestamp || Date.now(),
    });
    await setDoc(doc(db, TRANSACTIONS_COLLECTION, tx.id), sanitized, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeToUserTransactions(userId: string, onUpdate: (txs: Transaction[]) => void): Unsubscribe {
  const path = TRANSACTIONS_COLLECTION;
  try {
    const q = query(collection(db, TRANSACTIONS_COLLECTION), where('userId', '==', userId));
    return onSnapshot(
      q,
      (snap) => {
        try {
          const rawTxs = snap.docs.map((d) => d.data() as Transaction);
          const sortedTxs = sortTransactionsNewestFirst(rawTxs);
          onUpdate(sortedTxs);
        } catch (e) {
          console.warn('Error processing user transactions snapshot', e);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );
  } catch {
    return () => {};
  }
}

export function subscribeToAllTransactions(onUpdate: (txs: (Transaction & { userId?: string })[]) => void): Unsubscribe {
  const path = TRANSACTIONS_COLLECTION;
  try {
    return onSnapshot(
      collection(db, TRANSACTIONS_COLLECTION),
      (snap) => {
        try {
          const rawTxs = snap.docs.map((d) => d.data() as (Transaction & { userId?: string }));
          const sortedTxs = sortTransactionsNewestFirst(rawTxs);
          onUpdate(sortedTxs);
        } catch (e) {
          console.warn('Error processing all transactions snapshot', e);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );
  } catch {
    return () => {};
  }
}

// 3. Referral Records Sync
export async function saveReferralRecordToFirestore(record: ReferralRecord): Promise<void> {
  if (isFirestoreQuotaExhausted()) return;
  const path = `${REFERRALS_COLLECTION}/${record.id}`;
  try {
    const sanitized = sanitizeForFirestore({
      ...record,
      createdAt: new Date().toISOString(),
    });
    await setDoc(doc(db, REFERRALS_COLLECTION, record.id), sanitized, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteReferralRecordFromFirestore(id: string): Promise<void> {
  if (!id || isFirestoreQuotaExhausted()) return;
  const path = `${REFERRALS_COLLECTION}/${id}`;
  try {
    await deleteDoc(doc(db, REFERRALS_COLLECTION, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// 0. Connection Test
export async function testConnection(): Promise<boolean> {
  if (isFirestoreQuotaExhausted()) return false;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : String(error);
    if (errMsg.toLowerCase().includes('quota') || errMsg.includes('resource-exhausted')) {
      setFirestoreQuotaExhausted(true);
    }
    return false;
  }
}

export function subscribeToReferrals(onUpdate: (referrals: ReferralRecord[]) => void): Unsubscribe {
  const path = REFERRALS_COLLECTION;
  try {
    return onSnapshot(
      collection(db, REFERRALS_COLLECTION),
      (snap) => {
        try {
          const records = snap.docs.map((d) => d.data() as ReferralRecord);
          onUpdate(records);
        } catch (e) {
          console.warn('Error processing referrals snapshot', e);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );
  } catch {
    return () => {};
  }
}

export function subscribeToUserReferrals(
  referrerId: string,
  onUpdate: (referrals: ReferralRecord[]) => void
): Unsubscribe {
  if (!referrerId) return () => {};
  const path = REFERRALS_COLLECTION;
  try {
    const q = query(collection(db, REFERRALS_COLLECTION), where('referrerId', '==', referrerId), limit(100));
    return onSnapshot(
      q,
      (snap) => {
        try {
          const records = snap.docs.map((d) => d.data() as ReferralRecord);
          onUpdate(records);
        } catch (e) {
          console.warn('Error processing user referrals snapshot', e);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );
  } catch {
    return () => {};
  }
}

export const subscribeToAllReferrals = subscribeToReferrals;

// 4. Deposit & Quick Code Requests Sync
export async function saveDepositRequestToFirestore(deposit: DepositRequest): Promise<void> {
  const docId = deposit.id || `dpr_${Date.now()}`;
  const path = `${DEPOSITS_COLLECTION}/${docId}`;
  try {
    const sanitized = sanitizeForFirestore({
      ...deposit,
      id: docId,
      status: deposit.status || 'pending',
      updatedAt: new Date().toISOString(),
    });
    await setDoc(doc(db, DEPOSITS_COLLECTION, docId), sanitized, { merge: true });
  } catch (error) {
    // Only strip receiptUrl if it exceeded 750KB (Firestore limit is 1MB)
    if (deposit.receiptUrl && deposit.receiptUrl.length > 750000) {
      try {
        const fallbackSanitized = sanitizeForFirestore({
          ...deposit,
          id: docId,
          receiptUrl: '',
          status: deposit.status || 'pending',
          updatedAt: new Date().toISOString(),
        });
        await setDoc(doc(db, DEPOSITS_COLLECTION, docId), fallbackSanitized, { merge: true });
        return;
      } catch (retryErr) {
        handleFirestoreError(retryErr, OperationType.WRITE, path);
        return;
      }
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteDepositRequestFromFirestore(id: string): Promise<void> {
  if (!id || isFirestoreQuotaExhausted()) return;
  const path = `${DEPOSITS_COLLECTION}/${id}`;
  try {
    await deleteDoc(doc(db, DEPOSITS_COLLECTION, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function getAllDepositRequestsFromFirestore(): Promise<DepositRequest[]> {
  if (isFirestoreQuotaExhausted()) return [];
  const path = DEPOSITS_COLLECTION;
  try {
    const snap = await getDocs(collection(db, DEPOSITS_COLLECTION));
    return snap.docs.map((d) => {
      const data = d.data() as DepositRequest;
      return {
        ...data,
        id: data.id || d.id,
        status: data.status || 'pending',
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
    return [];
  }
}

export function subscribeToUserDepositRequests(
  userId: string,
  onUpdate: (requests: DepositRequest[]) => void
): Unsubscribe {
  if (!userId) return () => {};
  const path = DEPOSITS_COLLECTION;
  try {
    const q = query(collection(db, DEPOSITS_COLLECTION), where('userId', '==', userId));
    return onSnapshot(
      q,
      (snap) => {
        try {
          const requests = snap.docs.map((d) => {
            const data = d.data() as DepositRequest;
            return {
              ...data,
              id: data.id || d.id,
              status: data.status || 'pending',
            };
          });
          onUpdate(requests);
        } catch (e) {
          console.warn('Error processing user deposit requests snapshot', e);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );
  } catch {
    return () => {};
  }
}

export function subscribeToDepositRequests(onUpdate: (requests: DepositRequest[]) => void): Unsubscribe {
  const path = DEPOSITS_COLLECTION;
  try {
    return onSnapshot(
      collection(db, DEPOSITS_COLLECTION),
      (snap) => {
        try {
          const requests = snap.docs.map((d) => {
            const data = d.data() as DepositRequest;
            return {
              ...data,
              id: data.id || d.id,
              status: data.status || 'pending',
            };
          });
          onUpdate(requests);
        } catch (e) {
          console.warn('Error processing deposit requests snapshot', e);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );
  } catch {
    return () => {};
  }
}

// 5. Company Bank Account Settings Sync
export function normalizeCompanyAccount(raw: Partial<CompanyAccount> | null | undefined): CompanyAccount | null {
  if (!raw || typeof raw !== 'object') return null;
  const accountNumber = String(raw.accountNumber || '').trim();
  const bankName = String(raw.bankName || '').trim();
  const accountName = String(raw.accountName || '').trim();
  const hasValidDetails =
    accountNumber.length > 0 &&
    accountNumber !== '9048291048' &&
    bankName.length > 0;
  const isConfigured = raw.isConfigured === false ? false : hasValidDetails;

  return {
    accountNumber: isConfigured ? accountNumber : '',
    bankName: isConfigured ? bankName : '',
    accountName: isConfigured ? accountName : '',
    isConfigured,
    updatedAt: raw.updatedAt || '',
  };
}

export function isValidCompanyAccount(account: Partial<CompanyAccount> | null | undefined): boolean {
  const normalized = normalizeCompanyAccount(account);
  return Boolean(normalized && normalized.isConfigured && normalized.accountNumber && normalized.bankName);
}

export async function saveCompanyAccountToFirestore(
  account: CompanyAccount
): Promise<{ ok: boolean; error?: string; quotaExceeded?: boolean }> {
  const path = `${SETTINGS_COLLECTION}/company_account`;
  try {
    const accountNumber = String(account.accountNumber || '').trim();
    const bankName = String(account.bankName || '').trim();
    const accountName = String(account.accountName || '').trim();
    const isConfigured =
      account.isConfigured === false ? false : Boolean(accountNumber && bankName);

    const sanitized = sanitizeForFirestore({
      accountNumber: isConfigured ? accountNumber : '',
      bankName: isConfigured ? bankName : '',
      accountName: isConfigured ? accountName : '',
      isConfigured,
      updatedAt: account.updatedAt || new Date().toISOString(),
    });
    await setDoc(doc(db, SETTINGS_COLLECTION, 'company_account'), sanitized, { merge: true });
    return { ok: true };
  } catch (error) {
    const info = handleFirestoreError(error, OperationType.WRITE, path);
    const errText = info.error || 'Failed to sync company account to cloud database.';
    const quotaExceeded =
      errText.toLowerCase().includes('quota') ||
      errText.toLowerCase().includes('resource-exhausted') ||
      errText.toLowerCase().includes('resource has been exhausted');
    return { ok: false, error: errText, quotaExceeded };
  }
}

function parseRestFirestoreString(field: any): string {
  if (!field || typeof field !== 'object') return '';
  if (typeof field.stringValue === 'string') return field.stringValue;
  if (typeof field.integerValue === 'string') return field.integerValue;
  return '';
}

async function fetchCompanyAccountViaRest(timeoutMs = 4500): Promise<CompanyAccount | null> {
  if (isFirestoreQuotaExhausted()) return null;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/(default)/documents/${SETTINGS_COLLECTION}/company_account`;
    const res = await fetch(url, {
      cache: 'no-store',
      signal: controller ? controller.signal : undefined,
    });
    if (res.status === 429) {
      setFirestoreQuotaExhausted(true);
      return null;
    }
    if (res.status === 404) {
      return {
        accountNumber: '',
        bankName: '',
        accountName: '',
        isConfigured: false,
      };
    }
    if (!res.ok) return null;
    const json = await res.json();
    const fields = json?.fields;
    if (!fields) {
      return {
        accountNumber: '',
        bankName: '',
        accountName: '',
        isConfigured: false,
      };
    }
    const raw: Partial<CompanyAccount> = {
      accountNumber: parseRestFirestoreString(fields.accountNumber),
      bankName: parseRestFirestoreString(fields.bankName),
      accountName: parseRestFirestoreString(fields.accountName),
      isConfigured:
        typeof fields.isConfigured?.booleanValue === 'boolean'
          ? fields.isConfigured.booleanValue
          : undefined,
      updatedAt: parseRestFirestoreString(fields.updatedAt),
    };
    return normalizeCompanyAccount(raw);
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function getCompanyAccountFromFirestore(forceFresh = false): Promise<CompanyAccount | null> {
  if (isFirestoreQuotaExhausted()) return null;
  const path = `${SETTINGS_COLLECTION}/company_account`;
  const docRef = doc(db, SETTINGS_COLLECTION, 'company_account');

  // When fresh server verification is requested (e.g. before showing payment details),
  // ALWAYS read from live Firestore server (REST first, then getDocFromServer) and NEVER return stale IndexedDB cache.
  if (forceFresh) {
    const restAcc = await fetchCompanyAccountViaRest(5500);
    if (restAcc) return restAcc;
    if (isFirestoreQuotaExhausted()) return null;

    try {
      const serverSnap = await withTimeout(getDocFromServer(docRef), 5000);
      if (serverSnap.exists()) {
        return normalizeCompanyAccount(serverSnap.data() as CompanyAccount);
      }
      return {
        accountNumber: '',
        bankName: '',
        accountName: '',
        isConfigured: false,
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, path);
      return null;
    }
  }

  // Standard single getDoc with a 4s timeout (uses persistent IndexedDB cache when warm, server when cold)
  try {
    const snap = await withTimeout(getDoc(docRef), 4000);
    if (snap.exists()) {
      return normalizeCompanyAccount(snap.data() as CompanyAccount);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }

  if (isFirestoreQuotaExhausted()) return null;

  // Fallback via direct HTTPS REST GET (bypasses stalled iOS Safari WebChannel/IndexedDB locks)
  return fetchCompanyAccountViaRest(4000);
}

export function subscribeToCompanyAccount(onUpdate: (account: CompanyAccount | null) => void): Unsubscribe {
  const path = `${SETTINGS_COLLECTION}/company_account`;
  let isDisposed = false;
  let activeUnsub: Unsubscribe | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let retryAttempt = 0;

  const attachListener = () => {
    if (isDisposed || isFirestoreQuotaExhausted()) return;
    try {
      activeUnsub = onSnapshot(
        doc(db, SETTINGS_COLLECTION, 'company_account'),
        (snap) => {
          retryAttempt = 0;
          try {
            if (snap.exists()) {
              const normalized = normalizeCompanyAccount(snap.data() as CompanyAccount);
              if (normalized) {
                onUpdate(normalized);
              }
            }
          } catch (e) {
            console.warn('Error processing company account snapshot', e);
          }
        },
        (error) => {
          handleFirestoreError(error, OperationType.GET, path);
          if (activeUnsub) {
            try {
              activeUnsub();
            } catch {}
            activeUnsub = null;
          }
          // Do not spin retry loops if daily quota is exhausted
          if (!isDisposed && !isFirestoreQuotaExhausted() && retryAttempt < 3) {
            const delayMs = Math.min(30000, 4000 * Math.pow(2, retryAttempt));
            retryAttempt += 1;
            if (retryTimer) clearTimeout(retryTimer);
            retryTimer = setTimeout(() => {
              if (!isDisposed && !isFirestoreQuotaExhausted()) {
                attachListener();
              }
            }, delayMs);
          }
        }
      );
    } catch {
      // Ignore attach errors
    }
  };

  attachListener();

  return () => {
    isDisposed = true;
    if (retryTimer) clearTimeout(retryTimer);
    if (activeUnsub) {
      try {
        activeUnsub();
      } catch {}
    }
  };
}

// 6. Community Links Settings Sync
export async function getCommunityLinksFromFirestore(): Promise<CommunityLinks | null> {
  if (isFirestoreQuotaExhausted()) return null;
  const path = `${SETTINGS_COLLECTION}/community_links`;
  try {
    const snap = await withTimeout(getDoc(doc(db, SETTINGS_COLLECTION, 'community_links')), 4000);
    return snap.exists() ? (snap.data() as CommunityLinks) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
    return null;
  }
}

export async function saveCommunityLinksToFirestore(links: CommunityLinks): Promise<void> {
  if (isFirestoreQuotaExhausted()) return;
  const path = `${SETTINGS_COLLECTION}/community_links`;
  try {
    const sanitized = sanitizeForFirestore({
      ...links,
      updatedAt: links.updatedAt || new Date().toISOString(),
    });
    await setDoc(doc(db, SETTINGS_COLLECTION, 'community_links'), sanitized, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeToCommunityLinks(onUpdate: (links: CommunityLinks | null) => void): Unsubscribe {
  const path = `${SETTINGS_COLLECTION}/community_links`;
  try {
    return onSnapshot(
      doc(db, SETTINGS_COLLECTION, 'community_links'),
      (snap) => {
        try {
          if (snap.exists()) {
            onUpdate(snap.data() as CommunityLinks);
          }
        } catch (e) {
          console.warn('Error processing community links snapshot', e);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, path);
      }
    );
  } catch {
    return () => {};
  }
}

// 6b. App Pricing Settings Sync (KYC & Quick Code Prices)
export async function getPricingFromFirestore(): Promise<AppPricing | null> {
  if (isFirestoreQuotaExhausted()) return null;
  const path = `${SETTINGS_COLLECTION}/pricing`;
  try {
    const snap = await withTimeout(getDoc(doc(db, SETTINGS_COLLECTION, 'pricing')), 4000);
    return snap.exists() ? (snap.data() as AppPricing) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
    return null;
  }
}

export async function savePricingToFirestore(pricing: AppPricing): Promise<void> {
  if (isFirestoreQuotaExhausted()) return;
  const path = `${SETTINGS_COLLECTION}/pricing`;
  try {
    const sanitized = sanitizeForFirestore({
      ...pricing,
      updatedAt: new Date().toISOString(),
    });
    await setDoc(doc(db, SETTINGS_COLLECTION, 'pricing'), sanitized, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeToPricing(onUpdate: (pricing: AppPricing | null) => void): Unsubscribe {
  const path = `${SETTINGS_COLLECTION}/pricing`;
  try {
    return onSnapshot(
      doc(db, SETTINGS_COLLECTION, 'pricing'),
      (snap) => {
        try {
          if (snap.exists()) {
            onUpdate(snap.data() as AppPricing);
          }
        } catch (e) {
          console.warn('Error processing pricing snapshot', e);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, path);
      }
    );
  } catch {
    return () => {};
  }
}

// 7. Notifications Sync
export async function saveNotificationToFirestore(notif: AppNotification): Promise<void> {
  if (isFirestoreQuotaExhausted()) return;
  const path = `${NOTIFICATIONS_COLLECTION}/${notif.id}`;
  try {
    const sanitized = sanitizeForFirestore({
      ...notif,
      createdAt: new Date().toISOString(),
    });
    await setDoc(doc(db, NOTIFICATIONS_COLLECTION, notif.id), sanitized, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeToNotifications(onUpdate: (notifs: AppNotification[]) => void): Unsubscribe {
  const path = NOTIFICATIONS_COLLECTION;
  try {
    return onSnapshot(
      query(collection(db, NOTIFICATIONS_COLLECTION), orderBy('createdAt', 'desc'), limit(40)),
      (snap) => {
        try {
          const notifs = snap.docs.map((d) => d.data() as AppNotification);
          onUpdate(notifs);
        } catch (e) {
          console.warn('Error processing notifications snapshot', e);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );
  } catch {
    return () => {};
  }
}

export async function deleteNotificationFromFirestore(id: string): Promise<void> {
  if (isFirestoreQuotaExhausted()) return;
  const path = `${NOTIFICATIONS_COLLECTION}/${id}`;
  try {
    await deleteDoc(doc(db, NOTIFICATIONS_COLLECTION, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// 8. Safe Payout Accounts Sync (Confirmed KYC Withdrawal Accounts)
export async function saveSafePayoutAccountToFirestore(account: SafeWithdrawalAccount): Promise<void> {
  if (isFirestoreQuotaExhausted()) return;
  const path = `${SAFE_PAYOUTS_COLLECTION}/${account.id}`;
  try {
    const sanitized = sanitizeForFirestore({
      ...account,
      updatedAt: new Date().toISOString(),
    });
    await setDoc(doc(db, SAFE_PAYOUTS_COLLECTION, account.id), sanitized, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeToSafePayoutAccounts(onUpdate: (accounts: SafeWithdrawalAccount[]) => void): Unsubscribe {
  const path = SAFE_PAYOUTS_COLLECTION;
  try {
    return onSnapshot(
      collection(db, SAFE_PAYOUTS_COLLECTION),
      (snap) => {
        try {
          const accounts = snap.docs.map((d) => d.data() as SafeWithdrawalAccount);
          onUpdate(accounts);
        } catch (e) {
          console.warn('Error processing safe payout accounts snapshot', e);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );
  } catch {
    return () => {};
  }
}

export async function deleteSafePayoutAccountFromFirestore(id: string): Promise<void> {
  if (isFirestoreQuotaExhausted()) return;
  const path = `${SAFE_PAYOUTS_COLLECTION}/${id}`;
  try {
    await deleteDoc(doc(db, SAFE_PAYOUTS_COLLECTION, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// 9. Device Push Broadcasts Sync (OS-level notifications sent to Android & iPhone)
export const DEVICE_BROADCASTS_COLLECTION = 'device_broadcasts';
export const DEVICE_SUBSCRIBERS_COLLECTION = 'device_subscribers';

export async function saveDeviceBroadcastToFirestore(broadcast: DevicePushBroadcast): Promise<void> {
  if (isFirestoreQuotaExhausted()) return;
  const path = `${DEVICE_BROADCASTS_COLLECTION}/${broadcast.id}`;
  try {
    const sanitized = sanitizeForFirestore({
      ...broadcast,
      createdAt: broadcast.createdAt || new Date().toISOString(),
      timestamp: broadcast.timestamp || Date.now(),
    });
    await setDoc(doc(db, DEVICE_BROADCASTS_COLLECTION, broadcast.id), sanitized, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeToDeviceBroadcasts(onUpdate: (broadcasts: DevicePushBroadcast[]) => void): Unsubscribe {
  const path = DEVICE_BROADCASTS_COLLECTION;
  try {
    const q = query(
      collection(db, DEVICE_BROADCASTS_COLLECTION),
      orderBy('timestamp', 'desc'),
      limit(10)
    );
    return onSnapshot(
      q,
      (snap) => {
        try {
          const list = snap.docs.map((d) => d.data() as DevicePushBroadcast);
          list.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
          onUpdate(list);
        } catch (e) {
          console.warn('Error processing device broadcasts snapshot', e);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );
  } catch {
    return () => {};
  }
}

export async function deleteDeviceBroadcastFromFirestore(id: string): Promise<void> {
  if (isFirestoreQuotaExhausted()) return;
  const path = `${DEVICE_BROADCASTS_COLLECTION}/${id}`;
  try {
    await deleteDoc(doc(db, DEVICE_BROADCASTS_COLLECTION, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// 10. Device Subscribers Sync (Tracking registered Android and iPhone devices)
export async function registerDeviceSubscriberInFirestore(sub: DeviceSubscriber): Promise<void> {
  if (isFirestoreQuotaExhausted()) return;
  const path = `${DEVICE_SUBSCRIBERS_COLLECTION}/${sub.id}`;
  try {
    const sanitized = sanitizeForFirestore({
      ...sub,
      lastActiveAt: new Date().toISOString(),
    });
    await setDoc(doc(db, DEVICE_SUBSCRIBERS_COLLECTION, sub.id), sanitized, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeToDeviceSubscribers(onUpdate: (subscribers: DeviceSubscriber[]) => void): Unsubscribe {
  const path = DEVICE_SUBSCRIBERS_COLLECTION;
  try {
    return onSnapshot(
      collection(db, DEVICE_SUBSCRIBERS_COLLECTION),
      (snap) => {
        try {
          const list = snap.docs.map((d) => d.data() as DeviceSubscriber);
          onUpdate(list);
        } catch (e) {
          console.warn('Error processing device subscribers snapshot', e);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );
  } catch {
    return () => {};
  }
}

export async function getDeviceSubscribersFromFirestore(): Promise<DeviceSubscriber[]> {
  if (isFirestoreQuotaExhausted()) return [];
  const path = DEVICE_SUBSCRIBERS_COLLECTION;
  try {
    const snap = await getDocs(collection(db, DEVICE_SUBSCRIBERS_COLLECTION));
    return snap.docs.map((d) => d.data() as DeviceSubscriber);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
    return [];
  }
}

// 11. Admin Universal Quick Codes Sync (10-minute expiry, single-use by any user)
export const ADMIN_QUICK_CODES_COLLECTION = 'admin_quick_codes';

export async function saveAdminQuickCodeToFirestore(codeItem: AdminQuickCode): Promise<void> {
  if (isFirestoreQuotaExhausted()) return;
  const path = `${ADMIN_QUICK_CODES_COLLECTION}/${codeItem.id}`;
  try {
    const sanitized = sanitizeForFirestore({
      ...codeItem,
      updatedAt: new Date().toISOString(),
    });
    await setDoc(doc(db, ADMIN_QUICK_CODES_COLLECTION, codeItem.id), sanitized, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeToAdminQuickCodes(onUpdate: (codes: AdminQuickCode[]) => void): Unsubscribe {
  const path = ADMIN_QUICK_CODES_COLLECTION;
  try {
    return onSnapshot(
      collection(db, ADMIN_QUICK_CODES_COLLECTION),
      (snap) => {
        try {
          const list = snap.docs.map((d) => d.data() as AdminQuickCode);
          list.sort((a, b) => (b.createdTimestamp || 0) - (a.createdTimestamp || 0));
          onUpdate(list);
        } catch (e) {
          console.warn('Error processing admin quick codes snapshot', e);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );
  } catch {
    return () => {};
  }
}

export async function deleteAdminQuickCodeFromFirestore(id: string): Promise<void> {
  if (isFirestoreQuotaExhausted()) return;
  const path = `${ADMIN_QUICK_CODES_COLLECTION}/${id}`;
  try {
    await deleteDoc(doc(db, ADMIN_QUICK_CODES_COLLECTION, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function getAdminQuickCodesFromFirestore(): Promise<AdminQuickCode[]> {
  if (isFirestoreQuotaExhausted()) return [];
  const path = ADMIN_QUICK_CODES_COLLECTION;
  try {
    const snap = await getDocs(collection(db, ADMIN_QUICK_CODES_COLLECTION));
    return snap.docs.map((d) => d.data() as AdminQuickCode);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
    return [];
  }
}

export async function getActiveAdminQuickCodesFromFirestore(): Promise<AdminQuickCode[]> {
  if (isFirestoreQuotaExhausted()) return [];
  const path = ADMIN_QUICK_CODES_COLLECTION;
  try {
    const q = query(
      collection(db, ADMIN_QUICK_CODES_COLLECTION),
      where('status', '==', 'active'),
      limit(25)
    );
    const snap = await withTimeout(getDocs(q), 4000);
    return snap.docs.map((d) => d.data() as AdminQuickCode);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
    return [];
  }
}

// 12. Nex-PlayNG Support Chat Threads (User <-> Admin Live Support)
export const SUPPORT_CHATS_COLLECTION = 'support_chats';

// In-memory per-user sequential queue & latest-thread cache so consecutive admin messages
// sent back-to-back (2, 3, or more in a row) always persist in exact order with zero race conditions.
const adminReplyQueues = new Map<string, Promise<unknown>>();
const latestSupportThreadCache = new Map<string, SupportChatThread>();

function mergeSupportMessages(
  aMessages?: SupportChatMessage[] | null,
  bMessages?: SupportChatMessage[] | null
): SupportChatMessage[] {
  const byId = new Map<string, SupportChatMessage>();
  const addList = (list?: SupportChatMessage[] | null) => {
    if (!Array.isArray(list)) return;
    for (const m of list) {
      if (!m || !m.id || typeof m.text !== 'string') continue;
      byId.set(m.id, m);
    }
  };
  addList(aMessages);
  addList(bMessages);

  return Array.from(byId.values())
    .sort((x, y) => (x.timestamp || 0) - (y.timestamp || 0))
    .slice(-80);
}

function pickNewerSupportThread(
  a?: SupportChatThread | null,
  b?: SupportChatThread | null
): SupportChatThread | null {
  if (!a && !b) return null;
  if (!a) return b || null;
  if (!b) return a || null;

  const aMsgs = Array.isArray(a.messages) ? a.messages : [];
  const bMsgs = Array.isArray(b.messages) ? b.messages : [];
  const aTs = a.lastTimestamp || 0;
  const bTs = b.lastTimestamp || 0;

  // Respect explicit chat deletion (empty messages with a strictly newer timestamp)
  if (aMsgs.length === 0 && bMsgs.length > 0 && aTs > bTs) return a;
  if (bMsgs.length === 0 && aMsgs.length > 0 && bTs > aTs) return b;
  if (aMsgs.length === 0 && bMsgs.length === 0) return bTs >= aTs ? b : a;

  // Union messages from both sources so consecutive replies written across collections are never lost
  const mergedMessages = mergeSupportMessages(aMsgs, bMsgs);
  const newestBase = bTs >= aTs ? b : a;
  const fallbackBase = bTs >= aTs ? a : b;
  const latestMsg = mergedMessages[mergedMessages.length - 1];

  return {
    ...fallbackBase,
    ...newestBase,
    userName: newestBase.userName || fallbackBase.userName || 'Nex-PlayNG User',
    userEmail: newestBase.userEmail || fallbackBase.userEmail || '',
    userProfilePicture: newestBase.userProfilePicture || fallbackBase.userProfilePicture || '',
    messages: mergedMessages,
    lastMessage: latestMsg ? latestMsg.text : newestBase.lastMessage || '',
    lastSender: latestMsg ? latestMsg.sender : newestBase.lastSender || 'user',
    awaitingAdminReply: latestMsg ? latestMsg.sender === 'user' : Boolean(newestBase.awaitingAdminReply),
    lastTimestamp: Math.max(aTs, bTs, latestMsg?.timestamp || 0),
    updatedAt: latestMsg?.createdAt || newestBase.updatedAt || fallbackBase.updatedAt || new Date().toISOString(),
  };
}

async function readExistingSupportThread(userId: string): Promise<SupportChatThread | null> {
  const [chatRes, userRes] = await Promise.allSettled([
    getDoc(doc(db, SUPPORT_CHATS_COLLECTION, userId)),
    getDoc(doc(db, USERS_COLLECTION, userId)),
  ]);

  let chatDocThread: SupportChatThread | null = null;
  let userDocThread: SupportChatThread | null = null;

  if (chatRes.status === 'fulfilled' && chatRes.value.exists()) {
    chatDocThread = chatRes.value.data() as SupportChatThread;
  }
  if (userRes.status === 'fulfilled' && userRes.value.exists()) {
    const userData = userRes.value.data() as User;
    if (userData?.supportChat) {
      userDocThread = userData.supportChat;
    }
  }

  const remoteMerged = pickNewerSupportThread(chatDocThread, userDocThread);
  const cached = latestSupportThreadCache.get(userId) || null;
  return pickNewerSupportThread(remoteMerged, cached);
}

async function persistSupportThread(userId: string, thread: SupportChatThread): Promise<boolean> {
  const compactThread: SupportChatThread = {
    ...thread,
    userProfilePicture: '',
    messages: (thread.messages || []).slice(-60),
  };

  const [chatWrite, userWrite] = await Promise.allSettled([
    setDoc(doc(db, SUPPORT_CHATS_COLLECTION, userId), sanitizeForFirestore(thread), {
      merge: true,
    }),
    setDoc(
      doc(db, USERS_COLLECTION, userId),
      sanitizeForFirestore({
        supportChat: compactThread,
        updatedAt: thread.updatedAt,
      }),
      { merge: true }
    ),
  ]);

  if (chatWrite.status === 'rejected') {
    const err = chatWrite.reason;
    const msg = err instanceof Error ? err.message : String(err);
    if (!msg.toLowerCase().includes('permission')) {
      handleFirestoreError(err, OperationType.WRITE, `${SUPPORT_CHATS_COLLECTION}/${userId}`);
    }
  }

  if (userWrite.status === 'rejected') {
    handleFirestoreError(userWrite.reason, OperationType.WRITE, `${USERS_COLLECTION}/${userId}`);
  }

  const ok = chatWrite.status === 'fulfilled' || userWrite.status === 'fulfilled';
  if (ok) {
    latestSupportThreadCache.set(userId, thread);
  }
  return ok;
}

export async function sendUserSupportMessageToFirestore(
  user: { id: string; name?: string; email?: string; profilePicture?: string },
  rawText: string
): Promise<{ ok: boolean; reason?: string; thread?: SupportChatThread }> {
  const text = rawText.trim().slice(0, 2000);
  if (!text) {
    return { ok: false, reason: 'Please enter a message before sending.' };
  }
  if (!user?.id) {
    return { ok: false, reason: 'Please sign in to send a support message.' };
  }
  if (isFirestoreQuotaExhausted()) {
    return { ok: false, reason: 'Service is temporarily busy. Please try again in a moment.' };
  }

  try {
    const existing = await readExistingSupportThread(user.id);
    const existingMessages = Array.isArray(existing?.messages) ? existing.messages : [];
    const latestMsg = existingMessages[existingMessages.length - 1];

    // Enforce turn-taking for users: user cannot send consecutive messages before admin replies
    if (latestMsg && latestMsg.sender === 'user') {
      return {
        ok: false,
        reason: 'Please wait for Nex-PlayNG Support to reply before sending another message.',
        thread: existing || undefined,
      };
    }

    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const newMsg: SupportChatMessage = {
      id: `msg_${now}_${Math.random().toString(36).slice(2, 8)}`,
      sender: 'user',
      senderName: user.name || 'User',
      text,
      timestamp: now,
      createdAt: nowIso,
    };

    const updatedMessages = mergeSupportMessages(existingMessages, [newMsg]);
    const thread: SupportChatThread = {
      id: user.id,
      userId: user.id,
      userName: user.name || existing?.userName || 'Nex-PlayNG User',
      userEmail: user.email || existing?.userEmail || '',
      userProfilePicture:
        user.profilePicture && user.profilePicture.length <= 120000
          ? user.profilePicture
          : existing?.userProfilePicture || '',
      messages: updatedMessages,
      lastMessage: text,
      lastSender: 'user',
      awaitingAdminReply: true,
      lastTimestamp: now,
      updatedAt: nowIso,
    };

    const saved = await persistSupportThread(user.id, thread);
    if (!saved) {
      return { ok: false, reason: 'Unable to send message right now. Please try again.' };
    }
    return { ok: true, thread };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${SUPPORT_CHATS_COLLECTION}/${user.id}`);
    return { ok: false, reason: 'Unable to send message right now. Please try again.' };
  }
}

export async function sendAdminSupportReplyToFirestore(
  userId: string,
  rawText: string,
  userMeta?: { name?: string; email?: string; profilePicture?: string },
  prebuiltMessage?: SupportChatMessage
): Promise<{ ok: boolean; reason?: string; thread?: SupportChatThread }> {
  const text = (prebuiltMessage?.text ?? rawText).trim().slice(0, 2000);
  if (!text) {
    return { ok: false, reason: 'Please enter a reply message.' };
  }
  if (!userId) {
    return { ok: false, reason: 'No user selected.' };
  }
  if (isFirestoreQuotaExhausted()) {
    return { ok: false, reason: 'Service is temporarily busy. Please try again shortly.' };
  }

  // Serialize consecutive admin replies per userId so sending 2, 3, or more messages rapidly
  // executes strictly in order and never overwrites an earlier reply.
  const previousTask = adminReplyQueues.get(userId) || Promise.resolve();

  const currentTask = previousTask
    .catch(() => {})
    .then(async (): Promise<{ ok: boolean; reason?: string; thread?: SupportChatThread }> => {
      try {
        const existing = await readExistingSupportThread(userId);
        const existingMessages = Array.isArray(existing?.messages) ? existing.messages : [];
        const prevMaxTs = existingMessages.reduce((max, m) => Math.max(max, m.timestamp || 0), 0);

        const baseNow = prebuiltMessage?.timestamp || Date.now();
        const now = Math.max(baseNow, prevMaxTs + 1);
        const nowIso = new Date(now).toISOString();

        const adminMsg: SupportChatMessage = {
          id: prebuiltMessage?.id || `msg_${now}_${Math.random().toString(36).slice(2, 8)}`,
          sender: 'admin',
          senderName: 'Nex-PlayNG Support',
          text,
          timestamp: now,
          createdAt: nowIso,
        };

        const updatedMessages = mergeSupportMessages(existingMessages, [adminMsg]);
        const latestMsg = updatedMessages[updatedMessages.length - 1] || adminMsg;

        const thread: SupportChatThread = {
          id: userId,
          userId,
          userName: existing?.userName || userMeta?.name || 'Nex-PlayNG User',
          userEmail: existing?.userEmail || userMeta?.email || '',
          userProfilePicture: existing?.userProfilePicture || userMeta?.profilePicture || '',
          messages: updatedMessages,
          lastMessage: latestMsg.text,
          lastSender: latestMsg.sender,
          awaitingAdminReply: latestMsg.sender === 'user',
          lastTimestamp: latestMsg.timestamp,
          updatedAt: latestMsg.createdAt || nowIso,
        };

        const saved = await persistSupportThread(userId, thread);
        if (!saved) {
          return { ok: false, reason: 'Failed to send reply. Please try again.' };
        }
        return { ok: true, thread };
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `${SUPPORT_CHATS_COLLECTION}/${userId}`);
        return { ok: false, reason: 'Failed to send reply. Please try again.' };
      }
    });

  adminReplyQueues.set(userId, currentTask);
  currentTask.finally(() => {
    if (adminReplyQueues.get(userId) === currentTask) {
      adminReplyQueues.delete(userId);
    }
  });

  return currentTask;
}

export function subscribeToUserSupportChat(
  userId: string,
  onUpdate: (thread: SupportChatThread | null) => void
): Unsubscribe {
  if (!userId) return () => {};
  let chatThread: SupportChatThread | null = null;
  let userThread: SupportChatThread | null = null;

  const emit = () => {
    const merged = pickNewerSupportThread(chatThread, userThread);
    if (merged) {
      latestSupportThreadCache.set(userId, merged);
    }
    onUpdate(merged);
  };

  let unsubChat: Unsubscribe = () => {};
  let unsubUser: Unsubscribe = () => {};

  try {
    unsubChat = onSnapshot(
      doc(db, SUPPORT_CHATS_COLLECTION, userId),
      (snap) => {
        try {
          chatThread = snap.exists() ? (snap.data() as SupportChatThread) : null;
          emit();
        } catch (e) {
          console.warn('Error processing user support chat snapshot', e);
        }
      },
      () => {
        // Silently rely on users/{userId} listener if support_chats rule isn't deployed
      }
    );
  } catch {
    unsubChat = () => {};
  }

  try {
    unsubUser = onSnapshot(
      doc(db, USERS_COLLECTION, userId),
      (snap) => {
        try {
          if (snap.exists()) {
            const u = snap.data() as User;
            userThread = u?.supportChat || null;
          } else {
            userThread = null;
          }
          emit();
        } catch (e) {
          console.warn('Error processing user doc support chat snapshot', e);
        }
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, `${USERS_COLLECTION}/${userId}`);
      }
    );
  } catch {
    unsubUser = () => {};
  }

  return () => {
    unsubChat();
    unsubUser();
  };
}

export function subscribeToAllSupportChats(
  onUpdate: (threads: SupportChatThread[]) => void
): Unsubscribe {
  const path = SUPPORT_CHATS_COLLECTION;
  try {
    return onSnapshot(
      collection(db, SUPPORT_CHATS_COLLECTION),
      (snap) => {
        try {
          const threads: SupportChatThread[] = [];
          for (const d of snap.docs) {
            const t = d.data() as SupportChatThread;
            if (!t || !t.userId || !Array.isArray(t.messages) || t.messages.length === 0) continue;
            if (t.userEmail && !isGmailAddress(t.userEmail)) {
              deleteDoc(doc(db, SUPPORT_CHATS_COLLECTION, d.id)).catch(() => {});
              purgeNonGmailUserFromFirestore(t.userId).catch(() => {});
              continue;
            }
            threads.push(t);
          }
          threads.sort((a, b) => {
            const aWaiting = a.lastSender === 'user' || a.awaitingAdminReply ? 1 : 0;
            const bWaiting = b.lastSender === 'user' || b.awaitingAdminReply ? 1 : 0;
            if (bWaiting !== aWaiting) return bWaiting - aWaiting;
            return (b.lastTimestamp || 0) - (a.lastTimestamp || 0);
          });
          onUpdate(threads);
        } catch (e) {
          console.warn('Error processing all support chats snapshot', e);
        }
      },
      (error) => {
        const msg = error instanceof Error ? error.message : String(error);
        if (!msg.toLowerCase().includes('permission')) {
          handleFirestoreError(error, OperationType.LIST, path);
        }
      }
    );
  } catch {
    return () => {};
  }
}

export async function deleteSupportChatFromFirestore(userId: string): Promise<void> {
  if (isFirestoreQuotaExhausted() || !userId) return;
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const clearedThread: SupportChatThread = {
    id: userId,
    userId,
    userName: '',
    userEmail: '',
    userProfilePicture: '',
    messages: [],
    lastMessage: '',
    lastSender: 'admin',
    awaitingAdminReply: false,
    lastTimestamp: now,
    updatedAt: nowIso,
  };

  latestSupportThreadCache.set(userId, clearedThread);

  try {
    await setDoc(doc(db, SUPPORT_CHATS_COLLECTION, userId), clearedThread);
  } catch {
    // Ignore if support_chats rule isn't deployed
  }
  try {
    await deleteDoc(doc(db, SUPPORT_CHATS_COLLECTION, userId));
  } catch {
    // Ignore if support_chats rule isn't deployed
  }
  try {
    await setDoc(
      doc(db, USERS_COLLECTION, userId),
      { supportChat: clearedThread, updatedAt: nowIso },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${USERS_COLLECTION}/${userId}`);
  }
}


