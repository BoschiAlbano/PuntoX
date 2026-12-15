# Tareas — SPEC-PROV-004: publicaciones del proveedor y catálogo para sus clientes

Fase 3 SDD. Spec: [spec.md](spec.md) v1.2.2 · Plan técnico: [plan.md](plan.md), aprobado por Albano el 15/12/2026 (PD1 a PD10; PQ1 a PQ6 = D12 a D17 de la spec).

**Estado:** ✅ aprobadas por Albano el 15/12/2026. 🟢 Implementada y ✅ **cerrada el 15/12/2026** (T01–T10; ver la verificación final al pie).
**Base:** `master` en `3199719` (PROV-002, CTA-001 y PROV-003 integradas).
**Migración:** una (T01). Se aplica en la base de prueba sólo con autorización explícita de Albano en ese momento; después se reinicia `next dev`.

**Fases E2E afectadas:** la fase 14 (`13-portal-proveedores.spec.ts`) suma pasos (D16); la fase 10 (roles) puede necesitar el módulo nuevo en su lista de módulos del proveedor.
**Suite completa:** sí, al cierre (toca el schema y la tabla de Artículos).

## Reglas de ejecución

- Una tarea por Implementador (Sonnet), con sus tests; el Líder (Opus) valida contra la spec y corre `pnpm test`, `tsc` y ESLint entre tareas.
- Nunca dos agentes sobre el mismo archivo. `permissions.ts`, `Sidebar.tsx` y los tests de permisos y módulos los toca solo T02; `useMarketplace.ts` y `MisProveedores.tsx`, solo T08; `ProductoCRUD.tsx`, solo T07; `permisos-rutas.test.ts`, T04 y T06 en secciones distintas (si corren en paralelo, lo integra el Líder).
- **R1/D8:** ninguna ruta de `/api/marketplace` lee `Articulo`, `PrecioLista` ni `ArticuloStock` del proveedor fuera de `src/lib/marketplace/catalogo.ts`. Todo `select` explícito.
- **R7:** las rutas del proveedor filtran siempre por el tenant de la sesión; un id ajeno es "no existe".
- **R8:** publicar no modifica artículos, precios ni stock.
- Toda ruta nueva: `getAuthContext({ permission, tipoComercio })`, `handleError`, Zod en `publicacion.schema.ts`, caso en `permisos-rutas.test.ts` y línea en `docs/API.md` (T10).
- Un solo commit al cerrar la spec, cuando Albano lo pida.

## Tareas

| ID | Tarea | Depende de |
|---|---|---|
| PROV-004-T01 | Esquema y migración | — |
| PROV-004-T02 | Permisos, módulo y menú | — |
| PROV-004-T03 | Núcleo puro: publicación, stock y avisos; Zod | T01 |
| PROV-004-T04 | API del proveedor: publicaciones | T02, T03 |
| PROV-004-T05 | `catalogo.ts`: el lector único de la tienda | T01, T03 |
| PROV-004-T06 | API de la tienda: catálogo y página del proveedor | T02, T05 |
| PROV-004-T07 | Interfaz del proveedor y acción masiva en Artículos | T04 |
| PROV-004-T08 | Interfaz de la tienda | T06 |
| PROV-004-T09 | E2E: pasos de la fase 14 y suite completa | T07, T08 |
| PROV-004-T10 | Documentación y cierre | T09 |

Orden: (T01 ∥ T02) → T03 → (T04 ∥ T05) → T06 → (T07 ∥ T08) → T09 → T10.

### Tarea 1 — Esquema y migración

- **Archivos:** `prisma/schema.prisma`; `prisma/migrations/20261215140000_publicaciones/migration.sql` (nueva).
- **Criterios de aceptación:** §5.1 de la spec: enums `VisibilidadPublicacion { SOLO_CLIENTES PAUSADA }` y `MostrarStock { EXACTO RANGO }`; modelo `PublicacionArticulo` con sus campos y valores por defecto, `ArticuloId @unique`, relaciones a `Tenant` y `Articulo` (`RESTRICT`), `@@index([TenantId, Visibilidad, EstaEliminado])`. Aditiva, sin datos. `prisma validate`/`generate` sin errores; `migrate diff` vacío contra el schema.
- **Pruebas:** `npx prisma validate`; `npx tsc --noEmit`.
- ✅ **Escrita y aplicada 15/12/2026** (base Supabase de prueba, autorizada por Albano; `migrate deploy`; después: 0 publicaciones; `migrate diff` contra la base vacío). Migración `20261215140000_publicaciones` generada con `migrate diff` contra el schema de `3199719`: 2 enums, tabla `PublicacionArticulo`, único de `ArticuloId`, índice `[TenantId, Visibilidad, EstaEliminado]` y 2 FK `RESTRICT`. Relaciones inversas `Tenant.Publicaciones` y `Articulo.Publicacion`. `prisma validate` y `generate` limpios.

### Tarea 2 — Permisos, módulo y menú

- **Archivos:** `src/lib/constants/permissions.ts` (+ test), `src/lib/tenant/modulos.test.ts`, `src/components/dashboard/Sidebar.tsx` (+ test).
- **Criterios de aceptación:**
  - Módulo `publicaciones` (`publicaciones:page|get|set`, `tipos: ["PROVEEDOR"]`) en `GET_PERMISSIONS`/`SET_PERMISSIONS`; las claves del proveedor lo incluyen y las de la tienda no (D11). Los tests que usaban `publicaciones` como módulo ficticio pasan a usar otro nombre ficticio.
  - Menú Proveedor → **"Publicaciones"** (`/portal-proveedor/publicaciones`, `publicaciones:page`). Menú Compras → **"Marketplace"** (`/compras/marketplace`, `marketplace:page`) antes de "Mis proveedores". Una tienda no ve "Publicaciones" ni un proveedor "Marketplace".
- **Pruebas:** `permissions.test.ts`, `modulos.test.ts`, `Sidebar.test.tsx`.
- ✅ **Hecha 15/12/2026.**
  - **Módulo:** `PUBLICACIONES` (`tipos: ["PROVEEDOR"]`). El proveedor pasa a tener 18 módulos y 51 claves; la tienda sigue con 17 y 48.
  - **Tests:** el módulo ficticio de los tests pasó a llamarse `ficticio_proveedor`.
  - **Menú:**
    - "Publicaciones" va después de "Tiendas vinculadas".
    - "Marketplace" va antes de "Mis proveedores".
    - `routePermissions.ts` suma `/portal-proveedor/publicaciones`. `/compras/marketplace` ya estaba cubierto por prefijo.
  - **Verificación:** `RolForm.test.tsx` ajustado; suite unitaria completa en verde (6132 tests).

### Tarea 3 — Núcleo puro: publicación, stock y avisos; Zod

- **Archivos:** `src/lib/marketplace/publicacion.ts`, `src/lib/marketplace/stock.ts`, `src/lib/marketplace/importes.ts` (o dentro de `catalogo.ts` si queda chico), `src/lib/validations/publicacion.schema.ts` y sus tests (nuevos).
- **Criterios de aceptación:**
  - `motivoNoPublicable({ EstaEliminado, TipoVenta, EsCombo } | null)` → `null` o el texto de R4: "Por ahora solo se publican artículos por unidad" (peso o combo), "El artículo está dado de baja", "El artículo no existe" (null).
  - `validarCantidades({ cantidadMinima, multiploVenta })` → error con "La cantidad mínima tiene que ser múltiplo de N" (R5).
  - `avisosDePublicacion({ articulo, listasControladas, listasConPrecio, hayListas })` → lista de avisos `{ tipo: "SIN_PRECIO" | "DADO_DE_BAJA" | "NO_PUBLICABLE" | "SIN_LISTAS", texto }` ("Sin precio en la lista Mayorista", "Artículo dado de baja", "No tenés listas de precios") (D15, D12).
  - `listaParaCliente({ listaCliente, listas })` (D12): la del cliente si no está eliminada; si no, la `PorDefecto`; si no, la primera no eliminada por nombre; si no hay, `null`.
  - `disponibleEnDeposito(stockFila | null)` (0 sin fila) y `estadoStock({ descuentaStock, disponible, stockMinimo, mostrar })` → `{ tipo: "DISPONIBLE" | "POCAS" | "SIN_STOCK", cantidad? }` con D5 y D13 (`DescuentaStock = false` → `DISPONIBLE` sin cantidad; `EXACTO` → cantidad entera hacia abajo; sin stock gana; mínimo 0 nunca `POCAS`). `pluralUnidad("Caja") = "cajas"`, `pluralUnidad("Unidad") = "unidades"`.
  - Importes: `precioPorUnidad(precio, unidades)` y `precioSinIva(precio, porcentaje)` redondeados a 2 decimales (PD2); `esResponsableInscripto(descripcionCondicionIva)`.
  - Zod: alta `{ articuloIds: number[] (1..500), configuracion }`, edición `{ id, ... }`, masivo `{ ids (1..500), cambios }` con los cambios de PD6 (visibilidad, mínimo y múltiplo, unidad, quitar), R5 (1..100.000, nombre 1..30, `DescripcionLarga` ≤ 2000) y el refine del múltiplo; filtros del GET del proveedor (`q`, `visibilidad`, `aviso=con_avisos`) y del catálogo (`q`, `proveedorId`, `marcaId`, `rubroId`, `orden = az | nuevos`).
- **Pruebas:** unitarias de cada función y de los schemas (bordes de R5, mínimo 3 múltiplo 2, rangos de stock, plural, redondeos).
- ✅ **Hecha 15/12/2026.** `src/lib/marketplace/{publicacion,stock,importes,index}.ts` y `src/lib/validations/publicacion.schema.ts`, con 135 tests. Decisiones:
  - Con `EXACTO` y menos de una unidad entera, el stock es "Sin stock".
  - "Dado de baja" gana sobre "por peso o combo".
  - El plural sigue las reglas del castellano: vocal o `y` suma "s"; `ón` pasa a "ones"; `z` pasa a "ces"; d, l, n, r o j suman "es"; las demás consonantes suman "s".
  - El cambio masivo lleva exactamente un grupo (visibilidad, cantidades, unidad o quitar).
  - En la edición de una sola publicación, la ruta combina el mínimo o el múltiplo con el valor guardado y valida R5.
  - Los cuerpos son `.strict()`, y el catálogo pagina de a 12, con un máximo de 48.

### Tarea 4 — API del proveedor: publicaciones

- **Archivos:** `src/app/api/portal-proveedor/publicaciones/route.ts` (+ test); `src/app/api/permisos-rutas.test.ts` (casos nuevos).
- **Criterios de aceptación:**
  - **GET** (`publicaciones:get`): paginado `?q=&visibilidad=&aviso=&page=&limit=` (formato estándar); `?Id=` una publicación. Cada fila: id, artículo (id, código, descripción, foto, marca, rubro, `DescuentaStock`, si está dado de baja), configuración, disponible en el depósito (`DepositoPedidosId`), precio de la lista que usaría una tienda sin lista (D12) y avisos (D15). `aviso=con_avisos` filtra en la consulta (PD7). Por defecto excluye las quitadas; `?incluirQuitadas=true` las muestra.
  - **POST** (`publicaciones:set`): PD5, en transacción; responde `{ publicadas, yaPublicadas, rechazadas[] }`. Un artículo de otro comercio cae en rechazadas como "El artículo no existe".
  - **PATCH**: edición `{ id }` y masivo `{ ids, cambios }` con `updateMany` filtrado por tenant (PD6); 404 si la publicación no es del comercio.
  - **DELETE** `?Id=`: alterna `EstaEliminado` ("Quitar" / "Volver a publicar"); volver a publicar un artículo que ya no es publicable responde 400 con el motivo.
  - R8: ningún `update` sobre `Articulo`, `PrecioLista` ni `ArticuloStock`.
- **Pruebas:** con Prisma y `getAuthContext` mockeados (referencia `marcas/route.test.ts`): alta múltiple con rechazados y republicación de quitadas, masivo, baja lógica, filtro con avisos, multi-tenant (id ajeno), 403 para tienda (`tipoComercio`), permisos.
- ✅ **Hecha 15/12/2026.** `src/app/api/portal-proveedor/publicaciones/route.ts`, con 75 tests y 4 casos en `permisos-rutas.test.ts`.
  - **POST:**
    - Responde `{ publicadas, republicadas, yaPublicadas, rechazadas[] }`, con código 201 aunque se rechacen todos.
    - Los artículos nuevos se crean con `createMany` + `skipDuplicates`.
  - **Republicar** (con POST o DELETE) renueva `FechaPublicacion`, así la publicación sube en "Más nuevos". Lo aceptó el Líder.
  - **PATCH masivo:** se aplica solo a las publicaciones activas del comercio.
  - **DELETE:** es condicional por estado; si alguien lo cambió en el medio, responde 409.
  - El Líder sumó a `permisos-rutas.test.ts` los casos de T06 (`catalogo` y `proveedores/[id]`, con el helper `conId`).

### Tarea 5 — `catalogo.ts`: el lector único de la tienda

- **Archivos:** `src/lib/marketplace/catalogo.ts` (+ test, nuevos).
- **Criterios de aceptación:** PD1 a PD3.
  - `proveedoresVisibles(db, tiendaTenantId)`: vínculos `APROBADO`/`SUSPENDIDO` (D7) con perfil (`perfilPublicoProveedor` o nombre), estado y motivo, `disponible` (suscripción con `estadoSuscripcion`/`suscripcionBloqueada` y comercio activo, D17), depósito y lista resuelta (D12).
  - `armarCatalogo(db, { tiendaTenantId, filtros, page, limit })` → `{ data, pagination, filtros: { proveedores[{ id, nombre, disponible }], marcas[], rubros[] }, sinProveedores: boolean }`. Solo proveedores disponibles con lista; publicaciones `SOLO_CLIENTES` no quitadas, artículo activo, por unidad, no combo y con precio en la lista de ese proveedor (R2, R3, R4). Buscador por descripción, marca o código de barras; filtros; orden `az`/`nuevos` (D14); paginado en la base.
  - Item de salida (lista cerrada, R1): `{ publicacionId, proveedor: { id, nombre }, descripcion, descripcionLarga, foto, codigoBarra, marca, rubro, alicuotaIva, unidadVenta: { nombre, unidades }, cantidadMinima, multiploVenta, precio, precioPorUnidad, precioSinIva | null, stock: { tipo, cantidad?, texto } }`. Nunca `PrecioCosto`, `Ubicacion`, otras listas ni stock de otras sucursales.
  - `precioSinIva` solo si la tienda es RI (su `Configuracion.CondicionIva`).
- **Pruebas:** con Prisma mockeado o con fakes: claves exactas del item (R1); dos proveedores y dos tiendas (cada tienda ve solo a los suyos, cada una con su lista); cliente sin lista → por defecto; lista del cliente eliminada; sin precio no aparece; vínculo `PENDIENTE`/`RECHAZADO`/`BLOQUEADO`/`CANCELADO` → nada; `SUSPENDIDO` → sí; suscripción bloqueada → fuera y deshabilitado en filtros; pausada, quitada, dado de baja, peso y combo → fuera; stock del depósito y no de otra sucursal; RI con y sin IVA.
- ✅ **Hecha 15/12/2026.** `src/lib/marketplace/catalogo.ts` (`proveedoresVisibles`, `armarCatalogo`) con 50 tests. No se re-exporta desde `index.ts`, para que la UI no arrastre Prisma: las rutas lo importan directo.
  - **Proveedor no disponible:** `disponible` también es falso si el proveedor no tiene depósito de pedidos.
  - **Facetas:** las marcas y rubros del filtro respetan el proveedor, pero no `q`, la marca ni el rubro elegidos.
  - **Defensa extra del Líder (R2):** el OR por proveedor también exige que `Articulo.TenantId` sea el del proveedor.
  - **Valores de salida:** `marca` y `rubro` salen como nombre y `stock.tipo` en mayúsculas.
  - **`stock.cantidad`:** solo aparece con `EXACTO`.

### Tarea 6 — API de la tienda: catálogo y página del proveedor

- **Archivos:** `src/app/api/marketplace/catalogo/route.ts`, `src/app/api/marketplace/proveedores/[id]/route.ts` (+ tests); `permisos-rutas.test.ts`.
- **Criterios de aceptación:**
  - `GET /api/marketplace/catalogo` (`marketplace:get`, `TIENDA`): valida los filtros con Zod y devuelve `armarCatalogo`. Un `proveedorId` sin vínculo visible devuelve vacío (no 403 ni datos).
  - `GET /api/marketplace/proveedores/[id]` (`marketplace:get`, `TIENDA`): 404 sin vínculo `APROBADO`/`SUSPENDIDO` (D7); con vínculo: perfil público, `estadoVinculo`, `motivoEstado` y `disponible` (D17).
  - Ninguna de las dos lee `Articulo` fuera de `catalogo.ts`.
- **Pruebas:** respuesta, 404, suscripción bloqueada, `tipoComercio` y permisos.
- ✅ **Hecha 15/12/2026.** Dos rutas, con 25 tests:
  - **`catalogo`:** devuelve tal cual el resultado de `armarCatalogo`. Una consulta inválida responde 400.
  - **`proveedores/[id]`:** devuelve `{ id, nombre, perfil, estadoVinculo, motivoEstado, disponible }`, sin depósito ni lista. Responde 404 si no hay vínculo visible o si el id no es numérico.
  - Los casos de `permisos-rutas.test.ts` los integra el Líder.

### Tarea 7 — Interfaz del proveedor y acción masiva en Artículos

- **Archivos:** `src/app/(dashboard)/portal-proveedor/publicaciones/page.tsx` (+ test); `src/components/portal-proveedor/publicaciones/*` (nuevos: `PublicacionesCRUD`, `PublicarArticulosModal`, `ConfiguracionPublicacionForm`, `EditarPublicacionModal`, modales de acciones masivas, hook); `TarjetaCatalogo.tsx` lo crea T08 (corrió antes) y T07 lo reutiliza para la vista previa; `src/components/productos/ProductoCRUD.tsx`.
- **Criterios de aceptación:** PD8 y §5.4. Tabla con `GenericCrud` (foto, artículo, "Caja x 12", mínimo y múltiplo, chip de visibilidad, disponible, precio, avisos), filtro rápido "Con avisos", acciones masivas (pausar, reanudar, cambiar mínimo y múltiplo, cambiar unidad, quitar). "Publicar artículos": búsqueda con selección múltiple + configuración común; al confirmar, toast con lo publicado y lista de rechazados con su motivo. Edición con vista previa (`TarjetaCatalogo`). En Artículos, "Publicar para clientes" solo con tipo `PROVEEDOR` y `publicaciones:set`. Modales con `placement="center"`, `backdrop="opaque"` y `motionProps` estándar.
- **Pruebas:** de componente: tabla con avisos, alta múltiple con rechazados, validación de mínimo/múltiplo en el formulario, vista previa, acción masiva visible solo para proveedor.
- ✅ **Hecha 15/12/2026.** Página `/portal-proveedor/publicaciones` y los componentes de `src/components/portal-proveedor/publicaciones/` (`PublicacionesCRUD`, `PublicarArticulosModal`, `ConfiguracionPublicacionForm`, `EditarPublicacionModal`, `AccionMasivaModal`, `usePublicaciones`). En Artículos, la acción masiva "Publicar para clientes".
  - **Filtros rápidos:** "Con avisos" y "Mostrar quitadas".
  - **Edición:** guarda con `PATCH { id }` y vista previa con `TarjetaCatalogo`.
  - **Tests:** 158 en las carpetas tocadas.
  - **El Líder subió el `limit` del listado a 9999,** para que funcione la opción "Todas" de `GenericTable`, como en el resto de los CRUD.
  - **Queda anotado:**
    - Buscar artículos en "Publicar artículos" usa `/api/productos`, así que pide `productos:get`.
    - La vista previa no muestra "Pocas unidades", porque la fila no trae el stock mínimo.

### Tarea 8 — Interfaz de la tienda

- **Archivos:** `src/app/(dashboard)/compras/marketplace/page.tsx` y `proveedores/[id]/page.tsx` (+ tests); `src/components/marketplace/Catalogo*.tsx`, `PaginaProveedor.tsx` (nuevos); `src/hooks/useMarketplace.ts` (`useCatalogo`, `usePerfilProveedor`); `src/components/marketplace/MisProveedores.tsx` ("Ver catálogo").
- **Criterios de aceptación:** PD9 y §5.4. Buscador con debounce, filtros (proveedor, marca, rubro; proveedor no disponible deshabilitado con "(no disponible por ahora)"), orden A-Z / Más nuevos, grilla de `TarjetaCatalogo` con "Caja x 12", precio de la caja y por unidad (y sin IVA para RI), mínimo y stock; paginación; estado vacío con link a "Mis proveedores". Página del proveedor con cabecera (logo, nombre, descripción, localidad, estado: "Suspendido: {motivo}") y el catálogo filtrado; si no está disponible, solo "El proveedor no está disponible por ahora"; 404 → mensaje "No encontramos a este proveedor". "Ver catálogo" en Mis proveedores para `APROBADO`/`SUSPENDIDO`. Sin botón de pedido.
- **Pruebas:** de componente: tarjetas, filtros, estado vacío, RI, página con suspensión y no disponible, "Ver catálogo" solo en los estados visibles.
- ✅ **Hecha 15/12/2026.**
  - **Componentes:** `TarjetaCatalogo`, `Catalogo`, `CatalogoFiltros` y `PaginaProveedor`, y las dos páginas.
  - **Hooks:** `useCatalogo` y `usePerfilProveedorMarketplace` en `useMarketplace.ts`.
  - **"Ver catálogo":** en Mis proveedores, para los vínculos `APROBADO` y `SUSPENDIDO`. Se ve aunque el usuario no tenga `marketplace:set`, porque es solo lectura.
  - **Tests:** 81 en las carpetas tocadas.
  - **Decisiones:**
    - El precio se muestra sin decimales si el importe es entero ("$14.400").
    - En el teléfono, los filtros se pliegan.
    - Un proveedor suspendido muestra el aviso "Podés ver el catálogo; los pedidos están suspendidos."

### Tarea 9 — E2E: pasos de la fase 14 y suite completa

- **Archivos:** `e2e/journey/13-portal-proveedores.spec.ts`, `e2e/journey/README-fase-14.md`, y la fase 10 si cambia la lista de módulos del proveedor.
- **Criterios de aceptación (D16):** con la migración aplicada y el vínculo de la fase: el proveedor publica dos artículos (uno "Caja x 12", mínimo 2, múltiplo 2); la tienda los ve en Marketplace con el precio de su lista y "Caja x 12"; el proveedor pausa uno y la tienda deja de verlo; la página del proveedor muestra su catálogo. Fase 14 en verde y suite completa (`--workers=1`).
- ✅ **Hecha 15/12/2026.** La fase 14 suma la preparación de datos (artículos "E2E Pub" con precio y stock, sin publicaciones viejas) y los tests 14.11 a 14.14. Pasó 19/19 dos veces seguidas. Durante la tarea, el agente hizo `touch` a algunas rutas porque `next dev` respondía 404: quedó anotado en el README de la fase.

### Tarea 10 — Documentación y cierre

- **Archivos:** `docs/modules/publicaciones-proveedor.md` (nuevo), `docs/modules/README.md`, `docs/modules/permisos.md`, `docs/modules/portal-proveedor.md`, `docs/modules/vinculos-comerciales.md` (link), `docs/modules/productos.md` (acción masiva), `docs/API.md`, `docs/CHANGELOG.md`, `docs/ROADMAP.md`, `docs/ESTADO_ACTUAL.md`, `docs/TESTING.md`; spec 1.2.3, plan y tareas cerrados; mapa del portal.
- **Criterios de aceptación:** rutas nuevas en API.md con su permiso; ROADMAP con lo que quedó afuera (orden por precio, artículos por peso y combos); verificación final al pie de este archivo.
- ✅ **Hecha 15/12/2026.**
  - Documento nuevo [publicaciones-proveedor.md](../../../docs/modules/publicaciones-proveedor.md).
  - Actualizados API.md (121 rutas, 203 operaciones), permisos, portal-proveedor, vínculos, productos, CHANGELOG, ROADMAP ("Retoques de SPEC-PROV-004"), ESTADO_ACTUAL, TESTING y los README de módulos, docs y E2E.

## Verificación final (15/12/2026)

- `npx vitest run`: 374 archivos, **6519 pasaron**, 98 salteados.
- `npx tsc --noEmit` y `npx eslint src --quiet`: sin errores.
- Fase 14: **19/19** dos veces seguidas.
- Suite E2E completa (47,2 min): 203 pasaron, 1 salteado, 1 falló y 8 no corrieron. El 4.5 no pasó del login del fixture en 25 s: fue una demora de carga, no un problema de la spec. **Repetida la fase 4 completa: 13/13.**
- R1: las rutas de `src/app/api/marketplace` no leen `Articulo`, `PrecioLista` ni `ArticuloStock` fuera de `src/lib/marketplace/catalogo.ts`.
