# Plan técnico — SPEC-PAGO-001: medios, tarjetas y plataformas de pago

Spec: [spec.md](spec.md) v0.4.2 · Tareas: [task.md](task.md)

**Estado:** ✅ Aprobado por Albano el 23/12/2026, con las decisiones PD1 a PD14 y la parte preventiva de SEC-TARJETA-01 (§8). La migración necesita su autorización aparte.

## 1. Objetivo

Que cada comercio elija qué medios de pago acepta, que cada pago con tarjeta diga si es crédito o débito, que se pueda anotar la plataforma (Mercado Pago, Payway) y que un mismo medio se pueda usar más de una vez en la misma operación.

- **Con migración**, solo de agregado (§4). No convierte ni borra ningún dato.
- **Sin permisos nuevos.** Rutas nuevas: `/api/medios-pago` y `/api/plataformas-pago`.
- **No se toca:** el snapshot de cierre v1, el arqueo, el clasificador de caja, `Movimiento`, `DetalleCaja`, los acumuladores, los saldos de cuenta corriente ni lo fiscal.

## 2. Qué cambió desde que se escribió la spec

La spec es del 10/12. Se contrastó con el código del 23/12:

| Tema | Hoy | Efecto en el plan |
|---|---|---|
| Cajas, cuenta corriente e integridad fiscal | Implementadas | El plan se apoya en su código; ya no son "futuras". |
| Quién registra pagos | Se sumaron las entregas (`src/lib/entregas/`) y la recepción en la tienda (`src/lib/marketplace/recepcion/`) | Entran en la matriz de §5. |
| Datos de tarjeta | Solo los guardan la venta y el cobro de cuenta corriente, y solo si llega `tarjetaId`. Ninguna pantalla los envía | Se puede cambiar el contrato sin romper pantallas. |
| Datos que se pierden | El pago a proveedor acepta `tarjetaId`, `cuponPago` y `chequeId` y no los guarda. La recepción acepta los mismos datos y los descarta | Es lo que la spec prohíbe: se guardan o se rechazan. |
| Medio por defecto en el POS | Sale de `/api/configuracion`, que pide `configuracion:get`. Un cajero sin ese permiso no lo recibe y siempre arranca en Efectivo | Se resuelve con `/api/medios-pago` (PD6). |
| Panel de superadmin | Guarda 0 Efectivo, 1 Débito, 2 Crédito y 3 QR en el mismo campo que el POS lee como 1 a 5. "QR" queda como Cheque y "Débito" como Efectivo. Solo escribe la configuración del comercio del propio superadmin | Defecto real, de alcance chico (PD5). |

## 3. Decisiones técnicas

| ID | Decisión | Por qué |
|---|---|---|
| **PD1** | Disponibilidad: `Configuracion.MediosPagoHabilitados Int[]`, por defecto los cinco. Hay que dejar al menos uno. Un comercio sin configuración tiene los cinco. | Una sola lista por comercio (P01). El valor por defecto cubre todos los lugares que crean una `Configuracion`. |
| **PD2** | Subtipo: `FormaPago.TipoTarjeta` (`CREDITO` o `DEBITO`), vacío en los pagos anteriores, que se muestran como "Tarjeta (sin especificar)". | Es de la línea, no del catálogo. En `FormaPago` se guarda aunque no haya `TarjetaId`, y sirve para gastos, que crean varias líneas juntas. |
| **PD3** | `FormaPago_Tarjeta` se crea solo si hay etiqueta, cupón o cuotas. Sus cuatro datos pasan a ser opcionales. Los pagos nuevos ya no guardan `""` ni `1` cuando no hay dato, y `NumeroTarjeta` nunca se vuelve a escribir. | "Sin dato" deja de confundirse con "una cuota". Las filas anteriores no se tocan. |
| **PD4** | Plataforma: tabla `PlataformaPago` y, en `FormaPago`, `PlataformaPagoId` más `PlataformaNombre`, copiado al registrar. | La copia conserva el nombre con que se cobró aunque después se cambie. La clave foránea impide borrar una plataforma usada. |
| **PD5** | Medio por defecto: un solo contrato, 1 a 5. **No se convierte ningún valor guardado**: 1 a 5 se lee como lo lee hoy el POS, y 0 se lee como Efectivo. El panel de superadmin pasa a mostrar los cinco medios y su campo cambia de nombre a `tipoFormaPagoPorDefectoVenta`. | Para 0 hay evidencia: el panel lo define como Efectivo y el POS lo usa así. Con otro nombre, un pedido viejo recibe un 400 en vez de interpretarse mal. |
| **PD6** | `GET /api/medios-pago`, con sesión y sin permiso de módulo: medios habilitados, medios por defecto, tarjetas y plataformas activas. | Lo necesita quien cobra, compra o carga gastos, tenga o no acceso a Configuración. No trae importes ni datos sensibles. |
| **PD7** | Un único validador, `validarLineasDePago()`, dentro de la transacción y antes de la primera escritura. Reemplaza las validaciones sueltas de cada flujo. | Una regla en un solo lugar. Si falla, no queda nada a medias. |
| **PD8** | Todos los esquemas de línea de pago son estrictos: un campo que ese flujo no admite se rechaza con 400 y su nombre. | La spec prohíbe ignorarlo en silencio. |
| **PD9** | Un medio deshabilitado **sí** se acepta en: NC y devoluciones; el cobro de una entrega que quedó pendiente para la caja; el pago de la tienda con el medio que registró el proveedor; y la edición de un gasto que ya lo usaba. | El dinero ya se movió o vuelve al cliente. Rechazarlo dejaría la operación trabada. |
| **PD10** | La plataforma se admite solo con **Tarjeta y Transferencia**. | Si alguien paga en efectivo en Rapipago, ese dinero no entra en la caja. Se registra como Transferencia + Rapipago y el arqueo no se altera. |
| **PD11** | Cupón: hasta 50 caracteres. Se rechaza si contiene un número de tarjeta (13 a 19 dígitos que cumplen la verificación de Luhn). El error no repite el valor. | Es el único campo libre donde alguien podría escribirlo. |
| **PD12** | Después de agregar un pago, el selector sigue proponiendo el primer medio sin usar, pero ya no oculta los usados. | El cajero no nota cambios en el caso habitual. |
| **PD13** | Medio por defecto deshabilitado: el selector queda vacío ("Elegí el medio") y Configuración muestra un aviso. | P06. |
| **PD14** | Se borran `PaymentModal.tsx` y su test. | Nadie lo usa y su manejo del sobrepago es incorrecto. |
| **PD15** | En Ventas y Compras, tarjeta, cuotas, cupón y plataforma se cargan en una ventana; en gastos y cobros quedan plegados debajo del pago. En pantallas de hasta 800 px de alto se ocultan los títulos "Formas de pago" y "Totales" de Ventas. | Encontrado en la E2E (23/12/2026): a 720 px de alto, el detalle plegado tapaba los pagos cargados y quedaba cortado. |

## 4. Migración `…_medios_pago`

1. Enum `TipoTarjeta` y tabla `PlataformaPago`: `Id`, `TenantId`, `Nombre` (80), `Descripcion` (250, opcional), `EstaEliminado`. El nombre no se repite entre las activas de un comercio, sin distinguir mayúsculas (índice único parcial).
2. `Configuracion.MediosPagoHabilitados`, con un control de que sean valores de 1 a 5 y no esté vacía.
3. `FormaPago`: `TipoTarjeta`, `PlataformaPagoId` y `PlataformaNombre`, opcionales. Controles: el subtipo solo con medio 2; la plataforma solo con 2 o 5.
4. `FormaPago_Tarjeta`: `TarjetaId`, `NumeroTarjeta`, `CuponPago` y `CantidadCuotas` pasan a opcionales.

Es compatible con el código anterior: mientras no se actualice, sigue funcionando. No lee ni modifica filas. Se escribe a mano, se revisa el SQL y se aplica **solo con autorización de Albano**. Si Prisma pide un reset, se cancela.

## 5. Qué admite cada operación

"Detalle de tarjeta" es etiqueta, cupón y cuotas; las cuotas, solo en crédito.

| Operación | Medios | Subtipo | Detalle de tarjeta | Plataforma | Medio deshabilitado |
|---|---|---|---|---|---|
| Venta (POS, también un pedido B2B) | 1 a 5 ¹ | Obligatorio | Sí | Sí | Rechaza |
| Venta diferida | Sin pagos | — | — | — | — |
| Cobro de una venta diferida | 1 a 5 ¹ | Obligatorio | Sí | Sí | Rechaza |
| Cobro de cuenta corriente | 1, 2, 3, 5 | Obligatorio | Sí | Sí | Rechaza |
| Compra | 1 a 5 | Obligatorio | Sí | Sí | Rechaza |
| Pago a proveedor | 1, 2, 3, 5 | Obligatorio | Sí | Sí | Rechaza |
| Gasto | 1, 2, 3, 5 | Obligatorio ² | Sí | Sí | Rechaza ² |
| Nota de crédito y devolución | 1, 2, 4, 5 | Obligatorio | No | No | Acepta |
| Nota de débito | 1, 4, 5 | — | — | No | Rechaza |
| Cobro en una entrega | 1, 3, 5 | — | — | No | Rechaza; el pendiente, acepta |
| Recepción en la tienda y su pago | 1 a 5 ³ | Obligatorio | No | No | Acepta el medio que registró el proveedor |

¹ Cuenta Corriente mantiene sus reglas actuales de cliente, límite y vencimiento.
² Al editar un gasto se acepta el medio que ya tenía. Un pago con tarjeta anterior, sin subtipo, se puede guardar igual.
³ El pago posterior a la recepción no admite Cuenta Corriente, como hoy. La pantalla sigue sin ofrecer Tarjeta.

`chequeId` se mantiene donde hoy se guarda (venta, cobro de cuenta corriente y entrega). En el resto se rechaza.

## 6. Componentes

| Parte | Archivos |
|---|---|
| Reglas puras: elegibilidad, medio por defecto, textos y detección de número de tarjeta | `src/lib/pagos/medios.ts` (nuevo) |
| Esquema común de una línea | `src/lib/validations/lineaPago.schema.ts` (nuevo) |
| Validación y guardado de una línea | `src/lib/pagos/lineas.ts` (nuevo) |
| Rutas | `src/app/api/medios-pago/`, `src/app/api/plataformas-pago/` (nuevas); `src/app/api/tarjetas/` (suma alta, edición y activar o desactivar) |
| Pantallas | `src/components/pagos/DetallePago.tsx` (nuevo: subtipo, etiqueta, cuotas, cupón y plataforma), usado por venta, cobro, compra y gasto |
| Configuración › Ventas › "Caja y pagos" | `MediosHabilitados.tsx` y `CatalogoPagos.tsx` (nuevos) |

**Pantalla de cobro:** con Efectivo no cambia nada. Con Tarjeta aparecen dos botones, **Crédito** y **Débito**, sin ninguno marcado. Lo opcional queda detrás de "Agregar detalle".

**Mensajes de error (400):** "Cheque no está habilitado en este comercio", "Indicá si la tarjeta es de crédito o de débito", "Las cuotas son solo para crédito", "La plataforma va con tarjeta o transferencia", "Tarjeta no válida" y "Plataforma no válida" (de otro comercio o desactivada, sin distinguir cuál).

## 7. Preferencias: qué queda y cuándo se retira

| Origen | Hoy | Después | Se retira |
|---|---|---|---|
| `/api/configuracion` | Acepta 0 a 10 | Devuelve y acepta 1 a 5; un 0 recibido se guarda como 1 | La lectura de 0, cuando ninguna fila tenga 0 (una consulta de conteo, con autorización) |
| Panel de superadmin | 0 a 3 propios | 1 a 5, con otro nombre de campo | El contrato viejo, en esta misma spec |
| Altas (registro, perfil, preferencias y seed) | Crean 0 | Crean 1 | — |

## 8. Seguridad de tarjetas (SEC-TARJETA-01)

El ítem P0 del ROADMAP es independiente, pero comparte archivos con este plan. **Se propone resolver acá su parte preventiva:** quitar `numeroTarjeta` de las entradas, rechazarlo si llega y controlar el cupón (PD8, PD11). Quedan aparte, y no se hacen sin autorización, revisar los datos guardados y eliminar la columna.

## 9. Orden y pruebas

Reglas y migración → rutas → escritura en el servidor → pantallas → E2E → cierre. **Servidor y pantallas salen juntos:** desde que el subtipo es obligatorio, una pantalla sin actualizar no puede cobrar con tarjeta.

- Cada escenario de la spec §21 que corresponde a este plan queda en un test. Los de indicadores son de Analíticas (ANL-PAY-01) y no se hacen acá.
- Regresión de caja: dos líneas del mismo medio suman bien y una sola vez en caja, cierre y resumen.
- E2E: fases 7, 8, 9 y 14, y después la suite completa.

## 10. Riesgos

| Riesgo | Control |
|---|---|
| Deshabilitar Cuenta Corriente impide facturar pedidos a cuenta corriente | Configuración lo avisa antes de guardar. Cobrar deudas existentes sigue funcionando. |
| Un carrito guardado en el navegador tiene un pago con tarjeta sin subtipo | La línea se marca y pide elegir antes de confirmar. |
| Dos sumas por usar dos veces el mismo medio | Tests de caja, cierre y resumen con líneas repetidas. |
| La lista de medios cambia mientras alguien cobra | Decide el servidor; la pantalla muestra el error y vuelve a pedir la lista. |

## 11. Cruce con las specs del compañero (13, 14 y 18)

| Spec | Cruce |
|---|---|
| 13 Devoluciones | **Hay cruce.** Toca las paradas y los pendientes de entrega, igual que T5, y emite NC con el código que cambia T4. Sus NC de entrega van a cuenta corriente, así que no les afecta el subtipo. |
| 14 Directorio | Solo `prisma/schema.prisma`, en otros modelos. |
| 18 Preventa | Solo `prisma/schema.prisma`, en otros modelos. |

- **Migraciones de a una:** antes de aplicar la nuestra hay que confirmar que él no tenga otra en curso. Después se le avisa, como con las anteriores.
- T5 es la única tarea que toca entregas. Si él está trabajando en esos archivos, se acuerda quién sube primero.
- Al 23/12, su rama no tiene código de estas tres specs.

## 12. Puntos de control

1. Aprobación de este plan y de las tareas.
2. Autorización para aplicar la migración en la base de prueba (T2).
3. Autorización del commit, al cerrar.
