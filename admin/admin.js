/* =====================================================================
   admin.js — Página del administrador (Henry)
   Rediseño 28 nov 2026 (aprobado por Henry): panel con botones; cada
   botón abre su vista (sin scroll largo). 28 nov noche: se quitaron
   las vistas de mapas, línea de tiempo, temperatura conjunta,
   observado vs pronóstico y turno; "Buscar" y "Descargas" se unieron
   en "Todas las observaciones" (lista por fila, filtros y descarga
   de lo elegido). Quedan 17 vistas (CAMBIO 35: Récords, 5 dic 2026).
   Los datos vienen del repositorio de GitHub (API de GitHub): cada
   observación es un archivo JSON en datos/<fecha>/. Si no hay
   conexión, se muestran los últimos datos guardados en este navegador
   (localStorage) y se avisa con el letrero amarillo.
   CAMBIO 20 (1 dic 2026): la lista de archivos (árbol) son ~20 MB con
   88.569 archivos y se descargaba cada vez; ahora se guarda en
   IndexedDB con el sha del último commit como versión y solo se vuelve
   a descargar cuando el repo cambió, y el Archivo agrupa los días por
   año. CAMBIO 21 (1 dic 2026): la API CORTA ese árbol (truncated:true,
   se queda en 2025-02-07), así que el árbol entero ya no se pide: la
   lista de días sale de datos/ y los archivos de cada día se piden
   cuando hacen falta. La clave de GitHub NUNCA va en este archivo: vive en localStorage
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
let enLinea = true;
let ultimoErrorApi = null; // último error de la API (para decir por qué falló)
let diasDeCache = false;  // CAMBIO 21: la lista de días en uso viene de la copia guardada sin comprobar si cambió
let diasCacheFecha = null; // CAMBIO 21: cuándo se guardó esa copia (ms)
let idsVistos = null;   // ids ya vistos (para avisar de observaciones nuevas)
let calMes = null;      // mes del calendario, "AAAA-MM"
// Lista de observaciones (vista "Todas las observaciones"): rango cargado,
// filtrado en memoria y selección para descargar.
let obsLista = [];       // observaciones del rango (con .dec decodificado)
let obsFiltradas = [];   // después de aplicar los filtros
let obsSeleccion = {};   // ids marcados para descargar o eliminar
let obsVerId = null;     // observación que hay que abrir en "ver-codigo"
let obsRangoCargado = null; // {desde, hasta} del rango cargado en la lista
const NOMBRE_MES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const CLAVE_MARCAS = "synop_marcas"; // marcas de sospechosa, solo en este navegador
let temporizadorToast = null;

/* ---------------- Datos: repositorio GitHub ----------------
   No hay servidor: las observaciones viven como archivos JSON en el
   repositorio henrymorque/Observaciones-pinar, en la carpeta
   datos/<fecha>/, con el nombre <estación>-<AAAAMMDD>-<HHMM>.json.
   Se leen con la API de GitHub. La lista de días y los archivos de
   cada día se guardan en este navegador por su número de versión
   (sha): sin conexión se muestran los últimos datos guardados.
   (CAMBIO 21: el árbol entero ya no se pide porque la API lo corta.)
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

let listaDias = null; // CAMBIO 21: [{ fecha: "2026-12-01", sha }] — carpetas de días en datos/
let archivosDiaCache = {}; // CAMBIO 21: fecha -> { sha, archivos: [{ path, sha }] }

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
async function cargarDias() {
  // CAMBIO 21 (1 dic 2026): la API de GitHub CORTA el árbol recursivo
  // (git/trees/main con recursive=1): con 88.569 archivos devuelve
  // truncated:true y se queda en 2025-02-07 — 2026 NO viene nunca. Por
  // eso el CAMBIO 20 (que guardaba ese árbol) tampoco podía mostrar
  // 2026. Ahora el árbol entero NO se pide: la lista de días sale de
  // la carpeta datos/ (un árbol SIN recursividad: 2.058 carpetas, una
  // por día) y los archivos de cada día se piden cuando hacen falta
  // (archivosDelDia). La lista se guarda en IndexedDB con el número
  // del último commit (sha) como versión, y solo se vuelve a pedir
  // cuando el repo cambió. La consulta del sha es chica (~1 KB).
  let cache = null;
  try { cache = await idbLeerDias(); } catch (e) { cache = null; }
  let shaCabeza = null;
  try {
    const ref = await ghGet("/repos/" + GH_OWNER + "/" + GH_REPO + "/git/refs/heads/main");
    shaCabeza = ref && ref.object && ref.object.sha;
  } catch (e) { shaCabeza = null; }
  const decision = decidirCacheDias(shaCabeza, cache);
  if (decision === "usar") {
    listaDias = cache.dias;
    diasDeCache = false; diasCacheFecha = null;
    enLinea = true; ultimoErrorApi = null;
    return listaDias;
  }
  if (decision === "usar-sin-comprobar") {
    // No se pudo preguntar si cambió el repo: se usa la copia y se
    // avisa (el letrero amarillo, en cargarTodo).
    listaDias = cache.dias;
    diasDeCache = true; diasCacheFecha = cache.guardadoEn;
    enLinea = false; ultimoErrorApi = null;
    return listaDias;
  }
  try {
    // Árbol de la raíz (sin recursividad) -> sha de la carpeta datos.
    const raiz = await ghGet("/repos/" + GH_OWNER + "/" + GH_REPO + "/git/trees/" + GH_RAMA);
    const datos = (raiz.tree || []).find((e) => e.path === "datos" && e.type === "tree");
    if (!datos) throw new Error("no hay carpeta datos");
    // Árbol de datos/ (sin recursividad) -> una entrada por día.
    const j = await ghGet("/repos/" + GH_OWNER + "/" + GH_REPO + "/git/trees/" + datos.sha);
    listaDias = (j.tree || []).filter((e) => e.type === "tree").map((e) => ({ fecha: e.path, sha: e.sha }));
    diasDeCache = false; diasCacheFecha = null;
    try { await idbGuardarDias(shaCabeza, listaDias); } catch (e) {}
    enLinea = true;
    ultimoErrorApi = null;
    return listaDias;
  } catch (e) {
    enLinea = false;
    ultimoErrorApi = e;
    if (cache) {
      listaDias = cache.dias;
      diasDeCache = true; diasCacheFecha = cache.guardadoEn;
      return listaDias;
    }
    listaDias = [];
    diasDeCache = false; diasCacheFecha = null;
    return listaDias;
  }
}
/* ¿Hay que pedir la lista de días, o vale la copia guardada? (pura,
   con pruebas en test_lista_dias.js). cache: null o { sha, guardadoEn }. */
function decidirCacheDias(shaCabeza, cache) {
  if (!cache) return "descargar";
  if (!shaCabeza) return "usar-sin-comprobar";
  return cache.sha === shaCabeza ? "usar" : "descargar";
}
/* Texto del letrero amarillo cuando se usa la copia guardada sin
   comprobar si cambió el repo. (Pura, con pruebas.) */
function textoAvisoCacheDias(guardadoEn) {
  if (!guardadoEn) return "Viendo la lista de días guardada: toca Actualizar para traer lo nuevo";
  const f = new Date(guardadoEn);
  return "Viendo la lista de días guardada del " + f.toLocaleDateString("es-ES") + ": toca Actualizar para traer lo nuevo";
}
/* Archivos de un día (ruta + sha de cada JSON). Se piden por su propio
   árbol (chico: un día trae como mucho 16 archivos) y se guardan en
   memoria y en IndexedDB por día; si el sha de la carpeta cambió, se
   vuelven a pedir. */
async function archivosDelDia(fecha) {
  const dia = (listaDias || []).find((d) => d.fecha === fecha);
  if (!dia) return [];
  const enMemoria = archivosDiaCache[fecha];
  if (enMemoria && enMemoria.sha === dia.sha) return enMemoria.archivos;
  try {
    const guardado = await idbLeerDia(fecha);
    if (guardado && guardado.sha === dia.sha) {
      archivosDiaCache[fecha] = guardado;
      return guardado.archivos;
    }
  } catch (e) {}
  let j;
  try {
    j = await ghGet("/repos/" + GH_OWNER + "/" + GH_REPO + "/git/trees/" + dia.sha);
  } catch (e) { return []; /* sin la lista del día, cargarDia usa la copia guardada del día si la hay */ }
  const archivos = (j.tree || []).filter((e) => e.type === "blob").map((e) => ({ path: "datos/" + fecha + "/" + e.path, sha: e.sha }));
  const registro = { sha: dia.sha, archivos };
  archivosDiaCache[fecha] = registro;
  try { await idbGuardarDia(fecha, registro); } catch (e) {}
  return archivos;
}
/* IndexedDB para la lista de días y los archivos de cada día (CAMBIO
   21; el CAMBIO 20 guardaba el árbol entero, que la API corta). La
   lista de días son ~2.058 entradas y cada día trae pocos archivos:
   todo cabe sin problema. Si IndexedDB falla (navegador viejo, modo
   privado), todo sigue como antes. */
function idbAbrir() {
  return new Promise((res, rej) => {
    const rq = indexedDB.open("synop-admin", 1);
    rq.onupgradeneeded = () => { rq.result.createObjectStore("cache"); };
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error);
  });
}
async function idbLeerDias() {
  try {
    const db = await idbAbrir();
    return await new Promise((res, rej) => {
      const rq = db.transaction("cache").objectStore("cache").get("dias");
      rq.onsuccess = () => res(rq.result || null);
      rq.onerror = () => rej(rq.error);
    });
  } catch (e) { return null; }
}
async function idbGuardarDias(sha, dias) {
  const db = await idbAbrir();
  await new Promise((res, rej) => {
    const rq = db.transaction("cache", "readwrite").objectStore("cache").put({ sha, guardadoEn: Date.now(), dias }, "dias");
    rq.onsuccess = () => res();
    rq.onerror = () => rej(rq.error);
  });
}
async function idbBorrarDias() {
  try {
    const db = await idbAbrir();
    await new Promise((res, rej) => {
      const rq = db.transaction("cache", "readwrite").objectStore("cache").delete("dias");
      rq.onsuccess = () => res();
      rq.onerror = () => rej(rq.error);
    });
  } catch (e) {}
}
async function idbLeerDia(fecha) {
  try {
    const db = await idbAbrir();
    return await new Promise((res, rej) => {
      const rq = db.transaction("cache").objectStore("cache").get("dia:" + fecha);
      rq.onsuccess = () => res(rq.result || null);
      rq.onerror = () => rej(rq.error);
    });
  } catch (e) { return null; }
}
async function idbGuardarDia(fecha, registro) {
  const db = await idbAbrir();
  await new Promise((res, rej) => {
    const rq = db.transaction("cache", "readwrite").objectStore("cache").put(registro, "dia:" + fecha);
    rq.onsuccess = () => res();
    rq.onerror = () => rej(rq.error);
  });
}
function fechasConDatos() {
  return (listaDias || []).map((d) => d.fecha).sort();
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

// 28 nov 2026 (Minato): carga en paralelo con límite. Antes cada archivo se
// pedía con await dentro del for, uno por uno: un mes (28 oct–28 nov = 328
// archivos) tardaba un siglo desde el teléfono. Ahora van varios a la vez
// (el navegador limita las conexiones por host a ~6, así que no se satura
// ni la API ni el teléfono). Cada función decide sus propios errores: en
// cargarDia cada archivo lleva su try/catch, como antes; en cargarRango un
// día que falle rechaza el rango entero, como antes.
async function enParalelo(items, limite, fn) {
  const out = new Array(items.length);
  let i = 0;
  async function trabajador() {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k], k);
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limite, items.length)) }, () => trabajador()));
  return out;
}
async function cargarDia(fecha) {
  const rutas = await archivosDelDia(fecha);
  const claveDia = "gh_dia_" + fecha;
  const c = leerLocal(claveDia);
  if (!rutas.length) return c ? c.data.obs : [];
  const shas = rutas.map((e) => e.sha).join(",");
  if (c && c.data && c.data.shas === shas) return c.data.obs;
  const lista = (await enParalelo(rutas, 6, async (e) => {
    try {
      const obs = await cargarArchivoContenido(e.path, e.sha);
      const dec = decodificar(obs.synop);
      return dec ? { ...obs, dec } : null;
    } catch (e2) { return null; /* un archivo roto no tumba el día entero */ }
  })).filter((o) => o);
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
    await cargarDias();
    let fallo = null;
    if (!enLinea) fallo = ultimoErrorApi; // la lista de días no cargó: sin red o clave mala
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
    } else if (diasDeCache) {
      // CAMBIO 21: la lista de días viene de la copia guardada sin
      // comprobar si cambió el repo: los datos pueden estar
      // desactualizados.
      mostrarAvisoCache(true, null, textoAvisoCacheDias(diasCacheFecha));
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
        const btn = document.querySelector('.tarjeta-panel[data-vista="ultimas"]');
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
// 29 nov 2026 (Minato): borrar un archivo del repositorio. GitHub exige
// el sha del archivo (viene del árbol). Igual que ghPut, pero DELETE.
async function ghDelete(ruta, sha, mensaje) {
  const r = await fetch(GH_API + "/repos/" + GH_OWNER + "/" + GH_REPO + "/contents/" + ruta, {
    method: "DELETE", headers: ghCabeceras(),
    body: JSON.stringify({ message: mensaje, sha: sha }),
  });
  if (!r.ok) { const e = new Error("GitHub devolvió " + r.status); e.estado = r.status; throw e; }
  return r.json();
}
function rutaArchivoObs(o) {
  return "datos/" + o.fecha + "/" + o.estacion + "-" + o.fecha.replace(/-/g, "") + "-" + String(o.hora_utc).padStart(2, "0") + "00.json";
}

function diasDelMes(anio, mes) { return new Date(Date.UTC(anio, mes, 0)).getUTCDate(); }
// Resumen del mes solo con la lista de archivos (sin descargar contenido).
// porEstacion[est] = cuántas observaciones tiene esa estación ese día.
// CAMBIO 21: antes salía del árbol entero; ahora se piden los archivos
// de cada día del mes (en paralelo, y quedan guardados por día).
async function resumenMesDesdeArbol(anio, mes) {
  const pref = String(anio) + "-" + String(mes).padStart(2, "0") + "-";
  const porDia = {};
  const fechas = fechasConDatos().filter((f) => f.indexOf(pref) === 0);
  const listas = await enParalelo(fechas, 4, (f) => archivosDelDia(f));
  listas.forEach((archivos, i) => {
    const fecha = fechas[i];
    archivos.forEach((e) => {
      const est = e.path.split("/")[2].slice(0, 5);
      const d = porDia[fecha] || (porDia[fecha] = { estaciones: {}, porEstacion: {}, n: 0 });
      d.estaciones[est] = true; d.n++;
      d.porEstacion[est] = (d.porEstacion[est] || 0) + 1;
    });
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

/* ---------------- Todas las observaciones (lista, filtros, descarga) ----------------
   Antes había dos vistas separadas: "Buscar" (solo el día cargado) y
   "Descargas" (el rango entero en un solo archivo, sin poder elegir).
   Ahora es una sola vista: cada observación es una fila, se filtra por
   estación y fechas, se marcan las que hacen falta y se descargan solo
   esas (CSV, Excel o texto SYNOP). El rango se carga de GitHub una vez;
   los demás filtros se aplican en memoria, al instante. */

function estadoObs(o) {
  // "sospechosa" = marcada a mano por el administrador.
  if (marcas()[o.id]) return "sospechosa";
  const d = o.dec || {}, s1 = d.sec1 || {};
  // "con faltas" = algún dato principal viene con "///" (null).
  if (s1.temp == null || s1.rocio == null || s1.pEst == null || s1.pMar == null ||
      d.vientoVel == null || s1.lluvia == null) return "faltas";
  return "completa";
}
function textoEstado(e) {
  return e === "sospechosa" ? "⚑ Sospechosa" : (e === "faltas" ? "Datos que faltan" : "Completa");
}
// CAMBIO 13 (29 nov 2026, Minato): solo quedan estación, Desde/Hasta y
// hora UTC; se quitaron Estado, Tiempo presente, lluvia, temperatura y
// buscar texto (ver admin.html).
function filtrosObs() {
  return {
    estacion: $("obs-estacion").value,
    desde: $("obs-desde").value,
    hasta: $("obs-hasta").value,
    hora: $("obs-hora").value,
  };
}
function aplicarFiltrosObs(f) {
  let lista = obsLista.slice();
  if (f.estacion) lista = lista.filter((o) => o.estacion === f.estacion);
  if (f.hora !== "") lista = lista.filter((o) => o.hora_utc === Number(f.hora));
  return lista;
}
function renderTablaObs() {
  const f = filtrosObs();
  obsFiltradas = aplicarFiltrosObs(f);
  // La selección solo guarda lo que sigue en el rango cargado.
  Object.keys(obsSeleccion).forEach((id) => { if (!obsLista.some((o) => o.id === id)) delete obsSeleccion[id]; });
  const nSel = Object.keys(obsSeleccion).length;
  $("texto-seleccion").textContent = nSel + " seleccionada(s) de " + obsFiltradas.length + " filtrada(s)";
  if (!obsFiltradas.length) {
    $("tabla-obs").innerHTML = vacioHTML("🗂️", "No hay observaciones con esos filtros en este rango.");
    return;
  }
  const filas = obsFiltradas.map((o) => {
    const d = o.dec, s1 = d.sec1 || {};
    const est = estadoObs(o);
    const marcado = !!obsSeleccion[o.id];
    return ['<input type="checkbox" class="obs-check" data-id="' + o.id + '"' + (marcado ? " checked" : "") + ' aria-label="Seleccionar observación">',
      o.fecha, String(o.hora_utc).padStart(2, "0") + ":00",
      NOMBRE_EST[o.estacion] || o.estacion,
      tempColoreada(s1.temp),
      s1.rocio != null ? s1.rocio.toFixed(1) + " °C" : "—",
      s1.pMar != null ? s1.pMar.toFixed(1) : "—",
      (d.vientoCalma ? "calma" : flechaViento(d.vientoDir) + " " + (d.vientoVel != null ? d.vientoVel + " m/s" : "—")),
      fmtMm(s1.lluvia), fmtMm(d.lluvia24h),
      '<span class="estado-' + est + '">' + textoEstado(est) + "</span>",
      '<button class="btn-mini-copiar" data-ver-id="' + o.id + '" data-ver-fecha="' + o.fecha + '">Ver</button>' +
      ' <button class="btn-mini-copiar" data-copiar-id="' + o.id + '">📋 Copiar</button>'];
  });
  $("tabla-obs").innerHTML = tablaHTML(
    ["✓", "Fecha", "Hora UTC", "Estación", "Temp.", "Rocío", "P. mar (hPa)", "Viento", "Lluvia 6 h", "Lluvia 24 h", "Estado", ""],
    filas);
  hacerOrdenable($("vista-observaciones"));
  $("tabla-obs").querySelectorAll(".obs-check").forEach((c) => {
    c.addEventListener("change", () => {
      if (c.checked) obsSeleccion[c.dataset.id] = true; else delete obsSeleccion[c.dataset.id];
      const n = Object.keys(obsSeleccion).length;
      $("texto-seleccion").textContent = n + " seleccionada(s) de " + obsFiltradas.length + " filtrada(s)";
    });
  });
}
async function cargarObservaciones() {
  const f = filtrosObs();
  let desde = f.desde, hasta = f.hasta;
  if (!desde || !hasta) return;
  if (desde > hasta) { const t = desde; desde = hasta; hasta = t; $("obs-desde").value = desde; $("obs-hasta").value = hasta; }
  $("tabla-obs").innerHTML = '<p class="ayuda">Cargando observaciones…</p>';
  try {
    obsLista = await cargarRango(desde, hasta, null);
    obsRangoCargado = { desde, hasta };
  } catch (e) {
    $("tabla-obs").innerHTML = vacioHTML("⚠️", "No se pudo cargar el rango: " + mensajeFallo(e));
    return;
  }
  renderTablaObs();
}
function renderObservaciones() {
  // Al abrir la vista se carga el rango de los filtros (por defecto, los últimos 7 días).
  cargarObservaciones();
}
// 29 nov 2026 (Minato): borrar de GitHub las observaciones seleccionadas
// en "Todas las observaciones". Se borra el archivo de cada una (si solo
// se quitara de la pantalla, reaparecería al recargar). Se pide
// confirmación con la lista exacta y se borra de una en una, avisando de
// las que fallen. Después se limpian la caché del día y la lista de días para que
// las borradas no se sigan viendo. Borrar es un cambio en GitHub: se puede
// recuperar desde el historial del repositorio, pero el admin no tiene
// deshacer.
async function eliminarSeleccionadas() {
  const sel = obsLista.filter((o) => obsSeleccion[o.id]);
  const msg = $("msg-obs-eliminar");
  if (!sel.length) { if (msg) msg.textContent = "Marca primero las observaciones que quieres eliminar."; return; }
  if (!obtenerToken()) { if (msg) msg.textContent = "Hace falta la clave de GitHub: escríbela arriba en 'Clave de GitHub'."; return; }
  const lista = sel.slice().sort((a, b) => (a.fecha + String(a.hora_utc).padStart(2, "0")) < (b.fecha + String(b.hora_utc).padStart(2, "0")) ? -1 : 1)
    .map((o) => (NOMBRE_EST[o.estacion] || o.estacion) + " · " + o.fecha + " · " + String(o.hora_utc).padStart(2, "0") + ":00 UTC").join("\n");
  if (!confirm("¿Eliminar estas " + sel.length + " observación(es) de GitHub?\n\n" + lista + "\n\nSe borran los archivos del repositorio. Se pueden recuperar desde el historial de GitHub, pero el admin no tiene deshacer.")) return;
  if (msg) msg.textContent = "Eliminando 0 de " + sel.length + "…";
  let ok = 0;
  const fallos = [];
  for (const o of sel) {
    const ruta = rutaArchivoObs(o);
    const archivos = await archivosDelDia(o.fecha);
    const entrada = archivos.find((e) => e.path === ruta);
    if (!entrada) { fallos.push(o.id + " (no está en la lista del día)"); continue; }
    try {
      await ghDelete(ruta, entrada.sha,
        "Eliminar admin " + o.estacion + " " + o.fecha + " " + String(o.hora_utc).padStart(2, "0") + ":00 UTC");
      try { localStorage.removeItem("gh_dia_" + o.fecha); localStorage.removeItem("gh_archivo_" + entrada.sha); } catch (e) {}
      delete obsSeleccion[o.id];
      ok++;
    } catch (e) { fallos.push(o.id + " (" + mensajeFallo(e) + ")"); }
    if (msg) msg.textContent = "Eliminando " + (ok + fallos.length) + " de " + sel.length + "…";
  }
  // CAMBIO 21: borrar la copia guardada de la lista de días para que
  // la próxima carga no sirva la lista de antes del borrado.
  try { await idbBorrarDias(); } catch (e) {}
  listaDias = null;
  try { await cargarDias(); } catch (e) {}
  if (msg) msg.textContent = ok
    ? "✓ " + ok + " eliminada(s)." + (fallos.length ? " No se pudieron eliminar " + fallos.length + ": " + fallos.join("; ") : "")
    : "No se eliminó ninguna: " + fallos.join("; ");
  showToast(ok ? "✓ " + ok + " observación(es) eliminada(s)" : "No se eliminó ninguna");
  await cargarObservaciones();
}
async function verObservacion(id, fecha) {
  // Saltar a "ver-codigo" con esa observación seleccionada.
  fechaSel = fecha;
  const inp = $("fecha");
  if (inp) inp.value = fecha;
  await cargarTodo();
  obsVerId = id;
  mostrarVista("ver-codigo");
}
// CAMBIO 13 (29 nov 2026, Minato): se quitó el bloque "Descargar lo que
// elegiste" (CSV/Excel/SYNOP) junto con descargarObs, listaADescargar,
// filasExcel y cargarSheetJS, que solo servían a ese bloque. El CSV del
// día de la barra inferior (descargarDiaCSV) sigue, con aCSV y
// descargarArchivo intactos.
async function descargarDiaCSV() {
  // Botón rápido de la barra inferior: el CSV del día cargado.
  const lista = await cargarRango(fechaSel, fechaSel, null);
  if (!lista.length) { showToast("Sin observaciones este día"); return; }
  const csv = aCSV(lista);
  descargarArchivo("observaciones_pinar_" + fechaSel + ".csv", csv, "text/csv;charset=utf-8");
  showToast("✓ CSV del día descargado (" + lista.length + ")");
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
  // Si se llegó desde la lista ("Ver"), esa observación manda.
  const forzado = obsVerId;
  obsVerId = null;
  if (forzado && lista.some((o) => o.id === forzado)) sel.value = forzado;
  else if (actual && lista.some((o) => o.id === actual)) sel.value = actual;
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
  const archivos = await archivosDelDia(o.fecha);
  const entrada = archivos.find((e) => e.path === ruta);
  if (!entrada) { $("msg-edicion").textContent = "No encontré el archivo en el repositorio (¿cargó la lista de días?)."; return; }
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

async function renderCalendario() {
  const [anio, mes] = calMes.split("-").map(Number);
  $("cal-titulo").textContent = NOMBRE_MES[mes - 1] + " de " + anio;
  const resumen = await resumenMesDesdeArbol(anio, mes);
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
    const hoy = fecha === hoyCuba() ? " hoy" : "";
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

async function renderEstadisticaMes() {
  // El mes sale del campo "Mes" de esta vista; si está vacío, del calendario.
  const mesInput = $("est-mes").value;
  if (mesInput) calMes = mesInput;
  const [anio, mes] = calMes.split("-").map(Number);
  const resumen = await resumenMesDesdeArbol(anio, mes);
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

// CAMBIO 19 (30 nov 2026, Minato): descargar los códigos SYNOP de un
// día desde el Archivo histórico. Henry: "en el apartado de archivo de
// datos no tengo la opción de descargar las observaciones". El CSV del
// día ya existía en la barra inferior (bi-csv -> descargarDiaCSV, para
// el día seleccionado), pero en el Archivo no había nada por día: el
// botón ⬇️ de cada día baja un .txt con los códigos SYNOP de ese día
// (uno por observación + NNNN, igual que los archivos del ZIP y que el
// formato SYNOP del bloque "Descargar lo que elegiste" que quitó el
// CAMBIO 13). Es el formato que Henry comparte por WhatsApp/correo.
async function descargarDiaSynop(fecha) {
  const lista = await cargarDia(fecha);
  if (!lista.length) { showToast("Sin observaciones este día"); return; }
  const contenido = lista.map((o) => o.synop + "\nNNNN\n").join("");
  descargarArchivo("observaciones_pinar_" + fecha + ".txt", contenido, "text/plain;charset=utf-8");
  showToast("✓ Códigos SYNOP del día descargados (" + lista.length + ")");
}

/* Agrupar las fechas (ordenadas de más nueva a más vieja) por año y
   dentro de cada año por mes, el año y el mes más nuevos primero.
   (Pura, con pruebas en test_archivo_organizado.js.) */
function agruparFechasPorAnioMes(fechas) {
  const grupos = [];
  fechas.forEach((f) => {
    const anio = f.slice(0, 4);
    const mes = f.slice(0, 7);
    let g = grupos[grupos.length - 1];
    if (!g || g.anio !== anio) { g = { anio, total: 0, meses: [] }; grupos.push(g); }
    let m = g.meses[g.meses.length - 1];
    if (!m || m.mes !== mes) {
      m = { mes, nombre: NOMBRE_MES[Number(mes.slice(5, 7)) - 1] + " de " + anio, fechas: [] };
      g.meses.push(m);
    }
    m.fechas.push(f);
    g.total++;
  });
  return grupos;
}
async function renderArchivo() {
  await cargarDias();
  // Días con datos: salen de la lista de archivos del repositorio
  const fechas = fechasConDatos().sort().reverse();
  if (!fechas.length) { $("lista-archivo").innerHTML = vacioHTML("🗄️", "No hay días guardados."); return; }
  // CAMBIO 22 (1 dic 2026): con 2.059 días, la lista entera de botones
  // no se encuentra en el teléfono. Ahora va por año y por mes (el año
  // y el mes en curso abiertos, los demás cerrados), con los últimos
  // días arriba y una casilla para ir directo a un día. Dentro, los
  // días igual que antes, con su botón ⬇️ para descargar (CAMBIO 19).
  const grupos = agruparFechasPorAnioMes(fechas);
  const hoy = new Date();
  const anioActual = String(hoy.getUTCFullYear());
  const mesActual = anioActual + "-" + String(hoy.getUTCMonth() + 1).padStart(2, "0");
  const botonDia = (f) =>
    '<span class="fila-archivo"><button class="dia-archivo" data-fecha="' + f + '">' + f + '</button>' +
    '<button class="btn-sec btn-descargar-dia" data-fecha="' + f + '" title="Descargar los códigos SYNOP de este día" aria-label="Descargar observaciones del ' + f + '">⬇️</button></span>';
  const recientes = fechas.slice(0, 7);
  $("lista-archivo").innerHTML =
    '<div class="ir-dia"><label for="ir-dia-fecha">Ir al día:</label> <input type="date" id="ir-dia-fecha"> <button class="btn-sec" id="btn-ir-dia">Ir</button></div>' +
    '<div class="fila-recientes"><span class="recientes-titulo">Últimos días:</span> ' +
    recientes.map((f) => '<button class="dia-archivo" data-fecha="' + f + '">' + f.slice(5) + '</button>').join(" ") +
    '</div>' +
    grupos.map((g) =>
      '<details class="grupo-anio" data-anio="' + g.anio + '"' + (g.anio === anioActual ? " open" : "") + '>' +
      "<summary>" + g.anio + " (" + g.total + " días)</summary>" +
      g.meses.map((m) =>
        '<details class="grupo-mes" data-mes="' + m.mes + '"' + (m.mes === mesActual ? " open" : "") + '>' +
        "<summary>" + m.nombre + " (" + m.fechas.length + " días)</summary>" +
        m.fechas.map(botonDia).join(" ") +
        "</details>").join("") +
      "</details>").join("");
  document.querySelectorAll(".dia-archivo").forEach((b) => {
    // 29 nov 2026 (Minato): el día ya no salta a su resumen, sino a
    // "Todas las observaciones" filtrada por ese día, donde se pueden
    // marcar y eliminar observaciones.
    b.addEventListener("click", () => {
      fechaSel = b.dataset.fecha;
      const inp = $("fecha");
      if (inp) inp.value = b.dataset.fecha;
      $("obs-desde").value = b.dataset.fecha;
      $("obs-hasta").value = b.dataset.fecha;
      mostrarVista("observaciones");
    });
  });
  // CAMBIO 19: el botón ⬇️ descarga el día sin salir del Archivo.
  document.querySelectorAll(".btn-descargar-dia").forEach((b) => {
    b.addEventListener("click", (ev) => {
      ev.stopPropagation();
      descargarDiaSynop(b.dataset.fecha);
    });
  });
  // CAMBIO 22: ir directo a un día: se abre su año y su mes y se baja
  // hasta el botón del día. Si ese día no tiene observaciones, avisa.
  $("btn-ir-dia").addEventListener("click", () => {
    const fecha = $("ir-dia-fecha").value;
    if (!fecha) return;
    const g = document.querySelector('.grupo-anio[data-anio="' + fecha.slice(0, 4) + '"]');
    const m = document.querySelector('.grupo-mes[data-mes="' + fecha.slice(0, 7) + '"]');
    const b = document.querySelector('.dia-archivo[data-fecha="' + fecha + '"]');
    if (!g || !m || !b) { showToast("No hay observaciones ese día"); return; }
    g.open = true; m.open = true;
    b.scrollIntoView({ block: "center" });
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

function renderNotas() {
  const conNota = datosDia.filter((o) => o.nota && o.nota.trim());
  if (!conNota.length) { $("lista-notas").innerHTML = vacioHTML("🗒️", "Ningún observador dejó notas este día."); return; }
  $("lista-notas").innerHTML = conNota.map((o) =>
    '<div class="nota cita-nota">“' + esc(o.nota) + '”<span class="nota-meta">' + esc(NOMBRE_EST[o.estacion] || o.estacion) + " — " +
    String(o.hora_utc).padStart(2, "0") + ":00 UTC (" + HORA_CUBA(o.hora_utc) + " Cuba) · " + o.fecha + "</span></div>").join("");
}

/* ---------------- Récords (CAMBIO 35, 5 dic 2026, Minato) ----------------
   A petición de Henry: la misma base de datos de valores extremos y
   récords que la app Servicios Meteorológicos (record.json, generada del
   Excel que manda Henry). Se carga bajo demanda al abrir la sección,
   primero de la carpeta de la app (../servicios-meteorologicos/
   record.json) y, si eso falla, de la copia local admin/record.json:
   esa copia hay que mantenerla sincronizada cuando Henry mande el Excel
   actualizado. Al abrir una estación se compara el día elegido con sus
   récords mensual y anual, con los mismos criterios que
   revisar_records.py: tMax/tMin (o temp si faltan), última lluvia 24 h
   reportada, pMar máx/mín. Un valor SOLO supera el récord si es
   estrictamente mayor (máximos) o menor (mínimos); igualarlo no es
   romperlo. La racha y la lluvia máxima mensual no se pueden sacar de
   las observaciones del día, así que no se comparan. NUNCA se escribe
   en record.json desde aquí: un récord roto solo entra cuando Henry lo
   confirma. */
const URL_RECORDS_APP = "../servicios-meteorologicos/record.json";
const URL_RECORDS_LOCAL = "record.json";
let datosRecords = null;
let estacionRecords = null; // código de estación ("78310"...)
let variableRecords = "temp_max";
const VARIABLES_RECORD = [
  { id: "temp_max", titulo: "Temperatura máxima", corto: "Temp. máx.", unidad: "°C", tipo: "max" },
  { id: "temp_min", titulo: "Temperatura mínima", corto: "Temp. mín.", unidad: "°C", tipo: "min" },
  { id: "lluvia_24h", titulo: "Lluvia máxima en 24 horas", corto: "Lluvia 24 h", unidad: "mm", tipo: "max" },
  { id: "lluvia_mensual_max", titulo: "Lluvia máxima mensual", corto: "Lluvia mensual", unidad: "mm", tipo: "max" },
  { id: "racha_viento", titulo: "Racha máxima de viento", corto: "Racha", unidad: "km/h", tipo: "max" },
  { id: "presion_mar_max", titulo: "Presión máxima (nivel del mar)", corto: "Pres. mar máx.", unidad: "hPa", tipo: "max" },
  { id: "presion_mar_min", titulo: "Presión mínima (nivel del mar)", corto: "Pres. mar mín.", unidad: "hPa", tipo: "min" },
  { id: "presion_est_max", titulo: "Presión máxima (nivel de estación)", corto: "Pres. est. máx.", unidad: "hPa", tipo: "max" },
  { id: "presion_est_min", titulo: "Presión mínima (nivel de estación)", corto: "Pres. est. mín.", unidad: "hPa", tipo: "min" },
];
const CHECKS_RECORD = [
  { id: "temp_max", tipo: "max" },
  { id: "temp_min", tipo: "min" },
  { id: "lluvia_24h", tipo: "max" },
  { id: "presion_mar_max", tipo: "max" },
  { id: "presion_mar_min", tipo: "min" },
];
const MESES_CORTO = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"];

function fmtValorRecord(v, unidad) {
  if (v === null || v === undefined) return "sin dato";
  const n = (typeof v === "number" && Math.abs(v - Math.round(v)) > 0.001) ? (Math.round(v * 10) / 10) : v;
  return String(n).replace(".", ",") + " " + unidad;
}
function fmtFechaRecord(f, dudoso) {
  if (f) return f;
  return dudoso ? "fecha por confirmar" : "sin fecha";
}
// Un dato de una observación: primero el campo guardado (o.datos) y, si
// falta (archivos viejos), lo decodificado (o.dec).
function datoObs(o, campo) {
  const x = o.datos || {};
  if (x[campo] != null) return x[campo];
  const d = o.dec || {}, s1 = d.sec1 || {};
  if (campo === "temp") return s1.temp;
  if (campo === "pMar") return s1.pMar;
  return d[campo]; // tMax, tMin, lluvia24h
}
// Resumen del día para una estación (mismos criterios que
// revisar_records.py): tMax/tMin (o temp si faltan), última lluvia 24 h
// reportada, pMar máx/mín. Solo con datos que existen de verdad.
function resumenDiaRecords(lista, cod) {
  const obs = (lista || []).filter((o) => o.estacion === cod);
  const tmax = [], tmin = [], temp = [], ll = [], pm = [];
  obs.forEach((o) => {
    const t = datoObs(o, "temp"); if (t != null) temp.push(+t);
    const a = datoObs(o, "tMax"); if (a != null) tmax.push(+a);
    const b = datoObs(o, "tMin"); if (b != null) tmin.push(+b);
    const l = datoObs(o, "lluvia24h"); if (l != null) ll.push({ v: +l, h: o.hora_utc });
    const p = datoObs(o, "pMar"); if (p != null) pm.push(+p);
  });
  const r = { n: obs.length };
  const fMax = tmax.length ? tmax : temp;
  const fMin = tmin.length ? tmin : temp;
  if (fMax.length) r.temp_max = Math.max.apply(null, fMax);
  if (fMin.length) r.temp_min = Math.min.apply(null, fMin);
  if (ll.length) { ll.sort((x, y) => x.h - y.h); r.lluvia_24h = ll[ll.length - 1].v; }
  if (pm.length) { r.presion_mar_max = Math.max.apply(null, pm); r.presion_mar_min = Math.min.apply(null, pm); }
  return r;
}
// Compara el resumen del día con los récords mensual y anual de la
// estación para el mes dado. Por variable devuelve { valor, roto:
// "anual"|"mensual"|null, anterior, mensual, anual }. Primero se mira
// el anual y, si no se rompe, el mensual.
function compararRecordDia(resumen, est, mes) {
  const out = {};
  CHECKS_RECORD.forEach((c) => {
    if (resumen[c.id] == null) return;
    const rec = est.records[c.id];
    if (!rec) return;
    const mensual = rec.mensual ? rec.mensual[mes - 1] : null;
    const anual = rec.anual || null;
    let roto = null, anterior = null;
    const supera = (valor, ref) => ref != null && ((c.tipo === "max" && valor > ref) || (c.tipo === "min" && valor < ref));
    if (anual && supera(resumen[c.id], anual.valor)) { roto = "anual"; anterior = anual; }
    else if (mensual && supera(resumen[c.id], mensual.valor)) { roto = "mensual"; anterior = mensual; }
    out[c.id] = { valor: resumen[c.id], roto, anterior, mensual, anual };
  });
  return out;
}
async function cargarRecords() {
  if (datosRecords) return datosRecords;
  const urls = [URL_RECORDS_APP, URL_RECORDS_LOCAL];
  for (let i = 0; i < urls.length; i++) {
    try {
      const r = await fetch(urls[i], { cache: "no-store" });
      if (!r.ok) continue;
      datosRecords = await r.json();
      return datosRecords;
    } catch (e) { /* prueba la siguiente ruta */ }
  }
  return null;
}
async function renderRecords() {
  const estado = $("record-estado");
  if (!datosRecords) {
    if (estado) estado.textContent = "Cargando los récords…";
    await cargarRecords();
    if (!datosRecords) {
      if (estado) estado.textContent = "No se pudieron cargar los récords. Revisa la conexión y vuelve a abrir Récords.";
      $("record-dia").innerHTML = "";
      $("record-tarjetas").innerHTML = "";
      $("record-tabla-mensual").innerHTML = "";
      $("record-tabla-promedios").innerHTML = "";
      return;
    }
    if (!estacionRecords) estacionRecords = datosRecords.estaciones[0].codigo;
  }
  pintarRecords();
}
function pintarRecords() {
  const est = datosRecords.estaciones.find((e) => e.codigo === estacionRecords) || datosRecords.estaciones[0];
  estacionRecords = est.codigo;
  // Píldoras de estación.
  const sel = $("record-selector");
  sel.innerHTML = "";
  datosRecords.estaciones.forEach((e) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip" + (e.codigo === estacionRecords ? " activo" : "");
    b.textContent = e.corto;
    b.addEventListener("click", () => { estacionRecords = e.codigo; pintarRecords(); });
    sel.appendChild(b);
  });
  $("record-estado").textContent = est.nombre + " · base de datos actualizada en " + (datosRecords.actualizacion || "—") + " · día " + fechaSel;
  // Comparación con el día elegido.
  const mes = Number(fechaSel.slice(5, 7));
  const resumen = resumenDiaRecords(datosDia, est.codigo);
  const comp = compararRecordDia(resumen, est, mes);
  const rotos = Object.keys(comp).filter((k) => comp[k].roto);
  let diaHTML = "";
  if (!resumen.n) {
    diaHTML = '<p class="ayuda">Sin observaciones de ' + esc(est.nombre) + " el " + esc(fechaSel) + " todavía.</p>";
  } else {
    if (rotos.length) {
      diaHTML += rotos.map((k) => {
        const v = VARIABLES_RECORD.find((x) => x.id === k);
        const c = comp[k];
        return '<div class="aviso-roto">¡Récord roto hoy en ' + esc(est.nombre) + "! " + esc(v.titulo) + ": " + esc(fmtValorRecord(c.valor, v.unidad)) +
          " (récord " + (c.roto === "anual" ? "anual" : "mensual") + " anterior: " + esc(fmtValorRecord(c.anterior.valor, v.unidad)) +
          (c.anterior.fecha ? " el " + esc(c.anterior.fecha) : "") + ").</div>";
      }).join("");
    } else {
      diaHTML += '<p class="ayuda">Hoy no se rompió ningún récord en ' + esc(est.nombre) + ".</p>";
    }
    const filas = Object.keys(comp).map((k) => {
      const v = VARIABLES_RECORD.find((x) => x.id === k);
      const c = comp[k];
      const fila = [esc(v.titulo), esc(fmtValorRecord(c.valor, v.unidad)),
        c.mensual ? esc(fmtValorRecord(c.mensual.valor, v.unidad)) : "sin dato",
        c.anual ? esc(fmtValorRecord(c.anual.valor, v.unidad)) : "sin dato"];
      if (c.roto) fila._roto = true;
      return fila;
    });
    diaHTML += tablaHTML(["Variable", "Hoy (" + esc(fechaSel) + ")", "Récord del mes", "Récord anual"], filas,
      (f) => (f._roto ? "fila-roto" : ""));
  }
  $("record-dia").innerHTML = diaHTML;
  // Tarjetas de récord anual.
  let h = "";
  VARIABLES_RECORD.forEach((v) => {
    const rec = est.records[v.id];
    if (!rec) return;
    const an = rec.anual;
    const clase = v.tipo === "max" ? "maximo" : "minimo";
    const roto = comp[v.id] && comp[v.id].roto;
    let valor = an ? fmtValorRecord(an.valor, v.unidad) : "sin dato";
    if (an && an.direccion) valor += " · " + an.direccion;
    h += '<article class="record-tarjeta ' + clase + (roto ? " roto" : "") + '">' +
      '<p class="record-etiqueta">' + esc(v.titulo) + "</p>" +
      '<p class="record-valor">' + esc(valor) + "</p>" +
      '<p class="record-fecha' + (an && an.dudoso ? " dudoso" : "") + '">' + esc(fmtFechaRecord(an && an.fecha, an && an.dudoso)) + "</p>" +
      '<p class="record-periodo">Periodo ' + esc(rec.periodo || "") + "</p>" +
      (roto ? '<p class="record-hoy">¡Récord roto hoy! ' + esc(fmtValorRecord(comp[v.id].valor, v.unidad)) + "</p>" : "") +
      "</article>";
  });
  $("record-tarjetas").innerHTML = h;
  // Píldoras de variable y tabla de récords por mes.
  const varSel = $("record-var-selector");
  varSel.innerHTML = "";
  VARIABLES_RECORD.forEach((v) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip" + (v.id === variableRecords ? " activo" : "");
    b.textContent = v.corto;
    b.addEventListener("click", () => { variableRecords = v.id; pintarRecords(); });
    varSel.appendChild(b);
  });
  const recVar = est.records[variableRecords];
  if (recVar && recVar.mensual) {
    const filas = recVar.mensual.map((m, i) => {
      const esAnual = recVar.anual && m.valor != null && m.valor === recVar.anual.valor;
      let valMes = fmtValorRecord(m.valor, recVar.unidad);
      if (m.direccion) valMes += " · " + m.direccion;
      const fila = [MESES_CORTO[i], esc(valMes), esc(fmtFechaRecord(m.fecha, m.dudoso))];
      if (esAnual) fila._anual = true;
      return fila;
    });
    $("record-tabla-mensual").innerHTML = tablaHTML(["Mes", "Valor", "Fecha"], filas,
      (f) => (f._anual ? "record-resaltado" : ""));
  }
  // Tabla de promedios mensuales.
  if (est.promedios && est.promedios.temp_media && est.promedios.lluvia_promedio && est.promedios.humedad_promedio) {
    const tm = est.promedios.temp_media, ll = est.promedios.lluvia_promedio, hu = est.promedios.humedad_promedio;
    const filas = [];
    for (let i = 0; i < 12; i++) {
      filas.push([MESES_CORTO[i], esc(fmtValorRecord(tm.mensual[i], tm.unidad)), esc(fmtValorRecord(ll.mensual[i], ll.unidad)), esc(fmtValorRecord(hu.mensual[i], hu.unidad))]);
    }
    $("record-tabla-promedios").innerHTML = tablaHTML(["Mes", "Temp. media", "Lluvia prom.", "Humedad prom."], filas);
  }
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
function fechasEntre(desde, hasta) {
  const out = [];
  const d0 = new Date(desde + "T00:00:00Z"), d1 = new Date(hasta + "T00:00:00Z");
  for (let d = d0; d <= d1; d = new Date(d.getTime() + 86400000)) out.push(d.toISOString().slice(0, 10));
  return out;
}
async function cargarRango(desde, hasta, estacion) {
  const dias = await enParalelo(fechasEntre(desde, hasta), 4, (f) => cargarDia(f));
  const lista = [];
  dias.forEach((dia) => { dia.forEach((o) => { if (!estacion || o.estacion === estacion) lista.push(o); }); });
  lista.sort((a, b) => (a.fecha + String(a.hora_utc).padStart(2, "0")) < (b.fecha + String(b.hora_utc).padStart(2, "0")) ? -1 : 1);
  return lista;
}
/* ---------------- Cambio de vista ---------------- */
// 28 nov 2026: se quitaron las vistas de mapas, línea de tiempo,
// temperatura conjunta, observado vs pronóstico y turno. "Buscar" y
// "Descargas" se unieron en "observaciones": una lista, filtros y
// descarga de lo elegido. Quedan 17 vistas (CAMBIO 35: Récords).
// 29 nov 2026 (Minato, CAMBIO 12): el MENÚ muestra solo las 8 que eligió
// Henry (ultimas, alertas, ver-codigo, lluvia24, archivo, sospechosos,
// notas, sin-conexion). Las 17 secciones y sus renders siguen intactos
// porque el Archivo salta a "observaciones" y ahí se borra.
const RENDER = {
  "ultimas": renderUltimas, "atrasadas": renderAtrasadas,
  "resumen-dia": renderResumen, "observaciones": renderObservaciones,
  "ver-codigo": renderVerCodigo,
  "lluvia24": renderLluvia24, "graficas": renderGraficas,
  "sin-conexion": renderCache, "comparar": renderComparar,
  "alertas": renderAlertas, "pronostico": renderPronostico,
  "archivo": renderArchivo, "sospechosos": renderSospechosos,
  "notas": renderNotas, "records": renderRecords,
  "calendario": renderCalendario, "estadistica-mes": renderEstadisticaMes,
};
const VISTAS_NOMBRES = {
  "panel": "Panel principal",
  "ultimas": "Último dato por estación", "atrasadas": "Estaciones atrasadas",
  "resumen-dia": "Resumen del día", "observaciones": "Todas las observaciones",
  "ver-codigo": "Código y decodificado",
  "lluvia24": "Lluvia 24 h", "graficas": "Gráficas del día",
  "sin-conexion": "Sin conexión", "comparar": "Comparar estaciones",
  "alertas": "Alertas", "pronostico": "Pronóstico del día",
  "archivo": "Días y archivos", "sospechosos": "Datos sospechosos",
  "notas": "Notas",
  "records": "Récords",
  "calendario": "Calendario del mes",
  "estadistica-mes": "Estadística del mes",
};
// CAMBIO 26 (3 dic 2026, Minato): la vista actual se guarda aquí porque
// el panel de tarjetas sustituyó a la barra #panel.
let vistaActualId = "panel";
function mostrarVista(id) {
  vistaActualId = id;
  document.querySelectorAll(".vista").forEach((v) => { v.hidden = true; });
  document.querySelectorAll(".tarjeta-panel").forEach((b) => {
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
  ["obs-estacion", "g-estacion"].forEach((id) => { $(id).innerHTML = optsEst; });
  const optsHora = HORAS.map((h) => '<option value="' + h + '">' + String(h).padStart(2, "0") + ":00 UTC (" + HORA_CUBA(h) + " Cuba)</option>").join("");
  $("c-hora").innerHTML = optsHora;
  const ultHora = Math.max.apply(null, HORAS.filter((h) => {
    const hoy = new Date().getUTCHours();
    return h <= hoy;
  }).concat([12]));
  $("c-hora").value = String(ultHora);
}

// --- CAMBIO 12 (29 nov 2026, Minato): fecha de Cuba (inicio) ---
// La fecha de "hoy" es la de Cuba (America/Havana), no la UTC. De noche
// en Cuba la fecha UTC ya es el día siguiente y el admin abría en ese
// día, así que "hoy" parecía vacío. Las carpetas de datos siguen siendo
// por fecha UTC (así va el SYNOP).
function hoyCuba() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Havana",
    year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
}
function ayerCuba() {
  const h = hoyCuba();
  return new Date(new Date(h + "T12:00:00Z").getTime() - 86400000)
    .toISOString().slice(0, 10);
}
// Fecha inicial: la de hoy en Cuba si tiene datos; si no, la última
// con datos; si no hay ninguna, la de hoy en Cuba.
function fechaInicial(fechas) {
  const hoy = hoyCuba();
  if (fechas.includes(hoy)) return hoy;
  return fechas.length ? fechas[fechas.length - 1] : hoy;
}
// --- CAMBIO 12 (29 nov 2026, Minato): fecha de Cuba (fin) ---

document.addEventListener("DOMContentLoaded", async () => {
  llenarSelectsFijos();
  // Fecha inicial: la de hoy en Cuba si tiene datos (CAMBIO 12).
  await cargarDias();
  const fechas = fechasConDatos();
  fechaSel = fechaInicial(fechas);
  $("fecha").value = fechaSel;
  // La lista de observaciones arranca con los últimos 7 días.
  const hace7 = new Date(new Date(fechaSel + "T00:00:00Z").getTime() - 6 * 86400000)
    .toISOString().slice(0, 10);
  $("obs-desde").value = hace7; $("obs-hasta").value = fechaSel;

  $("fecha").addEventListener("change", async () => {
    fechaSel = $("fecha").value;
    await cargarTodo();
    mostrarVista(vistaActualId);
  });
  document.querySelectorAll(".tarjeta-panel").forEach((b) => {
    b.addEventListener("click", () => mostrarVista(b.dataset.vista));
  });
  $("sel-obs").addEventListener("change", renderVerCodigo);
  $("g-estacion").addEventListener("change", renderGraficas);
  $("c-hora").addEventListener("change", renderComparar);
  // CAMBIO 13 (29 nov 2026, Minato): ya no hay botón Buscar — cambiar
  // Desde o Hasta carga el rango solo; la estación y la hora se aplican
  // en memoria, al instante.
  ["obs-desde", "obs-hasta"].forEach((id) => {
    $(id).addEventListener("change", cargarObservaciones);
  });
  $("obs-hora").addEventListener("change", renderTablaObs);
  $("btn-obs-sel-todo").addEventListener("click", () => {
    obsFiltradas.forEach((o) => { obsSeleccion[o.id] = true; });
    renderTablaObs();
  });
  $("btn-obs-sel-nada").addEventListener("click", () => {
    obsSeleccion = {};
    renderTablaObs();
  });
  $("btn-obs-eliminar").addEventListener("click", eliminarSeleccionadas);
  $("btn-copiar-pronostico").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(textoPronostico()); $("btn-copiar-pronostico").textContent = "Copiado ✓"; }
    catch (e) { $("btn-copiar-pronostico").textContent = "No se pudo copiar"; }
    setTimeout(() => { $("btn-copiar-pronostico").textContent = "Copiar la tabla"; }, 2000);
  });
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
  // CAMBIO 27 (3 dic 2026): iconos SVG en vez de emojis (luna en claro, sol en oscuro).
  const SVG_LUNA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
  const SVG_SOL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>';
  function aplicarTema(tema) {
    document.documentElement.setAttribute("data-tema", tema);
    try { localStorage.setItem("admin_tema", tema); } catch (e) {}
    const b = $("btnTema");
    if (b) b.innerHTML = tema === "oscuro" ? SVG_SOL : SVG_LUNA;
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
  // CAMBIO 26: botón para volver al panel principal.
  const btnPanel = $("btnPanel");
  if (btnPanel) btnPanel.addEventListener("click", () => mostrarVista("panel"));
  // Botones Hoy / Ayer (diseño 7). Hoy y ayer en fecha de Cuba (CAMBIO 12).
  $("btnHoy").addEventListener("click", async () => {
    fechaSel = hoyCuba();
    $("fecha").value = fechaSel;
    await cargarTodo();
    mostrarVista("ultimas");
  });
  $("btnAyer").addEventListener("click", async () => {
    fechaSel = ayerCuba();
    $("fecha").value = fechaSel;
    await cargarTodo();
    mostrarVista("ultimas");
  });
  // Barra inferior fija (diseño 23) y botón Actualizar grande (diseño 19).
  $("bi-actualizar").addEventListener("click", async () => {
    $("bi-actualizar").textContent = "Actualizando…";
    await cargarTodo();
    mostrarVista(vistaActualId);
    $("bi-actualizar").textContent = "↻ Actualizar";
    showToast("✓ Actualizado");
  });
  $("bi-csv").addEventListener("click", descargarDiaCSV);
  $("bi-ultimas").addEventListener("click", () => mostrarVista("ultimas"));
  $("bi-obs").addEventListener("click", () => mostrarVista("observaciones"));
  // Orden de las tarjetas de último dato (diseño 25).
  $("orden-ultimas").addEventListener("change", renderUltimas);
  // Copiar código (diseño 27): un solo controlador para todos los botones.
  document.addEventListener("click", async (ev) => {
    const b = ev.target.closest("[data-copiar-id]");
    if (!b) return;
    const o = (obsLista.find((x) => x.id === b.dataset.copiarId)) || datosDia.find((x) => x.id === b.dataset.copiarId);
    if (!o) return;
    try { await navigator.clipboard.writeText(o.synop); showToast("✓ Código copiado"); }
    catch (e) { showToast("No se pudo copiar"); }
  });
  // Botón "Ver" de la lista: abre la observación en "ver-codigo".
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-ver-id]");
    if (!b) return;
    verObservacion(b.dataset.verId, b.dataset.verFecha);
  });
  $("btn-copiar-codigo").addEventListener("click", async () => {
    const o = obsSeleccionada();
    if (!o) return;
    try { await navigator.clipboard.writeText(o.synop); showToast("✓ Código copiado"); }
    catch (e) { showToast("No se pudo copiar"); }
  });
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
  function compartir(texto, asunto) {
    const t = encodeURIComponent(texto);
    return { wa: "https://wa.me/?text=" + t, mail: "mailto:?subject=" + encodeURIComponent(asunto) + "&body=" + t };
  }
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
  construirChips("obs-estacion", "chips-obs-estacion", renderTablaObs);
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
      mostrarVista(vistaActualId);
      showToast("✓ Actualizado");
    } else if (ind) ind.hidden = true;
    toqueY = null;
  });

  // Botón Actualizar: vuelve a cargar los datos de GitHub ahora mismo.
  const btnAct = $("btnActualizar");
  if (btnAct) btnAct.addEventListener("click", async () => {
    btnAct.textContent = "Actualizando…";
    await cargarTodo();
    mostrarVista(vistaActualId);
    btnAct.textContent = "↻ Actualizar";
  });
  window.addEventListener("online", () => { cargarTodo().then(() => mostrarVista(vistaActualId)); });
  window.addEventListener("offline", () => mostrarAvisoCache(true));

  await cargarTodo();
  mostrarVista("panel");
});
