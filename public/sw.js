/*
 * Service-worker kill switch.
 *
 * The Big Button no longer shows ads and has no service worker of its own. Some visitors may still have an
 * old ad-network worker installed from an earlier version of the site (it keeps running and can open
 * pop-ups and extra traffic). Browsers re-check a registered worker's URL, so shipping this file at /sw.js
 * replaces any worker registered there: it clears every cache, unregisters itself and reloads open tabs.
 */
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    try { var keys = await caches.keys(); await Promise.all(keys.map(function (k) { return caches.delete(k); })); } catch (e) { /* ignore */ }
    try { await self.registration.unregister(); } catch (e) { /* ignore */ }
    try {
      var clients = await self.clients.matchAll({ type: 'window' });
      clients.forEach(function (c) { try { c.navigate(c.url); } catch (e) { /* ignore */ } });
    } catch (e) { /* ignore */ }
  })());
});
