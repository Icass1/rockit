# Library: añadir a playlists mediante arrastre

En All, una canción o un álbum se puede arrastrar sobre una playlist propia, tanto en tarjetas como en filas. La operación añade una referencia y conserva el origen en Library. Los álbumes usan la operación existente de colección completa, sin descargar archivos ni enviar una petición por canción.

El gesto se activa con ratón o trackpad después de recorrer ocho píxeles. Muestra mano cerrada, portada flotante y un círculo verde con un + blanco cuando el destino es válido. La playlist se resalta y, al soltar, la entrada aparece al instante y el destino confirma el éxito. Si el servidor rechaza el cambio, el motor de sincronización lo deshace y lo notifica.

Escape, pérdida de foco, cancelación del puntero y desmontaje cancelan el arrastre. Hay desplazamiento automático cerca de los bordes visibles. Un arrastre no dispara reproducción, navegación ni menú contextual al soltar. La selección múltiple para ZIP desactiva este gesto. En pantallas táctiles y para teclado se mantiene la acción existente del menú para añadir a una playlist; no se intercepta el desplazamiento táctil. Se respetan movimiento reducido y colores forzados, con anuncios accesibles del destino y guardado.

## Permisos y persistencia

Los destinos son las playlists de la Library que el usuario posee (propietario o rol de propietario), leídas de la copia sincronizada; no se compara el nombre visible del propietario. Al soltar se vuelve a comprobar la propiedad sobre esa copia, sin consultar la red, y la escritura es la mutación `playlist.addMedia` del motor de sincronización. El servidor vuelve a comprobar el permiso y aplica las mutaciones de cada conexión en orden. Las referencias de canciones descargadas en el almacenamiento offline se actualizan junto con la entrada.

## Validación

Revisión dirigida en Chromium con los componentes y el manager reales, portadas locales y respuestas HTTP simuladas: canción y álbum, tarjetas y filas, clic normal, destinos ajenos, propiedad retirada antes de soltar, fallo del servidor, Escape, selección ZIP, desplazamiento automático y limpieza al desmontar. Once comprobaciones aprobadas y ningún error de página. Esto comprueba la interacción y las llamadas realizadas; no demuestra persistencia contra una instalación real ni valida Safari o dispositivos táctiles físicos.

Las regresiones de CI ejercitan las utilidades y el manager reales con fixtures: umbral y desplazamiento, tipos permitidos, propiedad, operación única para álbumes, errores, referencias offline y bloqueo de duplicados. No se ejecutaron suites locales por preferencia del usuario.

Las nuevas cadenas se mantienen en Vocabulary.xlsx (en/es/fr) y se regeneran los tipos compartidos mediante el generador existente.
