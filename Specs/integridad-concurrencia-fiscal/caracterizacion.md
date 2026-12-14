# SPEC-FISC-003 — Caracterización (Tarea 1)

Resultado de la Tarea 1 de [task.md](task.md): qué hace hoy la facturación (fijado con tests), si el SDK admite timeout, quién consume `autorizarComprobante()` y cómo está la base de prueba antes de migrar. Sin cambios de producción. Código verificado en `a38cc33` (más los cambios sin commitear de esta spec) y `@arcasdk/core` 1.3.1.

## 1. Tests de caracterización

Cada test lleva "cambia en FISC-003 (Tn)" en el nombre: la tarea Tn lo reescribe junto con el cambio. No son requisitos nuevos. Lo que ya existía no se duplicó: se lo referencia en un comentario al principio de cada bloque nuevo.

| Archivo | Comportamiento actual fijado | Cambia en |
|---|---|---|
| `src/lib/services/facturacion.service.test.ts` (bloque final) | Borra la FE propia `RECHAZADO` (y sus IVA) antes de crear otra, y pierde su número. Borra la FE `PENDIENTE` con número cuando `ultimo < CbteNumero` y reemite. Borra la FE de **otro** comprobante que ocupa `ultimo + 1` (filtro sin `ComprobanteId`, sólo `Estado != AUTORIZADO`) antes de llamar a ARCA. Ese borrado ocurre **antes** de validar la letra y el CUIT: el comprobante se rechaza localmente pero la evidencia ajena ya se destruyó. La recuperación adopta el CAE si coinciden sólo `ImpTotal`, `DocTipo` y `DocNro`, aunque fecha, neto, IVA, rango y moneda sean otros. Una respuesta sin CAE ni errores (`Resultado: "R"`) deja la FE `RECHAZADO`. Ante excepción de transporte la FE ya estaba creada `PENDIENTE` con número, sin `CuitEmisor`/`EntornoProduccion` y sin `estadoVisible`/`intentoId`. Dos comprobantes que autorizan a la vez piden el **mismo** número (P-F3-01). | T04, T05, T06, T07 |
| `src/lib/services/facturacion.service.test.ts` (`it.fails`) | **Bug de producción** (ver §5.1): con la respuesta real del SDK la recuperación nunca reconoce el comprobante. Pasa en verde como "falla esperada"; cuando T07 lo corrija, hay que quitarle el `.fails`. | T07 |
| `src/lib/services/arca.service.test.ts` (bloque final; el mock de `@arcasdk/core` ahora registra el contexto de `new Arca()` y suma `getLastVoucher`) | Respuesta del SDK vacía (`undefined`, `null`, `{}`, `response: {}`, sin detalle) y `Resultado` `P` o desconocido salen como `R`. `R` explícita y respuesta vacía son indistinguibles (`Resultado` se deduce de si hay CAE). El error de transporte se relanza como `Error` de sólo mensaje (se pierde `code`). El SDK se construye sólo con `cuit`, `cert`, `key`, `production`, sin timeout, `AbortSignal`, `ticketStorage` ni `httpClient`, y las llamadas van sin opciones. Una llamada colgada del SDK cuelga `autorizarVoucher` para siempre. `getUltimoComprobanteAutorizado` devuelve `0` si el SDK no trae `cbteNro`. | T04 |
| `src/app/api/facturacion/electronica/[id]/reprocesar/route.test.ts` | Pide `ventas:set`. No valida el acceso a `comprobante.SucursalId` (sólo el header; el `where` es `{ Id, TenantId }`). Un comprobante `AUTORIZADO` da 400 (no idempotente). Entran sin distinción FE `PENDIENTE` con número, `RECHAZADO` sintético y `RECHAZADO` confirmado. Cualquier `success: false` se informa como "Rechazado por AFIP" (400), también un corte de red que dejó la FE `PENDIENTE`, sin `estadoVisible` ni `intentoId`. | T08, T11 |
| `src/app/api/facturacion/electronica/bulk-reprocesar/route.test.ts` | Pide `ventas:set`. No valida sucursal por ítem. La fecha `AAAA-MM-DD` se guarda a las 00:00 UTC (en Argentina, el día anterior a las 21:00). Escribe `Fecha`/`Tipo` antes de ARCA, en escrituras sueltas. Procesa en el orden de llegada de los ids, sin ordenar por `CbteFch`/`Fecha`/`Id`. Sólo `AUTORIZADO` se excluye: `PENDIENTE` con número y `RECHAZADO` sintético o confirmado entran. Un comprobante que falla y no tiene FE recibe un `RECHAZADO` sintético: `DocTipo 99`, `DocNro "0"`, `PuntoVenta` de `Configuracion` (1 si falta), número = máximo + 1, aunque la consulta a ARCA falle. Responde 200 al terminar todo, sin lote ni `loteId`. Ya cubiertos antes (referenciados en el comentario): sin borrado previo a `autorizarComprobante` (A3), `PENDIENTE` sin fecha/tipo (A4), borrado de la FE `RECHAZADA` (con IVA) tras un fallo, y `Date.UTC` en el test de fecha. | T09 |
| `src/app/api/comprobantes/route.test.ts` (bloque final) | `GET` y `PATCH` devuelven/corrigen un comprobante de otra sucursal que la activa. `PATCH` deja `CbteNumero`, `DocNro`, `DocTipo`, `PuntoVenta` y `CbteTipo` de la FE (sólo toca `Estado`, `Observaciones`, `CAE`, `CAEFchVto` y `Resultado`) y pierde el motivo del rechazo sin guardar historial. Admite un `RECHAZADO` sintético igual que uno confirmado. Ya cubierto antes (bloque CAJA-001 T02): permisos, `where` sin sucursal y estados que dan 400. | T10 |
| `src/app/api/dashboard/arca/route.test.ts` (bloque final) | `getAuthContext` sin permiso; la respuesta sólo trae `pendientes` y `rechazadas` (sin conteo por estado visible); `rechazadas` cuenta todo `RECHAZADO` y `pendientes` junta "sin FE" con `PENDIENTE`. | T10 |
| `src/app/api/cobros/[id]/route.test.ts`, `nota-credito/route.test.ts`, `nota-debito/route.test.ts` (un `it` cada uno, junto al de la excepción) | Un `success: false` por corte de red (FE `PENDIENTE`) se informa como `arcaStatus: "RECHAZADO"` con el texto "quedó PENDIENTE", sin `estadoVisible`. Ya cubierto antes, sin marcador: cobros devuelve `"RECHAZADO"` ante excepción (`cobros/[id]/route.test.ts`, "si ARCA tira una excepción"); NC y ND devuelven `arcaStatus: null` ante excepción (`nota-credito/route.test.ts`, `nota-debito/route.test.ts`, "si ARCA falla, la nota queda registrada"); la venta devuelve `arcaResult: null` (`crearVenta.test.ts`, "si ARCA lanza un error inesperado"). | T11 |

## 2. Timeout del SDK (T04)

**Conclusión:** no se puede pasar un `AbortSignal` ni un timeout desde `new Arca({...})` ni por llamada. Se puede con un cliente armado a mano (alternativa 2) o, sin tocar internos del SDK, con un `Promise.race` que cuelga el resultado como incierto pero **no cancela** la solicitud (alternativa 1).

### Evidencia (rutas bajo `node_modules/@arcasdk/core/lib/`)

1. **El contexto de `Arca` no tiene campo de red.** `application/types/context.types.d.ts:5-49` admite `production`, `cert`, `key`, `cuit`, `credentials`, `ticketStorage`, `handleTicket`, `ticketPath`, `useSoap12` y `useHttpsAgent`. Nada de `timeout`, `request`, `httpClient` ni `signal`. `infrastructure/composition/arca.js:29-76` sólo propaga esos campos a los repositorios (`baseRepositoryConfig`: `authRepository`, `cuit`, `production`, `useHttpsAgent`).
2. **En Node el motor es `soap.HttpClient` (axios), no `fetch`.** `infrastructure/utils/soap-runtime.js:14-16` elige `Node` si `isNode`. `infrastructure/outbound/adapters/soap/engines/soap-engine.factory.js:51-62` crea `new soap_1.HttpClient(requestOptions)` para Node; `FetchHttpClient` (`engines/universal-transport.engine.js`) sólo se usa si el runtime no es Node (`soap-engine.factory.js:63-64`). Las funciones de PuntoX corren en Node.
3. **`requestOptions` no llega y no sirve para el timeout.** `soap-client.js:77-83` los toma de `options.request` de `createClient`, pero `electronic-billing-repository.js:46` hace `createSoapClient(wsdlName)` sin opciones y `auth.repository.js:70` hace `createClient(WSAA, { disableCache: true })`. Y aunque llegaran: `soap/lib/http.js:94-97` usa `options.request` como **instancia** de axios (`this._request = options.request || req.create()`), no como configuración.
4. **Las opciones por llamada de `soap` se pierden en el SDK.** `soap/lib/client.js:194-206` (`_promisifyMethod`) acepta `(args, options, extraHeaders)` y `client.js:519` las pasa a `httpClient.request(..., options)`, donde `soap/lib/http.js:193-200` las copia a la configuración de axios (`options[attr] = exoptions[attr]`, de modo que `timeout` y `signal` valdrían). Pero el SDK llama siempre con un solo argumento: `electronic-billing-repository.js:126` (`FECompUltimoAutorizadoAsync`), `:143` (`FECAESolicitarAsync`), `:170` (`FECompConsultarAsync`), y el proxy de autenticación descarta cualquier otro: `soap/base-soap-repository.js:74` (`original.call(target, paramsWithAuth)`). WSAA igual: `auth.repository.js:87` (`loginCmsAsync`).
5. **Prueba empírica** (servidor local que nunca responde, `soap@1.9.3` `HttpClient.request`): sin opciones queda colgado (más de 1500 ms); con `exoptions.signal = AbortSignal.timeout(300)` falla con `canceled` a los 313 ms; con `exoptions.timeout = 300` falla con `timeout of 300ms exceeded` a los 317 ms. Es decir, el mecanismo existe en `soap`; lo que falta es una forma de llegar a él desde el SDK.

### Alternativas

| # | Cómo | Pros | Contras |
|---|---|---|---|
| 1 | `Promise.race([sdk.call(), timeout(25 s)])` en `arca.service.ts`, con el resultado vencido tratado como incierto. | Sin acoplarse a internos del SDK. Alcanza para el contrato de F3-D05 (el fencing local nunca supone cancelación externa). | La solicitud sigue viva en segundo plano y puede llegar tarde (justamente el caso "respuesta tardía" que la spec ya contempla). Mantiene sockets abiertos hasta que termine la función. |
| 2 | Armar la pila a mano: `SoapClient` y `AuthRepository` se exportan de la raíz del paquete (`infrastructure/outbound/index.d.ts`); `ElectronicBillingRepository` no, pero el paquete no tiene mapa `exports` y publica `lib/**/*`, así que se alcanza por import profundo. La config de los repositorios acepta `soapClient` (`base-soap-repository.js:19-24`) y `AuthRepository` también (`auth.repository.js:24`). Una subclase de `SoapClient` cuyo `createClient` inyecte un `httpClient` que agregue `signal: AbortSignal.timeout(ms)` a `exoptions` cancela de verdad. | Cancelación real, con WSAA incluido. Da acceso a la respuesta SOAP cruda (ver §5.2). | Acopla a rutas internas de una versión fija (1.3.1) y a `soap` (`HttpClient`), que hoy es una dependencia transitiva (no está en `package.json`; hay que declararla). `getClient()` de `ElectronicBillingRepository` es `private` en el `.d.ts`. |

**Recomendación para T04:** alternativa 1 como piso (timeout de 25 s por llamada SOAP, resultado vencido = `RESULTADO_INCIERTO`). Evaluar la alternativa 2 junto con T07, que de todos modos necesita la respuesta cruda de `FECompConsultar` (§5.2). Cada operación hace varias solicitudes (WSAA + WSFE): el timeout debe aplicarse por llamada y el lease de 60 s tiene que cubrir `FECompUltimoAutorizado` + `FECAESolicitar` más los pasos previos.

## 3. Consumidores reales

Búsqueda con `rg` en `src/`, `e2e/` y `scripts/` (sin contar tests). **`e2e/` no llama a ninguna de las tres funciones** (el comercio E2E no usa ARCA, `07-ventas.spec.ts:4`; sólo hay textos sobre el tablero ARCA en `11-analiticas.spec.ts:879` y los README).

| Función | Quién la llama | Cómo maneja el resultado |
|---|---|---|
| `autorizarComprobante()` (`facturacion.service.ts:200`) | `src/lib/ventas/crearVenta.ts:560` (post-commit, dentro de `try/catch`; la excepción deja `arcaResult = null`, `:571`). La consume `src/app/api/comprobantes/route.ts:82-107` (`arcaStatus: arcaResult ? (success ? 'AUTORIZADO' : 'RECHAZADO') : null`). | Un corte de red (`success: false`, FE `PENDIENTE`) sale como `RECHAZADO`; una excepción sale como `null`. |
| | `src/app/api/cobros/[id]/route.ts:503` (`autorizarCobroEnArca`, `:478`) | `RECHAZADO` ante sucursal ausente (`:497`), ante `success: false` (`:510`) y ante excepción (`:531`, con el aviso "reintentala desde Caja"). |
| | `src/app/api/comprobantes/nota-credito/route.ts:203` y `nota-debito/route.ts:156` | Excepción deja `arca = null` y `arcaStatus: null` (`:216` y `:169`); `success: false` sale `RECHAZADO`. |
| | `src/app/api/facturacion/electronica/[id]/reprocesar/route.ts:96` | `success: false` = 400 "Rechazado por AFIP". Sin consumidor de UI (ver abajo). |
| | `src/app/api/facturacion/electronica/bulk-reprocesar/route.ts:197` | Ver §1. Único consumidor de UI: `CajaActual.tsx:396`. |
| `autorizarVoucher()` (`arca.service.ts:266`) | Sólo `facturacion.service.ts:550`. | Excepción deja la FE `PENDIENTE`; resultado sin CAE = `RECHAZADO`. |
| `getVoucherInfo()` (`arca.service.ts:229`) | Sólo `facturacion.service.ts:366-369` (import dinámico dentro de la recuperación). | Excepción: "No se pudo verificar en ARCA" y la FE queda `PENDIENTE`. `null`: reemite. |
| `getUltimoComprobanteAutorizado()` (`arca.service.ts:192`) | `facturacion.service.ts:344` y `bulk-reprocesar/route.ts:283` (sólo para el `RECHAZADO` sintético, con `catch {}` que ignora el error). | Excepción: "Error al consultar último comprobante ARCA". |

Notas para T08, T11 y T12: no hay consumidor de UI de `POST /api/facturacion/electronica/[id]/reprocesar` ni de `PATCH /api/comprobantes` (no hay `fetch` a esas rutas en `src/` ni en `e2e/`); la pantalla de Caja sólo usa `bulk-reprocesar`. `GET /api/dashboard/arca` lo consume `useDashboard.ts:178`. Las pantallas que leen `arcaStatus` son `VentaFooter.tsx`, `TicketImpresion.tsx`, `CobrarModal.tsx`, `NotaDebitoModal.tsx`, `NotaCreditoModal.tsx` y `ComprobanteDetalleScreen.tsx`.

## 4. Preflight de la base de prueba (sólo lectura)

Base: la del `.env` (Supabase de prueba, sin clientes reales). Sólo `SELECT`, con un script temporal (ya borrado). Sin datos personales: Ids de comercio y conteos. Medido el 11/12/2026.

### Por clase de §11 de la spec

| Clase (§11) | Cantidad | Detalle |
|---|---|---|
| `AUTORIZADO` con CAE | **74** | Comercio 1: 71; comercio 3: 3. Ninguno `AUTORIZADO` sin CAE. |
| `PENDIENTE` con `CbteNumero > 0` | **0** | |
| `PENDIENTE` sin número | **0** | |
| `RECHAZADO` con `Resultado = 'R'` real | **0** | |
| `RECHAZADO` sintético | **2** | Comercio 3, FE 84 (comprobante 31, tipo 11, número 25) y FE 85 (comprobante 39, tipo 6, número 1). Ambos `DocTipo 99`, PV 1, sin `Resultado` ni `ResponseXml`. |
| Otros estados | 0 | |
| **Total `FacturaElectronica`** | **76** | Comercio 1: 71; comercio 3: 5. Comercios 2 y 4: 0 FE. |

Comprobantes fiscales (tipos 1, 2, 3, 6, 10, no eliminados) **sin FE: 117** (35 de los últimos 5 días): comercio 1: 14 (1 tipo 1, 9 tipo 2, 4 tipo 3); comercio 2: 100 (68 tipo 2, 15 tipo 6, 17 tipo 10; los 35 recientes); comercio 3: 3 (2 tipo 2, 1 tipo 3).

### Duplicados contra los índices parciales del plan

- `(TenantId, PV, tipo, número)` entre `AUTORIZADO`: **0** repetidos (ya lo impide el `@@unique` actual). Entre `AUTORIZADO` y `PENDIENTE` con número: 0.
- `(PV, tipo, número)` `AUTORIZADO` repetido entre comercios distintos: **0**.
- Con la configuración **vigente** como identidad (CUIT, entorno): `(CUIT, entorno, PV, tipo, número)` entre `AUTORIZADO`: **0** repetidos; entre dueños vivos (`AUTORIZADO` + `PENDIENTE` con número): **0**.
- **Dos pares (CUIT, entorno) los comparten dos comercios cada uno**, ambos en homologación: comercios 2 y 4, y comercios 1 y 3. Hoy no producen choques de números (los comercios 2 y 4 no tienen FE), pero es la situación exacta de `FIS-D08`: al pasar a la serie sin `TenantId`, los tests de concurrencia (T14) tienen que usar CUIT o PV distintos para aislar sus pruebas del comercio propio.

**Conclusión:** ningún dato impide crear los índices parciales ni correr el backfill. El único caso a decidir en T03 es el de los dos `RECHAZADO` sintéticos (ver §5.3).

## 5. Hallazgos que no estaban en el plan

### 5.1 Bug de producción: la recuperación de CAE no funciona con el SDK real

`facturacion.service.ts:387-397` lee la respuesta de `getVoucherInfo()` como `voucherInfo.ResultGet.{ImpTotal, DocTipo, DocNro, CodAutorizacion, FchVto}` (PascalCase bajo `ResultGet`). El SDK 1.3.1 no devuelve eso: `electronic-billing-repository.js:178-182` aplica `mapVoucherInfo` (`infrastructure/mappers/soap-to-dto.mapper.js:65-92`), que devuelve un DTO plano en camelCase (`impTotal`, `docTipo`, `docNro`, `codAutorizacion`, `fchVto`, tipado en `domain/types/electronic-billing.types.d.ts:29-50`) y no tiene `ResultGet`. Los tests existentes mockean la forma `ResultGet`, por eso pasan.

**Consecuencia con ARCA real:** `esNuestro` es siempre `false`. Una FE `PENDIENTE` cuyo número ARCA ya autorizó no se recupera: se borra y el comprobante se reemite con `ultimo + 1`, con riesgo de **doble autorización** de una misma venta. Es el caso que `SPEC-COR-001 A2/D7` quería cubrir. Fijado con un `it.fails` en `facturacion.service.test.ts`. No se arregla en T01; corresponde a T07 (y por la misma razón T06 no debe heredar ese bloque tal cual).

### 5.2 `getVoucherInfo()` del SDK descarta lo que §9.2 manda comparar

`mapVoucherInfo` (mismo archivo, líneas 65-92) conserva sólo concepto, documento, `CbteDesde/Hasta`, `CbteFch`, importes, moneda, `CodAutorizacion`, `FchVto`, `FchProceso` y la **primera** observación. Descarta `Iva[]`, `Tributos[]`, `CbtesAsoc[]`, `Opcionales[]`, `Compradores[]`, `PeriodoAsoc`, `FchServDesde/Hasta`, `FchVtoPago` y las observaciones restantes. El matching de §9.2 (IVA, tributos, asociados, fechas de servicio) no se puede hacer con ese DTO. T07 necesita la respuesta SOAP cruda de `FECompConsultarAsync`: tiene que armar la pila a mano (alternativa 2 del §2). Además devuelve `null` si `ResultGet` falta, o por `isAfipNotFoundError` (caso "inexistente"), sin distinguirlo de errores de ARCA que traigan `Errors` en la cabecera.

### 5.3 El "sintético" real no coincide con el de §11 de la spec

§11 define el sintético como `RECHAZADO` con `DocTipo 99` y `CbteNumero 0`. El código lo crea con `CbteNumero = máximo + 1` (`bulk-reprocesar/route.ts:300-311`), nunca 0. Los dos de la base de prueba tienen números 25 y 1, `DocTipo 99`, sin `Resultado` ni `ResponseXml`. El backfill de T03 tiene que identificarlos por **ausencia de respuesta de ARCA** (`Estado = 'RECHAZADO' AND Resultado IS NULL AND ResponseXml IS NULL`, `DocTipo 99`, `DocNro '0'`), no por `CbteNumero = 0`, o los clasificaría como `RECHAZADO` real con número. Conviene corregir la tabla de la spec. Además estos sintéticos ocupan un número `> 0` en el índice único `(TenantId, PV, tipo, número)` actual: un `RECHAZADO` sintético con número 25 bloquea ese número para un comprobante real hasta que alguien lo borre (por eso el `feConflicto.delete()`).

### 5.4 Otros riesgos para la concurrencia (a verificar en T04/T14)

- **Tickets de WSAA en disco.** Sin `ticketStorage` ni `ticketPath`, el SDK guarda el ticket en `lib/storage/auth/tickets` dentro de `node_modules` (`composition/arca.js:31-33, 37-43`; `file-system-ticket-storage.js:35-49`). En un entorno de sólo lectura el `save` lanza (`auth.repository.js:90-92`) justo después de un login exitoso, y sin ticket cacheado cada llamada vuelve a loguearse (WSAA rechaza un login nuevo mientras hay uno vigente para el mismo CUIT y servicio). No pude verificar el entorno de despliegue desde acá; conviene confirmar en T04 y, si hace falta, pasar un `ticketStorage` propio (el contexto lo admite, `context.types.d.ts:22-26`).
- **`getUltimoComprobanteAutorizado` devuelve 0 si falta `cbteNro`** (`arca.service.ts:213`): un dato ausente se confunde con "serie vacía" y haría reemitir desde el número 1. Fijado en `arca.service.test.ts`.
- **`createVoucher` del SDK lanza `TypeError`** si `FECAESolicitarResult` es `undefined` (`electronic-billing-repository.js:155-156`): eso se trata como excepción (incierto), correcto. La "respuesta vacía = R" sólo ocurre con un `FECAESolicitarResult` presente pero sin detalle, y el SDK sólo marca CAE si `FeDetResp[0].Resultado === "A"` (`:157-158`). T04 debe leer el `Resultado` explícito de `FeCabResp`/`FeDetResp` en lugar de deducirlo de la presencia de CAE.
- `autorizarVoucher` se llama con `voucherData` completo; el SDK sólo envía los campos de `buildVoucherDetRequest` (`:66-100`). `Tributos`, `Compradores` y `Opcionales` están soportados por el SDK pero `VoucherData` de PuntoX no los tipa ni los arma (relevante para el snapshot normalizado de T06).
