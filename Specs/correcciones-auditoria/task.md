# Tareas — SPEC-COR-001: Correcciones de la auditoría correctiva

Fase 3 de SDD. Spec: [spec.md](spec.md) · Plan: [plan.md](plan.md)

**Fases E2E afectadas:** 4 Productos (`03-productos.spec.ts`), 6 Proveedores (`05-proveedores.spec.ts`), 7 Caja (`06-caja.spec.ts`), 8 Ventas (`07-ventas.spec.ts`), 10 Empleados (`09-empleados-roles.spec.ts`), 11 Sucursales (`10-sucursales.spec.ts`)
**Suite completa:** sí — toca `getAuthContext` (acceso a sucursal), multi-sucursal y caja; además el usuario la pide al cerrar cada spec (07/12/2026).

Cada tarea la implementa el agente **implementador**, la cubre el agente de **tests** y la valida el **líder** antes de marcarla (ver [Specs/README.md](../README.md)). Si un test existente (incluidos los de caracterización de SPEC-VENT-001) falla por un cambio de comportamiento **previsto en esta spec**, se actualiza y se nombra en el informe; si falla por otra cosa, el código está mal.

---

## Paso 1: fiscal

- [x] **Tarea 1: Resultado incierto y recuperación del CAE (FIS-01, FIS-01b, D6, D7, R5)** — ✅ validada (09/12/2026): `autorizarVoucher` y `getVoucherInfo` relanzan; excepción → FE PENDIENTE con `Observaciones`; recuperación por ImpTotal+DocTipo+DocNro; consulta fallida → no reemite. 24 tests nuevos (`arca.service.test.ts` con el SDK mockeado y `facturacion.service.test.ts`); 2 tests existentes ajustados (mocks sin DocTipo/DocNro). Suite 2213/2213
  - Aceptación: A1 y A2.
    - `autorizarVoucher` ya no atrapa las excepciones del SDK: las relanza (con el mensaje interpretado por `interpretarErrorArca`). Las respuestas de ARCA sin CAE siguen devolviendo `Resultado: "R"` como hoy.
    - En `autorizarComprobante`, el `catch` de la llamada a ARCA actualiza la FE PENDIENTE con `Observaciones` = mensaje y devuelve `success: false` con "… El comprobante quedó PENDIENTE de verificación en ARCA.".
    - `getVoucherInfo` relanza los errores de consulta; devuelve `null` solo si el SDK dice que el comprobante no existe.
    - Recuperación: "nuestro" = igual `ImpTotal`, `DocTipo` y `DocNro`. Si `getVoucherInfo` lanza: la FE queda PENDIENTE, `success: false` con "No se pudo verificar en ARCA si el comprobante ya fue autorizado. Reintentá en unos minutos.", y no se llama a `createVoucher`.
  - Tests: `arca.service` con el SDK mockeado (excepción → relanza; respuesta sin CAE → "R"); `facturacion.service`: excepción → PENDIENTE; recuperación con los tres campos; voucher ajeno → reemite; consulta que falla → no reemite.
  - Verificación: `npx vitest run src/lib/services`, `tsc`, ESLint.
  - Archivos: `src/lib/services/arca.service.ts`, `src/lib/services/facturacion.service.ts` y sus tests.

- [x] **Tarea 2: Reprocesos sin borrado previo y con la sucursal del comprobante (FIS-02, FIS-03, D8)** — ✅ validada (09/12/2026): sin borrado previo ni borrado masivo ante P2002; PENDIENTE + cambio de fecha/tipo rechazado por ítem; sucursal del comprobante o del header; tras un fallo solo se limpia la FE RECHAZADA (v1.0.2). 18 tests nuevos (facturacion 20/20). Pendiente previo fuera de alcance: la FE sintética RECHAZADA del final del lote usa el PDV legacy de `Configuracion` (va al ROADMAP)
  - Aceptación: A3, A4 y A5.
    - `bulk-reprocesar`: se quita el borrado de la FE antes de `autorizarComprobante` y el bloque P2002 que borra FE de otros comprobantes (un P2002 queda como error del ítem). Se quita la búsqueda de "primer usuario del comercio".
    - Con FE PENDIENTE y `fecha` o `tipoComprobante` en el pedido, ese ítem no se toca y responde el mensaje de A4.
    - `[id]/reprocesar`: sucursal según D8 (`comprobante.SucursalId ?? ctx.sucursalId`); sin ninguna, 400 "No se pudo determinar la sucursal".
  - Tests: no borra antes; P2002 no borra otras FE; PENDIENTE + cambio de tipo → mensaje y sin `update`; sucursal del comprobante, del header y ninguna.
  - Verificación: `npx vitest run src/app/api/facturacion`, `tsc`, ESLint. **Punto de control del líder** (plan §3).
  - Archivos: `bulk-reprocesar/route.ts`, `[id]/reprocesar/route.ts` y sus tests.

## Paso 2: pertenencia y acceso

- [x] **Tarea 3: Helper de pertenencia y ventas (SEC-03, SEC-04, D3, R1, R2)** — ✅ validada (09/12/2026): `assertReferenciasFinancieras` (tarjeta, cheque) dentro de la transacción antes de crear el comprobante; la cuenta corriente siempre al cliente de la venta. 83 tests nuevos (pertenencia + `comprobantes.test.ts`, con `handleError` real). Suite 2413/2414 (1 timeout de jsdom en `PlanForm.test.tsx`, ajeno)
  - Aceptación: A8 y A9 (ventas y pago de cuenta corriente).
    - `assertReferenciasFinancieras` en `pertenencia.ts` (plan §1).
    - `createBaseComprobante`: antes de crear formas de pago, valida `tarjetaId` y `chequeId` del comercio; si una forma de pago cuenta corriente trae `clienteId` distinto del cliente del comprobante → `createError.validation("La cuenta corriente tiene que ser del cliente de la venta")`. `FormaPago_CtaCte.ClienteId` = cliente del comprobante.
    - `registrarPagoCuentaCorriente`: valida `tarjetaId` y `chequeId`.
  - Tests: helper (cada referencia propia, ajena, lista vacía); ventas con tarjeta/cheque ajenos y con `clienteId` distinto → error sin `formaPago.create`.
  - Verificación: `npx vitest run src/lib/tenant src/lib/services src/lib/ventas src/app/api/comprobantes`, `pnpm test`, `tsc`, ESLint.
  - Archivos: `src/lib/tenant/pertenencia.ts`, `src/lib/services/comprobantes.ts` y sus tests.

- [x] **Tarea 4: Pagos de cuenta corriente, proveedores y notificaciones (SEC-01, SEC-02, SEC-05)** — ✅ validada (09/12/2026): proveedor y cliente ajenos → 404 antes de la transacción; `UsuarioId` ajeno o no numérico → 400. 39 tests nuevos: suite nueva `proveedores/cta-cte/route.test.ts` y `route.post.test.ts` en CtaCteCliente y notificaciones (los `route.test.ts` existentes mockean `handleError`). La suite completa se repite al cierre (corrió con otras tareas a medio editar)
  - Aceptación: A6, A7 y A10.
    - `proveedores/cta-cte` POST: el proveedor tiene que ser del comercio (404 "Proveedor no encontrado") antes de la transacción.
    - `CtaCteCliente` POST: el cliente tiene que ser del comercio (404 "Cliente no encontrado") antes de la transacción.
    - `notificaciones` POST: `UsuarioId`, si viene, tiene que ser un usuario del comercio (400).
  - Tests: ajeno → 404/400 sin `$transaction` ni `create`; propio → como hoy. `proveedores/cta-cte` no tiene suite: se crea con lo mínimo del POST.
  - Verificación: `npx vitest run src/app/api/proveedores src/app/api/CtaCteCliente src/app/api/notificaciones`, `tsc`, ESLint.
  - Archivos: `proveedores/cta-cte/route.ts`, `CtaCteCliente/route.ts`, `notificaciones/route.ts` y sus tests.

- [x] **Tarea 5: Sucursal dada de baja y preferencias de venta (SEC-13, SEC-12)** — ✅ validada (09/12/2026): el acceso a sucursal exige `Sucursal { TenantId, EstaEliminado: false }`; `savePreferenciasVenta` pide `configuracion:set`. 10 tests nuevos (auth + suite nueva de la action). Suite 2435/2437 (2 timeouts de jsdom ajenos)
  - Aceptación: A11 y A12.
    - `getCachedBranchAccess` cuenta solo asignaciones a sucursales del comercio con `EstaEliminado = false`.
    - `savePreferenciasVenta` exige `configuracion:set` (plan §1).
  - Tests: sucursal asignada con baja → 403; sin baja → acceso; action sin permiso → `success: false`.
  - Verificación: `npx vitest run src/lib/auth "src/app/(dashboard)/configuracion"`, `pnpm test`, `tsc`, ESLint.
  - Archivos: `src/lib/auth/getAuthUser.ts`, `actions-preferencias-venta.ts` y sus tests.

## Paso 3: dinero y caja

- [x] **Tarea 6: Cobro diferido con una sola confirmación (COB-01, COB-03, D9)** — ✅ validada (09/12/2026): reclamo `updateMany` PENDIENTE→CONFIRMADO como primera escritura, 409 con 0 filas; `clienteId` del listado = `ClienteId`. 13 tests nuevos (cobros 37/37); mocks de `updateMany` agregados a los existentes
  - Aceptación: A14 y A15.
    - En `cobros/[id]`, la primera escritura de la transacción es `comprobante_Factura.updateMany({ where: { Id, Estado: PENDIENTE }, data: { Estado: CONFIRMADO } })`; con 0 filas → 409 "Este comprobante ya fue cobrado". Se quita el `update` del final.
    - `GET /api/cobros`: `clienteId` = `factura.ClienteId`.
  - Tests: 0 filas → 409 sin `formaPago.create` ni `movimiento.create`; orden (el `updateMany` antes que cualquier otra escritura); mapeo de `clienteId` con ids distintos.
  - Verificación: `npx vitest run src/app/api/cobros`, `tsc`, ESLint.
  - Archivos: `cobros/[id]/route.ts`, `cobros/route.ts` y sus tests.

- [x] **Tarea 7: Abrir y cerrar caja sin carreras (CAJ-01, CAJ-02, SEC-15, D5, D9)** — ✅ validada (09/12/2026): `src/lib/db/lock.ts`; abrir caja con lock `caja:{tenant}:{sucursal|0}` en transacción y 403 con sucursal sin acceso; cierre condicional con 409. 24 tests nuevos (caja + lock 35/35). Para el ROADMAP: el PATCH de cierre con `?sucursalId=` sin acceso sigue cayendo a `null` (queda con SPEC-VENT-001)
  - Aceptación: A13, A16 y A17.
    - `src/lib/db/lock.ts` con `bloquearClave(tx, clave)` (R4).
    - POST: `?sucursalId=` sin acceso → 403 "No tienes acceso a la sucursal solicitada". Búsqueda de caja abierta y `create` dentro de una `$transaction` con lock `caja:{tenantId}:{sucursalId|0}`; mensajes de hoy.
    - PATCH cerrar: `updateMany({ where: { Id, FechaCierre: null } })`; 0 filas → 409 "La caja ya fue cerrada". La respuesta trae la caja cerrada como hoy.
  - Tests: lock antes del `findFirst`; sucursal sin acceso → 403 sin `create`; cierre con 0 filas → 409; `lock.ts` arma el SQL con la clave.
  - Verificación: `npx vitest run src/app/api/caja src/lib/db`, `tsc`, ESLint.
  - Archivos: `src/lib/db/lock.ts` (nuevo) y su test, `caja/route.ts` y su test.

- [x] **Tarea 8: Gastos con DetalleCaja y sin doble baja (GAS-01, GAS-02, D9)** — ✅ validada (09/12/2026): `DetalleCaja` en POST/PUT/DELETE; reclamo condicional como primera escritura (409); pagos a revertir leídos dentro de la transacción; totales de `Caja` sumados por medio (v1.0.2). 26 tests nuevos (gastos 35/35, ahora con el `handleError` real). Suite 2413/2414 (1 timeout de jsdom en `Sidebar.test.tsx`, ajeno)
  - Aceptación: A18 y A19.
    - POST, PUT y DELETE mueven `DetalleCaja` por medio de pago con la misma lógica que el pago a proveedores (buscar el del medio y `decrement`, o crear con monto negativo; al revertir, `increment`).
    - DELETE y PUT: primera escritura de la transacción `gasto.updateMany({ where: { Id, TenantId, EstaEliminado: false }, data: { EstaEliminado: true } })`; 0 filas → 409 "El gasto ya fue modificado o eliminado". En el PUT, el gasto se recrea/actualiza como hoy después de ese reclamo.
  - Tests: los tres caminos con `DetalleCaja`; segundo DELETE → 409 sin `caja.update`.
  - Verificación: `npx vitest run src/app/api/gastos`, `tsc`, ESLint.
  - Archivos: `gastos/route.ts` y su test.

- [x] **Tarea 9: Contador con lock (NUM-01, D5)** — ✅ validada (09/12/2026): lock `contador:{tenant}:{tipo}` antes de buscar; sin `tx` abre transacción; `CtaCteCliente` usa `getNextNumeroComprobante`. 14 tests nuevos. Suite 2410/2410. Para el ROADMAP: un contador con `EstaEliminado: true` ya no se reutiliza en CtaCteCliente (rareza sin casos conocidos)
  - Aceptación: A20.
    - `getNextNumeroComprobante` toma `bloquearClave(db, "contador:{tenantId}:{tipo}")` antes del `findFirst`; sin `tx`, envuelve todo en `prisma.$transaction`.
    - `CtaCteCliente` POST usa `getNextNumeroComprobante(tenantId, tipo, sucursalId, tx)` en lugar de su copia; el número resultante es el mismo que hoy (el primero, 1).
  - Tests: lock antes de buscar; sin `tx` abre transacción; `CtaCteCliente` llama al helper.
  - Verificación: `npx vitest run src/lib/services src/app/api/CtaCteCliente`, `pnpm test`, `tsc`, ESLint.
  - Archivos: `src/lib/services/contadores.ts`, `CtaCteCliente/route.ts` y sus tests.

## Paso 4: stock

- [x] **Tarea 10: Descuento de stock condicional en la venta (INV-01, D10)** — ✅ validada (09/12/2026): artículo sin stock negativo → `updateMany` con `Stock: { gte }` y 400 "Stock insuficiente para …" con `count 0`, sin escrituras posteriores; con stock negativo → `upsert` como antes; combos por componente (× `CantidadRequerida`), con la marca del componente (`?? false`); NC → `increment`. 19 tests nuevos (comprobantes 165/165). Suite 2472/2472, tsc y ESLint sin errores. La reversión real de la transacción se prueba por forma (§11)
  - Aceptación: A21.
  - Tests: sin stock negativo y `count 0` → error y nada más escrito; con stock negativo → `upsert` como hoy; combo con un componente sin stock; nota de crédito → `increment` como hoy.
  - Verificación: `npx vitest run src/lib/services src/lib/ventas src/app/api/comprobantes`, `pnpm test`, `tsc`, ESLint.
  - Archivos: `src/lib/services/comprobantes.ts` y su test.

- [x] **Tarea 11: Stock por diferencia al editar y foto después del guardado (INV-02, STO-01, D4, R6)** — ✅ validada (09/12/2026): `StockAnterior` en el schema; PATCH con `increment` de la diferencia (3 decimales), sin tocar el stock con diferencia 0; formulario y "Sumar stock" de productos y combos lo mandan; foto vieja borrada después de la transacción. 31 tests nuevos. Suite 2450/2450. Combos cubiertos solo por el hook y la ruta (sin suite propia)
  - Aceptación: A22, A23 y A24.
    - `producto.schema.ts` (update): `StockAnterior: z.number().optional()`.
    - PATCH: con `StockAnterior`, `upsert` con `increment: Stock - StockAnterior` (o `create` con `Stock`); diferencia 0 → no toca el stock.
    - `ProductoForm` manda `StockAnterior` (el stock con el que abrió) al editar; `addStockMutation` manda `{ Id, Stock: anterior + qty, StockAnterior: anterior }` desde productos y combos.
    - La foto vieja se borra después de la transacción.
  - Tests: PATCH con y sin `StockAnterior`, diferencia 0; orden foto/transacción; el hook manda `StockAnterior`.
  - Verificación: `npx vitest run src/app/api/productos src/components/productos src/hooks`, `tsc`, ESLint.
  - Archivos: `productos/route.ts`, `producto.schema.ts`, `ProductoForm.tsx`, `useProductos.ts`, `ProductoCRUD.tsx`/`ComboCRUD.tsx` y sus tests.

## Paso 5: precios, notas de crédito y Storage

- [x] **Tarea 12: Actualización masiva de precios (PRE-01, PRE-02, PRE-03, D2)** — ✅ validada (09/12/2026): `aplicarRedondeo` compartido en `src/lib/precios/redondeo.ts` (ruta y vista previa), `ceil_99` corregido, costo 0 omitido sobre listas, textos de % y puntos de ganancia en `PanelRegla` y `ConfirmarModal`. 69 tests nuevos en 5 archivos (la ruta y los componentes no tenían suite). Timeouts sueltos de HeroUI en la suite con la máquina cargada: se revisan al cierre
  - Aceptación: A25, A26 y A27.
  - Tests: tabla de `ceil_99`; costo 0 sobre listas → omitido y en `detalles`; texto de la UI.
  - Verificación: `npx vitest run src/app/api/precios src/components/productos/ActualizarPrecios`, `tsc`, ESLint.
  - Archivos: `precios/actualizar-masivo/route.ts`, `ActualizarPrecios/PanelRegla.tsx`, `ActualizarPrecios/ConfirmarModal.tsx` y sus tests.

- [x] **Tarea 13: Notas de crédito con renglones repetidos y foto de empleado (NC-01, STO-02, D11, R6)** — ✅ validada (09/12/2026): reparto de lo acreditado de mayor a menor precio (también lo usa el GET de `api/comprobantes` para mostrar lo disponible); la foto se borra después del borrado en la base. 20 tests nuevos (notaCredito 5→20, empleados 13→18)
  - Aceptación: A28 y A29.
    - `disponiblesPorLinea` reparte lo acreditado entre los renglones del artículo de mayor a menor precio unitario.
    - En el borrado definitivo de empleado, `deleteEmpleadoFotoFromStorage` se llama después de `ejecutarBorradoFisico` exitoso.
  - Tests: el caso de A28 y los de hoy; borrado con 409 → no borra la foto.
  - Verificación: `npx vitest run src/lib/comprobantes src/app/api/empleados`, `pnpm test`, `tsc`, ESLint.
  - Archivos: `src/lib/comprobantes/notaCredito.ts`, `empleados/route.ts` y sus tests.

## Paso 6: cierre

- [x] **Tarea 14: Cierre (E2E y documentación)** — ✅ validada (09/12/2026): `pnpm test` 2472/2472, `tsc` y ESLint sin errores. E2E completa con un worker: 157 pasan, 1 salteado condicional (5.10 paginación); el único fallo fue un timeout del login del fixture en 4.3, que cortó 4.4–4.13 por el modo serial, y la fase 4 repetida sola pasó 13/13. La primera corrida falló entera por el arranque en frío del servidor (`/signin` 404); se repitió con el servidor levantado. Documentación actualizada
  - Aceptación:
    - `pnpm test`, `npx tsc --noEmit` y `npx eslint src --quiet` sin errores.
    - E2E: primero las fases afectadas; después la suite completa (14 fases, un worker). Mientras corren, no se edita código.
    - Documentación: CHANGELOG; [docs/API.md](../../docs/API.md) (los 409 nuevos, 403 de abrir caja, `StockAnterior`); módulos de facturación, caja, gastos, productos y precios; ROADMAP (lo que quedó fuera, §3 de la spec); estado de cada paquete en la auditoría (§8); esta spec pasa a 🟢 en [Specs/README.md](../README.md) y en [docs/README.md](../../docs/README.md).
    - Commit cuando el usuario lo pida.
  - Archivos: documentación.
