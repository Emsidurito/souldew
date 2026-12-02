# Mod «Veros» en Negro 2 para souldew

Un mod pequeño de [souldew](https://github.com/souldewapp/souldew) que añade el **Shared World** («Veros»: tus
compañeros andando por tu mapa) a **Pokémon Negro 2**, igual que souldew ya lo hace en Gen 1–4.

Todo lo demás es souldew tal cual: cada versión del mod es **el instalador oficial de souldew** con unos pocos archivos
del mod encima. Cuando el autor de souldew incluya esto por su cuenta, el mod se retira solo y os devuelve a la app
oficial.

## Para jugar (amigos)

1. Descarga **[souldew-mod-setup.exe](https://github.com/Emsidurito/souldew/releases/latest/download/souldew-mod-setup.exe)** y ábrelo.
   - Windows avisará de que es una app desconocida (souldew tampoco está firmada): «Más información» → «Ejecutar de todas formas».
   - Se instala encima de souldew: tus runs, partidas guardadas y biblioteca siguen ahí.
2. Ya está. Las actualizaciones (las de souldew y las del mod) llegan solas dentro de la app, como siempre.

En partida, el interruptor para veros es el mismo que en los demás juegos («Show partners in my game», en el panel
de la derecha): se activa y desactiva por run, cuando quieras.

**Todos tenéis que usar el mod** para veros, y la **versión americana/europea en inglés de Pokémon Negro 2** (código
`IREO`). Las raids, los intercambios, los combates, el «Jugar juntos» y todo lo demás son los de souldew, igual que en
la app oficial.

Qué se ve: tus compañeros andando, corriendo, en bici o surfeando por tu mapa, con su propio personaje (Nate o Rosa),
su nombre encima, los emoticonos, el menú al acercarte y pulsar A, y piedra-papel-tijera. También con el menú X abierto; y
mientras uno mira la mochila (o el equipo…), los demás le siguen viendo quieto en su sitio. En las ventanitas de las
partidas de los demás también se ven los compañeros. Con «Audio en turbo: La música sigue», la música suena a su
velocidad normal al acelerar. En el exterior os veis aunque
estéis en zonas distintas (una ciudad y la ruta de al lado); en un edificio, solo dentro del mismo.

Límites de esta versión:
- Blanco 2 todavía no (nadie lo ha probado con el mod).
- No hay Pokémon siguiéndoos.
- En los puentes y caminos curvos de Negro 2 (donde el personaje no va por casillas), el compañero que esté ahí no se
  dibuja hasta que sale.
- Un compañero detrás de un edificio o un árbol se ve por encima en vez de quedar tapado: el emulador de DS que souldew
  trae para Windows no da la profundidad de la imagen (tampoco en Platino con la app oficial). Tu propio personaje sí lo
  tapa.
- Surfeando, el compañero se ve sin su Pokémon debajo (el juego lo dibuja aparte).

Comprobado en el juego: exteriores e interiores (la habitación del protagonista), escenas, menú X, guardar, velocidad
rápida; compañeros en bici y surfeando dibujados. Sin probar aún montando uno mismo en bici o surfeando (la historia de
Negro 2 no llega ahí al principio): el mod lo reconoce por los modelos del propio juego (232 bici, 233 surf).

**Volver a la app oficial:** instala souldew desde [su página](https://github.com/souldewapp/souldew/releases/latest).
Una versión oficial siempre se instala encima del mod sin perder nada.

## Qué toca y qué no

- Solo actúa en Negro 2. En cualquier otro juego, souldew funciona exactamente igual que el oficial.
- Solo **lee** la memoria del juego para saber dónde estáis; nunca escribe en el juego ni en las partidas guardadas.
- Si algo del mod falla, se apaga solo y el juego sigue como si no hubiera mod; a los pocos segundos vuelve a
  arrancar solo (3 veces por sesión como mucho: 3, 10 y 30 s después). Cada fallo queda apuntado en la app para
  arreglarlo (el almacenamiento local de souldew, clave `sl-mod-gen5-failures`).
- Quien juegue con la app oficial no se ve afectado: los mensajes del mod usan su propia «familia» de juego y la app
  oficial los ignora.
- Los ejecutables, los emuladores, Java y Electron del instalador son **los oficiales**, byte a byte: el mod no
  recompila nada de souldew.

## Cómo se publica una versión del mod

Lo hace solo `.github/workflows/mod-release.yml`, cada pocas horas y cuando sube `modVersion` en `mod/mod.json`:

1. Mira la última versión de souldew (`node mod/build.mjs plan`).
2. Descarga su instalador oficial y su `latest.json`, comprueba **la firma de souldew** y el hash del instalador, lo
   descomprime y comprueba que su código es, byte a byte, el de esa versión (`official`).
3. Pone los archivos del mod encima del código de souldew (`overlay`): los nuevos se añaden; los que el mod cambia se
   sustituyen si souldew no los tocó desde la base, o se fusionan si sí – y si la fusión choca, **no se publica nada**.
4. Pasa **el lint, las pruebas y la comprobación de traducciones de souldew** con el mod dentro.
5. Mete esos mismos archivos en la app oficial descomprimida, cambia la versión (`3.0.2-gen5.1`) y de dónde salen las
   actualizaciones (este repositorio, con la clave del mod) (`finish`), y la reempaqueta con la configuración de
   souldew (`electron-builder --prepackaged`).
6. Arranca la app (prueba de humo de souldew), firma `latest.json` con la clave del mod y publica la versión.

Si cualquier paso falla, no se publica nada y las apps se quedan con la última versión buena.

**Cuando souldew incluya Gen 5** (`addresses.json` con tabla `world` en un juego de Gen 5), se publica una última
versión «handoff»: souldew oficial con sus propias actualizaciones. Las apps la instalan y a la siguiente ya reciben las
del autor.

### Desarrollo

- La rama `mod` es souldew en `base` (`mod/mod.json`) más los commits del mod. Los archivos de la app que se añaden o
  cambian (bajo `electron/`, `server/`, `shared/`, `web/`) son el mod; sus pruebas van en `test/`.
- Al pasar a una versión nueva de souldew: fusionar su etiqueta en `mod` y actualizar `base`.
- Publicar un cambio del mod: subir `modVersion`. Probar el proceso sin que ninguna app lo vea: lanzar el workflow a
  mano con «prerelease» (etiqueta `…-try.N`).
- `release: false` en `mod/mod.json` impide cualquier publicación real (hasta que el mod funcione).
- La clave privada de las actualizaciones está en el secreto `MOD_RELEASE_KEY` y en una copia fuera del repositorio.
  Si se pierde, las apps con el mod ya no podrán actualizarse solas (habría que reinstalar a mano).
