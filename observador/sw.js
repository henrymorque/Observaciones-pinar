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
const CACHE = "synop-pinar-gh-v33"; // v33 (14 dic 2026, CAMBIO 36): el indicador comprueba GitHub de verdad, envíos con tiempo límite y reintento solo cada 2 min (Yunieski: la página decía "Con conexión" y las observaciones se quedaban en pendiente). v32 (3 dic 2026): la instalación ya no es todo o nada, para que la versión nueva llegue con la conexión floja (CAMBIO 33). v31 (3 dic 2026): cintillo un poquito más estrecho (CAMBIO 32). v30 (3 dic 2026): la caja se pone debajo del cintillo y el cintillo se encoge con el teclado abierto (CAMBIO 31). v29 (3 dic 2026): versión visible en el título + instalación sin caché HTTP + segundo aviso de resize (CAMBIO 30). v28 (3 dic 2026): la caja del código se queda visible con el teclado abierto (CAMBIO 29). v27 (3 dic 2026): ningún mensaje del grupo 56 en el modo experto (CAMBIO 28). v26 (2 dic 2026): grupo 56 en su sitio (tras la evaporación, antes del 57) y opcional (CAMBIO 23). v25: grupo 56 histórico de 5 cifras (CAMBIO 18). v24: errores en vivo en el modo experto (CAMBIO 17): los errores de coherencia del CAMBIO 16 salen mientras se escribe, sin esperar al =. v23: el modo experto detecta errores (CAMBIO 16). v22: botón "Escribir código" que abre el teclado (Infinix XOS / Tecno HiOS) + viewport resizes-content. v21: la caja experta ya no va dentro de la etiqueta <label>.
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
  // CAMBIO 33 (3 dic 2026): la instalación ya no es todo o nada. Con
  // la conexión floja del teléfono, si un archivo fallaba, el addAll
  // de antes rechazaba TODO y la versión nueva no se instalaba nunca:
  // Henry cerró la página 30 mil veces y no le llegaba nada. Ahora
  // cada archivo se intenta por separado: el que falle se trae de la
  // red al abrirse la página (el fetch ya hace eso: caché primero,
  // red si no está), y la versión nueva queda instalada aunque un
  // archivo llegue tarde.
  e.waitUntil(
    caches.open(CACHE).then((c) =>
      Promise.all(ARCHIVOS.map((u) =>
        c.add(new Request(u, { cache: "reload" })).catch(() => {})
      ))
    ).then(() => self.skipWaiting())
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
