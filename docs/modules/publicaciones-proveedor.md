# Módulo: publicaciones del proveedor y catálogo para sus clientes

> **Spec:** [SPEC-PROV-004](../../Specs/portal-proveedores/publicaciones-proveedor/spec.md) (v1.2.3), cerrada el 15/12/2026. Es la spec 7 del [Portal de Proveedores](../../Specs/portal-proveedores/README.md).

El **proveedor** publica para sus clientes artículos que ya tiene en Artículos, sin cargar un catálogo aparte. La **tienda vinculada** ([vinculos-comerciales.md](vinculos-comerciales.md)) ve esas publicaciones en **Marketplace** con:

- **su** precio,
- la unidad de venta ("Caja x 12"), el mínimo y el múltiplo,
- el stock del depósito de pedidos.

Es la vidriera. Desde la spec 8 ([pedidos-b2b.md](pedidos-b2b.md), 16/12/2026) cada tarjeta tiene "Agregar" al carrito y el stock que se ve ya descuenta lo reservado por pedidos.

## 1. Reglas de negocio

1. **La publicación no copia el artículo** (D1). `PublicacionArticulo` guarda solo la configuración de venta. La descripción, la foto, la marca, el rubro, el IVA y el precio se leen siempre del artículo y de sus listas. Hay una publicación por artículo (`ArticuloId` único).
2. **Qué se puede publicar** (R4, Q2): artículos del comercio, activos, por unidad y que no son combos. Las rutas responden con un texto según el motivo:
   - un artículo por peso o un combo: "Por ahora solo se publican artículos por unidad";
   - un artículo dado de baja: "El artículo está dado de baja";
   - un artículo de otro comercio o que no existe: "El artículo no existe".

   Si el artículo se da de baja después, la publicación deja de verse sola y el proveedor la ve con un aviso.
3. **Unidad de venta** (D3): el artículo del proveedor **es** la unidad que vende (la caja). La publicación guarda:
   - el nombre (`NombreUnidadVenta`, por defecto "Unidad");
   - cuántas unidades trae (`UnidadesPorBulto`).

   El catálogo muestra "Caja x 12", el precio de la caja y el precio por unidad.
4. **Mínimo y múltiplo** (D4, R5): son enteros de 1 a 100.000, y el mínimo tiene que ser múltiplo del múltiplo ("La cantidad mínima tiene que ser múltiplo de 2"). El nombre de la unidad lleva de 1 a 30 caracteres. La tarjeta arranca la cantidad en el mínimo y avanza de a múltiplo; el carrito y el envío los controlan en el servidor (spec 8, "Se vende de a 2 cajas").
5. **Visibilidad** (D2): `SOLO_CLIENTES` o `PAUSADA`. Una publicación pausada no se ve y conserva la configuración. "Quitar" es la baja lógica (`EstaEliminado`). Volver a publicar reutiliza la fila y renueva la fecha de publicación. `PUBLICA` (spec 14) la suma: ver [directorio-verificacion.md](directorio-verificacion.md).
6. **Quién ve el catálogo** (D7, D17):
   - Lo ve la tienda con vínculo `APROBADO` o `SUSPENDIDO`. Un vínculo suspendido muestra el catálogo con el aviso "Podés ver el catálogo y pedir: tus pedidos van a revisión del proveedor antes de reservar" (decisión de Albano del 16/12/2026, spec 8: con el vínculo suspendido el pedido entra en revisión, `VINCULO_SUSPENDIDO`).
   - Con el vínculo en cualquier otro estado, la tienda no ve nada y la página del proveedor responde 404.
   - Si el proveedor tiene la suscripción bloqueada o el comercio desactivado, no aporta artículos al catálogo. En el filtro figura "(no disponible por ahora)" y su página dice "El proveedor no está disponible por ahora".
7. **Precio de cada tienda** (D6, D12):
   - **Qué lista se usa:**
     - la lista del cliente asociado al vínculo;
     - si no tiene, o está dada de baja, la lista **por defecto** del proveedor;
     - si no hay ninguna por defecto, la primera lista no eliminada por nombre (como el POS).
   - **Sin precio en esa lista,** el artículo **no aparece** para esa tienda.
   - **Sin ninguna lista,** el proveedor no muestra nada.
   - **IVA:** el precio se muestra con IVA. A la tienda Responsable Inscripta también se le muestra sin IVA (Q5).
8. **Stock que ve la tienda** (D5, D13, `STOCK-1`, `STOCK-11`): el disponible del **depósito de pedidos** (`PerfilProveedor.DepositoPedidosId`), nunca la suma de sucursales. Desde la spec 8 es `Stock − CantidadReservada` de su `ArticuloStock` (R6): `disponibleEnDeposito` delega en `disponible()` de `src/lib/stock/disponible.ts`, el único lugar de la cuenta; la spec 19 le va a restar lo que está en la calle. Lo reservado por los pedidos de otras tiendas no se ofrece.
   - **`RANGO`** (por defecto) muestra uno de tres textos:
     - "Sin stock" cuando el disponible es 0 o menos, y gana sobre el resto;
     - "Pocas unidades" hasta el stock mínimo del depósito o, si no tiene, el del artículo. Con un mínimo en 0, nunca aparece;
     - "Disponible" en los demás casos.
   - **`EXACTO`** muestra unidades enteras hacia abajo ("38 cajas").
   - Un artículo que no descuenta stock figura siempre "Disponible", sin cantidad.
9. **Lista cerrada de campos** (D8, R1, `TIENDA-1`): todo lo que ve la tienda sale de `src/lib/marketplace/catalogo.ts`, con `select` explícitos. La respuesta trae descripción, descripción larga, foto, código de barras, marca, rubro, alícuota, unidad, mínimo, múltiplo, precio, precio por unidad, precio sin IVA, stock y, desde la spec 8, `articuloId` (el artículo del proveedor, que es lo que va al carrito): 17 claves. **Nunca** trae costo, ubicación, otras listas ni stock de otras sucursales. Un test fija las claves exactas y la fase E2E lo vuelve a comprobar.
10. **Avisos del proveedor** (D15):
    - "Sin precio en la lista X", por cada lista que se controla: la lista por defecto y las de los clientes con vínculo `APROBADO` o `SUSPENDIDO`;
    - "Artículo dado de baja";
    - "Por ahora solo se publican artículos por unidad", si el artículo cambió después de publicarse;
    - "No tenés listas de precios".

    El filtro "Con avisos" los busca en la base.
11. **Publicar no cambia nada más** (R8): artículos, precios y stock quedan como estaban; el POS no cambia.

## 2. Datos (Prisma)

| Modelo | Campos |
|---|---|
| `PublicacionArticulo` | `TenantId` (el proveedor), `ArticuloId` (único), `Visibilidad` (`SOLO_CLIENTES` o `PAUSADA`), `NombreUnidadVenta`, `UnidadesPorBulto`, `CantidadMinima`, `MultiploVenta`, `MostrarStock` (`EXACTO` o `RANGO`), `PermitePedirSinStock` (con él, un pedido que supera el disponible reserva lo que hay y el resto queda "a reponer", spec 8), `DescripcionLarga?` (si está vacía se muestra `Articulo.Detalle`), `FechaPublicacion`, `FechaActualizacion`, `EstaEliminado`. Índice `[TenantId, Visibilidad, EstaEliminado]` |

Migración `20261215140000_publicaciones` (aditiva). Las FK a `Tenant` y `Articulo` son `RESTRICT`.

## 3. Código

| Archivo | Qué |
|---|---|
| `src/lib/marketplace/publicacion.ts` | Qué se puede publicar, validación de cantidades, avisos y `listaParaCliente()` (D12) |
| `src/lib/marketplace/stock.ts` | `disponibleEnDeposito()`, `estadoStock()`, `textoStock()` y el plural de la unidad ("Caja" → "cajas", "Unidad" → "unidades") |
| `src/lib/marketplace/importes.ts` | Precio por unidad, precio sin IVA y "es Responsable Inscripto" |
| `src/lib/marketplace/catalogo.ts` | `proveedoresVisibles()` y `armarCatalogo()`: el **único** lector de la tienda. No se re-exporta desde `index.ts`, para que la interfaz no arrastre Prisma |
| `src/lib/marketplace/precioTienda.ts` | Desde la spec 8: la lista y el precio de cada tienda (`resolverListaCliente()`, `preciosDeLista()`, `precioDeFila()`), compartidos por el catálogo y el carrito, así el pedido cobra el mismo precio que se ve |
| `src/lib/validations/publicacion.schema.ts` | Zod de las rutas (cuerpos `.strict()`) |

## 4. API

Todas en [API.md](../API.md):

- **`/api/portal-proveedor/publicaciones`** (proveedor, `publicaciones:*`):
  - GET: paginado, con avisos y filtro "Con avisos";
  - POST: publica varios a la vez y responde `{ publicadas, republicadas, yaPublicadas, rechazadas }`;
  - PATCH: edita una publicación o hace una acción masiva;
  - DELETE: quita una publicación o la vuelve a publicar.
- **`/api/marketplace/catalogo`** (tienda, `marketplace:get`): el catálogo paginado, ordenado A-Z o "Más nuevos" (D14), con los filtros disponibles.
- **`/api/marketplace/proveedores/[id]`** (tienda, `marketplace:get`): el perfil público y el estado del vínculo. Responde 404 si no hay vínculo visible.

## 5. Pantallas

| Ruta | Para | Qué hace |
|---|---|---|
| `/portal-proveedor/publicaciones` ("Publicaciones") | Proveedor, `publicaciones:page` | **Tabla:** foto, unidad, mínimo y múltiplo, visibilidad, disponible, precio y avisos.<br>**Filtros:** "Con avisos" y "Mostrar quitadas".<br>**"Publicar artículos":** buscar, elegir varios y aplicarles una configuración común.<br>**Edición:** con vista previa de la tarjeta.<br>**Acciones masivas:** pausar, reanudar, mínimo y múltiplo, unidad y quitar. |
| `/productos` (Artículos) | Proveedor con `publicaciones:set` | Acción masiva "Publicar para clientes" |
| `/compras/marketplace` ("Marketplace") | Tienda, `marketplace:page` | Catálogo de todos sus proveedores:<br>• buscador y orden;<br>• filtros de proveedor, marca y rubro;<br>• tarjetas con precio de la caja, por unidad y sin IVA si es RI, mínimo y stock;<br>• desde la spec 8, cantidad y **"Agregar"** al carrito en cada tarjeta ("En tu carrito: N") y el ícono **Carrito**.<br>Sin proveedores: "Todavía no tenés proveedores en PuntoX…" |
| `/compras/marketplace/proveedores/[id]` | Tienda | **Perfil:** logo, nombre, descripción y localidad.<br>**Estado:** "Vinculado" o "Suspendido: {motivo}".<br>**Catálogo:** el de ese proveedor.<br>Se llega con "Ver catálogo" desde Mis proveedores. |

El carrito, "Mis pedidos" y la bandeja del proveedor están en [pedidos-b2b.md](pedidos-b2b.md).

## 6. Tests

- **Unitarios:**
  - `src/lib/marketplace/*.test.ts`: lista cerrada de campos, dos proveedores y dos tiendas, listas, estados, suscripción, stock e IVA;
  - `publicacion.schema.test.ts`;
  - las rutas de `portal-proveedor/publicaciones` y `marketplace/{catalogo,proveedores/[id]}`;
  - `permisos-rutas.test.ts`;
  - los componentes de `src/components/portal-proveedor/publicaciones` y `src/components/marketplace`.
- **E2E:** fase 14, pasos 14.11 a 14.14 (`e2e/journey/13-portal-proveedores.spec.ts`):
  1. el proveedor publica dos artículos ("Caja x 12", mínimo 2);
  2. la tienda los ve con su precio, y el JSON trae solo las claves permitidas;
  3. el proveedor pausa uno y la tienda deja de verlo;
  4. la página del proveedor muestra su catálogo.

## 7. Limitaciones y pendientes

- **Sin orden por precio** (D14): cada proveedor le da a la tienda una lista distinta.
- **Sin artículos por peso ni combos** (Q2).
- **Visibilidad pública y directorio:** spec 14.
- **"Publicar artículos"** busca con `/api/productos`, así que el usuario necesita además `productos:get`.
- **La vista previa** no muestra "Pocas unidades", porque la fila del proveedor no trae el stock mínimo.
- **Marcas y rubros** son de cada comercio: dos proveedores con la misma marca aparecen como dos opciones del filtro.
