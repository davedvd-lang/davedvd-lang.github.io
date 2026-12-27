# Tests de humo (Playwright)

Se ejecutan contra el build local (`dist/index.html?demo` — el parámetro siembra
la videoteca de ejemplo; sin él, la app arranca vacía como para un usuario
nuevo), con las APIs externas simuladas mediante `page.route` donde hace falta —
no necesitan red ni claves.

```bash
npm run build
node tests/smoke32.mjs  # el más reciente; cada smokeN cubre una tanda de features
```

Requieren `playwright-core` (`npm i -D playwright-core`) y un Chromium local:
ajusta `executablePath` al principio de cada script si tu Chromium no está en
`/opt/pw-browsers/chromium` (ruta del entorno donde se escribieron).

| Script | Cubre |
|---|---|
| smoke.mjs | flujo básico: dashboard, +1 capítulo, ficha, buscador, biblioteca |
| smoke2.mjs | carátulas (TVmaze/iTunes/TMDB simulados), sinopsis, persistencia, alta TMDB |
| smoke3.mjs | PWA por HTTP: service worker, offline, exportar/importar JSON |
| smoke4.mjs | estados En pausa/Abandonada, revisionados, ordenación |
| smoke5.mjs | preview de resultados del buscador y adopción con la primera acción |
| smoke6.mjs | «Tu tiempo en pantalla», bloque TMDB plegable, orden por estreno |
| smoke7.mjs | actividad/racha, ruleta, notas, tarjeta v1, género, aviso de temporada |
| smoke8.mjs | tarjeta v2, «No me interesa», deck Descubrir (botones y arrastre real) |
| smoke9.mjs | regresión: descartar una serie del trending ya no congela la app |
| smoke10.mjs | deck: toque = ficha, nota ★ TMDB, atribución, drag sobre carátula |
| smoke11.mjs | deck: mezcla de épocas (trending + clásicos) y cierre (30 por tanda de 12 h) |
| smoke12.mjs | compartir series a medias, «En streaming» (JustWatch) y reapertura tras 12 h |
| smoke13.mjs | remakes con mismo título (Desafío total), tarjeta de watchlist, décadas rotando |
| smoke14.mjs | trending p1 agotado: el deck pasa páginas y los clásicos no lo inundan |
| smoke15.mjs | saludo en dos líneas y swipe ⬇ «otro día» (aparta sin guardar, reaparece) |
| smoke16.mjs | tráiler en visor embebido + reparto/dirección, nota al terminar, «Sesión golfa» |
| smoke17.mjs | estreno en blanco: bienvenida, sin datos de ejemplo, borrar todo, modo ?demo |
| smoke18.mjs | fecha de estreno en la ficha y toque largo en episodio = fecha de emisión |
| smoke19.mjs | logo de TMDB (+ descargo) y JustWatch como enlaces de atribución |
| smoke20.mjs | dos pelis con el mismo título y distinto año son títulos distintos |
| smoke21.mjs | Descubrir: «Deshacer» la última decisión y «Cargar más» que insiste solo |
| smoke22.mjs | copia automática Android (espejo + restauración + blindajes + «Copia preparada…» en Stats), paso a otra tablet con Exportar → Importar, y contador del deck |
| smoke23.mjs | el buscador marca lo que ya tienes con su estado real («Vista ★4», «Viendo T1·E3»…) |
| smoke24.mjs | cachés con tope: poda de lo caducado, localStorage lleno sin perder la videoteca, tope de carátulas del service worker |
| smoke25.mjs | primeros pasos «¿Qué has visto ya?» (rejilla, toques, añadir de golpe sin inflar la racha, saltar, sin red, sin clave) y versión en Stats |
| smoke26.mjs | botón «atrás» (capas apiladas, tráiler, vista previa → ficha, pestañas, Descubrir, sin «atrás» fantasma) y Mejores/Peores + filtro por estrellas |
| smoke27.mjs | opiniones en español en la ficha (filtro de idioma, markdown limpio, «Leer más», FilmAffinity, caché antigua renovada) |
| smoke28.mjs | Novedades: de tus series (capítulos y «vuelve»), estrenos de la semana y próximamente, cines/plataformas/próximos en España, caché, sin red, sin clave |
| smoke29.mjs | avisos de capítulos: apagados por defecto, permiso, qué se programa (y qué no), reprogramar sin duplicados, tocar el aviso, apagar, permiso denegado, web |
| smoke30.mjs | **el camino real de Android** (puente nativo auténtico, `android-bridge.mjs`): avisos, permiso retirado, tocar un aviso, botón atrás, copia de seguridad, compartir y exportar |
| smoke31.mjs | lo que ves ahora frente a lo que ya habías visto: Descubrir sin fecha, cambiar cuándo la viste, repaso de las antiguas, Vistas en dos grupos, Stats y racha |
| smoke39.mjs | Videoclub: qué va en cada estantería, pasar cajas y lomos, la carátula de atrás, llevársela, «atrás» por capas, 6.000 títulos, reducir movimiento, vacío |
| smoke38.mjs | Descubrir, buscador y ficha legibles: títulos en otro alfabeto, cartas sin sinopsis (otra traducción o la inglesa, avisando), reparto y dirección, TMDB lento |
| smoke37.mjs | tablet de pie y tumbada (la del usuario, 11 pulgadas): aprovecha el ancho, nada se sale, ventanas centradas; y un móvil, también tumbado, sigue siendo un móvil |
| smoke36.mjs | videoteca enorme (3.000 y pico títulos): se guarda ligera sin perder nada, listas por tramos, avisos de poco sitio y de lleno, exportar e importar |
| smoke35.mjs | guía rápida (primera vez, saltar, practicar, «atrás», ofrecida a quien ya usaba la app, siempre en Stats) y próximo capítulo a la vista en la ficha |
| smoke34.mjs | los fallos vistos en las capturas reales: «undefined min», «1 temporadas», títulos en coreano y géneros en inglés ya guardados, carrusel cortado, la hora sobre las carátulas, el día suelto en Novedades |
| smoke33.mjs | copia semanal en Google Drive por el puente real, con un Drive de mentira compartido entre un móvil y una tablet: activar, cada 7 días, llave caducada, sin red, lleno, permiso retirado, no pisar la buena, recuperar |
| smoke32.mjs | Tu año en Butaca: qué cuenta y qué no, elegir peli/serie del año, repasar antes, imagen para compartir, enero/octubre, móvil pequeño |

**Los tests abren la app por http (`server.mjs`), no como `file://`.** Durante meses
smoke11, 25, 28 y 29 fallaron al azar tras `page.reload()` (volvía la videoteca del
principio): si un `addInitScript` toca localStorage, Chromium pierde lo guardado al
recargar una página `file://` ~1 de cada 5 veces (36 de 180; 0 de 180 por http). En el
móvil la app se sirve por http(s), así que nunca fue un fallo de la app.
