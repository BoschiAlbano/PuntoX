# SPEC-PROV-011 — Plan de implementación

> **Estado (22/12/2026):** 📝 **PLAN v4 — APROBADO CON CONDICIONES por Agustín (22/12/2026), con las observaciones de la revisión puntual de Antigravity incorporadas (baja de rubro, locks y timeouts, deduplicación y entrega de avisos).** Pendiente de aprobación humana (y, si el usuario lo pide, de una revisión puntual de Antigravity). **No hay `task.md` ni código.**
>
> Revalidado sobre `Varela-features-v1` en `e6face8` (incluye `origin/master` en `5c12aca`: Etapa A de SPEC-VENT-002 y stock a 3 decimales, SPEC-STOCK-002). La spec [1.1.0](spec.md) **no se modificó**; lo que la contradice o la completa está en [Comunicar a Albano](#comunicar-a-albano).

**Objetivo:** que una tienda encuentre proveedores que no conoce (explorar proveedores y catálogo general) y que PuntoX solo muestre comercios verificados por el superadmin y que eligieron aparecer.

**Alcance:** el de la spec §3. Fuera: seguir y comunicados (spec 15), promociones (16), registro público, posiciones pagas, que un proveedor vea el directorio, verificación automática con el padrón de ARCA, correo y WhatsApp automáticos.

## Decisiones funcionales (Agustín, 22/12/2026)

| # | Decisión | Cómo entra al plan |
|---|---|---|
| F1 | La pantalla de proveedores conserva **dos pestañas**: *Mis proveedores* (vínculos y solicitudes) y *Explorar proveedores* (descubrir). | `/compras/marketplace/proveedores` sigue siendo la URL (la de D9); `MisProveedores` se reutiliza sin cambios y la pestaña nueva se monta al lado (`?tab=explorar`). Resuelve P1 sin tocar la spec. |
| F2 | Si un proveedor **bloquea** a una tienda, no se le muestra en explorar ni sus productos en el catálogo general. Pedidos, comprobantes e historial siguen accesibles. | Exclusión en SQL (`NOT EXISTS` vínculo `BLOQUEADO`) antes de paginar, en explorar, catálogo general y `proveedores/[id]` de un no cliente. No se toca ninguna ruta de pedidos ni de comprobantes. |
| F3 | Para hacer público un producto, su **rubro debe tener una categoría válida**; si una publicación ya pública cambia de rubro, el rubro nuevo también. Se indica cómo completarlo. **No** se exige para operar con clientes actuales. | Validación al escribir (publicaciones, cambio de rubro en productos, categorías) más guarda al leer. Ver [Categorías](#categorías-del-marketplace). |
| F4 | Tienda **sin localidad**: puede explorar; el filtro "Entregan en mi zona" queda deshabilitado con el aviso de cómo cargar la localidad. | `zonaDeLaTienda()` devuelve `null`; la API informa `zonaDisponible: false`. |
| F5 | **Reutilizar** notificaciones internas y auditoría para aprobación, rechazo y retiro de verificación; sin infraestructura nueva de correo/WhatsApp ni envíos automáticos. | Ver [Avisos y auditoría](#avisos-y-auditoría). |
| F6 | **Verificación manual**: el superadmin abre la constancia de ARCA desde la ficha y decide. Verificar la URL vigente al implementar; ofrecer copiar el CUIT. Abrir la constancia **no** verifica. | Botón "Ver constancia en ARCA" + "Copiar CUIT"; tres acciones explícitas. La URL se confirma en la tarea de UI (no se supone). |

## Trazabilidad de la auditoría AUD-PROV-011-PLAN-01

Contrastada con el código; "Evidencia" es lo que verifiqué yo.

| # | Hallazgo | Resolución | Evidencia |
|---|---|---|---|
| 1 | Inventario incompleto de `SOLO_CLIENTES`/`VisibilidadPublicacion` (badge, acción masiva, validación de categoría, helper de tests) | **Incorporado y ampliado**: [inventario completo](#inventario-de-consumidores-de-solo_clientes-y-publica) | `PublicacionesCRUD.tsx:59-67` (badge binario) y `:198-209` (solo Pausar/Reanudar); `src/test/pedidosDb.ts:19` |
| 2 | Solape de `carrito.ts` con SPEC-STOCK-002 | **Incorporado**: tocar solo la línea 516 después de coordinar el orden con Albano | `Specs/stock-tres-decimales/plan.md` inventaría `carrito.ts` línea 168; la 516 es otra función. El estado de su tarea T07 lo tomo de la auditoría: **verificar al empezar** |
| 3 | P1 y P2 bloquean | **Resueltos**: P1 por F1; P2 con ruta fina `/productos` + lógica compartida (justificación abajo) | `catalogoQuerySchema` usa `limiteSchema(12, 48)` (`publicacion.schema.ts:290`); la spec D12 pide 24 y tope 100 |
| 4 | Test R3 debe cubrir claves anidadas | **Incorporado** en [Pruebas](#estrategia-de-pruebas) | `catalogo.test.ts` ya fija claves anidadas para clientes; se replica para no clientes |
| 5 | `proveedores/[id]` no entrega las condiciones de D11 | **Incorporado**, solo con lo que D11 nombra: mínimo, pago aceptado, días fuera de zona, "reparte en tu zona", modo de precios. **No** se agrega `PermiteRetiro` (D11 no lo nombra) | `proveedores/[id]/route.ts` devuelve solo `id, nombre, perfil, estadoVinculo, motivoEstado, disponible, repartoEnTuZona` |
| 6 | `sucursalId === 0` sin header | **Incorporado**: cae a la localidad del comercio; sin ninguna, `null` (F4) | `getAuthUser.ts:73` ("0 si no se especificó header") y `:216` |
| 7 | Integridad multi-tenant y ciclo de vida de `RubroCategoriaMarketplace` | **Incorporado**, sin FK compuesta: FK simple, validación de pertenencia en la app con `assertReferenciasDelTenant({ rubroId })`, escritura por un único camino y reasignación que solo cambia `CategoriaMarketplaceId`. Ciclo de vida (A1, A2, F3) y justificación en [Categorías](#categorías-del-marketplace) | `pertenencia.ts:60` valida `rubroId` contra el `TenantId` de la sesión; `schema.prisma` no usa claves compuestas con `TenantId` en ninguna tabla |
| 8 | Concurrencia y perfil inexistente | **Incorporado**: transiciones con `updateMany` condicional; sin fila de perfil, "Falta: guardar el perfil" | `PerfilProveedor.DepositoPedidosId` es obligatorio (`schema.prisma:24`); `leerPerfilProveedor` ya contempla "sin perfil guardado" |
| 9 | Criterios exactos de D2 | **Incorporado**; "artículo publicado" resuelto con evidencia (A3) | `perfiles.ts` ya usa `Telefono` o `Celular`; `cuitValido` en `vinculos/cuit.ts:13`; "quitada" = `PublicacionArticulo.EstaEliminado` (`publicaciones/route.ts:217`), "dado de baja" = aviso `DADO_DE_BAJA` (`publicacion.ts`) |
| 10 | R7 (mínimo 2 caracteres) | **Incorporado solo en las rutas nuevas**; `/catalogo` no cambia (contrato existente) | `buscadorSchema` (`publicacion.schema.ts:252`) no tiene mínimo |
| 11 | Índice `(Visibilidad, TenantId)` | **Adoptado: no crearlo**; reutilizar `(TenantId, Visibilidad, EstaEliminado)`. Revisar con `EXPLAIN` solo en una base aislada | `schema.prisma:106`. Se aparta del texto de la spec §5.1: ver Albano |
| 12 | `admin/tenants` y `[id]` sin foto, perfil ni filtro | **Incorporado** | `tenants/[id]/route.ts` no selecciona `Foto` ni `PerfilProveedor`; `tenants/route.ts` filtra `q/status/plan/tipo` |
| 13 | Fallos de Vitest sin causa demostrada | **Registrado** en [Entorno y pruebas](#entorno-y-pruebas-seguras); la suite completa **no** se declara aprobada | Corridas del 22/12: 2 y 3 fallos distintos; aislados pasan (46/46 y 52/52) |

Además, de P1–P10 de mi borrador v1: **P3** → F6; **P4** → F5; **P5** → F4; **P6** → F2; **P7** → obligatoria (inventario); **P8** → hallazgo 11; **P9** → [límite de uso](#permisos-seguridad-y-rendimiento); **P10** → criterio de habilitación.

## Restricciones globales

- **Una sola regla de visibilidad** (R1) en `src/lib/marketplace/directorio.ts`; la usan las tres rutas de la tienda. Lo que ve la tienda de otro comercio sale solo de `catalogo.ts` y `directorio.ts` (`TIENDA-1`), con listas cerradas de campos y test de claves.
- **Multi-tenant:** el comercio sale de la sesión (`getAuthContext`); nunca de body ni query. `CategoriaMarketplace` es la única tabla sin `TenantId` (lista común, decisión D8 de la spec).
- **Cantidades y decimales:** la spec no agrega cantidades de stock ni importes. El stock de un no cliente se deriva de `disponibleEnDeposito()` y se reduce a Disponible / Sin stock. Importes `Decimal(18, 2)`. Una cantidad nueva, si apareciera, `Decimal(18, 3)` con `src/lib/stock/cantidad.ts` (SPEC-STOCK-002) cuando esté publicada.
- **Base de datos:** sin migraciones, seeds, resets (nunca `prisma migrate reset` ni `db push`; ojo con el script `prisma:reset` de `package.json`), E2E ni consultas remotas hasta autorización. Ver [Habilitación](#condiciones-de-habilitación).
- **Límites de Albano:** no se toca la pantalla de ventas, los decimales del stock ni lo de entregas y recepción.
- **Documentación al cerrar:** `docs/API.md`, documento del portal, `docs/modules/`, CHANGELOG y ROADMAP; rutas nuevas en `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts`.

## Estado actual (con evidencia)

| Tema | Estado | Evidencia |
|---|---|---|
| Verificación, directorio, precios públicos, categorías | **Inexistente** | Ningún `EstadoVerificacion`, `MostrarEnDirectorio` ni `CategoriaMarketplace` en `src/` ni en el schema. `PerfilProveedor` en `schema.prisma:20-47`. |
| `PUBLICA` | **Inexistente**; el valor `SOLO_CLIENTES` está fijo en varios lugares | Inventario más abajo. |
| Catálogo de la tienda | **Implementado**, solo vínculos `APROBADO`/`SUSPENDIDO` | `armarCatalogo` y `proveedoresVisibles` (`catalogo.ts`); `GET /api/marketplace/catalogo`. |
| Página del proveedor | **Parcial**: 404 sin vínculo; sin condiciones comerciales | `proveedores/[id]/route.ts`. |
| Explorar proveedores | **Inexistente**: no hay `GET /api/marketplace/proveedores`; la URL es "Mis proveedores" | `proveedores/page.tsx` monta `MisProveedores`. Etiqueta "Mis proveedores" en `routePermissions.ts:52` y verificada por `Sidebar.test.tsx:266-359`. |
| Solicitud de vínculo | **Implementado, reutilizable** | `POST /api/marketplace/vinculos` (exige CUIT de la tienda y sucursal de entrega; `transicion()` de `estados.ts`). |
| Búsqueda por CUIT | **Implementado**, no exige verificación | `proveedores/buscar` + `buscarProveedorPorCuit`. |
| Zonas y días | **Implementado** | `src/lib/reparto/` (`datosDeReparto`, `textoDiasReparto`, `textoZonaTienda`, `localidadDeEntrega`). `fechaParaPedido` exige `PersonaClienteId`: no sirve sin vínculo. |
| Suscripción | **Implementado** | `estadoSuscripcion` / `suscripcionBloqueada`. |
| Avisos y auditoría | **Implementados y adecuados** | Ver [Avisos y auditoría](#avisos-y-auditoría). |
| Admin de comercios | **Implementado, sin verificación** | `(superAdmin)/admin/tenants/{page,[id]/page}.tsx`; `api/admin/tenants` y `[id]`. No hay `/admin/categorias-marketplace`. |
| Constancia de ARCA | **Inexistente** | Sin helper ni URL. |
| Impacto de master | **Sin cambio de contratos** | Stock a 3 decimales: solo amplía columnas; `stock.ts` y `catalogo.ts` no redondean cantidades. Etapa A de ventas: no toca marketplace. |

## Inventario de consumidores de `SOLO_CLIENTES` y `PUBLICA`

**Producción (todos se corrigen o amplían):**

| Archivo | Uso | Acción |
|---|---|---|
| `prisma/schema.prisma:73` | Enum `VisibilidadPublicacion` | Agregar `PUBLICA`. |
| `src/lib/validations/publicacion.schema.ts:17, 62, 98, 268` | `VISIBILIDADES_PUBLICACION`, default y filtro del listado | Agregar `PUBLICA`; el default sigue `SOLO_CLIENTES`. |
| `src/lib/marketplace/catalogo.ts:270` (doc en `:230`) | `where` de publicaciones: solo `SOLO_CLIENTES` | Un cliente ve `SOLO_CLIENTES` **y** `PUBLICA` (R4). |
| `src/lib/pedidos/carrito.ts:516` | `visibleParaClientes` | Idem: un cliente puede pedir `PUBLICA`. **Coordinar con Albano.** |
| `src/lib/marketplace/publicacion.ts:111` | `TipoAviso` de la lista | Sumar el aviso `SIN_CATEGORIA` (reutiliza el filtro `aviso=con_avisos`). |
| `src/app/api/portal-proveedor/publicaciones/route.ts` (`:123, 209, 296, 324, 455, 497, 513, 527`) | Select, filtro, `POST`, `PATCH` y masivo | Aceptar `PUBLICA`; validar categoría (F3). |
| `src/components/portal-proveedor/publicaciones/configuracion.ts:33` | Valor por defecto del formulario | Sin cambio de valor; tipar con la unión nueva. |
| `.../ConfiguracionPublicacionForm.tsx:145-148` | Radio: todo lo que no es `PAUSADA` pasa a `SOLO_CLIENTES` | Tercera opción "Pública" con su aviso (D5); sin esto **pisa** `PUBLICA` al editar. |
| `.../PublicacionesCRUD.tsx:60-67, 198-209` | Badge binario; acciones masivas Pausar/Reanudar | Badge "Pública"; acción "Hacer pública". |
| `.../usePublicaciones.ts:11` | Tipo `VisibilidadPublicacion` | Sumar `PUBLICA`. |
| `src/app/api/productos/route.ts:820` | `PATCH` que cambia `RubroId` | Rechazar si el artículo tiene publicación `PUBLICA` y el rubro nuevo no tiene categoría válida (F3). |
| `src/app/api/rubros/route.ts` (`DELETE` y `PATCH` con `EstaEliminado`), `src/components/rubros/RubroCRUD.tsx` | Baja de rubro (fila y masiva en bucle del navegador) | 409 `RUBRO_CON_PUBLICAS` a un proveedor con productos públicos; el diálogo de resolución. Ver [Baja de un rubro con productos públicos](#baja-de-un-rubro-con-productos-públicos). |

**No son consumidores** (verificado): `ProductoForm.tsx:1260` y `ComboForm.tsx:1110` ("Visibilidad" es otra cosa), `facturarPedido.ts`, `AccionMasivaModal.tsx`.

**Tests y soporte que fijan el valor:** `publicaciones/route.test.ts` (18 usos), `publicacion.schema.test.ts` (14), `PublicacionesCRUD.test.tsx`, `ConfiguracionPublicacionForm.test.tsx`, `EditarPublicacionModal.test.tsx`, `PublicarArticulosModal.test.tsx`, `configuracion.test.ts`, `catalogo.test.ts`, `carrito.test.ts`, `src/test/pedidosDb.ts:19, 110, 180` (tipo y fixtures), `pedidos.concurrent.test.ts` (**requiere base: no se corre**) y `e2e/journey/13-portal-proveedores.spec.ts:2818` (E2E: no se corre).

## Matriz de reutilización

| Acción | Qué |
|---|---|
| **Reutilizar** | `MisProveedores`, `POST /api/marketplace/vinculos` + `SolicitarVinculoForm`, `perfilPublicoProveedor`, `estadoSuscripcion`, `datosDeReparto` / `textoDiasReparto`, `listaParaCliente`, `precioDeFila`, `estadoStock` / `disponibleEnDeposito` (el tipo ya incluye `DISPONIBLE` y `SIN_STOCK`), `CatalogoFiltros`, `PerfilProveedorCard`, `TarjetaCatalogo` (clientes), `GenericCrud`, `assertReferenciasDelTenant`, `notificarAdministradores`, `registrarAuditoria`, `ejecutarBorradoFisico`, `cuitValido`, `LIMITES_API` / `assertDentroDelLimite`. |
| **Ampliar** | `PerfilProveedor` y el enum; `catalogo.ts`; `proveedores/[id]`; `PaginaProveedor`; `perfil` (GET/PATCH); `publicaciones` (ruta y 4 componentes); `productos` (cambio de rubro); `admin/tenants` y `[id]` (+ páginas); `registrarAuditoria` (acciones nuevas); `notificarUsuarios` / `notificarAdministradores` (opción `deduplicar` y resultado `{ creadas, omitidas }`); `rubros` (aviso en la baja); `publicacion.ts` (aviso). |
| **Corregir** | Los usos fijos de `SOLO_CLIENTES` (inventario). |
| **Crear** | `directorio.ts`; `src/lib/proveedor/bajaRubro.ts` y la ruta `portal-proveedor/rubros/baja`; tablas `CategoriaMarketplace` y `RubroCategoriaMarketplace`; rutas `marketplace/proveedores` (GET) y `marketplace/productos`, `portal-proveedor/perfil/verificacion` y `categorias`, `admin/tenants/[id]/verificacion`, `admin/categorias-marketplace` (con `GET ?impacto=true` y `DELETE ?reemplazoId=`); pantallas de explorar, categorías (proveedor y superadmin) y catálogo general; función `notificarDecisionVerificacion()`. |
| **Sustituir / retirar** | Nada. |

## Arquitectura

1. **`directorio.ts`** (único lugar de R1):
   - `proveedoresDelDirectorio()`: `Tipo = PROVEEDOR`, activo, no eliminado, `VERIFICADO`, `MostrarEnDirectorio`, suscripción no bloqueada; excluye la propia tienda y los que **bloquearon** a esa tienda (F2). Todo en SQL antes de paginar.
   - `esVisibleEnDirectorio()` y `faltaParaVerificar()` (puras), `zonaDeLaTienda()` y el orden (zona primero, luego nombre; sin posiciones pagas).
   - `condicionesDelProveedor()`: DTO cerrado de D11.
2. **`zonaDeLaTienda(db, ctx)`**: localidad de la sucursal activa; si `sucursalId === 0` o no tiene localidad, la de la última `Configuracion` activa; si tampoco, `null` (F4). La cobertura compara con `ZonaRepartoLocalidad` y reutiliza los textos de `src/lib/reparto/`; **no** usa `fechaParaPedido`.
3. **Contratos de catálogo (P2).** Se **preservan** `GET /catalogo`, `ItemCatalogo` y sus consumidores. Se agrega `GET /api/marketplace/productos` como **ruta fina** sobre `armarCatalogoGeneral()`, que vive en `catalogo.ts` y comparte con `armarCatalogo()` el armado de precio, stock y `where`. Se justifica porque los contratos no son compatibles: otro tope y otro valor por defecto de página (24 / 100 contra 12 / 48), otros filtros (categoría y marca por nombre, "Solo mis proveedores", "Solo los que reparten en mi zona"), y otra forma de ítem.
   - Ítem de la unión `relacion: "CLIENTE" | "NO_CLIENTE"`: el de cliente es el `ItemCatalogo` de siempre; el de no cliente no lleva `precio*` salvo `precioReferencia` (si `LISTA_POR_DEFECTO`) y su `stock` es `{ tipo, texto }` (la "poca cantidad" se muestra como Disponible), sin `cantidad`.
   - Si el tamaño lo exige, helpers **puros** (sin acceso a datos) pueden pasar a `catalogoComun.ts`; `catalogo.ts` sigue siendo el único lector de artículos ajenos.
4. **Verificación:** transiciones puras; `SIN_SOLICITAR|RECHAZADO → PENDIENTE`; `PENDIENTE → VERIFICADO|RECHAZADO`; `VERIFICADO → SIN_SOLICITAR` (quitar, con motivo obligatorio). Siempre con `updateMany` condicional por estado. Sin fila de perfil, no se puede pedir. R5: R1 se evalúa en cada lectura, sin caché.
5. **D2 — `faltaParaVerificar`** (A3): razón social; CUIT con `cuitValido`; dirección; `Telefono` o `Celular`; logo; descripción; perfil guardado (depósito); zona de reparto **o** `DiasEntregaFueraZona`; al menos una publicación no quitada, de un artículo no dado de baja y no `PAUSADA` (no se exige `PUBLICA` ni precio).
6. **Resto de la tienda:** el inicio (`/compras/marketplace`, D13) reutiliza `Catalogo` y suma "Mis proveedores", "Proveedores que reparten en tu zona" (hasta 8) y el acceso a explorar. La etiqueta del menú "Mis proveedores" **no se renombra** (la verifica `Sidebar.test.tsx`).

## Categorías del Marketplace

**Categoría válida** de una publicación = existe `RubroCategoriaMarketplace` con `TenantId = proveedor` y `RubroId = Articulo.RubroId`, la categoría no está eliminada y el rubro tampoco. **Publicación pública asociada a un rubro** = `PublicacionArticulo` con `Visibilidad = PUBLICA`, no quitada (`EstaEliminado = false`) y de un artículo no dado de baja.

### Reglas de exposición (A1, F3)

| Quién mira | Condición para ver un producto en el catálogo general |
|---|---|
| Tienda que **explora** (no cliente) | Proveedor visible (R1) **y** publicación `PUBLICA` **y** categoría válida. Sin categoría válida, el producto no aparece. Al asignar una válida, reaparece solo, sin otra acción. |
| **Cliente** del proveedor (`APROBADO` / `SUSPENDIDO`) | Lo de siempre (`SOLO_CLIENTES` y `PUBLICA`), **sin exigir categoría**. |

La categoría no se exige para operar con clientes, para el catálogo `/catalogo` ni para pedidos.

### Escritura del proveedor (A2, F3)

`PUT /api/portal-proveedor/categorias` recibe `{ asignaciones: [{ rubroId, categoriaId | null }] }` y se aplica **todo o nada** en una transacción:

- **Reemplazar** por otra categoría **habilitada**: permitido.
- **Dejar un rubro sin categoría** (`null`): se rechaza con 409 si el rubro tiene publicaciones públicas asociadas. Mensaje: "El rubro «Bebidas» tiene 12 publicaciones públicas. Elegí otra categoría o pasalas a «Solo clientes» y volvé a intentar." La pantalla deshabilita "Sin categoría" en ese rubro y explica por qué; la API es la autoridad.
- Con **cero** publicaciones públicas asociadas, se puede quitar.
- Una categoría eliminada o inexistente: 400.
- Hacer pública una publicación, o cambiar el rubro de un artículo con publicación `PUBLICA`, exige categoría válida (400 con "Elegí la categoría del Marketplace para el rubro «X» en Portal → Categorías" y la ruta `/portal-proveedor/categorias` en los detalles del error).

### Deshabilitar una categoría (A1)

Rutas del superadmin sobre `api/admin/categorias-marketplace`, con lo que ya fija AGENTS.md:

1. **Ver el alcance antes de decidir:** `GET ?Id=X&impacto=true` devuelve `{ rubros, proveedores, publicacionesPublicas }`. Es informativo: se recalcula al ejecutar, y la respuesta de la acción informa lo realmente aplicado.
2. **Deshabilitar:** `DELETE ?Id=X[&reemplazoId=Y]` (alterna baja lógica como el resto de los CRUD; con `&permanente=true`, borrado real solo si está deshabilitada y ninguna relación la usa, con `ejecutarBorradoFisico`).
   - Con `reemplazoId`: el reemplazo debe existir, estar habilitado y ser distinto de la categoría.
   - Sin `reemplazoId`: la categoría queda deshabilitada, los rubros siguen apuntando a ella (inválida) y se avisa a los proveedores.
3. **Rehabilitar:** el mismo `DELETE` sobre una deshabilitada. No toca ninguna relación; los productos reaparecen solos. Los rubros ya reasignados **no** vuelven.
4. **Reasignar lo pendiente después** (si se deshabilitó sin reemplazo): `PATCH { Id, accion: "REASIGNAR", reemplazoId }` sobre una categoría ya deshabilitada. Mismo lock y misma transacción; `GET ?impacto=true` sobre una deshabilitada devuelve los **pendientes** (rubros y comercios que siguen apuntando a ella).

**Reasignación sin cambios parciales** (una transacción, con el patrón de caja, usando `bloquearClave` y `bloquearClaveCompartida` de `src/lib/db/lock.ts`):

1. Lock **G exclusivo** (`bloquearClave(tx, "catmkt:categorias")`), precedido por `configurarTimeoutLocks(tx)`: ver [Locks, transacciones y timeouts](#locks-transacciones-y-timeouts).
2. `updateMany({ Id, EstaEliminado: false } → true)`; si `count !== 1`, 409 "ya estaba deshabilitada".
3. Con reemplazo: se vuelve a leer **dentro** de la transacción que sigue habilitado (no puede cambiar: lo impide el lock).
4. Se leen las relaciones afectadas (cantidad de rubros y comercios).
5. **Una sola** `updateMany` sobre `RubroCategoriaMarketplace` (`CategoriaMarketplaceId = vieja → reemplazo`). No toca `RubroId` ni `TenantId`, así que la restricción única `(TenantId, RubroId)` no se puede romper; si la cantidad actualizada difiere de la leída, se revierte todo.
6. **Después del commit**, sin reemplazo: aviso interno a los administradores de cada proveedor afectado, **deduplicado por destinatario** y sin lanzar nunca; la acción informa cuántos comercios quedaron avisados y cuáles sin aviso. Ver [Deduplicación y entrega de avisos](#deduplicación-y-entrega-de-avisos). Si el proceso muere entre el commit y el aviso, la señal persistente es el estado visible (aviso `SIN_CATEGORIA`, marca "Categoría deshabilitada" y conteo de pendientes).
7. Auditoría del superadmin con las cantidades (`DESHABILITAR_CATEGORIA_MKT`, `REASIGNAR_CATEGORIA_MKT`).

### Locks, transacciones y timeouts

Se reutiliza lo que ya existe: `bloquearClave` y `bloquearClaveCompartida` (`src/lib/db/lock.ts`, locks advisory de Postgres de duración de transacción), `configurarTimeoutLocks` (`SET LOCAL lock_timeout = '5s'`) y el mapeo de `55P03` / `40P01` / `40001` a 409 que ya hace `handleError` (`errors/handler.ts:30`).

**Dos claves, siempre en este orden:** `G = "catmkt:categorias"` (las categorías de todo el Marketplace) y `T(t) = "catmkt:tenant:<tenantId>"` (las categorías y publicaciones públicas de un proveedor). Se pide **G antes que T**, nunca G dentro de T, y nunca se pasa de compartido a exclusivo sobre la misma clave dentro de una transacción (eso se interbloquea).

| Operación | G | T | Nota |
|---|---|---|---|
| Deshabilitar, rehabilitar, reasignar o borrar una categoría (superadmin) | exclusivo | — | Un solo lock global: son operaciones raras y así se serializan entre sí sin riesgo de orden. |
| `PUT categorias` (proveedor) | compartido | exclusivo | Espera a quien esté publicando en ese comercio y a una deshabilitación en curso. |
| Hacer `PUBLICA` (alta, edición o masivo) | compartido | compartido | Solo si la visibilidad resultante es `PUBLICA`. |
| Cambiar el rubro de un artículo con publicación `PUBLICA` | compartido | compartido | Solo en ese caso; el resto de los `PATCH` de productos no cambia. |
| Baja de un rubro con productos activos (`POST rubros/baja`: mover o dar de baja por grupos) | compartido | exclusivo | Mismo criterio que `PUT categorias`; para dar de baja se toman las filas de `Articulo` con `FOR NO KEY UPDATE` (ver [Integridad de la baja y las reservas](#integridad-de-la-baja-y-las-reservas)). Reactivar un rubro y la baja de uno sin activos no toman locks. |
| Lecturas (catálogo, explorar, guarda) | — | — | MVCC, sin locks. |

**Timeouts.** Toda transacción con locks llama primero a `configurarTimeoutLocks(tx)`. Si el lock tarda más de 5 s, Postgres corta con `55P03` y la API responde 409 "Hay otro cambio de categorías en curso; probá de nuevo en unos segundos". Opciones de la transacción: `{ timeout: 15_000, maxWait: 10_000 }`, las de `crearPedido.ts` (`OPCIONES_TX`). El masivo valida los rubros con **una** consulta (rubros distintos), no una por fila.

**Escenarios de concurrencia y resultado:**

| Escenario | Resultado |
|---|---|
| Deshabilitar la categoría C y, a la vez, hacer pública una publicación cuyo rubro está en C | Se serializan por G. Si gana la publicación, queda contada en el alcance y avisada; si gana la baja, la escritura ve C deshabilitada y responde 400. |
| Deshabilitar C y, a la vez, cambiar el rubro de una publicación `PUBLICA` hacia un rubro en C | Idem. |
| Deshabilitar C y, a la vez, un proveedor eligiendo C en `PUT categorias` | Idem: el `PUT` espera, y después ve C deshabilitada (400) o ya estaba contada. |
| Quitar la categoría de un rubro y, a la vez, hacerle pública una publicación | Se serializan por T: o se quita (y la publicación recibe 400) o se publica (y la quita recibe 409). |
| Dos publicaciones `PUBLICA` a la vez | Compartido: no se esperan. |
| Dos deshabilitaciones de la misma categoría | Se serializan; la segunda recibe 409 "ya estaba deshabilitada" (actualización condicional). |
| Reasignar hacia R mientras otro superadmin deshabilita R | Se serializan por G; la segunda operación ve el estado que dejó la primera (y reasigna también lo que acaba de llegar). |

La **guarda de lectura** sigue siendo la última defensa: aun si algo escapara a los locks, una publicación sin categoría válida no se expone a quien explora.

### Baja de un rubro con productos públicos

**Decisión vigente (Agustín, 22/12/2026, supersede las anteriores; Albano dejó este comportamiento a nuestro criterio).** Al dar de baja un rubro con productos **activos**, el proveedor puede:

1. **Mover todos** los productos activos a otro rubro.
2. **Elegir cuáles mover** y resolver explícitamente los restantes: moverlos a otro rubro o darlos de baja.
3. **Dar de baja todos** los productos activos.
4. **Cancelar** (no cambia nada).

**Decisión final (23/12/2026, supersede la reincorporación anterior de "solo para clientes" como grupo aparte):** todo producto activo se **mueve** a un rubro activo o se **da de baja**. Si el proveedor quiere que un producto `PUBLICA` quede solo para clientes, lo mueve a un rubro activo **cambiándole la visibilidad** a `SOLO_CLIENTES` en el mismo grupo; no puede dejarlo en el rubro dado de baja. Los que siguen `PUBLICA` exigen categoría válida en el destino.

Antes de confirmar se muestra un resumen con las cantidades y el destino o acción de cada grupo. **Al mover se conserva la visibilidad** de cada producto, salvo que el proveedor elija pasar los públicos del grupo a solo clientes; un producto `PUBLICA` solo puede ir a un rubro con categoría válida. Las bajas son la baja lógica existente, con las validaciones de reservas y pedidos de abajo. **Ningún producto activo queda sin resolver:** se mueve a un rubro activo (opcionalmente pasando a solo clientes) o se da de baja.

**Contrato:** `POST /api/portal-proveedor/rubros/baja` con `{ rubroId, grupos: [{ accion: "MOVER", rubroDestinoId, articuloIds, visibilidad?: "SOLO_CLIENTES" /* solo cambia las PUBLICA del grupo */ }, { accion: "DAR_DE_BAJA", articuloIds }], idsConfirmados }`. Los grupos deben cubrir **exactamente** los productos activos del rubro, cada uno una sola vez. `GET ?rubroId=` devuelve los activos con su visibilidad, reservas, stock y si integran un combo, más un `huella` (cantidad + ids ordenados). Dentro de la transacción se relee el conjunto: si cambió (productos nuevos, ya dados de baja o con reserva nueva) → 409 `CAMBIO_EL_RUBRO` con el impacto nuevo y **no se aplica nada**; el diálogo se recarga y hay que reconfirmar.

**Qué existe hoy (revisado en el código):**

| Tema | Hoy |
|---|---|
| Baja de un rubro | Tres caminos con `productos:set`: `DELETE /api/rubros?Id=` (alterna), `PATCH /api/rubros` con `EstaEliminado` (fila y masivo) y la masiva de `RubroCRUD`, que es un **bucle de `PATCH` en el navegador**: no es atómica. Ninguno mira las publicaciones ni los artículos. |
| Baja de un producto | `DELETE /api/productos?Id=` **alterna `EstaEliminado`** (baja lógica; al reactivar revalida códigos). El borrado físico exige estar ya dado de baja y sin historia (`ejecutarBorradoFisico`). **No valida nada más**: ni stock, ni reservas, ni pedidos, ni combos. No toca la publicación (queda con el aviso `DADO_DE_BAJA`). La masiva de `ProductoCRUD` también es un bucle de `PATCH`. |
| Cambio de visibilidad en masa | `PATCH /api/portal-proveedor/publicaciones` (`publicaciones:set`). |
| Cambio de rubro en masa | **No existe.** |

**Cómo afecta una baja lógica a las reglas de stock, reservas, pedidos y combos (verificado):**

| Regla | Efecto de dar de baja un artículo | Consecuencia para el flujo |
|---|---|---|
| **Stock** | No se modifica: la fila de `ArticuloStock` queda como está. Una baja de producto hoy no exige stock cero. | Se informa el total de unidades en la confirmación; **no** se bloquea (es la regla actual). |
| **Reservas y pedidos B2B sin facturar** | Un pedido `EN_REVISION` o `PENDIENTE` tiene stock **reservado** (`ArticuloStock.CantidadReservada`). Para facturarlo se usa el POS, y `crearVenta` busca los artículos con `EstaEliminado: false` (`crearVenta.ts:252`): con un artículo dado de baja responde "Uno o más productos no fueron encontrados". El carrito de la tienda ya excluye artículos dados de baja (`carrito.ts:477`). | **Es el único bloqueo real.** Si algún producto a dar de baja tiene reserva (`CantidadReservada > 0` en alguna sucursal), **toda** la opción 3 se rechaza con 409 y la lista de cuántos productos y pedidos, y se ofrecen las otras dos. No se salta ninguno ("algunos sí, otros no" dejaría el rubro a medias). |
| **Pedidos ya facturados, entregas y recepción** | La reserva ya se liberó al facturar; los renglones guardan la foto del artículo. No leen `Articulo.EstaEliminado`. | Se conservan y siguen funcionando. |
| **Comprobantes, ventas y movimientos** | Referencian al artículo por id; la baja es lógica. | Intactos. |
| **Combos** | Un artículo que integra un combo se puede dar de baja (la FK `Restrict` solo frena el borrado físico); `crearVenta` carga los componentes sin filtrar por baja, así que el combo sigue vendiéndose y descuenta ese stock. | Se informa en la confirmación cuántos integran un combo; **no** se bloquea (es la regla actual). Los combos del propio rubro son artículos activos y se dan de baja también. |
| **Reactivar** | Producto por producto (`DELETE`, revalida códigos libres). | Sin "deshacer" de lote. |

**Flujo** (servicio `src/lib/proveedor/bajaRubro.ts` y la ruta del proveedor):

1. **El intento directo se detiene.** Para un comercio **proveedor**, `DELETE` y `PATCH { EstaEliminado: true }` de `/api/rubros` sobre un rubro con artículos activos responden **409** `RUBRO_CON_PRODUCTOS` `{ cantidad, ejemplos ≤10 }` y no cambian nada. Sin activos, o en una tienda, todo sigue como hoy. Reactivar no cambia.
2. **Diálogo** en `RubroCRUD`: lista los productos activos con su visibilidad; botones "Mover todos…", "Elegir cuáles mover…" (con selección y, para el resto, destino o baja), "Dar de baja todos" y "Cancelar"; el **resumen** final dice, p. ej., "8 a Kiosco · 3 a Golosinas · 1 se da de baja".
3. **Transacción única, todo o nada** (`configurarTimeoutLocks`, **G compartido y T exclusivo**, `{ timeout: 15_000, maxWait: 10_000 }`): releer los activos del rubro y comparar con `idsConfirmados` y con los grupos; validar destinos (rubro del comercio, activo, distinto del origen; si el grupo incluye algún `PUBLICA`, categoría válida; `assertReferenciasDelTenant`); validar la baja con el helper único `validarBajaArticulos` (bloquea `Articulo` y rechaza con 409 `PRODUCTOS_CON_RESERVAS` si hay stock reservado o pedidos abiertos; ver la sección siguiente); aplicar un `updateMany` por destino, uno para las bajas y, si el grupo trae `visibilidad: "SOLO_CLIENTES"`, uno para las publicaciones `PUBLICA` de ese grupo; un id que no sea `PUBLICA` → 400); dar de baja el rubro con actualización condicional.
4. **Qué se toca:** solo `Articulo.RubroId`, `Articulo.EstaEliminado` y, en `SOLO_CLIENTES`, la visibilidad de las publicaciones `PUBLICA`. Nada de stock, reservas, pedidos, comprobantes, precios ni publicaciones; sin borrado físico.
5. **Permisos:** `productos:set`, y `publicaciones:set` si algún grupo cambia la visibilidad (se comprueba con `ctx.permissions`). Solo proveedor.
6. **Cambios con el diálogo abierto:** la releída dentro de la transacción es la autoridad; cualquier diferencia se informa y se reconfirma.
7. **Baja masiva de rubros** (bucle del navegador): se consulta el impacto antes; si algún rubro tiene activos, no arranca y lista cuáles resolver de a uno.
8. **Sin deshacer:** reactivar el rubro no devuelve los productos movidos; los dados de baja se reactivan uno por uno.

*Ejemplo.* "Cigarrillos" tiene 12 activos (8 públicos, 4 solo clientes). El proveedor elige cuáles mover a "Kiosco" (con categoría) y da de baja 2. Si "Kiosco" no tiene categoría, los públicos no pueden ir ahí (se deshabilita ese destino para ellos); el resumen lo muestra. Si uno de los dados de baja tiene un pedido sin facturar, el servidor rechaza todo con la lista y no cambia nada.

**Alcance que se amplía y hay que comunicar a Albano** (la spec no habla de baja de rubros ni de productos):

- (a) el flujo y la ruta nueva;
- (b) que `PATCH` y `DELETE` de `/api/rubros` respondan 409 a un proveedor con productos públicos, lo que **cambia el comportamiento de una ruta general**;
- (c) que la opción 3 dé de baja **todos** los productos activos del rubro, no solo los públicos, y los efectos de eso sobre el POS del propio proveedor;
- (d) la validación de reservas, que **la baja individual de hoy (`DELETE /api/productos`) no tiene**: con un pedido sin facturar, el POS no puede facturarlo. No se modifica en esta spec; queda como observación de un hueco previo.


### Integridad de la baja y las reservas

Auditoría AUD-PROV-011 (reservas y baja), revalidada contra el código el 23/12/2026. **Confirmado:** `DELETE /api/productos` desactivaba sin transacción ni validación; los reservadores (`reservar`, `reservarHasta`, `enviarPedido`, `aceptarPedido`, `volverAReservar`) no miraban `Articulo.EstaEliminado` bajo lock; un pedido `EN_REVISION` o con artículos sin control de stock no tomaba ningún lock; `crearVenta` exige el artículo activo, así que un pedido abierto sobre un artículo dado de baja queda **infacturable**. **Matiz sobre la propuesta de Anti:** cambiar `ORDER BY "Id"` por `"ArticuloId"` no alcanzaba; se eliminó el problema de raíz.

**Jerarquía única de locks** (por artículo, `Articulo.Id` ascendente; primero `Articulo`, después `ArticuloStock`):
- **Reservadores:** `Articulo` `FOR SHARE` (todos los renglones, una sentencia ascendente, también los que no descuentan stock y los pedidos en revisión) y recién después stock artículo por artículo; si el artículo está dado de baja → 409 `PRODUCTO_DADO_DE_BAJA`. Una sola implementación en `src/lib/stock/disponible.ts`.
- **Baja:** helper único `src/lib/productos/bajaArticulos.ts` (lo usan `bajaRubro` y el `DELETE` individual al desactivar): una sentencia `Articulo` `ORDER BY Id FOR NO KEY UPDATE` (no `FOR UPDATE`: ese choca con el `KEY SHARE` de cada INSERT con FK y podría cerrar ciclos con `crearVenta`/`facturarPedido`), sin retener ningún otro lock mientras espera; después, con sentencias nuevas, lee el stock reservado y los pedidos `EN_REVISION`/`PENDIENTE` con el artículo; si hay alguno → 409 `PRODUCTOS_CON_RESERVAS` sin escribir. La baja ya **no** bloquea `ArticuloStock`.
- Exclusión: si gana el reservador, la baja espera su commit y ve el pedido; si gana la baja, el reservador ve `EstaEliminado` y falla.
- `liberar*`, `facturarPedido` y `crearVenta` solo escriben `ArticuloStock` y no forman ciclo.

**Amplía el alcance (comunicar a Albano):** (a) la baja individual (`DELETE /api/productos`, solo al desactivar) responde 409 con reservas o pedidos abiertos; (b) toca áreas de SPEC-STOCK-002 de forma **aditiva**: `src/lib/stock/disponible.ts` (función nueva y dos llamadas), `src/lib/pedidos/crearPedido.ts` (3 inserciones) y `src/lib/pedidos/vencimiento.ts` (1 inserción); sin tocar cantidades, redondeos ni precisión; su T07 debe conservar esas llamadas y los mocks de los tests.

**Residuales:** (1) la concurrencia **no está verificada**: `bajaArticulos.concurrent.test.ts` (`BAJA_RESERVAS_DB_TESTS=1`) está escrito y se corre en T19; (2) `crearCompra.ts` tomaba stock antes que `Articulo` (upsert de stock y luego `PrecioCosto`) y podía formar un ciclo con un reservador (mismo artículo) o con la baja (renglones desordenados): **confirmado y corregido (autorizado 23/12/2026)** con el cambio mínimo: una sentencia `Articulo ORDER BY Id FOR NO KEY UPDATE` (ids deduplicados y ascendentes) antes del loop de renglones, sin cambiar resultados contables (bloque 3b en `crearCompra.ts`; hereda `POST /api/compras`, la recepción B2B y quien llame a `crearCompra`); la concurrencia real queda para T19; (3) `precios/actualizar-masivo` (`route.ts` ~79, 129-157, 242) actualiza `Articulo` en el orden de un `findMany` sin `orderBy`: riesgo equivalente y menor, **sin tocar**; arreglo propuesto para Albano: `orderBy: { Id: "asc" }` (y no filtra `EstaEliminado`, fuera de alcance).

**Baja de rubro ya dado de baja (autorizado 23/12/2026):** si el rubro ya está dado de baja y tiene productos activos heredados, el mismo flujo los resuelve (mover o dar de baja) sin volver a dar de baja el rubro (`rubroYaDadoDeBaja`); sin activos sigue el 409 `YA_DADO_DE_BAJA`. UI: botón "Resolver productos" en `RubroCRUD` para rubros dados de baja, con `BajaRubroModal` en modo heredados.

### Pertenencia de rubros a cada comercio (para revisión de Antigravity)

- **Quién escribe `RubroCategoriaMarketplace`:** una sola ruta del proveedor (`PUT categorias`) y la reasignación del superadmin. No hay otro camino.
- **`TenantId` de la fila:** sale de la sesión, nunca del body.
- **`RubroId` de la fila:** se valida con `assertReferenciasDelTenant({ rubroId })` (`src/lib/tenant/pertenencia.ts:60`, que cuenta `Rubro` con `Id` y `TenantId` de la sesión) antes de escribir; un rubro ajeno da 400.
- **La reasignación** solo cambia `CategoriaMarketplaceId`: no puede mover una fila a otro comercio ni a otro rubro.
- **Unicidad:** `(TenantId, RubroId)` único; las FK a `Rubro` y a `CategoriaMarketplace` garantizan existencia.
- **Lectura:** el catálogo une `Publicacion.TenantId = Articulo.TenantId = RubroCategoria.TenantId` y `RubroCategoria.RubroId = Articulo.RubroId`; una fila inconsistente nunca coincide.
- **Por qué alcanza:** el esquema valida la pertenencia en la aplicación en todas sus tablas (no hay claves compuestas con `TenantId` en `schema.prisma`), el camino de escritura es único y está cubierto por tests de aislamiento con dos comercios.
- **Endurecimiento opcional, no adoptado:** una FK compuesta `(RubroId, TenantId) → Rubro(Id, TenantId)` exigiría `@@unique([Id, TenantId])` en `Rubro` y sería el primer caso del esquema. Si Antigravity lo pide, es un cambio chico y aditivo.

## Avisos y auditoría

Revisado lo que existe:

| Canal | Qué hay | Uso |
|---|---|---|
| Aviso interno | `Notificacion` y `notificarAdministradores()` (no lanza; admite `EntidadTipo/EntidadId` para deduplicar y `AccionUrl`) | **Se usa**: aprobación, rechazo (con motivo) y retiro (con motivo), con `AccionUrl = /portal-proveedor/perfil`. |
| Auditoría | `registrarAuditoria()` → `AuditoriaEmpleado` (visible en `/api/admin/auditoria`, con filtro por comercio) | **Se usa**: se suman `VERIFICAR_PROVEEDOR`, `RECHAZAR_VERIFICACION` y `QUITAR_VERIFICACION` a su unión de acciones (`QUITAR` con severidad `WARNING`). Se registra en el comercio del proveedor con el usuario superadmin y el motivo. |
| Correo | `sendEmail` (Resend; se omite sin `RESEND_API_KEY`) | **No se usa** en esta etapa. |
| WhatsApp | Solo enlaces `wa.me` armados en el cliente | **No se usa**. |

Todas las decisiones pasan por una única función `notificarDecisionVerificacion()`: sumar correo o WhatsApp mañana es agregar un canal ahí, sin construirlo ahora.

### Deduplicación y entrega de avisos

**Estado visible y aviso son cosas distintas.**

| | Qué es | Garantía |
|---|---|---|
| **Estado visible** (fuente de verdad) | Se calcula de los datos cada vez que se consulta: el aviso `SIN_CATEGORIA` de la lista de publicaciones, la marca "Categoría deshabilitada" en las categorías del proveedor, `EstadoVerificacion` en su perfil y el conteo de relaciones que apuntan a categorías deshabilitadas en el panel del superadmin. | Siempre exacto y consultable; no depende de que alguien haya leído nada. |
| **Aviso interno** (`Notificacion`) | Una fila por administrador, creada **después del commit**, que **nunca lanza**. | **Mejor esfuerzo.** Que se haya creado no prueba que alguien lo haya leído (`Leida`), y puede no crearse (error de base, comercio sin administradores activos). |

Por eso la acción del superadmin no dice "avisados" a ciegas: devuelve `{ rubrosAfectados, comerciosAfectados, comerciosAvisados, comerciosSinAviso }`, donde **avisado = se creó al menos una fila para ese comercio**, y la auditoría guarda los ids de los comercios sin aviso. Lo que la pantalla del superadmin muestra para actuar es el **pendiente** (relaciones sobre categorías deshabilitadas), que es exacto aunque un aviso se haya perdido. No hay reintentos ni cola: sería infraestructura especulativa; el estado visible cubre el caso.

**Deduplicación: por destinatario, no por comercio.**

- Clave: `(TenantId, UsuarioId, EntidadTipo = "CATEGORIA_MKT", EntidadId = categoriaId, Leida = false)`: si ese usuario ya tiene el aviso sin leer, no se crea otro.
- **Por qué por destinatario:** `notificarAdministradores` crea una fila por administrador y `Leida` es de cada fila. Con una verificación por comercio ("hay alguna sin leer en el comercio"), un administrador que ya la leyó haría que no se creara la de uno nuevo, y uno nuevo que entró después quedaría sin aviso. Por destinatario, cada uno recibe el suyo exactamente una vez mientras no lo lea, y si la categoría se deshabilita de nuevo después de leído, es un hecho nuevo y se avisa otra vez. El patrón de `check-subscriptions` deduplica por comercio porque su destinatario es un único comercio (el del superadmin).
- **Implementación mínima:** `notificarUsuarios` y `notificarAdministradores` reciben `opciones.deduplicar` (una consulta de los usuarios que ya tienen la fila sin leer) y devuelven `{ creadas, omitidas }` en vez de `void` (compatible con quien ignora el resultado). El que falla sigue sin lanzar.
- **No se deduplican** los avisos de verificación (aprobada, rechazada, retirada): cada decisión es un hecho distinto, con `EntidadTipo = "VERIFICACION"` y `EntidadId` = comercio. Su estado visible es `EstadoVerificacion` con su observación.
- No hay carrera que importe: dos deshabilitaciones de la misma categoría las serializa G, y un aviso duplicado por una carrera sería inofensivo.

## Datos (un solo cambio de schema)

| Cambio | Detalle |
|---|---|
| Enums | `EstadoVerificacion`, `PreciosPublicos`; `VisibilidadPublicacion += PUBLICA`. |
| `PerfilProveedor` | `EstadoVerificacion` (default `SIN_SOLICITAR`), `FechaSolicitudVerificacion`, `FechaVerificacion`, `VerificadoPorUsuarioId`, `ObservacionVerificacion` (`VarChar(500)`), `MostrarEnDirectorio` (default `false`), `PreciosPublicos` (default `OCULTOS`); índice `(EstadoVerificacion, MostrarEnDirectorio)`. |
| `CategoriaMarketplace` | Id, Nombre único, Orden, `EstaEliminado`. Sin `TenantId`. Con las 13 categorías de D8. |
| `RubroCategoriaMarketplace` | `TenantId`, `RubroId`, `CategoriaMarketplaceId`; único `(TenantId, RubroId)`; **FK** a `Rubro` (`onDelete: Cascade`, para poder borrar un rubro vacío; ver [Baja de un rubro con productos públicos](#baja-de-un-rubro-con-productos-públicos)) y a `CategoriaMarketplace` (`Restrict`) (la spec §5.1 las omite). |
| `PublicacionArticulo` | **Sin índice nuevo** (hallazgo 11). |

**Compatibilidad:** todo es aditivo con valores por defecto; ningún proveedor cambia de comportamiento. Postgres no permite usar un valor de enum recién agregado en la misma transacción: la migración solo lo agrega. Sin cantidades ni importes nuevos. La migración se **redacta** con `prisma migrate diff` (sin conectarse) y **no se aplica**.

## Permisos, seguridad y rendimiento

- Explorar, página y catálogo general: `GET_PERMISSIONS.MARKETPLACE` + `tipoComercio: "TIENDA"` (R6: 403 a un proveedor).
- Perfil y pedir verificación: administrador del comercio + `tipoComercio: "PROVEEDOR"`. Categorías del proveedor: `publicaciones:get/set`. Verificación y categorías comunes: solo superadmin.
- R7 en las rutas nuevas: tope 100, búsqueda de al menos 2 caracteres (400 si trae 1); `/catalogo` no cambia.
- **Límite de uso (A4):** 120 por minuto por usuario, con una clave compartida (`exploracionMarketplace`) en `LIMITES_API` y `assertDentroDelLimite`, solo en `GET /api/marketplace/proveedores` y `GET /api/marketplace/productos`; 429 con mensaje claro. Justificación en [Decisiones resueltas](#decisiones-resueltas-a1a5-agustín-22122026).
- Consultas paginadas en la base, `select` explícitos y `count` + `findMany` en paralelo. Sin `pg_trgm` salvo que se mida lentitud y se pregunte.
- Cada decisión de verificación guarda quién y cuándo, y deja auditoría.

## Flujos

1. **Proveedor:** completa el perfil → ve "Falta: …" → "Pedir verificación" → activa "Aparecer en el directorio" → elige el modo de precios → relaciona rubros con categorías → marca publicaciones `PUBLICA`.
2. **Superadmin:** filtro "Pendientes de verificación" → ficha con perfil y botones "Ver constancia en ARCA" y "Copiar CUIT" → verifica, rechaza (motivo visible al proveedor) o quita (motivo obligatorio).
3. **Tienda:** inicio → *Explorar proveedores* (filtros: texto, categoría, "Entregan en mi zona", deshabilitado sin localidad con el aviso de cómo cargarla) → página del proveedor → "Solicitar ser cliente" (flujo existente) → catálogo general.

## Entorno y pruebas seguras

**Verificado por código (sin ejecutar nada):**

- La suite unitaria de Vitest **no usa la base por diseño**: `include` solo `src/**/*.test.ts(x)`, y los tests de API mockean `@/DB/prisma` y `getAuthContext`.
- Las **tres** suites que sí usan Prisma real se **saltean solas** salvo que exista la variable que las activa: `caja.concurrent.test.ts` (`CAJA_DB_TESTS=1`), `fiscal.concurrent.test.ts` (`FISC_DB_TESTS=1`) y `pedidos.concurrent.test.ts` (`PEDIDOS_DB_TESTS=1`). Esas variables **no** están definidas en `.env`, `.env.e2e` ni en el entorno de la sesión (comprobé solo los nombres, no los valores).
- `movimientos.test.ts` importa el tipo de Prisma, no el cliente. El único test con Supabase (`auth/login/route.test.ts`) lo mockea. Los `localhost:3000` de los tests de rutas son URLs de `NextRequest`, no conexiones.
- **Riesgo residual:** `PrismaClient` se crea sin leer `.env` desde el código, pero el cliente de Prisma puede cargar `.env` por su cuenta si falta `DATABASE_URL`. Por eso **se fuerza siempre una URL local falsa** (lo mismo que hice en las corridas del 22/12).
- **No se ejecutan E2E** (Playwright puede reutilizar un servidor en el puerto 3000 y el setup crea comercios) **ni** los tests `*.concurrent` ni cualquier prueba con base.

**Protocolo de ejecución** (PowerShell, antes de cualquier `vitest`):

```powershell
$env:DATABASE_URL="postgresql://test:test@localhost:5432/test"; $env:DIRECT_URL=$env:DATABASE_URL
Remove-Item Env:CAJA_DB_TESTS,Env:FISC_DB_TESTS,Env:PEDIDOS_DB_TESTS -ErrorAction SilentlyContinue
```

**Suite completa (cierre):** `pnpm test` con ese protocolo, `npx tsc --noEmit` y `npx eslint src --quiet`. **No** está demostrada la causa de los fallos de la suite completa del 22/12 (tests de interfaz de `Sidebar` y `BuscarProveedorModal`, más `productos/[id]/page`, que pasan aislados); hasta entonces **no se declara la suite aprobada**. Hipótesis a probar al cierre, sin asumirla: correr con menos paralelismo (`--maxWorkers=2`) y comparar. Si persisten, se reportan aparte; no se amplía el alcance de esta spec para corregir pruebas ajenas.

**Pruebas focalizadas por tarea** (propuesta; las tareas se definen en `task.md` y cada una toca unos 5 archivos). Todas con el protocolo de arriba:

| Tarea (tentativa) | Comando de verificación |
|---|---|
| Schema y migración redactada | `npx prisma validate`; `npx prisma generate`; `npx tsc --noEmit` |
| `directorio.ts` y transiciones | `npx vitest run src/lib/marketplace/directorio.test.ts` |
| Corregir `SOLO_CLIENTES` y `PUBLICA` | `npx vitest run src/lib/validations/publicacion.schema.test.ts src/lib/pedidos/carrito.test.ts src/lib/marketplace/catalogo.test.ts` |
| Publicaciones, productos y categorías (proveedor) | `npx vitest run src/app/api/portal-proveedor/publicaciones src/app/api/portal-proveedor/categorias src/app/api/productos` |
| Perfil, verificación, avisos y auditoría | `npx vitest run src/app/api/portal-proveedor/perfil src/lib/proveedor src/lib/auditoria src/lib/notificaciones` |
| Superadmin (verificación y categorías) | `npx vitest run src/app/api/admin` |
| Catálogo general y rutas de la tienda | `npx vitest run src/lib/marketplace src/app/api/marketplace` |
| Pantallas | `npx vitest run src/components/marketplace src/components/portal-proveedor "src/app/(dashboard)/compras" "src/app/(dashboard)/portal-proveedor"` |
| Guardas de rutas (en cada tarea que suma rutas) | `npx vitest run src/app/api/permisos-rutas.test.ts src/app/api/tipo-comercio-rutas.test.ts` |

## Estrategia de pruebas

- **Unitarios (`directorio.test.ts`):** R1 con cada combinación negativa; D2; zona con sucursal con localidad, sin localidad o `sucursalId = 0` con localidad del comercio, y sin ninguna; orden; transiciones; bloqueo (F2).
- **`catalogo.test.ts`:** **R3 con claves anidadas** para no clientes — `Object.keys(item)`, `Object.keys(item.stock)` igual a `["texto", "tipo"]`, `proveedor` y `unidadVenta` — y `JSON.stringify` sin precio ni cantidad con `OCULTOS`, y solo `precioReferencia` con `LISTA_POR_DEFECTO`; cliente `APROBADO` y `SUSPENDIDO` sin cambios (R4); `BLOQUEADO` excluido.
- **Regresión de `PUBLICA`** en `carrito.test.ts` y `catalogo.test.ts`: un cliente la ve y la pide.
- **API:** cada ruta con permisos, superadmin, R5, R6 y R7; **dos proveedores (visible y no visible) y dos tiendas (cliente y no cliente)**; aislamiento en `categorias`; doble envío de verificación (`updateMany` condicional, con Prisma mockeado); `proveedores/[id]` con las condiciones de D11 y sin campos internos (`DepositoPedidosId`, listas).
- **Categorías (A1, A2, F3):** hacer pública con rubro sin categoría (400 con la acción); cambio de rubro de una publicación `PUBLICA`; quitar la categoría de un rubro con publicaciones públicas (409 con la cantidad) y con cero (permitido); reemplazar por una deshabilitada (400); reasignación del superadmin **atómica** (todo o nada con `$transaction` simulada: si falla la actualización de relaciones, no queda deshabilitada), con el reemplazo validado dentro de la transacción, `bloquearClave` tomado y cantidades informadas; deshabilitar sin reemplazo avisa **una vez** por comercio (deduplicado) y después del commit; rehabilitar no toca relaciones; guarda de lectura (sin categoría válida no se ve para quien explora; los clientes sí lo ven); categoría ajena de otro comercio; límite de uso 429 en las dos rutas y no en `/catalogo`.
- **Locks y concurrencia (R2):** el orden G→T en cada operación (con los mocks de `bloquearClave` / `bloquearClaveCompartida` se verifica la secuencia de llamadas y que `configurarTimeoutLocks` va primero); `55P03` → 409 con el mensaje claro; un masivo `PUBLICA` con un rubro sin categoría se rechaza **entero** y sin escrituras parciales; los escenarios de la tabla de concurrencia que se pueden simular con la transacción simulada. Las carreras reales contra Postgres (como `pedidos.concurrent.test.ts`, que se saltea sola) **no se corren** sin base propia: quedan escritas como `categorias.concurrent.test.ts`, con su variable de activación, para T19.
- **Baja de rubro con productos públicos (R1):** el intento directo (`DELETE` y `PATCH`) responde 409 con la cantidad y ejemplos, sin cambiar nada; sin públicos, como hoy; una tienda no se ve afectada; las resoluciones (mover —con o sin pasar a solo clientes— y dar de baja) se aplican **todo o nada** junto con la baja del rubro (si falla una escritura, no queda nada a medias); `cantidadConfirmada` distinta de la real da 409; destino sin categoría válida, deshabilitado, ajeno o igual al origen da 400; dos bajas simultáneas: la segunda recibe 409; cada resolución deja intactos ventas, comprobantes, stock y reservas (el test verifica que **no** se escribe en esas tablas) y los artículos no públicos del rubro; con `publicaciones:set` ausente, `SOLO_CLIENTES` da 403; el borrado definitivo de un rubro vacío con relación a categoría funciona (cascada); un cliente sigue viendo y pidiendo lo que quedó público.
- **Avisos (R3):** deduplicación **por destinatario** (dos administradores, uno ya con el aviso sin leer: solo el otro recibe uno nuevo); tras leerlo, una nueva deshabilitación vuelve a avisar; error al crear no lanza ni revierte; un comercio sin administradores aparece en `comerciosSinAviso`; las decisiones de verificación no se deduplican.
- **Componentes:** pestañas, filtro de zona deshabilitado con aviso, bloque del perfil, categorías, ficha del superadmin (las tres acciones y "Copiar CUIT"; abrir la constancia no cambia el estado), tarjeta de no cliente.
- **E2E (a futuro, solo con base aislada y autorización):** fase 14 con verificación, aparición y solicitud de una tercera tienda; suite completa al cerrar.

## Orden y puntos de control

Las tareas, sus dependencias, archivos y pruebas están en [task.md](task.md), en tres tandas con validación del líder al final de cada una. Quién puede avanzar y quién espera (carrito.ts, base propia, comunicación a Albano) está en la sección "Compuertas" de ese documento.

## Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| `PUBLICA` rompe pedidos y catálogo de clientes | Inventario completo, corrección antes de exponer el valor en la UI y regresión. |
| El radio del formulario pisa `PUBLICA` con `SOLO_CLIENTES` al editar | Tercera opción en el formulario y test del componente. |
| Fuga de precios o stock a no clientes | Test R3 anidado; precios ocultos por defecto; stock binario. |
| Proveedor no verificado visible por una ruta olvidada | R1 en un módulo; test que recorre las rutas con un proveedor no visible. |
| Solape en `carrito.ts` con SPEC-STOCK-002 | Tocar solo la línea de visibilidad, después de coordinar el orden; no reimplementar redondeos. |
| Migración sobre base compartida (DEV y E2E apuntan al mismo proyecto) | Solo redactar; aplicar con aviso y autorización; nunca reset. |
| Tests de interfaz inestables en la suite completa | Pruebas focalizadas por tarea; causa sin demostrar; se reporta, no se oculta. |
| Interbloqueo o espera larga en las operaciones de categorías | Dos claves con orden fijo G→T, sin mejora de compartido a exclusivo, `lock_timeout` de 5 s y 409 claro; el superadmin usa solo G. |
| Aviso perdido o no leído | El estado visible es la fuente de verdad y el superadmin ve los pendientes; el aviso es de mejor esfuerzo y la acción informa cuántos comercios quedaron sin aviso. |
| Búsqueda lenta | Paginado y `select` mínimos; `pg_trgm` solo tras medir y preguntar. |
| URL de la constancia de ARCA cambia o tiene captcha | Verificarla al implementar; si no admite el CUIT por parámetro, botón al sitio más "Copiar CUIT". |

## Decisiones resueltas (A1–A5, Agustín, 22/12/2026)

| # | Resolución | Dónde está en el plan |
|---|---|---|
| A1 | Opción combinada: ver el alcance, reemplazo opcional que reasigna los rubros, aviso si no hay reemplazo, sin categoría válida no se ve para quien explora, clientes sin cambios, reaparece al asignar | [Categorías](#categorías-del-marketplace) |
| A2 | Reemplazar por otra habilitada; no dejar un rubro sin categoría si tiene publicaciones públicas; mensaje con la forma de resolverlo | [Categorías](#categorías-del-marketplace) |
| A3 | **Artículo publicado** (D2) = publicación no quitada, de un artículo no dado de baja y con visibilidad distinta de `PAUSADA`. No exige `PUBLICA` ni precio. Sin ambigüedad real que consultar: ver abajo | [Arquitectura §5](#arquitectura) |
| A4 | **Límite de uso** en las dos rutas nuevas de lista: 120 por minuto por usuario, clave compartida | [Permisos](#permisos-seguridad-y-rendimiento) |
| A5 | Pestañas "Mis proveedores" y "Explorar proveedores" | F1 |
| R1 | **Baja de un rubro con productos públicos**: el intento se detiene con 409 y un diálogo ofrece mover (todos o algunos), dar de baja el resto o todos, o cancelar; todo o nada, con locks y cantidad confirmada | [Baja de un rubro con productos públicos](#baja-de-un-rubro-con-productos-públicos) |
| R2 | **Locks, orden y timeouts**: claves G y T, siempre G→T, `configurarTimeoutLocks` y 409 si se vence | [Locks](#locks-transacciones-y-timeouts) |
| R3 | **Avisos**: deduplicación por destinatario; el estado visible es la fuente de verdad y el aviso es de mejor esfuerzo | [Deduplicación y entrega](#deduplicación-y-entrega-de-avisos) |

**A3, evidencia.** La spec D2 dice "al menos un artículo publicado". El código ya define "quitada" (`PublicacionArticulo.EstaEliminado`, que la lista muestra como `quitada`, `publicaciones/route.ts:217`), "dado de baja" (`Articulo.EstaEliminado`, aviso `DADO_DE_BAJA` en `publicacion.ts`) y "pausada" (`PAUSADA`, que la lista ya muestra como "Pausada"). Una publicación quitada, de un artículo dado de baja o pausada no se ofrece a nadie, así que no puede acreditar un catálogo. `SIN_PRECIO` y `SIN_LISTAS` son avisos de la lista, no estados: no se usan para decidir (así el proveedor no queda bloqueado por un precio faltante en una sola lista). Sin ambigüedad funcional que justifique consultarte.

**A4, justificación.** `LIMITES_API` documenta que "las lecturas (GET) no se limitan: hay pantallas que consultan cada pocos segundos"; la única excepción previa es `busquedaCuit` (20 por minuto) porque busca por un dato exacto. Acá el riesgo es barrer el directorio entero. Una persona que escribe en el buscador (con espera de unos 300 ms), cambia filtros y pagina no pasa de 20 a 30 consultas por minuto, así que **120 por minuto** (el mismo número que `escrituraUsuario`) casi nunca se nota y frena a un script. Se aplica a `GET /api/marketplace/proveedores` y a `GET /api/marketplace/productos`, con una sola clave compartida (`exploracionMarketplace`) para que no se pueda duplicar el tope usando las dos. **No** se aplica a `proveedores/[id]`, a `/catalogo` ni a `proveedores/buscar` (que ya tiene el suyo). Al excederse: 429 con "Demasiadas búsquedas, esperá unos segundos"; la pantalla lo muestra sin vaciar la lista que ya tenía.

## Decisiones finales del 23/12/2026 (Agustín, con Antigravity)

1. **Entrega fuera de zona:** en la configuración de reparto, una opción explícita: *en el día* (0), *plazo estimado de 1 a 60 días* o *sin plazo estimado* (null). Para pedir la verificación cuentan "en el día" y 1–60; "sin plazo" no cuenta por sí solo (queda la alternativa de tener una zona). **Corrección (23/12/2026):** la validación anterior solo demuestra qué aceptaba ese camino de la aplicación (null o 1–60), **no qué hay en la base**: un 0 pudo entrar por otro camino (carga directa, script, dato anterior). `fechaEntrega.ts` ya trataba 0 como el mismo día, pero eso era una tolerancia del cálculo, no una elección del proveedor. **Tratamiento compatible:** el código no infiere nada; un 0 guardado se lee como "en el día" porque así lo define ahora el contrato. Para no atribuirle al proveedor una elección que quizá no hizo, en T19 (entorno coordinado, solo lectura) se cuenta cuántos perfiles tienen `DiasEntregaFueraZona = 0`; si hay, se listan con Albano y, **si se aprueba**, se pasan a `null` ("sin plazo estimado") para que el proveedor elija explícitamente. No se consulta la base antes de coordinar el entorno. Se amplía la spec de reparto (SPEC-PROV-007) y D2.
2. **Retiro de la verificación:** se conserva "Aparecer en el directorio" (R1 igual lo oculta); al recuperar la verificación vuelve solo. La trazabilidad no se pisa: el retiro conserva las fechas y el actor de la última verificación; el quién, cuándo y por qué quedan en la auditoría y en la observación.
3. **Filtro por categoría:** muestra proveedores con al menos un producto `PUBLICA` vigente de esa categoría (y R1). El listado sin filtro no cambia.
4. **Producto público sin precio de referencia:** se muestra con "Precio no disponible", sin inventar precio ni exponer listas. **Aclarado el 24/12/2026 (spec 1.3.0):** vale cuando el proveedor permite precios de referencia; con precios ocultos se muestra "Pedí ser cliente para ver precios".
5. **Baja de rubro:** mover (todos o por selección, con cambio opcional de visibilidad a solo clientes) o dar de baja; ver [la sección](#baja-de-un-rubro-con-productos-públicos).
6. **Configuración vigente** en `perfil.ts`: la no eliminada con `Id desc` (corregido, ver `task.md`).
7. **G3:** Albano dejó el comportamiento a nuestro criterio; los cambios se comunican y se incorporan a la documentación **en el cierre**, así que T06, T07, T07B y T10 se implementan ya (sin push).

## Comunicar a Albano

Antes de modificar nada de la spec ni de tocar su código. Se separa lo que **cambia el texto de la spec** de lo que **la completa**.

**Se aparta del texto de la spec (hay que actualizarla si él lo acepta):**

1. **Índice de §5.1:** no se crea `(Visibilidad, TenantId)`; se reutiliza `(TenantId, Visibilidad, EstaEliminado)`.
2. **Pestañas y nombre:** la URL de D9 se conserva, pero la pantalla pasa a dos pestañas y la segunda se llama "Explorar proveedores" (la spec lo llama "Directorio").

**Completa la spec (no la contradice):**

3. **D8, categorías:** (a) reasignación al deshabilitar una categoría, con vista previa del alcance y aviso a los proveedores si no hay reemplazo; (b) un rubro con publicaciones públicas no puede quedar sin categoría; (c) cambiar el rubro de una publicación `PUBLICA` exige categoría válida en el rubro nuevo; (d) sin categoría válida, el producto no se ve para quien explora, pero los clientes lo siguen viendo. Los locks y la deduplicación por destinatario son técnicos. La spec solo dice "para publicar en `PUBLICA`, el rubro tiene que tener categoría".
4. **D2:** definición de "artículo publicado" (A3).
5. **D3:** avisos internos y auditoría de verificar, rechazar y quitar; la spec no los menciona.
6. **R7:** límite de uso de 120 por minuto en las dos rutas nuevas de lista (A4).
7. **§5.1:** las FK de `RubroCategoriaMarketplace` a `Rubro` y a `CategoriaMarketplace`.
8. **Baja de un rubro con productos públicos (amplía el alcance de §3):** el flujo y la ruta `portal-proveedor/rubros/baja`; que `PATCH` y `DELETE` de `/api/rubros` respondan 409 a un proveedor con productos públicos (cambia una ruta general); las opciones nuevas de entrega fuera de zona (amplía SPEC-PROV-007 y D2); que la opción de dar de baja productos alcance a **todos** los activos del rubro (públicos y solo para clientes), y la validación de reservas, que la baja individual de hoy no tiene.
9. **§9:** faltan en la estructura de archivos `carrito.ts`, `productos/route.ts` (cambio de rubro), `rubros/route.ts`, los componentes de publicaciones, `publicacion.ts` y `registrarAuditoria.ts`. Es un agregado de archivos, no de reglas.

**Coordinación (no son cambios de spec):**

10. **`carrito.ts`:** acordar el orden con SPEC-STOCK-002 (líneas 168 y 516) y confirmar el estado de su T07.
11. **Ventana y base** para la futura migración y los E2E.

Ninguno cambia una regla aprobada (R1 a R7, D1 a D13).

## Condiciones de habilitación

- **Plan:** aprobación de Agustín (y revisión de Antigravity si la pide). Después, `task.md`, también aprobado.
- **Migración:** se redacta después de tener en el árbol la de SPEC-STOCK-002 (ya está) y **no se aplica** sin que Albano la autorice y sin verificar inequívocamente el destino, aislado y propio. Comando que indicó Albano para base propia: `node --env-file=.env node_modules/prisma/build/index.js migrate deploy`; **no ejecutarlo** sin esa verificación.
- **Pruebas con base y E2E:** solo con aviso, autorización y una base que no sea la compartida.
- **`carrito.ts`:** después de la coordinación.

## Criterios de aceptación

Los 13 escenarios de la spec §6, más: (1) un cliente con una publicación `PUBLICA` la sigue viendo y pidiendo; (2) un proveedor que bloqueó a una tienda no aparece en explorar ni en el catálogo general de esa tienda, y sus pedidos históricos siguen visibles; (3) la respuesta a un no cliente cumple el test de claves anidadas; (4) hacer pública una publicación o cambiar su rubro sin categoría válida da 400 con la forma de completarlo, y no afecta a los clientes; (5) sin localidad, se puede explorar y el filtro de zona queda deshabilitado con aviso; (6) verificar, rechazar y quitar avisan al proveedor y dejan auditoría; (7) abrir la constancia de ARCA no cambia el estado; (8) `pnpm test` (con el protocolo), `tsc` y `eslint` limpios al cierre, con los tests inestables reportados si persisten.

## Límites de la implementación

No incluye: seguir y comunicados, promociones, registro público, posiciones pagas, verificación automática ni envíos de correo o WhatsApp, ni cambios en la pantalla de ventas, el stock o la recepción de Albano. Sin limpiezas ajenas. Las specs 18 y 13 no se planifican acá y **no dependen de esta**; la 15 y la 16 sí se apoyan en ella. La SPEC 13 sigue bloqueada hasta que Albano confirme lo de entregas y recepción.
