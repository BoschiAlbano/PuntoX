# Tareas — SPEC-PAGO-001: medios, tarjetas y plataformas de pago

Spec: [spec.md](spec.md) v0.4.2 · Plan: [plan.md](plan.md)

**Estado:** 🟢 Cerrada el 24/12/2026. Plan y tareas aprobados por Albano el 23/12/2026.
**Fases E2E afectadas:** 7 Caja (`06-caja.spec.ts`), 8 Ventas (`07-ventas.spec.ts`), 9 Compras (`08-compras.spec.ts`) y 14 Portal (`13-portal-proveedores.spec.ts`).
**Suite completa:** sí, al cierre.
**Migración:** una, `…_medios_pago`, solo de agregado. Se aplica con autorización explícita.

## Reglas de ejecución

- Una tarea por vez, con sus tests, validada contra la spec antes de seguir.
- No se leen ni se modifican datos de tarjeta guardados. En los tests, solo números de prueba inventados.
- No se tocan el snapshot v1, el arqueo, el clasificador, `Movimiento`, `DetalleCaja` ni los acumuladores.
- ARCA, siempre simulado.
- Un solo commit al cerrar la spec, cuando Albano lo pida: entre T4 y T9 el servidor y las pantallas no coinciden.

| ID | Tarea | Depende de | Estado |
|---|---|---|---|
| T1 | Reglas puras y esquema de línea | — | ✅ |
| T2 | Migración | T1 y autorización | ✅ Aplicada el 23/12/2026, autorizada por Albano |
| T3 | Preferencias, disponibilidad y catálogos (rutas) | T2 | ✅ |
| T4 | Escritura: ventas, cobros, NC y ND | T2 | ✅ |
| T5 | Escritura: compras, proveedores, gastos y portal | T4 | ✅ |
| T6 | Configuración: medios, tarjetas y plataformas | T3 | ✅ |
| T7 | Pantallas de venta y cobro | T3, T4 | ✅ |
| T8 | Pantallas de compra, gasto, proveedor y NC | T5, T7 | ✅ |
| T9 | Ver el detalle del pago y retirar `PaymentModal` | T7, T8 | ✅ |
| T10 | E2E | T6 a T9 | ✅ |
| T11 | Documentación y cierre | T10 | ✅ |

---

### T1 — Reglas puras y esquema de línea

- **Archivos:** `src/lib/pagos/medios.ts`, `src/lib/validations/lineaPago.schema.ts` y sus tests (nuevos).
- **Qué:** la matriz del plan §5 como datos, la lectura del medio por defecto (PD5), los textos y el control del cupón (PD8, PD11).
- **Aceptación:**
  - tarjeta sin subtipo, débito con cuotas, cuotas o subtipo en otro medio y plataforma con Efectivo, Cheque o Cuenta Corriente se rechazan;
  - crédito sin cuotas y tarjeta sin etiqueta se aceptan;
  - `numeroTarjeta` o cualquier campo no admitido se rechaza con su nombre, sin repetir el valor;
  - 0 se lee como Efectivo; 6 y 99 no se convierten en otro medio.
- **Verificación:** `npx vitest run src/lib/pagos src/lib/validations`

### T2 — Migración

- **Archivos:** `prisma/schema.prisma`, `prisma/migrations/…_medios_pago/migration.sql`, `src/lib/tenant/reset.ts`, `src/app/api/admin/tenants/route.ts`.
- **Qué:** plan §4. Borrar un comercio elimina también sus plataformas, después de los pagos. Reiniciarlo las conserva, como a las tarjetas.
- **Aceptación:** el SQL no contiene `DROP TABLE`, `DROP COLUMN`, `UPDATE` ni `DELETE`; los controles rechazan un subtipo con Transferencia, una plataforma con Efectivo y una lista de medios vacía; los tests existentes pasan sin cambios.
- **Verificación:** SQL revisado y aplicado con autorización; `npx prisma migrate status`, `npx tsc --noEmit`, `pnpm test`. Reiniciar `next dev` después.

### T3 — Preferencias, disponibilidad y catálogos (rutas)

- **Archivos:**
  - `src/app/api/medios-pago/route.ts` y `src/app/api/plataformas-pago/route.ts` (nuevos), y `src/app/api/tarjetas/route.ts`;
  - `src/app/api/configuracion/route.ts` y `src/app/api/admin/configuracion/preferencias-venta/route.ts`, con su pantalla `admin/configuracion/page.tsx`;
  - los lugares que crean el valor 0: `register-tenant.ts`, `admin/configuracion/perfil`, `actions-preferencias-venta.ts` y `prisma/seed.ts`;
  - `src/app/api/permisos-rutas.test.ts`.
- **Qué:** PD1, PD5, PD6 y plan §7. Catálogos con `configuracion:get` y `configuracion:set`.
- **Aceptación:**
  - un usuario con `ventas:set` y sin `configuracion:get` recibe los medios y su medio por defecto;
  - una lista vacía o con un valor fuera de 1 a 5 da 400;
  - una plataforma usada no se puede borrar (409), pero sí desactivar; una repetida da 409;
  - el campo viejo del panel de superadmin da 400;
  - un comercio nunca ve ni edita los catálogos de otro.
- **Verificación:** `npx vitest run src/app/api src/app/actions "src/app/(dashboard)/configuracion"`

### T4 — Escritura: ventas, cobros, NC y ND

- **Archivos:** `src/lib/pagos/lineas.ts` (nuevo), `src/lib/services/comprobantes.ts`, `src/app/api/cobros/[id]/route.ts`, `src/lib/comprobantes/acreditar.ts`, `notaCredito.schema.ts` y el esquema de devolución.
- **Qué:** PD3, PD7, PD8 y PD9; la NC y la devolución con tarjeta piden el subtipo.
- **Aceptación:**
  - un medio deshabilitado, o una tarjeta o plataforma ajena o desactivada, rechaza la operación sin escribir nada;
  - dos transferencias de $20.000 quedan como dos `FormaPago` y suman $40.000 en la caja;
  - renombrar una plataforma no cambia los pagos anteriores;
  - una NC en un medio deshabilitado se acepta y una ND no;
  - cobro diferido, cuenta corriente y cierre de caja: los tests actuales de importes no cambian.
- **Verificación:** `npx vitest run src/lib/pagos src/lib/services src/lib/ventas src/lib/comprobantes src/lib/caja src/app/api`

### T5 — Escritura: compras, proveedores, gastos y portal

- **Archivos:**
  - `crearCompra.ts`, `registrarPagoProveedor.ts`, `compra.schema.ts`, `src/app/api/proveedores/cta-cte/route.ts` y `src/app/api/gastos/route.ts`;
  - `src/lib/entregas/{parada,pendientes}.ts`, `src/lib/marketplace/recepcion/{confirmar,pendientes}.ts` y `recepcion.schema.ts`.
- **Qué:** la matriz del plan §5. **Antes de empezar, confirmar que la spec 13 no esté tocando entregas.**
- **Aceptación:**
  - el pago a proveedor guarda el detalle de la tarjeta y rechaza `chequeId`;
  - la recepción rechaza el detalle que hoy descarta;
  - editar solo la descripción de un gasto anterior con tarjeta sin subtipo, o con un medio ya deshabilitado, funciona;
  - una entrega pendiente cobrada con un medio que después se deshabilitó se puede registrar;
  - la tienda puede registrar el pago con el medio que anotó el proveedor.
- **Verificación:** `npx vitest run src/lib/compras src/lib/entregas src/lib/marketplace src/app/api`

### T6 — Configuración: medios, tarjetas y plataformas

- **Archivos:** `MediosHabilitados.tsx` y `CatalogoPagos.tsx` en `src/components/configuracion/ventas/` (nuevos, con tests), `ConfiguracionCaja.tsx`, `src/hooks/useConfiguracion.ts` y `src/hooks/useMediosPago.ts` (nuevo).
- **Qué:** cinco interruptores, los catálogos (agregar, editar, activar o desactivar) y los avisos de PD13 y de Cuenta Corriente.
- **Aceptación:** no se puede apagar el último medio; un medio por defecto deshabilitado muestra el aviso y no se cambia solo; sin `configuracion:set` se ve y no se edita; se ve bien en escritorio y celular.
- **Verificación:** `npx vitest run src/components/configuracion src/hooks`

### T7 — Pantallas de venta y cobro

- **Archivos:** `src/components/pagos/DetallePago.tsx` (nuevo, con test), `VentaFooter.tsx`, `CobrarModal.tsx`, `CuentasCorrientesCRUD.tsx`, `src/store/ventaStore.ts`.
- **Qué:** PD12, PD13 y la pantalla del plan §6.
- **Aceptación:**
  - Efectivo se cobra con los mismos pasos que hoy;
  - Tarjeta no se agrega sin elegir Crédito o Débito;
  - se pueden agregar dos transferencias y quitar una sin afectar la otra;
  - un carrito guardado con tarjeta sin subtipo pide elegirlo antes de confirmar;
  - sin ningún medio elegible, se explica por qué no se puede cobrar.
- **Verificación:** `npx vitest run src/components/ventas src/components/cobros src/components/clientes src/components/pagos src/store`

### T8 — Pantallas de compra, gasto, proveedor y NC

- **Archivos:** `CompraFooter.tsx` y `useCompraStore.ts`, `GastosView.tsx`, `CuentasCorrientesProveedorCRUD.tsx`, `NotaCreditoModal.tsx` y `NotaDebitoModal.tsx`. En el portal, `PagoRecepcion.tsx`, `RegistrarPagoModal.tsx`, `FormularioEntrega.tsx` y `CerrarCarga.tsx`: solo dejan de ofrecer los medios deshabilitados.
- **Aceptación:** las reglas de T7 en compra y gasto; editar un gasto conserva el detalle de cada pago; la NC con tarjeta pide el subtipo; la NC ofrece medios deshabilitados y la ND no.
- **Verificación:** `npx vitest run src/components`

### T9 — Ver el detalle del pago y retirar `PaymentModal`

- **Archivos:** `ComprobanteDetalleScreen.tsx`, `GastoDetalleScreen.tsx`, `TicketImpresion.tsx` y sus consultas; se borran `PaymentModal.tsx` y `PaymentModal.test.tsx`.
- **Qué:** "Tarjeta de crédito · 3 cuotas · Payway", y "Tarjeta (sin especificar)" en los anteriores.
- **Aceptación:** un pago con plataforma renombrada o desactivada muestra el nombre original; ninguna respuesta de la API incluye `NumeroTarjeta`; el reporte y el correo de cierre no cambian; `PaymentModal` no aparece en ninguna búsqueda.
- **Verificación:** `pnpm test`, `npx tsc --noEmit`, `npx eslint src --quiet`

### T10 — E2E

- **Archivos:** `06-caja.spec.ts`, `07-ventas.spec.ts`, `08-compras.spec.ts` y los README de esas fases.
- **Qué:** venta mixta con dos transferencias (una con plataforma) y débito; crédito en tres cuotas; deshabilitar Cheque, comprobar que no se ofrece y volver a habilitarlo; compra y gasto con tarjeta; cierre de caja con los importes correctos.
- **Aceptación:** fases 7, 8, 9 y 14 en verde y después la suite completa. La configuración del comercio de prueba queda como estaba.
- **Verificación:** `npx playwright test e2e/auth/login-completo.spec.ts e2e/journey/ --project=chromium --workers=1`

### T11 — Documentación y cierre

- **Archivos:** `docs/API.md`, `docs/SECURITY.md`, los módulos caja, ventas, compras y configuración, `docs/CHANGELOG.md`, `docs/ROADMAP.md`, `docs/ESTADO_ACTUAL.md`, `Specs/README.md`, `docs/README.md`, `Specs/portal-proveedores/README.md` y la spec.
- **Qué:** cómo se configura, la matriz del plan §5 y el aviso de la migración para el compañero.
- **Aceptación:** SEC-TARJETA-01 queda abierto en el ROADMAP solo con lo que falta: revisar los datos guardados y eliminar la columna `NumeroTarjeta`.
