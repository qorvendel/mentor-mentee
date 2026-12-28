// Externalized PWA install prompt listener & Service Worker registration.
(function () {
  window.deferredPrompt = null;

  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    window.deferredPrompt = e;
    window.dispatchEvent(new CustomEvent('pwa-prompt-ready'));
  });

  window.addEventListener('appinstalled', function () {
    window.deferredPrompt = null;
    window.dispatchEvent(new CustomEvent('pwa-installed'));
  });

  if (!('serviceWorker' in navigator)) return;

  var host = location.hostname;
  var isLocalDev =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '[::1]' ||
    host === '::1' ||
    location.port === '3000' ||
    location.port === '5173';

  window.addEventListener('load', function () {
    if (isLocalDev) {
      // Never leave a production service worker controlling the local Vite dev server.
      navigator.serviceWorker
        .getRegistrations()
        .then(function (registrations) {
          return Promise.all(
            registrations.map(function (registration) {
              return registration.unregister();
            })
          );
        })
        .then(function () {
          if (window.caches && caches.keys) {
            return caches.keys().then(function (keys) {
              return Promise.all(
                keys.map(function (key) {
                  return caches.delete(key);
                })
              );
            });
          }
        })
        .catch(function () {
          /* unsupported / private mode */
        });
      return;
    }

    navigator.serviceWorker.register('/sw.js').catch(function () {
      /* service worker registration optional */
    });
  });
})();
