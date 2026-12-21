// Botón «atrás» (Android y navegador): cierra lo que haya encima —ficha, buscador,
// Descubrir…— en vez de salir de la app.
//
// Cada capa abierta se apunta en una pila. Mientras haya alguna, el historial lleva
// UNA entrada «guarda» de más: el «atrás» la consume (popstate) y aquí se cierra la
// capa de arriba; si quedan más, se vuelve a poner la guarda. Si las capas se cierran
// desde la propia interfaz (la X), la guarda sobrante se quita con history.back() y
// ese popstate se ignora.
//
// En Android, sin el plugin @capacitor/app, el botón cerraba la app directamente.
// Ahora el plugin lo convierte en «atrás» del historial, y sin historial (nada
// abierto) minimiza la app, como cualquier otra.
import { useEffect, useRef } from "react";
import { isNative } from "./native.js";

const stack = [];     // capas abiertas, la última encima
let guarded = false;  // ¿hay entrada «guarda» en el historial?
let skip = 0;         // popstates provocados por nosotros (quitar guarda): se ignoran
let queued = false;

function sync() {
  queued = false;
  try {
    if (stack.length && !guarded) {
      history.pushState({ butaca: "capa" }, "");
      guarded = true;
    } else if (!stack.length && guarded) {
      guarded = false;
      skip++;
      history.back();
    }
  } catch { /* sin historial disponible: el «atrás» no cerrará capas, nada más */ }
}

// Al final del render: una capa que se cierra y otra que se abre a la vez (la vista
// previa que pasa a ficha) se compensan sin tocar el historial.
function schedule() {
  if (queued) return;
  queued = true;
  queueMicrotask(sync);
}

if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    guarded = false;
    if (skip) { skip--; schedule(); return; }
    const top = stack[stack.length - 1];
    // la capa se quita sola de la pila al desmontarse (y vuelve a poner guarda si
    // quedan más); si se niega a cerrarse (devuelve false), se repone la guarda
    if (!top || top.close() === false) schedule();
  });
}

/** Apunta una capa mientras `open` sea true: el «atrás» llamará a `onClose`.
    `onClose` puede devolver false para no cerrarse (p. ej. mientras guarda). */
export function useBackLayer(open, onClose) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return undefined;
    const layer = { close: () => close.current() };
    stack.push(layer);
    schedule();
    return () => {
      const i = stack.indexOf(layer);
      if (i >= 0) stack.splice(i, 1);
      schedule();
    };
  }, [open]);
}

// Android: botón físico o gesto de volver.
if (isNative()) {
  import("@capacitor/app")
    .then(({ App }) => App.addListener("backButton", () => {
      // manda nuestra pila, no el `canGoBack` del WebView: una entrada suelta del
      // historial haría que un «atrás» no hiciera nada
      if (!stack.length) App.minimizeApp();
      else if (guarded) history.back();
      else stack[stack.length - 1].close();
    }))
    .catch(() => { /* sin plugin: Android hace lo de siempre */ });
}
