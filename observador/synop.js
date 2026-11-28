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
     La evaporación (5EEEiE) solo se mide a las 00/06/12.
   - Sección 5 nacional (Cuba): grupo 1 (1dLdLvLvL) y grupo 2 (2dMdMdHdH).
   - EL CMP DE PINAR DEL RÍO NO ES ESTACIÓN (solo pluviómetro): no está
     en la lista de estaciones.
   Este archivo NO depende del DOM: se puede probar con Node.
   ===================================================================== */

"use strict";

/* ---------------- Estaciones (códigos WMO dados por Henry) ------------ */
const ESTACIONES = [
  { codigo: "78310", nombre: "Cabo de San Antonio", municipio: "Sandino", lat: 21.8640, lon: -84.9204 },
  { codigo: "78312", nombre: "Santa Lucía", municipio: "Minas de Matahambre", lat: 22.6595, lon: -83.9618 },
  { codigo: "78313", nombre: "Isabel Rubio", municipio: "Guane", lat: 22.1626, lon: -84.0990 },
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
const ESTADO_SUELO = {
  "0": "Seco", "1": "Mojado", "2": "Húmedo (agua en pequeñas charcas)",
  "3": "Inundado", "4": "Congelado", "5": "Cristalizado",
  "6": "Polvo o arena sin cubrir todo el suelo",
  "7": "Delgada capa de polvo o arena cubriendo todo el suelo",
  "8": "Mediana o espesa capa de polvo o arena cubriendo todo el suelo",
  "9": "Extremadamente seco con grietas",
};
const VEL_NUBES = { // vLvL (Sección 5, grupo 1): velocidad relativa
  "01": "Muy lentas", "02": "Lentas", "03": "Normales",
  "04": "Rápidas", "05": "Muy rápidas",
};
const VV_ESPECIAL = { // Códigos VV 90-99 (visibilidad reducida por niebla)
  "90": "Menos de 50 m", "91": "50 m", "92": "200 m", "93": "500 m",
  "94": "1 km", "95": "2 km", "96": "4 km", "97": "10 km",
  "98": "20 km", "99": "50 km o más",
};

/* ---------------- Funciones de codificación --------------------------- */
const pad = (n, l) => String(n).padStart(l, "0");
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Visibilidad en km -> código VV (Tabla 6 cubana). */
function vvDeKm(km) {
  if (km == null || km === "" || isNaN(km)) return null;
  km = Number(km);
  if (km < 0.1) return "00";
  if (km <= 5.0) return pad(Math.round(km * 10), 2);
  if (km < 5.5) return "50"; // 5,0 km
  if (km < 6) return "56";   // 5,5 km -> 6 km (el 51-55 no se usa)
  if (km <= 30) return pad(Math.round(km) + 50, 2);
  if (km <= 70) return pad(80 + Math.round((km - 30) / 5), 2);
  return "89";
}
/** Código VV -> visibilidad en km (aproximada, Tabla 6 cubana). */
function vvAKm(vv) {
  if (vv === "//") return null;
  const v = Number(vv);
  if (vv === "00") return 0.05;
  if (v >= 1 && v <= 50) return v / 10;
  if (v >= 56 && v <= 80) return v - 50;
  if (v >= 81 && v <= 88) return 30 + (v - 80) * 5;
  if (v === 89) return 75;
  return VV_ESPECIAL[vv] ? Number(vv) : null;
}

/** Cantidad de lluvia en mm -> código RRR (Tabla 12). */
function rrrDeMm(mm, traza) {
  if (traza) return "990";
  if (mm == null || mm === "" || isNaN(mm)) return null;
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

/** Temperatura en °C -> "snTTT" (signo + décimas). */
function tempCod(temp) {
  const sn = Number(temp) < 0 ? "1" : "0";
  return sn + pad(Math.round(Math.abs(Number(temp)) * 10), 3);
}
/** Presión en hPa -> 4 cifras (se omite el millar; inverso del decodificador). */
function presCod(hpa) {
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
/** Devuelve una lista de problemas (cadenas) para una observación. */
function validar(obs) {
  const err = [];
  const req = (campo, nombre) => {
    if (obs[campo] == null || obs[campo] === "" || obs[campo] === undefined)
      err.push("Falta: " + nombre);
  };
  if (!ESTACIONES.some((e) => e.codigo === obs.estacion && !e.pendiente))
    err.push("Estación no válida (elige una estación de la lista).");
  if (!obs.fecha || !/^\d{4}-\d{2}-\d{2}$/.test(obs.fecha)) err.push("Fecha no válida.");
  if (!HORAS_SINOPTICAS.includes(Number(obs.hora))) err.push("Hora no válida: usa una hora sinóptica (00, 03, 06, 09, 12, 15, 18, 21 UTC).");
  req("temp", "temperatura del aire");
  req("rocio", "punto de rocío");
  req("pEst", "presión en la estación");
  req("pMar", "presión a nivel del mar");
  req("tendA", "tendencia de la presión (a)");
  if (obs.tendCambio == null || obs.tendCambio === "") err.push("Falta: cambio de presión en 3 horas.");
  req("visKm", "visibilidad");
  req("h", "altura de la base de la nube más baja");
  req("nubTotal", "nubosidad total");
  if (obs.vientoCalma !== true) {
    req("vientoDir", "dirección del viento");
    req("vientoVel", "velocidad del viento");
  }
  if (obs.sinTiempo !== true) {
    req("ww", "tiempo presente (ww)");
    req("w1", "tiempo pasado W1");
    req("w2", "tiempo pasado W2");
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
  if (esPrincipal(obs.hora)) {
    req("tMax", "temperatura máxima (hora principal)");
    req("tMin", "temperatura mínima (hora principal)");
    if (obs.cambio24h == null || obs.cambio24h === "")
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

/* ---------------- Generador del código AAXX ---------------------------- */
/**
 * obs: objeto con los campos del formulario (ver app.js).
 * Devuelve { synop, grupos, iR, iX, advertencias }.
 * El synop es el mensaje completo AAXX ... = (sin NNNN; el NNNN cierra
 * la transmisión, no el mensaje).
 */
function generarSynop(obs) {
  const adv = [];
  const dia = obs.fecha.slice(8, 10);
  const GG = pad(obs.hora, 2);
  const iw = "1"; // viento en m/s, medido con instrumento
  const sec1 = [];
  // --- iR iX h VV ---
  // Lluvia: Sec1 = lluvia6h (null si no se reporta); Sec3 = lluvia3h.
  const tieneLluviaSec1 = obs.lluvia6h != null && obs.lluvia6h !== "";
  const tieneLluviaSec3 = obs.lluvia3h != null && obs.lluvia3h !== "";
  let iR;
  if (tieneLluviaSec1 && tieneLluviaSec3) iR = "0";
  else if (tieneLluviaSec1) iR = "1";
  else if (tieneLluviaSec3) iR = "2";
  else iR = "3";
  const iX = obs.sinTiempo ? "2" : "1";
  // En horas principales el grupo 6 de la Sección 1 siempre va (aunque sea 0 mm);
  // en intermedias solo va si llovió. En los datos reales: SM (principales)
  // traen 60001 con 0 mm; SI (intermedias) traen i_R=3 sin grupo 6.
  const incluirSec1Lluvia = iR === "0" || iR === "1" || (esPrincipal(obs.hora) && iR === "3");
  let iRfinal = iR;
  if (esPrincipal(obs.hora) && iR === "3") iRfinal = "1";
  const vv = obs.vvEspecial ? obs.vvEspecial : vvDeKm(obs.visKm);
  const h = obs.h;
  sec1.push(iRfinal + iX + h + vv);
  // --- N dd ff ---
  const N = pad(obs.nubTotal, 1);
  let dd, ff;
  if (obs.vientoCalma) { dd = "00"; ff = "00"; }
  else {
    // dd en decenas de grados: 36 = 360° (norte); 00 solo significa calma
    let ddNum = Math.round(Number(obs.vientoDir) / 10);
    if (ddNum <= 0) ddNum = 36;
    if (ddNum > 36) ddNum = 36;
    dd = pad(ddNum, 2);
    ff = pad(Math.round(Number(obs.vientoVel)), 2);
  }
  sec1.push(N + dd + ff);
  // --- temperatura, rocío, presiones, tendencia ---
  sec1.push("1" + tempCod(obs.temp));
  sec1.push("2" + tempCod(obs.rocio));
  sec1.push("3" + presCod(obs.pEst));
  sec1.push("4" + presCod(obs.pMar));
  const ppp = pad(Math.round(Math.abs(Number(obs.tendCambio)) * 10), 3);
  sec1.push("5" + obs.tendA + ppp);
  // --- grupo 6 (lluvia, Sección 1) ---
  if (incluirSec1Lluvia) {
    const rrr = tieneLluviaSec1 ? rrrDeMm(obs.lluvia6h, obs.lluvia6hTraza) : "000";
    sec1.push("6" + rrr + "1"); // tR=1 -> 6 horas
  }
  // --- grupo 7 (tiempo presente y pasado) ---
  if (iX === "1") sec1.push("7" + obs.ww + obs.w1 + obs.w2);
  // --- grupo 8 (nubes) ---
  sec1.push("8" + obs.nh + obs.cl + obs.cm + obs.ch);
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
    // 0CsDlDmDH (Región IV, temporada ciclónica)
    sec3.push("0" + obs.cs + obs.dl + obs.dm + obs.dh);
  } else {
    // 56DLDMDH (fuera de temporada): direcciones en decenas de grados
    const d = (g) => pad(Math.round(Number(g) / 10) % 36, 2);
    sec3.push("56" + d(obs.dirBajas) + d(obs.dirMedias) + d(obs.dirAltas));
  }
  // Grupos 1 y 2 (máx/mín): en todas las horas, si se tiene el dato.
  if (obs.tMax != null && obs.tMax !== "") sec3.push("1" + tempCod(obs.tMax));
  if (obs.tMin != null && obs.tMin !== "") sec3.push("2" + tempCod(obs.tMin));
  // 3EsnTsTs: E + temperatura mínima del suelo (siempre /// en Cuba)
  let tsTs = "///";
  if (obs.sueloTmin != null && obs.sueloTmin !== "") tsTs = tempCod(obs.sueloTmin);
  sec3.push("3" + obs.sueloE + tsTs);
  // 5EEEiE: evaporación, solo se mide a las 00/06/12 GMT
  if ([0, 6, 12].includes(Number(obs.hora)) &&
      obs.evap != null && obs.evap !== "") {
    sec3.push("5" + pad(Math.round(Number(obs.evap) * 10), 3) + (obs.evapInstr || "0"));
  }
  // 57CDaeC (opcional)
  if (obs.g57) sec3.push("57" + obs.g57C + obs.g57Da + obs.g57Ec);
  // 58/59: cambio de presión en 24 h (todas las horas)
  if (obs.cambio24h != null && obs.cambio24h !== "") {
    const c = Number(obs.cambio24h);
    sec3.push((c >= 0 ? "58" : "59") + pad(Math.round(Math.abs(c) * 10), 3));
  }
  // 6RRRtR (lluvia, Sección 3)
  if (tieneLluviaSec3) {
    sec3.push("6" + rrrDeMm(obs.lluvia3h, obs.lluvia3hTraza) + "7"); // tR=7 -> 3 horas
  }
  // 7R24 (lluvia 24 h, décimas de mm; todas las horas)
  if (obs.lluvia24h != null && obs.lluvia24h !== "") {
    if (obs.lluvia24hTraza) sec3.push("79999");
    else sec3.push("7" + pad(Math.round(Number(obs.lluvia24h) * 10), 4));
  }
  // 8NChh (capas de nubes, repetible)
  (obs.capas || []).forEach((c) => {
    if (c.n == null || c.n === "") return;
    sec3.push("8" + c.n + c.tipo + hhDeMetros(c.baseM));
  });
  // --- Sección 5 (nacional, Cuba) ---
  const sec5 = [];
  if (obs.sec5g1) {
    sec5.push("1" + pad(Math.round(Number(obs.sec5DirBajas) / 10) % 36, 2) + obs.sec5VelBajas);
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
  d.vientoDir = Number(g[2].slice(1, 3)) * 10;
  d.vientoVel = Number(g[2].slice(3, 5));
  d.vientoCalma = d.vientoDir === 0 && d.vientoVel === 0;
  let i = 3;
  d.sec1 = {};
  while (i < g.length && g[i] !== "333" && g[i] !== "555") {
    const grp = g[i]; const k = grp[0];
    if (k === "1") d.sec1.temp = (grp[1] === "1" ? -1 : 1) * Number(grp.slice(2, 5)) / 10;
    else if (k === "2") d.sec1.rocio = (grp[1] === "1" ? -1 : 1) * Number(grp.slice(2, 5)) / 10;
    else if (k === "3") d.sec1.pEst = 1000 + Number(grp.slice(1, 5)) / 10;
    else if (k === "4") d.sec1.pMar = 1000 + Number(grp.slice(1, 5)) / 10;
    else if (k === "5") { d.sec1.tendA = grp[1]; d.sec1.tendCambio = Number(grp.slice(2, 5)) / 10; }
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
  d.sec3.forEach((grp) => {
    if (grp[0] === "1") d.tMax = (grp[1] === "1" ? -1 : 1) * Number(grp.slice(2, 5)) / 10;
    else if (grp[0] === "2") d.tMin = (grp[1] === "1" ? -1 : 1) * Number(grp.slice(2, 5)) / 10;
    else if (grp[0] === "5" && grp[1] === "8") d.cambio24h = Number(grp.slice(2, 5)) / 10;
    else if (grp[0] === "5" && grp[1] === "9") d.cambio24h = -Number(grp.slice(2, 5)) / 10;
    else if (grp[0] === "5" && grp[1] !== "7") d.evap = Number(grp.slice(1, 4)) / 10;
    else if (grp[0] === "6") { d.lluvia3h = rrrAMm(grp.slice(1, 4)); d.lluvia3hTraza = esTrazaRRR(grp.slice(1, 4)); }
    else if (grp[0] === "7") {
      d.lluvia24h = grp.slice(1, 5) === "9999" ? 0 : Number(grp.slice(1, 5)) / 10;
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
  L.push("Viento: " + (d.vientoCalma ? "calma" : d.vientoDir + "° " + d.vientoVel + " m/s"));
  L.push("Nubosidad total: " + d.nubTotal + "/8");
  L.push("Visibilidad: " + (d.visKm != null ? d.visKm + " km" : "código " + d.vv));
  if (d.sec1.temp != null) L.push("Temperatura: " + d.sec1.temp + " °C");
  if (d.sec1.rocio != null) L.push("Punto de rocío: " + d.sec1.rocio + " °C");
  if (d.sec1.pEst != null) L.push("Presión en la estación: " + d.sec1.pEst + " hPa");
  if (d.sec1.pMar != null) L.push("Presión a nivel del mar: " + d.sec1.pMar + " hPa");
  if (d.sec1.tendA != null)
    L.push("Tendencia: " + TENDENCIA[d.sec1.tendA] + " " + (d.sec1.tendA === "4" ? "0" : ("0123".includes(d.sec1.tendA) ? "+" : "−") + d.sec1.tendCambio) + " hPa/3 h");
  if (d.sec1.lluvia != null)
    L.push("Lluvia (6 h): " + (d.sec1.lluviaTraza ? "traza" : d.sec1.lluvia + " mm"));
  if (d.sec1.ww) L.push("Tiempo presente: " + d.sec1.ww + " — " + (WW[d.sec1.ww] || ""));
  if (d.sec1.w1) L.push("Tiempo pasado: W1=" + d.sec1.w1 + " (" + (W1W2[d.sec1.w1] || "") + "), W2=" + d.sec1.w2 + " (" + (W1W2[d.sec1.w2] || "") + ")");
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
    COMPAS_0, TIPONUBE, DIR_57, EC_57, ESTADO_SUELO, VEL_NUBES, VV_ESPECIAL,
    vvDeKm, vvAKm, rrrDeMm, rrrAMm, esTrazaRRR, tempCod, presCod,
    hhDeMetros, hhAMetros, validar, generarSynop, decodificar,
    resumenDecodificado, horaSinopticaMasCercana,
  };
}
