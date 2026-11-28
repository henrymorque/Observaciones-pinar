/* Prueba del DATO FALTANTE (Henry, 28 nov 2026).
   Uso: node test_dato_faltante.js
   Comprueba que una variable que no se puede medir (sin instrumento)
   se codifica con barritas en el AAXX y que la observación se puede
   completar igual.
   SIN DEPENDENCIAS (corrección de Henry, 28 nov 2026): cada variable
   es independiente — falta la temperatura NO marca el rocío, falta la
   presión en la estación NO marca la del nivel del mar, la dirección
   y la velocidad del viento se marcan por separado, y cada lluvia
   (6, 3 y 24 h) tiene la suya. Temperatura faltante con rocío
   presente (22,0 °C) es VÁLIDO y se guarda: 10/// 20220. */
const S = require("./synop.js");

let ok = 0, mal = 0;
function comprueba(nombre, cond, detalle) {
  if (cond) { ok++; console.log("  ✓ " + nombre); }
  else { mal++; console.log("  ✗ " + nombre + (detalle ? "\n    " + detalle : "")); }
}
function normalizar(txt) {
  return txt.replace(/=/g, "").replace(/\s+/g, " ").trim();
}
function generar(obs) {
  return normalizar(S.generarSynop(obs).synop);
}

// --- (a) Ejemplo de Henry CORREGIDO (La Ceniza, 25 nov 03 UTC) ---------
// El ejemplo tal cual traía 10/// (temperatura faltante) con 20220
// (rocío 22,0 °C). Con la corrección de Henry eso ya NO es un error:
// cada dato es independiente. El ejemplo corregido (temperatura y
// rocío faltantes) sigue generando el código exacto.
console.log("=".repeat(70));
console.log("(a) Ejemplo de Henry CORREGIDO (temp y rocío faltantes)");
const EJEMPLO = {
  estacion: "78315", fecha: "2026-11-25", hora: 3,
  vientoCalma: true,
  visKm: 4, h: "4", nubTotal: 7,
  faltaTemp: true, faltaRocio: true,
  pEst: 1005.1, pMar: 1011.6,
  tendA: "8", tendCambio: 0.2,
  ww: "61", w1: "6", w2: "6",
  nh: "7", cl: "2", cm: "4", ch: "/",
  lluvia3h: 0.6,
  cs: "1", dl: "9", dm: "9", dh: "9", sueloE: "1",
  capas: [{ n: "7", tipo: "8", baseM: 540 }], // hs=18 -> 540 m
};
const ESPERADO = "AAXX 25031 78315 21440 70000 10/// 20/// 30051 40116 58002 76166 8724/ 333 01999 31/// 69967 87818";
const genEjemplo = generar(EJEMPLO);
comprueba("genera 10/// 20/// y el resto igual que el ejemplo",
  genEjemplo === ESPERADO, "Obtenido: " + genEjemplo + "\n    Esperado: " + ESPERADO);
// La validación puede quejarse de la tendencia 8 con +0,2 hPa (regla
// preexistente, verificada contra la tabla OMM 0200), pero NO debe exigir
// la temperatura ni el rocío: están marcados como faltantes.
const errEjemplo = S.validar(EJEMPLO);
comprueba("validar NO exige temperatura ni rocío",
  !errEjemplo.some((e) => /temperatura|rocío/.test(e)),
  "Errores: " + errEjemplo.join(" | "));

// --- (b) Ejemplo de Henry TAL CUAL: solo queda la tendencia ------------
console.log("=".repeat(70));
console.log("(b) Ejemplo de Henry TAL CUAL (rocío 22,0 °C sin temperatura)");
const EJEMPLO_MAL = Object.assign({}, EJEMPLO, { faltaRocio: false, rocio: 22.0 });
const errMal = S.validar(EJEMPLO_MAL);
comprueba("el único error es la tendencia 8 con +0,2 (ya no el rocío)",
  errMal.length === 1 && /tendencia 8/.test(errMal[0]),
  "Errores: " + errMal.join(" | "));
comprueba("con a=0 valida limpio (la 'a' correcta para +0,2)",
  S.validar(Object.assign({}, EJEMPLO_MAL, { tendA: "0" })).length === 0,
  "Errores: " + S.validar(Object.assign({}, EJEMPLO_MAL, { tendA: "0" })).join(" | "));
const ESPERADO_TALCUAL = "AAXX 25031 78315 21440 70000 10/// 20220 30051 40116 58002 76166 8724/ 333 01999 31/// 69967 87818";
comprueba("el código tal cual es 10/// 20220 (el ejemplo de Henry)",
  generar(EJEMPLO_MAL) === ESPERADO_TALCUAL,
  "Obtenido: " + generar(EJEMPLO_MAL));

// --- (c) Cada variable faltante codifica sus barritas -------------------
console.log("=".repeat(70));
console.log("(c) Cada variable faltante codifica sus barritas (independiente)");
const BASE = {
  estacion: "78315", fecha: "2026-11-25", hora: 12, // principal, temporada ciclónica
  vientoDir: 90, vientoVel: 5,
  visKm: 10, h: "4", nubTotal: 5,
  temp: 24.5, rocio: 22.0, pEst: 1010.5, pMar: 1013.2,
  tendA: "1", tendCambio: 0.5,
  ww: "01", w1: "1", w2: "1",
  nh: "3", cl: "1", cm: "2", ch: "1",
  lluvia6h: 2.5, lluvia3h: 1.0, lluvia24h: 4.0,
  tMax: 29.0, tMin: 20.0, cambio24h: 0.8,
  cs: "1", dl: "9", dm: "9", dh: "9", sueloE: "2",
  capas: [{ n: "3", tipo: "1", baseM: 600 }],
};
const CASOS_BARRITAS = [
  ["temperatura faltante -> 10/// (el rocío queda 20220, independiente)", { faltaTemp: true }, ["10///", "20220"]],
  ["rocío solo faltante -> 20/// (la temperatura queda 10245)", { faltaRocio: true }, ["20///", "10245"]],
  ["presión en la estación -> 3//// (el nivel del mar queda 40132)", { faltaPEst: true }, ["3////", "40132"]],
  ["presión al nivel del mar sola -> 4////", { faltaPMar: true }, ["4////", "30105"]],
  ["cambio de presión en 3 h -> 51///", { faltaTendCambio: true }, ["51///"]],
  ["tendencia 'a' faltante -> 5/005", { tendA: "/" }, ["5/005"]],
  ["visibilidad faltante -> VV // (grupo 014//)", { faltaVis: true }, ["014//"]],
  ["nubosidad total faltante -> N / (grupo /0905)", { faltaNub: true }, ["/0905"]],
  ["dirección del viento faltante, velocidad presente -> 5//05", { faltaVientoDir: true }, ["5//05"]],
  ["velocidad del viento faltante, dirección presente -> 509//", { faltaVientoVel: true }, ["509//"]],
  ["dirección y velocidad faltantes -> 5////", { faltaVientoDir: true, faltaVientoVel: true }, ["5////"]],
  ["tiempo presente faltante -> 7//11", { faltaWw: true }, ["7//11"]],
  ["tiempo pasado W1 faltante -> 701/1", { faltaW1: true }, ["701/1"]],
  ["tiempo pasado W2 faltante -> 7011/", { faltaW2: true }, ["7011/"]],
  ["temperatura máxima faltante -> 1////", { faltaTMax: true }, ["1////"]],
  ["temperatura mínima faltante -> 2////", { faltaTMin: true }, ["2////"]],
  ["lluvia 6 h faltante -> 6///1 (3 h y 24 h quedan: 60017, 70040)", { faltaLluvia6h: true }, ["6///1", "60017", "70040"]],
  ["lluvia 3 h faltante -> 6///7 (6 h y 24 h quedan: 60031, 70040)", { faltaLluvia3h: true }, ["6///7", "60031", "70040"]],
  ["lluvia 24 h faltante -> 7//// (6 h y 3 h quedan: 60031, 60017)", { faltaLluvia24h: true }, ["7////", "60031", "60017"]],
];
CASOS_BARRITAS.forEach(([nombre, extra, grupos]) => {
  const o = Object.assign({}, BASE, extra);
  const cod = generar(o);
  comprueba(nombre, grupos.every((g) => cod.split(" ").includes(g)),
    "Código: " + cod);
  const errs = S.validar(o).filter((e) => e.startsWith("Falta:"));
  comprueba("  ...y validar no exige ese dato", errs.length === 0,
    "Errores: " + errs.join(" | "));
});
// Independencia en la validación: marcar una NO exige ni bloquea la otra
comprueba("marcar T falta NO exige el rocío ni lo bloquea",
  !S.validar(Object.assign({}, BASE, { faltaTemp: true })).some((e) => /rocío/.test(e)),
  "Errores: " + S.validar(Object.assign({}, BASE, { faltaTemp: true })).join(" | "));
comprueba("marcar P0 falta NO exige la presión al nivel del mar",
  !S.validar(Object.assign({}, BASE, { faltaPEst: true })).some((e) => /nivel del mar/.test(e)),
  "Errores: " + S.validar(Object.assign({}, BASE, { faltaPEst: true })).join(" | "));
// Cambio de presión en 24 h faltante: se omite el grupo 58/59
{
  const o = Object.assign({}, BASE, { faltaCambio24h: true });
  const cod = generar(o);
  const sec3 = cod.split("333 ")[1] || "";
  comprueba("cambio 24 h faltante -> se omite el grupo 58/59",
    !/\b58\d{3}\b/.test(sec3) && !/\b59\d{3}\b/.test(sec3), "Sección 3: " + sec3);
}
// Grupo 56 fuera de temporada (diciembre): direcciones con barritas
{
  const dic = Object.assign({}, BASE, { fecha: "2026-12-15" });
  const codTodo = generar(Object.assign({}, dic, { faltaDirBajas: true, faltaDirMedias: true, faltaDirAltas: true }));
  comprueba("grupo 56 fuera de temporada, las 3 faltantes -> 56//////",
    codTodo.split(" ").includes("56//////"), "Código: " + codTodo);
  const codUna = generar(Object.assign({}, dic, { dirBajas: 90, faltaDirMedias: true, faltaDirAltas: true }));
  comprueba("grupo 56, solo bajas medida (90°) -> 5609////",
    codUna.split(" ").includes("5609////"), "Código: " + codUna);
}

// --- (d) Varios datos faltantes: null en el JSON, nunca NaN ni 0 ------
console.log("=".repeat(70));
console.log("(d) Varios datos faltantes a la vez: null, no NaN ni 0");
{
  const o = Object.assign({}, BASE, {
    faltaTemp: true, faltaRocio: true, faltaPEst: true, faltaPMar: true,
    faltaVientoDir: true, faltaVientoVel: true,
    faltaLluvia6h: true, faltaLluvia3h: true, faltaLluvia24h: true,
    faltaVis: true,
  });
  const cod = generar(o);
  comprueba("el código lleva las barritas de todos",
    ["10///", "20///", "3////", "4////", "5////", "6///1", "6///7", "7////", "014//"]
      .every((g) => cod.split(" ").includes(g)), "Código: " + cod);
  // El JSON que se guarda (rec.datos) es la obs tal cual: los campos
  // faltantes son null. Al decodificar el código, también son null
  // (nunca NaN, que es lo que mostraba el admin como "NaN °C").
  const dec = S.decodificar(cod + " =");
  comprueba("decodificar: temperatura null (no NaN ni 0)", dec.sec1.temp === null,
    "temp: " + String(dec.sec1.temp));
  comprueba("decodificar: rocío null (no NaN ni 0)", dec.sec1.rocio === null,
    "rocio: " + String(dec.sec1.rocio));
  comprueba("decodificar: presión en la estación null", dec.sec1.pEst === null,
    "pEst: " + String(dec.sec1.pEst));
  comprueba("decodificar: presión al nivel del mar null", dec.sec1.pMar === null,
    "pMar: " + String(dec.sec1.pMar));
  comprueba("decodificar: viento marcado como faltante", dec.vientoFalta === true,
    "vientoFalta: " + String(dec.vientoFalta));
  comprueba("decodificar: visibilidad null", dec.visKm === null,
    "visKm: " + String(dec.visKm));
  const resumen = S.resumenDecodificado(dec).join(" | ");
  comprueba("el resumen dice 'sin dato' y nunca 'NaN'",
    /Temperatura: sin dato/.test(resumen) && !/NaN/.test(resumen),
    "Resumen: " + resumen);
  // Decodificador con viento PARCIALMENTE faltante (nuevo con la
  // independencia): nunca NaN, y el resumen dice qué parte falta.
  const decDir = S.decodificar(cod.replace("5////", "5//05") + " =");
  comprueba("decodificar 5//05: dirección null, velocidad 5, sin NaN",
    decDir.vientoDir === null && decDir.vientoVel === 5 && !/NaN/.test(S.resumenDecodificado(decDir).join(" | ")),
    "dir: " + String(decDir.vientoDir) + " vel: " + String(decDir.vientoVel));
  comprueba("resumen 5//05 dice 'dirección sin dato'",
    /dirección sin dato/.test(S.resumenDecodificado(decDir).join(" | ")),
    S.resumenDecodificado(decDir).join(" | "));
  const decVel = S.decodificar(cod.replace("5////", "509//") + " =");
  comprueba("decodificar 509//: dirección 90, velocidad null, sin NaN",
    decVel.vientoDir === 90 && decVel.vientoVel === null && !/NaN/.test(S.resumenDecodificado(decVel).join(" | ")),
    "dir: " + String(decVel.vientoDir) + " vel: " + String(decVel.vientoVel));
  comprueba("resumen 509// dice 'velocidad sin dato'",
    /velocidad sin dato/.test(S.resumenDecodificado(decVel).join(" | ")),
    S.resumenDecodificado(decVel).join(" | "));
  // El ejemplo de Henry tal cual, decodificado, tampoco muestra NaN
  const decMal = S.decodificar("AAXX 25031 78315 21440 70000 10/// 20220 30051 40116 58002 76166 8724/ 333 01999 31/// 69967 87818 =");
  const resumenMal = S.resumenDecodificado(decMal).join(" | ");
  comprueba("ejemplo tal cual decodificado: 'Temperatura: sin dato', sin NaN",
    /Temperatura: sin dato/.test(resumenMal) && /Punto de rocío: 22 °C/.test(resumenMal) && !/NaN/.test(resumenMal),
    "Resumen: " + resumenMal);
}

console.log("=".repeat(70));
console.log(`Resultado: ${ok} correctas, ${mal} con problemas.`);
process.exit(mal ? 1 : 0);
