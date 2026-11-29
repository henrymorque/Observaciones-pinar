/* sw.js — Service Worker de la página del observador.
   Guarda la aplicación en el teléfono la primera vez que se abre
   con conexión, para que el formulario funcione SIN conexión.
   - La aplicación (HTML, CSS, JS): caché primero, siempre disponible.
   - Los datos (API de GitHub): red primero, SIN caché; si no hay
     red, error y la observación queda pendiente en IndexedDB
     (eso lo maneja app.js).
   - NO se confía en Background Sync: el envío se reintenta al abrir
     la página, cuando vuelve la conexión (evento online) y con el
     botón "Sincronizar ahora". */
const CACHE = "synop-pinar-gh-v11"; // v11 (28 nov 2026): iR/iX lo primero en la Sección 1; las casillas de los grupos omitidos por el iR/iX manual se esconden (lluvia 6 h/3 h, tiempo ww/w1/w2); la lluvia 24 h nunca se esconde (FM-12 §4.15, no depende del iX)
const ARCHIVOS = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./synop.js",
  "./manifest.json",
  "./logo-insmet.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(ARCHIVOS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((nombres) =>
      Promise.all(nombres.filter((n) => n !== CACHE).map((n) => caches.delete(n)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  // API de GitHub y todo lo que no sea GET: red primero, sin caché
  // (la caché solo guarda archivos GET, y una subida PUT no se
  // puede guardar en caché: rompería la sincronización).
  if (e.request.method !== "GET" || url.origin === "https://api.github.com") {
    e.respondWith(
      fetch(e.request).catch(() => new Response(
        JSON.stringify({ ok: false, error: "Sin conexión" }),
        { status: 503, headers: { "Content-Type": "application/json" } }))
    );
    return;
  }
  // Todo lo demás (la aplicación): caché primero, red si no está
  e.respondWith(
    caches.match(e.request).then((res) =>
      res || fetch(e.request).then((net) => {
        const copia = net.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copia));
        return net;
      }).catch(() => caches.match("./index.html"))
    )
  );
});
