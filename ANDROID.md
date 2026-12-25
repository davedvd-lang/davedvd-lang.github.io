# Butaca en Android (APK / Play Store)

El proyecto Android ya está montado con [Capacitor](https://capacitorjs.com): la app web
compilada viaja **dentro** del APK (carpeta `www/`), así que funciona 100% offline y no
depende de GitHub Pages.

## Compilar el APK

1. Requisitos: Node 20+, [Android Studio](https://developer.android.com/studio) con un SDK
   de Android instalado (el propio Android Studio lo descarga la primera vez).
2. En la raíz del repo:

   ```bash
   npm install
   npm run android     # compila la web y la sincroniza con el proyecto Android
   ```

3. Abre la carpeta `android/` en Android Studio (**Open an existing project**).
4. Espera a que Gradle sincronice y dale a **Build → Build App Bundle(s) / APK(s) → Build APK(s)**.
   El APK de debug queda en `android/app/build/outputs/apk/debug/` — instalable
   directamente en tu móvil (activa «instalar apps de orígenes desconocidos»).

Cada vez que cambies la app web: `npm run android` y vuelve a compilar en Android Studio.

## Identidad de la app

- `applicationId`: `com.davedvd.butaca` (cámbialo en `capacitor.config.json` +
  `android/app/build.gradle` si prefieres otro; debe ser único en Play Store y no se
  puede cambiar después de publicar).
- Nombre, icono adaptativo (butaca sobre ámbar) y splash (sala a oscuras) ya están
  aplicados en `android/app/src/main/res/`.

## Clave TMDB integrada (recomendado para publicar)

Para que la gente no tenga que conseguirse su propia API key (la app funciona
entera sin configurar nada), compila el build de la tienda con TU clave dentro:

```bash
BUTACA_TMDB_KEY=tu_clave_aqui npm run android          # macOS / Linux
set "BUTACA_TMDB_KEY=tu_clave_aqui" && npm run android # Windows (cmd)
```

- La clave viaja dentro del APK/AAB; el campo de Stats queda como opción para
  quien prefiera usar la suya (la del usuario siempre manda sobre la integrada).
- ⚠️ Ese build también regenera `index.html` y `www/`: **no hagas commit de esos
  archivos con la clave dentro** (el repo es público). Tras compilar el AAB,
  ejecuta `npm run build` a secas para dejarlos limpios antes de subir nada.
- Riesgo asumible: cualquier clave dentro de un APK es extraíble, pero la de
  TMDB es gratuita y se puede revocar/regenerar en themoviedb.org si se abusa.
- Sin la variable, el build queda como siempre (cada usuario con su clave o
  catálogo local sin clave) — es lo que usa la web de GitHub Pages.

## Subirla a Play Store

1. En Android Studio: **Build → Generate Signed App Bundle** → crea un *keystore* nuevo
   (guárdalo a buen recaudo: sin él no podrás actualizar la app jamás) → formato **AAB**
   (Play Store ya no acepta APK para publicar).
2. En [Play Console](https://play.google.com/console) (tu cuenta de Tally vale): crea la
   app, sube el AAB a una pista (interna → cerrada → producción).
3. Ficha: la política de privacidad de Butaca puede ser análoga a la de Tally (todo
   local, sin cuentas ni analítica). Si activas la búsqueda TMDB, la ficha de datos debe
   declarar que la app hace peticiones de red a TMDB/TVmaze/iTunes (solo títulos
   buscados, sin datos personales) y la app debería mostrar la atribución que pide TMDB
   («This product uses the TMDB API but is not endorsed or certified by TMDB»).
4. Sube `versionCode`/`versionName` en `android/app/build.gradle` en cada actualización.

## Pendiente de probar en el APK

- El botón **Exportar** (descarga de un blob) puede no disparar la descarga dentro del
  WebView de Android. Si pasa, la solución es usar los plugins `@capacitor/filesystem` +
  `@capacitor/share` para guardar/compartir el archivo — pídemelo y lo integro.

## Botón «atrás»

Desde la 1.5 el plugin `@capacitor/app` recibe el botón (o gesto) de volver de Android
y `src/back.js` lo convierte en «atrás» del historial: cierra lo que haya encima
(tráiler → ficha → buscador / Descubrir / primeros pasos), desde Pelis/Series/Stats
vuelve a Hoy, y sin nada abierto minimiza la app. Antes, sin el plugin, Android
cerraba la app aunque hubiera una ficha abierta. Una pantalla superpuesta nueva
solo tiene que llamar a `useBackLayer(abierta, cerrar)`.

## Avisos de capítulos (notificaciones)

Desde la 1.8, `@capacitor/local-notifications` + `src/alerts.js`: notificaciones
**locales** (sin servidor) programadas a las 10:00 del día en que sale un capítulo de
tus series (las fechas vienen de TMDB). Apagadas por defecto; se activan desde
Novedades o Stats, y entonces Android pide el permiso de notificaciones (Android 13+).

- Se reprograman al abrir la app y cuando cambian tus series: se cancelan las
  nuestras (`extra.butaca`) y se programan las vigentes (máx. 40).
- **Sin alarmas exactas**: el plugin declara `SCHEDULE_EXACT_ALARM`, que Google Play
  vigila; el manifiesto de la app lo quita (`tools:node="remove"`) y el plugin usa
  alarmas normales (`setAndAllowWhileIdle`): el aviso puede llegar unos minutos tarde.
  **Hace falta también `isExactNotification: false` en cada aviso**: por defecto el
  plugin los quiere exactos y, sin el permiso, abre los Ajustes de «Alarmas y
  recordatorios» cada vez que programa (pasó en la 1.8, con el interruptor en gris).
- Icono de la barra de estado: `res/drawable/ic_stat_butaca.xml` (claqueta blanca),
  configurado en `capacitor.config.json` → `plugins.LocalNotifications`.
- Canal «Capítulos nuevos» (Ajustes → Apps → Butaca → Notificaciones).
- Tocar un aviso abre la ficha de esa serie.

## Copia semanal en Google Drive

`src/drive.js` + `GoogleDrivePlugin.java` (desde la 1.15). Archivo visible en el Drive del
usuario, uno por dispositivo («Butaca · copia de Xiaomi Pad 6.json»), con permiso
`drive.file`: la app solo ve lo que crea ella. Se guarda al abrir la app si han pasado 7
días. **Oculta** mientras `READY` sea `false` en `src/drive.js`. En el código no hay claves: Google reconoce la app por **paquete + firma**.

**Alta en Google Cloud (una vez; sin esto el permiso falla y la app dice «no está
disponible en esta versión»)** — https://console.cloud.google.com
1. Proyecto nuevo «Butaca».
2. APIs y servicios → Biblioteca → **Google Drive API** → Habilitar.
3. Google Auth Platform → nombre «Butaca», correo de asistencia, público **Externo**.
4. Acceso a datos → añadir el permiso `.../auth/drive.file` (Google lo clasifica como no
   sensible).
5. Clientes → crear cliente **Android**: paquete `com.davedvd.butaca` y la huella
   **SHA-1 de la clave de firma de la app** (Play Console → Integridad de la app → Firma de
   aplicaciones de Play). OJO: la de *firma*, no la de *subida*: Play vuelve a firmar el AAB.
6. Público → **Publicar aplicación**. En «Prueba» solo entran los correos apuntados a mano
   y el permiso caduca a los 7 días: la copia semanal pediría permiso cada vez.

Un APK instalado fuera de Play va con otra firma y necesita su propio cliente Android.

## Copia de seguridad automática (Google)

Desde la versión 1.2 la app deja un espejo de la videoteca en `butaca-backup.json` y
Android copia **solo ese archivo** en la cuenta de Google del usuario (reglas en
`app/src/main/res/xml/backup_rules.xml` y `data_extraction_rules.xml`).

**Cuándo vuelve.** Cada dispositivo tiene su propia copia. Un móvil nuevo recibe la del
anterior solo si se elige en el **asistente de configuración inicial**. En un móvil o
tablet que ya estaba en uso, instalar Butaca con la misma cuenta **no** la trae
([documentación](https://developer.android.com/identity/data/autobackup), «Restore
schedule»): hay que usar Exportar → Importar. Hasta la 1.14 la app decía lo contrario.

- Android sube la copia cuando el móvil está **cargando, con Wi-Fi y sin usar**, como
  mucho una vez al día. Requiere tener activada la copia de seguridad de Google.
- **Comprobarlo**: Ajustes → Google → Copia de seguridad → «Datos de apps»: debe
  aparecer Butaca (tras un día con el móvil cargando por la noche).
- **Forzarla** (con depuración USB): `adb shell bmgr backupnow com.davedvd.butaca`.
- No incluir en la copia los archivos internos del WebView (`app_webview/`): son el
  LevelDB del localStorage, atado a esa versión del WebView; la fuente buena es el
  espejo JSON. (Las cachés HTTP —carátulas incluidas— viven en el directorio de
  caché, que Android nunca copia, así que no cuentan para el límite de 25 MB.)
