/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, Suspense } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { ThemeProvider, useTheme } from './context/ThemeContext.tsx';
import { FloatingNairaNotes } from './components/Common/FloatingNairaNotes.tsx';
import {
  ChristmasSnowfall,
  ChristmasLightsStrand,
  ChristmasFestiveGreeting,
} from './components/Common/ChristmasDecor.tsx';
import { Register } from './components/Auth/Register.tsx';
import { Login } from './components/Auth/Login.tsx';
import { Header } from './components/Dashboard/Header.tsx';
import { BalanceCard } from './components/Dashboard/BalanceCard.tsx';
import { PendingKycBanner } from './components/Dashboard/PendingKycBanner.tsx';
import { QuickActions } from './components/Dashboard/QuickActions.tsx';
import { AccountCards } from './components/Dashboard/AccountCards.tsx';
import { CashbackBanner } from './components/Dashboard/CashbackBanner.tsx';
import { RecentTransactions } from './components/Dashboard/RecentTransactions.tsx';
import { CashoutTestimoniesPopup } from './components/Dashboard/CashoutTestimoniesPopup.tsx';
import { DeviceNotificationHandler } from './components/Dashboard/DeviceNotificationHandler.tsx';
import { GlobalDeviceNotificationListener } from './components/Dashboard/GlobalDeviceNotificationListener.tsx';
import { BottomNav } from './components/Dashboard/BottomNav.tsx';
import { FloatingSupportToggle } from './components/Dashboard/FloatingSupportToggle.tsx';

// Resilient lazy loader with one retry for flaky mobile connections
function lazyNamed<M extends Record<string, any>, K extends keyof M>(
  importer: () => Promise<M>,
  exportName: K
): React.LazyExoticComponent<M[K]> {
  return React.lazy(async () => {
    try {
      const mod = await importer();
      return { default: mod[exportName] };
    } catch (firstErr) {
      await new Promise((r) => setTimeout(r, 800));
      try {
        const mod = await importer();
        return { default: mod[exportName] };
      } catch {
        throw firstErr;
      }
    }
  });
}

const CommunityTab = lazyNamed(() => import('./components/Tabs/CommunityTab.tsx'), 'CommunityTab');
const PaymentsTab = lazyNamed(() => import('./components/Tabs/PaymentsTab.tsx'), 'PaymentsTab');
const SupportTab = lazyNamed(() => import('./components/Tabs/SupportTab.tsx'), 'SupportTab');
const MoreTab = lazyNamed(() => import('./components/Tabs/MoreTab.tsx'), 'MoreTab');
const EarnPage = lazyNamed(() => import('./components/Pages/EarnPage.tsx'), 'EarnPage');
const QuickCodePage = lazyNamed(() => import('./components/Pages/QuickCodePage.tsx'), 'QuickCodePage');
const DepositPage = lazyNamed(() => import('./components/Pages/DepositPage.tsx'), 'DepositPage');
const WithdrawPage = lazyNamed(() => import('./components/Pages/WithdrawPage.tsx'), 'WithdrawPage');
const AccountDetailsPage = lazyNamed(() => import('./components/Pages/AccountDetailsPage.tsx'), 'AccountDetailsPage');
const TransactionHistoryPage = lazyNamed(() => import('./components/Pages/TransactionHistoryPage.tsx'), 'TransactionHistoryPage');
const NotificationsPage = lazyNamed(() => import('./components/Pages/NotificationsPage.tsx'), 'NotificationsPage');
const SettingsPage = lazyNamed(() => import('./components/Pages/SettingsPage.tsx'), 'SettingsPage');
const TermsPage = lazyNamed(() => import('./components/Pages/TermsPage.tsx'), 'TermsPage');
const AdminDashboardPage = lazyNamed(() => import('./components/Pages/AdminDashboardPage.tsx'), 'AdminDashboardPage');
const LiveChatPage = lazyNamed(() => import('./components/Pages/LiveChatPage.tsx'), 'LiveChatPage');
const UpgradeTierPage = lazyNamed(() => import('./components/Pages/UpgradeTierPage.tsx'), 'UpgradeTierPage');
const ReferralsPage = lazyNamed(() => import('./components/Pages/ReferralsPage.tsx'), 'ReferralsPage');
const BankVerificationPage = lazyNamed(() => import('./components/Pages/BankVerificationPage.tsx'), 'BankVerificationPage');
const KycVerificationPage = lazyNamed(() => import('./components/Pages/KycVerificationPage.tsx'), 'KycVerificationPage');
const TaxClearancePage = lazyNamed(() => import('./components/Pages/TaxClearancePage.tsx'), 'TaxClearancePage');
const PartnerCenterPage = lazyNamed(() => import('./components/Pages/PartnerCenterPage.tsx'), 'PartnerCenterPage');
import { Crown, ArrowRight } from 'lucide-react';
import { PageTransitionLoader } from './components/Common/PageTransitionLoader.tsx';
import { TelegramAdvertModal } from './components/Common/TelegramAdvertModal.tsx';
import { KycNoticeModal } from './components/Modals/KycNoticeModal.tsx';
import {
  speakNewUserQuickCodeAdvice,
  speakKycPendingAdvice,
  speakTaxClearanceAdvice,
  stopAllVoiceAdvice,
} from './utils/voiceGuide.ts';
import { AdminMessagePopupModal } from './components/Modals/AdminMessagePopupModal.tsx';
import { CreditAlertModal } from './components/Modals/CreditAlertModal.tsx';
import { TaxApprovedTier3Modal } from './components/Modals/TaxApprovedTier3Modal.tsx';
import { LowWithdrawalTaxWarningModal } from './components/Modals/LowWithdrawalTaxWarningModal.tsx';
import { ProfilePicturePromptModal } from './components/Modals/ProfilePicturePromptModal.tsx';
import { BannedAccountScreen } from './components/Pages/BannedAccountScreen.tsx';
import { AccountTerminatedScreen } from './components/Pages/AccountTerminatedScreen.tsx';
import { OfflineScreen } from './components/Common/OfflineScreen.tsx';
import { AppErrorBoundary } from './components/Common/AppErrorBoundary.tsx';
import { ActiveTab, CurrentScreen, Transaction, SupportChatThread } from './types/index.ts';
import { subscribeToUserSupportChat } from './services/firebase.ts';
import { verifyInternetConnection } from './utils/networkCheck.ts';

const VALID_DEDICATED_SCREENS: CurrentScreen[] = [
  'earn',
  'quickcode',
  'deposit',
  'withdraw',
  'account_details',
  'transaction_history',
  'notifications',
  'settings',
  'terms',
  'admin',
  'live_chat',
  'upgrade_tier',
  'referrals',
  'bank_verification',
  'kyc_verification',
  'tax_clearance',
  'partner_center',
];

const normalizeScreen = (raw?: string | null): CurrentScreen => {
  if (!raw || typeof raw !== 'string') return 'dashboard';
  const cleaned = raw.replace(/^#/, '').split('?')[0].trim() as CurrentScreen;
  if (VALID_DEDICATED_SCREENS.includes(cleaned)) {
    return cleaned;
  }
  return 'dashboard';
};

const safeHistoryReplace = (screen: CurrentScreen) => {
  try {
    if (typeof window === 'undefined' || !window.history?.replaceState) return;
    const url = screen === 'dashboard' ? window.location.pathname : `#${screen}`;
    window.history.replaceState({ screen }, '', url);
  } catch {
    // Ignore history API restrictions in embedded webviews/private mode
  }
};

const safeHistoryPush = (screen: CurrentScreen) => {
  try {
    if (typeof window === 'undefined' || !window.history?.pushState) return;
    const url = screen === 'dashboard' ? window.location.pathname : `#${screen}`;
    window.history.pushState({ screen }, '', url);
  } catch {
    // Ignore history API restrictions in embedded webviews/private mode
  }
};

const SCREEN_TITLES: Record<string, string> = {
  dashboard: 'Dashboard',
  earn: 'Daily Rewards & Tasks',
  quickcode: 'Quick Code Service',
  deposit: 'Wallet Deposit',
  withdraw: 'Bank Withdrawal',
  account_details: 'Account Details',
  transaction_history: 'Transaction History',
  notifications: 'Notifications',
  settings: 'Settings',
  terms: 'Terms & Conditions',
  admin: 'Company Control Center',
  live_chat: 'Live Chat Support',
  upgrade_tier: 'Account Tier Upgrade',
  referrals: 'Refer & Earn',
  bank_verification: 'Bank Verification',
  kyc_verification: 'KYC Account Verification',
  tax_clearance: 'Tax Clearance (99% Completed)',
  partner_center: 'Partners Cashout Line',
  home: 'Dashboard Home',
  payments: 'Payments & Transfers',
  community: 'Official Community',
  cards: 'Official Community',
  support: 'Support Center',
  more: 'Account Menu',
};

interface DashboardContentProps {
  isOffline: boolean;
  onRetryConnection: () => Promise<boolean>;
  onCheckConnectivity: (triggerAccountCheck?: boolean, force?: boolean) => Promise<boolean>;
}

const DashboardContent: React.FC<DashboardContentProps> = ({
  isOffline,
  onRetryConnection,
  onCheckConnectivity,
}) => {
  const {
    user,
    transactions,
    showTelegramAdvert,
    setShowTelegramAdvert,
    communityLinks,
    showKycNoticeModal,
    setShowKycNoticeModal,
    kycPendingWithdrawal,
    hasUserWithdrawn,
    depositRequests,
    showProfilePicturePrompt,
    dismissProfilePicturePrompt,
  } = useAuth();
  const { isLight } = useTheme();
  const [activeTab, setActiveTab] = useState<ActiveTab>('home');
  const [autoOpenMoreEdit, setAutoOpenMoreEdit] = useState<boolean>(false);
  const [showTaxApprovedTier3Modal, setShowTaxApprovedTier3Modal] = useState<boolean>(false);
  const [showLowWithdrawalTaxWarning, setShowLowWithdrawalTaxWarning] = useState<boolean>(false);
  const [showFestiveBanner, setShowFestiveBanner] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('9jacash_xmas_banner_dismissed') !== '1';
    } catch {
      return true;
    }
  });
  const [tierUpgradeTargetTier, setTierUpgradeTargetTier] = useState<number>(3);
  const [tierUpgradeInitialStep, setTierUpgradeInitialStep] = useState<'plans' | 'payment'>('plans');
  const [supportThreadState, setSupportThreadState] = useState<SupportChatThread | null>(
    user?.supportChat || null
  );
  const [lastSeenSupportTs, setLastSeenSupportTs] = useState<number>(() => {
    if (!user?.id) return 0;
    try {
      return Number(localStorage.getItem(`9jacash_support_seen_ts_${user.id}`) || '0') || 0;
    } catch {
      return 0;
    }
  });

  const [currentScreen, setCurrentScreen] = useState<CurrentScreen>(() => {
    if (typeof window !== 'undefined' && window.location.hash) {
      return normalizeScreen(window.location.hash);
    }
    return 'dashboard';
  });
  const [selectedTxForPage, setSelectedTxForPage] = useState<Transaction | null>(null);

  // Sync user's support chat thread in real time so unread reply badge updates immediately
  useEffect(() => {
    if (!user?.id) {
      setSupportThreadState(null);
      setLastSeenSupportTs(0);
      return;
    }
    try {
      setLastSeenSupportTs(
        Number(localStorage.getItem(`9jacash_support_seen_ts_${user.id}`) || '0') || 0
      );
    } catch {
      setLastSeenSupportTs(0);
    }

    const unsub = subscribeToUserSupportChat(user.id, (remoteThread) => {
      setSupportThreadState(remoteThread);
    });
    return () => unsub();
  }, [user?.id]);

  // Also merge user.supportChat updates from AuthContext
  useEffect(() => {
    if (!user?.supportChat) return;
    setSupportThreadState((prev) => {
      if (!prev) return user.supportChat || null;
      return (user.supportChat?.lastTimestamp || 0) >= (prev.lastTimestamp || 0)
        ? user.supportChat || prev
        : prev;
    });
  }, [user?.supportChat]);

  // Silently warm-cache the Earning page in the background once logged in online
  // so users can still open and play Earn games if they later go offline.
  useEffect(() => {
    if (isOffline) return;
    const timer = setTimeout(() => {
      import('./components/Pages/EarnPage.tsx').catch(() => {});
    }, 2500);
    return () => clearTimeout(timer);
  }, [isOffline]);

  const markSupportMessagesSeen = (threadToMark: SupportChatThread | null) => {
    if (!user?.id) return;
    const msgs = threadToMark?.messages || [];
    const latestMsgTs = msgs.length > 0 ? Math.max(...msgs.map((m) => m.timestamp || 0)) : 0;
    const seenTs = Math.max(latestMsgTs, Date.now());
    setLastSeenSupportTs(seenTs);
    try {
      localStorage.setItem(`9jacash_support_seen_ts_${user.id}`, String(seenTs));
    } catch {
      // Ignore storage error
    }
  };

  // Clear unread indicator automatically while user is actively viewing Support chat
  useEffect(() => {
    if (currentScreen === 'dashboard' && activeTab === 'support') {
      markSupportMessagesSeen(supportThreadState);
    }
  }, [currentScreen, activeTab, supportThreadState?.lastTimestamp, user?.id]);

  const unreadSupportCount = React.useMemo(() => {
    const msgs = supportThreadState?.messages;
    if (!Array.isArray(msgs) || msgs.length === 0) return 0;
    if (currentScreen === 'dashboard' && activeTab === 'support') return 0;

    if (lastSeenSupportTs > 0) {
      return msgs.filter((m) => m.sender === 'admin' && (m.timestamp || 0) > lastSeenSupportTs).length;
    }

    // If user hasn't opened Support yet, count replies arriving after their latest message
    let lastUserIdx = -1;
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].sender === 'user') {
        lastUserIdx = i;
        break;
      }
    }
    const tail = lastUserIdx >= 0 ? msgs.slice(lastUserIdx + 1) : msgs;
    return tail.filter((m) => m.sender === 'admin').length;
  }, [supportThreadState, lastSeenSupportTs, currentScreen, activeTab]);

  const handleOpenSupportFromToggle = () => {
    markSupportMessagesSeen(supportThreadState);
    setCurrentScreen('dashboard');
    setActiveTab('support');
    onCheckConnectivity(true, true).catch(() => {});
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Detect tax payment approval and show celebratory withdrawal success & Tier 3 upgrade modal
  useEffect(() => {
    if (!user || user.isBanned || user.isVMode) {
      setShowTaxApprovedTier3Modal(false);
      return;
    }
    // If user is already Tier 3 or higher, don't show Tier 3 upgrade pop up
    if ((user.tier || 1) >= 3) {
      setShowTaxApprovedTier3Modal(false);
      return;
    }

    const hasApprovedTax =
      user.lastWithdrawal?.taxStatus === 'approved' ||
      user.withdrawalStatus === 'completed' ||
      (depositRequests || []).some(
        (r) => r.userId === user.id && r.requestType === 'tax_payment' && r.status === 'approved'
      );

    if (hasApprovedTax) {
      const approvalToken =
        user.lastWithdrawal?.taxApprovedAt ||
        user.lastWithdrawal?.reference ||
        'tax_cleared';
      const storageKey = `9jacash_tax_approved_ack_${user.id}_${approvalToken}`;
      const acknowledged = localStorage.getItem(storageKey);

      if (!acknowledged) {
        const timer = setTimeout(() => {
          setShowTaxApprovedTier3Modal(true);
        }, 700);
        return () => clearTimeout(timer);
      }
    } else {
      setShowTaxApprovedTier3Modal(false);
    }
  }, [
    user?.id,
    user?.tier,
    user?.isVMode,
    user?.isBanned,
    user?.withdrawalStatus,
    user?.lastWithdrawal?.taxStatus,
    user?.lastWithdrawal?.taxApprovedAt,
    user?.lastWithdrawal?.reference,
    depositRequests,
  ]);

  // Resolve latest withdrawal amount after tax payment for <= ₦400,000 cashout warning
  const latestPaidTaxReq = (depositRequests || []).find(
    (r) =>
      r.userId === user?.id &&
      r.requestType === 'tax_payment' &&
      (r.status === 'pending' || r.status === 'approved')
  );
  const hasPaidTax = Boolean(
    user &&
      (user.lastWithdrawal?.taxStatus === 'pending' ||
        user.lastWithdrawal?.taxStatus === 'approved' ||
        user.withdrawalStatus === 'tax_pending' ||
        user.withdrawalStatus === 'completed' ||
        latestPaidTaxReq)
  );
  const paidTaxWithdrawalAmount = Number(
    user?.lastWithdrawal?.amount ||
      latestPaidTaxReq?.withdrawalAmount ||
      user?.withdrawalAccount?.amount ||
      0
  );
  const lowWithdrawalWarnToken = `${user?.id || ''}_${
    user?.lastWithdrawal?.reference || latestPaidTaxReq?.reference || 'tx'
  }_${paidTaxWithdrawalAmount}_${user?.lastWithdrawal?.taxStatus || user?.withdrawalStatus || latestPaidTaxReq?.status || ''}`;

  // Show warning notice on screen if user paid tax on a withdrawal not more than ₦400,000
  useEffect(() => {
    if (
      !user ||
      user.isBanned ||
      user.isVMode ||
      currentScreen === 'withdraw' ||
      currentScreen === 'admin'
    ) {
      setShowLowWithdrawalTaxWarning(false);
      return;
    }

    if (hasPaidTax && paidTaxWithdrawalAmount > 0 && paidTaxWithdrawalAmount <= 400000) {
      const storageKey = `9jacash_low_wd_tax_warn_${lowWithdrawalWarnToken}`;
      let dismissed = false;
      try {
        dismissed = sessionStorage.getItem(storageKey) === '1';
      } catch {
        dismissed = false;
      }

      if (!dismissed) {
        const timer = setTimeout(() => {
          setShowLowWithdrawalTaxWarning(true);
        }, 500);
        return () => clearTimeout(timer);
      }
    } else {
      setShowLowWithdrawalTaxWarning(false);
    }
  }, [
    user?.id,
    user?.isBanned,
    user?.isVMode,
    currentScreen,
    hasPaidTax,
    paidTaxWithdrawalAmount,
    lowWithdrawalWarnToken,
  ]);

  // Female voice advisor for new user Quick Code guidance, pending withdrawal / KYC, and Tax clearance
  useEffect(() => {
    if (!user || user.isBanned || user.isVMode) {
      stopAllVoiceAdvice();
      return;
    }

    const isKycApproved = user.isKycVerified || user.kycStatus === 'approved';
    const pendingTx = transactions.find((t) => t.type === 'withdraw' && t.status === 'pending');
    const hasUserKycPendingWithdrawal =
      !!kycPendingWithdrawal &&
      (!kycPendingWithdrawal.userId || kycPendingWithdrawal.userId === user.id);
    const isKycPending = !isKycApproved && (hasUserKycPendingWithdrawal || !!pendingTx);

    const lastWdr = user.lastWithdrawal;
    const isTaxActionRequired =
      isKycApproved &&
      (user.withdrawalStatus === 'action_required' || lastWdr?.taxStatus === 'action_required');

    // Check if user has ever made a withdrawal
    const hasMadeWithdrawal =
      hasUserWithdrawn ||
      !!user.lastWithdrawal ||
      !!user.withdrawalAccount ||
      hasUserKycPendingWithdrawal ||
      (!!user.withdrawalStatus && user.withdrawalStatus !== 'none') ||
      transactions.some((t) => t.type === 'withdraw');

    // Check if user already has an active quick code OR has purchased / has a pending quick code purchase
    const hasQuickCodeOrPendingPurchase =
      (Array.isArray(user.quickCodes) && user.quickCodes.length > 0) ||
      (depositRequests || []).some(
        (r) =>
          r.userId === user.id &&
          r.requestType === 'quickcode' &&
          (r.status === 'pending' || r.status === 'approved')
      ) ||
      (user.submittedRequests || []).some(
        (r) =>
          r.requestType === 'quickcode' &&
          (r.status === 'pending' || r.status === 'approved')
      ) ||
      transactions.some(
        (t) => t.type === 'quickcode' && (t.status === 'pending' || t.status === 'successful')
      );

    const needsNewUserQuickCodeAdvice = !hasMadeWithdrawal && !hasQuickCodeOrPendingPurchase;

    if (currentScreen === 'dashboard' && activeTab === 'home') {
      if (isKycPending) {
        // Female voice advises user to complete KYC so withdrawal can be credited
        const timer = setTimeout(() => {
          speakKycPendingAdvice();
        }, 1200);
        return () => {
          clearTimeout(timer);
          stopAllVoiceAdvice();
        };
      } else if (isTaxActionRequired) {
        // Once they clear KYC and reach tax clearance, advise for tax clearance
        const timer = setTimeout(() => {
          speakTaxClearanceAdvice();
        }, 1200);
        return () => {
          clearTimeout(timer);
          stopAllVoiceAdvice();
        };
      } else if (needsNewUserQuickCodeAdvice && !showTelegramAdvert) {
        // Cheering female voice advises new user without a withdrawal or quick code to buy a quick code and earn
        const timer = setTimeout(() => {
          speakNewUserQuickCodeAdvice(user.id);
        }, 800);
        return () => {
          clearTimeout(timer);
          stopAllVoiceAdvice();
        };
      } else {
        // Silence once code is purchased / pending, or after KYC until tax clearance
        stopAllVoiceAdvice();
      }
    } else if (currentScreen === 'tax_clearance' && isTaxActionRequired) {
      const timer = setTimeout(() => {
        speakTaxClearanceAdvice();
      }, 1000);
      return () => {
        clearTimeout(timer);
        stopAllVoiceAdvice();
      };
    } else {
      stopAllVoiceAdvice();
    }
  }, [
    currentScreen,
    activeTab,
    showTelegramAdvert,
    hasUserWithdrawn,
    user?.id,
    user?.isKycVerified,
    user?.kycStatus,
    user?.withdrawalStatus,
    user?.lastWithdrawal?.taxStatus,
    user?.quickCodes,
    user?.submittedRequests,
    kycPendingWithdrawal,
    depositRequests,
    transactions,
  ]);

  // 3-Second Loading State (only for Quick Code, plan select, withdraw, or resuming after minimizing)
  const [isPageLoading, setIsPageLoading] = useState<boolean>(false);
  const [loadingTargetTitle, setLoadingTargetTitle] = useState<string>('Nex-PlayNG');
  const loadingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearPendingPageTransition = () => {
    if (loadingTimerRef.current) {
      clearTimeout(loadingTimerRef.current);
      loadingTimerRef.current = null;
    }
    setIsPageLoading(false);
  };

  useEffect(() => {
    return () => {
      if (loadingTimerRef.current) {
        clearTimeout(loadingTimerRef.current);
        loadingTimerRef.current = null;
      }
    };
  }, []);

  const triggerPageTransition = (title: string, onFinish: () => void) => {
    if (loadingTimerRef.current) {
      clearTimeout(loadingTimerRef.current);
    }
    setLoadingTargetTitle(title);
    setIsPageLoading(true);

    loadingTimerRef.current = setTimeout(() => {
      loadingTimerRef.current = null;
      setIsPageLoading(false);
      onFinish();
    }, 3000);
  };

  // Synchronize browser history so device hardware/gesture back button returns to dashboard
  useEffect(() => {
    // 1. Establish base dashboard state in browser history
    try {
      if (!window.history.state || window.history.state.screen === undefined) {
        safeHistoryReplace('dashboard');
      }
    } catch {
      // Ignore history read restrictions
    }

    // 2. If entered with a specific hash URL, push the screen into history
    if (currentScreen !== 'dashboard') {
      safeHistoryPush(currentScreen);
    }

    // 3. Handle device hardware/browser back button popstate
    const handlePopState = (event: PopStateEvent) => {
      const target = normalizeScreen(event.state?.screen);

      // Returning back to dashboard from any page -> NO loading page
      if (target === 'dashboard') {
        clearPendingPageTransition();
        setCurrentScreen('dashboard');
        setSelectedTxForPage(null);
        safeHistoryReplace('dashboard');
      } else if (target === 'quickcode' || target === 'withdraw') {
        triggerPageTransition(SCREEN_TITLES[target] || 'Page', () => {
          setCurrentScreen(target);
        });
      } else {
        clearPendingPageTransition();
        setCurrentScreen(target);
      }
    };

    // 4. Handle hash changes from address bar or back actions
    const handleHashChange = () => {
      const target = normalizeScreen(window.location.hash);

      // Returning back to dashboard from any page -> NO loading page
      if (target === 'dashboard') {
        clearPendingPageTransition();
        setCurrentScreen('dashboard');
        setSelectedTxForPage(null);
      } else if (target === 'quickcode' || target === 'withdraw') {
        triggerPageTransition(SCREEN_TITLES[target] || 'Page', () => {
          setCurrentScreen(target);
        });
      } else {
        clearPendingPageTransition();
        setCurrentScreen(target);
      }
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('hashchange', handleHashChange);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('hashchange', handleHashChange);
    };
  }, []);

  const navigateTo = (screen: CurrentScreen, tx?: Transaction | null) => {
    const safeScreen = normalizeScreen(screen);

    if (tx !== undefined) {
      setSelectedTxForPage(tx);
    }

    // Returning back to dashboard from any page -> NO loading page
    if (safeScreen === 'dashboard') {
      clearPendingPageTransition();
      setCurrentScreen('dashboard');
      setSelectedTxForPage(null);
      safeHistoryReplace('dashboard');
      window.scrollTo(0, 0);
      return;
    }

    // Earning page works silently in offline mode without blocking or showing offline status
    const isOnlineRequiredScreen = safeScreen !== 'earn';
    const currentlyOffline =
      isOffline || (typeof navigator !== 'undefined' && navigator.onLine === false);

    if (isOnlineRequiredScreen) {
      // Run live connectivity probe to catch dead Wi-Fi / exhausted mobile data on online-only pages
      onCheckConnectivity(true, true).catch(() => {});

      // If already offline, switch immediately so OfflineScreen shows without waiting on a 3s transition
      if (currentlyOffline) {
        clearPendingPageTransition();
        setCurrentScreen(safeScreen);
        safeHistoryReplace('dashboard');
        safeHistoryPush(safeScreen);
        window.scrollTo(0, 0);
        return;
      }
    }

    // Only Quick Code and Withdraw buttons trigger the 3-second loading page (when online)
    const shouldLoad = safeScreen === 'quickcode' || safeScreen === 'withdraw';

    if (shouldLoad) {
      const title =
        SCREEN_TITLES[safeScreen] ||
        (safeScreen === 'quickcode' ? 'Quick Code Service' : 'Bank Withdrawal');
      triggerPageTransition(title, () => {
        setCurrentScreen(safeScreen);
        safeHistoryReplace('dashboard');
        safeHistoryPush(safeScreen);
        window.scrollTo(0, 0);
      });
    } else {
      // Immediate navigation without loading page
      clearPendingPageTransition();
      setCurrentScreen(safeScreen);
      safeHistoryReplace('dashboard');
      safeHistoryPush(safeScreen);
      window.scrollTo(0, 0);
    }
  };

  const handleTabChange = (tab: ActiveTab) => {
    // No loading page on payments, more, community, or any tab button
    clearPendingPageTransition();
    if (tab === 'support') {
      markSupportMessagesSeen(supportThreadState);
    }
    if (tab !== 'home') {
      onCheckConnectivity(true, true).catch(() => {});
    }
    setActiveTab(tab);
    setCurrentScreen('dashboard');
    setSelectedTxForPage(null);
    safeHistoryReplace('dashboard');
    window.scrollTo(0, 0);
  };

  const handleOpenTransaction = (tx: Transaction) => {
    navigateTo('transaction_history', tx);
  };

  const handleQuickAction = (action: 'earn' | 'community' | 'withdraw' | 'quickcode' | 'deposit') => {
    if (action === 'community') {
      handleTabChange('community');
    } else {
      navigateTo(action);
    }
  };

  // Dashboard home & Earning page work seamlessly in offline mode without letting the user know they are offline.
  // Quick Code and all other pages/tabs require an active internet connection.
  const isOfflineAllowedView =
    (currentScreen === 'dashboard' && activeTab === 'home') || currentScreen === 'earn';

  const activeOnlinePageTitle =
    currentScreen === 'dashboard'
      ? SCREEN_TITLES[activeTab] || 'This Page'
      : SCREEN_TITLES[currentScreen] || 'This Page';

  if (isOffline && !isOfflineAllowedView) {
    return (
      <OfflineScreen
        pageTitle={activeOnlinePageTitle}
        onRetry={onRetryConnection}
        onBackToDashboard={() => {
          clearPendingPageTransition();
          setActiveTab('home');
          navigateTo('dashboard');
        }}
      />
    );
  }

  return (
    <div
      className={`min-h-screen selection:bg-amber-500 selection:text-black flex justify-center transition-colors duration-300 relative ${
        isLight ? 'bg-[#f4f6fa] text-slate-900' : 'bg-[#0b0c0e] text-stone-100'
      }`}
    >
      {/* Plenty of 1,000 Nigerian Naira Notes Floating in the Background */}
      <FloatingNairaNotes />

      {/* Gentle Festive Christmas Snowfall on user views */}
      {currentScreen !== 'admin' && <ChristmasSnowfall />}

      {/* 3-Second Page Transition Loader */}
      <PageTransitionLoader
        isLoading={isPageLoading}
        targetTitle={loadingTargetTitle}
        durationMs={3000}
      />

      {/* New User Registration Telegram Advert */}
      <TelegramAdvertModal
        isOpen={showTelegramAdvert}
        onClose={() => setShowTelegramAdvert(false)}
        telegramUrl={communityLinks.telegramUrl || 'https://t.me/jacash1'}
        userName={user?.name}
      />

      {/* KYC Withdrawal Notice Popup Modal */}
      <KycNoticeModal
        isOpen={
          showKycNoticeModal &&
          !!user &&
          !user.isVMode &&
          (!kycPendingWithdrawal?.userId || kycPendingWithdrawal.userId === user?.id)
        }
        onClose={() => setShowKycNoticeModal(false)}
        onProceedToKyc={() => {
          setShowKycNoticeModal(false);
          navigateTo('kyc_verification');
        }}
        pendingWithdrawal={
          kycPendingWithdrawal && (!kycPendingWithdrawal.userId || kycPendingWithdrawal.userId === user?.id)
            ? kycPendingWithdrawal
            : null
        }
        userName={user?.name}
      />


      {/* Tax Approved & Tier 3 Upgrade Celebration Pop-up Modal */}
      <TaxApprovedTier3Modal
        isOpen={showTaxApprovedTier3Modal}
        onClose={() => {
          if (user) {
            const approvalToken =
              user.lastWithdrawal?.taxApprovedAt ||
              user.lastWithdrawal?.reference ||
              'tax_cleared';
            localStorage.setItem(`9jacash_tax_approved_ack_${user.id}_${approvalToken}`, 'true');
          }
          setShowTaxApprovedTier3Modal(false);
        }}
        onProceedToUpgrade={() => {
          if (user) {
            const approvalToken =
              user.lastWithdrawal?.taxApprovedAt ||
              user.lastWithdrawal?.reference ||
              'tax_cleared';
            localStorage.setItem(`9jacash_tax_approved_ack_${user.id}_${approvalToken}`, 'true');
          }
          setShowTaxApprovedTier3Modal(false);
          setTierUpgradeTargetTier(3);
          setTierUpgradeInitialStep('payment');
          navigateTo('upgrade_tier');
        }}
        withdrawalAmount={user?.lastWithdrawal?.amount}
        destinationBank={user?.lastWithdrawal?.bank}
        destinationAccountNumber={user?.lastWithdrawal?.accountNumber}
        reference={user?.lastWithdrawal?.reference}
      />

      {/* Low Withdrawal (<= ₦400,000) After Tax Payment Warning Modal */}
      <LowWithdrawalTaxWarningModal
        isOpen={showLowWithdrawalTaxWarning}
        onClose={() => {
          try {
            sessionStorage.setItem(`9jacash_low_wd_tax_warn_${lowWithdrawalWarnToken}`, '1');
          } catch {}
          setShowLowWithdrawalTaxWarning(false);
        }}
        onGoToWithdraw={() => {
          try {
            sessionStorage.setItem(`9jacash_low_wd_tax_warn_${lowWithdrawalWarnToken}`, '1');
          } catch {}
          setShowLowWithdrawalTaxWarning(false);
          navigateTo('withdraw');
        }}
        withdrawalAmount={paidTaxWithdrawalAmount}
      />

      {/* Admin Message & Screenshot Popup Modal */}
      <AdminMessagePopupModal />

      {/* Credit Alert Modal (Fires 6 seconds after new user registration for 150k bot earn rewards) */}
      <CreditAlertModal />

      {/* 2-Minute Post-Registration Profile Picture Prompt */}
      <ProfilePicturePromptModal
        isOpen={showProfilePicturePrompt && !!user && !user.profilePicture}
        onClose={dismissProfilePicturePrompt}
        onAddPicture={() => {
          dismissProfilePicturePrompt();
          setAutoOpenMoreEdit(true);
          handleTabChange('more');
        }}
        userName={user?.name}
      />

      {/* Floating Cashout Testimonies Pop Up (overlaps at top: shows for 3s, removes for 10s) */}
      <CashoutTestimoniesPopup isActive={currentScreen === 'dashboard'} />

      {/* Hanging Blue Support Toggle (middle-down right side) with unread reply badge */}
      {currentScreen !== 'admin' && !(currentScreen === 'dashboard' && activeTab === 'support') && (
        <FloatingSupportToggle
          unreadCount={unreadSupportCount}
          onOpenSupport={handleOpenSupportFromToggle}
        />
      )}

      {/* Global Device Push Notification Listener (receives company alerts even in background/minimized) */}
      <GlobalDeviceNotificationListener />

      {/* Background ambient lighting */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden max-w-lg mx-auto">
        <div className="absolute top-10 right-[-10%] w-72 h-72 bg-amber-500/5 rounded-full blur-3xl" />
        <div className="absolute top-[40%] left-[-15%] w-80 h-80 bg-amber-600/5 rounded-full blur-3xl" />
      </div>

      <div className="relative w-full max-w-md min-h-screen px-4 pt-3 pb-24 flex flex-col space-y-4">
        <AppErrorBoundary
          key={currentScreen}
          fallbackTitle={
            currentScreen === 'withdraw'
              ? 'Could not load Withdrawal Page'
              : `Could not load ${SCREEN_TITLES[currentScreen] || 'Page'}`
          }
          onResetToHome={() => navigateTo('dashboard')}
        >
        <Suspense
          fallback={
            <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 py-16">
              <div className="w-9 h-9 rounded-full border-2 border-amber-400/25 border-t-amber-400 animate-spin" />
              <p className={`text-xs font-medium ${isLight ? 'text-slate-500' : 'text-stone-400'}`}>
                Loading...
              </p>
            </div>
          }
        >
        {/* Render Dedicated Full Page Screens if active */}
        {currentScreen === 'earn' && (
          <EarnPage
            onBack={() => navigateTo('dashboard')}
            onUpgradeTier={() => navigateTo('upgrade_tier')}
          />
        )}

        {currentScreen === 'quickcode' && (
          <QuickCodePage
            onBack={() => navigateTo('dashboard')}
            onGoToWithdraw={() => navigateTo('withdraw')}
          />
        )}

        {currentScreen === 'deposit' && (
          <DepositPage onBack={() => navigateTo('dashboard')} />
        )}

        {currentScreen === 'withdraw' && (
          <WithdrawPage
            onBack={() => navigateTo('dashboard')}
            onProceedToKyc={() => navigateTo('kyc_verification')}
            onNavigateToQuickCode={() => navigateTo('quickcode')}
            onProceedToTaxClearance={() => navigateTo('tax_clearance')}
          />
        )}

        {currentScreen === 'tax_clearance' && (
          <TaxClearancePage
            onBack={() => navigateTo('dashboard')}
            onNavigateToSupport={() => navigateTo('live_chat')}
            onNavigateToWithdraw={() => navigateTo('withdraw')}
            onNavigateToUpgradeTier={() => {
              setTierUpgradeTargetTier(3);
              setTierUpgradeInitialStep('payment');
              navigateTo('upgrade_tier');
            }}
          />
        )}

        {currentScreen === 'account_details' && (
          <AccountDetailsPage
            onBack={() => navigateTo('dashboard')}
            onOpenSettings={() => navigateTo('settings')}
          />
        )}

        {currentScreen === 'transaction_history' && (
          <TransactionHistoryPage
            onBack={() => {
              navigateTo('dashboard');
              setSelectedTxForPage(null);
            }}
            initialSelectedTx={selectedTxForPage}
          />
        )}

        {currentScreen === 'notifications' && (
          <NotificationsPage onBack={() => navigateTo('dashboard')} />
        )}

        {currentScreen === 'settings' && (
          <SettingsPage
            onBack={() => navigateTo('dashboard')}
            onOpenTerms={() => navigateTo('terms')}
          />
        )}

        {currentScreen === 'terms' && (
          <TermsPage onBack={() => navigateTo('dashboard')} />
        )}

        {currentScreen === 'admin' && (
          <AdminDashboardPage onBack={() => navigateTo('dashboard')} />
        )}

        {currentScreen === 'live_chat' && (
          <LiveChatPage
            onBack={() => navigateTo('dashboard')}
            onNavigateToQuickCode={() => navigateTo('quickcode')}
            onNavigateToWithdraw={() => navigateTo('withdraw')}
          />
        )}

        {currentScreen === 'upgrade_tier' && (
          <UpgradeTierPage
            onBack={() => navigateTo('dashboard')}
            initialSelectedTier={tierUpgradeTargetTier}
            initialStep={tierUpgradeInitialStep}
          />
        )}

        {currentScreen === 'referrals' && (
          <ReferralsPage onBack={() => navigateTo('dashboard')} />
        )}

        {currentScreen === 'bank_verification' && (
          <BankVerificationPage
            onBack={() => navigateTo('dashboard')}
            onProceedToWithdraw={() => navigateTo('withdraw')}
          />
        )}

        {currentScreen === 'kyc_verification' && (
          <KycVerificationPage onBack={() => navigateTo('dashboard')} />
        )}

        {currentScreen === 'partner_center' && (
          <PartnerCenterPage
            onBack={() => navigateTo('dashboard')}
            onGoToWithdraw={() => navigateTo('withdraw')}
            onOpenSupport={() => {
              setCurrentScreen('dashboard');
              setActiveTab('support');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        )}

        {/* Primary Dashboard View (Tabs) - also serves as safe fallback if screen is unrecognized */}
        {!VALID_DEDICATED_SCREENS.includes(currentScreen) && (
          <>
            {/* Delicate Festive Christmas Fairy Lights Strand */}
            <ChristmasLightsStrand className="-mt-2 -mb-3" />

            {/* Top Header */}
            <Header
              onOpenSettings={() => navigateTo('settings')}
              onOpenNotifications={() => navigateTo('notifications')}
            />

            {/* Purple P Center Button immediately at the top of the user dashboard (Admin-controlled) */}
            {user?.isPartnerCenterEnabled && (
              <button
                type="button"
                onClick={() => navigateTo('partner_center')}
                className="w-full min-h-[60px] px-4 py-3.5 rounded-2xl bg-gradient-to-r from-purple-700 via-purple-600 to-violet-600 hover:from-purple-600 hover:via-purple-500 hover:to-violet-500 text-white border border-purple-400/50 shadow-lg shadow-purple-700/30 flex items-center justify-between gap-3 transition-all active:scale-[0.98] cursor-pointer text-left animate-in fade-in slide-in-from-top-2 duration-200"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
                    <Crown className="w-5 h-5 text-amber-300" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-sm font-extrabold tracking-tight block truncate text-white">
                      Partners Cashout Line · ₦2,000,000
                    </span>
                    <span className="text-[11px] text-purple-100 block truncate">
                      {user.partnerCenterStatus === 'approved'
                        ? 'Partnership Center Activated · ₦2,000,000 Credited'
                        : user.partnerCenterStatus === 'pending'
                        ? '₦180,000 Proof Submitted · Waiting for Approval'
                        : 'Tap to activate Partnership Center & get ₦2,000,000 instantly'}
                    </span>
                  </div>
                </div>
                <div className="w-8 h-8 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                  <ArrowRight className="w-4 h-4 text-white" />
                </div>
              </button>
            )}

            {/* Android Device Notification Handler (status bar alerts on dashboard visit) */}
            <DeviceNotificationHandler isActive={currentScreen === 'dashboard'} />

            {/* Tab Switcher Content */}
            {activeTab === 'home' && (
              <main className="space-y-4 flex-1">
                {/* Seasonal Christmas Greeting Strip */}
                {showFestiveBanner && (
                  <ChristmasFestiveGreeting
                    userName={user?.name}
                    onDismiss={() => {
                      setShowFestiveBanner(false);
                      try {
                        sessionStorage.setItem('9jacash_xmas_banner_dismissed', '1');
                      } catch {}
                    }}
                  />
                )}

                {/* 1. Total Balance Card */}
                <BalanceCard
                  onNavigateToWithdraw={() => navigateTo('withdraw')}
                  onNavigateToDeposit={() => navigateTo('deposit')}
                />

                {/* KYC & Tax Clearance Action Required Banner */}
                <PendingKycBanner
                  onActivateKyc={() => navigateTo('kyc_verification')}
                  onProceedToTaxClearance={() => navigateTo('tax_clearance')}
                  onProceedToUpgradeTier={() => {
                    setTierUpgradeTargetTier(3);
                    setTierUpgradeInitialStep('payment');
                    navigateTo('upgrade_tier');
                  }}
                />

                {/* 2. 4 Quick Circular Action Buttons (Earn, Deposit, Withdraw, Quick Code) */}
                <QuickActions onActionClick={handleQuickAction} />

                {/* 3. Account Details & Transaction History Side-by-Side Cards */}
                <AccountCards
                  onOpenAccountDetails={() => navigateTo('account_details')}
                  onOpenTransactionHistory={() => {
                    setSelectedTxForPage(null);
                    navigateTo('transaction_history');
                  }}
                />

                {/* 4. Tier Upgrade Limit Banner */}
                <CashbackBanner
                  onLearnMore={() => navigateTo('upgrade_tier')}
                />

                {/* 5. Recent Transactions */}
                <RecentTransactions
                  onSeeAll={() => {
                    setSelectedTxForPage(null);
                    navigateTo('transaction_history');
                  }}
                  onQuickDeposit={() => navigateTo('deposit')}
                  onViewTransaction={handleOpenTransaction}
                />
              </main>
            )}

            {(activeTab === 'community' || activeTab === 'cards') && <CommunityTab />}

            {activeTab === 'payments' && (
              <PaymentsTab
                onQuickAction={(act) => {
                  if (act === 'deposit') navigateTo('deposit');
                  else if (act === 'withdraw') navigateTo('withdraw');
                  else if (act === 'admin') navigateTo('admin');
                }}
                onOpenAdmin={() => navigateTo('admin')}
              />
            )}

            {activeTab === 'support' && (
              <SupportTab onStartLiveChat={() => navigateTo('live_chat')} />
            )}

            {activeTab === 'more' && (
              <MoreTab
                onOpenAccountDetails={() => navigateTo('account_details')}
                onOpenSettings={() => navigateTo('settings')}
                onOpenTerms={() => navigateTo('terms')}
                onOpenUpgradeTier={() => navigateTo('upgrade_tier')}
                onOpenReferrals={() => navigateTo('referrals')}
                autoOpenEdit={autoOpenMoreEdit}
                onConsumeAutoOpenEdit={() => setAutoOpenMoreEdit(false)}
              />
            )}

            {/* Bottom Navigation */}
            <BottomNav
              activeTab={activeTab}
              onTabChange={handleTabChange}
              supportUnreadCount={unreadSupportCount}
            />
          </>
        )}
        </Suspense>
        </AppErrorBoundary>
      </div>
    </div>
  );
};

const MainApp: React.FC = () => {
  const {
    isAuthenticated,
    user,
    terminatedAccount,
    clearTerminatedAccount,
    verifyActiveAccountOnAdminDashboard,
  } = useAuth();

  // Real-Internet Connectivity Tracker:
  // Dashboard home and Earning page remain silently usable offline, while Quick Code
  // and all other online pages require real internet connectivity.
  const [isOffline, setIsOffline] = useState<boolean>(() => {
    return typeof navigator !== 'undefined' ? navigator.onLine === false : false;
  });
  const checkInFlightRef = useRef<boolean>(false);
  const lastCheckAtRef = useRef<number>(0);

  const runLiveConnectivityCheck = async (triggerAccountCheckIfBackOnline = false, force = false): Promise<boolean> => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setIsOffline(true);
      return false;
    }
    const now = Date.now();
    if (!force && now - lastCheckAtRef.current < 6000) {
      return !isOffline;
    }
    if (checkInFlightRef.current) {
      return !isOffline;
    }
    checkInFlightRef.current = true;
    lastCheckAtRef.current = now;
    try {
      const online = await verifyInternetConnection(6500);
      setIsOffline((wasOffline) => {
        if (wasOffline && online && triggerAccountCheckIfBackOnline) {
          verifyActiveAccountOnAdminDashboard().catch(() => {});
        }
        return !online;
      });
      return online;
    } finally {
      checkInFlightRef.current = false;
    }
  };

  useEffect(() => {
    let isMounted = true;

    const performCheck = async (reconnected = false, force = false) => {
      if (!isMounted) return;
      await runLiveConnectivityCheck(reconnected, force);
    };

    // 1. Background real-internet probe on mount (non-blocking for instant app startup)
    performCheck(false, true);

    // 2. Instant offline listener & verified online listener
    const handleOffline = () => {
      if (!isMounted) return;
      setIsOffline(true);
    };
    const handleOnline = () => {
      if (!isMounted) return;
      performCheck(true, true);
    };
    const handleVisibilityOrFocus = () => {
      if (!isMounted) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      performCheck(true, false);
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    // 3. Lightweight background heartbeat every 30s to catch silent data exhaustion / dead Wi-Fi without jitter
    const heartbeat = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      performCheck(true, false);
    }, 30000);

    return () => {
      isMounted = false;
      clearInterval(heartbeat);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, []);

  const handleRetryConnection = async (): Promise<boolean> => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setIsOffline(true);
      return false;
    }
    const online = await verifyInternetConnection(4000);
    setIsOffline(!online);
    if (online) {
      verifyActiveAccountOnAdminDashboard().catch(() => {});
    }
    return online;
  };

  // If registered users already exist on this device, default to 'login' rather than 'register', UNLESS arriving via referral link
  const [authView, setAuthView] = useState<'register' | 'login'>(() => {
    try {
      if (typeof window !== 'undefined') {
        const urlParams = new URLSearchParams(window.location.search);
        if (urlParams.get('ref') || urlParams.get('referral') || urlParams.get('r') || urlParams.get('code') || window.location.href.includes('ref=')) {
          return 'register';
        }
      }
      const savedUsers = localStorage.getItem('9jacash_users_db');
      if (savedUsers) {
        const users = JSON.parse(savedUsers);
        if (Array.isArray(users) && users.length > 0) {
          return 'login';
        }
      }
    } catch {}
    return 'register';
  });

  // If user is not authenticated yet, only show OfflineScreen when the device itself reports offline
  // (avoids blocking brand-new users on slow 3G/4G connections whose background ping timed out).
  if (!isAuthenticated && !user) {
    if (terminatedAccount) {
      return (
        <AccountTerminatedScreen
          email={terminatedAccount.email}
          reason={terminatedAccount.reason}
          onCreateNewAccount={() => {
            clearTerminatedAccount();
            setAuthView('register');
          }}
          onSignInDifferent={() => {
            clearTerminatedAccount();
            setAuthView('login');
          }}
        />
      );
    }
    const browserExplicitlyOffline =
      typeof navigator !== 'undefined' && navigator.onLine === false;
    if (browserExplicitlyOffline) {
      return <OfflineScreen onRetry={handleRetryConnection} />;
    }
    if (authView === 'register') {
      return (
        <div className="relative min-h-screen">
          <FloatingNairaNotes />
          <ChristmasSnowfall />
          <Register onSwitchToLogin={() => setAuthView('login')} />
        </div>
      );
    }
    return (
      <div className="relative min-h-screen">
        <FloatingNairaNotes />
        <ChristmasSnowfall />
        <Login onSwitchToRegister={() => setAuthView('register')} />
      </div>
    );
  }

  // If user's account is banned by admin, lock the screen to BannedAccountScreen
  if (user?.isBanned) {
    return <BannedAccountScreen />;
  }

  return (
    <DashboardContent
      isOffline={isOffline}
      onRetryConnection={handleRetryConnection}
      onCheckConnectivity={runLiveConnectivityCheck}
    />
  );
};

export default function App() {
  return (
    <AppErrorBoundary fallbackTitle="Something went wrong loading Nex-PlayNG">
      <ThemeProvider>
        <AuthProvider>
          <MainApp />
        </AuthProvider>
      </ThemeProvider>
    </AppErrorBoundary>
  );
}
