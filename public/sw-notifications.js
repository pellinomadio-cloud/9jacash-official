// Nex-PlayNG Native Installed App Notification Handlers (imported by both dev and production Service Workers)

const SEEN_BROADCASTS_CACHE = 'nexplay-seen-broadcasts-v1';
const BROADCAST_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function getSeenBroadcastCacheUrl(broadcastId) {
  return self.location.origin + '/__seen_broadcast__/' + encodeURIComponent(broadcastId);
}

function hasSeenBroadcastInCache(broadcastId) {
  if (!broadcastId || typeof caches === 'undefined') return Promise.resolve(false);
  return caches
    .open(SEEN_BROADCASTS_CACHE)
    .then((cache) => cache.match(getSeenBroadcastCacheUrl(broadcastId)))
    .then((match) => Boolean(match))
    .catch(() => false);
}

function markBroadcastSeenInCache(broadcastId) {
  if (!broadcastId || typeof caches === 'undefined') return Promise.resolve();
  return caches
    .open(SEEN_BROADCASTS_CACHE)
    .then((cache) => cache.put(getSeenBroadcastCacheUrl(broadcastId), new Response('1')))
    .catch(() => {});
}

function showNativeAppNotification(title, options) {
  const safeOptions = options || {};
  const data = Object.assign({ url: '/' }, safeOptions.data || {});
  const broadcastId = data.broadcastId || null;

  const notifOptions = {
    body: safeOptions.body || '',
    icon: safeOptions.icon || '/pwa-192x192.png',
    badge: safeOptions.badge || '/icon-badge.png',
    vibrate: safeOptions.vibrate || [200, 100, 200, 100, 300],
    tag: broadcastId
      ? 'nexplay-broadcast-' + broadcastId
      : safeOptions.tag || '9jacash-app-' + Date.now(),
    renotify: broadcastId ? false : safeOptions.renotify !== false,
    requireInteraction: false,
    silent: false,
    timestamp: Date.now(),
    data,
  };

  try {
    if (self.navigator && typeof self.navigator.setAppBadge === 'function') {
      self.navigator.setAppBadge(1).catch(() => {});
    }
  } catch {
    // Ignore unsupported Badging API
  }

  const showPromise = self.registration.showNotification(title || 'Nex-PlayNG', notifOptions);
  if (broadcastId) {
    return markBroadcastSeenInCache(broadcastId).then(() => showPromise);
  }
  return showPromise;
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  try {
    if (self.navigator && typeof self.navigator.clearAppBadge === 'function') {
      self.navigator.clearAppBadge().catch(() => {});
    }
  } catch {
    // Ignore
  }

  if (event.action === 'dismiss') {
    return;
  }

  const targetUrl = (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url && client.url.indexOf(self.location.origin) === 0 && 'focus' in client) {
          const targetFullUrl = new URL(targetUrl, self.location.origin).href;
          if (client.url !== targetFullUrl && 'navigate' in client && targetUrl !== '/') {
            return client.focus().then(() => client.navigate(targetFullUrl)).catch(() => client.focus());
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});

self.addEventListener('message', (event) => {
  if (!event.data) return;

  if (event.data.type === 'SHOW_DEVICE_NOTIFICATION' || event.data.type === 'SHOW_APP_NOTIFICATION') {
    const { title, options } = event.data;
    if (self.registration && typeof self.registration.showNotification === 'function') {
      event.waitUntil(showNativeAppNotification(title, options));
    }
  } else if (event.data.type === 'CLEAR_APP_BADGE') {
    try {
      if (self.navigator && typeof self.navigator.clearAppBadge === 'function') {
        self.navigator.clearAppBadge().catch(() => {});
      }
    } catch {
      // Ignore
    }
  }
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'Nex-PlayNG • Account Alert',
    body: 'Your Nex-PlayNG account is active. Tap to open the app.',
    icon: '/pwa-192x192.png',
    badge: '/icon-badge.png',
    vibrate: [200, 100, 200, 100, 300],
    tag: '9jacash-push-' + Date.now(),
    renotify: false,
    data: { url: '/' },
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = Object.assign({}, payload, parsed);
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }

  event.waitUntil(showNativeAppNotification(payload.title, payload));
});

self.addEventListener('periodicsync', (event) => {
  if (event.tag === '9jacash-check-broadcasts') {
    event.waitUntil(
      fetch(
        'https://firestore.googleapis.com/v1/projects/project-2901277293043662795/databases/(default)/documents/device_broadcasts?orderBy=timestamp%20desc&pageSize=1'
      )
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!data || !data.documents || data.documents.length === 0) return;
          const doc = data.documents[0];
          const fields = doc.fields || {};
          const docId =
            (fields.id && fields.id.stringValue) ||
            (doc.name ? doc.name.split('/').pop() : null);
          if (!docId) return;

          const tsField = fields.timestamp || {};
          const tsVal = Number(tsField.integerValue || tsField.doubleValue || 0);
          if (tsVal > 0 && Date.now() - tsVal > BROADCAST_MAX_AGE_MS) {
            return markBroadcastSeenInCache(docId);
          }

          return hasSeenBroadcastInCache(docId).then((alreadySeen) => {
            if (alreadySeen) return;
            const title = (fields.title && fields.title.stringValue) || 'Nex-PlayNG';
            const body =
              (fields.body && fields.body.stringValue) ||
              'New update available on your Nex-PlayNG app.';
            const actionUrl = (fields.actionUrl && fields.actionUrl.stringValue) || '/';
            return showNativeAppNotification(title, {
              body,
              tag: 'nexplay-broadcast-' + docId,
              renotify: false,
              data: { url: actionUrl, id: docId, broadcastId: docId },
            });
          });
        })
        .catch(() => {})
    );
  }
});
