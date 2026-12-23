# Tareas — SPEC-CAJA-001 v2: núcleo transversal de caja

Fase 3 SDD. Spec: [spec.md](spec.md) · Plan técnico: [plan.md](plan.md), aprobado junto con estas tareas el 10/12/2026.

**Estado:** ✅ **APROBADA por Albano el 10/12/2026**, con las correcciones de la revisión: locks compartidos de autorización, CAJA-4 por sucursal en todo el paquete, T05C pasa a SPEC-PAGO-001 y T18 prueba conflictos de lock (no de índice único).
**Dictamen:** implementación habilitada en DEV desde T01. La migración T03 se aplica sólo en DEV aislado, con el entorno validado por el líder. SPEC-CAJA-002 queda fuera de estas tareas; el modelo/contrato debe ser compatible con `POR_USUARIO`, pero ninguna tarea activa esa modalidad. Unicidad decidida por Albano el 10/12/2026: locks de Postgres, igual que SPEC-COR-001 D5; T03 ya no está bloqueada por eso.

**Fases E2E afectadas:** fases SDD 7 Caja (`06-caja.spec.ts`), 8 Ventas (`07-ventas.spec.ts`), 9 Compras (`08-compras.spec.ts`), 10 Empleados y Roles (`09-empleados-roles.spec.ts`), 11 Sucursales (`10-sucursales.spec.ts`); fase 12 Analytics (`11-analiticas.spec.ts`) si el resumen/datos consumidos cambian. Los números corresponden al índice de Specs/README, no al ordinal del nombre del archivo.
**Suite completa:** sí, obligatoria al cierre. Incluye setup 0 y fases 1–13 (14 fases totales), Chromium, un worker; afecta Prisma, permisos y multi-sucursal. Confirmar política de datos/reset antes de ejecutar; preservar datos DEV persistentes.

## Reglas de ejecución

- El Líder SDD asigna una sola tarea por Implementador y fija ownership de archivos. Nunca dos personas/agentes editan un mismo archivo simultáneamente.
- Tareas 1–2 son caracterización/validación antes de tocar producción. El líder valida el contrato de SPEC-COR-001 y SPEC-VENT-001, sin reabrir ni modificar esas specs.
- La modalidad `ModalidadCaja` contiene los tres valores aprobados; la etapa 1 expone y permite sólo `TURNO_UNICO` y `COMPARTIDA`. No implementar `POR_USUARIO`, cajas múltiples por sucursal, monitor multicaja ni consolidados. Mantener CAJA-4 (una caja propia abierta por usuario en cada sucursal, spec 2.2.0) para responsables de apertura.
- Todas las escrituras financieras y pendientes coordinan con el lock de sucursal dentro de su transacción. Ningún selector ejecutado antes de `$transaction` basta para autorizar una escritura.
- ARCA nunca se llama dentro de la transacción ni se reintenta automáticamente. Una llamada fiscal incierta conserva el mecanismo pendiente/recuperación de SPEC-COR-001.
- Para cada tarea, Tests añade/corrige pruebas de aceptación sin tocar producción. El líder revisa diff, invariantes financieras, aislamiento tenant/sucursal, errores y datos antes de marcarla.
- Verificaciones de Vitest/TypeScript/ESLint son pasos futuros de implementación; esta tarea documental no ejecutó pruebas. Migración y E2E real requieren revalidar aislamiento DEV, puertos, tenant 2, sucursales, integraciones productivas apagadas y política de datos/reset.

## Matriz de propiedad y paralelismo

| Bloque | Propietario propuesto | Dependencia/solapamiento |
|---|---|---|
| Modelo, locks, permisos backend, resolver, writers, cierre y reconciliación | Implementador asignado; el Líder SDD integra y valida | Secuencial por contratos. Una sola persona modifica Prisma/migración. |
| UI de configuración tenant/sucursal | Implementador asignado a componentes | Puede avanzar tras T04–T05B y con API congelada; ownership sólo de los componentes listados. |
| UI de roles, caja actual e historial | Implementador asignado a componentes | Después de contratos T03/T06/T07/T12; no toca permisos, rutas, hooks financieros ni schema salvo asignación expresa. |
| Pruebas unitarias/API/componentes | Agente de Pruebas, con aceptación del Líder SDD | Se encadenan después de cada tarea; no modifica producción para acomodar caracterización. |
| PostgreSQL DEV, migración, concurrencia, E2E final | Implementador asignado bajo aprobación del Líder SDD; ejecución serial | Sólo tras gates y aprobación aplicable. Nunca simultáneo con otro uso de la base, una migración o suites E2E. |
| Documentación y cierre | Agente de Documentación; validación del Líder SDD | Después de integración; no modificar SPEC-PROV-002 sin coordinación de su responsable. |
| Auditoría independiente | Auditor independiente coordinado por el usuario | Revisa los puntos de control sin editar en paralelo archivos asignados al Implementador. |

Coordinación SDD económica: el Líder SDD ajusta secuencia y delegación a la política vigente del equipo. Codex, Claude, Antigravity u otras herramientas son medios opcionales, no propietarios ni roles exclusivos; la auditoría externa se coordina por el usuario. T15/T16 visual puede asignarse a cualquier Implementador después de congelar DTOs. E2E y migración se ejecutan de forma serial; nunca se editan archivos compartidos simultáneamente.

| ID | Tarea | Dependencia principal |
|---|---|---|
| CAJA-001-T01 | Caracterizar locks y operación financiera actual | — |
| CAJA-001-T02 | Caracterizar permisos, gastos, settings y cierre | T01 |
| CAJA-001-T03 | Modelo Prisma y migración aditiva | T01–T02 |
| CAJA-001-T04 | Permisos de supervisión y autorización efectiva | T03 |
| CAJA-001-T05 | Configuración general por tenant | T03–T04 |
| CAJA-001-T05B | Modalidad propia/heredada y estado de sucursal | T05 |
| ~~CAJA-001-T05C~~ | ~~Normalización de preferencias de medio de pago~~ → pasó a SPEC-PAGO-001 (10/12/2026) | — |
| CAJA-001-T06 | Resolver común, locks y apertura | T03–T05, T05B |
| CAJA-001-T07 | Venta/POS y compatibilidad ARCA | T06 |
| CAJA-001-T08 | Compra y pago a proveedor | T06 |
| CAJA-001-T09 | Cobros y pagos de cuenta corriente | T07–T08 |
| CAJA-001-T10 | Notas de crédito/débito | T06–T07 |
| CAJA-001-T10B | Cobro de venta diferida | T07 |
| CAJA-001-T11 | Autoría y mutaciones de gastos | T03, T06 |
| CAJA-001-T13 | Clasificador y agregado financiero | T07–T11 + T10B |
| CAJA-001-T12 | Pendientes, arqueo y cierre atómico | T03–T11 + T10B + T13 |
| CAJA-001-T14 | Permisos en superficies y ciclo de sesión | T04, T06, T12–T13 |
| CAJA-001-T15 | UI de configuración y roles | T04–T05 + T05B |
| CAJA-001-T16 | UI de Caja e historial | T12–T14 |
| CAJA-001-T17 | Reporte imprimible y correo | T12–T13 |
| CAJA-001-T18 | Concurrencia y gate financiero/fiscal PostgreSQL DEV | T01–T17 |
| CAJA-001-T19 | E2E focales y suite completa | T01–T18 |
| CAJA-001-T20 | Índices e historial de Specs | T01–T19 |
| CAJA-001-T21 | Documentación de endpoints y módulo | T01–T20 |

---

## Paso 1 — Caracterizar y validar contratos

### Tarea 1 — Fijar el comportamiento financiero y locks actuales

> ✅ **Validada (10/12/2026):** +127 tests de caracterización en `lock`, `buscarCajaAbierta`, `api/caja`, `crearVenta` y `crearCompra` (46 marcados como comportamiento que cambia). Locks transaccionales; la venta confirma antes de ARCA; ningún writer resuelve la caja dentro de la transacción. Detalle en [caracterizacion.md](caracterizacion.md). Suite 2749/2749.

- **Objetivo:** caracterizar la base que SPEC-CAJA-001 ampliará y comprobar los contratos ya implementados por SPEC-COR-001/SPEC-VENT-001.
- **Requisitos:** CAJA-1 a CAJA-8; SPEC-COR-001 D5/D9 y R4/R5; SPEC-VENT-001 D4/D8 y R2/R3.
- **Dependencias:** ninguna. Debe completarse antes de cambiar producción.
- **Archivos:** `src/lib/db/lock.test.ts`, `src/lib/caja/buscarCajaAbierta.test.ts`, `src/app/api/caja/route.test.ts`, `src/lib/ventas/crearVenta.test.ts`, `src/lib/compras/crearCompra.test.ts`.
- **Criterios de aceptación:** deja fijados los comportamientos actuales de transacción, helper, lock advisory, cash totals/DetalleCaja, fondos iniciales, cierre condicional, pago mixto, ARCA fuera de tx y consulta de movimientos truncada a 50; señala qué pruebas actuales no representan requisitos nuevos. Sin cambios de producción ni cambios a las pruebas de caracterización luego de esta tarea, salvo autorización del líder por contradicción con la spec.
- **Pruebas/comandos:** `npx vitest run src/lib/db/lock.test.ts src/lib/caja/buscarCajaAbierta.test.ts src/app/api/caja/route.test.ts src/lib/ventas/crearVenta.test.ts src/lib/compras/crearCompra.test.ts`.
- **Restricciones:** no ejecutar PostgreSQL, ARCA, E2E, seeds ni migraciones en esta caracterización.
- **Validación del líder:** confirmar que locks son transaccionales; la venta confirma DB antes de ARCA; la compra/venta, cobros y pendientes tienen una transacción identificable; listar writers sin resolver o transacción.

### Tarea 2 — Caracterizar permisos, settings, gastos y cierre fiscal/comercial

> ✅ **Validada (10/12/2026):** +73 tests en `gastos`, `CtaCteCliente`, `proveedores/cta-cte`, `cobros/[id]` y `comprobantes`, más el inventario de writers, revocadores, fuentes de `FormaPago.Id`, ganancia y resumen del día en [caracterizacion.md](caracterizacion.md) (16 hallazgos asignados a tareas). El control de pendientes no usa el estado fiscal. Suite 2749/2749.

- **Objetivo:** validar los contratos actuales y fallas que deben cambiar por aceptación aprobada.
- **Requisitos:** CAJA-2 a CAJA-8, pagos mixtos, cierre ajeno prohibido, diferencia con motivo, pendings por sucursal y autorización fiscal separada de cobro.
- **Dependencias:** T1.
- **Archivos:** inspección de `prisma/schema.prisma`, `src/lib/constants/comprobantes.ts`, `src/lib/caja/ganancias.ts`, `src/lib/utils/rangoFechas.ts`, `src/hooks/useCaja.ts`, `src/app/(dashboard)/dashboard/page.tsx`; pruebas actuales `src/app/api/gastos/route.test.ts`, `src/app/api/CtaCteCliente/route.post.test.ts`, `src/app/api/proveedores/cta-cte/route.test.ts`, `src/app/api/cobros/[id]/route.test.ts`, `src/app/api/comprobantes/route.test.ts`; revocaciones y pruebas `src/app/api/empleados/route.ts` + test, `src/app/api/roles/route.ts` + test, `src/app/api/sucursales/route.ts` + test, `src/app/api/sucursales/[id]/route.ts` + test.
- **Criterios de aceptación:** documenta pago por cuenta corriente vs factura diferida; `Comprobante_Factura.Estado` vs `FacturaElectronica.Estado`; autoría ausente de gastos históricos; edición/baja condicional de gasto; operación con sucursal; mensajes/códigos actuales; resume el día con el helper de hora Argentina y alcance tenant/sucursal; e identifica exhaustivamente los endpoints que revocan usuario, rol, permiso o acceso a sucursal y cómo serializarlos con una escritura financiera. Mapea cada escritor financiero y cada fuente de `FormaPago.Id`. Revisa consumidor/semántica de Ganancia. Los casos de caracterización describen el estado actual, sin hacerlos pasar mediante producción nueva.
- **Pruebas/comandos:** `npx vitest run src/app/api/gastos/route.test.ts src/app/api/CtaCteCliente/route.post.test.ts src/app/api/proveedores/cta-cte/route.test.ts src/app/api/cobros/[id]/route.test.ts src/app/api/comprobantes/route.test.ts`.
- **Restricciones:** no tocar endpoints de producción ni SPEC-PROV-002.
- **Validación del líder:** asegurar que el clasificador de pendientes no usa el estado fiscal para bloquear cobros y que los datos de cuenta corriente se distinguen del diferido.

---

## Paso 2 — Contratos de datos, permiso y sesión

### Tarea 3 — Modelo Prisma y migración aditiva

> ✅ **Implementada (10/12/2026), migración SIN aplicar:** schema +41 líneas (enums `ModalidadCaja`/`TipoCierreCaja`, campos de Configuracion/Sucursal/Caja/Gasto, índices) y `prisma/migrations/20261210120000_caja_nucleo_transversal/migration.sql` con preflight (`RAISE EXCEPTION` ante caja abierta sin sucursal, dos abiertas por sucursal o CAJA-4 por sucursal) y los 3 CHECK del arqueo. SQL generado con `prisma migrate diff` entre schemas, sin base (el repo no tiene `.env`); sin drift. Cliente regenerado; `tsc`/ESLint OK. **Aplicada (11/12/2026)** con `prisma migrate deploy` en la base de prueba (Supabase del deploy de Vercel, confirmada como no productiva por Albano), con su autorización; preflight sin errores, `migrate status` al día y cliente regenerado.

- **Objetivo:** definir el contrato persistente común extensible a las tres modalidades y cierres históricos íntegros.
- **Requisitos:** modalidad tenant/sucursal/sesión, responsables, actor de cierre, autoría de gasto, efectivo contado/esperado/diferencia, motivos, tipo de cierre y snapshot histórico.
- **Dependencias:** T1–T2 aprobadas; antes de T4 en adelante.
- **Archivos:** `prisma/schema.prisma`, un archivo nuevo `prisma/migrations/<timestamp>_caja_nucleo_transversal/migration.sql`; `prisma/generated/` no se edita manualmente.
- **Contrato:** enum `ModalidadCaja = TURNO_UNICO | COMPARTIDA | POR_USUARIO`; etapa 1 sólo persiste y expone las dos primeras. `Configuracion.ModalidadCajaPredeterminada` default TURNO_UNICO; `Sucursal.ModalidadCaja` nullable (null hereda); `Caja.ModalidadCaja` snapshot default TURNO_UNICO; `Gasto.UsuarioId` nullable/FK opcional con `onDelete: SetNull`; `MontoCierre` existente continúa como contado; aditivos de Caja `EfectivoEsperadoCierre`, `DiferenciaCierre`, `MotivoDiferencia`, `TipoCierre`, `MotivoCierreExcepcional`, `ResumenFinancieroCierre Json?`, `VersionResumenCierre`. El JSON v1 guarda filas agrupadas `{ usuarioId, usuarioNombre, tipoPago, direccion, monto }`, usando strings para importes Decimal; no duplica totales. Mantener `UsuarioAperturaId`/`UsuarioCierreId`; tipos monetarios Decimal(18,2); índices compuestos del plan.
- **Criterios de aceptación:** defaults/enum/FKs/índices corresponden al plan; sin índices únicos parciales ni columnas auxiliares: la unicidad la dan los locks de Postgres (decisión del 10/12/2026, igual que SPEC-COR-001 D5). No `CajaCompartida`, no duplicar MontoCierre/usuario; migración no atribuye gasto histórico ni crea arqueos de cierres previos. Cajas históricas reciben modalidad TURNO_UNICO; snapshot/arqueo histórico siguen null. Preflight aborta ante caja abierta sin sucursal, duplicado CAJA-4 o más de una TURNO_UNICO/COMPARTIDA abierta por sucursal. Luego de aprobación separada de plan/tareas y ambiente DEV, ejecutar migración temprana, inspeccionar SQL/CHECKs/índices y regeneración del cliente; documentar backup y recuperación sin rollback destructivo.
- **Pruebas/comandos:** flujo futuro T03: `npx prisma migrate dev --create-only` para generar y revisar SQL, `pnpm prisma:migrate` para aplicar una vez en DEV autorizado, `pnpm prisma:generate` para regenerar Prisma Client, `npx prisma validate`; sin ejecutar comandos Prisma durante esta planificación.
- **Restricciones:** T03 puede aplicar la migración únicamente en DEV aislado, después de aprobación explícita de estas tareas, aprobación del plan de migración y validación del entorno; no en esta fase de revisión documental ni contra producción. No editar `prisma/generated/` manualmente.
- **Validación del líder:** revisar versiones instaladas y lockfile, schema/SQL, que no haya índices parciales, `migrate diff`, objetos existentes, preflight, regeneración del cliente y nullability con base vacía/datos legacy simulados antes de autorizar DEV. La migración T03 es temprana; T18 no la recrea ni reaplica.

### Tarea 4 — Permisos de supervisión y autorización efectiva de caja

> ✅ **Implementada (10/12/2026):** módulo `caja_supervision` en el catálogo (sin asignarlo a roles); `bloquearClaveCompartida()`; `src/lib/caja/autorizacionCaja.ts` (locks compartidos `auth-usuario` → `auth-rol` ascendentes, relectura desde la DB, capacidades `consultarCaja`/`operarCaja`/`supervisarConsulta`/`cierreExcepcional`, ADMINISTRADOR y SUPERADMIN con todas); PATCH/DELETE de roles con `auth-rol` exclusivo y el control de usuarios asignados dentro de la transacción. Sucursal inactiva: no se opera, pero se consulta y admite cierre excepcional (plan §Ciclo de vida). **Revocadores de empleados y sucursales: T14/T05B.**

- **Objetivo:** implementar `caja_supervision` con niveles no ambiguos y verificación backend fresca y acotada al núcleo de Caja.
- **Requisitos:** V5–V6, permisos tenant/sucursal, ADMINISTRADOR, SUPERADMIN, revocaciones y usuarios deshabilitados.
- **Dependencias:** T3; no paralela con otro cambio del catálogo/roles.
- **Archivos:** `src/lib/constants/permissions.ts`, `src/lib/caja/autorizacionCaja.ts` (nuevo), `src/lib/caja/autorizacionCaja.test.ts` (nuevo), `src/app/api/roles/route.ts`, `src/app/api/permisos-rutas.test.ts`.
- **Criterios de aceptación:** page sólo navegación; lectura requiere page+get; excepcional page+get+set; `set` no habilita escritura general; operación requiere `caja:set` + permiso de dominio; ADMINISTRADOR sólo su tenant; ADMINISTRADOR y SUPERADMIN con supervisión completa (consulta y cierre excepcional) sin asignación de rol (spec 2.2.0); permisos y sucursal se revalidan dentro de la transacción sin autoridad de cachés/JWT. Writer y rutas de revocación de usuario/acceso/rol comparten el lock de autorización y orden global; carreras se serializan: revocación confirmada precede a nuevas operaciones, una operación ya serializada termina antes de que la revocación responda. Si cualquier ruta de revocación queda fuera del protocolo, tarea no pasa. No se asignan permisos supervisor por migración.
- **Pruebas/comandos:** `npx vitest run src/app/api/permisos-rutas.test.ts src/app/api/roles src/lib/caja/autorizacionCaja.test.ts`.
- **Restricciones:** no refactor global de `getAuthContext`, roles ni auth.
- **Validación del líder:** auditar rutas sensibles y acceso por rol/sucursal con casos permitidos y denegados antes de habilitar UI.

### Tarea 5 — Configuración general por tenant y sucursal

> ✅ **Implementada (10/12/2026):** `src/lib/caja/configuracionModalidad.ts` (fila canónica, modalidad efectiva propia/heredada, cambio con `caja-config` → cajas de sucursales herederas ascendentes y 409 con la lista); `GET/PUT /api/configuracion` con `modalidadCajaPredeterminada` y `modalidadCajaPredeterminadaDisponible`; `POR_USUARIO` da 400 en etapa 1; preferencias de medio y `PuestoCajaSeparado` sin cambios.

- **Objetivo:** administrar la modalidad predeterminada por tenant, serializada frente a aperturas.
- **Requisitos:** modalidad por tenant/sucursal, TURNO_UNICO predeterminado, transversalidad, exclusión de Tenant.Tipo y Portal.
- **Dependencias:** T3–T4; la API se integra con cualquier cambio coincidente de SPEC-PROV-002.
- **Archivos:** `src/app/api/configuracion/route.ts`, `src/app/api/configuracion/route.test.ts`, `src/lib/caja/configuracionModalidad.ts` (nuevo), `src/lib/caja/configuracionModalidad.test.ts` (nuevo).
- **Criterios de aceptación:** `PUT /api/configuracion` recibe `modalidadCajaPredeterminada`; lectura expone el valor efectivo; usa la fila canónica de configuración del tenant; serializa la actualización con aperturas; etapa 1 acepta sólo TURNO_UNICO/COMPARTIDA; preferencias de medio `null`/`0` mantienen el fallback vigente a efectivo (`1`) sin cambiar su codificación (la normalización es de SPEC-PAGO-001); no toca `PuestoCajaSeparado`; no filtra por tenant tipo/módulo.
- **Pruebas/comandos:** `npx vitest run src/app/api/configuracion/route.test.ts src/lib/caja/configuracionModalidad.test.ts`.
- **Restricciones:** no migración ni cambios a SPEC-PROV-002; un integrador único de rutas compartidas.
- **Validación del líder:** verificar acceso cross-tenant, modalidad efectiva y carrera con apertura usando mocks; PostgreSQL en T18.

### Tarea 5B — Modalidad propia/heredada y estado de sucursal

> ✅ **Implementada (10/12/2026):** alta/edición de sucursal con `modalidadCaja` (propia o `null` para heredar; `POR_USUARIO` 400) y respuesta con `modalidadCajaPropia`/`modalidadCajaEfectiva`/`modalidadHeredada`; cambio de modalidad efectiva, desactivación y baja (incluido `DELETE /api/sucursales`, que antes no controlaba) toman `caja-config` → `caja:{t}:{s}` y responden 409 con caja abierta (antes 400, sin `TenantId`). De paso: `GET/PUT /api/configuracion` respondían 500 sin permiso (getAuthContext fuera del try); ahora 403.

- **Objetivo:** establecer override efectivo y evitar que un cambio/desactivación oculte sesiones abiertas.
- **Requisitos:** configuración general por sucursal; herencia tenant; conservación de historial.
- **Dependencias:** T3–T5; integración API con propiedad única ante SPEC-PROV-002.
- **Archivos:** `src/app/api/sucursales/route.ts`, `src/app/api/sucursales/route.test.ts`, `src/app/api/sucursales/[id]/route.ts`, `src/app/api/sucursales/[id]/route.test.ts`.
- **Criterios de aceptación:** rutas reciben `modalidadCaja` opcional, null significa heredar, responden `modalidadCajaPropia`, `modalidadCajaEfectiva`, `modalidadHeredada`; toman locks tenant configuración y sucursal en orden; cambio de modo con sesión abierta es 409; desactivar o eliminar lógicamente una sucursal con caja abierta también es 409; no hay asignación de tenant desde body.
- **Pruebas/comandos:** `npx vitest run src/app/api/sucursales/route.test.ts 'src/app/api/sucursales/[id]/route.test.ts'`.
- **Restricciones:** no migración ni cambios a SPEC-PROV-002; no borrar ni cerrar cajas por desactivación.
- **Validación del líder:** revisar pertenencia tenant, accesos, herencia y carrera con apertura en PostgreSQL durante T18.

### ~~Tarea 5C — Reconciliación de preferencias predeterminadas de medio de pago~~

> **Pasó a SPEC-PAGO-001 el 10/12/2026 (decisión de Albano):** no es de caja. Se conserva abajo como insumo para el plan de PAGO-001; no se implementa en CAJA-001 y ninguna tarea de caja depende de ella.

- **Objetivo:** migrar las preferencias de cada origen al contrato canónico `TIPO_PAGO` (1–5), sin adivinar la semántica de valores legacy ni convertirlos por coincidencia numérica.
- **Requisitos:** integridad de tipos de pago y compatibilidad de preferencias existentes; sin incorporar catálogos ni plataformas de pago.
- **Dependencias:** T05; cerrar antes de los writers de T07–T11 y de la UI T15.
- **Archivos:** `src/app/api/configuracion/route.ts` y su consumidor; `src/app/api/admin/configuracion/preferencias-venta/route.ts` + test y UI SuperAdmin `src/app/(superAdmin)/admin/configuracion/page.tsx`; `src/app/api/admin/configuracion/perfil/route.ts` + test; `src/app/actions/register-tenant.ts`; `ConfiguracionCaja.tsx`; fallbacks/writers de `VentaFooter` y `CompraFooter`. T05/T15 conservan ownership de sus superficies; antes de editar archivos compartidos, el Líder asigna cada archivo a una sola persona.
- **Criterios de aceptación:** documenta para cada origen el escritor, lector, codificación, transición y retiro; valores canónicos futuros usan exclusivamente `TIPO_PAGO` 1–5. El endpoint SuperAdmin conserva su interpretación legacy sólo en su frontera mientras se migra: `0=efectivo`, `1=débito`, `2=crédito`, `3=QR`; no aplicar un mapeo numérico directo. Evidencia de origen permite adaptar explícitamente efectivo a 1 y débito/crédito al medio Tarjeta (`2`) con subtipo seleccionado por el operador; no inferir subtipo ni convertir QR a cheque/transferencia. `null`/`0` en otros orígenes sólo se convierten si se demuestra que ese escritor significa efectivo; ambiguos se bloquean para edición/reconciliación asistida. Alta de tenant usa default canónico 1. Sólo se conservan los defaults existentes de venta/compra: no crear defaults de débito/crédito ni de otros flujos; si el default es Tarjeta, el operador selecciona crédito/débito al pagar. Sin backfill histórico hasta que el origen y el plan de transición estén probados.
- **Pruebas/comandos:** en implementación, pruebas de cada ruta/consumidor y transiciones de origen; validación de formulario en T15. No ejecutarlas durante esta revisión documental.
- **Restricciones:** no cambiar importes ni clasificar preferencias como movimientos; no crear modelos ni migraciones de pago dentro de Caja. SPEC-PAGO-001 está formalizada como spec transversal independiente; su plan/task serán propios tras aprobación humana.
- **Validación del líder:** contrastar `TIPO_PAGO`, SuperAdmin, Configuración, alta de tenant y fallbacks de Venta/Compra; revisar tabla origen→adaptador→contrato canónico→retiro con ejemplos ambiguos rechazados.

### Tarea 6 — Resolver común, locks y apertura

> ✅ **Implementada (10/12/2026):** `src/lib/caja/sesionCaja.ts` (`resolverSesionCaja`: auth compartida → `caja:{t}:{s}` exclusivo → caja abierta de la sucursal; capacidades por modalidad, COMPARTIDA suspendida si el responsable pierde permisos/acceso; `consultarSesionCaja` sin locks para lecturas; `exigirCajaParaEscritura` para los writers). `configurarTimeoutLocks` (5 s) y `handleError` mapea 55P03/40P01/40001/P2034 a 409. Apertura en una transacción (`caja-config` compartido → auth → sucursal), sucursal obligatoria, 409 con caja abierta en la sucursal, CAJA-4 por sucursal, modalidad copiada a la caja; sin `caja-usuario`. `GET ?soloAbierta` devuelve la caja de la sucursal con `sesion` (modalidad, responsable, capacidades). `buscarCajaAbierta` queda como adapter hasta T07–T11. **Para T16:** `useCaja.ts` lee `error.error` como texto y los nuevos errores vienen como `{error:{code,message}}`.

- **Objetivo:** fijar la sesión efectiva y capacidades para etapa 1 preservando contrato extensible a POR_USUARIO.
- **Requisitos:** CAJA-1, CAJA-3, CAJA-4 por sucursal, CAJA-8, no operación en caja cerrada.
- **Dependencias:** T3–T5 y T05B; contrato de caja antes de cualquier consumidor.
- **Archivos:** `src/lib/caja/buscarCajaAbierta.ts`, `src/lib/caja/buscarCajaAbierta.test.ts`, `src/lib/db/lock.ts` (agrega `bloquearClaveCompartida()`), `src/lib/db/lock.test.ts`, `src/app/api/caja/route.ts`, `src/app/api/caja/route.test.ts`.
- **Criterios de aceptación:** resolver acepta Prisma o tx, tenant/user/sucursal y capacidades; toda escritura re-resuelve dentro de tx; orden de lock configuración→usuario→roles (IDs ascendentes)→sucursal al abrir, conforme al orden canónico del plan; la apertura actual toma `caja:` antes que `caja-usuario:` y se reordena (la clave de usuario pasa a `auth-usuario`); usuario y roles se toman en modo compartido en las escrituras y exclusivo en revocaciones; TURNO_UNICO/COMPARTIDA mantienen una sesión por sucursal y CAJA-4 impide que el usuario responsable tenga más de una caja propia abierta en la misma sucursal, pero permite cajas suyas en sucursales distintas; `UsuarioAperturaId` identifica responsable; apertura guarda modo efectivo; etapa 1 rechaza `POR_USUARIO` con conflicto claro sin fallback; status de error sigue contrato del plan.
- **Pruebas/comandos:** `npx vitest run src/lib/caja/buscarCajaAbierta.test.ts src/app/api/caja/route.test.ts`.
- **Restricciones:** no habilitar varias cajas por sucursal, monitor ni consolidados de etapa 2. Mantener CAJA-4 existente para responsables/aperturas y dejar estable el contrato de owner que SPEC-CAJA-002 reutilizará.
- **Validación del líder:** revisar lock-before-read, lock release de transacción, tenant y branch filters; confirmar que todo escritor posterior integra este contrato.

---

## Paso 3 — Writers financieros y atomicidad

### Tarea 7 — Venta/POS y compatibilidad ARCA

> ✅ **Implementada (10/12/2026):** venta con cobro: timeout → `exigirCajaParaEscritura` (`caja:set` + `ventas:set`) → cliente → contador → creador, transacción de 30 s; `createBaseComprobante` reclama la caja con `updateMany` condicionado (`FechaCierre null`, sucursal) antes de escribir y guarda `SucursalId` y actor en el Movimiento (NC/ND/recibo lo heredan); `TipoPago` 1..5. Venta diferida: toma autorización y lock de la sucursal sin exigir caja (exige `ventas:set`, no `caja:set`) y rechaza con 400 un payload con formas de pago. ARCA sin cambios, después del commit. Se pierde el aviso "tu caja está abierta en otra sucursal": con CAJA-4 por sucursal la respuesta es 409 "No hay una caja abierta en esta sucursal".

- **Objetivo:** serializar venta financiera y cobro diferido con sesión de caja sin alterar el contrato fiscal existente.
- **Requisitos:** CAJA-2/3/5, pago mixto, R2/R3/R5 de SPEC-VENT-001 y R5 de SPEC-COR-001.
- **Dependencias:** T6.
- **Archivos:** `src/lib/ventas/crearVenta.ts`, `src/lib/ventas/crearVenta.test.ts`, `src/lib/services/comprobantes.ts`, `src/lib/services/comprobantes.test.ts`.
- **Criterios de aceptación:** lock de sucursal, resolver, modo y permisos se validan en la misma tx de comprobante/formas/movimiento/acumuladores/gancho; pagos mixtos y múltiples líneas del mismo medio se conservan individualmente; `TipoPago` admite sólo valores soportados 1..5 y no coerciona 0/unknown; diferido crea pendiente con tenant+sucursal y lock sin caja y no persiste FormaPago; si el payload diferido trae medios, se rechaza antes de escribir. ARCA va después del commit; respetar AUD-FISC-01: PENDIENTE/timeout no se confunde con cobro ni borra el pago, consulta incierta no reemite, recovery coteja importe/tipo/documento y no hay reintentos automáticos fuera del protocolo vigente. Cero escrituras posteriores al cierre.
- **Pruebas/comandos:** `npx vitest run src/lib/ventas/crearVenta.test.ts src/lib/services/comprobantes.test.ts`; la caracterización API de T01/T02 debe seguir verde sin cambios.
- **Restricciones:** no mantener locks mientras se invoca ARCA; no nuevo mecanismo fiscal.
- **Validación del líder:** confirmar transacción atómica y caso ARCA incierto/recovery preservado.

### Tarea 8 — Compra y pago a proveedor

> ✅ **Implementada (10/12/2026):** compra y pago a proveedor resuelven la caja dentro de la tx (`configurarTimeoutLocks` → `exigirCajaParaEscritura` con `compras:set`/`proveedores:set` → contador); sin caja 409; acumuladores con `updateMany` condicionado (`FechaCierre null`); `TipoPago` 1..5; la línea de cuenta corriente de la compra conserva FormaPago y vínculo pero ya no suma a la caja ni a DetalleCaja; Movimiento con `SucursalId` y actor. El pago a proveedor rechaza el medio 4 (pagar deuda con deuda). La numeración del pago sigue por comercio (sin sucursal), como ventas y compras: pasarle la sucursal reiniciaba la serie.

- **Objetivo:** integrar compra y pago a proveedor al lock y ledger común.
- **Requisitos:** CAJA-2/3/5/8, dirección de salida y pago mixto.
- **Dependencias:** T6; contrato igual a T7.
- **Archivos:** `src/lib/compras/crearCompra.ts`, `src/lib/compras/crearCompra.test.ts`, `src/app/api/proveedores/cta-cte/route.ts`, `src/app/api/proveedores/cta-cte/route.test.ts`.
- **Criterios de aceptación:** resolver/lock dentro de la transacción; una fila FormaPago por cada línea pagada, permitiendo varias del mismo medio; no imponer unicidad por `(ComprobanteId, TipoPago)`; validar `TipoPago` 1..5 sin default inválido 0; crédito de proveedor separado del efectivo y contado al pagar, no al crear deuda; usuario/tenant/sucursal salen del contexto autenticado.
- **Pruebas/comandos:** `npx vitest run src/lib/compras/crearCompra.test.ts src/app/api/proveedores/cta-cte/route.test.ts`.
- **Restricciones:** conservar reglas de compras; no editar SPEC-PROV-002.
- **Validación del líder:** reconciliar formas de pago, Movimiento y acumuladores.

### Tarea 9 — Cobros de cuenta corriente cliente y proveedor

> ✅ **Implementada (10/12/2026):** `POST /api/CtaCteCliente` con el contrato de caja (`clientes:set` + `caja:set` del resolver), sin Supabase; `registrarPagoCuentaCorriente` valida 1..5, **rechaza el medio 4** (pagar deuda con deuda, CTA-PAY-02), reclama la caja condicionada y guarda `SucursalId` y actor. Pendiente para CTA: `POST /api/comprobantes` tipo 7 todavía acepta el medio 4 vía `createBaseComprobante`.

- **Objetivo:** serializar cobros/pagos de saldo y cierres.
- **Requisitos:** CAJA-2/3/5/8, lock financiero y pagos mixtos.
- **Dependencias:** T7–T8.
- **Archivos:** `src/app/api/CtaCteCliente/route.ts`, `src/app/api/CtaCteCliente/route.post.test.ts`, `src/app/api/proveedores/cta-cte/route.ts`, `src/app/api/proveedores/cta-cte/route.test.ts`.
- **Criterios de aceptación:** caja abierta y sucursal correcta se validan en tx; pago/cobro comparte lock de sucursal; `TipoPago` se valida contra 1..5; concesión de crédito no se suma como cobranza/efectivo y cobro/pago posterior se cuenta una vez; cada FormaPago.Id se cuenta una vez, aunque haya varias filas iguales por medio; conservar saldo/imputación de SPEC-CTA-001 y guards de SPEC-COR-001; conflicto concurrente no deja cambios parciales.
- **Pruebas/comandos:** `npx vitest run src/app/api/CtaCteCliente src/app/api/proveedores/cta-cte`.
- **Restricciones:** archivos de proveedor coordinados con T8 por ownership; no correr en paralelo si un mismo archivo necesita cambios.
- **Validación del líder:** revisar atomicidad de contador, pagos, caja y deuda.

### Tarea 10 — Notas de crédito y débito

> ✅ **Implementada (10/12/2026):** NC y ND resuelven la caja dentro de la tx (`ventas:set` + `caja:set`), NC conserva el `FOR UPDATE` de la factura; sin formas de pago no hay flujo. La NC/ND a cuenta corriente todavía suma `TotalSalida/EntradaCtaCte` (proyección legacy que T13 no cuenta como dinero).

- **Objetivo:** cubrir las notas financieras con lock y dirección central.
- **Requisitos:** CAJA-2, CAJA-5/8, no duplicar NC/ND y estados de pendientes.
- **Dependencias:** T6–T7.
- **Archivos:** `src/app/api/comprobantes/nota-credito/route.ts`, `src/app/api/comprobantes/nota-credito/route.test.ts`, `src/app/api/comprobantes/nota-debito/route.ts`, `src/app/api/comprobantes/nota-debito/route.test.ts`.
- **Criterios de aceptación:** `TipoPago` se valida contra 1..5. Documento comercial/fiscal puede no mover dinero. Sólo formas de pago reales determinan flujo: NC con devolución pagada es salida por sus líneas; NC aplicada a crédito sin devolución no es flujo; ND cobrada ahora es entrada por sus líneas; ND agregada a cuenta corriente sin cobro no es efectivo. El total/CAE/Movimiento.Monto de NC/ND no crea flujo por sí mismo. Cada FormaPago.Id cuenta una sola vez; documento y flujo, si existe, son atómicos; conservar estados y garantías `FOR UPDATE` de SPEC-COR-001.
- **Pruebas/comandos:** `npx vitest run src/app/api/comprobantes/nota-credito src/app/api/comprobantes/nota-debito`.
- **Restricciones:** preservar `FOR UPDATE`/garantías de SPEC-COR-001 para facturas afectadas.
- **Validación del líder:** revisar carreras de nota contra cierre y factura origen.

### Tarea 10B — Cobro de venta diferida

> ✅ **Implementada (10/12/2026):** cobro con timeout → caja → reclamo condicional por tenant y sucursal (se cobra una vez, el segundo da 409); factura de otra sucursal 409; la parte a crédito crea `FormaPago_CtaCte` pero no suma a la caja; hallazgo 12: el cliente solo cambia en facturas de Consumidor Final y, con medio 4 sobre otra factura, 400.

- **Objetivo:** integrar el cobro de caja de una factura diferida al lock y estado financiero común.
- **Requisitos:** CAJA-2/3/5/6, pendiente por sucursal, conciliación fiscal externa y cobro exactamente una vez.
- **Dependencias:** T6–T7.
- **Archivos:** `src/app/api/cobros/[id]/route.ts`, `src/app/api/cobros/[id]/route.test.ts`.
- **Criterios de aceptación:** se valida `TipoPago` 1..5; reclamo condicional del estado de cobro, lock de sucursal, movimiento y pagos son una tx; no se cobra desde otra sucursal; factura comercial se confirma una sola vez; llamada/recovery ARCA después del commit y nunca bajo lock; respuesta de conflicto conserva 409.
- **Pruebas/comandos:** `npx vitest run src/app/api/cobros/[id]/route.test.ts`.
- **Restricciones:** `FacturaElectronica.PENDIENTE` no deshace ni repite el pago; no ARCA real.
- **Validación del líder:** carrera de dos cobros y cobro frente al cierre; comprobar pago antes de autorizar/reprocesar fiscal.

### Tarea 11 — Autoría y mutaciones de gastos

> ✅ **Implementada (10/12/2026):** autor del gasto asignado por el backend; POST/PUT/DELETE con timeout → `exigirCajaParaEscritura` (sucursal de la caja del gasto en PUT/DELETE) → reclamo condicional; caja cerrada 409; `TipoPago` 1..5 y **medio 4 rechazado** (no hay acreedor: CAJA-PAY-01); GET filtrado por sucursal y con autor.

- **Objetivo:** fijar actor en gastos nuevos y serializar alta/edición/baja frente al cierre.
- **Requisitos:** CAJA-8, propiedad, formas de pago, históricos sin autor y cierre terminal.
- **Dependencias:** T3, T6.
- **Archivos:** `src/app/api/gastos/route.ts`, `src/app/api/gastos/route.test.ts`.
- **Criterios de aceptación:** `UsuarioId` lo asigna el backend; histórico sigue null; lock de sucursal y reclamo condicional cubren POST/PATCH/DELETE; autorización/tenant/sucursal se revalidan en tx; no mutar gastos de otra caja/sucursal/tenant ni caja cerrada; validar `TipoPago` 1..5; cada línea de gasto actualiza salida una vez aunque comparta medio con otra.
- **Pruebas/comandos:** `npx vitest run src/app/api/gastos/route.test.ts`.
- **Restricciones:** ninguna asignación retroactiva ni edición/eliminación después del cierre.
- **Validación del líder:** carrera con cierre y dos ediciones/eliminaciones simultáneas.

---

## Paso 4 — Cierre, agregado y superficies

### Tarea 13 — Clasificador y agregado financiero completo

> ✅ **Implementada (10/12/2026):** `src/lib/caja/resumenFinanciero.ts`: lee todas las FormaPago de la caja (comprobantes por Movimiento y gastos), deduplica por `(TenantId, FormaPago.Id)`, informa inconsistencias sin elegir, aparta la cuenta corriente como crédito, excluye presupuestos/remitos, agrupa por actor/medio/dirección con Decimal, calcula el efectivo esperado, arma el snapshot v1 y concilia contra DetalleCaja/acumuladores (sin cuenta corriente). `GET /api/caja`: `?id=` valida tenant y acceso desde la sucursal de la caja; abierta por ledger, cerrada por snapshot o `LEGACY`; `resumenDia` por sucursal autorizada y día Argentina, sin cuenta corriente en `totalCaja`. `exigirIntegridadFinanciera` (409 `INTEGRIDAD_FINANCIERA_INCONSISTENTE`) queda listo para T12. Revisión transversal de writers: compra 100 % a cuenta corriente ahora reclama la caja (409 si se cerró) y el recibo tipo 7 rechaza el medio 4.

- **Objetivo:** unificar entradas/salidas, usuario y medios sin doble conteo ni límite de 50.
- **Requisitos:** resumen financiero por usuario, entradas/salidas por medio, pagos mixtos, gastos/compras/ventas/cobros/NC/ND, fondos iniciales, históricos.
- **Dependencias:** T7–T11 y T10B. Debe completarse antes de T12 para que cierre y snapshot consuman este agregado.
- **Archivos:** `src/lib/caja/resumenFinanciero.ts` (nuevo), `src/lib/caja/resumenFinanciero.test.ts`, `src/app/api/caja/route.ts`, `src/app/api/caja/route.test.ts`, `src/lib/constants/comprobantes.ts`.
- **Criterios de aceptación:** clasificador financiero conserva FormaPago, evento/dirección y actor Movimiento/Gasto. Identidad/deduplicación previa a agrupación es `(TenantId, FormaPago.Id)`; se permiten varias líneas de igual medio/importe, sin unicidad `(ComprobanteId, TipoPago)`. Movimiento.Monto y acumuladores/DetalleCaja no se suman; ajustes comerciales/fiscales sin pago, incluidas NC/ND, no son flujos; presupuestos/remitos sin plata excluidos; cuenta corriente separada del dinero recibido; inicial sólo para efectivo esperado; agregación full-range sin límite/paginación 50; sin mezclar sucursales/tenant; resumen diario y `/api/caja?resumenDia=true` usan sucursal autorizada y rango de día Argentina. `fetchResumenDia`/`useResumenDiaQuery` se inventarían con consumidores reales en T02/T16; se corrige aislamiento, rango y fuente/clasificador aquí si son consumidos por Caja; si no hay consumidores, T16 documenta compatibilidad y retiro seguro en etapa 1. Autor histórico desconocido legible; snapshot v1 lo produce el mismo agregado. Conteo por fila y clasificación de efectivo se mantienen separados de dimensiones de reporte; `TIPO_PAGO` no es plataforma. v1 queda limitado a dimensiones actuales y lector futuro por versión; no altera arqueo/históricos.
- **Pruebas/comandos:** `npx vitest run src/lib/caja/resumenFinanciero.test.ts src/app/api/caja/route.test.ts`.
- **Restricciones:** servicio de cálculo simple y puro donde sea posible; no nuevo ledger ni backfill.
- **Validación del líder:** cotejar escenarios base contra contadores existentes y auditar cada TipoComprobante/TipoPago.

### Tarea 12 — Pendientes, arqueo y cierre atómico

- **Objetivo:** cierre terminal con cash esperado, contado, diferencia, motivo, snapshot y bloqueo correcto de pendientes.
- **Requisitos:** cierre ordinario/responsable, excepcional/supervisor, persistencia de arqueo, nada post cierre, transacción consistente.
- **Dependencias:** T3–T11, T10B y T13; el clasificador está listo antes del cierre y todos los writers identificados deben tomar lock.
- **Archivos:** `src/app/api/caja/route.ts`, `src/app/api/caja/route.test.ts`, `src/lib/caja/pendientesCaja.ts` (nuevo), `src/lib/caja/pendientesCaja.test.ts`, `src/lib/caja/calcularArqueo.ts` (nuevo), `src/lib/caja/calcularArqueo.test.ts` (nuevo).
- **Criterios de aceptación:** consultas/cierre/pendientes filtran tenant+sucursal; reconoce diferido sin formas de pago; excluye crédito de cuenta corriente y estado fiscal ARCA; incluye carrera de creación/cobro; snapshot y campos de Caja se escriben bajo lock y `FechaCierre IS NULL`; `MontoCierre` sigue contado; diferencia = contado−efectivo esperado; requiere motivo si distinta de cero; ordinario sólo responsable; excepcional exige los tres permisos, motivo, usuario y auditoría; doble cierre 409; sesión cerrada no reabre ni admite escritura; error aborta todo. Ganancia comercial no entra al arqueo.
- **Pruebas/comandos:** `npx vitest run src/app/api/caja/route.test.ts src/lib/caja/pendientesCaja.test.ts src/lib/caja/calcularArqueo.test.ts`.
- **Restricciones:** no corregir ni alterar estados de comprobantes; no calcular arqueo histórico retroactivo.

> ✅ **Implementada (10/12/2026):** `PATCH /api/caja?accion=cerrar&sucursalId=` en una sola transacción: sesión con lock → permiso (ordinario `operarCaja` + responsable; excepcional `cierreExcepcional` + `cajaId` + motivo) → pendientes de la sucursal (409 `COBROS_PENDIENTES`; los sin sucursal se informan, no bloquean) → integridad del ledger (409) → arqueo (`calcularArqueo`: contado redondeado a centavos, diferencia = contado − esperado, motivo obligatorio si ≠ 0, `null` si 0) → `updateMany` condicionado que escribe los 10 campos y el snapshot v1 (0 filas → 409). Notificación y correo después del commit, sin romper el cierre. El PATCH ya no exige `caja:set` en la entrada (un supervisor sin `caja:set` puede cerrar en excepción); la autorización se decide dentro de la transacción. Ganancia fuera del arqueo. **Para T16:** el front manda solo `montoCierre`; con diferencia responde 400 hasta que pida el motivo. **Ajuste al cierre (11/12/2026), por V11 de la spec aprobada:** los pendientes de la sucursal bloquean sólo el cierre ordinario; el excepcional los exceptúa sin tocarlos y devuelve `pendientesExceptuados` (la UI avisa).
- **Validación del líder:** revisar queries full-range, lock y consistencia post-commit, leer `ResumenFinancieroCierre` y límites de acceso.

### Tarea 14 — Permisos de ruta, sucursal y estado de usuario en superficies de Caja

- **Objetivo:** aplicar consulta/operación/cierre por capacidades y evitar pérdida de la sesión al deshabilitar usuario o sucursal.
- **Requisitos:** permisos y ciclo de vida de spec §§4, 7, 9, 13.
- **Dependencias:** T4, T6, T12–T13.
- **Archivos:** `src/app/api/caja/route.ts` + test, `src/app/api/cajas/route.ts` + test, `src/lib/caja/autorizacionCaja.ts` + test, `src/app/api/permisos-rutas.test.ts`, `src/components/dashboard/Sidebar.tsx`; cambios a `empleados/route.ts`, `roles/route.ts`, `sucursales/route.ts` y `sucursales/[id]/route.ts` con sus pruebas quedan asignados a un Implementador por archivo tras el inventario T02.
- **Criterios de aceptación:** GET y supervisión usan page+get; cierre excepcional page+get+set; operador compartido con permiso funcional no cierra ajena; ADMIN sólo tenant propio; ADMINISTRADOR y SUPERADMIN supervisan; autorización se revalida en tx y revocación/role change comparte lock; se cubren las rutas de empleados, roles y sucursales inventariadas en T02. Si la persona responsable pierde permiso, es deshabilitada o pierde acceso, se suspenden nuevas escrituras de todos los operadores de la caja compartida y el cierre ordinario; sólo se permite cierre excepcional autorizado. Si sucursal se deshabilita/elimina o se revoca el acceso del operador, se deniegan nuevas operaciones; baja de sucursal con caja abierta es 409; historial cerrado sólo lectura; queries filtran tenant+sucursal según alcance. `GET /api/caja?Id=` resuelve sucursal desde Caja y valida pertenencia/acceso antes de devolverla; `fechaHasta` incluye el día local completo de Argentina mediante límite superior exclusivo, no medianoche UTC. `GET /api/cajas` y `useCajasQuery` comparten respuesta `pagination` (`total`, `page`, `limit`, `totalPages`); armonizar contrato API/hook/UI sin perder total ni filtros.
- **Pruebas/comandos:** `npx vitest run src/app/api/caja src/lib/caja/autorizacionCaja.test.ts src/app/api/permisos-rutas.test.ts`.
- **Restricciones:** sin cambios globales de auth.
- **Validación del líder:** recorrer permisos efectivos frescos y aislamiento tenant/sucursal.

> ✅ **Implementada (11/12/2026). Parte A:** revocadores con `auth-usuario` exclusivo (bloqueo/desbloqueo de empleados y del panel superadmin, bloqueo por intentos fallidos, baja de usuario, cambio de rol o de sucursales en `PUT /api/empleados`); `GET /api/cajas` relee permisos sin locks (`caja:get`, `caja_supervision` page+get o ADMIN/SUPERADMIN), filtra por sucursales asignadas, `fechaHasta` hasta el fin del día Argentina y responde `pagination` (el hook mantiene `meta` como alias hasta que `Cajas.tsx` migre en T16); Sidebar muestra el historial con `caja_supervision:page`. **Parte B:** `GET /api/caja` sin permiso en `getAuthContext`; cada variante (`?id=`, `soloAbierta`, `resumenDia`, listado) se autoriza con `consultarSesionCaja` (`caja:get` con acceso, supervisión page+get o ADMIN/SUPERADMIN); el listado ya no cae a las cajas sin sucursal cuando falta acceso (fuga corregida) y sin `sucursalId` sólo lo usa ADMIN; la caja de una sucursal dada de baja la sigue viendo ADMIN/SUPERADMIN, como en `/api/cajas`.

### Tarea 15 — Configuración y roles visuales

- **Objetivo:** presentar configuración y permisos con componentes actuales y terminología común.
- **Requisitos:** experiencia de spec §§9, 13; comercio con y sin Portal.
- **Dependencias:** T4–T5 y T05B APIs/DTO aprobados; después congelar contratos.
- **Archivos:** visuales `src/components/configuracion/ventas/ConfiguracionCaja.tsx`, `src/components/sucursales/SucursalForm.tsx`, `src/components/empleados/RolForm.tsx`; tests de componentes correspondientes. Hook `src/hooks/useConfiguracion.ts` y DTO/API tienen ownership del Implementador de integración; no se edita un mismo archivo en paralelo.
- **Criterios de aceptación:** selector TURNO_UNICO/COMPARTIDA, estado heredado/propio y explicación del alcance; `PuestoCajaSeparado` dice “Separar venta y cobro”; permisos page/get/set diferenciados; no hay interruptor CajaCompartida; UX común para todo comercio.
- **Pruebas/comandos:** `npx vitest run src/components/configuracion/ventas/ConfiguracionCaja.test.tsx src/components/empleados`.
- **Restricciones/ownership:** El Implementador visual edita sólo componentes asignados tras congelar DTO; el Implementador de integración mantiene hooks, APIs, validaciones y permisos. No usar capturas como autoridad.
- **Validación del líder:** keyboard/mobile/error/disabled states y comprobación de DTO/permiso del server.

> ✅ **Implementada (11/12/2026):** `ConfiguracionCaja` con selector Turno único/Caja compartida, confirmación, 409 con la lista de sucursales y estado "no disponible"; `PuestoCajaSeparado` rotulado "Separar venta y cobro" (contrato igual). `SucursalForm` con "Usar la del comercio (X)"/propia, chip Heredada/Propia; en edición manda la modalidad solo si cambió; el guardado se bloquea después del 409 (el DTO no expone si hay caja abierta). `RolForm` con ayuda por nivel de `caja_supervision` y `aria-label`/`aria-pressed`. `useConfiguracion` lee `{error:{message}}` y conserva `details`. +20 tests.

### Tarea 16 — UI de caja e historial

- **Objetivo:** integrar capacidades y resumen financiero común en Caja actual e historial.
- **Requisitos:** cierre/arqueo, supervisión, detalle por usuario, impresión/correo y reportes históricos consistentes.
- **Dependencias:** T12–T14 contratos estables; UI visual se asigna a un Implementador separado de los archivos backend.
- **Archivos:** componentes visuales `src/components/caja/CajaActual.tsx`, `CajaHistorialDetalleScreen.tsx`, `Cajas.tsx`, `CajaResumenCompartido.tsx`; integración/DTO/hooks `src/hooks/useCaja.ts`, `src/hooks/useCajasQuery.ts`; vistas `src/components/gastos/GastosView.tsx`, `src/components/cobros/CobrosScreen.tsx` y páginas `/caja`, `/caja/historial`, `/caja/gastos`, `/caja/cobros` bajo ownership explícito de integración UI. Rutas/API y `src/components/dashboard/Sidebar.tsx` pertenecen a T12/T14; no editar archivos concurrentemente.
- **Criterios de aceptación:** no hay cierre ajeno ordinario; capacidades vienen del backend; abierta usa el agregado completo y cierre nuevo usa snapshot; arqueo muestra esperado/contado/diferencia/motivos/actor; caja histórica sin snapshot identifica contado/acumuladores legacy y no inventa esperado/diferencia; no reabrir ni modificar cerrada; móvil y accesible. `fetchResumenDia` y `useResumenDiaQuery` sólo permanecen si T02 acredita consumidores reales; de permanecer, el resultado respeta tenant+sucursal y día Argentina y utiliza el clasificador común; de no permanecer, T16 registra consumidores/compatibilidad y su retiro seguro. Consultas de Caja por ID autorizan según sucursal resuelta en servidor. Rango `fechaHasta` abarca el día argentino completo. API/hook/UI comparten `pagination` estándar (`total`, `page`, `limit`, `totalPages`).
- **Pruebas/comandos:** `npx vitest run src/components/caja/CajaActual.test.tsx src/components/caja/Cajas.test.tsx`.
- **Restricciones/ownership:** El Implementador visual se limita a componentes después de congelar el contrato API; el Implementador de integración mantiene hooks, navegación funcional, páginas y permisos. No duplicar módulo/ledger ni implementar monitor multicaja.
- **Validación del líder:** comparar API, pantalla, impreso y email sobre mismo fixture de pagos mixtos y >50 registros.

> ✅ **Implementada (11/12/2026):** `useCaja` con tipos de sesión/capacidades/resumen/arqueo y `leerErrorCaja` (adiós "[object Object]"); botones de `CajaActual` según `sesion.capacidades` (cierre ordinario sólo responsable, "Cierre excepcional" con motivo y `cajaId`); `ModalCerrarCaja` con esperado del backend, diferencia en vivo, motivo obligatorio y 409 de pendientes; `EstadoSesionCaja` (modalidad, rol, suspendida); `CajaResumenCompartido` y el historial usan `presentacionCierre` (legacy sin esperado ni diferencia, solo lectura); `Cajas.tsx` con `pagination` y columna Arqueo; reporte con `resumenFinanciero` y `listaMovimientos`. `resumenDia` sin consumidores en la UI: retirado del cliente, el endpoint queda. `ModalAbrirCaja` muestra el mensaje real del servidor. Decisión de Albano (11/12/2026): en el contado del cierre el punto es separador de miles y la coma, decimal ("6.000" = seis mil; `handleMontoConMiles`/`parseMontoConMiles` en `src/lib/input/number.ts`); el resto de los importes no cambia. Tests permanentes de la UI: +121 (suite 3773). **Para T19:** `06-caja.spec` 7.13 cierra con 0; si el esperado no es 0 ahora exige motivo.

### Tarea 17 — Reporte imprimible y correo de cierre

- **Objetivo:** presentar en todos los formatos el mismo resumen versionado del cierre.
- **Requisitos:** reporte financiero por usuario, entradas/salidas por medio, pagos mixtos, datos íntegros e historial consistente.
- **Dependencias:** T12–T13.
- **Archivos:** vista `src/components/caja/ReporteCajaImprimible.tsx`; `src/lib/caja/emailCierre.ts` y tests asociados; ownership del Implementador de integración para lógica/email/DTO; el Implementador visual puede editar sólo la vista y estilos con contrato congelado.
- **Criterios de aceptación:** formatos consumen el snapshot de cierre y el DTO común; no suman de nuevo FormaPago/Movimiento/DetalleCaja; muestran usuario histórico desconocido como tal; las cajas cerradas anteriores al snapshot se marcan como legacy y no muestran arqueo reconstruido; importes coinciden con la pantalla; email se envía post-commit y nunca hace fallar el cierre. No presentar `Caja.Ganancia=0` como ganancia real: omitir esa fila/indicador si no existe métrica confiable o mostrar sólo una métrica comercial calculada por su fuente autorizada y claramente rotulada, nunca como efectivo.
- **Pruebas/comandos:** `npx vitest run src/lib/caja/emailCierre.test.ts src/components/caja`.
- **Restricciones:** no cambiar reglas de destinatarios/configuración ni crear un ledger.
- **Validación del líder:** igualdad de montos entre API, historial, impreso y correo.

> ✅ **Implementada (11/12/2026):** `src/lib/caja/presentacionCierre.ts` (puro, cliente y servidor) agrupa las filas ya clasificadas del snapshot por usuario y medio en centavos; arqueo desde los campos guardados, sin recalcular; LEGACY/ilegible marcados sin arqueo reconstruido; autor desconocido "Sin autor (histórico)". `emailCierre.ts` y `ReporteCajaImprimible.tsx` lo consumen; se eliminó el arqueo local que sumaba acumuladores y el "Total Gastos" re-sumado; `Caja.Ganancia` no se muestra (la ganancia comercial de ventas sólo con rótulo "informativa, no es efectivo"); el correo separa el crédito de cuenta corriente. **Para T16:** pasar `resumenFinanciero` y `listaMovimientos` al reporte desde `CajaActual` y el historial.

### Tarea 18 — Concurrencia y gate financiero/fiscal en PostgreSQL DEV

- **Objetivo:** demostrar integridad financiera/fiscal y comportamiento concurrente real después de que el usuario apruebe las tareas y se haya aplicado la migración temprana T03.
- **Requisitos:** todos los criterios aceptados de SPEC-CAJA-001 v2.
- **Dependencias:** T1–T17 validadas, incluida T03; ejecutarse con DEV aislado y migración ya aplicada/regeneración de Prisma Client registrada.
- **Archivos:** pruebas de concurrencia nuevas `src/lib/caja/caja.concurrent.test.ts`; SQL pertenece exclusivamente a T03.
- **Criterios de aceptación:** revalidar aislamiento DEV; no recrear ni re-aplicar migración; concurrencia PostgreSQL: dos aperturas en una sucursal, CAJA-4 por responsable en la misma sucursal (y aperturas válidas en sucursales distintas), cambios de modo, revocación vs operación (lock compartido de escritura frente a exclusivo de revocación), dos ventas del mismo rol en sucursales distintas sin esperarse, operación/cierre, doble cierre, gasto vs cierre y pendiente vs cierre; los conflictos de lock (`55P03`, `40P01`, `40001`/`P2034`) y los reclamos con cero filas se traducen a 409 y los errores no dejan parcialidad. Fixtures verifican agregado/snapshot/arqueo/reportes y regresión fiscal mock (autorización post-commit, PENDIENTE/recovery, sin reemisión ante incertidumbre); mocks no acreditan seguridad fiscal ni satisfacen gate productivo. T18 permite finalizar Caja en DEV independientemente; COMPARTIDA/POR_USUARIO permanecen bloqueadas en producción hasta completar y verificar SPEC-FISC-003, cerrar hallazgos críticos AUD-FISC-01 y aprobar gate conjunto financiero/fiscal. Nunca ARCA real. Revisión conjunta de Líder SDD y responsable fiscal antes del gate.
- **Pruebas/comandos:** `npx vitest run src/lib/caja/caja.concurrent.test.ts`; sólo ejecutar contra PostgreSQL DEV aislado tras aprobación de tareas y verificación de entorno.
- **Restricciones:** líder confirma aislamiento/credenciales; nunca prod; no seeds/reset/limpieza; E2E/test concurrency seriales; no commits/push salvo pedido explícito.
- **Validación del líder:** comprobar resultados del gate completo contra criterios de salida productiva del plan; si falla cualquiera, COMPARTIDA y POR_USUARIO siguen deshabilitadas en producción.

> ✅ **Validada en DEV (11/12/2026):** `src/lib/caja/caja.concurrent.test.ts` (sólo corre con `CAJA_DB_TESTS=1`; `pnpm test` lo saltea) sobre la base de prueba, con un comercio propio "CAJA-001 concurrencia" (Id 5) y locks reales: 32/32 en 530 s. Cubre aperturas simultáneas, CAJA-4 por sucursal, modalidad vs apertura, revocación vs operación, ventas del mismo rol en sucursales distintas en paralelo, venta/gasto/pendiente vs cierre, doble cierre, doble cobro, `55P03`/`40P01`/`P2034`/0 filas → 409, fixture de pagos mixtos (esperado, snapshot, arqueo, CHECK) y regresión fiscal con ARCA mockeado. Sin bugs de producción. No cubre: concurrencia real de compras/pago a proveedor/cuenta corriente/NC/ND (unitarios T04–T16) ni rol de supervisión (se usó ADMINISTRADOR). **Gate productivo de COMPARTIDA sigue cerrado hasta FISC-003.** Riesgo observado: con ~125 ms por consulta al pooler una venta tarda ~6 s y retiene el lock exclusivo de la caja de la sucursal; una segunda operación en la misma sucursal espera hasta `lock_timeout` 5 s y puede dar 409.

### Tarea 19 — Pruebas E2E focales y suite completa

- **Objetivo:** validar la experiencia y regresiones en el comercio local sin perder datos persistentes.
- **Requisitos:** flujos de caja, venta, compra, roles y sucursales; requisito de suite completa de Specs/README.
- **Dependencias:** T1–T18 y gate aprobado antes de probar flags de modalidad; suite serial.
- **Archivos:** `e2e/journey/06-caja.spec.ts`, `e2e/journey/07-ventas.spec.ts`, `e2e/journey/08-compras.spec.ts`, `e2e/journey/09-empleados-roles.spec.ts`, `e2e/journey/10-sucursales.spec.ts`.
- **Criterios de aceptación:** los comercios con/sin Portal usan la misma caja; verificar responsable, operador compartido, supervisión, cierre, historial y sucursal; correr secuencialmente fases focales 7–11; luego setup 0 y fases 1–13 (suite completa, un worker), revisar política de reset y preservar datos; si analíticas cambian, agregar fase 12 dentro de la suite y criterios focales explícitos. Ejecutar además `pnpm test`, `npx tsc --noEmit` y `npx eslint src --quiet` al cierre.
- **Pruebas/comandos:** `npx playwright test e2e/journey/06-caja.spec.ts e2e/journey/07-ventas.spec.ts e2e/journey/08-compras.spec.ts e2e/journey/09-empleados-roles.spec.ts e2e/journey/10-sucursales.spec.ts --project=chromium --workers=1`; luego `npx playwright test e2e/auth/login-completo.spec.ts e2e/journey/ --project=chromium --workers=1 --reporter=list`, más las verificaciones unitarias/tipos/lint indicadas.
- **Restricciones:** no seeds/reset/limpieza global; ninguna otra tarea usa el servidor/DB durante la corrida; no llamar a ARCA real.
- **Validación del líder:** verificar artefactos y resultados completos; detenerse si el puerto o entorno no corresponde al repo local.

> ✅ **Validada (11/12/2026):** E2E completa (login + fases 1–13, un worker, servidor local sobre la base de prueba): **153 pasaron, 1 salteado** (5.10 paginación de clientes, condicional), 32,8 min. Una corrida focal previa falló por la compilación en frío de `next dev` (el cierre se guardó bien pero tardó más de 20 s); se precompilan las rutas antes de correr. `06-caja.spec` completa el motivo si el contado no coincide con el esperado. Corregido de paso: `<p>` con un `Chip` en `SucursalForm` (error de hidratación). Fuera de alcance: `global-setup.ts` encuentra dos inputs `placeholder="juan"` en `/signin` (desde d544168, 27/11) y no puede verificar el comercio, sin efecto en las fases. `pnpm test` 3778 (+32 salteados de T18), `tsc` y ESLint limpios.

### Tarea 20 — Índices e historial de Specs

- **Objetivo:** retirar contradicciones editoriales y actualizar el estado SDD sin decir “implementada” antes del cierre.
- **Requisitos:** trazabilidad de reglas aprobadas, transversalidad, número 27, fases E2E y estados/versiones.
- **Dependencias:** T1–T19 validadas.
- **Archivos:** `Specs/README.md`, `Specs/portal-proveedores/README.md`, `Specs/portal-proveedores/flujo-y-reglas.md`, referencias cruzadas en `Specs/portal-proveedores/caja-por-usuario/spec.md` (sólo enlaces/IDs/dependencias).
- **Criterios de aceptación:** reglas históricas rotuladas; ninguna instrucción vigente autoriza cierre ordinario ajeno ni presenta un interruptor `CajaCompartida`; tabla E2E usa setup 0 y fases 1–13; estado documental distingue aprobado de implementado; enlaces únicos correctos: núcleo Caja 26 y Caja por Usuario 27; SPEC-PROV-002 no cambia; SPEC-PAGO-001 y FISC-003/004/005 constan en índices como núcleo transversal con estados reales de aprobación/plan/implementación.
- **Pruebas/comandos:** `git diff --check`; controles `rg` de referencias caducas; revisión de enlaces internos.
- **Restricciones:** no editar código ni SPEC-PROV-002.
- **Validación del líder:** comprobar exactitud de estado SDD y referencias, luego informar el cierre sin commit.

> ✅ **Implementada (11/12/2026), solo documentación:** `Specs/README.md`, `portal-proveedores/README.md` y `flujo-y-reglas.md` (1.6.1) pasan a CAJA-001 v2.2.1 implementada en DEV (migración aplicada en la base de prueba), con COMPARTIDA y POR_USUARIO bloqueadas en producción hasta FISC-003; núcleo Caja = 26 y Caja por Usuario = 27; `caja-por-usuario/spec.md` solo con enlaces y versiones de dependencias (CAJA-001 2.2.1, FISC-003 1.3.0, FISC-004 1.2.1, PAGO-001 0.4.0) y las menciones de CAJA-001 "aún sin implementar"; spec.md de esta spec pasa a 2.2.1 con su fila de historial. La tabla E2E ya tenía setup 0 y fases 1–13. SPEC-PROV-002 no se tocó.

### Tarea 21 — Documentación operativa y de endpoints

- **Objetivo:** mantener docs del producto alineados con el código implementado al cierre.
- **Requisitos:** rutas de caja/configuración y reglas generales transversales.
- **Dependencias:** T1–T20; actualizar únicamente tras comprobar API final.
- **Archivos:** `docs/API.md`, `docs/modules/caja.md`, `docs/ROADMAP.md`.
- **Criterios de aceptación:** permisos, estados/códigos, rutas e invariantes descritos coinciden con handlers; documenta núcleo general independiente de Portal/Tenant.Tipo, aislado por sucursal/tenant, resumen diario hora Argentina y distinción de flujo comercial/financiero; roadmap sólo se marca implementado al finalizar controles de T18–T19.
- **Pruebas/comandos:** `git diff --check`; revisión de rutas y links.
- **Restricciones:** no modificar SPEC-PROV-002 ni estado de roadmap antes del cierre de pruebas.
- **Validación del líder:** comprobar documentación contra rutas, permisos y suite real.

> ✅ **Implementada (11/12/2026), solo documentación:** `docs/API.md` (sección Caja reescrita con el contrato de `GET/POST/PATCH /api/caja` por capacidades, códigos 400/401/403/404/409 incluidos `COBROS_PENDIENTES` e `INTEGRIDAD_FINANCIERA_INCONSISTENTE` y `GET /api/cajas` con `pagination` y alcance por sucursal; filas de configuración, sucursales, roles y empleados), `docs/modules/caja.md` (núcleo general, modalidades, sesión y responsable, supervisión, locks y orden, ledger por `FormaPago`, snapshot v1 y arqueo, LEGACY, resumen diario en hora Argentina, comercial vs financiero y el riesgo de `lock_timeout` de T18), `docs/ROADMAP.md` (sale lo resuelto; COMPARTIDA y CAJA-002 siguen pendientes por el gate FISC-003) y `docs/CHANGELOG.md` (entrada 11/12/2026). Verificado contra `src/app/api/caja/route.ts`, `src/app/api/cajas/route.ts` y `src/lib/caja/*`.

## Matriz de cumplimiento de CAJA-PLAN-02

`RESUELTO` significa que el contrato, asignación y criterio de aceptación están documentados para aprobación; no implica implementación, migración ni verificación ejecutada.

| Punto solicitado | Estado | Referencia de cumplimiento |
|---|---|---|
| 1. Migración DEV temprana, preflight y regeneración Prisma Client | RESUELTO | `plan.md` §Datos y migración futura; T03; T18 no reaplica migración. |
| 2. Índices únicos parciales y garantías PostgreSQL | RESUELTO (10/12/2026) | Locks de Postgres, igual que SPEC-COR-001 D5; sin índices parciales. La cobertura de todos los writers se exige en T04/T14 y se prueba en T18. |
| 3. Permisos frescos y revocaciones concurrentes | RESUELTO | `plan.md` §Locks y §Permisos efectivos, orden de locks user/role; T02/T04/T14/T18. |
| 4. Ajustes comerciales/fiscales vs flujos monetarios (NC, ND, CtaCte) | RESUELTO | `plan.md` §Ledger y reportes y §Fiscalidad; T07–T10B/T12/T13. |
| 5. Identidad por FormaPago para deduplicar, conservando múltiples líneas | RESUELTO | `plan.md` §Ledger; T07–T13; matriz AUD-PAGO-01. |
| 6. Cobertura de APIs, hooks, navegación y componentes | RESUELTO | `plan.md` §Relevamiento de contratos y archivos; task.md T04–T17, especialmente T14–T17. |
| 7. Ownership explícito por roles SDD | RESUELTO | `plan.md` §Propiedad de archivos; task.md §Matriz de propiedad y paralelismo y asignaciones de T14–T17. Codex/Claude/Antigravity son herramientas opcionales. |
| 8. Hallazgos y garantías AUD-FISC-01 | RESUELTO | `plan.md` §Fiscalidad, §Coordinación con specs fiscales y gate; T07/T10B/T18 usan mock, sin ARCA real. |
| 9. Gate previo a habilitar COMPARTIDA/POR_USUARIO en producción | RESUELTO | `plan.md` §Gate de integridad financiera y fiscal; T18 debe aprobarlo antes de cualquier habilitación. |
| 10. Coordinación con specs fiscales/cuenta corriente en archivos compartidos | RESUELTO | `plan.md` §Coordinación con specs fiscales y de cuenta corriente; ownership serial para schema, migraciones, writers y servicios. |
| 11. Dependencias, migración, E2E e índices documentales | RESUELTO | task.md matriz de tareas T03/T13→T12/T18–T21; fases 7–12 con archivos E2E y Specs 26/27; actualización final a cargo de T20/T21. |
| 12. Camino crítico general con clasificador previo al cierre | RESUELTO | `plan.md` §Bloques y camino crítico; task.md T13 antes de T12 en tabla y dependencias. |
| Integración de AUD-PAGO-01 y PAGO-D01…D09 | RESUELTO DOCUMENTALMENTE | `plan.md` matriz AUD-PAGO-01 y [SPEC-PAGO-001 v0.4.1](../../gestion-medios-pago/spec.md); la normalización de preferencias (ex T05C) es de PAGO-001; preservar PAGO-D01…D09/P01…P07. No crear modelo/campo/migración dentro de CAJA ni implementar pagos en esta spec. |
| Seguridad de tarjeta SEC-TARJETA-01 P0 | ASIGNADO; IMPLEMENTACIÓN PENDIENTE | [SPEC-PAGO-001 §11](../../gestion-medios-pago/spec.md#11-tarjetas-y-seguridad) y `docs/ROADMAP.md` §2; owner de Seguridad independiente de Caja/Pago. |
| Cobertura de resumen diario, fecha, paginación, caja por ID y ganancia del email | RESUELTO EN CRITERIOS | T02/T13/T14/T16/T17; scopes branch/Argentina, meta vs pagination, validación de pertenencia en servidor, omitir ganancia cero no confiable. |
| Ownership concreto CTA y Analíticas | ASIGNADO; implementación pendiente | `docs/ROADMAP.md` IDs CTA-PAY-01/02, CAJA-PAY-01, ANL-PAY-01; [SPEC-PAGO-001 §12/§24](../../gestion-medios-pago/spec.md). |

CONSOLIDACION-FINAL-01 preserva los doce requisitos originales y sus owners/criterios ampliados sin declarar su implementación. Se incorporan los hallazgos disponibles de REV-CRUZADA-01A/01B y la matriz AUD-PAGO-01 ya registrada; no se repitieron auditorías generales. No se ejecutaron pruebas, comandos Prisma, migraciones, E2E ni commits. Paquete aprobado por Albano el 10/12/2026; unicidad resuelta con locks de Postgres; gates productivos fiscales/financieros permanecen obligatorios.

---

## Decisiones funcionales pendientes

**Ninguna identificada que impida implementar el alcance aprobado.** Para preservar seguridad sin crear una regla comercial nueva, las tareas bloquean con 409 la desactivación/baja de una sucursal con caja abierta y mantienen sin atribución las filas históricas con sucursal o autor desconocido. Una caja abierta legacy sin sucursal bloquea el preflight y requiere resolución trazable previa; no se adivina la sucursal.

**Control de cierre:** spec, plan y tareas aprobados el 10/12/2026. Implementación habilitada en DEV. Unicidad resuelta con locks de Postgres (10/12/2026). **NO-GO productivo hasta el gate fiscal.**
