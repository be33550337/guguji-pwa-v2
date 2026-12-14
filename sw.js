/* 咕菇机 PWA Service Worker
 * 原则：
 * 1. 仅缓存应用外壳静态资源，绝不缓存 AI API 请求、聊天内容、API Key 或任何私人数据。
 * 2. 缓存更新时仅清理旧的 guguji-shell-* CacheStorage，绝不触碰 localStorage 或 IndexedDB。
 * 3. 更新失败时保留旧版本可用；不强制打断正在进行的聊天或备份导入。
 */
const SW_CACHE_VERSION = "guguji-shell-v1.0.20-1";
const SHELL_ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png"
];

self.addEventListener("install", function (event) {
  event.waitUntil(
    caches.open(SW_CACHE_VERSION).then(function (cache) {
      return cache.addAll(SHELL_ASSETS);
    })
  );
});

self.addEventListener("activate", function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.map(function (key) {
          if (key.indexOf("guguji-shell-") === 0 && key !== SW_CACHE_VERSION) {
            return caches.delete(key);
          }
          return Promise.resolve();
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener("message", function (event) {
  const data = event.data || {};
  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }
  if (data.type === "CLEAR_APP_CACHE") {
    event.waitUntil(
      caches.keys().then(function (keys) {
        return Promise.all(
          keys.filter(function (k) { return k.indexOf("guguji-shell-") === 0; }).map(function (k) { return caches.delete(k); })
        );
      }).then(function () {
        if (event.source && typeof event.source.postMessage === "function") {
          event.source.postMessage({ type: "APP_CACHE_CLEARED", ok: true });
        }
      })
    );
  }
});

self.addEventListener("fetch", function (event) {
  const req = event.request;
  if (!req || req.method !== "GET") return;

  let url;
  try {
    url = new URL(req.url);
  } catch (_) {
    return;
  }

  // 绝不拦截或缓存跨域请求（如 AI API、模型拉取等）
  if (url.origin !== self.location.origin) return;

  // 绝不缓存携带鉴权头的请求
  if (req.headers && (req.headers.has("authorization") || req.headers.has("x-api-key"))) return;

  const isNav = req.mode === "navigate" || url.pathname.endsWith("/") || url.pathname.endsWith("/index.html");

  event.respondWith(
    caches.match(req, { ignoreSearch: isNav }).then(function (cached) {
      if (cached) return cached;
      return fetch(req).then(function (networkRes) {
        if (networkRes && networkRes.status === 200 && networkRes.type === "basic") {
          const clone = networkRes.clone();
          caches.open(SW_CACHE_VERSION).then(function (cache) {
            cache.put(req, clone).catch(function () {});
          });
        }
        return networkRes;
      }).catch(function () {
        if (isNav) {
          return caches.match("./index.html");
        }
        return new Response("Offline", { status: 503, statusText: "Offline" });
      });
    })
  );
});
