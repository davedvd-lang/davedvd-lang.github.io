// Tu país: de él dependen los estrenos, las plataformas («dónde verla») y CÓMO SE LLAMAN
// las cosas: «Solo en casa» en España es «Mi pobre angelito» en Latinoamérica.
//
// Hasta la 1.17 todo era de España, y 7 de cada 10 instalaciones son de fuera (Play
// Console, 28 dic 2026: Argentina, Chile y Colombia suman más que España).
//
// No se adivina y ya está: SE PREGUNTA (petición del usuario), con los 3 o 4 países más
// probables a un toque y «Otro país» con la lista entera. Cuáles son probables lo dice la
// zona horaria del móvil —sin permisos ni ubicación—. A quien está en España y ya usaba la
// app no se le pregunta nada.
//
// Y se puede SUMAR otro país: de los pequeños TMDB sabe pocos estrenos.
const KEY = "butaca:country:v1"; // { code, also, auto, asked, alone } — auto: sin confirmar por la persona

const SPANISH = {
  AR: "Argentina", BO: "Bolivia", CL: "Chile", CO: "Colombia", CR: "Costa Rica", CU: "Cuba", EC: "Ecuador",
  SV: "El Salvador", ES: "España", US: "Estados Unidos", GT: "Guatemala", GQ: "Guinea Ecuatorial", HN: "Honduras",
  MX: "México", NI: "Nicaragua", PA: "Panamá", PY: "Paraguay", PE: "Perú", PR: "Puerto Rico", DO: "República Dominicana",
  UY: "Uruguay", VE: "Venezuela",
};
const OTHERS = {
  DE: "Alemania", AD: "Andorra", BE: "Bélgica", BR: "Brasil", CA: "Canadá", FR: "Francia", IE: "Irlanda",
  IT: "Italia", NL: "Países Bajos", PT: "Portugal", GB: "Reino Unido", CH: "Suiza",
};
export const COUNTRY_GROUPS = [["Países donde se habla español", SPANISH], ["Otros países", OTHERS]];

export const speaksSpanish = (code) => !!SPANISH[code];
export const countryName = (code) => SPANISH[code] || OTHERS[code] || "";
/** 🇦🇷 (en Windows se ven las letras, «AR») */
export const countryFlag = (code) => String.fromCodePoint(...[...code].map((c) => 0x1f1a5 + c.charCodeAt(0)));
/** Con qué código se le pide a TMDB: Puerto Rico no tiene plataformas propias, usa las de EE. UU. */
export const dataCountry = (code) => (code === "PR" ? "US" : code);

const ZONES = {
  AR: "Buenos_Aires Cordoba Rosario Mendoza Catamarca Jujuy Salta Tucuman La_Rioja San_Juan San_Luis Rio_Gallegos Ushuaia ComodRivadavia",
  BO: "La_Paz", CL: "Santiago Punta_Arenas Coyhaique Easter EasterIsland Continental", CO: "Bogota", CR: "Costa_Rica", CU: "Havana Cuba",
  EC: "Guayaquil Galapagos", SV: "El_Salvador", ES: "Madrid Canary Ceuta", GT: "Guatemala", GQ: "Malabo", HN: "Tegucigalpa",
  MX: "Mexico_City Cancun Merida Monterrey Matamoros Chihuahua Ciudad_Juarez Ojinaga Mazatlan Bahia_Banderas Hermosillo Tijuana Ensenada",
  NI: "Managua", PA: "Panama", PY: "Asuncion", PE: "Lima", PR: "Puerto_Rico", DO: "Santo_Domingo", UY: "Montevideo", VE: "Caracas",
  US: "New_York Chicago Denver Los_Angeles Phoenix Detroit Boise Anchorage Honolulu Indianapolis Louisville",
  DE: "Berlin Busingen", AD: "Andorra", BE: "Brussels", BR: "Sao_Paulo Bahia Fortaleza Recife Manaus Belem Cuiaba Campo_Grande Porto_Velho Rio_Branco Maceio Araguaina Boa_Vista Santarem Noronha",
  CA: "Toronto Vancouver Montreal Edmonton Winnipeg Halifax Regina St_Johns", FR: "Paris", IE: "Dublin", IT: "Rome", NL: "Amsterdam",
  PT: "Lisbon Madeira Azores", GB: "London", CH: "Zurich",
};
// los que podrían ser si no es el que parece: vecinos, y con la misma hora
const NEAR = {
  AR: "UY PY CL", BO: "PE PY CL", CL: "AR BO PE", CO: "VE EC PA", CR: "NI PA SV", CU: "US DO MX", EC: "CO PE PA",
  SV: "GT HN NI", ES: "", US: "MX PR DO", GT: "SV HN MX", GQ: "ES", HN: "SV GT NI", MX: "GT US SV", NI: "CR HN SV",
  PA: "CO CR EC", PY: "AR UY BO", PE: "EC CO BO", PR: "US DO", DO: "PR US VE", UY: "AR PY BR", VE: "CO DO PA",
};
// para sumar estrenos: países cercanos de los que se sabe más
const RICHER = {
  AR: "CL BR MX", BO: "AR PE CL", CL: "AR PE MX", CO: "MX AR PE", CR: "MX CO PA", CU: "MX ES US", EC: "CO PE MX",
  SV: "MX CO US", ES: "MX AR US", US: "MX ES PR", GT: "MX CO US", GQ: "ES", HN: "MX CO US", MX: "US CO AR", NI: "MX CO US",
  PA: "CO MX US", PY: "AR BR UY", PE: "CO CL AR", PR: "US MX ES", DO: "MX US CO", UY: "AR BR CL", VE: "CO MX AR",
};
const list = (text) => (text ? text.split(" ") : []);

/** De la zona horaria y el idioma del móvil: el país más probable y los que podrían ser.
    `sure: false` = la zona no dice nada (y entonces se supone España, como siempre). */
export function likelyCountries(zone, language) {
  const city = (zone || "").split("/").pop();
  const here = Object.keys(ZONES).find((c) => ZONES[c].split(" ").includes(city)) || "";
  const [, r] = /^es-([A-Z]{2})$/i.exec(language || "") || [];
  const phone = SPANISH[r?.toUpperCase()] ? r.toUpperCase() : "";
  // en un país de habla hispana manda dónde estás; en París, el español de tu móvil
  const best = SPANISH[here] ? here : phone || "ES";
  const near = SPANISH[here] ? list(NEAR[here]) : here || phone ? [here, ...list(NEAR[best])] : ["MX", "AR", "CO"];
  return { best, options: [...new Set([best, ...near])].filter(Boolean).slice(0, 4), sure: !!(here || phone) };
}
export const richerCountries = (code) => list(RICHER[code] || "ES MX AR").filter((c) => c !== code);

function fromPhone() {
  let zone = "";
  try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { /* sin zona */ }
  return likelyCountries(zone, navigator.language);
}
/** Los que se ofrecen al preguntar: el que hay ahora, primero. */
export const countryOptions = () => [...new Set([getCountry(), ...fromPhone().options])].slice(0, 4);

let current = null;
function read() {
  if (current) return current;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (countryName(saved?.code)) return (current = saved);
  } catch { /* se deduce */ }
  return save({ code: fromPhone().best, auto: true });
}
function save(next) {
  current = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* vale para esta sesión */ }
  return next;
}

export const getCountry = () => read().code;
/** El país que has sumado al tuyo, o "". */
export const getAlso = () => (read().also && read().also !== read().code ? read().also : "");
export const setCountry = (code) => { if (countryName(code)) save({ ...read(), code, also: getAlso() === code ? "" : getAlso(), auto: false }); };
/** «Así está bien»: que Novedades no vuelva a proponer sumar otro (hasta que cambie de país). */
export const wantsAlone = () => read().alone === read().code;
export const setAlone = () => save({ ...read(), alone: read().code });
export const setAlso = (code) => save({ ...read(), also: countryName(code) && code !== read().code ? code : "" });

/** ¿Hay que preguntárselo a quien ya usaba la app? Solo si no lo ha dicho y no parece España. */
export const shouldAskCountry = () => {
  const phone = fromPhone();
  return !!read().auto && !read().asked && phone.sure && !(phone.best === "ES" && phone.options.length === 1);
};
export const countryAsked = () => save({ ...read(), asked: true }); // cerró la pregunta sin contestar
/** Nadie lo ha confirmado y no es España: Novedades lo recuerda. */
export const countryIsGuess = () => !!read().auto && read().code !== "ES";

/** Etiqueta para las cachés: lo guardado para un país no vale para otro. */
export const countryScope = () => getCountry() + (getAlso() ? `+${getAlso()}` : "");

/** Qué español de títulos y sinopsis: "MX" (el de Latinoamérica, así lo llama TMDB) o "ES". */
export function titlesAre() {
  const code = getCountry();
  if (["ES", "GQ", "AD"].includes(code)) return "ES";
  if (SPANISH[code]) return "MX";
  return /^es-(?!ES)/i.test(navigator.language || "") ? "MX" : "ES"; // en Berlín, el de tu móvil
}

/** FilmAffinity tiene edición por país, con sus títulos. */
export const filmaffinityEdition = () => {
  const code = getCountry().toLowerCase();
  return titlesAre() === "ES" ? "es" : ["ar", "cl", "co", "ec", "mx", "py"].includes(code) ? code : "mx";
};
