# Módulo: cambios de precio programados

Spec [SPEC-PREC-001](../../Specs/portal-proveedores/precios-programados/spec.md) · [plan](../../Specs/portal-proveedores/precios-programados/plan.md) · [tareas](../../Specs/portal-proveedores/precios-programados/task.md)

> **Estado (28/12/2026):** implementado. Migración `20261228120000_cambios_precio` aplicada en la base de prueba el 28/12/2026.

Lo usa cualquier comercio, tienda o proveedor. El aviso a los clientes es solo del proveedor.

## 1. Reglas de negocio

- **Aplicar ahora o programar:** al confirmar en Actualizar precios se elige una de las dos. Se programa desde mañana y hasta 90 días para adelante, en hora Argentina.
- **El precio nuevo se calcula al programar** y se guarda. Lo que se anuncia es lo que se aplica: el día del cambio no se recalcula.
- **Sobre las listas, el ajuste mueve la ganancia, no el precio.** Con costo $1.000 y ganancia 30 %, "+8 % a las listas" pasa de $1.300 a $1.324. Para subir todo un 8 % se usa "+8 % al costo" ($1.404).
- **Dos cambios sobre el mismo artículo no se suman:** los dos salen del precio de hoy y gana el último, por fecha y número. La confirmación avisa si ya hay otro programado, también con "Aplicar ahora".
- **Si el precio cambió entre medio** (por ejemplo, por una compra), se aplica igual y queda marcado "Había cambiado".
- **Se omiten** los artículos dados de baja y las listas desactivadas o borradas. "Había cambiado" y "omitidos" cuentan artículos, no precios.
- **Estados:** programado, aplicado y cancelado. No se edita: se cancela y se programa de nuevo. Uno aplicado no se deshace, y uno a medio aplicar no se cancela.
- **Historial:** "Aplicar ahora" también queda registrado, con quién y cuándo.
- **Los pedidos enviados, las facturas y los presupuestos conservan su precio.**
- **Al aplicarse solo**, el comercio recibe un aviso en la campanita.
- **Avisar a los clientes:** pide además `comunicados:set`. El comunicado `CAMBIO_PRECIO` sale enseguida, cuenta para el límite diario y llega solo a quienes siguen al proveedor. Sin artículos publicados no se puede avisar.
- **La tienda** ve "Sube el 07/12 a $10.800" en el catálogo y el carrito aunque el proveedor no haya avisado, y solo por la lista que le toca. El costo y la regla nunca le llegan.
- **Un cambio avisado que se cancela:** la novedad dice "Este cambio se canceló" y no sale otro comunicado.

## 2. Datos (Prisma)

- `CambioPrecio`: número por comercio, fecha, regla, estado y totales.
- `CambioPrecioDetalle`: un renglón por artículo y lista (`ListaPrecioId` vacío = el costo), con el precio anterior, el nuevo y el resultado.
- `Tenant.UltimoNumeroCambioPrecio`.
- Borrar definitivamente un producto o una lista se lleva sus renglones; los totales quedan.

## 3. API

Ver [API.md](../API.md): `/api/precios/actualizar-masivo` (y `/vista-previa`), `/api/precios/cambios`, `/api/cron/precios-programados`, y los campos nuevos de `/api/marketplace/{catalogo,productos,carrito/validar,novedades}`.

Permisos: `productos:get` para ver y `productos:set` para programar, aplicar y cancelar.

## 4. Pantallas

| Quién | Pantalla |
|---|---|
| Todos | Actualizar precios (`/productos/actualizar-precios`): aplicar ahora o programar, con el resumen, los cambios que se pisan y, para el proveedor, el aviso |
| Todos | Cambios de precio (`/productos/cambios-precio`): listado, detalle con el precio de antes y el de después, Aplicar ahora y Cancelar |
| Tienda | "Sube el…" o "Baja el…" en el catálogo y el carrito ("El precio de lista sube…" si hay una promoción), y la tabla de precios en Novedades |

## 5. Código

- **Cálculo:** `src/lib/precios/cambioPrecio.ts` es el único lugar que lo hace. Lo usan la vista previa y el servidor.
- **Aplicación:** `src/lib/precios/aplicar.ts`, por lotes de 500 renglones, cada uno en su transacción. Un lote no parte un artículo. Si se corta, sigue desde el primer renglón sin aplicar.
- **Alta, cancelación e historial:** `src/lib/precios/cambios.ts`. **Aviso:** `src/lib/precios/aviso.ts`.
- **Tarea diaria:** `src/lib/precios/tareaDiaria.ts`, a las 00:05 y con un repaso a las 05:00 (hora Argentina).
- **Lado tienda:** `src/lib/marketplace/cambiosDePrecio.ts`.
- **Orden de bloqueos:** comunicados del proveedor, cambio, artículos por `Id` y precios de lista. La fila del comercio, que da el número, lo más tarde posible.
- **Esperas:** la transacción que cancela o adelanta dura más que la espera de 5 s de sus bloqueos. Así, si el cambio está ocupado, responde 409 y no 500.

## 6. Tests

- Unitarios junto al código.
- Concurrencia y volumen reales: `src/lib/precios/cambios.concurrent.test.ts`, con `PRECIOS_DB_TESTS=1`.
- E2E: `e2e/journey/17-cambios-precio.spec.ts`.

## 7. Limitaciones

- No se programa por hora: las tareas de Vercel Hobby corren una vez por día y pueden demorarse hasta una hora.
- La tarea usa 45 segundos por corrida, entre todos los comercios. Desde una PC, 3.000 renglones tardaron 6,2 s; 30.000 no se midieron. Lo que no entra sigue en el repaso o al día siguiente.
- Con la suscripción vencida, los cambios programados se aplican igual.
- Al aplicar antes de la fecha un cambio avisado, el título de la novedad conserva la fecha anunciada; el cartel dice desde cuándo rige.
- El monto fijo tiene un tope de $500, el mismo control que el del porcentaje.
- Los cambios de precio que hacen las compras o la ficha del artículo no quedan en este historial.
