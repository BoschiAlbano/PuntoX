# Tareas — SPEC-VENT-001: Orquestación de ventas y compras fuera de las rutas

Fase 3 de SDD. Spec: [spec.md](spec.md) · Plan: [plan.md](plan.md)

**Fases E2E afectadas:** 7 Caja (`06-caja.spec.ts`), 8 Ventas (`07-ventas.spec.ts`), 9 Compras (`08-compras.spec.ts`)
**Suite completa:** sí. El usuario decidió (07/12/2026) correrla al cerrar cada spec del portal, y además esta toca la caja por sucursal (multi-sucursal).

Cada tarea la implementa el agente **implementador**, la cubre el agente de **tests** y la valida el **líder** antes de marcarla (ver [Specs/README.md](../../README.md)). Las tareas 1 y 2 no tienen código de producción: las escribe directamente el agente de tests.

**Regla de oro (D7):** desde que las tareas 1 y 2 están validadas, sus tests **no se modifican**. Si uno falla en las tareas 3 o 4, el código movido está mal. Si de verdad hay que tocarlo, se frena y se consulta al usuario.

**Excepción prevista:** las tareas 5 y 6 cambian el comportamiento a propósito (R9 y R10). Ahí, y solo ahí, se actualizan los tests de caracterización que fijaban lo viejo:
- tarea 5: los de la sucursal, como "la sucursal sale solo de la EsDefault… (rareza actual)";
- tarea 6: el `where` exacto de la búsqueda de caja.

Cada test cambiado se nombra en el informe y el líder lo revisa.

---

## Paso 1: caracterización (sin tocar producción)

- [x] **Tarea 1: Caracterización de `POST /api/compras` (E4, D7)** — ✅ validada (07/12/2026): 61 tests contra el código actual, cuerpos exactos y argumentos de cada `tx.*`; 4 rarezas fijadas tal cual (sucursal solo `EsDefault`, total por subtotales, tipo de pago desconocido, `Configuracion` sin usar, que `crearCompra()` conserva). Suite 1847/1847
  - Aceptación: `src/app/api/compras/route.test.ts` (nuevo), contra el código **actual**. Mockea `getAuthContext`, Prisma (con `$transaction` que ejecuta el callback con un `tx` mockeado) y `resolveStockNotifications`, y usa el `handleError` real. Cubre:
    - Rechazos, con status y cuerpo exactos: 401 de `getAuthContext`; usuario inexistente (401 "Usuario no encontrado"); sin sucursal `EsDefault` (400 "Sucursal no encontrada"); Zod inválido (400 "Datos inválidos" con `details`); proveedor inexistente o de otro comercio (404 "Proveedor no encontrado", y la búsqueda filtra por `TenantId`); sin caja (400 "No tienes una caja abierta"), también con todo pagado en cuenta corriente (R8); artículo inexistente (404); formas de pago que no suman (400 con el mensaje exacto).
    - En todos esos rechazos, `$transaction` no se llama.
    - La transacción, mirando los argumentos de cada `tx.*`: `getNextNumeroComprobante` con `COMPRA`; la cabecera `Comprobante` (sucursal, usuario, empleado, totales en 0 de IVA, tenant); `Comprobante_Compra`; un `DetalleComprobante` por renglón; el `upsert` de `ArticuloStock` en la sucursal (con `increment`); `PrecioCosto`; las listas de precios, con las que vienen en el body (`updateMany`) y con el recálculo desde la base cuando no vienen (`update` con el precio redondeado); `FormaPago`; el campo `TotalSalidaXxx` de la caja según el medio; `DetalleCaja` (alta en negativo y `decrement` si ya existe); el movimiento de salida; y la cuenta corriente del proveedor solo si hay pago en cuenta corriente.
    - Después de la transacción, `resolveStockNotifications(tenant, sucursal, ids)`.
    - El 201 con el cuerpo exacto (`comprobante: { id, numero, total, fecha }`, `message`).
  - Verificación: `npx vitest run src/app/api/compras`, en verde contra el código de hoy, más `pnpm test`, `tsc` y ESLint.
  - Archivos: `src/app/api/compras/route.test.ts` (nuevo).

- [x] **Tarea 2: Caracterización ampliada de `POST /api/comprobantes` (E4, D7)** — ✅ validada (07/12/2026): 82 tests nuevos (119 en el archivo) contra el código actual; los existentes sin tocar. Suite 1929/1929. Encontró dos rarezas que van al usuario: `createCuentaCorrienteCliente` recibe sucursal y caja invertidas (`route.ts:478-488` contra `services/comprobantes.ts:781`), y sin sucursal `EsDefault` la venta revienta con `TypeError` (500), así que el 401 'Error, Sucursal no encontrada' nunca sale
  - Aceptación: se **agregan** casos a `src/app/api/comprobantes/route.test.ts`, contra el código actual. Los tests que ya están no se tocan. Se mockean los creadores de `@/lib/services/comprobantes` (manteniendo real el schema), `getNextNumeroComprobante` y `triggerStockBajoNotifications`. Cubre:
    - Para cada tipo (Factura A, B y C, presupuesto, remito y cuenta corriente de cliente), qué creador se llama y con qué argumentos: número, cliente, IVA 21 y 10,5 (A y B), `descuentaStock`, sucursal, caja y `esDiferido`. También los `detalles` con su `iva` y `costo` calculados.
    - Consumidor Final: sin cliente, llama a `ensureConsumerFinal`. Un cliente de otro comercio no se encuentra (la búsqueda filtra por `TenantId`) y la respuesta es la de hoy, sea cual sea (se fija tal cual).
    - Rechazos con status y cuerpo exactos: sin caja (400 "No tienes una caja abierta"); formas de pago que no suman (400 con el mensaje exacto); usuario inexistente (401); producto inexistente (404).
    - Modo diferido (`PuestoCajaSeparado` y factura): no busca caja, no controla las formas de pago, pasa `cajaId` sin definir y `esDiferido: true`, y no llama a ARCA.
    - El aviso de stock bajo: se llama con los artículos que descuentan stock cuando el comprobante descuenta; no se llama si no descuenta o si `NotificacionesStockBajo` es `false`.
    - En los rechazos, `$transaction` no se llama.
  - Verificación: `npx vitest run src/app/api/comprobantes/route.test.ts`, en verde contra el código de hoy, más `pnpm test`, `tsc` y ESLint.
  - Archivos: `src/app/api/comprobantes/route.test.ts`.

## Paso 2: mover el código

- [x] **Tarea 3: `crearCompra()` y `compra.schema.ts` (D1 a D5, R2 a R5)** — ✅ validada (07/12/2026): ruta de compras de 428 a ~75 líneas; los 61 tests de caracterización sin tocar; `crearCompra.test.ts` (43, con atomicidad del gancho) y `respuestaTexto.test.ts` (7). Suite 1973/1973
  - Aceptación:
    - `src/lib/validations/compra.schema.ts` con `detalleCompraSchema`, `createCompraSchema` y el tipo `CompraInput`, copiados tal cual de la ruta.
    - `src/lib/compras/crearCompra.ts` exporta `crearCompra({ tenantId, usuarioId, empleadoId, sucursalId, datos, alConfirmar? })`. Contiene, **sin reescribir la lógica**, todo lo que la ruta hace desde "Verificar proveedor" hasta `resolveStockNotifications`. Las validaciones lanzan `createError.validation` o `createError.notFound`, con el mismo texto y el mismo código. `alConfirmar(tx, comprobante)` corre al final del callback de `$transaction` (mantiene `{ timeout: 30000 }`). Devuelve el comprobante creado.
    - `src/lib/errors/respuestaTexto.ts` exporta `respuestaDeErrorTexto(error)`: un `AppErrorClass` sale como `{ error: message }` con su `statusCode`, y cualquier otro error pasa a `handleError`.
    - La ruta `POST /api/compras` queda como capa fina: sesión, usuario y sucursal (todavía `EsDefault`), `safeParse` con el schema importado, `crearCompra()` y el 201. En el `catch`, `respuestaDeErrorTexto`.
    - El núcleo no importa nada de `src/lib/marketplace/*`.
    - Los tests de la tarea 1 pasan **sin modificarlos**.
  - Tests (agente de tests): `crearCompra.test.ts` con la sucursal explícita (stock, cabecera y movimiento en la sucursal recibida, sin consultar `UsuarioSucursal`); `alConfirmar` que escribe y recibe el comprobante; `alConfirmar` que lanza (la transacción se aborta y no se llama a `resolveStockNotifications`); `alConfirmar` que no corre si falla una validación; la caja obligatoria con pago en cuenta corriente (R8); los errores como `AppErrorClass` con su código. Más `respuestaTexto.test.ts`.
  - Verificación: `npx vitest run src/app/api/compras src/lib/compras src/lib/errors`, `pnpm test`, `tsc` y ESLint.
  - Archivos: `compra.schema.ts` (nuevo), `crearCompra.ts` (nuevo), `respuestaTexto.ts` (nuevo), `compras/route.ts`, y los tests nuevos.

- [x] **Tarea 4: `crearVenta()` con `opciones.descuentaStock` (D1 a D5, R1 a R7)** — ✅ validada (07/12/2026): ruta de ventas de ~530 a ~65 líneas en el `POST`; caracterización sin tocar salvo el test de E12; `crearVenta.test.ts` (79). Suite 2063/2063. El usuario probó venta, compra y venta sin caja en `pnpm dev`: todo igual (07/12/2026). Para el ROADMAP del cierre: el control 'No tienes una caja abierta para realizar cobros en cuenta corriente.' es inalcanzable (código muerto)
  - Aceptación:
    - `src/lib/ventas/crearVenta.ts` exporta `crearVenta({ tenantId, usuarioId, empleadoId, sucursalId, datos, opciones?, alConfirmar? })`. Contiene, sin reescribir la lógica, todo lo que la ruta hace desde el rechazo de la Nota de Crédito hasta ARCA. Devuelve `{ comprobante, esDiferido, arcaResult }`.
    - Los `return NextResponse.json({ error }, { status })` pasan a `createError.*`, con el mismo texto y el mismo código. `new Error("Cliente no encontrado")` y `"Tipo de comprobante no soportado"` quedan como están (E9).
    - En el `switch`, cada creador guarda su resultado, después corre `await alConfirmar?.(tx, comprobante)` y recién ahí devuelve. ARCA y el aviso de stock bajo siguen después de la transacción.
    - `opciones.descuentaStock`, si viene, reemplaza a `comprobanteDescuentaStock()` para el control de stock, el creador y el aviso de stock bajo. Sin la opción, manda la configuración.
    - La ruta `POST /api/comprobantes` queda como capa fina: sesión, usuario y sucursal (todavía `EsDefault`), `safeParse`, `crearVenta()` y el 201, armado igual que hoy (incluida la foto de impresión). En el `catch`, `respuestaDeErrorTexto`.
    - **Corrección E12 (decisión del usuario, 07/12/2026):** `crearVenta()` llama a `createCuentaCorrienteCliente(..., clienteId, cajaId, sucursalId)` en el orden de su firma. Es el único test de la tarea 2 que se actualiza: el que fijaba el orden invertido. Se nombra en el informe.
    - Los demás tests de la ruta (los de antes y los de la tarea 2) pasan **sin modificarlos**.
  - Tests (agente de tests): `crearVenta.test.ts` con los escenarios de la spec: sucursal explícita (Centro con stock, Norte sin stock); el gancho dentro de la transacción, que recibe el comprobante; el gancho que lanza (nada guardado, sin ARCA ni aviso de stock); el gancho que no corre si falla una validación ("Stock insuficiente…"); Factura A a un cliente sin CUIT desde un flujo que no es el POS (mismo mensaje); `descuentaStock` true con la configuración apagada (valida y descuenta), false con la configuración prendida (no toca el stock) y sin la opción (la configuración).
  - Verificación: `npx vitest run src/app/api/comprobantes src/lib/ventas`, `pnpm test`, `tsc` y ESLint. Punto de control: el usuario prueba una venta y una compra en `pnpm dev`.
  - Archivos: `crearVenta.ts` (nuevo), `crearVenta.test.ts` (nuevo), `comprobantes/route.ts`.

## Paso 3: la sucursal del header

- [x] **Tarea 5: Ventas y compras con la sucursal del header (D6, R9, Q2)** — ✅ validada (07/12/2026): `ctx.sucursalId || EsDefault` en las dos rutas y el 401 de E13 en ventas; tests cambiados por la excepción prevista: el de 'rareza actual: ignora el header' (compras) y el del `TypeError` 500 (ventas, E13); tests nuevos de header, sin header, sin ninguna y sucursal ajena (403) en las dos suites. Suite 2075/2075
  - Aceptación:
    - Las dos rutas usan `sucursalId` de `getAuthContext` y, si es 0, la `EsDefault` del usuario.
    - Sin ninguna de las dos: ventas responde 401 "Error, Sucursal no encontrada" (hoy da un 500 por `TypeError`; corrección E13, decisión del usuario del 07/12/2026) y compras, como hoy, 400 "Sucursal no encontrada".
    - La sucursal elegida es la que reciben `crearVenta()` y `crearCompra()`.
  - Tests: en las dos suites, que con el header usa esa sucursal, sin el header usa la `EsDefault` y sin ninguna da el error de hoy. Los tests de caracterización siguen sin cambios: el mock de `getAuthContext` sin `sucursalId` equivale a "sin header".
  - Verificación: `npx vitest run src/app/api/comprobantes src/app/api/compras`, `pnpm test`, `tsc` y ESLint. Punto de control: el usuario cambia de sucursal con el selector, vende, y la venta queda en la elegida.
  - Archivos: `comprobantes/route.ts`, `compras/route.ts` y sus tests.

## Paso 4: la caja de la sucursal

- [x] **Tarea 6: `buscarCajaAbierta()` en el núcleo, en ventas y compras (D8, R10, `CAJA-3`)** — ✅ validada (09/12/2026): helper en `src/lib/caja/buscarCajaAbierta.ts` (acepta un `tx` opcional); `crearVenta()` y `crearCompra()` lo usan. 31 tests nuevos (helper 14, rutas 8, núcleo 9); 3 tests de caracterización cambiados por la excepción prevista (el `where` de la caja). Para el ROADMAP: abrir caja sin `?sucursalId=` todavía crea una caja sin sucursal, que el helper no encuentra (hoy no pasa: el front siempre la manda y la base no tiene ninguna)
  - **Verificado por el líder (07/12/2026):** el único código que cierra una caja (`caja/route.ts:956-961`) graba `UsuarioCierreId` y `FechaCierre` juntos, y ningún otro los escribe. El helper usa las dos condiciones (`FechaCierre: null` y `UsuarioCierreId: null`): es la misma caja que encuentran hoy las dos variantes.
  - Aceptación:
    - `src/lib/caja/buscarCajaAbierta.ts` exporta `buscarCajaAbierta({ tenantId, usuarioId, sucursalId })`. Busca la caja abierta del usuario en esa sucursal, filtrando por `TenantId`.
    - Si la encuentra, la devuelve.
    - Si no, y tiene una abierta en otra sucursal, lanza `createError.validation("Tu caja está abierta en {Nombre}: cambiá a esa sucursal")`.
    - Si no tiene ninguna, devuelve `null`.
    - `crearVenta()` y `crearCompra()` la usan en lugar de su `findFirst`. Con `null`, responden el mensaje de hoy.
  - Tests: `buscarCajaAbierta.test.ts` (la de la sucursal; ninguna; otra sucursal con su nombre; filtra por `TenantId`; si tiene una en la sucursal y otra en otra, devuelve la de la sucursal). En las dos rutas, caja en otra sucursal → 400 con el mensaje, sin `$transaction`.
  - Verificación: `npx vitest run src/lib/caja src/lib/ventas src/lib/compras src/app/api/comprobantes src/app/api/compras`, `pnpm test`, `tsc` y ESLint.
  - Archivos: `buscarCajaAbierta.ts` (nuevo) y su test, `crearVenta.ts`, `crearCompra.ts`, y los tests de las rutas.

- [x] **Tarea 7: Abrir caja, cobro de cuenta corriente y pago a proveedores (D8, R9, R10, `CAJA-4`, `CAJA-5`)** — ✅ validada (09/12/2026): abrir caja, dentro de la transacción y con un lock por usuario (`caja-usuario:{tenant}:{usuario}`), rechaza con 400 "Ya tenés una caja abierta en {sucursal}"; cobro de CC y pago a proveedores con la sucursal del header (o `EsDefault`) y la caja del helper; el pago a proveedores dejó de leer Supabase. 28 tests nuevos (caja, CtaCteCliente y proveedores 85/85); 2 conteos de lock ajustados y el 401 de Supabase reemplazado por el 400 de usuario inexistente. Para el ROADMAP: el número del pago a proveedores se sigue pidiendo con sucursal `null` y `CtaCteCliente` todavía lee Supabase
  - Aceptación:
    - **`POST /api/caja` (abrir):** después del control por sucursal de hoy, si el usuario ya tiene una caja abierta en cualquier sucursal, responde 400 con "Ya tenés una caja abierta en {sucursal}" y no abre nada.
    - **`POST /api/CtaCteCliente`:** la sucursal sale de `getAuthContext` (o `EsDefault`) y la caja, del helper. Mantiene sus mensajes de hoy.
    - **`POST /api/proveedores/cta-cte`:** toma el usuario y la sucursal de `getAuthContext` (o `EsDefault`) y deja de leer la sesión de Supabase (decisión del usuario, 07/12/2026). La caja sale del helper. Mantiene sus mensajes de hoy ("Caja cerrada" sin ninguna).
  - Tests: abrir con otra caja abierta en otra sucursal → 400. En cobro y pago: con el header usa esa sucursal; caja en otra sucursal → 400 sin guardar; caja en la sucursal → como hoy. El pago a proveedores no tiene suite: se crea `proveedores/cta-cte/route.test.ts` con lo mínimo para el POST.
  - Verificación: `npx vitest run src/app/api/caja src/app/api/CtaCteCliente src/app/api/proveedores`, `pnpm test`, `tsc` y ESLint.
  - Archivos: `caja/route.ts`, `CtaCteCliente/route.ts`, `proveedores/cta-cte/route.ts` y sus tests.

- [x] **Tarea 8: NC, ND, gastos y cobro de ventas diferidas con el helper (D8, R10)** — ✅ validada (09/12/2026): las cuatro rutas usan `buscarCajaAbierta()` con su sucursal (NC, ND y cobros: header o `EsDefault`; gastos: `?sucursalId=` validado, sin él no llama al helper). Control con `grep`: ninguna ruta busca la caja abierta del usuario para operar sin sucursal. 23 tests nuevos (107/107); en gastos, los POST de los tests existentes pasan a `?sucursalId=1`, y en cobros el test "sin sucursal activa busca solo por usuario" pasa a usar la `EsDefault` (P5). Cambio menor: un cobro sin sucursal activa ni predeterminada responde 400 "No tenés una sucursal asignada", como NC y ND
  - Aceptación:
    - Las cuatro rutas buscan la caja solo con `buscarCajaAbierta()`, cada una con su sucursal de hoy: NC y ND, header o `EsDefault`; gastos, el query `?sucursalId=`; cobros, header o `EsDefault` (P5).
    - Gastos sin `?sucursalId=` responde su mensaje de hoy sin llamar al helper.
    - Con `null`, cada una responde su mensaje de hoy.
    - Al terminar, **ninguna ruta de `src/app/api` busca una caja abierta sin sucursal** (control del líder con `grep`).
  - Tests: en cada una, caja en otra sucursal → 400 con el mensaje, sin transacción; caja en la sucursal → como hoy.
  - Verificación: `npx vitest run src/app/api/comprobantes/nota-credito src/app/api/comprobantes/nota-debito src/app/api/gastos src/app/api/cobros`, `pnpm test`, `tsc` y ESLint. Punto de control: el usuario, con la caja abierta en una sucursal, intenta vender en la otra y ve el cartel; intenta abrir otra caja y no lo deja.
  - Archivos: `nota-credito/route.ts`, `nota-debito/route.ts`, `gastos/route.ts`, `cobros/[id]/route.ts` y sus tests.

## Paso 5: cierre

- [x] **Tarea 9: Cierre (E2E y documentación)** — ✅ validada (09/12/2026): `pnpm test` 2552/2552, `tsc` y ESLint sin errores; suite E2E completa con un worker (servidor levantado antes) 168 pasan, 0 fallan. Documentación: CHANGELOG, API, ARCHITECTURE, ROADMAP (2b: E9 y restos de caja) y módulos de ventas, compras y caja
  - Aceptación:
    - `pnpm test`, `npx tsc --noEmit` y `npx eslint src --quiet` sin errores.
    - E2E: primero las fases 7, 8 y 9; después la suite completa (14 fases, un worker). Mientras corren, no se edita código.
    - Documentación: CHANGELOG; `docs/modules/` de ventas, compras y caja; [docs/API.md](../../../docs/API.md) (sucursal del header en ventas, compras, cobro CC y pagos, y el 400 de caja en otra sucursal); [ARCHITECTURE](../../../docs/ARCHITECTURE.md) (`crearVenta()` y `crearCompra()` como núcleo); ROADMAP (las dos rarezas de E9). La spec y el paso 1 del [mapa](../README.md) pasan a 🟢.
    - Commit cuando el usuario lo pida.
  - Archivos: documentación.
