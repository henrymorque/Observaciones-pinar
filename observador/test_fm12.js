/* Pruebas FM-12 de iR/iX y de la Sección 3 (28 nov 2026).
   Uso: node test_fm12.js
   Ejerce AMBAS copias de synop.js (observador y admin) con los mismos
   casos, porque el generador vive en las dos páginas.

   Reglas que se comprueban (FM-12 cubano, Reglas_y_Tablas_Codigo_FM_12_XI_SYNOP.doc):
   - iR (tabla 3) se deriva de los grupos 6 que de verdad van:
     0 = Sec1 y Sec3; 1 = solo Sec1; 2 = solo Sec3; 3 = en ninguna.
   - iX (tabla 4, estaciones con personal): 1 = grupo 7 incluido;
     2 = omitido (sin fenómeno significativo); 3 = omitido (sin datos).
   - iR e iX RELLENABLES (Henry, 28 nov 2026): el observador puede
     ponerlos a mano (obs.iR / obs.iX) y los grupos 6 y 7 DEPENDEN de
     ellos; sin ellos (ausentes o "auto") se derivan como antes. El
     generador avisa (advertencias) cuando un dato lleno queda fuera
     del código o un grupo va con ///.
   - Un campo de lluvia vacío (no marcado como falta) en hora
     principal se codifica /// (6///1), nunca "60001": vacío no es 0.
   - El grupo 6 de la Sección 3 (lluvia 3 h) y el grupo 7 (lluvia 24 h)
     SOLO van si llovió (> 0 o traza) o falta el dato. Con 0 mm se
     omiten: nunca "60007" ni "70000".
   - El grupo 6 de la Sección 1 va siempre en horas principales
     (aunque sea 0 mm: "60001") y en intermedias solo si llovió o falta.
   - tempCod/presCod con dato nulo dan "0///" / "////", nunca un
     valor falso (0,0 °C / 1000,0 hPa). */
const OBS = require("./synop.js");
const ADM = require("../admin/synop.js");

let ok = 0, mal = 0;
function check(nombre, cond, detalle) {
  if (cond) { ok++; console.log("  ✓ " + nombre); }
  else { mal++; console.log("  ✗ " + nombre + (detalle ? " — " + detalle : "")); }
}
function tokens(synop) { return synop.replace(/=/g, "").split(/\s+/); }
function primerGrupo(synop) { return synop.split("\n")[1].split(" ")[1]; }
function tiene(synop, re) { return tokens(synop).some((t) => re.test(t)); }
// Grupos de la Sección 1 (sin el número de estación, que empieza por 7).
function sec1Grupos(synop) { return synop.split("\n")[1].split(" ").slice(1); }
// Grupos de la Sección 3 (sin el "333"). Vacío si no hay Sección 3.
function sec3Grupos(synop) {
  const l = synop.split("\n").find((x) => x.startsWith("333 "));
  return l ? l.split(" ").slice(1) : [];
}

function baseObs() {
  return {
    estacion: "78315", fecha: "2026-11-28", hora: 12,
    vientoDir: 90, vientoVel: 3,
    temp: 28.0, rocio: 24.0, pEst: 1010.0, pMar: 1012.0,
    tendA: "1", tendCambio: 0.5,
    visKm: 20, h: "4", nubTotal: 5,
    sinTiempo: false, ww: "02", w1: "1", w2: "1",
    nh: "3", cl: "1", cm: "2", ch: "3",
    cs: "6", dl: "9", dm: "0", dh: "9", sueloE: "1",
    tMax: 31.0, tMin: 17.0, cambio24h: 0.4,
    lluvia6h: 0, lluvia3h: 0, lluvia24h: 0,
    capas: [],
  };
}

const CASOS = [
  {
    nombre: "12470 — el caso reportado (sin fenómeno, lluvia 6h 2 mm, 3h 0 mm)",
    obs: Object.assign(baseObs(), { sinTiempo: true, lluvia6h: 2, lluvia3h: 0, lluvia24h: 0 }),
    f: (r) => {
      check("iR = 1 (grupo 6 solo en Sec1)", r.iR === "1", "iR=" + r.iR);
      check("iX = 2 (sin fenómeno significativo)", r.iX === "2", "iX=" + r.iX);
      check("primer grupo 12470 (no 02470)", primerGrupo(r.synop) === "12470", primerGrupo(r.synop));
      check("Sec1 lleva 60021 (2 mm)", tiene(r.synop, /^60021$/));
      check("NO lleva 60007", !tiene(r.synop, /^60007$/));
      check("NO lleva 70000", !tiene(r.synop, /^70000$/));
    },
  },
  {
    nombre: "sin lluvia en 3h ni 24h, hora principal, con fenómeno",
    obs: Object.assign(baseObs(), { lluvia6h: 0, lluvia3h: 0, lluvia24h: 0 }),
    f: (r) => {
      check("iR = 1", r.iR === "1", "iR=" + r.iR);
      check("iX = 1", r.iX === "1", "iX=" + r.iX);
      check("primer grupo 11470", primerGrupo(r.synop) === "11470", primerGrupo(r.synop));
      check("Sec1 lleva 60001 (0 mm en principal)", tiene(r.synop, /^60001$/));
      check("NO lleva 60007", !tiene(r.synop, /^60007$/));
      check("NO lleva 70000", !tiene(r.synop, /^70000$/));
      check("grupo 7 presente (70211)", tiene(r.synop, /^70211$/));
    },
  },
  {
    nombre: "iX = 3 — tiempo presente y pasado sin datos (falta ww, w1 y w2)",
    obs: Object.assign(baseObs(), { faltaWw: true, faltaW1: true, faltaW2: true, lluvia6h: 0 }),
    f: (r) => {
      check("iX = 3 (sin observación de tiempo)", r.iX === "3", "iX=" + r.iX);
      check("iR = 1", r.iR === "1", "iR=" + r.iR);
      check("primer grupo 13470 (iR=1, iX=3)", primerGrupo(r.synop) === "13470", primerGrupo(r.synop));
      check("ningún grupo 7 en la Sección 1", !sec1Grupos(r.synop).some((t) => /^7/.test(t)));
      check("Sec1 lleva 60001", tiene(r.synop, /^60001$/));
    },
  },
  {
    nombre: "hora intermedia sin lluvia en ningún periodo",
    obs: Object.assign(baseObs(), { hora: 3, lluvia6h: 0, lluvia3h: 0, lluvia24h: 0 }),
    f: (r) => {
      check("iR = 3 (grupo 6 en ninguna sección)", r.iR === "3", "iR=" + r.iR);
      check("iX = 1", r.iX === "1", "iX=" + r.iX);
      check("primer grupo 31470 (iR=3, iX=1)", primerGrupo(r.synop) === "31470", primerGrupo(r.synop));
      check("ningún grupo 6 de lluvia", !tiene(r.synop, /^6\d{3}[17]$/));
      check("NO lleva 70000", !tiene(r.synop, /^70000$/));
    },
  },
  {
    nombre: "iR = 0 — lluvia en Sec1 (0 mm, principal) y Sec3 (1,2 mm)",
    obs: Object.assign(baseObs(), { lluvia6h: 0, lluvia3h: 1.2 }),
    f: (r) => {
      check("iR = 0 (grupo 6 en ambas secciones)", r.iR === "0", "iR=" + r.iR);
      check("primer grupo 01470", primerGrupo(r.synop) === "01470", primerGrupo(r.synop));
      check("Sec1 lleva 60001", tiene(r.synop, /^60001$/));
      check("Sec3 lleva 60017 (1,2 mm)", tiene(r.synop, /^60017$/));
    },
  },
  {
    nombre: "iR = 2 — solo Sec3 (intermedia, 0,8 mm en 3 h)",
    obs: Object.assign(baseObs(), { hora: 3, lluvia6h: 0, lluvia3h: 0.8 }),
    f: (r) => {
      check("iR = 2 (grupo 6 solo en Sec3)", r.iR === "2", "iR=" + r.iR);
      check("primer grupo 21470 (iR=2, iX=1)", primerGrupo(r.synop) === "21470", primerGrupo(r.synop));
      check("Sec3 lleva 69987 (0,8 mm)", tiene(r.synop, /^69987$/));
      check("Sec1 NO lleva grupo 6", !tiene(r.synop, /^6\d{3}1$/));
    },
  },
  {
    nombre: "falta el dato de lluvia 3 h (principal, 6h 0 mm)",
    obs: Object.assign(baseObs(), { lluvia6h: 0, faltaLluvia3h: true }),
    f: (r) => {
      check("iR = 0 (el grupo con /// cuenta como incluido)", r.iR === "0", "iR=" + r.iR);
      check("Sec3 lleva 6///7", tiene(r.synop, /^6\/\/\/7$/));
      check("Sec1 lleva 60001", tiene(r.synop, /^60001$/));
    },
  },
  {
    nombre: "falta el dato de lluvia 24 h",
    obs: Object.assign(baseObs(), { faltaLluvia24h: true, lluvia24h: null }),
    f: (r) => {
      check("Sec3 lleva 7////", tiene(r.synop, /^7\/\/\/\/$/));
      check("NO lleva 70000", !tiene(r.synop, /^70000$/));
    },
  },
  {
    nombre: "lluvia 24 h con valor (12,5 mm)",
    obs: Object.assign(baseObs(), { lluvia24h: 12.5, lluvia6h: 0 }),
    f: (r) => {
      check("Sec3 lleva 70125", tiene(r.synop, /^70125$/));
      check("iR = 1 (el grupo 7 no influye en iR)", r.iR === "1", "iR=" + r.iR);
    },
  },
  {
    nombre: "traza de lluvia en 3 h",
    obs: Object.assign(baseObs(), { lluvia3h: 0, lluvia3hTraza: true, lluvia6h: 0 }),
    f: (r) => {
      check("iR = 0 (la traza cuenta como lluvia)", r.iR === "0", "iR=" + r.iR);
      check("Sec3 lleva 69907 (traza)", tiene(r.synop, /^69907$/));
    },
  },
  {
    nombre: "temperatura y presiones nulas — sin inventar valores",
    obs: Object.assign(baseObs(), { temp: null, rocio: null, pEst: null, pMar: null }),
    f: (r) => {
      check("temp 10/// (no 10000 = 0,0 °C falso)", tiene(r.synop, /^10\/\/\/$/));
      check("rocío 20///", tiene(r.synop, /^20\/\/\/$/));
      check("pEst 3//// (no 30000 = 1000,0 hPa falso)", tiene(r.synop, /^3\/\/\/\/$/));
      check("pMar 4////", tiene(r.synop, /^4\/\/\/\/$/));
      check("NO hay 10000 ni 30000 falsos", !tiene(r.synop, /^(10000|30000|40000)$/));
    },
  },
  {
    nombre: "visibilidad por cifra de clave: vv 90 (menos de 0,05 km)",
    obs: Object.assign(baseObs(), { vv: "90", visKm: 0.05 }),
    f: (r) => {
      check("primer grupo 11490 (VV 90)", primerGrupo(r.synop) === "11490", primerGrupo(r.synop));
      check("iR = 1", r.iR === "1", "iR=" + r.iR);
    },
  },
  {
    nombre: "visibilidad por cifra de clave: vv 99 (50 km o más)",
    obs: Object.assign(baseObs(), { vv: "99", visKm: 50 }),
    f: (r) => {
      check("primer grupo 11499 (VV 99)", primerGrupo(r.synop) === "11499", primerGrupo(r.synop));
    },
  },
  {
    nombre: "compatibilidad datos viejos: solo visKm (20 km -> VV 70)",
    obs: Object.assign(baseObs(), { visKm: 20 }),
    f: (r) => {
      check("primer grupo 11470", primerGrupo(r.synop) === "11470", primerGrupo(r.synop));
    },
  },
  {
    nombre: "compatibilidad datos viejos: vvEspecial 90",
    obs: Object.assign(baseObs(), { vvEspecial: "90", visKm: 0.05 }),
    f: (r) => {
      check("primer grupo 11490 (VV 90)", primerGrupo(r.synop) === "11490", primerGrupo(r.synop));
    },
  },
  {
    nombre: "visibilidad sin dato (faltaVis)",
    obs: Object.assign(baseObs(), { faltaVis: true, visKm: null }),
    f: (r) => {
      check("primer grupo 114// (VV //)", primerGrupo(r.synop) === "114//", primerGrupo(r.synop));
    },
  },
  {
    nombre: "evaporación a las 12 UTC (5,2 mm)",
    obs: Object.assign(baseObs(), { hora: 12, evap: 5.2 }),
    f: (r) => {
      check("Sec3 lleva 50520", tiene(r.synop, /^50520$/));
    },
  },
  {
    nombre: "evaporación a las 00 UTC NO va (decisión nacional)",
    obs: Object.assign(baseObs(), { hora: 0, evap: 5.2 }),
    f: (r) => {
      check("Sec3 NO lleva grupo 5 de evaporación", !sec3Grupos(r.synop).some((t) => /^50\d{3}$/.test(t)));
    },
  },
  {
    nombre: "evaporación a las 06 UTC NO va (decisión nacional)",
    obs: Object.assign(baseObs(), { hora: 6, evap: 5.2 }),
    f: (r) => {
      check("Sec3 NO lleva grupo 5 de evaporación", !sec3Grupos(r.synop).some((t) => /^50\d{3}$/.test(t)));
    },
  },
  {
    nombre: "iR=2 a mano (intermedia, lluvia 3 h 5 mm, 6 h 2 mm)",
    obs: Object.assign(baseObs(), { hora: 3, lluvia6h: 2, lluvia3h: 5, iR: "2" }),
    f: (r) => {
      check("iR = 2 (el elegido manda)", r.iR === "2", "iR=" + r.iR);
      check("primer grupo empieza en 2", primerGrupo(r.synop)[0] === "2", primerGrupo(r.synop));
      check("Sec1 NO lleva grupo 6", !tiene(r.synop, /^6\d{3}1$/));
      check("Sec3 lleva 60057 (5 mm)", tiene(r.synop, /^60057$/));
      check("aviso: la lluvia de 6 h no se codifica", r.advertencias.some((a) => /6 h/.test(a) && /no se codifica/.test(a)), r.advertencias.join(" | "));
    },
  },
  {
    nombre: "iR=4 a mano (sin dato de lluvia, con 10 mm llenos en 6 h)",
    obs: Object.assign(baseObs(), { hora: 3, lluvia6h: 10, lluvia3h: 0, iR: "4" }),
    f: (r) => {
      check("iR = 4", r.iR === "4", "iR=" + r.iR);
      check("ningún grupo 6 de lluvia", !tiene(r.synop, /^6\d{3}[17]$/));
      check("aviso: la lluvia de 6 h no se codifica", r.advertencias.some((a) => /6 h/.test(a) && /no se codifica/.test(a)));
    },
  },
  {
    nombre: "iR=0 a mano (lluvia en ambas secciones)",
    obs: Object.assign(baseObs(), { lluvia6h: 2, lluvia3h: 1, iR: "0" }),
    f: (r) => {
      check("iR = 0", r.iR === "0", "iR=" + r.iR);
      check("Sec1 lleva 60021", tiene(r.synop, /^60021$/));
      check("Sec3 lleva 60017", tiene(r.synop, /^60017$/));
    },
  },
  {
    nombre: "iX=2 a mano con ww lleno (el grupo 7 no va)",
    obs: Object.assign(baseObs(), { iX: "2" }),
    f: (r) => {
      check("iX = 2", r.iX === "2", "iX=" + r.iX);
      check("ningún grupo 7 en la Sección 1", !sec1Grupos(r.synop).some((t) => /^7/.test(t)));
      check("aviso: el tiempo no se codifica", r.advertencias.some((a) => /grupo 7 no va/.test(a)));
    },
  },
  {
    nombre: "iX=1 a mano sin tiempo llenado (grupo 7 con ///)",
    obs: Object.assign(baseObs(), { faltaWw: true, faltaW1: true, faltaW2: true, iX: "1" }),
    f: (r) => {
      check("iX = 1", r.iX === "1", "iX=" + r.iX);
      check("grupo 7 va con /// (7////)", tiene(r.synop, /^7\/\/\/\/$/));
      check("aviso: el grupo 7 va con ///", r.advertencias.some((a) => /grupo 7 va/.test(a)));
    },
  },
  {
    nombre: "iR=3 en hora principal (incoherente: el grupo 6 siempre va)",
    obs: Object.assign(baseObs(), { lluvia6h: 0, iR: "3" }),
    f: (r) => {
      check("iR = 3 (el elegido manda)", r.iR === "3", "iR=" + r.iR);
      check("Sec1 NO lleva grupo 6", !tiene(r.synop, /^6\d{3}1$/));
      check("aviso: en horas principales el grupo 6 siempre va", r.advertencias.some((a) => /horas principales/.test(a)));
    },
  },
  {
    nombre: "lluvia 6 h vacía en hora principal (auto): no inventa 0 mm",
    obs: Object.assign(baseObs(), { lluvia6h: null }),
    f: (r) => {
      check("iR = 1 (principal)", r.iR === "1", "iR=" + r.iR);
      check("Sec1 lleva 6///1 (sin dato), no 60001", tiene(r.synop, /^6\/\/\/1$/) && !tiene(r.synop, /^60001$/));
      check("aviso: no se llenó la lluvia de 6 h", r.advertencias.some((a) => /lluvia de 6 h/.test(a)));
    },
  },
  {
    nombre: "iR=1 a mano en intermedia con lluvia 3 h 4 mm",
    obs: Object.assign(baseObs(), { hora: 3, lluvia6h: 0, lluvia3h: 4, iR: "1" }),
    f: (r) => {
      check("iR = 1", r.iR === "1", "iR=" + r.iR);
      check("Sec1 lleva 60001 (0 mm, grupo encendido a mano)", tiene(r.synop, /^60001$/));
      check("Sec3 NO lleva grupo 6", !tiene(r.synop, /^6\d{3}7$/));
      check("aviso: la lluvia de 3 h no se codifica", r.advertencias.some((a) => /3 h/.test(a) && /no se codifica/.test(a)));
    },
  },
];

for (const [nombreCopia, S] of [["observador", OBS], ["admin", ADM]]) {
  console.log("\n== " + nombreCopia + " ==");
  for (const c of CASOS) {
    console.log("— " + c.nombre);
    const r = S.generarSynop(c.obs);
    c.f(r);
  }
  console.log("— Tabla 6 (VV) y Tabla 21 (suelo)");
  check("VV_TABLA tiene 95 cifras", S.VV_TABLA.length === 95, "son " + S.VV_TABLA.length);
  check("51-55 no se usan (ausentes)", ["51", "52", "53", "54", "55"].every((c) => !S.VV_TABLA.some((e) => e.c === c)));
  check("ninguna opción dice niebla", !S.VV_TABLA.some((e) => /niebla/i.test(e.txt)));
  const malRT = [];
  for (let c = 0; c <= 89; c++) {
    const cod = String(c).padStart(2, "0");
    if (!S.VV_TABLA.some((e) => e.c === cod)) continue;
    if (S.vvDeKm(S.vvAKm(cod)) !== cod) malRT.push(cod);
  }
  check("ida y vuelta vvDeKm(vvAKm(c)) = c (00-89)", malRT.length === 0, malRT.join(","));
  check("vvAKm 90 = 0,05 km (no 90 km)", S.vvAKm("90") === 0.05, "da " + S.vvAKm("90"));
  check("vvAKm 99 = 50 km", S.vvAKm("99") === 50, "da " + S.vvAKm("99"));
  check("ESTADO_SUELO 1 = Húmedo", S.ESTADO_SUELO["1"] === "Húmedo", S.ESTADO_SUELO["1"]);
  check("ESTADO_SUELO 2 = Mojado (agua estancada en charcos)", S.ESTADO_SUELO["2"] === "Mojado (agua estancada en charcos)", S.ESTADO_SUELO["2"]);
  console.log("— iR / iX rellenables (Henry, 28 nov 2026)");
  check("derivarIRIX existe", typeof S.derivarIRIX === "function");
  const derBase = S.derivarIRIX(baseObs());
  check("derivarIRIX(base 12 UTC) = iR 1, iX 1", derBase.iR === "1" && derBase.iX === "1", JSON.stringify(derBase));
  const derInter = S.derivarIRIX(Object.assign(baseObs(), { hora: 3, lluvia6h: 0, lluvia3h: 0 }));
  check("derivarIRIX(03 UTC sin lluvia) = iR 3", derInter.iR === "3", "iR=" + derInter.iR);
}
console.log("\n======================================================================");
console.log("Resultado: " + ok + " correctas, " + mal + " con problemas.");
process.exit(mal ? 1 : 0);
