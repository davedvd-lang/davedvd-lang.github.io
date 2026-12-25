# SUMMARY — Estado del proyecto Butaca

> Documento de traspaso entre sesiones. Última actualización: 2026-07-10.
> Para retomar el trabajo con Claude Code: abre una sesión sobre este repo
> (`davedvd-lang/davedvd-lang.github.io`) y lee este archivo + `DESIGN.md` + `ANDROID.md`.

## Qué es esto

**Butaca**: diario personal de series y películas (sustituto de un rastreador que cierra).
React 19 + Tailwind CSS 4 + lucide-react, compilado a un único `index.html` autocontenido.
Sin cuentas ni servidores: todo en `localStorage`, con APIs públicas opcionales.

- **En producción**: https://davedvd-lang.github.io/ (GitHub Pages, se redespliega solo con cada push a `main`)
- **Prototipo en Claude**: https://claude.ai/code/artifact/8d2ddcc9-566a-4793-9369-1026fb2ccf6c (mismo build; su sandbox bloquea red, así que ahí no hay carátulas ni TMDB)
- El repo `davedvd-lang/tally` es OTRA app (finanzas) — no mezclar. Queda allí una rama
  `claude/media-tracker-app-design-9m1p6o` con una copia antigua de Butaca, borrable.

## Estado actual: TODO FUNCIONA y está desplegado

> 2026-07-10 — corregido el cuelgue de Descubrir reportado por el usuario: descartar
> con ⬅ una **serie** del trending la guardaba sin `seasons` y el render del dashboard
> reventaba (app congelada). Ahora todas las decisiones del deck pasan por
> `addFromCatalog` (hidrata temporadas), los helpers toleran series sin `seasons`, y
> `main.jsx` tiene un ErrorBoundary con «Reintentar» como red de seguridad.
> Regresión cubierta en `tests/smoke9.mjs`.

Verificado con tests de humo de navegador (`tests/smoke*.mjs`, todos en verde, APIs simuladas):

- **Estados** por título: Por ver / Viendo / En pausa (solo series) / Vista / Abandonada / **No me interesa** (lista negra reversible, fuera de sugerencias y Descubrir).
- **Series**: progreso por temporada/capítulo; +1 capítulo con 1 toque desde el dashboard; tocar un episodio en la rejilla fija «el último visto»; completar ⇒ pasa sola a Vistas.
- **Dashboard «Hoy»**: saludo, chips (racha 🔥, en curso, pendientes, horas), carrusel «Sigues viendo», atajo de pausadas (con aviso de episodios nuevos), banner **Descubrir**, «Para esta noche» + ruleta **Sorpréndeme**, «Últimas vistas».
- **Buscador [+]**: lo que ya tienes sale con su **estado real** (`OwnedBadge`: «Vista · ★4», «Por ver», «Viendo · T1·E3»…; antes un genérico «✓ En tu lista» que se leía como «pendiente»). catálogo local sin clave; con API key de TMDB (pestaña Stats, bloque plegable) búsqueda online global es-ES. Tocar un resultado abre la **ficha en modo preview**: la primera acción (estado, episodio) la guarda con esa acción aplicada.
- **Ficha**: sinopsis, chips de estado, rejilla de episodios, nota ★, revisionados (contador pelis / «volver a empezar» series con 🔁), **nota privada**, **compartir tarjeta** (canvas 1080×1350, póster vertical 2:3; Web Share en móvil, PNG en escritorio; también **a medias** «▶ Voy por T2·E6» o **por ver** «✨ ¡Qué buena pinta!» en vez de estrellas, con la nota de la crítica en el pie), **extras de ficha** en una llamada (`fetchExtras`, caché 7 días): «En streaming» con las plataformas en España (JustWatch, atribución incluida), **dirección/creadores y reparto**, y botón **«▶ Ver tráiler»** que abre un **visor embebido dentro de la app** (overlay con iframe de youtube-nocookie, preferencia español, con escape «Abrir en YouTube» por si el vídeo bloquea el embebido), aviso «episodios nuevos» con fusión de temporadas, **fecha de estreno** («Se estrena el…» en ámbar si es futura), y en la rejilla **toque largo sobre un episodio = fecha de emisión** («se emitió el… / sale el…», `fetchSeasonDates`, caché 24 h; el toque corto sigue marcando visto). **Nota al terminar**: al marcar algo como vista (dashboard, rejilla, chips o deck) el toast trae las 5 estrellas para puntuar ahí mismo (`sayRate`, omitido si ya tiene nota o al adoptar con ficha abierta).
- **Descubrir**: deck tipo Tinder (⬅ no me interesa · ⬆ por ver · ➡ vista · **⬇ otro día**: aparta la carta sin guardar nada y reaparece en la siguiente tanda; gasta turno) con arrastre real + botones; trending semanal TMDB paginado o catálogo local. **Toque en la carta = ficha completa en preview** (sinopsis, duración, géneros; decidir desde ella retira la carta). Nota media de TMDB (★) en carta, ficha y buscador. **Mezcla de épocas**: una del trending, una joya de otra década — 3 décadas distintas por tanda en rueda (`fetchClassics`), dedupe por lote, clásicos capados a no superar los estrenos frescos, y con el trending agotado se pasan hasta 5 páginas buscando material nuevo. **Deshacer**: botón arriba que revierte la última decisión (devuelve la carta al mazo, el turno al cupo y borra lo guardado; espera a la hidratación para no dejar huérfanos). **Cargar más insistente**: `collectDeckPages` recorre varias páginas por pulsación (antes avanzaba una sola y, con cientos de títulos decididos, venía entera filtrada: había que pulsar muchas veces); con señal visible «Buscando…». **Cierre de sala**: 30 decisiones por tanda (`DECK_LIMIT`); la tanda arranca con la primera decisión y reabre 12 h después (`DECK_WINDOW_MS`); aviso «quedan N» desde 10, pantalla «La sala cierra un rato» con hora de reapertura, persistida en localStorage.
- **Bibliotecas**: chips de estado con contador, ordenación (Reciente/Estreno/Duración/A-Z), filtro por género (géneros reales de TMDB al añadir).
- **Stats «Tu tiempo en pantalla»**: 10 celdas (horas, pelis, capítulos, series, revisionados, abandonadas, vistas del año, racha, nota media, récord/día) + podio top-3 + ajustes (TMDB plegable, exportar/importar JSON, restablecer).
- **Primeros pasos «¿Qué has visto ya?»** (1.4, 2026-11-28; en Play Console casi tantas desinstalaciones como instalaciones): tras la bienvenida, si hay clave TMDB, `QuickStart` enseña una rejilla de carátulas (`fetchStarterPicks`: lo más votado de siempre + trending de la semana + en español, en rueda, sin repetidos ni sin carátula; «Ver más» hasta 4 páginas) en pestañas Pelis/Series. Un toque = Vista; dos = Por ver (pelis) o Viendo (series); tres = nada. «Añadir N» hidrata de 4 en 4 (`addStarter`) y lo guarda **sin `watchedAt` ni actividad** (vistas de antes: no inflan racha, récord ni «vistas este año»). Se puede saltar; el dashboard vacío ofrece «✓ Marcar lo que he visto» para volver. Sin red: aviso y salida; sin clave (web): la guía de siempre. Stats enseña la versión («Butaca 1.4 (17)»: `__BUTACA_VERSION__` en build.mjs, leído de build.gradle; en CI el versionCode se fija antes de compilar).
- **Botón «atrás»** (1.5, 2026-12-16; antes salía de la app con una peli abierta): `src/back.js` lleva una pila de capas (`useBackLayer(abierta, cerrar)` en DetailSheet —y su tráiler—, AddSheet, DiscoverDeck, QuickStart, y la pestaña ≠ Hoy en App) y mantiene UNA entrada «guarda» en el historial mientras haya alguna; el popstate cierra la de arriba. Cerrar con la X quita la guarda (popstate ignorado); las capas que cambian en el mismo render (vista previa → ficha) se compensan en un microtask. En Android, `@capacitor/app` (`backButton`): con historial `history.back()`, sin él `minimizeApp()`.
- **Nota en la biblioteca** (1.5): en pestañas con algo puntuado, ordenar «Mejores»/«Peores» (`byRating`: sin nota siempre al final, empate por la más reciente) y fila «Nota» para filtrar (★5…★1, «Sin nota»; solo chips con títulos; se reinicia al cambiar de pestaña). Petición del usuario: «para enseñarle a alguien las que más estrellas tienen, o las que menos».
- **Opiniones en español** (1.6, 2026-12-16; un compañero del usuario pedía «críticas, como Letterboxd»): sin servidores ni cuentas (un sistema social necesita masa crítica y rompería «todo en tu móvil»; la API de Letterboxd es cerrada). `fetchExtras` añade `reviews` al `append_to_response` (misma petición, language=es-ES) y `spanishReviews` filtra además con `looksSpanish` (palabras muy españolas vs muy inglesas), limpia markdown y recorta a 1500 caracteres; máx. 3, en la caché de extras (las entradas antiguas sin `reviews` se renuevan). En la ficha, `Reviews`: autor, ★ x/10 de TMDB, fecha, «Leer más», «Aún nadie ha escrito…» si no hay, y siempre «Más críticas en FilmAffinity ↗» (búsqueda por título; solo enlace, sin scraping). Ojo: no se pudo comprobar desde el entorno cuántas reseñas en español tiene TMDB — se esperan pocas.
- **Novedades** (1.7, 2026-12-20; idea del usuario: «ya no sé qué series hay o qué series salen», como la sección de novedades de su antiguo centro multimedia): botón «🗓️ Novedades» en Hoy (con TMDB) → `NewsView`, pestañas Series/Pelis. **De tus series** (`fetchMyEpisodes`): último y siguiente capítulo de cada serie tuya (no abandonadas/descartadas) en [−7, +30] días; de las ya vistas solo si vuelven (E1 → «Vuelve · T3»); caché por serie 20 h (terminadas/canceladas, 30 días). **Estrenos de esta semana / Próximamente** (`fetchNews`; rehecho en la 1.14 con las primeras capturas reales del usuario: solo le salían 3 y faltaba «Harry Potter», porque se miraban las 24 más populares que emiten y las semanales y diarias copaban la lista): dos búsquedas, las NUEVAS por `first_air_date` [−7, +45] (2 páginas, sin exigir plataforma) y las que EMITEN y se ven en España (3 páginas, `watch_region=ES`), sin noticias/realities/culebrones/programas. Sale TODO, también lo marcado «No me interesa» o abandonado, con su etiqueta (petición del usuario); si la búsqueda no lo trae y su `released` es reciente, lo aporta `fetchMyEpisodes`. Peticiones en fila de 8 y reintento ante 429 (`inLine`). Títulos en otros alfabetos: el inglés (`readableTitle`). Plataformas con nombre corto (`shortPlatform`). Cada temporada cuya `air_date` cae en la ventana es un estreno («Serie nueva» si es T1, «Temporada N» si no), con su plataforma en España. **Pelis**: en cines (ES, tipos 2|3, [−14, +3]), nuevas en plataformas (ES, tipo 4, flatrate, [−30, +1], solo con plataforma) y próximamente en cines ([+4, +60]), con la fecha española de `release_dates`. Caché general de 6 h (y por día); sin red, lo último guardado o aviso. La fecha española es la que cae en la ventana (un reestreno tiene también la antigua; un pase limitado previo no es el estreno), y si TMDB falla a medias se enseña lo que haya sin guardarlo. Tocar = ficha (vista previa) con tráiler, opiniones, añadir. Muestra si ya lo tienes. **Plataforma principal** (1.10, 2026-12-23, petición del usuario): en las filas de series va entre la temporada y el día («T2·E4 **Apple TV+** · Mañana»), también en «De tus series» (`fetchMyEpisodes` la pide en la misma consulta y la guarda en `entry.on`; las entradas sin ese campo se renuevan). `providerES` elige la de menor `display_priority` en España, dejando atrás variantes («…with Ads», «… Amazon Channel»); en series, si no hay suscripción, gratis o con anuncios. Sin plataforma conocida no se pone nada. Pelis, igual que antes.
- **Avisos de capítulos** (1.8, 2026-12-21; el usuario: «una pequeña notificación si una serie que estás viendo tiene un capítulo que llega»): `src/alerts.js` + `@capacitor/local-notifications`. Notificaciones locales a las 10:00 del día de emisión, a partir de `fetchMyEpisodes` (solo conoce el SIGUIENTE capítulo de cada serie: se reprograma en cada apertura). Viendo/en pausa: cada capítulo; vistas: solo si vuelven (E1); por ver: solo el estreno. Textos: «Hoy sale el T2·E4: «nombre»» (sin «Episodio N» genérico), «Vuelve con la temporada 3…», «Hoy se estrena…». Apagados por defecto: tarjeta «¿Te aviso cuando salgan?» en Novedades e interruptor en Stats (pide permiso; si se deniega, explica dónde activarlo). Sync con debounce de 2,5 s al cambiar las series o su estado (cancela las suyas y reprograma: sin duplicados ni avisos viejos). Tocar el aviso abre la ficha. Manifiesto sin `SCHEDULE_EXACT_ALARM` (política de Play); icono `ic_stat_butaca`; canal «Capítulos nuevos». Tests: plugin simulado `window.__BUTACA_NOTIFY_TEST__`. **La build 21 salió con esto roto** (nunca se publicó): `plugin()` era async y devolvía el plugin de Capacitor suelto; su proxy responde también a `then`, así que `await` no acababa nunca. **Regla: nunca devolver un plugin de Capacitor desde una función async; envolverlo en un objeto.** Corregido en la build 22, con `tests/smoke30.mjs` + `tests/android-bridge.mjs` (puente nativo auténtico): cualquier función nueva que use plugins debe probarse ahí, no solo con un objeto simulado. Si se retira el permiso en Ajustes, el interruptor se apaga. **1.9** (2026-12-22, primer uso real en el móvil): `isExactNotification: false` (sin eso el plugin abría los Ajustes de «Alarmas y recordatorios» en cada sincronización) y **campana por serie** a petición del usuario: `item.alerts` en la videoteca (false = ninguno, true = cada capítulo, sin definir = según estado; `alertScope`/`alertWorthy`), en las filas de «De tus series» y en la ficha; apagarla cancela al momento (`cancelSeriesAlerts`). La campana solo se ve encendida si de ese capítulo se avisa. Barra de estado siempre con iconos claros (`SystemBars.style: DARK`).
- **Vista ahora / vista de antes** (1.11, 2026-12-23; el usuario: «si hago el Tinder de pelis y pongo películas que he visto, no tiene por qué ser este año»): `seenAt(item)` es LA forma de saber cuándo se vio (0 = de antes o sin fecha); no usar `watchedAt` a pelo. `past: true` = ya la habías visto al apuntarla (Descubrir, por carta o desde su ficha); `dated: true` = la fecha es buena. Descubrir no pone fecha ni suma al día, pero mantiene la racha (`touchDay`: actividad 0 también es un día). Buscador/ficha/✓ = hoy. Se cambia en el aviso («¿La acabas de ver?») o en la ficha (`SeenRow`: hoy, hace tiempo, otra fecha). Las antiguas dudosas (`doubtfulSeen`: apuntadas ya vistas) se repasan desde Stats (`SeenReview`), preseleccionadas «de antes» si se añadió algo más en ±3 min; conservan `watchedAt` y se descuentan del récord. «Últimas vistas» va por fecha de visionado; en Vistas, «De antes» aparte. Decir «voy por el T3·E5» al añadir cuenta 1 capítulo, no todos. **Avisos**: la animación dura lo que el aviso (`--toast-ms`); antes los de estrellas eran invisibles a los 2,2 s de sus 7.
- **Tu año en Butaca** (1.12, 2026-12-23): resumen anual en historias (`YearRecap` en App.jsx; números en `src/recap.js`, puro y probado aparte; imagen 1080×1350 con `shareRecap`). Solo lo visto ese año (`seenAt`), nunca lo «de antes»; con ≥3 títulos. Páginas: portada (avisa si hay vistas por repasar y lleva a `SeenReview`), números, peli y serie del año (la de más nota, pero se puede elegir otra: `butaca:recap:v1`), géneros, la peor (≤2★), constancia y compartir. En Hoy, del 20-dic al 15-ene y hasta verlo entero; en Stats, siempre («Tu 2027, hasta ahora» fuera de diciembre); en enero habla del año anterior. **Sin cifra de capítulos a propósito**: hasta la 1.11 «voy por el T3·E5» sumaba todos los anteriores ese día.
- **Estreno en blanco**: los usuarios nuevos arrancan con la videoteca vacía — pantalla de **bienvenida** con gracias y privacidad (una sola vez, `butaca:welcome:v1`), guía «Tu butaca está lista» en el dashboard, y en Stats «**Borrar toda la videoteca**» con confirmación. Los datos de ejemplo solo aparecen con `?demo` en la URL (lo usan los tests).
- **Pelis abre en «Por ver»** (para la 1.17; petición del usuario, 2026-12-25: «Viendo» no tiene sentido en pelis); si no hay pendientes, en «Vistas»; dentro de la sesión recuerda la última. Hecho en la rama, sin publicar.
- **Seguridad de los datos (Play Console)**, desde el 25 dic 2026: recogidos «Otro contenido generado por el usuario» (la copia en Drive, opcional) e «Historial de búsquedas» (títulos a TMDB/TVmaze/iTunes, necesario); ninguno compartido, cifrado en tránsito, sin cuentas. **`privacy.html` debe decir lo mismo**: si la app envía algo nuevo fuera del móvil, se cambian los dos.
- **Tablet** (1.16, 2026-12-25; foto del usuario: en su TCL de 11" la app salía con ancho de móvil en una columna central): variantes `tab` (≥640 px de ancho Y ≥480 de alto) y `wide` (≥960) en input.css, y margen `gutter`. Biblioteca a 5/7 columnas, Hoy y Novedades a dos, Stats en columnas, ficha y buscador como ventana centrada (cartel entero a un lado), Descubrir con proporción de carta. **Todo lo de tablet va con `tab:`/`wide:`; sin prefijo es móvil** y no cambió (comparado captura a captura).
- **Sitio para guardar** (1.16, 2026-12-25): una videoteca real de **unos 6.000 títulos** (5.000 «No me interesa»): 4,04 M de caracteres, el 77 % de lo que admite localStorage (~5,2 M), a ~1.000 títulos al mes; al llenarse, `saveImportant` fallaba EN SILENCIO. Ahora `lean()` guarda sin el cartel por defecto y, en lo que no interesa, sin sinopsis (la ficha la pide: `extras.synopsis`) → 44 %. Aviso en todas las pantallas si queda poco (`NEARLY_FULL`) o no cabe. Listas por tramos (`useChunks`): abrir «No me interesa» congelaba ~6 s. La subida a Drive espera según el tamaño. **Pendiente**: a su ritmo quedan unos 9 meses; pasar la videoteca a un almacén sin ese tope (IndexedDB o archivo) antes del otoño de 2027.
- **Ponerles nota seguidas** (1.15, 2026-12-25; el usuario: al marcar varias en los primeros pasos no te dejaba puntuarlas y había que ir una a una): `RateMany` sale al terminar «¿Qué has visto ya?» con las vistas, y desde «N sin nota» en Pelis/Series → Vistas. Se puede saltar; cada toque se guarda al momento; repetir la misma estrella la quita.
- **Guía rápida** (1.15, 2026-12-25; el sobrino del usuario y su pareja instalaron la app y no sabían, p. ej., que se ve cuándo sale cada capítulo): `Tour` en App.jsx, 5 pasos con su porqué, dos de ellos practicables. Sale una vez tras la bienvenida (antes de «¿Qué has visto ya?»), se puede saltar (`butaca:tour:v1`); a quien ya usaba la app se le ofrece en Hoy; siempre en Stats. Además, la ficha enseña sin gestos **«Próximo capítulo: T2·E4 · Mañana»** (`EpisodeNews`; `extras.air`, caché de 1 día si la serie sigue).
- **Nombre en la tienda** (decidido por el usuario, 2026-12-25): «Butaca: diario de cine y TV» — hay otras «Butaca» (streaming, actos culturales). Solo cambia en Play Console; en el móvil sigue siendo «Butaca».
- **Pruebas**: `npm test` (`tests/run.mjs`) las lanza a la vez y falla si alguna ESCRIBE un fallo: las antiguas no devuelven código de error.
- **Repaso con capturas reales** (1.15, 2026-12-24): `lengthLabel` (sin «undefined min»; lo no estrenado enseña su fecha), «Para esta noche» y «Sorpréndeme» solo proponen lo ya estrenado, `genreES` traduce los géneros de series que TMDB deja en inglés (también los guardados), `readableTitles` arregla al abrir los títulos en otro alfabeto guardados antes de la 1.14, franja lisa bajo la barra de estado, `scroll-px-5` en «Sigues viendo», plataforma y día siempre juntos en Novedades. Imágenes de la tienda rehechas (`play-store-recursos/`).
- **Copia semanal en Google Drive** (1.15, 2026-12-23, la pidió el usuario tras ver su tablet vacía): `src/drive.js` + `GoogleDrivePlugin.java` (AuthorizationClient, permiso `drive.file`; clase propia, sin dependencia de terceros). Guarda al abrir la app si han pasado 7 días, un archivo por dispositivo. Blindajes: videoteca vacía no se sube; si queda en menos de la mitad, archivo nuevo; archivo en la papelera o borrado, se crea otro; tamaño comprobado tras subir. Los fallos se enseñan en Stats y, a los 10 días sin copia, en Hoy. Se recupera desde la bienvenida, el Hoy vacío o Stats (`DriveRestore`). `snapshot()`/`applyBackup()` en App.jsx: el mismo contenido para archivo y Drive (videoteca, racha, «Tu año»). La 1.15 la llevó oculta; encendida desde la 1.16 (`READY` en drive.js). Alta en Google Cloud: proyecto `butaca-518810` (25 dic 2026; pasos en ANDROID.md). **Guardar funciona con Google real** (Prueba interna, 25 dic 2026, unos 6.000 títulos en segundos); y **recuperar en una tablet que ya estaba en uso, también**. Con ella va el apartado de Drive de `privacy.html`.
- **Copia automática (Android)** (2026-09-25, tras robarle el móvil a la pareja del usuario): `src/backup.js` escribe un espejo de la videoteca en `butaca-backup.json` (Directory.Data) y `res/xml/backup_rules.xml` + `data_extraction_rules.xml` le dicen a Android que copie **solo** ese archivo en la cuenta de Google. Antes, `allowBackup` copiaba a ciegas los archivos internos del WebView (el LevelDB del localStorage), sin garantía de restaurarse en otro móvil ni forma de saber si había copia. (Se llegó a culpar a la caché de carátulas de pasar de 25 MB: falso — en Android no hay service worker y la caché HTTP del WebView vive en el directorio de caché, que Android no copia; corregido el 2026-10-13.) `main.jsx` restaura antes del primer render si la videoteca local está vacía. Blindajes: nunca pisa datos existentes; un espejo vacío solo se escribe si el usuario vació la videoteca en esa sesión (si no, un arranque vacío tras una restauración fallida machacaría la copia buena); restauración con tope de 3 s y anulable. Solo en nativo (en la web no hace nada). **No verificable sin dispositivo**: probarlo en Ajustes → Google → Copia de seguridad. Desde la 1.3, Stats dice **«Copia preparada hoy a las HH:MM · N títulos»** (`BackupStatus`: `mirrorStatus`/`onMirrorStatus` de backup.js; «Aún no hay nada que copiar» / «⚠️ No se pudo preparar la copia»). Es lo que la app deja listo; cuándo lo sube Android no se puede saber desde la app. **Límite real** (2026-12-23, el usuario lo probó en una tablet ya configurada y salió vacía): Android solo trae la copia de otro dispositivo si se elige en el asistente de configuración inicial; en uno ya en uso hay que hacer Exportar → Importar. El texto de Stats prometía lo contrario hasta la 1.14; corregido después, y Exportar/Importar lleva también la racha y el récord (`activity`).
- **Cachés con tope** (1.3, 2026-10-13): las cachés de localStorage (`extras` 7 d, `seasondates` y `tvcheck` 24 h) tiran lo caducado en cada escritura (`saveCache` en enrich.js) — antes solo crecían (~3 MB/año) en el mismo hueco que la videoteca. Si localStorage se llena, `saveImportant` (App.jsx) tira las cachés (`freeCacheSpace`) y reintenta: la videoteca y la racha van primero. Web/PWA: `sw.js` separa shell (`butaca-v2`) y carátulas (`butaca-img-v1`, máx. 400, FIFO; si salta la cuota —las opacas cuentan varios MB— tira el cuarto más antiguo) y borra la antigua `butaca-v1`.
- **Infraestructura**: carátulas runtime (TVmaze/iTunes sin clave, TMDB con clave) cacheadas; PWA instalable + service worker offline; persistencia y diario de actividad en localStorage; proyecto **Capacitor** completo en `android/` con iconos/splash de marca.

## Estructura

```
src/App.jsx      ← toda la UI y lógica (React)     build.mjs   ← esbuild+Tailwind → index.html, www/, dist/
src/data.js      ← seeds + catálogo offline        index.html  ← build servible (Pages)
src/enrich.js    ← carátulas, TMDB, temporadas     www/        ← webDir de Capacitor (generado)
src/share.js     ← tarjeta canvas compartible      android/    ← proyecto Android Studio (Capacitor)
src/input.css    ← tema @theme + animaciones       tests/      ← smokes Playwright (ver tests/README.md)
pwa/             ← manifest, sw.js, iconos         ANDROID.md  ← guía APK/Play Store · DESIGN.md ← diseño UX/UI
```

Flujo de trabajo: editar `src/` → `npm run build` (o `npm run android` para sincronizar
también el proyecto Android) → `node tests/smoke8.mjs` → commit + push a `main`.

## Siguientes pasos exactos (tarea en curso: publicar en Play Store)

1. **Usuario**: compilar el APK — `npm install && npm run android`, abrir `android/` en
   Android Studio, Build → Build APK(s). Probar en el móvil:
   - la sensación del **swipe** en Descubrir (umbral 70px y rotación 0.05·dx en
     `DiscoverDeck`, `src/App.jsx` — ajustar si se siente duro/blando);
   - el botón **Exportar** dentro del WebView (si no descarga: integrar
     `@capacitor/filesystem` + `@capacitor/share`, ya previsto en ANDROID.md);
   - la tarjeta de **Compartir** con Web Share nativo.
2. **Antes de subir a Play Store**:
   - ~~logo de TMDB además del texto~~ ✅ hecho (2026-07-22): logos **oficiales** de TMDB
     (blue_short) y JustWatch embebidos como data URI en `src/brand.js`; `TmdbLogo` es un
     `<img>` enlazado a themoviedb.org en Stats, y JustWatch su logo oficial enlazado en
     «En streaming». No alterar colores/proporción (guías de marca).
   - ⚠️ **Icono/logo de la app**: el usuario prefiere la versión con la **butaca grande**
     (que llena más el círculo ámbar). Restaurarla cuando acabe el periodo de 15 días de
     testing cerrado de Play. Fuentes en `assets/icon-foreground.png` + `android/app/src/main/res/`.
   - ~~atribución TMDB (texto) en Stats~~ ✅ hecha (2026-07-10) — falta el logo (ver arriba);
   - ~~clave TMDB integrada para el build de la tienda~~ ✅ hecha (2026-07-17):
     `BUTACA_TMDB_KEY=xxx npm run android` — la app funciona sin configurar nada;
     tras compilar el AAB, `npm run build` a secas para no subir la clave al repo.
     Mini-tutorial de «consigue tu clave» en Stats para la web sin clave integrada;
   - decidir el `applicationId` definitivo (ahora `com.davedvd.butaca` — inmutable tras publicar);
   - subir `versionCode/versionName` en `android/app/build.gradle` por versión.
3. **Play Store**: keystore + AAB firmado + ficha (política de privacidad análoga a la de
   Tally; declarar las peticiones de red a TMDB/TVmaze/iTunes). Pasos en `ANDROID.md`.
4. **Limpieza opcional**: borrar la rama `claude/media-tracker-app-design-9m1p6o` del repo `tally`.
5. **Ideas encoladas** (no empezadas): desglose «este año/total» más rico en Stats;
   notificaciones de nueva temporada como push nativo; filtro por idioma/país en
   Descubrir (tandas temáticas); sincronización entre móviles vía Drive del usuario (fase 2).
   **Fase 3 — reseñas entre usuarios de Butaca** (acordado con el usuario, 2026-07-18):
   requiere backend + identidades. Receta: IA moderadora automática ANTES de publicar
   (modelo ligero, coste céntimos), diseño de reseñas sin conversación (sin hilos ni
   respuestas ni DMs, seudónimo, límite de caracteres), candado anti-spoiler «solo
   visibles si la has visto», y botón de denuncia con revisión humana (volumen mínimo).
   Con las reseñas sale gratis la **nota media de la comunidad Butaca** por título
   (misma tabla, un promedio) — mostrarla junto a la ★ de TMDB en la ficha.
   Alternativa ligera descartada de momento: reseñas de TMDB en la ficha (read-only,
   mayormente en inglés).

   **Fase 3 — decisiones y requisitos de Play Store (acordado 2026-07-19):**
   - **La cuenta es OPCIONAL.** Local-first por defecto (como ahora); quien quiera
     sincronizar entre móviles o participar en las medias de la comunidad, se registra.
     Esto conserva el argumento de privacidad y hace la ficha de datos mucho más fácil
     de defender ("opcional, solo si el usuario lo activa" vs "recojo datos de todos").
   - **Seguridad de los datos hay que actualizarlo ANTES de publicar la versión con
     cuentas**, no después. Tener declarado "no recojo datos" mientras se recogen
     correos y reseñas es motivo de suspensión, no de aviso. Hoy está declarado
     "no recoge ni comparte datos" — correcto para la versión actual.
   - **La moderación por IA no basta para cumplir la política de UGC de Google.** Aunque
     el filtro acierte al 100%, exigen mecanismos visibles para el usuario: botón de
     denunciar en cada reseña, posibilidad de bloquear a otro usuario, y unos términos
     de uso publicados. Es estructural, no depende del volumen ni del "buen rollo".
     Diseñarlo desde el principio; meterlo después es rehacer pantallas.
   - **Con cuentas, Google obliga a borrado de cuenta** desde dentro de la app *y* desde
     una web pública, con URL declarada en la ficha. Requisito duro.
   - La clasificación de contenido cambia: "¿permite intercambiar contenido con otros
     usuarios?" pasa a Sí, y hay que rehacer el cuestionario IARC.
   - **Preparar el modelo de datos ya**: si cada título local lleva un `id` estable y un
     `updatedAt` por elemento, la sincronización luego es casi trivial. Retrofitear sync
     sobre un esquema sin eso es doloroso. Revisar `src/data.js` antes de la fase 3.
   - Lenguaje: evitar absolutos tipo "sin cuentas / ninguno" en textos públicos, porque
     la fase 3 los desmiente y rompe la promesa a quien instaló por eso. Ya suavizado en
     `privacy.html` y en la descripción de la ficha a "funciona sin cuenta".

## Convenciones acordadas con el usuario

Idioma: todo en español. Tono cercano. Privacidad primero (nada sale del dispositivo).
El ámbar `#f4b43e` solo para acciones. Mínimos toques para toda acción core. Tras cada
tanda: build + smokes + push + redeploy del Artifact (misma URL, archivo
`dist/artifact.html` — variante sin `<head>` que genera `build.mjs`).
