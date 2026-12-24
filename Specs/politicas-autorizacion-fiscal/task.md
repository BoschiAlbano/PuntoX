# Tareas — SPEC-FISC-005: políticas de autorización fiscal

Spec: [spec.md](spec.md) v1.3.0 · Plan: [plan.md](plan.md)

**Estado:** ✅ Aprobadas por Albano el 24/12/2026. 🟢 Implementadas y cerradas el 24/12/2026.
**Fases E2E afectadas:** 7 Caja (`06-caja.spec.ts`) y 8 Ventas (`07-ventas.spec.ts`).
**Suite completa:** sí, al cierre.
**Migración:** una, `…_politica_autorizacion_fiscal`, solo de agregado. Se aplica con autorización explícita.

## Reglas de ejecución

- Una tarea por vez, con sus tests, validada contra la spec antes de seguir.
- ARCA, siempre simulado.
- No se tocan `serieFiscal.ts`, `recuperacion.ts` ni `facturacion.service.ts`. Si hiciera falta, se frena y se consulta.
- Un solo commit al cerrar la spec, cuando Albano lo pida.

| ID | Tarea | Depende de | Estado |
|---|---|---|---|
| T1 | Spec al día y reglas puras | — | ✅ |
| T2 | Migración | Autorización | ✅ |
| T3 | Configuración: ruta y pantalla | T1, T2 | ✅ |
| T4 | Notas, venta y cobro en el servidor | T1, T2 | ✅ |
| T5 | Interruptor en Nota de Crédito y Nota de Débito | T4 | ✅ |
| T6 | Fechas y seguimiento | T2 | ✅ |
| T7 | E2E | T3 a T6 | ✅ |
| T8 | Documentación y cierre | T7 | ✅ |

---

### T1 — Spec al día y reglas puras

- **Archivos:** `spec.md` (v1.3.0, con historial); `src/lib/facturacion/politicaAutorizacion.ts` y su test (nuevos).
- **Qué:** PD1 a PD5. Pasar a la spec lo aprobado en el plan (PD2, PD3, PD8 y PD12). Herencia y `evaluarElegibilidadAutorizacion()`, sin base ni red.
- **Aceptación:**
  - toda combinación de modalidad, preferencia, sucursal heredada o propia, permiso, operación y factura con o sin CAE da el resultado de la matriz §5.2;
  - venta, cobro, pedido B2B y documento no fiscal nunca son elegibles;
  - sin permiso, el control no se ofrece y se autoriza;
  - `false` sin permiso da 403, aunque además no sea elegible.
- **Verificación:** `npx vitest run src/lib/facturacion/politicaAutorizacion.test.ts`

### T2 — Migración

- **Archivos:** `prisma/schema.prisma`, `prisma/migrations/…_politica_autorizacion_fiscal/migration.sql`.
- **Qué:** plan §5.
- **Aceptación:** el SQL no contiene `DROP`, `UPDATE` ni `DELETE`; no toca los índices parciales de FISC-003; todos los comercios quedan en `AUTOMATICA`; los tests existentes pasan sin cambios.
- **Verificación:** SQL revisado y aplicado con autorización; `npx prisma migrate status`, `npx tsc --noEmit`, `pnpm test`. Reiniciar `next dev` después.

### T3 — Configuración: ruta y pantalla

- **Archivos:** `src/app/api/configuracion/fiscal/politica/route.ts`, `src/lib/validations/politicaAutorizacion.schema.ts`, `src/components/configuracion/PoliticaAutorizacionSettings.tsx` (nuevos), `FiscalTab.tsx`, `src/app/api/permisos-rutas.test.ts` y tests.
- **Aceptación:**
  - el comercio en `DELEGADA_CONTROLADA`, Norte propia y Sur heredada se guardan y se leen bien; volver a heredar limpia lo propio;
  - una sucursal de otro comercio se rechaza y no se guarda nada;
  - sin `configuracion:set` da 403;
  - sin ARCA habilitada, la sección no aparece;
  - la pantalla avisa el orden de fechas y que falta el dictamen `V4`.
- **Verificación:** `npx vitest run src/app/api/configuracion src/components/configuracion src/app/api/permisos-rutas.test.ts`

### T4 — Notas, venta y cobro en el servidor

- **Archivos:** `src/app/api/facturacion/politica-autorizacion/route.ts` (nuevo), `src/app/api/comprobantes/nota-credito/route.ts`, `nota-debito/route.ts`, `src/app/api/comprobantes/route.ts` (POST), `src/app/api/cobros/[id]/route.ts`, sus esquemas, `src/lib/facturacion/respuestaFiscal.ts`, `avisoFiscal.ts`, `src/app/api/permisos-rutas.test.ts` y tests.
- **Qué:** PD4 a PD9. En la NC, la decisión se guarda con `alConfirmar`, que ya corre dentro de la transacción.
- **Aceptación:**
  - postergada: guarda nota, stock, caja y decisión; no llama a ARCA; responde `No` con aviso neutral;
  - si falla el registro de la decisión, no queda nada guardado;
  - 403 y 400 sin nota, stock, caja ni número consumido, en las cuatro operaciones;
  - sin `solicitarArca`, o en `AUTOMATICA`, todo responde igual que hoy y no se guarda ninguna decisión;
  - una falla técnica al autorizar no se registra como postergada;
  - las NC del Portal siguen automáticas.
- **Verificación:** `npx vitest run src/app/api/comprobantes src/app/api/cobros src/app/api/facturacion src/app/api/portal-proveedor src/lib/facturacion src/lib/comprobantes src/lib/entregas`

### T5 — Interruptor en Nota de Crédito y Nota de Débito

- **Archivos:** `src/components/comprobantes/SolicitarArcaSwitch.tsx`, `src/hooks/usePoliticaAutorizacion.ts` (nuevos), `NotaCreditoModal.tsx`, `NotaDebitoModal.tsx` y tests.
- **Aceptación:**
  - Norte lo muestra desmarcado y Sur marcado;
  - en automático, sin permiso, sin ARCA o en una Devolución, no aparece;
  - confirmar desmarcado no pide motivo ni abre otra ventana;
  - si la consulta de la política falla, no se ofrece y se autoriza;
  - si la política cambió, muestra el error y se actualiza sin perder lo cargado.
- **Verificación:** `npx vitest run src/components/comprobantes` y revisión visual.

### T6 — Fechas y seguimiento

- **Archivos:** `src/lib/facturacion/avisoFechaArca.ts` (nuevo), `src/lib/facturacion/lotes.ts`, `src/app/api/facturacion/electronica/[id]/reprocesar/route.ts`, `…/intentos/route.ts`, `HistorialFiscal.tsx`, `ComprobanteDetalleScreen.tsx`, `PrevioLoteModal.tsx` y tests.
- **Qué:** PD10 y PD11, y las fechas de la spec §7.2.
- **Aceptación:**
  - a 5 días se puede autorizar, a 6 no; los días se cuentan en hora Argentina;
  - una nota anterior a la última autorizada de su serie se avisa y no se envía; con la misma fecha, sí;
  - la serie se busca por CUIT, entorno, punto de venta y tipo, sin exponer datos de otro comercio con el mismo CUIT;
  - el pre-resumen del lote ofrece "Fecha nueva" en los dos casos y no acepta una anterior a la última autorizada;
  - ninguna acción cambia la fecha sin que el usuario la elija;
  - corregida la fecha, el historial sigue mostrando la original;
  - una autorización recuperada muestra las dos fechas; si ARCA no informó la suya, dice "Sin dato";
  - el historial distingue postergada por decisión de falla técnica.
- **Verificación:** `npx vitest run src/lib/facturacion src/app/api/facturacion src/components/comprobantes src/app/api/cron`

### T7 — E2E

- **Archivos:** `e2e/journey/06-caja.spec.ts`, `07-ventas.spec.ts`.
- **Aceptación:**
  - las notas se emiten igual que hoy y sin interruptor;
  - forzar `solicitarArca: false` en venta, cobro, NC y ND se rechaza, sin cambios en caja ni stock.
- **Verificación:** fases 7 y 8, y después la suite completa, con autorización y por el puerto 5432.

### T8 — Documentación y cierre

- **Archivos:** `docs/modules/facturacion-afip.md`, `docs/API.md`, `docs/ESTADO_ACTUAL.md`, `docs/TESTING.md`, `docs/ROADMAP.md`, `docs/CHANGELOG.md`, `docs/README.md`, `Specs/README.md` y `Specs/portal-proveedores/README.md`.
- **Qué:** dejar `V1` a `V4` en el ROADMAP como consultas al contador y la regla de PD2.
- **Aceptación:** `pnpm test`, `npx tsc --noEmit`, `npx eslint src --quiet` y `npx next build` sin errores; procesos propios cerrados; commit cuando Albano lo pida.
