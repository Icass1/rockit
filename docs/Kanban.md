# Rockit Kanban Board

## To Do

### [CORE] Validar la biblioteca core antes de fusionar la PR #268

- tags: [backend, core, database, migrations]
- priority: high
- workload: Normal
- steps:
    - [ ] Comprobar que pasa la CI de la PR #268
    - [ ] Ejecutar las migraciones de copia (13–19) sobre una copia de la BBDD real y medir cuánto tardan
    - [ ] Revisar filas de providers que no se copien o se copien mal a core
    - [ ] Probar la app con datos reales: navegar, buscar, reproducir, cola, descargas y editar metadatos
    ```md
    La rama refactor/core-first-media convierte core en la biblioteca editable: todo se lee desde core y las revisiones de metadatos solo cambian core. Los tests y los checks pasan, pero las migraciones solo se han ejecutado sobre la BBDD vacía de tests y nadie ha usado la app con esta rama.
    ```

### [ARTIST] Leer el catálogo del artista desde core

- tags: [backend, core, artist]
- priority: medium
- workload: Normal
    ```md
    La página de artista todavía pide a cada provider sus canciones y álbumes buscando por nombre (get_artist_catalog_async). Sustituirlo por una consulta sobre las tablas de enlace de core (song_artist, album_artist, video_artist), para que también refleje los artistas corregidos en core.
    ```

### [COLLECTION] Tomar el nombre del provider desde core en los resúmenes

- tags: [backend, core, collections]
- priority: low
- workload: Easy
    ```md
    Collection._summary busca el provider en el registro (providers.find_media_provider) solo para obtener su nombre. Core ya guarda el provider de cada media, así que puede leerse en la misma consulta.
    ```

### [BUG] YouTube guarda la duración en segundos en duration_ms

- tags: [backend, youtube, core, bug]
- priority: medium
- workload: Easy
    ```md
    YoutubeAccess convierte la duración ISO 8601 de la API a segundos (parse_duration_to_seconds) y la guarda en duration_ms, tanto en la tabla de YouTube como en core. Guardar milisegundos y corregir los vídeos existentes con una migración. Ya ocurría antes de la PR #268.
    ```

### [CORE] Llevar a core los colaboradores que YouTube Music añade a canciones existentes

- tags: [backend, youtubeMusic, core, metadata]
- priority: medium
- workload: Normal
    ```md
    Core solo toma los valores del provider al crear la canción. Si YouTube Music acredita después a un colaborador de una canción que ya existe, el crédito se guarda en las tablas de YouTube Music pero no llega a core. Decidir cómo añadir créditos nuevos sin pisar los artistas editados en core. Relacionado con [DOWNLOADS] Admitir colaboradores adicionales en el catálogo musical.
    ```

### [CLEANUP] Revisar funciones de providers y core que parecen sin uso

- tags: [backend, cleanup]
- priority: low
- workload: Easy
    ```md
    Un recuento de nombres encuentra unas 57 funciones cuyo nombre solo aparece en su definición, ya en develop (por ejemplo en downloadAccess, imageAccess y friendAccess). Hay falsos positivos, como handlers registrados por decorador o validadores de Pydantic: revisar una a una antes de borrar.
    ```

## In Progress

## Idle

## To Review

## Done

### [DESCARGAS] Exportar audio o ZIP y limpiar descargas atascadas

- tags: [web, mobile, downloads]
- priority: normal
- workload: Normal
    ```md
    Audio directo para un único archivo y ZIP para varios, con metadatos disponibles en MP3. Exportación de listas destacadas en móvil. Cancelación y borrado de entradas antiguas sin tocar la biblioteca. PR #234.
    ```

### [OFFLINE] Organizar la biblioteca descargada y corregir los menús de listas destacadas

- tags: [mobile, web, offline]
- priority: normal
- workload: Normal
    ```md
    Aplicar likes masivos y guardar listas de RockIt offline. Agrupar la biblioteca local y actualizarla al terminar las descargas. PRs #223 y #225.
    ```

### [LYRICS] Sugerir una fuente LRCLIB y usarla mientras se revisa

- tags: [web, mobile, lyrics]
- priority: normal
- workload: Normal
    ```md
    Vista centrada sin letras, propuesta por ID, disponibilidad inmediata para quien la envía y moderación. PRs #224 y #225.
    ```

### [LYRICS] Buscar letras y sincronizar edición y reproducción por palabra

- tags: [web, mobile, lyrics]
- priority: normal
- workload: Normal
    ```md
    Búsqueda por fragmentos, resultado destacado y letras word-sync. Edición y revisión con tiempos conservados, corrección al girar el móvil y relleno blanco continuo con pausa y fundido entre líneas. PRs #227, #230, #234 y #236.
    ```

### [PLAYER] Navegar por canciones con swipe y afinar el vinilo

- tags: [mobile, playback, ux]
- priority: normal
- workload: Normal
    ```md
    Desplazar portada y texto del minirreproductor. Cambiar solo al soltar y permitir invertir el gesto. Reducir el diámetro del punto negro del vinilo. PRs #234 y #236.
    ```

### [PLAYER] Corregir zoom del reproductor y mostrar el marcador activo

- tags: [web, playback, ux]
- priority: normal
- workload: Normal
    ```md
    Corregir zoom de pinza en listas y reproductor. Mostrar el marcador actual en las capas de portada y vídeo. PRs #226 y #233.
    ```

### [SHARING] Abrir enlaces públicos con reproducción web para invitados

- tags: [web, sharing]
- priority: normal
- workload: Normal
    ```md
    Compartir canciones, vídeos y colecciones públicas. Reproducción web sin cuenta para contenido público. PR #229.
    ```

### [STATS] Acelerar el ranking semanal de álbumes

- tags: [backend, stats]
- priority: normal
- workload: Normal
    ```md
    Corregir el plan de consulta de Stats V2 para el rango semanal. PR #231.
    ```

### [ADMIN] Completar revisión de solicitudes y ordenar estadísticas

- tags: [admin, backend, web]
- priority: normal
- workload: Normal
    ```md
    Notificar solicitudes nuevas, aplicar metadatos revisados y ordenar tablas por columnas. Añadir un acceso gris en Ajustes móvil que solo se muestra a administradores. PRs #234 y #236.
    ```

### [ANDROID] Publicar APK desde main y comprobar actualizaciones

- tags: [android, admin, settings]
- priority: normal
- workload: Normal
    ```md
    Historial de builds con descarga y enlace para compartir. Última APK de main en Ajustes y comprobación de actualizaciones en Android. PR #234.
    ```

### [VOCABULARY] Revisar traducciones y añadir el vocabulario de la versión

- tags: [i18n, web, mobile]
- priority: normal
- workload: Normal
    ```md
    Validar inglés, español y francés en el Excel y conservar «logs» en su contexto técnico. El PR #234 añade 48 claves. Algunos errores web aún muestran el mensaje del servidor directamente.
    ```

### [EMBLEMS] Prism: medallas con relieve e inspección 3D

- tags: [mobile, web, friends, emblems, ux]
- priority: normal
- workload: Normal
    ```md
    Conservar las seis siluetas y tonos; contener los motivos sin solapar logo/rango. Inspector Three.js bajo demanda en web/PWA, giro/zoom y reverso con logo, nombre visible y fecha persistida. Liberar GPU al cerrar y mantener vista estática si WebGL falla; APK con adaptación estática. Pruebas y límites en docs/frontend/prism-medals.md; aceptación física de iPhone pendiente.
    ```

### [RECAP] Historias del año compartidas entre web y móvil

- tags: [mobile, web, stats, recap, ux]
- priority: normal
- workload: Normal
    ```md
    Animar la aparición de textos y rankings. El resumen final es estático. PR #234.

    Recap del usuario desde su perfil: minutos, actividad, canciones, cuenta atrás de artistas y frases con reglas verificables. Año natural, preview del año actual y acceso al anterior. Componente compartido, pausa/mantener pulsado/segundo plano y movimiento reducido; formato vertical centrado en web. Reutilizar Stats V2, sin APIs externas ni algoritmos de percentiles con muestras pequeñas. Investigación y reglas en docs/frontend/annual-recap.md.
    ```

### [EMBLEMS] Ampliar la colección con 500 objetivos y seis ligas

- tags: [backend, mobile, web, friends, emblems]
- priority: normal
- workload: Normal
    ```md
    Catálogo de 615 emblemas, conservando los 115 identificadores anteriores. Dieciséis familias, objetivos cortos/medios/largos, aniversarios hasta veinte años y 25 secretos. Bronce/plata/oro/platino/diamante/leyenda con siluetas y motivos distintos. Concesión batched, ranking sin objetivos bloqueados y catálogos paginados con filtros de familia/liga. Traducciones en Excel y documentación de límites UTC.
    ```

### [FRIENDS] Perfiles musicales y vitrina de emblemas en web y móvil

- tags: [mobile, web, friends, emblems, ux]
- priority: normal
- workload: Normal
    ```md
    Reorganización de Friends en PC y acceso al perfil desde los avatares del círculo. PR #234.

    Acceso al perfil desde el círculo, directorio y ranking web; perfil propio desde el avatar central. Horas, nivel/XP, racha y escuchas reales. Emblemas originales compartidos, detalle de desbloqueo y catálogo paginado. API existente con permiso de amistad, lecturas bajo demanda y aislamiento de cuenta. Verificado en navegador y contratos nativos; aceptación física iOS/APK pendiente.
    ```

### [FRIENDS] Círculo musical interactivo compartido entre web y móvil

- tags: [mobile, web, friends, ui, ux]
- priority: normal
- workload: Normal
    ```md
    Avatares alrededor del usuario, selección para previsualizar presencia/canción e invitación explícita para escuchar juntos. Componente compartido, sin polling ni animaciones continuas; conservar directorio y acciones existentes. Estados vacío/offline, teclado y tamaños móvil/tablet/escritorio comprobados con fixtures; aceptación física iOS/APK pendiente.
    ```

### [SEARCH] Descartar búsquedas móviles obsoletas y verificar escritorio

- tags: [mobile, web, search]
- priority: high
- workload: Normal
    ```md
    Solo el último término puede publicar resultados, errores o loading. Invalidar al borrar y desmontar, mantener debounce. Verificación con respuestas fuera de orden y las regresiones existentes de escritorio.
    ```

### [FEATURED] Restaurar iconos sobre las portadas de las listas RockIt!

- tags: [mobile, featured, artwork]
- priority: normal
- workload: Easy
    ```md
    Reutilizar FeaturedArtwork en los headers, con corazón, disco e historial sobre la portada oficial.
    ```

### [EXPLICIT] Distintivo relleno con E negra en web y móvil

- tags: [mobile, web, design]
- priority: normal
- workload: Easy
    ```md
    Fondo gris claro y letra E oscura, sin iconos de Lucide. Colores semánticos compartidos y etiqueta accesible existente.
    ```

### [QUEUE] Restaurar arrastre táctil para reordenar la cola móvil

- tags: [mobile, queue, ux]
- priority: high
- workload: Normal
    ```md
    Activar tiradores accesibles, autoscroll y reordenado por ID de ocurrencia. Conservar reproducción, paginación y gesto de borrado.
    ```

### [PLAYER] Mostrar inmediatamente la selección en el footer móvil

- tags: [mobile, playback, performance]
- priority: high
- workload: Normal
    ```md
    Mostrar metadatos y carga antes de esperar a la creación de cola. Limpiar selecciones fallidas, antiguas o canceladas sin publicar un falso estado de reproducción.
    ```

### [LYRICS] Centrar la línea activa en el player móvil

- tags: [mobile, lyrics, layout]
- priority: high
- workload: Normal
    ```md
    Medir líneas y viewport reales; centrar también al abrir el panel, cambiar canción o ajustar el tamaño de texto. No asumir alturas fijas.
    ```

### [PLAYER] Ampliar y separar Cola, Letras y Related

- tags: [mobile, player, ux]
- priority: normal
- workload: Easy
    ```md
    Texto aproximadamente 1,5 veces mayor, targets accesibles y más espacio sobre los accesos. Mantener los colores actuales.
    ```

### [PLAYER] Mantener el logo de RockIt! por encima del reproductor

- tags: [mobile, player, branding]
- priority: normal
- workload: Normal
    ```md
    Mostrar el header compartido también en el player, reservando su espacio sin solapar contenido ni duplicar safe areas.
    ```

### [LIBRARY] Mezclar los tipos de elementos en una lista móvil

- tags: [mobile, library, ux]
- priority: normal
- workload: Normal
    ```md
    Eliminar secciones por tipo, aplicar un orden global y conservar filtros, grid/lista y selección múltiple.
    ```

### [HEADER] Mover usuarios conectados a la izquierda del logo

- tags: [mobile, friends, presence]
- priority: normal
- workload: Easy
    ```md
    Contador global con icono de persona de Lucide y color online del tema; notificaciones a la derecha. Quitar el contador duplicado de Friends.
    ```

### [PLAYER] Evitar canciones simultáneas al recuperar la PWA iOS

- tags: [mobile, ios, playback, bug]
- priority: high
- workload: Normal
    ```md
    Se detienen inicios tardíos de precargas y audios retirados; las transiciones caducadas se limpian al recuperar foreground sin desactivar las válidas. 54 regresiones de reproducción aprobadas. Pendiente validación física al bloquear/desbloquear iPhone.
    ```

### [STATS] Contener gráficos de barras en pantallas móviles

- tags: [mobile, stats, layout]
- priority: high
- workload: Normal
    ```md
    Medir el contenedor y limitar etiquetas y barras al ancho disponible.
    ```

### [QUEUE] Aclarar el destino al reordenar canciones en web

- tags: [web, queue, ux]
- priority: high
- workload: Normal
    ```md
    Mostrar una posición de inserción precisa durante el arrastre, también en colas paginadas.
    ```

### [PLAYER] Corregir relleno azul de iconos en iOS

- tags: [mobile, icons, bug]
- priority: high
- workload: Normal
    ```md
    Usar colores explícitos del tema en SVG nativo/web; evitar currentColor heredado del navegador.
    ```

### [COLLECTION] Quitar botón Play gigante de álbumes y playlists móviles

- tags: [mobile, collection, ux]
- priority: high
- workload: Normal
    ```md
    Integrar reproducción en una barra compacta de acciones sin un botón aislado gigante.
    ```

### [LIBRARY] Unificar anclados y destacadas en una misma fila móvil

- tags: [mobile, library, ux]
- priority: high
- workload: Normal
    ```md
    Un carrusel horizontal, destacadas primero y anclados personales después sin duplicados.
    ```

### [SAFE AREA] Revisar insets y espacios de la navegación móvil

- tags: [mobile, safe-area, bug]
- priority: high
- workload: Normal
    ```md
    PWA con negro del header arriba y gris del footer abajo. Validado en navegador móvil. Pendiente de comprobar la barra de estado en iPhone físico. PR #236.

    Evitar padding duplicado; barra y mini player respetan insets superiores e inferiores.
    ```

### [HOME] Quitar destacadas de Home móvil

- tags: [mobile, home, ux]
- priority: high
- workload: Normal
    ```md
    Las colecciones de RockIt permanecen en Library.
    ```

### [PROFILE] Mostrar foto real del usuario en Home móvil y web

- tags: [mobile, web, profile]
- priority: high
- workload: Normal
    ```md
    Usar la sesión actual y fallback de inicial si no hay imagen o falla.
    ```

### [RADIO] Respetar proporciones naturales del mapa

- tags: [mobile, radio, layout]
- priority: high
- workload: Normal
    ```md
    Mantener relación del SVG sin compresión ni estiramiento.
    ```

### [MEDIA SESSION] Corregir ±10 segundos persistentes en PWA iOS

- tags: [mobile, ios, playback, bug]
- priority: high
- workload: Normal
    ```md
    Reanunciar next/previous al iniciar el audio real y el keepalive, sin cambiar reproducción ni transiciones. Pruebas de registro aprobadas; pendiente confirmar botones del sistema en un iPhone real.
    ```

### [LIBRARY] Selección múltiple y exportación ZIP en móvil

- tags: [frontend, mobile, library, zip]
- priority: high
- workload: Normal
    ```md
    Seleccionar desde el menú contextual; marcar varios elementos; descargar ZIP con autenticación, cancelación y adaptadores web/nativo. Respetar safe areas existentes.
    ```

### [MOBILE] Refinar accesos, mapas, portadas oficiales y contador online

- tags: [frontend, mobile, ux]
- priority: high
- workload: Normal
    ```md
    Portadas oficiales compartidas; Descargas junto al selector de vista; explorar radios al final de Buscar; mapa sin líneas por el antimeridiano; contador global online por WebSocket con verde compartido.
    ```


### [LIBRARY] Unificar scroll móvil y mostrar listas RockIt! con portadas

- tags: [frontend, mobile, ux]
- priority: high
- workload: Normal
    ```md
    Búsqueda y filtros arriba; featured antes de anclados; un único scroll vertical virtualizado.
    ```

### [SEARCH] Recuperar búsqueda móvil por carruseles

- tags: [frontend, mobile, ux]
- priority: high
- workload: Normal
    ```md
    Eliminar scrolls verticales anidados y mostrar canciones, álbumes, artistas y playlists en filas horizontales.
    ```

### [RADIO] Recuperar mapa explorable en móvil

- tags: [frontend, mobile, ux]
- priority: high
- workload: Normal
    ```md
    Mapa ligero con selección de país y emisoras, compartido entre Android y PWA.
    ```

### [PLAYER] Simplificar controles y pestañas móviles

- tags: [frontend, mobile, ux]
- priority: high
- workload: Normal
    ```md
    Iconos de transporte rellenos, botones de reproducción sin texto y pestañas discretas Queue/Lyrics/Related.
    ```

### [LIKE] Compartir animación RockIt! entre web y móvil

- tags: [frontend, mobile, ux]
- priority: high
- workload: Normal
    ```md
    Componente único para mano y llama; integrar estado y acciones existentes.
    ```

### [PROFILE] Subir avatar desde galería móvil

- tags: [frontend, mobile, ux]
- priority: high
- workload: Normal
    ```md
    Selector web/nativo, validación, subida y actualización de sesión; no confundir username con display name.
    ```

### [FRIENDS] Rediseñar recorridos sociales móviles

- tags: [frontend, mobile, ux]
- priority: high
- workload: Normal
    ```md
    Priorizar amigos, invitación a escuchar juntos, búsqueda y actividad; acciones secundarias en menú, sin parrilla de botones.
    ```


### [PIP] Agilizar el cambio de letras

- tags: [frontend, pip, lyrics]
- priority: medium
- workload: Easy
    ```md
    Ajuste solicitado tras la revisión de PR206: scroll del PiP con motion.normal (250 ms) y realce con motion.fast (150 ms), reutilizando tokens globales. El Player UI conserva sus tiempos. Se mantienen el reloj del documento PiP, la cancelación y el movimiento reducido.
    ```

### [MOBILE] Corregir el header blanco de la PWA iOS
- tags: [frontend, migration, bug]
- priority: high
- workload: Normal
    ```md
    Usar el fondo y la barra de estado del tema también en el área segura superior.
    Tema del documento, meta theme-color y viewport-fit=cover; fondo común del shell. Verificación de producción en Chromium; barra de estado física iOS pendiente.
    ```

### [MOBILE] Respetar el área segura inferior de navegación
- tags: [frontend, migration, bug]
- priority: high
- workload: Normal
    ```md
    Reservar espacio para la interfaz del sistema en iOS y Android sin tapar navegación ni contenido.
    Viewport edge-to-edge y safe area inferior compartida con minirreproductor y contenido. Sin desbordamiento en paisaje corto; validación de home indicator en iPhone pendiente.
    ```

### [MOBILE] Corregir la página de Radio
- tags: [frontend, migration, bug]
- priority: high
- workload: Normal
    ```md
    Revisar tema, búsqueda, estados vacíos y reproducción.
    Fondo explícito del tema en la lista virtualizada; búsqueda, estados y navegación preservados. Ruta compilada verificada con backend simulado.
    ```

### [MOBILE] Corregir la página de Friends
- tags: [frontend, migration, bug]
- priority: high
- workload: Normal
    ```md
    Revisar tema, pestañas, acciones y estados de carga/error.
    Fondo explícito del tema en la lista virtualizada; pestañas desplazables y acciones preservadas. Ruta y contenido verificados con backend simulado.
    ```

### [QUEUE] Restaurar drag and drop de la cola en escritorio
- tags: [frontend, migration, bug]
- priority: high
- workload: Normal
    ```md
    Verificar reordenación, identidad de elementos y conservación de la reproducción.
    Reordenación por identidad de ocurrencia, orden aleatorio correcto, imágenes sin drag nativo y carga de páginas pendientes al soltar. Regresiones para colas completas y paginadas; no reinicia la canción.
    ```

### [MOBILE] Mostrar playlists destacadas de RockIt!
- tags: [frontend, migration, bug]
- priority: high
- workload: Normal
    ```md
    Integrar listas propias en Home y Library con navegación y reproducción coherentes.
    Accesos a las cinco listas propias en Home y Library, con etiquetas de vocabulary y sin descargar sus canciones al mostrar accesos. Verificado en navegador. Revisión visual ampliada: corregida la compresión vertical que recortaba la fila de accesos en Library; la regresión comprueba que sus zonas superior, central e inferior reciben interacción.
    ```

### [MOBILE] Simplificar la navegación principal
- tags: [frontend, migration, bug]
- priority: high
- workload: Normal
    ```md
    Reducir destinos principales y mantener acceso claro a Downloads y Radio desde Library/Search.
    Cinco destinos principales; Downloads desde Library/Home y Radio desde Buscar. Destino principal seleccionado coherente y rutas profundas preservadas. Verificado en navegador.
    ```

### [PLAYER] Corregir transiciones de canciones en la PWA iOS
- tags: [frontend, migration, bug]
- priority: high
- workload: Normal
    ```md
    Investigar la pausa de unos siete segundos; preservar precarga, mezcla y reproducción en segundo plano.
    Recuperación de crossfade guardado si no hay preferencia local y promoción del elemento precargado en vez de descartar su buffer. Precarga también en segundo plano. Regresiones de transporte y concesión de reproducción correctas; latencia real y mezcla con iOS bloqueado pendientes de aceptación física.
    ```

### [PLAYER] Eliminar controles relativos de diez segundos en móvil
- tags: [frontend, migration, bug]
- priority: high
- workload: Normal
    ```md
    No registrar seekbackward/seekforward; conservar nexttrack/previoustrack y posición absoluta.
    Web mantiene seekbackward/seekforward a null; Android deja de anunciar comandos de salto relativo y opciones de diez segundos. Next/previous y seek absoluto conservados. MediaSession verificada con agentes iPhone, Mac y Linux; controles físicos pendientes.
    ```

### [MOBILE] Mantener navegación en Statistics
- tags: [frontend, migration, bug]
- priority: high
- workload: Normal
    ```md
    Integrar estadísticas en el shell móvil sin perder la navegación inferior.
    Ruta /stats integrada en el grupo autenticado del shell; conserva navegación, minirreproductor y sesión. Verificada en navegador.
    ```

### [MOBILE] Corregir tamaño del icono instalado en iOS
- tags: [frontend, migration, bug]
- priority: high
- workload: Normal
    ```md
    Revisar apple-touch-icon y proporciones del logo en la PWA.
    Apple touch icon utiliza el logo existente de 512 px, con menos margen interno, en lugar del icono de 1024 px excesivamente acolchado. Prueba del shell y manifest correcta; reinstalación en iOS pendiente.
    ```

### [OFFLINE] Mostrar portadas en medios sin conexión
- tags: [frontend, migration, bug]
- priority: high
- workload: Normal
    ```md
    Guardar y resolver carátulas con la caché offline por cuenta.
    Portadas persistidas resueltas en catálogo offline, filas y reproductores; respuestas antiguas de otra canción descartadas. Descarga y visualización sin red verificadas con backend simulado.
    ```

### [OFFLINE] Descargar álbumes y playlists desde el menú contextual
- tags: [frontend, migration, bug]
- priority: high
- workload: Normal
    ```md
    Añadir Download offline con estados, errores y descarga acotada de colecciones.
    Menú de álbumes/playlists con descarga secuencial, páginas de cien, deduplicación y protección frente a ciclos y cambios de sesión. Cuota/error detiene el proceso sin afirmar éxito completo. Flujo de álbum con audio y portada verificado en navegador.
    ```

### [MOBILE] Corregir la página de Artist
- tags: [frontend, migration, bug]
- priority: high
- workload: Normal
    ```md
    Revisar fondo, imagen, subtítulos, discografía y navegación a canciones/álbumes.
    Fondo coherente y créditos reales para álbumes sin canciones embebidas, eliminando Not supported subtitle. Ruta compilada y contenido verificados con backend simulado. Una imagen ausente en origen no se inventa.
    ```

### [MOBILE] Gestionar orientación vertical y modo apaisado
- tags: [frontend, migration, bug]
- priority: high
- workload: Normal
    ```md
    Verificar capacidades reales de bloqueo por plataforma; cuando no sea posible, adaptar vistas y controles al paisaje.
    Android configurado en vertical y manifiesto PWA con preferencia portrait; intento de lock solo si existe la capacidad. WebKit no ofrece bloqueo fiable en PWA iOS: reproductor usa dimensiones reactivas, arte acotado y contenido desplazable. Paisaje corto verificado en Chromium; dispositivo físico pendiente.
    ```

### [PIP] Eliminar la cabecera decorativa de escritorio
- tags: [frontend, migration, bug]
- priority: high
- workload: Normal
    ```md
    Retirar botón rojo, agarre y hueco de cabecera tanto del modo retro como de los modos normales; conservar los controles funcionales.
    PR206: Cabecera, botón rojo, agarre y padding reservados eliminados en todos los modos. Modo retro y retorno al normal accesibles desde Opciones; animación de vinilo y controles preservados. Pendiente de validación del usuario.
    ```


### [PIP] Actualizar carátula del vinilo con la ventana principal en segundo plano

- tags: [frontend, pip, vinyl, bug]
- priority: high
- workload: Normal
    ```md
    Al cambiar de álbum/artista, el vinilo del PiP conserva la portada anterior hasta enfocar la ventana principal. Colores, letras e información sí cambian. Corregido en PR192 sobre PR191: transición CSS del documento PiP, portada visible con carga inmediata y hasta dos discos durante 400 ms; se conserva la rotación y los controles. Reproducido antes/después en Chromium con el RAF de la ventana principal detenido. Tres regresiones rápidas para documento auxiliar, cambios rápidos y movimiento reducido. Pendiente de validación del usuario en Vivaldi minimizado.
    ```


### [METADATA] Detectar y guardar si una canción es explícita

- tags: [backend, metadata, explicit, downloads]
- priority: medium
- workload: Hard
- steps:
    - [x] Investigar cómo se identifica y marca una canción explícita y qué fuentes son fiables
    - [x] Diseñar un algoritmo fiable y evaluar su aplicación a las canciones ya descargadas de RockIt!
    - [x] Integrarlo en el downloader y persistir el resultado en BBDD para devolverlo con la información de la canción
    - [x] Permitir revisar y editar la marca en Edit Metadata
    ```md
    Mostrar el símbolo de contenido explícito usando el dato persistido, sin consultar APIs externas cada vez que se muestra una canción. Investigar límites y falsos positivos; distinguir un resultado desconocido de una canción confirmada como no explícita. Implementado en PR192 sobre PR191: tres estados persistidos con procedencia, lectura local, backfill acotado y revisión de metadatos. Backfill de producción pendiente de ejecución deliberada; validación del usuario pendiente. Ver docs/CONTENT_RATINGS.md.
    ```

### [BUG] Provider desactualizado y posible fallo al redescargar en listas o colas combinadas

- tags: [frontend, backend, downloads, playlists, queue, providers, bug]
- priority: high
- workload: Normal
    ```md
    Al redescargar una canción no se actualiza el provider mostrado. Posible crash cuando pertenece a una playlist o cola que combina providers; dentro de un álbum parece funcionar. Reproducir ambos escenarios y revisar la identidad/metadatos actualizados y su propagación a filas, cola y reproductor, sin perder el elemento seleccionado. Implementado en PR192 sobre PR191: refresco compartido con identidad y sesión protegidas, preservando ocurrencias y reproducción; respuesta NOT_FOUND ante listas vacías del provider. Regresiones con cola mixta y respuestas concurrentes. Pendiente de validación del usuario con su playlist; no se atribuyen todos los posibles crashes de producción a una única causa.
    ```



### [PIP] Modo retro RockIt! y eje de vinilo centrado

- tags: [frontend, pip, easter-egg, vinyl]
- priority: medium
- workload: Normal
    ```md
    Implementado en PR191: modo retro opcional en vertical, con rueda de controles reales, salida al modo normal, vocabulary en/es/fr y estilos semánticos. Eje del vinilo proporcional y centrado, incluido el vinilo horizontal mini. Ver docs/PLAYER_FOLLOWUPS.md para capturas y verificaciones dirigidas. Pendiente de revisión del usuario.
    ```

PR191 completa las cuatro tareas siguientes sobre la rama de PR189. Detalles y capturas: docs/PLAYER_FOLLOWUPS.md. Pendientes de validación del usuario.

### [PIP] Pulsar en la cover / vinilo se pausa con al misma animacion que en el playerui

- tags: [frontend, pip, vynil]
- priority: medium
- workload: Easy
- defaultExpanded: false

### [CONTEXT MENU] Añadir redownload para albumes completos en youtube music

- defaultExpanded: false
    ```md
    Actuyalmente solo se pueden redescvargar canciones individuales estaria genial porder redescarar albumer completos
    ```

### [PIP] Mejorar header de picture in pricture para ahcerlos como el de spotify

- priority: medium
- workload: Normal
- defaultExpanded: true
    ```md
    En el formato vertical es muy sencillo es un boton rojo y 6 ountos para el grab y el modo horizontal reducido esta a la izquierda con el circulo rojoa ala izquierda. Aprovechar y revisar esos modos ultrareducidos y pequeños apra que se vean bien, los tamaños normales se ven perfectos pero lso que son ultrafinos o ultraestrechoc on ñla otra dimenson alargada no estan bien en rockit (Copiar el de spotify a nuestro estilo):
    https://ca.v-cdn.net/6038735/uploads/images/170591iD8205BD23A7FD00F/Amayy_0-1710942636526.jpeg
    ```

### [DOWNLOADS] Admitir colaboradores adicionales en el catálogo musical

- tags: [backend, youtube, youtubeMusic, downloads, bug]
- priority: high
- workload: Easy
- defaultExpanded: false
    ```md
    Corregido el rechazo de grabaciones cuyo catálogo acredita colaboradores ausentes en los metadatos de origen. Todos los artistas conocidos deben seguir presentes; coincidencia parcial, artistas ajenos, videoclips y versiones incompatibles siguen rechazados. Extracción y persistencia conservan todos los créditos de artista; enlaces por lotes e idempotentes también al recibir metadatos de canciones existentes. Regresión con los metadatos del log de Fever (Dua Lipa / Angèle), sin descargas ni cambios de almacenamiento. Pendiente de revisión del usuario. Ver docs/SONG_RECORDING_SELECTION.md.

    PR191: las tarjetas móviles y filas de artistas muestran todos los créditos suministrados; el parser de álbumes/artistas admite listas de nombres y objetos. Las respuestas conservan los créditos persistidos. No se inventan créditos históricos ausentes. Ver docs/PLAYER_FOLLOWUPS.md.
    ```


### [MOBILE] Migrar a una aplicación móvil universal con núcleo compartido

- tags: [frontend, mobile, pwa, android, architecture]
- priority: high
- workload: Hard
    ```md
    Escritorio Next separado; Expo con React Native en Android y React Native Web para la PWA iOS. Núcleo en packages/shared, tokens/UI reutilizables y adaptadores para audio, sesión, offline y notificaciones. Implementación lista para revisión en PR189: entradas separadas Next/Expo, adaptadores web/nativos, UI y tokens compartidos, vocabulary desde Excel, búsqueda profunda, reproducción y caché por cuenta. Pruebas rápidas en segundos y siete flujos Chromium verificados; aceptación física iPhone/APK y activación del nuevo origen pendientes. Sin cambios de producción. Ver docs/FRONTEND_PLATFORM_ARCHITECTURE.md.
    ```

### [ARCHITECTURE] Diseñar separación de escritorio y móvil universal

- tags: [frontend, mobile, pwa, android, architecture, research]
- priority: high
- workload: Normal
    ```md
    Investigación documentada sobre el código real y fuentes de React Native Web, Expo, Capacitor, Next y MDN. Compara UI universal, DOM con plugins, componentes DOM de Expo y TWA; recomienda Expo/RNW para mantener Android nativo e iOS PWA. Define límites de carpetas, lógica/UI compartidas, capacidades por plataforma, almacenamiento, origen, migración incremental y aceptación física. Diseño pendiente de revisión; no se presenta como migración implementada. Ver docs/FRONTEND_PLATFORM_ARCHITECTURE.md. Sustituye la recomendación Android TWA del piloto PR188.
    ```

### [PLAYER] Estabilizar el scroll de recomendaciones bajo la cola

- tags: [frontend, queue, recommendations, scroll, bug]
- priority: high
- workload: Normal
    ```md
    El virtualizador limita los índices al tamaño real de la cola para que el espacio no crezca al bajar a las recomendaciones. Se conserva la altura natural de recomendaciones y se respeta el scroll manual con puntero/teclado. Comparación dirigida con componentes reales en Chromium: mismas 80 recomendaciones y altura estable, sin solicitudes adicionales; regresiones para CI, sin suites locales. Pendiente de revisión del usuario. Ver docs/PIP_RECOMMENDATION_SCROLL.md.
    ```

### [LIBRARY] Buscar y reproducir canciones dentro de álbumes y playlists

- tags: [frontend, backend, library, search, playback, performance]
- priority: medium
- workload: Normal
    ```md
    Implementado: búsqueda paginada de canciones sueltas y contenidas en álbumes/playlists, incluidas colecciones anidadas, con permisos y desactivaciones, deduplicación y Unicode/acentos. Resultados de canción con portada, artista y álbum; clic/teclado reproduce solo el tema. Debounce, páginas limitadas, respuestas obsoletas y errores/reintento controlados. Regresiones para CI y revisión dirigida en Chromium con HTTP simulado, sin suites locales. Ver docs/LIBRARY_SONG_SEARCH.md. Pendiente de revisión del usuario.

    La búsqueda dentro de Library debe encontrar también canciones contenidas en los álbumes de la biblioteca, aunque no estén añadidas como canciones sueltas. Mostrar resultados de canciones identificables por título, artista y álbum, y permitir reproducir solo la canción elegida sin iniciar el resto del álbum. Ejemplo: buscar The Contract y reproducirla directamente desde Breach de twenty one pilots.
    Resolverlo de forma ligera, evitando cargar todos los álbumes y sus pistas en el cliente o lanzar una petición por álbum en cada búsqueda. Conservar los resultados actuales de álbumes y listas y evitar duplicados de canciones.
    ```

### [NAVIGATION] Anclar álbumes, playlists y artistas

- tags: [frontend, backend, navigation, pins, ui]
- priority: medium
- workload: Normal
    ```md
    Implementado en feat/navigation-pins: persistencia personal e idempotente con tablas propias creadas por el arranque existente; permisos actuales, resúmenes e imágenes por lotes, sin expandir colecciones. Menús y barra lateral con estados vacíos, teclado, scroll y movimiento reducido. Contratos generados y traducciones en/es/fr en Vocabulary.xlsx. Revisión dirigida en Chromium con 11 comprobaciones y HTTP simulado; regresiones para CI, sin suites locales. Ver docs/NAVIGATION_PINS.md. Revisado según feedback: acciones solo en context menu, nombres Anclados/Anclar/Desanclar, cinco listas dinámicas de Rockit soportadas y tres iniciales solo para usuarios nuevos, sin reponer las que se quitan. Menús con clic derecho, pulsación larga y Mayús+F10; cierre de Chromium corregido. Pendiente de revisión del usuario.

    Anclados por usuario para álbumes, playlists y artistas; no canciones. Acción de anclar/desanclar en menú contextual. Navegación izquierda limpia cuando está vacía; si hay anclados, divisor horizontal recortado, icono Pin de Lucide y accesos con portadas cuadradas redondeadas o avatares circulares para artistas. Al pulsar se abre el elemento sin reproducirlo. Persistencia entre sesiones/dispositivos, permisos y carga ligera por lotes. Textos en Vocabulary.xlsx en todos los idiomas existentes.
    ```

### [LIBRARY] Investigar tiempo de carga

- tags: [frontend, library, performance, kb-07]
- priority: medium
- workload: Easy
- steps:
    - [x] Confirmar con Ignacio si la library tarda un segundo en cargar
    ```md
    Cerrada tras la confirmación de Ignacio: la Library carga correctamente. No se requiere investigar ni modificar; la demora observada pudo corresponder a la primera carga.
    ```

### [PIP] Mantener el giro del vinilo al minimizar el navegador

- tags: [frontend, pip, animation, bug]
- priority: medium
- workload: Easy
    ```md
    El vinilo usa el reloj de animación y la cancelación de la ventana que contiene el disco, incluida la ventana PiP, conservando aceleración y parada suave. Comparación dirigida en Chromium con el reloj principal suspendido; regresiones para CI. No cambia reproducción ni transiciones de audio. Pendiente de revisión en Vivaldi minimizado. Ver docs/PIP_RECOMMENDATION_SCROLL.md.
    ```

### [RECOMMENDATIONS] Portadas fiables y prioridad de recomendaciones externas

- tags: [frontend, backend, recommendations, artwork, bug]
- priority: high
- workload: Normal
    ```md
    Las recomendaciones conservan las portadas de canciones resueltas por lotes y las imágenes válidas que aporte el provider. Placeholder local para imágenes ausentes o rotas. Last.fm filtra sus placeholders dentro de su provider; core conserva metadatos genéricos sin imports concretos. Las recomendaciones externas sustituyen las locales cuando hay resultados; Rockit queda como respaldo ante ausencia o fallo. Las portadas ausentes se buscan con track.getInfo al entrar en pantalla, con caché por canción, peticiones compartidas y máximo dos consultas simultáneas. No bloquea las recomendaciones ni cambia almacenamiento. Revisión dirigida en Chromium con respuestas controladas y regresiones para CI. Pendiente de revisión del usuario. Ver docs/PIP_RECOMMENDATION_SCROLL.md.
    ```

### [LIBRARY] Centrar botón library y arreglar random

- tags: [frontend, library, queue, bug, ui, kb-06]
- priority: high
- workload: Normal
- defaultExpanded: false
- steps:
    - [x] Centrar verticalmente el botón de library
    - [x] Revisar el random de la library: solo coge canciones sueltas y las coloca en una posición random de la queue
    - [x] Random sigue siendo raro empeza muy abajo en la cola en vez de empezar en el principio, i que aparece ezclado pero random en la cola, deberis ser que la cola se ordene de una manera distinta cada vez que s ele de al play y empezar por la primera cancion
    ```md
    Revisión: Random resuelve toda la biblioteca, mezcla las pistas reproducibles y arranca en la primera posición visible de la cola; elimina la segunda selección aleatoria que saltaba a mitad de lista. Cada nueva reproducción reconstruye la mezcla. Reproducción ordenada progresiva conservada. Pendiente de revisión; sin tests locales.

    Centrado reforzado con grid y sin padding ni baseline de texto. Verificado en Chromium: iconos play y pause con desplazamiento vertical de 0 px dentro del círculo. Random implementado: se resuelven álbumes y playlists antes de seleccionar la primera canción aleatoria, para que no salga siempre del grupo de canciones sueltas. La reproducción ordenada conserva el arranque progresivo. Las acciones sobre otra cola cancelan la carga pendiente. Pendiente de revisión integrada; sin tests locales.

    Arreglar el botón de library centrándolo verticalmente y revisar el comportamiento del random de la library. Actualmente solo pilla canciones sueltas y las pone en una posición random de la queue.
    ```

### [UX] Guardar Volumen en BBDD

- tags: [frontend, ux, volume]
- priority: low
- workload: Normal
- defaultExpanded: false
    ```md
    Implementado: se reutiliza core.user.volume y se expone mediante sesión y ruta autenticada. Web restaura el volumen por usuario y guarda cambios con debounce y escrituras serializadas. iOS/iPadOS inicia al 100% y no guarda ni aplica el volumen de BBDD. Contratos y cliente HTTP regenerados. Sin cambios de almacenamiento. Pendiente de revisión y CI; sin suites locales.

    Para frontend web Guardar el volumen del usuario en nuestra base de datos por cada usuario. Cuando el usuario ajuste el volumen, se guardará en la base de datos. Y luego, cuando el usuario salga de la página y vuelva a entrar, se cargará desde la base de datos. Hay una excepción: cuando el usuario cargue la web del móvil, es decir, la PWA de iOS, el volumen siempre será el 100%. Da igual lo que haya en la base de datos; no se guardará ni se cargará de ahí. Solo con esa excepción.
    ```

### [LYRICS] Mejorar detección y asignación de lyrics

- tags: [frontend, backend, lyrics, matching]
- priority: high
- workload: Normal
    ```md
    Implementado: recuperación LRCLIB con fallback Unicode/acentos controlado, prioridad canónica y rechazo de ambigüedades, variantes de consulta y versiones en título/álbum, caché de texto plano ampliable a tiempos sin sobrescribir originales, LRC con offsets/tags repetidos y fallback visible a texto en todos los players. Propuestas de letra/offset con previsualización y revisión admin; overlays en solicitudes existentes, vinculados a revisiones de audio/letra y protegidos contra aprobaciones obsoletas. Reloj y seek compartidos en web, PiP y móvil. Sin migraciones, cambios de S3 ni reescalar tiempos. Ver docs/LYRICS_MATCHING.md. Sin suites locales; regresiones para CI. Pendiente de revisión funcional y medir contra la referencia aproximada del usuario (30% sincronizadas, 40% desincronizadas, 30% ausentes).

    Mejorar la detección o assignment de las lyrics a las canciones para que se detecte mejor la canción que se está reproduciendo.
    ```

### [LIBRARY] Drag & drop de canciones a listas

- tags: [frontend, library, playlists, drag-drop, ui]
- priority: medium
- workload: Normal
    ```md
    Implementado en la vista All: canciones y álbumes se arrastran a playlists propias en tarjetas y filas, con mano cerrada, portada flotante y círculo verde con + blanco sobre destinos válidos. Destino resaltado, autoscroll, cancelación y guardado con feedback. Propiedad revalidada al soltar; un álbum usa la operación existente de colección completa. Sin cambios de almacenamiento ni suites locales; revisión dirigida en Chromium con componentes reales y HTTP simulado. CI verde en PR158; pendiente de revisión del usuario.

    Al pinchar y arrastrar canciones en la library hacia las listas, mostrar un "+" y permitir añadirlas.
    ```

### [DOWNLOADS] Descargar solo música y no videoclips

- tags: [backend, downloads, spotdl, ytdlp]
- priority: high
- workload: Normal
- defaultExpanded: false
    ```md
    Implementado: se seleccionan grabaciones del catálogo de YouTube Music antes de descargar. Se rechazan videoclips OMV/UGC, versiones/artistas/duraciones incompatibles y fallbacks de vídeo. Las URLs guardadas se revalidan; YouTube Music también resuelve el ID principal. Búsqueda ISRC/metadatos acotada y con pacing existente. S3 y migración intactos; lógica en providers. Ver docs/SONG_RECORDING_SELECTION.md. Pendiente de revisión y CI; sin suites locales.

    Hacer que yt-dlp descargue solo música que no sean videoclips. Ajustar la búsqueda.
    ```

### [HEADER] Intensidad gradual de la llama de racha

- tags: [frontend, header, streak, ui]
- priority: low
- workload: Easy
    ```md
    Llama compartida con 15 etapas de dos días y contador naranja junto a la campana móvil. PRs #234 y #236.

    SVG de llama con gradiente continuo de amarillo tenue a naranja, centro más luminoso y halo creciente entre 1 y 30 días. A partir de 30 días se mantiene la intensidad máxima y el contador sigue mostrando los días reales. Tamaño fijo de 28 px, sin animaciones continuas y con alternativa para contraste alto/colores forzados. Vocabulary existente. Solo interfaz web; sin cambios de backend, almacenamiento ni S3.
    Capturas de revisión en escritorio y móvil con 1, 3, 7, 14, 21, 30 y 60 días. Sin suites locales. Pendiente de revisión del usuario.
    ```

### [HOME] Añadir context menu a las canciones del home

- tags: [frontend, home, songs, context-menu, ui, kb-20]
- priority: medium
- workload: Normal
- defaultExpanded: false
- steps:
    - [x] Flata las del carrousel y las de froyou player discover recently played hiddeg gems y asi solo estan las de quick selections hechas
    ```md
    Revisión: menú contextual añadido al carrusel y a todas las tarjetas Bento (Para ti, recientes, joyas ocultas y demás listas del Home). Descubrimientos mantienen acciones con URL resuelta y ofrecen búsqueda/descarga bajo demanda cuando todavía no hay URL. Clic derecho o pulsación larga; el carrusel pausa el avance automático mientras su menú está abierto y conserva la distribución móvil/desktop. Alt de portadas desde vocabulary. Pendiente de revisión visual; sin tests locales.

    Implementado en canciones recientes; las selecciones rápidas ya lo tenían. Pendiente de revisión visual en web/PWA.

    Añadir un context menu a las canciones del home.
    ```

### [PLAYER] Tiempos reales de la barra de reproducción

- tags: [frontend, player, playback, bug, kb-37]
- priority: high
- workload: Normal
    ```md
    KB-37: duración medida desde el recurso HTMLAudioElement/HTMLVideoElement activo, no desde el catálogo. Footer, mini player, PiP, player móvil web y marcadores usan la misma duración. El contador continúa más allá del metadato de catálogo; no se reescala ni desplaza el reloj de lyrics.
    Validación dirigida: archivo real de 30 s con catálogo de 10 s, seek al segundo 15 y contador avanzando. Sin suites locales. Pendiente de revisión del usuario y CI.
    ```

### [SEARCH] Reproducir canciones ya descargadas

- tags: [frontend, search, playback, ui, kb-25]
- priority: medium
- workload: Easy
- defaultExpanded: false
- steps:
    - [x] Se me abre el context menu para una cancion qe ya tengo descargada y en mi library
    ```md
    Ampliado KB-25: disponibilidad local independiente del provider de búsqueda. Un resultado de B puede reproducir el archivo de A aunque A esté caído o desactivado. Coincidencia única por título completo y artistas normalizados; se verifica existencia del archivo y se conservan los calificadores de versiones. Las capacidades locales sobreviven a la desactivación sin reactivar búsqueda/descargas remotas. El caché remoto no se muta y la disponibilidad se vuelve a comprobar.

    Corregida la causa en los providers: Search recibe publicId y disponibilidad reales de las canciones descargadas. SpotifyScrapper resuelve IDs exactos en una consulta por lote; YouTube Music y RockIt devuelven la identidad local. Sin coincidencias por título ni lógica específica en core.
    Clic izquierdo reproduce o pausa; clic derecho/pulsación larga mantienen el menú. Hover: carátula oscurecida con play blanco centrado que aparece con una escala breve. Foco de teclado visible, acción visible en táctil y movimiento reducido respetado. Vocabulary existente.
    Pendiente de revisión del usuario. Sin suites locales; comprobación visual en Chromium y regresión para CI.
    ```

### [TRANSITIONS] Quitar silencio inicial/final con transiciones activas

- tags: [frontend, transitions, player, audio, kb-13]
- priority: medium
- workload: Hard
    ```md
    KB-13 / PR144: análisis acotado y cacheado de silencios en los extremos, con margen para entradas suaves. Archivos y reloj de lyrics originales. Integrado con las transiciones web y resolución de archivos en cada provider.
    Evidencias y límites: docs/audio-silence-analysis.md. Revisar las grabaciones antes de mover a Done. Validación pendiente en iPhone/PWA real y carga de producción.
    ```

### [BUG] Botón play/pause incorrecto al cambiar de canción con transiciones en iOS

- tags: [frontend, player, ios, transitions, bug, kb-32]
- priority: high
- workload: Easy
    ```md
    Implementado: los eventos pause/playing se contrastan con el estado actual del elemento, para ignorar eventos retrasados durante el cambio de pistas. La resolución de play() reconcilia el icono solo para el elemento y playbackId activos, manteniendo las comprobaciones de propiedad de reproducción. Pendiente de validación en iPhone con transiciones; sin tests locales.

    Cuando las transiciones están activas en iOS y pasa a la siguiente canción, la canción suena pero el botón muestra play en vez de pause, como si tuviese que reproducirse pero ya está sonando. Cuidado con no romper lo que ya funciona.
    ```

### [SOCIAL] Emblemas Rockit y comparación entre amigos

- tags: [frontend, backend, friends, badges, kb-36]
- priority: medium
- workload: Normal
    ```md
    Completada por indicación de Ignacio tras la revisión de PR145 y PR146.

    Revisión con develop actualizado: vista inicial de tres familias de medallas y desglose de hitos plegable, conservando el catálogo completo de 115 y la comparación. Se mantiene el mismo reparto de columnas que Friends base para que el progreso personal no domine la página. Evidencia en docs/friends-integrated-review.md: nueve tamaños y 26 comprobaciones de interacción con datos de ejemplo; sin suites de tests locales.

    115 medallas con descripciones breves, sin etiquetas de dificultad, nueve familias (incluyen amigos, vídeos y descubrimiento + recomendaciones), filtros y búsqueda; diseños basados en el logo de Rockit, con condiciones de desbloqueo reales, colección personal y comparación de logros entre amigos. No poner comparación antes que la actividad social en móvil.
    ```

### [SOCIAL] XP por tiempo real de escucha y sesiones

- tags: [backend, friends, xp, kb-35]
- priority: medium
- workload: Hard
    ```md
    Completada por indicación de Ignacio tras la revisión de PR145 y PR146.

    Aprobado: hitos de sesión a 10, 20, 30 y 60 minutos de escucha real; excluir pausas, seeks y dispositivos duplicados. Conservar XP anterior, premios idempotentes y progreso persistente. Importes iniciales ajustables por política. PR separado del rediseño de Friends.
    ```

### [PWA] Mejorar UI de radios en PWA iOS

- tags: [frontend, pwa, ios, ui, kb-29]
- priority: medium
- workload: Normal
    ```md
    Implementado en el buscador de emisoras: texto de 16 px para evitar zoom de foco en iPhone, apariencia consistente, foco visible y botón de borrar propio sin duplicado nativo de Safari. Teclado de búsqueda sin autocorrección ni mayúsculas automáticas. Pendiente de revisión en PWA iPhone, sin tests locales.

    Mejorar el aspecto de los inputs radio en la PWA de iOS.
    ```

### [FRIENDS] Vocabulary desde el Excel

- tags: [frontend, i18n, vocabulary, kb-34]
- priority: medium
- workload: Easy
    ```md
    Completada por indicación de Ignacio tras la revisión de PR145 y PR146.

    Etiquetas de Friends y De/Para localizados en Vocabulary.xlsx (en/es/fr), tipos y fallback generados desde el Excel; generación sin escrituras de BD. Auditadas las referencias de vocabulario de Friends. Revisado y aprobado por Ignacio. Sin tests locales.
    ```

### [FRIENDS] Mejorar UI/UX de la página de friends

- tags: [frontend, friends, ui, ux, kb-33]
- priority: high
- workload: Normal
    ```md
    Completada por indicación de Ignacio tras la revisión de PR145 y PR146.

    Revisión tras integrar develop: columnas principales de igual anchura; compartidos muestra 3 filas y recientes 4, con expansión accesible. Se evita que la columna central y los listados completos dominen la página. Conjunto revisado con XP/medallas en nueve tamaños, con capturas y mediciones en docs/friends-integrated-review.md; sin suites de tests locales.

    Rama separada: feat/friends-listening-space. Propuesta con música y personas primero, actividad sin tarjetas repetidas, directorio con búsqueda e invitaciones, vistas de escucha conjunta/compartidos y rankings bajo demanda. Revisión de pantallas grandes: ancho disponible completo, actividad en paralelo y columna de sesiones/compartidos en ultrawide, mediante container queries. Diseño revisado y aprobado por Ignacio. Sin tests locales.

    Mejorar el diseño general de la página de friends y eliminar el aspecto "vibecodeado".
    ```

### [UI] Mejorar blur del header y hacerlo más curvo

- tags: [frontend, ui, header, blur, kb-28]
- priority: medium
- workload: Easy
    ```md
    Revisado y aprobado por el usuario: blur progresivo con tinte negro del 10 %. Tarea completada.

    Revisión de legibilidad y coste: tres franjas recortadas de blur progresivo (dos, limitadas a 4 px, desde 1920 px de viewport), tinte negro ligero del 10 % para conservar translucidez y geometría que sigue la altura real del header. Los ratios de 4,97:1 corresponden al tinte anterior del 72 %, no a esta variante translúcida; foco visible, targets de 44 px y estados aclarados. Corregido desbordamiento a 768 px; revisados 768/1024/1440/3440 px y texto al 200 % a 1440 px. Transparencia reducida y contraste aumentado usan fondo opaco sin filtros. Copy desde vocabulary, incluidas traducciones LOG_IN es/fr. Scroll ultrawide mediano: 88,5 ms antes frente a 20,9 ms con la variante adaptativa en Chromium sin GPU; no garantiza 60 fps en hardware real. Detalles en docs/header-blur-review.md. Safari sigue sin validación específica; revisión visual aprobada por el usuario, sin tests locales.

    Implementado: blur con máscara elíptica, caída prolongada, esquinas inferiores curvas y tinte suave. No intercepta los controles; incluye fallback opaco para transparencia reducida. Pendiente de revisión visual, sin ejecutar tests locales.

    Mejorar el blur del header haciéndolo más curvo y con mejor acabado.
    ```

### [SETTINGS] Subida de imagen de perfil y avatar por defecto

- tags: [frontend, settings, profile, bug, kb-01]
- priority: high
- workload: Normal
    ```md
    Implementado: selector accesible en móvil/teclado, subida autenticada de JPG/PNG/WebP de hasta 5 MB, validación del contenido y dimensiones en servidor, orientación EXIF y conversión a avatar WebP de 512×512 sin metadatos originales. Se guarda la imagen del usuario y se actualiza el avatar de sesión con feedback de guardado/error. Fallback local para imágenes fallidas. Pendiente de revisión integrada, sin tests locales.

    Hacer funcional la subida de imagen de perfil y corregir el avatar default, que ahora mismo no se ve bien en la página de settings (parece que apunta mal).
    ```

### [FEATURED] Mostrar artista en featured lists de álbumes

- tags: [frontend, featured, albums, ui, kb-31]
- priority: medium
- workload: Easy
    ```md
    Implementado: el subtítulo de álbumes destacados incluye los artistas del álbum en los cuatro proveedores, sin peticiones adicionales desde el frontend. Los álbumes homónimos de artistas diferentes no se agrupan juntos. También se corrige el enlace pista/álbum de Rockit en estadísticas. Pendiente de revisión integrada; sin tests locales.

    Fixear en las featured lists: en los álbumes, poner también el artista.
    ```

### [PIP] Distintos tamaños de picture-in-picture y modo vinilo

- tags: [frontend, pip, player, vinyl, ui, kb-24]
- priority: medium
- workload: Normal
    ```md
    Implementado: layouts adaptativos, textos largos truncados, controles y menú dentro del viewport, vídeo desde videoUrl y modo vinilo. Las bandas libres alrededor del contenido usan el fondo del PiP, sin recuadro negro. Verificados 118 casos únicos en 28 tamaños con componentes reales y estado de prueba (incluidos 11 minis altos/alargados), además de apertura/cierre de Document PiP real. Nueva revisión: barra horizontal en una fila, botón de letra visible, letra integrada sin tapar controles y línea actual en minis. Verificados 18 casos focalizados en seis tamaños con carátula y ambas orientaciones de vídeo. Último ajuste: carátulas y vídeos redondeados; fondo, letra activa, slider y estados de los controles derivados de dominantColor. Verificados 15 casos en cinco tamaños y seis estados de paleta. Pruebas repetibles: pnpm test:pip. Detalles y límites en docs/pip-responsive-review.md. Pendiente de revisión integrada.

    Mejorar el picture-in-picture para tener distintos tamaños como hace Spotify y añadir también el modo vinilo ahí.
    ```

### [FRIENDS] Arreglar contador de personas online

- tags: [frontend, friends, bug, kb-08]
- priority: medium
- workload: Easy
    ```md
    Alcance aclarado: el header muestra el total global de usuarios conectados; Friends muestra el estado online de los amigos en tiempo real (KB-30).

    Implementado: sustituido el 1263 fijo del header por el recuento de usuarios únicos recibido por WebSocket. Varias pestañas/dispositivos de la misma persona cuentan una vez; se descuenta al cerrar la última conexión. Al perder conexión, el header muestra un guion en vez de un número obsoleto. Los contadores de Friends siguen friendsAtom. Pendiente de revisión integrada, sin tests locales.
    ```

### [PLAYER] Añadir modo vinilo en web móvil

- tags: [frontend, player, mobile, ui, kb-14]
- priority: medium
- workload: Normal
    ```md
    Implementado: selector táctil carátula/vinilo para canciones, preferencia compartida con desktop y giro según reproducción. Respeta movimiento reducido. Cambio y retorno a carátula comprobados en Chromium a 390×844. Ajuste de revisión: el modo vinilo elimina el fondo y la sombra rectangular del contenedor móvil. Pendiente de validación en iPhone.

    Añadir el modo vinilo a la versión web móvil.
    ```

### [PWA] Masonry móvil desalineado en iOS

- tags: [frontend, pwa, ios, mobile, layout, bug, kb-19]
- priority: medium
- workload: Easy
    ```md
    Implementado: tarjetas inline-block de ancho completo, alineadas arriba y sin fragmentación entre columnas. Pendiente de validación en Safari/PWA iPhone.

    En el masonry móvil de dos columnas, la segunda columna empieza un poco desplazada hacia abajo y queda desalineada con la columna de la izquierda en la web móvil PWA de iOS.
    ```

### [LIBRARY] Fixear cover de la radio

- tags: [frontend, library, radio, bug, ui, kb-18]
- priority: medium
- workload: Easy
    ```md
    Implementado: la cover sigue los cambios de imagen y las radios usan su fallback local tanto en tarjetas como en filas. Los fallbacks de otras tarjetas respetan su tipo. Pendiente de revisión visual con radios reales.

    Fixear la cover de la radio en la library.
    ```

### [TRANSITIONS] Tiempo de transición personalizado

- tags: [frontend, transitions, settings, ui, kb-04]
- priority: medium
- workload: Normal
    ```md
    Implementado: campo numérico desde 0.1 s, sin el límite anterior de 3.5 s; admite, por ejemplo, 5 o 6 segundos. El motor respeta la duración configurada sin sustituirla por presets adaptativos. El cruce se limita a la mitad de cada pista y requiere audio precargado suficiente. Pendiente de revisión visual y de audio.

    Permitir configurar las transiciones con un tiempo custom en lugar de usar presets de una lista desplegable.
    ```

### [PLAYER] Pantalla vertical: dividir el PlayerUI por la mitad

- tags: [frontend, player, mobile, layout, kb-03]
- priority: medium
- workload: Normal
- steps:
    - [x] Validar la implementación actual con Ignacio
    - [x] Dividir el PlayerUI por la mitad en pantalla vertical
    ```md
    Validado: en pantalla vertical (p. ej. 1080×1920), dividir el área disponible en dos mitades iguales. Arriba, vídeo o carátula ajustados a la celda manteniendo su proporción; abajo, lyrics y queue.

    Implementado. Pendiente de revisión visual en pantalla vertical.
    ```

### [SETTINGS] Popup de confirmación al guardar ajustes

- tags: [frontend, settings, feedback, ui, kb-26]
- priority: medium
- workload: Easy
    ```md
    Implementado: confirmación de éxito con check en los ajustes de descargas y transiciones. El idioma conserva su aviso existente. Las transiciones solo confirman guardado si localStorage lo permite; si falla, se avisa de que el cambio solo se aplica a esta sesión. Sin avisos al montar ni con duración inválida o sin cambios. Los campos de perfil/contraseña sin persistencia siguen pendientes, sin confirmar guardados ficticios.

    Hacer un popup cada vez que se hayan guardado los settings, con un check, para dar feedback al usuario.
    ```

### [FRIENDS] Estado online de la gente en tiempo real por WebSocket

- tags: [frontend, backend, friends, websocket, realtime, kb-30]
- priority: high
- workload: Normal
    ```md
    Implementado: el servidor avisa por WebSocket a los amigos aceptados al conectar la primera sesión o desconectar la última. Friends refresca su lista ante el aviso y al reconectar; las respuestas obsoletas no reemplazan el estado actual. Sin polling periódico. Pendiente de validación integrada, sin tests locales por indicación del usuario.

    Actualizar el estado de friends, el contador de gente online y el estado de cada persona por WebSocket para que se actualice en tiempo real.
    ```

### [PLAYER] Animar el vinilo en la dirección de la cola

- tags: [frontend, player, vinyl, animation, kb-27]
- priority: medium
- workload: Normal
    ```md
    Implementado en PlayerUI, móvil y PiP: entrada/salida simultáneas según navegación. Los saltos directos usan posiciones visibles de la cola, con dirección explícita al avanzar/retroceder y al terminar la pista. Se eliminan las líneas decorativas durante el cambio. Verificados en Chromium ambos sentidos, conservación del disco, cambios rápidos y movimiento reducido al abrir. TypeScript web/shared, ESLint y comprobaciones focalizadas de cola, vinilo, transiciones e iOS correctos. Pendiente de revisión integrada.

    Al avanzar, el siguiente vinilo entra desde abajo y el anterior sale hacia arriba. Al retroceder, el anterior entra desde arriba y el actual sale hacia abajo. Aplicar en PlayerUI, móvil y PiP; contemplar saltos directos, cola aleatoria y vuelta al inicio/final. Respetar movimiento reducido y la conservación del disco para el mismo álbum/carátula.
    ```
