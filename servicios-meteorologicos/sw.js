/* Servicios Meteorológicos Pinar del Río — service worker.
   Guarda la pantalla principal para que Chrome ofrezca instalar la app.
   Los documentos (Word/PDF) y avisos.json siempre se bajan de la red,
   nunca de la caché, para que cada pronóstico nuevo llegue tal cual.
   Lo mismo vale para archivos.json (regla de archivos, fase 4) y para
   las consultas a GitHub de los datos del admin (fase 4): son de otro
   La imagen del frente frío (imagen-frente-frio.jpg) también es siempre
   de la red: Henry la cambia a diario y no debe quedarse vieja en la caché.
   origen y el worker no las toca, para que el dato del día no se quede
   viejo en la caché.
   La página principal (index.html) también es SIEMPRE de la red cuando
   hay conexión (network-first): con cache-first, un teléfono que ya
   tenía guardada la versión vieja seguía viendo el Estaciones viejo
   («Sin datos todavía», sin botón Actualizar) aunque en GitHub ya
   estuviera la versión nueva. Solo sin conexión se usa la copia
   guardada.

   Notificaciones (fase 3):
   - "push": la recibe solo cuando un emisor Web Push se la manda al
     teléfono. GitHub Pages no tiene emisor: el emisor es OneSignal
     (cuenta gratuita, App ID en la app) o un Worker con claves VAPID.
     Sin emisor configurado, este evento simplemente no se dispara.
     OJO (4 dic 2026): el worker de OneSignal (push/) tiene su propio
     scope ("./push/") y NO comparte este scope: un scope solo admite
     un worker, y con el mismo scope se reemplazaban el uno al otro.
   - "notificationclick": al tocar la notificación, abre la app en la
     sección que toca (mañana, 5 días, ciclones, frente frío, lluvia
     o avisos), y si ya está abierta, le avisa para que abra esa vista.
   - "periodicsync": en Android Chrome, el navegador puede despertar
     al worker cada cierto tiempo para revisar avisos.json. Es un
     complemento, no es inmediato ni está garantizado. */
var CACHE = "servicios-pinar-v36";
var SHELL = ["./", "./index.html", "./manifest.json", "./iconos/icon-192.png", "./iconos/icon-512.png"];

self.addEventListener("install", function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      // Un archivo que falle no tumba la instalación entera: antes un solo
      // fallo en addAll dejaba al worker nuevo sin instalarse y el teléfono
      // se quedaba con el worker viejo para siempre.
      // v33: cada archivo con su propio tiempo máximo; antes un solo
      // archivo colgado dejaba la instalación pendiente para siempre.
      return Promise.all(SHELL.map(function (u) {
        return Promise.race([
          c.add(u),
          new Promise(function (res) { setTimeout(function () { res(null); }, 10000); })
        ]).catch(function () {});
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (e) {
  e.waitUntil(
    // v33: antes un caches.keys() o un caches.delete() que rechazara
    // dejaba la activación fallida y el worker viejo seguía mandando.
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k).catch(function () {}); }));
    }).catch(function () {}).then(function () { return self.clients.claim().catch(function () {}); })
  );
});

self.addEventListener("fetch", function (e) {
  if (e.request.method !== "GET") return;
  var url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return; // GitHub (datos del admin): siempre fresco, sin caché
  if (url.pathname.indexOf("/documentos/") !== -1) return; // documentos: siempre de la red
  if (url.pathname.indexOf("avisos.json") !== -1) return; // avisos: siempre frescos
  if (url.pathname.indexOf("archivos.json") !== -1) return; // regla de archivos: siempre fresca
  if (url.pathname.indexOf("record.json") !== -1) return; // récords (v23): siempre frescos, se regeneran cuando Henry mande el archivo actualizado
  if (url.pathname.indexOf("trabajadores.json") !== -1) return; // puerta de entrada (v25): siempre fresca, Henry cambia la lista y Muse marca los tomados
  if (url.pathname.indexOf("variables.json") !== -1) return; // variables del día (v28): siempre frescas, se guardan siempre y crece día a día
  if (url.pathname.indexOf("imagen-frente-frio.jpg") !== -1) return; // mapa del frente: siempre fresco, Henry lo cambia a diario
  if (url.pathname.indexOf("frente-") !== -1) return; // pronósticos de superficie del frente a 24/48/72 h (NHC/TAFB, v24): siempre frescos
  if (url.pathname.indexOf("lluvia-") !== -1) return; // mapas de lluvia (GFS/ECMWF): siempre frescos, se cambian a diario con cada corrida nueva
  if (url.pathname.indexOf("OneSignalSDKWorker.js") !== -1) return;
  // La página principal: SIEMPRE de la red si hay conexión (network-first).
  // Con cache-first, un teléfono con la versión vieja guardada seguía
  // viendo el Estaciones viejo aunque en GitHub ya estuviera la nueva.
  // Solo sin conexión se usa la copia guardada.
  // Con límite de 8 segundos: sin límite, una descarga colgada en una red
  // lenta dejaba la app instalada atascada en la pantalla del logo sin
  // pintar nada; a los 8 s se usa la copia guardada.
  var esPagina = e.request.mode === "navigate" ||
    url.pathname === "/" || url.pathname.endsWith("/index.html");
  if (esPagina) {
    // La descarga se guarda en una promesa reutilizable: si la primera
    // carrera expira a los 8 s, la descarga sigue en curso y el
    // respaldo la espera a ella en vez de empezar otra (así una red
    // lenta de 10 s sí llega, y una red colgada no deja respondWith
    // sin resolver: v33).
    var descarga = fetch(e.request).then(function (resp) {
      // v35: una respuesta no-OK (404/500) NO se guarda en caché y
      // NO se sirve si hay copia buena: antes el 404 quedaba
      // guardado y se servía en vez de la copia buena.
      if (resp && resp.ok) {
        var copy = resp.clone();
        caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
      }
      return resp;
    }).catch(function () { return null; });
    e.respondWith(
      Promise.race([
        descarga,
        new Promise(function (res) { setTimeout(function () { res(null); }, 8000); })
      ]).then(function (resp) {
        if (resp && resp.ok) return resp;
        return caches.match(e.request).then(function (r) {
          if (r) return r;
          return Promise.race([
            descarga,
            new Promise(function (res) { setTimeout(function () { res(null); }, 10000); })
          ]);
        });
      }).catch(function () { return caches.match(e.request); })
    );
    return;
  }
  e.respondWith(
    caches.match(e.request).then(function (r) {
      if (r) return r;
      // v33: la descarga con tiempo máximo; antes colgada dejaba
      // respondWith sin resolver. El respaldo es la caché (si no hay
      // copia, el recurso falla sin más; antes devolvía index.html
      // como si fuera el icono, que el navegador no puede usar).
      return Promise.race([
        fetch(e.request).then(function (resp) {
          // v35: como en la navegación, una respuesta no-OK no se
          // guarda: un 404 guardado se servía en vez del recurso bueno.
          if (resp && resp.ok) {
            var copy = resp.clone();
            caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
          }
          return resp;
        }),
        new Promise(function (res) { setTimeout(function () { res(null); }, 10000); })
      ]).then(function (resp) {
        if (resp) return resp;
        return caches.match(e.request);
      }).catch(function () { return caches.match(e.request); });
    })
  );
});

// ---------- Notificación push (llega con la app cerrada) ----------
self.addEventListener("push", function (e) {
  var d = { titulo: "Servicios Meteorológicos Pinar del Río", cuerpo: "", vista: "vista-avisos", tag: "aviso" };
  try {
    if (e.data) {
      var j = e.data.json();
      if (j.titulo) d.titulo = j.titulo;
      if (j.cuerpo) d.cuerpo = j.cuerpo;
      if (j.body) d.cuerpo = j.body;
      if (j.vista) d.vista = j.vista;
      if (j.tag) d.tag = j.tag;
    }
  } catch (err) {
    try { if (e.data) d.cuerpo = e.data.text(); } catch (err2) {}
  }
  var url = "./index.html?vista=" + d.vista;
  e.waitUntil(self.registration.showNotification(d.titulo, {
    body: d.cuerpo,
    icon: "iconos/icon-192.png",
    badge: "iconos/icon-192.png",
    tag: d.tag,
    data: { vista: d.vista, url: url }
  }));
});

// ---------- Al tocar la notificación, abrir su sección ----------
self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var datos = e.notification.data || {};
  var vista = datos.vista || "vista-avisos";
  var url = datos.url || ("./index.html?vista=" + vista);
  // v35: si avisar al cliente abierto falla (postMessage tira,
  // focus rechaza) o matchAll rechaza, se abre una ventana nueva
  // con la vista: antes el waitUntil quedaba rechazado y no se
  // abría nada.
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (lista) {
      for (var i = 0; i < lista.length; i++) {
        var c = lista[i];
        if (c.url.indexOf("servicios-meteorologicos") !== -1) {
          try { c.postMessage({ vista: vista }); } catch (err) { return self.clients.openWindow(url); }
          try {
            var f = c.focus();
            if (f && f.catch) return f.catch(function () { return self.clients.openWindow(url); });
            return f;
          } catch (err) { return self.clients.openWindow(url); }
        }
      }
      return self.clients.openWindow(url);
    }).catch(function () { return self.clients.openWindow(url); })
  );
});

// ---------- Revisión en segundo plano (Android Chrome) ----------
self.addEventListener("periodicsync", function (e) {
  if (e.tag !== "revisar-avisos") return;
  e.waitUntil(revisarAvisosFondo());
});

function vistaDeTipo(tipo) {
  var mapa = { manana: "vista-manana", cinco: "vista-5dias", ciclones: "vista-ciclones", frente: "vista-frente", lluvia: "vista-lluvia", avisos: "vista-avisos", estaciones: "vista-estaciones" };
  return mapa[tipo] || "vista-avisos";
}

// Copia de los avisos ya vistos en la caché del worker, por si
// IndexedDB está roto: sin ella, cada sincronización volvería a
// notificar lo mismo una y otra vez (v33).
var CLAVE_VISTOS_CACHE = "sw-vistos";
function leerVistosCache() {
  return caches.open(CACHE).then(function (c) { return c.match(CLAVE_VISTOS_CACHE); }).then(function (r) {
    if (!r) return [];
    return r.json().then(function (j) { return Array.isArray(j) ? j : []; }, function () { return []; });
  }).catch(function () { return []; });
}
function guardarVistosCache(vistos) {
  try {
    caches.open(CACHE).then(function (c) { c.put(CLAVE_VISTOS_CACHE, new Response(JSON.stringify(vistos))); }).catch(function () {});
  } catch (err) {}
}

function leerPrefsIDB() {
  return new Promise(function (res) {
    var hecho = false;
    function salir(p) { if (hecho) return; hecho = true; res(p); }
    // v33: IndexedDB con tiempo máximo; antes un open colgado dejaba
    // la sincronización pendiente hasta que el navegador matara al
    // worker. Si IndexedDB no responde o está roto, se prueban los
    // vistos guardados en la caché.
    var t = setTimeout(function () {
      leerVistosCache().then(function (v) { salir({ tipos: {}, vistos: v || [] }); }, function () { salir({ tipos: {}, vistos: [] }); });
    }, 5000);
    try {
      var req = indexedDB.open("spn-notif", 1);
      req.onsuccess = function () {
        try {
          var tx = req.result.transaction("kv", "readonly");
          var g = tx.objectStore("kv").get("prefs");
          g.onsuccess = function () { clearTimeout(t); salir(g.result || { tipos: {}, vistos: [] }); };
          g.onerror = function () { clearTimeout(t); salir({ tipos: {}, vistos: [] }); };
        } catch (err) { clearTimeout(t); salir({ tipos: {}, vistos: [] }); }
      };
      req.onerror = function () {
        clearTimeout(t);
        leerVistosCache().then(function (v) { salir({ tipos: {}, vistos: v || [] }); }, function () { salir({ tipos: {}, vistos: [] }); });
      };
    } catch (err) { clearTimeout(t); salir({ tipos: {}, vistos: [] }); }
  });
}

function guardarVistosIDB(vistos) {
  try {
    var req = indexedDB.open("spn-notif", 1);
    req.onsuccess = function () {
      try {
        var tx = req.result.transaction("kv", "readwrite");
        var g = tx.objectStore("kv").get("prefs");
        g.onsuccess = function () {
          var p = g.result || { tipos: {}, vistos: [] };
          p.vistos = vistos;
          tx.objectStore("kv").put(p, "prefs");
        };
      } catch (err) {}
    };
  } catch (err) {}
  // v33: guardar también en la caché (ver leerVistosCache).
  guardarVistosCache(vistos);
}

// v35: dos periodicsync a la vez no notifican dos veces: la
// segunda espera a la primera (la misma promesa).
var syncEnCurso = null;
function revisarAvisosFondo() {
  if (syncEnCurso) return syncEnCurso;
  // v33: fetch con tiempo máximo; antes un avisos.json colgado dejaba
  // la sincronización pendiente hasta que el navegador matara al worker.
  var conTiempo = Promise.race([
    fetch("avisos.json", { cache: "no-store" }).then(function (r) { return r.json(); }),
    new Promise(function (res) { setTimeout(function () { res(null); }, 20000); })
  ]);
  syncEnCurso = conTiempo.then(function (feed) {
    if (!feed) return;
    var lista = (feed && Array.isArray(feed.avisos)) ? feed.avisos : [];
    if (!lista.length) return;
    return leerPrefsIDB().then(function (prefs) {
      // v35: vistos corruptos (número u objeto) no tapan los avisos:
      // sin arreglo no hay vistos que respetar. Lo mismo para tipos.
      var vistos = Array.isArray(prefs.vistos) ? prefs.vistos : [];
      var tipos = (prefs.tipos && typeof prefs.tipos === "object" && !Array.isArray(prefs.tipos)) ? prefs.tipos : {};
      var ahora = Date.now();
      var nuevos = [];
      lista.forEach(function (av) {
        if (!av || !av.id || !av.tipo) return;
        if (vistos.indexOf(av.id) !== -1) return;
        if (tipos[av.tipo] === false) return;
        var ts = av.ts || 0;
        if (ts && ahora - ts > 12 * 60 * 60 * 1000) return;
        nuevos.push(av);
        vistos.push(av.id);
      });
      if (!nuevos.length) return;
      guardarVistosIDB(vistos);
      var promesas = nuevos.slice(0, 3).map(function (av) {
        return self.registration.showNotification(av.titulo || "Aviso", {
          body: av.cuerpo || "",
          icon: "iconos/icon-192.png",
          badge: "iconos/icon-192.png",
          tag: "aviso-" + av.id,
          data: { vista: vistaDeTipo(av.tipo), url: "./index.html?vista=" + vistaDeTipo(av.tipo) }
        });
      });
      return Promise.all(promesas);
    });
  }).catch(function () {});
  // Al terminar (también si falla) se libera la guarda, para que el
  // próximo sync pueda correr.
  syncEnCurso.then(function () { syncEnCurso = null; }, function () { syncEnCurso = null; });
  return syncEnCurso;
}
