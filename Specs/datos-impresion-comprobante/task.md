# Tareas — SPEC-COMP-001: Foto de los datos del comprobante al emitir

Fase 3 de SDD. Spec: [spec.md](spec.md) · Plan: [plan.md](plan.md)

Cada tarea la implementa el agente **implementador**, la cubre el agente de **tests** y la valida el **líder** antes de marcarla (ver [Specs/README.md](../README.md)).

- [x] **Tarea 1: Columna `DatosImpresion`** — ✅ validada y aplicada en la base de desarrollo (03/12/2026)
  - Aceptación: `Comprobante.DatosImpresion Json?` en el schema y migración `AAAAMMDDHHMMSS_datos_impresion` con un solo `ALTER TABLE ... ADD COLUMN "DatosImpresion" JSONB`. Aplicada a la base solo con el OK del usuario.
  - Verificación: `npx prisma validate`, `npx prisma generate`, `npx tsc --noEmit`.
  - Archivos: `prisma/schema.prisma`, `prisma/migrations/…_datos_impresion/migration.sql`.

- [x] **Tarea 2: Módulo `datosImpresion`** — ✅ validada (03/12/2026): 48 tests nuevos en `datosImpresion.test.ts`
  - Aceptación: tipo `DatosImpresion`, `datosImpresionSchema` (Zod), `armarDatosImpresion(db, comprobanteId, tenantId)`, `tomarFotoComprobante(tx, comprobanteId, tenantId)` y `datosImpresionDeComprobante(comprobanteId, tenantId)`. Cubre Consumidor Final, cliente con DNI y con CUIT, presupuesto y remito con cliente, NC y ND con el receptor y la leyenda de la factura, datos del comercio y de la sucursal, y pie. Una foto inválida cae a los datos actuales. `leyendaFiscalDeComprobante()` pasa a usar la misma lógica.
  - Verificación: `npx vitest run src/lib/comprobantes`.
  - Archivos: `src/lib/comprobantes/datosImpresion.ts` (nuevo), `datosImpresion.test.ts` (nuevo), `leyendaFiscal.ts`, `leyendaFiscal.test.ts`.

- [x] **Tarea 3: Foto al crear (R1, R4, Q3)** — ✅ implementación validada (03/12/2026)
  - Aceptación: `createFacturaA/B/C`, `createPresupuesto`, `createRemito`, `createNotaCredito`, `createNotaDebito`, `createCuentaCorrienteCliente` y `registrarPagoCuentaCorriente` toman la foto al final, dentro de la transacción. Si falla, la venta no se guarda.
  - Verificación: `npx vitest run src/lib/services/comprobantes.test.ts src/app/api/comprobantes src/app/api/CtaCteCliente`.
  - Archivos: `src/lib/services/comprobantes.ts`, `comprobantes.test.ts` y los mocks de `nota-credito/route.test.ts`, `nota-debito/route.test.ts` y `CtaCteCliente/route.test.ts` si hace falta.

- [x] **Tarea 4: Foto al autorizar (R2, R3, R9)** — ✅ implementación validada (03/12/2026)
  - Aceptación: los dos caminos de éxito de `autorizarComprobante()` vuelven a tomar la foto; si el comprobante ya tenía CAE, no se toca; si falla, el resultado sigue siendo el éxito de ARCA y se registra el error.
  - Verificación: `npx vitest run src/lib/services/facturacion.service.test.ts`.
  - Archivos: `src/lib/services/facturacion.service.ts`, `facturacion.service.test.ts`.

- [x] **Tarea 5: La API devuelve `datosImpresion`** — ✅ implementación validada (03/12/2026)
  - Aceptación: `POST` y `GET ?id=` de `/api/comprobantes` y `POST /api/cobros/[id]` devuelven `datosImpresion` (con `origen`). `leyendaFiscal` se mantiene por ahora.
  - Verificación: `npx vitest run src/app/api/comprobantes/route.test.ts "src/app/api/cobros/[id]"`.
  - Archivos: `src/app/api/comprobantes/route.ts`, `route.test.ts`, `src/app/api/cobros/[id]/route.ts`, `route.test.ts`.

- [x] **Tarea 6: Ticket y pantallas** — ✅ validada (03/12/2026): 39 tests nuevos (`TicketImpresion` 24, `ComprobanteDetalleScreen` 9, `VentaFooter` 3, `CobrarModal` 3); el cliente sin tipo de documento se imprime como "Doc"
  - Aceptación: `TicketImpresion` imprime comercio, cliente, leyenda, pie y CUIT del QR desde `datosImpresion`; sin él, usa la configuración. `VentaFooter`, `CobrarModal` y `ComprobanteDetalleScreen` lo pasan. La reimpresión muestra el pie configurado (P4) y el cliente de presupuestos y remitos (P5).
  - Verificación: `npx vitest run src/components`, `npx tsc --noEmit`, `npx eslint src --quiet` y prueba manual en `pnpm dev`.
  - Archivos: `TicketImpresion.tsx`, `TicketImpresion.test.ts`, `VentaFooter.tsx`, `CobrarModal.tsx`, `ComprobanteDetalleScreen.tsx`.

- [x] **Tarea 7: Limpieza y documentación** — ✅ validada (03/12/2026): sin `leyendaFiscal` suelto; `leyendaFiscal.ts` y su test borrados; suite 1156/1156 en 196 archivos, `tsc` y ESLint limpios (1158 después de mover la leyenda al final del ticket, pedido aparte del usuario). E2E fases 0–13: 152 pasaron, 1 salteado. Probado a mano por el usuario: la reimpresión conserva el cliente de la emisión. Falta la prueba en homologación de ARCA
  - Aceptación: sin `leyendaFiscal` suelto en las respuestas ni en las pantallas; `docs/modules/ventas.md`, `docs/modules/facturacion-afip.md`, `docs/API.md` y `docs/CHANGELOG.md` actualizados; ítem del ROADMAP cerrado; esta spec en estado implementado.
  - Verificación: `pnpm test`, `npx tsc --noEmit`, `npx eslint src --quiet`, `pnpm test:e2e` y prueba en homologación.
  - Archivos: rutas y pantallas que todavía usen `leyendaFiscal`, y documentación.
