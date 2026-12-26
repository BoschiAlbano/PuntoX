# Tareas — SPEC-ART-001: base común de artículos (etapa 1)

Spec: [spec.md](spec.md) v1.1.0 · Plan: [plan.md](plan.md)

**Estado:** ✅ Aprobadas por Albano el 26/12/2026. 🟢 Implementadas el 26/12/2026.
**Fases E2E afectadas:** 4 Productos (`03-productos.spec.ts`).
**Suite completa:** sí, al cierre.
**Migración:** una, `…_base_comun_articulos`, solo de agregado. Se aplica con autorización explícita.

## Reglas de ejecución

- Una tarea por vez, con sus tests, validada contra la spec antes de seguir.
- Los tests existentes de `/api/productos` y del formulario pasan sin cambiar lo que esperan. Si hiciera falta cambiarlos, se frena y se consulta. Única excepción: PD7.
- Supabase Storage, siempre simulado en los tests.
- La etapa 2 (carga masiva) queda afuera.
- Un solo commit al cerrar la spec, cuando Albano lo pida.

| ID | Tarea | Depende de | Estado |
|---|---|---|---|
| T1 | Spec al día y reglas puras | — | ✅ |
| T2 | Migración | Autorización | ✅ (26/12/2026, `20261226180000_base_comun_articulos`) |
| T3 | Aporte automático | T1, T2 | ✅ (concurrencia en PostgreSQL 3/3) |
| T4 | Búsqueda | T1, T2 | ✅ |
| T5 | Marca, rubro y unidad nuevos en el alta | T1 | ✅ |
| T6 | Buscador en Nuevo artículo | T4, T5 | ✅ |
| T7 | Panel del superadmin | T1, T2 | ✅ |
| T8 | E2E | T3 a T7 | ✅ (277 en verde, 1 salteado, 0 fallos) |
| T9 | Documentación y cierre | T8 | ✅ |

---

### T1 — Spec al día y reglas puras

- **Archivos:** `spec.md` (v1.1.0, con historial); `src/lib/articulosBase/codigo.ts` y `src/lib/articulosBase/copia.ts`, con sus tests (nuevos).
- **Qué:** pasar a la spec lo aprobado en PD2, PD3, PD7, PD8, PD9 y PD15. Validar el código, llevarlo a su forma única y listar sus variantes (PD1, PD2). Armar la propuesta de copia: marca, rubro, unidad e IVA (PD9, PD10).
- **Aceptación:**
  - 8, 12, 13 y 14 dígitos con verificador correcto entran; con verificador mal, otro largo o letras, no;
  - quedan afuera los generados, los de 20 a 29, 02 y 04, los de 8 que empiezan con 0 o 2 y los de 12 que empiezan con 100, también si se escriben con un 0 adelante;
  - 12 dígitos, el mismo con un 0 y el mismo con dos dan la misma forma única;
  - "  OREO " y "Oreó" encuentran la marca "Oreo"; si solo hay una desactivada, no se propone crearla y se avisa;
  - rubro: gana el único relacionado; con dos relacionados, el de igual nombre; si no hay, se ofrece crearlo;
  - IVA sin coincidencia única: no se sugiere.
- **Verificación:** `npx vitest run src/lib/articulosBase`

### T2 — Migración

- **Archivos:** `prisma/schema.prisma`, `prisma/migrations/…_base_comun_articulos/migration.sql`, `src/lib/services/imagenProductoCache.ts` y las rutas que lo usan (solo el nombre nuevo del modelo y la foto opcional).
- **Qué:** plan §5.
- **Aceptación:** el SQL no contiene `DROP TABLE`, `DROP COLUMN`, `UPDATE` ni `DELETE` sobre datos; la tabla conserva su nombre; las entradas existentes quedan `SIN_REVISAR`; los tests existentes pasan sin cambiar lo que esperan.
- **Verificación:** SQL revisado y aplicado con autorización; `npx prisma migrate status`, `npx tsc --noEmit`, `pnpm test`. Reiniciar `next dev` después.

### T3 — Aporte automático

- **Archivos:** `src/lib/articulosBase/aporte.ts` (nuevo, reemplaza a `guardarEnCacheSiCorresponde`), `src/app/api/productos/route.ts`, `src/lib/services/imagenProductoCache.ts`, tests y `src/lib/articulosBase/aporte.concurrent.test.ts`.
- **Qué:** PD4 a PD7, y la categoría según el rubro (D11).
- **Aceptación:**
  - un alta con código real crea la entrada "Sin revisar", con o sin foto;
  - el siguiente comercio completa solo lo vacío; no cambia la descripción, ni nada de una revisada u oculta;
  - precio, costo, stock, proveedor, ubicación, código interno y detalle no llegan a la base;
  - no aportan los combos, los códigos fuera de D7, un alta que falla, ni una edición que solo cambia precio, stock o estado;
  - la categoría sale del rubro relacionado o de igual nombre, solo si está habilitada;
  - si el aporte falla, el alta y la edición responden igual;
  - el superadmin, desde un comercio, no pisa;
  - **en PostgreSQL:** 10 altas a la vez del mismo código dejan una entrada y ninguna falla; ocultar mientras otro aporta no la modifica después.
- **Verificación:** `npx vitest run src/lib/articulosBase src/app/api/productos`; con autorización, `ARTICULOS_BASE_DB_TESTS=1 npx vitest run src/lib/articulosBase/aporte.concurrent.test.ts`

### T4 — Búsqueda

- **Archivos:** `src/app/api/articulos-base/route.ts`, `src/lib/articulosBase/busqueda.ts` (nuevos), `buscar-foto/route.ts`, `buscar-foto-texto/route.ts`, `src/lib/rateLimit.ts`, `src/app/api/permisos-rutas.test.ts` y tests.
- **Qué:** PD1, PD11, PD12 y PD14.
- **Aceptación:**
  - la respuesta tiene exactamente los campos permitidos: un test compara la lista completa de claves;
  - sin `productos:set` da 403; menos de 3 letras, 400; pasado el límite, 429;
  - las ocultas y las de código inválido no aparecen;
  - "cafe" encuentra "Café", y las palabras valen en cualquier orden; `%`, `_` y comillas se buscan como texto;
  - "ya lo tenés" mira solo los artículos activos del comercio de la sesión;
  - las dos rutas de fotos no devuelven ocultas ni sin foto, y siguen buscando en Open Food Facts como hoy.
- **Verificación:** `npx vitest run src/app/api/articulos-base src/app/api/productos src/lib/articulosBase src/app/api/permisos-rutas.test.ts`

### T5 — Marca, rubro y unidad nuevos en el alta

- **Archivos:** `src/lib/validations/producto.schema.ts`, `src/app/api/productos/route.ts` (POST), `src/lib/catalogos/descripcionRepetida.ts` y tests.
- **Qué:** PD8.
- **Aceptación:**
  - con `MarcaNueva`, la marca y el artículo se crean juntos en el comercio de la sesión;
  - si falla el artículo, no queda la marca;
  - si ya existe una activa con ese nombre, la usa; si está desactivada, 409 que sugiere reactivarla;
  - mandar `MarcaId` y `MarcaNueva` juntos, o ninguno, da 400; lo mismo con rubro y unidad;
  - un alta sin los campos nuevos funciona igual que hoy.
- **Verificación:** `npx vitest run src/app/api/productos src/lib/validations src/lib/catalogos`

### T6 — Buscador en Nuevo artículo

- **Archivos:** `src/components/productos/BuscadorArticuloBase.tsx`, `src/hooks/useArticuloBase.ts` (nuevos), `src/components/productos/ProductoForm.tsx` y tests.
- **Qué:** plan §7, PD10, PD13 y PD16.
- **Aceptación:**
  - elegir uno completa descripción, código, marca, rubro, unidad, tipo de venta, IVA y foto; costo, precio y stock quedan vacíos, y el foco va a Costo;
  - una "Sin revisar" no deja guardar hasta confirmar el IVA; una revisada, sí;
  - con datos escritos, pregunta antes de reemplazar, y cancelar no cambia nada;
  - si ya lo tiene, ofrece abrirlo y no lo copia;
  - cancelar no crea marcas, rubros ni unidades;
  - si la búsqueda falla o no hay resultados, se carga a mano como hoy;
  - si se eligió otra entrada mientras cargaba la foto, no queda la foto de la anterior;
  - al editar, no aparece.
- **Verificación:** `npx vitest run src/components/productos src/hooks` y revisión visual en computadora y celular.

### T7 — Panel del superadmin

- **Archivos:** `src/app/api/admin/articulos-base/route.ts`, `src/lib/validations/articuloBase.schema.ts`, `src/app/(superAdmin)/admin/articulos-base/page.tsx` y sus componentes (nuevos); `AdminSidebar.tsx`, `AdminHeader.tsx`; `/admin/imagenes-cache` pasa a redirigir y su API se elimina; tests.
- **Qué:** plan §6 y §7, PD15.
- **Aceptación:**
  - sin ser superadmin, todo da 403;
  - los contadores coinciden con los filtros, y "Código inválido" lista las entradas viejas que no cumplen D7;
  - aprobar sin descripción, IVA o tipo de venta se rechaza; en grupo, aprueba las completas e informa el resto;
  - aprobar guarda quién y cuándo; volver a "Sin revisar" lo limpia;
  - agregar un código repetido, en cualquiera de sus formas, da 409; uno inválido, 400;
  - una categoría deshabilitada no se puede asignar;
  - reemplazar o borrar una foto borra el archivo anterior;
  - editar una entrada no cambia ningún artículo de un comercio.
- **Verificación:** `npx vitest run src/app/api/admin "src/app/(superAdmin)" src/components/admin` y revisión visual.

### T8 — E2E

- **Archivos:** `e2e/journey/03-productos.spec.ts`, `e2e/fixtures/productos.ts` si hace falta, `e2e/journey/README-fase-04.md`.
- **Qué:** plan §8.
- **Aceptación:** copia un artículo desde la base, con confirmación del IVA; crea a mano uno que no está; las pruebas de la fase 4 siguen pasando. Se puede repetir aunque la entrada ya exista de una corrida anterior.
- **Verificación:** con autorización, fase 4 y después la suite completa.

### T9 — Documentación y cierre

- **Archivos:** `docs/API.md`, `docs/CHANGELOG.md`, `docs/ROADMAP.md`, `docs/ESTADO_ACTUAL.md`, `docs/modules/productos.md`, `docs/modules/productos-cache-imagenes.md`, `docs/modules/saas.md`, `docs/guias/imagenes.md`, `Specs/README.md`, `spec.md`, `plan.md` y este archivo.
- **Qué:** actualizar lo que cambió y dejar en el ROADMAP lo pendiente: términos de uso, licencia de Open Food Facts, limpiar las entradas de prueba antes de abrir a clientes, y decidir la etapa 2.
- **Aceptación:** cada criterio de la etapa 1 tiene su test; `pnpm test`, `npx tsc --noEmit` y `npx eslint src --quiet` sin errores.
- **Verificación:** las tres de arriba y la lectura final de la spec contra el código.
