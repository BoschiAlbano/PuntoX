# 🛠️ Especificación Técnica (SDD): Correcciones de la auditoría correctiva

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-COR-001` |
| **Versión** | `1.0.3` |
| **Estado** | 🟢 **IMPLEMENTADA** (09/12/2026) |
| **Fecha de actualización** | 2026-12-09 |
| **Módulos relacionados** | Facturación electrónica (ARCA), Ventas, Cobros, Caja, Gastos, Cuenta corriente, Proveedores, Productos y stock, Precios, Notas de crédito, Empleados, Notificaciones, Auth |
| **Plan y tareas** | [plan.md](plan.md) · [task.md](task.md) |
| **Origen** | [AUDITORIA-CORRECTIVA-PUNTOX.md](../../docs/Propuestas-Bugs/AUDITORIA-CORRECTIVA-PUNTOX.md) (consolidada el 08/12/2026), verificada por el líder contra `master` `c7292b4` el 09/12/2026 |
| **Convive con** | [SPEC-VENT-001](../portal-proveedores/orquestacion-venta-compra/spec.md) tareas 6–8 (caja de la sucursal), SPEC-CAJA-001 D6, SPEC-CTA-001 E3/D3 |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-09 | Spec creada a pedido del usuario ("creá una spec y corregí los errores"). Alcance y decisiones D1 a D4 elegidos por el usuario el 09/12/2026; el resto sale de la verificación del líder. |
| 1.0.1 | 2026-12-09 | Tarea 12: A26 aclara dónde se informa el artículo omitido (`advertencias` o `detalles`, como ya respondía la ruta) y suma la vista previa de `useActualizarPrecios.ts`, que duplicaba el redondeo viejo. Sin cambio de decisiones. |
| 1.0.2 | 2026-12-09 | Tarea 8: apareció un defecto previo en gastos: con dos pagos del mismo medio, los totales de `Caja` solo contaban el último. Se corrige en la misma tarea (A18) para que `Caja` y `DetalleCaja` sumen igual. Tarea 2: el lote tampoco borra, después de un fallo, una FE que quedó PENDIENTE (A3). |
| 1.0.3 | 2026-12-09 | Cierre: las 14 tareas validadas. `pnpm test` 2472/2472, `tsc` y ESLint sin errores; suite E2E completa (un worker) en verde. Spec implementada. |

---

## 1. Objetivo

Corregir los defectos de la auditoría correctiva que el líder **confirmó leyendo el código** de `master`, sin mezclar mejoras comerciales ni refactors. Cada corrección protege una invariante concreta: dinero, stock, numeración, aislamiento entre comercios o identidad fiscal.

**Éxito:**
- Un corte de red con ARCA nunca termina en un segundo número fiscal para la misma venta.
- Ningún id que llega en el body puede apuntar a datos de otro comercio en cobros, pagos y ventas.
- Dos pedidos simultáneos no pueden cobrar dos veces la misma factura, cerrar dos veces la caja, abrir dos cajas en la misma sucursal, borrar dos veces un gasto, numerar dos comprobantes iguales ni dejar el stock negativo en un artículo que no lo permite.
- El ajuste masivo de precios hace lo que dice la pantalla.

---

## 2. Estado actual del código (verificado el 09/12/2026)

| ID | Defecto confirmado | Dónde |
|---|---|---|
| FIS-01 | `autorizarVoucher` captura toda excepción y devuelve `Resultado: "R"`: un timeout queda **RECHAZADO** y el reintento no consulta a ARCA, emite otro número. | `src/lib/services/arca.service.ts:310-338`, `facturacion.service.ts:542-560` |
| FIS-01b | `getVoucherInfo` devuelve `null` también ante error de red; la recuperación lo toma como "no es nuestro" y reemite. Además solo compara `ImpTotal`. | `arca.service.ts:226-254`, `facturacion.service.ts:355-406` |
| FIS-02 | El reproceso masivo **borra la FE antes** de autorizar (la recuperación de PENDIENTE nunca corre) y, ante P2002, borra **todas** las FE no autorizadas del comercio para ese tipo y el PDV legacy de `Configuracion`. | `facturacion/electronica/bulk-reprocesar/route.ts:167-215` |
| FIS-03 | Reproceso individual y masivo toman la sucursal del **primer usuario del comercio**, no la del comprobante: con varios PDV autoriza en el equivocado. | `[id]/reprocesar/route.ts:88-100`, `bulk-reprocesar/route.ts:92-96,136` |
| SEC-01 | `proveedorId` del pago a proveedor sin validar pertenencia. | `proveedores/cta-cte/route.ts:198,237,322` |
| SEC-02 | `clienteId` del pago de cuenta corriente sin validar pertenencia. | `CtaCteCliente/route.ts:297`, `services/comprobantes.ts:982-994` |
| SEC-03 | En una venta, `formaPago.clienteId` reemplaza al cliente (validado) en la deuda de cuenta corriente. | `services/comprobantes.ts:304-310` |
| SEC-04 | `tarjetaId` y `chequeId` sin validar pertenencia (ventas y pago de cuenta corriente). | `services/comprobantes.ts:298-322,867-893` |
| SEC-05 | `UsuarioId` de una notificación sin validar pertenencia (solo administradores; impacto bajo). | `notificaciones/route.ts:153,191` |
| SEC-12 | `savePreferenciasVenta` (server action) solo exige sesión, no `configuracion:set`. Hoy no la importa nadie. | `(dashboard)/configuracion/actions-preferencias-venta.ts:71` |
| SEC-13 | El acceso a sucursal de un empleado no exige que la sucursal exista sin baja. | `lib/auth/getAuthUser.ts:359-385` |
| SEC-15 | Abrir caja con un `?sucursalId=` sin acceso la abre igual con `SucursalId = null`. | `caja/route.ts:724-737` |
| COB-01 | Confirmar un cobro diferido pasa a CONFIRMADO sin condición sobre el estado: dos pedidos cobran dos veces. | `cobros/[id]/route.ts:122,327` |
| COB-03 | El listado de cobros devuelve como `clienteId` el Id de la factura. | `cobros/route.ts:110` |
| CAJ-01 | Abrir caja es buscar y después crear, sin protección: doble apertura en la misma sucursal. | `caja/route.ts:740-827` |
| CAJ-02 | Cerrar caja actualiza sin condición `FechaCierre = null`: doble cierre pisa el primero. | `caja/route.ts:909-960` |
| GAS-01 | Los gastos no actualizan `DetalleCaja` (el detalle por medio de pago de la caja queda mal). | `gastos/route.ts` POST, PUT y DELETE |
| GAS-02 | Borrar o editar un gasto lee fuera de la transacción y escribe sin condición: dos DELETE descuentan dos veces. | `gastos/route.ts:282-350,384-500` |
| NUM-01 | El contador se crea con `findFirst` + `create` sin protección; `CtaCteCliente` tiene su propia copia de esa lógica. | `services/contadores.ts:38-66`, `CtaCteCliente/route.ts:328-360` |
| INV-01 | La venta valida el stock antes de la transacción y descuenta después sin condición: dos ventas de la última unidad dejan stock negativo aunque el artículo no lo permita. | `ventas/crearVenta.ts:165-215`, `services/comprobantes.ts:229-282` |
| INV-02 | Editar un producto y "Sumar stock" mandan el stock **absoluto** calculado en el navegador: una venta hecha mientras tanto se pierde. | `productos/route.ts:770-795`, `hooks/useProductos.ts:321-335`, `ProductoCRUD.tsx:313`, `ComboCRUD.tsx:282` |
| PRE-01 | `ceil_99(1299.10)` devuelve 1299 (redondea hacia abajo). | `precios/actualizar-masivo/route.ts:55-62` |
| PRE-02 | Con costo 0, el ajuste sobre listas deja el precio en 0. | `actualizar-masivo/route.ts:222-223` |
| PRE-03 | El ajuste sobre listas se aplica al % de ganancia, pero la pantalla dice "Modifica el precio final". | `actualizar-masivo/route.ts:206-232`, `ActualizarPrecios/PanelRegla.tsx:61-70` |
| NC-01 | Con el mismo artículo en dos renglones a distinto precio, lo ya acreditado se descuenta del primer renglón: una segunda NC puede volver a acreditar el renglón caro. | `lib/comprobantes/notaCredito.ts:48-63` |
| STO-01 | Al cambiar la foto de un producto, la vieja se borra del Storage antes de guardar en la base. | `productos/route.ts:680-692` |
| STO-02 | Al borrar definitivamente un empleado, la foto se borra antes del borrado en la base; si este da 409, la foto ya se perdió. | `empleados/route.ts:1587` |

---

## 3. Alcance

**Entra:** todos los defectos de la tabla del §2.

**No entra** (con su motivo):

| ID | Motivo |
|---|---|
| CAJ-04, CAJ-05, CTA-06 | Caja por sucursal: SPEC-CAJA-001 D6 y SPEC-VENT-001 tareas 6–8. Esta spec no cambia cómo se **busca** la caja. |
| CTA-01, CTA-02, CTA-03 | Límite y saldo de cuenta corriente: dependen del saldo unificado de SPEC-CTA-001 (E3/D3). |
| SEC-06, SEC-07, SEC-08, SEC-16 | Política de revocación de permisos, sesión activa y acceso al dashboard: decisión de producto pendiente, transversal a `getAuthContext`. |
| SEC-09, SEC-10, SEC-11 | SEC-09 es inalcanzable en la práctica (sin permiso de empleados no se llega a la pantalla; la contraseña propia se cambia por "Restablecer contraseña"). SEC-10 resultó más acotado (solo un administrador puede quitar el rol de otro administrador que no es el dueño). SEC-11 no se verificó. |
| FIS-04, DEC-02, NC-02, NC-03, COM-01, COM-02, PRO-01, ADM-01, PRE-04, PRE-05, RISK-* | No verificados, ya cubiertos (NC-02: la NC ya bloquea la factura con `FOR UPDATE`) o decisión de producto. |
| Serialización entre emisiones fiscales concurrentes (parte de FIS-02) | Requiere pruebas de concurrencia contra ARCA simulado y base aislada. Va a una spec aparte. |

---

## 4. Decisiones

| # | Decisión | Quién |
|---|---|---|
| D1 | **Alcance:** todo lo confirmado, incluidas las carreras de caja y contador (CAJ-01, NUM-01). | Usuario, 09/12/2026 |
| D2 | **Precios (PRE-02/03):** el ajuste sobre listas **sigue aplicándose al % de ganancia**. La pantalla se corrige para decirlo: el porcentaje es "% sobre la ganancia actual" y el monto fijo son "puntos de ganancia". Un artículo con **costo 0** se omite y se informa en `detalles`. | Usuario, 09/12/2026 |
| D3 | **Cuenta corriente en ventas (SEC-03):** la deuda va **siempre al cliente del comprobante**. Si una forma de pago trae un `clienteId` distinto, la venta se rechaza con 400. | Usuario, 09/12/2026 |
| D4 | **Stock al editar (INV-02):** el navegador manda también el stock que leyó (`StockAnterior`) y el servidor aplica **solo la diferencia** como incremento o decremento. Sin `StockAnterior`, se mantiene el comportamiento de hoy (valor absoluto). | Usuario, 09/12/2026 |
| D5 | **Unicidad de caja abierta y contador (CAJ-01, NUM-01):** `pg_advisory_xact_lock` dentro de la misma transacción que busca y crea, en lugar de índices únicos parciales (Prisma 6.14 no los modela y generaría un `DROP INDEX` en cada migración). Sin migración. | Usuario, 09/12/2026 |
| D6 | **Resultado incierto ante ARCA (FIS-01):** toda excepción al pedir el CAE deja la FE en **PENDIENTE**, con el error en `Observaciones`. Es seguro también cuando ARCA de verdad rechazó: al reintentar, si el último número autorizado es menor que el de la FE, se reemite con número nuevo como hoy. | Líder (sin cambio de producto) |
| D7 | **Recuperación (FIS-01b):** la FE PENDIENTE es "nuestra" si coinciden `ImpTotal`, `DocTipo` y `DocNro`. Si la consulta a ARCA falla, la FE **queda PENDIENTE** y se responde que no se pudo verificar; no se reemite. | Líder |
| D8 | **Sucursal del reproceso (FIS-03):** la del comprobante; si es un comprobante viejo sin sucursal, la del header `x-sucursal-id`; si no hay ninguna, 400. | Líder |
| D9 | **Escrituras condicionales:** cobro (`Estado = PENDIENTE`), cierre de caja (`FechaCierre = null`) y baja o edición de gasto (`EstaEliminado = false`) se reclaman con `updateMany` condicional **al comienzo** de la transacción; con 0 filas, la operación responde **409** y no escribe nada. | Líder |
| D10 | **Stock sin negativo (INV-01):** para un artículo (o componente de combo) con `PermiteStockNegativo = false`, el descuento es `updateMany` con `Stock >= cantidad`; con 0 filas, la venta se revierte con "Stock insuficiente para {artículo}". Los que permiten negativo siguen con el `upsert` de hoy. | Líder |
| D11 | **Notas de crédito (NC-01):** lo ya acreditado de un artículo se descuenta primero de sus renglones **más caros**. Nunca se puede acreditar más plata que la facturada; en el caso raro de que se haya acreditado antes el renglón barato, la NC siguiente acredita como máximo el barato. | Líder |

---

## 5. Reglas

- **R1 (multi-tenant):** toda referencia que llega en el body (`clienteId`, `proveedorId`, `tarjetaId`, `chequeId`, `UsuarioId` de notificación) se valida contra el `tenantId` de la sesión **antes** de escribir, con los helpers de `src/lib/tenant/pertenencia.ts`. Respuesta: 400 con `createError.validation("… no válido para este comercio")`, salvo cliente o proveedor inexistente, que mantiene el 404 de hoy cuando ya existía.
- **R2:** ningún rechazo deja escrituras parciales: las validaciones de R1 van antes de la transacción o dentro de ella antes de la primera escritura.
- **R3:** las respuestas de éxito y los mensajes de error que ya existen **no cambian**, salvo los nuevos (409 de D9, "Stock insuficiente" de D10, mensajes de FIS).
- **R4:** el lock de D5 usa `pg_advisory_xact_lock(hashtextextended(<clave>, 0))` con claves `contador:{tenantId}:{tipo}` y `caja:{tenantId}:{sucursalId|0}`. Se toma con `$executeRaw` (la función devuelve `void` y `$queryRaw` no lo deserializa) y vive hasta el fin de la transacción.
- **R5:** ninguna llamada a ARCA ocurre dentro de una transacción de base de datos.
- **R6:** los efectos sobre Storage (borrar fotos) ocurren **después** de que la base confirmó.

---

## 6. Criterios de aceptación

### Fiscal
- **A1:** si `createVoucher` lanza, la FE queda PENDIENTE con el mensaje en `Observaciones`, y la respuesta dice que quedó pendiente de verificación.
- **A2:** con una FE PENDIENTE y `ultimoNumero >= CbteNumero`: si ARCA devuelve el comprobante con igual `ImpTotal`, `DocTipo` y `DocNro`, se recupera el CAE; si devuelve otro comprobante, se reemite con número nuevo; si la consulta falla, la FE sigue PENDIENTE y **no** se llama a `createVoucher`.
- **A3:** el reproceso masivo no borra ninguna FE antes de `autorizarComprobante`, y ante P2002 no borra FE de otros comprobantes: informa el error de ese ítem y sigue. Después de un fallo, solo limpia la FE si quedó RECHAZADA; una PENDIENTE se conserva.
- **A4:** el reproceso masivo no cambia fecha ni tipo de un comprobante con FE PENDIENTE: ese ítem responde "Tiene una autorización pendiente de verificar: reprocesalo primero sin cambiar fecha ni tipo".
- **A5:** ambos reprocesos usan la sucursal de D8.

### Pertenencia y acceso
- **A6:** pago a proveedor con `proveedorId` de otro comercio → 404 "Proveedor no encontrado", sin escrituras.
- **A7:** pago de cuenta corriente con `clienteId` de otro comercio → 404 "Cliente no encontrado", sin escrituras.
- **A8:** venta con forma de pago cuenta corriente y `clienteId` distinto del cliente → 400; igual o ausente → como hoy.
- **A9:** venta o pago de cuenta corriente con `tarjetaId` o `chequeId` de otro comercio → 400, sin escrituras.
- **A10:** notificación con `UsuarioId` de otro comercio → 400.
- **A11:** un empleado con la sucursal asignada pero dada de baja recibe 403 al mandarla en `x-sucursal-id`.
- **A12:** `savePreferenciasVenta` sin `configuracion:set` (ni administrador) devuelve `{ success: false, error: "Permiso denegado" }`.
- **A13:** abrir caja con `?sucursalId=` sin acceso → 403, sin crear caja.

### Dinero y caja
- **A14:** dos confirmaciones del mismo cobro: una confirma, la otra recibe 409 y no crea formas de pago ni movimientos.
- **A15:** `GET /api/cobros` devuelve en `clienteId` el `ClienteId` de la factura.
- **A16:** dos aperturas simultáneas en la misma sucursal: una abre, la otra recibe el 400 de "caja abierta" de hoy.
- **A17:** dos cierres de la misma caja: uno cierra, el otro 409.
- **A18:** crear, editar y borrar un gasto mueve `DetalleCaja` del medio de pago (salida = monto negativo, igual que el pago a proveedores); los totales de `Caja` suman todos los pagos de cada medio (hoy, con dos pagos del mismo medio, solo contaba el último; con un pago por medio, igual que hoy).
- **A19:** dos DELETE del mismo gasto: uno lo borra, el otro 409; la caja descuenta una sola vez. Lo mismo con DELETE + PUT.
- **A20:** `getNextNumeroComprobante` toma el lock de R4 antes de buscar el contador, y `CtaCteCliente` usa `getNextNumeroComprobante` en vez de su copia.

### Stock y productos
- **A21:** venta de un artículo sin stock negativo cuando el stock ya no alcanza dentro de la transacción → "Stock insuficiente para {artículo}" y nada guardado (ni comprobante, ni caja, ni stock). Combos: lo mismo por componente. Artículos que permiten negativo y notas de crédito, como hoy.
- **A22:** PATCH de producto con `Stock` y `StockAnterior` aplica `Stock - StockAnterior` como incremento; si la diferencia es 0, no toca el stock. Sin `StockAnterior`, como hoy.
- **A23:** el formulario de edición y "Sumar stock" (productos y combos) mandan `StockAnterior`.
- **A24:** la foto vieja del producto se borra del Storage solo después de guardar en la base.

### Precios, notas de crédito y empleados
- **A25:** `ceil_99`: 1234.50 → 1299; 1299 → 1299; 1299.10 → 1399; 1299.99 → 1399; 1300 → 1399.
- **A26:** ajuste sobre listas de un artículo con costo 0: el artículo se omite y se informa (en `advertencias` si hubo otros cambios; en `detalles` del 422 si no quedó ninguno); sus precios no cambian. La vista previa del navegador tampoco le calcula precio nuevo y redondea igual que el servidor.
- **A27:** la pantalla de actualización masiva dice que, sobre listas, se modifica el **% de ganancia** y que el monto fijo son **puntos** de ganancia; la confirmación muestra el mismo texto.
- **A28:** factura con el artículo X en dos renglones ($100 y $500, cantidad 1 cada uno) y una NC previa de 1 unidad de X: la NC siguiente puede acreditar como máximo el renglón de $100.
- **A29:** al borrar definitivamente un empleado, la foto se borra solo si el borrado en la base salió bien; con 409, la foto sigue.

---

## 7. Estrategia de tests

- Unitarios con Vitest junto al código, mockeando Prisma y `getAuthContext` como en `src/app/api/marcas/route.test.ts`, con el `handleError` real.
- Fiscal: mock en la frontera del SDK (`@arcasdk/core`) además de los tests de `facturacion.service` (COR-TEST-03 de la auditoría).
- Concurrencia: con mocks se verifica la **forma** (lock tomado antes de leer, `updateMany` con la condición, 409 con 0 filas, ninguna escritura después). La prueba con dos conexiones reales queda fuera (límite del §11).
- Cierre: `pnpm test`, `npx tsc --noEmit`, `npx eslint src --quiet` y la **suite E2E completa** (toca `getAuthContext`, caja y multi-sucursal).

---

## 8. Comandos

```bash
npx vitest run <carpetas de la tarea>
pnpm test
npx tsc --noEmit
npx eslint src --quiet
npx playwright test --project=chromium --workers=1
```

---

## 9. Límites

- **Siempre:** validar pertenencia con el `tenantId` de la sesión; mantener las respuestas existentes (R3); tests de cada criterio.
- **Preguntar antes:** cambiar cómo se busca la caja (es de SPEC-VENT-001), tocar el cálculo de saldo de cuenta corriente (SPEC-CTA-001), cambiar la numeración fiscal o borrar registros fiscales existentes.
- **Nunca:** llamar a ARCA real en tests; llamar a ARCA dentro de una transacción; borrar FE de otro comprobante para "destrabar" un reproceso; migraciones (D5 no las necesita).

---

## 10. Coordinación con SPEC-VENT-001

Las tareas 6–8 de SPEC-VENT-001 tocan los mismos archivos (`caja/route.ts`, `CtaCteCliente/route.ts`, `proveedores/cta-cte/route.ts`, `gastos/route.ts`, `cobros/[id]/route.ts`). Esta spec **no cambia la búsqueda de caja** de esas rutas: solo agrega validaciones y condiciones. Quien implemente después la otra spec tiene que partir del código con estas correcciones.

---

## 11. Riesgos y límites conocidos

- Sin base aislada, las carreras (A14, A16, A17, A19, A20, A21) quedan probadas por forma, no con conexiones concurrentes reales.
- La serialización entre dos emisiones fiscales simultáneas del mismo comprobante sigue pendiente (§3).
