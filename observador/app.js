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

/* ---------- CAMBIO 36 (14 dic 2026, Minato): GitHub no responde ----------
   Yunieski (y Lázaro): la página decía "● Con conexión" pero las
   observaciones se quedaban en pendiente. Causa: el indicador solo
   miraba navigator.onLine (si el teléfono tiene red), pero la página
   carga de github.io y las observaciones se mandan a api.github.com,
   que desde Cuba muchas veces no responde aunque el teléfono tenga
   internet. Ahora la página comprueba GitHub de verdad (comprobarGitHub)
   y el indicador dice "● GitHub no responde" cuando es ese el problema.
   Además: los envíos llevan tiempo límite (25 s) para que una conexión
   colgada no bloquee la sincronización, y con pendientes se reintenta
   sola cada 2 minutos mientras la página esté abierta. */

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
  opcion(selVis, "FALTA", "Sin dato");
  // Tabla 6 COMPLETA (95 cifras): cada opción lleva su cifra de clave.
  // La visibilidad es un valor, no un fenómeno: la niebla va en el
  // tiempo presente (ww 40-49), nunca en esta casilla (colega de
  // Henry, 28 nov 2026). El valor guardado es la CIFRA (ej. "70"),
  // no los km, para que el código sea exactamente el elegido.
  VV_TABLA.forEach((e) => opcion(selVis, e.c, e.c + " — " + e.txt));
  llenarSelect($("hNube"), H_BASE_NUBE, true);
  const selNub = $("nubTotal");
  opcion(selNub, "", "Elige…");
  opcion(selNub, "FALTA", "Sin dato");
  for (let n = 0; n <= 8; n++) opcion(selNub, String(n), n + (n === 0 ? " – Despejado" : n === 8 ? " – Cubierto" : " octas"));
  opcion(selNub, "9", "9 – Cielo invisible (niebla, etc.)");
  llenarSelect($("tendA"), TENDENCIA, true);
  opcion($("tendA"), "/", "/ – Sin dato");
  llenarSelect($("ww"), WW, true);
  llenarSelect($("w1"), W1W2, true);
  llenarSelect($("w2"), W1W2, true);
  // "Sin dato" arriba en los tiempos (Henry, 28 nov 2026)
  ["ww", "w1", "w2"].forEach((id) => {
    const s = $(id);
    const o = document.createElement("option");
    o.value = "FALTA"; o.textContent = "Sin dato";
    s.insertBefore(o, s.options[1]);
  });
  const selNh = $("nh");
  opcion(selNh, "", "Elige…");
  for (let n = 0; n <= 8; n++) opcion(selNh, String(n), n + " octas");
  opcion(selNh, "/", "/ – No se observa");
  llenarSelect($("cl"), CL, true);
  llenarSelect($("cm"), CM, true);
  llenarSelect($("ch"), CH, true);
  // La opción "Sin dato" ("/") arriba en las nubes, que es lo que más
  // se usa cuando no se ve una capa (Henry, 28 nov 2026)
  ["nh", "cl", "cm", "ch"].forEach((id) => {
    const s = $(id);
    const o = s.querySelector('option[value="/"]');
    if (o) s.insertBefore(o, s.options[1]);
  });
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
    if (id === "dirBajas" || id === "dirMedias" || id === "dirAltas")
      opcion(s, "FALTA", "Sin dato");
    // Cada rumbo lleva su punto cardinal (antes solo el 360° decía
    // que era el norte): 0°/360° N, 30° NNE, 90° E, 180° S, 270° O…
    for (let g = 0; g <= 350; g += 10) opcion(s, String(g), g + "° (" + ROSA[Math.round(g / 22.5) % 16] + ")");
    opcion(s, "360", "360° (N)");
  });
  $("cs").value = "/";
  ["dl", "dm", "dh"].forEach((id) => { $(id).value = "9"; });
  llenarSelectsIRIX();
}

/* ---------------- Identificativos de clave iR / iX ----------------
   Henry, 28 nov 2026: el iR y el iX son RELLENABLES por el observador
   y los grupos 6 y 7 DEPENDEN de ellos. "Automático" es el valor
   inicial: la página los calcula sola (derivarIRIX) según los datos
   que se llenaron. Si el observador elige un valor, ese manda y la
   página no lo sobrescribe en silencio.
   En horas principales el grupo 6 de la Sección 1 siempre va, así
   que el iR solo puede ser 0, 1 o 4 (el 2 y el 3 no se ofrecen). */
const IR_OPC = {
  "0": "0 — Lluvia en la Sección 1 y en la 3",
  "1": "1 — Lluvia solo en la Sección 1",
  "2": "2 — Lluvia solo en la Sección 3",
  "3": "3 — En ninguna: no llovió (0 mm)",
  "4": "4 — En ninguna: no hay dato de lluvia",
};
const IX_OPC = {
  "1": "1 — Grupo 7 incluido (hay tiempo que reportar)",
  "2": "2 — Grupo 7 omitido (sin fenómeno significativo)",
  "3": "3 — Grupo 7 omitido (sin dato de tiempo)",
};
const IR_TEXTO = {
  "0": "lluvia en la Sección 1 y en la 3",
  "1": "lluvia solo en la Sección 1",
  "2": "lluvia solo en la Sección 3",
  "3": "sin grupo de lluvia (no llovió)",
  "4": "sin grupo de lluvia (sin dato)",
};
const IX_TEXTO = {
  "1": "grupo 7 incluido",
  "2": "grupo 7 omitido (sin fenómeno)",
  "3": "grupo 7 omitido (sin dato)",
};
function llenarSelectsIRIX() {
  const ir = $("selIR"), ix = $("selIX");
  if (!ir || !ix) return;
  opcion(ir, "auto", "Automático (según los datos)");
  opcion(ix, "auto", "Automático (según los datos)");
  Object.keys(IX_OPC).forEach((k) => opcion(ix, k, IX_OPC[k]));
  ir.value = "auto"; ix.value = "auto";
  ultimoIRPrincipal = null;
  actualizarOpcionesIR();
}
// Opciones del iR según la hora: en principales no van el 2 ni el 3.
// Si el observador tenía elegido un valor que ya no se ofrece (porque
// cambió la hora), vuelve a "Automático". No reconstruye nada si el
// tipo de hora no cambió (se llama en cada actualizarVista).
let ultimoIRPrincipal = null;
function actualizarOpcionesIR() {
  const ir = $("selIR");
  if (!ir) return;
  const principal = esPrincipal(Number($("hora").value));
  if (principal === ultimoIRPrincipal) return;
  ultimoIRPrincipal = principal;
  const ofrecidas = principal ? ["0", "1", "4"] : ["0", "1", "2", "3", "4"];
  const actual = ir.value;
  ir.innerHTML = "";
  opcion(ir, "auto", "Automático (según los datos)");
  ofrecidas.forEach((k) => opcion(ir, k, IR_OPC[k]));
  ir.value = ofrecidas.includes(actual) ? actual : "auto";
}
// iR / iX EFECTIVOS: lo que el observador eligió, o lo calculado.
function irEfectivo(obs) {
  const v = $("selIR") ? $("selIR").value : "auto";
  return ("01234".includes(v) ? v : derivarIRIX(obs).iR);
}
function ixEfectivo(obs) {
  const v = $("selIX") ? $("selIX").value : "auto";
  return ("123".includes(v) ? v : derivarIRIX(obs).iX);
}
// Texto en vivo bajo los menús: qué grupos van y si lo decidió el
// observador o la página.
function actualizarAyudaIRIX(obs) {
  const el = $("ayudaIRIX");
  if (!el) return;
  const modoIR = (!$("selIR") || $("selIR").value === "auto") ? "automático" : "elegido por ti";
  const modoIX = (!$("selIX") || $("selIX").value === "auto") ? "automático" : "elegido por ti";
  el.textContent = "iR=" + obs.iR + " (" + modoIR + "): " + IR_TEXTO[obs.iR] +
    " · iX=" + obs.iX + " (" + modoIX + "): " + IX_TEXTO[obs.iX] + ".";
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
  let visKm = null, vv = null;
  if (visSel.value && visSel.value !== "FALTA") {
    vv = visSel.value; // la cifra de clave elegida (ej. "70")
    visKm = vvAKm(vv); // km aproximados, para mostrar y compatibilidad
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
    nota: $("nota").value.trim(),
    vientoCalma: dirViento === "calma",
    vientoDir: dirViento === "calma" || dirViento === "" ? null : Number(dirViento),
    vientoVel: num("vientoVel"),
    visKm, vv,
    h: $("hNube").value || null,
    nubTotal: ($("nubTotal").value === "" || $("nubTotal").value === "FALTA") ? null : $("nubTotal").value,
    temp: num("temp"),
    rocio: num("rocio"),
    pEst: num("pEst"),
    pMar: num("pMar"),
    tendA: $("tendA").value || null,
    tendCambio: num("tendCambio"),
    lluvia6h: num("lluvia6h"),
    lluvia6hTraza: $("lluvia6hTraza").checked,
    lluvia3h: num("lluvia3h"),
    lluvia3hTraza: $("lluvia3hTraza").checked,
    sinTiempo: $("sinFenomeno").checked,
    ww: ($("ww").value === "" || $("ww").value === "FALTA") ? null : $("ww").value,
    w1: ($("w1").value === "" || $("w1").value === "FALTA") ? null : $("w1").value,
    w2: ($("w2").value === "" || $("w2").value === "FALTA") ? null : $("w2").value,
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
    dirBajas: ($("dirBajas").value === "" || $("dirBajas").value === "FALTA") ? null : Number($("dirBajas").value),
    dirMedias: ($("dirMedias").value === "" || $("dirMedias").value === "FALTA") ? null : Number($("dirMedias").value),
    dirAltas: ($("dirAltas").value === "" || $("dirAltas").value === "FALTA") ? null : Number($("dirAltas").value),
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
    // Dato faltante (Henry, 28 nov 2026): "sin instrumento" o "no se
    // puede medir". El dato se codifica con barritas en el AAXX y
    // la observación se puede completar igual.
    faltaTemp: $("faltaTemp").checked,
    faltaRocio: $("faltaRocio").checked,
    faltaPEst: $("faltaPEst").checked,
    faltaPMar: $("faltaPMar").checked,
    faltaTendCambio: $("faltaTendCambio").checked,
    faltaVis: $("visKm").value === "FALTA",
    faltaNub: $("nubTotal").value === "FALTA",
    faltaVientoDir: $("faltaVientoDir").checked,
    faltaVientoVel: $("faltaVientoVel").checked,
    faltaLluvia6h: $("faltaLluvia6h").checked,
    faltaLluvia3h: $("faltaLluvia3h").checked,
    faltaLluvia24h: $("faltaLluvia24h").checked,
    faltaTMax: $("faltaTMax").checked,
    faltaTMin: $("faltaTMin").checked,
    faltaCambio24h: $("faltaCambio24h").checked,
    faltaWw: $("ww").value === "FALTA",
    faltaW1: $("w1").value === "FALTA",
    faltaW2: $("w2").value === "FALTA",
    faltaDirBajas: $("dirBajas").value === "FALTA",
    faltaDirMedias: $("dirMedias").value === "FALTA",
    faltaDirAltas: $("dirAltas").value === "FALTA",
    capas,
  };
  // Si falta la dirección o la velocidad, no puede ser calma: el
  // faltante manda (no es una dependencia entre variables, es que
  // "calma" y "falta el dato" no pueden ser las dos a la vez).
  if (obs.faltaVientoDir || obs.faltaVientoVel) obs.vientoCalma = false;
  // Si la casilla dice que el dato falta, el valor no vale aunque el
  // observador lo haya escrito (no puede ser las dos cosas a la vez).
  if (obs.faltaTemp) obs.temp = null;
  if (obs.faltaRocio) obs.rocio = null;
  if (obs.faltaPEst) obs.pEst = null;
  if (obs.faltaPMar) obs.pMar = null;
  if (obs.faltaTendCambio) obs.tendCambio = null;
  if (obs.faltaVientoDir) obs.vientoDir = null;
  if (obs.faltaVientoVel) obs.vientoVel = null;
  if (obs.faltaLluvia6h) { obs.lluvia6h = null; obs.lluvia6hTraza = false; }
  if (obs.faltaLluvia3h) { obs.lluvia3h = null; obs.lluvia3hTraza = false; }
  if (obs.faltaLluvia24h) { obs.lluvia24h = null; obs.lluvia24hTraza = false; }
  if (obs.faltaTMax) obs.tMax = null;
  if (obs.faltaTMin) obs.tMin = null;
  if (obs.faltaCambio24h) obs.cambio24h = null;
  if (obs.faltaVis) obs.visKm = null;
  if (obs.faltaNub) obs.nubTotal = null;
  if (obs.faltaWw) obs.ww = null;
  if (obs.faltaW1) obs.w1 = null;
  if (obs.faltaW2) obs.w2 = null;
  if (obs.faltaDirBajas) obs.dirBajas = null;
  if (obs.faltaDirMedias) obs.dirMedias = null;
  if (obs.faltaDirAltas) obs.dirAltas = null;
  // Identificativos de clave (Henry, 28 nov 2026): el observador los
  // rellena; si están en "Automático", valen lo calculado. Se guardan
  // el valor EFECTIVO (iR/iX) y el modo (auto/manual) para que la
  // página del admin y "Copiar la anterior" los respeten.
  const auto = derivarIRIX(obs);
  const selIR = $("selIR") ? $("selIR").value : "auto";
  const selIX = $("selIX") ? $("selIX").value : "auto";
  obs.iRModo = (selIR === "auto") ? "auto" : "manual";
  obs.iXModo = (selIX === "auto") ? "auto" : "manual";
  obs.iR = (selIR === "auto") ? auto.iR : selIR;
  obs.iX = (selIX === "auto") ? auto.iX : selIX;
  return obs;
}

/* ---------------- Grupos que dependen del iR y el iX ----------------
   Henry, 28 nov 2026: si el observador ELIGE el iR o el iX a mano y un
   grupo queda omitido, sus casillas desaparecen del panel; si el grupo
   va, aparecen. En "Automático" todo queda visible: la derivación
   necesita los datos (esconder una casilla impediría llenarla y la
   derivación no podría verla). Los valores de las casillas escondidas
   NO se borran: si el observador vuelve a elegir otro valor, reaparecen
   como estaban; el generador ya los excluye del código según el iR/iX
   efectivo y avisa en ámbar si un dato lleno se queda fuera.
   OJO (FM-12, §3.2.2.1 tabla 4): el iX solo manda en el grupo
   7wwW1W2 (tiempo presente y pasado). La lluvia de 24 h (grupo 7 de
   la Sección 3, §4.15) NO depende del iX: va siempre que llovió en
   las últimas 24 h, aunque ahora no haya fenómeno; por eso su casilla
   nunca se esconde. */
function actualizarGruposIRIX() {
  const ir = $("selIR") ? $("selIR").value : "auto";
  const ix = $("selIX") ? $("selIX").value : "auto";
  const manualIR = "01234".includes(ir) ? ir : null;
  const manualIX = "123".includes(ix) ? ix : null;
  const b6h = $("bloque-lluvia6h");
  const b3h = $("bloque-lluvia3h");
  const bT = $("bloque-tiempo");
  // Lluvia 6 h (grupo 6 Sec1): va con iR 0 o 1 (tabla 3).
  if (b6h) b6h.hidden = manualIR != null && ["2", "3", "4"].includes(manualIR);
  // Lluvia 3 h (grupo 6 Sec3): va con iR 0 o 2 (tabla 3).
  if (b3h) b3h.hidden = manualIR != null && ["1", "3", "4"].includes(manualIR);
  // Tiempo presente/pasado (grupo 7wwW1W2): va solo con iX=1 (tabla 4).
  if (bT) bT.hidden = manualIX != null && manualIX !== "1";
}

/* ---------------- Vista según la hora ---------------- */
function actualizarSecciones() {
  const hora = Number($("hora").value);
  // La Sección 3 se llena en TODAS las horas (Henry, 27 nov 2026):
  // ya no se esconde en las intermedias. La evaporación sí sigue
  // solo a las 12 UTC, por decisión nacional (28 nov 2026).
  $("fila-evap").style.display = hora === 12 ? "" : "none";
  // La máxima y la mínima solo van en las horas principales (00, 06,
  // 12, 18): en las intermedias las casillas ni aparecen (Henry, 28 nov
  // 2026). Los valores que hubiera no se borran: reaparecen si se
  // vuelve a una hora principal.
  $("fila-tmax-tmin").style.display = esPrincipal(hora) ? "" : "none";
  const mes = $("fecha").value ? Number($("fecha").value.slice(5, 7)) : new Date().getUTCMonth() + 1;
  const temporada = enTemporadaCiclonica(mes);
  $("bloque-grupo0").style.display = temporada ? "" : "none";
  $("bloque-grupo56").style.display = temporada ? "none" : "";
  $("bloque-ww").style.display = $("sinFenomeno").checked ? "none" : "";
  $("bloque-g57").hidden = !$("tieneG57").checked;
  $("bloque-g1").hidden = !$("tieneG1").checked;
  $("bloque-g2").hidden = !$("tieneG2").checked;
  // Las opciones del iR dependen de la hora (en principales no van
  // el 2 ni el 3); si la hora cambió, se reconstruyen.
  actualizarOpcionesIR();
  // Las casillas de los grupos omitidos por el iR/iX elegido a mano
  // se esconden (Henry, 28 nov 2026).
  actualizarGruposIRIX();
}

/* ---------------- Dato faltante: cada casilla desactiva SU campo -------
   Henry, 28 nov 2026 (corrección): NO hay dependencias entre variables.
   Cada casilla "Falta el dato" solo desactiva su propio campo: falta
   la temperatura NO marca el rocío, falta la presión en la estación
   NO marca la del nivel del mar, y la dirección y la velocidad del
   viento (y cada lluvia) se marcan por separado. La única excepción
   es "Calma": si falta la dirección o la velocidad, "Calma" no vale
   (el faltante manda) y su opción se desactiva. */
/* ---------------- Botón "No llovió en 24 horas" ----------------
   Henry, 28 nov 2026: la lluvia de 24 h no siempre existe y la casilla
   siempre está ahí; si el observador la deja en blanco no se sabe si
   fue que no llovió o que no la midió. El botón lo dice explícito:
   pone 0 mm y desactiva la casilla y la traza. Con 0 el grupo 7R24 no
   va en el código (igual que con el 0 escrito a mano). Si marca
   "Falta el dato" el botón se apaga: falta manda. Un 0 escrito a mano
   también enciende el botón: 0 es 0, venga de donde venga. */
function noLlovio24hActivo() {
  const b = $("btnNoLlovio24h");
  return !!(b && b.classList.contains("activo"));
}
function actualizarBotonNoLlovio24h() {
  const b = $("btnNoLlovio24h");
  if (!b) return;
  const activo = !$("faltaLluvia24h").checked && !$("lluvia24hTraza").checked &&
    $("lluvia24h").value !== "" && Number($("lluvia24h").value) === 0;
  b.classList.toggle("activo", activo);
}
function pulsarNoLlovio24h() {
  const b = $("btnNoLlovio24h");
  if (!b) return;
  if (b.classList.contains("activo")) {
    $("lluvia24h").value = "";
  } else {
    $("faltaLluvia24h").checked = false;
    $("lluvia24hTraza").checked = false;
    $("lluvia24h").value = "0";
  }
  aplicarFaltaDato();
  actualizarVista();
}

function aplicarFaltaDato() {
  actualizarBotonNoLlovio24h();
  $("temp").disabled = $("faltaTemp").checked;
  $("rocio").disabled = $("faltaRocio").checked;
  $("pEst").disabled = $("faltaPEst").checked;
  $("pMar").disabled = $("faltaPMar").checked;
  $("tendCambio").disabled = $("faltaTendCambio").checked;
  $("vientoDir").disabled = $("faltaVientoDir").checked;
  $("vientoVel").disabled = $("faltaVientoVel").checked;
  const faltaViento = $("faltaVientoDir").checked || $("faltaVientoVel").checked;
  const optCalma = $("vientoDir").querySelector('option[value="calma"]');
  if (optCalma) optCalma.disabled = faltaViento;
  $("lluvia6h").disabled = $("faltaLluvia6h").checked;
  $("lluvia6hTraza").disabled = $("faltaLluvia6h").checked;
  $("lluvia3h").disabled = $("faltaLluvia3h").checked;
  $("lluvia3hTraza").disabled = $("faltaLluvia3h").checked;
  $("lluvia24h").disabled = $("faltaLluvia24h").checked || noLlovio24hActivo();
  $("lluvia24hTraza").disabled = $("faltaLluvia24h").checked || noLlovio24hActivo();
  $("ayudaPluviometro").style.display =
    ($("faltaLluvia6h").checked || $("faltaLluvia3h").checked || $("faltaLluvia24h").checked) ? "" : "none";
  $("tMax").disabled = $("faltaTMax").checked;
  $("tMin").disabled = $("faltaTMin").checked;
  $("cambio24h").disabled = $("faltaCambio24h").checked;
}

/* ---------------- Progreso, resumen y colores ----------------
   Campos que cuentan para la barra "X de Y datos listos": los que
   la validación exige (según la hora y la temporada ciclónica).
   Un campo cuenta como listo si tiene valor O si se marcó como
   dato faltante (el observador decidió algo: no se queda en blanco
   por descuido). La lluvia y la evaporación no cuentan: son
   opcionales y la validación no las exige. */
function camposProgreso(obs) {
  const principal = esPrincipal(obs.hora);
  // Con iX rellenado a mano en 2 o 3 el grupo 7 se omite y sus casillas
  // se esconden: el tiempo cuenta como listo (no hay nada que llenar).
  const grupo7Omitido = obs.iXModo === "manual" && obs.iX !== "1";
  const lista = [
    { id: "temp", listo: obs.temp != null, falta: !!obs.faltaTemp },
    { id: "rocio", listo: obs.rocio != null, falta: !!obs.faltaRocio },
    { id: "pEst", listo: obs.pEst != null, falta: !!obs.faltaPEst },
    { id: "pMar", listo: obs.pMar != null, falta: !!obs.faltaPMar },
    { id: "tendA", listo: obs.tendA != null && obs.tendA !== "", falta: obs.tendA === "/" },
    { id: "tendCambio", listo: obs.tendCambio != null, falta: !!obs.faltaTendCambio },
    { id: "visKm", listo: obs.vv != null || obs.visKm != null || obs.vvEspecial != null, falta: !!obs.faltaVis },
    { id: "hNube", listo: obs.h != null && obs.h !== "", falta: obs.h === "/" },
    { id: "nubTotal", listo: obs.nubTotal != null && obs.nubTotal !== "", falta: !!obs.faltaNub },
    { id: "vientoDir", listo: obs.vientoCalma || obs.vientoDir != null, falta: !!obs.faltaVientoDir },
    { id: "vientoVel", listo: obs.vientoCalma || obs.vientoVel != null, falta: !!obs.faltaVientoVel },
    { id: "ww", listo: obs.sinTiempo || obs.ww != null || grupo7Omitido, falta: !!obs.faltaWw || !!obs.sinTiempo },
    { id: "w1", listo: obs.sinTiempo || obs.w1 != null || grupo7Omitido, falta: !!obs.faltaW1 || !!obs.sinTiempo },
    { id: "w2", listo: obs.sinTiempo || obs.w2 != null || grupo7Omitido, falta: !!obs.faltaW2 || !!obs.sinTiempo },
    { id: "nh", listo: obs.nh != null && obs.nh !== "", falta: obs.nh === "/" },
    { id: "cl", listo: obs.cl != null && obs.cl !== "", falta: obs.cl === "/" },
    { id: "cm", listo: obs.cm != null && obs.cm !== "", falta: obs.cm === "/" },
    { id: "ch", listo: obs.ch != null && obs.ch !== "", falta: obs.ch === "/" },
    { id: "sueloE", listo: obs.sueloE != null && obs.sueloE !== "", falta: false },
  ];
  if (principal) {
    lista.push(
      { id: "tMax", listo: obs.tMax != null, falta: !!obs.faltaTMax },
      { id: "tMin", listo: obs.tMin != null, falta: !!obs.faltaTMin },
      { id: "cambio24h", listo: obs.cambio24h != null, falta: !!obs.faltaCambio24h },
    );
  }
  // (CAMBIO 23: las direcciones del 56 ya no cuentan en el progreso:
  // el grupo es opcional y sin ellas la observación está lista igual.)
  return lista;
}
// Resumen en una línea antes de guardar ("24,1 °C · viento NE
// 12 km/h · sin lluvia") para revisar de un vistazo.
function actualizarResumen(obs) {
  const coma = (v, d) => String(d == null ? v : v.toFixed(d)).replace(".", ",");
  const partes = [];
  if (obs.faltaTemp) partes.push("temperatura sin dato");
  else if (obs.temp != null) partes.push(coma(obs.temp, 1) + " °C");
  if (obs.faltaVientoDir && obs.faltaVientoVel) partes.push("viento sin dato");
  else if (obs.faltaVientoDir) partes.push("dirección del viento sin dato");
  else if (obs.faltaVientoVel) partes.push("velocidad del viento sin dato");
  else if (obs.vientoCalma) partes.push("viento en calma");
  else if (obs.vientoDir != null && obs.vientoVel != null) {
    const rosa = ROSA[Math.round(Number(obs.vientoDir) / 22.5) % 16];
    partes.push("viento " + rosa + " " + Math.round(Number(obs.vientoVel) * 3.6) + " km/h");
  }
  else if (obs.vientoDir != null) {
    const rosa = ROSA[Math.round(Number(obs.vientoDir) / 22.5) % 16];
    partes.push("viento " + rosa + " (velocidad sin dato)");
  }
  else if (obs.vientoVel != null) {
    partes.push("viento " + Math.round(Number(obs.vientoVel) * 3.6) + " km/h (dirección sin dato)");
  }
  if (obs.faltaLluvia6h) partes.push("lluvia sin dato");
  else if (obs.lluvia6hTraza) partes.push("lluvia traza");
  else if (obs.lluvia6h != null) partes.push(obs.lluvia6h === 0 ? "sin lluvia" : "lluvia " + coma(obs.lluvia6h) + " mm");
  if (obs.faltaPEst) partes.push("presión sin dato");
  else if (obs.pEst != null) partes.push(coma(obs.pEst, 1) + " hPa");
  $("resumenPrevio").textContent = partes.length ? partes.join(" · ") : "—";
}
function actualizarHoraGrande() {
  const h = Number($("hora").value) || 0;
  const hh = String(h).padStart(2, "0");
  $("horaGrande").textContent = "🕐 " + hh + ":00 UTC · " + HORA_CUBA[h] + " en Cuba";
}
function actualizarEstacionGrande() {
  const cod = $("estacion").value;
  const est = ESTACIONES.find((e) => e.codigo === cod);
  $("estacionGrande").textContent = est
    ? "📍 " + est.nombre + (est.municipio && est.municipio !== "—" ? " · " + est.municipio : "")
    : "📍 Elige la estación";
}
/* En modo experto, el letrero de arriba sigue a la estación que se
   escribe en el código (Henry, 29 nov 2026): el formulario queda en
   Paso Real, pero si el código dice 78313, arriba dice Isabel Rubio.
   Solo es el letrero: NO toca la estación guardada del formulario
   (al volver al formulario, el letrero vuelve a la de siempre). */
function actualizarEstacionGrandeExperto(cod) {
  const el = $("estacionGrande");
  if (!el) return;
  if (cod) {
    const est = ESTACIONES.find((e) => e.codigo === cod);
    if (est) {
      el.textContent = "📍 " + est.nombre + (est.municipio && est.municipio !== "—" ? " · " + est.municipio : "");
      return;
    }
  }
  if ($("estacion")) actualizarEstacionGrande();
}
// Temperatura y rocío con número grande y color según el valor
// absoluto (frío azul, cálido naranja, muy cálido rojo); los
// negativos (cambios de presión) se ven en naranja.
function colorearTemps() {
  const pintar = (id) => {
    const el = $(id);
    if (!el) return;
    const v = Number(el.value);
    el.classList.remove("temp-frio", "temp-calido", "temp-caliente", "negativo");
    if (el.value === "" || el.value === "-" || isNaN(v)) return;
    if (v < 18) el.classList.add("temp-frio");
    else if (v > 32) el.classList.add("temp-caliente");
    else if (v > 26) el.classList.add("temp-calido");
    if (v < 0) el.classList.add("negativo");
  };
  ["temp", "rocio", "tMax", "tMin"].forEach(pintar);
  ["tendCambio", "cambio24h"].forEach((id) => {
    const el = $(id);
    if (!el) return;
    el.classList.toggle("negativo", el.value !== "" && el.value !== "-" && Number(el.value) < 0);
  });
}
/* ---------------- Código en vivo + validación ---------------- */
let ultimoCodigoValido = "";
function actualizarVista() {
  actualizarSecciones();
  aplicarFaltaDato();
  const obs = leerFormulario();
  const errores = validar(obs);
  // (CAMBIO 23: el grupo 56 es opcional — después del 333, si no hay
  // dato el grupo no se pone, así que su ausencia ya no es un error.
  // Antes estas tres líneas lo exigían y el observador no podía
  // guardar sin las direcciones.)
  if (obs.g57 && (!obs.g57C || !obs.g57Da || !obs.g57Ec))
    errores.push("Falta: completa el tipo, la dirección y la altura de la nube (grupo 57).");
  if (obs.sec5g1 && (obs.sec5DirBajas == null || !obs.sec5VelBajas))
    errores.push("Falta: dirección y velocidad de las nubes bajas (grupo 1 de la Sección 5).");
  if (obs.sec5g2 && (obs.sec5DirMedias == null || obs.sec5DirAltas == null))
    errores.push("Falta: dirección de las nubes medias y altas (grupo 2 de la Sección 5).");
  // Barra de progreso y marcado en ámbar de los campos vacíos
  const campos = camposProgreso(obs);
  const listos = campos.filter((c) => c.listo || c.falta).length;
  const total = campos.length;
  const txtProgreso = $("progresoTexto");
  txtProgreso.textContent = listos === total
    ? "✓ Lista para guardar (" + total + " de " + total + " datos)"
    : listos + " de " + total + " datos listos";
  txtProgreso.classList.toggle("completo", listos === total);
  $("progresoRelleno").style.width = (total ? Math.round(listos / total * 100) : 0) + "%";
  campos.forEach((c) => {
    const el = $(c.id);
    if (el) el.classList.toggle("campo-vacio", !c.listo && !c.falta);
  });
  // Resumen en una línea, hora grande, estación grande y colores
  actualizarResumen(obs);
  actualizarHoraGrande();
  actualizarEstacionGrande();
  colorearTemps();
  // Texto en vivo de iR/iX (qué grupos van y quién lo decidió).
  actualizarAyudaIRIX(obs);
  const divErr = $("errores");
  // El código se muestra SIEMPRE en la barra fija, aunque falten datos
  // (Henry, 28 nov 2026): la barra se va llenando en vivo; lo que falta
  // va con /// y la lista de errores dice qué falta. Solo hace falta
  // estación, fecha y hora para armar el encabezado; sin eso la barra
  // queda vacía con su texto de ayuda.
  const puedeArmar = obs.estacion !== "" && obs.fecha !== "" && obs.hora != null && !isNaN(obs.hora);
  let r = null;
  let errGen = null;
  if (puedeArmar) {
    try {
      r = generarSynop(obs);
      if (errores.length === 0) ultimoCodigoValido = r.synop;
      $("codigoAAXX").value = r.synop;
      // Ver siempre lo último que se va agregando.
      const ta = $("codigoAAXX");
      ta.scrollTop = ta.scrollHeight;
    } catch (e) {
      errGen = e;
      $("codigoAAXX").value = "";
    }
  } else {
    $("codigoAAXX").value = "";
  }
  if (errores.length === 0 && r) {
    let html = '<p class="ok">✓ El código está completo y bien formado.</p>';
    if (r.advertencias && r.advertencias.length)
      html += r.advertencias.map((a) => '<p class="aviso">⚠️ ' + a + "</p>").join("");
    divErr.innerHTML = html;
  } else if (errores.length === 0) {
    divErr.innerHTML = "<p>No se pudo armar el código: " + (errGen ? errGen.message : "falta la estación, la fecha o la hora") + "</p>";
  } else {
    // Lista larga fuera: solo un contador discreto y la lista plegada
    divErr.innerHTML =
      '<details><summary>⚠️ Faltan ' + errores.length + ' dato(s) — toca para ver cuáles</summary>' +
      errores.map((e) => "<p>• " + e + "</p>").join("") + "</details>";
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
      if (!el.id) return;
      // Los campos del modo experto tienen su propio borrador
      // (CLAVE_BORRADOR_EXPERTO): no se mezclan con el del formulario.
      if (CAMPOS_EXPERTO.includes(el.id)) return;
      datos[el.id] = el.type === "checkbox" ? el.checked : el.value;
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
    // Los campos del modo experto no viven en este borrador (tienen el
    // suyo: CLAVE_BORRADOR_EXPERTO).
    if (CAMPOS_EXPERTO.includes(id)) return;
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
  // Confirmación grande (Henry, 28 nov 2026): en vez de una línea chica
  const est = ESTACIONES.find((e) => e.codigo === obs.estacion);
  $("confirmacionTitulo").textContent = "✓ Guardada · " + String(obs.hora).padStart(2, "0") + ":00 UTC";
  $("confirmacionDetalle").innerHTML = (est ? est.nombre : obs.estacion) + " · " + obs.fecha +
    " · pendiente de envío<br><code>" + r.synop.split("\n").join(" ") + "</code>";
  $("confirmacion").hidden = false;
  $("confirmacion").scrollIntoView({ behavior: "smooth", block: "center" });
  $("btnSincronizar").textContent = "Sincronizar ahora";
  $("mensajeEstado").textContent = "";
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
/* fetch con tiempo límite: sin esto, una conexión colgada a
   api.github.com se queda esperando para siempre y la sincronización
   queda bloqueada (sincronizando=true) hasta cerrar la página. */
function fetchConTiempo(url, opciones, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  const opciones2 = Object.assign({}, opciones || {}, { signal: ctrl.signal });
  return fetch(url, opciones2).finally(() => clearTimeout(t));
}

/* ¿Responde GitHub de verdad? Un GET pequeño al repositorio (público,
   no necesita la clave). navigator.onLine solo dice si el teléfono
   tiene red: no basta, porque la página carga de github.io y el envío
   va a api.github.com, que es otra dirección y a veces no responde. */
let githubResponde = null; // null = aún no comprobado
async function comprobarGitHub() {
  try {
    const r = await fetchConTiempo(
      GH_API + "/repos/" + GH_OWNER + "/" + GH_REPO, {}, 8000);
    githubResponde = r.ok || r.status === 404;
  } catch (e) {
    githubResponde = false;
  }
  actualizarConexion();
  return githubResponde;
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
  const existe = await fetchConTiempo(url, { headers: ghCabeceras() }, 25000);
  if (existe.status === 404) {
    const r = await fetchConTiempo(url, {
      method: "PUT", headers: ghCabeceras(),
      body: JSON.stringify({
        message: "Observación " + rec.estacion + " " + rec.fecha + " " +
          String(rec.hora_utc).padStart(2, "0") + ":00 UTC",
        content: aBase64(contenido),
      }),
    }, 25000);
    if (!r.ok) throw new Error("GitHub devolvió " + r.status);
    return "enviada";
  }
  if (!existe.ok) throw new Error("GitHub devolvió " + existe.status);
  const j = await existe.json();
  const actual = j.content ? deBase64(j.content) : "";
  if (actual === contenido) return "ya";
  const r = await fetchConTiempo(url, {
    method: "PUT", headers: ghCabeceras(),
    body: JSON.stringify({
      message: "Corrección " + rec.estacion + " " + rec.fecha + " " +
        String(rec.hora_utc).padStart(2, "0") + ":00 UTC",
      content: aBase64(contenido), sha: j.sha,
    }),
  }, 25000);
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
    let enviadas = 0, ya = 0, fallos = 0, errorToken = false, tardo = false;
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
        if (/abort/i.test(e.name || "")) tardo = true;
        fallos++; break;
      }
    }
    const partes = [];
    if (enviadas) partes.push("✓ " + enviadas + " observación(es) enviada(s) a GitHub.");
    if (ya) partes.push(ya + " ya estaba(n) en GitHub.");
    if (fallos) {
      if (errorToken) partes.push("La clave de GitHub no vale o no tiene permiso. Revisa la clave en 'Clave de GitHub' abajo (debe ser una llave fina, solo repo Observaciones-pinar, Contents en lectura y escritura).");
      else if (tardo) partes.push("GitHub tardó demasiado en responder: las pendientes quedan guardadas en el teléfono. Se reintentará solo cada 2 minutos mientras la página esté abierta, o toca Sincronizar ahora.");
      else partes.push("GitHub no responde (el teléfono sí tiene internet, pero GitHub no contesta): las pendientes quedan guardadas en el teléfono. Se reintentará solo cada 2 minutos mientras la página esté abierta, o toca Sincronizar ahora. Si urge, usa 'Respaldo para WhatsApp'.");
      // El fallo era de GitHub: actualizar el indicador para que diga
      // la verdad en vez de "Con conexión".
      comprobarGitHub();
    }
    if (partes.length) $("mensajeEstado").textContent = partes.join(" ");
    await refrescarLista();
    // Al sincronizar, el botón dice la hora del envío (Henry, 28 nov 2026),
    // solo si no queda ninguna pendiente. Si quedan, vuelve a decir
    // "Sincronizar ahora". La hora es la real de Cuba (UTC-4): la VM va
    // una hora por detrás, así que se calcula desde UTC, no desde el
    // reloj local de la VM.
    const quedan = await dbPendientes();
    if (!quedan.length && (enviadas || ya)) {
      const cuba = new Date(Date.now() - 4 * 3600000);
      const hhmm = String(cuba.getUTCHours()).padStart(2, "0") + ":" + String(cuba.getUTCMinutes()).padStart(2, "0");
      $("btnSincronizar").textContent = "✓ Enviada a las " + hhmm;
    } else if (quedan.length) {
      $("btnSincronizar").textContent = "Sincronizar ahora";
    }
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

/* ---------------- Modo experto: escribir el código AAXX a mano --------
   Henry, 29 nov 2026: el observador experto se sabe los códigos de
   memoria y escribe el AAXX directamente, sin el formulario. Todo vive
   en la MISMA página (no una página aparte): así comparte la clave de
   GitHub, las pendientes, el sincronizar, el tema y la estación
   guardada, sin duplicar nada, y se cambia de modo sin perder el
   borrador. Un botón arriba ("Formulario | Experto") cambia toda la
   pantalla; el modo se recuerda en este teléfono.
   La revisión la hace revisarExperto() (synop.js) con las MISMAS reglas
   del panel: el mismo decodificador, el mismo validar() y el mismo
   generador. La caja se pone azul si está bien, roja si hay errores y
   ámbar si falta algo o hay avisos. Solo se puede guardar en azul o
   ámbar. Lo que se guarda es el código REGENERADO (según las reglas),
   no el texto tal cual: si el experto escribió algo que las reglas
   cambian (orden, máx/mín fuera de hora, iX=2 con grupo 7...), el aviso
   se lo dice antes de guardar.
   El borrador experto es APARTE del borrador del formulario
   (CLAVE_BORRADOR_EXPERTO): así "Limpiar todo" del formulario no borra
   el código que el experto lleva escrito, ni al revés. */
const CLAVE_MODO = "synop_modo";
const CLAVE_BORRADOR_EXPERTO = "synop_borrador_experto";
const CAMPOS_EXPERTO = ["codigoExperto", "fechaExperto", "notaExperto"];
function modoActual() {
  return document.body.dataset.modo === "experto" ? "experto" : "formulario";
}
function cambiarModo(modo) {
  const m = modo === "experto" ? "experto" : "formulario";
  document.body.dataset.modo = m;
  try { localStorage.setItem(CLAVE_MODO, m); } catch (e) {}
  const bf = $("btnModoFormulario"), be = $("btnModoExperto");
  if (bf) bf.classList.toggle("activo", m === "formulario");
  if (be) be.classList.toggle("activo", m === "experto");
  if (m === "experto") {
    if (!$("fechaExperto").value) $("fechaExperto").value = new Date().toISOString().slice(0, 10);
    restaurarBorradorExperto();
    actualizarExperto();
    window.scrollTo({ top: 0, behavior: "smooth" });
  } else {
    actualizarVista();
  }
}
/* La caja experta: colores y mensajes según la revisión en vivo. */
function actualizarExperto() {
  const ta = $("codigoExperto");
  if (!ta) return;
  const res = revisarExperto(ta.value, $("fechaExperto").value);
  // El letrero de arriba sigue a la estación del código.
  actualizarEstacionGrandeExperto(res.estacion);
  ta.classList.remove("estado-bien", "estado-error", "estado-aviso");
  // Con errores en vivo el cuadro se pone rojo aunque el código
  // todavía esté incompleto (CAMBIO 17).
  if (res.errores.length) ta.classList.add("estado-error");
  else if (res.estado === "bien") ta.classList.add("estado-bien");
  else if (res.estado === "aviso") ta.classList.add("estado-aviso");
  const ayuda = $("ayudaExperto");
  if (ayuda) {
    ayuda.textContent =
      res.estado === "vacio" ? "Escribe el código AAXX completo, como lo sabes de memoria. Empieza por AAXX, el día y la hora." :
      res.estado === "incompleto" ? (res.errores.length ? "Hay " + res.errores.length + " error(es): arréglalos. Te falta: " + res.faltan.join(", ") + "." : "Te falta: " + res.faltan.join(", ") + ".") :
      res.estado === "error" ? "Hay " + res.errores.length + " error(es): arréglalos para poder guardar." :
      res.estado === "aviso" ? "El código se lee, pero revisa los avisos de abajo." :
      "✓ El código está bien.";
  }
  const divErr = $("erroresExperto");
  if (divErr) {
    let html = "";
    if (res.estado === "error") html = res.errores.map((e) => "<p>• " + e + "</p>").join("");
    else if (res.estado === "aviso") html = '<p class="ok">✓ El código se lee.</p>' + res.avisos.map((a) => '<p class="aviso">⚠️ ' + a + "</p>").join("");
    else if (res.estado === "bien") html = '<p class="ok">✓ El código está completo y bien formado.</p>';
    else if (res.estado === "incompleto") html = res.errores.map((e) => "<p>• " + e + "</p>").join("") + res.avisos.map((a) => '<p class="aviso">⚠️ ' + a + "</p>").join("") + res.faltan.map((f) => "<p>• Falta " + f + ".</p>").join("");
    divErr.innerHTML = html;
  }
  const lec = $("lecturaExperto");
  if (lec) {
    if (res.lectura && res.lectura.length && res.decodificado) {
      lec.innerHTML = "<h3>Lo que dice el código</h3>" +
        "<p><strong>" + ($("fechaExperto").value || "") + " · " + res.decodificado.hora + ":00 UTC</strong></p>" +
        res.lectura.map((l) => "<p>• " + l + "</p>").join("");
      lec.hidden = false;
    } else { lec.innerHTML = ""; lec.hidden = true; }
  }
  const reg = $("regeneradoExperto");
  if (reg) {
    if (res.regenerado && res.diferencias.length) {
      reg.innerHTML = "Según las reglas, el código que se guarda es:<br><code>" +
        res.regenerado.split("\n").join(" ") + "</code>";
      reg.hidden = false;
    } else { reg.innerHTML = ""; reg.hidden = true; }
  }
  const btn = $("btnGuardarExperto");
  if (btn) btn.disabled = !(res.estado === "bien" || res.estado === "aviso");
}
let temporizadorExperto = null;
function programarRevisionExperto() {
  clearTimeout(temporizadorExperto);
  temporizadorExperto = setTimeout(() => { actualizarExperto(); guardarBorradorExperto(); }, 250);
}
/* Borrador experto aparte (ver el comentario de arriba). */
let temporizadorBorradorExperto = null;
function guardarBorradorExperto() {
  clearTimeout(temporizadorBorradorExperto);
  temporizadorBorradorExperto = setTimeout(() => {
    try {
      localStorage.setItem(CLAVE_BORRADOR_EXPERTO, JSON.stringify({
        texto: $("codigoExperto").value,
        fecha: $("fechaExperto").value,
        nota: $("notaExperto").value,
      }));
    } catch (e) { /* sin espacio */ }
  }, 300);
}
function restaurarBorradorExperto() {
  let datos = null;
  try { datos = JSON.parse(localStorage.getItem(CLAVE_BORRADOR_EXPERTO) || "null"); } catch (e) {}
  if (!datos) return false;
  if (!$("codigoExperto").value && datos.texto) $("codigoExperto").value = datos.texto;
  if (!$("fechaExperto").value && datos.fecha) $("fechaExperto").value = datos.fecha;
  if (!$("notaExperto").value && datos.nota) $("notaExperto").value = datos.nota;
  return true;
}
/* Guardar desde el modo experto: mismo archivo, misma sincronización
   que el formulario (dbGuardar + sincronizar). El synop guardado es el
   REGENERADO (según las reglas); los avisos ya se lo dijeron antes. */
async function guardarExperto() {
  const res = revisarExperto($("codigoExperto").value, $("fechaExperto").value);
  if (res.estado !== "bien" && res.estado !== "aviso") {
    $("mensajeExperto").textContent = "Revisa los errores de arriba antes de guardar.";
    return;
  }
  const obs = res.obs;
  obs.nota = $("notaExperto").value.trim();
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
  $("codigoExperto").value = "";
  $("notaExperto").value = "";
  guardarBorradorExperto();
  const est = ESTACIONES.find((e) => e.codigo === obs.estacion);
  $("confirmacionTitulo").textContent = "✓ Guardada · " + String(obs.hora).padStart(2, "0") + ":00 UTC";
  $("confirmacionDetalle").innerHTML = (est ? est.nombre : obs.estacion) + " · " + obs.fecha +
    " · pendiente de envío<br><code>" + r.synop.split("\n").join(" ") + "</code>";
  $("confirmacion").hidden = false;
  $("confirmacion").scrollIntoView({ behavior: "smooth", block: "center" });
  $("btnSincronizar").textContent = "Sincronizar ahora";
  $("mensajeEstado").textContent = "";
  $("mensajeExperto").textContent = "";
  await refrescarLista();
  actualizarExperto();
  sincronizar();
}
/* Cargar la anterior en la caja experta: el mismo "último dato" que el
   formulario (la pendiente más reciente, o la última enviada). El
   experto la edita para la hora siguiente. */
async function cargarAnteriorExperto() {
  let d = null, etiqueta = "";
  try {
    const todas = await dbTodos();
    if (todas.length) {
      todas.sort((a, b) => (a.fecha + String(a.hora_utc).padStart(2, "0")) < (b.fecha + String(b.hora_utc).padStart(2, "0")) ? 1 : -1);
      d = todas[0].datos;
      etiqueta = todas[0].fecha + " " + String(todas[0].hora_utc).padStart(2, "0") + ":00 UTC";
    }
  } catch (e) { d = null; }
  if (!d) {
    try {
      const u = JSON.parse(localStorage.getItem(CLAVE_ULTIMA) || "null");
      if (u) { d = u; etiqueta = "la última enviada"; }
    } catch (e) {}
  }
  if (!d) {
    $("mensajeExperto").textContent = "Todavía no hay ninguna observación guardada en este teléfono.";
    return;
  }
  const r = generarSynop(d);
  $("codigoExperto").value = r.synop;
  $("fechaExperto").value = d.fecha;
  $("notaExperto").value = d.nota || "";
  $("mensajeExperto").textContent = "Cargada la observación de " + etiqueta + ": edítala para la hora siguiente.";
  actualizarExperto();
  guardarBorradorExperto();
  $("codigoExperto").focus();
}
/* Plantilla: el esqueleto del código de hoy, con la estación guardada y
   la hora sinóptica más cercana, todo con barritas (los datos que
   faltan van marcados, como en el formulario vacío). Se arma con el
   generador, así que siempre está bien formada. */
function plantillaExperto() {
  const ahora = new Date();
  const fecha = ahora.toISOString().slice(0, 10);
  const hora = horaSinopticaMasCercana(ahora);
  let estacion = "";
  try { estacion = localStorage.getItem(CLAVE_ESTACION) || ""; } catch (e) {}
  if (!estacion) estacion = "78314";
  const obsVacio = {
    estacion, fecha, hora, nota: "",
    vientoCalma: false, vientoDir: null, vientoVel: null,
    visKm: null, vv: null, h: null, nubTotal: null,
    temp: null, rocio: null, pEst: null, pMar: null,
    tendA: null, tendCambio: null,
    lluvia6h: null, lluvia6hTraza: false,
    lluvia3h: null, lluvia3hTraza: false,
    sinTiempo: false, ww: null, w1: null, w2: null,
    nh: null, cl: null, cm: null, ch: null,
    tMax: null, tMin: null, cambio24h: null,
    lluvia24h: null, lluvia24hTraza: false,
    evap: null, evapInstr: "0",
    cs: "/", dl: "9", dm: "9", dh: "9",
    dirBajas: null, dirMedias: null, dirAltas: null,
    sueloE: null, sueloTmin: null,
    g57: false, g57C: null, g57Da: null, g57Ec: null,
    sec5g1: false, sec5DirBajas: null, sec5VelBajas: null,
    sec5g2: false, sec5DirMedias: null, sec5DirAltas: null,
    capas: [], iR: null, iX: null, iRModo: "auto", iXModo: "auto",
    // Los que faltan van marcados (el código sale con ///, no con error):
    faltaTMax: true, faltaTMin: true, faltaLluvia6h: true, faltaCambio24h: true,
  };
  const r = generarSynop(obsVacio);
  $("codigoExperto").value = r.synop;
  $("fechaExperto").value = fecha;
  $("notaExperto").value = "";
  $("mensajeExperto").textContent = "Plantilla de hoy (" + fecha + " " + String(hora).padStart(2, "0") + ":00 UTC): cambia las barritas por los datos.";
  actualizarExperto();
  guardarBorradorExperto();
  $("codigoExperto").focus();
}
/* Ejemplo real (La Ceniza, 25 nov 03:00 UTC): para ver cómo reacciona
   la página con un código completo y bien formado. */
function ejemploExperto() {
  $("codigoExperto").value = "AAXX 25031 78315 21440 70000 10230 20220 30051 40116 58002 76166 8724/ 333 01999 31/// 69967 87818=";
  $("fechaExperto").value = "2026-11-25";
  $("notaExperto").value = "";
  $("mensajeExperto").textContent = "Ejemplo real: La Ceniza, 25 nov 03:00 UTC. Cámbialo y mira cómo reacciona la página.";
  actualizarExperto();
  guardarBorradorExperto();
}
/* Limpiar la caja experta (pregunta solo si hay algo escrito). */
function limpiarExperto() {
  const sucio = $("codigoExperto").value.trim() !== "" || $("notaExperto").value.trim() !== "";
  if (sucio && !window.confirm("¿Limpiar el código experto? Se borrará lo que llevas escrito sin guardar.")) return;
  $("codigoExperto").value = "";
  $("notaExperto").value = "";
  $("fechaExperto").value = new Date().toISOString().slice(0, 10);
  $("mensajeExperto").textContent = "";
  actualizarExperto();
  guardarBorradorExperto();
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
  // La cifra de clave guardada (nuevo) o la de datos viejos
  // (vvEspecial) o los km de datos viejos (se convierten a cifra).
  if (d.vv) $("visKm").value = d.vv;
  else if (d.vvEspecial) $("visKm").value = d.vvEspecial;
  else if (d.visKm != null) $("visKm").value = vvDeKm(d.visKm);
  poner("hNube", d.h); poner("nubTotal", d.nubTotal);
  poner("temp", d.temp); poner("rocio", d.rocio);
  poner("pEst", d.pEst); poner("pMar", d.pMar);
  poner("tendA", d.tendA); poner("tendCambio", d.tendCambio);
  poner("lluvia6h", d.lluvia6h);
  $("lluvia6hTraza").checked = !!d.lluvia6hTraza;
  poner("lluvia3h", d.lluvia3h);
  $("lluvia3hTraza").checked = !!d.lluvia3hTraza;
  $("faltaLluvia6h").checked = !!d.faltaLluvia6h;
  $("faltaLluvia3h").checked = !!d.faltaLluvia3h;
  $("faltaLluvia24h").checked = !!d.faltaLluvia24h;
  // Casillas de dato faltante (Henry, 28 nov 2026): también se copian
  $("faltaTemp").checked = !!d.faltaTemp;
  $("faltaRocio").checked = !!d.faltaRocio;
  $("faltaPEst").checked = !!d.faltaPEst;
  $("faltaPMar").checked = !!d.faltaPMar;
  $("faltaTendCambio").checked = !!d.faltaTendCambio;
  $("faltaVientoDir").checked = !!d.faltaVientoDir;
  $("faltaVientoVel").checked = !!d.faltaVientoVel;
  $("faltaTMax").checked = !!d.faltaTMax;
  $("faltaTMin").checked = !!d.faltaTMin;
  $("faltaCambio24h").checked = !!d.faltaCambio24h;
  // Los "Sin dato" de los menús
  if (d.faltaVis) $("visKm").value = "FALTA";
  if (d.faltaNub) $("nubTotal").value = "FALTA";
  if (d.faltaWw) $("ww").value = "FALTA";
  if (d.faltaW1) $("w1").value = "FALTA";
  if (d.faltaW2) $("w2").value = "FALTA";
  if (d.faltaDirBajas) $("dirBajas").value = "FALTA";
  if (d.faltaDirMedias) $("dirMedias").value = "FALTA";
  if (d.faltaDirAltas) $("dirAltas").value = "FALTA";
  poner("dirBajas", d.dirBajas); poner("dirMedias", d.dirMedias); poner("dirAltas", d.dirAltas);
  $("sinFenomeno").checked = !!d.sinTiempo;
  poner("ww", d.ww); poner("w1", d.w1); poner("w2", d.w2);
  poner("nh", d.nh); poner("cl", d.cl); poner("cm", d.cm); poner("ch", d.ch);
  poner("tMax", d.tMax); poner("tMin", d.tMin);
  poner("cambio24h", d.cambio24h); poner("lluvia24h", d.lluvia24h);
  $("lluvia24hTraza").checked = !!d.lluvia24hTraza;
  // Identificativos de clave: se copian el valor y el modo (si la
  // anterior era manual, esta también; si era automática, sigue así).
  if ($("selIR")) $("selIR").value = (d.iRModo === "manual" && d.iR) ? String(d.iR) : "auto";
  if ($("selIX")) $("selIX").value = (d.iXModo === "manual" && d.iX) ? String(d.iX) : "auto";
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
}

/* ---------------- Conexión y contadores ---------------- */
/* Tres estados, no dos: que el teléfono tenga red no significa que
   GitHub responda. "Con conexión" de antes mentía: con internet en
   el teléfono y api.github.com caído, decía que todo estaba bien y
   las observaciones se quedaban en pendiente sin explicar por qué. */
function actualizarConexion() {
  const enLinea = navigator.onLine;
  const ind = $("indConexion");
  const aviso = $("avisoConexion");
  if (!enLinea) {
    ind.textContent = "● Sin conexión";
    ind.className = "ind sin-conexion";
    aviso.textContent = "Sin conexión: la observación se guarda en el teléfono y se envía sola cuando vuelva la conexión.";
    aviso.classList.remove("conectado");
  } else if (githubResponde === false) {
    ind.textContent = "● GitHub no responde";
    ind.className = "ind github-no-responde";
    aviso.textContent = "El teléfono tiene internet, pero GitHub no contesta: la observación queda guardada en el teléfono y se reintentará sola cada 2 minutos. Si urge, usa 'Respaldo para WhatsApp'.";
    aviso.classList.remove("conectado");
  } else {
    ind.textContent = githubResponde ? "● Conectado a GitHub" : "● Con conexión";
    ind.className = "ind con-conexion";
    aviso.textContent = "Con conexión: al guardar, la observación se envía a GitHub.";
    aviso.classList.add("conectado");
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
  // El botón "Copiar la anterior" dice de qué hora son los datos
  const btnCopiar = $("btnCopiarAnterior");
  if (todas.length) {
    btnCopiar.textContent = "↩ Usar los datos de las " + String(todas[0].hora_utc).padStart(2, "0") + ":00 UTC";
  } else {
    let ult = null;
    try { ult = JSON.parse(localStorage.getItem(CLAVE_ULTIMA) || "null"); } catch (e) {}
    btnCopiar.textContent = ult && ult.hora != null
      ? "↩ Usar los datos de las " + String(ult.hora).padStart(2, "0") + ":00 UTC"
      : "↩ Copiar la anterior";
  }
  actualizarContador();
}

/* ---------------- Arranque ---------------- */
document.addEventListener("DOMContentLoaded", async () => {
  llenarMenus();
  const teniaBorrador = restaurarBorrador();
  // "Limpiar todo" (Henry, 28 nov 2026): borrar el formulario aunque no
  // se haya enviado. La foto inicial y el borrador dicen si hay algo
  // que perder: solo entonces se pregunta antes de borrar.
  let estadoInicial = "";
  let habiaBorrador = teniaBorrador;
  // Estación guardada (se elige una vez)
  let estGuardada = null;
  try { estGuardada = localStorage.getItem(CLAVE_ESTACION); } catch (e) {}
  if (estGuardada && $("estacion").querySelector('option[value="' + estGuardada + '"]'))
    $("estacion").value = estGuardada;
  $("estacion").addEventListener("change", () => {
    try { localStorage.setItem(CLAVE_ESTACION, $("estacion").value); } catch (e) {}
    actualizarEstacionGrande();
  });
  if (!teniaBorrador) proponerFechaHora();
  else if (!$("fecha").value) proponerFechaHora();

  document.querySelectorAll("input, select, textarea").forEach((el) => {
    el.addEventListener("input", actualizarVista);
    el.addEventListener("change", actualizarVista);
  });
  $("btnAgregarCapa").addEventListener("click", () => { agregarCapa(); actualizarVista(); });
  $("btnNoLlovio24h").addEventListener("click", pulsarNoLlovio24h);
  $("btnGuardar").addEventListener("click", guardarObservacion);
  $("btnCopiarAnterior").addEventListener("click", copiarAnterior);
  $("btnSincronizar").addEventListener("click", sincronizar);
  $("btnRespaldo").addEventListener("click", respaldoWhatsApp);
  // Modo experto (Henry, 29 nov 2026): escribir el código AAXX a mano.
  // Los botones de la caja experta y la revisión en vivo (con una pausa
  // breve mientras se escribe); el modo guardado se recupera al abrir.
  $("btnModoFormulario").addEventListener("click", () => cambiarModo("formulario"));
  $("btnModoExperto").addEventListener("click", () => cambiarModo("experto"));
  CAMPOS_EXPERTO.forEach((id) => {
    const el = $(id);
    if (el) {
      el.addEventListener("input", programarRevisionExperto);
      el.addEventListener("change", programarRevisionExperto);
    }
  });
  $("btnGuardarExperto").addEventListener("click", guardarExperto);
  // CAMBIO 15 (30 nov 2026): botón "Escribir código": abre el teclado
  // aunque el toque directo a la caja falle en el teléfono. El foco se
  // pide DENTRO del toque al botón (gesto del usuario), que es cuando
  // el navegador sí abre el teclado; luego se baja la caja al centro
  // para que el teclado no la tape.
  $("btnFocoExperto").addEventListener("click", () => {
    const ta = $("codigoExperto");
    if (!ta) return;
    ta.focus();
    // CAMBIO 31: la misma colocación que el resto (debajo del cintillo,
    // no centrada); al abrirse el teclado los resize la vuelven a poner.
    centrarCampoActivo();
  });
  // CAMBIO 31 (3 dic 2026, Henry: con la v29 confirmada la caja sigue
  // perdiéndose): el problema no era el centrado, era EL CINTILLO. La
  // página centraba la caja en medio de la pantalla, pero el cintillo
  // fijo tapa la mitad de arriba cuando el teclado está abierto (con
  // el nombre de la estación en dos líneas se come más de la mitad
  // del hueco que queda), así que "centrada" quedaba debajo del
  // cintillo, tapada. Ahora la caja se pone justo DEBAJO del cintillo,
  // midiendo su altura en vivo (cambia si la estación ocupa una o dos
  // líneas), y mientras el teclado está abierto el cintillo se encoge
  // (ver styles.css: sin subtítulo, sin línea de estado, sin barra de
  // código y la estación en una sola línea) para que la caja quepa.
  const centrarCampoActivo = () => {
    const el = document.activeElement;
    if (!el || (el.tagName !== "TEXTAREA" && el.tagName !== "INPUT")) return;
    const cab = document.querySelector(".cintillo");
    const altoCab = cab ? cab.getBoundingClientRect().height : 0;
    const y = window.scrollY + el.getBoundingClientRect().top - altoCab - 8;
    window.scrollTo({ top: y, behavior: "auto" });
  };
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", () => {
      try { document.body.classList.toggle("teclado-abierto", window.visualViewport.height < window.innerHeight * 0.75); } catch (e) {}
      centrarCampoActivo();
    });
  }
  // CAMBIO 30: con interactive-widget=resizes-content el teclado también
  // cambia la ventana (window.innerHeight), así que el resize de la
  // ventana es un segundo aviso para centrar la caja.
  window.addEventListener("resize", centrarCampoActivo);
  const taExperto = $("codigoExperto");
  if (taExperto) {
    // Al tocar la caja directamente: esperar a que el teclado termine
    // de subir y centrarla, que es cuando el navegador ya la movió.
    taExperto.addEventListener("focus", () => setTimeout(centrarCampoActivo, 350));
  }
  $("btnCopiarExperto").addEventListener("click", async () => {
    const res = revisarExperto($("codigoExperto").value, $("fechaExperto").value);
    const txt = res.regenerado || $("codigoExperto").value.trim();
    if (!txt) { $("mensajeExperto").textContent = "Todavía no hay código para copiar."; return; }
    try {
      await navigator.clipboard.writeText(txt);
      $("btnCopiarExperto").textContent = "✓ Copiado";
    } catch (e) {
      const ta = $("codigoExperto");
      ta.select();
      try { document.execCommand("copy"); $("btnCopiarExperto").textContent = "✓ Copiado"; }
      catch (e2) { $("btnCopiarExperto").textContent = "No se pudo copiar"; }
    }
    setTimeout(() => { $("btnCopiarExperto").textContent = "📋 Copiar"; }, 2000);
  });
  $("btnCargarAnteriorExperto").addEventListener("click", cargarAnteriorExperto);
  $("btnPlantillaExperto").addEventListener("click", plantillaExperto);
  $("btnEjemploExperto").addEventListener("click", ejemploExperto);
  $("btnLimpiarExperto").addEventListener("click", limpiarExperto);
  // Modo guardado (por defecto, el formulario de siempre).
  let modoGuardado = "formulario";
  try { modoGuardado = localStorage.getItem(CLAVE_MODO) || "formulario"; } catch (e) {}
  cambiarModo(modoGuardado);
  // Modo noche (Henry, 28 nov 2026): para las observaciones de la
  // madrugada; la preferencia se guarda en este teléfono.
  const CLAVE_TEMA = "synop_tema";
  function aplicarTema() {
    let tema = "claro";
    try { tema = localStorage.getItem(CLAVE_TEMA) || "claro"; } catch (e) {}
    document.documentElement.setAttribute("data-tema", tema === "oscuro" ? "oscuro" : "claro");
    const b = $("btnTema");
    if (b) b.textContent = tema === "oscuro" ? "☀️" : "🌙";
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", tema === "oscuro" ? "#101820" : "#0f2a4a");
  }
  aplicarTema();
  $("btnTema").addEventListener("click", () => {
    let tema = "claro";
    try { tema = localStorage.getItem(CLAVE_TEMA) || "claro"; } catch (e) {}
    try { localStorage.setItem(CLAVE_TEMA, tema === "oscuro" ? "claro" : "oscuro"); } catch (e) {}
    aplicarTema();
  });
  // Copiar el código AAXX
  $("btnCopiarCodigo").addEventListener("click", async () => {
    const txt = $("codigoAAXX").value;
    if (!txt) { $("mensajeEstado").textContent = "Todavía no hay código para copiar (completa los datos)."; return; }
    try {
      await navigator.clipboard.writeText(txt);
      $("btnCopiarCodigo").textContent = "✓ Copiado";
    } catch (e) {
      const ta = $("codigoAAXX");
      ta.select();
      try { document.execCommand("copy"); $("btnCopiarCodigo").textContent = "✓ Copiado"; }
      catch (e2) { $("btnCopiarCodigo").textContent = "No se pudo copiar"; }
    }
    setTimeout(() => { $("btnCopiarCodigo").textContent = "📋 Copiar"; }, 2000);
  });
  // Nueva observación: limpiar el formulario (la estación se queda)
  // y proponer fecha y hora nuevas.
  function nuevaObservacion() {
    // En modo experto, "Nueva observación" limpia la caja experta (el
    // formulario no se toca: está escondido y tiene su propio borrador).
    if (modoActual() === "experto") {
      $("codigoExperto").value = "";
      $("notaExperto").value = "";
      $("fechaExperto").value = new Date().toISOString().slice(0, 10);
      $("confirmacion").hidden = true;
      $("mensajeEstado").textContent = "";
      $("mensajeExperto").textContent = "";
      actualizarExperto();
      guardarBorradorExperto();
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    document.querySelectorAll("main input, main select").forEach((el) => {
      if (["estacion", "fecha", "hora"].includes(el.id)) return;
      if (el.type === "checkbox") el.checked = false;
      else el.value = "";
    });
    $("cs").value = "/";
    ["dl", "dm", "dh"].forEach((id) => { $(id).value = "9"; });
    // Los identificativos de clave vuelven a "Automático".
    if ($("selIR")) $("selIR").value = "auto";
    if ($("selIX")) $("selIX").value = "auto";
    $("lista-capas").innerHTML = "";
    try { localStorage.removeItem(CLAVE_BORRADOR); } catch (e) {}
    proponerFechaHora();
    $("confirmacion").hidden = true;
    $("mensajeEstado").textContent = "";
    actualizarVista();
    // El formulario limpio es la foto nueva: no hay nada que perder.
    estadoInicial = fotoFormulario();
    habiaBorrador = false;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  // Foto del formulario para saber si hay algo escrito sin guardar.
  // Se excluyen las casillas que nuevaObservacion deja en su valor por
  // defecto (cs, dl/dm/dh, iR/iX en "auto"): no son datos escritos.
  function fotoFormulario() {
    const datos = {};
    document.querySelectorAll("main input, main select").forEach((el) => {
      if (!el.id || ["cs", "dl", "dm", "dh", "selIR", "selIX"].includes(el.id)) return;
      datos[el.id] = el.type === "checkbox" ? el.checked : el.value;
    });
    datos.capas = document.querySelectorAll("#lista-capas .capa").length;
    return JSON.stringify(datos);
  }
  // Limpiar todo aunque la observación no se haya enviado (Henry, 28 nov
  // 2026): si hay algo escrito sin guardar (o un borrador), pregunta
  // antes; si el formulario está vacío, limpia directo.
  function limpiarTodo() {
    const sucio = habiaBorrador || fotoFormulario() !== estadoInicial;
    if (sucio && !window.confirm("¿Limpiar todo el formulario? Se borrará lo que llevas escrito sin guardar.")) return;
    nuevaObservacion();
  }
  $("btnLimpiarTodo").addEventListener("click", limpiarTodo);
  $("btnNuevaObs").addEventListener("click", nuevaObservacion);
  $("btnCerrarConfirmacion").addEventListener("click", () => { $("confirmacion").hidden = true; });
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
  // Vive en un panel que se abre con el engranaje ⚙️ de arriba (Henry,
  // 28 nov 2026): no estorba en medio del formulario. Si ya hay clave
  // guardada, el panel se esconde y solo se ve un aviso con "Cambiar
  // clave". Se usa style.display (no hidden) para que ningún CSS lo anule.
  let zonaClaveAbierta = !obtenerToken(); // abierta si aún no hay clave
  let claveEditando = false;
  function actualizarZonaClave() {
    const hay = !!obtenerToken();
    const zona = $("zona-clave");
    const sec = $("sec-clave"), aviso = $("claveGuardada");
    if (zona) zona.style.display = zonaClaveAbierta ? "" : "none";
    if (sec) sec.style.display = (!hay || claveEditando) ? "" : "none";
    if (aviso) aviso.style.display = (hay && !claveEditando) ? "" : "none";
  }
  $("btnAjustes").addEventListener("click", () => {
    zonaClaveAbierta = !zonaClaveAbierta;
    if (zonaClaveAbierta) claveEditando = false;
    actualizarZonaClave();
    if (zonaClaveAbierta) $("zona-clave").scrollIntoView({ behavior: "smooth", block: "nearest" });
  });
  const campoClave = $("claveGithub");
  if (campoClave) campoClave.addEventListener("focus", () => { campoClave.value = ""; });
  const btnClave = $("btnGuardarClave");
  if (btnClave) btnClave.addEventListener("click", () => {
    const v = ($("claveGithub").value || "").trim();
    if (!v) { $("mensajeClave").textContent = "Escribe la clave completa (empieza por github_pat_)."; return; }
    if (v.indexOf("github_pat_") !== 0) { $("mensajeClave").textContent = "Esa clave no parece válida: debe empezar por github_pat_."; return; }
    guardarToken(v);
    $("mensajeClave").textContent = "";
    claveEditando = false;
    zonaClaveAbierta = false;
    actualizarZonaClave();
    $("mensajeEstado").textContent = "✓ Clave guardada en este teléfono. Ya puedes sincronizar.";
    sincronizar();
  });
  const btnCambiar = $("btnCambiarClave");
  if (btnCambiar) btnCambiar.addEventListener("click", () => {
    claveEditando = true;
    zonaClaveAbierta = true;
    actualizarZonaClave();
    if (campoClave) { campoClave.value = ""; campoClave.focus(); }
  });
  actualizarZonaClave();

  window.addEventListener("online", () => { comprobarGitHub().then(() => sincronizar()); });
  window.addEventListener("offline", actualizarConexion);
  actualizarConexion();
  comprobarGitHub(); // comprobar GitHub de verdad al abrir la página
  // CAMBIO 36 (14 dic 2026): reintento solo cada 2 minutos mientras la
  // página esté abierta, si quedan pendientes. Antes solo se intentaba
  // al abrir, al volver la conexión o con el botón: si GitHub no
  // respondía en ese momento, la observación se quedaba pendiente
  // hasta que el observador cerrara y volviera a abrir la página.
  setInterval(async () => {
    if (!navigator.onLine || !tokenPuesto()) return;
    if (!(await dbPendientes()).length) return;
    await comprobarGitHub();
    sincronizar();
  }, 120000);
  actualizarVista();
  // Foto del formulario al abrir (con el borrador restaurado, si lo había):
  // es la referencia para saber si luego hay algo escrito sin guardar.
  estadoInicial = fotoFormulario();
  await refrescarLista();
  sincronizar(); // intento al abrir la página

  if ("serviceWorker" in navigator) {
    try { await navigator.serviceWorker.register("sw.js"); } catch (e) { /* sin SW, la página igual funciona con conexión */ }
  }
});
