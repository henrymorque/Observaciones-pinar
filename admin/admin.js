/* =====================================================================
   admin.js — Página del administrador (Henry)
   Rediseño 28 nov 2026 (aprobado por Henry): 25 vistas en barra de
   pestañas con deslizamiento, tarjetas por estación, modo oscuro,
   calendario, estadística del mes, corrección de observaciones,
   observado vs pronóstico, turno y más. Panel con botones; cada botón
   abre su vista (sin scroll largo).
   Los datos vienen del repositorio de GitHub (API de GitHub): cada
   observación es un archivo JSON en datos/<fecha>/. Si no hay
   conexión, se muestran los últimos datos guardados en este navegador
   (localStorage) y se avisa con el letrero amarillo.
   Los mapas de lluvia y temperatura usan los DATOS OBSERVADOS de las
   estaciones (no de modelos). En GitHub Pages no hay servidor que los
   genere: se muestran los mapas del día 01, ya generados, hasta que
   haya un generador en el navegador (función generarMapa, pendiente).
   La clave de GitHub NUNCA va en este archivo: vive en localStorage
   y se escribe en la página (ver "Clave de GitHub").
   ===================================================================== */
"use strict";

const $ = (id) => document.getElementById(id);
const ESTACIONES_REAL = ESTACIONES.filter((e) => !e.pendiente);
const NOMBRE_EST = {};
ESTACIONES_REAL.forEach((e) => { NOMBRE_EST[e.codigo] = e.nombre; });
const HORAS = [0, 3, 6, 9, 12, 15, 18, 21];
const HORA_CUBA = (h) => String((h - 4 + 24) % 24).padStart(2, "0") + ":00";

let fechaSel = "";
let datosDia = [];      // observaciones del día (con .dec decodificado)
let ultimas = {};       // última observación por estación
let resumenDia = null;
let provincia = null;   // contorno de la provincia (provincia.json)
let enLinea = true;
let ultimoErrorApi = null; // último error de la API (para decir por qué falló)
let idsVistos = null;   // ids ya vistos (para avisar de observaciones nuevas)
let calMes = null;      // mes del calendario, "AAAA-MM"
let turnoEstaciones = ESTACIONES_REAL.map((e) => e.codigo); // estaciones seleccionadas en el modo turno (por defecto, las 7)
let seriesConjuntaApagadas = {}; // estaciones apagadas en la gráfica conjunta
const COLORES_SERIES = ["#e85d2a", "#1d4a7a", "#1a9850", "#8e44ad", "#b26a00", "#c0392b", "#00897b"];
const NOMBRE_MES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const CLAVE_MARCAS = "synop_marcas"; // marcas de sospechosa, solo en este navegador
const CLAVE_PRON = "synop_pronostico_"; // pronóstico del día, por fecha
let temporizadorToast = null;

/* ---------------- Datos: repositorio GitHub ----------------
   No hay servidor: las observaciones viven como archivos JSON en el
   repositorio henrymorque/Observaciones-pinar, en la carpeta
   datos/<fecha>/, con el nombre <estación>-<AAAAMMDD>-<HHMM>.json.
   Se leen con la API de GitHub. La lista de archivos (árbol) y cada
   archivo se guardan en este navegador por su número de versión
   (sha): sin conexión se muestran los últimos datos guardados.
   IMPORTANTE (27 nov 2026): la clave de GitHub NUNCA va escrita en
   este archivo. GitHub la detecta en los repositorios públicos y la
   revoca en minutos. La clave se escribe UNA VEZ en la propia página
   (sección "Clave de GitHub") y queda guardada SOLO en este navegador
   (localStorage). Nunca se sube al repositorio. */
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
const GH_RAMA = "main";
const DIAS_ATRAS_ULTIMAS = 30; // hasta cuántos días atrás se busca el último dato de cada estación

let arbolCache = null; // lista de archivos del repositorio

function ghCabeceras() {
  const h = { "Accept": "application/vnd.github+json" };
  const t = obtenerToken();
  if (t) h["Authorization"] = "token " + t;
  return h;
}
function deBase64(b64) {
  return decodeURIComponent(escape(atob(b64.replace(/\n/g, ""))));
}
async function ghGet(ruta) {
  const r = await fetch(GH_API + ruta, { headers: ghCabeceras() });
  if (!r.ok) {
    const e = new Error("GitHub devolvió " + r.status);
    e.estado = r.status;
    throw e;
  }
  return r.json();
}
function guardarLocal(clave, data) {
  try { localStorage.setItem(clave, JSON.stringify({ ts: Date.now(), data })); } catch (e) {}
}
function leerLocal(clave) {
  try {
    const j = JSON.parse(localStorage.getItem(clave) || "null");
    return j && j.data !== undefined ? j : null;
  } catch (e) { return null; }
}
async function cargarArbol() {
  try {
    const j = await ghGet("/repos/" + GH_OWNER + "/" + GH_REPO + "/git/trees/" + GH_RAMA + "?recursive=1");
    arbolCache = (j.tree || []).filter((e) => e.type === "blob");
    guardarLocal("gh_arbol", arbolCache);
    enLinea = true;
    ultimoErrorApi = null;
    return arbolCache;
  } catch (e) {
    enLinea = false;
    ultimoErrorApi = e;
    const c = leerLocal("gh_arbol");
    arbolCache = c ? c.data : [];
    return arbolCache;
  }
}
function rutasDatos() {
  return (arbolCache || [])
    .filter((e) => e.path.indexOf("datos/") === 0 && e.path.slice(-5) === ".json")
    .map((e) => e.path);
}
function fechasConDatos() {
  const fechas = {};
  rutasDatos().forEach((p) => { fechas[p.split("/")[1]] = true; });
  return Object.keys(fechas).sort();
}
function rutasDelDia(fecha) {
  return rutasDatos().filter((p) => p.indexOf("datos/" + fecha + "/") === 0).sort();
}
async function cargarArchivoContenido(path, sha) {
  const clave = "gh_archivo_" + sha;
  const c = leerLocal(clave);
  if (c) return c.data;
  const j = await ghGet("/repos/" + GH_OWNER + "/" + GH_REPO + "/contents/" + path);
  const obs = JSON.parse(deBase64(j.content || ""));
  guardarLocal(clave, obs);
  return obs;
}
async function cargarDia(fecha) {
  const rutas = rutasDelDia(fecha);
  const claveDia = "gh_dia_" + fecha;
  const c = leerLocal(claveDia);
  if (!rutas.length) return c ? c.data.obs : [];
  const shas = rutas.map((p) => (arbolCache.find((e) => e.path === p) || {}).sha || "").join(",");
  if (c && c.data && c.data.shas === shas) return c.data.obs;
  const lista = [];
  for (const p of rutas) {
    try {
      const sha = (arbolCache.find((e) => e.path === p) || {}).sha || "";
      const obs = await cargarArchivoContenido(p, sha);
      const dec = decodificar(obs.synop);
      if (dec) lista.push({ ...obs, dec });
    } catch (e) { /* un archivo roto no tumba el día entero */ }
  }
  lista.sort((a, b) => (a.hora_utc - b.hora_utc) || (a.estacion < b.estacion ? -1 : 1));
  guardarLocal(claveDia, { shas, obs: lista });
  return lista;
}
async function cargarUltimas() {
  const out = {};
  const fechas = fechasConDatos().sort().reverse();
  for (const f of fechas.slice(0, DIAS_ATRAS_ULTIMAS)) {
    if (Object.keys(out).length >= ESTACIONES_REAL.length) break;
    const lista = await cargarDia(f);
    // La lista viene ordenada por hora ascendente: la última de cada
    // estación es la más reciente de ese día.
    const delDia = {};
    lista.forEach((o) => { delDia[o.estacion] = o; });
    Object.keys(delDia).forEach((cod) => { if (!out[cod]) out[cod] = delDia[cod]; });
  }
  return out;
}
function calcularResumenDia(fecha, lista) {
  // Igual que lo hacía el servidor: por estación, máxima, mínima,
  // lluvia 24 h, lluvia 6 h, viento máximo y presión media.
  const porEst = {};
  lista.forEach((o) => {
    const d = o.dec, s1 = d.sec1 || {};
    const e = porEst[o.estacion] || (porEst[o.estacion] = {
      estacion: o.estacion, nombre: NOMBRE_EST[o.estacion] || o.estacion,
      n: 0, temps: [], tMax: [], tMin: [], lluvia24h: [], lluvia6h: [],
      vientoMax: 0, pMar: [], horas: [],
    });
    e.n++;
    e.horas.push(o.hora_utc);
    if (s1.temp != null) e.temps.push(s1.temp);
    if (d.tMax != null) e.tMax.push(d.tMax);
    if (d.tMin != null) e.tMin.push(d.tMin);
    if (d.lluvia24h != null) e.lluvia24h.push(d.lluvia24h);
    if (s1.lluvia != null) e.lluvia6h.push(s1.lluvia);
    if (!d.vientoCalma && d.vientoVel != null) e.vientoMax = Math.max(e.vientoMax, d.vientoVel);
    if (s1.pMar != null) e.pMar.push(s1.pMar);
  });
  const estaciones = Object.values(porEst)
    .sort((a, b) => (a.estacion < b.estacion ? -1 : 1))
    .map((e) => ({
      estacion: e.estacion, nombre: e.nombre, n: e.n,
      horas: e.horas.sort((x, y) => x - y),
      t_max: e.tMax.length ? Math.max.apply(null, e.tMax) : (e.temps.length ? Math.max.apply(null, e.temps) : null),
      t_min: e.tMin.length ? Math.min.apply(null, e.tMin) : (e.temps.length ? Math.min.apply(null, e.temps) : null),
      lluvia24h: e.lluvia24h.length ? Math.max.apply(null, e.lluvia24h) : 0,
      lluvia6h_max: e.lluvia6h.length ? Math.max.apply(null, e.lluvia6h) : 0,
      viento_max: e.vientoMax,
      p_mar_media: e.pMar.length ? Math.round(e.pMar.reduce((s, v) => s + v, 0) / e.pMar.length * 10) / 10 : null,
    }));
  return { fecha, estaciones };
}

function mostrarAvisoCache(deCache, ts, razon) {
  const a = $("avisoCache");
  if (deCache) {
    a.hidden = false;
    a.textContent = "⚠️ " + (razon || "Sin conexión: estás viendo datos guardados") + (ts ? " (datos de " + new Date(ts).toLocaleString("es-ES") + ")" : "") + ".";
  } else a.hidden = true;
  const ind = $("indConexion");
  ind.textContent = enLinea ? "● Con conexión" : "● Sin conexión";
  ind.className = "ind " + (enLinea ? "con-conexion" : "sin-conexion");
}
// Por qué falló la carga: la clave mala (401/403) se dice claro,
// lo demás es la conexión con GitHub.
function mensajeFallo(e) {
  if (e && (e.estado === 401 || e.estado === 403))
    return "La clave de GitHub no vale o no tiene permiso. Toca 'Cambiar clave' y escribe la clave nueva";
  return "No se pudo conectar con GitHub: estás viendo datos guardados";
}

async function cargarTodo() {
  const c = $("cargando");
  if (c) c.hidden = false;
  try {
    await cargarArbol();
    let fallo = null;
    if (!enLinea) fallo = ultimoErrorApi; // el árbol no cargó: sin red o clave mala
    try {
      ultimas = await cargarUltimas();
      datosDia = await cargarDia(fechaSel);
      resumenDia = calcularResumenDia(fechaSel, datosDia);
    } catch (e) {
      enLinea = false;
      fallo = fallo || e;
      const cc = leerLocal("gh_dia_" + fechaSel);
      datosDia = cc ? cc.data.obs : [];
      resumenDia = calcularResumenDia(fechaSel, datosDia);
    }
    if (fallo) {
      const cc = leerLocal("gh_dia_" + fechaSel);
      mostrarAvisoCache(true, cc ? cc.ts : null, mensajeFallo(fallo));
    } else {
      mostrarAvisoCache(false);
      detectarNuevas();
    }
    actualizarInsignias();
    const ahora = new Date();
    $("ultimaSync").textContent = "Última carga: " + String(ahora.getUTCHours()).padStart(2, "0") + ":" + String(ahora.getUTCMinutes()).padStart(2, "0") + " UTC";
  } finally {
    if (c) c.hidden = true;
  }
}

/* ---------------- Utilidades ---------------- */
function fmtTemp(v) { return v == null ? "—" : v.toFixed(1) + " °C"; }
function fmtMm(v) { return v == null ? "—" : v + " mm"; }
function horaTxt(h) { return String(h).padStart(2, "0") + ":00 UTC (" + HORA_CUBA(h) + " Cuba)"; }
function tablaHTML(cabeceras, filas, claseFila) {
  let h = '<div class="tabla-scroll"><table><thead><tr>' + cabeceras.map((c) => "<th>" + c + "</th>").join("") + "</tr></thead><tbody>";
  filas.forEach((f) => {
    h += '<tr class="' + (claseFila ? claseFila(f) : "") + '">' + f.map((c) => "<td>" + c + "</td>").join("") + "</tr>";
  });
  return h + "</tbody></table></div>";
}

/* ---------------- Ayudantes del rediseño (28 nov 2026) ---------------- */
function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function claseTemp(v) {
  if (v == null) return "";
  if (v < 18) return "temp-fria";
  if (v < 24) return "temp-templada";
  if (v < 27) return "temp-calida";
  if (v < 30) return "temp-caliente";
  return "temp-muy-caliente";
}
function tempColoreada(v) {
  return v == null ? '<span class="sin-datos">Sin datos</span>' : '<span class="' + claseTemp(v) + '">' + v.toFixed(1) + " °C</span>";
}
// Flecha de brújula: apunta hacia donde VA el viento (dirección + 180°).
function flechaViento(dir) {
  if (dir == null) return "—";
  const hacia = (Number(dir) + 180) % 360;
  const flechas = ["↑", "↗", "→", "↘", "↓", "↙", "←", "↖"];
  const i = Math.round(hacia / 45) % 8;
  return '<span class="flecha-viento" title="Viento hacia ' + hacia + '°">' + flechas[i] + "</span> " + dir + "°";
}
function sparklineSVG(valores, color) {
  const pts = (valores || []).filter((v) => v != null);
  if (pts.length < 2) return "";
  const w = 120, h = 34, pad = 3;
  const min = Math.min.apply(null, pts), max = Math.max.apply(null, pts);
  const rango = (max - min) || 1;
  const xy = pts.map((v, i) => ((pad + i * (w - 2 * pad) / (pts.length - 1)).toFixed(1) + "," + (h - pad - (v - min) / rango * (h - 2 * pad)).toFixed(1))).join(" ");
  return '<svg class="chispa" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + " " + h + '" aria-hidden="true"><polyline points="' + xy + '" fill="none" stroke="' + (color || "#e85d2a") + '" stroke-width="2"/></svg>';
}
function vacioHTML(icono, texto) {
  return '<div class="vacio"><span class="vacio-icono">' + icono + "</span><p>" + texto + "</p></div>";
}
function showToast(msg) {
  const t = $("aviso-toast");
  if (!t) return;
  t.textContent = msg; t.hidden = false;
  if (temporizadorToast) clearTimeout(temporizadorToast);
  temporizadorToast = setTimeout(() => { t.hidden = true; }, 3500);
}
function formatearTamano(bytes) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / 1048576).toFixed(2) + " MB";
}
// Estado de una estación respecto a las horas esperadas del día.
function estadoEstacion(cod) {
  const esperadas = horasEsperadas(fechaSel);
  if (!esperadas.length) return "verde";
  const delDia = datosDia.filter((o) => o.estacion === cod).map((o) => o.hora_utc);
  if (!delDia.length) return "rojo";
  const ultima = Math.max.apply(null, delDia);
  const ultimaEsperada = esperadas[esperadas.length - 1];
  if (ultima >= ultimaEsperada) return "verde";
  const faltan = esperadas.filter((h) => h > ultima);
  return faltan.length <= 1 ? "ambar" : "rojo";
}
// Estaciones con más de 2 horas sin reportar (alerta automática).
function conteoAtrasadas() {
  const esperadas = horasEsperadas(fechaSel);
  if (!esperadas.length) return { total: 0, lista: [] };
  const ultimaEsperada = esperadas[esperadas.length - 1];
  const lista = [];
  ESTACIONES_REAL.forEach((e) => {
    const delDia = datosDia.filter((o) => o.estacion === e.codigo).map((o) => o.hora_utc);
    const ultima = delDia.length ? Math.max.apply(null, delDia) : null;
    if (ultima == null || ultimaEsperada - ultima >= 2) lista.push({ nombre: e.nombre, ultima: ultima });
  });
  return { total: lista.length, lista: lista };
}
function actualizarInsignias() {
  const atr = conteoAtrasadas();
  const bA = $("insignia-atrasadas");
  if (bA) { bA.hidden = atr.total === 0; bA.textContent = atr.total; }
  const nAl = alertasDelDia().length;
  const bAl = $("insignia-alertas");
  if (bAl) { bAl.hidden = nAl === 0; bAl.textContent = nAl; }
}
// Aviso de observaciones nuevas (puntico + aviso; el sonido no se usa).
function detectarNuevas() {
  const ahora = {};
  datosDia.forEach((o) => { ahora[o.id] = true; });
  if (idsVistos) {
    const nuevas = Object.keys(ahora).filter((id) => !idsVistos[id]);
    if (nuevas.length) {
      showToast("🆕 Llegaron " + nuevas.length + " observación(es) nueva(s)");
      let b = $("insignia-ultimas");
      if (!b) {
        const btn = document.querySelector('#panel button[data-vista="ultimas"]');
        if (btn) {
          b = document.createElement("span");
          b.className = "insignia"; b.id = "insignia-ultimas";
          btn.appendChild(b);
        }
      }
      if (b) { b.hidden = false; b.textContent = nuevas.length; }
    }
  }
  idsVistos = ahora;
}
// Columnas ordenables: tocar el encabezado ordena (numérico si puede).
function hacerOrdenable(contenedor) {
  if (!contenedor) return;
  contenedor.querySelectorAll("table").forEach((tabla) => {
    if (tabla.dataset.ordenable) return;
    tabla.dataset.ordenable = "1";
    const ths = tabla.querySelectorAll("thead th");
    ths.forEach((th, idx) => {
      th.classList.add("ordenable");
      th.title = "Toca para ordenar";
      th.addEventListener("click", () => {
        const tbody = tabla.querySelector("tbody");
        if (!tbody) return;
        const filas = Array.prototype.slice.call(tbody.querySelectorAll("tr"));
        const asc = th.dataset.orden !== "asc";
        ths.forEach((t) => { delete t.dataset.orden; t.textContent = t.textContent.replace(/ [▲▼]$/, ""); });
        th.dataset.orden = asc ? "asc" : "desc";
        th.textContent = th.textContent + (asc ? " ▲" : " ▼");
        const valor = (tr) => { const c = tr.children[idx]; return c ? c.textContent.trim() : ""; };
        const num = (s) => { const m = s.match(/-?\d+([.,]\d+)?/); return m ? parseFloat(m[0].replace(",", ".")) : null; };
        filas.sort((a, b) => {
          const va = valor(a), vb = valor(b);
          const na = num(va), nb = num(vb);
          let cmp;
          if (na != null && nb != null) cmp = na - nb;
          else cmp = va.localeCompare(vb, "es");
          return asc ? cmp : -cmp;
        });
        filas.forEach((tr) => tbody.appendChild(tr));
      });
    });
  });
}
// Buscador que filtra filas/tarjetas de un contenedor.
function conectarBuscador(inputId, contenedorId) {
  const inp = $(inputId), cont = $(contenedorId);
  if (!inp || !cont) return;
  inp.addEventListener("input", () => {
    const q = inp.value.trim().toLowerCase();
    cont.querySelectorAll("tbody tr, .tarjeta-est, .alerta, .nota, .dia-archivo").forEach((el) => {
      el.style.display = (!q || el.textContent.toLowerCase().indexOf(q) !== -1) ? "" : "none";
    });
  });
}
// Código SYNOP con colores por grupos/secciones.
function colorearSynop(synop) {
  if (!synop) return "";
  let sec = 0; // 0: cabecera y Sección 1, 3: Sección 3, 5: Sección 5
  return synop.replace(/=$/, "").trim().split("\n").map((linea) =>
    linea.trim().split(/\s+/).map((g) => {
      let cls = "g-sec1";
      if (g === "AAXX") cls = "g-aaxx";
      else if (g === "333") { sec = 3; cls = "g-sec3"; }
      else if (g === "555") { sec = 5; cls = "g-sec5"; }
      else if (/^78\d{3}$/.test(g)) cls = "g-est";
      else if (sec === 0 && /^\d{5}$/.test(g)) cls = "g-aaxx";
      else if (sec === 3) cls = "g-sec3";
      else if (sec === 5) cls = "g-sec5";
      return '<span class="' + cls + '">' + esc(g) + "</span>";
    }).join(" ")
  ).join("\n") + '<span class="g-fin"> =</span>';
}
// Marcas de "sospechosa" puestas a mano (solo en este navegador).
function marcas() {
  try { return JSON.parse(localStorage.getItem(CLAVE_MARCAS) || "{}"); } catch (e) { return {}; }
}
function guardarMarcas(m) {
  try { localStorage.setItem(CLAVE_MARCAS, JSON.stringify(m)); } catch (e) {}
}
function aBase64(s) { return btoa(unescape(encodeURIComponent(s))); }
async function ghPut(ruta, contenidoStr, sha, mensaje) {
  const r = await fetch(GH_API + "/repos/" + GH_OWNER + "/" + GH_REPO + "/contents/" + ruta, {
    method: "PUT", headers: ghCabeceras(),
    body: JSON.stringify({ message: mensaje, content: aBase64(contenidoStr), sha: sha }),
  });
  if (!r.ok) { const e = new Error("GitHub devolvió " + r.status); e.estado = r.status; throw e; }
  return r.json();
}
function rutaArchivoObs(o) {
  return "datos/" + o.fecha + "/" + o.estacion + "-" + o.fecha.replace(/-/g, "") + "-" + String(o.hora_utc).padStart(2, "0") + "00.json";
}
function pronosticoGuardado(fecha) {
  try { return JSON.parse(localStorage.getItem(CLAVE_PRON + fecha) || "null"); } catch (e) { return null; }
}
function diasDelMes(anio, mes) { return new Date(Date.UTC(anio, mes, 0)).getUTCDate(); }
// Resumen del mes solo con la lista de archivos (sin descargar contenido).
// porEstacion[est] = cuántas observaciones tiene esa estación ese día.
function resumenMesDesdeArbol(anio, mes) {
  const pref = String(anio) + "-" + String(mes).padStart(2, "0") + "-";
  const porDia = {};
  rutasDatos().forEach((p) => {
    const partes = p.split("/");
    const fecha = partes[1];
    if (fecha.indexOf(pref) !== 0) return;
    const est = partes[2].slice(0, 5);
    const d = porDia[fecha] || (porDia[fecha] = { estaciones: {}, porEstacion: {}, n: 0 });
    d.estaciones[est] = true; d.n++;
    d.porEstacion[est] = (d.porEstacion[est] || 0) + 1;
  });
  return porDia;
}
function horasEsperadas(fecha) {
  // Horas sinópticas que ya pasaron para esa fecha (en UTC)
  const hoyUTC = new Date().toISOString().slice(0, 10);
  if (fecha < hoyUTC) return HORAS.slice();
  if (fecha > hoyUTC) return [];
  const hAhora = new Date().getUTCHours();
  return HORAS.filter((h) => h <= hAhora);
}

/* ---------------- Mapa SVG (contorno + estaciones) ---------------- */
const SVG_W = 800, SVG_H = 500;
const LON_MIN = -84.9512, LON_MAX = -83.0848, LAT_MIN = 21.7582, LAT_MAX = 22.9068;
function aX(lon) { return 10 + (lon - LON_MIN) / (LON_MAX - LON_MIN) * (SVG_W - 20); }
function aY(lat) { return 10 + (LAT_MAX - lat) / (LAT_MAX - LAT_MIN) * (SVG_H - 20); }
function pathPoligono(anillo) {
  return anillo.map((p, i) => (i === 0 ? "M" : "L") + aX(p[0]).toFixed(1) + " " + aY(p[1]).toFixed(1)).join(" ") + " Z";
}
function svgBase() {
  let s = '<svg viewBox="0 0 ' + SVG_W + " " + SVG_H + '" class="mapa-svg" role="img" aria-label="Mapa de Pinar del Río">';
  if (provincia) {
    s += '<path d="' + pathPoligono(provincia.principal) + '" fill="#eaf2f8" stroke="#0f2a4a" stroke-width="2"/>';
    (provincia.islas || []).forEach((isla) => {
      s += '<path d="' + pathPoligono(isla) + '" fill="#eaf2f8" stroke="#0f2a4a" stroke-width="1.5"/>';
    });
  }
  return s;
}
function puntoEstacion(cod, extra) {
  const e = ESTACIONES_REAL.find((x) => x.codigo === cod);
  if (!e) return "";
  const x = aX(e.lon), y = aY(e.lat);
  let s = '<g class="est" data-cod="' + cod + '">' +
    '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="11" fill="#fff" stroke="#0f2a4a" stroke-width="2.5"/>' +
    '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="4" fill="#0f2a4a"/>' +
    '<text x="' + (x + 16).toFixed(1) + '" y="' + (y + 5).toFixed(1) + '" class="etiqueta">' + e.nombre + "</text>";
  if (extra) s += extra(x, y);
  return s + "</g>";
}

/* ---------------- Vistas ---------------- */
function renderUltimas() {
  // Franja resumen del día (valores reales).
  const conDatos = ESTACIONES_REAL.filter((e) => ultimas[e.codigo]);
  let tMin = null, tMax = null, ultimaHora = null;
  datosDia.forEach((o) => {
    const t = o.dec && o.dec.sec1 ? o.dec.sec1.temp : null;
    if (t != null) { tMin = tMin == null ? t : Math.min(tMin, t); tMax = tMax == null ? t : Math.max(tMax, t); }
    if (o.hora_utc != null) ultimaHora = ultimaHora == null ? o.hora_utc : Math.max(ultimaHora, o.hora_utc);
  });
  $("franja-resumen").innerHTML = "📋 " + conDatos.length + " de 7 estaciones al día" +
    (ultimaHora != null ? " · última " + String(ultimaHora).padStart(2, "0") + ":00 UTC (" + HORA_CUBA(ultimaHora) + " Cuba)" : "") +
    (tMin != null ? " · mínima " + tMin.toFixed(1) + " °C" : "") +
    (tMax != null ? " · máxima " + tMax.toFixed(1) + " °C" : "");
  const mm = marcas();
  const tarjetas = ESTACIONES_REAL.map((e) => {
    const o = ultimas[e.codigo];
    const estado = estadoEstacion(e.codigo);
    const tituloEstado = estado === "verde" ? "Al día" : estado === "ambar" ? "Atrasada una hora" : "Atrasada";
    if (!o) {
      return {
        html: '<article class="tarjeta-est">' +
          '<span class="punto-estado rojo" title="Sin datos"></span>' +
          '<p class="nombre">' + e.nombre + '</p>' +
          '<p class="hora">Sin datos</p>' +
          '<p class="temp-grande"><span class="sin-datos">—</span></p>' +
          '<p class="ayuda">Sin observaciones todavía.</p></article>',
        nombre: e.nombre, temp: null, hora: -1, lluvia: -1,
      };
    }
    const d = o.dec || decodificar(o.synop) || {};
    const s1 = d.sec1 || {};
    const temps = datosDia.filter((x) => x.estacion === e.codigo).map((x) => x.dec && x.dec.sec1 ? x.dec.sec1.temp : null);
    const lluvia = s1.lluvia != null ? s1.lluvia : 0;
    return {
      html: '<article class="tarjeta-est">' +
        '<span class="punto-estado ' + estado + '" title="' + tituloEstado + '"></span>' +
        '<p class="nombre">' + e.nombre + (mm[o.id] ? ' <span class="marca-sospechosa" title="Marcada como sospechosa">⚑</span>' : "") + '</p>' +
        '<p class="hora">' + o.fecha + " · " + String(o.hora_utc).padStart(2, "0") + ":00 UTC · " + HORA_CUBA(o.hora_utc) + " Cuba</p>" +
        '<p class="temp-grande ' + claseTemp(s1.temp) + '">' + (s1.temp != null ? s1.temp.toFixed(1) + " <small>°C</small>" : '<span class="sin-datos">—</span>') + '</p>' +
        sparklineSVG(temps, "#e85d2a") +
        '<div class="datos-linea"><span>🌧️ ' + fmtMm(s1.lluvia) + '</span>' +
        '<span>💨 ' + (d.vientoCalma ? "calma" : flechaViento(d.vientoDir) + " " + d.vientoVel + " m/s") + '</span>' +
        '<span>👁️ ' + (d.visKm != null ? d.visKm + " km" : "—") + '</span></div>' +
        '<div class="mini-barra" title="Lluvia 6 h"><div style="width:' + Math.min(100, lluvia * 5) + '%"></div></div>' +
        (o.nota ? '<p class="ayuda">🗒️ “' + esc(o.nota) + '”</p>' : "") +
        '<button class="btn-mini-copiar" data-copiar-id="' + o.id + '">📋 Copiar código</button></article>',
      nombre: e.nombre, temp: s1.temp, hora: o.hora_utc, lluvia: lluvia,
    };
  });
  const orden = $("orden-ultimas").value;
  tarjetas.sort((a, b) => {
    if (orden === "temp-desc") return (b.temp == null ? -999 : b.temp) - (a.temp == null ? -999 : a.temp);
    if (orden === "temp-asc") return (a.temp == null ? 999 : a.temp) - (b.temp == null ? 999 : b.temp);
    if (orden === "hora-desc") return b.hora - a.hora;
    if (orden === "lluvia-desc") return b.lluvia - a.lluvia;
    return a.nombre.localeCompare(b.nombre, "es");
  });
  $("tarjetas-ultimas").innerHTML = tarjetas.map((t) => t.html).join("") || vacioHTML("📋", "Sin observaciones todavía.");
}

function renderAtrasadas() {
  // Alerta automática: más de 2 horas sin reportar.
  const atr = conteoAtrasadas();
  const el = $("aviso-atrasadas");
  if (atr.total) {
    el.hidden = false;
    el.innerHTML = "⚠️ <strong>" + atr.total + " estación(es) con más de 2 horas sin reportar:</strong> " +
      atr.lista.map((x) => x.nombre + (x.ultima == null ? " (ninguna)" : " (última " + String(x.ultima).padStart(2, "0") + ":00 UTC)")).join("; ") + ".";
  } else { el.hidden = true; el.innerHTML = ""; }
  const esperadas = horasEsperadas(fechaSel);
  const filas = ESTACIONES_REAL.map((e) => {
    const delDia = datosDia.filter((o) => o.estacion === e.codigo).map((o) => o.hora_utc);
    const faltan = esperadas.filter((h) => !delDia.includes(h));
    const ultima = delDia.length ? Math.max.apply(null, delDia) : null;
    return {
      fila: [e.nombre,
        ultima == null ? "Ninguna" : String(ultima).padStart(2, "0") + ":00 UTC (" + HORA_CUBA(ultima) + " Cuba)",
        faltan.length ? faltan.map((h) => String(h).padStart(2, "0") + ":00").join(", ") : "Ninguna",
        faltan.length ? "ATRASADA" : "Al día"],
      atrasada: faltan.length > 0,
    };
  });
  $("tabla-atrasadas").innerHTML = tablaHTML(
    ["Estación", "Última recibida", "Horas que faltan", "Estado"],
    filas.map((f) => f.fila),
    (f) => (f[3] === "ATRASADA" ? "fila-roja" : ""));
}

function renderMapaEstaciones(contSvg, contDetalle) {
  const svgEl = contSvg || $("svg-estaciones");
  const detEl = contDetalle || $("detalle-estacion");
  if (!svgEl) return;
  let s = svgBase();
  ESTACIONES_REAL.forEach((e) => {
    const o = ultimas[e.codigo];
    let extra = null;
    if (o) {
      const d = decodificar(o.synop) || {};
      const t = (d.sec1 && d.sec1.temp != null) ? d.sec1.temp.toFixed(1) + " °C" : "";
      extra = (x, y) => '<text x="' + (x + 16).toFixed(1) + '" y="' + (y + 24).toFixed(1) + '" class="etiqueta-dato">' + t + "</text>";
    }
    s += puntoEstacion(e.codigo, extra);
  });
  svgEl.innerHTML = s + "</svg>";
  svgEl.querySelectorAll(".est").forEach((g) => {
    g.addEventListener("click", () => mostrarDetalleEstacion(g.dataset.cod, detEl));
  });
  if (detEl) detEl.innerHTML = "<p>Toca una estación para ver su último dato.</p>";
}
function mostrarDetalleEstacion(cod, detEl) {
  const el = detEl || $("detalle-estacion");
  const o = ultimas[cod];
  const e = ESTACIONES_REAL.find((x) => x.codigo === cod);
  if (!el) return;
  if (!o) { el.innerHTML = "<p><strong>" + e.nombre + ":</strong> sin datos.</p>"; return; }
  const d = decodificar(o.synop);
  el.innerHTML = "<h3>" + e.nombre + " — " + o.fecha + " " + String(o.hora_utc).padStart(2, "0") + ":00 UTC (" + HORA_CUBA(o.hora_utc) + " Cuba)</h3>" +
    "<ul>" + resumenDecodificado(d).map((l) => "<li>" + l + "</li>").join("") + "</ul>" +
    '<pre class="codigo">' + esc(o.synop) + "</pre>";
}

function renderResumen() {
  if (!resumenDia || !resumenDia.estaciones.length) { $("tabla-resumen").innerHTML = vacioHTML("📊", "Sin datos para este día."); return; }
  const filas = resumenDia.estaciones.map((r) => {
    const temps = datosDia.filter((o) => o.estacion === r.estacion).sort((a, b) => a.hora_utc - b.hora_utc)
      .map((o) => o.dec && o.dec.sec1 ? o.dec.sec1.temp : null);
    const ll = r.lluvia24h || 0;
    return [r.nombre, r.n, tempColoreada(r.t_max), tempColoreada(r.t_min),
      sparklineSVG(temps, "#e85d2a") || '<span class="sin-datos">—</span>',
      fmtMm(r.lluvia24h) + '<div class="mini-barra" title="Lluvia 24 h"><div style="width:' + Math.min(100, ll * 2) + '%"></div></div>',
      fmtMm(r.lluvia6h_max), r.viento_max + " m/s",
      r.p_mar_media != null ? r.p_mar_media.toFixed(1) + " hPa" : "—"];
  });
  $("tabla-resumen").innerHTML = tablaHTML(
    ["Estación", "Obs.", "Máxima", "Mínima", "Curva del día", "Lluvia 24 h", "Lluvia 6 h máx.", "Viento máx.", "Presión media"],
    filas);
  hacerOrdenable($("vista-resumen-dia"));
}

function renderBuscar() {
  const est = $("f-estacion").value, desde = $("f-desde").value, hasta = $("f-hasta").value;
  const ww = $("f-ww").value, lluviaMin = Number($("f-lluvia").value || 0);
  const lluvia24Min = Number($("f-lluvia24").value || 0);
  const tMinF = $("f-temp-min").value === "" ? null : Number($("f-temp-min").value);
  const tMaxF = $("f-temp-max").value === "" ? null : Number($("f-temp-max").value);
  let lista = datosDia.slice();
  // La búsqueda usa el día cargado; si se pide un rango, se avisa
  if (est) lista = lista.filter((o) => o.estacion === est);
  if (ww) lista = lista.filter((o) => o.dec && o.dec.sec1 && o.dec.sec1.ww === ww);
  if (lluviaMin > 0) lista = lista.filter((o) => o.dec && o.dec.sec1 && (o.dec.sec1.lluvia || 0) >= lluviaMin);
  if (lluvia24Min > 0) lista = lista.filter((o) => o.dec && (o.dec.lluvia24h || 0) >= lluvia24Min);
  if (tMinF != null) lista = lista.filter((o) => o.dec && o.dec.sec1 && o.dec.sec1.temp != null && o.dec.sec1.temp >= tMinF);
  if (tMaxF != null) lista = lista.filter((o) => o.dec && o.dec.sec1 && o.dec.sec1.temp != null && o.dec.sec1.temp <= tMaxF);
  if (!lista.length) { $("tabla-buscar").innerHTML = vacioHTML("🔍", "No hay observaciones con esos filtros en este día."); return; }
  const mm = marcas();
  const filas = lista.map((o) => {
    const d = o.dec, s1 = d.sec1 || {};
    return [NOMBRE_EST[o.estacion] || o.estacion,
      o.fecha + " " + String(o.hora_utc).padStart(2, "0") + ":00 UTC (" + HORA_CUBA(o.hora_utc) + " Cuba)" + (mm[o.id] ? ' <span class="marca-sospechosa">⚑</span>' : ""),
      tempColoreada(s1.temp), s1.ww ? s1.ww + " – " + (WW[s1.ww] || "") : "—",
      fmtMm(s1.lluvia), (d.vientoCalma ? "calma" : flechaViento(d.vientoDir) + " " + d.vientoVel + " m/s"),
      '<button class="btn-mini-copiar" data-copiar-id="' + o.id + '">📋 Copiar</button>'];
  });
  $("tabla-buscar").innerHTML = "<p>" + lista.length + " observación(es).</p>" + tablaHTML(
    ["Estación", "Fecha y hora", "Temperatura", "Tiempo presente", "Lluvia 6 h", "Viento", "Código"], filas);
  hacerOrdenable($("vista-buscar"));
}

function obsSeleccionada() {
  const lista = datosDia.slice().sort((a, b) => (a.hora_utc - b.hora_utc) || (a.estacion < b.estacion ? -1 : 1));
  return lista.find((x) => x.id === $("sel-obs").value) || lista[0] || null;
}
function renderVerCodigo() {
  const sel = $("sel-obs");
  const actual = sel.value;
  sel.innerHTML = "";
  const lista = datosDia.slice().sort((a, b) => (a.hora_utc - b.hora_utc) || (a.estacion < b.estacion ? -1 : 1));
  lista.forEach((o) => {
    const op = document.createElement("option");
    op.value = o.id;
    op.textContent = (NOMBRE_EST[o.estacion] || o.estacion) + " — " + String(o.hora_utc).padStart(2, "0") + ":00 UTC (" + HORA_CUBA(o.hora_utc) + " Cuba)";
    sel.appendChild(op);
  });
  if (actual && lista.some((o) => o.id === actual)) sel.value = actual;
  const o = lista.find((x) => x.id === sel.value) || lista[0];
  if (!o) {
    $("codigo-ver").innerHTML = "";
    $("decodificado-ver").innerHTML = vacioHTML("🔢", "Sin observaciones este día.");
    return;
  }
  $("codigo-ver").innerHTML = colorearSynop(o.synop);
  $("decodificado-ver").innerHTML = "<ul>" + resumenDecodificado(o.dec).map((l) => "<li>" + l + "</li>").join("") + "</ul>";
  $("form-editar").hidden = true;
  $("form-marcar").hidden = true;
}

/* ---------------- Corregir una observación (desde el admin) ---------------- */
/* Identificativos de clave iR / iX en el formulario de edición
   (Henry, 28 nov 2026): igual que en la página del observador, el
   iR y el iX son rellenables y los grupos 6 y 7 dependen de ellos.
   "Automático" los calcula de los datos (derivarIRIX). Al abrir la
   edición se muestra el valor que trae la observación (el guardado,
   o el decodificado de su código si es una del archivo, que no lo
   trae guardado); en horas principales no se ofrecen el 2 ni el 3. */
const ED_IR_OPC = {
  "0": "0 — Lluvia en la Sección 1 y en la 3",
  "1": "1 — Lluvia solo en la Sección 1",
  "2": "2 — Lluvia solo en la Sección 3",
  "3": "3 — En ninguna: no llovió (0 mm)",
  "4": "4 — En ninguna: no hay dato de lluvia",
};
const ED_IX_OPC = {
  "1": "1 — Grupo 7 incluido",
  "2": "2 — Grupo 7 omitido (sin fenómeno)",
  "3": "3 — Grupo 7 omitido (sin dato)",
};
function llenarSelectEdIRIX(hora, valorIR, valorIX) {
  const ir = $("ed-iR"), ix = $("ed-iX");
  if (!ir || !ix) return;
  const principal = esPrincipal(Number(hora));
  const ofrecidas = principal ? ["0", "1", "4"] : ["0", "1", "2", "3", "4"];
  ir.innerHTML = "";
  const oAuto = document.createElement("option");
  oAuto.value = "auto"; oAuto.textContent = "Automático (según los datos)";
  ir.appendChild(oAuto);
  ofrecidas.forEach((k) => {
    const o = document.createElement("option");
    o.value = k; o.textContent = ED_IR_OPC[k];
    ir.appendChild(o);
  });
  ix.innerHTML = "";
  const oAutoX = document.createElement("option");
  oAutoX.value = "auto"; oAutoX.textContent = "Automático (según los datos)";
  ix.appendChild(oAutoX);
  Object.keys(ED_IX_OPC).forEach((k) => {
    const o = document.createElement("option");
    o.value = k; o.textContent = ED_IX_OPC[k];
    ix.appendChild(o);
  });
  ir.value = (valorIR != null && ofrecidas.includes(String(valorIR))) ? String(valorIR) : "auto";
  ix.value = (valorIX != null && "123".includes(String(valorIX))) ? String(valorIX) : "auto";
}
function abrirEdicion() {
  const o = obsSeleccionada();
  if (!o) return;
  const d = o.datos || {};
  const poner = (id, v) => { $(id).value = (v == null ? "" : v); };
  poner("ed-temp", d.temp); poner("ed-rocio", d.rocio);
  poner("ed-pest", d.pEst); poner("ed-pmar", d.pMar);
  poner("ed-tenda", d.tendA); poner("ed-tendcambio", d.tendCambio);
  poner("ed-vientodir", d.vientoDir); poner("ed-vientovel", d.vientoVel);
  poner("ed-lluvia6", d.lluvia6h); poner("ed-lluvia24", d.lluvia24h);
  poner("ed-tmax", d.tMax); poner("ed-tmin", d.tMin); poner("ed-cambio24", d.cambio24h);
  poner("ed-nota", o.nota || "");
  // iR/iX: el valor guardado, o el decodificado del código (las del
  // archivo no lo traen guardado), o "Automático" si no hay ninguno.
  const dec = o.dec || {};
  llenarSelectEdIRIX(o.hora_utc, d.iR != null ? d.iR : dec.iR, d.iX != null ? d.iX : dec.iX);
  $("form-editar").hidden = false;
  $("form-marcar").hidden = true;
  $("msg-edicion").textContent = "";
  actualizarVistaPreviaEdicion();
  $("form-editar").scrollIntoView({ behavior: "smooth" });
}
function leerEdicion() {
  const o = obsSeleccionada();
  const d = Object.assign({}, o.datos);
  const num = (id) => { const v = $(id).value.trim(); return v === "" ? null : Number(v); };
  d.temp = num("ed-temp"); d.rocio = num("ed-rocio");
  d.pEst = num("ed-pest"); d.pMar = num("ed-pmar");
  d.tendA = $("ed-tenda").value.trim() || null; d.tendCambio = num("ed-tendcambio");
  d.vientoVel = num("ed-vientovel");
  if (d.vientoVel === 0 || d.vientoVel == null) { d.vientoCalma = true; d.vientoDir = 0; }
  else { d.vientoCalma = false; d.vientoDir = num("ed-vientodir"); }
  d.lluvia6h = num("ed-lluvia6"); d.lluvia24h = num("ed-lluvia24");
  d.tMax = num("ed-tmax"); d.tMin = num("ed-tmin"); d.cambio24h = num("ed-cambio24");
  // iR/iX rellenables: "Automático" borra el valor guardado (se deriva
  // de los datos); un valor elegido manda sobre los grupos 6 y 7.
  const selIR = $("ed-iR") ? $("ed-iR").value : "auto";
  const selIX = $("ed-iX") ? $("ed-iX").value : "auto";
  if (selIR === "auto") delete d.iR; else d.iR = selIR;
  if (selIX === "auto") delete d.iX; else d.iX = selIX;
  return d;
}
function actualizarVistaPreviaEdicion() {
  const d = leerEdicion();
  const errores = validar(d);
  if (errores.length) {
    $("vista-previa-edicion").innerHTML = '<span style="color:var(--rojo)">' + errores.map(esc).join("<br>") + "</span>";
    return;
  }
  const r = generarSynop(d);
  let html = colorearSynop(r.synop);
  if (r.advertencias && r.advertencias.length)
    html += '<p class="aviso-edicion">' + r.advertencias.map((a) => "⚠️ " + esc(a)).join("<br>") + "</p>";
  $("vista-previa-edicion").innerHTML = html;
}
async function guardarEdicion() {
  const o = obsSeleccionada();
  if (!o) return;
  const d = leerEdicion();
  const errores = validar(d);
  if (errores.length) { $("msg-edicion").textContent = "Revisa: " + errores.join(" "); return; }
  if (!obtenerToken()) { $("msg-edicion").textContent = "Hace falta la clave de GitHub: escríbela arriba en 'Clave de GitHub'."; return; }
  const r = generarSynop(d);
  const nuevo = Object.assign({}, o, {
    synop: r.synop, datos: d, nota: $("ed-nota").value.trim(),
    corregido: new Date().toISOString(), corregidoPor: "admin",
  });
  delete nuevo.dec;
  const ruta = rutaArchivoObs(o);
  const entrada = (arbolCache || []).find((e) => e.path === ruta);
  if (!entrada) { $("msg-edicion").textContent = "No encontré el archivo en el repositorio (¿cargó el árbol?)."; return; }
  $("msg-edicion").textContent = "Guardando corrección en GitHub…";
  try {
    await ghPut(ruta, JSON.stringify(nuevo, null, 2), entrada.sha,
      "Corrección admin " + o.estacion + " " + o.fecha + " " + String(o.hora_utc).padStart(2, "0") + ":00 UTC");
    try { localStorage.removeItem("gh_dia_" + o.fecha); localStorage.removeItem("gh_archivo_" + entrada.sha); } catch (e) {}
    $("msg-edicion").textContent = "✓ Corrección guardada en GitHub.";
    showToast("✓ Corrección guardada");
    $("form-editar").hidden = true;
    await cargarTodo();
    mostrarVista("ver-codigo");
  } catch (e) {
    $("msg-edicion").textContent = (e.estado === 401 || e.estado === 403)
      ? "La clave de GitHub no vale o no tiene permiso (401/403)."
      : "No se pudo guardar: GitHub devolvió " + (e.estado || "?") + ".";
  }
}

/* ---------------- Marcar como sospechosa (a mano) ---------------- */
function abrirMarcar() {
  const o = obsSeleccionada();
  if (!o) return;
  const m = marcas();
  $("input-motivo-marca").value = m[o.id] ? m[o.id].motivo : "";
  $("form-marcar").hidden = false;
  $("form-editar").hidden = true;
  $("msg-marca").textContent = m[o.id] ? "Esta observación ya está marcada." : "";
  $("form-marcar").scrollIntoView({ behavior: "smooth" });
}
function confirmarMarca() {
  const o = obsSeleccionada();
  if (!o) return;
  const motivo = $("input-motivo-marca").value.trim();
  if (!motivo) { $("msg-marca").textContent = "Escribe el motivo de la marca."; return; }
  const m = marcas();
  m[o.id] = { motivo: motivo, fecha: new Date().toISOString() };
  guardarMarcas(m);
  $("msg-marca").textContent = "✓ Marcada como sospechosa.";
  showToast("⚑ Marcada como sospechosa");
  $("form-marcar").hidden = true;
  renderUltimas();
  actualizarInsignias();
}
function quitarMarca() {
  const o = obsSeleccionada();
  if (!o) return;
  const m = marcas();
  delete m[o.id];
  guardarMarcas(m);
  $("msg-marca").textContent = "Marca quitada.";
  $("form-marcar").hidden = true;
  renderUltimas();
}

function renderLluvia24() {
  if (!resumenDia || !resumenDia.estaciones.length) { $("tabla-lluvia24").innerHTML = vacioHTML("🌧️", "Sin datos para este día."); return; }
  const filas = resumenDia.estaciones.map((r) => {
    const v = r.lluvia24h || 0;
    const barra = '<div class="barra" style="width:' + Math.min(100, v * 5) + '%"></div>';
    return [r.nombre, fmtMm(r.lluvia24h), barra];
  });
  $("tabla-lluvia24").innerHTML = tablaHTML(["Estación", "Lluvia en 24 h", ""], filas);
  hacerOrdenable($("vista-lluvia24"));
}

function dibujarGrafica(canvasId, serie, unidad, color) {
  const cv = $(canvasId);
  const ctx = cv.getContext("2d");
  ctx.clearRect(0, 0, cv.width, cv.height);
  const pts = serie.filter((p) => p.v != null);
  if (pts.length < 2) {
    ctx.font = "16px sans-serif"; ctx.fillStyle = "#5a6b7d";
    ctx.fillText("No hay suficientes datos para la gráfica.", 20, 40);
    return;
  }
  const xs = pts.map((p) => p.h), vs = pts.map((p) => p.v);
  const vMin = Math.min.apply(null, vs), vMax = Math.max.apply(null, vs);
  const pad = (vMax - vMin) * 0.15 + 0.5;
  const lo = vMin - pad, hi = vMax + pad;
  const L = 60, R = 20, T = 20, B = 40;
  const X = (h) => L + (h / 21) * (cv.width - L - R);
  const Y = (v) => T + (1 - (v - lo) / (hi - lo)) * (cv.height - T - B);
  // Ejes
  ctx.strokeStyle = "#c9d4e0"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(L, T); ctx.lineTo(L, cv.height - B); ctx.lineTo(cv.width - R, cv.height - B); ctx.stroke();
  ctx.fillStyle = "#0f2a4a"; ctx.font = "13px sans-serif";
  HORAS.forEach((h) => {
    ctx.fillText(String(h).padStart(2, "0"), X(h) - 6, cv.height - B + 20);
    ctx.strokeStyle = "#eef2f7";
    ctx.beginPath(); ctx.moveTo(X(h), T); ctx.lineTo(X(h), cv.height - B); ctx.stroke();
  });
  for (let i = 0; i <= 4; i++) {
    const v = lo + (hi - lo) * i / 4;
    ctx.fillText(v.toFixed(1) + " " + unidad, 4, Y(v) + 4);
  }
  // Línea
  ctx.strokeStyle = color; ctx.lineWidth = 3; ctx.beginPath();
  pts.forEach((p, i) => { if (i === 0) ctx.moveTo(X(p.h), Y(p.v)); else ctx.lineTo(X(p.h), Y(p.v)); });
  ctx.stroke();
  ctx.fillStyle = color;
  pts.forEach((p) => {
    ctx.beginPath(); ctx.arc(X(p.h), Y(p.v), 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#0f2a4a";
    ctx.fillText(p.v.toFixed(1), X(p.h) - 12, Y(p.v) - 12);
    ctx.fillStyle = color;
  });
}
function renderGraficas() {
  const cod = $("g-estacion").value;
  const lista = datosDia.filter((o) => o.estacion === cod).sort((a, b) => a.hora_utc - b.hora_utc);
  const temp = lista.map((o) => ({ h: o.hora_utc, v: o.dec.sec1.temp }));
  const pres = lista.map((o) => ({ h: o.hora_utc, v: o.dec.sec1.pMar }));
  dibujarGrafica("graf-temp", temp, "°C", "#e85d2a");
  dibujarGrafica("graf-pres", pres, "hPa", "#1d4a7a");
}

// Gráfica con varias curvas a la vez (temperatura conjunta, 7 estaciones).
function dibujarGraficaMulti(canvasId, series, unidad) {
  const cv = $(canvasId);
  if (!cv) return;
  const ctx = cv.getContext("2d");
  ctx.clearRect(0, 0, cv.width, cv.height);
  const conDatos = series.flatMap((s) => s.pts).filter((p) => p.v != null);
  if (conDatos.length < 2) {
    ctx.font = "16px sans-serif"; ctx.fillStyle = "#5a6b7d";
    ctx.fillText("No hay suficientes datos para la gráfica.", 20, 40);
    return;
  }
  const vs = conDatos.map((p) => p.v);
  const vMin = Math.min.apply(null, vs), vMax = Math.max.apply(null, vs);
  const pad = (vMax - vMin) * 0.15 + 0.5;
  const lo = vMin - pad, hi = vMax + pad;
  const L = 60, R = 20, T = 20, B = 40;
  const X = (h) => L + (h / 21) * (cv.width - L - R);
  const Y = (v) => T + (1 - (v - lo) / (hi - lo)) * (cv.height - T - B);
  ctx.strokeStyle = "#c9d4e0"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(L, T); ctx.lineTo(L, cv.height - B); ctx.lineTo(cv.width - R, cv.height - B); ctx.stroke();
  ctx.fillStyle = "#0f2a4a"; ctx.font = "13px sans-serif";
  HORAS.forEach((h) => {
    ctx.fillText(String(h).padStart(2, "0"), X(h) - 6, cv.height - B + 20);
    ctx.strokeStyle = "#eef2f7";
    ctx.beginPath(); ctx.moveTo(X(h), T); ctx.lineTo(X(h), cv.height - B); ctx.stroke();
  });
  for (let i = 0; i <= 4; i++) {
    const v = lo + (hi - lo) * i / 4;
    ctx.fillText(v.toFixed(1) + " " + unidad, 4, Y(v) + 4);
  }
  series.forEach((s) => {
    if (s.apagada) return;
    const pts = s.pts.filter((p) => p.v != null);
    if (pts.length < 2) return;
    ctx.strokeStyle = s.color; ctx.lineWidth = 2.5; ctx.beginPath();
    pts.forEach((p, i) => { if (i === 0) ctx.moveTo(X(p.h), Y(p.v)); else ctx.lineTo(X(p.h), Y(p.v)); });
    ctx.stroke();
    ctx.fillStyle = s.color;
    pts.forEach((p) => { ctx.beginPath(); ctx.arc(X(p.h), Y(p.v), 4, 0, Math.PI * 2); ctx.fill(); });
  });
}
function renderGraficaConjunta() {
  const series = ESTACIONES_REAL.map((e, i) => {
    const lista = datosDia.filter((o) => o.estacion === e.codigo).sort((a, b) => a.hora_utc - b.hora_utc);
    return {
      nombre: e.nombre, color: COLORES_SERIES[i % COLORES_SERIES.length],
      pts: lista.map((o) => ({ h: o.hora_utc, v: o.dec.sec1.temp })),
      apagada: !!seriesConjuntaApagadas[e.codigo],
    };
  });
  dibujarGraficaMulti("graf-conjunta", series, "°C");
  $("leyenda-conjunta").innerHTML = series.map((s, i) => {
    const cod = ESTACIONES_REAL[i].codigo;
    return '<button type="button" data-cod="' + cod + '" class="' + (s.apagada ? "apagada" : "") + '"><span class="muestra" style="background:' + s.color + '"></span>' + s.nombre + "</button>";
  }).join("");
  document.querySelectorAll("#leyenda-conjunta button").forEach((b) => {
    b.addEventListener("click", () => {
      seriesConjuntaApagadas[b.dataset.cod] = !seriesConjuntaApagadas[b.dataset.cod];
      renderGraficaConjunta();
    });
  });
}

function renderCache() {
  const claves = Object.keys(localStorage).filter((k) => k.indexOf("gh_") === 0);
  let html = "<p>Datos guardados en este navegador: <strong>" + claves.length + "</strong> conjunto(s).</p><ul>";
  claves.forEach((k) => {
    try {
      const j = JSON.parse(localStorage.getItem(k));
      html += "<li>" + k.replace("gh_", "") + " — guardado " + new Date(j.ts).toLocaleString("es-ES") + "</li>";
    } catch (e) { html += "<li>" + k + "</li>"; }
  });
  html += "</ul>";
  const n = datosDia.length;
  html += "<p>Observaciones del día en la copia guardada: <strong>" + n + "</strong>.</p>";
  $("estado-cache").innerHTML = html;
}

function renderComparar() {
  const h = Number($("c-hora").value);
  const filas = ESTACIONES_REAL.map((e) => {
    const o = datosDia.find((x) => x.estacion === e.codigo && x.hora_utc === h);
    if (!o) return [e.nombre, "—", "—", "—", "—", "—", "—"];
    const d = o.dec, s1 = d.sec1 || {};
    return [e.nombre, tempColoreada(s1.temp), tempColoreada(s1.rocio),
      s1.pMar != null ? s1.pMar.toFixed(1) + " hPa" : "—",
      (d.vientoCalma ? "calma" : flechaViento(d.vientoDir) + " " + d.vientoVel + " m/s"),
      fmtMm(s1.lluvia), s1.ww ? s1.ww + " – " + (WW[s1.ww] || "") : "—"];
  });
  $("tabla-comparar").innerHTML = tablaHTML(
    ["Estación", "Temperatura", "Rocío", "Presión (mar)", "Viento", "Lluvia 6 h", "Tiempo"],
    filas);
  hacerOrdenable($("vista-comparar"));
}

function alertasDelDia() {
  const lista = [];
  datosDia.forEach((o) => {
    const d = o.dec, s1 = d.sec1 || {};
    const nom = NOMBRE_EST[o.estacion] || o.estacion;
    const hora = String(o.hora_utc).padStart(2, "0") + ":00 UTC";
    const ww = s1.ww;
    if (ww === "17" || ww === "29" || (ww >= "91" && ww <= "99"))
      lista.push({ tipo: "Tormenta", texto: nom + " — " + hora + ": tormenta (" + ww + " – " + (WW[ww] || "") + ")." });
    if (ww === "19")
      lista.push({ tipo: "Tornado/tromba", texto: nom + " — " + hora + ": nube embudo (posible tornado o tromba)." });
    if (["80", "81", "82", "87", "88", "89", "90"].includes(ww))
      lista.push({ tipo: "Chubasco fuerte", texto: nom + " — " + hora + ": chubasco (" + ww + " – " + (WW[ww] || "") + ")." });
    if (s1.lluvia != null && s1.lluvia >= 10)
      lista.push({ tipo: "Lluvia fuerte", texto: nom + " — " + hora + ": " + s1.lluvia + " mm en 6 horas." });
    if (d.lluvia24h != null && d.lluvia24h >= 50)
      lista.push({ tipo: "Lluvia fuerte", texto: nom + ": " + d.lluvia24h + " mm en 24 horas." });
    if (d.visKm != null && d.visKm < 1)
      lista.push({ tipo: "Niebla densa", texto: nom + " — " + hora + ": visibilidad de " + d.visKm + " km." });
    if (!d.vientoCalma && d.vientoVel >= 10)
      lista.push({ tipo: "Viento fuerte", texto: nom + " — " + hora + ": viento de " + d.vientoVel + " m/s (" + (d.vientoVel * 3.6).toFixed(0) + " km/h) desde " + d.vientoDir + "°." });
  });
  return lista;
}
function renderAlertas() {
  const lista = alertasDelDia();
  if (!lista.length) { $("lista-alertas").innerHTML = vacioHTML("✅", "No hay tiempo significativo en las observaciones de este día."); return; }
  $("lista-alertas").innerHTML = lista.map((a) =>
    '<div class="alerta"><strong>' + esc(a.tipo) + ":</strong> " + esc(a.texto) + "</div>").join("");
}

function textoPronostico() {
  if (!resumenDia) return "Sin datos para este día.";
  const lineas = ["Resumen del " + fechaSel + " (observaciones de las estaciones):"];
  resumenDia.estaciones.forEach((r) => {
    lineas.push("- " + r.nombre + ": máxima " + (r.t_max != null ? r.t_max.toFixed(1) : "—") +
      " °C, mínima " + (r.t_min != null ? r.t_min.toFixed(1) : "—") +
      " °C, lluvia en 24 h " + (r.lluvia24h != null ? r.lluvia24h : "—") +
      " mm, viento máximo " + r.viento_max + " m/s.");
  });
  return lineas.join("\n");
}
function renderPronostico() {
  if (!resumenDia) { $("tabla-pronostico").innerHTML = "<p>Sin datos para este día.</p>"; $("texto-pronostico").textContent = ""; return; }
  const filas = resumenDia.estaciones.map((r) => [
    r.nombre, fmtTemp(r.t_max), fmtTemp(r.t_min), fmtMm(r.lluvia24h),
    r.viento_max + " m/s", r.p_mar_media != null ? r.p_mar_media.toFixed(1) + " hPa" : "—"]);
  $("tabla-pronostico").innerHTML = tablaHTML(
    ["Estación", "Máxima", "Mínima", "Lluvia 24 h", "Viento máx.", "Presión media"], filas);
  $("texto-pronostico").textContent = textoPronostico();
  hacerOrdenable($("vista-pronostico"));
}

function renderMapas() {
  const cual = $("sel-mapa").value;
  const hora = Number($("mapas-hora").value);
  const cont = $("mapas-contenido");
  const msg = $("msg-mapas-unificado");
  if (msg) msg.textContent = "";
  if (cual === "estaciones") {
    cont.innerHTML = '<div id="mapas-svg-estaciones"></div><div id="mapas-detalle-estacion" class="detalle"></div>';
    renderMapaEstaciones($("mapas-svg-estaciones"), $("mapas-detalle-estacion"));
  } else if (cual === "viento") {
    cont.innerHTML = '<div id="mapas-svg-viento"></div><p class="ayuda">Hora: ' +
      String(hora).padStart(2, "0") + ":00 UTC (" + HORA_CUBA(hora) + " Cuba). La flecha apunta hacia donde va el viento.</p>";
    renderViento($("mapas-svg-viento"), hora);
  } else if (cual === "lluvia") {
    cont.innerHTML = "";
    if (msg) msg.textContent = "No hay mapa de lluvia para el " + fechaSel + " todavía. Los mapas se generan con las observaciones del día.";
  } else if (cual === "temperatura") {
    cont.innerHTML = "";
    if (msg) msg.textContent = "No hay mapa de temperatura para el " + fechaSel + " a las " + String(hora).padStart(2, "0") + ":00 UTC todavía. Los mapas se generan con las observaciones del día.";
  }
}

function renderCalendario() {
  const [anio, mes] = calMes.split("-").map(Number);
  $("cal-titulo").textContent = NOMBRE_MES[mes - 1] + " de " + anio;
  const resumen = resumenMesDesdeArbol(anio, mes);
  const totalDias = diasDelMes(anio, mes);
  const primerDia = new Date(Date.UTC(anio, mes - 1, 1)).getUTCDay(); // 0=domingo
  const nombresDia = ["Do", "Lu", "Ma", "Mi", "Ju", "Vi", "Sa"];
  // Leyenda (en el HTML): 7 verde, 4–6 ámbar, 3 o menos rojo (incluye sin datos).
  let celdas = nombresDia.map((d) => '<span class="cal-cab">' + d + "</span>").join("");
  for (let i = 0; i < primerDia; i++) celdas += '<span class="cal-dia vacio"></span>';
  for (let d = 1; d <= totalDias; d++) {
    const fecha = anio + "-" + String(mes).padStart(2, "0") + "-" + String(d).padStart(2, "0");
    const r = resumen[fecha];
    const n = r ? Object.keys(r.estaciones).length : 0;
    const cls = n >= 7 ? "completo" : n >= 4 ? "parcial" : "sin-datos";
    const hoy = fecha === new Date().toISOString().slice(0, 10) ? " hoy" : "";
    celdas += '<button type="button" class="cal-dia ' + cls + hoy + '" data-fecha="' + fecha + '"><span class="cal-num">' + d + '</span><span class="cal-info">' +
      (!r ? "sin datos" : n + "/7") + "</span></button>";
  }
  $("cal-grid").innerHTML = celdas;
  $("cal-grid").querySelectorAll(".cal-dia[data-fecha]").forEach((b) => {
    b.addEventListener("click", async () => {
      fechaSel = b.dataset.fecha;
      $("fecha").value = fechaSel;
      await cargarTodo();
      mostrarVista("ultimas");
      showToast("Día " + fechaSel + " cargado.");
    });
  });
}

function renderEstadisticaMes() {
  // El mes sale del campo "Mes" de esta vista; si está vacío, del calendario.
  const mesInput = $("est-mes").value;
  if (mesInput) calMes = mesInput;
  const [anio, mes] = calMes.split("-").map(Number);
  const resumen = resumenMesDesdeArbol(anio, mes);
  const totalDias = diasDelMes(anio, mes);
  // Día completo = las 8 horas sinópticas; parcial = 1–7 observaciones.
  const filas = ESTACIONES_REAL.map((e) => {
    let diasCompletos = 0, diasParciales = 0, diasVacios = 0, nObs = 0;
    for (let d = 1; d <= totalDias; d++) {
      const fecha = anio + "-" + String(mes).padStart(2, "0") + "-" + String(d).padStart(2, "0");
      const r = resumen[fecha];
      const n = (r && r.porEstacion[e.codigo]) || 0;
      nObs += n;
      if (n >= 8) diasCompletos++;
      else if (n >= 1) diasParciales++;
      else diasVacios++;
    }
    return [e.nombre, diasCompletos + " / " + totalDias, diasParciales, diasVacios, nObs,
      diasCompletos === totalDias ? "Completo" : diasVacios === totalDias ? "Sin datos" : "Con huecos"];
  });
  $("tabla-est-mes").innerHTML = tablaHTML(
    ["Estación", "Días completos (8/8)", "Días parciales", "Días sin datos", "Observaciones", "Estado"],
    filas);
  hacerOrdenable($("vista-estadistica-mes"));
}

function renderCompararPronostico() {
  const p = pronosticoGuardado(fechaSel);
  // Rellena el formulario con el pronóstico guardado (si lo hay).
  const poner = (id, v) => { const el = $(id); if (el) el.value = (v == null ? "" : v); };
  poner("pr-temp-max", p && p.tMax); poner("pr-temp-min", p && p.tMin);
  poner("pr-lluvia", p && p.lluvia); poner("pr-viento", p && p.viento);
  poner("pr-texto", p && p.texto);
  const cont = $("tabla-pronostico-comp");
  if (!p) {
    cont.innerHTML = vacioHTML("🔮", "No hay pronóstico guardado para " + fechaSel + ". Escríbelo arriba para comparar con lo que se observó.");
    return;
  }
  const lluviaObs = (resumenDia && resumenDia.estaciones) ? resumenDia.estaciones : [];
  let tMaxObs = null, tMinObs = null;
  lluviaObs.forEach((r) => {
    if (r.t_max != null) tMaxObs = tMaxObs == null ? r.t_max : Math.max(tMaxObs, r.t_max);
    if (r.t_min != null) tMinObs = tMinObs == null ? r.t_min : Math.min(tMinObs, r.t_min);
  });
  const filas = ESTACIONES_REAL.map((e) => {
    const r = lluviaObs.find((x) => x.estacion === e.codigo);
    const obs = r ? (r.lluvia24h != null ? r.lluvia24h.toFixed(1) + " mm" : "—") : "—";
    const pr = p.lluvia != null ? p.lluvia + " mm" : "—";
    let veredicto = "Pendiente";
    if (r && r.lluvia24h != null && p.lluvia != null) {
      const dif = r.lluvia24h - p.lluvia;
      veredicto = Math.abs(dif) <= 5 ? "✓ Acertó" : (dif > 0 ? "Llovió más de lo previsto" : "Llovió menos de lo previsto");
    }
    return [e.nombre, pr, obs, veredicto];
  });
  const lineaTemp = "<p><strong>Pronóstico guardado" + (p.guardado ? " (" + esc(p.guardado) + ")" : "") + ":</strong> " +
    (p.texto ? esc(p.texto) + " · " : "") +
    "máxima prevista " + (p.tMax != null ? p.tMax + " °C" : "—") + " (observada " + (tMaxObs != null ? tMaxObs.toFixed(1) + " °C" : "—") + "), " +
    "mínima prevista " + (p.tMin != null ? p.tMin + " °C" : "—") + " (observada " + (tMinObs != null ? tMinObs.toFixed(1) + " °C" : "—") + ")" +
    (p.viento ? ", viento previsto " + esc(p.viento) : "") + ".</p>";
  cont.innerHTML = lineaTemp + tablaHTML(
    ["Estación", "Lluvia prevista 24 h", "Lluvia observada 24 h", "¿Llovió lo previsto?"], filas);
  hacerOrdenable($("vista-comparar-pronostico"));
}
function guardarPronosticoDia() {
  const num = (id) => { const v = $(id).value.trim(); return v === "" ? null : Number(v); };
  const p = {
    texto: $("pr-texto").value.trim(),
    tMax: num("pr-temp-max"), tMin: num("pr-temp-min"),
    lluvia: num("pr-lluvia"), viento: $("pr-viento").value.trim(),
    guardado: new Date().toISOString().slice(0, 16).replace("T", " "),
  };
  try { localStorage.setItem(CLAVE_PRON + fechaSel, JSON.stringify(p)); } catch (e) {}
  $("msg-pronostico").textContent = "✓ Pronóstico del día guardado.";
  showToast("✓ Pronóstico guardado");
  renderCompararPronostico();
}
function borrarPronosticoDia() {
  if (!confirm("¿Borrar el pronóstico guardado para " + fechaSel + "?")) return;
  try { localStorage.removeItem(CLAVE_PRON + fechaSel); } catch (e) {}
  $("msg-pronostico").textContent = "Pronóstico borrado.";
  renderCompararPronostico();
}
function textoCompararPronostico() {
  const p = pronosticoGuardado(fechaSel);
  if (!p) return "Sin pronóstico guardado para " + fechaSel + ".";
  const lluviaObs = (resumenDia && resumenDia.estaciones) ? resumenDia.estaciones : [];
  const lineas = ["Observado vs pronóstico · " + fechaSel,
    "Pronóstico: " + (p.texto || "—") + ". Máxima prevista " + (p.tMax != null ? p.tMax + " °C" : "—") +
    ", mínima " + (p.tMin != null ? p.tMin + " °C" : "—") +
    ", lluvia " + (p.lluvia != null ? p.lluvia + " mm" : "—") + "."];
  lluviaObs.forEach((r) => {
    lineas.push("- " + r.nombre + ": lluvia observada en 24 h " +
      (r.lluvia24h != null ? r.lluvia24h.toFixed(1) + " mm" : "—") +
      (p.lluvia != null && r.lluvia24h != null
        ? (Math.abs(r.lluvia24h - p.lluvia) <= 5 ? " (acertó)" : (r.lluvia24h > p.lluvia ? " (llovió más de lo previsto)" : " (llovió menos de lo previsto)"))
        : ""));
  });
  return lineas.join("\n");
}

const TURNOS_HORAS = { "0": [0, 3, 6], "1": [9, 12], "2": [15, 18], "3": [21], "todos": HORAS.slice() };
const TURNOS_NOMBRES = {
  "0": "Madrugada", "1": "Mañana", "2": "Tarde", "3": "Noche", "todos": "Turno completo",
};
function renderTurno() {
  const sel = $("sel-turno").value;
  const horas = TURNOS_HORAS[sel] || HORAS.slice();
  const estaciones = turnoEstaciones.length ? turnoEstaciones : ESTACIONES_REAL.map((e) => e.codigo);
  const lista = datosDia.filter((o) => estaciones.includes(o.estacion) && horas.includes(o.hora_utc))
    .sort((a, b) => (a.hora_utc - b.hora_utc) || (a.estacion < b.estacion ? -1 : 1));
  $("resumen-turno").textContent = "Turno " + (TURNOS_NOMBRES[sel] || sel) + " · horas " +
    horas.map((h) => String(h).padStart(2, "0") + ":00").join(", ") + " UTC · " +
    estaciones.length + " estación(es) · " + lista.length + " observación(es) este día.";
  if (!lista.length) { $("tabla-turno").innerHTML = vacioHTML("👨‍🔧", "No hay observaciones de este turno en el día cargado."); return; }
  const mm = marcas();
  const filas = lista.map((o) => {
    const d = o.dec, s1 = d.sec1 || {};
    return [NOMBRE_EST[o.estacion] || o.estacion,
      String(o.hora_utc).padStart(2, "0") + ":00 UTC (" + HORA_CUBA(o.hora_utc) + " Cuba)",
      tempColoreada(s1.temp), tempColoreada(s1.rocio),
      s1.pMar != null ? s1.pMar.toFixed(1) + " hPa" : "—",
      (d.vientoCalma ? "calma" : flechaViento(d.vientoDir) + " " + d.vientoVel + " m/s"),
      fmtMm(s1.lluvia), s1.ww ? s1.ww + " – " + (WW[s1.ww] || "") : "—",
      (mm[o.id] ? ' <span class="marca-sospechosa">⚑</span>' : ""),
      '<button class="btn-mini-copiar" data-copiar-id="' + o.id + '">📋 Copiar</button>'];
  });
  $("tabla-turno").innerHTML = tablaHTML(
    ["Estación", "Hora", "Temperatura", "Rocío", "Presión (mar)", "Viento", "Lluvia 6 h", "Tiempo", "Marca", "Código"],
    filas);
  hacerOrdenable($("vista-turno"));
}
function construirChipsTurno() {
  const cont = $("chips-turno-est");
  if (!cont) return;
  cont.innerHTML = ESTACIONES_REAL.map((e) =>
    '<button type="button" class="chip' + (turnoEstaciones.includes(e.codigo) ? " activo" : "") +
    '" data-cod="' + e.codigo + '">' + e.nombre + "</button>").join("");
  cont.querySelectorAll(".chip").forEach((b) => {
    b.addEventListener("click", () => {
      const cod = b.dataset.cod;
      const i = turnoEstaciones.indexOf(cod);
      if (i >= 0) turnoEstaciones.splice(i, 1); else turnoEstaciones.push(cod);
      if (!turnoEstaciones.length) turnoEstaciones = ESTACIONES_REAL.map((e) => e.codigo);
      construirChipsTurno();
      renderTurno();
    });
  });
}

async function renderArchivo() {
  await cargarArbol();
  // Días con datos: salen de la lista de archivos del repositorio
  const fechas = fechasConDatos().sort().reverse();
  if (!fechas.length) { $("lista-archivo").innerHTML = vacioHTML("🗄️", "No hay días guardados."); return; }
  $("lista-archivo").innerHTML = fechas.map((f) =>
    '<button class="dia-archivo" data-fecha="' + f + '">' + f + "</button>").join(" ");
  document.querySelectorAll(".dia-archivo").forEach((b) => {
    b.addEventListener("click", async () => {
      fechaSel = b.dataset.fecha;
      $("fecha").value = fechaSel;
      await cargarTodo();
      mostrarVista("resumen-dia");
    });
  });
}

function datosSospechosos() {
  const avisos = [];
  // Agrupar por estación, ordenado por hora
  const porEst = {};
  datosDia.forEach((o) => { (porEst[o.estacion] = porEst[o.estacion] || []).push(o); });
  Object.keys(porEst).forEach((cod) => {
    const lista = porEst[cod].sort((a, b) => a.hora_utc - b.hora_utc);
    const nom = NOMBRE_EST[cod] || cod;
    lista.forEach((o, i) => {
      const d = o.dec, s1 = d.sec1 || {};
      const hora = String(o.hora_utc).padStart(2, "0") + ":00 UTC";
      if (s1.temp != null && s1.rocio != null && s1.rocio > s1.temp)
        avisos.push(nom + " " + hora + ": el punto de rocío (" + s1.rocio + " °C) es mayor que la temperatura (" + s1.temp + " °C).");
      if (d.tMax != null && s1.temp != null && d.tMax < s1.temp)
        avisos.push(nom + " " + hora + ": la máxima del día (" + d.tMax + " °C) es menor que la temperatura de ahora (" + s1.temp + " °C).");
      if (d.tMin != null && s1.temp != null && d.tMin > s1.temp)
        avisos.push(nom + " " + hora + ": la mínima del día (" + d.tMin + " °C) es mayor que la temperatura de ahora (" + s1.temp + " °C).");
      if (!d.vientoCalma && d.vientoVel > 30)
        avisos.push(nom + " " + hora + ": viento de " + d.vientoVel + " m/s, muy alto para Pinar del Río. Revisar si se coló un cero.");
      if (i > 0) {
        const ant = lista[i - 1], sA = ant.dec.sec1 || {};
        const dh = o.hora_utc - ant.hora_utc;
        if (s1.temp != null && sA.temp != null && Math.abs(s1.temp - sA.temp) > 8 && dh <= 3)
          avisos.push(nom + " " + hora + ": la temperatura cambió " + (s1.temp - sA.temp).toFixed(1) + " °C en " + dh + " horas (más de 8 °C).");
        if (s1.pMar != null && sA.pMar != null && Math.abs(s1.pMar - sA.pMar) > 5 && dh <= 3)
          avisos.push(nom + " " + hora + ": la presión cambió " + (s1.pMar - sA.pMar).toFixed(1) + " hPa en " + dh + " horas (más de 5 hPa).");
      }
      // Lluvia 24 h contra la suma de las de 6 h
      if (d.lluvia24h != null) {
        const suma6 = lista.reduce((s, x) => s + ((x.dec.sec1.lluvia || 0)), 0);
        if (suma6 > 0 && d.lluvia24h + 0.5 < suma6)
          avisos.push(nom + ": la lluvia de 24 h (" + d.lluvia24h + " mm) es menor que la suma de las de 6 h (" + suma6.toFixed(1) + " mm).");
      }
    });
    // Presión muy distinta de las vecinas a la misma hora
    lista.forEach((o) => {
      const s1 = o.dec.sec1 || {};
      if (s1.pMar == null) return;
      const vecinas = datosDia.filter((x) => x.hora_utc === o.hora_utc && x.estacion !== cod && x.dec.sec1.pMar != null);
      if (!vecinas.length) return;
      const media = vecinas.reduce((s, x) => s + x.dec.sec1.pMar, 0) / vecinas.length;
      if (Math.abs(s1.pMar - media) > 4)
        avisos.push(nom + " " + String(o.hora_utc).padStart(2, "0") + ":00 UTC: presión al nivel del mar " + s1.pMar.toFixed(1) + " hPa, muy distinta de las vecinas (" + media.toFixed(1) + " hPa de media).");
    });
  });
  return avisos;
}
function renderSospechosos() {
  const avisos = datosSospechosos();
  // Marcas puestas a mano por el administrador (solo en este navegador).
  const m = marcas();
  const manuales = Object.keys(m).map((id) => {
    const o = datosDia.find((x) => x.id === id);
    const nom = o ? (NOMBRE_EST[o.estacion] || o.estacion) + " " + String(o.hora_utc).padStart(2, "0") + ":00 UTC" : id;
    return "⚑ " + nom + ": " + m[id].motivo;
  });
  const todos = manuales.concat(avisos);
  if (!todos.length) { $("lista-sospechosos").innerHTML = vacioHTML("🔎", "No hay datos sospechosos en este día. Todo cuadra."); return; }
  $("lista-sospechosos").innerHTML = "<p><strong>" + todos.length + " aviso(s):</strong></p>" +
    todos.map((a) => '<div class="alerta sospechoso">⚠ ' + esc(a) + "</div>").join("");
}

/* ---------------- Mapas (imágenes ya generadas) ----------------
   En GitHub Pages no hay servidor que genere mapas con matplotlib.
   Los mapas del día 01 se quitaron porque esas observaciones eran
   de 2024, no de 2026. Por ahora no hay ningún mapa generado:
   cuando lleguen observaciones reales se generarán los mapas.
   generarMapa() es el hueco para un generador en el navegador,
   cuando lo haya. */
function generarMapa(tipo) {
  // PENDIENTE: generar mapas en el navegador (sin servidor).
  const msg = "Los mapas todavía no se pueden generar en esta página: hace falta el generador en el navegador (pendiente).";
  if (tipo === "lluvia") $("msg-mapa-lluvia").textContent = msg;
  else if (tipo === "temperatura") $("msg-mapa-temp").textContent = msg;
  else $("msg-mapas").textContent = msg;
}
function renderMapaLluvia() {
  $("img-mapa-lluvia").removeAttribute("src");
  $("msg-mapa-lluvia").textContent = "No hay mapa de lluvia para el " + fechaSel + " todavía. Los mapas se generan con las observaciones del día.";
}
function renderMapaTemp() {
  const h = Number($("mt-hora").value);
  $("img-mapa-temp").removeAttribute("src");
  $("msg-mapa-temp").textContent = "No hay mapa de temperatura para el " + fechaSel + " a las " + String(h).padStart(2, "0") + ":00 UTC todavía. Los mapas se generan con las observaciones del día.";
}
function renderViento(contSvg, horaParam) {
  const h = horaParam != null ? horaParam : Number($("v-hora").value);
  const svgEl = contSvg || $("svg-viento");
  if (!svgEl) return;
  let s = svgBase();
  ESTACIONES_REAL.forEach((e) => {
    const o = datosDia.find((x) => x.estacion === e.codigo && x.hora_utc === h);
    let extra = null;
    if (o && !o.dec.vientoCalma) {
      const dir = o.dec.vientoDir; // de donde viene
      const hacia = (dir + 180) % 360;
      const rad = hacia * Math.PI / 180;
      const len = 18 + Math.min(50, o.dec.vientoVel * 4);
      extra = (x, y) => {
        const x2 = x + Math.sin(rad) * len, y2 = y - Math.cos(rad) * len;
        const px = -Math.cos(rad), py = Math.sin(rad);
        return '<line x1="' + x.toFixed(1) + '" y1="' + y.toFixed(1) + '" x2="' + x2.toFixed(1) + '" y2="' + y2.toFixed(1) +
          '" stroke="#c0392b" stroke-width="4"/>' +
          '<polygon points="' + x2.toFixed(1) + "," + y2.toFixed(1) + " " +
          (x2 + px * 10 - Math.sin(rad) * 12).toFixed(1) + "," + (y2 + py * 10 + Math.cos(rad) * 12).toFixed(1) + " " +
          (x2 - px * 10 - Math.sin(rad) * 12).toFixed(1) + "," + (y2 - py * 10 + Math.cos(rad) * 12).toFixed(1) +
          '" fill="#c0392b"/>' +
          '<text x="' + (x2 + 8).toFixed(1) + '" y="' + (y2 - 8).toFixed(1) + '" class="etiqueta-dato">' + o.dec.vientoVel + " m/s</text>";
      };
    } else if (o && o.dec.vientoCalma) {
      extra = (x, y) => '<text x="' + (x + 16).toFixed(1) + '" y="' + (y + 24).toFixed(1) + '" class="etiqueta-dato">calma</text>';
    }
    s += puntoEstacion(e.codigo, extra);
  });
  svgEl.innerHTML = s + "</svg>";
}
function renderTimeline() {
  const lista = datosDia.slice().sort((a, b) => (a.hora_utc - b.hora_utc) || (a.estacion < b.estacion ? -1 : 1));
  const cont = $("lista-timeline");
  const det = $("detalle-timeline");
  if (!lista.length) { cont.innerHTML = vacioHTML("⏱️", "Sin observaciones este día."); if (det) det.innerHTML = ""; return; }
  const horas = HORAS.map((h) => "<span>" + String(h).padStart(2, "0") + "</span>").join("");
  const porHora = {};
  const puntos = lista.map((o, i) => {
    const idxEst = ESTACIONES_REAL.findIndex((e) => e.codigo === o.estacion);
    const color = COLORES_SERIES[(idxEst < 0 ? 0 : idxEst) % COLORES_SERIES.length];
    const j = (porHora[o.hora_utc] = (porHora[o.hora_utc] || 0) + 1) - 1;
    const n = lista.filter((x) => x.hora_utc === o.hora_utc).length;
    const left = (o.hora_utc / 21 * 100 + (j - (n - 1) / 2) * 1.6).toFixed(1);
    const top = (j % 2 === 0) ? "32%" : "68%";
    return '<button type="button" class="tl-punto" data-i="' + i + '" style="left:' + left + "%;top:" + top + ";background:" + color + '" title="' +
      esc(NOMBRE_EST[o.estacion] || o.estacion) + " " + String(o.hora_utc).padStart(2, "0") + ':00 UTC"></button>';
  }).join("");
  cont.innerHTML = '<div class="tl-horas">' + horas + '</div><div class="tl-puntos"><div class="tl-eje"></div>' + puntos + "</div>";
  const mostrar = (i) => {
    const o = lista[i];
    if (!o) return;
    const d = o.dec, s1 = d.sec1 || {};
    det.innerHTML = "<h3>" + esc(NOMBRE_EST[o.estacion] || o.estacion) + " — " + String(o.hora_utc).padStart(2, "0") + ":00 UTC (" + HORA_CUBA(o.hora_utc) + " Cuba)</h3>" +
      "<p>" + tempColoreada(s1.temp) + (s1.ww ? " · " + esc(WW[s1.ww] || s1.ww) : "") +
      (s1.lluvia != null && s1.lluvia > 0 ? " · lluvia " + s1.lluvia + " mm" : "") +
      (o.nota ? ' · <em>"' + esc(o.nota) + '"</em>' : "") + "</p>" +
      "<ul>" + resumenDecodificado(d).map((l) => "<li>" + l + "</li>").join("") + "</ul>" +
      '<pre class="codigo">' + esc(o.synop) + "</pre>";
    cont.querySelectorAll(".tl-punto").forEach((p) => p.classList.toggle("activo", Number(p.dataset.i) === i));
  };
  cont.querySelectorAll(".tl-punto").forEach((p) => p.addEventListener("click", () => mostrar(Number(p.dataset.i))));
  mostrar(0);
}
function renderNotas() {
  const conNota = datosDia.filter((o) => o.nota && o.nota.trim());
  if (!conNota.length) { $("lista-notas").innerHTML = vacioHTML("🗒️", "Ningún observador dejó notas este día."); return; }
  $("lista-notas").innerHTML = conNota.map((o) =>
    '<div class="nota cita-nota">“' + esc(o.nota) + '”<span class="nota-meta">' + esc(NOMBRE_EST[o.estacion] || o.estacion) + " — " +
    String(o.hora_utc).padStart(2, "0") + ":00 UTC (" + HORA_CUBA(o.hora_utc) + " Cuba) · " + o.fecha + "</span></div>").join("");
}

/* ---------------- Descargas (se hacen en este navegador) ---------------- */
function cambioConSignoJS(s1) {
  // El grupo 5appp guarda la magnitud; el signo lo da 'a':
  // a=0-3 subida (+), a=4 estable (0), a=5-8 bajada (-).
  const a = s1.tendA, c = s1.tendCambio;
  if (a == null || c == null) return "";
  if (a === "4") return 0;
  return "0123".includes(a) ? c : -c;
}
function filaCSV(o) {
  const d = o.dec, s1 = d.sec1 || {};
  const esc = (v) => {
    if (v == null || v === "") return "";
    const s = String(v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return [o.id, o.estacion, NOMBRE_EST[o.estacion] || "", o.fecha, o.hora_utc,
    (o.hora_utc - 4 + 24) % 24, s1.temp, s1.rocio, s1.pEst, s1.pMar,
    s1.tendA, cambioConSignoJS(s1), d.vientoDir, d.vientoVel, d.visKm,
    d.nubTotal, s1.ww, s1.w1, s1.w2, s1.lluvia, d.lluvia24h, d.tMax, d.tMin,
    d.cambio24h, d.evap, o.nota || "", o.synop.replace(/\n/g, " ")].map(esc).join(",");
}
function aCSV(filas) {
  const cab = ["id", "estacion", "nombre_estacion", "fecha", "hora_utc",
    "hora_cuba", "temp_c", "rocio_c", "p_est_hpa", "p_mar_hpa",
    "tendencia_a", "cambio_3h_hpa", "viento_dir_grados",
    "viento_vel_ms", "vis_km", "nub_total_octas", "ww",
    "w1", "w2", "lluvia_6h_mm", "lluvia_24h_mm",
    "t_max_c", "t_min_c", "cambio_24h_hpa", "evap_24h_mm",
    "nota", "synop"];
  return cab.join(",") + "\n" + filas.map(filaCSV).join("\n") + "\n";
}
function descargarArchivo(nombre, contenido, tipo) {
  const blob = contenido instanceof Blob ? contenido : new Blob([contenido], { type: tipo });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
function cargarSheetJS() {
  // Carga la librería de Excel (SheetJS) desde internet, solo si hace falta.
  return new Promise((resolve) => {
    if (window.XLSX) return resolve(true);
    const s = document.createElement("script");
    s.src = "https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js";
    s.onload = () => resolve(true);
    s.onerror = () => resolve(false);
    document.head.appendChild(s);
  });
}
function fechasEntre(desde, hasta) {
  const out = [];
  const d0 = new Date(desde + "T00:00:00Z"), d1 = new Date(hasta + "T00:00:00Z");
  for (let d = d0; d <= d1; d = new Date(d.getTime() + 86400000)) out.push(d.toISOString().slice(0, 10));
  return out;
}
async function cargarRango(desde, hasta, estacion) {
  const lista = [];
  for (const f of fechasEntre(desde, hasta)) {
    const dia = await cargarDia(f);
    dia.forEach((o) => { if (!estacion || o.estacion === estacion) lista.push(o); });
  }
  lista.sort((a, b) => (a.fecha + String(a.hora_utc).padStart(2, "0")) < (b.fecha + String(b.hora_utc).padStart(2, "0")) ? -1 : 1);
  return lista;
}
async function descargar(formato, desdeParam, hastaParam) {
  const est = $("dl-estacion").value;
  const desde = desdeParam || $("dl-desde").value || (fechasConDatos()[0] || fechaSel);
  const hasta = hastaParam || $("dl-hasta").value || desde;
  $("msg-mapas").textContent = "Preparando la descarga…";
  const filas = await cargarRango(desde, hasta, est);
  if (!filas.length) {
    $("msg-mapas").textContent = "No hay observaciones en ese rango.";
    return;
  }
  const base = "observaciones_pinar_" + desde;
  const hoyTxt = new Date().toISOString().slice(0, 10);
  const tamano = (s) => formatearTamano(new TextEncoder().encode(s).length);
  if (formato === "synop") {
    const contenido = filas.map((o) => o.synop + "\nNNNN\n").join("");
    descargarArchivo(base + ".txt", contenido, "text/plain;charset=utf-8");
    $("msg-mapas").textContent = "✓ Descargado el texto SYNOP (" + filas.length + " observación(es)) · " + tamano(contenido) + " · " + hoyTxt + ".";
  } else if (formato === "xlsx") {
    const ok = await cargarSheetJS();
    if (!ok || !window.XLSX) {
      const csv = aCSV(filas);
      descargarArchivo(base + ".csv", csv, "text/csv;charset=utf-8");
      $("msg-mapas").textContent = "No se pudo cargar la librería de Excel (hace falta conexión). Se descargó el CSV, que Excel abre igual · " + tamano(csv) + " · " + hoyTxt + ".";
      return;
    }
    const cab = ["id", "estación", "nombre", "fecha", "hora UTC", "hora Cuba",
      "temp °C", "rocío °C", "p. estación hPa", "p. mar hPa",
      "tendencia", "cambio 3 h hPa", "viento dir°", "viento m/s",
      "vis km", "nubosidad /8", "ww", "W1", "W2", "lluvia 6 h mm",
      "lluvia 24 h mm", "t. máx °C", "t. mín °C",
      "cambio 24 h hPa", "evap. 24 h mm", "nota", "SYNOP"];
    const datos = filas.map((o) => {
      const d = o.dec, s1 = d.sec1 || {};
      return [o.id, o.estacion, NOMBRE_EST[o.estacion] || "", o.fecha, o.hora_utc,
        (o.hora_utc - 4 + 24) % 24, s1.temp, s1.rocio, s1.pEst, s1.pMar,
        s1.tendA, cambioConSignoJS(s1), d.vientoDir, d.vientoVel, d.visKm,
        d.nubTotal, s1.ww, s1.w1, s1.w2, s1.lluvia, d.lluvia24h, d.tMax, d.tMin,
        d.cambio24h, d.evap, o.nota || "", o.synop.replace(/\n/g, " ")];
    });
    const ws = XLSX.utils.aoa_to_sheet([cab].concat(datos));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Observaciones");
    XLSX.writeFile(wb, base + ".xlsx");
    $("msg-mapas").textContent = "✓ Descargado el Excel (" + filas.length + " observación(es)) · " + hoyTxt + ".";
  } else {
    const csv = aCSV(filas);
    descargarArchivo(base + ".csv", csv, "text/csv;charset=utf-8");
    $("msg-mapas").textContent = "✓ Descargado el CSV (" + filas.length + " observación(es)) · " + tamano(csv) + " · " + hoyTxt + ".";
  }
}
// Descarga del mes completo en un solo Excel (función 22).
async function descargarMes() {
  const [anio, mes] = calMes.split("-").map(Number);
  const desde = calMes + "-01";
  const hasta = calMes + "-" + String(diasDelMes(anio, mes)).padStart(2, "0");
  await descargar("xlsx", desde, hasta);
  mostrarVista("descargas");
}

/* ---------------- Cambio de vista ---------------- */
const RENDER = {
  "ultimas": renderUltimas, "atrasadas": renderAtrasadas,
  "mapa-estaciones": renderMapaEstaciones, "resumen-dia": renderResumen,
  "buscar": renderBuscar, "ver-codigo": renderVerCodigo,
  "lluvia24": renderLluvia24, "graficas": renderGraficas,
  "sin-conexion": renderCache, "comparar": renderComparar,
  "alertas": renderAlertas, "pronostico": renderPronostico,
  "archivo": renderArchivo, "sospechosos": renderSospechosos,
  "mapa-lluvia": renderMapaLluvia, "mapa-temp": renderMapaTemp,
  "viento": renderViento, "linea-tiempo": renderTimeline, "notas": renderNotas,
  "descargas": () => {},
  "mapas": renderMapas, "calendario": renderCalendario, "estadistica-mes": renderEstadisticaMes,
  "comparar-pronostico": renderCompararPronostico, "grafica-conjunta": renderGraficaConjunta,
  "turno": renderTurno,
};
const VISTAS_NOMBRES = {
  "ultimas": "Último dato por estación", "atrasadas": "Estaciones atrasadas",
  "mapa-estaciones": "Mapa de estaciones", "resumen-dia": "Resumen del día",
  "buscar": "Buscar observaciones", "ver-codigo": "Código y decodificado",
  "lluvia24": "Lluvia 24 h", "graficas": "Gráficas del día",
  "sin-conexion": "Sin conexión", "comparar": "Comparar estaciones",
  "alertas": "Alertas", "pronostico": "Pronóstico del día",
  "archivo": "Días y archivos", "sospechosos": "Datos sospechosos",
  "mapa-lluvia": "Mapa de lluvia", "mapa-temp": "Mapa de temperatura",
  "viento": "Mapa de viento", "linea-tiempo": "Línea de tiempo", "notas": "Notas",
  "descargas": "Descargas",
  "mapas": "Todos los mapas", "calendario": "Calendario del mes",
  "estadistica-mes": "Estadística del mes", "comparar-pronostico": "Observado vs pronóstico",
  "grafica-conjunta": "Temperatura conjunta", "turno": "Modo turno",
};
function mostrarVista(id) {
  document.querySelectorAll(".vista").forEach((v) => { v.hidden = true; });
  document.querySelectorAll("#panel button").forEach((b) => {
    b.classList.toggle("activo", b.dataset.vista === id);
  });
  const sec = $("vista-" + id);
  if (sec) sec.hidden = false;
  const chip = $("vistaActual");
  if (chip) chip.textContent = VISTAS_NOMBRES[id] || id;
  const bU = $("insignia-ultimas");
  if (bU && id === "ultimas") bU.hidden = true;
  if (RENDER[id]) {
    try {
      const r = RENDER[id]();
      if (r && typeof r.then === "function") r.catch((e) => { console.error(e); });
    } catch (e) { console.error(e); }
  }
  window.scrollTo({ top: 0 });
}

/* ---------------- Arranque ---------------- */
function llenarSelectsFijos() {
  const optsEst = '<option value="">Todas</option>' +
    ESTACIONES_REAL.map((e) => '<option value="' + e.codigo + '">' + e.nombre + "</option>").join("");
  ["dl-estacion", "f-estacion", "g-estacion"].forEach((id) => { $(id).innerHTML = optsEst; });
  const optsHora = HORAS.map((h) => '<option value="' + h + '">' + String(h).padStart(2, "0") + ":00 UTC (" + HORA_CUBA(h) + " Cuba)</option>").join("");
  ["c-hora", "mt-hora", "v-hora", "mapas-hora"].forEach((id) => { $(id).innerHTML = optsHora; });
  const optsWw = '<option value="">Cualquiera</option>' +
    Object.keys(WW).map((k) => '<option value="' + k + '">' + k + " – " + WW[k] + "</option>").join("");
  $("f-ww").innerHTML = optsWw;
  const ultHora = Math.max.apply(null, HORAS.filter((h) => {
    const hoy = new Date().getUTCHours();
    return h <= hoy;
  }).concat([12]));
  $("c-hora").value = String(ultHora);
  $("mt-hora").value = String(ultHora);
  $("v-hora").value = String(ultHora);
  $("mapas-hora").value = String(ultHora);
}

document.addEventListener("DOMContentLoaded", async () => {
  // Contorno de la provincia
  try {
    const r = await fetch("provincia.json");
    provincia = await r.json();
  } catch (e) { provincia = null; }
  llenarSelectsFijos();
  // Fecha: la última con datos (o hoy)
  await cargarArbol();
  const fechas = fechasConDatos();
  const hoy = new Date().toISOString().slice(0, 10);
  fechaSel = fechas.length ? fechas[fechas.length - 1] : hoy;
  $("fecha").value = fechaSel;
  $("dl-desde").value = fechaSel; $("dl-hasta").value = fechaSel;
  $("f-desde").value = fechaSel; $("f-hasta").value = fechaSel;

  $("fecha").addEventListener("change", async () => {
    fechaSel = $("fecha").value;
    await cargarTodo();
    mostrarVista(document.querySelector("#panel button.activo").dataset.vista);
  });
  document.querySelectorAll("#panel button").forEach((b) => {
    b.addEventListener("click", () => mostrarVista(b.dataset.vista));
  });
  $("sel-obs").addEventListener("change", renderVerCodigo);
  $("g-estacion").addEventListener("change", renderGraficas);
  $("c-hora").addEventListener("change", renderComparar);
  $("mt-hora").addEventListener("change", renderMapaTemp);
  $("v-hora").addEventListener("change", renderViento);
  $("btn-buscar").addEventListener("click", renderBuscar);
  $("btn-copiar-pronostico").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(textoPronostico()); $("btn-copiar-pronostico").textContent = "Copiado ✓"; }
    catch (e) { $("btn-copiar-pronostico").textContent = "No se pudo copiar"; }
    setTimeout(() => { $("btn-copiar-pronostico").textContent = "Copiar la tabla"; }, 2000);
  });
  $("btn-csv").addEventListener("click", () => descargar("csv"));
  $("btn-xlsx").addEventListener("click", () => descargar("xlsx"));
  $("btn-synop").addEventListener("click", () => descargar("synop"));
  $("btn-actualizar-mapas").addEventListener("click", () => generarMapa("todos"));
  $("btn-regen-lluvia").addEventListener("click", () => generarMapa("lluvia"));
  $("btn-regen-temp").addEventListener("click", () => generarMapa("temperatura"));
  $("btn-limpiar-cache").addEventListener("click", () => {
    if (!confirm("¿Borrar los datos guardados en este navegador? Después habrá que volver a cargarlos de GitHub.")) return;
    Object.keys(localStorage).filter((k) => k.indexOf("gh_") === 0).forEach((k) => localStorage.removeItem(k));
    renderCache();
  });
  // Clave de GitHub: se escribe una vez y queda SOLO en este navegador.
  // Si ya hay clave guardada, la sección se esconde y solo se ve un aviso
  // con "Cambiar clave" (la sección no debe estorbar siempre).
  // OJO: se usa style.display y NO hidden, porque .panel { display:flex }
  // en el CSS anula el atributo hidden y la sección seguiría visible.
  function actualizarSeccionClave() {
    const hay = !!obtenerToken();
    const sec = $("sec-clave"), aviso = $("claveGuardada");
    if (sec) sec.style.display = hay ? "none" : "";
    if (aviso) aviso.style.display = hay ? "" : "none";
  }
  const campoClave = $("claveGithub");
  if (campoClave) campoClave.addEventListener("focus", () => { campoClave.value = ""; });
  $("btnGuardarClave").addEventListener("click", async () => {
    const v = ($("claveGithub").value || "").trim();
    if (!v) { $("mensajeClave").textContent = "Escribe la clave completa (empieza por github_pat_)."; return; }
    if (v.indexOf("github_pat_") !== 0) { $("mensajeClave").textContent = "Esa clave no parece válida: debe empezar por github_pat_."; return; }
    guardarToken(v);
    $("mensajeClave").textContent = "";
    actualizarSeccionClave();
    await cargarTodo();
  });
  $("btnCambiarClave").addEventListener("click", () => {
    const sec = $("sec-clave"), aviso = $("claveGuardada");
    if (sec) sec.style.display = "";
    if (aviso) aviso.style.display = "none";
    if (campoClave) { campoClave.value = ""; campoClave.focus(); }
  });
  actualizarSeccionClave();
  // ---- Rediseño 28 nov 2026: tema, botones, chips, búsqueda, compartir ----
  // Tema oscuro/claro (diseño 20): se recuerda en este navegador.
  function aplicarTema(tema) {
    document.documentElement.setAttribute("data-tema", tema);
    try { localStorage.setItem("admin_tema", tema); } catch (e) {}
    const b = $("btnTema");
    if (b) b.textContent = tema === "oscuro" ? "☀️" : "🌙";
  }
  let temaGuardado = "claro";
  try { temaGuardado = localStorage.getItem("admin_tema") || "claro"; } catch (e) {}
  aplicarTema(temaGuardado);
  $("btnTema").addEventListener("click", () => {
    aplicarTema(document.documentElement.getAttribute("data-tema") === "oscuro" ? "claro" : "oscuro");
  });
  // Engranaje de la clave (diseño 16): muestra la sección de la clave.
  $("btnClaveEngranaje").addEventListener("click", () => {
    const sec = $("sec-clave");
    if (sec) { sec.style.display = ""; sec.scrollIntoView({ behavior: "smooth" }); }
    const campo = $("claveGithub");
    if (campo) campo.focus();
  });
  // Botones Hoy / Ayer (diseño 7).
  $("btnHoy").addEventListener("click", async () => {
    fechaSel = new Date().toISOString().slice(0, 10);
    $("fecha").value = fechaSel;
    await cargarTodo();
    mostrarVista("ultimas");
  });
  $("btnAyer").addEventListener("click", async () => {
    const d = new Date(Date.now() - 86400000);
    fechaSel = d.toISOString().slice(0, 10);
    $("fecha").value = fechaSel;
    await cargarTodo();
    mostrarVista("ultimas");
  });
  // Barra inferior fija (diseño 23) y botón Actualizar grande (diseño 19).
  $("bi-actualizar").addEventListener("click", async () => {
    $("bi-actualizar").textContent = "Actualizando…";
    await cargarTodo();
    mostrarVista(document.querySelector("#panel button.activo").dataset.vista);
    $("bi-actualizar").textContent = "↻ Actualizar";
    showToast("✓ Actualizado");
  });
  $("bi-csv").addEventListener("click", () => descargar("csv"));
  $("bi-ultimas").addEventListener("click", () => mostrarVista("ultimas"));
  $("bi-buscar").addEventListener("click", () => mostrarVista("buscar"));
  // Orden de las tarjetas de último dato (diseño 25).
  $("orden-ultimas").addEventListener("change", renderUltimas);
  // Copiar código (diseño 27): un solo controlador para todos los botones.
  document.addEventListener("click", async (ev) => {
    const b = ev.target.closest("[data-copiar-id]");
    if (!b) return;
    const o = datosDia.find((x) => x.id === b.dataset.copiarId);
    if (!o) return;
    try { await navigator.clipboard.writeText(o.synop); showToast("✓ Código copiado"); }
    catch (e) { showToast("No se pudo copiar"); }
  });
  $("btn-copiar-codigo").addEventListener("click", async () => {
    const o = obsSeleccionada();
    if (!o) return;
    try { await navigator.clipboard.writeText(o.synop); showToast("✓ Código copiado"); }
    catch (e) { showToast("No se pudo copiar"); }
  });
  // Mapas unificados (diseño 36).
  $("sel-mapa").addEventListener("change", renderMapas);
  $("mapas-hora").addEventListener("change", renderMapas);
  // Calendario del mes (función 21) y estadística del mes (función 28).
  calMes = fechaSel.slice(0, 7);
  $("est-mes").value = calMes;
  function moverMes(d) {
    const [a, m] = calMes.split("-").map(Number);
    const f = new Date(Date.UTC(a, m - 1 + d, 1));
    calMes = f.getUTCFullYear() + "-" + String(f.getUTCMonth() + 1).padStart(2, "0");
    $("est-mes").value = calMes;
    renderCalendario();
    renderEstadisticaMes();
  }
  $("btn-cal-ant").addEventListener("click", () => moverMes(-1));
  $("btn-cal-sig").addEventListener("click", () => moverMes(1));
  $("btn-cal-hoy").addEventListener("click", () => {
    calMes = new Date().toISOString().slice(0, 7);
    $("est-mes").value = calMes;
    renderCalendario();
    renderEstadisticaMes();
  });
  $("est-mes").addEventListener("change", () => {
    if ($("est-mes").value) { calMes = $("est-mes").value; renderEstadisticaMes(); }
  });
  // Pronóstico del día: guardar, borrar y compartir (función 25).
  $("btn-guardar-pronostico").addEventListener("click", guardarPronosticoDia);
  $("btn-borrar-pronostico").addEventListener("click", borrarPronosticoDia);
  function compartir(texto, asunto) {
    const t = encodeURIComponent(texto);
    return { wa: "https://wa.me/?text=" + t, mail: "mailto:?subject=" + encodeURIComponent(asunto) + "&body=" + t };
  }
  $("btn-wa-pronostico").addEventListener("click", () => { window.open(compartir(textoCompararPronostico(), "Observado vs pronóstico " + fechaSel).wa, "_blank"); });
  $("btn-mail-pronostico").addEventListener("click", () => { window.location.href = compartir(textoCompararPronostico(), "Observado vs pronóstico " + fechaSel).mail; });
  // Mes completo en un Excel (función 22).
  $("btn-mes-xlsx").addEventListener("click", descargarMes);
  // Resumen del día: imprimir (función 23) y compartir (función 24).
  $("btn-imprimir-resumen").addEventListener("click", () => window.print());
  $("btn-wa-resumen").addEventListener("click", () => { window.open(compartir(textoPronostico(), "Resumen del día " + fechaSel).wa, "_blank"); });
  $("btn-mail-resumen").addEventListener("click", () => { window.location.href = compartir(textoPronostico(), "Resumen del día " + fechaSel).mail; });
  // Decodificar un código pegado a mano (función 20).
  $("btn-decodificar-pegado").addEventListener("click", () => {
    const txt = ($("txt-pegar-synop").value || "").trim();
    if (!txt) { $("decodificado-pegado").innerHTML = vacioHTML("🔢", "Pega un código AAXX arriba."); return; }
    const d = decodificar(txt);
    if (!d) { $("decodificado-pegado").innerHTML = vacioHTML("❓", "No se pudo decodificar: revisa que el código empiece por AAXX y tenga la estación y la hora."); return; }
    $("decodificado-pegado").innerHTML = '<pre class="codigo">' + colorearSynop(txt) + "</pre>" +
      "<ul>" + resumenDecodificado(d).map((l) => "<li>" + l + "</li>").join("") + "</ul>";
  });
  // Corregir una observación (función 18) y marcarla como sospechosa (función 19).
  $("btn-editar-obs").addEventListener("click", abrirEdicion);
  $("btn-guardar-edicion").addEventListener("click", guardarEdicion);
  $("btn-cancelar-edicion").addEventListener("click", () => { $("form-editar").hidden = true; });
  $("form-editar").querySelectorAll("input, select").forEach((inp) => {
  inp.addEventListener("input", actualizarVistaPreviaEdicion);
  inp.addEventListener("change", actualizarVistaPreviaEdicion);
});
  $("btn-marcar-sospechosa").addEventListener("click", abrirMarcar);
  $("btn-confirmar-marca").addEventListener("click", confirmarMarca);
  $("btn-quitar-marca").addEventListener("click", quitarMarca);
  $("btn-cancelar-marca").addEventListener("click", () => { $("form-marcar").hidden = true; });
  // Modo turno (función 30).
  $("sel-turno").addEventListener("change", renderTurno);
  construirChipsTurno();
  // Estaciones como chips en fila (diseño 39): sincronizan el select oculto.
  function construirChips(selectId, chipsId, alCambiar) {
    const cont = $(chipsId), sel = $(selectId);
    if (!cont || !sel) return;
    const pintar = () => {
      cont.innerHTML = '<button type="button" class="chip' + (!sel.value ? " activo" : "") + '" data-v="">Todas</button>' +
        ESTACIONES_REAL.map((e) => '<button type="button" class="chip' + (sel.value === e.codigo ? " activo" : "") +
          '" data-v="' + e.codigo + '">' + e.nombre + "</button>").join("");
      cont.querySelectorAll(".chip").forEach((b) => {
        b.addEventListener("click", () => {
          sel.value = b.dataset.v;
          pintar();
          if (alCambiar) alCambiar();
        });
      });
    };
    pintar();
  }
  construirChips("dl-estacion", "chips-dl-estacion");
  construirChips("f-estacion", "chips-f-estacion", renderBuscar);
  construirChips("g-estacion", "chips-g-estacion", renderGraficas);
  // Buscadores sobre cada tabla (diseño 24).
  conectarBuscador("buscador-ultimas", "tarjetas-ultimas");
  conectarBuscador("buscador-atrasadas", "tabla-atrasadas");
  conectarBuscador("buscador-resumen", "tabla-resumen");
  conectarBuscador("buscador-comparar", "tabla-comparar");
  conectarBuscador("buscador-lluvia24", "tabla-lluvia24");
  conectarBuscador("buscador-sospechosos", "lista-sospechosos");
  conectarBuscador("buscador-notas", "lista-notas");
  conectarBuscador("buscador-alertas", "lista-alertas");
  conectarBuscador("buscador-archivo", "lista-archivo");
  // Tirar para actualizar (diseño 34): solo en el móvil, solo desde arriba.
  let toqueY = null;
  document.addEventListener("touchstart", (ev) => { if (window.scrollY <= 0) toqueY = ev.touches[0].clientY; else toqueY = null; }, { passive: true });
  document.addEventListener("touchmove", (ev) => {
    if (toqueY == null) return;
    const d = ev.touches[0].clientY - toqueY;
    const ind = $("ptr-indicador");
    if (d > 40) { ind.hidden = false; ind.textContent = d > 90 ? "↑ Suelta para actualizar" : "↓ Sigue tirando…"; }
    else ind.hidden = true;
  }, { passive: true });
  document.addEventListener("touchend", async (ev) => {
    const ind = $("ptr-indicador");
    if (toqueY != null && ind && !ind.hidden && ind.textContent.indexOf("Suelta") !== -1) {
      ind.hidden = true; toqueY = null;
      await cargarTodo();
      mostrarVista(document.querySelector("#panel button.activo").dataset.vista);
      showToast("✓ Actualizado");
    } else if (ind) ind.hidden = true;
    toqueY = null;
  });

  // Botón Actualizar: vuelve a cargar los datos de GitHub ahora mismo.
  const btnAct = $("btnActualizar");
  if (btnAct) btnAct.addEventListener("click", async () => {
    btnAct.textContent = "Actualizando…";
    await cargarTodo();
    mostrarVista(document.querySelector("#panel button.activo").dataset.vista);
    btnAct.textContent = "↻ Actualizar";
  });
  window.addEventListener("online", () => { cargarTodo().then(() => mostrarVista(document.querySelector("#panel button.activo").dataset.vista)); });
  window.addEventListener("offline", () => mostrarAvisoCache(true));

  await cargarTodo();
  mostrarVista("ultimas");
});
