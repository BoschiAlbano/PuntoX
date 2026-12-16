# 🔌 Inventario de la API — PuntoX

**Actualizado:** 17 de diciembre de 2026 (facturación electrónica, por SPEC-FISC-003; Caja y Configuración, por SPEC-CAJA-001 y SPEC-CAJA-002; perfil del proveedor, por SPEC-PROV-002; cuenta corriente con plazo y deuda vencida, por SPEC-CTA-001; vínculos entre proveedor y tienda, por SPEC-PROV-003; publicaciones y catálogo, por SPEC-PROV-004; pedidos B2B con reserva de stock, por SPEC-PROV-005) · **125 rutas, 211 operaciones** (`src/app/api/**/route.ts`; recontadas el 16/12/2026: antes de SPEC-PROV-005 eran 121 y 203)

Todas las rutas de la API, agrupadas por módulo, con el permiso que exige cada una. Sirve para ubicar un endpoint y para revisar la seguridad: si una ruta nueva no aparece acá, falta documentarla.

**Cómo leer la columna "Acceso":**
- `modulo:get` / `modulo:set` — permiso que pide `getAuthContext({ req, permission })`. Cuando hay dos, el primero es para leer (GET) y el segundo para escribir (POST/PUT/PATCH/DELETE). Administrador y superadmin pasan siempre.
- **Sesión** — cualquier usuario con sesión iniciada, sin permiso específico.
- **Superadmin** — solo el rol de plataforma.
- **Pública** — sin sesión (con límites de pedidos donde corresponde).
- **Cron** — exige `Authorization: Bearer $CRON_SECRET`.

Convenciones de los CRUD (paginación `?q=&page=&limit=&sortBy=&sortOrder=`, baja lógica con `DELETE ?Id=`): ver [AGENTS.md](../AGENTS.md#-api-y-hooks).

---

## Autenticación y sesión

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/auth/login` | POST | Pública (límites) | Login del lado del servidor: resuelve el usuario, aplica intentos fallidos y bloqueo |
| `/api/auth/recuperar-contrasena` | POST | Pública (límites) | Envía el email de recuperación (misma respuesta exista o no el usuario) |
| `/api/auth/me` | GET | Sesión | Usuario actual con perfiles y permisos |
| `/api/auth/sync-permissions` | POST | Sesión | Recalcula los permisos y los guarda en el JWT |
| `/api/auth/registrar-sesion` | POST · DELETE | Sesión | Registra la sesión del dispositivo / la cierra |
| `/api/auth/session-status` | GET | Sesión | Heartbeat: sesión activa y estado de la suscripción |
| `/api/auth/mfa-evento` | POST | Sesión | Notifica que se activó o desactivó el 2FA (verifica en Supabase) |
| `/api/auth/trusted-device` | DELETE | Sesión | Olvida el dispositivo de confianza actual |
| `/api/auth/trusted-device/verify` | GET | Sesión | ¿Este dispositivo es de confianza? (para saltear el 2FA) |
| `/api/auth/cleanup-sesiones` | GET · POST | Cron | Limpia sesiones vencidas y la tabla `RateLimit` |

## Ventas, comprobantes y facturación electrónica

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/comprobantes` | GET · POST · PATCH | GET `ventas:get` (más acceso a la sucursal del comprobante); POST `ventas:set`; PATCH `comprobantes:set` (más acceso a la sucursal del comprobante) | Emitir comprobantes (una venta con cobro necesita además `caja:set` y la caja abierta de la sucursal; la venta diferida del puesto de caja separado no) y consultar el detalle de uno (`GET ?id=`; sin `id` responde 400, el listado general es de FISC-004). El POST responde 201 con el bloque `fiscal` (`estadoVisible`, `mensaje`, `cae`, `cbteNumero`, `intentoId`, `motivo`) y los campos de siempre (`arcaStatus`, `cae`, `arcaErrores`): una falla fiscal nunca revierte la venta. El POST y el detalle (`GET ?id=`) devuelven `datosImpresion`: la foto de lo que se imprime (comercio, cliente, leyenda fiscal y pie), con `origen` `EMISION` (foto guardada) o `ACTUAL` (comprobantes anteriores, armada con los datos de hoy). **GET `?id=`** responde 403 si el usuario no tiene acceso a `comprobante.SucursalId` (ADMINISTRADOR y SUPERADMIN, todas las de su comercio; un comprobante viejo sin sucursal, sólo ellos) y suma `estadoVisible` (`Sí`, `No`, `Pendiente`, `Procesando`, `Rechazada`, `Por verificar`, `Inconsistente` o `No aplica`); sin `detalle=true` no devuelve la FE. **PATCH** `{ comprobanteId, fecha?, tipoComprobante? }` corrige fecha (`AAAA-MM-DD` se guarda al mediodía ART) o tipo (Factura A/B/C) sólo si la FE está `RECHAZO_ARCA_CONFIRMADO`, `ERROR_PREVALIDACION` o `NO_SOLICITADA` (409 en cualquier otro estado, incluidos `Procesando`, `Por verificar`, `Inconsistente`, autorizada y los históricos sin evidencia; 400 si no tiene FE). En una sola transacción deja la FE `NO_SOLICITADA` (`Estado` `PENDIENTE`) y le limpia número, CAE, resultado, observaciones, intento vigente e identidad del intento viejo; no borra la FE ni el intento (el historial queda en `IntentoFacturaElectronica`) y registra un `EventoIntentoFiscal` `OBSERVACION` con el usuario y el cambio. Ver [SPEC-FISC-003](../Specs/integridad-concurrencia-fiscal/spec.md). **Cuenta corriente** ([SPEC-CTA-001](../Specs/portal-proveedores/plazo-pago-deuda-vencida/spec.md)): si una forma de pago es cuenta corriente (`TipoPago` 4), el POST responde **400 "El cliente no tiene habilitada la cuenta corriente"** cuando el cliente no tiene `ActivarCtaCte` o es el Consumidor Final (sin escribir nada), y guarda `FechaVencimientoPago` en el comprobante si el cliente tiene plazo. **Stock reservado** ([SPEC-PROV-005](../Specs/portal-proveedores/pedidos-b2b-reserva/spec.md)): el control y el descuento son contra el **disponible** (`Stock − CantidadReservada`) de la sucursal de la venta ("Stock insuficiente para X. Requerido: N, Disponible: M"); con un artículo que permite stock negativo y tiene reservas la venta pasa y el 201 suma `avisosStock: ["Hay 8 reservadas para pedidos de X"]` (sin avisos, la respuesta no cambia) |
| `/api/comprobantes/enlace` | GET · POST · DELETE | `ventas:get` / `ventas:set` | Link público para compartir un comprobante (`?comprobanteId=`). GET devuelve el link vigente (`token`, `ruta`, accesos) o `null`; POST lo crea o devuelve el que ya existe (201 / 200); una factura o nota que pasó por ARCA solo se comparte con CAE (400 si no); DELETE lo anula. Ver [SPEC-COMP-002](../Specs/link-compartir-comprobante/spec.md) |
| `/api/comprobantes/nota-credito` | POST | `ventas:set` | Nota de Crédito desde una factura (productos y cantidades a devolver); la caja de la sucursal activa se resuelve en la transacción (`caja:set` además de `ventas:set`). Responde el bloque `fiscal` con el estado real de la autorización (más `arcaStatus` de siempre) |
| `/api/comprobantes/nota-debito` | POST | `ventas:set` | Nota de Débito sobre una factura (concepto e importe libre); la caja de la sucursal activa se resuelve en la transacción (`caja:set` además de `ventas:set`). Con una parte en cuenta corriente guarda el vencimiento (día de la nota + plazo del cliente, si lo tiene). Responde el bloque `fiscal` con el estado real de la autorización (más `arcaStatus` de siempre) |
| `/api/ventas/productos` | GET | `ventas:get` | Búsqueda de productos del punto de venta (código exacto o texto). Cada producto trae `Stock`, `CantidadReservada` y `Disponible` (`Stock − CantidadReservada`) de la sucursal; en un combo, calculados desde sus componentes ([SPEC-PROV-005](../Specs/portal-proveedores/pedidos-b2b-reserva/spec.md)) |
| `/api/ventas/clientes` | GET | `clientes:get` | Búsqueda de clientes del punto de venta (máx. 50). Devuelve `saldoActual`, `vencido` (deuda con el vencimiento pasado) y `diasAtraso` (del vencimiento pendiente más viejo) con el cálculo único de la cuenta corriente, **de cualquier cliente identificado, tenga o no `ActivarCtaCte`** (la marca se sigue devolviendo en `activarCtaCte`); `margenDisponible` sale del mismo saldo. El POS usa `vencido` y `diasAtraso` para un aviso informativo, que no bloquea la venta |
| `/api/contadores` | GET | Según el tipo de comprobante | Próximo número de comprobante |
| `/api/facturacion/electronica/[id]/reprocesar` | POST | `comprobantes:set` + acceso a la sucursal del comprobante | `[id]` es el id del comprobante. Reintenta la autorización con el flujo fiscal con lease (`REPROCESO`, o `SOLICITUD_INICIAL` si nunca se solicitó); idempotente si ya está autorizado. Responde `fiscal` (`estadoVisible`, `mensaje`, `cae`, `cbteNumero`, `intentoId`, `motivo`) más `message`/`result` y los campos de siempre (`arcaStatus`, `cae`, `arcaErrores`): 200 autorizado, 400 rechazo confirmado o falla local, 409 si queda por verificar, procesando, pendiente o inconsistente. 403 sin permiso o sin acceso a la sucursal del comprobante (un comprobante viejo sin sucursal, sólo ADMINISTRADOR/SUPERADMIN, con la sucursal del header; 400 si no hay ninguna). También 403 si el plan no incluye facturación electrónica, 400 si ARCA no está habilitada o faltan certificados y 429 pasado el límite de 30 pedidos por minuto a ARCA |
| `/api/facturacion/electronica/[id]/verificar` | POST | `comprobantes:get` + acceso a la sucursal del comprobante | Verifica en ARCA el comprobante (identidad congelada). Solo lectura: no cambia el estado ni pide número; deja un evento de verificación. Devuelve `estadoObservado`, `estadoVisible`, `mensaje` y el detalle campo por campo |
| `/api/facturacion/electronica/[id]/recuperar` | POST | `comprobantes:set` + acceso a la sucursal del comprobante | Recupera una solicitud incierta con el lease de la serie: consolida si ARCA coincide por completo, marca `Inconsistente` si difiere, o la deja incierta. Nunca pide un número nuevo; 409 si otro proceso tiene la serie |
| `/api/facturacion/electronica/[id]/resolver` | POST | `facturacion_supervision:set` + acceso a la sucursal del comprobante | Resolución supervisada de un comprobante `Inconsistente`. Body `{ motivo (10 a 500, recortado), accion: "REVERIFICAR_Y_CONSOLIDAR" \| "DERIVAR_A_SOPORTE" }`; cualquier otro campo se rechaza (400). Nunca ingresa un CAE ni libera la reserva |
| `/api/facturacion/electronica/[id]/intentos` | GET | `comprobantes:get` + acceso a la sucursal del comprobante | Historial fiscal: intentos por número con sus eventos, sin payload, XML ni secretos (hasta 200). Los de tipo `RECUPERACION` y `RESOLUCION_SUPERVISADA` vienen con `esRegistroAccion: true` y `estadoIntento: null` (guiarse por `tipoAccion`) |
| `/api/facturacion/electronica/bulk-reprocesar` | POST | `comprobantes:set` (+ `comprobantes:set` sobre la sucursal de cada comprobante) | Crea un **lote de autorización fiscal** y responde 202 enseguida con `loteId`, `estadoGeneral`, `tipoAccion`, `resumen` (`total`, `elegibles`, `excluidos`, `noEncontrados`), `excluidos[{ comprobanteId, motivo }]` y `noEncontrados`. Body `{ comprobantesIds (1 a 500), fecha? (AAAA-MM-DD, se guarda al mediodía de Argentina), tipoComprobante? (1, 2 o 3) }`; fecha y tipo se escriben en la misma TX del alta, sólo a los elegibles que todavía no tuvieron envío. Sólo entran los `No` y `Rechazada`; se excluyen con motivo los autorizados, `Pendiente`, `Procesando`, `Por verificar`, `Inconsistente`, históricos sin evidencia, los que no requieren ARCA, sin sucursal y sin acceso a la sucursal (los ids que no existen en el comercio van en `noEncontrados`). `tipoAccion` es `REPROCESO_MASIVO` (si algún elegible ya tenía FE) o `SOLICITUD_MASIVA`; sin elegibles el lote nace `FINALIZADO`. Orden `CbteFch, Fecha, Id`. No crea rechazos sintéticos ni borra nada. El procesamiento corre por tramos con `after()` (ver `lotes/[id]`); 429 si se pasa del límite de lotes |
| `/api/facturacion/lotes/[id]` | GET | `comprobantes:get` | Progreso del lote (`progreso`: totales por estado, `porcentaje`) y detalle por ítem (`estado`: `PENDIENTE`, `PROCESANDO`, `AUTORIZADO`, `RECHAZADO`, `POR_VERIFICAR`, `OMITIDO`, `CANCELADO`; `motivo`, `intentoId`). Sólo lotes del comercio y, del detalle, ítems de sucursales accesibles (sin acceso a ninguna, 404). Si el lote quedó frenado (lease vencido y pendientes) lo retoma con `after()` y responde `retomado: true` |
| `/api/facturacion/lotes/[id]` | PATCH | `comprobantes:set` | Body `{ "accion": "cancelar" }`: cancela sólo los ítems todavía `PENDIENTE` de las sucursales que el usuario gestiona; lo que ya se está procesando o tiene resultado no se toca. Responde el lote actualizado con `canceladas` |
| `/api/facturacion/lotes/[id]/continuar` | POST | Interna: `Authorization: Bearer CRON_SECRET` | La disparan el tramo anterior de un lote (al agotar su presupuesto de tiempo) y el cron de red de seguridad. 401 sin firma válida (sin `CRON_SECRET`, sólo desde localhost); 202 y el tramo corre con `after()`; 200 si el lote ya está cerrado; 404 si no existe |
| `/api/tarjetas` | GET | `caja:get` | Tarjetas configuradas |

## Caja, gastos y cobros

**Caja de la sucursal** ([SPEC-VENT-001](../Specs/portal-proveedores/orquestacion-venta-compra/spec.md) D8, [SPEC-CAJA-001](../Specs/portal-proveedores/caja-compartida/spec.md) y [SPEC-CAJA-002](../Specs/portal-proveedores/caja-por-usuario/spec.md)): toda ruta que mueve plata (ventas con cobro, compras, NC, ND, cobros diferidos, gastos y pagos de cuenta corriente de clientes y proveedores) resuelve la caja **dentro de su transacción** con `exigirCajaParaEscritura()` (`src/lib/caja/sesionCaja.ts`): toma los locks de autorización y el de la sucursal **en modo compartido** (D1: las escrituras de distintos cajeros no se esperan entre sí), relee permisos y acceso de la base y recién ahí busca la caja abierta de **esa** sucursal (la del header `x-sucursal-id` o la predeterminada); en `POR_USUARIO`, **la propia del usuario** (sin caja propia, 409 "No tenés una caja abierta en esta sucursal. Abrí tu caja para operar."). Nunca usa la caja de otra sucursal. Para escribir hacen falta `caja:set`, el permiso del dominio (`ventas:set`, `compras:set`, `clientes:set`, `proveedores:set`; en gastos y cobros, `caja:set`) y acceso a la sucursal. La venta diferida (puesto de caja separado) pide `ventas:set` y no `caja:set`: no mueve plata. Errores comunes de estas rutas:

| Código | Cuándo |
|---|---|
| 403 | Sin `caja:set` o sin el permiso del dominio; sin acceso a la sucursal; `TURNO_UNICO` y no es el responsable (`details.motivo = NO_ES_RESPONSABLE`); `POR_USUARIO` y la caja es de otro usuario (también `NO_ES_RESPONSABLE`); `COMPARTIDA` suspendida porque el responsable perdió permiso, acceso o fue bloqueado (`SESION_SUSPENDIDA`) |
| 409 | "No hay una caja abierta en esta sucursal" (en `POR_USUARIO`: "No tenés una caja abierta en esta sucursal"); la caja se cerró durante la operación; conflicto de concurrencia (`details.motivo = CONCURRENCIA`: lock vencido tras 5 s —de un lock advisory o de una consulta del ORM esperando una fila—, deadlock o conflicto de serialización; no quedan cambios parciales, se reintenta a mano) |

La cuenta corriente es deuda, no plata: `TipoPago` 4 se rechaza en gastos, en pagos a proveedores y al cobrar deuda de clientes (400). Los medios de pago válidos son `TipoPago` 1 a 5.

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/caja` | GET · POST · PATCH | GET y PATCH: sin permiso en `getAuthContext` (se decide por capacidades, ver abajo) · POST: `caja:set` | Caja de la sucursal: consulta, apertura y cierre. Contrato completo en [Caja actual](#caja-actual--apicaja) |
| `/api/cajas` | GET | Sin permiso en `getAuthContext`; `caja:get`, supervisión de consulta o ADMINISTRADOR/SUPERADMIN | Historial de cajas paginado, por sucursal. Ver [Historial](#historial-de-cajas--apicajas) |
| `/api/cajas/abiertas` | GET | `caja_supervision:get` en `getAuthContext`; además se relee de la base (`caja_supervision:page` + `:get`, ADMINISTRADOR o SUPERADMIN) | Monitor de las cajas abiertas de las sucursales supervisadas, sólo lectura. Ver [Monitor y consolidados](#monitor-y-consolidados-de-cajas--apicajasabiertas-y-apicajasconsolidado) |
| `/api/cajas/consolidado` | GET | Igual que `/api/cajas/abiertas` | Consolidado de sólo lectura por sucursal y por comercio: cajas abiertas, flujos del período y arqueos cerrados. Ver [Monitor y consolidados](#monitor-y-consolidados-de-cajas--apicajasabiertas-y-apicajasconsolidado) |
| `/api/gastos` | GET · POST · PUT · DELETE | `caja:get` / `caja:set` | Gastos de la caja de la sucursal (con su autor); POST, PUT y DELETE resuelven la caja en la transacción y responden 409 si la caja ya se cerró o el gasto ya fue modificado o eliminado. El autor lo asigna el servidor |
| `/api/conceptos-gastos` | GET · POST | `caja:get` / `caja:set` | Conceptos de gasto (sin nombres repetidos) |
| `/api/cobros` | GET | `caja:get` | Facturas pendientes de cobro de la sucursal activa (modo "puesto de caja separado"), de la más vieja a la más nueva |
| `/api/cobros/[id]` | POST | `caja:set` | Cobrar una factura pendiente en la caja de la sucursal activa, que tiene que ser la de emisión de la factura (409 si es de otra sucursal), y autorizarla en ARCA después del commit; devuelve `datosImpresion` para el ticket y el bloque `fiscal` con el estado real de la autorización (más `arcaStatus` de siempre; el cobro queda hecho aunque ARCA falle). El reclamo es condicional: 409 si ya fue cobrada. Si el cobro incluye cuenta corriente y el cliente tiene plazo, la factura guarda su vencimiento contado desde el **día del cobro** (si ya tenía uno, no cambia) |

### Caja actual — `/api/caja`

Los permisos **no** se deciden con el JWT: cada variante relee usuario, roles y acceso a la sucursal de la base (`consultarSesionCaja()` / `resolverSesionCaja()`).

Capacidades (módulo `caja_supervision`, etiqueta "Supervisión de caja", con `page`/`get`/`set`; no se asigna a ningún rol por migración):

| Capacidad | Requiere |
|---|---|
| Consultar | `caja:get` con acceso a la sucursal, o supervisión de consulta (`caja_supervision:page` + `:get`). En `POR_USUARIO`, con `caja:get` a secas solo se ve la caja propia |
| Operar | `caja:set` con acceso a una sucursal **activa**; en `TURNO_UNICO` y `POR_USUARIO` solo el responsable (titular) de la apertura; en `COMPARTIDA`, cualquiera con esos permisos mientras el responsable siga habilitado |
| Cierre ordinario | `caja:set` y ser el responsable de la apertura (en las tres modalidades); un operador con `caja:set` no cierra la caja de otro |
| Cierre excepcional | `caja_supervision:page` + `:get` + `:set` y acceso a la sucursal; `caja_supervision:set` solo no habilita operar. Cierra **cualquier** caja abierta de la sucursal |

ADMINISTRADOR (de su comercio) y SUPERADMIN tienen consulta y cierre excepcional sobre todas las sucursales de su comercio, sin asignación de rol. Los permisos de `caja_supervision` no incluyen `caja:set`: supervisar no es operar. Una caja ya cerrada solo se consulta. En `POR_USUARIO`, si el titular pierde `caja:set`, acceso o queda bloqueado, **su** caja queda sin escrituras ni cierre ordinario (`SUSPENDIDA`) y las demás siguen operando.

**GET** — según el parámetro:

| Consulta | Respuesta |
|---|---|
| `?id={cajaId}` | La caja del comercio (la sucursal sale de la caja, no del query). 400 id inválido; 404 si no existe; 403 sin acceso a su sucursal (las históricas sin sucursal solo las ve ADMINISTRADOR/SUPERADMIN). Una caja `POR_USUARIO` **ajena** solo la ve la supervisión con acceso a su sucursal (403 con `caja:get` a secas). `{ resumenFinanciero, inconsistencias, desfases, listaMovimientos: { total, mostrados, truncada }, caja }`. El resumen sale de **todas** las `FormaPago` (sin el límite de 50): `caja.Movimiento` es la lista de pantalla, truncada a 50 |
| `?soloAbierta=true&sucursalId=` | La caja abierta de la sucursal —en `POR_USUARIO`, **la propia del usuario**, nunca la de otro cajero— o `caja: null`, más `sesion`: `modalidad`, `modalidadCajasAbiertas` (modalidad de las cajas abiertas de la sucursal aunque ninguna sea del usuario; sirve para decir "Abrí tu caja"), `responsable { id, nombre }`, `esResponsable`, `suspendida` y `capacidades { consultar, operar, cerrarOrdinariamente, cerrarExcepcionalmente }`. Las capacidades son informativas: cada escritura las vuelve a resolver con locks. 400 sin `sucursalId`; 404 sucursal que no es del comercio; 403 sin consulta. Sin locks: no frena a las ventas. El aviso "Caja abierta por otro usuario" solo se crea en `TURNO_UNICO` |
| `?sucursalId=&historial=true&page=&limit=` | Listado paginado `{ data, pagination }` de las cajas de esa sucursal. Sin `sucursalId` solo lista las históricas sin sucursal, y únicamente para ADMINISTRADOR/SUPERADMIN (403 al resto). Sin supervisión de consulta (solo `caja:get`), las cajas `POR_USUARIO` de otros usuarios no se listan (misma regla que `/api/cajas`). El historial por sucursales con filtros está en `/api/cajas` |

`resumenDia` **se retiró** (SPEC-CAJA-002 T10): el parámetro `?resumenDia=true` ya no tiene rama propia y se ignora (responde como el listado normal). Para el resumen de un día o un período por sucursal y por comercio, usar [`/api/cajas/consolidado`](#monitor-y-consolidados-de-cajas--apicajasabiertas-y-apicajasconsolidado).

Los movimientos de la caja que traen un comprobante (`?id=` y `?soloAbierta=true`) incluyen su `FacturaElectronica` con `Estado`, `EstadoTecnico`, `CbteNumero`, `CAE` y `Observaciones`: `CajaActual` calcula con eso el estado fiscal visible ([SPEC-FISC-003](../Specs/integridad-concurrencia-fiscal/spec.md)).

`Caja.Ganancia` se escribe una vez al abrir (siempre 0) y **no** es la ganancia real; usar `GananciaVentas`, que no es efectivo y no entra en el arqueo.

**POST** (`caja:set`) — `?sucursalId=` obligatorio; body `{ montoInicial }` (≥ 0). Abre la caja en una sola transacción: `caja-config` compartido → autorización compartida → `caja:{tenant}:{sucursal}` **exclusivo** (las aperturas se serializan por sucursal). La modalidad efectiva de la sucursal se copia a `Caja.ModalidadCaja` y no cambia durante la sesión. Responde `{ caja }`. En `POR_USUARIO` abren varios usuarios en la misma sucursal (una caja propia por usuario).

| Código | Cuándo |
|---|---|
| 400 | Falta o es inválido `sucursalId`; JSON inválido; `montoInicial` negativo o mayor al máximo (`{ error }` como texto) |
| 401 | Usuario no encontrado |
| 403 | Sin acceso a la sucursal; sin permiso para abrir la caja en esa sucursal |
| 404 | Sucursal inexistente, de otro comercio o inactiva |
| 409 | Ya hay una caja abierta (`{ error, cajaAbierta: { Id, FechaApertura, UsuarioApertura, ModalidadCaja } }`): en `TURNO_UNICO` y `COMPARTIDA`, la de la sucursal (el mensaje cambia si es propia, compartida o de otro turno); en `POR_USUARIO`, solo **la propia** del usuario en esa sucursal (las de otros cajeros no impiden abrir); conflicto de concurrencia |

Una caja abierta del mismo usuario en **otra** sucursal no impide abrir esta (CAJA-4 por sucursal). La notificación "Caja abierta sin cerrar" del 409 solo se crea en `TURNO_UNICO` con una caja ajena.

**PATCH `?accion=cerrar&sucursalId=`** — cierre terminal, en una sola transacción de hasta 30 s. En `getAuthContext` no se pide permiso: la capacidad se decide dentro de la transacción (un supervisor sin `caja:set` puede cerrar en excepción). Body ordinario: `{ montoCierre, motivoDiferencia? }`. Body excepcional: además `{ cajaId, motivoCierreExcepcional }` (los dos juntos; `cajaId` puede ser **cualquier** caja abierta de esa sucursal y del comercio; un `cajaId` en el body implica cierre excepcional). Un `cajaId` ajeno sin la capacidad de cierre excepcional es 403 y no se lee la caja. El ordinario cierra siempre la caja propia: en `POR_USUARIO`, la del titular.

Orden dentro de la transacción: sesión con locks (`caja:{tenant}:{sucursal}` **exclusivo**) → capacidad → cobros pendientes de la sucursal (sólo bloquean el ordinario; en `POR_USUARIO`, solo si es la última caja operativa) → ledger completo → integridad → arqueo → `updateMany` condicionado a `FechaCierre IS NULL`. Escribe `FechaCierre`, `UsuarioCierreId`, `MontoCierre` (efectivo contado, redondeado a centavos), `EfectivoEsperadoCierre`, `DiferenciaCierre` (contado − esperado), `MotivoDiferencia`, `TipoCierre` (`ORDINARIO` | `EXCEPCIONAL`), `MotivoCierreExcepcional` y el snapshot `ResumenFinancieroCierre` con `VersionResumenCierre = 1`. Si la diferencia no es cero, el motivo es obligatorio (hasta 500 caracteres). La notificación y el email de cierre salen después del commit y nunca hacen fallar el cierre.

Respuesta: `{ caja, arqueo { efectivoEsperado, montoContado, diferencia, motivoDiferencia, tipoCierre, motivoCierreExcepcional }, resumenFinanciero { version, montoInicial, filas, totales, efectivoEsperado, cuentaCorriente }, desfases, pendientesNoAsignados, pendientesExceptuados, pendientesInformados }`.

| Código | Cuándo |
|---|---|
| 400 | `accion` distinta de `cerrar` (`{ error }`); falta `sucursalId`; JSON inválido; `montoCierre` inválido; excepcional sin `cajaId` o sin motivo (`{ error }` como texto); hay diferencia y falta el motivo (`VALIDATION_ERROR`, `details.campo = motivoDiferencia`) |
| 401 | Usuario no encontrado |
| 403 | Sin acceso a la sucursal; cierre ordinario sin `caja:set`; cierre excepcional sin la capacidad; cierre ordinario de quien no es el responsable (`details.motivo = NO_ES_RESPONSABLE`; en `POR_USUARIO`, "No podés operar ni cerrar ordinariamente la caja de otro usuario"); un `cajaId` ajeno sin cierre excepcional; sesión suspendida (`SESION_SUSPENDIDA`: titular revocado o `COMPARTIDA` sin responsable habilitado; solo queda el cierre excepcional) |
| 404 | Sucursal inexistente o de otro comercio |
| 409 | No hay caja abierta en la sucursal (en `POR_USUARIO`, "No tenés una caja abierta en esta sucursal"); el `cajaId` indicado no es una caja abierta de esa sucursal; **`COBROS_PENDIENTES`**, sólo en el cierre ordinario (`details.codigo`, `details.pendientesCount`: facturas A/B/C pendientes de cobro de **esa** sucursal; no usa el estado fiscal ni la cuenta corriente; los pendientes sin sucursal no bloquean, se informan en `pendientesNoAsignados`; en `POR_USUARIO` solo si es la **última caja operativa**, con `details.ultimaCajaOperativa = true`); **`INTEGRIDAD_FINANCIERA_INCONSISTENTE`** (`details.codigo`, `details.inconsistencias`: un pago asociado a cajas, direcciones o actores incompatibles); la caja ya fue cerrada; conflicto de concurrencia (`details.motivo = CONCURRENCIA`) |

Los pendientes bloquean sólo el cierre ordinario: el excepcional los exceptúa (V11), no cambia su estado y devuelve su cantidad en `pendientesExceptuados`. En `POR_USUARIO` (CAJA2-RN-07), el cierre ordinario con pendientes se permite si quedan **otras cajas operativas** en la sucursal (abiertas, con titular que conserva `caja:set` y acceso; las suspendidas no cuentan) y devuelve la cantidad en `pendientesInformados`; si es la última, responde 409 `COBROS_PENDIENTES`. La integridad del ledger bloquea ambos. Una sesión cerrada no se reabre ni admite escrituras.

Orden de locks de Postgres (único, en `src/lib/caja/` y `src/lib/db/lock.ts`): `caja-config:{tenant}` → `auth-usuario:{tenant}:{usuario}` → `auth-rol:{tenant}:{rol}` (ids ascendentes; compartidos en las escrituras, exclusivos en las revocaciones) → `caja:{tenant}:{sucursal}` → contador y filas. **D1 (SPEC-CAJA-002):** las escrituras financieras toman `caja:{tenant}:{sucursal}` en modo **compartido** (dos cajeros no se esperan); apertura, cierre, cambio de modalidad y baja o desactivación de la sucursal lo toman **exclusivo**. Toda transacción de caja fija `lock_timeout = 5 s`: si vence responde 409 `CONCURRENCIA`, tanto por un lock advisory como por una consulta del ORM que espera una fila.

### Historial de cajas — `/api/cajas`

`GET`. Sin permiso en `getAuthContext`: la autorización se relee de la base y exige `caja:get`, supervisión de consulta (`caja_supervision:page` + `:get`) o ADMINISTRADOR/SUPERADMIN (403 si no). Solo lectura, sin locks.

- **Alcance por sucursal:** ADMINISTRADOR y SUPERADMIN ven todas las sucursales de su comercio (también las dadas de baja); un `?sucursalId=` ajeno al comercio es 404. El resto ve solo las sucursales que tiene asignadas: sin `sucursalId` lista las suyas y con una no asignada responde 403 `{ error: "No tienes acceso a esta sucursal" }`.
- **Filtros:** `q` (nombre, apellido o DNI de quien abrió), `estado` (`todas` | `abierta` | `cerrada`, también en mayúscula; otro valor es 400), `responsableId` (usuario que abrió la caja), `modalidad` (`TURNO_UNICO` | `COMPARTIDA` | `POR_USUARIO`), `tipoCierre` (`ORDINARIO` | `EXCEPCIONAL`), `usuarioCierreId` (usuario que cerró), `fechaDesde`, `fechaHasta` y `page`/`limit`. Los filtros se validan con Zod (400 si el id no es un entero positivo o el enum no existe), se suman al alcance por sucursal y nunca lo amplían. Sin supervisión de consulta (solo `caja:get`), las cajas `POR_USUARIO` de otros usuarios no se listan, ni con `responsableId`; las `TURNO_UNICO` y `COMPARTIDA` se ven como siempre. Las fechas `YYYY-MM-DD` se interpretan en hora Argentina y `fechaHasta` incluye **todo** ese día (límite superior exclusivo a las 00:00 del día siguiente).
- **Respuesta:** `{ data, pagination: { total, page, limit, totalPages, hasNextPage, hasPreviousPage } }`. Cada caja trae sucursal, modalidad, usuarios de apertura y cierre, y los campos del arqueo (`EfectivoEsperadoCierre`, `DiferenciaCierre`, `MotivoDiferencia`, `TipoCierre`, `MotivoCierreExcepcional`; vacíos en las cajas cerradas antes del snapshot). `GananciaVentas` de las cajas de la página sale de una sola consulta agrupada.

### Monitor y consolidados de cajas — `/api/cajas/abiertas` y `/api/cajas/consolidado`

Sólo `GET`, de lectura: no toman locks, no escriben y no operan (la supervisión nunca vende, cobra ni gasta). Permiso: `caja_supervision:get` en `getAuthContext` y, además, la autorización se relee de la base (`caja_supervision:page` + `:get`, ADMINISTRADOR o SUPERADMIN): 403 si no. Quien tiene sólo `caja:get` no ve cajas ajenas.

- **Alcance por sucursal:** ADMINISTRADOR y SUPERADMIN ven todas las sucursales de su comercio (hoy también las dadas de baja: pendiente de revisar, ver [ROADMAP](ROADMAP.md)); el resto, sólo las asignadas en `UsuarioSucursal`. `?sucursalId=` ajeno es 403 (404 si un ADMINISTRADOR pide una que no es de su comercio). Sin `sucursalId`, todas las autorizadas (el comercio). El comercio sale siempre de la sesión.
- **Importes:** número con 2 decimales (`Decimal` ya convertido). La cuenta corriente va aparte como crédito (`creditoOtorgado` / `creditoRecibido`) y nunca entra al efectivo ni al total de caja.

**`GET /api/cajas/abiertas?sucursalId=&responsableId=`** — monitor.

- **Respuesta:** `{ data, total, permisos: { cierreExcepcional } }`. Cada caja: `id`, `sucursalId`, `sucursalNombre`, `titular { id, nombre }`, `modalidad`, `fechaApertura`, `ultimaActividad` (último movimiento o gasto; sin ninguno, la apertura), `estado` (`ACTIVA` | `SUSPENDIDA`: el titular ya no puede operar), `fondoInicial`, `entradasEfectivo`, `salidasEfectivo`, `efectivoEsperado` (`fondoInicial + entradasEfectivo - salidasEfectivo`), `totalesPorMedio[] { tipoPago, entradas, salidas, neto }`, `cuentaCorriente { creditoOtorgado, creditoRecibido, cantidad }`, `integro` e `inconsistencias` (pagos con una asociación incompatible). `permisos.cierreExcepcional` dice si el usuario puede el cierre excepcional.
- **Filtros:** `sucursalId` y `responsableId` (usuario que abrió la caja), enteros positivos (400 si no). Sin paginación: son las cajas abiertas.
- Una sola lectura de filas monetarias para todas las cajas (sin una consulta por caja).

**`GET /api/cajas/consolidado?sucursalId=&desde=&hasta=`** — consolidado, sin fondo propio, sin arqueo y sin movimientos.

- **Período:** `desde` / `hasta` en `YYYY-MM-DD` hora Argentina (`hasta` incluye todo ese día; una fecha-hora se respeta tal cual). Sin fechas, hoy; con una sola, ese día. 400 si no se puede interpretar, si `desde` no es anterior a `hasta` o si supera 366 días.
- **Respuesta:** `{ data: { periodo { desde, hasta }, alcance { todasLasAutorizadas, sucursales[] }, cajasAbiertas, flujosPeriodo, arqueosCerrados } }`, con tres bloques que nunca se mezclan:
  - `cajasAbiertas` (A): cajas abiertas ahora, sin importar el período. `total` y `porSucursal[]` con `cantidad`, `fondoInicial`, `entradasEfectivo`, `salidasEfectivo`, `efectivoEsperado`, `tarjeta`, `cheque`, `transferencia` (netos), `totalCaja`, `porMedio[]` y `cuentaCorriente`; y `cajas[]` con cada sesión (mismo contrato que el monitor).
  - `flujosPeriodo` (B): flujos con `Movimiento.Fecha` / `Gasto.Fecha` dentro del período, de cajas abiertas y cerradas, **sin fondo inicial** y con cada `FormaPago.Id` una sola vez. `total` y `porSucursal[]` con `cantidadFormasPago`, `entradas`, `salidas`, `neto`, `efectivoNeto`, `porMedio[]`, `cuentaCorriente` e `inconsistencias` (pagos excluidos por una asociación incompatible).
  - `arqueosCerrados` (C): cajas cerradas en el período (`FechaCierre`), con lo que se guardó al cerrar, sin recalcular. `total` y `porSucursal[]` con `cantidad`, `cantidadLegacy`, `fondoInicial`, `efectivoEsperado`, `montoContado` y `diferencia`; y `arqueos[]` con titular, usuario de cierre, `tipoCierre`, motivos, importes y `snapshot` (`V1` | `LEGACY` | `NO_SOPORTADO` | `INVALIDO`). Los cierres anteriores al snapshot van marcados `legacy: true`, con sólo los importes persistidos y `totalesPorMedio: null`.
- Una lectura de filas monetarias por bloque (A y B); C sale de una sola consulta de cajas.

## Clientes

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/clientes` | GET · POST · PATCH · DELETE | `clientes:get` / `clientes:set` | CRUD de clientes (`?Id=` trae uno). Plazo de pago: `DiasPlazoPago` (entero de 0 a 365 o vacío = sin plazo) en el alta y la edición, y se devuelve en `Persona_Cliente.DiasPlazoPago` (y como `diasPlazoPago` en las respuestas de POST y PATCH); con la cuenta corriente apagada o en el Consumidor Final responde 400, y apagar la cuenta corriente borra el plazo. El listado devuelve además `SaldoCtaCte`, `VencidoCtaCte` y `DiasAtrasoCtaCte` por cliente (saldo único de la cuenta corriente: una Nota de Crédito a cuenta corriente resta). **Comercio proveedor** ([SPEC-PROV-003](../Specs/portal-proveedores/vinculos-comerciales/spec.md)): el listado y `?Id=` suman `VinculoPuntoX: { id, estado } | null` por cliente (una consulta por lote); para una tienda la respuesta no cambia |
| `/api/CtaCteCliente` | GET · POST | `clientes:get` / `clientes:set` | Cuenta corriente. **GET** `?clienteId=`: movimientos con saldo acumulado y `saldoTotal` (los de siempre), más `resumen { saldo, vencido, diasAtraso, enEspera }`, `facturasPendientes` (`id`, `tipo`, `numero`, `fecha`, `pendiente`, `vencimiento`, `vencida`) y, en cada movimiento, `vencimiento`, `pendiente`, `estadoPago` (`PAGADA`, `PARCIAL` o `PENDIENTE`), `vencida`, `esperaFactura` y `facturaImputadaId`; solo lee movimientos del comercio de la sesión. **POST**: registra un pago (404 si el cliente no es del comercio); el body es estricto (`.strict()`: un campo de más, incluido `esperaFactura`, da 400) y acepta `facturaImputadaId` opcional, la factura a la que se aplica (400 si no existe en el comercio, no suma al debe, no tiene deuda de este cliente o ya está pagada); el pago usa la sucursal del header (o la predeterminada) y su caja (`clientes:set` + `caja:set`); rechaza `TipoPago` 4. Ver [SPEC-CTA-001](../Specs/portal-proveedores/plazo-pago-deuda-vencida/spec.md) |

## Proveedores y compras

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/proveedores` | GET · POST · PATCH · DELETE | `proveedores:get` / `proveedores:set` | CRUD de proveedores (`?Id=` trae uno) |
| `/api/proveedores/cta-cte` | GET · POST | `proveedores:get` / `proveedores:set` | Cuenta corriente del proveedor y pagos (404 si el proveedor no es del comercio); el pago usa la sucursal del header (o la predeterminada) y su caja (`proveedores:set` + `caja:set`); rechaza `TipoPago` 4 |
| `/api/compras` | POST | `compras:set` | Registrar una compra (stock, costos, pagos) en la sucursal del header (o la predeterminada); la caja se resuelve en la transacción (`compras:set` + `caja:set`) y responde 409 si no hay caja abierta |
| `/api/compras/productos` | GET | `compras:get` | Búsqueda de productos con precio de costo |

## Productos y catálogos

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/productos` | GET · POST · PATCH · DELETE | `productos:get` / `productos:set` | CRUD de artículos y combos (filtros, bajo stock). PATCH con `StockAnterior` aplica la diferencia de stock. **Lo reservado** ([SPEC-PROV-005](../Specs/portal-proveedores/pedidos-b2b-reserva/spec.md)): el GET suma `CantidadReservada` de la sucursal (0 en un combo); si el PATCH baja el stock de la sucursal por debajo de lo reservado, responde **400 `STOCK_BAJO_COMPROMETIDO`** ("Hay N reservadas para pedidos: el stock quedaría por debajo", `details.reservado`) sin escribir nada, salvo que llegue `confirmarBajoComprometido: true` (D15; los pedidos conservan su reserva). Sin reservas, igual que antes |
| `/api/productos/[id]` | GET | `productos:get` | Un artículo con stock y precios |
| `/api/productos/con-precios` | GET | `productos:get` | Artículos con sus precios por lista |
| `/api/productos/ultimo-codigo` | GET | `productos:get` | Próximo código interno libre |
| `/api/productos/buscar-foto` | GET | `productos:get` | Foto por código de barras (cache propio u OpenFoodFacts) |
| `/api/productos/buscar-foto-texto` | GET | `productos:get` | Foto por descripción (OpenFoodFacts) |
| `/api/precios/actualizar-masivo` | PATCH | `productos:set` | Actualización masiva de costos o del % de ganancia de las listas (sin costo, el artículo se omite) |
| `/api/listas-precios` | GET · POST · PATCH · DELETE | `productos:get` / `productos:set` | Listas de precios |
| `/api/marcas` | GET · POST · PATCH · DELETE | `productos:get` / `productos:set` | Marcas (sin nombres repetidos) |
| `/api/rubros` | GET · POST · PATCH · DELETE | `productos:get` / `productos:set` | Rubros (sin nombres repetidos) |
| `/api/unidades-medidas` | GET · POST · PATCH · DELETE | `productos:get` / `productos:set` | Unidades de medida (sin nombres repetidos) |
| `/api/ivas` | GET · POST · PATCH · DELETE | `productos:get` / Superadmin | Tasas de IVA (catálogo global de la plataforma) |

## Sucursales

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/sucursales` | GET · POST · DELETE | `sucursales:get` / `sucursales:set` | Listar, crear (controla el plan) y dar de baja (`?Id=`). Las respuestas traen la modalidad de caja: `modalidadCajaPropia` (`null` = hereda), `modalidadCajaEfectiva` y `modalidadHeredada`. El alta acepta `modalidadCaja` (`TURNO_UNICO`, `COMPARTIDA` o `POR_USUARIO`). La baja con la caja abierta da 409; la de la sucursal que es el depósito de pedidos del proveedor, 400 "Es el depósito de pedidos: cambialo antes en el perfil" ([SPEC-PROV-005](../Specs/portal-proveedores/pedidos-b2b-reserva/spec.md) D16) |
| `/api/sucursales/[id]` | GET · PATCH · DELETE | `sucursales:get` / `sucursales:set` | Ver, editar, activar/desactivar una sucursal. PATCH acepta `modalidadCaja` (`null` vuelve a heredar la del comercio; ausente no la toca). Cambiar la modalidad **efectiva**, desactivar o dar de baja una sucursal con la caja abierta responde 409; toma `caja-config` y el lock de la sucursal para serializarse con las aperturas. Desactivar (PATCH) o dar de baja (DELETE) la sucursal que es el depósito de pedidos del proveedor responde 400 "Es el depósito de pedidos: cambialo antes en el perfil" (SPEC-PROV-005 D16) |
| `/api/sucursales/cambiar` | POST | Sesión | Cambiar la sucursal activa del usuario |

## Empleados, roles y auditoría

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/empleados` | GET · POST · PUT · PATCH · DELETE | `empleados:get` / `empleados:set` | CRUD de empleados y su usuario (alta con contraseña o invitación). Bloquear, dar de baja, cambiar el rol o las sucursales de un usuario toma el lock de autorización `auth-usuario` (exclusivo): espera a las escrituras de caja en curso y frena a las nuevas |
| `/api/empleados/cambiar-password` | PUT | `empleados:set` | Cambiar la contraseña de otro empleado (no la del dueño) |
| `/api/empleados/reenviar-invitacion` | POST | `empleados:set` | Reenviar la invitación por email |
| `/api/roles` | GET · POST · PATCH · DELETE | `empleados:get` / `empleados:set` | Roles y sus permisos (no se puede crear tipo SUPERADMIN). Editar o borrar un rol toma el lock `auth-rol` (exclusivo), igual que las revocaciones de empleados. El módulo `caja_supervision` (Supervisión de caja) se asigna acá. `POST` y `PATCH` responden 400 si una clave es de un módulo de otro tipo de comercio (tienda/proveedor; desde SPEC-PROV-003, `vinculos` es solo de proveedores y `marketplace` solo de tiendas) y no escriben nada ([SPEC-PROV-002](../Specs/portal-proveedores/tenant-proveedor/spec.md)) |
| `/api/permisos` | GET | Sesión | Permisos del usuario actual |
| `/api/auditoria-empleados` | GET | `auditoria:get` | Bitácora de acciones sobre empleados |

## Configuración del comercio

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/configuracion` | GET · PUT | `configuracion:get` / `configuracion:set` | Perfil del negocio y preferencias (guardado atómico con el nombre del comercio). Incluye la modalidad de caja del comercio: `modalidadCajaPredeterminada` (`TURNO_UNICO` por defecto, `COMPARTIDA` o `POR_USUARIO`); `modalidadCajaPredeterminadaDisponible` se retiró (las tres están disponibles). Cambiar la modalidad con alguna sucursal que **hereda** y tiene la caja abierta da 409 (`details.sucursales` lista cuáles). Sin permiso responde 403. El interruptor `puestoCajaSeparado` ("Separar venta y cobro") es independiente de la modalidad |
| `/api/configuracion/preferencias` | GET · PUT | `configuracion:get` / `configuracion:set` | Preferencias de venta |
| `/api/configuracion/notificaciones` | GET · PUT | `configuracion:get` / `configuracion:set` | Interruptores de notificaciones y emails |
| `/api/configuracion/branding` | GET · PUT | `configuracion:get` / `configuracion:set` | Logo y colores |
| `/api/configuracion/fiscal` | GET · PUT | `configuracion:get` / `configuracion:set` | Datos fiscales y facturación electrónica |
| `/api/configuracion/fiscal/certificados` | POST · DELETE | `configuracion:set` | Subir / borrar el certificado de ARCA (cifrado) |
| `/api/configuracion/fiscal/puntos-venta` | GET · PUT | `configuracion:get` / `configuracion:set` | Punto de venta de ARCA por sucursal |
| `/api/configuracion/fiscal/arca/verificar` | GET | `configuracion:get` | Probar la conexión con ARCA |
| `/api/configuracion/seguridad` | GET · PUT | Sesión / `configuracion:set` | Políticas de seguridad (2FA, bloqueo, sesiones, aviso de dispositivo) |
| `/api/configuracion/seguridad/sesiones` | GET | `configuracion:get` | Sesiones activas |
| `/api/configuracion/seguridad/sesiones/cerrar-otras` | POST | `configuracion:set` | Cerrar las demás sesiones del usuario |
| `/api/configuracion/seguridad/dispositivos` | GET · DELETE | `configuracion:get` / `configuracion:set` | Dispositivos de confianza |
| `/api/configuracion/seguridad/estadisticas` | GET | `configuracion:get` | Tarjetas de la pantalla de seguridad |
| `/api/configuracion/seguridad/auditoria` | GET | `configuracion:get` | Eventos de seguridad recientes |
| `/api/tenant` | GET · PUT | Sesión / `configuracion:set` | Nombre del comercio |
| `/api/onboarding/complete` | POST | `configuracion:set` | Terminar el onboarding inicial |
| `/api/perfil/foto` | PATCH | Sesión | Foto de perfil del usuario |

## Dashboard y analíticas

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/dashboard/summary` | GET | Sesión | Ventas, gastos y neto del día de la sucursal |
| `/api/dashboard/payment-methods` | GET | Sesión | Cobranza del día por medio de pago |
| `/api/dashboard/top-products` | GET | Sesión | Más vendidos del día |
| `/api/dashboard/low-stock` | GET | Sesión | Inventario crítico (stock ≤ mínimo) |
| `/api/dashboard/arca` | GET | `facturacion:get` o `comprobantes:get` sobre la sucursal activa (ADMINISTRADOR y SUPERADMIN, todo; releídos de la base) | Estado de la configuración de ARCA y comprobantes de la sucursal activa de los últimos 5 días: `porEstado` con los 8 estados visibles (los rechazos sintéticos históricos cuentan como `No`, no como `Rechazada`) y, por compatibilidad, `pendientes` (`No` + `Pendiente`) y `rechazadas` (`Rechazada`). Sin permiso o sin acceso a la sucursal responde 403; sin sucursal activa, 400 |
| `/api/analiticas/kpis` | GET | `analiticas:get` | KPIs del período (`?sucursal=`) |
| `/api/analiticas/graficas` | GET | `analiticas:get` | Series para los gráficos |
| `/api/analiticas/complementarios` | GET | `analiticas:get` | Panel de gastos del período por concepto |

## Notificaciones y suscripción

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/notificaciones` | GET · POST · PATCH | Sesión (escritura: administrador) | Notificaciones in-app del usuario (POST: 400 si `UsuarioId` no es del comercio) |
| `/api/suscripcion/estado` | GET | Sesión | Estado de la suscripción para el banner |

## Datos geográficos y fiscales (públicos)

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/provincias` | GET | Pública | Provincias |
| `/api/departamentos` | GET | Pública | Departamentos de una provincia |
| `/api/localidades` | GET | Pública | Localidades de un departamento |
| `/api/condiciones-iva` | GET | Pública | Condiciones frente al IVA |

## Públicas (sin sesión)

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/c/[token]` (página) | — | Pública, mismo límite por IP que el PDF | Resumen del comprobante compartido y botón "Descargar PDF". `noindex`; cada apertura suma un acceso. Ver [SPEC-COMP-002](../Specs/link-compartir-comprobante/spec.md) |
| `/api/publico/comprobantes/[token]/pdf` | GET | Pública, límite por IP (30 por minuto) | PDF A4 de un comprobante a partir de su link para compartir. El comercio sale del link; si no existe, está anulado o el comprobante está dado de baja responde 404 con el mismo mensaje. Ver [SPEC-COMP-002](../Specs/link-compartir-comprobante/spec.md) |
| `/invitacion/[token]` (página) | — | Pública, mismo límite por IP que la API | "{Proveedor} te invita a comprarle por PuntoX": logo, nombre y vigencia; "Ya uso PuntoX: entrar" (va a `/signin?callbackUrl=/compras/marketplace/vincular/{token}`) y "Todavía no uso PuntoX" (WhatsApp a `NEXT_PUBLIC_WHATSAPP_COMERCIAL`, o `NEXT_PUBLIC_WHATSAPP_RENOVACION`; sin ninguno, un texto). `noindex`; nada del cliente invitado. Ver [SPEC-PROV-003](../Specs/portal-proveedores/vinculos-comerciales/spec.md) |
| `/api/publico/invitaciones/[token]` | GET | Pública, límite por IP (30 por minuto) | Siempre 200 con exactamente `{ proveedor: { nombre, logo } \| null, vigente }`: token inexistente → `{ proveedor: null, vigente: false }`; usada, revocada o vencida → `vigente: false`. No devuelve nada del cliente invitado (R9). `no-store` y `noindex` |

## Portal del proveedor (`/api/portal-proveedor/*`)

Solo para comercios de tipo **proveedor**: `getAuthContext({ req, tipoComercio: "PROVEEDOR" })` responde 403 "Esta función es solo para proveedores" a una tienda (también al superadmin). La guardia `src/app/api/tipo-comercio-rutas.test.ts` exige el tipo en cada ruta de esta carpeta.

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/portal-proveedor/perfil` | GET · PATCH | Comercio `PROVEEDOR`; solo ADMINISTRADOR o SUPERADMIN (sin permiso de módulo, el empleado recibe 403) | `GET`: `{ perfil: { descripcion, depositoPedidosId, depositoPedidosNombre, fechaActualizacion }, comercio: { razonSocial, nombreFantasia, cuit, logo, direccion, telefono, celular, email }, sucursales: [{ id, nombre }] }` (los datos de `comercio` salen de `Configuracion`; `sucursales` son las activas, para el selector). `PATCH { descripcion?, depositoPedidosId? }` (estricto, al menos un campo; descripción hasta 1.000 caracteres, vacía = sin descripción): responde `{ perfil }`. El depósito tiene que ser una sucursal activa del comercio, si no 400 y no cambia nada. Un proveedor sin perfil lo recibe al guardar. El comercio sale de la sesión. **Pedidos** ([SPEC-PROV-005](../Specs/portal-proveedores/pedidos-b2b-reserva/spec.md)): `perfil` y el PATCH suman `montoMinimoPedido` (0 a 999.999.999.999; 0 = sin mínimo), `aceptaContraEntrega`, `aceptaAnticipado`, `diasToleranciaDeudaVencida` (entero de 0 a 365), `revisarTodosLosPedidos` y `permiteRetiro`; cambiar el depósito con pedidos abiertos responde 400 "Hay N pedidos sin entregar en {sucursal}: terminalos antes de cambiar el depósito" (D16) |
| `/api/portal-proveedor/vinculos` | GET · PATCH | `vinculos:get` / `vinculos:set` | Vínculos con tiendas ([SPEC-PROV-003](../Specs/portal-proveedores/vinculos-comerciales/spec.md)). **GET** paginado (hasta 50) con `?estado=` (uno o varios separados por coma) y `?q=` (razón social, fantasía o CUIT de la tienda): filas `{ id, estado, origen, mensajeSolicitud, motivoEstado, fechaSolicitud, fechaEstado, tienda: { nombre, razonSocial, cuit, localidad, sucursalEntrega }, cliente: { id, nombre } \| null }`; `?Id=` devuelve el vínculo con los datos de la tienda (D10: fiscales, contacto y sucursal de entrega) y `clientesSugeridos` (mismo CUIT, sin vínculo). Vínculo de otro proveedor: 404. **PATCH** `{ id, accion: APROBAR \| RECHAZAR \| SUSPENDER \| BLOQUEAR \| REACTIVAR, motivo?, cliente?: { personaClienteId } \| { crear: {…} }, condiciones? }` (estricto): transiciones de D2 (otra, 409 con el estado actual); motivo obligatorio al suspender y bloquear; aprobar asocia un cliente propio (409 "Ese cliente ya está vinculado con otra tienda") o lo crea con los datos de la tienda (400 con `details.faltan`; 409 si el mail ya lo usa otro cliente), con lista de precios, cuenta corriente, límite y plazo. Cambio condicional por estado (carrera: 409). Avisa a la tienda |
| `/api/portal-proveedor/invitaciones` | GET · POST · DELETE | `vinculos:get` / `vinculos:set` | Invitaciones a clientes. **GET** paginado con `?q=` (nombre del cliente): `{ id, cliente, canal, estado: VIGENTE \| USADA \| VENCIDA \| REVOCADA, venceEn, fechaCreacion, usadaEn, url }` (`url` solo si está vigente). **POST** `{ personaClienteId, canal: WHATSAPP \| EMAIL \| LINK }`: cliente con CUIT válido (400 "Cargá el CUIT del cliente para invitarlo") y sin vínculo aprobado, suspendido o bloqueado (409); revoca las vigentes del cliente y responde 201 `{ id, token, url, venceEn, canal, whatsapp?, emailEnviado? }`; por email, 400 si el cliente no tiene mail y el límite de emails del comercio (20 por hora). El token son 16 bytes al azar, vence a los 30 días y es de un solo uso. **DELETE** `?Id=` revoca una vigente (409 si ya no lo está) |
| `/api/portal-proveedor/publicaciones` | GET · POST · PATCH · DELETE | `publicaciones:get` / `publicaciones:set` | Publicaciones para clientes ([SPEC-PROV-004](../Specs/portal-proveedores/publicaciones-proveedor/spec.md)).<br><br>**GET** paginado (`limit` de hasta 9999, la opción "Todas") con `?q=` (descripción o código de barras), `?visibilidad=SOLO_CLIENTES\|PAUSADA`, `?aviso=con_avisos` e `?incluirQuitadas=true`. Cada fila trae `{ id, articulo: { id, codigo, codigoBarra, descripcion, foto, marca, rubro, descuentaStock, dadoDeBaja }, visibilidad, nombreUnidadVenta, unidadesPorBulto, cantidadMinima, multiploVenta, mostrarStock, permitePedirSinStock, descripcionLarga, quitada, fechaPublicacion, disponible, precio, lista, avisos[] }`:<br>• `disponible` es el stock del depósito de pedidos;<br>• `precio` y `lista` son los de la lista que vería una tienda sin lista propia;<br>• `avisos` dice "Sin precio en la lista X", "Artículo dado de baja", "Por ahora solo se publican artículos por unidad" o "No tenés listas de precios".<br>`?Id=` devuelve una fila; si es de otro comercio, 404.<br><br>**POST** `{ articuloIds (1 a 500), configuracion? }` (estricto) publica varios a la vez en una transacción y responde 201 `{ publicadas, republicadas, yaPublicadas, rechazadas: [{ articuloId, descripcion, motivo }] }`:<br>• rechaza los artículos por peso, los combos, los dados de baja y los que no son del comercio;<br>• vuelve a publicar los que estaban quitados, con la configuración nueva.<br><br>**PATCH** edita con `{ id, ... }` o hace una acción masiva con `{ ids, cambios }`. `cambios` lleva exactamente uno de estos grupos: `visibilidad`, `{ cantidadMinima, multiploVenta }`, `{ nombreUnidadVenta, unidadesPorBulto }` o `{ quitar: true }`. La acción masiva responde `{ actualizadas }`. Cantidades de 1 a 100.000; si el mínimo no es múltiplo del múltiplo, 400 "La cantidad mínima tiene que ser múltiplo de N".<br><br>**DELETE** `?Id=` quita o vuelve a publicar `{ success, id, quitada }`:<br>• 400 si el artículo ya no se puede publicar;<br>• 409 si la publicación cambió en el medio.<br><br>Nunca modifica artículos, precios ni stock. El `disponible` de cada fila descuenta lo reservado por pedidos (SPEC-PROV-005) |
| `/api/portal-proveedor/pedidos` | GET · POST · PATCH | `pedidos_b2b:get` / `pedidos_b2b:set` | Pedidos B2B que recibe el proveedor ([SPEC-PROV-005](../Specs/portal-proveedores/pedidos-b2b-reserva/spec.md); [módulo](modules/pedidos-b2b.md)).<br><br>**GET** la bandeja paginada (hasta 100) con `?estado=` (uno o varios separados por coma: `EN_REVISION`, `PENDIENTE`, `CANCELADO`, `RECHAZADO`), `?origen=`, `?clienteId=` y `?q=` (número `PED-000123`/`123` o palabras del nombre del cliente): filas `{ id, numero, numeroTexto, cliente: { id, nombre }, tienda \| null, origen, estado, estadoTexto, total, formaEntrega, motivoRevision, fecha }`. `?Id=` devuelve el detalle: cliente con sus datos de contacto, tienda, sucursal de entrega, depósito, condición de pago, forma de entrega, total, mínimo aplicado, notas, motivo y detalle de la revisión, motivo del rechazo, fechas, quién lo creó y quién lo aceptó, `resumen` (D20), renglones `{ codigo, descripcion, codigoBarra, unidad, unidadesPorBulto, cantidad, reservada, aReponer, precioUnitario, subtotal }` y la **línea de tiempo completa** con el usuario de cada evento. Pedido de otro proveedor: 404.<br><br>**POST** pedido `INTERNO` (D10) `{ clienteId, renglones: [{ articuloId, cantidad }], condicionPago, formaEntrega?, notas? }` (estricto; nunca precios ni totales): cualquier cliente del proveedor y cualquier artículo activo por unidad (los publicados respetan su mínimo y múltiplo). `?validar=true` responde **200** `{ guardado: false, validacion }` con errores, avisos de D7 y renglones calculados, sin guardar; si guarda, **201** `{ guardado: true, pedido, avisos }`: queda `PENDIENTE` y reserva, sin pasar por revisión. Monto mínimo no alcanzado: 400 `MONTO_MINIMO_NO_ALCANZADO`; retiro sin `permiteRetiro` o condición no aceptada: 400.<br><br>**PATCH** `{ id, accion }` (estricto): `ACEPTAR` (solo `EN_REVISION`; reserva lo que hay y lo demás queda a reponer; responde `{ id, numeroTexto, estado, renglones, hayAReponer }`), `RECHAZAR` con `motivo` obligatorio (`EN_REVISION` o `PENDIENTE`; libera la reserva) o `CAMBIAR_FORMA_ENTREGA` con `formaEntrega` (`REPARTO` o `RETIRO`; avisa a la tienda). Una acción que el estado no permite: **409** "El pedido está {estado}: no se puede {acción}" (también si otro usuario lo cambió antes); una acción del otro lado: 403. Los estados solo cambian con `transicionarPedido()` (D18) |
| `/api/portal-proveedor/pedidos/resumen` | GET | `pedidos_b2b:get` | `{ enRevision }`: cuántos pedidos `EN_REVISION` tiene el proveedor de la sesión, para el número del menú "Pedidos" |

## Marketplace de la tienda (`/api/marketplace/*`)

Solo para comercios de tipo **tienda**: `getAuthContext({ req, tipoComercio: "TIENDA" })` responde 403 "Esta función es solo para tiendas" a un proveedor. La guardia `src/app/api/tipo-comercio-rutas.test.ts` exige el tipo en cada ruta de esta carpeta. Ver [SPEC-PROV-003](../Specs/portal-proveedores/vinculos-comerciales/spec.md), [SPEC-PROV-004](../Specs/portal-proveedores/publicaciones-proveedor/spec.md) y [SPEC-PROV-005](../Specs/portal-proveedores/pedidos-b2b-reserva/spec.md).

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/marketplace/proveedores/buscar` | GET | `marketplace:get`; límite por usuario (20 por minuto) | `?cuit=` exacto: solo comercios proveedor activos con ese CUIT válido. Sin resultado (o CUIT de otra tienda, inválido o el propio): `{ proveedor: null }`. Con resultado: `{ proveedor: { tenantId, razonSocial, nombreFantasia, logo, localidad, descripcion }, vinculo: { id, estado, motivoEstado } \| null, proveedoresLocalesSugeridos }` |
| `/api/marketplace/vinculos` | GET · POST · PATCH | `marketplace:get` / `marketplace:set` | **GET** paginado con `?estado=`: `{ id, estado, origen, motivoEstado, mensajeSolicitud, fechaSolicitud, fechaEstado, proveedor (perfil público), sucursalEntrega, proveedorLocal }`. **POST** `{ proveedorTenantId, sucursalEntregaId, mensaje?, proveedorLocal: { proveedorId } \| { crear: {…} } }`: solicitud (201, `PENDIENTE`); la tienda necesita un CUIT válido (400 "Cargá el CUIT de tu comercio en Configuración para vincularte con proveedores"), la sucursal tiene que ser propia y activa, y el proveedor local se asocia o se crea (400 con `details.faltan`); desde `RECHAZADO` o `CANCELADO` reutiliza la fila; en otro estado, 409. Avisa al proveedor. **PATCH** `{ id, accion: CANCELAR, motivo? }` (avisa al proveedor) o `{ id, accion: CAMBIAR_SUCURSAL, sucursalEntregaId }`. Vínculo de otra tienda: 404 |
| `/api/marketplace/invitaciones/[token]` | GET · POST | `marketplace:get` / `marketplace:set` | **GET**: `{ valida: false, mensaje }` (200) o `{ valida: true, proveedor, venceEn, vinculo: { estado } \| null, proveedoresLocalesSugeridos }`; nada del cliente invitado. **POST** `{ sucursalEntregaId, proveedorLocal }`: acepta. Si el CUIT de la tienda coincide con el del cliente invitado queda `APROBADO` con ese cliente; si no, `PENDIENTE` para que decida el proveedor. Ya vinculados: 409 "Ya estás vinculado con este proveedor" (la invitación no se usa). La invitación se marca usada con una actualización condicional: dos aceptaciones simultáneas crean un solo vínculo (la segunda, 400 "La invitación venció o ya se usó…") |
| `/api/marketplace/sucursales` | GET | `marketplace:get` | Sucursales activas de la tienda (`{ id, nombre, direccion }`) para elegir la de entrega sin el permiso de Sucursales |
| `/api/marketplace/catalogo` | GET | `marketplace:get` | Catálogo de los proveedores con vínculo `APROBADO` o `SUSPENDIDO` ([SPEC-PROV-004](../Specs/portal-proveedores/publicaciones-proveedor/spec.md)). Sale todo de `src/lib/marketplace/catalogo.ts`, con una lista cerrada de campos.<br><br>**Parámetros:** `?q=` (descripción, marca o código de barras), `proveedorId`, `marcaId`, `rubroId`, `orden=az\|nuevos` y `page`/`limit` (12 por defecto, hasta 48).<br><br>**Respuesta:** `{ data, pagination, filtros: { proveedores: [{ id, nombre, disponible }], marcas, rubros }, sinProveedores }`. Cada item trae `{ publicacionId, articuloId, proveedor, descripcion, descripcionLarga, foto, codigoBarra, marca, rubro, alicuotaIva, unidadVenta: { nombre, unidades }, cantidadMinima, multiploVenta, precio, precioPorUnidad, precioSinIva, stock: { tipo, cantidad?, texto } }`.<br>• **Precio:** el de la lista del cliente asociado; si no tiene, el de la por defecto; si no hay, el de la primera por nombre.<br>• **Sin precio:** el artículo no aparece.<br>• **Precio sin IVA:** solo si la tienda es Responsable Inscripta.<br>• **Stock:** el disponible del depósito de pedidos (`Stock − CantidadReservada`, desde SPEC-PROV-005).<br><br>Un proveedor con la suscripción bloqueada no aporta artículos y figura con `disponible: false`. Un `proveedorId` no visible devuelve una lista vacía.<br><br>Nunca devuelve costo, ubicación, otras listas ni stock de otras sucursales |
| `/api/marketplace/carrito/validar` | POST | `marketplace:get` | Valida el carrito de un proveedor ([SPEC-PROV-005](../Specs/portal-proveedores/pedidos-b2b-reserva/spec.md) D3); **no guarda nada**. Body `{ proveedorId, renglones: [{ articuloId, cantidad }] }` (estricto: precios o totales de más dan 400; hasta 500 renglones). Responde `{ proveedor, renglones: [{ articuloId, descripcion, foto, cantidad, unidadVenta, cantidadMinima, multiploVenta, precioUnitario, subtotal, disponible, aReponer, cantidadAReponer, error: { codigo, texto } \| null }], total, percepcionEstimada: null, montoMinimo, faltante, puedeEnviar, motivoNoEnviar, deuda: { etiqueta, saldo, vencido, diasAtraso, aCuentaDePedidos }, condicionesPago, ofreceRetiro, deposito, sucursalEntregaId }`.<br>• **Precio:** el de la lista de la tienda, con la misma resolución que el catálogo (D11).<br>• **Errores por renglón:** `MINIMO`, `MULTIPLO`, `SIN_STOCK`, `NO_DISPONIBLE`, `SIN_PRECIO`, `CANTIDAD_INVALIDA`.<br>• **Stock:** `disponible` y `cantidadAReponer` solo si la publicación muestra el stock exacto; con rango, `null` y "No hay stock suficiente de X para esa cantidad" (D23).<br>• **Total:** con IVA y sin percepciones; `percepcionEstimada` es `null` mientras la spec 4 esté pospuesta (D22).<br>• **`deuda`:** la cuenta de la tienda con ese proveedor, "Según {proveedor}" (D13).<br>Sin vínculo: 404; vínculo que no deja pedir o proveedor no disponible: 409 |
| `/api/marketplace/pedidos` | GET · POST · PATCH | `marketplace:get` / `marketplace:set` | Mis pedidos ([SPEC-PROV-005](../Specs/portal-proveedores/pedidos-b2b-reserva/spec.md); [módulo](modules/pedidos-b2b.md)). Solo los de la tienda de la sesión (`TiendaTenantId`), incluidos los internos que el proveedor cargó a su nombre; uno ajeno es 404.<br><br>**GET** paginado (hasta 100) con `?estado=` (uno o varios) y `?proveedorId=`: filas `{ id, numero, numeroTexto, proveedor: { id, nombre }, origen, estado, estadoTexto, resumen, motivoRechazo, condicionPago, formaEntrega, total, cantidadRenglones, hayAReponer, fechaCreacion }` (sin `?q=`). `?Id=` el detalle: renglones (`cantidad`, `reservada`, `aReponer`, precio y subtotal), sucursal de entrega, `depositoRetiro` (si es para retirar), notas y la **línea de tiempo de la tienda**: solo los eventos `VisibleTienda`, sin nombres de empleados ("Distribuidora Norte aceptó el pedido"), con el motivo de la revisión en el envío (D19).<br><br>**POST** (`marketplace:set`) envía el pedido `{ proveedorId, renglones, condicionPago, sucursalEntregaId, notas?, formaEntrega? }` (estricto) y responde **201** `{ pedido: { id, numero, numeroTexto, estado, enRevision, motivoRevision, detalleRevision, total, montoMinimo, hayAReponer } }`. Todo se recalcula en la transacción (R2): precios del momento, mínimo y múltiplo, disponible, monto mínimo (400 `MONTO_MINIMO_NO_ALCANZADO` con `minimo`, `faltante` y `total` en `details`), condición de pago (400 si no está permitida), retiro (400 "Este proveedor no ofrece retiro en el local") y motivos de revisión (D7). Sin motivos queda `PENDIENTE` y reserva (un renglón sin stock suficiente da 400 y no se crea nada, salvo que la publicación permita pedir sin stock); con un motivo queda `EN_REVISION` sin reservar. Vínculo bloqueado o que no deja pedir: 409.<br><br>**PATCH** (`marketplace:set`) `{ id, accion: "CANCELAR" }`: cancela un pedido `EN_REVISION` o `PENDIENTE` y libera lo reservado; en otro estado, 409 "El pedido está {estado}: no se puede cancelar". Avisa al proveedor |
| `/api/marketplace/proveedores/[id]` | GET | `marketplace:get` | `[id]` es el comercio del proveedor. Responde `{ id, nombre, perfil: { logo, razonSocial, nombreFantasia, localidad, descripcion } \| null, estadoVinculo, motivoEstado, disponible }`. Responde 404 "No encontramos a este proveedor" si no hay vínculo `APROBADO` o `SUSPENDIDO`, o si el id no es numérico |

## Panel del superadmin (`/api/admin/*`)

Todas exigen **Superadmin**.

| Ruta | Métodos | Para qué |
|---|---|---|
| `/api/admin/dashboard` | GET | Resumen de la plataforma |
| `/api/admin/tenants` | GET · PATCH · DELETE | Comercios: listar (devuelve `tipo`; filtro `?tipo=TIENDA\|PROVEEDOR`, otro valor da 400), editar (plan, vencimiento, renovar, activar) y eliminar. `changePlan` rechaza con 400 un plan de otro tipo ("Ese plan es para proveedores" / "…para tiendas"); ninguna acción cambia el tipo |
| `/api/admin/tenants/[id]` | GET | Detalle de un comercio (incluye `tipo`) |
| `/api/admin/tenants/[id]/usuarios` | GET · PATCH | Usuarios del comercio: contraseña, bloqueo, transferir propiedad |
| `/api/admin/tenants/[id]/reset` | GET · POST | Simular / ejecutar el reset de tienda |
| `/api/admin/planes` | GET · POST · PATCH · DELETE | Planes, sus límites y `TipoComercio` (`TIENDA`, `PROVEEDOR` o vacío = para los dos). `GET ?tipo=` devuelve los del tipo o sin tipo (otro valor da 400). `PATCH` responde 409 si se marca un plan solo para un tipo mientras lo usan comercios del otro ("Este plan lo usan tiendas: no se puede marcar solo para proveedores" / "…lo usan proveedores…para tiendas") y no escribe; pasarlo a vacío (para los dos) siempre se puede. Ver [SPEC-PROV-002](../Specs/portal-proveedores/tenant-proveedor/spec.md) |
| `/api/admin/auditoria` | GET | Auditoría de la plataforma |
| `/api/admin/check-subscriptions` | GET | Revisión manual de suscripciones |
| `/api/admin/configuracion/perfil` | GET · PUT | Perfil de la plataforma |
| `/api/admin/configuracion/preferencias-venta` | GET · PUT | Preferencias de venta por defecto |
| `/api/admin/imagenes-cache` | GET | Cache compartido de fotos por código de barras |
| `/api/admin/imagenes-cache/[id]` | PATCH · DELETE | Reemplazar / borrar una foto del cache |
| `/api/admin/notificaciones` | GET | Notificaciones del superadmin |
| `/api/admin/notificaciones/marcar-leidas` | POST | Marcar todas como leídas |

## Tareas programadas

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/cron/resumen-diario` | GET | Cron | Resumen del día anterior (07:00 Argentina) |
| `/api/cron/suscripciones` | GET | Cron | Avisos de vencimiento y bloqueos (09:00 Argentina) |
| `/api/cron/lotes-fiscales` | GET | Cron | Red de seguridad de los lotes de autorización fiscal: retoma los lotes frenados (abiertos, con pendientes, sin lease vigente y sin movimiento hace 5 min) llamando a su continuación (01:30 Argentina) |

El alta de un comercio desde el panel del superadmin no es una ruta de API: es la server action `src/app/actions/register-tenant.ts`.
