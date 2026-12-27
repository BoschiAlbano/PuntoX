# Módulo: promociones del proveedor

Spec [SPEC-PROV-013](../../Specs/portal-proveedores/promociones-proveedor/spec.md) · [plan](../../Specs/portal-proveedores/promociones-proveedor/plan.md) · [tareas](../../Specs/portal-proveedores/promociones-proveedor/task.md)

> **Estado (27/12/2026):** implementado. Migración `20261227120000_promociones_proveedor` aplicada en la base de prueba el 27/12/2026.

## 1. Reglas de negocio

- **Dos tipos:** un porcentaje (1 a 90) sobre hasta 200 artículos, o un precio especial por artículo.
- **Vigencia:** por día, en hora Argentina, desde las 00:00 del primero hasta las 23:59 del último. Puede empezar hasta 90 días para adelante.
- **Para quién:** todos los clientes, o los de algunas zonas, localidades o listas. La zona sale de la sucursal del vínculo, no de la que se elige en el carrito. Quien no es cliente ve solo las de todos los clientes.
- **Una sola rebaja:** entre las promociones vigentes y la promoción por cantidad del artículo, gana el menor precio. No se suman, y el precio nunca sube.
- **Topes:** por pedido (por artículo) y total (entre todos los artículos de la promoción). Lo que pasa el tope va a precio de lista, o con la promoción por cantidad si el total pedido la alcanza. En ese caso el artículo se guarda en **dos renglones**.
- **Unidades usadas:** se suman al enviar el pedido, también sin tope. Vuelven al cancelar, rechazar o anular; facturar menos no las devuelve.
- **El total subió:** si es mayor que el que mostraba el carrito, el pedido no se crea (409 `PRECIOS_CAMBIARON`) y la tienda revisa.
- **El pedido conserva su precio** aunque la promoción termine, se pause o cambie. La factura lo respeta. Lo que se agrega en la caja va a la lista del cliente.
- **Estados** (se calculan, no se guardan): programada, vigente, agotada, pausada y terminada. Ya empezada, solo cambian el último día, los topes y el aviso. Con pedidos no se puede borrar.
- **Pausar** corta en el momento; **Terminar hoy** la deja vigente hasta las 23:59.
- **Aviso a los seguidores:** un comunicado `PROMOCION` que cuenta para el cupo diario y llega **solo a clientes** que siguen al proveedor. Se guarda junto con la promoción: sin cupo, no se guarda ninguno. Pausar, terminar o borrar antes de que salga lo devuelve a borrador; reanudar no lo reprograma; si cambia el inicio, se mueve al nuevo.

## 2. Datos (Prisma)

- `PromocionProveedor` y `PromocionProveedorArticulo`.
- `DetallePedidoB2B`: `PrecioListaSnapshot`, `PromocionId`, `PromocionCantidadId` (sin relación: guardar un producto recrea sus promociones por cantidad) y `PorcentajeDescuento`. En los pedidos viejos van en `null`.

## 3. API

Ver [API.md](../API.md): `/api/portal-proveedor/promociones` (y `/superposiciones`), `/api/marketplace/promociones`, y los campos nuevos de `/api/marketplace/{catalogo,productos,carrito/validar,pedidos}`.

Permisos: el proveedor usa el módulo `comunicados`; la tienda, `marketplace`.

## 4. Pantallas

| Quién | Pantalla |
|---|---|
| Proveedor | Promociones (`/portal-proveedor/promociones`): listado con resultados, formulario, aviso de superposición, Pausar, Reanudar y Terminar hoy |
| Tienda | Precio tachado, marca, vigencia y máximo en el catálogo, la ficha y las novedades; filtro "En promoción" en el catálogo general; sección en el inicio y página Promociones; los dos precios y "Ahorrás" en el carrito |
| Punto de venta | Marca "Precio del pedido (promo)" y un renglón por precio |

## 5. Código

- **Precio:** `src/lib/marketplace/promociones.ts` (`calcularTramos`) es el único lugar que lo calcula. `promocionesVigentes.ts` decide cuáles le tocan a cada cliente.
- **Alta, aviso y resultados:** `src/lib/promociones/`.
- **Tope:** `src/lib/pedidos/topePromocion.ts`, con una actualización condicional dentro de la transacción del pedido.
- **Orden de bloqueos:** comunicados del proveedor, promoción y comunicado.
- **Un artículo puede tener dos renglones en un pedido:** al recorrer `DetallePedidoB2B`, la clave es el `Id` del renglón, no el artículo.

## 6. Tests

- Unitarios junto al código.
- Concurrencia real: `src/lib/pedidos/promociones.concurrent.test.ts`, con `PEDIDOS_DB_TESTS=1`.
- E2E: `e2e/journey/16-promociones.spec.ts`.

## 7. Limitaciones

- Si en la caja se agregan unidades de un artículo que estaba todo en promoción, la factura sale bien, pero los resultados las cuentan como vendidas con la promoción.
- Si la promoción se agota antes de que salga su aviso programado, el aviso sale igual.
- Una promoción con pedidos cancelados ofrece "Borrar", y el servidor responde que no se puede.
- El aviso de superposición cuenta también las promociones pausadas.
- Elegir artículos usa el permiso de publicaciones, como en Comunicados.
