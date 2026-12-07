import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { BrandIcon } from '../Common/BrandIcon.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import { useTheme } from '../../context/ThemeContext.tsx';
import {
  subscribeToDeviceBroadcasts,
  subscribeToNotifications,
} from '../../services/firebase.ts';
import {
  APP_ALERT_BANNER_EVENT,
  ForegroundAppAlertPayload,
  claimBroadcastDeliveryOnce,
  clearAppNotificationBadge,
  detectDevicePlatform,
  getDeviceNotificationPermission,
  isInAppNotificationsEnabled,
  markBroadcastAsShown,
  sendDeviceNotification,
  syncDeviceSubscriber,
} from '../../utils/deviceNotifications.ts';

const BROADCAST_MAX_AGE_MS = 24 * 60 * 60 * 1000; // Only deliver fresh broadcasts within 24 hours

function resolveNotificationTimestamp(notif: {
  id?: string;
  timestamp?: number;
  date?: string;
  time?: string;
}): number | null {
  if (typeof notif.timestamp === 'number' && Number.isFinite(notif.timestamp) && notif.timestamp > 0) {
    return notif.timestamp;
  }
  // Extract epoch ms from standard IDs like dev_push_1733570000000
  if (typeof notif.id === 'string') {
    const match = notif.id.match(/(\d{13})/);
    if (match) {
      const parsed = Number(match[1]);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }
  if (notif.date) {
    const parsed = Date.parse(`${notif.date} ${notif.time || ''}`.trim());
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return null;
}

export const GlobalDeviceNotificationListener: React.FC = () => {
  const { user } = useAuth();
  const { isLight } = useTheme();
  const [activeBanner, setActiveBanner] = useState<ForegroundAppAlertPayload | null>(null);
  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 0. Render native-style foreground Nex-PlayNG app notification drop-down banner whenever an alert arrives
  useEffect(() => {
    const handleBanner = (event: Event) => {
      const customEvent = event as CustomEvent<ForegroundAppAlertPayload>;
      if (!customEvent?.detail) return;
      if (bannerTimerRef.current) {
        clearTimeout(bannerTimerRef.current);
      }
      setActiveBanner(customEvent.detail);
      bannerTimerRef.current = setTimeout(() => {
        setActiveBanner(null);
      }, 4500);
    };

    window.addEventListener(APP_ALERT_BANNER_EVENT, handleBanner);
    return () => {
      window.removeEventListener(APP_ALERT_BANNER_EVENT, handleBanner);
      if (bannerTimerRef.current) {
        clearTimeout(bannerTimerRef.current);
      }
    };
  }, []);

  // 1. Keep installed app device subscriber registration active in Firestore & clear app badge when opened
  useEffect(() => {
    syncDeviceSubscriber(user?.id, user?.name).catch(() => {});
    clearAppNotificationBadge();

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        clearAppNotificationBadge();
        syncDeviceSubscriber(user?.id, user?.name).catch(() => {});
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, [user]);

  // 2. Real-time device notification listener for the installed Nex-PlayNG app
  // Strictly delivers each admin broadcast ONCE per device using multi-layer deduplication.
  useEffect(() => {
    let isActive = true;
    const currentPlatform = detectDevicePlatform();

    const deliverBroadcastOnce = async (params: {
      id: string;
      title: string;
      body: string;
      actionUrl?: string;
      timestamp?: number | null;
      targetPlatform?: 'all' | 'android' | 'ios';
    }) => {
      if (!isActive || !params.id) return;

      if (
        params.targetPlatform &&
        params.targetPlatform !== 'all' &&
        params.targetPlatform !== currentPlatform
      ) {
        return;
      }

      // Skip expired/stale broadcasts (> 24h old) and mark them seen so they never re-check
      if (params.timestamp && Date.now() - params.timestamp > BROADCAST_MAX_AGE_MS) {
        markBroadcastAsShown(params.id);
        return;
      }

      const permission = getDeviceNotificationPermission();
      const canNotify = permission === 'granted' || isInAppNotificationsEnabled();
      if (!canNotify) return;

      const claimed = await claimBroadcastDeliveryOnce(params.id, params.title, params.body);
      if (!claimed || !isActive) return;

      sendDeviceNotification(params.title || 'Nex-PlayNG', {
        body: params.body,
        tag: `nexplay-broadcast-${params.id}`,
        renotify: false,
        showForegroundBanner: true,
        data: {
          url: params.actionUrl || '/',
          id: params.id,
          broadcastId: params.id,
        },
      }).catch((err) => {
        console.warn('App notification delivery error:', err);
      });
    };

    // Channel A: Dedicated device_broadcasts collection
    const unsubBroadcasts = subscribeToDeviceBroadcasts((broadcasts) => {
      if (!isActive || !broadcasts || broadcasts.length === 0) return;

      for (const broadcast of broadcasts) {
        if (!broadcast || !broadcast.id) continue;
        void deliverBroadcastOnce({
          id: broadcast.id,
          title: broadcast.title || 'Nex-PlayNG',
          body: broadcast.body,
          actionUrl: broadcast.actionUrl || '/',
          timestamp: broadcast.timestamp || resolveNotificationTimestamp({ id: broadcast.id }),
          targetPlatform: broadcast.targetPlatform,
        });
      }
    });

    // Channel B: Fallback via notifications collection (deduplicated against Channel A via shared broadcast ID)
    const unsubNotifs = subscribeToNotifications((notifs) => {
      if (!isActive || !notifs || notifs.length === 0) return;

      for (const notif of notifs) {
        if (!notif || !notif.id || !notif.isDevicePush) continue;
        const ts = resolveNotificationTimestamp(notif);
        // Never fire legacy undated notifications that have no resolvable recent timestamp
        if (!ts) {
          markBroadcastAsShown(notif.id);
          continue;
        }
        void deliverBroadcastOnce({
          id: notif.id,
          title: notif.title || notif.senderLabel || 'Nex-PlayNG',
          body: notif.desc,
          actionUrl: notif.actionUrl || '/',
          timestamp: ts,
          targetPlatform: notif.targetPlatform,
        });
      }
    });

    return () => {
      isActive = false;
      unsubBroadcasts();
      unsubNotifs();
    };
  }, []);

  if (!activeBanner) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-3 left-1/2 -translate-x-1/2 z-[99999] w-[calc(100%-24px)] max-w-sm animate-in fade-in slide-in-from-top-3 duration-200"
    >
      <div
        className={`rounded-2xl backdrop-blur-xl border p-3 flex items-start gap-3 transition-colors ${
          isLight
            ? 'bg-white/95 border-slate-200/90 shadow-2xl shadow-slate-900/15 text-slate-900'
            : 'bg-[#161820]/95 border-stone-700/80 shadow-2xl shadow-black/50 text-white'
        }`}
      >
        <div
          className={`w-10 h-10 rounded-xl overflow-hidden border shrink-0 shadow-md bg-[#090d16] ${
            isLight ? 'border-amber-400' : 'border-amber-400/40'
          }`}
        >
          <BrandIcon alt="Nex-PlayNG" className="w-full h-full object-cover" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span
              className={`text-[11px] font-extrabold truncate ${
                isLight ? 'text-amber-700' : 'text-amber-400'
              }`}
            >
              {activeBanner.title}
            </span>
            <span
              className={`text-[10px] shrink-0 font-medium ${
                isLight ? 'text-slate-500' : 'text-stone-400'
              }`}
            >
              now
            </span>
          </div>
          <p
            className={`text-xs leading-snug mt-0.5 line-clamp-3 ${
              isLight ? 'text-slate-700 font-medium' : 'text-stone-200'
            }`}
          >
            {activeBanner.body}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setActiveBanner(null)}
          className={`p-1 rounded-lg cursor-pointer shrink-0 transition-colors ${
            isLight
              ? 'text-slate-400 hover:text-slate-800 hover:bg-slate-100'
              : 'text-stone-400 hover:text-white hover:bg-stone-800'
          }`}
          aria-label="Dismiss notification"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
