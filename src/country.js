// Tu país: de él dependen las plataformas («dónde verla») y los estrenos de Novedades.
//
// Hasta la 1.17 todo era de España, y 7 de cada 10 instalaciones son de fuera (Play
// Console, 28 dic 2026: Argentina, Chile y Colombia suman más que España).
//
// La primera vez se deduce de la zona horaria del móvil —sin permisos ni ubicación— y
// solo entre los países donde se habla español: quien está de viaje en París no quiere
// los estrenos de Francia. Se guarda y ya no se mueve; se cambia en Novedades o en Stats.
const KEY = "butaca:country:v1"; // { code, auto } — auto: lo dedujo la app, sin confirmar

const SPANISH = {
  AR: "Argentina", BO: "Bolivia", CL: "Chile", CO: "Colombia", CR: "Costa Rica", CU: "Cuba", EC: "Ecuador",
  SV: "El Salvador", ES: "España", US: "Estados Unidos", GT: "Guatemala", GQ: "Guinea Ecuatorial", HN: "Honduras",
  MX: "México", NI: "Nicaragua", PA: "Panamá", PY: "Paraguay", PE: "Perú", DO: "República Dominicana",
  UY: "Uruguay", VE: "Venezuela",
};
const OTHERS = {
  DE: "Alemania", AD: "Andorra", BE: "Bélgica", BR: "Brasil", CA: "Canadá", FR: "Francia", IE: "Irlanda",
  IT: "Italia", NL: "Países Bajos", PT: "Portugal", GB: "Reino Unido", CH: "Suiza",
};
export const COUNTRY_GROUPS = [["Países donde se habla español", SPANISH], ["Otros países", OTHERS]];

export const countryName = (code) => SPANISH[code] || OTHERS[code] || "";
/** 🇦🇷 (en Windows se ven las letras, «AR») */
export const countryFlag = (code) => String.fromCodePoint(...[...code].map((c) => 0x1f1a5 + c.charCodeAt(0)));

const ZONES = {
  AR: "Buenos_Aires Cordoba Rosario Mendoza Catamarca Jujuy Salta Tucuman La_Rioja San_Juan San_Luis Rio_Gallegos Ushuaia ComodRivadavia",
  BO: "La_Paz", CL: "Santiago Punta_Arenas Coyhaique Easter", CO: "Bogota", CR: "Costa_Rica", CU: "Havana",
  EC: "Guayaquil Galapagos", SV: "El_Salvador", ES: "Madrid Canary Ceuta", GT: "Guatemala", GQ: "Malabo", HN: "Tegucigalpa",
  MX: "Mexico_City Cancun Merida Monterrey Matamoros Chihuahua Ciudad_Juarez Ojinaga Mazatlan Bahia_Banderas Hermosillo Tijuana Ensenada",
  NI: "Managua", PA: "Panama", PY: "Asuncion", PE: "Lima", DO: "Santo_Domingo", UY: "Montevideo", VE: "Caracas",
  // Puerto Rico no tiene plataformas propias en los datos: las de Estados Unidos
  US: "New_York Chicago Denver Los_Angeles Phoenix Detroit Boise Anchorage Honolulu Indianapolis Louisville Puerto_Rico",
};

/** El país del móvil, o España si no se sabe. */
export function guessCountry(zone, language) {
  const city = (zone || "").split("/").pop();
  const byZone = Object.keys(ZONES).find((c) => ZONES[c].split(" ").includes(city));
  if (byZone) return byZone;
  const [, region] = /^es-([A-Z]{2})$/i.exec(language || "") || [];
  return SPANISH[region?.toUpperCase()] ? region.toUpperCase() : "ES";
}

let current = null;
function read() {
  if (current) return current;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (countryName(saved?.code)) return (current = saved);
  } catch { /* se deduce */ }
  let zone = "";
  try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { /* sin zona */ }
  return save({ code: guessCountry(zone, navigator.language), auto: true });
}
function save(next) {
  current = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* vale para esta sesión */ }
  return next;
}

export const getCountry = () => read().code;
/** La app lo dedujo, no es España y nadie lo ha confirmado: conviene decirlo. */
export const countryIsGuess = () => !!read().auto && read().code !== "ES";
export const setCountry = (code) => { if (countryName(code)) save({ code, auto: false }); };
