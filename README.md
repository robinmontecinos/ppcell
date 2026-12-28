# PPCell

Planificador comunitario de pokeparadas para Pokémon GO. Muestra las celdas S2 de nivel 14 (gimnasios) y 17 (pokeparadas) sobre un mapa satelital, con las pokeparadas, gimnasios y nodos energéticos que la comunidad importa desde el mapa oficial.

Foco inicial: Región de Los Ríos. Los datos no están limitados a una región.

## Partes

| Carpeta | Qué es |
|---|---|
| `web/` | La web pública (estática). Mapa MapLibre, caché local en IndexedDB y sincronización incremental con Supabase. |
| `extension/` | Extensión de Chrome que lee lo que el mapa oficial ya descarga y lo sube a Supabase. Solo la tienen quienes reciben una clave. |
| `supabase/` | Esquema de la base (proyecto Supabase "Pokecell"). |
| `tools/` | Scripts de desarrollo y administración. |

## Reglas que aplica la web

- Celda L17: una sola pokeparada o gimnasio. Un segundo POI en la misma celda sale como nodo energético.
- Celda L14: con 2, 6 y 20 pokeparadas + gimnasios aparecen el 1.º, 2.º y 3.er gimnasio. Los nodos no cuentan.
- Distancia mínima aproximada entre POIs: 20 m (capa "Radio de 20 m").

## Puntos nuevos y regla de medir

- La pestaña "Puntos nuevos" sirve para marcar gimnasios, pokeparadas y nodos propuestos. Cada persona fija la distancia mínima y, si quiere, un máximo de puntos. Los puntos se guardan solo en su navegador.
- Se descargan como CSV con un bloque por tipo, o como capas CSV para Google My Maps: una de puntos nuevos y otra de POIs existentes cercanos.
- El botón de regla del mapa mide distancias por tramos. Esc termina.

## Cómo importar datos (personas con la extensión)

1. Instala la extensión (ver abajo) y pega tu clave personal en su ventana.
2. Abre https://pokemongo.com/en/map e inicia sesión.
3. Acerca el zoom al máximo y luego aléjate **un paso**. Sin filtros, recorre la zona: a ese zoom el mapa entrega
   pokeparadas, gimnasios y nodos completos, y la extensión marca la zona como escaneada.
4. La extensión sube los datos cada 30 segundos. Su ventana avisa si el filtro está apagado o si el mapa solo está mostrando una muestra (falta zoom).

Detalles medidos del mapa oficial:
- Hace una consulta por tipo de POI y solo pide pokeparadas con el filtro "PokéStops".
- Con poco zoom consulta celdas grandes (nivel 13 o menos) y devuelve solo una muestra: en una prueba llegaron 40 de 141 pokeparadas.
- Un paso alejado del zoom máximo pide celdas de nivel 15 con todos los tipos y responde desglosado en nivel 16: completo. Eso, o el zoom máximo (nivel 16), marca la zona como escaneada.

## Instalar la extensión

1. Descomprime la carpeta `extension` en tu computador.
2. En Chrome abre `chrome://extensions` y activa "Modo de desarrollador".
3. Pulsa "Cargar descomprimida" y elige la carpeta.
4. Abre la extensión desde el ícono de piezas de Chrome, pega tu clave y pulsa "Verificar".

## Administración

Crear una clave para alguien:

```
node tools/nueva-clave.mjs "Nombre"
```

La clave queda en `.secretos/claves.txt` (no se sube a git) y se registra en Supabase solo como hash. Si el registro automático falla, el script imprime el SQL para pegarlo en el SQL Editor de Supabase.

Desactivar una clave (SQL Editor):

```sql
update public.claves_extension set activa = false where nombre = 'Nombre';
```

## Desarrollo local

```
node tools/servir.mjs          # web en http://127.0.0.1:5173/
node tools/probar-s2.mjs       # valida la geometría S2 contra ids reales del mapa oficial
node tools/chrome-dev.mjs      # Chrome de pruebas con la extensión cargada (recarga: GET http://127.0.0.1:9333/recargar)
node tools/barrer.mjs 13 15 800 600   # barre el mapa oficial en zigzag desde la vista actual (esquina noroeste)
node tools/barrer.mjs ir -4250 -4150  # solo desplaza la vista (px; negativo = oeste / norte)
```

## Publicación de la web

La web se publica en GitHub Pages: cada `git push` a `main` que toque `web/` ejecuta
`.github/workflows/pages.yml`, que sube esa carpeta tal cual (no hay paso de compilación).
En el repositorio, Settings → Pages → Source debe estar en **GitHub Actions**.

## Seguridad

- La web usa la clave pública (publishable) de Supabase: solo puede leer.
- Escribir solo es posible mediante la función `importar_pois`, que valida la clave personal contra su hash. Las tablas no aceptan escrituras directas. (La tabla `planificados` y la función `guardar_planificado` siguen en la base, pero la web ya no las usa.)
- Nunca pongas la clave `service_role` / secret en la web ni en la extensión.

## Créditos de mapas

Imágenes satelitales © Esri, Maxar, Earthstar Geographics. Calles © OpenStreetMap, © CARTO. Búsqueda: Nominatim (OpenStreetMap).
