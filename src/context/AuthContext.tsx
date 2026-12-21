import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { User, Transaction, AppNotification, CompanyAccount, CommunityLinks, DepositRequest, ReferralRecord, SafeWithdrawalAccount, AppPricing, DEFAULT_APP_PRICING, CreditAlertModalState, AdminQuickCode, QuickCodeItem } from '../types/index.ts';
import { soundFx } from '../utils/sound.ts';
import {
  SITE_DOMAIN,
  extractReferralCodeFromEmail,
  cleanReferralCodeInput,
  buildReferralLink,
  getDisplayReferralLink,
  getIncomingReferralCode,
} from '../utils/referral.ts';
import {
  generateNexQuickCode,
  formatQuickCodeDisplay,
  quickCodesMatch,
} from '../utils/quickCode.ts';
import {
  testConnection,
  saveUserToFirestore,
  subscribeToAllUsers,
  subscribeToUserProfile,
  updateUserPartnerCenterInFirestore,
  saveTransactionToFirestore,
  subscribeToUserTransactions,
  saveReferralRecordToFirestore,
  subscribeToAllReferrals,
  subscribeToUserReferrals,
  saveDepositRequestToFirestore,
  subscribeToDepositRequests,
  subscribeToUserDepositRequests,
  saveCompanyAccountToFirestore,
  getCompanyAccountFromFirestore,
  subscribeToCompanyAccount,
  normalizeCompanyAccount,
  isValidCompanyAccount,
  getCommunityLinksFromFirestore,
  saveCommunityLinksToFirestore,
  subscribeToCommunityLinks,
  getPricingFromFirestore,
  savePricingToFirestore,
  subscribeToPricing,
  saveNotificationToFirestore,
  subscribeToNotifications,
  deleteNotificationFromFirestore,
  saveSafePayoutAccountToFirestore,
  subscribeToSafePayoutAccounts,
  deleteSafePayoutAccountFromFirestore,
  getAllUsersFromFirestore,
  getAllDepositRequestsFromFirestore,
  saveAdminQuickCodeToFirestore,
  subscribeToAdminQuickCodes,
  deleteAdminQuickCodeFromFirestore,
  getActiveAdminQuickCodesFromFirestore,
  getUserFromFirestore,
  findUserByEmailOrIdInFirestore,
  verifyUserExistsOnServerInFirestore,
  checkEmailExistsFastInFirestore,
  deleteUserFromFirestore,
  purgeNonGmailUserFromFirestore,
  deleteDepositRequestFromFirestore,
  deleteReferralRecordFromFirestore,
  findUserByReferralCodeInFirestore,
  firebaseConfig,
} from '../services/firebase.ts';
import { sortTransactionsNewestFirst } from '../utils/transactionSort.ts';
import { safeLocalStorageSet, cleanStorageQuota } from '../utils/storage.ts';
import {
  sendWithdrawalDeviceNotification,
  sendCodePurchasedDeviceNotification,
  getOrCreateDeviceId,
} from '../utils/deviceNotifications.ts';
import {
  canRegisterAccountOnDevice,
  recordAccountOnDevice,
  getRegisteredAccountsOnDevice,
  DEVICE_ACCOUNTS_STORAGE_KEY,
} from '../utils/deviceLimit.ts';
import { validateEmailFormat, isGmailAddress } from '../utils/emailValidation.ts';

export const TIER_LIMITS: Record<number, number> = {
  1: 800000,    // ₦800,000 for Tier 1
  2: 2000000,   // ₦2,000,000 for Tier 2
  3: 5000000,   // ₦5,000,000 for Tier 3
};

export const TIER_UPGRADE_PRICES: Record<number, number> = {
  2: 4500, // ₦4,500 to upgrade to Tier 2
  3: 15000, // ₦15,000 to upgrade to Tier 3
};

export const REFERRAL_BONUS_AMOUNT = 15000; // ₦15,000 instant bonus per referral
export const REFERRED_WELCOME_BONUS = 3000; // ₦3,000 welcome bonus for referred friend
export const NEW_USER_BOT_BONUS = 100000; // ₦100,000 welcome bot earn bonus for new users
export const PARTNER_CENTER_FEE = 180000; // ₦180,000 Partnership Center activation fee
export const PARTNER_CENTER_PAYOUT = 2000000; // ₦2,000,000 instant Partners Cashout Line credit

interface AuthContextType {
  user: User | null;
  siteDomain: string;
  transactions: Transaction[];
  notifications: AppNotification[];
  companyAccount: CompanyAccount;
  communityLinks: CommunityLinks;
  depositRequests: DepositRequest[];
  referrals: ReferralRecord[];
  allUsers: User[];
  isAuthenticated: boolean;
  accountRemovedMessage: string | null;
  clearAccountRemovedMessage: () => void;
  terminatedAccount: { email?: string; reason: string; terminatedAt: string } | null;
  clearTerminatedAccount: () => void;
  verifyActiveAccountOnAdminDashboard: () => Promise<boolean>;
  isBalanceHidden: boolean;
  toggleBalanceVisibility: () => void;
  showTelegramAdvert: boolean;
  setShowTelegramAdvert: (show: boolean) => void;
  showKycNoticeModal: boolean;
  setShowKycNoticeModal: (show: boolean) => void;
  kycPendingWithdrawal: { userId?: string; amount: number; bank: string; accountNumber: string; reference: string; date: string } | null;
  setKycPendingWithdrawal: (item: { userId?: string; amount: number; bank: string; accountNumber: string; reference: string; date: string } | null, targetUserId?: string) => void;
  getUserReferralCode: (targetUser?: User | null) => string;
  getUserReferralLink: (targetUser?: User | null, includeProtocol?: boolean) => string;
  getReferralDisplayLink: (targetUser?: User | null) => string;
  register: (name: string, email: string, pin: string, referralCode?: string) => Promise<{ success: boolean; message?: string }>;
  login: (email: string, pin: string) => Promise<{ success: boolean; message?: string }>;
  logout: () => void;
  addTransaction: (transaction: Omit<Transaction, 'id' | 'date' | 'time' | 'reference'>) => void;
  formatNaira: (amount: number) => string;
  clearTransactions: () => void;
  getAllRegisteredUsers: () => User[];
  sendBroadcastNotification: (title: string, desc: string, type?: 'info' | 'success' | 'alert' | 'admin') => boolean;
  sendNotificationToUser: (
    userId: string,
    title: string,
    desc: string,
    type?: 'info' | 'success' | 'alert' | 'admin',
    extras?: {
      targetUserName?: string;
      screenshotUrl?: string;
      screenshotName?: string;
      isPopup?: boolean;
    }
  ) => boolean;
  deleteNotification: (id: string) => void;
  clearAllNotifications: () => void;
  isCompanyAccountLoading: boolean;
  refreshCompanyAccount: (strictServerOnly?: boolean) => Promise<CompanyAccount | null>;
  updateCompanyAccount: (account: CompanyAccount) => Promise<{ ok: boolean; error?: string; quotaExceeded?: boolean }>;
  updateCommunityLinks: (links: Partial<CommunityLinks>) => Promise<boolean>;
  submitDepositRequest: (
    amount: number,
    receiptName: string,
    requestType?: 'deposit' | 'quickcode' | 'upgrade' | 'kyc' | 'membership' | 'partner_center',
    planName?: string,
    withdrawalsCount?: number,
    receiptUrl?: string,
    targetTier?: number,
    extras?: { senderBank?: string; senderAccountName?: string }
  ) => DepositRequest | null;
  approveDepositRequest: (requestId: string) => boolean;
  declineDepositRequest: (requestId: string, reason?: string) => boolean;
  resetUserPendingPayment: (
    userId: string,
    requestId?: string
  ) => Promise<{ ok: boolean; resetCount: number; labels: string[] }>;
  consumeQuickCode: (code: string) => boolean;
  withdrawFunds: (params: {
    bank: string;
    accountNumber: string;
    accountName: string;
    amount: number;
    quickCode: string;
  }) => {
    success: boolean;
    requiresKyc?: boolean;
    requiresTax?: boolean;
    lastWithdrawal?: any;
    message?: string;
  };
  submitTaxPayment: (params: {
    senderBank: string;
    senderAccountName: string;
    receiptName: string;
    receiptUrl: string;
  }) => Promise<{ success: boolean; message?: string }>;
  approveTaxPaymentAndWithdrawal: (requestId: string) => boolean;
  banUserAccount: (userId: string, reason?: string) => boolean;
  upgradeTier: (targetTier: number, paymentReceiptName?: string) => { success: boolean; message?: string };
  getUserTierLimit: (tier?: number) => number;
  getUserReferrals: () => ReferralRecord[];
  refreshAllUsers: () => Promise<User[]>;
  banUser: (userId: string, reason?: string) => boolean;
  deleteUserAccount: (userId: string) => Promise<boolean>;
  unbanAccountWithCode: (code: string) => { success: boolean; message: string };
  setRecoveryCodeForUser: (userId: string, code: string) => boolean;
  generateNewRecoveryCodeForUser: (userId: string) => string;
  safePayoutAccounts: SafeWithdrawalAccount[];
  markSafePayoutAccountPaid: (accountId: string) => void;
  deleteSafePayoutAccount: (accountId: string) => void;
  sendDirectMessageToUser: (
    userId: string,
    title: string,
    desc: string,
    screenshotUrl?: string,
    screenshotName?: string,
    isPopup?: boolean
  ) => boolean;
  dismissDirectMessagePopup: (notifId: string) => void;
  updateUserAccountStatus: (userId: string, status: 'approved' | 'declined') => boolean;
  approveMembershipDirect: (userId: string) => boolean;
  setUserTierDirect: (userId: string, targetTier: number) => boolean;
  toggleVMode: (userId: string, targetStatus?: boolean) => boolean;
  togglePartnerCenter: (
    userId: string,
    targetStatus?: boolean
  ) => Promise<{ ok: boolean; error?: string; quotaExceeded?: boolean }>;
  toggleRequireMembership: (userId: string, targetStatus?: boolean) => boolean;
  updateUserName: (newName: string) => Promise<boolean>;
  updateUserPin: (newPin: string) => Promise<boolean>;
  updateProfilePicture: (profilePictureUrl: string) => Promise<boolean>;
  showProfilePicturePrompt: boolean;
  dismissProfilePicturePrompt: () => void;
  claimDailyReward: () => { success: boolean; message?: string; amount?: number; remainingCooldownMs?: number };
  spinWheel: (prizeAmount: number) => {
    success: boolean;
    message?: string;
    amount?: number;
    creditedAmount?: number;
    pendingAmount?: number;
    spinsRemaining?: number;
  };
  getDailySpinsLeft: () => number;
  claimCandyMatchReward: (
    matchCount: number,
    isLevelWin?: boolean
  ) => {
    success: boolean;
    amount: number;
    creditedAmount: number;
    pendingAmount: number;
    message: string;
    newBalance: number;
  };
  claimSnakeCoinReward: (
    coinValue?: number,
    isSpecial?: boolean
  ) => {
    success: boolean;
    amount: number;
    creditedAmount: number;
    pendingAmount: number;
    message: string;
    newBalance: number;
  };
  claimBlockBlastReward: (
    linesCleared: number,
    comboCount?: number,
    scorePoints?: number
  ) => {
    success: boolean;
    amount: number;
    creditedAmount: number;
    pendingAmount: number;
    message: string;
    newBalance: number;
  };
  hasUserWithdrawn: boolean;
  claimFreeReferralQuickCode: () => {
    success: boolean;
    code?: string;
    message: string;
  };
  appPricing: AppPricing;
  updateAppPricing: (newPricing: Partial<AppPricing>) => Promise<boolean>;
  creditAlertModal: CreditAlertModalState | null;
  dismissCreditAlertModal: () => void;
  adminQuickCodes: AdminQuickCode[];
  createAdminQuickCode: (customCode?: string, note?: string) => Promise<{ success: boolean; code?: string; message: string; quickCodeItem?: AdminQuickCode }>;
  deleteAdminQuickCode: (id: string) => Promise<void>;
  redeemAdminQuickCode: (code: string) => Promise<{ success: boolean; message: string }>;
  setAdminSyncActive: (active: boolean) => void;
  refreshAdminQuickCodes: () => Promise<AdminQuickCode[]>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const USERS_STORAGE_KEY = '9jacash_users_db';
const CURRENT_USER_KEY = '9jacash_current_session';
const TRANSACTIONS_PREFIX = '9jacash_tx_';
const NOTIFICATIONS_STORAGE_KEY = '9jacash_broadcast_notifications';
const COMPANY_ACCOUNT_STORAGE_KEY = '9jacash_company_account_config';
const APP_PRICING_STORAGE_KEY = '9jacash_app_pricing_config';
const COMMUNITY_LINKS_STORAGE_KEY = '9jacash_community_links_config';
const DEPOSIT_REQUESTS_STORAGE_KEY = '9jacash_deposit_requests_db';
const REFERRALS_STORAGE_KEY = '9jacash_referrals_db';
const SAFE_PAYOUTS_STORAGE_KEY = '9jacash_safe_payout_accounts_db';
const PROFILE_PIC_CACHE_PREFIX = '9jacash_profile_pic_';

const DEFAULT_COMPANY_ACCOUNT: CompanyAccount = {
  bankName: '',
  accountNumber: '',
  accountName: '',
  isConfigured: false,
};

export const DEFAULT_COMMUNITY_LINKS: CommunityLinks = {
  telegramUrl: 'https://t.me/jacash1',
  telegramHandle: '@jacash1',
  whatsappUrl: 'https://whatsapp.com/channel/0029VaNexPlayNGOfficial',
  agentTelegramUrl: 'https://t.me/jacash1',
  agentTelegramHandle: '@jacash1',
  announcement: 'Welcome to the official Nex-PlayNG community! Join our Telegram & WhatsApp channels for real-time updates, daily giveaways, and member support.',
  updatedAt: new Date().toISOString(),
};

function generateMembershipId(): string {
  return '9JA-' + Math.floor(100000 + Math.random() * 900000);
}

const DEFAULT_NOTIFICATIONS: AppNotification[] = [];

/**
 * Determines whether a notification is visible to a specific user.
 * - Global admin broadcasts (targetUserId === 'all' or isBroadcast === true) are visible to all users.
 * - Private notifications (targetUserId === currentUserId) are visible ONLY to that individual recipient.
 * - Notifications targeted to other specific users are strictly hidden.
 */
export const isGlobalBroadcastNotification = (n: AppNotification): boolean => {
  if (!n) return false;
  return n.targetUserId === 'all' || (n.isBroadcast === true && (!n.targetUserId || n.targetUserId === 'all'));
};

export const isNotificationVisibleToUser = (n: AppNotification, currentUserId?: string): boolean => {
  if (!n) return false;
  // If currentUserId was passed via array iterator (e.g. index number), ignore it
  const cleanUserId = typeof currentUserId === 'string' && currentUserId.trim() ? currentUserId.trim() : undefined;

  // 1. Explicit global broadcast addressed to 'all' or marked as broadcast with no other user specified
  if (isGlobalBroadcastNotification(n)) {
    return true;
  }

  // 2. Private direct notification explicitly targeted to this current user
  if (cleanUserId && n.targetUserId === cleanUserId) {
    return true;
  }

  // Any notification targeted to someone else is private and NOT visible to this user
  return false;
};

// Backwards-compatible alias for existing imports
export const isBroadcastNotification = (n: AppNotification, currentUserId?: string): boolean => {
  return isNotificationVisibleToUser(n, currentUserId);
};

export function normalizeUser(u: User | null): User | null {
  if (!u) return null;
  // Requirement: "And if a user account is on level 3 they don’t need to have pending earnings"
  if ((u.tier || 1) >= 3) {
    const pendingToRelease = u.pendingEarnings || 0;
    return {
      ...u,
      balance: (u.balance || 0) + pendingToRelease,
      availableBalance: (u.availableBalance ?? u.balance ?? 0) + pendingToRelease,
      pendingEarnings: 0,
    };
  }
  return u;
}

const getCachedProfilePicture = (userId?: string): string | undefined => {
  if (!userId) return undefined;
  try {
    const cached = localStorage.getItem(`${PROFILE_PIC_CACHE_PREFIX}${userId}`);
    return cached && cached.trim().length > 0 ? cached.trim() : undefined;
  } catch {
    return undefined;
  }
};

const setCachedProfilePicture = (userId: string | undefined, url?: string, explicitClear = false): void => {
  if (!userId) return;
  try {
    const key = `${PROFILE_PIC_CACHE_PREFIX}${userId}`;
    if (explicitClear) {
      localStorage.removeItem(key);
      return;
    }
    if (url && url.trim().length > 0) {
      localStorage.setItem(key, url.trim());
    }
  } catch {}
};

const mergeDepositRequestPair = (cloudReq: DepositRequest, localReq: DepositRequest): DepositRequest => {
  const useLocalStatus = localReq.status !== 'pending' && cloudReq.status === 'pending';
  return {
    ...cloudReq,
    ...(useLocalStatus ? localReq : {}),
    status: useLocalStatus ? localReq.status : cloudReq.status,
    receiptUrl: cloudReq.receiptUrl || localReq.receiptUrl || '',
    declineReason: localReq.declineReason || cloudReq.declineReason,
    reviewedAt: localReq.reviewedAt || cloudReq.reviewedAt,
    approvedAt: localReq.approvedAt || cloudReq.approvedAt,
    generatedCode: localReq.generatedCode || cloudReq.generatedCode,
  };
};

const mergeCloudAndLocalUser = (cloudUser: User, localUser?: User | null): User => {
  const uid = cloudUser.id || localUser?.id || '';
  const cachedPic = getCachedProfilePicture(uid);

  if (!localUser) {
    const fallbackPic =
      cloudUser.profilePicture && cloudUser.profilePicture.trim().length > 0
        ? cloudUser.profilePicture
        : cachedPic;
    if (fallbackPic) {
      setCachedProfilePicture(uid, fallbackPic, false);
    }
    const baseUser: User = {
      ...cloudUser,
      ...(fallbackPic !== undefined ? { profilePicture: fallbackPic } : {}),
    };
    return normalizeUser(baseUser) || baseUser;
  }

  // 1. Profile Picture Resolution (timestamped so uploads & explicit removals win, never lost on refresh)
  const localPicAt = localUser.profilePictureUpdatedAt || 0;
  const cloudPicAt = cloudUser.profilePictureUpdatedAt || 0;
  let resolvedProfilePic: string | undefined;
  let resolvedPicAt: number | undefined = Math.max(localPicAt, cloudPicAt) || undefined;

  if (localPicAt > cloudPicAt) {
    resolvedProfilePic = localUser.profilePicture;
  } else if (cloudPicAt > localPicAt) {
    resolvedProfilePic = cloudUser.profilePicture;
  } else {
    const localPicClean = localUser.profilePicture && localUser.profilePicture.trim().length > 0 ? localUser.profilePicture.trim() : undefined;
    const cloudPicClean = cloudUser.profilePicture && cloudUser.profilePicture.trim().length > 0 ? cloudUser.profilePicture.trim() : undefined;
    resolvedProfilePic = localPicClean || cloudPicClean || cachedPic;
  }

  if (resolvedProfilePic && resolvedProfilePic.trim().length > 0) {
    setCachedProfilePicture(uid, resolvedProfilePic, false);
  }

  // 2. Balance & Withdrawal Mutation Resolution (prevents stale cloud snapshot from snapping back post-withdrawal balance)
  const localBalAt = localUser.lastBalanceMutationAt || 0;
  const cloudBalAt = cloudUser.lastBalanceMutationAt || 0;
  const localWdrAt = localUser.lastWithdrawalAt || 0;
  const cloudWdrAt = cloudUser.lastWithdrawalAt || 0;

  const localWdrRef = localUser.lastWithdrawal?.reference || localUser.withdrawalAccount?.reference;
  const cloudWdrRef = cloudUser.lastWithdrawal?.reference || cloudUser.withdrawalAccount?.reference;
  const localHasNewerWdrRef = Boolean(
    localWdrRef && localWdrRef !== cloudWdrRef && (localUser.balance || 0) <= (cloudUser.balance || 0)
  );
  const cloudHasNewerWdrRef = Boolean(
    cloudWdrRef && cloudWdrRef !== localWdrRef && (cloudUser.balance || 0) <= (localUser.balance || 0)
  );

  const localEffectiveTs = Math.max(localBalAt, localWdrAt);
  const cloudEffectiveTs = Math.max(cloudBalAt, cloudWdrAt);

  let finalBal = 0;
  let finalAvail = 0;
  let finalPending = 0;
  let resolvedLastBalAt: number | undefined = Math.max(localBalAt, cloudBalAt) || undefined;

  if (localEffectiveTs > cloudEffectiveTs || (localHasNewerWdrRef && !cloudHasNewerWdrRef)) {
    // Local user has a more recent balance mutation / withdrawal than Firestore doc
    finalBal = localUser.balance ?? 0;
    finalAvail = localUser.availableBalance ?? finalBal;
    finalPending = localUser.pendingEarnings ?? 0;
    resolvedLastBalAt = localBalAt || localEffectiveTs;
  } else if (cloudEffectiveTs > localEffectiveTs || (cloudHasNewerWdrRef && !localHasNewerWdrRef)) {
    // Cloud doc has a more recent balance mutation (e.g. admin deposit approval / cross-device update)
    finalBal = cloudUser.balance ?? 0;
    finalAvail = cloudUser.availableBalance ?? finalBal;
    finalPending = cloudUser.pendingEarnings ?? 0;
    resolvedLastBalAt = cloudBalAt || cloudEffectiveTs;
  } else {
    // Equal or legacy records without mutation timestamps: keep monotonic max so earn rewards never regress
    finalBal = Math.max(cloudUser.balance || 0, localUser.balance || 0);
    finalAvail = Math.max(cloudUser.availableBalance || 0, localUser.availableBalance || 0);
    finalPending = Math.max(cloudUser.pendingEarnings || 0, localUser.pendingEarnings || 0);
  }

  const resolvedTier = Math.max(cloudUser.tier || 1, localUser.tier || 1);
  if (resolvedTier >= 3) {
    if (finalPending > 0) {
      finalBal += finalPending;
      finalAvail += finalPending;
    }
    finalPending = 0;
  }

  const localResetAt = localUser.lastPaymentResetAt || 0;
  const cloudResetAt = cloudUser.lastPaymentResetAt || 0;
  const cloudHasNewerPaymentReset = cloudResetAt > localResetAt;
  const resolvedPaymentResetAt = Math.max(localResetAt, cloudResetAt) || undefined;

  // 3. Withdrawal state & QuickCodes resolution
  const localStatus = localUser.withdrawalStatus;
  const cloudStatus = cloudUser.withdrawalStatus;
  const localLastWdr = localUser.lastWithdrawal;
  const cloudLastWdr = cloudUser.lastWithdrawal;

  let resolvedWithdrawalStatus = cloudHasNewerPaymentReset
    ? cloudStatus
    : localStatus === 'tax_pending' && cloudStatus === 'action_required'
    ? 'tax_pending'
    : cloudStatus || localStatus;
  let resolvedLastWithdrawal = cloudHasNewerPaymentReset
    ? cloudLastWdr
    : localLastWdr?.taxStatus === 'pending' && cloudLastWdr?.taxStatus === 'action_required'
    ? localLastWdr
    : cloudLastWdr || localLastWdr;
  let resolvedWithdrawalAccount = cloudUser.withdrawalAccount || localUser.withdrawalAccount;
  let resolvedQuickCodes = cloudUser.quickCodes || localUser.quickCodes;
  let resolvedLastWdrAt: number | undefined = Math.max(localWdrAt, cloudWdrAt) || undefined;

  if (!cloudHasNewerPaymentReset && (localWdrAt > cloudWdrAt || (localHasNewerWdrRef && !cloudHasNewerWdrRef))) {
    resolvedWithdrawalStatus = localStatus;
    resolvedLastWithdrawal = localLastWdr;
    resolvedWithdrawalAccount = localUser.withdrawalAccount || cloudUser.withdrawalAccount;
    resolvedQuickCodes = localUser.quickCodes ?? cloudUser.quickCodes;
    resolvedLastWdrAt = localWdrAt || resolvedLastWdrAt;
  }

  // 4. Submitted requests merge
  const subReqMap = new Map<string, DepositRequest>();
  (cloudUser.submittedRequests || []).forEach((r) => {
    if (r && r.id) subReqMap.set(r.id, r);
  });
  (localUser.submittedRequests || []).forEach((r) => {
    if (!r || !r.id) return;
    const ex = subReqMap.get(r.id);
    if (!ex) {
      // Never resurrect a local pending request that was submitted before an admin payment reset
      const reqTs = Date.parse(r.submittedAt || '') || 0;
      if (r.status === 'pending' && resolvedPaymentResetAt && reqTs <= resolvedPaymentResetAt) {
        return;
      }
      if (cloudHasNewerPaymentReset && r.status === 'pending') {
        return;
      }
      subReqMap.set(r.id, r);
    } else {
      subReqMap.set(r.id, mergeDepositRequestPair(ex, r));
    }
  });
  const mergedSubReqs = Array.from(subReqMap.values()).slice(0, 15);

  const localKycStatus = localUser.kycStatus;
  const resolvedKycStatus = cloudHasNewerPaymentReset
    ? cloudUser.kycStatus
    : localKycStatus && localKycStatus !== 'pending' && cloudUser.kycStatus === 'pending'
    ? localKycStatus
    : cloudUser.kycStatus || localKycStatus;

  const localMemStatus = localUser.membershipStatus;
  const resolvedMemStatus = cloudHasNewerPaymentReset
    ? cloudUser.membershipStatus
    : localMemStatus && localMemStatus !== 'pending' && cloudUser.membershipStatus === 'pending'
    ? localMemStatus
    : cloudUser.membershipStatus || localMemStatus;

  const localPartnerStatus = localUser.partnerCenterStatus;
  const cloudPartnerStatus = cloudUser.partnerCenterStatus;
  const resolvedPartnerCenterStatus = cloudHasNewerPaymentReset
    ? cloudPartnerStatus
    : cloudPartnerStatus === 'approved' || cloudPartnerStatus === 'declined'
    ? cloudPartnerStatus
    : localPartnerStatus === 'pending' && (!cloudPartnerStatus || cloudPartnerStatus === 'not_started')
    ? 'pending'
    : cloudPartnerStatus || localPartnerStatus;

  const localChatTs =
    localUser.supportChat?.lastTimestamp ||
    (localUser.supportChat?.updatedAt ? new Date(localUser.supportChat.updatedAt).getTime() : 0) ||
    0;
  const cloudChatTs =
    cloudUser.supportChat?.lastTimestamp ||
    (cloudUser.supportChat?.updatedAt ? new Date(cloudUser.supportChat.updatedAt).getTime() : 0) ||
    0;
  const resolvedSupportChat =
    localChatTs > cloudChatTs
      ? localUser.supportChat
      : cloudUser.supportChat || localUser.supportChat;

  const rawMerged: User = {
    ...cloudUser,
    isKycVerified: cloudUser.isKycVerified ?? localUser.isKycVerified,
    kycStatus: resolvedKycStatus,
    isMembershipPaid: cloudUser.isMembershipPaid ?? localUser.isMembershipPaid,
    membershipStatus: resolvedMemStatus,
    isPartnerCenterEnabled: cloudUser.isPartnerCenterEnabled ?? localUser.isPartnerCenterEnabled,
    partnerCenterStatus: resolvedPartnerCenterStatus,
    partnerCenterReference: cloudHasNewerPaymentReset
      ? cloudUser.partnerCenterReference
      : cloudUser.partnerCenterReference ?? localUser.partnerCenterReference,
    partnerCenterActivatedAt: cloudUser.partnerCenterActivatedAt ?? localUser.partnerCenterActivatedAt,
    partnerCenterDeclinedReason:
      resolvedPartnerCenterStatus === 'declined'
        ? (cloudUser.partnerCenterDeclinedReason ?? localUser.partnerCenterDeclinedReason)
        : undefined,
    accountStatus: cloudUser.accountStatus ?? localUser.accountStatus,
    isBanned: cloudUser.isBanned ?? localUser.isBanned,
    recoveryCode: cloudUser.recoveryCode ?? localUser.recoveryCode,
    withdrawalAccount: resolvedWithdrawalAccount,
    withdrawalStatus: resolvedWithdrawalStatus,
    ...(resolvedPaymentResetAt ? { lastPaymentResetAt: resolvedPaymentResetAt } : {}),
    lastWithdrawal: resolvedLastWithdrawal,
    submittedRequests: mergedSubReqs,
    quickCodes: resolvedQuickCodes,
    supportChat: resolvedSupportChat,
    profilePicture: resolvedProfilePic,
    profilePictureUpdatedAt: resolvedPicAt,
    tier: resolvedTier,
    balance: finalBal,
    availableBalance: finalAvail,
    pendingEarnings: finalPending,
    lastBalanceMutationAt: resolvedLastBalAt,
    lastWithdrawalAt: resolvedLastWdrAt,
    referralEarnings: Math.max(cloudUser.referralEarnings || 0, localUser.referralEarnings || 0),
    referralCount: Math.max(cloudUser.referralCount || 0, localUser.referralCount || 0),
  };

  return normalizeUser(rawMerged) || rawMerged;
};

const purgeLocalNonGmailUserStorage = (userId?: string, email?: string): void => {
  const cleanUid = (userId || '').trim();
  const cleanEmail = (email || '').trim().toLowerCase();
  try {
    const savedCurrent = localStorage.getItem(CURRENT_USER_KEY);
    if (savedCurrent) {
      const parsed = JSON.parse(savedCurrent);
      const pId = (parsed?.id || '').trim();
      const pEmail = (parsed?.email || '').trim().toLowerCase();
      if (
        !isGmailAddress(parsed?.email) ||
        (cleanUid && pId === cleanUid) ||
        (cleanEmail && pEmail === cleanEmail)
      ) {
        localStorage.removeItem(CURRENT_USER_KEY);
      }
    }
  } catch {
    localStorage.removeItem(CURRENT_USER_KEY);
  }

  if (cleanUid) {
    try {
      localStorage.removeItem(`9jacash_kyc_pending_withdrawal_${cleanUid}`);
      localStorage.removeItem(`${TRANSACTIONS_PREFIX}${cleanUid}`);
      localStorage.removeItem(`${PROFILE_PIC_CACHE_PREFIX}${cleanUid}`);
    } catch {}
  }

  try {
    const savedUsersRaw = localStorage.getItem(USERS_STORAGE_KEY);
    if (savedUsersRaw) {
      const parsed: User[] = JSON.parse(savedUsersRaw);
      if (Array.isArray(parsed)) {
        const cleaned = parsed.filter(
          (u) =>
            u &&
            isGmailAddress(u.email) &&
            (!cleanUid || u.id !== cleanUid) &&
            (!cleanEmail || (u.email || '').trim().toLowerCase() !== cleanEmail)
        );
        safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(cleaned));
      }
    }
  } catch {}

  try {
    const deviceEmails = getRegisteredAccountsOnDevice();
    const cleanedEmails = deviceEmails.filter(
      (e: string) => isGmailAddress(e) && (!cleanEmail || e.toLowerCase().trim() !== cleanEmail)
    );
    safeLocalStorageSet(DEVICE_ACCOUNTS_STORAGE_KEY, JSON.stringify(cleanedEmails));
  } catch {}
};

const getInitialUser = (): User | null => {
  try {
    const savedUser = localStorage.getItem(CURRENT_USER_KEY);
    if (savedUser) {
      const parsedUser = JSON.parse(savedUser);
      if (parsedUser && parsedUser.id && parsedUser.email) {
        // Strictly enforce @gmail.com accounts only: instantly delete non-Gmail accounts
        if (!isGmailAddress(parsedUser.email)) {
          purgeLocalNonGmailUserStorage(parsedUser.id, parsedUser.email);
          purgeNonGmailUserFromFirestore(parsedUser.id).catch(() => {});
          return null;
        }
        const expectedRef = extractReferralCodeFromEmail(parsedUser.email);
        if (!parsedUser.referralCode || parsedUser.referralCode.startsWith('9JA-')) {
          parsedUser.referralCode = expectedRef;
        }
        if (!parsedUser.profilePicture || !String(parsedUser.profilePicture).trim()) {
          const cachedPic = getCachedProfilePicture(parsedUser.id);
          if (cachedPic) {
            parsedUser.profilePicture = cachedPic;
          }
        } else {
          setCachedProfilePicture(parsedUser.id, parsedUser.profilePicture, false);
        }

        const normalized = normalizeUser(parsedUser);
        if (normalized) {
          safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(normalized));
          return normalized;
        }
      }
    }

    // Only restore session if CURRENT_USER_KEY is explicitly set
  } catch (e) {
    console.error('Failed to load initial session', e);
  }
  return null;
};

const getInitialTransactions = (u: User | null): Transaction[] => {
  if (!u?.id) return [];
  try {
    const savedTx = localStorage.getItem(`${TRANSACTIONS_PREFIX}${u.id}`);
    if (savedTx) {
      return sortTransactionsNewestFirst(JSON.parse(savedTx));
    }
  } catch (e) {
    console.error('Failed to load initial transactions', e);
  }
  return [];
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(getInitialUser);
  const [transactions, setTransactions] = useState<Transaction[]>(() => {
    const initU = getInitialUser();
    return getInitialTransactions(initU);
  });
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [companyAccount, setCompanyAccount] = useState<CompanyAccount>(() => {
    try {
      const saved = localStorage.getItem(COMPANY_ACCOUNT_STORAGE_KEY);
      if (saved) {
        const normalized = normalizeCompanyAccount(JSON.parse(saved));
        if (normalized && isValidCompanyAccount(normalized)) {
          return normalized;
        }
      }
    } catch {
      // Fallback to default
    }
    return DEFAULT_COMPANY_ACCOUNT;
  });
  const [isCompanyAccountLoading, setIsCompanyAccountLoading] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(COMPANY_ACCOUNT_STORAGE_KEY);
      if (saved) {
        const normalized = normalizeCompanyAccount(JSON.parse(saved));
        if (normalized && isValidCompanyAccount(normalized)) {
          return false;
        }
      }
    } catch {}
    return true;
  });
  const companyAccountRef = useRef<CompanyAccount>(companyAccount);
  useEffect(() => {
    companyAccountRef.current = companyAccount;
  }, [companyAccount]);
  const [communityLinks, setCommunityLinks] = useState<CommunityLinks>(() => {
    try {
      const saved = localStorage.getItem(COMMUNITY_LINKS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        return { ...DEFAULT_COMMUNITY_LINKS, ...parsed };
      }
    } catch {
      // Fallback
    }
    return DEFAULT_COMMUNITY_LINKS;
  });
  const [creditAlertModal, setCreditAlertModal] = useState<CreditAlertModalState | null>(null);

  const dismissCreditAlertModal = () => {
    setCreditAlertModal(null);
  };
  const [depositRequests, setDepositRequests] = useState<DepositRequest[]>(() => {
    try {
      const saved = localStorage.getItem(DEPOSIT_REQUESTS_STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [referrals, setReferrals] = useState<ReferralRecord[]>([]);
  const [allUsers, setAllUsers] = useState<User[]>([]);
  const [appPricing, setAppPricing] = useState<AppPricing>(() => {
    try {
      const saved = localStorage.getItem(APP_PRICING_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        return { ...DEFAULT_APP_PRICING, ...parsed };
      }
    } catch {
      // Fallback
    }
    return DEFAULT_APP_PRICING;
  });
  const [safePayoutAccounts, setSafePayoutAccounts] = useState<SafeWithdrawalAccount[]>(() => {
    try {
      const saved = localStorage.getItem(SAFE_PAYOUTS_STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [adminQuickCodes, setAdminQuickCodes] = useState<AdminQuickCode[]>(() => {
    try {
      const saved = localStorage.getItem('9jacash_admin_quick_codes_cache');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const adminQuickCodesRef = useRef<AdminQuickCode[]>(adminQuickCodes);
  const lastAutoSyncedHashRef = useRef<string>('');
  const hasLiveUsersServerSnapshotRef = useRef<boolean>(false);
  const recentlyRegisteredGraceRef = useRef<Record<string, number>>({});
  const isWithinRegistrationGrace = useCallback((uid?: string | null): boolean => {
    if (!uid) return false;
    const regTs = recentlyRegisteredGraceRef.current[uid];
    if (!regTs) return false;
    if (Date.now() - regTs < 45000) return true;
    delete recentlyRegisteredGraceRef.current[uid];
    return false;
  }, []);
  useEffect(() => {
    adminQuickCodesRef.current = adminQuickCodes;
  }, [adminQuickCodes]);

  // Admin-only full-collection sync gate: stays false on regular user devices (saves >90% daily Firestore reads)
  const [adminSyncActive, setAdminSyncActiveState] = useState<boolean>(false);
  const adminSyncActiveRef = useRef<boolean>(false);
  const setAdminSyncActive = useCallback((active: boolean) => {
    const next = Boolean(active);
    adminSyncActiveRef.current = next;
    setAdminSyncActiveState(next);
  }, []);

  // On-demand fetch of active admin universal quick codes (only called when opening Withdraw or redeeming a code)
  const refreshAdminQuickCodes = useCallback(async (): Promise<AdminQuickCode[]> => {
    try {
      const codes = await getActiveAdminQuickCodesFromFirestore();
      if (codes && codes.length > 0) {
        adminQuickCodesRef.current = codes;
        setAdminQuickCodes(codes);
        safeLocalStorageSet('9jacash_admin_quick_codes_cache', JSON.stringify(codes));
        return codes;
      }
      return adminQuickCodesRef.current;
    } catch {
      return adminQuickCodesRef.current;
    }
  }, []);

  // Debounced user balance writer for rapid mini-game rewards (Candy Crush, Neo Snake 3D, Block Blast)
  // Coalesces bursts of game ticks into 1 Firestore write while keeping local state/storage instant.
  const gameSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingGameUserRef = useRef<User | null>(null);

  const flushPendingGameUserSave = useCallback(() => {
    if (gameSaveTimerRef.current) {
      clearTimeout(gameSaveTimerRef.current);
      gameSaveTimerRef.current = null;
    }
    const pending = pendingGameUserRef.current;
    if (pending) {
      pendingGameUserRef.current = null;
      saveUserToFirestore(pending).catch(console.error);
    }
  }, []);

  const scheduleDebouncedGameUserSave = useCallback((updatedUser: User) => {
    pendingGameUserRef.current = updatedUser;
    if (gameSaveTimerRef.current) {
      clearTimeout(gameSaveTimerRef.current);
    }
    gameSaveTimerRef.current = setTimeout(() => {
      gameSaveTimerRef.current = null;
      const toSave = pendingGameUserRef.current;
      if (toSave) {
        pendingGameUserRef.current = null;
        saveUserToFirestore(toSave).catch(console.error);
      }
    }, 3500);
  }, []);

  useEffect(() => {
    const handleFlush = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        flushPendingGameUserSave();
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', flushPendingGameUserSave);
      document.addEventListener('visibilitychange', handleFlush);
    }
    return () => {
      flushPendingGameUserSave();
      if (typeof window !== 'undefined') {
        window.removeEventListener('pagehide', flushPendingGameUserSave);
        document.removeEventListener('visibilitychange', handleFlush);
      }
    };
  }, [flushPendingGameUserSave]);

  const [isBalanceHidden, setIsBalanceHidden] = useState<boolean>(false);
  const [showTelegramAdvert, setShowTelegramAdvertState] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('9jacash_show_telegram_advert') === 'true';
    } catch {
      return false;
    }
  });

  const setShowTelegramAdvert = (show: boolean) => {
    setShowTelegramAdvertState(show);
    try {
      if (show) {
        sessionStorage.setItem('9jacash_show_telegram_advert', 'true');
      } else {
        sessionStorage.removeItem('9jacash_show_telegram_advert');
      }
    } catch {}
  };

  const [showProfilePicturePrompt, setShowProfilePicturePrompt] = useState<boolean>(false);
  const dismissProfilePicturePrompt = useCallback(() => {
    setShowProfilePicturePrompt(false);
    const activeUser = userRef.current;
    if (activeUser?.id) {
      try {
        localStorage.setItem(`9jacash_profile_pic_prompt_done_${activeUser.id}`, 'true');
        localStorage.removeItem(`9jacash_profile_pic_reg_at_${activeUser.id}`);
      } catch {}
    }
  }, []);

  const [showKycNoticeModal, setShowKycNoticeModal] = useState<boolean>(false);
  const [kycPendingWithdrawal, setKycPendingWithdrawalState] = useState<{
    userId?: string;
    amount: number;
    bank: string;
    accountNumber: string;
    reference: string;
    date: string;
  } | null>(() => {
    try {
      const currentUser = getInitialUser();
      if (!currentUser) return null;
      const userKey = `9jacash_kyc_pending_withdrawal_${currentUser.id}`;
      const saved = localStorage.getItem(userKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (!parsed.userId || parsed.userId === currentUser.id) {
          return { ...parsed, userId: currentUser.id };
        }
      }
      return null;
    } catch {
      return null;
    }
  });

  // Keep kycPendingWithdrawal strictly in sync with the logged-in user (prevents leak across logout/new account creation)
  useEffect(() => {
    if (!user) {
      setKycPendingWithdrawalState(null);
      setShowKycNoticeModal(false);
      return;
    }
    try {
      const userKey = `9jacash_kyc_pending_withdrawal_${user.id}`;
      const saved = localStorage.getItem(userKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (!parsed.userId || parsed.userId === user.id) {
          setKycPendingWithdrawalState({ ...parsed, userId: user.id });
        } else {
          setKycPendingWithdrawalState(null);
        }
      } else {
        setKycPendingWithdrawalState(null);
      }
    } catch {
      setKycPendingWithdrawalState(null);
    }
  }, [user?.id]);

  const setKycPendingWithdrawal = (
    item: {
      userId?: string;
      amount: number;
      bank: string;
      accountNumber: string;
      reference: string;
      date: string;
    } | null,
    targetUserId?: string
  ) => {
    const activeUserId = targetUserId || item?.userId || userRef.current?.id || user?.id;
    if (item && activeUserId) {
      const itemWithUser = { ...item, userId: activeUserId };
      setKycPendingWithdrawalState(itemWithUser);
      try {
        safeLocalStorageSet(`9jacash_kyc_pending_withdrawal_${activeUserId}`, JSON.stringify(itemWithUser));
        localStorage.removeItem('9jacash_kyc_pending_withdrawal');
      } catch {}
    } else {
      setKycPendingWithdrawalState(null);
      try {
        if (activeUserId) {
          localStorage.removeItem(`9jacash_kyc_pending_withdrawal_${activeUserId}`);
        }
        localStorage.removeItem('9jacash_kyc_pending_withdrawal');
      } catch {}
    }
  };

  const userRef = useRef<User | null>(null);
  userRef.current = user;

  const ACCOUNT_TERMINATED_STORAGE_KEY = '9jacash_account_terminated_info';
  const [accountRemovedMessage, setAccountRemovedMessage] = useState<string | null>(null);
  const clearAccountRemovedMessage = useCallback(() => {
    setAccountRemovedMessage(null);
  }, []);

  const [terminatedAccount, setTerminatedAccount] = useState<{
    email?: string;
    reason: string;
    terminatedAt: string;
  } | null>(() => {
    try {
      const raw = localStorage.getItem(ACCOUNT_TERMINATED_STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.reason === 'string') {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  });

  const markAccountTerminated = useCallback((email?: string, reason?: string) => {
    const info = {
      email: (email || '').trim().toLowerCase() || undefined,
      reason:
        reason ||
        'This account has been terminated and can no longer be accessed on this device.',
      terminatedAt: new Date().toISOString(),
    };
    setTerminatedAccount(info);
    safeLocalStorageSet(ACCOUNT_TERMINATED_STORAGE_KEY, JSON.stringify(info));
  }, []);

  const clearTerminatedAccount = useCallback(() => {
    setTerminatedAccount(null);
    setAccountRemovedMessage(null);
    try {
      localStorage.removeItem(ACCOUNT_TERMINATED_STORAGE_KEY);
    } catch {}
  }, []);

  /**
   * Completely removes an account from this phone (active session, localStorage, transactions,
   * profile picture, allUsers cache, and device registry) when it does not exist on the Admin Dashboard.
   */
  const purgeAccountFromPhone = useCallback(
    (
      userId?: string,
      email?: string,
      notice?: string,
      options?: { markTerminated?: boolean; reason?: string }
    ) => {
      const cleanUid = (userId || '').trim();
      const cleanEmail = (email || '').trim().toLowerCase();

      const active = userRef.current;
      const matchesActive = Boolean(
        active &&
          ((cleanUid && (active.id || '').trim() === cleanUid) ||
            (cleanEmail && (active.email || '').trim().toLowerCase() === cleanEmail) ||
            (!cleanUid && !cleanEmail))
      );

      if (matchesActive) {
        userRef.current = null;
        setUser(null);
        setTransactions([]);
        setKycPendingWithdrawalState(null);
        setShowKycNoticeModal(false);
      }

      purgeLocalNonGmailUserStorage(cleanUid || active?.id, cleanEmail || active?.email);

      // Also explicitly remove matching Gmail user from USERS_STORAGE_KEY and CURRENT_USER_KEY
      try {
        const savedCurrent = localStorage.getItem(CURRENT_USER_KEY);
        if (savedCurrent) {
          const parsed = JSON.parse(savedCurrent);
          const pId = (parsed?.id || '').trim();
          const pEmail = (parsed?.email || '').trim().toLowerCase();
          if (
            (cleanUid && pId === cleanUid) ||
            (cleanEmail && pEmail === cleanEmail) ||
            matchesActive
          ) {
            localStorage.removeItem(CURRENT_USER_KEY);
          }
        }
      } catch {
        localStorage.removeItem(CURRENT_USER_KEY);
      }

      setAllUsers((prev) => {
        const next = prev.filter((u) => {
          if (!u) return false;
          const uId = (u.id || '').trim();
          const uEmail = (u.email || '').trim().toLowerCase();
          if (cleanUid && uId === cleanUid) return false;
          if (cleanEmail && uEmail === cleanEmail) return false;
          return isGmailAddress(u.email);
        });
        safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(next));
        return next;
      });

      if (options?.markTerminated) {
        markAccountTerminated(
          cleanEmail || active?.email,
          options.reason ||
            notice ||
            'This account has been terminated and can no longer be accessed on this device.'
        );
      }

      if (notice) {
        setAccountRemovedMessage(notice);
      }
    },
    [markAccountTerminated]
  );

  const verifyActiveAccountOnAdminDashboard = useCallback(async (): Promise<boolean> => {
    const active = userRef.current;
    if (!active || (!active.id && !active.email)) return true;
    if (isWithinRegistrationGrace(active.id)) return true;

    if (!isGmailAddress(active.email)) {
      purgeAccountFromPhone(
        active.id,
        active.email,
        'Only @gmail.com accounts are allowed. Non-Gmail accounts have been removed.',
        {
          markTerminated: true,
          reason: 'Only @gmail.com accounts are allowed. This account has been terminated. Please create a new account with a valid Gmail address.',
        }
      );
      purgeNonGmailUserFromFirestore(active.id).catch(() => {});
      return false;
    }

    const verifyRes = await verifyUserExistsOnServerInFirestore(active.id, active.email);
    if (verifyRes.status === 'not_found') {
      purgeAccountFromPhone(
        active.id,
        active.email,
        'Account Terminated: This account has been terminated.',
        {
          markTerminated: true,
          reason: 'This account has been terminated and can no longer be accessed on this device.',
        }
      );
      return false;
    }

    if (verifyRes.status === 'exists') {
      const merged = mergeCloudAndLocalUser(verifyRes.user, userRef.current || active);
      userRef.current = merged;
      setUser(merged);
      safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(merged));
      return true;
    }

    return true;
  }, [purgeAccountFromPhone, isWithinRegistrationGrace]);

  // Load stored fallback data
  const loadStoredConfig = useCallback(() => {
    try {
      const savedNotifs = localStorage.getItem(NOTIFICATIONS_STORAGE_KEY);
      if (savedNotifs) {
        try {
          const parsed: AppNotification[] = JSON.parse(savedNotifs);
          if (Array.isArray(parsed)) {
            setNotifications(parsed);
          } else {
            setNotifications([]);
          }
        } catch {
          setNotifications([]);
        }
      } else {
        setNotifications([]);
      }

      const savedCompanyAcc = localStorage.getItem(COMPANY_ACCOUNT_STORAGE_KEY);
      if (savedCompanyAcc) {
        try {
          const parsed = normalizeCompanyAccount(JSON.parse(savedCompanyAcc));
          if (parsed && isValidCompanyAccount(parsed)) {
            setCompanyAccount(parsed);
            setIsCompanyAccountLoading(false);
          } else if (!isValidCompanyAccount(companyAccountRef.current)) {
            setCompanyAccount(DEFAULT_COMPANY_ACCOUNT);
          }
        } catch {
          if (!isValidCompanyAccount(companyAccountRef.current)) {
            setCompanyAccount(DEFAULT_COMPANY_ACCOUNT);
          }
        }
      }

      const savedCommunityLinks = localStorage.getItem(COMMUNITY_LINKS_STORAGE_KEY);
      if (savedCommunityLinks) {
        try {
          const parsed = JSON.parse(savedCommunityLinks);
          setCommunityLinks({ ...DEFAULT_COMMUNITY_LINKS, ...parsed });
        } catch {
          setCommunityLinks(DEFAULT_COMMUNITY_LINKS);
        }
      } else {
        safeLocalStorageSet(COMMUNITY_LINKS_STORAGE_KEY, JSON.stringify(DEFAULT_COMMUNITY_LINKS));
        setCommunityLinks(DEFAULT_COMMUNITY_LINKS);
      }

      const savedDepositReqs = localStorage.getItem(DEPOSIT_REQUESTS_STORAGE_KEY);
      if (savedDepositReqs) {
        const parsedDeps: DepositRequest[] = JSON.parse(savedDepositReqs);
        const validDeps = Array.isArray(parsedDeps)
          ? parsedDeps.filter((d) => {
              if (d && d.userEmail && !isGmailAddress(d.userEmail)) {
                deleteDepositRequestFromFirestore(d.id).catch(() => {});
                if (d.userId) purgeNonGmailUserFromFirestore(d.userId).catch(() => {});
                return false;
              }
              return Boolean(d);
            })
          : [];
        setDepositRequests(validDeps);
        if (Array.isArray(parsedDeps) && validDeps.length !== parsedDeps.length) {
          safeLocalStorageSet(DEPOSIT_REQUESTS_STORAGE_KEY, JSON.stringify(validDeps));
        }
      }

      const savedReferrals = localStorage.getItem(REFERRALS_STORAGE_KEY);
      if (savedReferrals) {
        const parsedRefs: ReferralRecord[] = JSON.parse(savedReferrals);
        const validRefs = Array.isArray(parsedRefs)
          ? parsedRefs.filter((r) => {
              if (r && r.referredUserEmail && !isGmailAddress(r.referredUserEmail)) {
                deleteReferralRecordFromFirestore(r.id).catch(() => {});
                if (r.referredUserId) purgeNonGmailUserFromFirestore(r.referredUserId).catch(() => {});
                return false;
              }
              return Boolean(r);
            })
          : [];
        setReferrals(validRefs);
        if (Array.isArray(parsedRefs) && validRefs.length !== parsedRefs.length) {
          safeLocalStorageSet(REFERRALS_STORAGE_KEY, JSON.stringify(validRefs));
        }
      }

      const savedUsers = localStorage.getItem(USERS_STORAGE_KEY);
      if (savedUsers) {
        const parsedUsers: User[] = JSON.parse(savedUsers);
        const validGmailUsers: User[] = [];
        if (Array.isArray(parsedUsers)) {
          for (const u of parsedUsers) {
            if (!u) continue;
            if (!isGmailAddress(u.email)) {
              purgeLocalNonGmailUserStorage(u.id, u.email);
              purgeNonGmailUserFromFirestore(u.id).catch(() => {});
            } else {
              validGmailUsers.push(u);
            }
          }
        }
        setAllUsers(validGmailUsers);
        if (!Array.isArray(parsedUsers) || validGmailUsers.length !== parsedUsers.length) {
          safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(validGmailUsers));
        }
      }
    } catch (e) {
      console.error('Failed to load stored configuration', e);
    }
  }, []);

  // Initialize session and test Firebase connection
  useEffect(() => {
    // Clean any bloated storage quota immediately
    try {
      cleanStorageQuota();
    } catch {}

    // 1. Check if Firebase project changed so stale local caches from a previous project are not mixed in
    const ACTIVE_PROJECT_KEY = '9jacash_active_firebase_project_id';
    const currentUserSession = getInitialUser();
    try {
      const lastProjectId = localStorage.getItem(ACTIVE_PROJECT_KEY);
      if (lastProjectId !== firebaseConfig.projectId) {
        localStorage.setItem(ACTIVE_PROJECT_KEY, firebaseConfig.projectId);
        try {
          localStorage.removeItem(COMPANY_ACCOUNT_STORAGE_KEY);
          localStorage.removeItem('9jacash_company_account_fetched_at');
          localStorage.removeItem('9jacash_static_settings_fetched_at');
        } catch {}
        companyAccountRef.current = DEFAULT_COMPANY_ACCOUNT;
        setCompanyAccount(DEFAULT_COMPANY_ACCOUNT);
        const initialUsers = currentUserSession ? [currentUserSession] : [];
        safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(initialUsers));
        setAllUsers(initialUsers);
        const initialDeps = Array.isArray(currentUserSession?.submittedRequests)
          ? currentUserSession.submittedRequests
          : [];
        safeLocalStorageSet(DEPOSIT_REQUESTS_STORAGE_KEY, JSON.stringify(initialDeps));
        setDepositRequests(initialDeps);
      }
    } catch {}

    // 2. Test Firestore connection on boot
    testConnection();

    // 3. Authoritatively verify active session user against LIVE Firestore server (Admin Dashboard)
    const restoredUser = currentUserSession;
    if (restoredUser && (restoredUser.id || restoredUser.email)) {
      verifyUserExistsOnServerInFirestore(restoredUser.id, restoredUser.email)
        .then((verifyRes) => {
          if (verifyRes.status === 'not_found') {
            // Confirmed by server: account email/data does NOT exist on Admin Dashboard -> terminate on phone immediately!
            purgeAccountFromPhone(
              restoredUser.id,
              restoredUser.email,
              'Account Terminated: This account has been terminated.',
              {
                markTerminated: true,
                reason: 'This account has been terminated and can no longer be accessed on this device.',
              }
            );
            return;
          }
          if (verifyRes.status === 'exists') {
            const cloudUser = verifyRes.user;
            const localBaseline = userRef.current || restoredUser;
            const merged = mergeCloudAndLocalUser(cloudUser, localBaseline);
            setUser(merged);
            userRef.current = merged;
            safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(merged));
            const cloudResetTs = cloudUser.lastPaymentResetAt || 0;
            if (cloudResetTs > 0) {
              setDepositRequests((prevReqs) => {
                const pruned = prevReqs.filter((r) => {
                  if (!r || r.userId !== merged.id || r.status !== 'pending') return true;
                  const subTs = Date.parse(r.submittedAt || '') || 0;
                  return subTs > cloudResetTs;
                });
                if (pruned.length !== prevReqs.length) {
                  safeLocalStorageSet(DEPOSIT_REQUESTS_STORAGE_KEY, JSON.stringify(pruned));
                }
                return pruned;
              });
            }
            const restoredTx = getInitialTransactions(merged);
            if (restoredTx.length > 0) {
              setTransactions(restoredTx);
            }

            // If local had a newer balance/withdrawal mutation or profile picture missing in Firestore, persist it immediately
            const cloudMissingPic = Boolean(merged.profilePicture && !cloudUser.profilePicture);
            const localHadNewerBal =
              (merged.lastBalanceMutationAt || 0) > (cloudUser.lastBalanceMutationAt || 0) ||
              (merged.lastWithdrawalAt || 0) > (cloudUser.lastWithdrawalAt || 0) ||
              (merged.profilePictureUpdatedAt || 0) > (cloudUser.profilePictureUpdatedAt || 0);
            if (cloudMissingPic || localHadNewerBal) {
              saveUserToFirestore(merged).catch(console.error);
            }
          }
        })
        .catch(() => {});
    }
    loadStoredConfig();
  }, [loadStoredConfig, purgeAccountFromPhone]);

  // Instant guard: if active session user ever has a non-@gmail.com email, purge immediately from app & Firestore
  useEffect(() => {
    if (user && !isGmailAddress(user.email)) {
      const badId = user.id;
      const badEmail = user.email;
      purgeAccountFromPhone(
        badId,
        badEmail,
        'Only @gmail.com accounts are allowed. Non-Gmail accounts have been removed.'
      );
      purgeNonGmailUserFromFirestore(badId).catch(() => {});
    }
  }, [user, purgeAccountFromPhone]);

  // Dedicated real-time per-user profile subscription + same-browser instant sync
  // Ensures Admin Dashboard toggles (like turning on P Center) appear IMMEDIATELY on the user's dashboard
  useEffect(() => {
    const activeUid = (user?.id || '').trim();
    const activeEmail = (user?.email || '').trim().toLowerCase();
    if (!activeUid && !activeEmail) return;

    const applyIncomingProfile = (cloudUser: User) => {
      if (!cloudUser || !isGmailAddress(cloudUser.email)) return;
      const localBaseline = userRef.current;
      const prevResetAt = localBaseline?.lastPaymentResetAt || 0;
      const incomingResetAt = cloudUser.lastPaymentResetAt || 0;
      const merged = mergeCloudAndLocalUser(cloudUser, localBaseline);
      userRef.current = merged;
      setUser(merged);
      safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(merged));
      setAllUsers((prev) => {
        const exists = prev.some((u) => u.id === merged.id);
        return exists ? prev.map((u) => (u.id === merged.id ? merged : u)) : [merged, ...prev];
      });
      if (incomingResetAt > prevResetAt) {
        setDepositRequests((prevReqs) => {
          const pruned = prevReqs.filter((r) => {
            if (!r || r.userId !== merged.id || r.status !== 'pending') return true;
            const subTs = Date.parse(r.submittedAt || '') || 0;
            return subTs > incomingResetAt;
          });
          if (pruned.length !== prevReqs.length) {
            safeLocalStorageSet(DEPOSIT_REQUESTS_STORAGE_KEY, JSON.stringify(pruned));
          }
          return pruned;
        });
      }
    };

    // 1. Direct real-time Firestore single-document + email listener (also detects instant admin deletion)
    let deletionCheckInFlight = false;
    const unsubProfile = subscribeToUserProfile(
      activeUid,
      activeEmail,
      (cloudUser) => {
        applyIncomingProfile(cloudUser);
      },
      () => {
        if (deletionCheckInFlight) return;
        if (isWithinRegistrationGrace(activeUid)) return;
        deletionCheckInFlight = true;
        verifyUserExistsOnServerInFirestore(activeUid, activeEmail)
          .then((res) => {
            if (res.status === 'not_found' && !isWithinRegistrationGrace(activeUid)) {
              purgeAccountFromPhone(
                activeUid,
                activeEmail,
                'Account Terminated: This account has been terminated.',
                {
                  markTerminated: true,
                  reason: 'This account has been terminated and can no longer be accessed on this device.',
                }
              );
            }
          })
          .catch(() => {})
          .finally(() => {
            deletionCheckInFlight = false;
          });
      }
    );

    // 2. Instant cross-tab BroadcastChannel listener (sub-10ms sync on same browser/device)
    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel('9jacash_user_profile_sync');
        bc.onmessage = (ev) => {
          const payload = ev.data;
          if (!payload) return;
          const pId = (payload.userId || '').trim();
          const pEmail = (payload.email || '').trim().toLowerCase();
          const matchesUser = (activeUid && pId === activeUid) || (activeEmail && pEmail === activeEmail);
          if (!matchesUser) return;

          if (payload.type === 'account_deleted') {
            purgeAccountFromPhone(
              activeUid,
              activeEmail,
              'Account Terminated: This account has been terminated.',
              {
                markTerminated: true,
                reason: 'This account has been terminated and can no longer be accessed on this device.',
              }
            );
            return;
          }

          if (payload.type === 'partner_center_toggle') {
            const current = userRef.current;
            if (!current) return;
            const nextUser: User = {
              ...current,
              isPartnerCenterEnabled: Boolean(payload.enabled),
              partnerCenterStatus: payload.partnerCenterStatus || current.partnerCenterStatus,
              updatedAt: payload.updatedAt || new Date().toISOString(),
            };
            userRef.current = nextUser;
            setUser(nextUser);
            safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(nextUser));
          } else if (payload.type === 'payment_reset' && payload.updatedUser) {
            applyIncomingProfile(payload.updatedUser as User);
          }
        };
      }
    } catch {
      // BroadcastChannel not supported
    }

    // 3. Cross-tab localStorage event listener
    const handleStorageSync = (ev: StorageEvent) => {
      if (ev.key !== USERS_STORAGE_KEY && ev.key !== CURRENT_USER_KEY) return;
      if (!ev.newValue) return;
      try {
        if (ev.key === CURRENT_USER_KEY) {
          const parsed: User = JSON.parse(ev.newValue);
          const pId = (parsed?.id || '').trim();
          const pEmail = (parsed?.email || '').trim().toLowerCase();
          if ((activeUid && pId === activeUid) || (activeEmail && pEmail === activeEmail)) {
            applyIncomingProfile(parsed);
          }
        } else if (ev.key === USERS_STORAGE_KEY) {
          const parsedList: User[] = JSON.parse(ev.newValue);
          if (!Array.isArray(parsedList)) return;
          const match = parsedList.find(
            (u) =>
              u &&
              ((activeUid && (u.id || '').trim() === activeUid) ||
                (activeEmail && (u.email || '').trim().toLowerCase() === activeEmail))
          );
          if (match) {
            applyIncomingProfile(match);
          }
        }
      } catch {
        // Ignore malformed storage payload
      }
    };
    window.addEventListener('storage', handleStorageSync);

    return () => {
      unsubProfile();
      window.removeEventListener('storage', handleStorageSync);
      if (bc) {
        try {
          bc.close();
        } catch {}
      }
    };
  }, [user?.id, user?.email, purgeAccountFromPhone, isWithinRegistrationGrace]);

  // 1. Lightweight global settings sync (Company Account, Community Links, Pricing)
  // Uses cached one-shot reads + TTL so regular users consume almost zero daily Firestore reads.
  useEffect(() => {
    let isDisposed = false;
    const SETTINGS_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours for static community links & pricing
    const COMPANY_TTL_MS = 10 * 60 * 1000; // 10 minutes before re-checking cached company account

    const applyCompanyAccountUpdate = (rawAccount: CompanyAccount | null) => {
      if (isDisposed) return;
      const account = normalizeCompanyAccount(rawAccount);
      setIsCompanyAccountLoading(false);
      if (account && isValidCompanyAccount(account)) {
        companyAccountRef.current = account;
        setCompanyAccount(account);
        safeLocalStorageSet(COMPANY_ACCOUNT_STORAGE_KEY, JSON.stringify(account));
        safeLocalStorageSet('9jacash_company_account_fetched_at', String(Date.now()));
      } else if (account && account.isConfigured === false) {
        companyAccountRef.current = DEFAULT_COMPANY_ACCOUNT;
        setCompanyAccount(DEFAULT_COMPANY_ACCOUNT);
        safeLocalStorageSet(COMPANY_ACCOUNT_STORAGE_KEY, JSON.stringify(DEFAULT_COMPANY_ACCOUNT));
        safeLocalStorageSet('9jacash_company_account_fetched_at', String(Date.now()));
      }
    };

    // Fetch company account once on startup if missing or cache is older than 10 minutes
    const lastCompanyFetch = Number(localStorage.getItem('9jacash_company_account_fetched_at') || '0') || 0;
    const needsCompanyFetch =
      !isValidCompanyAccount(companyAccountRef.current) || Date.now() - lastCompanyFetch > COMPANY_TTL_MS;

    if (needsCompanyFetch) {
      getCompanyAccountFromFirestore(false)
        .then((acc) => {
          if (acc) {
            applyCompanyAccountUpdate(acc);
          } else if (!isDisposed) {
            setIsCompanyAccountLoading(false);
          }
        })
        .catch(() => {
          if (!isDisposed) setIsCompanyAccountLoading(false);
        });
    } else {
      setIsCompanyAccountLoading(false);
    }

    // Clear initial loading indicator promptly even if device is offline or quota-limited
    const companyLoadFallbackTimer = setTimeout(() => {
      if (!isDisposed) setIsCompanyAccountLoading(false);
    }, 3500);

    // Fetch static community links & pricing once every 6 hours (no permanent onSnapshot listeners)
    const lastStaticSettingsFetch =
      Number(localStorage.getItem('9jacash_static_settings_fetched_at') || '0') || 0;
    const hasLocalPricing = Boolean(localStorage.getItem(APP_PRICING_STORAGE_KEY));
    const hasLocalCommunity = Boolean(localStorage.getItem(COMMUNITY_LINKS_STORAGE_KEY));

    if (!hasLocalCommunity || !hasLocalPricing || Date.now() - lastStaticSettingsFetch > SETTINGS_TTL_MS) {
      Promise.all([
        getCommunityLinksFromFirestore().catch(() => null),
        getPricingFromFirestore().catch(() => null),
      ]).then(([cloudLinks, cloudPricing]) => {
        if (isDisposed) return;
        if (cloudLinks) {
          setCommunityLinks((prev) => {
            const merged: CommunityLinks = {
              ...DEFAULT_COMMUNITY_LINKS,
              ...prev,
              ...cloudLinks,
              telegramUrl: cloudLinks.telegramUrl || prev?.telegramUrl || DEFAULT_COMMUNITY_LINKS.telegramUrl,
              telegramHandle: cloudLinks.telegramHandle || prev?.telegramHandle || DEFAULT_COMMUNITY_LINKS.telegramHandle,
              whatsappUrl: cloudLinks.whatsappUrl || prev?.whatsappUrl || DEFAULT_COMMUNITY_LINKS.whatsappUrl,
              agentTelegramUrl: cloudLinks.agentTelegramUrl || prev?.agentTelegramUrl || DEFAULT_COMMUNITY_LINKS.agentTelegramUrl,
              agentTelegramHandle: cloudLinks.agentTelegramHandle || prev?.agentTelegramHandle || DEFAULT_COMMUNITY_LINKS.agentTelegramHandle,
              announcement: cloudLinks.announcement !== undefined ? cloudLinks.announcement : prev?.announcement,
              updatedAt: cloudLinks.updatedAt || prev?.updatedAt || new Date().toISOString(),
            };
            safeLocalStorageSet(COMMUNITY_LINKS_STORAGE_KEY, JSON.stringify(merged));
            return merged;
          });
        }
        if (cloudPricing) {
          setAppPricing((prev) => {
            const merged: AppPricing = {
              ...DEFAULT_APP_PRICING,
              ...prev,
              ...cloudPricing,
            };
            safeLocalStorageSet(APP_PRICING_STORAGE_KEY, JSON.stringify(merged));
            return merged;
          });
        }
        if (cloudLinks || cloudPricing) {
          safeLocalStorageSet('9jacash_static_settings_fetched_at', String(Date.now()));
        }
      });
    }

    // Reconnect / foreground handler: ONLY fetch company account if not yet loaded,
    // and throttle server account verification to at most once every 15 minutes.
    let lastVisibilityVerifyTs = Date.now();
    const handleReconnectRefresh = (ev?: Event) => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (!isValidCompanyAccount(companyAccountRef.current)) {
        getCompanyAccountFromFirestore(false)
          .then((raw) => {
            if (raw) applyCompanyAccountUpdate(raw);
          })
          .catch(() => {});
      }

      const nowMs = Date.now();
      const isOnlineEvent = ev?.type === 'online';
      if (userRef.current && (isOnlineEvent || nowMs - lastVisibilityVerifyTs > 2 * 60 * 1000)) {
        lastVisibilityVerifyTs = nowMs;
        verifyActiveAccountOnAdminDashboard().catch(() => {});
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleReconnectRefresh);
      document.addEventListener('visibilitychange', handleReconnectRefresh);
    }

    return () => {
      isDisposed = true;
      clearTimeout(companyLoadFallbackTimer);
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleReconnectRefresh);
        document.removeEventListener('visibilitychange', handleReconnectRefresh);
      }
    };
  }, [verifyActiveAccountOnAdminDashboard]);

  // 2. Scoped real-time sync for regular logged-in users (ONLY their own deposits, referrals, and bounded notifications)
  useEffect(() => {
    if (!user?.id || adminSyncActive) return;

    const uid = user.id;
    const unsubUserDeposits = subscribeToUserDepositRequests(uid, (cloudDeposits) => {
      if (!cloudDeposits) return;
      setDepositRequests((prevLocal) => {
        const map = new Map<string, DepositRequest>();
        cloudDeposits.forEach((d) => {
          if (d && d.id) map.set(d.id, d);
        });
        const userResetAt = userRef.current?.lastPaymentResetAt || 0;
        prevLocal.forEach((loc) => {
          if (!loc || !loc.id || loc.userId !== uid) return;
          const existingCloud = map.get(loc.id);
          if (!existingCloud) {
            // Do not resurrect a local pending request that was cleared by an admin payment reset
            const subTs = Date.parse(loc.submittedAt || '') || 0;
            if (loc.status === 'pending' && userResetAt > 0 && subTs <= userResetAt) {
              return;
            }
            map.set(loc.id, loc);
          } else {
            const localResolved = loc.status !== 'pending' && existingCloud.status === 'pending';
            map.set(loc.id, {
              ...existingCloud,
              ...(localResolved ? loc : {}),
              status: localResolved ? loc.status : existingCloud.status,
              receiptUrl: existingCloud.receiptUrl || loc.receiptUrl || '',
              declineReason: loc.declineReason || existingCloud.declineReason,
              reviewedAt: loc.reviewedAt || existingCloud.reviewedAt,
              approvedAt: loc.approvedAt || existingCloud.approvedAt,
              generatedCode: loc.generatedCode || existingCloud.generatedCode,
            });
          }
        });
        const merged = Array.from(map.values());
        safeLocalStorageSet(DEPOSIT_REQUESTS_STORAGE_KEY, JSON.stringify(merged));
        return merged;
      });
    });

    const unsubUserReferrals = subscribeToUserReferrals(uid, (cloudReferrals) => {
      if (cloudReferrals) {
        setReferrals(cloudReferrals);
        safeLocalStorageSet(REFERRALS_STORAGE_KEY, JSON.stringify(cloudReferrals));
      }
    });

    const unsubNotifs = subscribeToNotifications((cloudNotifs) => {
      if (cloudNotifs) {
        setNotifications(cloudNotifs);
        safeLocalStorageSet(NOTIFICATIONS_STORAGE_KEY, JSON.stringify(cloudNotifs));
      }
    });

    return () => {
      unsubUserDeposits();
      unsubUserReferrals();
      unsubNotifs();
    };
  }, [user?.id, adminSyncActive]);

  // 3. Admin-only full-collection real-time subscriptions (ONLY active while Admin Dashboard is unlocked!)
  useEffect(() => {
    if (!adminSyncActive) return;

    // 1. Subscribe to registered users (bounded to 250)
    const unsubUsers = subscribeToAllUsers((rawCloudUsers, meta) => {
      const isAuthoritativeServerSnapshot = !meta?.fromCache;
      if (isAuthoritativeServerSnapshot) {
        hasLiveUsersServerSnapshotRef.current = true;
      }
      const cloudUsers = (rawCloudUsers || []).filter((u) => {
        if (!u) return false;
        if (!isGmailAddress(u.email)) {
          purgeLocalNonGmailUserStorage(u.id, u.email);
          purgeNonGmailUserFromFirestore(u.id).catch(() => {});
          return false;
        }
        return true;
      });

      if (cloudUsers.length > 0) {
        const embeddedRequests: DepositRequest[] = [];
        cloudUsers.forEach((cu) => {
          if (Array.isArray(cu.submittedRequests)) {
            cu.submittedRequests.forEach((req) => {
              if (req && req.id && req.userId) {
                embeddedRequests.push(req);
              }
            });
          }
        });
        if (embeddedRequests.length > 0) {
          setDepositRequests((prevDeps) => {
            const depMap = new Map<string, DepositRequest>();
            prevDeps.forEach((d) => {
              if (d && d.id) depMap.set(d.id, d);
            });
            let changed = false;
            embeddedRequests.forEach((er) => {
              const existing = depMap.get(er.id);
              if (!existing) {
                depMap.set(er.id, er);
                changed = true;
              } else {
                const resolvedStatus =
                  existing.status !== 'pending'
                    ? existing.status
                    : er.status !== 'pending'
                    ? er.status
                    : existing.status;
                const resolvedReceiptUrl = existing.receiptUrl || er.receiptUrl || '';
                if (
                  resolvedStatus !== existing.status ||
                  resolvedReceiptUrl !== (existing.receiptUrl || '')
                ) {
                  depMap.set(er.id, {
                    ...er,
                    ...existing,
                    status: resolvedStatus,
                    receiptUrl: resolvedReceiptUrl,
                    declineReason: existing.declineReason || er.declineReason,
                    reviewedAt: existing.reviewedAt || er.reviewedAt,
                    approvedAt: existing.approvedAt || er.approvedAt,
                    generatedCode: existing.generatedCode || er.generatedCode,
                  });
                  changed = true;
                }
              }
            });
            if (!changed) return prevDeps;
            const nextDeps = Array.from(depMap.values());
            safeLocalStorageSet(DEPOSIT_REQUESTS_STORAGE_KEY, JSON.stringify(nextDeps));
            return nextDeps;
          });
        }

        setAllUsers((prevLocalUsers) => {
          const currentLoggedIn = userRef.current;
          const merged: User[] = cloudUsers.map((cu): User => {
            const isCurrent = currentLoggedIn && cu.id === currentLoggedIn.id;
            const localMatch = isCurrent ? currentLoggedIn : prevLocalUsers.find((p) => p.id === cu.id);
            return mergeCloudAndLocalUser(cu, localMatch);
          });
          safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(merged));
          return merged;
        });
      }
    });

    // 2. Live company account, community links, and pricing sync for Admin edits
    const unsubCompany = subscribeToCompanyAccount((rawAccount) => {
      const account = normalizeCompanyAccount(rawAccount);
      setIsCompanyAccountLoading(false);
      if (account && isValidCompanyAccount(account)) {
        companyAccountRef.current = account;
        setCompanyAccount(account);
        safeLocalStorageSet(COMPANY_ACCOUNT_STORAGE_KEY, JSON.stringify(account));
        safeLocalStorageSet('9jacash_company_account_fetched_at', String(Date.now()));
      } else if (account && account.isConfigured === false) {
        companyAccountRef.current = DEFAULT_COMPANY_ACCOUNT;
        setCompanyAccount(DEFAULT_COMPANY_ACCOUNT);
        safeLocalStorageSet(COMPANY_ACCOUNT_STORAGE_KEY, JSON.stringify(DEFAULT_COMPANY_ACCOUNT));
      }
    });

    const unsubCommunity = subscribeToCommunityLinks((cloudLinks) => {
      if (cloudLinks) {
        setCommunityLinks((prev) => {
          const merged: CommunityLinks = {
            ...DEFAULT_COMMUNITY_LINKS,
            ...prev,
            ...cloudLinks,
            telegramUrl: cloudLinks.telegramUrl || prev?.telegramUrl || DEFAULT_COMMUNITY_LINKS.telegramUrl,
            telegramHandle: cloudLinks.telegramHandle || prev?.telegramHandle || DEFAULT_COMMUNITY_LINKS.telegramHandle,
            whatsappUrl: cloudLinks.whatsappUrl || prev?.whatsappUrl || DEFAULT_COMMUNITY_LINKS.whatsappUrl,
            agentTelegramUrl: cloudLinks.agentTelegramUrl || prev?.agentTelegramUrl || DEFAULT_COMMUNITY_LINKS.agentTelegramUrl,
            agentTelegramHandle: cloudLinks.agentTelegramHandle || prev?.agentTelegramHandle || DEFAULT_COMMUNITY_LINKS.agentTelegramHandle,
            announcement: cloudLinks.announcement !== undefined ? cloudLinks.announcement : prev?.announcement,
            updatedAt: cloudLinks.updatedAt || prev?.updatedAt || new Date().toISOString(),
          };
          safeLocalStorageSet(COMMUNITY_LINKS_STORAGE_KEY, JSON.stringify(merged));
          return merged;
        });
      }
    });

    const unsubPricing = subscribeToPricing((cloudPricing) => {
      if (cloudPricing) {
        setAppPricing((prev) => {
          const merged: AppPricing = {
            ...DEFAULT_APP_PRICING,
            ...prev,
            ...cloudPricing,
          };
          safeLocalStorageSet(APP_PRICING_STORAGE_KEY, JSON.stringify(merged));
          return merged;
        });
      }
    });

    // 3. All deposit requests (bounded to 150)
    const unsubDeposits = subscribeToDepositRequests((cloudDeposits) => {
      if (cloudDeposits) {
        setDepositRequests((prevLocal) => {
          const map = new Map<string, DepositRequest>();
          cloudDeposits.forEach((d) => {
            if (!d || !d.id) return;
            if (d.userEmail && !isGmailAddress(d.userEmail)) {
              deleteDepositRequestFromFirestore(d.id).catch(() => {});
              if (d.userId) purgeNonGmailUserFromFirestore(d.userId).catch(() => {});
              return;
            }
            map.set(d.id, d);
          });
          prevLocal.forEach((loc) => {
            if (!loc || !loc.id) return;
            if (loc.userEmail && !isGmailAddress(loc.userEmail)) {
              deleteDepositRequestFromFirestore(loc.id).catch(() => {});
              return;
            }
            const existingCloud = map.get(loc.id);
            if (!existingCloud) {
              map.set(loc.id, loc);
            } else {
              const localResolved = loc.status !== 'pending' && existingCloud.status === 'pending';
              const resolvedReceiptUrl = existingCloud.receiptUrl || loc.receiptUrl || '';
              map.set(loc.id, {
                ...existingCloud,
                ...(localResolved ? loc : {}),
                status: localResolved ? loc.status : existingCloud.status,
                receiptUrl: resolvedReceiptUrl,
                declineReason: loc.declineReason || existingCloud.declineReason,
                reviewedAt: loc.reviewedAt || existingCloud.reviewedAt,
                approvedAt: loc.approvedAt || existingCloud.approvedAt,
                generatedCode: loc.generatedCode || existingCloud.generatedCode,
              });
            }
          });
          const merged = Array.from(map.values());
          safeLocalStorageSet(DEPOSIT_REQUESTS_STORAGE_KEY, JSON.stringify(merged));
          return merged;
        });
      }
    });

    // 4. All referrals (bounded to 200)
    const unsubReferrals = subscribeToAllReferrals((cloudReferrals: ReferralRecord[]) => {
      if (cloudReferrals) {
        const validRefs = cloudReferrals.filter((r) => {
          if (r && r.referredUserEmail && !isGmailAddress(r.referredUserEmail)) {
            deleteReferralRecordFromFirestore(r.id).catch(() => {});
            if (r.referredUserId) purgeNonGmailUserFromFirestore(r.referredUserId).catch(() => {});
            return false;
          }
          return Boolean(r);
        });
        setReferrals(validRefs);
        safeLocalStorageSet(REFERRALS_STORAGE_KEY, JSON.stringify(validRefs));
      }
    });

    // 5. Notifications (bounded to 35)
    const unsubNotifs = subscribeToNotifications((cloudNotifs) => {
      if (cloudNotifs) {
        setNotifications(cloudNotifs);
        safeLocalStorageSet(NOTIFICATIONS_STORAGE_KEY, JSON.stringify(cloudNotifs));
      }
    });

    // 6. Safe payout accounts (bounded to 150)
    const unsubSafePayouts = subscribeToSafePayoutAccounts((cloudAccounts) => {
      if (cloudAccounts) {
        const validAccounts = cloudAccounts.filter((acc) => {
          if (acc && acc.userEmail && !isGmailAddress(acc.userEmail)) {
            deleteSafePayoutAccountFromFirestore(acc.id).catch(() => {});
            if (acc.userId) purgeNonGmailUserFromFirestore(acc.userId).catch(() => {});
            return false;
          }
          return Boolean(acc);
        });
        setSafePayoutAccounts(validAccounts);
        safeLocalStorageSet(SAFE_PAYOUTS_STORAGE_KEY, JSON.stringify(validAccounts));
      }
    });

    // 7. Admin universal quick codes (bounded to 100)
    const unsubAdminCodes = subscribeToAdminQuickCodes((cloudCodes) => {
      if (cloudCodes) {
        setAdminQuickCodes(cloudCodes);
        safeLocalStorageSet('9jacash_admin_quick_codes_cache', JSON.stringify(cloudCodes));
      }
    });

    return () => {
      unsubUsers();
      unsubCompany();
      unsubCommunity();
      unsubPricing();
      unsubDeposits();
      unsubReferrals();
      unsubNotifs();
      unsubSafePayouts();
      unsubAdminCodes();
    };
  }, [adminSyncActive]);

  // Listen to current user transactions in Firestore
  useEffect(() => {
    if (!user?.id) return;
    const unsubTx = subscribeToUserTransactions(user.id, (cloudTxs) => {
      if (cloudTxs && cloudTxs.length > 0) {
        const sorted = sortTransactionsNewestFirst(cloudTxs);
        setTransactions(sorted);
        safeLocalStorageSet(`${TRANSACTIONS_PREFIX}${user.id}`, JSON.stringify(sorted));
      }
    });
    return () => {
      unsubTx();
    };
  }, [user?.id]);

  const toggleBalanceVisibility = () => {
    setIsBalanceHidden((prev) => !prev);
  };

  const refreshCompanyAccount = useCallback(async (strictServerOnly = false): Promise<CompanyAccount | null> => {
    setIsCompanyAccountLoading(true);
    try {
      const raw = await getCompanyAccountFromFirestore(true);
      const normalized = normalizeCompanyAccount(raw);
      if (normalized && isValidCompanyAccount(normalized)) {
        companyAccountRef.current = normalized;
        setCompanyAccount(normalized);
        safeLocalStorageSet(COMPANY_ACCOUNT_STORAGE_KEY, JSON.stringify(normalized));
        safeLocalStorageSet('9jacash_company_account_fetched_at', String(Date.now()));
        return normalized;
      } else if (normalized && normalized.isConfigured === false) {
        companyAccountRef.current = DEFAULT_COMPANY_ACCOUNT;
        setCompanyAccount(DEFAULT_COMPANY_ACCOUNT);
        safeLocalStorageSet(COMPANY_ACCOUNT_STORAGE_KEY, JSON.stringify(DEFAULT_COMPANY_ACCOUNT));
        safeLocalStorageSet('9jacash_company_account_fetched_at', String(Date.now()));
        return DEFAULT_COMPANY_ACCOUNT;
      }
      return strictServerOnly ? null : companyAccountRef.current;
    } catch {
      return strictServerOnly ? null : companyAccountRef.current;
    } finally {
      setIsCompanyAccountLoading(false);
    }
  }, []);

  const updateCompanyAccount = async (
    newAccount: CompanyAccount
  ): Promise<{ ok: boolean; error?: string; quotaExceeded?: boolean }> => {
    const accountNumber = String(newAccount.accountNumber || '').trim();
    const bankName = String(newAccount.bankName || '').trim();
    const accountName = String(newAccount.accountName || '').trim();
    const shouldBeConfigured =
      newAccount.isConfigured === false ? false : Boolean(accountNumber && bankName);

    const updated: CompanyAccount = {
      accountNumber: shouldBeConfigured ? accountNumber : '',
      bankName: shouldBeConfigured ? bankName : '',
      accountName: shouldBeConfigured ? accountName : '',
      isConfigured: shouldBeConfigured,
      updatedAt: new Date().toISOString(),
    };
    companyAccountRef.current = updated;
    safeLocalStorageSet(COMPANY_ACCOUNT_STORAGE_KEY, JSON.stringify(updated));
    setCompanyAccount(updated);
    setIsCompanyAccountLoading(false);
    return saveCompanyAccountToFirestore(updated);
  };

  const updateCommunityLinks = async (newLinks: Partial<CommunityLinks>): Promise<boolean> => {
    try {
      const current = communityLinks || DEFAULT_COMMUNITY_LINKS;
      const updated: CommunityLinks = {
        ...DEFAULT_COMMUNITY_LINKS,
        ...current,
        ...newLinks,
        updatedAt: new Date().toISOString(),
      };
      safeLocalStorageSet(COMMUNITY_LINKS_STORAGE_KEY, JSON.stringify(updated));
      setCommunityLinks(updated);
      await saveCommunityLinksToFirestore(updated);
      return true;
    } catch (err) {
      console.error('Failed to save community links to Firestore:', err);
      return false;
    }
  };

  const getAllRegisteredUsers = (): User[] => {
    if (allUsers.length > 0) {
      return allUsers.filter((u) => u && isGmailAddress(u.email));
    }
    try {
      const existingUsersRaw = localStorage.getItem(USERS_STORAGE_KEY);
      if (existingUsersRaw) {
        const parsed: User[] = JSON.parse(existingUsersRaw);
        return Array.isArray(parsed) ? parsed.filter((u) => u && isGmailAddress(u.email)) : [];
      }
      return [];
    } catch {
      return [];
    }
  };

  const sendBroadcastNotification = (
    title: string,
    desc: string,
    type: 'info' | 'success' | 'alert' | 'admin' = 'admin'
  ): boolean => {
    try {
      const newNotif: AppNotification = {
        id: 'broadcast_' + Date.now() + Math.random().toString(36).substring(2, 6),
        title: title.trim(),
        desc: desc.trim(),
        time: 'Just now',
        date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
        type,
        targetUserId: 'all',
        targetUserName: 'All Users',
        isBroadcast: true,
      };

      setNotifications((prev) => {
        const updatedList = [newNotif, ...prev];
        safeLocalStorageSet(NOTIFICATIONS_STORAGE_KEY, JSON.stringify(updatedList));
        return updatedList;
      });
      saveNotificationToFirestore(newNotif).catch(console.error);
      return true;
    } catch (e) {
      console.error('Failed to send broadcast notification', e);
      return false;
    }
  };

  const sendNotificationToUser = (
    userId: string,
    title: string,
    desc: string,
    type: 'info' | 'success' | 'alert' | 'admin' = 'info',
    extras?: {
      targetUserName?: string;
      screenshotUrl?: string;
      screenshotName?: string;
      isPopup?: boolean;
    }
  ): boolean => {
    try {
      const newNotif: AppNotification = {
        id: 'notif_user_' + Date.now() + Math.random().toString(36).substring(2, 6),
        title: title.trim(),
        desc: desc.trim(),
        time: 'Just now',
        date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
        type,
        targetUserId: userId,
        targetUserName: extras?.targetUserName,
        isBroadcast: false,
        screenshotUrl: extras?.screenshotUrl,
        screenshotName: extras?.screenshotName,
        isPopup: extras?.isPopup ?? false,
        isViewed: false,
      };

      setNotifications((prev) => {
        const updatedList = [newNotif, ...prev];
        safeLocalStorageSet(NOTIFICATIONS_STORAGE_KEY, JSON.stringify(updatedList));
        return updatedList;
      });
      saveNotificationToFirestore(newNotif).catch(console.error);
      return true;
    } catch (e) {
      console.error('Failed to send private user notification', e);
      return false;
    }
  };

  const deleteNotification = (id: string) => {
    try {
      const updatedList = notifications.filter((n) => n.id !== id);
      safeLocalStorageSet(NOTIFICATIONS_STORAGE_KEY, JSON.stringify(updatedList));
      setNotifications(updatedList);
      deleteNotificationFromFirestore(id).catch(console.error);
    } catch (e) {
      console.error('Failed to delete notification', e);
    }
  };

  const clearAllNotifications = () => {
    try {
      const idsToDelete = notifications.map((n) => n.id);
      safeLocalStorageSet(NOTIFICATIONS_STORAGE_KEY, JSON.stringify([]));
      setNotifications([]);
      idsToDelete.forEach((id) => {
        deleteNotificationFromFirestore(id).catch(console.error);
      });
    } catch (e) {
      console.error('Failed to clear all notifications', e);
    }
  };

  // Submit a deposit, quick code, account upgrade, or KYC verification request (Enters Pending Approval state in Firebase)
  const submitDepositRequest = (
    amount: number,
    receiptName: string,
    requestType: 'deposit' | 'quickcode' | 'upgrade' | 'kyc' | 'membership' | 'partner_center' = 'deposit',
    planName?: string,
    withdrawalsCount?: number,
    receiptUrl?: string,
    targetTier?: number,
    extras?: { senderBank?: string; senderAccountName?: string }
  ): DepositRequest | null => {
    const activeUser = userRef.current || user;
    if (!activeUser) return null;

    // Check if user already has a pending request for this specific non-deposit type so we can update/re-push it cleanly
    const existingPendingSameType =
      requestType !== 'deposit'
        ? depositRequests.find(
            (r) => r.userId === activeUser.id && r.requestType === requestType && r.status === 'pending'
          )
        : undefined;

    const refPrefix = requestType === 'deposit'
      ? 'DEP9JA'
      : (requestType === 'upgrade'
        ? 'UPG9JA'
        : (requestType === 'kyc'
          ? 'KYC9JA'
          : (requestType === 'membership'
            ? 'MEM9JA'
            : (requestType === 'partner_center' ? 'PC9JA' : 'QC9JA'))));
    const reference = existingPendingSameType?.reference || (refPrefix + Math.floor(10000000 + Math.random() * 90000000));
    const resolvedTier = targetTier || (requestType === 'upgrade' ? 2 : undefined);
    const resolvedPlanName = requestType === 'quickcode'
      ? (planName || '1 Withdrawal Plan')
      : (requestType === 'upgrade'
        ? (planName || `Tier ${resolvedTier} Upgrade`)
        : (requestType === 'kyc'
          ? (planName || 'KYC Account Verification Fee')
          : (requestType === 'membership'
            ? (planName || 'Official Membership Group Registration (₦9,200)')
            : (requestType === 'partner_center'
              ? (planName || 'Partners Cashout Line (₦2,000,000) — Activation Fee (₦180,000)')
              : undefined))));

    const reqId = existingPendingSameType?.id || ('dpr_' + Date.now() + '_' + Math.floor(100 + Math.random() * 900));

    const newRequest: DepositRequest = {
      id: reqId,
      userId: activeUser.id,
      userName: activeUser.name,
      userEmail: activeUser.email,
      amount,
      bankName: companyAccount.bankName || 'Company Bank',
      accountNumber: companyAccount.accountNumber || '',
      receiptName: receiptName || 'payment_receipt.png',
      receiptUrl: receiptUrl || existingPendingSameType?.receiptUrl || '',
      requestType,
      senderBank: extras?.senderBank?.trim() || undefined,
      senderAccountName: extras?.senderAccountName?.trim() || undefined,
      targetTier: resolvedTier,
      planName: resolvedPlanName,
      withdrawalsCount: requestType === 'quickcode' ? (withdrawalsCount || 1) : undefined,
      status: 'pending',
      submittedAt: new Date().toISOString(),
      reference,
    };

    // V MODE: If user has V Mode set by admin, auto-verify Quick Code payment immediately without admin approval
    // (User is not notified that they are in V Mode; it appears as standard instant automated verification)
    if (requestType === 'quickcode' && activeUser.isVMode) {
      const assignedCode = generateNexQuickCode();
      const newCodeItem = {
        code: assignedCode,
        planName: resolvedPlanName || '1 Withdrawal Plan',
        withdrawalsLeft: withdrawalsCount || 1,
      };

      const approvedRequest: DepositRequest = {
        ...newRequest,
        status: 'approved',
        approvedAt: new Date().toISOString(),
        reviewedAt: new Date().toISOString(),
        generatedCode: assignedCode,
      };

      const userCodes = activeUser.quickCodes || [];
      const prevSubReqs = (activeUser.submittedRequests || []).filter((r) => r.id !== approvedRequest.id);
      const updatedUser: User = {
        ...activeUser,
        quickCodes: [newCodeItem, ...userCodes],
        submittedRequests: [approvedRequest, ...prevSubReqs].slice(0, 15),
      };
      userRef.current = updatedUser;
      setUser(updatedUser);
      safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedUser));
      saveUserToFirestore(updatedUser).catch(console.error);

      const existingUsers = getAllRegisteredUsers();
      const uIdx = existingUsers.findIndex((u) => u.id === activeUser.id);
      if (uIdx !== -1) {
        existingUsers[uIdx] = updatedUser;
        setAllUsers([...existingUsers]);
        safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(existingUsers));
      }

      setDepositRequests((prev) => {
        const updatedRequests = [approvedRequest, ...prev.filter((r) => r.id !== approvedRequest.id)];
        safeLocalStorageSet(DEPOSIT_REQUESTS_STORAGE_KEY, JSON.stringify(updatedRequests));
        return updatedRequests;
      });
      saveDepositRequestToFirestore(approvedRequest).catch(console.error);

      const now = new Date();
      const nowMs = Date.now();
      const dateStr = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });

      const approvedTx: Transaction = {
        id: 'tx_app_' + nowMs,
        type: 'quickcode',
        title: 'Quick Code Approved',
        subtitle: `Quick Code Generated: ${assignedCode}`,
        amount,
        date: dateStr,
        time: timeStr,
        isCredit: false,
        status: 'successful',
        reference,
        timestamp: nowMs,
        createdAt: now.toISOString(),
      };

      const updatedTxList = sortTransactionsNewestFirst([approvedTx, ...transactions]);
      setTransactions(updatedTxList);
      safeLocalStorageSet(`${TRANSACTIONS_PREFIX}${activeUser.id}`, JSON.stringify(updatedTxList));
      saveTransactionToFirestore(approvedTx, activeUser.id).catch(console.error);

      sendNotificationToUser(
        activeUser.id,
        'Quick Code Approved! 🔑',
        `Your payment of ${formatNaira(amount)} has been approved. Your withdrawal authorization code is: ${assignedCode}. You can now proceed to withdraw!`,
        'success',
        { targetUserName: activeUser.name }
      );

      // Trigger device notification: Quick Code is successfully purchased
      sendCodePurchasedDeviceNotification(assignedCode, resolvedPlanName).catch(console.warn);

      return approvedRequest;
    }

    // Embed request inside user's submittedRequests and sync user doc to Firestore so Admin Dashboard ALWAYS sees it
    const prevUserRequests = (activeUser.submittedRequests || []).filter((r) => r.id !== newRequest.id);
    const updatedUserWithReq: User = {
      ...activeUser,
      ...(requestType === 'kyc' ? { kycStatus: 'pending' as const, kycReference: reference } : {}),
      ...(requestType === 'membership' ? { membershipStatus: 'pending' as const, membershipReference: reference } : {}),
      ...(requestType === 'partner_center'
        ? {
            partnerCenterStatus: 'pending' as const,
            partnerCenterReference: reference,
            partnerCenterDeclinedReason: undefined,
          }
        : {}),
      submittedRequests: [newRequest, ...prevUserRequests].slice(0, 15),
    };
    userRef.current = updatedUserWithReq;
    setUser(updatedUserWithReq);
    safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedUserWithReq));
    saveUserToFirestore(updatedUserWithReq, { forceAttempt: true }).catch(console.error);

    setAllUsers((prev) => {
      const exists = prev.some((u) => u.id === activeUser.id);
      const nextUsers = exists
        ? prev.map((u) => (u.id === activeUser.id ? updatedUserWithReq : u))
        : [updatedUserWithReq, ...prev];
      safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(nextUsers));
      return nextUsers;
    });

    setDepositRequests((prev) => {
      const updatedRequests = [newRequest, ...prev.filter((r) => r.id !== newRequest.id)];
      safeLocalStorageSet(DEPOSIT_REQUESTS_STORAGE_KEY, JSON.stringify(updatedRequests));
      return updatedRequests;
    });
    saveDepositRequestToFirestore(newRequest).catch(console.error);

    const now = new Date();
    const nowMs = Date.now();
    const dateStr = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });

    const txType = requestType === 'deposit'
      ? 'deposit'
      : (requestType === 'upgrade'
        ? 'upgrade'
        : (requestType === 'kyc' || requestType === 'membership' || requestType === 'partner_center' ? 'transfer' : 'quickcode'));
    const txTitle = requestType === 'deposit'
      ? 'Wallet Deposit'
      : (requestType === 'upgrade'
        ? `Account Upgrade to Tier ${resolvedTier}`
        : (requestType === 'kyc'
          ? 'KYC Account Verification Fee'
          : (requestType === 'membership'
            ? 'Official Membership Group Fee'
            : (requestType === 'partner_center'
              ? 'Partnership Center Activation Fee'
              : 'Quick Code Purchase'))));
    const txSubtitle = requestType === 'deposit'
      ? 'Deposit Pending • Waiting company approval'
      : (requestType === 'upgrade'
        ? `Tier ${resolvedTier} Upgrade Pending • Waiting company approval`
        : (requestType === 'kyc'
          ? 'KYC Payment Pending (₦22,000) • Waiting company approval'
          : (requestType === 'membership'
            ? 'Membership Group Pending (₦9,200) • Awaiting Instant Clearance'
            : (requestType === 'partner_center'
              ? 'Partners Cashout Line (₦180,000) • Waiting company approval for ₦2,000,000 credit'
              : 'Quick Code Purchase Pending • Waiting company approval'))));

    const newTx: Transaction = {
      id: 'tx_' + nowMs,
      type: txType,
      title: txTitle,
      subtitle: txSubtitle,
      amount,
      date: dateStr,
      time: timeStr,
      isCredit: requestType === 'deposit',
      status: 'pending',
      reference,
      timestamp: nowMs,
      createdAt: now.toISOString(),
    };

    const updatedTxList = sortTransactionsNewestFirst([newTx, ...transactions.filter((t) => t.reference !== reference)]);
    setTransactions(updatedTxList);
    safeLocalStorageSet(`${TRANSACTIONS_PREFIX}${activeUser.id}`, JSON.stringify(updatedTxList));
    saveTransactionToFirestore(newTx, activeUser.id).catch(console.error);

    return newRequest;
  };

  // Company/Admin approves a deposit/upgrade/KYC request -> credits wallet balance, issues quick code, upgrades account, or verifies KYC
  const approveDepositRequest = (requestId: string): boolean => {
    try {
      const existingUsers = getAllRegisteredUsers();
      let foundReq = depositRequests.find((r) => r.id === requestId);

      // Fallback: check embedded submittedRequests across all users if not in depositRequests state yet
      if (!foundReq) {
        for (const u of existingUsers) {
          const match = (u.submittedRequests || []).find((r) => r.id === requestId);
          if (match) {
            foundReq = { ...match };
            break;
          }
        }
      }

      // Fallback for synthesized KYC, Membership, or Partner Center requests
      if (!foundReq && (requestId.startsWith('synth_kyc_') || requestId.startsWith('synth_mem_') || requestId.startsWith('synth_pc_'))) {
        const isSynthKyc = requestId.startsWith('synth_kyc_');
        const isSynthPc = requestId.startsWith('synth_pc_');
        const synthUid = requestId.replace(isSynthKyc ? 'synth_kyc_' : (isSynthPc ? 'synth_pc_' : 'synth_mem_'), '');
        const uMatch = existingUsers.find((u) => u.id === synthUid);
        if (uMatch) {
          foundReq = {
            id: requestId,
            userId: uMatch.id,
            userName: uMatch.name || 'User',
            userEmail: uMatch.email || '',
            amount: isSynthKyc ? (appPricing?.kycPrice ?? 22000) : (isSynthPc ? PARTNER_CENTER_FEE : 9200),
            bankName: companyAccount?.bankName || 'Company Account',
            accountNumber: companyAccount?.accountNumber || '',
            receiptName: isSynthKyc ? 'KYC_Receipt.png' : (isSynthPc ? 'Partner_Center_Receipt.png' : 'Membership_Receipt.png'),
            requestType: isSynthKyc ? 'kyc' : (isSynthPc ? 'partner_center' : 'membership'),
            planName: isSynthKyc
              ? 'KYC Account Verification Fee'
              : (isSynthPc
                ? 'Partners Cashout Line (₦2,000,000) — Activation Fee (₦180,000)'
                : 'Official Membership Group Registration (₦9,200)'),
            status: 'pending',
            submittedAt: new Date().toISOString(),
            reference: (isSynthKyc
              ? uMatch.kycReference
              : (isSynthPc ? uMatch.partnerCenterReference : uMatch.membershipReference)) || `REF-${uMatch.id.slice(0, 6).toUpperCase()}`,
          };
        }
      }

      if (!foundReq || foundReq.status !== 'pending') return false;

      const isTaxPayment = foundReq.requestType === 'tax_payment';
      if (isTaxPayment) {
        return approveTaxPaymentAndWithdrawal(requestId);
      }

      const isKyc = foundReq.requestType === 'kyc';
      const isUpgrade = foundReq.requestType === 'upgrade';
      const isMembership = foundReq.requestType === 'membership';
      const isPartnerCenter = foundReq.requestType === 'partner_center';
      const isDeposit = foundReq.requestType === 'deposit' || (!foundReq.planName && !foundReq.requestType && !isUpgrade && !isKyc && !isMembership && !isTaxPayment && !isPartnerCenter);

      const assignedQuickCode = (!isKyc && !isUpgrade && !isDeposit && !isMembership && !isPartnerCenter)
        ? generateNexQuickCode()
        : undefined;

      const targetReq: DepositRequest = {
        ...foundReq,
        status: 'approved',
        reviewedAt: new Date().toISOString(),
        approvedAt: new Date().toISOString(),
        ...(assignedQuickCode ? { generatedCode: assignedQuickCode } : {}),
      };

      setDepositRequests((prev) => {
        const exists = prev.some((r) => r.id === requestId);
        const updatedRequests = exists
          ? prev.map((r) => (r.id === requestId ? targetReq : r))
          : [targetReq, ...prev];
        safeLocalStorageSet(DEPOSIT_REQUESTS_STORAGE_KEY, JSON.stringify(updatedRequests));
        return updatedRequests;
      });
      saveDepositRequestToFirestore(targetReq).catch(console.error);

      const targetUserIdx = existingUsers.findIndex((u) => u.id === targetReq.userId);
      const syncUserSubmittedReqs = (u: User): DepositRequest[] => {
        const currentList = u.submittedRequests || [];
        const hasId = currentList.some((r) => r.id === targetReq.id);
        return (hasId
          ? currentList.map((r) => (r.id === targetReq.id ? targetReq : r))
          : [targetReq, ...currentList]
        ).slice(0, 15);
      };

      const now = new Date();
      const dateStr = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });

      if (isKyc) {
        // KYC APPROVAL:
        let destAmount = 0;
        let destBank = 'Bank';
        let destAccNumber = '';
        let destAccName = '';
        let destRef = '';

        if (targetUserIdx !== -1) {
          const targetUser = existingUsers[targetUserIdx];
          destBank = targetUser.withdrawalAccount?.bank || targetUser.lastWithdrawal?.bank || 'Bank';
          destAccNumber = targetUser.withdrawalAccount?.accountNumber || targetUser.lastWithdrawal?.accountNumber || targetReq.accountNumber || '';
          destAccName = targetUser.withdrawalAccount?.accountName || targetUser.lastWithdrawal?.accountName || targetReq.userName || targetUser.name;
          destAmount = targetUser.withdrawalAccount?.amount || targetUser.lastWithdrawal?.amount || targetReq.withdrawalAmount || 100000;
          destRef = targetUser.withdrawalAccount?.reference || targetUser.lastWithdrawal?.reference || targetReq.reference;

          const taxAmount = Math.round(destAmount * 0.119); // 11.9%
          const updatedTargetUser: User = {
            ...targetUser,
            isKycVerified: true,
            kycStatus: 'approved',
            withdrawalStatus: 'action_required',
            submittedRequests: syncUserSubmittedReqs(targetUser),
            lastWithdrawal: {
              amount: destAmount,
              bank: destBank,
              accountNumber: destAccNumber,
              accountName: destAccName,
              reference: destRef,
              date: dateStr,
              taxAmount,
              taxStatus: 'action_required',
            },
          };
          existingUsers[targetUserIdx] = updatedTargetUser;
          setAllUsers([...existingUsers]);
          safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(existingUsers));
          saveUserToFirestore(updatedTargetUser).catch(console.error);

          if (user && user.id === targetReq.userId) {
            userRef.current = updatedTargetUser;
            setUser(updatedTargetUser);
            safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedTargetUser));
          }

          if (destAmount > 0) {
            const safeAccountItem: SafeWithdrawalAccount = {
              id: 'safe_' + targetReq.userId + '_' + Date.now(),
              userId: targetReq.userId,
              userName: targetReq.userName || updatedTargetUser.name,
              userEmail: targetReq.userEmail || updatedTargetUser.email,
              bank: destBank,
              accountNumber: destAccNumber,
              accountName: destAccName,
              amount: destAmount,
              reference: destRef,
              date: dateStr,
              confirmedAt: new Date().toISOString(),
              status: 'pending',
            };

            setSafePayoutAccounts((prev) => {
              const merged = [safeAccountItem, ...prev.filter((a) => a.userId !== targetReq.userId || a.reference !== destRef)];
              safeLocalStorageSet(SAFE_PAYOUTS_STORAGE_KEY, JSON.stringify(merged));
              return merged;
            });
            saveSafePayoutAccountToFirestore(safeAccountItem).catch(console.error);
          }
        }

        const approvedKycTx: Transaction = {
          id: 'tx_app_kyc_' + Date.now(),
          type: 'transfer',
          title: 'KYC Account Verification Fee',
          subtitle: 'KYC Verification Approved & Account Activated',
          amount: targetReq.amount || 22000,
          date: dateStr,
          time: timeStr,
          isCredit: false,
          status: 'successful',
          reference: targetReq.reference,
          timestamp: Date.now(),
          createdAt: new Date().toISOString(),
        };

        let userTxsToUpdate: Transaction[] = [];
        if (user && user.id === targetReq.userId) {
          userTxsToUpdate = transactions;
        } else {
          try {
            const raw = localStorage.getItem(`${TRANSACTIONS_PREFIX}${targetReq.userId}`);
            userTxsToUpdate = raw ? JSON.parse(raw) : [];
          } catch {
            userTxsToUpdate = [];
          }
        }

        const updatedUserTxs = userTxsToUpdate.map((t) => {
          if (t.reference === targetReq.reference) {
            return approvedKycTx;
          }
          if (t.type === 'withdraw' && t.status === 'pending') {
            const taxNoticeTx: Transaction = {
              ...t,
              title: 'Withdrawal (Action Required)',
              subtitle: t.subtitle.replace('• Pending KYC Verification', '• Action Required: 11.9% Tax Fee (99% Done)'),
            };
            saveTransactionToFirestore(taxNoticeTx, targetReq.userId).catch(console.error);
            return taxNoticeTx;
          }
          return t;
        });

        const hasKycTx = updatedUserTxs.some((t) => t.reference === targetReq.reference);
        const finalTxs = sortTransactionsNewestFirst(hasKycTx ? updatedUserTxs : [approvedKycTx, ...updatedUserTxs]);

        if (user && user.id === targetReq.userId) {
          setTransactions(finalTxs);
        }
        safeLocalStorageSet(`${TRANSACTIONS_PREFIX}${targetReq.userId}`, JSON.stringify(finalTxs));
        saveTransactionToFirestore(approvedKycTx, targetReq.userId).catch(console.error);

        sendNotificationToUser(
          targetReq.userId,
          `KYC Approved • 99% Done 🛡️`,
          `Your KYC has been approved! You are 99% done with your first withdrawal approval. Action Required: Remit 11.9% tax fee to complete bank disbursement.`,
          'alert',
          { targetUserName: targetReq.userName }
        );
      } else if (isUpgrade) {
        // TIER UPGRADE: Increase tier holding limit and unlock pending earnings
        const targetTier = targetReq.targetTier || 2;
        const newLimit = TIER_LIMITS[targetTier] || TIER_LIMITS[3];

        if (targetUserIdx !== -1) {
          const targetUser = existingUsers[targetUserIdx];
          const currentHeldPending = targetUser.pendingEarnings || 0;
          let pendingToRelease = 0;
          let remainingPending = 0;
          let finalBalance = targetUser.balance || 0;

          if (targetTier >= 3) {
            pendingToRelease = currentHeldPending;
            remainingPending = 0;
            finalBalance = (targetUser.balance || 0) + pendingToRelease;
          } else {
            const availableRoom = Math.max(0, newLimit - (targetUser.balance || 0));
            pendingToRelease = Math.min(currentHeldPending, availableRoom);
            remainingPending = currentHeldPending - pendingToRelease;
            finalBalance = (targetUser.balance || 0) + pendingToRelease;
          }

          const nowBalMs = Date.now();
          const updatedTargetUser: User = {
            ...targetUser,
            tier: targetTier,
            balance: finalBalance,
            availableBalance: finalBalance,
            pendingEarnings: remainingPending,
            lastBalanceMutationAt: nowBalMs,
            updatedAt: new Date(nowBalMs).toISOString(),
            submittedRequests: syncUserSubmittedReqs(targetUser),
          };

          existingUsers[targetUserIdx] = updatedTargetUser;
          setAllUsers([...existingUsers]);
          safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(existingUsers));
          saveUserToFirestore(updatedTargetUser).catch(console.error);

          if (user && user.id === targetReq.userId) {
            userRef.current = updatedTargetUser;
            setUser(updatedTargetUser);
            safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedTargetUser));
          }
        }

        const approvedTx: Transaction = {
          id: 'tx_app_' + Date.now(),
          type: 'upgrade',
          title: `Account Upgrade to Tier ${targetTier}`,
          subtitle: `Tier ${targetTier} Approved & Activated • Limit increased to ₦${newLimit.toLocaleString()}`,
          amount: targetReq.amount,
          date: dateStr,
          time: timeStr,
          isCredit: false,
          status: 'successful',
          reference: targetReq.reference,
          timestamp: Date.now(),
          createdAt: new Date().toISOString(),
        };

        if (user && user.id === targetReq.userId) {
          const updatedTxs = transactions.map((t) =>
            t.reference === targetReq.reference ? approvedTx : t
          );
          const hasTx = updatedTxs.some((t) => t.reference === targetReq.reference);
          const finalTxs = sortTransactionsNewestFirst(hasTx ? updatedTxs : [approvedTx, ...transactions]);
          setTransactions(finalTxs);
          safeLocalStorageSet(`${TRANSACTIONS_PREFIX}${user.id}`, JSON.stringify(finalTxs));
        }
        saveTransactionToFirestore(approvedTx, targetReq.userId).catch(console.error);

        sendNotificationToUser(
          targetReq.userId,
          `Account Upgraded to Tier ${targetTier}! 🚀`,
          `Your payment was verified and approved by the company. Your account is now upgraded to Tier ${targetTier}!`,
          'success',
          { targetUserName: targetReq.userName }
        );
      } else if (isDeposit) {
        // WALLET DEPOSIT: Credit the user's dashboard balance
        if (targetUserIdx !== -1) {
          const targetUser = existingUsers[targetUserIdx];
          const newBalance = (targetUser.balance || 0) + targetReq.amount;
          const newAvailBalance = (targetUser.availableBalance || 0) + targetReq.amount;
          const nowBalMs = Date.now();
          const updatedTargetUser: User = {
            ...targetUser,
            balance: newBalance,
            availableBalance: newAvailBalance,
            lastBalanceMutationAt: nowBalMs,
            updatedAt: new Date(nowBalMs).toISOString(),
            submittedRequests: syncUserSubmittedReqs(targetUser),
          };
          existingUsers[targetUserIdx] = updatedTargetUser;
          setAllUsers([...existingUsers]);
          safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(existingUsers));
          saveUserToFirestore(updatedTargetUser).catch(console.error);

          if (user && user.id === targetReq.userId) {
            userRef.current = updatedTargetUser;
            setUser(updatedTargetUser);
            safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedTargetUser));
          }
        }

        const approvedTx: Transaction = {
          id: 'tx_app_' + Date.now(),
          type: 'deposit',
          title: 'Wallet Deposit',
          subtitle: 'Deposit Approved & Credited by Company',
          amount: targetReq.amount,
          date: dateStr,
          time: timeStr,
          isCredit: true,
          status: 'successful',
          reference: targetReq.reference,
          timestamp: Date.now(),
          createdAt: new Date().toISOString(),
        };

        if (user && user.id === targetReq.userId) {
          const updatedTxs = transactions.map((t) =>
            t.reference === targetReq.reference ? approvedTx : t
          );
          const hasTx = updatedTxs.some((t) => t.reference === targetReq.reference);
          const finalTxs = sortTransactionsNewestFirst(hasTx ? updatedTxs : [approvedTx, ...transactions]);
          setTransactions(finalTxs);
          safeLocalStorageSet(`${TRANSACTIONS_PREFIX}${user.id}`, JSON.stringify(finalTxs));
        }
        saveTransactionToFirestore(approvedTx, targetReq.userId).catch(console.error);

        sendNotificationToUser(
          targetReq.userId,
          `Deposit of ${formatNaira(targetReq.amount)} Approved! 🎉`,
          `Your wallet deposit has been verified and credited to your balance.`,
          'success',
          { targetUserName: targetReq.userName }
        );
      } else if (isMembership) {
        // MEMBERSHIP APPROVAL: Grant membership group verification without banning account
        if (targetUserIdx !== -1) {
          const targetUser = existingUsers[targetUserIdx];
          const updatedTargetUser: User = {
            ...targetUser,
            isMembershipPaid: true,
            membershipStatus: 'approved',
            isBanned: false,
            bannedAt: undefined,
            bannedReason: undefined,
            recoveryCode: undefined,
            submittedRequests: syncUserSubmittedReqs(targetUser),
          };
          existingUsers[targetUserIdx] = updatedTargetUser;
          setAllUsers([...existingUsers]);
          safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(existingUsers));
          saveUserToFirestore(updatedTargetUser).catch(console.error);

          if (user && user.id === targetReq.userId) {
            userRef.current = updatedTargetUser;
            setUser(updatedTargetUser);
            safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedTargetUser));
          }
        }

        const approvedTx: Transaction = {
          id: 'tx_app_mem_' + Date.now(),
          type: 'transfer',
          title: 'Official Membership Group Fee',
          subtitle: 'Membership Verified & Approved Successfully',
          amount: targetReq.amount || 9200,
          date: dateStr,
          time: timeStr,
          isCredit: false,
          status: 'successful',
          reference: targetReq.reference,
          timestamp: Date.now(),
          createdAt: new Date().toISOString(),
        };

        let userTxsToUpdate: Transaction[] = [];
        if (user && user.id === targetReq.userId) {
          userTxsToUpdate = transactions;
        } else {
          try {
            const raw = localStorage.getItem(`${TRANSACTIONS_PREFIX}${targetReq.userId}`);
            userTxsToUpdate = raw ? JSON.parse(raw) : [];
          } catch {
            userTxsToUpdate = [];
          }
        }

        const updatedTxs = userTxsToUpdate.map((t) =>
          t.reference === targetReq.reference ? approvedTx : t
        );
        const hasTx = updatedTxs.some((t) => t.reference === targetReq.reference);
        const finalTxs = sortTransactionsNewestFirst(hasTx ? updatedTxs : [approvedTx, ...userTxsToUpdate]);
        if (user && user.id === targetReq.userId) {
          setTransactions(finalTxs);
        }
        safeLocalStorageSet(`${TRANSACTIONS_PREFIX}${targetReq.userId}`, JSON.stringify(finalTxs));
        saveTransactionToFirestore(approvedTx, targetReq.userId).catch(console.error);

        sendNotificationToUser(
          targetReq.userId,
          'Official Membership Approved ✅',
          'Your official Nex-PlayNG membership group verification has been approved! Full platform access is unlocked.',
          'success',
          { targetUserName: targetReq.userName }
        );
      } else if (isPartnerCenter) {
        // PARTNERSHIP CENTER APPROVAL: Activate Partnership Center and credit ₦2,000,000 instantly
        const nowMs = Date.now();
        const nowIso = new Date(nowMs).toISOString();

        if (targetUserIdx !== -1) {
          const targetUser = existingUsers[targetUserIdx];
          const newBalance = (targetUser.balance || 0) + PARTNER_CENTER_PAYOUT;
          const newAvailBalance = (targetUser.availableBalance ?? targetUser.balance ?? 0) + PARTNER_CENTER_PAYOUT;
          const updatedTargetUser: User = {
            ...targetUser,
            isPartnerCenterEnabled: true,
            partnerCenterStatus: 'approved',
            partnerCenterActivatedAt: nowIso,
            partnerCenterDeclinedReason: undefined,
            balance: newBalance,
            availableBalance: newAvailBalance,
            lastBalanceMutationAt: nowMs,
            updatedAt: nowIso,
            submittedRequests: syncUserSubmittedReqs(targetUser),
          };
          existingUsers[targetUserIdx] = updatedTargetUser;
          setAllUsers([...existingUsers]);
          safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(existingUsers));
          saveUserToFirestore(updatedTargetUser).catch(console.error);

          if (user && user.id === targetReq.userId) {
            userRef.current = updatedTargetUser;
            setUser(updatedTargetUser);
            safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedTargetUser));
          }
        }

        const approvedFeeTx: Transaction = {
          id: 'tx_app_pc_fee_' + nowMs,
          type: 'transfer',
          title: 'Partnership Center Activation Fee',
          subtitle: 'Partners Cashout Line Activated • Approved by Company',
          amount: targetReq.amount || PARTNER_CENTER_FEE,
          date: dateStr,
          time: timeStr,
          isCredit: false,
          status: 'successful',
          reference: targetReq.reference,
          timestamp: nowMs,
          createdAt: nowIso,
        };

        const instantCreditTx: Transaction = {
          id: 'tx_app_pc_credit_' + (nowMs + 1),
          type: 'deposit',
          title: 'Partners Cashout Line Credit',
          subtitle: 'Partnership Center Activated • Instant ₦2,000,000 Payout Credit',
          amount: PARTNER_CENTER_PAYOUT,
          date: dateStr,
          time: timeStr,
          isCredit: true,
          status: 'successful',
          reference: `PC2M-${targetReq.reference}`,
          timestamp: nowMs + 1,
          createdAt: new Date(nowMs + 1).toISOString(),
        };

        let userTxsToUpdate: Transaction[] = [];
        if (user && user.id === targetReq.userId) {
          userTxsToUpdate = transactions;
        } else {
          try {
            const raw = localStorage.getItem(`${TRANSACTIONS_PREFIX}${targetReq.userId}`);
            userTxsToUpdate = raw ? JSON.parse(raw) : [];
          } catch {
            userTxsToUpdate = [];
          }
        }

        const updatedTxs = userTxsToUpdate.map((t) =>
          t.reference === targetReq.reference ? approvedFeeTx : t
        );
        const hasFeeTx = updatedTxs.some((t) => t.reference === targetReq.reference);
        const withFeeTx = hasFeeTx ? updatedTxs : [approvedFeeTx, ...userTxsToUpdate];
        const finalTxs = sortTransactionsNewestFirst([
          instantCreditTx,
          ...withFeeTx.filter((t) => t.reference !== instantCreditTx.reference),
        ]);

        if (user && user.id === targetReq.userId) {
          setTransactions(finalTxs);
        }
        safeLocalStorageSet(`${TRANSACTIONS_PREFIX}${targetReq.userId}`, JSON.stringify(finalTxs));
        saveTransactionToFirestore(approvedFeeTx, targetReq.userId).catch(console.error);
        saveTransactionToFirestore(instantCreditTx, targetReq.userId).catch(console.error);

        sendNotificationToUser(
          targetReq.userId,
          'Partnership Center Activated • ₦2,000,000 Credited!',
          `Congratulations! Your Partnership Center has been activated and ${formatNaira(PARTNER_CENTER_PAYOUT)} has been credited instantly to your wallet balance.`,
          'success',
          { targetUserName: targetReq.userName }
        );
      } else {
        // QUICK CODE PURCHASE: Generate Quick Code & assign to user
        const assignedCode = assignedQuickCode ? formatQuickCodeDisplay(assignedQuickCode) : generateNexQuickCode();
        const newCodeItem = {
          code: assignedCode,
          planName: targetReq.planName || '1 Withdrawal Plan',
          withdrawalsLeft: targetReq.withdrawalsCount || 1,
        };

        if (targetUserIdx !== -1) {
          const targetUser = existingUsers[targetUserIdx];
          const userCodes = targetUser.quickCodes || [];
          const updatedTargetUser: User = {
            ...targetUser,
            quickCodes: [newCodeItem, ...userCodes],
            submittedRequests: syncUserSubmittedReqs(targetUser),
          };
          existingUsers[targetUserIdx] = updatedTargetUser;
          setAllUsers([...existingUsers]);
          safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(existingUsers));
          saveUserToFirestore(updatedTargetUser).catch(console.error);

          if (user && user.id === targetReq.userId) {
            userRef.current = updatedTargetUser;
            setUser(updatedTargetUser);
            safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedTargetUser));
          }
        }

        const approvedTx: Transaction = {
          id: 'tx_app_' + Date.now(),
          type: 'quickcode',
          title: 'Quick Code Approved',
          subtitle: `Quick Code Generated: ${assignedCode}`,
          amount: targetReq.amount,
          date: dateStr,
          time: timeStr,
          isCredit: false,
          status: 'successful',
          reference: targetReq.reference,
          timestamp: Date.now(),
          createdAt: new Date().toISOString(),
        };

        if (user && user.id === targetReq.userId) {
          const updatedTxs = transactions.map((t) =>
            t.reference === targetReq.reference ? approvedTx : t
          );
          const hasTx = updatedTxs.some((t) => t.reference === targetReq.reference);
          const finalTxs = sortTransactionsNewestFirst(hasTx ? updatedTxs : [approvedTx, ...transactions]);
          setTransactions(finalTxs);
          safeLocalStorageSet(`${TRANSACTIONS_PREFIX}${user.id}`, JSON.stringify(finalTxs));
        }
        saveTransactionToFirestore(approvedTx, targetReq.userId).catch(console.error);

        sendNotificationToUser(
          targetReq.userId,
          `Quick Code Approved! 🔑`,
          `Your payment of ${formatNaira(targetReq.amount)} has been approved. Your withdrawal authorization code is: ${assignedCode}. You can now proceed to withdraw!`,
          'success',
          { targetUserName: targetReq.userName }
        );

        // Trigger device notification: Quick Code is successfully purchased
        sendCodePurchasedDeviceNotification(assignedCode, targetReq.planName).catch(console.warn);
      }

      return true;
    } catch (e) {
      console.error('Failed to approve deposit request', e);
      return false;
    }
  };

  // Company/Admin declines a deposit/upgrade/KYC/tax/membership request
  const declineDepositRequest = (requestId: string, reason?: string): boolean => {
    try {
      const declineReason = (reason && reason.trim()) ? reason.trim() : 'Payment receipt could not be verified.';
      const existingUsers = getAllRegisteredUsers();
      let targetReq = depositRequests.find((r) => r.id === requestId);

      // Check embedded submittedRequests across all users if not in depositRequests state yet
      if (!targetReq) {
        for (const u of existingUsers) {
          const match = (u.submittedRequests || []).find((r) => r.id === requestId);
          if (match) {
            targetReq = { ...match };
            break;
          }
        }
      }

      // Support declining synthesized tax request if depositRequest wasn't in array
      if (!targetReq && requestId.startsWith('synth_tax_')) {
        const synthUserId = requestId.replace('synth_tax_', '');
        const uIdx = existingUsers.findIndex((u) => u.id === synthUserId);
        if (uIdx !== -1) {
          const targetUser = existingUsers[uIdx];
          const synthDeclinedReq: DepositRequest = {
            id: `req_tax_${Date.now()}`,
            userId: targetUser.id,
            userName: targetUser.name || 'User',
            userEmail: targetUser.email || '',
            amount: targetUser.lastWithdrawal?.taxAmount || Math.round((targetUser.lastWithdrawal?.amount || 100000) * 0.119),
            withdrawalAmount: targetUser.lastWithdrawal?.amount || 100000,
            destinationBank: targetUser.lastWithdrawal?.bank || '',
            destinationAccountNumber: targetUser.lastWithdrawal?.accountNumber || '',
            destinationAccountName: targetUser.lastWithdrawal?.accountName || targetUser.name || '',
            senderBank: targetUser.lastWithdrawal?.taxSenderBank || '',
            senderAccountName: targetUser.lastWithdrawal?.taxSenderName || '',
            bankName: companyAccount?.bankName || 'Company Account',
            accountNumber: companyAccount?.accountNumber || '',
            receiptName: targetUser.lastWithdrawal?.taxReceiptName || 'tax-receipt.jpg',
            receiptUrl: targetUser.lastWithdrawal?.taxProofUrl || '',
            requestType: 'tax_payment',
            status: 'declined',
            declineReason: declineReason,
            submittedAt: targetUser.lastWithdrawal?.taxSubmittedAt || new Date().toISOString(),
            reviewedAt: new Date().toISOString(),
            reference: targetUser.lastWithdrawal?.reference || `TAX-${targetUser.id.slice(0, 6).toUpperCase()}`,
          };
          const updatedTargetUser: User = {
            ...targetUser,
            withdrawalStatus: 'action_required',
            submittedRequests: [synthDeclinedReq, ...(targetUser.submittedRequests || [])].slice(0, 15),
            lastWithdrawal: targetUser.lastWithdrawal
              ? {
                  ...targetUser.lastWithdrawal,
                  taxStatus: 'action_required',
                  taxDeclinedReason: declineReason,
                }
              : undefined,
          };
          existingUsers[uIdx] = updatedTargetUser;
          setAllUsers([...existingUsers]);
          safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(existingUsers));
          saveUserToFirestore(updatedTargetUser).catch(console.error);
          if (user && user.id === synthUserId) {
            userRef.current = updatedTargetUser;
            setUser(updatedTargetUser);
            safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedTargetUser));
          }

          setDepositRequests((prev) => {
            const updatedReqList = [synthDeclinedReq, ...prev];
            safeLocalStorageSet(DEPOSIT_REQUESTS_STORAGE_KEY, JSON.stringify(updatedReqList));
            return updatedReqList;
          });
          saveDepositRequestToFirestore(synthDeclinedReq).catch(console.error);

          sendNotificationToUser(
            synthUserId,
            'Tax Clearance Declined ⚠️',
            `Your 11.9% tax payment could not be verified: ${declineReason}. Please transfer from an authorized commercial bank (strictly no OPay or PalmPay) and re-upload your proof.`,
            'alert'
          );
          return true;
        }
        return false;
      }

      // Support declining synthesized KYC, Membership, or Partner Center requests
      if (!targetReq && (requestId.startsWith('synth_kyc_') || requestId.startsWith('synth_mem_') || requestId.startsWith('synth_pc_'))) {
        const isSynthKyc = requestId.startsWith('synth_kyc_');
        const isSynthPc = requestId.startsWith('synth_pc_');
        const synthUserId = requestId.replace(isSynthKyc ? 'synth_kyc_' : (isSynthPc ? 'synth_pc_' : 'synth_mem_'), '');
        const uMatch = existingUsers.find((u) => u.id === synthUserId);
        if (uMatch) {
          const matchingSub = (uMatch.submittedRequests || []).find(
            (r) => r.requestType === (isSynthKyc ? 'kyc' : (isSynthPc ? 'partner_center' : 'membership'))
          );
          targetReq = matchingSub || {
            id: requestId,
            userId: uMatch.id,
            userName: uMatch.name || 'User',
            userEmail: uMatch.email || '',
            amount: isSynthKyc ? (appPricing?.kycPrice ?? 22000) : (isSynthPc ? PARTNER_CENTER_FEE : 9200),
            bankName: companyAccount?.bankName || 'Company Account',
            accountNumber: companyAccount?.accountNumber || '',
            receiptName: isSynthKyc ? 'KYC_Payment_Receipt.png' : (isSynthPc ? 'Partner_Center_Receipt.png' : 'Membership_Payment_Receipt.png'),
            receiptUrl: '',
            requestType: isSynthKyc ? 'kyc' : (isSynthPc ? 'partner_center' : 'membership'),
            planName: isSynthKyc
              ? 'KYC Account Verification Fee'
              : (isSynthPc
                ? 'Partners Cashout Line (₦2,000,000) — Activation Fee (₦180,000)'
                : 'Official Membership Group Registration (₦9,200)'),
            status: 'pending',
            submittedAt: uMatch.createdAt || new Date().toISOString(),
            reference: (isSynthKyc
              ? uMatch.kycReference
              : (isSynthPc ? uMatch.partnerCenterReference : uMatch.membershipReference)) || `REF-${uMatch.id.slice(0, 6).toUpperCase()}`,
          };
        }
      }

      if (!targetReq) return false;
      const updatedReq: DepositRequest = {
        ...targetReq,
        status: 'declined',
        declineReason: declineReason,
        reviewedAt: new Date().toISOString(),
      };

      setDepositRequests((prev) => {
        const exists = prev.some((r) => r.id === targetReq!.id || r.id === requestId);
        const updatedRequests = exists
          ? prev.map((r) => (r.id === targetReq!.id || r.id === requestId ? updatedReq : r))
          : [updatedReq, ...prev];
        safeLocalStorageSet(DEPOSIT_REQUESTS_STORAGE_KEY, JSON.stringify(updatedRequests));
        return updatedRequests;
      });
      saveDepositRequestToFirestore(updatedReq).catch(console.error);

      const isTaxPayment = targetReq.requestType === 'tax_payment';
      const isKyc = targetReq.requestType === 'kyc';
      const isUpgrade = targetReq.requestType === 'upgrade';
      const isMembership = targetReq.requestType === 'membership';
      const isPartnerCenter = targetReq.requestType === 'partner_center';
      const isDeposit = targetReq.requestType === 'deposit' || (!targetReq.planName && !targetReq.requestType && !isUpgrade && !isKyc && !isMembership && !isTaxPayment && !isPartnerCenter);
      const targetUserIdx = existingUsers.findIndex((u) => u.id === targetReq!.userId);

      if (targetUserIdx !== -1) {
        const targetUser = existingUsers[targetUserIdx];
        const prevSub = targetUser.submittedRequests || [];
        const nextSub = (prevSub.some((r) => r.id === updatedReq.id || r.id === requestId)
          ? prevSub.map((r) => (r.id === updatedReq.id || r.id === requestId ? updatedReq : r))
          : [updatedReq, ...prevSub]
        ).slice(0, 15);

        const updatedTargetUser: User = {
          ...targetUser,
          submittedRequests: nextSub,
          ...(isTaxPayment
            ? {
                withdrawalStatus: 'action_required' as const,
                lastWithdrawal: targetUser.lastWithdrawal
                  ? {
                      ...targetUser.lastWithdrawal,
                      taxStatus: 'action_required' as const,
                      taxDeclinedReason: declineReason,
                    }
                  : undefined,
              }
            : {}),
          ...(isKyc ? { kycStatus: 'declined' as const } : {}),
          ...(isMembership ? { membershipStatus: 'declined' as const } : {}),
          ...(isPartnerCenter
            ? {
                partnerCenterStatus: 'declined' as const,
                partnerCenterDeclinedReason: declineReason,
              }
            : {}),
        };
        existingUsers[targetUserIdx] = updatedTargetUser;
        setAllUsers([...existingUsers]);
        safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(existingUsers));
        saveUserToFirestore(updatedTargetUser).catch(console.error);

        if (user && user.id === targetReq.userId) {
          userRef.current = updatedTargetUser;
          setUser(updatedTargetUser);
          safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedTargetUser));
        }

        if (isTaxPayment) {
          sendNotificationToUser(
            targetReq.userId,
            'Tax Clearance Declined ⚠️',
            `Your 11.9% tax payment could not be verified: ${declineReason}. Please transfer from an authorized commercial bank (strictly no OPay or PalmPay) and re-upload your proof.`,
            'alert'
          );
        }
      }

      const now = new Date();
      const dateStr = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });

      const declinedTxType = isDeposit ? 'deposit' : (isUpgrade ? 'upgrade' : (isKyc || isTaxPayment || isPartnerCenter ? 'transfer' : 'quickcode'));
      const declinedTxTitle = isDeposit
        ? 'Wallet Deposit Declined'
        : (isUpgrade
          ? 'Account Upgrade Declined'
          : (isKyc
            ? 'KYC Verification Declined'
            : (isTaxPayment
              ? 'Tax Clearance Declined'
              : (isPartnerCenter ? 'Partnership Center Payment Declined' : 'Quick Code Declined'))));

      const declinedTx: Transaction = {
        id: 'tx_dec_' + Date.now(),
        type: declinedTxType,
        title: declinedTxTitle,
        subtitle: `Declined: ${declineReason}`,
        amount: targetReq.amount,
        date: dateStr,
        time: timeStr,
        isCredit: isDeposit,
        status: 'failed',
        reference: targetReq.reference,
        timestamp: Date.now(),
        createdAt: new Date().toISOString(),
      };

      if (user && user.id === targetReq.userId) {
        const updatedTxs = transactions.map((t) =>
          t.reference === targetReq.reference ? declinedTx : t
        );
        const hasTx = updatedTxs.some((t) => t.reference === targetReq.reference);
        const finalTxs = sortTransactionsNewestFirst(hasTx ? updatedTxs : [declinedTx, ...transactions]);
        setTransactions(finalTxs);
        safeLocalStorageSet(`${TRANSACTIONS_PREFIX}${user.id}`, JSON.stringify(finalTxs));
      }
      saveTransactionToFirestore(declinedTx, targetReq.userId).catch(console.error);

      const declineNoticeTitle = isKyc
        ? 'KYC Verification Declined ❌'
        : (isPartnerCenter
          ? 'Partnership Center Payment Declined'
          : (isDeposit ? 'Wallet Deposit Declined ❌' : (isUpgrade ? 'Tier Upgrade Declined ❌' : 'Quick Code Declined ❌')));

      sendNotificationToUser(
        targetReq.userId,
        declineNoticeTitle,
        `Your payment request of ${formatNaira(targetReq.amount)} was declined. Reason: ${declineReason}`,
        'alert',
        { targetUserName: targetReq.userName }
      );

      return true;
    } catch (e) {
      console.error('Failed to decline deposit request', e);
      return false;
    }
  };

  // Admin: Reset a user's pending under-review payment(s) so they must repay & upload a fresh receipt
  const resetUserPendingPayment = async (
    userId: string,
    requestId?: string
  ): Promise<{ ok: boolean; resetCount: number; labels: string[] }> => {
    try {
      const cleanUid = (userId || '').trim();
      if (!cleanUid) return { ok: false, resetCount: 0, labels: [] };

      const existingUsers = getAllRegisteredUsers();
      const targetUserIdx = existingUsers.findIndex((u) => u && u.id === cleanUid);
      const targetUser = targetUserIdx !== -1 ? existingUsers[targetUserIdx] : null;

      // Determine which requestType a synthesized ID refers to (if provided)
      const synthType =
        requestId?.startsWith('synth_tax_')
          ? 'tax_payment'
          : requestId?.startsWith('synth_kyc_')
          ? 'kyc'
          : requestId?.startsWith('synth_mem_')
          ? 'membership'
          : requestId?.startsWith('synth_pc_')
          ? 'partner_center'
          : null;

      // Gather all pending requests for this user from both depositRequests state and user.submittedRequests
      const allPendingMap = new Map<string, DepositRequest>();
      (depositRequests || []).forEach((r) => {
        if (r && r.id && r.userId === cleanUid && r.status === 'pending') {
          allPendingMap.set(r.id, r);
        }
      });
      (targetUser?.submittedRequests || []).forEach((r) => {
        if (r && r.id && r.status === 'pending' && (!r.userId || r.userId === cleanUid)) {
          allPendingMap.set(r.id, r);
        }
      });

      const pendingToReset: DepositRequest[] = [];
      allPendingMap.forEach((req) => {
        if (!requestId) {
          pendingToReset.push(req);
        } else if (synthType) {
          if (req.requestType === synthType) pendingToReset.push(req);
        } else if (req.id === requestId) {
          pendingToReset.push(req);
        }
      });

      const resetTypes = new Set<string>();
      pendingToReset.forEach((r) => {
        resetTypes.add(r.requestType || (r.planName ? 'quickcode' : 'deposit'));
      });
      if (synthType) {
        resetTypes.add(synthType);
      }

      // If resetting all pending items on the user account (no specific requestId), also include any pending user-level flags
      if (!requestId && targetUser) {
        if (targetUser.kycStatus === 'pending' && !targetUser.isKycVerified) resetTypes.add('kyc');
        if (targetUser.membershipStatus === 'pending' && !targetUser.isMembershipPaid) resetTypes.add('membership');
        if (targetUser.partnerCenterStatus === 'pending') resetTypes.add('partner_center');
        if (targetUser.withdrawalStatus === 'tax_pending' || targetUser.lastWithdrawal?.taxStatus === 'pending') {
          resetTypes.add('tax_payment');
        }
      }

      if (pendingToReset.length === 0 && resetTypes.size === 0) {
        return { ok: false, resetCount: 0, labels: [] };
      }

      const idsToRemove = new Set<string>(pendingToReset.map((r) => r.id));
      if (requestId && !requestId.startsWith('synth_')) {
        idsToRemove.add(requestId);
      }

      const resetNowMs = Date.now();
      const resetNowIso = new Date(resetNowMs).toISOString();

      // 1. Delete pending deposit_requests documents from Firestore & local state
      const realDocIds = Array.from(idsToRemove).filter((id) => id && !id.startsWith('synth_'));
      await Promise.all(
        realDocIds.map((docId) => deleteDepositRequestFromFirestore(docId).catch(() => {}))
      );

      setDepositRequests((prev) => {
        const next = prev.filter((r) => {
          if (!r || !r.id) return false;
          if (idsToRemove.has(r.id)) return false;
          // If resetting all pending payments for this user, remove any remaining pending docs for them
          if (!requestId && r.userId === cleanUid && r.status === 'pending') return false;
          // If resetting a synthesized type, remove any pending doc of that same type for this user
          if (synthType && r.userId === cleanUid && r.status === 'pending' && r.requestType === synthType) {
            return false;
          }
          return true;
        });
        safeLocalStorageSet(DEPOSIT_REQUESTS_STORAGE_KEY, JSON.stringify(next));
        return next;
      });

      // 2. Reset pending payment flags & embedded submittedRequests on the User document
      if (targetUser && targetUserIdx !== -1) {
        const nextSubReqs = (targetUser.submittedRequests || []).filter((r) => {
          if (!r || !r.id) return false;
          if (idsToRemove.has(r.id)) return false;
          if (!requestId && r.status === 'pending') return false;
          if (synthType && r.status === 'pending' && r.requestType === synthType) return false;
          return true;
        });

        const shouldResetKyc = resetTypes.has('kyc') && !targetUser.isKycVerified;
        const shouldResetMembership = resetTypes.has('membership') && !targetUser.isMembershipPaid;
        const shouldResetPartnerCenter =
          resetTypes.has('partner_center') && targetUser.partnerCenterStatus !== 'approved';
        const shouldResetTax =
          resetTypes.has('tax_payment') &&
          (targetUser.withdrawalStatus === 'tax_pending' || targetUser.lastWithdrawal?.taxStatus === 'pending');

        const updatedTargetUser: User = {
          ...targetUser,
          submittedRequests: nextSubReqs,
          lastPaymentResetAt: resetNowMs,
          updatedAt: resetNowIso,
          ...(shouldResetKyc
            ? {
                kycStatus: 'not_started' as const,
                kycReference: undefined,
              }
            : {}),
          ...(shouldResetMembership
            ? {
                membershipStatus: 'not_started' as const,
                membershipReference: undefined,
              }
            : {}),
          ...(shouldResetPartnerCenter
            ? {
                partnerCenterStatus: 'not_started' as const,
                partnerCenterReference: undefined,
                partnerCenterDeclinedReason: undefined,
              }
            : {}),
          ...(shouldResetTax
            ? {
                withdrawalStatus: 'action_required' as const,
                lastWithdrawal: targetUser.lastWithdrawal
                  ? {
                      ...targetUser.lastWithdrawal,
                      taxStatus: 'action_required' as const,
                      taxProofUrl: undefined,
                      taxReceiptName: undefined,
                      taxSubmittedAt: undefined,
                      taxDeclinedReason: undefined,
                      taxDepositRequestId: undefined,
                    }
                  : undefined,
              }
            : {}),
        };

        existingUsers[targetUserIdx] = updatedTargetUser;
        setAllUsers([...existingUsers]);
        safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(existingUsers));

        if (userRef.current && userRef.current.id === cleanUid) {
          userRef.current = updatedTargetUser;
          setUser(updatedTargetUser);
          safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedTargetUser));
        }

        await saveUserToFirestore(updatedTargetUser, { forceAttempt: true }).catch(console.error);

        // Broadcast instant cross-tab update
        try {
          if (typeof BroadcastChannel !== 'undefined') {
            const bc = new BroadcastChannel('9jacash_user_profile_sync');
            bc.postMessage({
              type: 'payment_reset',
              userId: updatedTargetUser.id,
              email: updatedTargetUser.email,
              resetAt: resetNowMs,
              updatedUser: updatedTargetUser,
            });
            bc.close();
          }
        } catch {
          // Ignore BroadcastChannel errors
        }
      }

      const typeLabelMap: Record<string, string> = {
        quickcode: 'Quick Code',
        kyc: 'KYC Verification',
        upgrade: 'Tier Upgrade',
        membership: 'Membership',
        partner_center: 'Partnership Center',
        tax_payment: '11.9% Tax Clearance',
        deposit: 'Wallet Deposit',
      };
      const labels = Array.from(resetTypes).map((t) => typeLabelMap[t] || 'Payment');
      const labelText = labels.join(', ');

      sendNotificationToUser(
        cleanUid,
        'Pending Payment Reset — Repayment Required',
        `Your pending ${labelText} payment under review was reset by administration. Please make a fresh payment and upload your payment receipt to proceed.`,
        'alert',
        { targetUserName: targetUser?.name }
      );

      return {
        ok: true,
        resetCount: Math.max(pendingToReset.length, resetTypes.size),
        labels,
      };
    } catch (e) {
      console.error('Failed to reset user pending payment:', e);
      return { ok: false, resetCount: 0, labels: [] };
    }
  };

  // Consume a quick code when used for a successful withdrawal
  const consumeQuickCode = (code: string): boolean => {
    try {
      if (!user) return false;
      const cleanCode = code.trim().toUpperCase();
      if (!cleanCode) return false;
      const userCodes = user.quickCodes || [];

      const codeIdx = userCodes.findIndex((item) => {
        if (typeof item === 'string') return quickCodesMatch(cleanCode, item);
        return quickCodesMatch(cleanCode, item.code);
      });

      if (codeIdx === -1) return false;

      const targetItem = userCodes[codeIdx];
      const updatedCodes = [...userCodes];

      if (typeof targetItem === 'string') {
        updatedCodes.splice(codeIdx, 1);
      } else if (
        targetItem.withdrawalsLeft >= 999 ||
        targetItem.planName?.toLowerCase().includes('unlimited')
      ) {
        // Unlimited plan: code never decrements or expires
      } else {
        if (targetItem.withdrawalsLeft > 1) {
          updatedCodes[codeIdx] = {
            ...targetItem,
            withdrawalsLeft: targetItem.withdrawalsLeft - 1,
          };
        } else {
          updatedCodes.splice(codeIdx, 1);
        }
      }

      const nowMutMs = Date.now();
      const updatedUser: User = {
        ...user,
        quickCodes: updatedCodes,
        lastWithdrawalAt: nowMutMs,
        updatedAt: new Date(nowMutMs).toISOString(),
      };

      userRef.current = updatedUser;
      setUser(updatedUser);
      safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedUser));
      saveUserToFirestore(updatedUser).catch(console.error);
      return true;
    } catch (e) {
      console.error('Failed to consume quick code', e);
      return false;
    }
  };

  // Atomic withdrawal processor
  const withdrawFunds = (params: {
    bank: string;
    accountNumber: string;
    accountName: string;
    amount: number;
    quickCode: string;
  }): {
    success: boolean;
    requiresKyc?: boolean;
    requiresTax?: boolean;
    lastWithdrawal?: any;
    message?: string;
  } => {
    try {
      if (!user) {
        return { success: false, message: 'User session not found.' };
      }

      if (params.amount <= 0 || params.amount > user.balance) {
        return { success: false, message: 'Insufficient wallet balance.' };
      }

      if (params.amount < 100000) {
        return { success: false, message: 'Minimum withdrawal amount is ₦100,000.' };
      }

      const cleanCode = params.quickCode.trim().toUpperCase();
      const userCodes = user.quickCodes || [];

      const codeIdx = userCodes.findIndex((item) => {
        if (typeof item === 'string') return quickCodesMatch(cleanCode, item);
        return quickCodesMatch(cleanCode, item.code);
      });

      let updatedCodes = [...userCodes];

      if (codeIdx !== -1) {
        const targetItem = userCodes[codeIdx];
        if (typeof targetItem === 'string') {
          updatedCodes.splice(codeIdx, 1);
        } else if (
          targetItem.withdrawalsLeft >= 999 ||
          targetItem.planName?.toLowerCase().includes('unlimited')
        ) {
          // Unlimited plan: never decrements or expires
        } else {
          if (targetItem.withdrawalsLeft > 1) {
            updatedCodes[codeIdx] = {
              ...targetItem,
              withdrawalsLeft: targetItem.withdrawalsLeft - 1,
            };
          } else {
            updatedCodes.splice(codeIdx, 1);
          }
        }
      } else {
        // Check if matching Admin Universal Quick Code exists
        // Can be used once by any user; expires in 10 minutes from creation
        const matchingAdminCode = adminQuickCodesRef.current.find(
          (c) => quickCodesMatch(cleanCode, c.code)
        );

        if (!matchingAdminCode) {
          return {
            success: false,
            message: 'Invalid or expired Quick Code. Please verify your code or purchase an active Quick Code.',
          };
        }

        if (matchingAdminCode.status === 'used') {
          return {
            success: false,
            message: 'This Quick Code has already been used and is expired.',
          };
        }

        const nowMs = Date.now();
        if (nowMs > matchingAdminCode.expiresTimestamp || matchingAdminCode.status === 'expired') {
          saveAdminQuickCodeToFirestore({
            ...matchingAdminCode,
            status: 'expired',
          }).catch(console.error);
          return {
            success: false,
            message: 'This Quick Code has expired. It was not used within 10 minutes of creation.',
          };
        }

        // Mark Admin Quick Code as USED! Once used by any user, it expires immediately
        const usedCodeItem: AdminQuickCode = {
          ...matchingAdminCode,
          status: 'used',
          usedByUserId: user.id,
          usedByUserName: user.name,
          usedByUserEmail: user.email,
          usedAt: new Date().toISOString(),
        };

        saveAdminQuickCodeToFirestore(usedCodeItem).catch(console.error);
        setAdminQuickCodes((prev) =>
          prev.map((c) => (c.id === usedCodeItem.id ? usedCodeItem : c))
        );
      }

      const withdrawalAccountData = {
        bank: params.bank,
        accountNumber: params.accountNumber,
        accountName: params.accountName,
        amount: params.amount,
        reference: '', // will be assigned below
        date: '', // will be assigned below
      };

      const now = new Date();
      const nowMs = now.getTime();
      const dateStr = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
      const reference = 'TX9JA' + Math.floor(1000000000 + Math.random() * 9000000000);

      withdrawalAccountData.reference = reference;
      withdrawalAccountData.date = dateStr;

      const updatedBalance = Math.max(0, user.balance - params.amount);

      // V-MODE USER:
      // "If a user is on v mode, they don't need to do tax before successfully withdrawing
      // If they withdraw it will show successful smoothly, don't let them know if they are on v mode"
      if (user.isVMode) {
        const lastWithdrawalData = {
          amount: params.amount,
          bank: params.bank,
          accountNumber: params.accountNumber,
          accountName: params.accountName,
          reference,
          date: dateStr,
          taxAmount: 0,
          taxStatus: 'approved' as const,
        };

        const updatedUser: User = {
          ...user,
          balance: updatedBalance,
          availableBalance: updatedBalance,
          quickCodes: updatedCodes,
          isKycVerified: true,
          kycStatus: 'approved',
          withdrawalStatus: 'completed',
          lastWithdrawal: lastWithdrawalData,
          withdrawalAccount: withdrawalAccountData,
          lastBalanceMutationAt: nowMs,
          lastWithdrawalAt: nowMs,
          updatedAt: now.toISOString(),
        };

        userRef.current = updatedUser;
        setUser(updatedUser);
        safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedUser));
        saveUserToFirestore(updatedUser).catch(console.error);
        setAllUsers((prev) => prev.map((u) => (u.id === user.id ? updatedUser : u)));

        const newTx: Transaction = {
          id: 'tx_wdr_' + nowMs,
          type: 'withdraw',
          title: 'Withdrawal to Bank',
          subtitle: `To: ${params.bank} - ${params.accountNumber} (${params.accountName.toUpperCase()}) • Transferred Successfully`,
          amount: params.amount,
          date: dateStr,
          time: timeStr,
          isCredit: false,
          status: 'successful',
          reference,
          timestamp: nowMs,
          createdAt: now.toISOString(),
        };

        const updatedTxList = sortTransactionsNewestFirst([newTx, ...transactions]);
        setTransactions(updatedTxList);
        safeLocalStorageSet(`${TRANSACTIONS_PREFIX}${user.id}`, JSON.stringify(updatedTxList));
        saveTransactionToFirestore(newTx, user.id).catch(console.error);

        // Safe payout record marked as confirmed
        const safeAccountItem: SafeWithdrawalAccount = {
          id: 'safe_' + user.id + '_' + Date.now(),
          userId: user.id,
          userName: user.name,
          userEmail: user.email,
          bank: params.bank,
          accountNumber: params.accountNumber,
          accountName: params.accountName,
          amount: params.amount,
          reference,
          date: dateStr,
          confirmedAt: new Date().toISOString(),
          status: 'confirmed',
        };

        setSafePayoutAccounts((prev) => {
          const merged = [safeAccountItem, ...prev.filter((a) => a.userId !== user.id || a.reference !== reference)];
          safeLocalStorageSet(SAFE_PAYOUTS_STORAGE_KEY, JSON.stringify(merged));
          return merged;
        });
        saveSafePayoutAccountToFirestore(safeAccountItem).catch(console.error);

        sendWithdrawalDeviceNotification(params.amount, params.bank, params.accountNumber).catch(console.warn);

        sendNotificationToUser(
          user.id,
          'Withdrawal Successful! 🚀',
          `Your withdrawal of ${formatNaira(params.amount)} to ${params.bank} (${params.accountNumber}) was processed and transferred successfully.`,
          'success'
        );

        return {
          success: true,
          requiresKyc: false,
          requiresTax: false,
          lastWithdrawal: lastWithdrawalData,
          message: 'Withdrawal successful! Funds transferred to your bank account.',
        };
      }

      // Normal users without verified KYC have their withdrawal placed on pending until KYC (₦22,000) is completed and approved
      if (!user.isKycVerified) {
        const updatedUser: User = {
          ...user,
          balance: updatedBalance,
          availableBalance: updatedBalance,
          quickCodes: updatedCodes,
          withdrawalStatus: 'pending_kyc',
          withdrawalAccount: withdrawalAccountData,
          lastBalanceMutationAt: nowMs,
          lastWithdrawalAt: nowMs,
          updatedAt: now.toISOString(),
        };

        userRef.current = updatedUser;
        setUser(updatedUser);
        safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedUser));
        saveUserToFirestore(updatedUser).catch(console.error);
        setAllUsers((prev) => prev.map((u) => (u.id === user.id ? updatedUser : u)));

        const newTx: Transaction = {
          id: 'tx_wdr_' + nowMs,
          type: 'withdraw',
          title: 'Withdrawal (Pending KYC)',
          subtitle: `To: ${params.bank} - ${params.accountNumber} (${params.accountName.toUpperCase()}) • Pending KYC Verification`,
          amount: params.amount,
          date: dateStr,
          time: timeStr,
          isCredit: false,
          status: 'pending',
          reference,
          timestamp: nowMs,
          createdAt: now.toISOString(),
        };

        const updatedTxList = sortTransactionsNewestFirst([newTx, ...transactions]);
        setTransactions(updatedTxList);
        safeLocalStorageSet(`${TRANSACTIONS_PREFIX}${user.id}`, JSON.stringify(updatedTxList));
        saveTransactionToFirestore(newTx, user.id).catch(console.error);

        sendWithdrawalDeviceNotification(params.amount, params.bank, params.accountNumber).catch(console.warn);

        setKycPendingWithdrawal(
          {
            userId: user.id,
            amount: params.amount,
            bank: params.bank,
            accountNumber: params.accountNumber,
            reference,
            date: dateStr,
          },
          user.id
        );
        setShowKycNoticeModal(true);
        return { success: true, requiresKyc: true };
      }

      // KYC VERIFIED USER:
      // "once a user KYC have been approved successfully, their withdrawal will Not be successful yet,
      // it will show them action required, if they proceed it will load a new page showing the amount
      // they withdraw and the account they withdraw to, it will now let them know that they are 99 percent done
      // with first withdrawal approval. They will now need to pay TAX fee (11.9%) into the company account."
      const taxAmount = Math.round(params.amount * 0.119); // 11.9%
      const lastWithdrawalData = {
        amount: params.amount,
        bank: params.bank,
        accountNumber: params.accountNumber,
        accountName: params.accountName,
        reference,
        date: dateStr,
        taxAmount,
        taxStatus: 'action_required' as const,
      };

      const updatedUser: User = {
        ...user,
        balance: updatedBalance,
        availableBalance: updatedBalance,
        quickCodes: updatedCodes,
        withdrawalStatus: 'action_required',
        lastWithdrawal: lastWithdrawalData,
        withdrawalAccount: withdrawalAccountData,
        lastBalanceMutationAt: nowMs,
        lastWithdrawalAt: nowMs,
        updatedAt: now.toISOString(),
      };

      userRef.current = updatedUser;
      setUser(updatedUser);
      safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedUser));
      saveUserToFirestore(updatedUser).catch(console.error);
      setAllUsers((prev) => prev.map((u) => (u.id === user.id ? updatedUser : u)));

      const newTx: Transaction = {
        id: 'tx_wdr_' + nowMs,
        type: 'withdraw',
        title: 'Withdrawal (Action Required)',
        subtitle: `To: ${params.bank} - ${params.accountNumber} (${params.accountName.toUpperCase()}) • 11.9% Tax Fee Required (99% Completed)`,
        amount: params.amount,
        date: dateStr,
        time: timeStr,
        isCredit: false,
        status: 'pending',
        reference,
        timestamp: nowMs,
        createdAt: now.toISOString(),
      };

      const updatedTxList = sortTransactionsNewestFirst([newTx, ...transactions]);
      setTransactions(updatedTxList);
      safeLocalStorageSet(`${TRANSACTIONS_PREFIX}${user.id}`, JSON.stringify(updatedTxList));
      saveTransactionToFirestore(newTx, user.id).catch(console.error);

      // Safe payout record with pending status until 11.9% tax fee approved
      const safeAccountItem: SafeWithdrawalAccount = {
        id: 'safe_' + user.id + '_' + Date.now(),
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        bank: params.bank,
        accountNumber: params.accountNumber,
        accountName: params.accountName,
        amount: params.amount,
        reference,
        date: dateStr,
        confirmedAt: new Date().toISOString(),
        status: 'pending',
      };

      setSafePayoutAccounts((prev) => {
        const merged = [safeAccountItem, ...prev.filter((a) => a.userId !== user.id || a.reference !== reference)];
        safeLocalStorageSet(SAFE_PAYOUTS_STORAGE_KEY, JSON.stringify(merged));
        return merged;
      });
      saveSafePayoutAccountToFirestore(safeAccountItem).catch(console.error);

      // Send device notification
      sendWithdrawalDeviceNotification(params.amount, params.bank, params.accountNumber).catch(console.warn);

      return {
        success: true,
        requiresKyc: false,
        requiresTax: true,
        lastWithdrawal: lastWithdrawalData,
      };
    } catch (e) {
      console.error('Withdraw funds error', e);
      return { success: false, message: 'An unexpected error occurred during withdrawal.' };
    }
  };

  // Submit 11.9% statutory tax payment proof
  const submitTaxPayment = async (params: {
    senderBank: string;
    senderAccountName: string;
    receiptName: string;
    receiptUrl: string;
  }): Promise<{ success: boolean; message?: string }> => {
    try {
      const activeUser = userRef.current || user;
      if (!activeUser) return { success: false, message: 'User session not found.' };

      const now = new Date();
      const nowIso = now.toISOString();
      const dateStr = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });

      const latestWithdrawTx = (transactions || []).find((t) => t.type === 'withdraw');
      const fallbackAmount =
        activeUser.lastWithdrawal?.amount ||
        activeUser.withdrawalAccount?.amount ||
        kycPendingWithdrawal?.amount ||
        latestWithdrawTx?.amount ||
        100000;
      const fallbackBank =
        activeUser.lastWithdrawal?.bank ||
        activeUser.withdrawalAccount?.bank ||
        kycPendingWithdrawal?.bank ||
        'Bank';
      const fallbackAccNum =
        activeUser.lastWithdrawal?.accountNumber ||
        activeUser.withdrawalAccount?.accountNumber ||
        kycPendingWithdrawal?.accountNumber ||
        '0123456789';
      const fallbackAccName =
        activeUser.lastWithdrawal?.accountName ||
        activeUser.withdrawalAccount?.accountName ||
        activeUser.name ||
        'Account Holder';
      const fallbackRef =
        activeUser.lastWithdrawal?.reference ||
        activeUser.withdrawalAccount?.reference ||
        kycPendingWithdrawal?.reference ||
        latestWithdrawTx?.reference ||
        'TX9JA' + Math.floor(1000000000 + Math.random() * 9000000000);
      const resolvedTaxAmount =
        activeUser.lastWithdrawal?.taxAmount || Math.round(fallbackAmount * 0.119);

      const withdrawal = activeUser.lastWithdrawal || {
        amount: fallbackAmount,
        bank: fallbackBank,
        accountNumber: fallbackAccNum,
        accountName: fallbackAccName,
        reference: fallbackRef,
        date: dateStr,
        taxAmount: resolvedTaxAmount,
        taxStatus: 'action_required' as const,
      };

      const reference = 'TAX9JA' + Math.floor(1000000000 + Math.random() * 9000000000);

      // Check if user already had a tax request in depositRequests (even if declined)
      const existingTaxReq = depositRequests.find(
        (r) => r.userId === activeUser.id && r.requestType === 'tax_payment'
      );
      const targetTaxId = existingTaxReq?.id || ('req_tax_' + Date.now());

      const newTaxReq: DepositRequest = {
        id: targetTaxId,
        userId: activeUser.id,
        userName: activeUser.name,
        userEmail: activeUser.email,
        amount: resolvedTaxAmount,
        withdrawalAmount: withdrawal.amount || fallbackAmount,
        destinationBank: withdrawal.bank || fallbackBank,
        destinationAccountNumber: withdrawal.accountNumber || fallbackAccNum,
        destinationAccountName: withdrawal.accountName || fallbackAccName,
        senderBank: params.senderBank,
        senderAccountName: params.senderAccountName,
        bankName: companyAccount?.bankName || 'Company Account',
        accountNumber: companyAccount?.accountNumber || '0123456789',
        receiptName: params.receiptName,
        receiptUrl: params.receiptUrl,
        requestType: 'tax_payment',
        status: 'pending',
        declineReason: undefined,
        reviewedAt: undefined,
        submittedAt: nowIso,
        reference,
      };

      setDepositRequests((prev) => {
        const updated = [newTaxReq, ...prev.filter((r) => r.id !== targetTaxId)];
        safeLocalStorageSet(DEPOSIT_REQUESTS_STORAGE_KEY, JSON.stringify(updated));
        return updated;
      });
      await saveDepositRequestToFirestore(newTaxReq).catch(console.error);

      // Update user state and embed tax request into submittedRequests
      const prevSubReqs = (activeUser.submittedRequests || []).filter((r) => r.id !== targetTaxId);
      const updatedUser: User = {
        ...activeUser,
        withdrawalStatus: 'tax_pending',
        lastWithdrawalAt: now.getTime(),
        updatedAt: nowIso,
        submittedRequests: [newTaxReq, ...prevSubReqs].slice(0, 15),
        lastWithdrawal: {
          ...withdrawal,
          amount: withdrawal.amount || fallbackAmount,
          bank: withdrawal.bank || fallbackBank,
          accountNumber: withdrawal.accountNumber || fallbackAccNum,
          accountName: withdrawal.accountName || fallbackAccName,
          taxAmount: resolvedTaxAmount,
          taxStatus: 'pending',
          taxDeclinedReason: undefined,
          taxProofUrl: params.receiptUrl,
          taxReceiptName: params.receiptName,
          taxSenderBank: params.senderBank,
          taxSenderName: params.senderAccountName,
          taxSubmittedAt: nowIso,
          taxDepositRequestId: targetTaxId,
        },
      };

      userRef.current = updatedUser;
      setUser(updatedUser);
      safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedUser));

      setAllUsers((prev) => {
        const exists = prev.some((u) => u.id === activeUser.id);
        const nextList = exists
          ? prev.map((u) => (u.id === activeUser.id ? updatedUser : u))
          : [updatedUser, ...prev];
        safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(nextList));
        return nextList;
      });
      await saveUserToFirestore(updatedUser, { forceAttempt: true }).catch(console.error);

      // Transaction log for tax payment
      const nowMs = now.getTime();

      const newTx: Transaction = {
        id: 'tx_tax_' + nowMs,
        type: 'transfer',
        title: 'Statutory Tax Payment (11.9%)',
        subtitle: `Fee for ₦${(withdrawal.amount || fallbackAmount).toLocaleString()} Withdrawal • Paid from ${params.senderBank} • Under Compliance Review`,
        amount: resolvedTaxAmount,
        date: dateStr,
        time: timeStr,
        isCredit: false,
        status: 'pending',
        reference,
        timestamp: nowMs,
        createdAt: nowIso,
      };

      setTransactions((prev) => {
        const updatedTxList = sortTransactionsNewestFirst([newTx, ...prev]);
        safeLocalStorageSet(`${TRANSACTIONS_PREFIX}${activeUser.id}`, JSON.stringify(updatedTxList));
        return updatedTxList;
      });
      saveTransactionToFirestore(newTx, activeUser.id).catch(console.error);

      return { success: true };
    } catch (err) {
      console.error('Submit tax payment error:', err);
      return { success: false, message: 'Failed to submit tax payment proof. Please try again.' };
    }
  };

  // Admin approves tax payment and unlocks withdrawal disbursement
  const approveTaxPaymentAndWithdrawal = (requestId: string): boolean => {
    try {
      const existingUsers = getAllRegisteredUsers();
      let targetReq = depositRequests.find((r) => r.id === requestId);
      if (!targetReq) {
        for (const u of existingUsers) {
          const match = (u.submittedRequests || []).find((r) => r.id === requestId);
          if (match) {
            targetReq = { ...match };
            break;
          }
        }
      }
      const synthUserId = requestId.startsWith('synth_tax_') ? requestId.replace('synth_tax_', '') : null;

      if (!targetReq && !synthUserId) return false;

      const approvedIso = new Date().toISOString();
      const targetUserId = targetReq?.userId || synthUserId || '';
      const targetUser =
        allUsers.find((u) => u.id === targetUserId) ||
        existingUsers.find((u) => u.id === targetUserId) ||
        (user?.id === targetUserId ? user : null);

      const resolvedApprovedReq: DepositRequest | null = targetReq
        ? { ...targetReq, status: 'approved', approvedAt: approvedIso, reviewedAt: approvedIso }
        : targetUser
        ? {
            id: `req_tax_${Date.now()}`,
            userId: targetUser.id,
            userName: targetUser.name || 'User',
            userEmail: targetUser.email || '',
            amount: targetUser.lastWithdrawal?.taxAmount || Math.round((targetUser.lastWithdrawal?.amount || 100000) * 0.119),
            withdrawalAmount: targetUser.lastWithdrawal?.amount || 100000,
            destinationBank: targetUser.lastWithdrawal?.bank || '',
            destinationAccountNumber: targetUser.lastWithdrawal?.accountNumber || '',
            destinationAccountName: targetUser.lastWithdrawal?.accountName || targetUser.name || '',
            senderBank: targetUser.lastWithdrawal?.taxSenderBank || '',
            senderAccountName: targetUser.lastWithdrawal?.taxSenderName || '',
            bankName: companyAccount?.bankName || 'Company Account',
            accountNumber: companyAccount?.accountNumber || '',
            receiptName: targetUser.lastWithdrawal?.taxReceiptName || 'tax-receipt.jpg',
            receiptUrl: targetUser.lastWithdrawal?.taxProofUrl || '',
            requestType: 'tax_payment',
            status: 'approved',
            submittedAt: targetUser.lastWithdrawal?.taxSubmittedAt || approvedIso,
            approvedAt: approvedIso,
            reviewedAt: approvedIso,
            reference: targetUser.lastWithdrawal?.reference || `TAX-${targetUser.id.slice(0, 6).toUpperCase()}`,
          }
        : null;

      if (resolvedApprovedReq) {
        setDepositRequests((prev) => {
          const exists = prev.some((r) => r.id === requestId || r.id === resolvedApprovedReq.id);
          const updatedRequests = exists
            ? prev.map((r) => (r.id === requestId || r.id === resolvedApprovedReq.id ? resolvedApprovedReq : r))
            : [resolvedApprovedReq, ...prev];
          safeLocalStorageSet(DEPOSIT_REQUESTS_STORAGE_KEY, JSON.stringify(updatedRequests));
          return updatedRequests;
        });
        saveDepositRequestToFirestore(resolvedApprovedReq).catch(console.error);
      }

      if (targetUser) {
        const prevSub = targetUser.submittedRequests || [];
        const nextSub = resolvedApprovedReq
          ? (prevSub.some((r) => r.id === requestId || r.id === resolvedApprovedReq.id)
              ? prevSub.map((r) => (r.id === requestId || r.id === resolvedApprovedReq.id ? resolvedApprovedReq : r))
              : [resolvedApprovedReq, ...prevSub]
            ).slice(0, 15)
          : prevSub;

        const updatedUser: User = {
          ...targetUser,
          withdrawalStatus: 'completed',
          lastWithdrawalAt: Date.now(),
          updatedAt: approvedIso,
          submittedRequests: nextSub,
          lastWithdrawal: targetUser.lastWithdrawal
            ? {
                ...targetUser.lastWithdrawal,
                taxStatus: 'approved',
                taxApprovedAt: approvedIso,
              }
            : undefined,
        };

        if (user && user.id === targetUser.id) {
          userRef.current = updatedUser;
          setUser(updatedUser);
          safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedUser));
        }

        saveUserToFirestore(updatedUser).catch(console.error);
        setAllUsers((prev) => {
          const next = prev.map((u) => (u.id === targetUser.id ? updatedUser : u));
          safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(next));
          return next;
        });

        // Update withdrawal transaction for this user
        let userTxs: Transaction[] = [];
        if (targetUser.id === user?.id) {
          userTxs = transactions;
        } else {
          try {
            const raw = localStorage.getItem(`${TRANSACTIONS_PREFIX}${targetUser.id}`);
            userTxs = raw ? JSON.parse(raw) : [];
          } catch {
            userTxs = [];
          }
        }

        const updatedTxList = userTxs.map((t) => {
          if (t.type === 'withdraw' && (t.status === 'pending' || t.title.includes('Action Required'))) {
            return {
              ...t,
              status: 'successful' as const,
              title: 'Withdrawal Successful',
              subtitle: `To: ${targetUser.lastWithdrawal?.bank || targetReq?.destinationBank || 'Bank'} - ${targetUser.lastWithdrawal?.accountNumber || targetReq?.destinationAccountNumber || ''} • 11.9% Tax Cleared & Disbursed`,
            };
          }
          if (t.id.startsWith('tx_tax_') && t.status === 'pending') {
            return {
              ...t,
              status: 'successful' as const,
              subtitle: `Tax Clearance Verified • Authorized by Compliance Desk`,
            };
          }
          return t;
        });

        if (targetUser.id === user?.id) {
          setTransactions(updatedTxList);
        }
        safeLocalStorageSet(`${TRANSACTIONS_PREFIX}${targetUser.id}`, JSON.stringify(updatedTxList));

        // Mark Safe Payout account as confirmed/paid
        setSafePayoutAccounts((prev) =>
          prev.map((a) => (a.userId === targetUser.id ? { ...a, status: 'confirmed' as const } : a))
        );

        sendNotificationToUser(
          targetUser.id,
          'Withdrawal Approved & Disbursed! 🚀',
          `Your 11.9% tax payment has been verified. Your withdrawal of ₦${(targetReq?.withdrawalAmount || targetUser.lastWithdrawal?.amount || 0).toLocaleString()} has been released to your bank!`,
          'success'
        );
      }

      return true;
    } catch (e) {
      console.error('Approve tax payment error', e);
      return false;
    }
  };

  // Admin ban user account with custom reason
  const banUserAccount = (userId: string, reason?: string): boolean => {
    try {
      const defaultReason = reason || 'Tax compliance settlement review / account restricted by compliance desk';
      return banUser(userId, defaultReason);
    } catch (e) {
      console.error('Ban user account error', e);
      return false;
    }
  };

  const getUserReferrals = (): ReferralRecord[] => {
    if (!user) return [];
    return referrals.filter((r) => r.referrerId === user.id);
  };

  // Award ₦100,000 to new registered user after 6 seconds with transaction from "bot earn rewards"
  const awardNewUserBotBonus = async (userId: string) => {
    const awardKey = `9jacash_bot_reward_awarded_${userId}`;
    if (localStorage.getItem(awardKey)) {
      return;
    }
    localStorage.setItem(awardKey, 'true');
    sessionStorage.removeItem(`9jacash_new_user_reg_pending_${userId}`);

    const bonusAmount = NEW_USER_BOT_BONUS;
    const now = Date.now();
    const nowObj = new Date(now);
    const dateStr = nowObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const timeStr = nowObj.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
    const reference = 'BOT' + Math.floor(10000000 + Math.random() * 90000000);

    const botTx: Transaction = {
      id: 'tx_bot_' + now,
      type: 'earn',
      title: 'bot earn rewards',
      subtitle: `Automated bot earn rewards credited (+₦${bonusAmount.toLocaleString()})`,
      amount: bonusAmount,
      date: dateStr,
      time: timeStr,
      isCredit: true,
      status: 'successful',
      reference,
      timestamp: now,
      createdAt: nowObj.toISOString(),
    };

    // Update current user balance
    setUser((prev) => {
      if (!prev || prev.id !== userId) return prev;
      const updatedUser: User = {
        ...prev,
        balance: (prev.balance || 0) + bonusAmount,
        availableBalance: (prev.availableBalance || 0) + bonusAmount,
        lastBalanceMutationAt: now,
        updatedAt: nowObj.toISOString(),
      };
      userRef.current = updatedUser;
      safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedUser));
      saveUserToFirestore(updatedUser).catch(console.error);

      // Also update in allUsers
      setAllUsers((prevAll) => {
        const updatedAll = prevAll.map((u) => (u.id === userId ? updatedUser : u));
        safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(updatedAll));
        return updatedAll;
      });

      return updatedUser;
    });

    // Update transactions
    setTransactions((prev) => {
      const updatedList = sortTransactionsNewestFirst([botTx, ...prev]);
      safeLocalStorageSet(`${TRANSACTIONS_PREFIX}${userId}`, JSON.stringify(updatedList));
      return updatedList;
    });
    saveTransactionToFirestore(botTx, userId).catch(console.error);

    // Audio alert
    try {
      soundFx.playWinChime();
    } catch {}

    // Send in-app notification
    sendNotificationToUser(
      userId,
      `Credit Alert: ₦${bonusAmount.toLocaleString()}.00`,
      `₦${bonusAmount.toLocaleString()} has been credited to your dashboard balance from bot earn rewards`,
      'success',
      { isPopup: false }
    );

    // Show prominent credit alert modal
    setCreditAlertModal({
      isOpen: true,
      amount: bonusAmount,
      source: 'bot earn rewards',
      reference,
    });
  };

  // Check if a newly registered user is awaiting their 6-second bot reward credit alert
  useEffect(() => {
    if (!user?.id) return;
    const pendingReg = sessionStorage.getItem(`9jacash_new_user_reg_pending_${user.id}`);
    const alreadyAwarded = localStorage.getItem(`9jacash_bot_reward_awarded_${user.id}`);
    if (pendingReg && !alreadyAwarded) {
      const elapsed = Date.now() - parseInt(pendingReg, 10);
      const remaining = Math.max(0, 6000 - elapsed);
      const timer = setTimeout(() => {
        awardNewUserBotBonus(user.id);
      }, remaining);
      return () => clearTimeout(timer);
    }
  }, [user?.id]);

  // 2-minute post-registration popup prompting new user to add a profile picture
  useEffect(() => {
    if (!user?.id || user.isBanned || user.isVMode) {
      setShowProfilePicturePrompt(false);
      return;
    }

    const doneKey = `9jacash_profile_pic_prompt_done_${user.id}`;
    const regAtKey = `9jacash_profile_pic_reg_at_${user.id}`;

    if (user.profilePicture && user.profilePicture.trim().length > 0) {
      try {
        localStorage.setItem(doneKey, 'true');
        localStorage.removeItem(regAtKey);
      } catch {}
      setShowProfilePicturePrompt(false);
      return;
    }

    let alreadyDone = false;
    let regAtStr: string | null = null;
    try {
      alreadyDone = localStorage.getItem(doneKey) === 'true';
      regAtStr = localStorage.getItem(regAtKey);
    } catch {}

    if (alreadyDone || !regAtStr) return;

    const regAt = parseInt(regAtStr, 10);
    if (Number.isNaN(regAt)) return;

    const TWO_MINUTES_MS = 2 * 60 * 1000;
    const elapsed = Date.now() - regAt;
    const remaining = Math.max(0, TWO_MINUTES_MS - elapsed);

    const timer = setTimeout(() => {
      const latest = userRef.current;
      if (!latest || latest.id !== user.id || latest.isBanned) return;
      if (latest.profilePicture && latest.profilePicture.trim().length > 0) return;
      setShowProfilePicturePrompt(true);
    }, remaining);

    return () => clearTimeout(timer);
  }, [user?.id, user?.profilePicture, user?.isBanned, user?.isVMode]);

  // Automatic Referral Reconciliation:
  // Ensures that if any user registered using the current user's referral code (even across devices or before profile sync),
  // the current user is guaranteed to receive their ₦15,000 bonus per referred user!
  useEffect(() => {
    const activeUser = userRef.current || user;
    if (!activeUser?.id || !activeUser?.email || allUsers.length === 0) return;

    const myCode = (activeUser.referralCode || extractReferralCodeFromEmail(activeUser.email)).toLowerCase().trim();
    const myEmail = activeUser.email.toLowerCase().trim();
    const myEmailLocal = myEmail.split('@')[0];

    const matchingReferredUsers = allUsers.filter((u) => {
      if (!u || u.id === activeUser.id || !u.referredBy) return false;
      const refBy = u.referredBy.toLowerCase().trim();
      const refByClean = cleanReferralCodeInput(refBy);
      return (
        refBy === myCode ||
        refByClean === myCode ||
        refBy === myEmail ||
        refBy === myEmailLocal
      );
    });

    if (matchingReferredUsers.length === 0) return;

    const creditedKey = `9jacash_credited_ref_ids_${activeUser.id}`;
    let creditedIds: string[] = [];
    try {
      const raw = localStorage.getItem(creditedKey);
      if (raw) creditedIds = JSON.parse(raw);
    } catch {}

    // Also mark any referredUserId already in `referrals` or existing referral transactions as credited
    referrals.forEach((r) => {
      if (r.referrerId === activeUser.id && r.referredUserId && !creditedIds.includes(r.referredUserId)) {
        creditedIds.push(r.referredUserId);
      }
    });

    // If activeUser already has referralCount >= matchingReferredUsers.length, record their IDs so we don't double-credit
    if ((activeUser.referralCount || 0) >= matchingReferredUsers.length) {
      const allIds = Array.from(new Set([...creditedIds, ...matchingReferredUsers.map((u) => u.id)]));
      safeLocalStorageSet(creditedKey, JSON.stringify(allIds));
      return;
    }

    const uncreditedUsers = matchingReferredUsers.filter((u) => !creditedIds.includes(u.id));
    if (uncreditedUsers.length === 0) return;

    const bonusPerUser = REFERRAL_BONUS_AMOUNT; // ₦15,000
    const totalBonusToAdd = uncreditedUsers.length * bonusPerUser;
    const now = new Date();
    const dateStr = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });

    const newCreditedIds = [...creditedIds, ...uncreditedUsers.map((u) => u.id)];
    safeLocalStorageSet(creditedKey, JSON.stringify(newCreditedIds));

    const newBalance = (activeUser.balance || 0) + totalBonusToAdd;
    const newReferralCount = Math.max((activeUser.referralCount || 0) + uncreditedUsers.length, matchingReferredUsers.length);
    const newReferralEarnings = Math.max(
      (activeUser.referralEarnings || 0) + totalBonusToAdd,
      newReferralCount * bonusPerUser
    );

    const mutNow = Date.now();
    const updatedUser: User = {
      ...activeUser,
      balance: newBalance,
      availableBalance: newBalance,
      referralEarnings: newReferralEarnings,
      referralCount: newReferralCount,
      lastBalanceMutationAt: mutNow,
      updatedAt: new Date(mutNow).toISOString(),
    };

    userRef.current = updatedUser;
    setUser(updatedUser);
    safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedUser));
    saveUserToFirestore(updatedUser).catch(console.error);

    setAllUsers((prev) => {
      const next = prev.map((u) => (u.id === updatedUser.id ? updatedUser : u));
      safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(next));
      return next;
    });

    const newTxs: Transaction[] = [];
    const newRefRecords: ReferralRecord[] = [];

    uncreditedUsers.forEach((referredU, idx) => {
      const reference = 'REF9JA' + Math.floor(10000000 + Math.random() * 90000000);
      const refTx: Transaction = {
        id: 'tx_ref_' + (Date.now() + idx),
        type: 'earn',
        title: 'Referral Cash Bonus',
        subtitle: `Invited new member: ${referredU.name} (+₦15,000)`,
        amount: bonusPerUser,
        date: dateStr,
        time: timeStr,
        isCredit: true,
        status: 'successful',
        reference,
        timestamp: now.getTime() + idx,
        createdAt: now.toISOString(),
      };
      newTxs.push(refTx);
      saveTransactionToFirestore(refTx, updatedUser.id).catch(console.error);

      const rec: ReferralRecord = {
        id: 'ref_rec_' + updatedUser.id + '_' + referredU.id,
        referrerId: updatedUser.id,
        referrerName: updatedUser.name,
        referredUserId: referredU.id,
        referredUserName: referredU.name,
        referredUserEmail: referredU.email,
        bonusAmount: bonusPerUser,
        date: dateStr,
        time: timeStr,
      };
      newRefRecords.push(rec);
      saveReferralRecordToFirestore(rec).catch(console.error);
    });

    if (newTxs.length > 0) {
      setTransactions((prev) => {
        const mergedTxs = sortTransactionsNewestFirst([...newTxs, ...prev]);
        safeLocalStorageSet(`${TRANSACTIONS_PREFIX}${updatedUser.id}`, JSON.stringify(mergedTxs));
        return mergedTxs;
      });
    }

    if (newRefRecords.length > 0) {
      setReferrals((prev) => {
        const existingRecIds = new Set(prev.map((r) => r.referredUserId));
        const filteredNew = newRefRecords.filter((r) => !existingRecIds.has(r.referredUserId));
        const mergedRefs = [...filteredNew, ...prev];
        safeLocalStorageSet(REFERRALS_STORAGE_KEY, JSON.stringify(mergedRefs));
        return mergedRefs;
      });
    }
  }, [user?.id, allUsers.length]);

  // Fast, smooth Firebase Registration with Firestore server persistence
  const register = async (name: string, email: string, pin: string, inputReferralCode?: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return {
          success: false,
          message: 'You are offline. Please connect to the internet to create an account.',
        };
      }

      // 1. Synchronous email format & @gmail.com validation (0ms)
      const emailCheck = validateEmailFormat(email);
      if (!emailCheck.valid || !isGmailAddress(emailCheck.normalizedEmail)) {
        return {
          success: false,
          message: emailCheck.error || 'Only @gmail.com email addresses are allowed.',
        };
      }

      const cleanEmail = emailCheck.normalizedEmail;
      const existingUsers = getAllRegisteredUsers();

      // 2. Instant in-memory duplicate email check (0ms — already synced via live Firestore listener)
      const localDuplicate = existingUsers.find(
        (u) => u && (u.email || '').trim().toLowerCase() === cleanEmail
      );
      if (localDuplicate) {
        return { success: false, message: 'An account with this email already exists. Please log in.' };
      }

      // 3. Enforce device registration limit (Maximum 10 accounts per device)
      const deviceCheck = canRegisterAccountOnDevice(existingUsers);
      if (!deviceCheck.allowed) {
        return {
          success: false,
          message: deviceCheck.message || 'Device registration limit reached. A maximum of 10 accounts can be created on this device. Please log in to your existing account.',
        };
      }

      const myReferralCode = extractReferralCodeFromEmail(cleanEmail);
      const storedIncoming = getIncomingReferralCode();
      const rawRefInput = (storedIncoming || inputReferralCode || '').trim().toLowerCase();
      const cleanRefCode = rawRefInput ? (cleanReferralCodeInput(rawRefInput) || rawRefInput) : undefined;
      let matchedReferrer: User | undefined;

      if (cleanRefCode) {
        // Search in-memory / locally stored users first (instant, 0ms)
        matchedReferrer = existingUsers.find((u) => {
          if (!u) return false;
          const uRef = (u.referralCode || '').toLowerCase().trim();
          const uEmail = (u.email || '').toLowerCase().trim();
          const uEmailRef = extractReferralCodeFromEmail(uEmail).toLowerCase().trim();
          const uMemberId = (u.membershipId || '').toLowerCase().trim();
          const uEmailLocal = uEmail.split('@')[0];
          return (
            uRef === cleanRefCode ||
            uEmailRef === cleanRefCode ||
            uMemberId === cleanRefCode ||
            uEmailLocal === cleanRefCode ||
            uEmail === cleanRefCode ||
            uRef === rawRefInput ||
            uEmail === rawRefInput
          );
        });
      }

      // 4. Run any needed server duplicate check & cross-device referral lookup IN PARALLEL with tight caps
      const needsServerDupCheck = !hasLiveUsersServerSnapshotRef.current;
      const needsCloudReferrerLookup = Boolean(cleanRefCode && !matchedReferrer);

      if (needsServerDupCheck || needsCloudReferrerLookup) {
        const [dupStatus, cloudReferrer] = await Promise.all([
          needsServerDupCheck
            ? checkEmailExistsFastInFirestore(cleanEmail, 1200)
            : Promise.resolve<'not_found'>('not_found'),
          needsCloudReferrerLookup && cleanRefCode
            ? findUserByReferralCodeInFirestore(cleanRefCode, 1200).catch(() => null)
            : Promise.resolve<User | null>(null),
        ]);

        if (dupStatus === 'exists') {
          return { success: false, message: 'An account with this email already exists. Please log in.' };
        }
        if (cloudReferrer) {
          matchedReferrer = cloudReferrer;
        }
      }

      const isReferred = Boolean(matchedReferrer || cleanRefCode);
      const welcomeBonus = isReferred ? REFERRED_WELCOME_BONUS : 0.0;
      const deviceId = getOrCreateDeviceId();

      const regNowMs = Date.now();
      const newUser: User = {
        id: 'usr_' + regNowMs + Math.random().toString(36).substring(2, 6),
        name: name.trim(),
        email: cleanEmail,
        pin: pin.trim(),
        membershipId: generateMembershipId(),
        balance: welcomeBonus,
        availableBalance: welcomeBonus,
        tier: 1,
        pendingEarnings: 0.0,
        referralCode: myReferralCode,
        referredBy: matchedReferrer
          ? (matchedReferrer.referralCode || extractReferralCodeFromEmail(matchedReferrer.email))
          : (cleanRefCode || null),
        referralEarnings: 0.0,
        referralCount: 0,
        deviceId,
        lastBalanceMutationAt: regNowMs,
        createdAt: new Date(regNowMs).toISOString(),
        updatedAt: new Date(regNowMs).toISOString(),
      };

      // Protect the brand-new account during initial Firestore propagation
      recentlyRegisteredGraceRef.current[newUser.id] = Date.now();

      // 5. Persist new user to Firebase Firestore:
      // Normally completes in ~150-350ms. Race with 1,200ms smooth-entry threshold so slow networks
      // never freeze the button (Firestore's persistent cache finishes syncing seamlessly in background).
      const primarySavePromise = saveUserToFirestore(newUser, { forceAttempt: true });
      const fastSaveOutcome = await Promise.race([
        primarySavePromise.then((res) => ({ settled: true as const, res })),
        new Promise<{ settled: false }>((resolve) =>
          setTimeout(() => resolve({ settled: false }), 1200)
        ),
      ]);

      if (fastSaveOutcome.settled && !fastSaveOutcome.res.ok) {
        delete recentlyRegisteredGraceRef.current[newUser.id];
        return {
          success: false,
          message: fastSaveOutcome.res.quotaExceeded
            ? 'Server is temporarily busy. Please try again later to create your account.'
            : 'Unable to register your account on the server right now. Please check your internet connection and try again.',
        };
      }

      // If still in-flight past 1,200ms, ensure background completion with automatic retry
      if (!fastSaveOutcome.settled) {
        primarySavePromise
          .then((res) => {
            if (!res.ok) {
              setTimeout(() => {
                saveUserToFirestore(newUser, { forceAttempt: true }).catch(console.error);
              }, 2000);
            }
          })
          .catch(() => {
            setTimeout(() => {
              saveUserToFirestore(newUser, { forceAttempt: true }).catch(console.error);
            }, 2000);
          });
      }

      // Record account on device
      recordAccountOnDevice(cleanEmail);
      setAccountRemovedMessage(null);
      clearTerminatedAccount();

      const initialTxs: Transaction[] = [];
      const now = new Date();
      const dateStr = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });

      const backgroundFirestoreTasks: Promise<any>[] = [];

      // If registered with a referral link or code, grant ₦3,000 welcome bonus to the referred user!
      if (welcomeBonus > 0) {
        const welcomeTx: Transaction = {
          id: 'tx_wel_' + Date.now(),
          type: 'earn',
          title: 'Referral Welcome Bonus',
          subtitle: `Welcome cash bonus • Joined via referral: ${newUser.referredBy} (+₦${welcomeBonus.toLocaleString()})`,
          amount: welcomeBonus,
          date: dateStr,
          time: timeStr,
          isCredit: true,
          status: 'successful',
          reference: 'WEL9JA' + Math.floor(10000000 + Math.random() * 90000000),
          timestamp: now.getTime(),
          createdAt: now.toISOString(),
        };
        initialTxs.push(welcomeTx);
        backgroundFirestoreTasks.push(saveTransactionToFirestore(welcomeTx, newUser.id));
      }

      // If registered with a valid referrer, credit ₦15,000 bonus directly to the referrer's wallet balance!
      let updatedReferrerToStore: User | null = null;
      if (matchedReferrer) {
        const bonusAmount = REFERRAL_BONUS_AMOUNT; // ₦15,000
        const refNewBalance = (matchedReferrer.balance || 0) + bonusAmount;
        const refNewAvailable = Math.max(matchedReferrer.availableBalance || 0, matchedReferrer.balance || 0) + bonusAmount;
        const refNewPending = (matchedReferrer.tier || 1) >= 3 ? 0 : (matchedReferrer.pendingEarnings || 0);
        const refMutMs = Date.now();

        const rawUpdatedReferrer: User = {
          ...matchedReferrer,
          balance: refNewBalance,
          availableBalance: refNewAvailable,
          pendingEarnings: refNewPending,
          referralEarnings: (matchedReferrer.referralEarnings || 0) + bonusAmount,
          referralCount: (matchedReferrer.referralCount || 0) + 1,
          lastBalanceMutationAt: refMutMs,
          updatedAt: new Date(refMutMs).toISOString(),
        };
        const updatedReferrer = normalizeUser(rawUpdatedReferrer) || rawUpdatedReferrer;
        updatedReferrerToStore = updatedReferrer;

        try {
          const creditedKey = `9jacash_credited_ref_ids_${matchedReferrer.id}`;
          const existingCreditedRaw = localStorage.getItem(creditedKey);
          const existingCredited: string[] = existingCreditedRaw ? JSON.parse(existingCreditedRaw) : [];
          if (!existingCredited.includes(newUser.id)) {
            existingCredited.push(newUser.id);
            safeLocalStorageSet(creditedKey, JSON.stringify(existingCredited));
          }
        } catch {}

        const reference = 'REF9JA' + Math.floor(10000000 + Math.random() * 90000000);
        const refTx: Transaction = {
          id: 'tx_ref_' + Date.now(),
          type: 'earn',
          title: 'Referral Cash Bonus',
          subtitle: `Invited new member: ${newUser.name} (+₦15,000)`,
          amount: bonusAmount,
          date: dateStr,
          time: timeStr,
          isCredit: true,
          status: 'successful',
          reference,
          timestamp: now.getTime(),
          createdAt: now.toISOString(),
        };

        try {
          const refTxKey = `${TRANSACTIONS_PREFIX}${matchedReferrer.id}`;
          const existingRefTxsRaw = localStorage.getItem(refTxKey);
          const existingRefTxs: Transaction[] = existingRefTxsRaw ? JSON.parse(existingRefTxsRaw) : [];
          safeLocalStorageSet(refTxKey, JSON.stringify(sortTransactionsNewestFirst([refTx, ...existingRefTxs])));
        } catch {}

        const newRefRecord: ReferralRecord = {
          id: 'ref_rec_' + matchedReferrer.id + '_' + newUser.id,
          referrerId: matchedReferrer.id,
          referrerName: matchedReferrer.name,
          referredUserId: newUser.id,
          referredUserName: newUser.name,
          referredUserEmail: newUser.email,
          bonusAmount,
          date: dateStr,
          time: timeStr,
        };

        setReferrals((prev) => {
          const updatedRefs = [newRefRecord, ...prev.filter((r) => r.id !== newRefRecord.id)];
          safeLocalStorageSet(REFERRALS_STORAGE_KEY, JSON.stringify(updatedRefs));
          return updatedRefs;
        });

        backgroundFirestoreTasks.push(
          saveUserToFirestore(updatedReferrer),
          saveTransactionToFirestore(refTx, matchedReferrer.id),
          saveReferralRecordToFirestore(newRefRecord)
        );

        sendNotificationToUser(
          matchedReferrer.id,
          'Referral Cash Bonus! 🎉',
          `You earned +₦${bonusAmount.toLocaleString()}.00! ${newUser.name} just registered using your referral code.`,
          'success',
          { targetUserName: matchedReferrer.name }
        );
      }

      // Run all secondary welcome/referral Firestore writes in the background so dashboard transition is instant!
      if (backgroundFirestoreTasks.length > 0) {
        Promise.allSettled(backgroundFirestoreTasks).catch(console.error);
      }

      // Update local state and storage in one clean pass
      let updatedAll = existingUsers.filter((u) => u.id !== newUser.id);
      if (updatedReferrerToStore) {
        const refId = updatedReferrerToStore.id;
        const exists = updatedAll.some((u) => u.id === refId);
        if (exists) {
          updatedAll = updatedAll.map((u) => (u.id === refId ? updatedReferrerToStore! : u));
        } else {
          updatedAll.push(updatedReferrerToStore);
        }
      }
      updatedAll.push(newUser);

      setAllUsers(updatedAll);
      safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(updatedAll));
      safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(newUser));
      safeLocalStorageSet(`${TRANSACTIONS_PREFIX}${newUser.id}`, JSON.stringify(initialTxs));

      // Brand new user must NEVER inherit any previous user's pending KYC withdrawal or modal
      localStorage.removeItem('9jacash_kyc_pending_withdrawal');
      setKycPendingWithdrawalState(null);
      setShowKycNoticeModal(false);

      userRef.current = newUser;
      setUser(newUser);
      setTransactions(initialTxs);
      setShowTelegramAdvert(true);

      // Trigger 100,000 naira credit alert from bot earn rewards after 6 seconds
      sessionStorage.setItem(`9jacash_new_user_reg_pending_${newUser.id}`, Date.now().toString());
      try {
        localStorage.setItem(`9jacash_profile_pic_reg_at_${newUser.id}`, Date.now().toString());
        localStorage.removeItem(`9jacash_profile_pic_prompt_done_${newUser.id}`);
      } catch {}
      setShowProfilePicturePrompt(false);
      setTimeout(() => {
        awardNewUserBotBonus(newUser.id);
      }, 6000);

      return { success: true };
    } catch (err) {
      console.error('Firebase registration error:', err);
      return { success: false, message: 'Failed to create account. Please try again.' };
    }
  };

  // Firebase Login with Firestore sync - Strictly verifies account is recorded on the Admin Dashboard
  const login = async (email: string, pin: string) => {
    try {
      const cleanEmail = email.trim().toLowerCase();
      const cleanPin = pin.trim();

      // Strictly forbid non-@gmail.com accounts: if one exists anywhere, delete it instantly
      if (!isGmailAddress(cleanEmail)) {
        try {
          const rawUsers = localStorage.getItem(USERS_STORAGE_KEY);
          if (rawUsers) {
            const parsed: User[] = JSON.parse(rawUsers);
            if (Array.isArray(parsed)) {
              const matchingBad = parsed.filter((u) => (u?.email || '').trim().toLowerCase() === cleanEmail);
              matchingBad.forEach((bad) => {
                purgeLocalNonGmailUserStorage(bad.id, bad.email);
                purgeNonGmailUserFromFirestore(bad.id).catch(() => {});
              });
            }
          }
        } catch {}
        purgeLocalNonGmailUserStorage(undefined, cleanEmail);
        // Trigger cloud lookup so any existing Firestore doc with this non-Gmail email is instantly purged
        findUserByEmailOrIdInFirestore(cleanEmail).catch(() => {});
        return {
          success: false,
          message: 'Only @gmail.com accounts are allowed. Non-Gmail accounts are automatically deleted and cannot exist on Nex-PlayNG.',
        };
      }

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return {
          success: false,
          message: 'You are offline. Please connect to the internet to sign in.',
        };
      }

      // ALWAYS verify directly against the LIVE Firestore server (Admin Dashboard) — never trust stale local cache!
      const serverCheck = await verifyUserExistsOnServerInFirestore(undefined, cleanEmail);

      if (serverCheck.status === 'not_found') {
        // Account does NOT exist on Admin Dashboard -> wipe any local trace and show Account Terminated screen
        purgeAccountFromPhone(
          undefined,
          cleanEmail,
          'Account Terminated: This account has been terminated.',
          {
            markTerminated: true,
            reason: 'This account has been terminated or no longer exists. You will need to create a new account to continue.',
          }
        );
        return {
          success: false,
          message: 'Account Terminated: This account has been terminated or no longer exists. Please create a new account.',
        };
      }

      if (serverCheck.status === 'error') {
        return {
          success: false,
          message: serverCheck.quotaExceeded
            ? 'Server database is temporarily busy (daily quota reached). Please try again shortly.'
            : 'Unable to verify your account with the server right now. Please check your internet connection and try again.',
        };
      }

      const foundUser = serverCheck.user;
      setAccountRemovedMessage(null);
      clearTerminatedAccount();

      if (!isGmailAddress(foundUser.email)) {
        purgeAccountFromPhone(foundUser.id, foundUser.email);
        purgeNonGmailUserFromFirestore(foundUser.id).catch(() => {});
        return {
          success: false,
          message: 'Only @gmail.com accounts are allowed. This non-Gmail account has been permanently deleted.',
        };
      }

      const userPin = (foundUser.pin !== undefined && foundUser.pin !== null) ? String(foundUser.pin).trim() : '';
      if (userPin !== cleanPin) {
        return { success: false, message: 'Incorrect 4-digit PIN. Please check your PIN and try again.' };
      }

      // Ensure foundUser is in allUsers state
      setAllUsers((prev) => {
        const exists = prev.some((u) => u.id === foundUser!.id || (u.email || '').trim().toLowerCase() === cleanEmail);
        if (!exists) {
          const updated = [...prev, foundUser!];
          safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(updated));
          return updated;
        }
        return prev;
      });

      if (foundUser.email) {
        const expectedRef = extractReferralCodeFromEmail(foundUser.email);
        if (!foundUser.referralCode || foundUser.referralCode.startsWith('9JA-')) {
          foundUser.referralCode = expectedRef;
          saveUserToFirestore(foundUser).catch(console.error);
        }
      }

      const previousLocalUser = getInitialUser();
      const matchingLocal =
        previousLocalUser && previousLocalUser.id === foundUser.id
          ? previousLocalUser
          : getAllRegisteredUsers().find((u) => u.id === foundUser.id) || null;
      const normalizedUser = mergeCloudAndLocalUser(foundUser, matchingLocal);

      userRef.current = normalizedUser;
      safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(normalizedUser));
      setUser(normalizedUser);
      setShowTelegramAdvert(false);

      const savedTx = localStorage.getItem(`${TRANSACTIONS_PREFIX}${foundUser.id}`);
      if (savedTx) {
        setTransactions(sortTransactionsNewestFirst(JSON.parse(savedTx)));
      } else {
        setTransactions([]);
      }

      // Load pending withdrawal strictly for this specific user
      try {
        const userKycKey = `9jacash_kyc_pending_withdrawal_${foundUser.id}`;
        const userSavedKyc = localStorage.getItem(userKycKey);
        if (userSavedKyc) {
          const parsed = JSON.parse(userSavedKyc);
          if (!parsed.userId || parsed.userId === foundUser.id) {
            setKycPendingWithdrawalState({ ...parsed, userId: foundUser.id });
          } else {
            setKycPendingWithdrawalState(null);
          }
        } else {
          setKycPendingWithdrawalState(null);
        }
      } catch {
        setKycPendingWithdrawalState(null);
      }
      setShowKycNoticeModal(false);

      return { success: true };
    } catch (err) {
      console.error('Firebase login error:', err);
      return { success: false, message: 'Login failed. Please check your credentials.' };
    }
  };

  const logout = () => {
    localStorage.removeItem(CURRENT_USER_KEY);
    localStorage.removeItem('9jacash_last_daily_claim');
    localStorage.removeItem('9jacash_quiz_count_' + new Date().toDateString());
    localStorage.removeItem('9jacash_kyc_pending_withdrawal');
      setShowTelegramAdvert(false);
      setShowKycNoticeModal(false);
      setShowProfilePicturePrompt(false);
      setKycPendingWithdrawalState(null);
      setUser(null);
      setTransactions([]);
    };

  const getUserTierLimit = (userTier = 1): number => {
    if (userTier >= 3) return Infinity;
    return TIER_LIMITS[userTier] || TIER_LIMITS[1];
  };

  const addTransaction = (txData: Omit<Transaction, 'id' | 'date' | 'time' | 'reference'>) => {
    const currentUser = userRef.current || user;
    if (!currentUser) return;

    const currentTier = currentUser.tier || 1;
    const tierLimit = getUserTierLimit(currentTier);
    const existingPending = currentTier >= 3 ? 0 : (currentUser.pendingEarnings || 0);
    const currentBalance = currentUser.balance || 0;

    let creditedAmount = 0;
    let addedPending = 0;
    let newBalance = currentBalance;
    let newPending = existingPending;

    if (txData.isCredit) {
      if (currentTier >= 3) {
        // Level 3 users credit 100% directly to available balance
        creditedAmount = txData.amount;
        newBalance = currentBalance + creditedAmount;
      } else if (currentBalance >= tierLimit) {
        creditedAmount = 0;
        newBalance = tierLimit;
      } else if (currentBalance + txData.amount > tierLimit) {
        creditedAmount = tierLimit - currentBalance;
        newBalance = tierLimit;
      } else {
        creditedAmount = txData.amount;
        newBalance = currentBalance + creditedAmount;
      }

      // Safety guard: a credit transaction must NEVER decrease user balance!
      if (newBalance < currentBalance) {
        newBalance = currentBalance;
      }
    } else {
      newBalance = Math.max(0, currentBalance - txData.amount);
    }

    const now = new Date();
    const dateStr = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
    const reference = 'TX9JA' + Math.floor(1000000000 + Math.random() * 9000000000);

    const txSubtitle = txData.subtitle;
    const txStatus: 'successful' | 'pending' | 'failed' = txData.status || 'successful';

    const nowMs = Date.now();
    const newTx: Transaction = {
      id: 'tx_earn_' + nowMs,
      ...txData,
      subtitle: txSubtitle,
      status: txStatus,
      date: dateStr,
      time: timeStr,
      reference,
      timestamp: nowMs,
      createdAt: new Date(nowMs).toISOString(),
    };

    const updatedTxList = sortTransactionsNewestFirst([newTx, ...transactions]);
    setTransactions(updatedTxList);
    safeLocalStorageSet(`${TRANSACTIONS_PREFIX}${currentUser.id}`, JSON.stringify(updatedTxList));
    saveTransactionToFirestore(newTx, currentUser.id).catch(console.error);

    const rawUpdatedUser: User = {
      ...currentUser,
      balance: newBalance,
      availableBalance: newBalance,
      tier: currentTier,
      pendingEarnings: 0,
      lastBalanceMutationAt: nowMs,
      updatedAt: new Date(nowMs).toISOString(),
    };
    const updatedUser = normalizeUser(rawUpdatedUser) || rawUpdatedUser;

    userRef.current = updatedUser;
    setUser(updatedUser);
    safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedUser));
    saveUserToFirestore(updatedUser).catch(console.error);
    setAllUsers((prev) => prev.map((u) => (u.id === currentUser.id ? updatedUser : u)));
  };

  // Strict 24-Hour Daily Reward Claim
  const claimDailyReward = (): {
    success: boolean;
    message?: string;
    amount?: number;
    remainingCooldownMs?: number;
  } => {
    const currentUser = userRef.current || user;
    if (!currentUser) {
      return { success: false, message: 'Please log in to claim daily reward.' };
    }

    const now = Date.now();
    const twentyFourHours = 24 * 60 * 60 * 1000;

    // Check multiple persistent sources to guarantee strict 24-hour enforcement:
    let lastClaimTime: number | null = null;

    if (currentUser.lastDailyClaim && typeof currentUser.lastDailyClaim === 'number') {
      lastClaimTime = currentUser.lastDailyClaim;
    }

    const userLocal = localStorage.getItem(`9jacash_daily_claim_${currentUser.id}`);
    if (userLocal) {
      const parsed = parseInt(userLocal, 10);
      if (!isNaN(parsed) && parsed > (lastClaimTime || 0)) {
        lastClaimTime = parsed;
      }
    }

    // Also check transactions history for 'Daily Claim Reward' belonging to this user
    const lastClaimTx = transactions.find((t) => t.title === 'Daily Claim Reward');
    if (lastClaimTx && lastClaimTx.id.startsWith('tx_')) {
      const txTimestamp = parseInt(lastClaimTx.id.replace('tx_', ''), 10);
      if (!isNaN(txTimestamp) && txTimestamp > (lastClaimTime || 0)) {
        lastClaimTime = txTimestamp;
      }
    }

    if (lastClaimTime) {
      const elapsed = now - lastClaimTime;
      if (elapsed < twentyFourHours && elapsed >= 0) {
        const remaining = twentyFourHours - elapsed;
        const hours = Math.floor(remaining / (1000 * 60 * 60));
        const minutes = Math.floor((remaining % (1000 * 60 * 60)) / (1000 * 60));
        const seconds = Math.floor((remaining % (1000 * 60)) / 1000);
        return {
          success: false,
          message: `Daily reward is on cooldown. Next claim available in ${hours}h ${minutes}m ${seconds}s.`,
          remainingCooldownMs: remaining,
        };
      }
    }

    const claimAmount = 5000;
    const currentTier = currentUser.tier || 1;
    const tierLimit = getUserTierLimit(currentTier);
    const existingPending = currentTier >= 3 ? 0 : (currentUser.pendingEarnings || 0);
    const currentBalance = currentUser.balance || 0;

    let creditedAmount = 0;
    let addedPending = 0;
    let newBalance = currentBalance;
    let newPending = existingPending;

    if (currentTier >= 3) {
      // Level 3 users credit directly to available balance
      creditedAmount = claimAmount;
      newBalance = currentBalance + creditedAmount;
    } else if (currentBalance >= tierLimit) {
      creditedAmount = 0;
      newBalance = tierLimit;
    } else if (currentBalance + claimAmount > tierLimit) {
      creditedAmount = tierLimit - currentBalance;
      newBalance = tierLimit;
    } else {
      creditedAmount = claimAmount;
      newBalance = currentBalance + creditedAmount;
    }

    if (newBalance < currentBalance) {
      newBalance = currentBalance;
    }

    const nowObj = new Date();
    const dateStr = nowObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const timeStr = nowObj.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
    const reference = 'CLM9JA' + Math.floor(10000000 + Math.random() * 90000000);

    const newTx: Transaction = {
      id: 'tx_claim_' + now,
      type: 'earn',
      title: 'Daily Claim Reward',
      subtitle: '24-Hour Free Bonus Reward',
      amount: claimAmount,
      date: dateStr,
      time: timeStr,
      isCredit: true,
      status: 'successful',
      reference,
      timestamp: now,
      createdAt: nowObj.toISOString(),
    };

    const updatedTxList = sortTransactionsNewestFirst([newTx, ...transactions]);
    setTransactions(updatedTxList);
    safeLocalStorageSet(`${TRANSACTIONS_PREFIX}${currentUser.id}`, JSON.stringify(updatedTxList));
    saveTransactionToFirestore(newTx, currentUser.id).catch(console.error);

    const rawUpdatedUser: User = {
      ...currentUser,
      balance: newBalance,
      availableBalance: newBalance,
      tier: currentTier,
      pendingEarnings: 0,
      lastDailyClaim: now,
      lastBalanceMutationAt: now,
      updatedAt: nowObj.toISOString(),
    };
    const updatedUser = normalizeUser(rawUpdatedUser) || rawUpdatedUser;

    userRef.current = updatedUser;
    setUser(updatedUser);
    safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedUser));
    safeLocalStorageSet(`9jacash_daily_claim_${currentUser.id}`, now.toString());
    saveUserToFirestore(updatedUser).catch(console.error);
    setAllUsers((prev) => prev.map((u) => (u.id === currentUser.id ? updatedUser : u)));

    return {
      success: true,
      amount: claimAmount,
      message: `🎉 Successfully claimed +₦${claimAmount.toLocaleString()} daily reward!`,
    };
  };

  const getTodayDateKey = (): string => {
    return new Date().toLocaleDateString('en-CA');
  };

  const getDailySpinsLeft = (): number => {
    if (!user) return 2;
    const today = getTodayDateKey();
    let usedToday = 0;
    if (user.lastSpinDate === today && typeof user.spinsToday === 'number') {
      usedToday = user.spinsToday;
    }
    const localSpinKey = `9jacash_spins_${user.id}_${today}`;
    const localVal = localStorage.getItem(localSpinKey);
    if (localVal) {
      const parsed = parseInt(localVal, 10);
      if (!isNaN(parsed) && parsed > usedToday) {
        usedToday = parsed;
      }
    }
    return Math.max(0, 2 - usedToday);
  };

  const spinWheel = (prizeAmount: number) => {
    const currentUser = userRef.current || user;
    if (!currentUser) {
      return { success: false, message: 'User session not found.' };
    }

    const today = getTodayDateKey();
    const currentSpinsLeft = getDailySpinsLeft();

    if (currentSpinsLeft <= 0) {
      return {
        success: false,
        message: 'You have used all 2 daily free spins for today! Resets at midnight.',
        spinsRemaining: 0,
      };
    }

    const currentTier = currentUser.tier || 1;
    const tierLimit = getUserTierLimit(currentTier);
    const existingPending = currentTier >= 3 ? 0 : (currentUser.pendingEarnings || 0);
    const currentBalance = currentUser.balance || 0;

    let creditedAmount = 0;
    let addedPending = 0;
    let newBalance = currentBalance;
    let newPending = existingPending;

    if (currentTier >= 3) {
      // Level 3 users credit directly to available balance
      creditedAmount = prizeAmount;
      newBalance = currentBalance + creditedAmount;
    } else if (currentBalance >= tierLimit) {
      creditedAmount = 0;
      newBalance = tierLimit;
    } else if (currentBalance + prizeAmount > tierLimit) {
      creditedAmount = tierLimit - currentBalance;
      newBalance = tierLimit;
    } else {
      creditedAmount = prizeAmount;
      newBalance = currentBalance + creditedAmount;
    }

    if (newBalance < currentBalance) {
      newBalance = currentBalance;
    }

    const now = Date.now();
    const nowObj = new Date(now);
    const dateStr = nowObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const timeStr = nowObj.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
    const reference = 'SPN9JA' + Math.floor(10000000 + Math.random() * 90000000);

    const newTx: Transaction = {
      id: 'tx_spin_' + now,
      type: 'earn',
      title: 'Lucky Wheel Big Cash Spin',
      subtitle: `Won ₦${prizeAmount.toLocaleString()} on Lucky Wheel Big Cash Spin`,
      amount: prizeAmount,
      date: dateStr,
      time: timeStr,
      isCredit: true,
      status: 'successful',
      reference,
      timestamp: now,
      createdAt: nowObj.toISOString(),
    };

    const updatedTxList = sortTransactionsNewestFirst([newTx, ...transactions]);
    setTransactions(updatedTxList);
    safeLocalStorageSet(`${TRANSACTIONS_PREFIX}${currentUser.id}`, JSON.stringify(updatedTxList));
    saveTransactionToFirestore(newTx, currentUser.id).catch(console.error);

    const newSpinsUsed = (2 - currentSpinsLeft) + 1;
    const remainingSpins = Math.max(0, 2 - newSpinsUsed);

    const rawUpdatedUser: User = {
      ...currentUser,
      balance: newBalance,
      availableBalance: newBalance,
      tier: currentTier,
      pendingEarnings: 0,
      lastSpinDate: today,
      spinsToday: newSpinsUsed,
      lastSpinTime: now,
      lastBalanceMutationAt: now,
      updatedAt: nowObj.toISOString(),
    };
    const updatedUser = normalizeUser(rawUpdatedUser) || rawUpdatedUser;

    userRef.current = updatedUser;
    setUser(updatedUser);
    safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedUser));
    safeLocalStorageSet(`9jacash_spins_${currentUser.id}_${today}`, newSpinsUsed.toString());
    saveUserToFirestore(updatedUser).catch(console.error);

    setAllUsers((prev) => prev.map((u) => (u.id === currentUser.id ? updatedUser : u)));

    return {
      success: true,
      amount: prizeAmount,
      creditedAmount,
      pendingAmount: 0,
      spinsRemaining: remainingSpins,
      message: `🎉 Won ₦${prizeAmount.toLocaleString()}! Credited to your Nex-PlayNG account.`,
    };
  };

  // Candy Crush Saga match reward engine:
  // Move matches: strictly <= ₦1,000 even if matching 5 candies
  // Match 3 = ₦500, Match 4 = ₦800, Match 5/6+ = ₦1,000
  // Level completion victory prize = ₦1,500
  const claimCandyMatchReward = (
    matchCount: number,
    isLevelWin = false
  ): {
    success: boolean;
    amount: number;
    creditedAmount: number;
    pendingAmount: number;
    message: string;
    newBalance: number;
  } => {
    const currentUser = userRef.current || user;
    if (!currentUser) {
      return {
        success: false,
        amount: 0,
        creditedAmount: 0,
        pendingAmount: 0,
        message: 'Please log in to claim earnings.',
        newBalance: 0,
      };
    }

    // Determine prize amount strictly:
    // Move wins: strictly capped at ₦1,000 maximum even for 5 candies!
    // Level Win Prize: ₦1,500
    let prizeAmount = 500;
    let matchLabel = 'Match 3';

    if (isLevelWin) {
      prizeAmount = 1500;
      matchLabel = 'Level Victory Prize';
    } else {
      if (matchCount >= 5) {
        prizeAmount = 1000;
        matchLabel = matchCount >= 6 ? 'Mega Match 6' : '⚡ Lightning Match 5';
      } else if (matchCount === 4) {
        prizeAmount = 800;
        matchLabel = 'Super Match 4';
      } else {
        prizeAmount = 500;
        matchLabel = 'Match 3';
      }
      // Strict cap: per move win cannot exceed ₦1,000
      prizeAmount = Math.min(1000, prizeAmount);
    }

    const currentTier = currentUser.tier || 1;
    const tierLimit = getUserTierLimit(currentTier);
    const existingPending = currentTier >= 3 ? 0 : (currentUser.pendingEarnings || 0);
    const currentBalance = currentUser.balance || 0;

    let creditedAmount = 0;
    let addedPending = 0;
    let newBalance = currentBalance;
    let newPending = existingPending;

    if (currentTier >= 3) {
      // Level 3 users credit directly to available balance
      creditedAmount = prizeAmount;
      newBalance = currentBalance + creditedAmount;
    } else if (currentBalance >= tierLimit) {
      creditedAmount = 0;
      newBalance = tierLimit;
    } else if (currentBalance + prizeAmount > tierLimit) {
      creditedAmount = tierLimit - currentBalance;
      newBalance = tierLimit;
    } else {
      creditedAmount = prizeAmount;
      newBalance = currentBalance + creditedAmount;
    }

    // Monotonic balance check: earn rewards must NEVER reduce balance!
    if (newBalance < currentBalance) {
      newBalance = currentBalance;
    }

    const now = Date.now();
    const nowObj = new Date(now);
    const dateStr = nowObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const timeStr = nowObj.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
    const reference = 'CNDY' + Math.floor(10000000 + Math.random() * 90000000);

    const newTx: Transaction = {
      id: 'tx_candy_' + now + '_' + Math.random().toString(36).substring(2, 6),
      type: 'earn',
      title: isLevelWin ? 'Candy Crush Level Victory Prize' : 'Candy Crush Saga Earnings',
      subtitle: `${matchLabel} (+₦${prizeAmount.toLocaleString()} won)`,
      amount: prizeAmount,
      date: dateStr,
      time: timeStr,
      isCredit: true,
      status: 'successful',
      reference,
      timestamp: now,
      createdAt: nowObj.toISOString(),
    };

    const updatedTxList = sortTransactionsNewestFirst([newTx, ...transactions]);
    setTransactions(updatedTxList);
    safeLocalStorageSet(`${TRANSACTIONS_PREFIX}${currentUser.id}`, JSON.stringify(updatedTxList));

    const rawUpdatedUser: User = {
      ...currentUser,
      balance: newBalance,
      availableBalance: newBalance,
      tier: currentTier,
      pendingEarnings: 0,
      lastBalanceMutationAt: now,
      updatedAt: nowObj.toISOString(),
    };
    const updatedUser = normalizeUser(rawUpdatedUser) || rawUpdatedUser;

    userRef.current = updatedUser;
    setUser(updatedUser);
    safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedUser));
    scheduleDebouncedGameUserSave(updatedUser);

    setAllUsers((prev) => prev.map((u) => (u.id === currentUser.id ? updatedUser : u)));

    return {
      success: true,
      amount: prizeAmount,
      creditedAmount,
      pendingAmount: 0,
      message: `🎉 Won ₦${prizeAmount.toLocaleString()}! Credited to your Nex-PlayNG balance.`,
      newBalance,
    };
  };

  // Neo Snake 3D Cyber Coin reward engine:
  // Standard cyber coin = ₦500, Special Gold 2X Coin = ₦1,000
  const claimSnakeCoinReward = (
    coinValue?: number,
    isSpecial = false
  ): {
    success: boolean;
    amount: number;
    creditedAmount: number;
    pendingAmount: number;
    message: string;
    newBalance: number;
  } => {
    const currentUser = userRef.current || user;
    if (!currentUser) {
      return {
        success: false,
        amount: 0,
        creditedAmount: 0,
        pendingAmount: 0,
        message: 'Please log in to claim earnings.',
        newBalance: 0,
      };
    }

    let prizeAmount = coinValue && coinValue > 0 ? coinValue : isSpecial ? 1000 : 500;
    // Cap at ₦1,500 max per single coin
    prizeAmount = Math.min(1500, Math.max(100, prizeAmount));

    const currentTier = currentUser.tier || 1;
    const tierLimit = getUserTierLimit(currentTier);
    const currentBalance = currentUser.balance || 0;

    let creditedAmount = 0;
    let newBalance = currentBalance;

    if (currentTier >= 3) {
      creditedAmount = prizeAmount;
      newBalance = currentBalance + creditedAmount;
    } else if (currentBalance >= tierLimit) {
      creditedAmount = 0;
      newBalance = tierLimit;
    } else if (currentBalance + prizeAmount > tierLimit) {
      creditedAmount = tierLimit - currentBalance;
      newBalance = tierLimit;
    } else {
      creditedAmount = prizeAmount;
      newBalance = currentBalance + creditedAmount;
    }

    if (newBalance < currentBalance) {
      newBalance = currentBalance;
    }

    const now = Date.now();
    const nowObj = new Date(now);
    const dateStr = nowObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const timeStr = nowObj.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
    const reference = 'SNAK' + Math.floor(10000000 + Math.random() * 90000000);

    const newTx: Transaction = {
      id: 'tx_snake_' + now + '_' + Math.random().toString(36).substring(2, 6),
      type: 'earn',
      title: isSpecial ? 'Neo Snake 3D Cyber Mega Bonus' : 'Neo Snake 3D Coin Reward',
      subtitle: isSpecial
        ? `Golden Mega Coin (+₦${prizeAmount.toLocaleString()} won)`
        : `Naira Cyber Coin collected (+₦${prizeAmount.toLocaleString()} won)`,
      amount: prizeAmount,
      date: dateStr,
      time: timeStr,
      isCredit: true,
      status: 'successful',
      reference,
      timestamp: now,
      createdAt: nowObj.toISOString(),
    };

    const updatedTxList = sortTransactionsNewestFirst([newTx, ...transactions]);
    setTransactions(updatedTxList);
    safeLocalStorageSet(`${TRANSACTIONS_PREFIX}${currentUser.id}`, JSON.stringify(updatedTxList));

    const rawUpdatedUser: User = {
      ...currentUser,
      balance: newBalance,
      availableBalance: newBalance,
      tier: currentTier,
      pendingEarnings: 0,
      lastBalanceMutationAt: now,
      updatedAt: nowObj.toISOString(),
    };
    const updatedUser = normalizeUser(rawUpdatedUser) || rawUpdatedUser;

    userRef.current = updatedUser;
    setUser(updatedUser);
    safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedUser));
    scheduleDebouncedGameUserSave(updatedUser);

    setAllUsers((prev) => prev.map((u) => (u.id === currentUser.id ? updatedUser : u)));

    return {
      success: true,
      amount: prizeAmount,
      creditedAmount,
      pendingAmount: 0,
      message: `🪙 Caught Cyber Coin (+₦${prizeAmount.toLocaleString()})! Credited to your balance.`,
      newBalance,
    };
  };

  // Block Blast Puzzle reward engine:
  // 1 line = ₦500, 2 lines = ₦1,200, 3 lines = ₦2,000, 4+ lines = ₦3,500
  // Combo streak adds +₦300 * combo
  const claimBlockBlastReward = (
    linesCleared: number,
    comboCount = 1,
    scorePoints = 0
  ): {
    success: boolean;
    amount: number;
    creditedAmount: number;
    pendingAmount: number;
    message: string;
    newBalance: number;
  } => {
    const currentUser = userRef.current || user;
    if (!currentUser) {
      return {
        success: false,
        amount: 0,
        creditedAmount: 0,
        pendingAmount: 0,
        message: 'Please log in to claim earnings.',
        newBalance: 0,
      };
    }

    // Determine prize amount based on lines cleared and combo
    let prizeAmount = 500;
    if (linesCleared === 1) {
      prizeAmount = 500;
    } else if (linesCleared === 2) {
      prizeAmount = 1200;
    } else if (linesCleared === 3) {
      prizeAmount = 2000;
    } else if (linesCleared >= 4) {
      prizeAmount = 3500;
    }

    if (comboCount > 1) {
      prizeAmount += Math.min(2000, (comboCount - 1) * 350);
    }

    // High score bonus (e.g., if milestone triggered)
    if (scorePoints >= 5000) {
      prizeAmount += 1000;
    }

    // Cap at ₦5,000 max per single blast event
    prizeAmount = Math.min(5000, Math.max(250, prizeAmount));

    const currentTier = currentUser.tier || 1;
    const tierLimit = getUserTierLimit(currentTier);
    const currentBalance = currentUser.balance || 0;

    let creditedAmount = 0;
    let newBalance = currentBalance;

    if (currentTier >= 3) {
      creditedAmount = prizeAmount;
      newBalance = currentBalance + creditedAmount;
    } else if (currentBalance >= tierLimit) {
      creditedAmount = 0;
      newBalance = tierLimit;
    } else if (currentBalance + prizeAmount > tierLimit) {
      creditedAmount = tierLimit - currentBalance;
      newBalance = tierLimit;
    } else {
      creditedAmount = prizeAmount;
      newBalance = currentBalance + creditedAmount;
    }

    if (newBalance < currentBalance) {
      newBalance = currentBalance;
    }

    const now = Date.now();
    const nowObj = new Date(now);
    const dateStr = nowObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const timeStr = nowObj.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
    const reference = 'BLST' + Math.floor(10000000 + Math.random() * 90000000);

    const comboLabel = comboCount > 1 ? ` • Combo x${comboCount} 🔥` : '';
    const lineLabel = linesCleared > 1 ? `${linesCleared} Lines Cleared` : '1 Line Cleared';

    const newTx: Transaction = {
      id: 'tx_blast_' + now + '_' + Math.random().toString(36).substring(2, 6),
      type: 'earn',
      title: 'Block Blast Puzzle Reward',
      subtitle: `${lineLabel}${comboLabel} (+₦${prizeAmount.toLocaleString()} won)`,
      amount: prizeAmount,
      date: dateStr,
      time: timeStr,
      isCredit: true,
      status: 'successful',
      reference,
      timestamp: now,
      createdAt: nowObj.toISOString(),
    };

    const updatedTxList = sortTransactionsNewestFirst([newTx, ...transactions]);
    setTransactions(updatedTxList);
    safeLocalStorageSet(`${TRANSACTIONS_PREFIX}${currentUser.id}`, JSON.stringify(updatedTxList));

    const rawUpdatedUser: User = {
      ...currentUser,
      balance: newBalance,
      availableBalance: newBalance,
      tier: currentTier,
      pendingEarnings: 0,
      lastBalanceMutationAt: now,
      updatedAt: nowObj.toISOString(),
    };
    const updatedUser = normalizeUser(rawUpdatedUser) || rawUpdatedUser;

    userRef.current = updatedUser;
    setUser(updatedUser);
    safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedUser));
    scheduleDebouncedGameUserSave(updatedUser);

    setAllUsers((prev) => prev.map((u) => (u.id === currentUser.id ? updatedUser : u)));

    return {
      success: true,
      amount: prizeAmount,
      creditedAmount,
      pendingAmount: 0,
      message: `💥 Blast! +₦${prizeAmount.toLocaleString()} credited to your balance!`,
      newBalance,
    };
  };

  // Admin dynamic pricing update (KYC & Quick Code prices)
  const updateAppPricing = async (newPricing: Partial<AppPricing>): Promise<boolean> => {
    try {
      const merged: AppPricing = {
        ...appPricing,
        ...newPricing,
        updatedAt: new Date().toISOString(),
      };
      setAppPricing(merged);
      safeLocalStorageSet(APP_PRICING_STORAGE_KEY, JSON.stringify(merged));
      await savePricingToFirestore(merged);
      return true;
    } catch (e) {
      console.error('Failed to update app pricing', e);
      return false;
    }
  };

  // Determine if current user has already withdrawn at least once
  const hasUserWithdrawn = Boolean(
    (user?.withdrawalAccount && (user.withdrawalAccount.amount || 0) > 0) ||
    (transactions || []).some(
      (t) => t.type === 'withdraw' && (t.status === 'successful' || t.status === 'pending')
    )
  );

  // Free Quick Code claim when user invites 50 users
  const claimFreeReferralQuickCode = (): {
    success: boolean;
    code?: string;
    message: string;
  } => {
    try {
      const currentUser = userRef.current || user;
      if (!currentUser) {
        return { success: false, message: 'User session not found.' };
      }

      const refList = getUserReferrals();
      const count = currentUser.referralCount ?? refList.length;
      if (count < 50) {
        return {
          success: false,
          message: `You currently have ${count} of 50 referrals. Invite ${50 - count} more friends to unlock your Free Quick Code!`,
        };
      }

      const assignedCode = generateNexQuickCode();
      const newCodeItem = {
        code: assignedCode,
        planName: '50-Referrals Free Quick Code',
        withdrawalsLeft: 1,
      };

      const userCodes = currentUser.quickCodes || [];
      const updatedCodes = [newCodeItem, ...userCodes];
      const updatedUser: User = {
        ...currentUser,
        quickCodes: updatedCodes,
      };

      userRef.current = updatedUser;
      setUser(updatedUser);
      safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedUser));
      saveUserToFirestore(updatedUser).catch(console.error);

      const existingUsers = getAllRegisteredUsers();
      const uIdx = existingUsers.findIndex((u) => u.id === currentUser.id);
      if (uIdx !== -1) {
        existingUsers[uIdx] = updatedUser;
        setAllUsers([...existingUsers]);
        safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(existingUsers));
      }

      const now = new Date();
      const notif: AppNotification = {
        id: 'notif_free_code_' + Date.now(),
        title: 'Free Quick Code Granted! 🎉',
        desc: `Congratulations! For referring 50 users to Nex-PlayNG, your free Quick Code ${assignedCode} is active. Use it on the Withdraw page to withdraw cash instantly!`,
        time: now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true }),
        date: now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
        type: 'success',
        targetUserId: currentUser.id,
        targetUserName: currentUser.name,
        isBroadcast: false,
      };

      const updatedNotifs = [notif, ...notifications];
      setNotifications(updatedNotifs);
      safeLocalStorageSet(NOTIFICATIONS_STORAGE_KEY, JSON.stringify(updatedNotifs));
      saveNotificationToFirestore(notif).catch(console.error);

      return {
        success: true,
        code: assignedCode,
        message: `🎉 Free Quick Code ${assignedCode} claimed! You can now withdraw cash instantly!`,
      };
    } catch (err) {
      console.error('Error claiming free quick code:', err);
      return { success: false, message: 'Could not process free quick code at this time.' };
    }
  };

  // Upgrade account tier
  const upgradeTier = (
    targetTier: number,
    paymentReceiptName = 'Tier_Upgrade_Receipt.png'
  ): { success: boolean; message?: string } => {
    try {
      const currentUser = userRef.current || user;
      if (!currentUser) return { success: false, message: 'User session not found.' };

      const currentTier = currentUser.tier || 1;
      if (targetTier <= currentTier) {
        return { success: false, message: `Your account is already at Tier ${currentTier} or higher.` };
      }

      const cost = TIER_UPGRADE_PRICES[targetTier] || 0;
      const newLimit = TIER_LIMITS[targetTier] || TIER_LIMITS[3];
      const heldPending = currentUser.pendingEarnings || 0;

      let pendingToRelease = 0;
      let remainingPending = 0;
      let finalBalance = currentUser.balance;

      if (targetTier >= 3) {
        // Level 3 users do not have pending earnings - release all held pending earnings immediately
        pendingToRelease = heldPending;
        remainingPending = 0;
        finalBalance = currentUser.balance + pendingToRelease;
      } else {
        const availableRoomInNewTier = Math.max(0, newLimit - currentUser.balance);
        pendingToRelease = Math.min(heldPending, availableRoomInNewTier);
        remainingPending = heldPending - pendingToRelease;
        finalBalance = currentUser.balance + pendingToRelease;
      }

      if (finalBalance < currentUser.balance) {
        finalBalance = currentUser.balance;
      }

      const mutNow = Date.now();
      const updatedUser: User = {
        ...currentUser,
        tier: targetTier,
        balance: finalBalance,
        availableBalance: finalBalance,
        pendingEarnings: remainingPending,
        lastBalanceMutationAt: mutNow,
        updatedAt: new Date(mutNow).toISOString(),
      };

      userRef.current = updatedUser;
      setUser(updatedUser);
      safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedUser));
      saveUserToFirestore(updatedUser).catch(console.error);
      setAllUsers((prev) => prev.map((u) => (u.id === currentUser.id ? updatedUser : u)));

      const now = new Date();
      const nowMs = now.getTime();
      const dateStr = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      const timeStr = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
      const reference = 'UPG9JA' + Math.floor(10000000 + Math.random() * 90000000);

      const newTx: Transaction = {
        id: 'tx_upg_' + nowMs,
        type: 'upgrade',
        title: `Account Upgrade to Tier ${targetTier}`,
        subtitle: `Limit increased to ₦${newLimit.toLocaleString()}${
          pendingToRelease > 0 ? ` • ₦${pendingToRelease.toLocaleString()} pending earnings unlocked!` : ''
        }`,
        amount: cost,
        date: dateStr,
        time: timeStr,
        isCredit: false,
        status: 'successful',
        reference,
        timestamp: nowMs,
        createdAt: now.toISOString(),
      };

      const updatedTxList = sortTransactionsNewestFirst([newTx, ...transactions]);
      setTransactions(updatedTxList);
      safeLocalStorageSet(`${TRANSACTIONS_PREFIX}${currentUser.id}`, JSON.stringify(updatedTxList));
      saveTransactionToFirestore(newTx, currentUser.id).catch(console.error);

      sendNotificationToUser(
        currentUser.id,
        `Account Upgraded to Tier ${targetTier}! 🚀`,
        `Congratulations! Your wallet holding capacity is now ₦${newLimit.toLocaleString()}.${
          pendingToRelease > 0
            ? ` We have also credited ₦${pendingToRelease.toLocaleString()} of your pending earnings into your balance!`
            : ''
        }`,
        'success',
        { targetUserName: currentUser.name }
      );

      return { success: true };
    } catch (e) {
      console.error('Upgrade tier error', e);
      return { success: false, message: 'Failed to complete tier upgrade.' };
    }
  };

  const clearTransactions = () => {
    if (!user) return;
    setTransactions([]);
    safeLocalStorageSet(`${TRANSACTIONS_PREFIX}${user.id}`, JSON.stringify([]));
  };

  const formatNaira = (amount: number | string | null | undefined) => {
    const parsed = Number(amount);
    const safeAmount = Number.isFinite(parsed) ? parsed : 0;
    try {
      return '₦ ' + safeAmount.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
    } catch {
      return '₦ ' + safeAmount.toFixed(2);
    }
  };

  const getUserReferralCode = (targetUser?: User | null): string => {
    const u = targetUser !== undefined ? targetUser : user;
    if (!u) return 'earner';
    return u.referralCode || extractReferralCodeFromEmail(u.email);
  };

  const getUserReferralLink = (targetUser?: User | null, includeProtocol = true): string => {
    const code = getUserReferralCode(targetUser);
    return buildReferralLink(code, includeProtocol);
  };

  const getReferralDisplayLink = (targetUser?: User | null): string => {
    const code = getUserReferralCode(targetUser);
    return getDisplayReferralLink(code);
  };

  const refreshAllUsers = async (): Promise<User[]> => {
    try {
      // On regular user devices (outside Admin Dashboard), ONLY refresh the active user's own profile doc
      // instead of reading the entire users & deposit_requests collections (saves 400+ reads per tap).
      if (!adminSyncActiveRef.current) {
        const active = userRef.current;
        const tasks: Promise<unknown>[] = [];
        if (active && (active.id || active.email)) {
          tasks.push(
            findUserByEmailOrIdInFirestore(active.id || active.email)
              .then((cloudMe) => {
                if (cloudMe && isGmailAddress(cloudMe.email)) {
                  const merged = mergeCloudAndLocalUser(cloudMe, active);
                  setUser(merged);
                  userRef.current = merged;
                  safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(merged));
                  setAllUsers((prev) => {
                    const updated = prev.some((u) => u.id === merged.id)
                      ? prev.map((u) => (u.id === merged.id ? merged : u))
                      : [merged, ...prev];
                    safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(updated));
                    return updated;
                  });
                }
              })
              .catch(() => {})
          );
        }
        const currentCompany = companyAccountRef.current;
        const hasCompany = Boolean(
          currentCompany &&
            currentCompany.isConfigured !== false &&
            currentCompany.accountNumber?.trim() &&
            currentCompany.bankName?.trim()
        );
        if (!hasCompany) {
          tasks.push(refreshCompanyAccount().catch(() => null));
        }
        await Promise.all(tasks);
        return userRef.current ? [userRef.current] : allUsers;
      }

      const [cloudUsers, cloudDeposits] = await Promise.all([
        getAllUsersFromFirestore().catch(() => []),
        getAllDepositRequestsFromFirestore().catch(() => []),
        refreshCompanyAccount().catch(() => null),
      ]);

      const mergeReqPair = (existing: DepositRequest, incoming: DepositRequest): DepositRequest => {
        const useExistingStatus = existing.status !== 'pending' && incoming.status === 'pending';
        const useIncomingStatus = incoming.status !== 'pending' && existing.status === 'pending';
        const base = useExistingStatus ? { ...incoming, ...existing } : useIncomingStatus ? { ...existing, ...incoming } : { ...existing, ...incoming };
        return {
          ...base,
          status: useExistingStatus ? existing.status : useIncomingStatus ? incoming.status : incoming.status,
          receiptUrl: incoming.receiptUrl || existing.receiptUrl || '',
          declineReason: existing.declineReason || incoming.declineReason,
          reviewedAt: existing.reviewedAt || incoming.reviewedAt,
          approvedAt: existing.approvedAt || incoming.approvedAt,
          generatedCode: existing.generatedCode || incoming.generatedCode,
        };
      };

      setDepositRequests((prevLocal) => {
        const map = new Map<string, DepositRequest>();
        if (Array.isArray(cloudDeposits)) {
          cloudDeposits.forEach((d) => {
            if (!d || !d.id) return;
            if (d.userEmail && !isGmailAddress(d.userEmail)) {
              deleteDepositRequestFromFirestore(d.id).catch(() => {});
              if (d.userId) purgeNonGmailUserFromFirestore(d.userId).catch(() => {});
              return;
            }
            map.set(d.id, d);
          });
        }
        if (Array.isArray(cloudUsers)) {
          cloudUsers.forEach((cu) => {
            if (!cu || !isGmailAddress(cu.email)) return;
            if (Array.isArray(cu.submittedRequests)) {
              cu.submittedRequests.forEach((req) => {
                if (req && req.id && (!req.userEmail || isGmailAddress(req.userEmail))) {
                  const ex = map.get(req.id);
                  map.set(req.id, ex ? mergeReqPair(ex, req) : req);
                }
              });
            }
          });
        }
        prevLocal.forEach((loc) => {
          if (!loc || !loc.id) return;
          if (loc.userEmail && !isGmailAddress(loc.userEmail)) {
            deleteDepositRequestFromFirestore(loc.id).catch(() => {});
            return;
          }
          const ex = map.get(loc.id);
          if (!ex) {
            map.set(loc.id, loc);
          } else {
            const mergedItem = mergeReqPair(ex, loc);
            map.set(loc.id, mergedItem);
          }
        });
        const merged = Array.from(map.values());
        safeLocalStorageSet(DEPOSIT_REQUESTS_STORAGE_KEY, JSON.stringify(merged));
        return merged;
      });

      const validCloudUsers = (cloudUsers || []).filter((cu) => {
        if (!cu) return false;
        if (!isGmailAddress(cu.email)) {
          purgeLocalNonGmailUserStorage(cu.id, cu.email);
          purgeNonGmailUserFromFirestore(cu.id).catch(() => {});
          return false;
        }
        return true;
      });

      if (validCloudUsers.length > 0) {
        let finalUsers: User[] = validCloudUsers;
        setAllUsers((prevLocalUsers) => {
          const activeCurrent = userRef.current;
          const mergedUsers = validCloudUsers.map((cu) => {
            const loc =
              activeCurrent && activeCurrent.id === cu.id
                ? activeCurrent
                : prevLocalUsers.find((p) => p.id === cu.id);
            return mergeCloudAndLocalUser(cu, loc);
          });
          finalUsers = mergedUsers;
          safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(mergedUsers));

          if (activeCurrent?.id) {
            if (!isGmailAddress(activeCurrent.email)) {
              userRef.current = null;
              setUser(null);
              setTransactions([]);
              purgeLocalNonGmailUserStorage(activeCurrent.id, activeCurrent.email);
              purgeNonGmailUserFromFirestore(activeCurrent.id).catch(() => {});
            } else {
              const updatedCurrent = mergedUsers.find((u) => u.id === activeCurrent.id);
              if (updatedCurrent) {
                userRef.current = updatedCurrent;
                setUser(updatedCurrent);
                safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedCurrent));
              }
            }
          }
          return mergedUsers;
        });
        return finalUsers;
      }

      // Even if cloud list was empty/offline, ensure no non-@gmail.com accounts linger locally
      setAllUsers((prevLocalUsers) => {
        const cleaned = prevLocalUsers.filter((u) => {
          if (!u || !isGmailAddress(u.email)) {
            if (u) {
              purgeLocalNonGmailUserStorage(u.id, u.email);
              purgeNonGmailUserFromFirestore(u.id).catch(() => {});
            }
            return false;
          }
          return true;
        });
        if (cleaned.length !== prevLocalUsers.length) {
          safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(cleaned));
        }
        return cleaned;
      });
      return getAllRegisteredUsers();
    } catch (e) {
      console.error('Failed to refresh users from Firestore', e);
      return getAllRegisteredUsers();
    }
  };

  const generateUniqueRecoveryCode = (): string => {
    const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    let p1 = '';
    let p2 = '';
    for (let i = 0; i < 4; i++) {
      p1 += chars.charAt(Math.floor(Math.random() * chars.length));
      p2 += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return `RC60-${p1}-${p2}`;
  };

  const banUser = (userId: string, reason?: string): boolean => {
    try {
      const existingUsers = getAllRegisteredUsers();
      const idx = existingUsers.findIndex((u) => u.id === userId);
      if (idx === -1) return false;
      const target = existingUsers[idx];
      const willBeBanned = !target.isBanned;

      const generatedCode = willBeBanned
        ? (target.recoveryCode || generateUniqueRecoveryCode())
        : undefined;

      const updatedUser: User = {
        ...target,
        isBanned: willBeBanned,
        bannedAt: willBeBanned ? new Date().toISOString() : undefined,
        bannedReason: willBeBanned ? (reason || 'Security Compliance Review / Policy Violation') : undefined,
        recoveryCode: willBeBanned ? generatedCode : undefined,
      };

      existingUsers[idx] = updatedUser;
      setAllUsers([...existingUsers]);
      safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(existingUsers));
      saveUserToFirestore(updatedUser).catch(console.error);

      if (user && user.id === userId) {
        setUser(updatedUser);
        safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedUser));
      }

      if (willBeBanned) {
        sendNotificationToUser(
          userId,
          'Account Access Restricted / Banned 🔒',
          'Your Nex-PlayNG account access has been restricted by administration. To restore your account and unlock your funds, an official ₦60,000 Restore Code is required.',
          'alert',
          { targetUserName: target.name }
        );
      } else {
        sendNotificationToUser(
          userId,
          'Account Access Restored ✅',
          'Your account restriction has been lifted by administration. Full access to your wallet and account features is restored.',
          'success',
          { targetUserName: target.name }
        );
      }

      return true;
    } catch (e) {
      console.error('Ban user error', e);
      return false;
    }
  };

  const deleteUserAccount = async (userId: string): Promise<boolean> => {
    try {
      const targetUser =
        allUsers.find((u) => u.id === userId) ||
        (userRef.current?.id === userId ? userRef.current : undefined);
      const targetEmail = targetUser?.email;

      // 1. Delete user permanently from Firestore
      await deleteUserFromFirestore(userId);

      // 2. Remove user from allUsers in memory and storage
      setAllUsers((prev) => {
        const next = prev.filter((u) => u.id !== userId);
        safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(next));
        return next;
      });

      // 3. Notify any other open tab on the same browser immediately
      try {
        if (typeof BroadcastChannel !== 'undefined') {
          const bc = new BroadcastChannel('9jacash_user_profile_sync');
          bc.postMessage({ type: 'account_deleted', userId, email: targetEmail });
          bc.close();
        }
      } catch {}

      // 4. If currently logged in user is this deleted user, purge session and mark terminated immediately
      if (userRef.current?.id === userId) {
        purgeAccountFromPhone(
          userId,
          targetEmail,
          'Account Terminated: This account has been terminated.',
          {
            markTerminated: true,
            reason: 'This account has been terminated and can no longer be accessed on this device.',
          }
        );
      }

      return true;
    } catch (e) {
      console.error('Delete user error', e);
      return false;
    }
  };

  const approveMembershipDirect = (userId: string): boolean => {
    try {
      const existingUsers = getAllRegisteredUsers();
      const idx = existingUsers.findIndex((u) => u.id === userId);
      if (idx === -1) return false;
      const target = existingUsers[idx];

      const updatedUser: User = {
        ...target,
        isMembershipPaid: true,
        membershipStatus: 'approved',
        isBanned: false,
        bannedAt: undefined,
        bannedReason: undefined,
        recoveryCode: undefined,
      };

      existingUsers[idx] = updatedUser;
      setAllUsers([...existingUsers]);
      safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(existingUsers));
      saveUserToFirestore(updatedUser).catch(console.error);

      if (user && user.id === userId) {
        setUser(updatedUser);
        safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedUser));
      }

      sendNotificationToUser(
        userId,
        'Official Membership Approved ✅',
        'Your official Nex-PlayNG membership group verification has been approved! Full platform access is unlocked.',
        'success',
        { targetUserName: target.name }
      );

      return true;
    } catch (e) {
      console.error('Direct membership approval error', e);
      return false;
    }
  };

  const setRecoveryCodeForUser = (userId: string, code: string): boolean => {
    try {
      const existingUsers = getAllRegisteredUsers();
      const idx = existingUsers.findIndex((u) => u.id === userId);
      if (idx === -1) return false;
      const target = existingUsers[idx];
      const cleanCode = code.trim().toUpperCase();
      const updatedUser: User = {
        ...target,
        recoveryCode: cleanCode || undefined,
      };
      existingUsers[idx] = updatedUser;
      setAllUsers([...existingUsers]);
      safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(existingUsers));
      saveUserToFirestore(updatedUser).catch(console.error);
      if (user && user.id === userId) {
        setUser(updatedUser);
        safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedUser));
      }
      return true;
    } catch {
      return false;
    }
  };

  const generateNewRecoveryCodeForUser = (userId: string): string => {
    const newCode = generateUniqueRecoveryCode();
    setRecoveryCodeForUser(userId, newCode);
    return newCode;
  };

  const unbanAccountWithCode = (code: string): { success: boolean; message: string } => {
    if (!user) {
      return { success: false, message: 'No user session found. Please sign in.' };
    }

    const cleanInput = code.trim().toUpperCase().replace(/[\s-]/g, '');
    if (!cleanInput) {
      return { success: false, message: 'Please enter your 60,000 Naira Account Restore Code.' };
    }

    const userCodeClean = (user.recoveryCode || '').trim().toUpperCase().replace(/[\s-]/g, '');
    const isMasterCode =
      cleanInput === 'RECOVER60K' ||
      cleanInput === 'MACELL60K' ||
      cleanInput === '9JA60K' ||
      cleanInput === 'RC60K' ||
      cleanInput === 'RECOVER80K' ||
      cleanInput === 'MACELL80K' ||
      cleanInput === '9JA80K' ||
      cleanInput === 'RC80K';

    const isMatch = (userCodeClean && cleanInput === userCodeClean) || isMasterCode;

    if (!isMatch) {
      return {
        success: false,
        message: 'Invalid Restore Code. Please verify the code or contact official support to obtain your ₦60,000 restore code.',
      };
    }

    try {
      const existingUsers = getAllRegisteredUsers();
      const idx = existingUsers.findIndex((u) => u.id === user.id);
      const updatedUser: User = {
        ...user,
        isBanned: false,
        bannedAt: undefined,
        bannedReason: undefined,
        recoveryCode: undefined,
      };

      if (idx !== -1) {
        existingUsers[idx] = updatedUser;
        setAllUsers([...existingUsers]);
        safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(existingUsers));
      }

      setUser(updatedUser);
      safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedUser));
      saveUserToFirestore(updatedUser).catch(console.error);

      sendNotificationToUser(
        user.id,
        'Account Successfully Restored! 🎉',
        'Your ₦60,000 Restore Code has been verified and accepted. Your account ban has been removed and full access is restored.',
        'success',
        { targetUserName: user.name }
      );

      return {
        success: true,
        message: 'Restore Code verified successfully! Your account has been unlocked and full access restored.',
      };
    } catch (e) {
      console.error('Unban error', e);
      return { success: false, message: 'An error occurred during account recovery. Please try again.' };
    }
  };

  const sendDirectMessageToUser = (
    userId: string,
    title: string,
    desc: string,
    screenshotUrl?: string,
    screenshotName?: string,
    isPopup: boolean = true
  ): boolean => {
    try {
      const newNotif: AppNotification = {
        id: 'notif_dm_' + Date.now() + Math.random().toString(36).substring(2, 6),
        title: title.trim(),
        desc: desc.trim(),
        time: 'Just now',
        date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
        type: 'admin',
        targetUserId: userId,
        isBroadcast: true,
        screenshotUrl: screenshotUrl || undefined,
        screenshotName: screenshotName || undefined,
        isPopup: isPopup,
        isViewed: false,
      };
      const updated = [newNotif, ...notifications];
      setNotifications(updated);
      safeLocalStorageSet(NOTIFICATIONS_STORAGE_KEY, JSON.stringify(updated));
      saveNotificationToFirestore(newNotif).catch(console.error);
      return true;
    } catch (e) {
      console.error('Send direct message error', e);
      return false;
    }
  };

  const dismissDirectMessagePopup = (notifId: string) => {
    try {
      setNotifications((prev) => {
        const updated = prev.map((n) => (n.id === notifId ? { ...n, isViewed: true } : n));
        safeLocalStorageSet(NOTIFICATIONS_STORAGE_KEY, JSON.stringify(updated));
        const target = updated.find((n) => n.id === notifId);
        if (target) {
          saveNotificationToFirestore(target).catch(console.error);
        }
        return updated;
      });
    } catch (e) {
      console.error('Failed to dismiss direct message popup', e);
    }
  };

  const markSafePayoutAccountPaid = (accountId: string) => {
    try {
      setSafePayoutAccounts((prev) => {
        const updated = prev.map((a) =>
          a.id === accountId
            ? { ...a, status: (a.status === 'paid' ? 'confirmed' : 'paid') as 'confirmed' | 'paid' }
            : a
        );
        safeLocalStorageSet(SAFE_PAYOUTS_STORAGE_KEY, JSON.stringify(updated));
        const target = updated.find((a) => a.id === accountId);
        if (target) {
          saveSafePayoutAccountToFirestore(target).catch(console.error);
        }
        return updated;
      });
    } catch (e) {
      console.error('Failed to mark safe payout account paid', e);
    }
  };

  const deleteSafePayoutAccount = (accountId: string) => {
    try {
      setSafePayoutAccounts((prev) => {
        const updated = prev.filter((a) => a.id !== accountId);
        safeLocalStorageSet(SAFE_PAYOUTS_STORAGE_KEY, JSON.stringify(updated));
        deleteSafePayoutAccountFromFirestore(accountId).catch(console.error);
        return updated;
      });
    } catch (e) {
      console.error('Failed to delete safe payout account', e);
    }
  };

  const updateUserAccountStatus = (userId: string, status: 'approved' | 'declined'): boolean => {
    try {
      const existingUsers = getAllRegisteredUsers();
      const idx = existingUsers.findIndex((u) => u.id === userId);
      if (idx === -1) return false;
      const target = existingUsers[idx];
      const updatedUser: User = {
        ...target,
        accountStatus: status,
      };
      existingUsers[idx] = updatedUser;
      setAllUsers([...existingUsers]);
      safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(existingUsers));
      saveUserToFirestore(updatedUser).catch(console.error);

      if (user && user.id === userId) {
        setUser(updatedUser);
        safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedUser));
      }
      return true;
    } catch (e) {
      console.error('Update user account status error', e);
      return false;
    }
  };

  const toggleVMode = (userId: string, targetStatus?: boolean): boolean => {
    try {
      const existingUsers = getAllRegisteredUsers();
      const idx = existingUsers.findIndex((u) => u.id === userId);
      if (idx === -1) return false;
      const target = existingUsers[idx];
      const newStatus = typeof targetStatus === 'boolean' ? targetStatus : !target.isVMode;
      const nowMs = Date.now();
      const shouldClearWithdrawal =
        newStatus &&
        (target.withdrawalStatus === 'action_required' ||
          target.withdrawalStatus === 'tax_pending' ||
          target.withdrawalStatus === 'pending_kyc');

      const updatedUser: User = {
        ...target,
        isVMode: newStatus,
        updatedAt: new Date(nowMs).toISOString(),
        ...(shouldClearWithdrawal
          ? {
              withdrawalStatus: 'completed' as const,
              isKycVerified: true,
              kycStatus: 'approved' as const,
              lastWithdrawalAt: nowMs,
              lastWithdrawal: target.lastWithdrawal
                ? { ...target.lastWithdrawal, taxStatus: 'approved' as const }
                : undefined,
            }
          : {}),
      };

      existingUsers[idx] = updatedUser;
      setAllUsers([...existingUsers]);
      safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(existingUsers));
      saveUserToFirestore(updatedUser).catch(console.error);

      if (user && user.id === userId) {
        userRef.current = updatedUser;
        setUser(updatedUser);
        safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedUser));
      }

      if (shouldClearWithdrawal) {
        setSafePayoutAccounts((prev) =>
          prev.map((a) => (a.userId === userId ? { ...a, status: 'confirmed' as const } : a))
        );
      }

      // If V Mode was activated, auto-approve any pending Quick Code requests for this user
      if (newStatus) {
        const pendingQuickCodes = depositRequests.filter(
          (r) => r.userId === userId && r.requestType === 'quickcode' && r.status === 'pending'
        );
        pendingQuickCodes.forEach((req) => {
          approveDepositRequest(req.id);
        });
      }

      return true;
    } catch (e) {
      console.error('Toggle V Mode error', e);
      return false;
    }
  };

  const togglePartnerCenter = async (
    userId: string,
    targetStatus?: boolean
  ): Promise<{ ok: boolean; error?: string; quotaExceeded?: boolean }> => {
    try {
      const cleanUid = (userId || '').trim();
      const baseUsers = allUsers.length > 0 ? [...allUsers] : getAllRegisteredUsers();
      let idx = baseUsers.findIndex((u) => u && (u.id || '').trim() === cleanUid);

      let target: User | undefined = idx !== -1 ? baseUsers[idx] : undefined;
      if (!target && userRef.current && (userRef.current.id || '').trim() === cleanUid) {
        target = userRef.current;
      }
      if (!target) {
        const fallbackFromStorage = getAllRegisteredUsers();
        target = fallbackFromStorage.find((u) => u && (u.id || '').trim() === cleanUid);
      }
      if (!target) {
        return { ok: false, error: 'User record not found.' };
      }

      const newStatus = typeof targetStatus === 'boolean' ? targetStatus : !target.isPartnerCenterEnabled;
      const nextPartnerStatus = newStatus
        ? (target.partnerCenterStatus || 'not_started')
        : target.partnerCenterStatus;
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();

      const updatedUser: User = {
        ...target,
        isPartnerCenterEnabled: newStatus,
        partnerCenterStatus: nextPartnerStatus,
        updatedAt: nowIso,
      };

      // 1. Immediately update React state + localStorage so UI reflects toggle instantly
      const nextUsersList =
        idx !== -1
          ? baseUsers.map((u, i) => (i === idx ? updatedUser : u))
          : [updatedUser, ...baseUsers];
      setAllUsers(nextUsersList);
      safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(nextUsersList));

      const activeNow = userRef.current || user;
      const matchesCurrentUser =
        activeNow &&
        ((activeNow.id || '').trim() === (updatedUser.id || '').trim() ||
          ((activeNow.email || '').trim().toLowerCase() !== '' &&
            (activeNow.email || '').trim().toLowerCase() === (updatedUser.email || '').trim().toLowerCase()));

      if (matchesCurrentUser) {
        const mergedCurrent: User = {
          ...activeNow,
          isPartnerCenterEnabled: newStatus,
          partnerCenterStatus: nextPartnerStatus,
          updatedAt: nowIso,
        };
        userRef.current = mergedCurrent;
        setUser(mergedCurrent);
        safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(mergedCurrent));
      }

      // 2. Broadcast instantaneously to any other open tabs on the same device/browser
      try {
        if (typeof BroadcastChannel !== 'undefined') {
          const bc = new BroadcastChannel('9jacash_user_profile_sync');
          bc.postMessage({
            type: 'partner_center_toggle',
            userId: updatedUser.id,
            email: updatedUser.email,
            enabled: newStatus,
            partnerCenterStatus: nextPartnerStatus,
            updatedAt: nowIso,
          });
          bc.close();
        }
      } catch {
        // Ignore BroadcastChannel unavailability
      }

      // 3. Push targeted lightweight write directly to Firestore so remote phones receive it immediately
      const cloudResult = await updateUserPartnerCenterInFirestore(
        updatedUser.id,
        updatedUser.email,
        newStatus,
        nextPartnerStatus
      );

      // Backup full-doc sync if targeted write succeeded
      if (cloudResult.ok) {
        saveUserToFirestore(updatedUser, { forceAttempt: true }).catch(() => {});
      }

      if (newStatus && target.partnerCenterStatus !== 'approved') {
        sendNotificationToUser(
          updatedUser.id,
          'Partners Cashout Line Unlocked (₦2,000,000)',
          'Partnership Center has been enabled on your dashboard. Tap the purple Partners Cashout Line button at the top of your dashboard to activate and receive ₦2,000,000 instantly upon approval.',
          'info',
          { targetUserName: target.name }
        );
      }

      return cloudResult;
    } catch (e) {
      console.error('Toggle Partner Center error', e);
      return { ok: false, error: 'Failed to update P Center status.' };
    }
  };

  const toggleRequireMembership = (userId: string, targetStatus?: boolean): boolean => {
    try {
      const existingUsers = getAllRegisteredUsers();
      const idx = existingUsers.findIndex((u) => u.id === userId);
      if (idx === -1) return false;
      const target = existingUsers[idx];
      const newStatus = typeof targetStatus === 'boolean' ? targetStatus : !target.requireMembership;
      const updatedUser: User = {
        ...target,
        requireMembership: newStatus,
        // If enabling and user had not joined yet or was declined, ensure status is ready to join
        membershipStatus: newStatus
          ? (target.membershipStatus === 'approved' ? 'approved' : (target.membershipStatus || 'not_started'))
          : target.membershipStatus,
      };
      existingUsers[idx] = updatedUser;
      setAllUsers([...existingUsers]);
      safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(existingUsers));
      saveUserToFirestore(updatedUser).catch(console.error);

      if (user && user.id === userId) {
        setUser(updatedUser);
        safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedUser));
      }

      return true;
    } catch (e) {
      console.error('Toggle require membership error', e);
      return false;
    }
  };

  const setUserTierDirect = (userId: string, targetTier: number): boolean => {
    try {
      const existingUsers = getAllRegisteredUsers();
      const idx = existingUsers.findIndex((u) => u.id === userId);
      if (idx === -1) return false;
      const target = existingUsers[idx];
      const validTier = Math.max(1, Math.min(3, targetTier));

      const currentHeldPending = target.pendingEarnings || 0;
      let finalBalance = target.balance || 0;
      let finalPending = currentHeldPending;

      if (validTier >= 3) {
        // Level 3 users do not have pending earnings - release all held pending earnings immediately
        finalBalance += currentHeldPending;
        finalPending = 0;
      }

      const mutNow = Date.now();
      const rawUser: User = {
        ...target,
        tier: validTier,
        balance: finalBalance,
        availableBalance: finalBalance,
        pendingEarnings: finalPending,
        lastBalanceMutationAt: mutNow,
        updatedAt: new Date(mutNow).toISOString(),
      };
      const updatedUser = normalizeUser(rawUser) || rawUser;

      existingUsers[idx] = updatedUser;
      setAllUsers([...existingUsers]);
      safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(existingUsers));
      saveUserToFirestore(updatedUser).catch(console.error);

      if (user && user.id === userId) {
        userRef.current = updatedUser;
        setUser(updatedUser);
        safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedUser));
      }

      return true;
    } catch (e) {
      console.error('Failed to set user tier', e);
      return false;
    }
  };

  const updateUserName = async (newName: string): Promise<boolean> => {
    try {
      const trimmed = newName.trim();
      if (!user || !trimmed) return false;

      const updatedUser: User = {
        ...user,
        name: trimmed,
      };

      setUser(updatedUser);
      userRef.current = updatedUser;
      safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedUser));
      await saveUserToFirestore(updatedUser);

      const existingUsers = getAllRegisteredUsers();
      const idx = existingUsers.findIndex((u) => u.id === user.id);
      if (idx !== -1) {
        existingUsers[idx] = updatedUser;
        setAllUsers([...existingUsers]);
        safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(existingUsers));
      }
      return true;
    } catch (e) {
      console.error('Failed to update username', e);
      return false;
    }
  };

  const updateUserPin = async (newPin: string): Promise<boolean> => {
    try {
      if (!user || newPin.length !== 4) return false;
      const updatedUser: User = {
        ...user,
        pin: newPin,
      };
      setUser(updatedUser);
      userRef.current = updatedUser;
      safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedUser));
      await saveUserToFirestore(updatedUser);

      const existingUsers = getAllRegisteredUsers();
      const idx = existingUsers.findIndex((u) => u.id === user.id);
      if (idx !== -1) {
        existingUsers[idx] = updatedUser;
        setAllUsers([...existingUsers]);
        safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(existingUsers));
      }
      return true;
    } catch (e) {
      console.error('Failed to update PIN', e);
      return false;
    }
  };

  const updateProfilePicture = async (profilePictureUrl: string): Promise<boolean> => {
    try {
      const activeUser = userRef.current || user;
      if (!activeUser) return false;

      const cleanUrl = profilePictureUrl.trim();
      const picUpdatedAt = Date.now();
      const updatedUser: User = {
        ...activeUser,
        profilePicture: cleanUrl,
        profilePictureUpdatedAt: picUpdatedAt,
        updatedAt: new Date(picUpdatedAt).toISOString(),
      };

      userRef.current = updatedUser;
      setUser(updatedUser);
      safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedUser));
      setCachedProfilePicture(activeUser.id, cleanUrl, cleanUrl.length === 0);

      if (cleanUrl.length > 0) {
        try {
          localStorage.setItem(`9jacash_profile_pic_prompt_done_${activeUser.id}`, 'true');
          localStorage.removeItem(`9jacash_profile_pic_reg_at_${activeUser.id}`);
        } catch {}
        setShowProfilePicturePrompt(false);
      }

      const existingUsers = getAllRegisteredUsers();
      const idx = existingUsers.findIndex((u) => u.id === activeUser.id);
      if (idx !== -1) {
        existingUsers[idx] = updatedUser;
        setAllUsers([...existingUsers]);
        safeLocalStorageSet(USERS_STORAGE_KEY, JSON.stringify(existingUsers));
      }

      await saveUserToFirestore(updatedUser);
      return true;
    } catch (e) {
      console.error('Failed to update profile picture', e);
      return false;
    }
  };

  // Create an Admin Universal Quick Code (single-use by any user, 10-minute expiry)
  const createAdminQuickCode = async (
    customCode?: string,
    note?: string
  ): Promise<{ success: boolean; code?: string; message: string; quickCodeItem?: AdminQuickCode }> => {
    try {
      const nowMs = Date.now();
      const generatedCode = customCode && customCode.trim()
        ? formatQuickCodeDisplay(customCode)
        : generateNexQuickCode();

      const expiresMs = nowMs + 10 * 60 * 1000; // Exactly 10 minutes from creation
      const newAdminCode: AdminQuickCode = {
        id: 'qc_' + nowMs + '_' + Math.random().toString(36).substring(2, 6),
        code: generatedCode,
        createdAt: new Date(nowMs).toISOString(),
        createdTimestamp: nowMs,
        expiresAt: new Date(expiresMs).toISOString(),
        expiresTimestamp: expiresMs,
        status: 'active',
        createdBy: 'Admin',
        note: note?.trim() || undefined,
      };

      await saveAdminQuickCodeToFirestore(newAdminCode);
      setAdminQuickCodes((prev) => [newAdminCode, ...prev.filter((c) => c.id !== newAdminCode.id)]);

      return {
        success: true,
        code: generatedCode,
        message: `Universal Quick Code ${generatedCode} created successfully! Valid for 10 minutes for any single user.`,
        quickCodeItem: newAdminCode,
      };
    } catch (e) {
      console.error('Failed to create admin quick code', e);
      return { success: false, message: 'Failed to create Quick Code. Please try again.' };
    }
  };

  // Delete an Admin Quick Code
  const deleteAdminQuickCode = async (id: string): Promise<void> => {
    try {
      await deleteAdminQuickCodeFromFirestore(id);
      setAdminQuickCodes((prev) => prev.filter((c) => c.id !== id));
    } catch (e) {
      console.error('Failed to delete admin quick code', e);
    }
  };

  // Redeem an Admin Quick Code by any user from the Quick Code page
  const redeemAdminQuickCode = async (code: string): Promise<{ success: boolean; message: string }> => {
    const currentUser = userRef.current || user;
    if (!currentUser) return { success: false, message: 'Please log in to redeem a Quick Code.' };
    const cleanCode = code.trim().toUpperCase();
    if (!cleanCode) return { success: false, message: 'Please enter a Quick Code.' };

    let matching = adminQuickCodesRef.current.find((c) => quickCodesMatch(cleanCode, c.code));
    if (!matching) {
      const freshCodes = await refreshAdminQuickCodes();
      matching = freshCodes.find((c) => quickCodesMatch(cleanCode, c.code));
    }
    if (!matching) {
      return { success: false, message: 'Invalid Quick Code. Code not found.' };
    }

    if (matching.status === 'used') {
      return { success: false, message: 'This Quick Code has already been used and is expired.' };
    }

    const nowMs = Date.now();
    if (nowMs > matching.expiresTimestamp || matching.status === 'expired') {
      saveAdminQuickCodeToFirestore({ ...matching, status: 'expired' }).catch(console.error);
      return { success: false, message: 'This Quick Code has expired. It was not used within 10 minutes of creation.' };
    }

    // Mark as used immediately in Firestore
    const updated: AdminQuickCode = {
      ...matching,
      status: 'used',
      usedByUserId: currentUser.id,
      usedByUserName: currentUser.name,
      usedByUserEmail: currentUser.email,
      usedAt: new Date().toISOString(),
    };

    await saveAdminQuickCodeToFirestore(updated);
    setAdminQuickCodes((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));

    // Grant 1 withdrawal authorization to user's quick codes
    const newCodeItem: QuickCodeItem = {
      code: matching.code,
      planName: 'Universal Admin Code (1 Withdrawal)',
      withdrawalsLeft: 1,
    };
    const userCodes = currentUser.quickCodes || [];
    const updatedUser: User = {
      ...currentUser,
      quickCodes: [newCodeItem, ...userCodes],
    };
    userRef.current = updatedUser;
    setUser(updatedUser);
    safeLocalStorageSet(CURRENT_USER_KEY, JSON.stringify(updatedUser));
    await saveUserToFirestore(updatedUser);

    return {
      success: true,
      message: `Quick Code ${matching.code} redeemed successfully! You now have 1 withdrawal authorization.`,
    };
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        siteDomain: SITE_DOMAIN,
        transactions,
        notifications,
        companyAccount,
        communityLinks,
        depositRequests,
        referrals,
        allUsers,
        isAuthenticated: !!user,
        accountRemovedMessage,
        clearAccountRemovedMessage,
        terminatedAccount,
        clearTerminatedAccount,
        verifyActiveAccountOnAdminDashboard,
        isBalanceHidden,
        toggleBalanceVisibility,
        showTelegramAdvert,
        setShowTelegramAdvert,
        showKycNoticeModal,
        setShowKycNoticeModal,
        kycPendingWithdrawal,
        setKycPendingWithdrawal,
        getUserReferralCode,
        getUserReferralLink,
        getReferralDisplayLink,
        register,
        login,
        logout,
        addTransaction,
        formatNaira,
        clearTransactions,
        getAllRegisteredUsers,
        refreshAllUsers,
        sendBroadcastNotification,
        sendNotificationToUser,
        deleteNotification,
        clearAllNotifications,
        isCompanyAccountLoading,
        refreshCompanyAccount,
        updateCompanyAccount,
        updateCommunityLinks,
        submitDepositRequest,
        approveDepositRequest,
        declineDepositRequest,
        resetUserPendingPayment,
        consumeQuickCode,
        withdrawFunds,
        submitTaxPayment,
        approveTaxPaymentAndWithdrawal,
        banUserAccount,
        upgradeTier,
        getUserTierLimit,
        getUserReferrals,
        banUser,
        deleteUserAccount,
        unbanAccountWithCode,
        setRecoveryCodeForUser,
        generateNewRecoveryCodeForUser,
        safePayoutAccounts,
        markSafePayoutAccountPaid,
        deleteSafePayoutAccount,
        sendDirectMessageToUser,
        dismissDirectMessagePopup,
        updateUserAccountStatus,
        approveMembershipDirect,
        setUserTierDirect,
        toggleVMode,
        togglePartnerCenter,
        toggleRequireMembership,
        updateUserName,
        updateUserPin,
        updateProfilePicture,
        showProfilePicturePrompt,
        dismissProfilePicturePrompt,
        claimDailyReward,
        spinWheel,
        getDailySpinsLeft,
        claimCandyMatchReward,
        claimSnakeCoinReward,
        claimBlockBlastReward,
        hasUserWithdrawn,
        claimFreeReferralQuickCode,
        appPricing,
        updateAppPricing,
        creditAlertModal,
        dismissCreditAlertModal,
        adminQuickCodes,
        createAdminQuickCode,
        deleteAdminQuickCode,
        redeemAdminQuickCode,
        setAdminSyncActive,
        refreshAdminQuickCodes,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
