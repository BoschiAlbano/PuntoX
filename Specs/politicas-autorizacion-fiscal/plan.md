# Plan técnico — SPEC-FISC-005: políticas de autorización fiscal

Spec: [spec.md](spec.md) v1.3.0 · Tareas: [task.md](task.md)

**Estado:** ✅ Aprobado por Albano el 24/12/2026, con PD1 a PD12 (PD2: regla de proceso, sin bloqueo en el código). 🟢 Implementado y cerrado el 24/12/2026.

## 1. Objetivo

Que un comercio pueda elegir, para las **Notas de Crédito y Débito**, si se autorizan en ARCA al confirmarlas o más tarde desde Ventas › Comprobantes. Todo lo demás sigue automático.

- **Nadie nota nada si no lo activa:** `AUTOMATICA` es el valor de todos los comercios, nuevos y existentes.
- **Con migración**, solo de agregado (§5).
- **Sin permisos nuevos:** usa `facturacion:set` y `configuracion:get/set`, que ya existen.
- **No se toca:** el coordinador de series, la emisión, la recuperación, los importes, el stock ni la caja (`serieFiscal.ts`, `recuperacion.ts` y `facturacion.service.ts` quedan igual).

## 2. Qué cambió desde que se escribió la spec

La spec es del 10/12. Contraste con el código del 24/12:

| Tema de la spec | Hoy | Falta |
|---|---|---|
| Envío tras confirmar | `autorizarPostCommit()`, común a venta, cobro, NC, ND y Portal | Decidir antes de llamarlo en NC y ND |
| Permiso `facturacion:set` | Existe y `resolverAutorizacionFiscal()` lo relee de la base (`elegirOportunidad`) | Usarlo |
| Estado `No` | Neutral en `/comprobantes`. Una nota sin registro de ARCA ya se ve `No` y se puede autorizar sola o en lote | Saber si quedó así por decisión o por una falla |
| `FechaAutorizacionArca` | Existe y guarda solo lo que informa ARCA | — |
| `FechaRegistroRecuperacionArca` | Es la fecha del registro `RECUPERACION` del historial | Mostrarla con su nombre. No hace falta otra columna |
| Fuera de plazo | Los lotes separan lo que tiene más de 5 días (FISC-004) | Avisar también en el detalle, y detectar la fecha anterior a la última autorizada de la serie |
| Corregir la fecha | La API existe, siempre a pedido del usuario. En pantalla, el pre-resumen del lote ofrece "Fecha nueva" | Ofrecerla también en el segundo caso de PD10 |
| Política y preferencia | No existen | Todo |

## 3. Decisiones técnicas

| ID | Decisión | Por qué |
|---|---|---|
| **PD1** | **Solo NC y ND** emitidas desde el detalle de una factura con CAE son elegibles. Venta, cobro de venta diferida y pedidos B2B: automático obligatorio, sin control en pantalla. | Es la matriz §5.2. `V1`, `V2` y `V3` siguen sin dictamen. |
| **PD2** | **`V4` pendiente:** la función se desarrolla completa, pero no se activa en un comercio real hasta tener el dictamen del contador. Es una regla de proceso, sin bloqueo en el código, y queda escrita en la pantalla de configuración, el módulo y el ROADMAP. | La spec se contradice: §5.2 da NC y ND como elegibles, y la regla que le sigue dice que ningún caso pendiente se posterga en producción. Es el mismo criterio que decidiste el 11/12 para las cajas. **Alternativa:** bloquearla en el código si el comercio usa ARCA en producción. |
| **PD3** | La sucursal **hereda** o tiene configuración **propia completa** (modalidad y preferencia juntas). | Heredar una y pisar la otra daría combinaciones difíciles de entender. |
| **PD4** | Un único evaluador, `evaluarElegibilidadAutorizacion()`, para la pantalla y para la confirmación. Al confirmar se vuelve a leer todo de la base. | Lo que se ofrece y lo que se acepta salen de la misma regla. |
| **PD5** | `solicitarArca` es opcional. Si no viene, se autoriza. Con `false`: primero el permiso (**403**), después la elegibilidad (**400**, el código de `createError.validation`). Se controla antes de abrir la transacción. | La spec admite 400 en lugar de 422 y es lo que usa todo el proyecto. |
| **PD6** | Venta y cobro también rechazan `solicitarArca: false`. | Hoy un campo desconocido se ignora en silencio. La spec §8 pide un rechazo explícito. |
| **PD7** | La decisión se guarda en una tabla propia, `DecisionAutorizacionFiscal`, **en la misma transacción** que la nota. Solo cuando el operador pudo elegir, haya elegido autorizar o no. | Si falla el registro, no queda la nota. En modo automático no se escribe nada. |
| **PD8** | No se crea una factura electrónica vacía al postergar: la nota queda sin registro de ARCA, que ya se muestra `No`. | FISC-003 define `NO_SOLICITADA` también como "sin registro". Evita copiar un punto de venta o un CUIT que podría cambiar antes de autorizar. |
| **PD9** | Aviso al postergar: neutral, "Quedó sin autorizar. Autorizala desde Ventas › Comprobantes". Una falla técnica conserva su advertencia. | Postergar no es un error, y una falla nunca se presenta como decisión. |
| **PD10** | **Fecha que ARCA ya no acepta:** el detalle lo avisa, los lotes la separan y "Autorizar" la frena con un mensaje antes de enviar. Son dos casos: pasaron más de 5 días, o ya se autorizó otra nota de la misma serie con fecha posterior. PuntoX nunca cambia la fecha solo. | ARCA las rechaza siempre. Hoy el segundo caso no se detecta y termina en rechazo. |
| **PD11** | Se guarda como plazo de referencia el último día que ARCA acepta esa fecha (fecha de la nota + 5 días). Es informativo: no bloquea ni se presenta como plazo legal. | El plazo legal es `V4`. |
| **PD12** | Las NC que nacen de anular un pedido o resolver un pendiente del Portal **siguen automáticas**. | No tienen un operador eligiendo, y la spec no admite reglas distintas para el Portal. |

## 4. Consecuencias de postergar una nota

1. **Orden de fechas.** ARCA exige fechas ascendentes dentro de cada punto de venta y tipo de nota. Si el lunes se posterga una NC B y el martes se autoriza otra NC B, la del lunes ya no se puede autorizar con su fecha: hay que corregírsela. Un operador sin `facturacion:set` autoriza siempre, así que también puede causarlo.
2. **Mientras está en `No`**, el ticket sale con "DOCUMENTO NO VÁLIDO COMO FACTURA" y no se puede compartir el link (FISC-004).
3. **Stock, caja y cuenta corriente se mueven al confirmar**, igual que siempre.

La pantalla de configuración explica el punto 1 en una línea y recomienda autorizar las notas postergadas en el día.

## 5. Migración `…_politica_autorizacion_fiscal`

1. Enums `PoliticaAutorizacionFiscal` (`AUTOMATICA`, `DELEGADA_CONTROLADA`) y `DecisionFiscal` (`SOLICITAR`, `DELEGAR`).
2. `Configuracion`: `PoliticaAutorizacion` (por defecto `AUTOMATICA`) y `SolicitarArcaAlConfirmar` (por defecto `true`).
3. `Sucursal`: las mismas dos columnas, opcionales. Sin modalidad propia, hereda.
4. Tabla `DecisionAutorizacionFiscal`: comercio, sucursal, comprobante (único), usuario, política, si era heredada, regla, decisión, fecha original de la nota, plazo de referencia y fecha y hora.

No modifica datos existentes y es compatible con el código anterior. Se aplica **solo con autorización**, después de confirmar que tu compañero no tenga otra en curso.

## 6. Rutas

| Ruta | Método | Permiso | Qué |
|---|---|---|---|
| `/api/configuracion/fiscal/politica` | GET / PUT | `configuracion:get` / `:set` | Modalidad y preferencia del comercio y de cada sucursal |
| `/api/facturacion/politica-autorizacion` | GET `?operacion=&facturaId=` | `ventas:set` | Si se ofrece el control, su valor inicial y el plazo de referencia |
| `/api/comprobantes/nota-credito`, `/nota-debito` | POST | sin cambios | Aceptan `solicitarArca` |
| `/api/comprobantes`, `/api/cobros/[id]` | POST | sin cambios | Rechazan `solicitarArca: false` |
| `/api/facturacion/electronica/[id]/intentos` | GET | sin cambios | Suma la decisión registrada |

## 7. Pantallas

- **Configuración › Fiscal:** sección "Autorización en ARCA", solo con ARCA habilitada. Modalidad y preferencia del comercio y, por sucursal, "Usar la del comercio" o propia.
- **Nota de Crédito y Nota de Débito:** interruptor "Solicitar autorización en ARCA" con una línea de ayuda. Sin motivo ni ventanas extra. En modo automático o sin permiso, no aparece.
- **Detalle del comprobante:** el historial fiscal dice quién decidió autorizarla después y cuándo. Una autorización recuperada muestra por separado la fecha de ARCA y la de la recuperación.

## 8. Orden y pruebas

Reglas puras y migración → configuración → notas → fechas y seguimiento → E2E → cierre.

- Cada escenario de la spec §9 queda en un test, con ARCA simulado.
- **Límite de la E2E:** el comercio de prueba no usa ARCA. Ahí se prueba que no cambia nada, que el control no aparece y que forzar `solicitarArca: false` se rechaza sin dejar datos. El recorrido con ARCA se prueba con tests de API y de componente.
- Suite E2E completa al cerrar.

## 9. Riesgos

| Riesgo | Control |
|---|---|
| Una nota postergada se olvida | Queda en `No` en el listado y en los contadores; aviso de fecha en el detalle (PD10) |
| Se posterga algo obligatorio | Lista cerrada de operaciones elegibles; test de toda la matriz |
| Cambian la política con el formulario abierto | Se revalida al confirmar; 400 claro y el formulario se actualiza |
| Se lee la política de otro comercio o sucursal | Siempre por comercio y sucursal de la sesión; tests con dos de cada uno |

## 10. Cruce con las specs del compañero (13, 14 y 18)

- **13 Devoluciones:** usa `crearNotaCredito()`. Su contrato no cambia y, si no se le pide otra cosa, autoriza al confirmar.
- **14 y 18:** solo `prisma/schema.prisma`, en otras partes.
- **Migraciones de a una**, como hasta ahora.

## 11. Puntos de control

1. Aprobación de este plan y de las tareas, con **PD2** en particular.
2. Autorización de la migración (T2).
3. Autorización de las pruebas E2E (T7).
4. Autorización del commit, al cerrar.
