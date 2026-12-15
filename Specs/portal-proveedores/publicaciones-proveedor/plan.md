# SPEC-PROV-004 — Plan de implementación

> **Estado (15/12/2026):** ✅ **plan APROBADO por Albano el 15/12/2026**, con PQ1 a PQ6 como se propusieron (D12 a D17 de la spec 1.2.2). [Tareas](task.md) aprobadas el 15/12/2026; 🟢 **implementada y ✅ cerrada el 15/12/2026** (spec 1.2.3).
>
> El plan parte del código de `master` en `3199719`, que ya integra PROV-002, CTA-001 y PROV-003, relevado el 15/12/2026. No hay clientes reales: todo corre en DEV y en la base de prueba.

**Objetivo:** que el proveedor publique para sus clientes artículos que ya tiene, y que la tienda vinculada vea ese catálogo:

- con **su** precio,
- con la unidad de venta ("Caja x 12"), el mínimo y el múltiplo,
- y con el stock del depósito de pedidos.

Sin carrito: el carrito llega con la spec 8.

**Arquitectura:**

- La publicación es una fila de configuración (`PublicacionArticulo`) sobre el artículo, sin copiar sus datos (D1).
- Del lado del proveedor, `src/lib/marketplace/publicacion.ts` valida qué se puede publicar (R4, R5) y calcula los avisos.
- Del lado de la tienda, **una sola función**, `src/lib/marketplace/catalogo.ts`, arma el catálogo:
  - con una lista cerrada de campos (D8, R1, `TIENDA-1`);
  - solo de los proveedores con vínculo visible (R2);
  - con el precio de la lista que le toca (R3);
  - con el stock del depósito de pedidos (R6, `STOCK-1`, `STOCK-11`).
- Las rutas de `/api/marketplace/*` nunca leen `Articulo` sin pasar por esa función.

**Stack:** Next.js App Router, TypeScript, Prisma/PostgreSQL, Zod, TanStack Query, HeroUI/Tailwind, Vitest y Playwright.

**Spec:** [spec.md](spec.md) v1.2.1: 18 escenarios, D1 a D11, R1 a R8.

## Restricciones globales

- **Rutas:**
  - Las del proveedor van con `getAuthContext({ permission, tipoComercio: "PROVEEDOR" })`.
  - Las de la tienda, con `tipoComercio: "TIENDA"`.
  - Todas usan `handleError` y Zod, en `src/lib/validations/publicacion.schema.ts`.
  - Lo exige `src/app/api/tipo-comercio-rutas.test.ts`, que no se toca.
- **R7:** la ruta del proveedor trabaja solo con artículos y publicaciones del comercio de la sesión. Un `articuloId` ajeno cuenta como "no existe" y no revela nada.
- **R8:** publicar no modifica artículos, precios ni stock. El POS no cambia.
- **Migración:** solo con autorización explícita de Albano, en la base de prueba. Después se reinicia `next dev`.
- **Cierre:** un solo commit al cerrar la spec, cuando Albano lo pida. E2E completa al cerrar, porque la spec toca el schema.

## Punto de partida (código en `3199719`)

| Tema | Hoy |
|---|---|
| Artículo | `Articulo` (`schema.prisma`):<br>• `TipoVenta` (`UNIDAD`/`PESO`), `EsCombo`, `DescuentaStock`<br>• `StockMinimo` (decimal), `Detalle`, `Foto`, `CodigoBarra`<br>• `MarcaId`, `RubroId`, `IvaId` (→ `Iva.Porcentaje`)<br>• "Activo" es `EstaEliminado = false`; no hay otra marca de activo |
| Stock | `ArticuloStock`, único por artículo y sucursal: `Stock` decimal y `StockMinimo` **opcional por sucursal**. Toda la app usa `ArticuloStock.StockMinimo ?? Articulo.StockMinimo` (`api/productos/route.ts:273`, `api/compras/productos/route.ts:135`, `dashboard/low-stock`). Todavía no existen ni lo reservado (spec 8) ni lo que está en la calle (spec 19). |
| Precios | `PrecioLista`, único por artículo y lista. `PrecioFinal` ya trae el IVA.<br>`ListaPrecio` tiene `PorDefecto`, `Activa` y `EstaEliminado`; al marcar una por defecto se desmarcan las demás (`api/listas-precios/route.ts:136`).<br>El POS usa la lista del cliente; si no tiene, la `PorDefecto`; y si no hay ninguna por defecto, **la primera por nombre** (`PriceListSelector.tsx:30-38`). |
| Vínculo | `VinculoComercial`: `PersonaClienteId` (→ `Persona_Cliente.ListaPrecioId`), `Estado`, `MotivoEstado`.<br>`PerfilProveedor.DepositoPedidosId` es obligatorio.<br>`perfilPublicoProveedor()` (`src/lib/vinculos/perfiles.ts:78`) ya arma el perfil público: logo, nombre, localidad y descripción. |
| Suscripción | `estadoSuscripcion(tenant)` (`src/lib/suscripcion/vencimiento.ts:85`) y `suscripcionBloqueada(estado)`: `vencida` o `desactivada`. |
| Condición IVA | `Configuracion.CondicionIvaId` → `CondicionIva.Descripcion` (texto libre).<br>`condicionIvaAfipDesdeDescripcion()` (`src/lib/constants/afip.ts:153`) la traduce a `RESPONSABLE_INSCRIPTO`. |
| Permisos | `publicaciones` **no existe** en `permissions.ts`; solo aparece como módulo ficticio en `permissions.test.ts` y `modulos.test.ts`.<br>`marketplace` (TIENDA) y `vinculos` (PROVEEDOR) ya existen.<br>`modulos.ts:33-34` ya reserva `/portal-proveedor` y `/compras/marketplace`. |
| Pantallas | **Tienda:** existen `/compras/marketplace/proveedores` ("Mis proveedores", `MisProveedores.tsx`) y `/compras/marketplace/vincular/[token]`. No existen `/compras/marketplace` ni `/compras/marketplace/proveedores/[id]`. El menú Compras tiene "Mis proveedores".<br>**Proveedor:** tiene "Perfil comercial" y "Tiendas vinculadas".<br>**Artículos:** `ProductoCRUD.tsx:401` tiene una sola acción masiva, "Cambiar estado". El tipo de comercio se lee con `tipoComercioDe(useUserStore(s => s.tenant?.Tipo))`. |
| API | `/api/marketplace/proveedores/buscar` existe. `[id]` convive con `buscar` como carpeta hermana: los segmentos fijos tienen prioridad en Next. |
| E2E | La fase 14 (`e2e/journey/13-portal-proveedores.spec.ts`) ya tiene la tienda y el proveedor de prueba vinculados. |

## Correcciones de hecho a la spec (sin cambiar decisiones)

Se publican como 1.2.2 al aprobar el plan:

1. **E6 / D11:** el módulo `publicaciones` no existe. Lo crea esta spec, con `tipos: ["PROVEEDOR"]`, como `vinculos` en la spec 6.
2. **§5.4 menú de la tienda:**
   - "Mis proveedores" ya existe en Compras (spec 6).
   - Esta spec suma **"Marketplace"** (`/compras/marketplace`, permiso `marketplace:page`) **antes** de "Mis proveedores".
   - En "Mis proveedores", cada vínculo `APROBADO` o `SUSPENDIDO` suma **"Ver catálogo"**, que lleva a `/compras/marketplace/proveedores/[id]` (D10).
3. **§5.2:** `/api/marketplace/proveedores/[id]` convive con `/api/marketplace/proveedores/buscar`, de la spec 6.
4. **D5 / E3:** se agregan dos datos que la spec no dice:
   - el stock mínimo también existe por sucursal (`ArticuloStock.StockMinimo`; ver PQ2);
   - el POS, sin lista por defecto, usa la primera por nombre (ver PQ1).
5. **§9 Estructura:** faltan estos archivos:
   - `ProductoCRUD.tsx` (acción masiva);
   - `MisProveedores.tsx` ("Ver catálogo");
   - `src/app/api/tipo-comercio-rutas.test.ts` (ruta real del test);
   - la fase E2E 14, si se aprueba PQ5.

   No hace falta tocar `modulos.ts`, porque los prefijos ya están reservados.

## Decisiones de Albano (15/12/2026)

- **PQ1 — Qué lista se usa cuando la del cliente no sirve.** ✅ Aprobada como se propuso.
  - D6 dice: la lista del cliente o, si no tiene, la lista por defecto del proveedor.
  - Hay dos casos que la spec no cubre:
    - (a) la lista del cliente está dada de baja;
    - (b) el proveedor no tiene ninguna lista marcada por defecto.
  - **Propuesta:** hacer lo mismo que el POS:
    - (a) se usa la lista por defecto;
    - (b) se usa la primera lista no eliminada por nombre;
    - si el proveedor no tiene ninguna lista, la tienda no ve nada de ese proveedor y el proveedor ve el aviso "No tenés listas de precios".
- **PQ2 — Stock mínimo para "Pocas unidades".** ✅ Aprobada como se propuso.
  - D5 dice "el `StockMinimo` del artículo", pero existe también el mínimo por sucursal.
  - **Propuesta:** usar el del depósito de pedidos y, si no tiene, el del artículo, como en toda la app.
  - **Orden de los rangos:**
    1. con disponible 0 o menos, "Sin stock" gana siempre;
    2. con un mínimo en 0, nunca se muestra "Pocas unidades".
  - **Con `EXACTO`:** se muestran cajas enteras, redondeando hacia abajo, para no prometer media caja.
- **PQ3 — Orden del catálogo (`?orden=`).** ✅ Aprobada como se propuso. La spec nombra el parámetro, pero no dice qué órdenes hay.
  - **Propuesta:** **A-Z** (por defecto) y **"Más nuevos"** (por fecha de publicación).
  - **Sin "por precio":** cada proveedor le da a la tienda una lista distinta, así que ordenar por precio pide SQL a mano. Si lo querés, va al ROADMAP.
- **PQ4 — Avisos "Sin precio en la lista X" (D6, Q3).** ✅ Aprobada como se propuso.
  - **Propuesta de listas que se controlan:** la lista por defecto y las listas de los clientes con un vínculo `APROBADO` o `SUSPENDIDO`, que son las únicas que ve alguna tienda.
  - Hay un aviso por cada lista donde falta el precio.
  - El filtro "Con avisos" (`?aviso=con_avisos`) muestra los que tienen cualquier aviso: sin precio, artículo dado de baja, o por peso o combo si se cambió después de publicarlo.
- **PQ5 — E2E ahora.** ✅ Aprobada como se propuso.
  - La spec dice que el E2E de las publicaciones llega con la spec 9.
  - Pero la fase 14 ya tiene al proveedor y a la tienda vinculados.
  - **Propuesta:** sumar ahora 3 o 4 pasos a la fase 14:
    1. el proveedor publica dos artículos, uno como "Caja x 12" con mínimo 2;
    2. la tienda los ve en Marketplace con su precio;
    3. la publicación pausada desaparece;
    4. la página del proveedor muestra el catálogo.
  - Así la vidriera queda cubierta antes de que la spec 8 le sume el carrito.
- **PQ6 — Proveedor con la suscripción bloqueada en el catálogo general (Q6).** ✅ Aprobada como se propuso.
  - En su página, la tienda ve "El proveedor no está disponible por ahora".
  - **Propuesta para `/compras/marketplace`:**
    - sus artículos no aparecen;
    - en el filtro de proveedores figura deshabilitado, con "(no disponible por ahora)", para que la tienda entienda por qué no lo ve.
  - Lo mismo vale si el comercio proveedor está desactivado.

## Decisiones de implementación

- **PD1 — `catalogo.ts`, el único lector.** `armarCatalogo(db, { tiendaTenantId, condicionIvaTienda, filtros, page, limit })`:
  1. **Vínculos visibles:** busca los vínculos `APROBADO` o `SUSPENDIDO` de la tienda, con el proveedor (tipo, `EstaActivo`, `FechaVencimiento`), el depósito y la lista del cliente.
  2. **Proveedores disponibles:** separa los que tienen la suscripción bloqueada (PQ6).
  3. **Lista de cada proveedor:** resuelve la que corresponde (PQ1).
  4. **Consulta:** busca `PublicacionArticulo` con estas condiciones:
     - `Visibilidad: SOLO_CLIENTES`, `EstaEliminado: false`;
     - el artículo activo, por unidad y no combo;
     - por cada proveedor disponible, un `OR` con `{ TenantId, Articulo.Precios some { ListaPrecioId } }`.

     Sobre esa consulta se aplican el buscador (descripción, marca, código de barras), los filtros, el orden y la paginación.
  5. **Stock y precio:** se leen en una segunda consulta, solo los de la página. El stock es el del depósito; el precio, el de su lista.
  6. **Salida:** se mapea a un DTO de campos cerrados. Todo `select` es explícito, nunca `include` del artículo entero.

  Un test compara las claves exactas de la salida (R1).

  `catalogo.ts` también exporta `filtrosDisponibles()`: los proveedores, y las marcas y rubros que aparecen entre los artículos visibles, con `distinct` de Prisma.
- **PD2 — Importes:**
  - Todo pasa por `Number()` y se redondea a 2 decimales.
  - `precioPorUnidad = precio / UnidadesPorBulto`.
  - `precioSinIva = precio / (1 + Iva.Porcentaje / 100)`. Solo se calcula si la tienda es Responsable Inscripta, según su `Configuracion.CondicionIva` traducida con `condicionIvaAfipDesdeDescripcion`.
  - Se calcula en el servidor, nunca en el navegador (§10).
- **PD3 — Stock:** se calcula con dos funciones puras.
  - `disponibleEnDeposito(stock)` devuelve, por ahora, el `Stock` del depósito, o 0 si no hay fila. La spec 8 le resta lo reservado y la 19 lo que está en la calle: así queda un solo lugar para `STOCK-1`.
  - `estadoStock({ descuentaStock, disponible, stockMinimo, mostrar })` devuelve `{ tipo: "disponible" | "pocas" | "sin_stock", cantidad? }`. Con `DescuentaStock = false` devuelve siempre `disponible` sin cantidad (`STOCK-11`).
  - **Plural para "38 cajas":** a una palabra que termina en vocal se le suma "s"; si no, "es" ("Unidad" → "unidades").
- **PD4 — `publicacion.ts` (puro):**
  - `motivoNoPublicable(articulo)` devuelve el motivo o `null`. Los textos de R4 son:
    - "Por ahora solo se publican artículos por unidad", para un artículo por peso o un combo;
    - "El artículo está dado de baja";
    - "El artículo no existe", también si es de otro comercio.
  - `validarCantidades()` controla R5 y responde "La cantidad mínima tiene que ser múltiplo de N".
  - `avisosDePublicacion()` arma los avisos de PQ4.
- **PD5 — `POST /api/portal-proveedor/publicaciones`:** en una transacción:
  - lee los artículos pedidos del comercio;
  - los clasifica: publicables, ya publicados, quitados y rechazados;
  - crea las nuevas con `createMany`;
  - **republica las quitadas con la configuración nueva**, porque `ArticuloId` es `@unique` y se reutiliza la fila;
  - ignora las que ya están publicadas.

  Responde `{ publicadas, yaPublicadas, rechazadas: [{ articuloId, descripcion, motivo }] }`.
- **PD6 — `PATCH` y `DELETE`:**
  - **`PATCH { id, ... }`** edita una publicación.
  - **`PATCH { ids, cambios }`** hace la acción masiva con `updateMany where { Id in ids, TenantId }`. `cambios` es una de estas: `visibilidad`, `{ cantidadMinima, multiploVenta }` o `{ nombreUnidadVenta, unidadesPorBulto }`.
  - Si se cambian el mínimo y el múltiplo, se validan juntos, R5.
  - **`DELETE ?Id=`** alterna `EstaEliminado` ("Quitar" y "Volver a publicar").

  La acción masiva "Quitar" usa un `PATCH { ids, cambios: { quitar: true } }`, para no hacer N llamadas.
- **PD7 — `GET /api/portal-proveedor/publicaciones`:**
  - Es paginado con `?q=&visibilidad=&aviso=`; con `?Id=` devuelve una publicación.
  - Cada fila trae artículo, foto, configuración, disponible en el depósito, precio de la lista por defecto (PQ1) y avisos.
  - **`aviso=con_avisos`:**
    - sin precio: un `OR` por lista controlada, con `Precios none { ListaPrecioId }`;
    - artículo dado de baja;
    - por peso o combo.

  **`GET /api/marketplace/catalogo`:** solo llama a `armarCatalogo` y `filtrosDisponibles`.

  **`GET /api/marketplace/proveedores/[id]`:**
  - devuelve 404 si no hay vínculo `APROBADO` o `SUSPENDIDO` con ese comercio (R2);
  - si lo hay, devuelve `perfilPublicoProveedor`, el estado y el motivo del vínculo, y `disponible: false` si la suscripción del proveedor está bloqueada.

  El catálogo de esa página es `/catalogo?proveedorId=`.
- **PD8 — Pantallas del proveedor:**
  - `/portal-proveedor/publicaciones` usa `GenericCrud`:
    - Columnas: foto, artículo, unidad, mínimo y múltiplo, visibilidad (chip), disponible, precio y avisos.
    - Arriba, el filtro rápido "Con avisos".
    - Acciones masivas: pausar, reanudar, cambiar mínimo y múltiplo, cambiar unidad y quitar.
  - **"Publicar artículos"** es un modal:
    - buscador sobre `/api/productos?q=` con selección múltiple;
    - debajo, la configuración común (`ConfiguracionPublicacionForm`, compartida);
    - al confirmar, muestra los rechazados con su motivo.
  - **Modal de edición:** los mismos campos, la descripción larga y la vista previa con `TarjetaCatalogo`, el mismo componente que usa la tienda.
  - **En Artículos**, la acción masiva "Publicar para clientes" se muestra solo si el comercio es `PROVEEDOR` y el usuario tiene `publicaciones:set`. Abre la misma configuración común.
- **PD9 — Pantallas de la tienda:**
  - **`/compras/marketplace`:**
    - Arriba, un buscador con debounce.
    - A la izquierda, filtros de proveedor, marca y rubro. En el teléfono, en un cajón.
    - Una grilla de `TarjetaCatalogo` paginada.
    - Si no hay proveedores vinculados, el estado vacío de §5.4, con el link a "Mis proveedores".
  - **`/compras/marketplace/proveedores/[id]`:**
    - Cabecera con el perfil y el estado del vínculo ("Suspendido: {motivo}").
    - Debajo, el mismo catálogo filtrado por ese proveedor.
    - Si el proveedor no está disponible, solo el mensaje de Q6.
  - El hook es `useCatalogo` en `src/hooks/useMarketplace.ts`.
  - Sin botón de pedido.
- **PD10 — Permisos y menú:**
  - Módulo `publicaciones` (`page`, `get`, `set`, `tipos: ["PROVEEDOR"]`).
  - Menú Proveedor → "Publicaciones". Menú Compras → "Marketplace".
  - Las rutas nuevas se suman a `permisos-rutas.test.ts`.
  - El Administrador ya pasa todos los permisos. Los roles existentes no se migran, como en la spec 6 (sigue en el ROADMAP "sync-permisos").

## Tareas (resumen; el detalle va en task.md al aprobar)

| # | Tarea | Depende de |
|---|---|---|
| T01 | Schema `PublicacionArticulo`, sus enums y la migración `20261215140000_publicaciones`. La aplica el líder, con autorización. | — |
| T02 | Módulo `publicaciones`, menú (Publicaciones y Marketplace) y tests de permisos y módulos. | — |
| T03 | `publicacion.ts` y `publicacion.schema.ts`, con sus tests (R4, R5, avisos). | T01 |
| T04 | API `/api/portal-proveedor/publicaciones` (GET, POST, PATCH y DELETE) con sus tests. | T02, T03 |
| T05 | `catalogo.ts` (PD1 a PD3) con tests multi-tenant: dos proveedores y dos tiendas. | T01 |
| T06 | API `/api/marketplace/catalogo` y `/api/marketplace/proveedores/[id]`, con sus tests. | T02, T05 |
| T07 | UI del proveedor: publicaciones, "Publicar artículos", edición con vista previa y la acción masiva en Artículos. | T04 |
| T08 | UI de la tienda: catálogo, página del proveedor y "Ver catálogo" en Mis proveedores. | T06 |
| T09 | E2E: pasos de la fase 14, si se aprueba PQ5. | T07, T08 |
| T10 | Documentación: módulo nuevo `publicaciones-proveedor.md`, API, permisos, CHANGELOG, ROADMAP y ESTADO_ACTUAL. | T09 |

T02, T03 y T05 se pueden hacer en paralelo después de T01; T04 y T06 también; y T07 y T08.

## Verificación al cerrar

- `npx vitest run` completo, `npx tsc --noEmit`, `npx eslint src --quiet` y `git diff --check`.
- Fase 14 en verde y la suite E2E completa (`npx playwright test --project=chromium --workers=1`).
- Revisión de R1: ninguna ruta de `/api/marketplace` importa `Articulo` sin pasar por `catalogo.ts`. Se comprueba con un grep en el cierre.
