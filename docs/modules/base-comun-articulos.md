# 📦 Base común de artículos

**Estado:** 🟢 Etapa 1 implementada (26/12/2026). Spec: [SPEC-ART-001](../../Specs/base-comun-articulos/spec.md).

Un comercio que carga un artículo nuevo lo busca en una base compartida y copia sus datos. La llenan los propios comercios al guardar sus artículos, y la revisa el superadmin.

## 1. Qué se comparte

- **Sí:** código de barras, descripción, marca, contenido, categoría, IVA, tipo de venta, unidad de medida y foto.
- **Nunca:** precio, costo, stock, proveedor, ubicación, código interno, detalle ni **qué comercio lo cargó** (eso lo ve solo el superadmin).

La lista está cerrada en dos lugares: `datosDelArticulo()` en `aporte.ts` (lo que entra) y `COLUMNAS` en `busqueda.ts` (lo que sale). Compartir un campo más es una decisión de Albano, no un cambio técnico.

## 2. Cómo se usa

**Productos › Nuevo Producto** (no aparece al editar, en combos ni al crear desde una recepción):

1. Buscar por nombre o marca, o escanear con la cámara o el lector en "Código de Barras".
2. Al elegir, se completa el formulario y el cursor va a Costo. Un aviso dice qué se completó y qué falta.
3. Poner costo, precio y stock, y guardar.

| Caso | Qué pasa |
|---|---|
| El artículo está "Sin revisar" | No deja guardar hasta confirmar el IVA o elegir otro |
| Ya había datos escritos | Pregunta antes de reemplazarlos |
| El comercio ya lo tiene | Ofrece abrirlo y no copia |
| La marca, el rubro o la unidad no existen | Se crean al guardar; cancelar no crea nada |
| Existen pero están desactivados | Avisa para reactivarlos o elegir otros |
| No está, o la búsqueda falla | Se carga a mano, como siempre |

Lo copiado es del comercio: si después cambia la base, su artículo no cambia.

## 3. Cómo se llena

- Al crear o editar un artículo con código de fábrica, sus datos se aportan **después** de responder: si el aporte falla, el artículo se guarda igual.
- El primero crea la entrada. Los siguientes solo completan lo que está vacío, mientras siga "Sin revisar".
- Quedan afuera los códigos generados por PuntoX, los de balanza y uso interno (20 a 29, 02, 04) y los que tienen mal el dígito verificador.
- El mismo código con 12, 13 o 14 dígitos es la misma entrada: se guarda con 13. Al escanear, el artículo conserva el código tal como se leyó, para que la caja lo encuentre.

## 4. Panel del superadmin

**Superadmin › Base de artículos** (`/admin/articulos-base`):

- Los contadores filtran: Con datos faltantes (sin descripción, marca, categoría, IVA o foto; no cuenta las ocultas), Sin revisar, Revisados, Ocultos y Código inválido (entradas viejas).
- **Aprobar** exige descripción, IVA, tipo de venta y un código válido. En grupo, aprueba las completas y dice qué le falta al resto.
- **Ocultar** la saca de las búsquedas e impide que el código vuelva a entrar. **Eliminar** la borra con su foto, pero el código puede volver a entrar.

## 5. Código

| Archivo | Qué hace |
|---|---|
| `src/lib/articulosBase/codigo.ts` | Qué códigos entran y su forma única |
| `src/lib/articulosBase/aporte.ts` | Aporte de los comercios |
| `src/lib/articulosBase/busqueda.ts` | Búsqueda para copiar |
| `src/lib/articulosBase/copia.ts` | Qué marca, rubro, unidad e IVA proponer |
| `src/lib/articulosBase/panel.ts`, `foto.ts` | Panel del superadmin y fotos |
| `src/hooks/useArticuloBase.ts`, `src/components/productos/BuscadorArticuloBase.tsx` | Buscador de Nuevo Producto |
| `src/components/admin/articulosBase/` | Pantalla del superadmin |

Modelo `ArticuloBase`, sobre la tabla `ImagenProductoCache`; fotos en el bucket `articulos-cache`. Rutas en [API.md](../API.md): `/api/articulos-base` y `/api/admin/articulos-base`.

**Tests:** `src/lib/articulosBase/*.test.ts`, los `route.test.ts` de las dos rutas, `ProductoForm.articuloBase.test.tsx`, `PanelArticulosBase.test.tsx` y E2E 4.14 y 4.15. La concurrencia en PostgreSQL (`aporte.concurrent.test.ts`) corre con `ARTICULOS_BASE_DB_TESTS=1`.
