// «Android de mentira» para los tests: el puente nativo es el AUTÉNTICO de Capacitor
// (native-bridge.js, el mismo que va en el AAB) y también lo es @capacitor/core; solo
// se simulan las respuestas de Android a cada mensaje. Así se prueba el camino que
// recorre la app en el móvil, con los proxies de verdad — un plugin simulado como
// objeto normal no detecta fallos como el de la 1.8 (devolver un plugin desde una
// función async lo convierte en una promesa que no acaba nunca).
import { readFileSync } from "node:fs";

const BRIDGE = readFileSync("node_modules/@capacitor/android/capacitor/src/main/assets/native-bridge.js", "utf8");

export async function installAndroid(ctx, { permission = "prompt", grant = true, device = "Móvil" } = {}) {
  await ctx.addInitScript(({ permission, grant, device }) => {
    // el estado de «Android» sobrevive a recargar la página, como en el móvil
    const load = (k, d) => { try { return JSON.parse(localStorage.getItem(`android:${k}`)) ?? d; } catch { return d; } };
    const save = (k, v) => localStorage.setItem(`android:${k}`, JSON.stringify(v));
    const android = (window.__android = {
      log: [], minimized: 0, listeners: {},
      get pending() { return load("pending", []); },
      get permission() { return load("permission", permission); },
      set permission(v) { save("permission", v); },
      get channel() { return load("channel", null); },
      get settingsOpened() { return load("ajustes", 0); }, // veces que se abrió «Alarmas y recordatorios»
      file: (p) => load(`file:${p}`, null),
      // permiso de Drive: "prompt" (preguntará) | "granted" | "config" (sin alta en Google)
      get drive() { return load("drive", "prompt"); },
      set drive(v) { save("drive", v); },
      driveAnswer: "granted",  // qué toca el usuario en la ventana de Google: granted | cancelled
      driveAsked: 0,           // veces que se abrió esa ventana
      driveToken: 1,
      // lo que hace el botón físico: el plugin App avisa a la app con canGoBack
      back() { android.emit("App", "backButton", { canGoBack: history.state?.butaca === "capa" }); },
      emit(plugin, event, data) {
        for (const cb of android.listeners[`${plugin}:${event}`] || []) reply({ callbackId: cb, pluginId: plugin, methodName: "addListener" }, data, true);
      },
    });
    const reply = (call, data, keep = false, error) =>
      setTimeout(() => window.androidBridge.onmessage({ data: JSON.stringify({ ...call, success: !error, data, error, save: keep }) }), 5);

    const handlers = {
      "App.minimizeApp": () => { android.minimized++; return {}; },
      "Share.share": (o) => { android.shared = o; return { activityType: "test" }; },
      "Share.canShare": () => ({ value: true }),
      "LocalNotifications.checkPermissions": () => ({ display: android.permission }),
      "LocalNotifications.requestPermissions": () => { android.permission = grant ? "granted" : "denied"; return { display: android.permission }; },
      "LocalNotifications.createChannel": (o) => { save("channel", o); return {}; },
      "LocalNotifications.getPending": () => ({ notifications: load("pending", []) }),
      "LocalNotifications.cancel": ({ notifications }) => { const ids = notifications.map((n) => n.id); save("pending", load("pending", []).filter((n) => !ids.includes(n.id))); return {}; },
      "LocalNotifications.schedule": ({ notifications }) => {
        const ids = notifications.map((n) => n.id);
        if (ids.some((id) => !Number.isInteger(id) || Math.abs(id) > 2147483647)) throw new Error("identifier not int");
        // como el plugin de verdad (LocalNotificationsPlugin.doSchedule): si alguno quiere
        // alarma EXACTA —el valor por defecto— y la app no tiene ese permiso, abre Ajustes
        if (notifications.some((n) => n.isExactNotification !== false)) save("ajustes", load("ajustes", 0) + 1);
        save("pending", [...load("pending", []).filter((n) => !ids.includes(n.id)), ...notifications]);
        return { notifications: ids.map((id) => ({ id })) };
      },
      // como GoogleDrivePlugin.java
      "GoogleDrive.authorize": ({ interactive }) => {
        const no = (code) => { throw Object.assign(new Error(code), { code }); };
        if (android.drive === "config") no("config");
        if (android.drive === "prompt") {
          if (!interactive) return { needsConsent: true };
          android.driveAsked++;
          if (android.driveAnswer !== "granted") no("cancelled");
          android.drive = "granted";
        }
        return { token: `llave-${android.driveToken}`, device };
      },
      "GoogleDrive.clearToken": () => { android.driveToken++; return {}; },
      "Filesystem.writeFile": ({ path, data }) => { save(`file:${path}`, data); return { uri: `file:///${path}` }; },
      "Filesystem.readFile": ({ path }) => { const d = load(`file:${path}`, null); if (d == null) throw new Error("File does not exist"); return { data: d }; },
    };
    window.androidBridge = {
      postMessage(raw) {
        const m = JSON.parse(raw);
        if (m.type && m.type !== "message") return;
        const call = { callbackId: m.callbackId, pluginId: m.pluginId, methodName: m.methodName };
        const name = `${m.pluginId}.${m.methodName}`;
        android.log.push(name);
        if (m.methodName === "addListener") { (android.listeners[`${m.pluginId}:${m.options.eventName}`] ||= []).push(m.callbackId); return; }
        const h = handlers[name];
        if (!h) return reply(call, undefined, false, { message: `${name} sin simular` });
        try { reply(call, h(m.options || {})); } catch (e) { reply(call, undefined, false, { message: e.message, code: e.code }); }
      },
    };
    window.Capacitor = { DEBUG: false, isLoggingEnabled: false, Plugins: {} };
  }, { permission, grant, device });
  await ctx.addInitScript({ content: BRIDGE });
  await ctx.addInitScript(() => {
    const base = [{ name: "addListener" }, { name: "removeListener" }, { name: "removeAllListeners", rtype: "promise" }, { name: "checkPermissions", rtype: "promise" }, { name: "requestPermissions", rtype: "promise" }];
    const plugin = (name, methods) => ({ name, methods: [...base, ...methods.map((m) => ({ name: m, rtype: "promise" }))] });
    window.Capacitor.PluginHeaders = [
      plugin("App", ["exitApp", "getInfo", "getState", "minimizeApp"]),
      plugin("Filesystem", ["readFile", "writeFile", "deleteFile", "stat"]),
      plugin("LocalNotifications", ["schedule", "cancel", "getPending", "createChannel"]),
      plugin("Share", ["share", "canShare"]),
      plugin("GoogleDrive", ["authorize", "clearToken"]),
    ];
  });
}
