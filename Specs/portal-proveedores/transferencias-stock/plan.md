# SPEC-STOCK-001 — Plan de implementación

> **Estado (23/12/2026):** ✅ **aprobado por Albano**, con PQ1 y los cambios C1 a C5. Cubre la [spec](spec.md) v1.3.0. Parte del código de `6f45865`. **Implementado y cerrado el 23/12/2026.**

**Objetivo:** que la sucursal de origen envíe mercadería y la de destino la reciba, con el stock de las dos siempre correcto y lo que faltó registrado.

Una migración aditiva y un permiso nuevo (`transferencias`). **Sin** dependencias nuevas.

## Pregunta resuelta

| # | Pregunta | Decisión (Albano, 23/12/2026) |
|---|---|---|
| PQ1 | "Completar con lo que le falta al destino": ¿resta lo que ya está **en camino** a ese local? La spec calcula solo mínimo − stock. Con mínimo 10, stock 2 y 8 en camino, propondría otras 8. | **Sí, restarlo**: en ese caso no propone nada. |

## Cambios a la spec

Aparecieron al revisar el código. Aprobados y pasados a la spec v1.3.0 el 23/12/2026.

| # | Decía la spec | Cambio | Por qué |
|---|---|---|---|
| C1 | §5.1: el número sale de `Configuracion.UltimoNumeroTransferencia` | `Tenant.UltimoNumeroTransferencia` | `Configuracion` no es única por comercio (el código lee la más nueva) y puede no existir todavía. `Tenant` es siempre una fila. |
| C2 | D11: la migración da el permiso al perfil Administrador | No hace falta | El administrador accede a todo por su tipo de perfil. Las claves nuevas se crean solas al guardar un rol que las use (`POST` y `PATCH` de `/api/roles`). |
| C3 | §5.2: cinco rutas | Se suman tres de lectura: `/destinos`, `/articulos` y `/[id]/imprimir`, con `transferencias:get` | Quien solo tiene `transferencias` no puede usar las de sucursales ni las de productos. El PDF sigue el patrón de la hoja de carga (SPEC-PROV-008). |
| C4 | D13: no desactivar con transferencias en camino | Vale también para **dar de baja** la sucursal (`DELETE`) | Es otra forma de dejar la mercadería sin destino. |
| C5 | — | El reinicio del comercio (`resetearTienda`) borra las transferencias y vuelve el número a 0 | Borra los demás movimientos y pone el stock en cero: una transferencia en camino podría sumar stock después. |

## Decisiones técnicas

- **PD1. Esquema:** el de la spec §5.1 con C1, más las relaciones a `Tenant`, `Sucursal` (origen y destino), `Usuario` y `Articulo`, con `Restrict`, y `Cascade` solo del detalle a su transferencia. Un artículo transferido no se borra definitivamente: responde el 409 de siempre, y su mensaje suma "transferencias".
- **PD2. Permiso `transferencias`** para los dos tipos de comercio. `/sucursales/transferencias` pide `transferencias:page` y gana a `/sucursales` por ser más específica. La entrada "Transferencias" va debajo de "Sucursales".
- **PD3. Descontar el origen vive en `disponible.ts`:** `descontarDisponible(tx, { tenantId, sucursalId, renglones })`.
  1. Bloquea las filas de stock en orden de artículo (`FOR UPDATE`).
  2. Calcula el disponible con `disponible()`.
  3. Si alguna no alcanza, no escribe nada y devuelve **todos** los renglones que faltan.
  4. Si alcanzan, descuenta en un solo `UPDATE`, que conserva la condición (R3).

  La spec 19 suma lo que está en la calle en ese archivo y las transferencias lo toman sin cambios.
- **PD4. Estado primero:** enviar, recibir y anular empiezan con un `UPDATE` condicional del estado. Si no cambia ninguna fila, 409 y no se toca el stock (R4). Todo corre en una transacción con `configurarTimeoutLocks`.
- **PD5. Enviar contra desactivar una sucursal:** enviar toma la clave `transferencias:{comercio}:{sucursal}` de origen y destino en modo compartido; desactivar y dar de baja la toman en modo exclusivo, después de las de caja, y recién ahí cuentan las `ENVIADA`. No puede quedar un envío a una sucursal recién desactivada.
- **PD6. Volver a validar al enviar:** el borrador puede tener días. Se controla otra vez que las sucursales estén activas y que cada artículo siga activo, descuente stock y no sea combo. **Recibir y anular no lo controlan:** lo que ya salió tiene que poder entrar.
- **PD7. Sumar stock** (al recibir y al anular) en orden de artículo, creando la fila que falte. Un renglón recibido en 0 no crea fila.
- **PD8. Cantidades** con `cantidad.ts`: se redondean a 3 decimales al validar, antes de exigir que sean mayores a 0, y se comparan en milésimas. Hasta 300 renglones por transferencia.
- **PD9. Quién ve qué:** con la sucursal activa como origen o destino. Otra transferencia del mismo comercio da 403 al operar y 404 al consultar; de otro comercio, siempre 404. `?todas=true` es solo del administrador. El destino ve las que ya se enviaron: los borradores ajenos no aparecen.
- **PD10. Sugerencia (D9):** cantidad = mínimo − stock del destino − lo que está en camino (PQ1); si da 0 o menos por lo que está en camino, no se propone; si no, al menos 1 y hacia arriba en los artículos por unidad, con tope en el disponible del origen. Devuelve aparte los que el origen no tiene.
- **PD11. Avisos después de confirmar la transacción:** un aviso que falla no deshace un envío. Van a los usuarios activos asignados al destino con `transferencias:set` y a los administradores, sin repetir y sin avisarle a quien hizo la acción. Al recibir se cierran los avisos de stock bajo con `resolveStockNotifications`.
- **PD12. Campos de cantidad** en texto con teclado decimal, no `type="number"`: es el error corregido hoy en la recepción.

## Rutas

| Ruta | Método | Permiso |
|---|---|---|
| `/api/sucursales/transferencias` (y `?Id=`) | GET · POST | `get` · `set` |
| `/api/sucursales/transferencias/[id]` | PATCH (`EDITAR`, `ENVIAR`, `RECIBIR`, `ANULAR`) | `set` |
| `/api/sucursales/transferencias/sugerencia` | GET | `get` |
| `/api/sucursales/transferencias/destinos` *(C3)* | GET: sucursales activas menos la actual | `get` |
| `/api/sucursales/transferencias/articulos` *(C3)* | GET `?q=&sucursalDestinoId=`: disponible en el origen y stock en el destino | `get` |
| `/api/sucursales/transferencias/[id]/imprimir` *(C3)* | GET: PDF A4 | `get` |
| `/api/sucursales/[id]` (cambia) | PATCH · DELETE | `sucursales:set` |
| `/api/sucursales?Id=` (cambia; *agregada en T07*: es el otro camino para dar de baja) | DELETE | `sucursales:set` |

## Orden

1. **Datos y núcleo** (T01 a T05): esquema, permiso, descuento, transferencias y sugerencia.
2. **Rutas** (T06 a T08): transferencias, sucursales y reinicio, hoja.
3. **Pantallas** (T09 y T10).
4. **Concurrencia, E2E y cierre** (T11 a T13).

## Riesgos

| Riesgo | Cómo se cubre |
|---|---|
| Dos envíos, o un envío y una venta, por el mismo stock | PD3 y tests de concurrencia reales en PostgreSQL |
| Recibir o anular dos veces, o las dos a la vez | PD4: solo una cambia el estado |
| Bloqueo cruzado con una venta que toca los mismos artículos en otro orden | Las transferencias siempre van en orden de artículo; si igual pasa, PostgreSQL corta una y responde 409 "volvé a intentar", sin datos a medias |
| Choque con las specs 14, 18 y 13 en `schema.prisma`, `permissions.ts` y el menú | Traer `origin/master` antes de T01 y avisar al compañero antes y después de migrar |
| Los E2E cambian la sucursal activa del usuario de prueba | Se usa el cambio de sucursal que ya tiene la fase 11, que siempre vuelve a "Casa Central" |

## Puntos de control

- **Antes de aplicar T01:** autorización de Albano para migrar la base de prueba (dada el 23/12/2026), con aviso al compañero. Después se reinicia `next dev`.
- **Después de T05, T08 y T10:** `pnpm test`, `npx tsc --noEmit` y `npx eslint src --quiet`.
- **Antes de T11:** autorización para los tests de concurrencia sobre la base de prueba.
- **Cierre:** suite E2E completa.
