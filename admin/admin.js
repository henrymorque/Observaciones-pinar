/* =====================================================================
   admin.js — Página del administrador (Henry)
   Panel con botones; cada botón abre su vista (sin scroll largo).
   Los datos vienen del repositorio de GitHub (API de GitHub): cada
   observación es un archivo JSON en datos/<fecha>/. Si no hay
   conexión, se muestran los últimos datos guardados en este navegador
   (localStorage) y se avisa con el letrero amarillo.
   Los mapas de lluvia y temperatura usan los DATOS OBSERVADOS de las
   estaciones (no de modelos). En GitHub Pages no hay servidor que los
   genere: se muestran los mapas del día 01, ya generados, hasta que
   haya un generador en el navegador (función generarMapa, pendiente).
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
    return arbolCache;
  } catch (e) {
    enLinea = false;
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

function mostrarAvisoCache(deCache, ts) {
  const a = $("avisoCache");
  if (deCache) {
    a.hidden = false;
    a.textContent = "Sin conexión: estás viendo datos guardados" + (ts ? " de " + new Date(ts).toLocaleString("es-ES") : "") + ".";
  } else a.hidden = true;
  const ind = $("indConexion");
  ind.textContent = enLinea ? "● Con conexión" : "● Sin conexión";
  ind.className = "ind " + (enLinea ? "con-conexion" : "sin-conexion");
}

async function cargarTodo() {
  await cargarArbol();
  try {
    ultimas = await cargarUltimas();
    datosDia = await cargarDia(fechaSel);
    resumenDia = calcularResumenDia(fechaSel, datosDia);
    mostrarAvisoCache(false);
  } catch (e) {
    enLinea = false;
    // Sin conexión: se usan los días guardados en este navegador
    const c = leerLocal("gh_dia_" + fechaSel);
    datosDia = c ? c.data.obs : [];
    resumenDia = calcularResumenDia(fechaSel, datosDia);
    mostrarAvisoCache(true, c ? c.ts : null);
  }
  const ahora = new Date();
  $("ultimaSync").textContent = "Última carga: " + String(ahora.getUTCHours()).padStart(2, "0") + ":" + String(ahora.getUTCMinutes()).padStart(2, "0") + " UTC";
}

/* ---------------- Utilidades ---------------- */
function fmtTemp(v) { return v == null ? "—" : v.toFixed(1) + " °C"; }
function fmtMm(v) { return v == null ? "—" : v + " mm"; }
function horaTxt(h) { return String(h).padStart(2, "0") + ":00 UTC (" + HORA_CUBA(h) + " Cuba)"; }
function tablaHTML(cabeceras, filas, claseFila) {
  let h = '<table><thead><tr>' + cabeceras.map((c) => "<th>" + c + "</th>").join("") + "</tr></thead><tbody>";
  filas.forEach((f) => {
    h += '<tr class="' + (claseFila ? claseFila(f) : "") + '">' + f.map((c) => "<td>" + c + "</td>").join("") + "</tr>";
  });
  return h + "</tbody></table>";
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
  const filas = ESTACIONES_REAL.map((e) => {
    const o = ultimas[e.codigo];
    if (!o) return [e.nombre, "—", "Sin datos", "—", "—", "—"];
    const d = decodificar(o.synop) || {};
    const s1 = d.sec1 || {};
    return [
      e.nombre,
      o.fecha + " " + String(o.hora_utc).padStart(2, "0") + ":00 UTC",
      fmtTemp(s1.temp),
      fmtMm(s1.lluvia),
      (d.vientoCalma ? "calma" : d.vientoDir + "° " + d.vientoVel + " m/s"),
      (d.visKm != null ? d.visKm + " km" : "—"),
    ];
  });
  $("tabla-ultimas").innerHTML = tablaHTML(
    ["Estación", "Última observación", "Temperatura", "Lluvia 6 h", "Viento", "Visibilidad"], filas);
}

function renderAtrasadas() {
  const esperadas = horasEsperadas(fechaSel);
  const filas = ESTACIONES_REAL.map((e) => {
    const delDia = datosDia.filter((o) => o.estacion === e.codigo).map((o) => o.hora_utc);
    const faltan = esperadas.filter((h) => !delDia.includes(h));
    const ultima = delDia.length ? Math.max.apply(null, delDia) : null;
    return {
      fila: [e.nombre,
        ultima == null ? "Ninguna" : String(ultima).padStart(2, "0") + ":00 UTC",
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

function renderMapaEstaciones() {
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
  $("svg-estaciones").innerHTML = s + "</svg>";
  document.querySelectorAll("#svg-estaciones .est").forEach((g) => {
    g.addEventListener("click", () => mostrarDetalleEstacion(g.dataset.cod));
  });
  $("detalle-estacion").innerHTML = "<p>Toca una estación para ver su último dato.</p>";
}
function mostrarDetalleEstacion(cod) {
  const o = ultimas[cod];
  const e = ESTACIONES_REAL.find((x) => x.codigo === cod);
  if (!o) { $("detalle-estacion").innerHTML = "<p><strong>" + e.nombre + ":</strong> sin datos.</p>"; return; }
  const d = decodificar(o.synop);
  $("detalle-estacion").innerHTML = "<h3>" + e.nombre + " — " + o.fecha + " " + String(o.hora_utc).padStart(2, "0") + ":00 UTC</h3>" +
    "<ul>" + resumenDecodificado(d).map((l) => "<li>" + l + "</li>").join("") + "</ul>" +
    '<pre class="codigo">' + o.synop + "</pre>";
}

function renderResumen() {
  if (!resumenDia) { $("tabla-resumen").innerHTML = "<p>Sin datos para este día.</p>"; return; }
  const filas = resumenDia.estaciones.map((r) => [
    r.nombre, r.n, fmtTemp(r.t_max), fmtTemp(r.t_min), fmtMm(r.lluvia24h),
    fmtMm(r.lluvia6h_max), r.viento_max + " m/s",
    r.p_mar_media != null ? r.p_mar_media.toFixed(1) + " hPa" : "—",
  ]);
  $("tabla-resumen").innerHTML = tablaHTML(
    ["Estación", "Obs.", "Máxima", "Mínima", "Lluvia 24 h", "Lluvia 6 h máx.", "Viento máx.", "Presión media"],
    filas);
}

function renderBuscar() {
  const est = $("f-estacion").value, desde = $("f-desde").value, hasta = $("f-hasta").value;
  const ww = $("f-ww").value, lluviaMin = Number($("f-lluvia").value || 0);
  let lista = datosDia.slice();
  // La búsqueda usa el día cargado; si se pide un rango, se avisa
  if (est) lista = lista.filter((o) => o.estacion === est);
  if (ww) lista = lista.filter((o) => o.dec && o.dec.sec1 && o.dec.sec1.ww === ww);
  if (lluviaMin > 0) lista = lista.filter((o) => o.dec && o.dec.sec1 && (o.dec.sec1.lluvia || 0) >= lluviaMin);
  if (!lista.length) { $("tabla-buscar").innerHTML = "<p>No hay observaciones con esos filtros en este día.</p>"; return; }
  const filas = lista.map((o) => {
    const d = o.dec, s1 = d.sec1 || {};
    return [NOMBRE_EST[o.estacion] || o.estacion,
      o.fecha + " " + String(o.hora_utc).padStart(2, "0") + ":00 UTC",
      fmtTemp(s1.temp), s1.ww ? s1.ww + " – " + (WW[s1.ww] || "") : "—",
      fmtMm(s1.lluvia), (d.vientoCalma ? "calma" : d.vientoDir + "° " + d.vientoVel + " m/s")];
  });
  $("tabla-buscar").innerHTML = "<p>" + lista.length + " observación(es).</p>" + tablaHTML(
    ["Estación", "Fecha y hora", "Temperatura", "Tiempo presente", "Lluvia 6 h", "Viento"], filas);
}

function renderVerCodigo() {
  const sel = $("sel-obs");
  const actual = sel.value;
  sel.innerHTML = "";
  const lista = datosDia.slice().sort((a, b) => (a.hora_utc - b.hora_utc) || (a.estacion < b.estacion ? -1 : 1));
  lista.forEach((o) => {
    const op = document.createElement("option");
    op.value = o.id;
    op.textContent = (NOMBRE_EST[o.estacion] || o.estacion) + " — " + String(o.hora_utc).padStart(2, "0") + ":00 UTC";
    sel.appendChild(op);
  });
  if (actual && lista.some((o) => o.id === actual)) sel.value = actual;
  const o = lista.find((x) => x.id === sel.value) || lista[0];
  if (!o) { $("codigo-ver").textContent = ""; $("decodificado-ver").innerHTML = "<p>Sin observaciones este día.</p>"; return; }
  $("codigo-ver").textContent = o.synop;
  $("decodificado-ver").innerHTML = "<ul>" + resumenDecodificado(o.dec).map((l) => "<li>" + l + "</li>").join("") + "</ul>";
}

function renderLluvia24() {
  if (!resumenDia) { $("tabla-lluvia24").innerHTML = "<p>Sin datos para este día.</p>"; return; }
  const filas = resumenDia.estaciones.map((r) => {
    const v = r.lluvia24h || 0;
    const barra = '<div class="barra" style="width:' + Math.min(100, v * 5) + '%"></div>';
    return [r.nombre, fmtMm(r.lluvia24h), barra];
  });
  $("tabla-lluvia24").innerHTML = tablaHTML(["Estación", "Lluvia en 24 h", ""], filas);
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
    return [e.nombre, fmtTemp(s1.temp), fmtTemp(s1.rocio),
      s1.pMar != null ? s1.pMar.toFixed(1) + " hPa" : "—",
      (d.vientoCalma ? "calma" : d.vientoDir + "° " + d.vientoVel + " m/s"),
      fmtMm(s1.lluvia), s1.ww ? s1.ww + " – " + (WW[s1.ww] || "") : "—"];
  });
  $("tabla-comparar").innerHTML = tablaHTML(
    ["Estación", "Temperatura", "Rocío", "Presión (mar)", "Viento", "Lluvia 6 h", "Tiempo"],
    filas);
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
  if (!lista.length) { $("lista-alertas").innerHTML = "<p>No hay tiempo significativo en las observaciones de este día.</p>"; return; }
  $("lista-alertas").innerHTML = lista.map((a) =>
    '<div class="alerta"><strong>' + a.tipo + ":</strong> " + a.texto + "</div>").join("");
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
}

async function renderArchivo() {
  await cargarArbol();
  // Días con datos: salen de la lista de archivos del repositorio
  const fechas = fechasConDatos().sort().reverse();
  if (!fechas.length) { $("lista-archivo").innerHTML = "<p>No hay días guardados.</p>"; return; }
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
  if (!avisos.length) { $("lista-sospechosos").innerHTML = "<p>No hay datos sospechosos en este día. Todo cuadra.</p>"; return; }
  $("lista-sospechosos").innerHTML = "<p><strong>" + avisos.length + " aviso(s):</strong></p>" +
    avisos.map((a) => '<div class="alerta sospechoso">⚠ ' + a + "</div>").join("");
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
function renderViento() {
  const h = Number($("v-hora").value);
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
  $("svg-viento").innerHTML = s + "</svg>";
}
function renderTimeline() {
  const lista = datosDia.slice().sort((a, b) => (a.hora_utc - b.hora_utc) || (a.estacion < b.estacion ? -1 : 1));
  if (!lista.length) { $("lista-timeline").innerHTML = "<p>Sin observaciones este día.</p>"; return; }
  $("lista-timeline").innerHTML = lista.map((o) => {
    const d = o.dec, s1 = d.sec1 || {};
    return '<div class="tl-item"><strong>' + String(o.hora_utc).padStart(2, "0") + ':00 UTC</strong> · ' +
      (NOMBRE_EST[o.estacion] || o.estacion) + " — " + fmtTemp(s1.temp) +
      (s1.ww ? " · " + (WW[s1.ww] || s1.ww) : "") +
      (s1.lluvia != null && s1.lluvia > 0 ? " · lluvia " + s1.lluvia + " mm" : "") +
      (o.nota ? ' · <em>"' + o.nota + '"</em>' : "") + "</div>";
  }).join("");
}
function renderNotas() {
  const conNota = datosDia.filter((o) => o.nota && o.nota.trim());
  if (!conNota.length) { $("lista-notas").innerHTML = "<p>Ningún observador dejó notas este día.</p>"; return; }
  $("lista-notas").innerHTML = conNota.map((o) =>
    '<div class="nota"><strong>' + (NOMBRE_EST[o.estacion] || o.estacion) + " — " +
    String(o.hora_utc).padStart(2, "0") + ':00 UTC:</strong> "' + o.nota + '"</div>').join("");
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
async function descargar(formato) {
  const est = $("dl-estacion").value;
  const desde = $("dl-desde").value || (fechasConDatos()[0] || fechaSel);
  const hasta = $("dl-hasta").value || desde;
  $("msg-mapas").textContent = "Preparando la descarga…";
  const filas = await cargarRango(desde, hasta, est);
  if (!filas.length) {
    $("msg-mapas").textContent = "No hay observaciones en ese rango.";
    return;
  }
  const base = "observaciones_pinar_" + desde;
  if (formato === "synop") {
    descargarArchivo(base + ".txt", filas.map((o) => o.synop + "\nNNNN\n").join(""), "text/plain;charset=utf-8");
    $("msg-mapas").textContent = "✓ Descargado el texto SYNOP (" + filas.length + " observación(es)).";
  } else if (formato === "xlsx") {
    const ok = await cargarSheetJS();
    if (!ok || !window.XLSX) {
      descargarArchivo(base + ".csv", aCSV(filas), "text/csv;charset=utf-8");
      $("msg-mapas").textContent = "No se pudo cargar la librería de Excel (hace falta conexión). Se descargó el CSV, que Excel abre igual.";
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
    $("msg-mapas").textContent = "✓ Descargado el Excel (" + filas.length + " observación(es)).";
  } else {
    descargarArchivo(base + ".csv", aCSV(filas), "text/csv;charset=utf-8");
    $("msg-mapas").textContent = "✓ Descargado el CSV (" + filas.length + " observación(es)).";
  }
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
};
function mostrarVista(id) {
  document.querySelectorAll(".vista").forEach((v) => { v.hidden = true; });
  document.querySelectorAll("#panel button").forEach((b) => {
    b.classList.toggle("activo", b.dataset.vista === id);
  });
  const sec = $("vista-" + id);
  if (sec) sec.hidden = false;
  if (RENDER[id]) RENDER[id]();
  window.scrollTo({ top: 0 });
}

/* ---------------- Arranque ---------------- */
function llenarSelectsFijos() {
  const optsEst = '<option value="">Todas</option>' +
    ESTACIONES_REAL.map((e) => '<option value="' + e.codigo + '">' + e.nombre + "</option>").join("");
  ["dl-estacion", "f-estacion", "g-estacion"].forEach((id) => { $(id).innerHTML = optsEst; });
  const optsHora = HORAS.map((h) => '<option value="' + h + '">' + String(h).padStart(2, "0") + ":00 UTC (" + HORA_CUBA(h) + " Cuba)</option>").join("");
  ["c-hora", "mt-hora", "v-hora"].forEach((id) => { $(id).innerHTML = optsHora; });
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
    Object.keys(localStorage).filter((k) => k.indexOf("gh_") === 0).forEach((k) => localStorage.removeItem(k));
    renderCache();
  });
  // Clave de GitHub: se escribe una vez y queda SOLO en este navegador.
  // Si ya hay clave guardada, la sección se esconde y solo se ve un aviso
  // con "Cambiar clave" (la sección no debe estorbar siempre).
  function actualizarSeccionClave() {
    const hay = !!obtenerToken();
    const sec = $("sec-clave"), aviso = $("claveGuardada");
  // OJO: se usa style.display y NO hidden, porque .panel { display:flex }
  // en el CSS anula el atributo hidden y la sección seguiría visible.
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
  window.addEventListener("online", () => { cargarTodo().then(() => mostrarVista(document.querySelector("#panel button.activo").dataset.vista)); });
  window.addEventListener("offline", () => mostrarAvisoCache(true));

  await cargarTodo();
  mostrarVista("ultimas");
});
