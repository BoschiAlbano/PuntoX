# 🗺️ Roadmap — PuntoX

**Actualizado:** 10 de diciembre de 2026

Solo lo que **falta**, en orden de prioridad. Lo terminado pasa a [CHANGELOG.md](CHANGELOG.md) con su fecha; el estado general está en [ESTADO_ACTUAL.md](ESTADO_ACTUAL.md).

**Punto de partida:** todo lo construido está terminado y probado (1158/1158 unitarios, E2E fases 0–13 en verde, `tsc` y ESLint sin errores al 03/12/2026).

---

## 🔴 1. Antes de salir a producción

- [ ] **A verificar con el contador: IVA contenido en el ticket** (Ley 27.743 de transparencia fiscal al consumidor). Hoy el ticket a consumidor final no lo informa. De paso, si el ticket tiene que mostrar la condición IVA del comercio, Ingresos Brutos y el inicio de actividades (hoy no los imprime; [SPEC-COMP-001](../Specs/datos-impresion-comprobante/spec.md) Q2).
- [ ] **Definir límites y precios de cada plan.** Hoy son de ejemplo: $25.000 / $40.000 / $60.000; el Intermedio tiene 1 sucursal a propósito. Ver [modules/saas-planes.md](modules/saas-planes.md).
- [ ] **Probar en homologación de ARCA** lo que queda (el resto se probó el 03/12/2026, ver [CHANGELOG](CHANGELOG.md)):
  - una factura del modo "puesto de caja separado" cobrada **otro día** que el de emisión;
  - una Nota de Crédito y una de Débito A sobre una factura autorizada ([archivo/nota-credito-afip.md](archivo/nota-credito-afip.md): falta confirmar el `Cuit` de `CbtesAsoc`).
- [ ] Agregar las redes reales (X, Instagram, LinkedIn) a la metadata y al JSON-LD de la landing cuando existan.

## 🔴 2. Seguridad — decisiones pendientes

Por el incidente del 26/11/2026 ([SECURITY.md](SECURITY.md#3-incidente-del-26112026)):

- [ ] Pedir a los usuarios que cambien su contraseña (los hashes pudieron copiarse).
- [ ] Evaluar el aviso a los titulares de datos (Ley 25.326) si la base contiene datos reales de clientes.

Menores:

- [ ] Decidir qué hacer con los modelos sin uso `TokenCsrf` y `Codigo2FA`: borrarlos en una migración o implementar CSRF y códigos de respaldo del 2FA.
- [ ] Reemplazar `X-XSS-Protection` (ignorado por los navegadores) por una `Content-Security-Policy`.
- [ ] **SEC-TARJETA-01 (P0; owner: responsable SDD de Seguridad):** inventariar writers, schemas, respuestas, serialización, logs, tickets, emails e informes; impedir capturar/almacenar/exponer PAN completo, CVV, PIN, track data y credenciales; definir campos permitidos y criterio de cierre con evidencia. Evaluar `NumeroTarjeta` en una tarea coordinada. No asumir datos sensibles históricos ni inspeccionarlos/borrarlos sin autorización separada. Independiente de SPEC-PAGO-001.

## 🟠 2b. Pendientes de la auditoría correctiva

Lo verificado y no corregido por [SPEC-COR-001](../Specs/correcciones-auditoria/spec.md) (§3). Detalle en la [auditoría](Propuestas-Bugs/AUDITORIA-CORRECTIVA-PUNTOX.md).

- [ ] **Límite de cuenta corriente (CTA-02):** el cobro diferido compara cada pago con `MontoMaximoCtaCte` sin restar la deuda actual, y la venta no controla el límite. Va con el saldo unificado de SPEC-CTA-001.
- [ ] **Revocación de permisos y sesión (SEC-06/07/08):** un permiso quitado sigue valiendo hasta que se renueva el JWT; `checkActiveSession` no lo usa ninguna ruta (el cierre de sesión forzado no corta la API); las caches de auth son por instancia. Decisión de producto.
- [ ] **Dashboard sin permiso específico (SEC-16):** decidir qué roles ven datos financieros.
- [ ] **Serialización de emisiones fiscales:** dos autorizaciones simultáneas del mismo comprobante. Necesita base aislada y ARCA simulado.
- [ ] **Caja (CAJ-04, SEC-15 en el cierre):** los pendientes que bloquean el cierre no filtran por sucursal (SPEC-CAJA-001 D6), y el cierre con `?sucursalId=` sin acceso cae a sucursal nula. (CAJ-05, la caja de cada operación, quedó resuelta con SPEC-VENT-001.)
- [ ] **CTA-PAY-01 (owner CTA/VENT):** `crearVenta` debe validar `ActivarCtaCte`; cobro diferido debe validar deuda previa antes de aceptar pago. Asignar a tareas concretas de SPEC-CTA-001/SPEC-VENT-001 coordinadas por su Líder SDD; mantener deuda, imputación y límites bajo CTA.
- [ ] **CTA-PAY-02 (owner CTA):** rechazar `TipoPago=4` en Recibo tipo 7 que paga deuda antes de escribir; distinguir Cuenta Corriente de dinero recibido. Criterio: la operación no crea cobro financiero duplicado.
- [ ] **CAJA-PAY-01 (owner CAJA T11, coordinación CTA):** `GastosView` no debe aceptar Cuenta Corriente sin acreedor y contrato de deuda válido. No clasificar deuda como salida monetaria.
- [ ] **ANL-PAY-01 (owner Analytics):** corregir Cuenta Corriente incluida como cobranza, deuda real cobrada, NC en períodos sin ventas, conteos de operaciones/líneas/importes, ganancia vs efectivo, fechas/sucursal y reporte por medio. Cerrar con consultas/DTO identificados y casos reconciliados por `FormaPago.Id`, sin doble conteo. No crear una spec integral ni bloquear el núcleo de Caja.
- [ ] **Restos de SPEC-VENT-001:** abrir caja sin `?sucursalId=` todavía crea una caja sin sucursal, que `buscarCajaAbierta()` no encuentra (el front siempre la manda); el número del pago a proveedores se pide con sucursal `null`; `POST /api/CtaCteCliente` todavía lee la sesión de Supabase.
- [ ] **Rarezas de E9 (SPEC-VENT-001):** el cliente inexistente en `crearVenta()` se lanza como `Error` común (responde 500); `crearCompra()` lee la `Configuracion` y no la usa (`ActualizaCostoDesdeCompra`, `ModificaPrecioVentaDesdeCompra`; COM-01); el control "No tienes una caja abierta para realizar cobros en cuenta corriente" de la venta es inalcanzable.
- [ ] **FE sintética del reproceso masivo (SPEC-FISC-003, owner fiscal):** retirar creación de `RECHAZADO` sintético `DocTipo=99` del reproceso masivo, revisar reprocess individual/`facturacion.service`/`arca.service`/CajaActual/ventas/cobros/NC/ND/FISC-004 y conservar evidencia histórica. Es gate productivo de COMPARTIDA/POR_USUARIO mientras una ruta insegura siga generando sintéticos.
- [ ] **Sin verificar:** importes calculados en el navegador (DEC-02), alícuotas de IVA distintas de 21 y 10,5 (NC-03), flags de compra (COM-01), reversión de compras manuales (COM-02), borrado de comercio (ADM-01).

## 🟠 2b. Pendientes de la auditoría correctiva

Lo verificado y no corregido por [SPEC-COR-001](../Specs/correcciones-auditoria/spec.md) (§3). Detalle en la [auditoría](Propuestas-Bugs/AUDITORIA-CORRECTIVA-PUNTOX.md).

- [ ] **Límite de cuenta corriente (CTA-02):** el cobro diferido compara cada pago con `MontoMaximoCtaCte` sin restar la deuda actual, y la venta no controla el límite. Va con el saldo unificado de SPEC-CTA-001.
- [ ] **Revocación de permisos y sesión (SEC-06/07/08):** un permiso quitado sigue valiendo hasta que se renueva el JWT; `checkActiveSession` no lo usa ninguna ruta (el cierre de sesión forzado no corta la API); las caches de auth son por instancia. Decisión de producto.
- [ ] **Dashboard sin permiso específico (SEC-16):** decidir qué roles ven datos financieros.
- [ ] **Serialización de emisiones fiscales:** dos autorizaciones simultáneas del mismo comprobante. Necesita base aislada y ARCA simulado.
- [ ] **Caja (CAJ-04, SEC-15 en el cierre):** los pendientes que bloquean el cierre no filtran por sucursal (SPEC-CAJA-001 D6), y el cierre con `?sucursalId=` sin acceso cae a sucursal nula. (CAJ-05, la caja de cada operación, quedó resuelta con SPEC-VENT-001.)
- [ ] **Restos de SPEC-VENT-001:** abrir caja sin `?sucursalId=` todavía crea una caja sin sucursal, que `buscarCajaAbierta()` no encuentra (el front siempre la manda); el número del pago a proveedores se pide con sucursal `null`; `POST /api/CtaCteCliente` todavía lee la sesión de Supabase.
- [ ] **Rarezas de E9 (SPEC-VENT-001):** el cliente inexistente en `crearVenta()` se lanza como `Error` común (responde 500); `crearCompra()` lee la `Configuracion` y no la usa (`ActualizaCostoDesdeCompra`, `ModificaPrecioVentaDesdeCompra`; COM-01); el control "No tienes una caja abierta para realizar cobros en cuenta corriente" de la venta es inalcanzable.
- [ ] **FE sintética del reproceso masivo:** la FE RECHAZADA que se crea al final del lote usa el punto de venta legacy de `Configuracion`.
- [ ] **Sin verificar:** importes calculados en el navegador (DEC-02), alícuotas de IVA distintas de 21 y 10,5 (NC-03), flags de compra (COM-01), reversión de compras manuales (COM-02), borrado de comercio (ADM-01).

## 🟡 3. Funcionalidades nuevas

- [ ] **Portal de Proveedores & Marketplace B2B** — 22 specs SDD aprobadas, sin código ([mapa en Specs/portal-proveedores/](../Specs/portal-proveedores/README.md)). El borrador de origen está en [archivo/](archivo/portal-proveedores-marketplace.md).
- [ ] Notificaciones de pedidos B2B — después del Portal de Proveedores.
- [ ] **Núcleo transversal de cajas — SPEC-CAJA-001 v2 (26) y SPEC-CAJA-002 (27)**: alcance funcional aprobado; consolidación documental pendiente de aprobación humana. Para todo tenant PuntoX, sin depender del Portal ni `Tenant.Tipo`. CAJA-001 plan/task están preparados, pero T03 es NO-GO hasta decisión conjunta de unicidad (advisory locks vs índices parciales vs restricciones estándar con columnas auxiliares) entre Albano y Líder SDD, reconciliada con SPEC-COR-001 D5. Orden: CAJA-001 antes de CAJA-002. Gate productivo FISC-003 para COMPARTIDA/POR_USUARIO; desarrollo DEV no equivale a habilitación productiva. No migraciones ni producción en esta fase documental.
- [ ] **SPEC-PAGO-001 — Gestión de medios, plataformas y canales:** núcleo transversal; D01–D09/P01–P07 aprobadas, documento v0.3.0 consolidado para aprobación humana, sin plan/task ni implementación. Tras aprobación, preparar diseño técnico/plan antes de implementar. SEC-TARJETA-01 P0 es backlog separado de Seguridad.
- [ ] **SPEC-FISC-003/004/005 — núcleo fiscal transversal:** borradores consolidados para aprobación humana, sin planes/tareas/código. FISC-003 gate obligatorio antes de producción para modalidades de Caja; FISC-004/005 no son bloqueantes de Caja. `V1..V4` de FISC-005 siguen pendientes de validación contable; preservar modo AUTOMATICA por defecto y no inferir autorización legal desde ventanas WSFEv1.
- [ ] Elegir la hora del resumen diario por comercio — **postergado hasta pasar a Vercel Pro** (cron cada hora). Idea: campo `HoraResumenDiario` en Configuración y un cron horario que procese los comercios cuya hora ya llegó (el resumen ya evita duplicados por fecha).

## 🟢 4. Calidad de código

- [ ] **ESLint — warnings**: ~1100, mayormente `any` y variables sin usar.
- [ ] **E2E del panel del superadmin** (`e2e/journey/00-admin-panel.spec.ts`, checklist en `e2e/journey/README-fase-00.md`): opcional, nunca se escribió. Hoy solo el `globalSetup` pasa por el panel.
- [ ] **`pnpm check-env` desactualizado**: `scripts/check-env.js` controla variables de NextAuth que ya no se usan y no las reales (`NEXT_PUBLIC_SUPABASE_*`, `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`, `RESEND_API_KEY`, `AFIP_ENCRYPTION_KEY`). No hay `.env.example` (ver la lista en el [README](../README.md#variables-de-entorno)).
- [ ] **Fallback de comercio en el cliente**: `resolveTenantId` en `src/components/auth/sessionProvider.tsx` usa `NEXT_PUBLIC_TENANT_ID` / `DEFAULT_TENANT_ID` si la sesión no trae comercio, contra la regla de [AGENTS.md](../AGENTS.md). El servidor no lo usa (toma el comercio de `app_metadata`), pero conviene quitarlo.
- [ ] Refactor de pantallas largas: ventas, empleados, configuración.
- [ ] Optimización de consultas (N+1, índices faltantes).

## ⚪ 5. Infraestructura (backlog)

- [ ] Monitoreo con Sentry.
- [ ] Logging estructurado.
- [ ] Caché distribuido (Redis / Upstash).
- [ ] Documentación de la API interactiva (OpenAPI / Swagger). Mientras tanto: [API.md](API.md).

---

## Descartado

| Qué | Cuándo | Por qué |
|---|---|---|
| Factura E / Factura M (ARCA) | 30/11/2026 | No se implementa en el sistema. |
| Desbloqueo automático tras N minutos | 27/11/2026 | El bloqueo queda hasta que un administrador lo levanta; con el login del lado del servidor ya no se pueden bloquear cuentas ajenas. |
| Cambio de email del usuario | nov. 2026 | La app no permite cambiar el email. |
| Enviar factura o estado de cuenta por email al cliente final | nov. 2026 | Descartado por ahora. |
| Reset de tienda "desde una fecha" | 27/11/2026 | Por ahora el reset borra todos los movimientos, sin corte por fecha. |

## Decisiones vigentes

- **Dashboard visible para todos los usuarios** (27/11/2026): `/api/dashboard/*` queda solo con sesión; cualquier empleado ve el resumen de su sucursal.
- **Suscripción**: solo avisos hasta el vencimiento, 7 días de gracia y después bloqueo total. Los pagos se arreglan por fuera (sin pasarela) y el superadmin renueva.
- **Portal de Proveedores**: no se empieza hasta que el resto esté terminado y probado (cumplido al 02/12/2026).
