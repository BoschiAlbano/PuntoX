# SPEC-CTA-001 — Plan de implementación

> **Estado (14/12/2026):** ✅ **plan APROBADO por Albano el 14/12/2026**, con PQ1 como se propuso y PQ2 resuelta en esta spec (400). Las correcciones de hecho y las dos decisiones se publican en la spec 1.3.2. [Tareas](task.md) aprobadas el 14/12/2026; 🟢 **implementada y ✅ cerrada el 14/12/2026** (spec 1.3.3; pendiente de commit, que se hace cuando Albano lo pida). Parte del código de `master` en `f9d7dce` (VENT-001, CAJA-001, CAJA-002, FISC-003 y PROV-002 integradas), relevado el 14/12/2026. No hay clientes reales: todo corre en DEV y en la base de prueba.

**Objetivo:** que el cliente tenga **plazo de pago**, que las ventas a cuenta corriente guarden su **vencimiento** y que el comercio vea **cuánto está vencido y hace cuántos días**, con **un único saldo** en las cuatro pantallas que hoy lo calculan distinto. Además, las piezas que necesitan las specs 8, 9, 11, 19 y 20: cobro aplicado a una factura, vencimiento elegido por quien llama y cobros que esperan su factura.

**Arquitectura:** todo el cálculo vive en `src/lib/cuentaCorriente/`: una **lectura única** de movimientos (`movimientos.ts`, regla de D3) y una **función pura** (`estado.ts`, imputación de D4) que devuelve saldo, vencido, días de atraso, pendientes y estado de pago. Las cuatro pantallas (cuentas corrientes, listado de clientes, POS y resumen diario) llaman a esas dos piezas y nada más. El vencimiento se escribe una sola vez al crear el comprobante; la imputación nunca se guarda (se calcula).

**Stack:** Next.js App Router, TypeScript, Prisma/PostgreSQL, Zod, TanStack Query, HeroUI/Tailwind, Vitest y Playwright.

**Spec:** [spec.md](spec.md) v1.3.3 (24 escenarios, D1 a D11, R1 a R14; el plan se aprobó sobre la 1.3.1 y las correcciones de hecho se publicaron en la 1.3.2 y la 1.3.3).

## Restricciones globales

- Multi-tenant estricto: el comercio sale de la sesión (o del comercio del resumen); el cliente y la factura elegida se validan contra él (R7).
- Fechas en hora Argentina con `rangoFechas.ts` (R8); "hoy" es un `AAAA-MM-DD` de Argentina.
- Importes con `Number()` antes de sumar; redondeo a centavos al final del cálculo.
- `getAuthContext` y `handleError` en toda ruta; Zod en `src/lib/validations/`.
- Nada pregunta por el tipo de comercio (núcleo).
- Migración solo con autorización explícita de Albano, en la base de prueba.
- Un solo commit al cerrar la spec, cuando Albano lo pida. E2E completa al cerrar.

## Punto de partida (código en `f9d7dce`)

| Tema | Hoy |
|---|---|
| Modelo | `Persona_Cliente` sin plazo (`schema.prisma:1117-1138`); `Comprobante` sin vencimiento; `Comprobante_CuentaCorriente` solo `ClienteId` y `MovimientoCuentaCorrienteId` (`:563-575`); no existe `Comprobante_Devolucion` (es de la spec 25). Última migración: `20261214120000_tenant_proveedor`. |
| Venta | `crearVenta()` (`src/lib/ventas/crearVenta.ts:125`) con `opciones = { descuentaStock? }` (`:60`) y `alConfirmar` de primer nivel (`:66-69`). Único llamador: `api/comprobantes/route.ts:90-96`. Las `FormaPago` tipo 4 y su `FormaPago_CtaCte` se crean en `createBaseComprobante` (`services/comprobantes.ts:509-515`). |
| Otras escrituras de cuenta corriente | Nota de Débito: `createNotaDebito` (`services/comprobantes.ts:859`, `FormaPago` 4 en `:899`), sin `crearVenta`. **Cobro de una venta diferida:** `api/cobros/[id]/route.ts:335-341` agrega la `FormaPago` 4 a un comprobante ya emitido, sin `crearVenta` (la spec no lo menciona). NC a cuenta corriente: `nota-credito/route.ts:173-178`. |
| Cobro de cuenta corriente | `POST /api/CtaCteCliente` (`route.ts:211-360`, schema local `pagoCtaCteSchema` en `:19-26`) → `registrarPagoCuentaCorriente(tx, …)` (`services/comprobantes.ts:994`) dentro de `exigirCajaParaEscritura`. No exige `ActivarCtaCte` (E9). |
| Los cuatro saldos | E3a `api/CtaCteCliente/route.ts:28-205` (la regla buena); E3b `api/clientes/route.ts:127-187` (las NC suman a la deuda); E3c `src/lib/resumen/diario.ts:200-237` en SQL (mismo error, `MAX_FILAS = 5`); E3d `api/ventas/clientes/route.ts:66-226` (solo clientes con `ActivarCtaCte`, sin presupuestos). Ninguno unificado; no hay otros cálculos de saldo de cliente. |
| Consumidor Final | Se reconoce **por nombre** ("Consumidor" "Final"), en `ensureConsumerFinal` (`services/comprobantes.ts:79-151`) y repetido en 4 lugares; `consumidorFinalSchema` en `src/lib/validations/consumidorFinal.schema.ts`. |
| Fechas | `fechaArgentina(Date)` y `rangoDiaArgentina()` exportadas; `sumarDias` es **privada** (`rangoFechas.ts:40`). |
| UI | `ClienteForm.tsx` (sección cta cte `:468-477`), `CuentasCorrientesCRUD.tsx` + `useCtaCte.ts`, `ClienteCRUD.tsx:366-377` ("Tiene deuda"), el aviso del POS vive en `VentaFooter.tsx:556-575` (no en `ClienteSearch.tsx`, que solo mapea `saldoActual`). |
| E2E | Ninguna fase verifica saldos con números: la 5 solo abre `/clientes/cuentas-corrientes` (`04-clientes.spec.ts:271-277`) y la 8 no vende a cuenta corriente. |

## Correcciones de hecho a la spec (sin cambiar decisiones)

Se publican como versión de parche al aprobar el plan:

1. **Números de línea de §2** (E2, E3, E9): los listados en la tabla de arriba.
2. **D9:** `opciones` hoy solo tiene `descuentaStock`; se le suma `vencimientoPago`. `alConfirmar` no está en `opciones`, es un parámetro aparte.
3. **§9 Estructura:** el vencimiento de la venta se escribe en `services/comprobantes.ts` (`createBaseComprobante`), con el valor que calcula `crearVenta()`; faltaban `api/comprobantes/route.ts`, `api/cobros/[id]/route.ts`, `src/lib/adapters/cliente.adapter.ts`, `VentaFooter.tsx` (el aviso del POS) y `src/lib/utils/rangoFechas.ts`. `pagoCtaCteSchema` está dentro de la ruta: pasa a `src/lib/validations/`.
4. **§7 E2E:** no hay tests de saldo que ampliar; se crean (ver pruebas).

## Decisiones de Albano (14/12/2026)

- **PQ1 — Cobro de una venta diferida a cuenta corriente.** Hoy `POST /api/cobros/[id]` agrega la cuenta corriente a una venta ya emitida sin pasar por `crearVenta()`, y la spec no dice si lleva vencimiento. **Propuesta:** sí, con D2 contado desde el **día del cobro** (es cuando el comercio da el crédito), con `fijarVencimientoPago()` (si ya tiene uno, no cambia: R13). Alternativas: contar desde el día de la venta, o dejarla sin vencimiento. ✅ **Aprobada como se propuso.**
- **PQ2 — `ActivarCtaCte` en el servidor al vender.** D11 dice que la marca habilita comprar a plazo, pero hoy solo lo controla el POS (`VentaFooter.tsx:551`): `crearVenta()` acepta cuenta corriente para cualquier cliente. ~~Propuesta: dejarlo para más adelante.~~ ✅ **Decisión: se resuelve en esta spec.** `crearVenta()` responde 400 "El cliente no tiene habilitada la cuenta corriente" (el mismo texto que el cobro diferido) si una forma de pago es cuenta corriente y el cliente no tiene `ActivarCtaCte` o es el Consumidor Final; no escribe nada. Va en T04.

## Decisiones de implementación

- **PD1 — Un cálculo en TypeScript, también en el resumen diario.** La spec permite SQL en el resumen con un test de equivalencia; propongo no tener una segunda implementación: el resumen lee con `movimientos.ts` los clientes del comercio con movimientos y llama a `estadoCuentaCorriente()`. R1 queda garantizado por construcción. Riesgo de rendimiento bajo (una vez por día y por comercio); si un comercio crece mucho, se pasa a SQL con el test de equivalencia.
- **PD2 — Lectura por lotes.** `leerMovimientosCtaCte(db, tenantId, clienteIds[])` devuelve un `Map<clienteId, MovimientoCtaCte[]>` con dos o tres consultas en total (no una por cliente). El listado de clientes la usa con la página actual (10), el POS con sus 50 resultados y el resumen con los clientes con movimientos.
- **PD3 — Fechas `@db.Date`.** El vencimiento se guarda como `new Date("AAAA-MM-DDT00:00:00Z")` y se lee con `toISOString().slice(0, 10)`, **nunca** con `fechaArgentina()` (restaría tres horas y daría el día anterior). Helpers en `rangoFechas.ts`: exportar `sumarDias` y sumar `fechaDbAString` / `fechaStringADb`, con tests de 22:30 en Argentina y cambio de mes y año.
- **PD4 — Factura elegida sin lock.** `POST /api/CtaCteCliente` valida dentro de la transacción que la factura sea del cliente y del comercio, tenga parte en cuenta corriente y algo pendiente. Dos cobros simultáneos a la misma factura no necesitan lock: la imputación se calcula, y lo que sobra del segundo va a lo más viejo (D8). No hay estado que se pueda corromper.
- **PD5 — Presupuestos y remitos** suman al debe y llevan vencimiento, como dice D3/D2 (la regla de la pantalla de cuentas corrientes de hoy). Cambio visible ya aprobado en Q2: el POS empieza a contar los presupuestos a cuenta corriente.
- **PD6 — Devoluciones.** La función pura acepta `origenId` para cualquier haber; `movimientos.ts` hoy solo lee las NC. La spec 25 suma las devoluciones a la lectura sin tocar el cálculo.
- **PD7 — Plazo y Consumidor Final.** `DiasPlazoPago` entero de 0 a 365 o vacío; con `ActivarCtaCte` apagado o en el Consumidor Final (mismo criterio por nombre que `ensureConsumerFinal`, extraído a un helper) → 400. Al apagar la cuenta corriente de un cliente, el plazo se borra.
- **PD8 — `esperaFactura` solo por servicio.** `registrarPagoCuentaCorriente` recibe un objeto de opciones `{ facturaImputadaId?, esperaFactura? }` (las dos juntas → error). La ruta solo expone `facturaImputadaId`; el schema `.strict()` rechaza `esperaFactura` (400).

## Modelo de datos (una migración, `…_plazo_pago`)

`Persona_Cliente.DiasPlazoPago Int?`, `Comprobante.FechaVencimientoPago DateTime? @db.Date`, `Comprobante_CuentaCorriente.FacturaImputadaId BigInt?` (con índice y FK a `Comprobante`, `RESTRICT`) y `EsperaFactura Boolean @default(false)`. Aditiva, sin datos: nada cambia hasta que se carga un plazo o se elige una factura. Se prueba desde cero en un PostgreSQL embebido antes de pedir autorización para la base de prueba.

## Contratos técnicos

- `estadoCuentaCorriente(movimientos, hoy)` → `{ saldo, vencido, diasAtraso, pendientes[], estadosPago[], enEspera }` (spec §5.2), pura.
- `leerMovimientosCtaCte(db, tenantId, clienteIds)` → `Map<string, MovimientoCtaCte[]>`; `estadoDeClientes(db, tenantId, clienteIds, hoy)` como atajo.
- `crearVenta({ …, opciones: { vencimientoPago?: { tipo: "PLAZO_CLIENTE" } | { tipo: "SIN_VENCIMIENTO" } | { tipo: "FECHA", fecha } } })`; sin la opción, D2.
- `fijarVencimientoPago(tx, { tenantId, comprobanteId, fecha })` y `resolverCobrosEnEspera(tx, { tenantId, cobroIds, facturaId })` (spec §5.2).
- API: `/api/clientes` recibe y devuelve `DiasPlazoPago`, el listado suma `VencidoCtaCte` y `DiasAtrasoCtaCte`; `/api/CtaCteCliente` GET devuelve `resumen { saldo, vencido, diasAtraso, enEspera }` y en cada movimiento `vencimiento`, `pendiente`, `estadoPago`, `vencida`, `esperaFactura`; POST suma `facturaImputadaId?`; `/api/ventas/clientes` suma `vencido` y `diasAtraso` y deja de filtrar por `ActivarCtaCte` (R14). Sin rutas nuevas (D7).

## UI

- **Ficha del cliente:** "Plazo de pago (días)", con la ayuda "Vacío: sin plazo. 0: contado", deshabilitado sin cuenta corriente.
- **Cuentas corrientes:** tarjetas Saldo, Vencido y Días de atraso (las dos últimas en rojo si hay vencido), "A cuenta de pedidos sin facturar" si hay cobros en espera, columnas "Vence" y "Estado" (Pagada / Pago parcial: faltan $X / Pendiente, marca "Vencida"), y en el cobro el selector opcional "Aplicar a la factura" con el aviso cuando el cobro supera lo pendiente.
- **Listado de clientes:** "Tiene deuda" pasa a rojo con "Vencida".
- **POS:** debajo del saldo, "Tiene $85.000 vencidos hace 12 días" (no bloquea).
- **Resumen diario:** sección "Clientes con deuda vencida" con el formato y el tope de las demás.

## Bloques de trabajo (borrador para el `task.md`)

| # | Bloque | Depende de |
|---|---|---|
| T01 | Schema y migración (probada en PostgreSQL embebido; se aplica con autorización) | — |
| T02 | Núcleo puro: `estado.ts` + tests (D4, R2, R3, R9 a R12, caracterización de 1.1.0) y helpers de fecha en `rangoFechas.ts` | — |
| T03 | Lectura y servicios: `movimientos.ts` (D3), `vencimiento.ts` (D9), `cobrosEnEspera.ts` (D10) + tests | T01, T02 |
| T04 | Escritura del vencimiento: `crearVenta()` con `vencimientoPago` y el 400 de PQ2, `createBaseComprobante`, `createNotaDebito` y el cobro diferido (PQ1: desde el día del cobro) + tests | T01, T02 |
| T05 | Clientes: `DiasPlazoPago` (schema, alta, edición, `GET ?Id=`, adapter) y el listado con el cálculo único | T03 |
| T06 | Cuenta corriente: GET con resumen y estados, POST con `facturaImputadaId`, `registrarPagoCuentaCorriente` con opciones | T03 |
| T07 | POS (`/api/ventas/clientes`) y resumen diario con el cálculo único y la sección nueva | T03 |
| T08 | Interfaz: ficha, cuentas corrientes, listado y aviso del POS | T05, T06, T07 |
| T09 | E2E: fase 5 (plazo en la ficha y tarjetas de cuentas corrientes), fase 8 (venta a cuenta corriente con vencimiento y cobro aplicado a la factura) y suite completa | T08 |
| T10 | Documentación y cierre | T09 |

Orden: T01 ∥ T02 → (T03 ∥ T04) → (T05 ∥ T06 ∥ T07) → T08 → T09 → T10.

## Criterios y estrategia de pruebas

Los de la spec §6 y §7. Además: un test de **R1** que arma la misma base simulada y compara el saldo de las cuatro pantallas; un test de **caracterización** de la pantalla de cuentas corrientes (con los datos de hoy el saldo no cambia); `crearVenta` a las 22:30 de Argentina. E2E: fases 5 y 8, después la suite completa.

## Riesgos y controles

| Riesgo | Control |
|---|---|
| Saldo distinto al de hoy en listado, resumen y POS. | Es el cambio aprobado en Q2; se anota en el CHANGELOG. La pantalla de cuentas corrientes no cambia (test de caracterización). |
| Vencimiento corrido un día por `@db.Date`. | PD3, con tests de borde. |
| El resumen diario se vuelve lento. | PD1/PD2: lecturas por lotes; medir con el comercio E2E. |
| Una regla de saldo queda fuera de `src/lib/cuentaCorriente/`. | Grep en la revisión de cada tarea: ninguna ruta suma `FormaPago` tipo 4 por su cuenta. |
| Romper la venta del POS. | Sin `vencimientoPago`, `crearVenta()` se comporta igual (tests existentes + D2). |
