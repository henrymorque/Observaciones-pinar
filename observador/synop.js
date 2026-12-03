/* =====================================================================
   synop.js — Lógica SYNOP (FM-12) para las observaciones de Pinar del Río
   ---------------------------------------------------------------------
   Fuente de verdad: Reglas_y_Tablas_Codigo_FM_12_XI_SYNOP.doc (CITMA,
   2009) + decodificar_si.py + las 20 observaciones reales del día 01.
   - Tabla VV CUBANA (Tabla 6 del documento): 00=<0,1 km; 01-50 = VV/10 km;
     51-55 NO se usan; 56-80 = VV-50 km (6-30 km); 81-88 = 30+(VV-80)*5
     (35-70 km); 89 = >70 km; 90-99 códigos especiales.
     OJO: difiere de la tabla OMM 4377 (56=11, 62=17, 64=19 km).
   - RRR (Tabla 12): 000 = 0 mm; 001-989 = mm; 990 = traza; 991-999 = 0,1-0,9 mm.
   - Grupo 0 (0CsDlDmDH) solo en temporada ciclónica (1 jun - 30 nov);
     fuera de temporada se usa 56DLDMDH.
   - Horas principales: 00/06/12/18 UTC. Intermedias: 03/09/15/21 UTC.
     La Sección 3 está en TODAS las horas (Henry, 27 nov 2026: la
     versión anterior la limitaba a las principales y estaba mal):
     máx/mín (grupos 1 y 2), cambio de presión 24 h (58/59) y lluvia
     24 h (grupo 7) se reportan siempre que se tenga el dato.
     La evaporación (5EEEiE) solo se reporta a las 12 UTC (decisión
     nacional, 28 nov 2026; el FM-12 permite 00/06/12).
   - Sección 5 nacional (Cuba): grupo 1 (1dLdLvLvL) y grupo 2 (2dMdMdHdH).
   - DATO FALTANTE (Henry, 28 nov 2026): cada variable puede marcarse
     como faltante (obs.faltaX = true) cuando no se puede medir (sin
     instrumento). El código lleva barritas ("10///", "3////", "/////")
     y la observación se completa igual. NUNCA se inventa un valor:
     tempCod(null) daba "000" (0,0 °C), un dato falso; ahora da "0///"
     (el grupo queda "10///").
     SIN DEPENDENCIAS (Henry, 28 nov 2026, corrección): cada variable
     es independiente — falta la temperatura NO implica que falte el
     rocío; falta la presión en la estación NO implica que falte la
     del nivel del mar; dirección y velocidad del viento se marcan
     por separado; cada lluvia (6, 3 y 24 h) también. El decodificador
     devuelve null (no NaN) para los grupos con barritas.
   - EL CMP DE PINAR DEL RÍO NO ES ESTACIÓN (solo pluviómetro): no está
     en la lista de estaciones.
   Este archivo NO depende del DOM: se puede probar con Node.
   ===================================================================== */

"use strict";

/* ---------------- Estaciones (códigos WMO dados por Henry) ------------ */
const ESTACIONES = [
  { codigo: "78310", nombre: "Cabo de San Antonio", municipio: "Sandino", lat: 21.8640, lon: -84.9204 },
  { codigo: "78312", nombre: "Santa Lucía", municipio: "Minas de Matahambre", lat: 22.6595, lon: -83.9618 },
  { codigo: "78313", nombre: "Isabel Rubio", municipio: "Sandino", lat: 22.1626, lon: -84.0990 },
  { codigo: "78314", nombre: "San Juan y Martínez", municipio: "San Juan y Martínez", lat: 22.2833, lon: -83.8183 },
  { codigo: "78315", nombre: "La Ceniza", municipio: "Pinar del Río", lat: 22.404613, lon: -83.653921 },
  { codigo: "78316", nombre: "La Palma", municipio: "La Palma", lat: 22.7526, lon: -83.5574 },
  { codigo: "78317", nombre: "Paso Real de San Diego", municipio: "Los Palacios", lat: 22.5673, lon: -83.3055 },
];
// Son 7 estaciones. No hay una 8.ª (Henry, 26 nov 2026). El CMP no es estación.
const HORAS_SINOPTICAS = [0, 3, 6, 9, 12, 15, 18, 21];
const HORAS_PRINCIPALES = [0, 6, 12, 18];
const esPrincipal = (h) => HORAS_PRINCIPALES.includes(Number(h));
const enTemporadaCiclonica = (mes) => mes >= 6 && mes <= 11; // 1 jun - 30 nov

/* ---------------- Tablas de códigos (texto para los menús) ------------ */
const TENDENCIA = {
  "0": "Sube y luego baja", "1": "Sube y luego estable o más despacio",
  "2": "Sube", "3": "Baja o estable y luego sube", "4": "Estable",
  "5": "Baja y luego sube", "6": "Baja y luego estable o más despacio",
  "7": "Baja", "8": "Estable o sube y luego baja",
};
const H_BASE_NUBE = {
  "0": "Menos de 50 m", "1": "50 a 100 m", "2": "100 a 200 m", "3": "200 a 300 m",
  "4": "300 a 600 m", "5": "600 a 1000 m", "6": "1000 a 1500 m", "7": "1500 a 2000 m",
  "8": "2000 a 2500 m", "9": "Más de 2500 m", "/": "Desconocida",
};
const WW = {
  "00": "Cielo despejado", "01": "Nubes disipándose", "02": "Cielo sin cambio",
  "03": "Nubes formándose", "04": "Visibilidad reducida por humo",
  "05": "Calima (bruma)", "06": "Polvo en suspensión",
  "07": "Polvo levantado por el viento", "08": "Remolinos de polvo o arena",
  "09": "Tormenta de polvo o arena", "10": "Neblina",
  "11": "Bancos de niebla", "12": "Niebla somera continua",
  "13": "Relámpago visible, sin trueno",
  "14": "Precipitación a la vista que no llega al suelo",
  "15": "Precipitación a la vista que llega al suelo, a más de 5 km",
  "16": "Precipitación a la vista que llega al suelo, cerca",
  "17": "Tormenta, sin lluvia en la estación", "18": "Turbonada",
  "19": "Nube embudo (tornado o tromba)", "20": "Llovizna",
  "21": "Lluvia", "22": "Nieve", "23": "Lluvia y nieve",
  "24": "Lluvia que se congela", "25": "Chubasco de lluvia",
  "26": "Chubasco de nieve", "27": "Chubasco de granizo",
  "28": "Niebla", "29": "Tormenta (con o sin lluvia)",
  "30": "Tormenta de polvo leve o moderada, disminuyendo",
  "31": "Tormenta de polvo leve o moderada, sin cambio",
  "32": "Tormenta de polvo leve o moderada, empezando o aumentando",
  "33": "Tormenta de polvo fuerte, disminuyendo",
  "34": "Tormenta de polvo fuerte, sin cambio",
  "35": "Tormenta de polvo fuerte, empezando o aumentando",
  "36": "Ventisca leve o moderada, baja", "37": "Ventisca fuerte, baja",
  "38": "Ventisca leve o moderada, alta", "39": "Ventisca fuerte, alta",
  "40": "Niebla a lo lejos", "41": "Niebla en bancos",
  "42": "Niebla disminuyendo, se ve el cielo",
  "43": "Niebla disminuyendo, no se ve el cielo",
  "44": "Niebla sin cambio, se ve el cielo",
  "45": "Niebla sin cambio, no se ve el cielo",
  "46": "Niebla empezando, se ve el cielo",
  "47": "Niebla empezando, no se ve el cielo",
  "48": "Niebla con cencellada, se ve el cielo",
  "49": "Niebla con cencellada, no se ve el cielo",
  "50": "Llovizna débil intermitente", "51": "Llovizna débil continua",
  "52": "Llovizna moderada intermitente", "53": "Llovizna moderada continua",
  "54": "Llovizna fuerte intermitente", "55": "Llovizna fuerte continua",
  "56": "Llovizna débil que se congela",
  "57": "Llovizna moderada o fuerte que se congela",
  "58": "Llovizna y lluvia débiles",
  "59": "Llovizna y lluvia moderada o fuerte",
  "60": "Lluvia débil intermitente", "61": "Lluvia débil continua",
  "62": "Lluvia moderada intermitente", "63": "Lluvia moderada continua",
  "64": "Lluvia fuerte intermitente", "65": "Lluvia fuerte continua",
  "66": "Lluvia débil que se congela",
  "67": "Lluvia moderada o fuerte que se congela",
  "68": "Lluvia y nieve débiles", "69": "Lluvia y nieve moderada o fuerte",
  "70": "Nieve débil intermitente", "71": "Nieve débil continua",
  "72": "Nieve moderada intermitente", "73": "Nieve moderada continua",
  "74": "Nieve fuerte intermitente", "75": "Nieve fuerte continua",
  "76": "Prismas de hielo", "77": "Nieve granulada",
  "78": "Cristales de nieve en forma de estrella, aislados",
  "79": "Granos de hielo", "80": "Chubasco débil de lluvia",
  "81": "Chubasco moderado o fuerte de lluvia",
  "82": "Chubasco violento de lluvia",
  "83": "Chubasco débil de lluvia y nieve",
  "84": "Chubasco moderado o fuerte de lluvia y nieve",
  "85": "Chubasco débil de nieve",
  "86": "Chubasco moderado o fuerte de nieve",
  "87": "Chubasco débil de granizo",
  "88": "Chubasco moderado o fuerte de granizo",
  "89": "Chubasco débil de pedrisco",
  "90": "Chubasco moderado o fuerte de pedrisco",
  "91": "Tormenta en la hora anterior, lluvia débil ahora",
  "92": "Tormenta en la hora anterior, lluvia moderada o fuerte ahora",
  "93": "Tormenta en la hora anterior, nieve o granizo débil ahora",
  "94": "Tormenta en la hora anterior, nieve o granizo moderado o fuerte ahora",
  "95": "Tormenta ahora, débil o moderada, con lluvia o nieve",
  "96": "Tormenta ahora, débil o moderada, con granizo",
  "97": "Tormenta fuerte con lluvia o nieve",
  "98": "Tormenta con tempestad de polvo o arena",
  "99": "Tormenta fuerte con granizo",
};
const W1W2 = {
  "0": "Nubes cubriendo la mitad del cielo o menos",
  "1": "Nubes cubriendo más de la mitad del cielo una parte del período",
  "2": "Nubes cubriendo más de la mitad del cielo todo el período",
  "3": "Tempestad de polvo o arena, o ventisca",
  "4": "Niebla, niebla helada o bruma espesa", "5": "Llovizna",
  "6": "Lluvia", "7": "Nieve o lluvia y nieve", "8": "Chubasco(s)",
  "9": "Tormenta(s), con o sin precipitación",
};
const CL = {
  "0": "Sin nubes bajas", "1": "Cu humilis o fractus",
  "2": "Cu mediocris o congestus", "3": "Cb calvus",
  "4": "Sc formado por cúmulos", "5": "Sc (estratocúmulo)",
  "6": "St nebulosus", "7": "St fractus o Cu fractus (mal tiempo)",
  "8": "Cu y Sc", "9": "Cb capillatus (con yunque)", "/": "No se ven",
};
const CM = {
  "0": "Sin nubes medias", "1": "As translucidus", "2": "As opacus o Ns",
  "3": "Ac translucidus", "4": "Ac en parches, cambiando",
  "5": "Ac en bandas", "6": "Ac cumulogenitus",
  "7": "Ac en dos o más capas o castellanus", "8": "Ac castellanus",
  "9": "Ac y As", "/": "No se ven",
};
const CH = {
  "0": "Sin nubes altas", "1": "Ci fibratus", "2": "Ci spissatus",
  "3": "Ci spissatus cumulogenitus", "4": "Ci uncinus o fibratus",
  "5": "Ci y Cs invadiendo menos de 45°", "6": "Ci y Cs invadiendo más de 45°",
  "7": "Cs cubriendo todo el cielo", "8": "Cs (no cubre ni invade)",
  "9": "Cc (solo o con Ci/Cs)", "/": "No se ven",
};
const COMPAS_0 = { // Tabla 20 (grupo 0 y 56): 0=sin movimiento, 9=desconocida
  "0": "Sin movimiento o sin nubes", "1": "NE", "2": "E", "3": "SE", "4": "S",
  "5": "SO", "6": "O", "7": "NO", "8": "N", "9": "Desconocida o invisible",
};
const TIPONUBE = {
  "0": "Ci", "1": "Cc", "2": "Cs", "3": "Ac", "4": "As", "5": "Ns",
  "6": "Sc", "7": "St", "8": "Cu", "9": "Cb", "/": "No visible",
};
const DIR_57 = { // Tabla 26 (grupo 57): dirección de donde se ve la nube
  "0": "En la estación", "1": "NE", "2": "E", "3": "SE", "4": "S",
  "5": "SO", "6": "O", "7": "NO", "8": "N", "9": "Todas direcciones",
};
const EC_57 = { // Tabla 27 (grupo 57): ángulo de elevación de la cima
  "0": "Cimas no visibles", "1": "45° o más", "2": "30°", "3": "20°",
  "4": "15°", "5": "12°", "6": "9°", "7": "7°", "8": "6°", "9": "Menos de 5°",
};
const ESTADO_SUELO = { // Tabla 21 (FM-12 cubano)
  "0": "Seco", "1": "Húmedo", "2": "Mojado (agua estancada en charcos)",
  "3": "Inundado", "4": "Congelado", "5": "Cencellada (hielo liso)",
  "6": "Polvo o arena sin cubrir todo el suelo",
  "7": "Delgada capa de polvo o arena cubriendo todo el suelo",
  "8": "Mediana o espesa capa de polvo o arena cubriendo todo el suelo",
  "9": "Extremadamente seco con grietas",
};
const VEL_NUBES = { // vLvL (Sección 5, grupo 1): velocidad relativa
  "01": "Muy lentas", "02": "Lentas", "03": "Normales",
  "04": "Rápidas", "05": "Muy rápidas",
};
const VV_TABLA = (() => { // Tabla 6 (VV): TODAS las cifras de clave válidas (95).
  // 00 = menos de 0,1 km; 01-50 = 0,1-5,0 km; 51-55 no se usan;
  // 56-80 = 6-30 km; 81-88 = 35-70 km; 89 = más de 70 km.
  // Década 90-99: el FM-12 cubano dice que es para la visibilidad en
  // el mar (regla 3.2.4.1.3), PERO las estaciones de Pinar la usan en
  // la práctica (51 casos en el archivo: 90 y 99), así que se deja
  // como valor de visibilidad. Lo que NO se hace es mezclarla con la
  // niebla: la niebla es un fenómeno (ww 40-49) y va en el grupo 7,
  // nunca en la casilla de visibilidad (colega de Henry, 28 nov 2026).
  const t = [{ c: "00", km: 0.05, txt: "menos de 0,1 km" }];
  for (let c = 1; c <= 50; c++) {
    const km = c / 10;
    t.push({ c: String(c).padStart(2, "0"), km, txt: String(km).replace(".", ",") + " km" });
  }
  for (let c = 56; c <= 80; c++) t.push({ c: String(c), km: c - 50, txt: (c - 50) + " km" });
  for (let c = 81; c <= 88; c++) t.push({ c: String(c), km: 30 + (c - 80) * 5, txt: (30 + (c - 80) * 5) + " km" });
  t.push({ c: "89", km: 75, txt: "más de 70 km" });
  t.push({ c: "90", km: 0.05, txt: "menos de 0,05 km" });
  t.push({ c: "91", km: 0.05, txt: "0,05 km" });
  t.push({ c: "92", km: 0.2, txt: "0,2 km" });
  t.push({ c: "93", km: 0.5, txt: "0,5 km" });
  t.push({ c: "94", km: 1, txt: "1 km" });
  t.push({ c: "95", km: 2, txt: "2 km" });
  t.push({ c: "96", km: 4, txt: "4 km" });
  t.push({ c: "97", km: 10, txt: "10 km" });
  t.push({ c: "98", km: 20, txt: "20 km" });
  t.push({ c: "99", km: 50, txt: "50 km o más" });
  return t;
})();

/* ---------------- Funciones de codificación --------------------------- */
const pad = (n, l) => String(n).padStart(l, "0");
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Visibilidad en km -> código VV (Tabla 6 cubana).
    null (sin dato) -> "//" (falta el dato, nunca se inventa un valor). */
function vvDeKm(km) {
  if (km == null || km === "" || isNaN(km)) return "//";
  km = Number(km);
  if (km < 0.1) return "00";
  if (km <= 5.0) return pad(Math.round(km * 10), 2);
  if (km < 5.5) return "50"; // 5,0 km
  if (km < 6) return "56";   // 5,5 km -> 6 km (el 51-55 no se usa)
  if (km <= 30) return pad(Math.round(km) + 50, 2);
  if (km <= 70) return pad(80 + Math.round((km - 30) / 5), 2);
  return "89";
}
/** Código VV -> visibilidad en km (aproximada, Tabla 6 cubana).
    Se busca en VV_TABLA: antes el caso 90-99 devolvía el propio
    código como km (vvAKm("90") daba 90 km, falso). */
function vvAKm(vv) {
  if (vv === "//") return null;
  const e = VV_TABLA.find((x) => x.c === vv);
  return e ? e.km : null;
}

/** Cantidad de lluvia en mm -> código RRR (Tabla 12).
    null (sin dato) -> "///" (falta el dato). */
function rrrDeMm(mm, traza) {
  if (traza) return "990";
  if (mm == null || mm === "" || isNaN(mm)) return "///";
  mm = Number(mm);
  if (mm === 0) return "000";
  if (mm > 0 && mm < 1) return pad(990 + Math.round(mm * 10), 3);
  if (mm >= 1 && mm <= 989) return pad(Math.round(mm), 3);
  return null; // fuera de rango
}
/** Código RRR -> mm (null si no se puede). */
function rrrAMm(rrr) {
  const v = Number(rrr);
  if (v === 0) return 0;
  if (v === 990) return 0; // traza: se muestra como "traza"
  if (v >= 991 && v <= 999) return (v - 990) / 10;
  if (v >= 1 && v <= 989) return v;
  return null;
}
const esTrazaRRR = (rrr) => rrr === "990";

/** Temperatura en °C -> "snTTT" (signo + décimas).
    null (sin dato) -> "0///" (signo 0 + barritas): el grupo queda
    "10///" (5 caracteres, como en FM-12). ANTES tempCod(null) daba
    "000" (0,0 °C), un dato FALSO; y "///" solo (3 caracteres) dejaba
    el grupo corto ("1///"). Nunca se inventa un valor. */
function tempCod(temp) {
  if (temp == null || temp === "" || isNaN(temp)) return "0///";
  const sn = Number(temp) < 0 ? "1" : "0";
  return sn + pad(Math.round(Math.abs(Number(temp)) * 10), 3);
}
/** Presión en hPa -> 4 cifras (se omite el millar; inverso del decodificador).
    null (sin dato) -> "////" (falta el dato). */
function presCod(hpa) {
  if (hpa == null || hpa === "" || isNaN(hpa)) return "////";
  let v = Math.round((Number(hpa) - 1000) * 10);
  v = ((v % 10000) + 10000) % 10000;
  return pad(v, 4);
}
/** Altura de la base de la nube en metros -> código hh (2 cifras o //). */
function hhDeMetros(m) {
  if (m == null || m === "" || isNaN(m)) return "//";
  m = Number(m);
  if (m < 30) return "00";
  if (m <= 1500) return pad(Math.round(m / 30), 2);
  if (m <= 9000) return pad(50 + Math.round(m / 300), 2);
  return pad(80 + Math.round((m - 9000) / 1500), 2);
}
/** Código hh -> altura aproximada en metros. */
function hhAMetros(hh) {
  if (hh === "//") return null;
  const v = Number(hh);
  if (v === 0) return 15;
  if (v >= 1 && v <= 50) return v * 30;
  if (v >= 56 && v <= 80) return (v - 50) * 300;
  if (v >= 81 && v <= 88) return 9000 + (v - 80) * 1500;
  return null;
}

/* ---------------- Validación ------------------------------------------ */
/** Devuelve una lista de problemas (cadenas) para una observación.
    DATO FALTANTE (Henry, 28 nov 2026): cada variable puede marcarse
    como faltante (obs.faltaX = true) cuando no se puede medir (sin
    instrumento). Una variable marcada como faltante NO se exige: la
    observación se completa y se guarda igual, con barritas en el código.
    SIN DEPENDENCIAS (corrección de Henry, 28 nov 2026): cada flag es
    independiente — falta la temperatura NO marca el rocío, falta la
    presión en la estación NO marca la del nivel del mar, y la
    dirección y la velocidad del viento se marcan por separado. */
function validar(obs) {
  const err = [];
  // Cada flag de dato faltante es independiente (Henry, 28 nov 2026):
  // ninguno marca a otro automáticamente.
  const faltaTemp = obs.faltaTemp === true;
  const faltaRocio = obs.faltaRocio === true;
  const faltaPEst = obs.faltaPEst === true;
  const faltaPMar = obs.faltaPMar === true;
  const faltaVientoDir = obs.faltaVientoDir === true;
  const faltaVientoVel = obs.faltaVientoVel === true;
  const faltaVis = obs.faltaVis === true;
  const faltaNub = obs.faltaNub === true;
  const faltaTendCambio = obs.faltaTendCambio === true;
  const req = (campo, nombre) => {
    if (obs[campo] == null || obs[campo] === "" || obs[campo] === undefined)
      err.push("Falta: " + nombre);
  };
  if (!ESTACIONES.some((e) => e.codigo === obs.estacion && !e.pendiente))
    err.push("Estación no válida (elige una estación de la lista).");
  if (!obs.fecha || !/^\d{4}-\d{2}-\d{2}$/.test(obs.fecha)) err.push("Fecha no válida.");
  if (!HORAS_SINOPTICAS.includes(Number(obs.hora))) err.push("Hora no válida: usa una hora sinóptica (00, 03, 06, 09, 12, 15, 18, 21 UTC).");
  if (!faltaTemp) req("temp", "temperatura del aire");
  if (!faltaRocio) req("rocio", "punto de rocío");
  if (!faltaPEst) req("pEst", "presión en la estación");
  if (!faltaPMar) req("pMar", "presión a nivel del mar");
  // Tendencia: 'a' puede faltar (valor "/") y el cambio puede faltar.
  if (obs.tendA == null || obs.tendA === "") err.push("Falta: tendencia de la presión (a)");
  if (!faltaTendCambio && (obs.tendCambio == null || obs.tendCambio === "")) err.push("Falta: cambio de presión en 3 horas.");
  if (!faltaVis && obs.vv == null) req("visKm", "visibilidad");
  req("h", "altura de la base de la nube más baja");
  if (!faltaNub) req("nubTotal", "nubosidad total");
  if (obs.vientoCalma !== true) {
    if (!faltaVientoDir) req("vientoDir", "dirección del viento");
    if (!faltaVientoVel) req("vientoVel", "velocidad del viento");
  }
  // El tiempo solo se exige si el grupo 7 va en el código: con iX
  // rellenado a mano en 2 o 3 el grupo 7 se omite y las casillas de
  // ww/w1/w2 se esconden (Henry, 28 nov 2026), así que no hay nada que
  // llenar. En "Automático" el iX efectivo sale de los datos y la
  // exigencia se mantiene como antes.
  const grupo7Omitido = obs.iXModo === "manual" && obs.iX !== "1";
  if (obs.sinTiempo !== true && !grupo7Omitido) {
    if (!obs.faltaWw) req("ww", "tiempo presente (ww)");
    if (!obs.faltaW1) req("w1", "tiempo pasado W1");
    if (!obs.faltaW2) req("w2", "tiempo pasado W2");
  }
  req("nh", "nubosidad de nubes bajas (Nh)");
  req("cl", "tipo de nube baja (CL)");
  req("cm", "tipo de nube media (CM)");
  req("ch", "tipo de nube alta (CH)");
  req("sueloE", "estado del suelo (E)");
  // Máx/mín y cambio 24 h: obligatorios solo en las principales. En las
  // intermedias los campos están visibles (la Sección 3 está en todas
  // las horas) y si se llenan, los grupos salen en el código; pero las
  // observaciones reales del día 01 (Santa Lucía 03 UTC, San Juan 09 UTC)
  // NO traen 1/2/58/59/7, así que exigirlos bloquearía el guardado.
  // Con dato faltante marcado, también se dan por cumplidos.
  if (esPrincipal(obs.hora)) {
    if (!obs.faltaTMax) req("tMax", "temperatura máxima (hora principal)");
    if (!obs.faltaTMin) req("tMin", "temperatura mínima (hora principal)");
    if (!obs.faltaCambio24h && (obs.cambio24h == null || obs.cambio24h === ""))
      err.push("Falta: cambio de presión en 24 horas (hora principal).");
  }
  const num = (v, min, max, nombre) => {
    if (v == null || v === "" || isNaN(v)) return;
    if (Number(v) < min || Number(v) > max)
      err.push(nombre + " fuera de rango (" + min + " a " + max + ").");
  };
  num(obs.temp, -10, 45, "Temperatura");
  num(obs.rocio, -10, 45, "Punto de rocío");
  num(obs.pEst, 950, 1050, "Presión en la estación");
  num(obs.pMar, 950, 1050, "Presión a nivel del mar");
  num(obs.vientoVel, 0, 99, "Velocidad del viento");
  num(obs.vientoDir, 0, 360, "Dirección del viento");
  num(obs.visKm, 0, 99, "Visibilidad");
  num(obs.nubTotal, 0, 9, "Nubosidad total");
  num(obs.tMax, -10, 45, "Temperatura máxima");
  num(obs.tMin, -10, 45, "Temperatura mínima");
  num(obs.evap, 0, 50, "Evaporación");
  num(obs.lluvia6h, 0, 989, "Lluvia en 6 horas");
  num(obs.lluvia3h, 0, 989, "Lluvia en 3 horas");
  num(obs.lluvia24h, 0, 999.8, "Lluvia en 24 horas");
  if (obs.temp != null && obs.rocio != null && Number(obs.rocio) > Number(obs.temp))
    err.push("El punto de rocío no puede ser mayor que la temperatura.");
  if (obs.tMax != null && obs.tMin != null && Number(obs.tMax) < Number(obs.tMin))
    err.push("La máxima no puede ser menor que la mínima.");
  if (obs.tMax != null && obs.temp != null && Number(obs.tMax) < Number(obs.temp))
    err.push("La máxima no puede ser menor que la temperatura de ahora.");
  if (obs.tMin != null && obs.temp != null && Number(obs.tMin) > Number(obs.temp))
    err.push("La mínima no puede ser mayor que la temperatura de ahora.");
  if (obs.tendA != null && obs.tendCambio != null && obs.tendCambio !== "") {
    const c = Number(obs.tendCambio);
    if ("0123".includes(obs.tendA) && c < 0)
      err.push("Con tendencia " + obs.tendA + " (" + TENDENCIA[obs.tendA] + ") el cambio debe ser positivo o cero.");
    if ("5678".includes(obs.tendA) && c > 0)
      err.push("Con tendencia " + obs.tendA + " (" + TENDENCIA[obs.tendA] + ") el cambio debe ser negativo o cero.");
    if (obs.tendA === "4" && c !== 0)
      err.push("Con tendencia 4 (estable) el cambio debe ser 0.");
  }
  if (obs.vientoCalma === true && obs.vientoVel != null && Number(obs.vientoVel) !== 0)
    err.push("Si el viento está en calma, la velocidad debe ser 0.");
  return err;
}

/* ---------------- iR e iX: derivación automática (FM-12, tablas 3 y 4) --
   Cuando el observador NO los rellena (obs.iR / obs.iX ausentes o
   "auto"), la página los calcula de los grupos que de verdad van.
   iR (tabla 3): 0 = grupo 6 en Sec1 y Sec3; 1 = solo Sec1; 2 = solo
   Sec3; 3 = en ninguna (lluvia = 0). iR=4 ("sin datos") no se deriva:
   cuando falta el dato la página escribe el grupo con "///", así que
   el grupo SÍ está incluido y cuenta como tal (el 4 solo lo pone el
   observador a mano, cuando no hay dato de lluvia en absoluto).
   Grupo 6 Sec1: en horas principales siempre va (aunque sea 0 mm:
   "60001", como en las SM reales); en intermedias solo si llovió
   (cantidad > 0 o traza) o si falta el dato ("6///1").
   Grupo 6 Sec3 (lluvia 3 h): SOLO si llovió en ese periodo (cantidad
   > 0 o traza) o si falta el dato ("6///7"). Si no llovió (0 mm) el
   grupo NO va: antes se generaba "60007" con 0 mm y además corrompía
   iR (ponía 0 cuando debía ser 1, ej. 02470 en vez de 12470).
   iX (tabla 4, estaciones con personal): 1 = grupo 7 incluido;
   2 = grupo 7 omitido (sin fenómeno significativo); 3 = grupo 7
   omitido (sin observación, datos no disponibles: ww, w1 y w2 todos
   faltantes o en blanco). */
function derivarIRIX(obs) {
  const lluvia6hNum = (obs.lluvia6h != null && obs.lluvia6h !== "") ? Number(obs.lluvia6h) : null;
  const lluvia3hNum = (obs.lluvia3h != null && obs.lluvia3h !== "") ? Number(obs.lluvia3h) : null;
  const incluirSec1 = (obs.faltaLluvia6h === true) || esPrincipal(obs.hora)
    || obs.lluvia6hTraza === true || (lluvia6hNum != null && lluvia6hNum > 0);
  const incluirSec3 = (obs.faltaLluvia3h === true) || obs.lluvia3hTraza === true
    || (lluvia3hNum != null && lluvia3hNum > 0);
  let iR;
  if (incluirSec1 && incluirSec3) iR = "0";
  else if (incluirSec1) iR = "1";
  else if (incluirSec3) iR = "2";
  else iR = "3";
  const sinDatosTiempo = !obs.sinTiempo
    && (obs.faltaWw || obs.ww == null || obs.ww === "")
    && (obs.faltaW1 || obs.w1 == null || obs.w1 === "")
    && (obs.faltaW2 || obs.w2 == null || obs.w2 === "");
  const iX = obs.sinTiempo ? "2" : (sinDatosTiempo ? "3" : "1");
  return { iR, iX };
}

/* ---------------- Generador del código AAXX ---------------------------- */
/**
 * obs: objeto con los campos del formulario (ver app.js).
 * Devuelve { synop, grupos, iR, iX, advertencias }.
 * El synop es el mensaje completo AAXX ... = (sin NNNN; el NNNN cierra
 * la transmisión, no el mensaje).
 */
function generarSynop(obs) {
  const adv = [];
  // Un campo vacío llega como null y en JS "8" + null da "8null": en
  // SYNOP el dato que falta es "/" (Henry, 29 nov 2026: la barra en
  // vivo mostraba "8nullnullnullnull" y "3null///" con el formulario
  // vacío). c1() convierte null/"" en "/".
  const c1 = (v) => (v == null || v === "" ? "/" : v);
  const dia = obs.fecha.slice(8, 10);
  const GG = pad(obs.hora, 2);
  const iw = "1"; // viento en m/s, medido con instrumento
  const sec1 = [];
  // SIN DEPENDENCIAS (Henry, 28 nov 2026): cada flag es independiente;
  // ninguno marca a otro automáticamente.
  const faltaTemp = obs.faltaTemp === true;
  const faltaRocio = obs.faltaRocio === true;
  const faltaPEst = obs.faltaPEst === true;
  const faltaPMar = obs.faltaPMar === true;
  const faltaVientoDir = obs.faltaVientoDir === true;
  const faltaVientoVel = obs.faltaVientoVel === true;
  const faltaLluvia6h = obs.faltaLluvia6h === true;
  const faltaLluvia3h = obs.faltaLluvia3h === true;
  const faltaLluvia24h = obs.faltaLluvia24h === true;
  const faltaVis = obs.faltaVis === true;
  const faltaNub = obs.faltaNub === true;
  const faltaTendCambio = obs.faltaTendCambio === true;
  // --- iR iX h VV (FM-12, tablas 3 y 4) ---
  // El observador puede RELLENAR el iR y el iX (Henry, 28 nov 2026):
  // son los identificativos de clave y MANDAN sobre la estructura del
  // mensaje: los grupos 6 (lluvia) y 7 (tiempo) dependen de ellos. Si
  // el observador no los toca (obs.iR / obs.iX ausentes o "auto"), se
  // calculan solos con derivarIRIX (como antes). Esto NO es volver a
  // lo arbitrario que criticó el colega: lo arbitrario era un valor
  // fijo sin mirar los datos; aquí decide el observador y los grupos
  // obedecen, o decide el cálculo y el observador lo ve.
  const lluvia6hNum = (obs.lluvia6h != null && obs.lluvia6h !== "") ? Number(obs.lluvia6h) : null;
  const lluvia3hNum = (obs.lluvia3h != null && obs.lluvia3h !== "") ? Number(obs.lluvia3h) : null;
  const lluvia24hNum = (obs.lluvia24h != null && obs.lluvia24h !== "") ? Number(obs.lluvia24h) : null;
  const auto = derivarIRIX(obs);
  const iR = ("01234".includes(obs.iR) ? String(obs.iR) : auto.iR);
  const iX = ("123".includes(obs.iX) ? String(obs.iX) : auto.iX);
  const iRfinal = iR;
  // Los grupos dependen del iR y el iX EFECTIVOS (los que mandan),
  // no de la derivación: si el observador pone iR=2, el grupo 6 de la
  // Sección 1 NO va aunque lloviera en 6 h (y se le avisa abajo).
  const incluirSec1Lluvia = iR === "0" || iR === "1";
  const incluirSec3Lluvia = iR === "0" || iR === "2";
  // "Hay lluvia" respeta el faltante (leerFormulario anula el valor
  // cuando se marca "falta el dato"; aquí se hace lo mismo por si el
  // objeto viene de otra vía, como el admin o los tests).
  const hayLluvia6h = !faltaLluvia6h && lluvia6hNum != null && lluvia6hNum > 0;
  const hayLluvia3h = !faltaLluvia3h && lluvia3hNum != null && lluvia3hNum > 0;
  const traza6h = !faltaLluvia6h && obs.lluvia6hTraza === true;
  const traza3h = !faltaLluvia3h && obs.lluvia3hTraza === true;
  // Avisos de coherencia (no bloquean el guardado; el observador ve
  // qué dato se queda fuera del código o qué grupo va con ///).
  if (esPrincipal(obs.hora) && (iR === "2" || iR === "3"))
    adv.push("En horas principales el grupo 6 de la Sección 1 siempre va: el iR=" + iR + " no corresponde (usa 0, 1 o 4).");
  if (incluirSec1Lluvia && !faltaLluvia6h && lluvia6hNum == null)
    adv.push("El grupo 6 de la Sección 1 va (iR=" + iR + ") pero no llenaste la lluvia de 6 h: se codifica ///.");
  if (incluirSec3Lluvia && !faltaLluvia3h && lluvia3hNum == null)
    adv.push("El grupo 6 de la Sección 3 va (iR=" + iR + ") pero no llenaste la lluvia de 3 h: se codifica ///.");
  if (!incluirSec1Lluvia && (hayLluvia6h || traza6h))
    adv.push("Llenaste lluvia en 6 h (" + (traza6h ? "traza" : lluvia6hNum + " mm") + ") pero el iR=" + iR + " dice que el grupo 6 no va en la Sección 1: no se codifica.");
  if (!incluirSec1Lluvia && faltaLluvia6h && (iR === "2" || iR === "3"))
    adv.push("Marcaste que falta la lluvia de 6 h pero el iR=" + iR + " dice que el grupo 6 no va en la Sección 1: ese faltante no se codifica.");
  if (!incluirSec3Lluvia && (hayLluvia3h || traza3h))
    adv.push("Llenaste lluvia en 3 h (" + (traza3h ? "traza" : lluvia3hNum + " mm") + ") pero el iR=" + iR + " dice que el grupo 6 no va en la Sección 3: no se codifica.");
  if (!incluirSec3Lluvia && faltaLluvia3h && (iR === "1" || iR === "3"))
    adv.push("Marcaste que falta la lluvia de 3 h pero el iR=" + iR + " dice que el grupo 6 no va en la Sección 3: ese faltante no se codifica.");
  const tiempoLleno = (!obs.faltaWw && obs.ww != null && obs.ww !== "") || (!obs.faltaW1 && obs.w1 != null && obs.w1 !== "") || (!obs.faltaW2 && obs.w2 != null && obs.w2 !== "");
  if (iX !== "1" && tiempoLleno)
    adv.push("Llenaste el tiempo (ww/w1/w2) pero el iX=" + iX + " dice que el grupo 7 no va: no se codifica.");
  if (iX === "1" && !tiempoLleno)
    adv.push("El grupo 7 va (iX=1) pero no llenaste el tiempo presente ni pasado: se codifica con ///.");
  const vv = faltaVis ? "//" : (obs.vv ? obs.vv : (obs.vvEspecial ? obs.vvEspecial : vvDeKm(obs.visKm)));
  const h = (obs.h == null || obs.h === "") ? "/" : obs.h;
  sec1.push(iRfinal + iX + h + vv);
  // --- N dd ff ---
  const N = faltaNub ? "/" : ((obs.nubTotal == null || obs.nubTotal === "") ? "/" : pad(obs.nubTotal, 1));
  // Dirección y velocidad del viento son independientes (Henry, 28 nov
  // 2026): puede faltar una con la otra presente (N//ff o Ndd//).
  // "Calma" es un valor, no un faltante.
  let dd, ff;
  if (faltaVientoDir) dd = "//";
  else if (obs.vientoCalma) dd = "00";
  else if (obs.vientoDir == null) dd = "//";
  else {
    // dd en decenas de grados: 36 = 360° (norte); 00 solo significa calma
    let ddNum = Math.round(Number(obs.vientoDir) / 10);
    if (ddNum <= 0) ddNum = 36;
    if (ddNum > 36) ddNum = 36;
    dd = pad(ddNum, 2);
  }
  if (faltaVientoVel) ff = "//";
  else if (obs.vientoCalma) ff = "00";
  else if (obs.vientoVel == null) ff = "//";
  else ff = pad(Math.round(Number(obs.vientoVel)), 2);
  sec1.push(N + dd + ff);
  // --- temperatura, rocío, presiones, tendencia ---
  // Un valor nulo es dato FALTANTE: se escribe con barritas, nunca se
  // inventa un 0 (tempCod(null) antes daba "000" = 0,0 °C, un dato falso).
  sec1.push("1" + tempCod(faltaTemp ? null : obs.temp));
  sec1.push("2" + tempCod(faltaRocio ? null : obs.rocio));
  sec1.push("3" + presCod(faltaPEst ? null : obs.pEst));
  sec1.push("4" + presCod(faltaPMar ? null : obs.pMar));
  // Tendencia: 'a' puede faltar ("/") y el cambio puede faltar ("///").
  const ppp = (faltaTendCambio || obs.tendCambio == null || obs.tendCambio === "")
    ? "///" : pad(Math.round(Math.abs(Number(obs.tendCambio)) * 10), 3);
  const a = (obs.tendA == null || obs.tendA === "") ? "/" : obs.tendA;
  sec1.push("5" + a + ppp);
  // --- grupo 6 (lluvia, Sección 1) ---
  if (incluirSec1Lluvia) {
    // Sin dato y sin marcar "falta": se codifica ///, nunca "000"
    // (antes un campo vacío en hora principal inventaba 0,0 mm, el
    // mismo error que el de tempCod(null) -> 0,0 °C; Henry, 28 nov).
    const rrr = faltaLluvia6h ? "///"
      : (lluvia6hNum != null ? rrrDeMm(obs.lluvia6h, obs.lluvia6hTraza) : "///");
    sec1.push("6" + rrr + "1"); // tR=1 -> 6 horas
  }
  // --- grupo 7 (tiempo presente y pasado) ---
  // Solo va si iX=1. Con iX=2 (sin fenómeno) o iX=3 (sin datos) se omite.
  if (iX === "1") {
    const ww = (obs.faltaWw || obs.ww == null || obs.ww === "") ? "//" : obs.ww;
    const w1 = (obs.faltaW1 || obs.w1 == null || obs.w1 === "") ? "/" : obs.w1;
    const w2 = (obs.faltaW2 || obs.w2 == null || obs.w2 === "") ? "/" : obs.w2;
    sec1.push("7" + ww + w1 + w2);
  }
  // --- grupo 8 (nubes) ---
  sec1.push("8" + c1(obs.nh) + c1(obs.cl) + c1(obs.cm) + c1(obs.ch));
  // --- grupo 9 (hora real, solo si difiere más de 10 min de la hora estándar) ---
  if (obs.horaReal) {
    const [rh, rm] = obs.horaReal.split(":").map(Number);
    const difMin = Math.abs(rh * 60 + rm - Number(obs.hora) * 60);
    if (difMin > 10) sec1.push("9" + pad(rh, 2) + pad(rm, 2));
  }
  // --- Sección 3 ---
  const sec3 = [];
  const mes = Number(obs.fecha.slice(5, 7));
  if (enTemporadaCiclonica(mes)) {
    // 0CsDlDmDH (Región IV, temporada ciclónica). "9" = desconocida.
    const compas = (v) => (v == null || v === "" ? "9" : v);
    sec3.push("0" + compas(obs.cs) + compas(obs.dl) + compas(obs.dm) + compas(obs.dh));
  }
  // (El 56 va más abajo, tras la evaporación: CAMBIO 23.)
  // Grupos 1 y 2 (máx/mín): SOLO en las horas principales (00, 06, 12,
  // 18). En las intermedias no van, ni con barritas (Henry, 28 nov
  // 2026): las casillas ni aparecen, y un valor copiado o de un
  // borrador tampoco se cuela en el código.
  if (esPrincipal(obs.hora)) {
    if (obs.faltaTMax) sec3.push("1////");
    else if (obs.tMax != null && obs.tMax !== "") sec3.push("1" + tempCod(obs.tMax));
    if (obs.faltaTMin) sec3.push("2////");
    else if (obs.tMin != null && obs.tMin !== "") sec3.push("2" + tempCod(obs.tMin));
  }
  // 3EsnTsTs: E + temperatura mínima del suelo (siempre /// en Cuba)
  let tsTs = "///";
  if (obs.sueloTmin != null && obs.sueloTmin !== "") tsTs = tempCod(obs.sueloTmin);
  sec3.push("3" + c1(obs.sueloE) + tsTs);
  // 5EEEiE: evaporación, solo a las 12 UTC (decisión nacional, 28 nov
  // 2026). El FM-12 permite 00/06/12, pero en Cuba solo va a las 12.
  if (Number(obs.hora) === 12 &&
      obs.evap != null && obs.evap !== "") {
    sec3.push("5" + pad(Math.round(Number(obs.evap) * 10), 3) + (obs.evapInstr || "0"));
  }
  // 56DLDMDH (fuera de temporada, CAMBIO 23): direcciones en decenas
  // de grados; "//" cuando falta el dato. Va DESPUÉS de la evaporación
  // y ANTES del 57: el 56 es de la familia del 5 (orden FM-12 y del
  // observador, 2 dic 2026), no va primero como el 0. Y es OPCIONAL:
  // si no hay ninguna dirección medida, el grupo no se pone (después
  // del 333 todos los grupos son opcionales: sin dato no se incluye).
  if (!enTemporadaCiclonica(mes)) {
    const hayDir = (obs.dirBajas != null && obs.dirBajas !== "") ||
      (obs.dirMedias != null && obs.dirMedias !== "") ||
      (obs.dirAltas != null && obs.dirAltas !== "");
    if (hayDir) {
      const d = (g) => (g == null || g === "" ? "//" : pad(Math.round(Number(g) / 10) % 36, 2));
      sec3.push("56" + d(obs.dirBajas) + d(obs.dirMedias) + d(obs.dirAltas));
    }
  }
  // 57CDaeC (opcional)
  if (obs.g57) sec3.push("57" + c1(obs.g57C) + c1(obs.g57Da) + c1(obs.g57Ec));
  // 58/59: cambio de presión en 24 h (todas las horas). Si falta, se omite.
  if (!obs.faltaCambio24h && obs.cambio24h != null && obs.cambio24h !== "") {
    const c = Number(obs.cambio24h);
    sec3.push((c >= 0 ? "58" : "59") + pad(Math.round(Math.abs(c) * 10), 3));
  }
  // 6RRRtR (lluvia 3 h, Sección 3): solo si llovió (> 0 o traza) o
  // falta el dato. Con 0 mm el grupo se omite (antes salía "60007").
  if (incluirSec3Lluvia) {
    const rrr3 = faltaLluvia3h ? "///" : rrrDeMm(obs.lluvia3h, obs.lluvia3hTraza);
    sec3.push("6" + rrr3 + "7"); // tR=7 -> 3 horas
  }
  // 7R24 (lluvia 24 h, décimas de mm; todas las horas): solo si llovió
  // (> 0 o traza) o falta el dato. Con 0 mm el grupo se omite (antes
  // salía "70000"). No influye en iR (iR solo mira el grupo 6).
  if (faltaLluvia24h) sec3.push("7////");
  else if (obs.lluvia24hTraza) sec3.push("79999");
  else if (lluvia24hNum != null && lluvia24hNum > 0) {
    sec3.push("7" + pad(Math.round(lluvia24hNum * 10), 4));
  }
  // 8NChh (capas de nubes, repetible)
  (obs.capas || []).forEach((c) => {
    if (c.n == null || c.n === "") return;
    sec3.push("8" + c.n + c.tipo + hhDeMetros(c.baseM));
  });
  // --- Sección 5 (nacional, Cuba) ---
  const sec5 = [];
  if (obs.sec5g1) {
    sec5.push("1" + pad(Math.round(Number(obs.sec5DirBajas) / 10) % 36, 2) + c1(obs.sec5VelBajas));
  }
  if (obs.sec5g2) {
    const d = (g) => pad(Math.round(Number(g) / 10) % 36, 2);
    sec5.push("2" + d(obs.sec5DirMedias) + d(obs.sec5DirAltas));
  }
  // --- Armar el mensaje ---
  const lineas = ["AAXX " + dia + GG + iw, obs.estacion + " " + sec1.join(" ")];
  if (sec3.length) lineas.push("333 " + sec3.join(" "));
  if (sec5.length) lineas.push("555 " + sec5.join(" "));
  const synop = lineas.join("\n") + "=";
  return { synop, iR: iRfinal, iX, advertencias: adv };
}

/* ---------------- Decodificación (para la página del administrador) ---- */
/** Un grupo con barritas ("///", "////") es un dato FALTANTE, no un
    número: Number("///") es NaN y el admin mostraría "Temperatura: NaN °C".
    Devuelve null cuando el texto tiene barras, si no el número. */
function numFalta(txt) {
  if (txt == null) return null;
  if (String(txt).indexOf("/") !== -1) return null;
  const n = Number(txt);
  return isNaN(n) ? null : n;
}
/** Decodifica un mensaje SYNOP a un objeto con valores legibles. */
function decodificar(synopText) {
  const m = synopText.match(/AAXX\s+(\d{5})\s+([\s\S]*?)=/);
  if (!m) return null;
  const yyGGiw = m[1];
  const g = m[2].trim().split(/\s+/);
  const d = {
    dia: yyGGiw.slice(0, 2), hora: yyGGiw.slice(2, 4), iw: yyGGiw[4],
    estacion: g[0], grupos: g,
  };
  d.iR = g[1][0]; d.iX = g[1][1]; d.h = g[1][2]; d.vv = g[1].slice(3, 5);
  d.visKm = vvAKm(d.vv);
  d.nubTotal = g[2][0];
  // Viento: dd y ff pueden faltar por separado (N//ff o Ndd//); si
  // faltan los dos, el grupo es N////. Nunca NaN.
  const ddTxt = g[2].slice(1, 3), ffTxt = g[2].slice(3, 5);
  d.vientoDir = ddTxt === "//" ? null : Number(ddTxt) * 10;
  d.vientoVel = ffTxt === "//" ? null : Number(ffTxt);
  d.vientoFalta = ddTxt === "//" && ffTxt === "//";
  d.vientoCalma = d.vientoDir === 0 && d.vientoVel === 0;
  let i = 3;
  d.sec1 = {};
  while (i < g.length && g[i] !== "333" && g[i] !== "555") {
    const grp = g[i]; const k = grp[0];
    if (k === "1") { const v = numFalta(grp.slice(2, 5)); d.sec1.temp = v == null ? null : (grp[1] === "1" ? -1 : 1) * v / 10; }
    else if (k === "2") { const v = numFalta(grp.slice(2, 5)); d.sec1.rocio = v == null ? null : (grp[1] === "1" ? -1 : 1) * v / 10; }
    else if (k === "3") { const v = numFalta(grp.slice(1, 5)); d.sec1.pEst = v == null ? null : 1000 + v / 10; }
    else if (k === "4") { const v = numFalta(grp.slice(1, 5)); d.sec1.pMar = v == null ? null : 1000 + v / 10; }
    else if (k === "5") { d.sec1.tendA = grp[1]; const v = numFalta(grp.slice(2, 5)); d.sec1.tendCambio = v == null ? null : v / 10; }
    else if (k === "6") {
      d.sec1.lluvia = rrrAMm(grp.slice(1, 4));
      d.sec1.lluviaTraza = esTrazaRRR(grp.slice(1, 4));
      d.sec1.lluviaTR = grp[4];
    }
    else if (k === "7") { d.sec1.ww = grp.slice(1, 3); d.sec1.w1 = grp[3]; d.sec1.w2 = grp[4]; }
    else if (k === "8") { d.sec1.nh = grp[1]; d.sec1.cl = grp[2]; d.sec1.cm = grp[3]; d.sec1.ch = grp[4]; }
    else if (k === "9") d.sec1.horaReal = grp.slice(1, 5);
    i++;
  }
  d.sec3 = [];
  if (i < g.length && g[i] === "333") {
    i++;
    while (i < g.length && g[i] !== "555") { d.sec3.push(g[i]); i++; }
  }
  d.sec5 = [];
  if (i < g.length && g[i] === "555") {
    i++;
    while (i < g.length) { d.sec5.push(g[i]); i++; }
  }
  // Extraer de la Sección 3 los valores útiles
  d.tMax = null; d.tMin = null; d.lluvia24h = null; d.cambio24h = null; d.evap = null;
  d.dirBajas = null; d.dirMedias = null; d.dirAltas = null;
  d.sec3.forEach((grp) => {
    if (grp[0] === "1") { const v = numFalta(grp.slice(2, 5)); d.tMax = v == null ? null : (grp[1] === "1" ? -1 : 1) * v / 10; }
    else if (grp[0] === "2") { const v = numFalta(grp.slice(2, 5)); d.tMin = v == null ? null : (grp[1] === "1" ? -1 : 1) * v / 10; }
    else if (grp[0] === "5" && grp[1] === "8") d.cambio24h = Number(grp.slice(2, 5)) / 10;
    else if (grp[0] === "5" && grp[1] === "9") d.cambio24h = -Number(grp.slice(2, 5)) / 10;
    else if (grp.indexOf("56") === 0 && grp.length === 5) {
      // Grupo 56 histórico (2021-2025, CAMBIO 18): "56" + 3 dígitos de
      // la Tabla 20 (COMPAS_0: 1=NE 45°, 2=E 90°, 3=SE 135°, 4=S 180°,
      // 5=SO 225°, 6=O 270°, 7=NO 315°, 8=N 0°; 0=sin movimiento,
      // 9=desconocida). NO es evaporación: sin esta guarda un "56900"
      // se leía como 69,0 mm. (Una evaporación válida nunca empieza
      // por "56": serían 60 mm o más, fuera del rango 0-50.)
      const g56 = (c) => (c === "0" || c === "9" ? null : (Number(c) % 8) * 45);
      d.dirBajas = g56(grp[2]); d.dirMedias = g56(grp[3]); d.dirAltas = g56(grp[4]);
    }
    else if (grp[0] === "5" && grp[1] !== "7") d.evap = Number(grp.slice(1, 4)) / 10;
    else if (grp[0] === "6") { d.lluvia3h = rrrAMm(grp.slice(1, 4)); d.lluvia3hTraza = esTrazaRRR(grp.slice(1, 4)); }
    else if (grp[0] === "7") {
      const v = numFalta(grp.slice(1, 5));
      d.lluvia24h = grp.slice(1, 5) === "9999" ? 0 : (v == null ? null : v / 10);
      d.lluvia24hTraza = grp.slice(1, 5) === "9999";
    }
  });
  return d;
}

/** Texto legible de una observación decodificada (para la vista 7). */
function resumenDecodificado(d) {
  const est = ESTACIONES.find((e) => e.codigo === d.estacion);
  const L = [];
  L.push("Estación: " + (est ? est.nombre + " (" + d.estacion + ")" : d.estacion));
  L.push("Fecha: día " + d.dia + " — " + d.hora + ":00 UTC (" + (((Number(d.hora) - 4) % 24 + 24) % 24) + ":00 hora de Cuba)");
  if (d.vientoDir == null && d.vientoVel == null) L.push("Viento: sin dato");
  else if (d.vientoCalma) L.push("Viento: calma");
  else if (d.vientoDir == null) L.push("Viento: dirección sin dato, " + d.vientoVel + " m/s");
  else if (d.vientoVel == null) L.push("Viento: " + d.vientoDir + "°, velocidad sin dato");
  else L.push("Viento: " + d.vientoDir + "° " + d.vientoVel + " m/s");
  L.push("Nubosidad total: " + (d.nubTotal === "/" ? "sin dato" : d.nubTotal + "/8"));
  L.push("Visibilidad: " + (d.vv === "//" ? "sin dato" : (d.visKm != null ? d.visKm + " km" : "código " + d.vv)));
  // Los cuatro valores principales se muestran aunque falten ("sin dato")
  // cuando el grupo existe en el código; si el grupo no existe, se salta.
  if ("temp" in d.sec1) L.push("Temperatura: " + (d.sec1.temp == null ? "sin dato" : d.sec1.temp + " °C"));
  if ("rocio" in d.sec1) L.push("Punto de rocío: " + (d.sec1.rocio == null ? "sin dato" : d.sec1.rocio + " °C"));
  if ("pEst" in d.sec1) L.push("Presión en la estación: " + (d.sec1.pEst == null ? "sin dato" : d.sec1.pEst + " hPa"));
  if ("pMar" in d.sec1) L.push("Presión a nivel del mar: " + (d.sec1.pMar == null ? "sin dato" : d.sec1.pMar + " hPa"));
  if (d.sec1.tendA != null) {
    if (d.sec1.tendA === "/") L.push("Tendencia: sin dato");
    else L.push("Tendencia: " + TENDENCIA[d.sec1.tendA] + (d.sec1.tendCambio == null ? " (cambio sin dato)" : " " + (d.sec1.tendA === "4" ? "0" : ("0123".includes(d.sec1.tendA) ? "+" : "−") + d.sec1.tendCambio) + " hPa/3 h"));
  }
  if (d.sec1.lluvia != null)
    L.push("Lluvia (6 h): " + (d.sec1.lluviaTraza ? "traza" : d.sec1.lluvia + " mm"));
  if (d.sec1.ww) {
    if (d.sec1.ww === "//") L.push("Tiempo presente: sin dato");
    else L.push("Tiempo presente: " + d.sec1.ww + " — " + (WW[d.sec1.ww] || ""));
  }
  if (d.sec1.w1) {
    const f = (v) => (v === "/" ? "sin dato" : v + " (" + (W1W2[v] || "") + ")");
    L.push("Tiempo pasado: W1=" + f(d.sec1.w1) + ", W2=" + f(d.sec1.w2));
  }
  if (d.sec1.cl) L.push("Nubes: CL=" + d.sec1.cl + " (" + (CL[d.sec1.cl] || "") + "), CM=" + d.sec1.cm + " (" + (CM[d.sec1.cm] || "") + "), CH=" + d.sec1.ch + " (" + (CH[d.sec1.ch] || "") + ")");
  if (d.tMax != null) L.push("Temperatura máxima: " + d.tMax + " °C");
  if (d.tMin != null) L.push("Temperatura mínima: " + d.tMin + " °C");
  if (d.cambio24h != null) L.push("Cambio de presión en 24 h: " + (d.cambio24h >= 0 ? "+" : "") + d.cambio24h + " hPa");
  if (d.evap != null) L.push("Evaporación en 24 h: " + d.evap + " mm");
  if (d.lluvia24h != null) L.push("Lluvia en 24 h: " + (d.lluvia24hTraza ? "traza" : d.lluvia24h + " mm"));
  d.sec3.forEach((grp) => {
    if (grp[0] === "0")
      L.push("Cielo en el trópico: Cs=" + grp[1] + ", bajas desde " + (COMPAS_0[grp[2]] || grp[2]) + ", medias " + (COMPAS_0[grp[3]] || grp[3]) + ", altas " + (COMPAS_0[grp[4]] || grp[4]));
    if (grp[0] === "3")
      L.push("Estado del suelo: " + (ESTADO_SUELO[grp[1]] || grp[1]));
    if (grp.startsWith("57"))
      L.push("Nube (grupo 57): " + (TIPONUBE[grp[2]] || grp[2]) + ", se ve desde " + (DIR_57[grp[3]] || grp[3]) + ", cima a " + (EC_57[grp[4]] || grp[4]));
    if (grp[0] === "8")
      L.push("Capa de nubes: " + grp[1] + " octas, tipo " + grp[2] + ", base " + (grp.slice(3, 5) === "//" ? "desconocida" : hhAMetros(grp.slice(3, 5)) + " m"));
  });
  d.sec5.forEach((grp) => {
    if (grp[0] === "1")
      L.push("Nubes bajas (nacional): vienen de " + Number(grp.slice(1, 3)) * 10 + "°, " + (VEL_NUBES[grp.slice(3, 5)] || grp.slice(3, 5)));
    if (grp[0] === "2")
      L.push("Nubes medias y altas (nacional): medias de " + Number(grp.slice(1, 3)) * 10 + "°, altas de " + Number(grp.slice(3, 5)) * 10 + "°");
  });
  return L;
}

/* ---------------- Modo experto: escribir el código AAXX a mano --------
   Henry, 29 nov 2026: el observador experto se sabe los códigos de
   memoria y quiere escribir el AAXX directamente, sin el formulario.
   La página lo lee al momento y le dice si está bien (azul), qué error
   tiene (rojo) o qué le falta / qué aviso hay (ámbar), con las MISMAS
   reglas del panel principal: el mismo decodificador, el mismo
   validar() y el mismo generador. Nada de una segunda copia de las
   reglas que se pueda desviar.

   ORDEN LÓGICO de la revisión (revisarExperto):
   1. Forma (sintaxis): el texto debe empezar por AAXX, traer el
      encabezado de 5 cifras, la estación, el grupo iRiXhVV y el Nddff,
      y cada grupo con su longitud y sus caracteres (dígitos y /). Un
      grupo mal formado es ERROR y se dice cuál es. Un texto a medias
      (sin =) es INCOMPLETO, no un error: el experto todavía está
      escribiendo.
   2. Decodificación: el texto se lee con decodificar(). Si no se puede
      leer, es ERROR.
   3. Adaptación: lo decodificado pasa a la forma del formulario
      (obsDesdeDecodificado), con sus flags falta*: un grupo con
      barritas ("10///") es dato faltante MARCADO (válido); un grupo
      AUSENTE es un error de validar() (el dato no está ni marcado).
   4. Validación: validar(obs) + los mismos chequeos extra que el panel
      muestra en vivo (grupo 56 fuera de temporada, grupo 57 y grupos
      nacionales incompletos). Cada error es ERROR (rojo, no deja guardar).
   5. Regeneración: generarSynop(obs) rearma el código según las reglas
      y se compara grupo a grupo con lo escrito. Sus advertencias y las
      diferencias son AVISOS (ámbar, no bloquean): el dato está, pero el
      código que se guarda es el regenerado (orden canónico, máx/mín
      fuera de las principales, etc.).
   Estado: "vacio" | "incompleto" | "error" | "aviso" | "bien".
   Solo "aviso" y "bien" dejan guardar. */

/** Del objeto decodificado a la forma del formulario (leerFormulario).
    Reglas del adaptador (mismas que el panel):
    - Un grupo con barritas ("10///") es dato FALTANTE marcado
      (falta*=true): es la forma del experto de decir "falta el dato".
    - Un grupo AUSENTE es un error de validar() (falta*=false, valor
      null): el dato no está ni marcado como faltante.
    - "/" en un campo es un VALOR ("no se observa / se desconoce"), no
      un faltante: nh="/", cl="/", h="/", tendA="/" pasan la validación.
    - N="/" (nubosidad total) y vv="//" (visibilidad) NO son valores del
      formulario: van como null + faltaNub/faltaVis (como la opción
      "Sin dato" de sus menús).
    - iR/iX se toman del encabezado tal como los escribió el experto
      (iRModo/iXModo = "manual"): mandan sobre los grupos, como cuando
      se eligen a mano en el panel.
    - El cambio de presión en 24 h (58/59) es el único grupo que se
      OMITE cuando falta el dato: si no hay grupo 58/59, faltaCambio24h
      es true (así lo codifica el generador).
    - La fecha viene de la casilla de fecha de la página (el código solo
      trae el número del día); el día del código debe coincidir con ella.
    - horaReal (grupo 9) se conserva para que el generador lo re-emita. */
function obsDesdeDecodificado(d, fecha) {
  const s1 = d.sec1 || {};
  const sec3 = d.sec3 || [];
  const sec5 = d.sec5 || [];
  const obs = {
    estacion: d.estacion,
    fecha: fecha,
    hora: Number(d.hora),
    nota: "",
    vientoCalma: d.vientoCalma === true,
    vientoDir: d.vientoCalma ? null : d.vientoDir,
    vientoVel: d.vientoCalma ? 0 : d.vientoVel,
    visKm: d.visKm,
    vv: (d.vv === "//" ? null : d.vv),
    h: d.h,
    nubTotal: (d.nubTotal === "/" ? null : d.nubTotal),
    temp: ("temp" in s1) ? s1.temp : null,
    rocio: ("rocio" in s1) ? s1.rocio : null,
    pEst: ("pEst" in s1) ? s1.pEst : null,
    pMar: ("pMar" in s1) ? s1.pMar : null,
    tendA: (s1.tendA != null ? s1.tendA : null),
    // La tendencia (a) dice el signo del cambio: en el código el ppp es
    // siempre positivo (el signo lo lleva la 'a'); en el formulario el
    // cambio lleva su signo. Aquí se repone el signo desde la 'a' para
    // que validar() vea lo mismo que con el panel (a=4 con ppp≠0 queda
    // como error, como en el formulario).
    tendCambio: ("tendCambio" in s1)
      ? (s1.tendCambio == null ? null
        : (s1.tendA === "4" ? s1.tendCambio
          : ("5678".includes(s1.tendA) ? -s1.tendCambio : s1.tendCambio)))
      : null,
    lluvia6h: ("lluvia" in s1) ? s1.lluvia : null,
    lluvia6hTraza: s1.lluviaTraza === true,
    lluvia3h: null,
    lluvia3hTraza: false,
    sinTiempo: d.iX === "2",
    ww: (s1.ww != null && s1.ww !== "//") ? s1.ww : null,
    w1: (s1.w1 != null && s1.w1 !== "/") ? s1.w1 : null,
    w2: (s1.w2 != null && s1.w2 !== "/") ? s1.w2 : null,
    nh: (s1.nh != null ? s1.nh : null),
    cl: (s1.cl != null ? s1.cl : null),
    cm: (s1.cm != null ? s1.cm : null),
    ch: (s1.ch != null ? s1.ch : null),
    tMax: null,
    tMin: null,
    cambio24h: null,
    lluvia24h: null,
    lluvia24hTraza: false,
    evap: null,
    evapInstr: "0",
    cs: null, dl: null, dm: null, dh: null,
    dirBajas: null, dirMedias: null, dirAltas: null,
    sueloE: null, sueloTmin: null,
    g57: false, g57C: null, g57Da: null, g57Ec: null,
    sec5g1: false, sec5DirBajas: null, sec5VelBajas: null,
    sec5g2: false, sec5DirMedias: null, sec5DirAltas: null,
    horaReal: (s1.horaReal ? s1.horaReal.slice(0, 2) + ":" + s1.horaReal.slice(2, 4) : null),
    capas: [],
    iR: d.iR, iX: d.iX, iRModo: "manual", iXModo: "manual",
    faltaTemp: ("temp" in s1) && s1.temp == null,
    faltaRocio: ("rocio" in s1) && s1.rocio == null,
    faltaPEst: ("pEst" in s1) && s1.pEst == null,
    faltaPMar: ("pMar" in s1) && s1.pMar == null,
    faltaTendCambio: ("tendCambio" in s1) && s1.tendCambio == null,
    faltaVis: d.vv === "//",
    faltaNub: d.nubTotal === "/",
    faltaVientoDir: d.vientoCalma !== true && d.vientoDir == null,
    faltaVientoVel: d.vientoCalma !== true && d.vientoVel == null,
    faltaLluvia6h: ("lluvia" in s1) && s1.lluvia == null && !s1.lluviaTraza,
    faltaLluvia3h: false,
    faltaLluvia24h: false,
    faltaTMax: false,
    faltaTMin: false,
    faltaCambio24h: true, // si no hay grupo 58/59, el dato falta
    faltaWw: ("ww" in s1) && (s1.ww == null || s1.ww === "//"),
    faltaW1: ("w1" in s1) && (s1.w1 == null || s1.w1 === "/"),
    faltaW2: ("w2" in s1) && (s1.w2 == null || s1.w2 === "/"),
    faltaDirBajas: false,
    faltaDirMedias: false,
    faltaDirAltas: false,
  };
  // Si falta la dirección o la velocidad, no puede ser calma (misma
  // regla que leerFormulario): "calma" y "falta el dato" no van juntas.
  if (obs.faltaVientoDir || obs.faltaVientoVel) obs.vientoCalma = false;
  // Sección 3: el decodificador no extrae estos grupos; se leen aquí.
  sec3.forEach((grp) => {
    if (grp[0] === "0") {
      obs.cs = grp[1]; obs.dl = grp[2]; obs.dm = grp[3]; obs.dh = grp[4];
    } else if (grp.indexOf("56") === 0) {
      if (grp.length === 5) {
        // Formato histórico (2021-2025, CAMBIO 18): "56" + 3 dígitos
        // de la Tabla 20 (COMPAS_0). 1=NE 45°, 2=E 90°, 3=SE 135°,
        // 4=S 180°, 5=SO 225°, 6=O 270°, 7=NO 315°, 8=N 0°;
        // 0=sin movimiento y 9=desconocida: null y falta, porque el
        // formato actual no tiene código para "sin movimiento" y los
        // dos se escriben "//" (si "0" quedara sin falta, el revisor
        // diría "Falta: dirección..." y sería falso: el dato está).
        // El generador lo reescribe en 8 cifras.
        const g56 = (c) => (c === "0" || c === "9" ? null : (Number(c) % 8) * 45);
        obs.dirBajas = g56(grp[2]); obs.dirMedias = g56(grp[3]); obs.dirAltas = g56(grp[4]);
        obs.faltaDirBajas = grp[2] === "9" || grp[2] === "0";
        obs.faltaDirMedias = grp[3] === "9" || grp[3] === "0";
        obs.faltaDirAltas = grp[4] === "9" || grp[4] === "0";
      } else {
        // 8 cifras actuales: "56" + 3 direcciones de 2 cifras cada
        // una (decenas de grados). Los índices son 2-4, 4-6 y 6-8: un
        // "56050914" es bajas 50°, medias 90°, altas 140°. (Antes se
        // leía 1-3, 3-5 y 5-7 y salían 600/500/910: el "6" del "56"
        // se colaba en la primera dirección. CAMBIO 18.)
        const lee = (s) => (s === "//" ? null : Number(s) * 10);
        obs.dirBajas = lee(grp.slice(2, 4)); obs.dirMedias = lee(grp.slice(4, 6)); obs.dirAltas = lee(grp.slice(6, 8));
        obs.faltaDirBajas = grp.slice(2, 4) === "//";
        obs.faltaDirMedias = grp.slice(4, 6) === "//";
        obs.faltaDirAltas = grp.slice(6, 8) === "//";
      }
    } else if (grp[0] === "1") {
      const v = numFalta(grp.slice(2, 5));
      obs.tMax = v == null ? null : (grp[1] === "1" ? -1 : 1) * v / 10;
      obs.faltaTMax = v == null;
    } else if (grp[0] === "2") {
      const v = numFalta(grp.slice(2, 5));
      obs.tMin = v == null ? null : (grp[1] === "1" ? -1 : 1) * v / 10;
      obs.faltaTMin = v == null;
    } else if (grp[0] === "3") {
      obs.sueloE = grp[1];
      if (grp.length === 6) {
        const v = numFalta(grp.slice(3, 6));
        obs.sueloTmin = v == null ? null : (grp[2] === "1" ? -1 : 1) * v / 10;
      }
    } else if (grp[0] === "5" && grp[1] === "8") {
      obs.cambio24h = Number(grp.slice(2, 5)) / 10;
      obs.faltaCambio24h = false;
    } else if (grp[0] === "5" && grp[1] === "9") {
      obs.cambio24h = -Number(grp.slice(2, 5)) / 10;
      obs.faltaCambio24h = false;
    } else if (grp[0] === "5" && grp[1] !== "7") {
      obs.evap = Number(grp.slice(1, 4)) / 10;
      obs.evapInstr = grp[4] || "0";
    } else if (grp.indexOf("57") === 0) {
      obs.g57 = true; obs.g57C = grp[2]; obs.g57Da = grp[3]; obs.g57Ec = grp[4];
    } else if (grp[0] === "6") {
      obs.lluvia3h = rrrAMm(grp.slice(1, 4));
      obs.lluvia3hTraza = esTrazaRRR(grp.slice(1, 4));
      obs.faltaLluvia3h = obs.lluvia3h == null && !obs.lluvia3hTraza;
    } else if (grp[0] === "7") {
      const v = numFalta(grp.slice(1, 5));
      obs.lluvia24h = grp.slice(1, 5) === "9999" ? 0 : (v == null ? null : v / 10);
      obs.lluvia24hTraza = grp.slice(1, 5) === "9999";
      obs.faltaLluvia24h = v == null && !obs.lluvia24hTraza;
    } else if (grp[0] === "8") {
      obs.capas.push({ nivel: "", tipo: grp[2], n: grp[1], baseM: hhAMetros(grp.slice(3, 5)) });
    }
  });
  // Sección 5 (nacional).
  sec5.forEach((grp) => {
    if (grp[0] === "1") {
      obs.sec5g1 = true;
      obs.sec5DirBajas = Number(grp.slice(1, 3)) * 10;
      obs.sec5VelBajas = grp.slice(3); // 2 cifras (o "/" si falta)
    } else if (grp[0] === "2") {
      obs.sec5g2 = true;
      obs.sec5DirMedias = Number(grp.slice(1, 3)) * 10;
      obs.sec5DirAltas = Number(grp.slice(3, 5)) * 10;
    }
  });
  return obs;
}

/** Un grupo, su forma: null si está bien formado, o el texto del error.
    La forma es la del FM-12 tal como la genera esta página: longitud
    exacta y solo cifras y barritas. El grupo 4 de la Sección 3 (nieve)
    pasa la forma pero se avisa aparte: el generador no lo emite. */
function errorGrupoExperto(grp, seccion) {
  const mal = (porque) => "El grupo \"" + grp + "\" " + porque;
  if (!/^[\d\/]+$/.test(grp))
    return mal("solo lleva cifras y barritas (sin letras ni otros signos).");
  if (seccion === 1) {
    switch (grp[0]) {
      case "1": case "2":
        // Temperatura/rocío: signo + 3 cifras (o 3 barritas si falta el
        // valor), o 4 barritas si falta todo (el "1////" también se lee).
        if (!/^[12]([01](\d{3}|\/\/\/)|\/\/\/\/)$/.test(grp)) return mal("debe tener 5 cifras (temperatura o rocío: signo + 3 cifras).");
        break;
      case "3": case "4":
        if (!/^[34](\d{4}|\/\/\/\/)$/.test(grp)) return mal("debe tener 5 cifras (presión: 4 cifras).");
        break;
      case "5":
        if (!/^5[0-8\/](\d{3}|\/\/\/)$/.test(grp)) return mal("debe tener 5 cifras (tendencia + cambio en 3 h).");
        break;
      case "6":
        if (!/^6(\d{3}|\/\/\/|999)[1-7]$/.test(grp)) return mal("debe tener 5 cifras (lluvia + duración).");
        if (grp[4] !== "1") return mal("en la Sección 1 lleva tR=1 (6 horas).");
        break;
      case "7":
        if (!/^7(\d{2}|\/\/)[\d\/][\d\/]$/.test(grp)) return mal("debe tener 5 cifras (tiempo presente y pasado).");
        break;
      case "8":
        if (!/^8[\d\/]{4}$/.test(grp)) return mal("debe tener 5 cifras (nubes).");
        break;
      case "9":
        if (!/^9\d{4}$/.test(grp)) return mal("debe tener 5 cifras (hora real: 9 + hora y minutos).");
        break;
      case "0":
        return mal("no va en la Sección 1 (el grupo 0 es de la Sección 3: ¿falta el 333?).");
      default:
        return mal("no se conoce en la Sección 1.");
    }
  } else if (seccion === 3) {
    if (grp[0] === "0") {
      if (!/^0[\d\/]{4}$/.test(grp)) return mal("debe tener 5 cifras (estado del cielo).");
    } else if (grp.indexOf("56") === 0) {
      // 8 cifras (actual) o 5 cifras (formato histórico 2021-2025:
      // "56" + 3 dígitos de la Tabla 20). El histórico se acepta y se
      // regenera en 8 cifras en silencio, sin aviso (CAMBIO 28: ningún
      // mensaje del grupo 56). Solo un 56 mal formado (ni 5 ni 8
      // cifras válidas) sigue siendo error, porque no se puede leer.
      if (!/^56(\d{2}|\/\/){3}$/.test(grp) && !/^56\d{3}$/.test(grp))
        return mal("debe tener 8 cifras (dirección de las nubes) o 5 cifras (formato histórico).");
    } else if (grp.indexOf("57") === 0) {
      if (!/^57[\d\/]{3}$/.test(grp)) return mal("debe tener 5 cifras (grupo 57).");
    } else if (grp[0] === "5" && (grp[1] === "8" || grp[1] === "9")) {
      if (!/^5[89]\d{3}$/.test(grp)) return mal("debe tener 5 cifras (cambio de presión en 24 h).");
    } else if (grp[0] === "5") {
      if (!/^5\d{4}$/.test(grp)) return mal("debe tener 5 cifras (evaporación).");
    } else if (grp[0] === "1" || grp[0] === "2") {
      // Máxima/mínima: signo + 3 cifras (o 3 barritas si falta el
      // valor), o 4 barritas si falta todo (el generador emite "1////").
      if (!/^[12]([01](\d{3}|\/\/\/)|\/\/\/\/)$/.test(grp)) return mal("debe tener 5 cifras (máxima/mínima).");
    } else if (grp[0] === "3") {
      if (!/^3[\d\/](\d{3}|\/\/\/)$/.test(grp) && !/^3[\d\/][01](\d{3}|\/\/\/)$/.test(grp))
        return mal("debe tener 5 o 6 cifras (estado del suelo).");
    } else if (grp[0] === "4") {
      if (!/^4[\d\/]{4}$/.test(grp)) return mal("debe tener 5 cifras (nieve).");
    } else if (grp[0] === "6") {
      if (!/^6(\d{3}|\/\/\/|999)7$/.test(grp)) return mal("debe tener 5 cifras (lluvia en 3 h, tR=7).");
    } else if (grp[0] === "7") {
      if (!/^7(\d{4}|\/\/\/\/|9999)$/.test(grp)) return mal("debe tener 5 cifras (lluvia en 24 h).");
    } else if (grp[0] === "8") {
      if (!/^8[\d\/][\d\/](\d{2}|\/\/)$/.test(grp)) return mal("debe tener 5 cifras (capa de nubes).");
    } else {
      return mal("no se conoce en la Sección 3.");
    }
  } else { // Sección 5
    // Grupo 1 nacional: "1" + dirección (2 cifras) + velocidad relativa
    // (2 cifras, de la tabla VEL_NUBES; "/" si falta) = 5 cifras, o 4
    // si la velocidad es "/". El generador lo arma así.
    if (grp[0] === "1") {
      if (!/^1\d{2}(\d{2}|\/\/|\/)$/.test(grp)) return mal("debe tener 5 cifras (nubes bajas nacionales: dirección + velocidad).");
    } else if (grp[0] === "2") {
      if (!/^2\d{4}$/.test(grp)) return mal("debe tener 5 cifras (nubes medias y altas nacionales).");
    } else {
      return mal("no se conoce en la Sección 5 (nacional).");
    }
  }
  return null;
}

/** Clave de un grupo para detectar duplicados (los grupos que solo
    pueden aparecer una vez). El 8 de la Sección 3 es repetible (capas)
    y no entra aquí. */
function claveGrupoExperto(grp, seccion) {
  if (seccion === 1) return "1:" + grp[0];
  if (seccion === 5) return "5:" + grp[0];
  if (grp.indexOf("56") === 0) return "3:56";
  if (grp.indexOf("57") === 0) return "3:57";
  if (grp[0] === "5" && (grp[1] === "8" || grp[1] === "9")) return "3:58/59";
  if (grp[0] === "8") return null; // capas: repetible
  return "3:" + grp[0];
}

/** Clave de orden de un grupo dentro de su sección (CAMBIO 16): los
    grupos van en el orden del FM-12, y el generador los emite así.
    Sección 1: 1..9. Sección 3: 0, 1, 2, 3, 4 (nieve), 5
    (evaporación, 54, 55), 56, 57, 58/59, 6, 7, 8 (capas), 9.
    (CAMBIO 23: el 56 va tras el 5, no primero como el 0.) Sección 5: 1, 2. */
function claveOrdenExperto(grp, seccion) {
  if (seccion === 1) return Number(grp[0]);
  if (seccion === 5) return Number(grp[0]);
  if (grp[0] === "0") return 0;
  if (grp[0] === "1") return 1;
  if (grp[0] === "2") return 2;
  if (grp[0] === "3") return 3;
  if (grp[0] === "4") return 4; // nieve
  if (grp.indexOf("56") === 0) return 6; // direcciones de las nubes (CAMBIO 23)
  if (grp[0] === "5" && grp[1] !== "8" && grp[1] !== "9" && grp.indexOf("57") !== 0) return 5; // evaporación
  if (grp.indexOf("57") === 0) return 7;
  if (grp[0] === "5") return 8; // 58/59
  if (grp[0] === "6") return 9;
  if (grp[0] === "7") return 10;
  if (grp[0] === "8") return 11; // capas
  return 99;
}

/** El iR escrito, ¿cuadra con los grupos que de verdad van? (CAMBIO 16)
    der es lo que sale de derivarIRIX con los datos escritos. Devuelve
    el texto del error o null. El iR=4 (sin datos) sin ningún grupo 6
    es correcto y no se marca. */
function errorIRCoherencia(iR, der, pres1, pres3) {
  if (iR === der) return null;
  if (iR === "4" && !pres1["6"] && !pres3["6"]) return null;
  if (iR === "4") return "Con iR=4 (sin datos de lluvia) el grupo 6 no va: quítalo o cambia el iR.";
  if (der === "0") return "El iR=" + iR + " no cuadra: según los grupos, la lluvia va en las dos secciones (iR=0).";
  if (der === "1") {
    if (iR === "0") return "El iR=0 dice que el grupo 6 va también en la Sección 3, pero no está escrito (o la lluvia de 3 h es 0 y el iR es 1).";
    if (iR === "2") return pres1["6"] ? "El iR=2 dice que el grupo 6 va en la Sección 3, pero está en la Sección 1: pon iR=1 (o escribe el grupo 6 de la Sección 3)." : "El iR=2 no cuadra: en hora principal el grupo 6 de la Sección 1 siempre va (escríbelo con /// si falta el dato).";
    return pres1["6"] ? "El iR=3 dice que el grupo 6 no va en ninguna sección, pero sí está escrito en la Sección 1: quítalo o cambia el iR." : "El iR=3 no cuadra: en hora principal el grupo 6 de la Sección 1 siempre va (escríbelo con /// si falta el dato).";
  }
  if (der === "2") {
    if (iR === "0") return "El iR=0 dice que el grupo 6 va también en la Sección 1, pero no está escrito (o la lluvia de 6 h es 0 y el iR es 2).";
    if (iR === "1") return "El iR=1 dice que el grupo 6 va en la Sección 1, pero está en la Sección 3: pon iR=2 (o escribe el grupo 6 de la Sección 1).";
    return "El iR=3 dice que el grupo 6 no va en ninguna sección, pero sí está escrito en la Sección 3: quítalo o cambia el iR.";
  }
  // der === "3": no va lluvia en ninguna sección.
  if (iR === "0") return "El iR=0 dice que el grupo 6 va en las dos secciones, pero no está escrito en ninguna: escríbelo o pon iR=3.";
  if (iR === "1") return "El iR=1 dice que el grupo 6 va en la Sección 1, pero no está escrito: escríbelo (con /// si falta el dato) o pon iR=3.";
  return "El iR=2 dice que el grupo 6 va en la Sección 3, pero no está escrito: escríbelo (con /// si falta el dato) o pon iR=3.";
}

/** Clave de un grupo para comparar el código escrito con el
    regenerado (CAMBIO 16): la misma que para duplicados, pero las
    capas de la Sección 3 se numeran por orden (3:8:1, 3:8:2...). */
function claveDifExperto(grp, seccion, nCapa) {
  if (grp === "333") return "m333";
  if (grp === "555") return "m555";
  if (seccion === 1) return "1:" + grp[0];
  if (seccion === 5) return "5:" + grp[0];
  if (grp.indexOf("56") === 0) return "3:56";
  if (grp.indexOf("57") === 0) return "3:57";
  if (grp[0] === "5" && (grp[1] === "8" || grp[1] === "9")) return "3:58/59";
  if (grp[0] === "8") return "3:8:" + nCapa;
  return "3:" + grp[0];
}

/** Compara el código escrito con el regenerado, grupo a grupo.
    Devuelve las diferencias en palabras (vacío si son iguales).
    Antes era una cascada por posiciones ("escribiste X y va Y" grupo
    por grupo, porque un grupo de más corría todos los demás); ahora
    cada diferencia se dice por su nombre: qué grupo sobra, cuál
    falta y cuál debería ser otro valor (CAMBIO 16). */
function diferenciasExperto(tipado, regenerado) {
  const a = tipado.replace(/=/g, "").split(/\s+/).filter(Boolean);
  const b = regenerado.replace(/=/g, "").split(/\s+/).filter(Boolean);
  const difs = [];
  if (a.join(" ") === b.join(" ")) return difs;
  // El encabezado (AAXX, día/hora, estación, iRiXhVV, Nddff) va igual
  // en los dos; si cambia, se dice de frente, sin cascada.
  const CAB = 5;
  let cabezaDistinta = false;
  for (let i = 0; i < Math.min(CAB, a.length, b.length); i++) {
    if (a[i] !== b[i]) { cabezaDistinta = true; break; }
  }
  if (cabezaDistinta || a.length < CAB || b.length < CAB) {
    difs.push("El encabezado cambia según las reglas: escribiste \"" + a.slice(0, CAB).join(" ") + "\" y va \"" + b.slice(0, CAB).join(" ") + "\".");
    return difs;
  }
  const mapa = (tokens) => {
    const m = new Map(); let sec = 1, nCapa = 0;
    for (let i = CAB; i < tokens.length; i++) {
      const t = tokens[i];
      if (t === "333") { sec = 3; m.set("m333", t); continue; }
      if (t === "555") { sec = 5; m.set("m555", t); continue; }
      if (t[0] === "8" && sec === 3) nCapa++;
      const k = claveDifExperto(t, sec, nCapa);
      if (!m.has(k)) m.set(k, t);
    }
    return m;
  };
  const ma = mapa(a), mb = mapa(b);
  let contadas = 0;
  const empuja = (txt) => { if (contadas < 6) { difs.push(txt); contadas++; } };
  // CAMBIO 28 (3 dic 2026, Henry: "no quiero ver un mensaje más del
  // grupo 56"): las diferencias del grupo 56 no se dicen. El regenerado
  // sigue convirtiendo el 56 a 8 cifras o quitándolo si no hay dato, en
  // silencio, al guardar.
  ma.forEach((tok, k) => {
    if (k === "3:56") return;
    if (!mb.has(k)) empuja("El grupo \"" + tok + "\" sobra según las reglas.");
    else if (mb.get(k) !== tok) empuja("El grupo \"" + tok + "\" debería ser \"" + mb.get(k) + "\".");
  });
  mb.forEach((tok, k) => {
    if (k === "3:56") return;
    if (!ma.has(k)) empuja("Según las reglas falta el grupo \"" + tok + "\".");
  });
  if (contadas >= 6) difs.push("…y más diferencias.");
  return difs;
}

/* Coherencia en vivo (CAMBIO 17, Henry 30 nov 2026): los mismos
   chequeos del CAMBIO 16 que se pueden hacer con lo ya escrito, sin
   esperar a que el código esté completo. Solo usa los grupos escritos
   (str1/str3), la hora, el iR/iX y el Nddff: un grupo que todavía no
   se escribió no puede dar error (sale en "Te falta"). El iR no se
   chequea en vivo: hasta que el código no está completo no se sabe
   si un grupo que falta es que no va o que todavía no se escribió.
   Devuelve { errores, avisos } con los mismos mensajes que el código
   completo, para que el error sea el mismo antes y después del =. */
function coherenciaEnVivo(hora, iR, iX, irix, nddff, str1, str3) {
  const errores = [], avisos = [];
  const esPrin = esPrincipal(hora);
  const numOB = (v) => (v == null || v === "/" ? null : Number(v));
  const mm = (v, traza) => (traza ? "traza" : v + " mm");
  // Lluvias escritas (null si el grupo no está o es "///").
  const g6s1 = str1["6"] || null, g6s3 = str3["6"] || null, g7s3 = str3["7"] || null;
  const r6 = g6s1 ? g6s1.slice(1, 4) : null, r3 = g6s3 ? g6s3.slice(1, 4) : null;
  const ll6 = r6 == null ? null : rrrAMm(r6);
  const ll3 = r3 == null ? null : rrrAMm(r3);
  const tr6 = r6 != null && esTrazaRRR(r6), tr3 = r3 != null && esTrazaRRR(r3);
  const f6 = r6 === "///", f3 = r3 === "///";
  let ll24 = null, tr24 = false;
  if (g7s3) {
    const r24 = g7s3.slice(1, 5);
    tr24 = r24 === "9999";
    ll24 = tr24 ? 0 : (() => { const v = numFalta(r24); return v == null ? null : v / 10; })();
  }
  // 1) Grupo 6 de la Sección 1 con 0 mm en hora intermedia.
  if (!esPrin && g6s1 && ll6 === 0 && !tr6 && !f6) {
    if (iR === "0" || iR === "1") errores.push("El grupo 6 de la Sección 1 no va en hora intermedia con 0 mm: quítalo (y el iR pasa a 3, o a 2 si hay lluvia de 3 h).");
    else errores.push("El grupo 6 de la Sección 1 no va con iR=" + iR + " (y menos con 0 mm en hora intermedia): quítalo.");
  }
  // 2) Grupo 6 de la Sección 3 con 0 mm.
  if (g6s3 && ll3 === 0 && !tr3 && !f3)
    errores.push("El grupo 6 de la Sección 3 no va con 0 mm: quítalo.");
  // 3) Máxima/mínima en hora intermedia.
  if (!esPrin && (str3["1"] || str3["2"])) {
    const cuales = [];
    if (str3["1"]) cuales.push("el grupo 1 (temperatura máxima)");
    if (str3["2"]) cuales.push("el grupo 2 (temperatura mínima)");
    errores.push("En hora intermedia " + cuales.join(" y ") + (cuales.length > 1 ? " no van" : " no va") + ": la máxima/mínima solo va en horas principales (00, 06, 12, 18 UTC).");
  }
  // 4) Grupo 7 con iX=2 o 3.
  if (str1["7"] && iX !== "1")
    errores.push("El grupo 7 no va con iX=" + iX + ": quítalo o pon iX=1.");
  // 6) Lluvias que no cuadran entre periodos.
  if (ll3 != null && ll6 != null && ll3 > ll6)
    errores.push("La lluvia de 3 h (" + mm(ll3, tr3) + ") no puede ser mayor que la de 6 h (" + mm(ll6, tr6) + ").");
  if (ll6 != null && ll24 != null && ll6 > ll24)
    errores.push("La lluvia de 6 h (" + mm(ll6, tr6) + ") no puede ser mayor que la de 24 h (" + mm(ll24, tr24) + ").");
  if (ll3 != null && ll24 != null && ll3 > ll24)
    errores.push("La lluvia de 3 h (" + mm(ll3, tr3) + ") no puede ser mayor que la de 24 h (" + mm(ll24, tr24) + ").");
  if (tr3 && ll6 === 0 && !tr6)
    errores.push("Hay traza de lluvia en 3 h pero 0 mm en 6 h: no cuadra.");
  if (tr6 && ll24 === 0 && !tr24)
    errores.push("Hay traza de lluvia en 6 h pero 0 mm en 24 h: no cuadra.");
  // 7) Nubosidad total contra el grupo 8 (nubes).
  const g8 = str1["8"] || null;
  const nTot = numOB(nddff[0]);
  const nhN = g8 ? numOB(g8[1]) : null;
  const clN = g8 ? numOB(g8[2]) : null, cmN = g8 ? numOB(g8[3]) : null, chN = g8 ? numOB(g8[4]) : null;
  if (nhN != null && nTot != null && nhN > nTot)
    errores.push("La nubosidad de nubes bajas (Nh=" + nhN + ") no puede ser mayor que la nubosidad total (N=" + nTot + ").");
  if (nTot === 0) {
    const nubes = [["CL", clN, "nubes bajas"], ["CM", cmN, "nubes medias"], ["CH", chN, "nubes altas"]];
    nubes.forEach(([nom, v, txt]) => {
      if (v != null && v !== 0) errores.push("Con nubosidad total 0 (despejado) no puede haber " + txt + " (" + nom + "=" + v + ").");
    });
  }
  if (nTot === 9) {
    if (nhN != null && nhN !== 9) errores.push("Con el cielo oscurecido (N=9) la nubosidad baja es 9, no " + nhN + ".");
    [["CL", clN], ["CM", cmN], ["CH", chN]].forEach(([nom, v]) => {
      if (v != null) errores.push("Con el cielo oscurecido (N=9) no se ven las nubes: " + nom + " va con barritas.");
    });
  }
  // 8) Visibilidad contra el tiempo presente (ámbar).
  const ww = str1["7"] ? str1["7"].slice(1, 3) : null;
  const wwN = ww == null || ww === "//" ? null : Number(ww);
  const visKm = vvAKm(irix.slice(3, 5));
  if (wwN != null && wwN >= 40 && wwN <= 49 && visKm != null && visKm > 1)
    avisos.push("Con niebla (ww=" + ww + ") la visibilidad debería ser 1 km o menos (aquí " + visKm + " km).");
  if (wwN != null && wwN >= 0 && wwN <= 3 && visKm != null && visKm < 0.5)
    avisos.push("Con el cielo despejado o casi (ww=" + ww + ") la visibilidad no debería ser tan baja (" + visKm + " km).");
  // 9) Viento: dirección 00 es calma, y velocidad 0 no lleva dirección.
  const dd = nddff.slice(1, 3), ff = nddff.slice(3, 5);
  if (dd === "00" && ff !== "00" && ff !== "//")
    errores.push("La dirección 00 es calma: la velocidad debe ser 0.");
  if (ff === "00" && dd !== "00" && dd !== "//")
    errores.push("Con velocidad 0 (calma) la dirección debe ser 00.");
  return { errores, avisos };
}

/** Revisa el código AAXX escrito a mano en el modo experto.
    texto: lo que escribió el experto. fecha: "AAAA-MM-DD" de la
    casilla de fecha (el código solo trae el número del día).
    Devuelve { estado, errores[], avisos[], faltan[], lectura[],
    diferencias[], regenerado, obs, decodificado }.
    - estado "vacio": nada escrito todavía.
    - estado "incompleto": texto a medias (sin = o con grupos
      obligatorios sin escribir): "faltan" dice qué grupos faltan.
      Si lo ya escrito tiene un error (CAMBIO 17), sale en rojo en
      "errores" aunque el código no esté terminado.
    - estado "error": hay errores (rojo): no se puede guardar.
    - estado "aviso": se lee y se puede guardar, pero hay avisos
      (ámbar): advertencias del generador o diferencias con el código
      regenerado.
    - estado "bien": se lee, sin errores ni avisos (azul). */
function revisarExperto(texto, fecha) {
  const res = {
    estado: "vacio", errores: [], avisos: [], faltan: [],
    lectura: [], diferencias: [], regenerado: null, obs: null, decodificado: null,
    estacion: null, // la estación del código (cuando ya se escribió y es válida)
  };
  const limpio = String(texto == null ? "" : texto).trim();
  if (!limpio) return res;
  // Normalizar: mayúsculas; el = marca el final (lo que venga después
  // se ignora, salvo que sea otro código); un NNNN final se quita.
  const partesIgual = limpio.toUpperCase().split("=");
  const tieneIgual = partesIgual.length > 1;
  const despuesIgual = partesIgual.slice(1).join("=").trim();
  let t = partesIgual[0].trim();
  while (/\sNNNN\s*$/.test(t) || t === "NNNN") t = t.replace(/\s*NNNN\s*$/, "").trim();
  const tokens = t.split(/\s+/).filter(Boolean);
  if (!tokens.length) return res;
  if (tokens[0] !== "AAXX") {
    res.estado = "error";
    res.errores.push("El código debe empezar por AAXX.");
    return res;
  }
  if (tokens.length === 1) {
    res.estado = "incompleto";
    res.faltan.push("el día y la hora (AAXX DDHHH)");
    return res;
  }
  // Encabezado DDHHH (día, hora sinóptica, iw).
  const cab = tokens[1];
  if (!/^\d+$/.test(cab)) {
    res.estado = "error";
    res.errores.push("El encabezado (día, hora e iw) solo lleva cifras: escribiste \"" + cab + "\".");
    return res;
  }
  if (cab.length < 5) {
    res.estado = "incompleto";
    res.faltan.push("completar el encabezado: día, hora e iw (5 cifras)");
    return res;
  }
  if (cab.length > 5) {
    res.estado = "error";
    res.errores.push("El encabezado tiene " + cab.length + " cifras, deben ser 5 (día, hora e iw).");
    return res;
  }
  const dia = cab.slice(0, 2), horaTxt = cab.slice(2, 4), iw = cab[4];
  const hora = Number(horaTxt);
  if (Number(dia) < 1 || Number(dia) > 31) {
    res.estado = "error";
    res.errores.push("El día " + dia + " no existe (01 a 31).");
    return res;
  }
  if (!HORAS_SINOPTICAS.includes(hora)) {
    res.estado = "error";
    res.errores.push("La hora " + horaTxt + " no es sinóptica (00, 03, 06, 09, 12, 15, 18, 21 UTC).");
    return res;
  }
  if (iw !== "0" && iw !== "1") {
    res.estado = "error";
    res.errores.push("El iw debe ser 0 o 1 (aquí siempre 1: viento en m/s).");
    return res;
  }
  // El día del código debe ser el día de la fecha puesta.
  if (fecha && /^\d{4}-\d{2}-\d{2}$/.test(fecha) && Number(fecha.slice(8, 10)) !== Number(dia)) {
    res.estado = "error";
    res.errores.push("El código dice día " + dia + " pero la fecha puesta es " + fecha + ".");
    return res;
  }
  // Estación.
  if (tokens.length === 2) {
    res.estado = "incompleto";
    res.faltan.push("la estación (código de 5 cifras, 78310–78317)");
    return res;
  }
  const est = tokens[2];
  if (!/^\d{5}$/.test(est)) {
    res.estado = "error";
    res.errores.push("La estación debe ser un código de 5 cifras: escribiste \"" + est + "\".");
    return res;
  }
  if (!ESTACIONES.some((e) => e.codigo === est && !e.pendiente)) {
    res.estado = "error";
    res.errores.push("La estación " + est + " no es de Pinar del Río (78310, 78312, 78313, 78314, 78315, 78316, 78317).");
    return res;
  }
  // Estación válida: desde aquí el letrero de arriba ya puede seguirla
  // (en modo experto, aunque el código todavía esté incompleto).
  res.estacion = est;
  // Grupo iRiXhVV.
  if (tokens.length === 3) {
    res.estado = "incompleto";
    res.faltan.push("el grupo iRiXhVV (iR, iX, altura de la nube y visibilidad)");
    return res;
  }
  const irix = tokens[3];
  if (!/^[0-4][1-3][\d\/](\d\d|\/\/)$/.test(irix)) {
    res.estado = "error";
    res.errores.push("El grupo iRiXhVV \"" + irix + "\" no tiene 5 cifras válidas (iR 0–4, iX 1–3, h, VV).");
    return res;
  }
  const iR = irix[0], iX = irix[1];
  // Grupo Nddff.
  if (tokens.length === 4) {
    res.estado = "incompleto";
    res.faltan.push("el grupo Nddff (nubosidad total y viento)");
    return res;
  }
  const nddff = tokens[4];
  if (!/^[\d\/](\d{2}|\/\/)(\d{2}|\/\/)$/.test(nddff)) {
    res.estado = "error";
    res.errores.push("El grupo Nddff \"" + nddff + "\" no tiene 5 cifras válidas (nubosidad, dirección y velocidad del viento).");
    return res;
  }
  // Resto de grupos, separados por 333 y 555.
  const resto = tokens.slice(5);
  let seccion = 1, tiene333 = false, tiene555 = false, avisoNieve = false;
  const vistos = {};
  const pres1 = {}, pres3 = {};
  // El grupo escrito de cada clave (para la coherencia en vivo, CAMBIO
  // 17): pres1/pres3 solo dicen si el grupo está; str1/str3 guardan
  // el texto ("60001", "70500"...) para leer sus cifras sin decodificar.
  const str1 = {}, str3 = {};
  // Orden de los grupos dentro de cada sección (CAMBIO 16): cada grupo
  // va después del anterior; solo las capas (8 de la Sección 3) se
  // repiten en el mismo sitio.
  const ultimoOrden = { 1: -1, 3: -1, 5: -1 };
  const ultimoGrupo = { 1: null, 3: null, 5: null };
  for (const grp of resto) {
    if (grp === "333") {
      if (seccion !== 1) { res.estado = "error"; res.errores.push("El 333 aparece dos veces."); return res; }
      seccion = 3; tiene333 = true; continue;
    }
    if (grp === "555") {
      if (seccion === 5) { res.estado = "error"; res.errores.push("El 555 aparece dos veces."); return res; }
      if (seccion === 1) { res.estado = "error"; res.errores.push("El 555 va después del 333 (la Sección 5 va después de la 3)."); return res; }
      seccion = 5; tiene555 = true; continue;
    }
    const err = errorGrupoExperto(grp, seccion);
    if (err) { res.estado = "error"; res.errores.push(err); return res; }
    const clave = claveGrupoExperto(grp, seccion);
    if (clave) {
      // CAMBIO 28: un 56 repetido no se señala (el regenerado deja uno
      // solo al guardar); cualquier otro grupo repetido sí es error.
      if (vistos[clave] && clave !== "3:56") {
        res.estado = "error";
        res.errores.push("El grupo \"" + grp + "\" aparece dos veces.");
        return res;
      }
      vistos[clave] = true;
    }
    const oc = claveOrdenExperto(grp, seccion);
    const esCapa = seccion === 3 && grp[0] === "8";
    // CAMBIO 28 (3 dic 2026, Henry): ningún mensaje del grupo 56. Un 56
    // fuera de orden no se señala (el regenerado lo pone en su sitio al
    // guardar) ni se nombra como referencia del error de otro grupo.
    const es56 = seccion === 3 && grp.indexOf("56") === 0;
    const refEs56 = seccion === 3 && ultimoGrupo[seccion] && ultimoGrupo[seccion].indexOf("56") === 0;
    if ((oc < ultimoOrden[seccion] || (oc === ultimoOrden[seccion] && !esCapa)) && !es56 && !refEs56) {
      res.estado = "error";
      res.errores.push("El grupo \"" + grp + "\" está fuera de orden: debería ir antes que \"" + ultimoGrupo[seccion] + "\".");
      return res;
    }
    if (oc >= ultimoOrden[seccion]) { ultimoOrden[seccion] = oc; ultimoGrupo[seccion] = grp; }
    if (seccion === 1) { pres1[grp[0]] = true; str1[grp[0]] = grp; }
    else if (seccion === 3) {
      if (grp.indexOf("56") === 0) pres3["56"] = true;
      else if (grp.indexOf("57") === 0) pres3["57"] = true;
      else if (grp[0] === "5" && (grp[1] === "8" || grp[1] === "9")) pres3["58/59"] = true;
      else { pres3[grp[0]] = true; str3[grp[0]] = grp; }
    }
    if (seccion === 3 && grp[0] === "4") avisoNieve = true;
  }
  // Texto a medias (sin =): decir qué grupos obligatorios faltan y, de
  // paso, los errores que ya se ven con lo escrito (CAMBIO 17): el
  // experto no tiene que terminar el código para que le salga el error
  // en rojo; lo que todavía no se escribió sale en "Te falta".
  if (!tieneIgual) {
    const faltan = [];
    if (!pres1["1"]) faltan.push("el grupo 1 (temperatura)");
    if (!pres1["2"]) faltan.push("el grupo 2 (punto de rocío)");
    if (!pres1["3"]) faltan.push("el grupo 3 (presión en la estación)");
    if (!pres1["4"]) faltan.push("el grupo 4 (presión al nivel del mar)");
    if (!pres1["5"]) faltan.push("el grupo 5 (tendencia de la presión)");
    // En hora principal el grupo 6 de la Sección 1 (lluvia de 6 h)
    // siempre va (Henry, 29 nov 2026): con iR 0 o 1, si no está escrito
    // sale en la lista de lo que falta, en vez de que la página lo
    // complete sola con /// y solo avise en ámbar al guardar.
    if (esPrincipal(hora) && (iR === "0" || iR === "1") && !pres1["6"])
      faltan.push("el grupo 6 de la Sección 1 (lluvia de 6 horas)");
    if (!pres1["8"]) faltan.push("el grupo 8 (nubes)");
    if (iX === "1" && !pres1["7"]) faltan.push("el grupo 7 (tiempo presente y pasado)");
    if (!tiene333) faltan.push("el 333 (inicio de la Sección 3)");
    if (!pres3["3"]) faltan.push("el grupo 3 de la Sección 3 (estado del suelo)");
    if (esPrincipal(hora)) {
      if (!pres3["1"]) faltan.push("el grupo 1 de la Sección 3 (temperatura máxima)");
      if (!pres3["2"]) faltan.push("el grupo 2 de la Sección 3 (temperatura mínima)");
    }
    faltan.push("el = del final");
    const vivo = coherenciaEnVivo(hora, iR, iX, irix, nddff, str1, str3);
    res.errores = vivo.errores;
    res.avisos = vivo.avisos;
    res.estado = "incompleto";
    res.faltan = faltan;
    return res;
  }
  // Código completo: decodificar, validar y regenerar.
  let d = null;
  try { d = decodificar(t + "="); } catch (e) { d = null; }
  if (!d) {
    res.estado = "error";
    res.errores.push("No se pudo leer el código: revisa el encabezado y los grupos.");
    return res;
  }
  const obs = obsDesdeDecodificado(d, fecha);
  res.obs = obs;
  res.decodificado = d;
  const errores = validar(obs);
  // Mismos chequeos extra que el panel muestra en vivo (actualizarVista
  // en app.js): no están en validar() para no cambiar el guardado del
  // formulario, pero en el modo experto sí cuentan como errores.
  // (CAMBIO 23: el 56 es opcional — después del 333, si no hay dato
  // el grupo no se pone, así que su ausencia ya no es un error. Antes
  // estas tres líneas exigían las direcciones y el observador no podía
  // guardar un código sin el 56.)
  if (obs.g57 && (!obs.g57C || !obs.g57Da || !obs.g57Ec))
    errores.push("Falta: completa el tipo, la dirección y la altura de la nube (grupo 57).");
  if (obs.sec5g1 && (obs.sec5DirBajas == null || !obs.sec5VelBajas))
    errores.push("Falta: dirección y velocidad de las nubes bajas (grupo 1 de la Sección 5).");
  if (obs.sec5g2 && (obs.sec5DirMedias == null || obs.sec5DirAltas == null))
    errores.push("Falta: dirección de las nubes medias y altas (grupo 2 de la Sección 5).");
  // --- Coherencia entre los grupos escritos (CAMBIO 16, Henry 30 nov
  // 2026): el revisor ya no se fía del iR/iX escrito ni del orden en
  // que vienen los grupos; cada contradicción es un error en rojo. ---
  const esPrin = esPrincipal(hora);
  let yaErrorLluvia = false;
  // 1) Grupo 6 de la Sección 1 con 0 mm en hora intermedia: no va
  // (solo va si llovió, hay traza o falta el dato).
  if (!esPrin && pres1["6"] && obs.lluvia6h === 0 && !obs.lluvia6hTraza && !obs.faltaLluvia6h) {
    if (iR === "0" || iR === "1") errores.push("El grupo 6 de la Sección 1 no va en hora intermedia con 0 mm: quítalo (y el iR pasa a 3, o a 2 si hay lluvia de 3 h).");
    else errores.push("El grupo 6 de la Sección 1 no va con iR=" + iR + " (y menos con 0 mm en hora intermedia): quítalo.");
    yaErrorLluvia = true;
  }
  // 2) Grupo 6 de la Sección 3 con 0 mm: no va en ninguna hora.
  if (pres3["6"] && obs.lluvia3h === 0 && !obs.lluvia3hTraza && !obs.faltaLluvia3h) {
    errores.push("El grupo 6 de la Sección 3 no va con 0 mm: quítalo.");
    yaErrorLluvia = true;
  }
  // 3) Máxima/mínima en hora intermedia: solo van en las principales.
  if (!esPrin && (pres3["1"] || pres3["2"])) {
    const cuales = [];
    if (pres3["1"]) cuales.push("el grupo 1 (temperatura máxima)");
    if (pres3["2"]) cuales.push("el grupo 2 (temperatura mínima)");
    errores.push("En hora intermedia " + cuales.join(" y ") + (cuales.length > 1 ? " no van" : " no va") + ": la máxima/mínima solo va en horas principales (00, 06, 12, 18 UTC).");
  }
  // 4) Grupo 7 con iX=2 o 3: el grupo se pierde al guardar.
  if (pres1["7"] && iX !== "1")
    errores.push("El grupo 7 no va con iX=" + iX + ": quítalo o pon iX=1.");
  // En hora principal el grupo 6 de la Sección 1 siempre va (como en
  // la lista de lo que falta, CAMBIO 9, pero con el código ya completo).
  if (esPrin && (iR === "0" || iR === "1") && !pres1["6"])
    errores.push("Falta el grupo 6 de la Sección 1 (lluvia de 6 horas): en hora principal siempre va.");
  // 5) El iR escrito no cuadra con los grupos que de verdad van.
  if (!yaErrorLluvia) {
    const errIR = errorIRCoherencia(iR, derivarIRIX(obs).iR, pres1, pres3);
    if (errIR) errores.push(errIR);
  }
  // 6) Las lluvias no cuadran entre periodos: la de 3 h no puede ser
  // mayor que la de 6 h, ni la de 6 h mayor que la de 24 h. (Una traza
  // vale 0 al comparar, pero se nombra como traza en el mensaje.)
  const mm = (v, traza) => (traza ? "traza" : v + " mm");
  if (obs.lluvia3h != null && obs.lluvia6h != null && obs.lluvia3h > obs.lluvia6h)
    errores.push("La lluvia de 3 h (" + mm(obs.lluvia3h, obs.lluvia3hTraza) + ") no puede ser mayor que la de 6 h (" + mm(obs.lluvia6h, obs.lluvia6hTraza) + ").");
  if (obs.lluvia6h != null && obs.lluvia24h != null && obs.lluvia6h > obs.lluvia24h)
    errores.push("La lluvia de 6 h (" + mm(obs.lluvia6h, obs.lluvia6hTraza) + ") no puede ser mayor que la de 24 h (" + mm(obs.lluvia24h, obs.lluvia24hTraza) + ").");
  if (obs.lluvia3h != null && obs.lluvia24h != null && obs.lluvia3h > obs.lluvia24h)
    errores.push("La lluvia de 3 h (" + mm(obs.lluvia3h, obs.lluvia3hTraza) + ") no puede ser mayor que la de 24 h (" + mm(obs.lluvia24h, obs.lluvia24hTraza) + ").");
  if (obs.lluvia3hTraza && obs.lluvia6h === 0 && !obs.lluvia6hTraza)
    errores.push("Hay traza de lluvia en 3 h pero 0 mm en 6 h: no cuadra.");
  if (obs.lluvia6hTraza && obs.lluvia24h === 0 && !obs.lluvia24hTraza)
    errores.push("Hay traza de lluvia en 6 h pero 0 mm en 24 h: no cuadra.");
  // 7) Nubosidad total contra el grupo 8 (nubes).
  const numOB = (v) => (v == null || v === "/" ? null : Number(v));
  const nhN = numOB(obs.nh), clN = numOB(obs.cl), cmN = numOB(obs.cm), chN = numOB(obs.ch);
  const nTot = obs.nubTotal == null ? null : Number(obs.nubTotal);
  if (nhN != null && nTot != null && nhN > nTot)
    errores.push("La nubosidad de nubes bajas (Nh=" + nhN + ") no puede ser mayor que la nubosidad total (N=" + nTot + ").");
  if (nTot === 0) {
    const nubes = [["CL", clN, "nubes bajas"], ["CM", cmN, "nubes medias"], ["CH", chN, "nubes altas"]];
    nubes.forEach(([nom, v, txt]) => {
      if (v != null && v !== 0) errores.push("Con nubosidad total 0 (despejado) no puede haber " + txt + " (" + nom + "=" + v + ").");
    });
  }
  if (nTot === 9) {
    if (nhN != null && nhN !== 9) errores.push("Con el cielo oscurecido (N=9) la nubosidad baja es 9, no " + nhN + ".");
    [["CL", clN], ["CM", cmN], ["CH", chN]].forEach(([nom, v]) => {
      if (v != null) errores.push("Con el cielo oscurecido (N=9) no se ven las nubes: " + nom + " va con barritas.");
    });
  }
  // 9) Viento: dirección 00 es calma (velocidad 0), y velocidad 0 no
  // lleva dirección.
  if (obs.vientoDir === 0 && obs.vientoVel != null && obs.vientoVel !== 0 && !obs.vientoCalma)
    errores.push("La dirección 00 es calma: la velocidad debe ser 0.");
  if (obs.vientoVel === 0 && obs.vientoDir != null && obs.vientoDir !== 0 && !obs.vientoCalma)
    errores.push("Con velocidad 0 (calma) la dirección debe ser 00.");
  res.errores = errores;
  if (errores.length) {
    res.estado = "error";
    return res;
  }
  let gen = null;
  try { gen = generarSynop(obs); } catch (e) { gen = null; }
  if (!gen) {
    res.estado = "error";
    res.errores.push("No se pudo armar el código desde lo escrito.");
    return res;
  }
  res.regenerado = gen.synop;
  res.avisos = gen.advertencias.slice();
  if (!tiene333) res.avisos.push("Falta el 333 (inicio de la Sección 3): sin él, los grupos siguientes se leen como Sección 1.");
  if (avisoNieve) res.avisos.push("El grupo 4 de la Sección 3 (nieve) no lo genera la página: no se guardaría.");
  if (despuesIgual && despuesIgual !== "NNNN")
    res.avisos.push("Después del = hay más texto (se ignora): \"" + despuesIgual.slice(0, 40) + (despuesIgual.length > 40 ? "…" : "") + "\".");
  // 8) Visibilidad contra el tiempo presente (CAMBIO 16): ámbar, no
  // rojo, porque el tiempo y la visibilidad pueden variar.
  const wwN = obs.ww == null ? null : Number(obs.ww);
  if (wwN != null && wwN >= 40 && wwN <= 49 && obs.visKm != null && obs.visKm > 1)
    res.avisos.push("Con niebla (ww=" + obs.ww + ") la visibilidad debería ser 1 km o menos (aquí " + obs.visKm + " km).");
  if (wwN != null && wwN >= 0 && wwN <= 3 && obs.visKm != null && obs.visKm < 0.5)
    res.avisos.push("Con el cielo despejado o casi (ww=" + obs.ww + ") la visibilidad no debería ser tan baja (" + obs.visKm + " km).");
  res.diferencias = diferenciasExperto(t, gen.synop);
  res.avisos = res.avisos.concat(res.diferencias);
  // Lectura en palabras (sin la línea de fecha del resumen: la fecha
  // ya está en la casilla y la pone la página).
  res.lectura = resumenDecodificado(d).filter((l) => l.indexOf("Fecha: día") !== 0);
  res.estado = res.avisos.length ? "aviso" : "bien";
  return res;
}

/* Hora sinóptica más cercana a una fecha/hora (UTC). */
function horaSinopticaMasCercana(fecha) {
  const h = fecha.getUTCHours() + fecha.getUTCMinutes() / 60;
  let mejor = HORAS_SINOPTICAS[0], dif = 99;
  HORAS_SINOPTICAS.forEach((hh) => {
    let d = Math.abs(h - hh); d = Math.min(d, 24 - d);
    if (d < dif) { dif = d; mejor = hh; }
  });
  return mejor;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    ESTACIONES, HORAS_SINOPTICAS, HORAS_PRINCIPALES, esPrincipal,
    enTemporadaCiclonica, TENDENCIA, H_BASE_NUBE, WW, W1W2, CL, CM, CH,
    COMPAS_0, TIPONUBE, DIR_57, EC_57, ESTADO_SUELO, VEL_NUBES, VV_TABLA,
    vvDeKm, vvAKm, rrrDeMm, rrrAMm, esTrazaRRR, tempCod, presCod,
    hhDeMetros, hhAMetros, validar, generarSynop, derivarIRIX, decodificar,
    resumenDecodificado, horaSinopticaMasCercana, numFalta,
    obsDesdeDecodificado, revisarExperto,
  };
}
