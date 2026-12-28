// public/sw.js — Service Worker v7: offline, background sync, push notifications
const CACHE = "afine-v9";
const FOTOS = "afine-fotos"; // fotos ainda não enviadas: nunca apagar na troca de versão
const STATIC = ["/", "/index.html", "/logo.png", "/manifest.json"];

// ── Install: cache static assets ──────────────────────────────────────────────
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(STATIC)));
  self.skipWaiting();
});

// ── Activate: clean old caches ────────────────────────────────────────────────
self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE && k !== FOTOS).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// ── Fetch: network-first for Firebase, cache-first for static ─────────────────
self.addEventListener("fetch", e => {
  if (
    e.request.url.includes("firebase") ||
    e.request.url.includes("googleapis") ||
    e.request.url.includes("firestore") ||
    e.request.method !== "GET"
  ) {
    e.respondWith(
      fetch(e.request).catch(() => caches.match(e.request))
    );
    return;
  }

  // Fotos tiradas sem internet, guardadas no aparelho
  if (e.request.url.startsWith(self.location.origin + "/foto-local/")) {
    e.respondWith(caches.open(FOTOS).then(c => c.match(e.request.url)).then(r => r || new Response("", { status: 404 })));
    return;
  }

  // Arquivos com código no nome nunca mudam: usa a cópia guardada
  if (e.request.url.startsWith(self.location.origin + "/static/")) {
    e.respondWith(
      caches.match(e.request).then(cached => cached || fetch(e.request).then(res => {
        if (res && res.status === 200 && res.type === "basic" && !(res.headers.get("content-type") || "").includes("text/html")) {
          const clone = res.clone();
          caches.open(CACHE).then(c => c.put(e.request, clone));
        }
        return res;
      }))
    );
    return;
  }

  // Página, JS e CSS: network-first para os deploys chegarem imediatamente
  const isPagina = e.request.mode === "navigate";
  if (isPagina || e.request.url.match(/\.(js|css)(\?|$)/)) {
    e.respondWith(
      fetch(e.request).then(res => {
        if (res && res.status === 200 && res.type === "basic") {
          const clone = res.clone();
          caches.open(CACHE).then(c => c.put(e.request, clone));
        }
        return res;
      }).catch(() => caches.match(e.request)
        .then(cached => cached || (isPagina ? caches.match("/index.html") : undefined)))
    );
    return;
  }

  e.respondWith(
    caches.match(e.request).then(cached => {
      const networkFetch = fetch(e.request).then(res => {
        if (res && res.status === 200 && res.type === "basic") {
          const clone = res.clone();
          caches.open(CACHE).then(c => c.put(e.request, clone));
        }
        return res;
      });
      // Cache first (fast), background revalidate para outros assets
      return cached || networkFetch.catch(() => caches.match("/index.html"));
    })
  );
});

// ── Background Sync: avisar app para processar fila offline ───────────────────
self.addEventListener("sync", e => {
  if (e.tag === "afine-offline-queue") {
    e.waitUntil(notifyClientsToSync());
  }
});

async function notifyClientsToSync() {
  const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  clients.forEach(client => client.postMessage({ type: "SYNC_QUEUE" }));
}

// ── Message from app ──────────────────────────────────────────────────────────
self.addEventListener("message", e => {
  if (e.data?.type === "SKIP_WAITING") self.skipWaiting();
  if (e.data?.type === "REGISTER_SYNC") {
    self.registration.sync?.register("afine-offline-queue").catch(() => {});
  }
});
