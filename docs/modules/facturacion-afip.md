# Módulo: Facturación electrónica (ARCA / ex AFIP)

**Actualizado:** 14 de diciembre de 2026 (integridad y concurrencia fiscal, [SPEC-FISC-003](../../Specs/integridad-concurrencia-fiscal/spec.md))

Autorización de Facturas, Notas de Crédito y Notas de Débito **A, B y C** en el Web Service de Facturación Electrónica (WSFEv1) de ARCA para obtener el **CAE**. El login (WSAA) usa `@arcasdk/core`; las llamadas a WSFEv1 (último autorizado, consulta y solicitud de CAE) las hace un cliente propio (`src/lib/services/wsfev1.client.ts`, con `soap` como dependencia directa) para poder ponerles un tiempo máximo.

---

## 1. Cuándo se factura electrónicamente

Un comprobante va a ARCA si se cumplen **todas** estas condiciones (`isFacturacionElectronicaHabilitada` en `src/lib/services/facturacion.service.ts`):

1. Es un tipo fiscal: Factura A/B/C, Nota de Crédito o Nota de Débito (`TIPOS_COMPROBANTE_FISCAL = [1, 2, 3, 6, 10]`). Presupuestos y remitos nunca van.
2. El plan del comercio incluye ARCA (`planIncluyeAFIP`; hoy **todos** los planes lo incluyen).
3. El comercio tiene el interruptor encendido (`Configuracion.AfipHabilitado`) y cargó certificado y clave.
4. **Cuándo**: al emitir el comprobante; las facturas del modo "puesto de caja separado" se emiten sin cobrar y se autorizan **al cobrarlas** en Caja › Cobros (`POST /api/cobros/[id]`), con el punto de venta de la sucursal donde se emitieron.

**La autorización fiscal es siempre posterior a la operación comercial.** Si ARCA rechaza, no responde o se cae, la venta, el cobro, el stock, la cuenta corriente y la caja quedan como estaban: el comprobante igual queda guardado y se autoriza después. Una falla fiscal nunca revierte nada comercial.

## 2. Flujo

```mermaid
flowchart TD
    V[Venta / Cobro / NC / ND] --> C[Comprobante local guardado<br/>en una transacción]
    C --> H{¿ARCA habilitada?}
    H -->|No| L[Queda solo local: No aplica]
    H -->|Sí| F[autorizarComprobante<br/>por fases, sobre la serie fiscal]
    F --> P{Prevalidación local}
    P -->|Falla| E[No: error de prevalidación<br/>sin número ni reserva]
    P -->|Ok| S[Lease + reserva del número<br/>SerieFiscal]
    S --> A[FECAESolicitar<br/>fuera de toda transacción]
    A -->|A con CAE| OK[Sí: AUTORIZADO]
    A -->|R explícito| R[Rechazada<br/>libera el número]
    A -->|Timeout, red o respuesta ambigua| I[Por verificar<br/>conserva la reserva]
    I --> VR[Verificar / Recuperar]
    R --> P2[Corregir y reprocesar]
```

## 3. Tipos de comprobante

La letra sale de la condición de IVA del comercio y del cliente (`letraFacturaLocal` en `src/lib/constants/afip.ts`):

| Emisor | Receptor | Letra |
|---|---|---|
| Responsable Inscripto | Responsable Inscripto o **monotributista** (RG 5003/2021) | A |
| Responsable Inscripto | Consumidor final, exento, no alcanzado, del exterior… | B |
| Monotributista o exento | Cualquiera | C |

Las notas no tienen letra propia: usan la de la factura que corrigen (`getCbteTipoNotaCredito` / `getCbteTipoNotaDebito`).

### Condición IVA del receptor (RG 5616/2024)
Se informa en `CondicionIVAReceptorId` con los códigos de la tabla oficial de ARCA "Tipos de responsables" (`condicionIvaAfipDesdeDescripcion`): 1 Responsable Inscripto, 4 exento, 5 consumidor final, 6 monotributo, 13 monotributista social, 15 IVA no alcanzado ("No Responsable" se informa así), 16 monotributo promovido. Antes de pedir el CAE se valida que la letra corresponda a esa condición (`letraValidaParaReceptor`); si no, no se envía y el mensaje dice qué comprobante corresponde.

| Comprobante | Tipo local | A | B | C |
|---|---|---|---|---|
| Factura | 1 / 2 / 3 | 1 | 6 | 11 |
| Nota de Débito | 10 | 2 | 7 | 12 |
| Nota de Crédito | 6 | 3 | 8 | 13 |

Las notas se envían con la factura asociada (`CbtesAsoc`), en el mismo `FECAESolicitar`:

- `PtoVta` y `Nro` son los que **autorizó ARCA** (los de `FacturaElectronica`), no el número interno (`Comprobante.Numero`).
- `Cuit` es el CUIT del propio comercio (`arcaConfig.cuit`), no el del cliente. Falta confirmar en homologación que ARCA lo acepta (ver [ROADMAP](../ROADMAP.md)).
- Si el comercio usa ARCA y la factura asociada no tiene CAE, la nota **no se crea** (ARCA la rechazaría). Sin ARCA (por ejemplo, Plan Básico), las notas se crean igual, solo locales.

La investigación completa está en [archivo/nota-credito-afip.md](../archivo/nota-credito-afip.md).

## 4. Reglas

- **Punto de venta por sucursal**: `Sucursal.PuntoVentaAfip` (1–9998), configurable en Configuración › Fiscal (`/api/configuracion/fiscal/puntos-venta`).
- **Entorno**: `Configuracion.AfipEntornoProduccion` (falso = homologación). Si se usan certificados de homologación en producción, el error lo explica.
- **Certificados**: `.crt` y `.key` cifrados con AES-256-GCM (`crypto.service.ts`); se guarda el vencimiento (`AfipCertificadoVence`). Los certificados, el token y el sign de WSAA nunca se guardan en intentos ni eventos ni se escriben en los logs.
- **Comprobante A**: exige cliente Responsable Inscripto o monotributista con CUIT válido. La Factura A sin esos datos no se guarda (`POST /api/comprobantes`, ver [ventas.md](ventas.md)); una nota A cuyo cliente quedó sin CUIT no se envía y avisa.
- **Comprobante A a monotributista**: el ticket lleva la leyenda de la Ley 27.618. Se guarda en la foto de los datos de impresión (`leyendaFiscal` dentro de `datosImpresion`, `src/lib/comprobantes/datosImpresion.ts`), que devuelven la venta, el cobro y el detalle del comprobante.
- **Foto al autorizar** ([SPEC-COMP-001](../../Specs/datos-impresion-comprobante/spec.md)): cuando ARCA da el CAE (también si se recupera un CAE que ARCA había dado pero no llegó a guardarse), la foto se vuelve a tomar, así lo impreso coincide con lo autorizado aunque el comercio o el cliente hayan cambiado mientras estaba pendiente. Con CAE la foto ya no cambia. Si falla, el CAE se guarda igual y se registra el error.
- **Descuento global (A/B)**: neto e IVA se calculan con el descuento y cierran al centavo con el total (probado en homologación el 03/12/2026).
- **Ticket**: con CAE imprime el número que autorizó ARCA (no el interno) y el QR fiscal. Una factura, NC o ND **sin CAE** imprime "DOCUMENTO NO VÁLIDO COMO FACTURA" y, si el comercio usa ARCA, "PENDIENTE DE AUTORIZACIÓN ARCA" (`leyendasSinCae()`).
- **Día del comprobante en hora Argentina** ([SPEC-COMP-002](../../Specs/link-compartir-comprobante/spec.md), D9): `diaComprobante()` (`src/lib/comprobantes/fechaComprobante.ts`) es la única fuente del día para el `CbteFch` que se informa a ARCA, el QR del ticket y el del PDF. Una fecha `AAAA-MM-DD` se guarda al mediodía de Argentina, así cualquier conversión da el mismo día.
- **QR de ARCA** (RG 4291): `armarUrlQrArca()` en `src/lib/comprobantes/qrArca.ts`, con la fecha de emisión. El receptor va como "sin identificar" (campos opcionales para ARCA).
- **Factura A4 en PDF** (link para compartir): con CAE, el neto y el IVA por alícuota salen de `FacturaElectronicaIva`, lo mismo que se informó; sin CAE se calculan desde los renglones con la regla del ticket (`discriminacionIva.ts`). No se crean links nuevos para una factura o nota sin autorizar (estados distintos de `Sí` y `No aplica`).
- **Límites**: 30 pedidos a ARCA por minuto por comercio (`arcaComercio`); crear lotes de reproceso, 5 cada 5 minutos (`arcaLoteComercio`).
- **Dashboard**: tarjetas con los comprobantes de la sucursal activa contados por estado visible, sin límite de días, y el "Estado" de la configuración (`/api/dashboard/arca`). Hace falta `facturacion:get` o `comprobantes:get`.

## 5. Integridad y concurrencia fiscal (SPEC-FISC-003)

Con varias cajas por sucursal (`COMPARTIDA`, `POR_USUARIO`) o varios comercios que comparten CUIT, punto de venta y tipo, muchas operaciones piden CAE a la vez en la misma numeración de ARCA. Esta sección explica cómo se evita que dos comprobantes pidan o consoliden el mismo número, y qué hace cada pantalla ante lo incierto. Todo el diseño parte de una idea: **un número que pudo haber salido hacia ARCA no se vuelve a usar hasta tener evidencia de qué pasó**.

### 5.1 La serie fiscal y su coordinador (`SerieFiscal`)

- **Clave de la serie:** `(CUIT del emisor, entorno producción u homologación, punto de venta, tipo de comprobante)`. **No lleva `TenantId`**: ARCA numera por esa clave, no por comercio de PuntoX. Dos comercios que comparten CUIT, entorno, punto de venta y tipo (caso típico de homologación) comparten la serie y se serializan entre sí; para aislar pruebas hay que usar CUIT o punto de venta distintos. La clave sale de la configuración fiscal vigente al empezar el intento y queda **congelada** en el intento: si después cambian el punto de venta o el CUIT, el intento en vuelo se consolida y se recupera con su identidad original.
- **Lease:** cada solicitud toma la serie con un lease de **60 segundos** (`LeaseOwner`, `LeaseExpiraEn`). Con un lease vigente, otra solicitud recibe 409 reintentable ("serie ocupada") y no espera dentro de la transacción. El lease se renueva antes de enviar y se libera al terminar.
- **Fencing:** cada vez que alguien reclama la serie sube un contador monotónico (`FenceToken`). Toda escritura del dueño pregunta, en la misma sentencia, si sigue siendo el dueño con ese token. Un proceso que se pausó y despierta con un token viejo **no escribe nada en la serie ni envía** si todavía no había enviado; si ya había enviado y la respuesta llega tarde, solo deja una constancia (evento `RESPUESTA_TARDIA`) para auditar y no pisa al dueño vigente. El fencing protege la base local: no cancela una solicitud ya enviada a ARCA.
- **Reserva durable:** antes de enviar a ARCA, en una transacción corta, el intento queda guardado con el número, la identidad congelada y el payload normalizado (sin secretos), y la serie apunta a él (`ReservaActivaIntentoId`). Mientras exista una reserva activa **nadie más asigna número en esa serie**. Solo se libera cuando ARCA autoriza (`A`), rechaza de forma explícita (`R`), o hay evidencia de que no se envió nada (por ejemplo, falló el login WSAA antes de llegar a WSFEv1). Un timeout, un corte de red o una respuesta ambigua **liberan el lease pero conservan la reserva**.
- **Transacciones cortas:** hay una transacción para tomar el lease, otra para reservar el número y guardar el snapshot, y otra para consolidar el resultado. **Nunca hay una transacción ni un lock abierto durante una llamada a ARCA.** No se usan advisory locks de sesión (el pooler de Supabase no los garantiza).
- **Tiempo máximo:** 25 segundos por llamada SOAP (también el login WSAA). Un timeout deja el comprobante en `Por verificar`, nunca en `Rechazada`.
- **Nada se borra:** ni la factura propia, ni la de otro comprobante que choque con un número, ni los intentos, ni las constancias. Antes de esta spec el código borraba esos registros al reintentar o ante un conflicto de número; eso se eliminó.

### 5.2 Fases de una autorización (`autorizarComprobante`)

1. **Prevalidación local** (sin lease ni número): permisos y acceso a la sucursal del comprobante (en la ruta), plan, certificados, punto de venta, letra y condición del receptor, CUIT, fecha, importes y comprobante asociado. Si falla queda **`No`** con el detalle, sin número y sin reserva (`ERROR_PREVALIDACION`). Si el comprobante ya está autorizado, la respuesta es idempotente. Si ya tiene una solicitud incierta con número, no pide un número nuevo: deriva a Verificar / Recuperar.
2. **Lease y fencing** sobre la serie (409 reintentable si está ocupada; 409 "serie aguardando verificación" si hay una reserva activa).
3. **Número, snapshot y reserva:** fuera de transacción consulta el último autorizado; en una transacción corta fenced verifica que nadie tenga ese número (también los históricos del mismo comercio), guarda el intento `SOLICITANDO` con el payload congelado y fija la reserva.
4. **Solicitud a ARCA** (`FECAESolicitar`) fuera de toda transacción, con timeout de 25 s.
5. **Consolidación fenced:** `A` con CAE autoriza (recalcula `DatosImpresion`, libera lease y reserva); `R` explícito registra el rechazo confirmado y libera el número; error de transporte, timeout, respuesta vacía, parcial o ambigua queda `Por verificar` con la reserva conservada. Una respuesta tardía de un proceso que ya perdió el fencing se guarda como evidencia sin tocar la serie.

La respuesta de `autorizarComprobante()` conserva la forma de siempre y suma `estadoVisible`, `intentoId` y, si no quedó autorizada, `motivo`.

### 5.3 Intentos y eventos (append-only)

- **`IntentoFacturaElectronica`:** un registro por solicitud (y por acción de recuperación o resolución), con `IntentoNumero`, `TipoAccion` (`SOLICITUD_INICIAL`, `NUEVO_INTENTO`, `VERIFICACION`, `RECUPERACION`, `REPROCESO`, `RESOLUCION_SUPERVISADA`), estado, token de fencing usado, identidad congelada (CUIT, entorno, punto de venta, tipo, número, fecha), payload normalizado sin secretos, resultado, códigos de error, evidencia, usuario, origen (venta, cobro, NC, ND, reproceso, lote) y lote. Un **índice único parcial** impide que haya dos dueños vivos del mismo número (`SOLICITANDO`, `RESULTADO_INCIERTO`, `AUTORIZADO`, `INCONSISTENTE`).
- **`EventoIntentoFiscal`:** constancias que cuelgan de un intento y nunca se modifican: respuestas tardías, verificaciones, recuperaciones y observaciones (por ejemplo, la corrección de un comprobante rechazado). Una verificación **no cuenta como intento de emisión**.
- **Registros de acción:** los intentos `RECUPERACION` y `RESOLUCION_SUPERVISADA` se guardan con el estado técnico `ERROR_PREVALIDACION`, el único que no ocupa un número en el índice parcial (decisión del 13/12/2026, sin migración extra). La API y la pantalla se guían por `TipoAccion`: los muestran como "Acción realizada" (`esRegistroAccion: true`), no como errores de prevalidación.
- **Historial:** `GET /api/facturacion/electronica/[id]/intentos` y la sección "Historial fiscal" del detalle del comprobante. Muestra "Usuario #id" (el nombre llega con FISC-004).

### 5.4 Los 8 estados visibles

El estado técnico (`FacturaElectronica.EstadoTecnico`) se traduce a ocho estados que ve el operador (`src/lib/facturacion/estadoVisible.ts`). `FacturaElectronica.Estado` (`PENDIENTE`, `RECHAZADO`, `AUTORIZADO`) se conserva por compatibilidad.

| Estado visible | Qué significa para el operador | Qué puede hacer |
|---|---|---|
| **Sí** | ARCA autorizó y hay CAE. Es definitivo: no se puede pedir otro. | Imprimir, compartir, ver el detalle. |
| **No** | Todavía no se pidió autorización, o falló una validación local **antes** de enviar (CUIT, punto de venta, letra…). Nada salió hacia ARCA. También los rechazos sintéticos históricos. | **Autorizar** (`comprobantes:set`), corrigiendo antes lo que diga el detalle. |
| **Pendiente** | Aceptado en un lote que todavía no lo procesó. | Esperar o consultar el lote; cancelarlo mientras siga pendiente. |
| **Procesando** | Se está autorizando en este momento (lease vigente). | Esperar unos segundos y consultar de nuevo. No se puede reintentar. |
| **Rechazada** | ARCA respondió de forma explícita que lo rechaza. El número queda libre. | Ver el motivo, corregir fecha o tipo y **reprocesar** (`comprobantes:set`). |
| **Por verificar** | La solicitud pudo haber llegado a ARCA y no hay respuesta definitiva (timeout, corte, respuesta ambigua, lease vencido). **No reemitir.** El número queda reservado. | **Verificar en ARCA** (`comprobantes:get`) y, si corresponde, **Recuperar** (`comprobantes:set`). |
| **Inconsistente** | ARCA tiene en ese número algo distinto de lo que se pidió, o no alcanza la información para probar que es el mismo. La serie queda protegida. | Solo supervisión: **Resolver** (`facturacion_supervision:set`). |
| **No aplica** | No requiere ARCA (presupuestos, remitos, ARCA deshabilitada) o es un histórico con otra modalidad. | Nada fiscal. |

Subestados técnicos (`EstadoTecnicoFiscal`): `NO_FISCAL`, `HISTORICO_OTRA_MODALIDAD` (No aplica); `NO_SOLICITADA`, `ERROR_PREVALIDACION`, `HISTORICO_SIN_EVIDENCIA` (No); `PENDIENTE_PROCESAMIENTO` (Pendiente); `SOLICITANDO` (Procesando, o Por verificar si el lease ya venció); `RESULTADO_INCIERTO` (Por verificar); `RECHAZO_ARCA_CONFIRMADO` (Rechazada); `AUTORIZADO` (Sí); `INCONSISTENTE`.

La venta, el cobro, la nota de crédito y la de débito devuelven un bloque `fiscal` (`estadoVisible`, `mensaje`, `cae`, `cbteNumero`, `intentoId`, `motivo`) además de los campos de siempre (`arcaStatus`, `cae`, `arcaErrores`). `arcaStatus` sigue en su vocabulario viejo (`AUTORIZADO` solo con CAE, `RECHAZADO` solo con rechazo confirmado, `PENDIENTE` para todo lo demás, `null` si no aplica). Las pantallas muestran éxito solo en `Sí` o `No aplica`, rojo en `Rechazada` y amarillo en el resto.

### 5.5 Verificar, Recuperar y Resolver

Las tres usan la **identidad congelada del intento** (no la configuración de hoy; la configuración actual solo aporta las credenciales y solo si son del mismo CUIT y entorno).

- **Verificar en ARCA** (`comprobantes:get`): **solo lectura**. Consulta `FECompConsultar` con la identidad congelada, no toma lease, no consolida, no pide número y no cuenta como intento: deja un evento de verificación. Informa qué observó (`AUTORIZADO_EN_ARCA_COINCIDE`, `DISTINTO_EN_ARCA`, `NO_FIGURA`, `ERROR_CONSULTA`, `NO_CONCLUYENTE`) con el detalle campo por campo (enviado, devuelto, comparable).
- **Recuperar autorización** (`comprobantes:set`): toma el lease de la serie reservada por ese mismo intento, consulta `FECompConsultar` y compara con el payload congelado (rango `CbteDesde`/`CbteHasta`, importes, IVA, tributos, fechas, comprobantes asociados, moneda; los campos que ARCA no devuelve no se inventan). Casos:
  - **A. Coincide por completo y hay CAE:** consolida el CAE, recalcula la foto de impresión y libera la reserva.
  - **B. ARCA tiene un comprobante distinto en ese número** (o lo que devuelve no alcanza para probar que es el mismo): pasa a **Inconsistente**, con la serie protegida. No se adopta el CAE ajeno.
  - **C. ARCA dice que no figura** (aunque el último autorizado sea menor): sigue **Por verificar** y la reserva **no se libera**; una solicitud pudo estar todavía en tránsito.
  - **D. Error transitorio** (timeout, 5xx, WSAA caído): sigue **Por verificar** con la reserva intacta; nunca produce Inconsistente.
  Si otro proceso tiene la serie responde 409 reintentable. Si el comprobante ya estaba autorizado responde `YA_AUTORIZADO`.
- **Resolver inconsistencia** (`facturacion_supervision:set`, ADMINISTRADOR y SUPERADMIN siempre): motivo obligatorio de 10 a 500 caracteres y una de dos acciones, **`REVERIFICAR_Y_CONSOLIDAR`** (vuelve a consultar ARCA y solo consolida si ahora coincide por completo) o **`DERIVAR_A_SOPORTE`** (no cambia el estado: arma una exportación sanitizada de la trazabilidad para soporte). **Prohibido siempre:** ingresar un CAE a mano, vincular una autorización de otro comprobante, cambiar importes, fechas o receptor, borrar la factura o los intentos, y liberar la reserva sin evidencia. Lo que no se puede resolver con reglas verificables queda bloqueado y se deriva a soporte.
- Una factura histórica `PENDIENTE` con número y **sin intento** (anterior a esta spec) no se verifica ni se recupera con la configuración de hoy: Verificar y Recuperar responden 409. Igual protege su número en esa serie. En la base de prueba hay 0 casos.

### 5.6 Lotes de autorización

El reproceso masivo (`POST /api/facturacion/electronica/bulk-reprocesar`) ya no procesa en la misma request: crea un **lote** (`LoteAutorizacionFiscal` con ítems) y responde 202 enseguida. El lote sigue aunque se cierre el navegador.

- **Alta:** en una transacción corta, valida cada comprobante y su sucursal, **excluye con motivo** los autorizados, `Pendiente`, `Procesando`, `Por verificar`, `Inconsistente`, los históricos sin evidencia, los que no tienen sucursal y los de sucursales a las que el usuario no tiene acceso. Orden de procesamiento: día del comprobante, fecha y id. Fecha y tipo opcionales se escriben a mediodía de Argentina en esa misma transacción, solo a los que todavía no tuvieron envío. **No crea rechazos sintéticos ni borra nada.**
- **Procesamiento (decisión D1, opción A):** por **tramos** de unos 35 segundos con `after()` de Next. Cada tramo toma un lease del lote (120 s) para que nunca lo procesen dos a la vez; si quedan ítems, dispara el siguiente tramo con una llamada interna firmada con `Authorization: Bearer CRON_SECRET` (`POST /api/facturacion/lotes/[id]/continuar`; sin `CRON_SECRET` solo se acepta desde localhost y fuera de Vercel).
- **Retomada:** si un tramo murió, el lote queda frenado (lease vencido y pendientes). Lo retoma la próxima consulta de su estado (`GET /api/facturacion/lotes/[id]`) o, como red de seguridad, el **cron diario** `/api/cron/lotes-fiscales` (01:30 hora Argentina), que retoma los frenados hace más de 5 minutos. No hay cron por minuto ni colas externas.
- **Resultado por ítem:** `AUTORIZADO`, `RECHAZADO`, `POR_VERIFICAR`, `OMITIDO` o `CANCELADO`. Si la serie está bloqueada por una reserva activa o por otra autorización en curso, el ítem queda **`OMITIDO`** con el motivo ("Serie aguardando verificación…"): no se reintenta solo, se vuelve a incluir en un lote nuevo. Una prevalidación local que falla también queda `OMITIDO`.
- **Cancelar** (`PATCH` con `{ "accion": "cancelar" }`): solo afecta los ítems todavía `PENDIENTE`; lo que ya se está procesando o tiene resultado sigue su curso.
- **Pantalla:** el modal de emisión masiva de Caja actual muestra el progreso (se consulta cada 2 segundos) y permite cancelar. Una fecha fuera de ±5 días de hoy se corrige con un lote de un solo comprobante y un modal de fecha.

**Desde SPEC-FISC-004:**

- **Pre-resumen** (`POST …/lotes/previa`): cuenta elegibles y excluidos con la misma función que crea el lote (`seleccionarParaLote()`), sin escribir. Admite todos los del filtro, hasta 500.
- **Fuera de plazo:** una factura en `No` con más de 5 días (`DIAS_PLAZO_ARCA`) queda excluida salvo que se elija una fecha nueva.
- **Verificación masiva** (`VERIFICACION_MASIVA`): solo consulta ARCA. La factura no cambia; cada ítem queda `VERIFICADO` con su `ResultadoVerificacion` (`VIGENTE`, `AUTORIZADO_EN_ARCA_COINCIDE`, no figura…). Un error de consulta queda `OMITIDO`.
- **Eventos con lote:** `EventoIntentoFiscal.LoteId` evita repetir en la actividad individual lo que hizo un lote.

### 5.7 Históricos y datos anteriores

La migración `20261211120000_fisc003_serie_fiscal` clasificó lo existente sin inventar nada:

- Las `AUTORIZADO` con CAE quedan intactas (sin CUIT ni entorno guardados: no se infieren de la configuración actual).
- Los `RECHAZADO` **sintéticos** (creados por el viejo reproceso masivo: `DocTipo 99`, sin respuesta de ARCA) quedan como **`HISTORICO_SIN_EVIDENCIA`** (se muestran como `No`). Nunca se tratan como rechazo de ARCA, no entran en lotes automáticos y se revisan de a uno. Se los reconoce por la **ausencia de respuesta de ARCA** (`Resultado` y `ResponseXml` vacíos, `DocTipo 99`), no por número 0.
- Un `PENDIENTE` histórico **con número** es un incierto: protege su número para ese comercio y punto de venta hasta que alguien lo resuelva.
- Los comprobantes fiscales sin factura electrónica aparecen como `No` (o `No aplica` si no requieren ARCA).

Índices únicos parciales (SQL en la migración; Prisma no los modela y `prisma migrate diff` los ignora): dueño vivo único por número en intentos, autorizadas únicas por `(CUIT, entorno, punto de venta, tipo, número)` y, para las históricas sin identidad, por `(TenantId, punto de venta, tipo, número)`. Tres `CHECK` completan la integridad. El `@@unique([TenantId, PuntoVenta, CbteTipo, CbteNumero])` anterior se reemplazó por esos índices y `CbteNumero` pasó a ser opcional (un rechazo confirmado libera el número y el dato queda en el intento).

### 5.8 Corregir un rechazado

`PATCH /api/comprobantes` (`comprobantes:set` y acceso a la sucursal del comprobante) cambia fecha o tipo (Factura A/B/C) solo si el estado es `Rechazada`, `No` por error de prevalidación o `No` sin solicitar. En una sola transacción deja la factura en "sin solicitar" y le limpia número, CAE, resultado e identidad del intento viejo; **el intento anterior queda en el historial** y se registra una constancia con el usuario y el cambio. En cualquier otro estado responde 409. Una factura en `No` **sin registro de ARCA** también se puede corregir (SPEC-FISC-004); como no hay intento donde anotarlo, ese cambio no deja constancia en el historial. Un presupuesto o remito responde 400.

### 5.9 Autorizar al confirmar o después (SPEC-FISC-005)

Todo comercio autoriza **automáticamente** al confirmar (`AUTOMATICA`, el valor de fábrica). En Configuración › Fiscal se puede pasar el comercio, o una sucursal con configuración propia, a `DELEGADA_CONTROLADA`: quien tiene `facturacion:set` ve "Solicitar autorización en ARCA" al emitir una nota y puede dejarla para después.

- **Qué se puede dejar para después:** solo Notas de Crédito y de Débito desde una factura con CAE. Ventas, cobros y las notas que emite el Portal se autorizan siempre al momento.
- **Una sola regla:** `evaluarElegibilidadAutorizacion()` (`politicaAutorizacion.ts`) decide lo que muestra la pantalla y lo que acepta el servidor. Forzarlo por la API da 403 sin permiso o 400 si no corresponde, sin guardar nada.
- **Qué queda guardado:** la nota, el stock, la caja y la decisión (quién, cuándo, con qué regla) en la misma transacción. La nota queda en `No`, sin factura electrónica, y el historial dice que se postergó por decisión y no por una falla.
- **Seguimiento:** se autoriza desde el detalle o en lote. El plazo que se muestra (5 días desde la fecha) es el tope técnico de ARCA, no un plazo legal.
- **Fechas:** ARCA no acepta una fecha de más de 5 días ni anterior a la última autorizada de la misma serie (`avisoFechaArca.ts`). PuntoX avisa y no la envía; la fecha nueva la elige el usuario ("Fecha nueva" del lote). El historial conserva la original.

> **No activar `DELEGADA_CONTROLADA` en un comercio real** hasta que el contador responda `V4` (cuánto se puede demorar una nota). Es una regla de proceso: el código no lo impide y la pantalla lo avisa. Ver [ROADMAP](../ROADMAP.md).

### 5.10 Limitaciones conocidas

- **Dependencia de internals del SDK:** el SDK no admite un timeout, así que el cliente propio de WSFEv1 se armó con `soap` y reutiliza clases internas de `@arcasdk/core` 1.3.1 (versión fija). Una actualización del SDK puede romperlo y hay que revisarlo.
- **Ticket de WSAA en `node_modules`:** sin `ticketStorage`, el SDK guarda el ticket de login dentro de `node_modules`. En un entorno de solo lectura el guardado falla y cada llamada vuelve a loguearse. Revisar en el entorno de despliegue (ROADMAP).
- **`verificarConexionArca` sin timeout:** la prueba de conexión de Configuración › Fiscal no tiene el tope de 25 s del resto.
- **Matching limitado a lo que devuelve `FECompConsultar`:** ARCA no devuelve algunos datos del request (por ejemplo `CondicionIVAReceptorId`). Dos solicitudes que difieran solo en datos que no vuelven son indistinguibles para ARCA; en ese caso no se consolida automáticamente y lo respalda la reserva del número (un solo dueño por número). Lo ambiguo termina en `Inconsistente`.
- **Ventana de milisegundos en los contadores del lote:** el total agregado de un lote se lee y escribe sin lock, así que puede desfasarse unos milisegundos tras perder el lease (`recalcularContadoresLote` lo corrige); el progreso que ve el usuario se calcula desde los ítems y es exacto.
- **El fencing no cancela una solicitud ya enviada:** por eso todo lo que pudo salir a ARCA conserva su reserva hasta tener evidencia.
- **Un incierto frena esa serie:** hasta verificarlo, esa caja no puede facturar en esa serie (mensaje "serie aguardando verificación"); la venta sigue sin factura y se autoriza después.

## 6. Permisos

| Permiso | Para qué |
|---|---|
| `comprobantes:page` / `:get` / `:set` | `get`: consultar comprobantes, ver el historial fiscal y **Verificar en ARCA** (solo lectura). `set`: **reprocesar, autorizar pendientes, Recuperar, corregir un comprobante (PATCH) y el reproceso masivo**. |
| `facturacion:page` / `:get` / `:set` | `get`: tablero y alertas de ARCA (`/api/dashboard/arca`). `set`: elegir la oportunidad de autorización en operaciones elegibles (§5.9). No resuelve inconsistencias. |
| `facturacion_supervision:page` / `:get` / `:set` | `get`: auditar series bloqueadas e inconsistencias. `set`: **Resolver inconsistencia**, con motivo obligatorio. |

- **ADMINISTRADOR y SUPERADMIN** tienen todas las capacidades fiscales, incluida la supervisión, sin asignación de rol.
- La **emisión automática** al vender o cobrar sigue con los permisos comerciales (`ventas:set`, `caja:set`).
- Las rutas no se conforman con el header `x-sucursal-id`: validan el acceso del usuario a la sucursal **del comprobante** (`src/lib/facturacion/autorizacionFiscal.ts`, con los permisos releídos de la base). Un comprobante viejo sin sucursal solo lo gestionan ADMINISTRADOR y SUPERADMIN.

> **Aviso para los roles que ya existen.** Antes, reprocesar, el reproceso masivo y corregir un rechazado pedían `ventas:set`. Ahora piden **`comprobantes:set`**, y el tablero ARCA del dashboard pide `facturacion:get` o `comprobantes:get`. **Ningún rol existente recibe estos permisos solo** (FIS-D09): el administrador tiene que dárselos desde Empleados › Roles a quien deba autorizar, recuperar o reprocesar (la ayuda de cada módulo está en el formulario del rol). Hasta entonces esos empleados siguen vendiendo y cobrando con normalidad, pero pierden esas acciones. ADMINISTRADOR conserva todo. Las claves nuevas se crean en la base al guardar un rol o con `scripts/sync-permisos.ts`.

## 7. Datos (Prisma)

- **`FacturaElectronica`** (1:1 con `Comprobante`): `CbteTipo`, `CbteNumero` (opcional), `PuntoVenta`, `Concepto`, `DocTipo` / `DocNro`, importes (`ImpTotal`, `ImpNeto`, `ImpIva`…), `CAE`, `CAEFchVto`, `Estado`, `EstadoTecnico`, `IntentoVigenteId`, `CuitEmisor`, `EntornoProduccion`, `CbteFch`, `FechaAutorizacionArca`, `Resultado`, request y response guardados para auditoría, `Observaciones`, `Reprocesado`.
- **`FacturaElectronicaIva`**: bases e importes por alícuota.
- **`SerieFiscal`**: coordinador por serie (lease, fence, reserva activa, último autorizado). **`IntentoFacturaElectronica`** y **`EventoIntentoFiscal`**: historial. **`LoteAutorizacionFiscal`** y **`LoteAutorizacionFiscalItem`**: lotes.
- **`DecisionAutorizacionFiscal`** (1:1 con `Comprobante`): notas postergadas por decisión, con usuario, regla, fecha original y plazo de referencia.
- **`Configuracion`** y **`Sucursal`**: `PoliticaAutorizacion` y `SolicitarArcaAlConfirmar` (en la sucursal, vacías = usa las del comercio).
- **`Configuracion`**: `AfipHabilitado`, `AfipEntornoProduccion`, `AfipCertificado`, `AfipClavePrivada`, `AfipCertificadoVence`.

## 8. API

Detalle completo, con códigos de respuesta, en [API.md](../API.md#ventas-comprobantes-y-facturación-electrónica).

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/comprobantes` | GET (`?id=`) · POST · PATCH | `ventas:get` + sucursal · `ventas:set` · `comprobantes:set` + sucursal | Detalle y emisión de comprobantes (con bloque `fiscal`) / corregir un rechazado |
| `/api/comprobantes/nota-credito` | POST | `ventas:set` | Emitir NC desde una factura |
| `/api/comprobantes/nota-debito` | POST | `ventas:set` | Emitir ND sobre una factura |
| `/api/cobros/[id]` | POST | `caja:set` | Cobrar y autorizar una factura pendiente |
| `/api/facturacion/electronica/[id]/reprocesar` | POST | `comprobantes:set` | Reintentar un comprobante (`[id]` es el id del comprobante) |
| `/api/facturacion/electronica/[id]/verificar` | POST | `comprobantes:get` | Verificar en ARCA (solo lectura) |
| `/api/facturacion/electronica/[id]/recuperar` | POST | `comprobantes:set` | Recuperar una autorización incierta |
| `/api/facturacion/electronica/[id]/resolver` | POST | `facturacion_supervision:set` | Resolver una inconsistencia |
| `/api/facturacion/electronica/[id]/intentos` | GET | `comprobantes:get` | Historial fiscal |
| `/api/facturacion/electronica/bulk-reprocesar` | POST | `comprobantes:set` | Crear un lote de autorización |
| `/api/facturacion/lotes/[id]` | GET · PATCH | `comprobantes:get` · `comprobantes:set` | Progreso del lote / cancelarlo |
| `/api/facturacion/lotes/[id]/continuar` | POST | Interna, `CRON_SECRET` | Siguiente tramo del lote |
| `/api/cron/lotes-fiscales` | GET | Cron | Retomar lotes frenados |
| `/api/comprobantes` · `/api/comprobantes/resumen` | GET | `comprobantes:get` | Listado general y contadores por estado |
| `/api/facturacion/actividad` | GET | `comprobantes:get` | Acciones individuales recientes |
| `/api/facturacion/lotes` | GET | `comprobantes:get` | Lotes del comercio |
| `/api/facturacion/lotes/previa` | POST | `comprobantes:get` / `comprobantes:set` | Pre-resumen, sin escribir |
| `/api/facturacion/lotes/verificar` | POST | `comprobantes:get` | Lote de solo consulta |
| `/api/dashboard/arca` | GET | `facturacion:get` o `comprobantes:get` | Estado de ARCA y conteo por estado visible |
| `/api/configuracion/fiscal` | GET · PUT | `configuracion:get` / `configuracion:set` | Datos fiscales e interruptor |
| `/api/configuracion/fiscal/certificados` | POST · DELETE | `configuracion:set` | Certificado y clave |
| `/api/configuracion/fiscal/puntos-venta` | GET · PUT | `configuracion:get` / `configuracion:set` | Punto de venta por sucursal |
| `/api/configuracion/fiscal/politica` | GET · PUT | `configuracion:get` / `configuracion:set` | Cuándo se autoriza en ARCA |
| `/api/facturacion/politica-autorizacion` | GET | `ventas:set` | Si una nota puede autorizarse después |
| `/api/configuracion/fiscal/arca/verificar` | GET | `configuracion:get` | Probar la conexión |

## 9. Pantallas

- **Caja actual** (`CajaActual.tsx`): chip con los 8 estados y acciones por estado y permiso (Autorizar, Verificar en ARCA, Recuperar, `accionesFiscales.ts`); emisión masiva con progreso del lote.
- **Detalle del comprobante:** estado fiscal, sección "Historial fiscal" (intentos y eventos, sin secretos) y, para supervisión, "Resolver inconsistencia" con motivo y descarga de la exportación para soporte.
- **Ventas › Comprobantes** (`/comprobantes`, permiso `comprobantes:page`; SPEC-FISC-004): listado de todas las sucursales del usuario con filtros en la dirección, contadores por estado, acciones por fila y sobre la selección con pre-resumen (`PrevioLoteModal`). Sin ARCA no muestra nada fiscal. El detalle `/comprobantes/[id]` sigue abierto para quien llega desde Ventas, Caja o Clientes.
- **Actividad fiscal** (`?vista=actividad`): lotes con su desglose, que siguen ahí al recargar (`&lote=`), y acciones individuales recientes.
- **Dashboard › Comprobantes:** contadores por estado de la sucursal activa, sin límite de días, con enlace al listado filtrado. `No` es neutral; se destacan `Rechazada`, `Por verificar` e `Inconsistente` cuando hay.
- **Roles:** los tres módulos nuevos, con su ayuda, en el formulario del rol.
- **Venta, cobro, NC y ND:** el aviso depende del estado real (`avisoFiscal.ts`).

## 10. Tests

- **Unitarios**: `src/lib/services/{arca,facturacion}.service.test.ts`, `src/lib/facturacion/*.test.ts` (coordinador, estados, recuperación, matching, lotes, autorización fiscal), `src/app/api/facturacion/**/route.test.ts`, `src/app/api/comprobantes/**/route.test.ts`, `src/app/api/cobros/[id]/route.test.ts`, `src/app/api/dashboard/arca/route.test.ts`, `src/lib/constants/afip.test.ts`, `src/lib/comprobantes/{notaCredito,datosImpresion,qrArca,fechaComprobante,representacion,discriminacionIva}.test.ts`, `src/components/ventas/ComprobanteSelector.test.tsx`.
- **Concurrencia en PostgreSQL real** con ARCA simulado: `src/lib/facturacion/fiscal.concurrent.test.ts` (40 escenarios: los 12 de la spec, dos cajas `POR_USUARIO` simultáneas, lotes, fencing, índices y CHECK). Solo corre con `FISC_DB_TESTS=1` y la base de prueba (comercios propios, CUIT ficticios); `pnpm test` lo saltea. Nunca se usa ARCA real en los tests.
- **E2E**: el comercio E2E **no usa ARCA**; las fases 8 y 13 prueban NC y ND sin CAE. Los estados, la serie y la recuperación se prueban con ARCA simulado (tests de ruta y de concurrencia); las pruebas con ARCA real se hacen a mano en homologación. Las fases E2E afectadas por esta spec son la 7 (Caja), 8 (Ventas), 10 (Empleados y Roles) y 12 (Analíticas, tablero ARCA).

## 11. Documentación relacionada

- [SPEC-FISC-003](../../Specs/integridad-concurrencia-fiscal/spec.md) · [plan](../../Specs/integridad-concurrencia-fiscal/plan.md) · [caracterización](../../Specs/integridad-concurrencia-fiscal/caracterizacion.md) (timeout del SDK, consumidores y preflight de la base).
- [archivo/nota-credito-afip.md](../archivo/nota-credito-afip.md) — spec original de las Notas de Crédito.
- [ventas.md](ventas.md) — emisión de comprobantes.
- [caja.md](caja.md) — modalidades de caja y gate fiscal.
- [saas-planes.md](saas-planes.md) — ARCA por plan.
