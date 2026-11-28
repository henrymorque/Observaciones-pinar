/* =====================================================================
   app.js — Página del observador (PWA offline-first)
   ---------------------------------------------------------------------
   - El formulario arma el código AAXX en vivo (synop.js).
   - La observación se guarda en IndexedDB como PENDIENTE y se envía
     a GitHub cuando hay conexión (al abrir la página, cuando vuelve
     la conexión, o con el botón "Sincronizar ahora"). Cada observación
     queda como un archivo en el repositorio y solo entonces se marca
     como ENVIADA.
   - Sin conexión nada se pierde: queda en el teléfono. El botón de
     respaldo copia las pendientes como texto SYNOP para WhatsApp.
   - La estación se elige una vez y queda guardada en este teléfono.
   - Borrador automático: si se cierra a mitad de la observación, el
     formulario queda como estaba.
   ===================================================================== */
"use strict";

/* ---------- CONFIGURACIÓN: GITHUB ----------
   Las observaciones se guardan en el repositorio
   henrymorque/Observaciones-pinar, una por archivo, con la API
   de GitHub (https://api.github.com). El token es una llave fina
   (fine-grained) con permiso Contents de lectura y escritura,
   SOLO para ese repositorio.
   IMPORTANTE (27 nov 2026): el token NUNCA va escrito en este
   archivo. GitHub lo detecta en los repositorios públicos y lo
   revoca en minutos. El token se escribe UNA VEZ en la propia
   página (sección "Clave de GitHub" abajo) y queda guardado SOLO
   en este teléfono (localStorage). Nunca sale del teléfono ni se
   sube al repositorio. */
const CLAVE_TOKEN = "synop_github_token";
function obtenerToken() {
  try { return (localStorage.getItem(CLAVE_TOKEN) || "").trim(); }
  catch (e) { return ""; }
}
function guardarToken(v) {
  try { localStorage.setItem(CLAVE_TOKEN, (v || "").trim()); } catch (e) {}
}
const GH_OWNER = "henrymorque";
const GH_REPO = "Observaciones-pinar";
const GH_API = "https://api.github.com";

const DB_NOMBRE = "observaciones-pinar";
const DB_TIENDA = "observaciones";
const CLAVE_BORRADOR = "synop_borrador";
const CLAVE_ESTACION = "synop_estacion";
const CLAVE_ULTIMA = "synop_ultima_obs"; // última observación enviada (para "Copiar la anterior")

/* Cs: estado del cielo en los trópicos (Tabla 19 del documento FM-12).
   Textos acortados del documento oficial; el código es el que vale. */
const CS = {
  "0": "Cúmulos pequeños, menos de 2/8 del cielo",
  "1": "Cúmulos medianos, menos de 5/8; sin nubes medias ni altas",
  "2": "Cúmulos con torretas que crecen y se disuelven rápido",
  "3": "Cúmulos con torretas inclinadas a barlovento",
  "4": "Cúmulos con torretas inclinadas a sotavento",
  "5": "Cúmulos congestus altos, sin racimos ni líneas",
  "6": "Cumulonimbos aislados o racimos de torretas, con chubascos",
  "7": "Muchos cúmulos hasta la troposfera media, con capas medias o cirroestratos",
  "8": "Nubes medias densas y continuas, con cumulonimbos que las penetran",
  "9": "Capas continuas de nubes medias o cirroestratos, con Cb en líneas o bandas, lluvias fuertes",
  "/": "Se desconoce o no corresponde a ninguna descripción",
};
const ROSA = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSO", "SO", "OSO", "O", "ONO", "NO", "NNO"];
const VIS_KM = [0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.5, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 18, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70];
const HORA_CUBA = { 0: "8:00 p. m.", 3: "11:00 p. m.", 6: "2:00 a. m.", 9: "5:00 a. m.", 12: "8:00 a. m.", 15: "11:00 a. m.", 18: "2:00 p. m.", 21: "5:00 p. m." };

const $ = (id) => document.getElementById(id);

/* ---------------- Llenar los menús ---------------- */
function opcion(select, valor, texto, deshabilitado) {
  const o = document.createElement("option");
  o.value = valor; o.textContent = texto;
  if (deshabilitado) o.disabled = true;
  select.appendChild(o);
}
function llenarSelect(select, tabla, conElige) {
  select.innerHTML = "";
  if (conElige) opcion(select, "", "Elige…");
  Object.keys(tabla).forEach((k) => opcion(select, k, k + " – " + tabla[k]));
}

function llenarMenus() {
  const selEst = $("estacion");
  ESTACIONES.forEach((e) => {
    opcion(selEst, e.codigo,
      e.codigo + " – " + e.nombre + (e.municipio !== "—" ? " (" + e.municipio + ")" : ""),
      !!e.pendiente);
  });
  const selHora = $("hora");
  HORAS_SINOPTICAS.forEach((h) => {
    const hh = String(h).padStart(2, "0");
    opcion(selHora, h, hh + ":00 UTC · " + HORA_CUBA[h] + " en Cuba");
  });
  const selDir = $("vientoDir");
  opcion(selDir, "", "Elige…");
  opcion(selDir, "calma", "Calma (sin viento)");
  for (let g = 10; g <= 360; g += 10) {
    const rosa = ROSA[Math.round(g / 22.5) % 16];
    opcion(selDir, String(g), g + "° (" + rosa + ")");
  }
  const selVis = $("visKm");
  opcion(selVis, "", "Elige…");
  Object.keys(VV_ESPECIAL).forEach((k) => {
    const kmAprox = { "90": 0.05, "91": 0.05, "92": 0.2, "93": 0.5, "94": 1, "95": 2, "96": 4, "97": 10, "98": 20, "99": 50 }[k];
    opcion(selVis, "VV" + k, "Niebla: " + VV_ESPECIAL[k] + " (código " + k + ")");
    selVis.lastChild.dataset.km = kmAprox;
  });
  VIS_KM.forEach((km) => opcion(selVis, String(km), km + " km"));
  llenarSelect($("hNube"), H_BASE_NUBE, true);
  const selNub = $("nubTotal");
  opcion(selNub, "", "Elige…");
  for (let n = 0; n <= 8; n++) opcion(selNub, String(n), n + (n === 0 ? " – Despejado" : n === 8 ? " – Cubierto" : " octas"));
  opcion(selNub, "9", "9 – Cielo invisible (niebla, etc.)");
  llenarSelect($("tendA"), TENDENCIA, true);
  llenarSelect($("ww"), WW, true);
  llenarSelect($("w1"), W1W2, true);
  llenarSelect($("w2"), W1W2, true);
  const selNh = $("nh");
  opcion(selNh, "", "Elige…");
  for (let n = 0; n <= 8; n++) opcion(selNh, String(n), n + " octas");
  opcion(selNh, "/", "/ – No se observa");
  llenarSelect($("cl"), CL, true);
  llenarSelect($("cm"), CM, true);
  llenarSelect($("ch"), CH, true);
  llenarSelect($("sueloE"), ESTADO_SUELO, true);
  llenarSelect($("cs"), CS, false);
  ["dl", "dm", "dh"].forEach((id) => llenarSelect($(id), COMPAS_0, false));
  llenarSelect($("g57C"), TIPONUBE, true);
  llenarSelect($("g57Da"), DIR_57, true);
  llenarSelect($("g57Ec"), EC_57, true);
  llenarSelect($("g1Vel"), VEL_NUBES, true);
  ["g1Dir", "g2DirM", "g2DirH", "dirBajas", "dirMedias", "dirAltas"].forEach((id) => {
    const s = $(id);
    opcion(s, "", "Elige…");
    for (let g = 0; g <= 350; g += 10) opcion(s, String(g), g + "°");
    opcion(s, "360", "360° (N)");
  });
  $("cs").value = "/";
  ["dl", "dm", "dh"].forEach((id) => { $(id).value = "9"; });
}

/* ---------------- Capas de nubes (8NChh) ---------------- */
function agregarCapa(valores) {
  const div = document.createElement("div");
  div.className = "capa";
  div.innerHTML =
    '<button type="button" class="quitar" title="Quitar capa">✕</button>' +
    '<label>Nivel de la nube <select class="capa-nivel">' +
    '<option value="CL">Baja</option><option value="CM">Media</option><option value="CH">Alta</option></select></label>' +
    '<label>Tipo <select class="capa-tipo"></select></label>' +
    '<div class="fila"><label>Cantidad (octas) <select class="capa-n">' +
    [0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) => "<option value='" + n + "'>" + n + "</option>").join("") +
    '</select></label>' +
    '<label>Base (m) <input type="number" class="capa-base" min="0" max="12000" step="50" inputmode="numeric" placeholder="Ej.: 600"></label></div>';
  const nivel = div.querySelector(".capa-nivel");
  const tipo = div.querySelector(".capa-tipo");
  const rellenarTipo = () => {
    const tabla = nivel.value === "CL" ? CL : nivel.value === "CM" ? CM : CH;
    tipo.innerHTML = "";
    Object.keys(tabla).forEach((k) => {
      if (k === "/") return;
      const o = document.createElement("option");
      o.value = k; o.textContent = k + " – " + tabla[k];
      tipo.appendChild(o);
    });
  };
  nivel.addEventListener("change", rellenarTipo);
  rellenarTipo();
  div.querySelector(".quitar").addEventListener("click", () => { div.remove(); actualizarVista(); });
  div.querySelectorAll("select, input").forEach((el) => el.addEventListener("input", actualizarVista));
  if (valores) {
    nivel.value = valores.nivel || "CL";
    rellenarTipo();
    tipo.value = valores.tipo || "1";
    div.querySelector(".capa-n").value = valores.n || "1";
    div.querySelector(".capa-base").value = valores.baseM != null ? valores.baseM : "";
  }
  $("lista-capas").appendChild(div);
}

/* ---------------- Leer el formulario ---------------- */
function num(id) {
  const v = $(id).value;
  if (v === "") return null;
  const n = Number(v);
  return isFinite(n) ? n : null; // un "-" solo, sin dígitos, es vacío
}
function leerFormulario() {
  const dirViento = $("vientoDir").value;
  const visSel = $("visKm");
  let visKm = null, vvEspecial = null;
  if (visSel.value) {
    if (visSel.value.startsWith("VV")) {
      vvEspecial = visSel.value.slice(2);
      visKm = Number(visSel.selectedOptions[0].dataset.km);
    } else visKm = Number(visSel.value);
  }
  const capas = [];
  document.querySelectorAll("#lista-capas .capa").forEach((c) => {
    capas.push({
      nivel: c.querySelector(".capa-nivel").value,
      tipo: c.querySelector(".capa-tipo").value,
      n: c.querySelector(".capa-n").value,
      baseM: c.querySelector(".capa-base").value === "" ? null : Number(c.querySelector(".capa-base").value),
    });
  });
  const obs = {
    estacion: $("estacion").value,
    fecha: $("fecha").value,
    hora: Number($("hora").value),
    horaReal: $("horaReal").value || null,
    nota: $("nota").value.trim(),
    vientoCalma: dirViento === "calma",
    vientoDir: dirViento === "calma" || dirViento === "" ? null : Number(dirViento),
    vientoVel: num("vientoVel"),
    visKm, vvEspecial,
    h: $("hNube").value || null,
    nubTotal: $("nubTotal").value === "" ? null : $("nubTotal").value,
    temp: num("temp"),
    rocio: num("rocio"),
    pEst: num("pEst"),
    pMar: num("pMar"),
    tendA: $("tendA").value || null,
    tendCambio: num("tendCambio"),
    lluvia6h: $("sinDatoLluvia").checked ? null : num("lluvia6h"),
    lluvia6hTraza: $("lluvia6hTraza").checked,
    sinTiempo: $("sinFenomeno").checked,
    ww: $("ww").value || null,
    w1: $("w1").value || null,
    w2: $("w2").value || null,
    nh: $("nh").value || null,
    cl: $("cl").value || null,
    cm: $("cm").value || null,
    ch: $("ch").value || null,
    tMax: num("tMax"),
    tMin: num("tMin"),
    cambio24h: num("cambio24h"),
    lluvia24h: num("lluvia24h"),
    lluvia24hTraza: $("lluvia24hTraza").checked,
    evap: num("evap"),
    evapInstr: "0",
    cs: $("cs").value,
    dl: $("dl").value, dm: $("dm").value, dh: $("dh").value,
    dirBajas: $("dirBajas").value === "" ? null : Number($("dirBajas").value),
    dirMedias: $("dirMedias").value === "" ? null : Number($("dirMedias").value),
    dirAltas: $("dirAltas").value === "" ? null : Number($("dirAltas").value),
    sueloE: $("sueloE").value || null,
    g57: $("tieneG57").checked,
    g57C: $("g57C").value || null,
    g57Da: $("g57Da").value || null,
    g57Ec: $("g57Ec").value || null,
    sec5g1: $("tieneG1").checked,
    sec5DirBajas: $("g1Dir").value === "" ? null : Number($("g1Dir").value),
    sec5VelBajas: $("g1Vel").value || null,
    sec5g2: $("tieneG2").checked,
    sec5DirMedias: $("g2DirM").value === "" ? null : Number($("g2DirM").value),
    sec5DirAltas: $("g2DirH").value === "" ? null : Number($("g2DirH").value),
    capas,
  };
  return obs;
}

/* ---------------- Vista según la hora ---------------- */
function actualizarSecciones() {
  const hora = Number($("hora").value);
  // La Sección 3 se llena en TODAS las horas (Henry, 27 nov 2026):
  // ya no se esconde en las intermedias. La evaporación sí sigue
  // solo a las 00/06/12, que es cuando se mide.
  $("fila-evap").style.display = [0, 6, 12].includes(hora) ? "" : "none";
  const mes = $("fecha").value ? Number($("fecha").value.slice(5, 7)) : new Date().getUTCMonth() + 1;
  const temporada = enTemporadaCiclonica(mes);
  $("bloque-grupo0").style.display = temporada ? "" : "none";
  $("bloque-grupo56").style.display = temporada ? "none" : "";
  $("bloque-ww").style.display = $("sinFenomeno").checked ? "none" : "";
  $("bloque-g57").hidden = !$("tieneG57").checked;
  $("bloque-g1").hidden = !$("tieneG1").checked;
  $("bloque-g2").hidden = !$("tieneG2").checked;
}

/* ---------------- Código en vivo + validación ---------------- */
let ultimoCodigoValido = "";
function actualizarVista() {
  actualizarSecciones();
  const obs = leerFormulario();
  const errores = validar(obs);
  // Grupo 56 (fuera de temporada): las 3 direcciones son obligatorias
  const mes = obs.fecha ? Number(obs.fecha.slice(5, 7)) : 0;
  if (!enTemporadaCiclonica(mes)) {
    if (obs.dirBajas == null) errores.push("Falta: dirección de las nubes bajas (grupo 56).");
    if (obs.dirMedias == null) errores.push("Falta: dirección de las nubes medias (grupo 56).");
    if (obs.dirAltas == null) errores.push("Falta: dirección de las nubes altas (grupo 56).");
  }
  if (obs.g57 && (!obs.g57C || !obs.g57Da || !obs.g57Ec))
    errores.push("Falta: completa el tipo, la dirección y la altura de la nube (grupo 57).");
  if (obs.sec5g1 && (obs.sec5DirBajas == null || !obs.sec5VelBajas))
    errores.push("Falta: dirección y velocidad de las nubes bajas (grupo 1 de la Sección 5).");
  if (obs.sec5g2 && (obs.sec5DirMedias == null || obs.sec5DirAltas == null))
    errores.push("Falta: dirección de las nubes medias y altas (grupo 2 de la Sección 5).");
  const divErr = $("errores");
  if (errores.length === 0) {
    try {
      const r = generarSynop(obs);
      ultimoCodigoValido = r.synop;
      $("codigoAAXX").value = r.synop;
      divErr.innerHTML = '<p class="ok">✓ El código está completo y bien formado.</p>';
    } catch (e) {
      $("codigoAAXX").value = "";
      divErr.innerHTML = "<p>No se pudo armar el código: " + e.message + "</p>";
    }
  } else {
    $("codigoAAXX").value = "";
    divErr.innerHTML = errores.map((e) => "<p>• " + e + "</p>").join("");
  }
  guardarBorrador();
}

/* ---------------- Borrador automático ---------------- */
let temporizadorBorrador = null;
function guardarBorrador() {
  clearTimeout(temporizadorBorrador);
  temporizadorBorrador = setTimeout(() => {
    const datos = {};
    document.querySelectorAll("input, select, textarea").forEach((el) => {
      if (el.id) datos[el.id] = el.type === "checkbox" ? el.checked : el.value;
    });
    datos.capas = [];
    document.querySelectorAll("#lista-capas .capa").forEach((c) => {
      datos.capas.push({
        nivel: c.querySelector(".capa-nivel").value,
        tipo: c.querySelector(".capa-tipo").value,
        n: c.querySelector(".capa-n").value,
        baseM: c.querySelector(".capa-base").value,
      });
    });
    try { localStorage.setItem(CLAVE_BORRADOR, JSON.stringify(datos)); } catch (e) { /* sin espacio */ }
  }, 300);
}
function restaurarBorrador() {
  let datos = null;
  try { datos = JSON.parse(localStorage.getItem(CLAVE_BORRADOR) || "null"); } catch (e) {}
  if (!datos) return false;
  Object.keys(datos).forEach((id) => {
    if (id === "capas") return;
    const el = $(id);
    if (!el) return;
    if (el.type === "checkbox") el.checked = !!datos[id];
    else el.value = datos[id];
  });
  (datos.capas || []).forEach((c) => agregarCapa(c));
  return true;
}

/* ---------------- IndexedDB ---------------- */
function abrirDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NOMBRE, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      const tienda = db.createObjectStore(DB_TIENDA, { keyPath: "id" });
      tienda.createIndex("estado", "estado", { unique: false });
      tienda.createIndex("fecha_hora", ["fecha", "hora_utc"], { unique: false });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function dbTx(modo, fn) {
  return abrirDB().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(DB_TIENDA, modo);
    const tienda = tx.objectStore(DB_TIENDA);
    const r = fn(tienda);
    tx.oncomplete = () => resolve(r && r.result !== undefined ? r.result : undefined);
    tx.onerror = () => reject(tx.error);
  }));
}
const dbGuardar = (rec) => dbTx("readwrite", (t) => t.put(rec));
const dbTodos = () => dbTx("readonly", (t) => t.getAll());
const dbPendientes = () => dbTx("readonly", (t) => t.index("estado").getAll("pendiente"));
const dbUno = (id) => dbTx("readonly", (t) => t.get(id));
const dbEliminar = (id) => dbTx("readwrite", (t) => t.delete(id));

/* ---------------- Guardar y sincronizar ---------------- */
function idObservacion(obs) {
  return "obs-" + obs.estacion + "-" + obs.fecha + "-" + String(obs.hora).padStart(2, "0");
}
async function guardarObservacion() {
  const obs = leerFormulario();
  const errores = validar(obs);
  if (errores.length) {
    $("mensajeEstado").textContent = "Revisa los errores de arriba antes de guardar.";
    document.getElementById("sec-codigo").scrollIntoView({ behavior: "smooth" });
    return;
  }
  const r = generarSynop(obs);
  const rec = {
    id: idObservacion(obs),
    estacion: obs.estacion,
    fecha: obs.fecha,
    hora_utc: obs.hora,
    synop: r.synop,
    datos: obs,
    nota: obs.nota,
    estado: "pendiente",
    creado: new Date().toISOString(),
  };
  await dbGuardar(rec);
  try { localStorage.removeItem(CLAVE_BORRADOR); } catch (e) {}
  $("mensajeEstado").textContent = "✓ Guardada en el teléfono (pendiente de envío).";
  await refrescarLista();
  sincronizar();
}

/* ---------------- Guardar en GitHub (API) ----------------
   Cada observación se guarda como un archivo JSON nuevo en el
   repositorio, en la carpeta datos/<fecha>/, con el nombre
   <estación>-<AAAAMMDD>-<HHMM>.json. La subida no duplica: primero
   se pregunta si el archivo ya existe. Si existe con el mismo
   contenido, se da por enviado; si existe con otro contenido
   (una corrección), se sobrescribe con su número de versión (sha). */
function aBase64(texto) {
  return btoa(unescape(encodeURIComponent(texto)));
}
function deBase64(b64) {
  return decodeURIComponent(escape(atob(b64.replace(/\n/g, ""))));
}
function rutaArchivo(rec) {
  const hhmm = String(rec.hora_utc).padStart(2, "0") + "00";
  return "datos/" + rec.fecha + "/" + rec.estacion + "-" +
    rec.fecha.replace(/-/g, "") + "-" + hhmm + ".json";
}
function contenidoArchivo(rec) {
  return JSON.stringify({
    id: rec.id, estacion: rec.estacion, fecha: rec.fecha,
    hora_utc: rec.hora_utc, synop: rec.synop, datos: rec.datos,
    nota: rec.nota || "", creado: rec.creado,
  }, null, 2);
}
function ghCabeceras() {
  const h = {
    "Accept": "application/vnd.github+json",
    "Content-Type": "application/json",
  };
  const t = obtenerToken();
  if (t) h["Authorization"] = "token " + t;
  return h;
}
function tokenPuesto() {
  return !!obtenerToken();
}
async function subirObservacion(rec) {
  // Devuelve "enviada" (archivo nuevo), "ya" (ya estaba igual)
  // o "actualizada" (corrección de una que ya existía).
  const ruta = rutaArchivo(rec);
  const contenido = contenidoArchivo(rec);
  const url = GH_API + "/repos/" + GH_OWNER + "/" + GH_REPO + "/contents/" + ruta;
  const existe = await fetch(url, { headers: ghCabeceras() });
  if (existe.status === 404) {
    const r = await fetch(url, {
      method: "PUT", headers: ghCabeceras(),
      body: JSON.stringify({
        message: "Observación " + rec.estacion + " " + rec.fecha + " " +
          String(rec.hora_utc).padStart(2, "0") + ":00 UTC",
        content: aBase64(contenido),
      }),
    });
    if (!r.ok) throw new Error("GitHub devolvió " + r.status);
    return "enviada";
  }
  if (!existe.ok) throw new Error("GitHub devolvió " + existe.status);
  const j = await existe.json();
  const actual = j.content ? deBase64(j.content) : "";
  if (actual === contenido) return "ya";
  const r = await fetch(url, {
    method: "PUT", headers: ghCabeceras(),
    body: JSON.stringify({
      message: "Corrección " + rec.estacion + " " + rec.fecha + " " +
        String(rec.hora_utc).padStart(2, "0") + ":00 UTC",
      content: aBase64(contenido), sha: j.sha,
    }),
  });
  if (!r.ok) throw new Error("GitHub devolvió " + r.status);
  return "actualizada";
}

let sincronizando = false;
async function sincronizar() {
  if (sincronizando) return;
  sincronizando = true;
  try {
    const pendientes = await dbPendientes();
    if (!pendientes.length) { actualizarContador(); return; }
    if (!tokenPuesto()) {
      $("mensajeEstado").textContent = "Falta la clave de GitHub: escríbela abajo en 'Clave de GitHub' y toca Guardar clave. Las observaciones quedan guardadas en el teléfono.";
      return;
    }
    let enviadas = 0, ya = 0, fallos = 0, errorToken = false;
    for (const rec of pendientes) {
      try {
        const r = await subirObservacion(rec);
        // Enviada: se guarda como "última" (para "Copiar la anterior")
        // y se BORRA del teléfono (Henry, 27 nov 2026: las enviadas
        // no se quedan en la lista). Si el envío falla, queda pendiente.
        try { localStorage.setItem(CLAVE_ULTIMA, JSON.stringify(rec.datos)); } catch (e) {}
        await dbEliminar(rec.id);
        if (r === "ya") ya++; else enviadas++;
      } catch (e) {
        if (/401|403/.test(e.message)) errorToken = true;
        fallos++; break;
      }
    }
    const partes = [];
    if (enviadas) partes.push("✓ " + enviadas + " observación(es) enviada(s) a GitHub.");
    if (ya) partes.push(ya + " ya estaba(n) en GitHub.");
    if (fallos) {
      if (errorToken) partes.push("La clave de GitHub no vale o no tiene permiso. Revisa la clave en 'Clave de GitHub' abajo (debe ser una llave fina, solo repo Observaciones-pinar, Contents en lectura y escritura).");
      else partes.push("Sin conexión o GitHub no responde: las pendientes quedan guardadas en el teléfono.");
    }
    if (partes.length) $("mensajeEstado").textContent = partes.join(" ");
    await refrescarLista();
  } finally {
    sincronizando = false;
    actualizarContador();
  }
}

/* ---------------- Respaldo para WhatsApp ---------------- */
async function respaldoWhatsApp() {
  const pendientes = await dbPendientes();
  if (!pendientes.length) {
    $("mensajeEstado").textContent = "No hay observaciones pendientes: no hace falta respaldo.";
    return;
  }
  const texto = pendientes.map((p) => p.synop).join("\nNNNN\n") + "\nNNNN";
  try {
    await navigator.clipboard.writeText(texto);
    $("mensajeEstado").textContent = "✓ " + pendientes.length + " observación(es) copiada(s). Pégala(s) en el grupo de WhatsApp.";
  } catch (e) {
    const ta = document.createElement("textarea");
    ta.value = texto;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    $("mensajeEstado").textContent = "✓ Copiado. Pégalo en el grupo de WhatsApp.";
  }
}

/* ---------------- Copiar la anterior ---------------- */
async function copiarAnterior() {
  const todas = await dbTodos();
  let d = null, etiqueta = "";
  if (todas.length) {
    todas.sort((a, b) => (a.fecha + String(a.hora_utc).padStart(2, "0")) < (b.fecha + String(b.hora_utc).padStart(2, "0")) ? 1 : -1);
    d = todas[0].datos;
    etiqueta = todas[0].fecha + " " + String(todas[0].hora_utc).padStart(2, "0") + ":00 UTC";
  } else {
    // Las enviadas se borran del teléfono: se usa la última enviada,
    // guardada aparte solo para copiar sus valores.
    try {
      const u = JSON.parse(localStorage.getItem(CLAVE_ULTIMA) || "null");
      if (u) { d = u; etiqueta = "la última enviada"; }
    } catch (e) {}
  }
  if (!d) {
    $("mensajeEstado").textContent = "Todavía no hay ninguna observación guardada en este teléfono.";
    return;
  }
  // Rellenar el formulario con los valores de la anterior
  const poner = (id, v) => { if (v != null && $(id)) $(id).value = v; };
  poner("vientoVel", d.vientoVel);
  $("vientoDir").value = d.vientoCalma ? "calma" : (d.vientoDir != null ? String(d.vientoDir) : "");
  if (d.vvEspecial) $("visKm").value = "VV" + d.vvEspecial;
  else poner("visKm", d.visKm);
  poner("hNube", d.h); poner("nubTotal", d.nubTotal);
  poner("temp", d.temp); poner("rocio", d.rocio);
  poner("pEst", d.pEst); poner("pMar", d.pMar);
  poner("tendA", d.tendA); poner("tendCambio", d.tendCambio);
  poner("lluvia6h", d.lluvia6h);
  $("lluvia6hTraza").checked = !!d.lluvia6hTraza;
  $("sinDatoLluvia").checked = d.lluvia6h == null;
  $("sinFenomeno").checked = !!d.sinTiempo;
  poner("ww", d.ww); poner("w1", d.w1); poner("w2", d.w2);
  poner("nh", d.nh); poner("cl", d.cl); poner("cm", d.cm); poner("ch", d.ch);
  poner("tMax", d.tMax); poner("tMin", d.tMin);
  poner("cambio24h", d.cambio24h); poner("lluvia24h", d.lluvia24h);
  $("lluvia24hTraza").checked = !!d.lluvia24hTraza;
  poner("evap", d.evap);
  poner("cs", d.cs); poner("dl", d.dl); poner("dm", d.dm); poner("dh", d.dh);
  poner("sueloE", d.sueloE);
  $("tieneG57").checked = !!d.g57;
  poner("g57C", d.g57C); poner("g57Da", d.g57Da); poner("g57Ec", d.g57Ec);
  $("tieneG1").checked = !!d.sec5g1;
  poner("g1Dir", d.sec5DirBajas); poner("g1Vel", d.sec5VelBajas);
  $("tieneG2").checked = !!d.sec5g2;
  poner("g2DirM", d.sec5DirMedias); poner("g2DirH", d.sec5DirAltas);
  $("lista-capas").innerHTML = "";
  (d.capas || []).forEach((c) => agregarCapa(c));
  // Fecha y hora nuevas (la más cercana a ahora), nota vacía
  proponerFechaHora();
  $("nota").value = "";
  $("mensajeEstado").textContent = "✓ Copiados los valores de la observación anterior (" + etiqueta + "). Revisa y cambia lo que haya cambiado.";
  actualizarVista();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/* ---------------- Fecha y hora propuestas ---------------- */
function proponerFechaHora() {
  const ahora = new Date();
  const fechaUTC = ahora.toISOString().slice(0, 10);
  $("fecha").value = fechaUTC;
  $("hora").value = String(horaSinopticaMasCercana(ahora));
  $("horaReal").value = String(ahora.getUTCHours()).padStart(2, "0") + ":" + String(ahora.getUTCMinutes()).padStart(2, "0");
}

/* ---------------- Conexión y contadores ---------------- */
function actualizarConexion() {
  const enLinea = navigator.onLine;
  const ind = $("indConexion");
  ind.textContent = enLinea ? "● Con conexión" : "● Sin conexión";
  ind.className = "ind " + (enLinea ? "con-conexion" : "sin-conexion");
  const aviso = $("avisoConexion");
  if (enLinea) {
    aviso.textContent = "Con conexión: al guardar, la observación se envía a GitHub.";
    aviso.classList.add("conectado");
  } else {
    aviso.textContent = "Sin conexión: la observación se guarda en el teléfono y se envía sola cuando vuelva la conexión.";
    aviso.classList.remove("conectado");
  }
}
async function actualizarContador() {
  const pendientes = await dbPendientes();
  $("contadorPendientes").textContent = "Pendientes: " + pendientes.length;
}
async function refrescarLista() {
  const todas = await dbTodos();
  todas.sort((a, b) => (a.fecha + String(a.hora_utc).padStart(2, "0")) < (b.fecha + String(b.hora_utc).padStart(2, "0")) ? 1 : -1);
  const ul = $("listaLocal");
  ul.innerHTML = "";
  todas.slice(0, 10).forEach((r) => {
    const li = document.createElement("li");
    const nombre = (ESTACIONES.find((e) => e.codigo === r.estacion) || {}).nombre || r.estacion;
    li.innerHTML = "<strong>" + nombre + "</strong> · " + r.fecha + " " +
      String(r.hora_utc).padStart(2, "0") + ":00 UTC · " +
      (r.estado === "pendiente" ? '<span class="pend">PENDIENTE</span>' : '<span class="env">ENVIADA</span>') +
      "<br><code>" + r.synop.split("\n").join(" ") + "</code><br>";
    const b = document.createElement("button");
    b.textContent = "Copiar código";
    b.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(r.synop); b.textContent = "Copiado ✓"; }
      catch (e) { b.textContent = "No se pudo copiar"; }
      setTimeout(() => { b.textContent = "Copiar código"; }, 2000);
    });
    li.appendChild(b);
    ul.appendChild(li);
  });
  if (!todas.length) ul.innerHTML = "<li>Sin observaciones todavía.</li>";
  actualizarContador();
}

/* ---------------- Arranque ---------------- */
document.addEventListener("DOMContentLoaded", async () => {
  llenarMenus();
  const teniaBorrador = restaurarBorrador();
  // Estación guardada (se elige una vez)
  let estGuardada = null;
  try { estGuardada = localStorage.getItem(CLAVE_ESTACION); } catch (e) {}
  if (estGuardada && $("estacion").querySelector('option[value="' + estGuardada + '"]'))
    $("estacion").value = estGuardada;
  $("estacion").addEventListener("change", () => {
    try { localStorage.setItem(CLAVE_ESTACION, $("estacion").value); } catch (e) {}
  });
  if (!teniaBorrador) proponerFechaHora();
  else if (!$("fecha").value) proponerFechaHora();

  document.querySelectorAll("input, select, textarea").forEach((el) => {
    el.addEventListener("input", actualizarVista);
    el.addEventListener("change", actualizarVista);
  });
  $("btnAgregarCapa").addEventListener("click", () => { agregarCapa(); actualizarVista(); });
  $("btnGuardar").addEventListener("click", guardarObservacion);
  $("btnCopiarAnterior").addEventListener("click", copiarAnterior);
  $("btnSincronizar").addEventListener("click", sincronizar);
  $("btnRespaldo").addEventListener("click", respaldoWhatsApp);
  // Botones +/− : el teclado numérico del teléfono no tiene signo
  // negativo (Henry, 27 nov 2026). El botón cambia el signo del número
  // del campo que tiene al lado (temperatura, rocío, cambios de presión).
  document.addEventListener("click", (e) => {
    const b = e.target.closest(".btn-signo");
    if (!b) return;
    const inp = $(b.dataset.para);
    if (!inp) return;
    const v = inp.value.trim();
    if (v === "") inp.value = "-";
    else if (v === "-") inp.value = "";
    else if (v.startsWith("-")) inp.value = v.slice(1);
    else inp.value = "-" + v;
    inp.focus();
    actualizarVista();
  });
  // Clave de GitHub: se escribe una vez y queda SOLO en este teléfono.
  // Si ya hay clave guardada, la sección se esconde y solo se ve un aviso
  // con "Cambiar clave" (la sección no debe estorbar siempre).
  // Se usa style.display (no hidden) para que ningún CSS lo anule.
  function actualizarSeccionClave() {
    const hay = !!obtenerToken();
    const sec = $("sec-clave"), aviso = $("claveGuardada");
    if (sec) sec.style.display = hay ? "none" : "";
    if (aviso) aviso.style.display = hay ? "" : "none";
  }
  const campoClave = $("claveGithub");
  if (campoClave) campoClave.addEventListener("focus", () => { campoClave.value = ""; });
  const btnClave = $("btnGuardarClave");
  if (btnClave) btnClave.addEventListener("click", () => {
    const v = ($("claveGithub").value || "").trim();
    if (!v) { $("mensajeClave").textContent = "Escribe la clave completa (empieza por github_pat_)."; return; }
    if (v.indexOf("github_pat_") !== 0) { $("mensajeClave").textContent = "Esa clave no parece válida: debe empezar por github_pat_."; return; }
    guardarToken(v);
    $("mensajeClave").textContent = "";
    actualizarSeccionClave();
    $("mensajeEstado").textContent = "✓ Clave guardada en este teléfono. Ya puedes sincronizar.";
    sincronizar();
  });
  const btnCambiar = $("btnCambiarClave");
  if (btnCambiar) btnCambiar.addEventListener("click", () => {
    const sec = $("sec-clave"), aviso = $("claveGuardada");
    if (sec) sec.style.display = "";
    if (aviso) aviso.style.display = "none";
    if (campoClave) { campoClave.value = ""; campoClave.focus(); }
  });
  actualizarSeccionClave();

  window.addEventListener("online", () => { actualizarConexion(); sincronizar(); });
  window.addEventListener("offline", actualizarConexion);
  actualizarConexion();
  actualizarVista();
  await refrescarLista();
  sincronizar(); // intento al abrir la página

  if ("serviceWorker" in navigator) {
    try { await navigator.serviceWorker.register("sw.js"); } catch (e) { /* sin SW, la página igual funciona con conexión */ }
  }
});
