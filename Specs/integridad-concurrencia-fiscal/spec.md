# 🛡️ Especificación Técnica (SDD): Integridad y concurrencia fiscal

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-FISC-003` *(núcleo)* |
| **Versión** | `1.3.0` |
| **Estado** | ✅ **APROBADA** por Albano el 10/12/2026 (1.3.0); [plan](plan.md) aprobado el 11/12/2026 (D1 opción A, D2); [tareas](task.md) aprobadas el 11/12/2026; 🟢 implementada y ✅ **cerrada el 14/12/2026** (E2E completa en verde; gate para `COMPARTIDA` y `POR_USUARIO` cumplido) |
| **Fecha de actualización** | 2026-12-10 |
| **Clasificación** | Núcleo fiscal transversal de PuntoX; aplicable a todo tenant (comercios, proveedores y futuros módulos) sin depender de `Tenant.Tipo` ni del Portal de Proveedores |
| **Módulos relacionados** | Facturación Electrónica (ARCA WSFEv1), Ventas/POS, Cobros diferidos, Notas de Crédito y Débito, Comprobantes, Caja, Configuración fiscal, Roles y permisos |
| **Gate productivo** | **Requisito obligatorio antes de habilitar en producción** cajas `COMPARTIDA` ([SPEC-CAJA-001](../portal-proveedores/caja-compartida/spec.md)) y `POR_USUARIO` ([SPEC-CAJA-002](../portal-proveedores/caja-por-usuario/spec.md)). **No bloquea** desarrollo ni pruebas en entorno DEV |
| **Depende de** | [SPEC-VENT-001](../portal-proveedores/orquestacion-venta-compra/spec.md) (`crearVenta()` post-commit), [SPEC-COR-001](../correcciones-auditoria/spec.md) (`R5`, base `FIS-01..03`), [SPEC-COMP-001](../datos-impresion-comprobante/spec.md) (`DatosImpresion` al autorizar), [SPEC-COMP-002](../link-compartir-comprobante/spec.md) (`diaComprobante()`) |
| **Habilita** | Operación productiva segura de [SPEC-CAJA-001](../portal-proveedores/caja-compartida/spec.md) y [SPEC-CAJA-002](../portal-proveedores/caja-por-usuario/spec.md); contratos seguros consumidos por [SPEC-FISC-004](../gestion-general-comprobantes/spec.md) y [SPEC-FISC-005](../politicas-autorizacion-fiscal/spec.md) |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-10 | Borrador inicial (`FISC-DESIGN-01`): coordinador por serie, separación de estados, recuperación y gate productivo para multicaja. |
| 1.1.0 | 2026-12-10 | Consolidación (`FISC-CIERRE-01` + complemento): incorpora `FIS-D08..D13`; serie fiscal única real sin `TenantId` aun en homologación (`FIS-D08`); token de *fencing*, reservas duraderas y protección ante procesos reanudados/respuestas tardías; eliminación de liberación automática basada solo en `FECompConsultar` inexistente + `ultimo < CbteNumero`; separación entre error transitorio e `INCONSISTENTE`; snapshot de payload fiscal normalizado; prohibiciones en resolución supervisada (`FIS-D10`); tratamiento estricto de rechazos sintéticos e históricos (`FIS-D12`); catálogo común de permisos (`FIS-D09`); mapeo técnico a 8 estados visibles (`Sí`, `No`, `Pendiente`, `Procesando`, `Rechazada`, `Por verificar`, `Inconsistente`, `No aplica`); política de reintentos y modelos conceptuales `IntentoFacturaElectronica` y `LoteAutorizacionFiscal`; 10 escenarios adicionales de prueba. |
| 1.2.0 | 2026-12-10 | CONSOLIDACION-FINAL-01 / REV-CRUZADA-01B: corrige contrato de matching WSFEv1 con el manual ARCA v4.8 (rango `CbteDesde/Hasta`, campos comparables/ausentes y normalización); explicita incertidumbre tras reserva durable antes de SOAP; evidencia tardía append-only; cobertura y gate de retiro de FE sintética `DocTipo 99` en reproceso masivo; agrega escenario de proceso suspendido y aclara ownership futuro de consumidores. |
| 1.3.0 | 2026-12-10 | **Decisión de Albano:** `ADMINISTRADOR` y `SUPERADMIN` tienen todas las capacidades fiscales de §7 sin asignación de rol, igual que en caja (SPEC-CAJA-001 2.2.0); se elimina la exclusión de `SUPERADMIN`. |

---

## 1. Resumen ejecutivo

Hoy la autorización electrónica contra ARCA (`WSFEv1`) en PuntoX asume de hecho que una sola operación a la vez pide CAE en una serie fiscal: consulta `FECompUltimoAutorizado`, calcula `ultimo + 1`, elimina registros `FacturaElectronica` no autorizados pertenecientes a **otros** comprobantes si colisionan con ese número (`feConflicto`), y recién después llama a ARCA por SOAP. Con caja `COMPARTIDA` ([SPEC-CAJA-001](../portal-proveedores/caja-compartida/spec.md)) y `POR_USUARIO` ([SPEC-CAJA-002](../portal-proveedores/caja-por-usuario/spec.md)), múltiples operadores de una misma sucursal —o sucursales que comparten punto de venta fiscal— emitirán comprobantes en paralelo usando el mismo punto de venta de ARCA (`FIS-D01`).

Esta especificación define:
1. La **identidad fiscal real e inequívoca** `(CuitEmisor, EntornoProduccion, PuntoVenta, CbteTipo, CbteNumero)` **sin fragmentar por `TenantId`**, tampoco en homologación (`FIS-D08`).
2. Un mecanismo de **coordinación persistente en PostgreSQL compatible con PgBouncer (Transaction Pooler)** con **ownership de lease + token de *fencing* monotónico + persistencia durable previa al envío externo**, sin mantener transacciones abiertas ni advisory locks de sesión durante llamadas HTTP/SOAP externas, y sin asumir que un *fencing* local detiene solicitudes externas ya despachadas.
3. Una **máquina de estados conservadora** alineada con los 8 estados visibles (`Sí`, `No`, `Pendiente`, `Procesando`, `Rechazada`, `Por verificar`, `Inconsistente`, `No aplica`), diferenciando errores de prevalidación, solicitudes no enviadas demostrables, solicitudes en lote aceptadas, ejecución en curso, incertidumbre potencialmente activa, rechazos confirmados por ARCA, históricos sin evidencia e inconsistencias confirmadas.
4. La matriz común de permisos (`FIS-D05`, `FIS-D09`), trazabilidad íntegra por intento y por lote, preservación histórica (`FIS-D12`) y el **gate explícito de salida a producción** para multicaja.

---

## 2. Problema actual y evidencia del código

Relevamiento verificado en la rama `Varela-features-v1` (commit `9e47fe6`):

| # | Problema confirmado | Evidencia exacta en el código | Impacto con concurrencia / producción |
|---|---|---|---|
| **P-F3-01** | **Ausencia de serialización por serie fiscal**: múltiples ventas/cobros/NC/reprocesos leen `FECompUltimoAutorizado` al mismo tiempo y compiten por el mismo `ultimo + 1`. | `src/lib/services/facturacion.service.ts:200-590` | Dos operaciones paralelas piden el mismo `CbteNumero`; una obtiene rechazo `10016` o pisa/borra el registro de la otra. |
| **P-F3-02** | **Eliminación de evidencia ajena**: antes de validar `letraValidaParaReceptor` o CUIT, busca un `feConflicto` de *otro* comprobante con `Estado !== "AUTORIZADO"`, borra su `FacturaElectronicaIva` y su `FacturaElectronica`. | `src/lib/services/facturacion.service.ts:430-494` | Destruye el rastro de una solicitud potencialmente enviada a ARCA por otro comprobante. |
| **P-F3-03** | **Ambigüedad de `PENDIENTE` y falsos `RECHAZADO`**: `PENDIENTE` mezcla comprobantes nunca enviados con timeouts; algunas rutas traducen cualquier falla a `RECHAZADO` o crean registros sintéticos. | `prisma/schema.prisma`, `src/lib/services/facturacion.service.ts:550-582`, `src/components/caja/CajaActual.tsx:654-658` | Un operador puede reenviar o editar creyendo que nunca salió, generando duplicación o salto de correlatividad. |
| **P-F3-04** | **Recuperación por coincidencia parcial sin snapshot de payload ni bloqueo de serie**: al recuperar un `PENDIENTE`, compara solo `ImpTotal`, `DocTipo` y `DocNro`. | `src/lib/services/facturacion.service.ts:359-426` | Insuficiente ante emisión externa concurrente o múltiples operaciones equivalentes el mismo día. |
| **P-F3-05** | **Validación ausente de sucursal efectiva en rutas fiscales**: `[id]/reprocesar`, `bulk-reprocesar` y `GET/PATCH /api/comprobantes` filtran por `TenantId`, pero no verifican acceso del usuario a `comprobante.SucursalId`. | `src/app/api/facturacion/electronica/[id]/reprocesar/route.ts:58-95`, `bulk-reprocesar/route.ts:140-142`, `src/app/api/comprobantes/route.ts:131-133, 284-397` | Un usuario restringido a Sucursal B puede consultar, editar o reprocesar comprobantes de Sucursal A. |
| **P-F3-06** | **Defectos en `PATCH /api/comprobantes` y `bulk-reprocesar`**: `parseDateFromString` construye UTC `00:00` (-1 día ART); `bulk-reprocesar` crea registros sintéticos `RECHAZADO` con `Configuracion.PuntoVenta` heredado y `DocTipo: 99`; `PATCH` resetea a `PENDIENTE` sin limpiar `CbteTipo`/`CbteNumero`/`DocNro`. | `src/app/api/facturacion/electronica/bulk-reprocesar/route.ts:26-29, 230-331`, `src/app/api/comprobantes/route.ts:284-397` | Corrupción de fecha (`-1` día), rechazos falsos históricos y pérdida de identidad fiscal original. |
| **P-F3-07** | **Limitación del pooler**: `DATABASE_URL` usa pooler transaccional (`directUrl` separado). Advisory locks de sesión no son seguros con PgBouncer ni entre HTTP calls. | `prisma/schema.prisma:6-10`, `src/lib/db/lock.ts:1-18`, `Specs/correcciones-auditoria/spec.md` (`D5`, `R5`) | Locks de sesión fallan bajo pooling; transacciones abiertas durante SOAP agotan conexiones bajo concurrencia. |
| **P-F3-08** | **Permisos fiscales no diferenciados**: reprocesos/correcciones exigen `ventas:set` (y `/api/dashboard/arca:31` no pasa permiso). | `src/app/api/permisos-rutas.test.ts:35-45`, `src/app/api/dashboard/arca/route.ts:31` | Mezcla operación de mostrador con gestión fiscal y resolución de inconsistencias (`FIS-D05`, `FIS-D09`). |

---

## 3. Objetivos

1. Garantizar que **nunca dos comprobantes distintos soliciten o consoliden el mismo número en una misma serie fiscal real** bajo concurrencia de múltiples cajas, sucursales compartidas o lotes.
2. Proteger cada intento mediante **coordinación persistente en PostgreSQL, *fencing token* monotónico y reservas conservadoras**, impidiendo que procesos zombis o respuestas tardías corrompan la serie.
3. Conservar la evidencia e identidad fiscal normalizada completa de cada solicitud, sin borrar registros ni inventar autorizaciones o datos históricos (`FIS-D10`, `FIS-D12`).
4. Mantener **independencia financiera total**: ninguna falla, demora o bloqueo fiscal revierte ventas, cobros, stock, movimientos de cuenta corriente ni cierres de caja.
5. Proveer el contrato común de permisos, acciones y trazabilidad consumido por `CajaActual` (`FIS-D11`), [SPEC-FISC-004](../gestion-general-comprobantes/spec.md) y [SPEC-FISC-005](../politicas-autorizacion-fiscal/spec.md), y fijar el **gate productivo** de multicaja.

---

## 4. Alcance y exclusiones

### Incluye
- Identidad fiscal real unívoca `(CuitEmisor, EntornoProduccion, PuntoVenta, CbteTipo, CbteNumero)` sin fragmentación por `TenantId` (`FIS-D08`).
- Coordinación persistente pooler-safe por serie fiscal: ownership, *fencing token*, renovación acotada, expiración segura, reclamos condicionales, protección de todas las fases de escritura y manejo de procesos reanudados/respuestas tardías.
- Máquina de estados técnicos y su correspondencia exacta con los 8 estados visibles (`Sí`, `No`, `Pendiente`, `Procesando`, `Rechazada`, `Por verificar`, `Inconsistente`, `No aplica`).
- Política de reintentos y flujos diferenciados: **Verificar (solo lectura)**, **Recuperar**, **Solicitar**, **Reprocesar rechazo** y **Resolver inconsistencia (`FIS-D10`)**.
- Diseño conceptual del historial de intentos (`IntentoFacturaElectronica`) y seguimiento de lotes (`LoteAutorizacionFiscal`), contemplando cierre/recarga de navegador y ejecución serverless sin infraestructura especulativa.
- Matriz común de permisos (`FIS-D05`, `FIS-D09`), seguridad multi-sucursal, preservación histórica (`FIS-D12`) y correcciones a rutas existentes.

### Excluye
- Implementación de código, edición de `prisma/schema.prisma` o ejecución de migraciones.
- **CAEA**, talonarios manuales o contingencia offline (`FIS-D07` — spec futura).
- Listado general `/comprobantes` ([SPEC-FISC-004](../gestion-general-comprobantes/spec.md)) y políticas/switch de delegación ([SPEC-FISC-005](../politicas-autorizacion-fiscal/spec.md)).
- Imponer ahora workers, crons o colas de reemisión automática (la estrategia técnica de ejecución corresponde al futuro `plan.md`).
- Modificaciones a modelos de pagos, `FormaPago`, Tesorería o plataformas manuales (`PAGO-D01..D09`).
- Bloqueos arbitrarios entre sucursales sobre configuración previa de puntos de venta (`FIS-D02`).

---

## 5. Decisiones funcionales y arquitectónicas

| ID | Tema | Decisión | Fundamento |
|---|---|---|---|
| **F3-D01** | Punto de venta compartido (`FIS-D01`) | Múltiples cajas (`COMPARTIDA` o `POR_USUARIO`) de la misma sucursal comparten `Sucursal.PuntoVentaAfip`. Sesión de caja, operador y PV fiscal son independientes. | Alinea con RG 4290/4291 y [caja-compartida/plan.md](../portal-proveedores/caja-compartida/plan.md). |
| **F3-D02** | PVs entre sucursales (`FIS-D02`) | Preservar asignación actual por sucursal sin prohibición arbitraria; documentar vínculo obligatorio PV-domicilio de RG 4290 y emitir advertencia informativa en configuración si dos sucursales comparten PV con domicilios distintos. | Evita romper comercios activos mientras advierte el requisito normativo aplicable. |
| **F3-D03** | Identidad fiscal real también en homologación (`FIS-D08`) | La serie fiscal queda determinada exclusivamente por `(CuitEmisor, EntornoProduccion, PuntoVenta, CbteTipo)` **sin incluir `TenantId` en la clave de serie ni en el bloqueo**. Pruebas entre tenants se aíslan con CUITs, entornos simulados o PVs diferenciados. | Refleja la unicidad real del WSFEv1: ARCA numera por `(CUIT, entorno, PtoVta, CbteTipo)`, nunca por tenant lógico de PuntoX. |
| **F3-D04** | Coordinador persistente + *fencing* + transacciones cortas | Exclusividad coordinada en PostgreSQL (`SerieFiscal`) con `LeaseOwner`, `FenceToken` monotónico y `LeaseExpiraEn`, adquirida y liberada en transacciones cortas. Nunca usar `pg_advisory_lock` de sesión y nunca sostener TX/locks durante llamadas SOAP a ARCA (`SPEC-COR-001 R5`). | Compatible con Vercel serverless + Supabase PgBouncer Transaction Pooler (`DATABASE_URL`). |
| **F3-D05** | Límites reales del *fencing* y retención de reserva | El *fencing token* protege contra escrituras tardías locales en BD, pero **no cancela solicitudes HTTP/SOAP ya emitidas**, ni comparar timeout HTTP vs TTL garantiza exclusividad externa. Por ello, todo intento que haya entrado en fase de envío potencial **conserva su reserva fiscal** hasta contar con evidencia suficiente para resolverlo. | Previene emitir el mismo número o saltar números tras pausas de proceso o respuestas tardías. |
| **F3-D06** | Prohibición absoluta de borrado ajeno | Se elimina `feConflicto.delete()` (`facturacion.service.ts:445-461`). Un conflicto bloquea la serie para diagnóstico/resolución, nunca se destruye. | Impide pérdida de trazabilidad y colisión de CAE. |
| **F3-D07** | Estados y subestados compatibles | Preservar `FacturaElectronica.Estado` (`PENDIENTE | RECHAZADO | AUTORIZADO`) mediante subestados técnicos internos mapeados a los 8 estados visibles, sin crear enums o tablas innecesarias solo por presentación. | Compatibilidad con contratos actuales sin ocultar condiciones críticas. |
| **F3-D08** | Resolución supervisada acotada (`FIS-D10`) | La supervisión fiscal (`facturacion_supervision:set`) audita e interviene solo con motivo obligatorio y evidencia verificable. Prohibido introducir CAE arbitrario, vincular autorización ajena, alterar importes o liberar numeración sin sustento; casos irresolubles quedan bloqueados y se derivan a soporte. | La supervisión no reemplaza invariantes del protocolo fiscal ni la verdad de ARCA. |
| **F3-D09** | Permisos transversales sin sobreprivilegios (`FIS-D05`, `FIS-D09`) | Catálogo común con módulos `:page/:get/:set`: `comprobantes`, `facturacion` (delegación en flujo) y `facturacion_supervision` (inconsistencias), más `configuracion`. Quien solo elige oportunidad (`facturacion:set`) no requiere ni obtiene permiso de inconsistencias (`facturacion_supervision:set`). | Evita mezclar operación de mostrador/caja con remediación crítica y conserva accesos comerciales vigentes. |
| **F3-D10** | Independencia financiera-fiscal y pagos | Toda autorización ocurre post-commit comercial (`SPEC-VENT-001`). Fallas o bloqueos en ARCA jamás alteran stock, `Caja`, `FormaPago`, saldos ni cierres (`PAGO-D*`, `SPEC-CAJA-001`). | Garantiza consistencia financiera contable. |

---

## 6. Terminología

| Término | Definición exacta |
|---|---|
| **Serie fiscal** | Tupla real `(CuitEmisor, EntornoProduccion, PuntoVenta, CbteTipo)` **sin `TenantId`**, cuya secuencia y orden cronológico controla ARCA. |
| **Lease + Fencing token** | Concesión temporal en BD (`LeaseOwner`, `LeaseExpiraEn`) acompañada de un contador monotónico creciente (`FenceToken`) verificado condicionalmente en toda escritura del propietario vigente. |
| **Reserva fiscal activa** | Vínculo bloqueante sobre `SerieFiscal` (`ReservaActivaIntentoId`) generado cuando un intento persiste su asignación previa al envío externo; solo se libera con evidencia suficiente o cierre válido por el propietario vigente. |
| **Proceso zombi / respuesta tardía** | Ejecución que perdió su lease/fencing por pausa o expiración antes de concluir su llamada SOAP o antes de escribir la consolidación final. |
| **Verificar en ARCA** | Consulta de solo lectura (`FECompConsultar` / `FECompUltimoAutorizado`) que informa el estado observado sin mutar BD ni invocar `FECAESolicitar`, ni contabilizarse como intento de emisión. |
| **Recuperar autorización** | Acción explícita (`comprobantes:set`) que toma una solicitud incierta y, ante confirmación plena de identidad en ARCA, consolida el CAE; nunca corre como efecto oculto de una consulta de lectura. |
| **Error transitorio vs Inconsistente** | Error de red, timeout o `5xx` de WSAA/WSFEv1 mantiene `RESULTADO_INCIERTO` (`Por verificar`); `INCONSISTENTE` aplica únicamente ante divergencia material verificada (ej. emisión externa distinta en ese número o payload incompatible). |

---

## 7. Matriz común de permisos y capacidades (`FIS-D05`, `FIS-D09`)

Alineada con el estándar de 3 niveles de `AGENTS.md` (`modulo:page`, `modulo:get`, `modulo:set`) y compartida sin variaciones entre `SPEC-FISC-003`, `004` y `005`:

| Capacidad funcional | Permiso requerido | Observaciones transversales |
|---|---|---|
| **1. Consultar comprobantes comerciales y detalle** | `comprobantes:page/get` *(y `ventas:get` en ámbito comercial vigente)* | Preserva accesos documentales actuales de venta (`FIS-D09`), siempre filtrado por `TenantId` y sucursales autorizadas del usuario. |
| **2. Consultar estados e historial de intentos fiscales** | `comprobantes:get` *(y `facturacion:get` para tablero/alertas)* | Muestra estado comercial, financiero y columna `Autorizada`, más historial de intentos sin exponer secretos. |
| **3. Verificar en ARCA (solo lectura, sin mutación)** | `comprobantes:get` | Invoca únicamente `FECompConsultar` / `FECompUltimoAutorizado`; nunca llama `FECAESolicitar` ni persiste CAE automáticamente. |
| **4. Emisión fiscal automática al vender/cobrar** | `ventas:set` / `caja:set` (flujo comercial legítimo) | Si la política efectiva es `AUTOMATICA` (o si el operador carece de `facturacion:set`), el flujo comercial dispara autorización automática tras confirmar venta/cobro. |
| **5. Elegir oportunidad de autorización en operaciones elegibles** | `facturacion:set` (+ permiso de la operación comercial) | Permite usar el control `"Solicitar autorización en ARCA"` en `SPEC-FISC-005` solo cuando backend valida elegibilidad. **No concede permiso para resolver inconsistencias.** |
| **6. Solicitar autorización de comprobantes pendientes** | `comprobantes:set` | Incluye acciones contextuales autorizadas en `CajaActual` (`FIS-D11`) y desde `/comprobantes`; validando acceso a `comprobante.SucursalId`. |
| **7. Recuperar autorizaciones confirmadas en ARCA** | `comprobantes:set` | Consolida CAE tras validar coincidencia completa de identidad y payload contra `FECompConsultar`. |
| **8. Reprocesar rechazos definitivos / editar fecha o tipo rechazado** | `comprobantes:set` | Permitido únicamente sobre `RECHAZO_ARCA_CONFIRMADO` o `ERROR_PREVALIDACION` elegible dentro de ventana válida; nunca sobre inciertos, procesando o autorizados. |
| **9. Ejecutar operaciones masivas** | `comprobantes:get` (verificación masiva) / `comprobantes:set` (autorización o reproceso masivo) | Exige sucursal autorizada para cada comprobante del lote; excluye explícitamente históricos sin evidencia e inciertos no verificados. |
| **10. Resolver inconsistencias fiscales y derivar a soporte** | `facturacion_supervision:get/set` (o rol `ADMINISTRADOR` del tenant) | `get`: auditar series bloqueadas e inconsistencias; `set`: única acción supervisada con motivo obligatorio y restricciones estrictas `FIS-D10`. No se asigna automáticamente a operadores ni a `facturacion:set`. |
| **11. Configurar políticas y parámetros fiscales** | `configuracion:get/set` | Administra política predeterminada/sucursal y preferencia inicial (`SPEC-FISC-005`), CUIT, certificados y puntos de venta por sucursal. |
| **`ADMINISTRADOR` y `SUPERADMIN`** | — | **Tienen todas las capacidades de esta matriz (incluida `facturacion_supervision`) sin asignación de rol**, igual que en caja (decisión de Albano, 10/12/2026). |
| **Migración de roles existentes** | — | Empleados actuales **no reciben automáticamente** `comprobantes:set`, `facturacion:set` ni `facturacion_supervision:set`. Conservan sus permisos de venta/caja vigentes (`FIS-D09`). |

---

## 8. Estados fiscales, mapeo visible y política de reintentos

### 8.1 Clasificación integral de estados (técnicos, históricos `FIS-D12` y mapeo visible)

| Estado / Subestado técnico interno | `FacturaElectronica.Estado` compatible | Estado visible (`SPEC-FISC-004`) | Tono visual | Significado operativo exacto | ¿Editable fecha/tipo? | ¿Elegible en lote masivo? |
|---|---|---|---|---|---|---|
| **`NO_FISCAL`** / **`HISTORICO_OTRA_MODALIDAD`** | `null` | **`No aplica`** | Neutral | Documento comercial que legítimamente no requiere ARCA o histórico con otra modalidad fiscal acreditada (`FIS-D12`). | N/A | **No** |
| **`NO_SOLICITADA`** | `null` o `PENDIENTE` sin `CbteNumero` ni envío | **`No`** *(o "No autorizada")* | Neutral | Sujeto a CAE, aún no se solicitó autorización fiscal (ej. delegación permitida en `SPEC-FISC-005`, `PuestoCajaSeparado` antes del cobro, ARCA deshabilitada). | Sí, si aún no tuvo envío ni salió de ventana | **Sí** |
| **`ERROR_PREVALIDACION`** | `null` o `PENDIENTE` sin `CbteNumero`, con fallo local | **`No`** *(con detalle de prevalidación)* | Neutral / aviso contextual | Falló validación local comprobada *antes* de asignar número ni abrir transporte externo (CUIT inválido, falta PV, etc.). No se clasifica como rechazo ARCA. | **Sí** | **Sí** (tras corregir precondición) |
| **`HISTORICO_SIN_EVIDENCIA`** | `null`, o `RECHAZADO` sintético (`DocTipo: 99`, PV legado, sin intento ARCA) | **`No`** *(marca histórica)* | Neutral | Comprobante histórico sin registro fiscal electrónico completo o con rechazo sintético local antiguo sin evidencia real de ARCA (`FIS-D12`). | Solo revisión individual | **No automáticamente** |
| **`PENDIENTE_PROCESAMIENTO`** | `PENDIENTE` en espera de lote/coordinador sin envío abierto | **`Pendiente`** | Espera | La solicitud fue aceptada por PuntoX (p. ej. lote confirmado) y espera ejecución. *(Nunca se usa "Pendiente" para comprobantes que aún no se solicitó autorizar.)* | **Bloqueado** mientras espera | No (ya en lote) |
| **`SOLICITANDO`** | `PENDIENTE` + `LeaseExpiraEn > now()` | **`Procesando`** | Actividad | Solicitud fiscal actualmente en ejecución contra ARCA, con reserva activa y payload congelado persistido. | **Bloqueado** | **No** |
| **`RESULTADO_INCIERTO`** | `PENDIENTE` + `ReservaActiva` + `CbteNumero != null` | **`Por verificar`** | Comprobación | Salió (o pudo haber salido) hacia ARCA sin respuesta definitiva (timeout, red, lease vencido o respuesta tardía sin consolidar). | **Bloqueado** | **No** |
| **`RECHAZO_ARCA_CONFIRMADO`** | `RECHAZADO` con evidencia `Resultado = "R"` | **`Rechazada`** | Error confirmado | ARCA confirmó rechazo definitivo para ese intento; no otorgó CAE ni dejó solicitud en vuelo. | **Sí** (dentro de límites) | **Sí** (reproceso) |
| **`AUTORIZADO`** | `AUTORIZADO` + `CAE` válido | **`Sí`** | Positivo | Autorización confirmada por ARCA y CAE registrado (actual o histórico preservado intacto `FIS-D12`). | **Inmutable** | **No** |
| **`INCONSISTENTE`** | `PENDIENTE`/`RECHAZADO` con divergencia comprobada | **`Inconsistente`** | Intervención | Divergencia comprobada entre BD local y ARCA (ej. emisión externa distinta en ese `CbteNumero`). Bloqueado hasta supervisión (`FIS-D10`) o soporte. | **Bloqueado** | **No** |

### 8.2 Matriz común de estados, errores y acciones permitidas (`SPEC-FISC-003/004/005`)

| Estado visible | Situación técnica | Acción principal en UI / API | Política de reintento y restricción |
|---|---|---|---|
| **`No`** | `NO_SOLICITADA` o `ERROR_PREVALIDACION` (fallo comprobado anterior al envío) | **Autorizar** (`comprobantes:set`) | Permite nueva solicitud cuando exista constancia de no envío previo y precondiciones válidas; excluye `HISTORICO_SIN_EVIDENCIA` de envío masivo automático. |
| **`Pendiente`** | `PENDIENTE_PROCESAMIENTO` (aceptada en lote/cola) | **Consultar estado del procesamiento** (`comprobantes:get`) | No lanza segundo envío paralelo. Cancelar en lote solo afecta ítems aún en `Pendiente` sin solicitud iniciada. |
| **`Procesando`** | `SOLICITANDO` (lease vigente) | **Consultar progreso** (`comprobantes:get`) | Bloqueado contra reintento concurrente (`409 Conflict`). |
| **`Sí`** | `AUTORIZADO` | **Ver detalle, imprimir o compartir** (`comprobantes:get` / `ventas:get`) | Terminal e inmutable; prohibida una segunda solicitud para el mismo comprobante. |
| **`Rechazada`** | `RECHAZO_ARCA_CONFIRMADO` | **Consultar error, corregir cuando corresponda y reprocesar** (`comprobantes:set`) | Muestra motivo informado por ARCA; corrección permitida dentro de restricciones vigentes y nuevo envío mediante coordinador fiscal. |
| **`Por verificar`** | `RESULTADO_INCIERTO` (timeout, caída, lease vencido) | **Verificar en ARCA** (`comprobantes:get`) → acción separada **Recuperar autorización** (`comprobantes:set`) | Exige verificación/recuperación segura antes de cualquier nueva solicitud; prohibido reemitir automáticamente. Error temporal en consulta permite reintentar consulta sin emitir. |
| **`Inconsistente`** | `INCONSISTENTE` | **Consultar evidencia y resolver mediante supervisión autorizada** (`facturacion_supervision:set`) | Prohibido forzar CAE, borrar intentos o liberar reservas inciertas arbitrariamente (`FIS-D10`). |
| **`No aplica`** | `NO_FISCAL` / `HISTORICO_OTRA_MODALIDAD` | Acciones comerciales correspondientes | Nunca participa en flujos ARCA. |

> **Automatización futura:** queda abierta la posibilidad de automatizar verificaciones, recuperaciones y reintentos demostrablemente seguros en futuras iteraciones, manteniendo todas las garantías de coordinación persistente, *fencing* y recuperación; no se impone ahora ningún cron, worker ni cola especulativa (límites y estrategia corresponden al `plan.md` futuro).

---

## 9. Coordinación persistente, concurrencia y recuperación

### 9.1 Ciclo de coordinación con *Lease*, *Fencing* y *Reserva durable*

Cada operación que intenta solicitar/recuperar autorización en una serie fiscal `(CuitEmisor, EntornoProduccion, PuntoVenta, CbteTipo)` ejecuta fases cortas de BD:

1. **Fase 1 — Prevalidación y verificación de acceso (TX corta)**:
   - Valida permiso efectivo del operador y autorización sobre `comprobante.SucursalId` (nunca basta `x-sucursal-id`). Si perdió permiso antes de iniciar la acción, rechaza con `403`.
   - Si el comprobante ya es `AUTORIZADO`, retorna idempotente. Si es `INCONSISTENTE` o `HISTORICO_SIN_EVIDENCIA` en acción masiva, rechaza/excluye explícitamente.
   - Valida reglas locales (plan AFIP, certificados configurados, `PuntoVentaAfip > 0`, receptor, `CbteFch`, `ImpTotal`, `CbtesAsoc` si NC/ND). Si falla aquí: registra `ERROR_PREVALIDACION` **sin adquirir reserva ni asignar `CbteNumero`**.
   - Si el comprobante ya tiene `RESULTADO_INCIERTO` con `CbteNumero != null`, deriva al **Flujo de Recuperación (§9.2)** y **nunca** solicita un número nuevo.

2. **Fase 2 — Adquisición condicional de *Lease* y *Fencing* sobre `SerieFiscal` (TX corta)**:
   - Localiza o crea la fila única `SerieFiscal` por `(CuitEmisor, EntornoProduccion, PuntoVenta, CbteTipo)` **sin `TenantId`** (`FIS-D08`), bajo `SELECT ... FOR UPDATE` breve.
   - **Barrera de reserva activa**: si `SerieFiscal.ReservaActivaIntentoId != null`, **ninguna otra operación de esa serie puede asignar un número nuevo**; la solicitud actual falla rápido (`409` / "Serie fiscal aguardando verificación de intento previo") o ejecuta verificación segura previa del intento bloqueante, conservando la reserva hasta contar con evidencia suficiente.
   - Si existe `LeaseOwner` con `LeaseExpiraEn > now()`, rechaza rápido (`409 Conflict` reintentable) sin romper exclusión mutua.
   - Si `ReservaActivaIntentoId == null` y el lease está libre o expirado sin reserva en curso: ejecuta **reclamo condicional** asignando `LeaseOwner = intentoId`, incrementando `FenceToken = FenceToken + 1` y fijando `LeaseExpiraEn = now() + TTL`. **Commit inmediato.**
   - **Renovación controlada**: solo si un subpaso previo al envío requiere extender TTL, actualiza `LeaseExpiraEn` verificando `WHERE LeaseOwner = :owner AND FenceToken = :fence AND LeaseExpiraEn > now()`.

3. **Fase 3 — Numeración, snapshot durable previo al envío y llamado ARCA**:
   - Fuera de TX: consulta `FECompUltimoAutorizado(PtoVta, CbteTipo)` y calcula `nextCbteNro = ultimo + 1`.
   - **TX corta 3B (escritura protegida por *fencing* + persistencia previa al envío)**:
     - Verifica condicionalmente `SerieFiscal` con `WHERE LeaseOwner = :owner AND FenceToken = :fence AND LeaseExpiraEn > now()`. Si perdió ownership/fence (ej. proceso pausado), aborta limpiamente sin llamar a ARCA.
     - Verifica que ningún otro comprobante en esa serie posea `nextCbteNro` en `AUTORIZADO` o `RESULTADO_INCIERTO` (prohibido borrar `feConflicto`).
     - Persiste durablemente **antes** de despachar `FECAESolicitar`: `IntentoFacturaElectronica` (`SOLICITANDO`, `FenceTokenUsado`, `CuitEmisor`, `EntornoProduccion`, `PuntoVenta`, `CbteTipo`, `CbteNumero = nextCbteNro`, `CbteFch`, `PayloadNormalizado` completo incluyendo `Concepto`, `DocTipo`, `DocNro`, `CondicionIVAReceptorId`, `MonId`, `MonCotiz`, importes desglosados, `Iva`, `Tributos` futuros, `CbtesAsoc`, **sin secretos**) y actualiza `SerieFiscal.ReservaActivaIntentoId = intento.Id`. Commit inmediato.
   - **Llamado externo fuera de toda TX**: despacha `FECAESolicitar` con el payload congelado exacto.

4. **Fase 4 — Consolidación protegida por *fencing* y procesos tardíos**:
   - **TX corta 4**: toda escritura final verifica condicionalmente `WHERE Id = :serieId AND LeaseOwner = :owner AND FenceToken = :fence` **antes** de liberar la serie.
   - **Si sigue siendo propietario vigente (`owner + fence` coinciden):**
     - **ARCA `Resultado = "A"` con CAE**: consolida `AUTORIZADO` (guardando `FechaAutorizacionArca` devuelta y fecha de consolidación), recalcula `DatosImpresion` (`SPEC-COMP-001 D2`), **libera `LeaseOwner` y `ReservaActivaIntentoId = null`**.
     - **ARCA `Resultado = "R"` explícito verificable**: registra `RECHAZO_ARCA_CONFIRMADO`, **libera `LeaseOwner` y `ReservaActivaIntentoId = null`** porque existe prueba positiva de rechazo de ese número.
     - **Error de red, timeout, HTTP `5xx` o caída tras abrir transporte**: marca `RESULTADO_INCIERTO` (`Por verificar`), **libera `LeaseOwner` (`null`) pero MANTIENE `ReservaActivaIntentoId`** para proteger la serie hasta contar con evidencia suficiente.
   - **Si un proceso zombi despierta tras perder `LeaseOwner`/`FenceToken`:**
     - **Antes de enviar a ARCA:** el chequeo condicional de Fase 3B aborta sin despachar solicitud externa.
     - **Después de enviar / respuesta tardía tras perder el lease:** la escritura condicional detecta `fenceMismatch` (`0 rows updated`). Tiene prohibido liberar `ReservaActivaIntentoId` o modificar `SerieFiscal`. Persiste registro append-only (`RespuestaTardiaObservada` en su `IntentoFacturaElectronica` original) para auditoría o verificación/consolidación segura sin pisar al propietario vigente.

### 9.2 Recuperación segura y manejo conservador de la incertidumbre

1. **Verificar en ARCA (Solo lectura — `comprobantes:get`)**:
   - Lee identidad congelada original del intento (`CuitEmisor`, `EntornoProduccion`, `PuntoVenta`, `CbteTipo`, `CbteNumero`). Nunca sustituye por configuración modificada posteriormente.
   - Consulta `FECompConsultar(PtoVta, CbteTipo, CbteNumero)`. Nunca llama `FECAESolicitar`, ni consolida CAE en BD, ni incrementa contadores de intentos de emisión.
   - Error transitorio de ARCA/WSAA devuelve falla temporal de consulta; **no** transiciona a `INCONSISTENTE`.

2. **Recuperar autorización (`comprobantes:set`)**:
   - Adquiere lease/fencing condicional sobre `SerieFiscal`.
   - Llama `FECompConsultar` con la identidad congelada original y normaliza respuesta y payload usando el contrato oficial WSFEv1 del **Manual para el Desarrollador ARCA v4.8, revisión 01/12/2026**, sección `FECompConsultar` ([manual oficial](https://www.arca.gob.ar/ws/documentacion/manuales/manual-desarrollador-ARCA-COMPG.pdf); índice oficial de versiones [Ayuda Web Services ARCA](https://www.arca.gob.ar/fe/ayuda/webservice.asp)). Para un intento individual, `CbteDesde` y `CbteHasta` deben coincidir ambos y exactamente con el `CbteNumero` reservado; `CbteNro` aparece en la solicitud, no se presume en la respuesta.
   - Registrar por campo si es enviado localmente, devuelto por ARCA, comparable, no comparable o ausente. Respuesta del manual: cabecera `Concepto`, `DocTipo`, `DocNro`, `CbteDesde`, `CbteHasta`, `CbteFch`, `ImpTotal`, `ImpTotConc`, `ImpNeto`, `ImpOpEx`, `ImpTrib`, `ImpIVA`, `FchServDesde`, `FchServHasta`, `FchVtoPago`, `MonId`, `MonCotiz`; `CbtesAsoc[]` (`Tipo`, `PtoVta`, `Nro`); `Tributos[]` (`Id`, `Desc`, `BaseImp`, `Alic`, `Importe`); `Iva[]` (`Id`, `BaseImp`, `Importe`); `Opcionales[]` (`Id`, `Valor`); `Compradores[]` (`DocTipo`, `DocNro`, `Porcentaje`); `PeriodoAsoc` (`FchDesde`, `FchHasta`); y respuesta/autorización `Resultado`, `CodAutorizacion`, `EmisionTipo`, `FchVto`, `FchProceso`, `Observaciones`, `PtoVta`, `CbteTipo`. Canonizar orden de colecciones, escala decimal, fechas vacías/opcionales antes de comparar. `CondicionIVAReceptorId` puede ser dato del request/payload local, pero no se exige en la respuesta de `FECompConsultar` porque no figura en ese contrato. No fabricar comparación para un dato no devuelto.
   - Diferencias en campos efectivamente devueltos impiden consolidación automática. La suma de todos los campos recuperables tampoco demuestra identidad cuando dos payloads distintos son indistinguibles en la respuesta; coincidencia sólo de importe/receptor es insuficiente. Esa ambigüedad queda bloqueada para consolidación automática, conserva reserva y se deriva a supervisión/soporte.
   - **Caso A — Coincidencia comprobable y `CAE` presente, sin colisión ni ambigüedad material:** sólo consolida si el mapeo uno-a-uno, el rango del número y todos los campos recuperables comparables coinciden; registra campos faltantes/opcionales y cualquier limitación. Guarda `FechaAutorizacionArca` (y `FechaRegistroRecuperacionArca` aparte en `SPEC-FISC-005`), consolida `DatosImpresion` y libera `ReservaActivaIntentoId`. *(Coincidencia de importe, fecha y receptor no basta.)*
   - **Caso B — `FECompConsultar` muestra un comprobante DISTINTO en ese número:** divergencia confirmada -> pasa a **`INCONSISTENTE`** manteniendo serie protegida hasta resolución supervisada / soporte (`FIS-D10`).
   - **Caso C — `FECompConsultar` informa inexistencia (aun cuando `FECompUltimoAutorizado < CbteNumero`):** **NO libera automáticamente la reserva incierta ni habilita reemitir nuevo número**, dado que una solicitud potencialmente despachada puede seguir en tránsito o proceso zombi. Mantiene `RESULTADO_INCIERTO` (`Por verificar`) y reserva fiscal hasta contar con prueba positiva demostrable de no envío o confirmación resolutiva segura.
   - **Caso D — Error transitorio de ARCA/red durante recuperación:** mantiene `RESULTADO_INCIERTO` y su reserva intacta; **nunca** marca `INCONSISTENTE`.

3. **Resolución supervisada de inconsistencias (`facturacion_supervision:set`, `FIS-D10`)**:
   - Requiere motivo obligatorio (auditable) + `facturacion_supervision:set` + acceso a tenant y sucursal.
   - **Prohibiciones absolutas:** ingresar un CAE arbitrario manualmente; vincular autorización de otro comprobante; alterar importes, fechas o receptor para forzar coincidencia; eliminar `FacturaElectronica` o `IntentoFacturaElectronica`; cancelar solicitud incierta sin sustento o liberar numeración por mera decisión del operador.
   - Los casos irresolubles desde reglas verificables permanecen bloqueados (`INCONSISTENTE`) y se derivan a soporte técnico exportando trazabilidad sanitizada.

4. **Suspensión tras reserva durable y antes de invocar SOAP:** la reserva/número y el intento `SOLICITANDO` ya persistidos se tratan conservadoramente como solicitud potencialmente enviada aunque el proceso se suspenda justo antes de abrir SOAP. Vencer el lease no libera el número ni autoriza solicitud conflictiva. El owner antiguo verifica el `FenceToken` inmediatamente antes de entrar al límite externo; si ya no lo posee, no inicia deliberadamente la llamada. Se reconoce que existe una ventana no atómica entre esa última comprobación local y el envío externo: después de ese punto cualquier crash/timeout se trata como resultado potencialmente incierto y se recupera sobre el mismo número/payload, nunca reasignándolo por expiración. Toda mutación final está fenced; una respuesta tardía se adjunta como evidencia y no puede sobrescribir estado/serie con un token vencido.

### 9.3 Correcciones obligatorias sobre `bulk-reprocesar` y `PATCH /api/comprobantes`

- `bulk-reprocesar`: valida acceso a `comprobante.SucursalId`; excluye `AUTORIZADO`, `PENDIENTE_PROCESAMIENTO`, `SOLICITANDO`, `RESULTADO_INCIERTO`, `INCONSISTENTE` e **`HISTORICO_SIN_EVIDENCIA`**; ordena por `CbteFch ASC, Fecha ASC, Id ASC`; corrige `parseDateFromString` con mediodía ART (`fechaComprobante.ts`); elimina creación de `RECHAZADO` sintético (`Configuracion.PuntoVenta` + `DocTipo: 99`). En las tareas futuras de SPEC-FISC-003 revisar expresamente el handler masivo, su reproceso individual, `facturacion.service`, `arca.service`, `CajaActual` y consumidores de ventas, cobros, NC/ND y FISC-004; reutilizar `autorizarComprobante()` existente, sin rutas paralelas. Migrar consumidores, retirar generación sintética conservando históricos/incompletos y agregar regresiones. La habilitación productiva de modalidades de caja queda bloqueada mientras exista una ruta que genere el registro sintético inseguro.
- `PATCH /api/comprobantes`: valida sucursal; permite editar fecha/tipo únicamente en `RECHAZO_ARCA_CONFIRMADO`, `ERROR_PREVALIDACION` o `NO_SOLICITADA`; al corregir un rechazo confirmado limpia datos del intento viejo en `FacturaElectronica` preservando el intento histórico en `IntentoFacturaElectronica`.

---

## 10. Reglas de negocio, trazabilidad y modelos conceptuales

- **F3-RN-01 (Unicidad real sin `TenantId`)**: Serie y unicidad autorizada determinadas por `(CuitEmisor, EntornoProduccion, PuntoVenta, CbteTipo[, CbteNumero])` (`FIS-D08`).
- **F3-RN-02 (Preservación histórica `FIS-D12`)**: Autorizaciones previas intactas. No inferir `CuitEmisor`/`Entorno` desde configuración actual sin evidencia verificable.
- **F3-RN-03 (No falsificar rechazos sintéticos)**: Fallos pre-envío o sintéticos locales nunca se clasifican como `RECHAZO_ARCA_CONFIRMADO`.
- **F3-RN-04 (Sin secretos en auditoría)**: Certificados `.crt`, `.key` y `Token`/`Sign` WSAA nunca se guardan en auditoría ni logs.
- **F3-RN-05 (Independencia financiera)**: Ninguna acción o bloqueo fiscal altera `FormaPago`, caja, stock ni cierres (`SPEC-CAJA-001/002`).
- **F3-RN-06 (Historial append-only)**: Ningún intento o consulta se sobrescribe o borra; consultas `Verificar en ARCA` no incrementan intentos de emisión.

### 10.1 Modelo conceptual de trazabilidad y lotes *(diseño físico en futuro `plan.md`)*

1. **`SerieFiscal`**: coordinador único por `(CuitEmisor, EntornoProduccion, PuntoVenta, CbteTipo)` sin `TenantId` (`LeaseOwner`, `FenceToken`, `LeaseExpiraEn`, `ReservaActivaIntentoId`, `UltimoCbteAutorizado`, `UltimaFechaCbte`).
2. **`IntentoFacturaElectronica`** (alimenta sección *Historial fiscal / Intentos de autorización* en detalle del comprobante): `IntentoNumero`, `IntentoId` (UUID), `TipoAccion` (`SOLICITUD_INICIAL` | `NUEVO_INTENTO` | `VERIFICACION` | `RECUPERACION` | `REPROCESO` | `RESOLUCION_SUPERVISADA`), `UsuarioId` / `ProcesoOrigen`, identidad/payload normalizados sin secretos, `EstadoIntento`, `Resultado`, códigos/mensaje de error, `LoteId` opcional, `EvidenciaVerificacionRecuperacion`, `Motivo` (solo excepciones sensibles), `CreatedAt`. Una respuesta tardía se registra en evento append-only o mecanismo equivalente ya disponible, vinculada al intento, con token usado, fecha, resultado y huella/evidencia sanitizada; no se sobreescribe un único campo singular que pierda eventos. Separar coordinador mutable, intento original, observaciones/evidencias y resolución final. No crear una tabla adicional si un modelo existente satisface append-only.
3. **`LoteAutorizacionFiscal` + ítems** (alimenta vista *Actividad fiscal* de `SPEC-FISC-004`): `Id`, `TenantId`, `UsuarioIniciadorId`, `FechaCreacion`, `FechaFinalizacion`, `TipoAccion` (`VERIFICACION_MASIVA` | `SOLICITUD_MASIVA` | `REPROCESO_MASIVO`), `TotalSeleccionados`, `CantidadElegibles`, `CantidadExcluidos`, `CantidadProcesada`, desglose de resultados (`Autorizados`, `Rechazados`, `PorVerificar`, `Omitidos`, `Pendientes`), `EstadoGeneral`, progreso y detalle por `ComprobanteId`. No depende de que el navegador siga abierto; cancelar un lote únicamente afecta ítems aún en `Pendiente` sin solicitud iniciada.

---

## 11. Compatibilidad histórica y plan de transición (sin ejecutar migraciones)

| Condición encontrada en BD preexistente | Clasificación al migrar | Tratamiento requerido |
|---|---|---|
| `FacturaElectronica` con `Estado = "AUTORIZADO"` y `CAE != null` | `AUTORIZADO` (`Sí`) | Preservada 100% intacta. Campos faltantes quedan `NULL` salvo completado con evidencia verificable (`FIS-D12`). |
| `FacturaElectronica` con `Estado = "PENDIENTE"` y `CbteNumero > 0` | `RESULTADO_INCIERTO` (`Por verificar`) | Conserva su número y reserva bloqueante para verificación vía `FECompConsultar`. |
| `FacturaElectronica` con `Estado = "PENDIENTE"` sin `CbteNumero` | `HISTORICO_SIN_EVIDENCIA` (`No`) | No se asume rechazo ni entra en lote automático sin revisión. |
| `FacturaElectronica` con `Estado = "RECHAZADO"` y respuesta real `Resultado = "R"` de ARCA (`CbteNumero > 0`) | `RECHAZO_ARCA_CONFIRMADO` (`Rechazada`) | Habilita corrección y reproceso controlado. |
| `FacturaElectronica` con `Estado = "RECHAZADO"` sintético (`DocTipo: 99`, `CbteNumero: 0` o PV legado sin respuesta WSFEv1) | `HISTORICO_SIN_EVIDENCIA` (`No`) | Nunca se clasifica como `RECHAZO_ARCA_CONFIRMADO` ni entra en lote automático (`FIS-D12`). |
| Comprobante tipo fiscal sin `FacturaElectronica` | `HISTORICO_SIN_EVIDENCIA` (antiguos) o `NO_SOLICITADA` (flujo vigente) / `HISTORICO_OTRA_MODALIDAD` (si acreditada) | Preflight previo distingue históricos incompletos; no se inventan datos faltantes. |

---

## 12. Criterios de aceptación y pruebas adicionales obligatorias

Además de las pruebas base de concurrencia, permisos e integridad financiera, el `plan.md` deberá incluir pruebas verificables con **PostgreSQL real** y **mock controlado de WSFEv1** para todos los escenarios siguientes:

```gherkin
Feature: Integridad, fencing, recuperación e históricos (SPEC-FISC-003)

  Scenario: Proceso suspendido antes del envío que reanuda tras vencer el lease
    Given Proceso A adquirió LeaseOwner A y FenceToken 10 sobre la serie (CUIT X, prod, PV 4, Factura B)
    And Proceso A queda suspendido antes de ejecutar Fase 3B
    When expira LeaseExpiraEn (sin haberse marcado envío externo) y Proceso B toma LeaseOwner B con FenceToken 11
    And Proceso A despierta e intenta escribir Fase 3B y enviar a ARCA
    Then la escritura condicional de Proceso A con FenceToken 10 falla con 0 filas afectadas
    And Proceso A aborta sin invocar FECAESolicitar y sin alterar el lease de Proceso B

  Scenario: El proceso se suspende después de guardar la reserva durable y antes de SOAP
    Given Proceso A confirmó en PostgreSQL número, payload congelado, intento SOLICITANDO y reserva activa con FenceToken 20
    When Proceso A se suspende inmediatamente antes de invocar FECAESolicitar y vence su lease
    And Proceso B obtiene FenceToken 21 para la misma serie
    Then la reserva durable impide asignar ese número a otro comprobante aunque FECompConsultar aún diga que no existe
    And A no inicia deliberadamente SOAP si su última comprobación local detecta que perdió el fencing
    And cualquier desenlace incierto después de esa frontera se recupera sobre el mismo intento/número y ninguna respuesta tardía con token 20 muta estado o serie

  Scenario: Respuesta tardía de ARCA después de cambio de propietario
    Given Proceso A envió FECAESolicitar con FenceToken 10 y ReservaActiva asignada al intento 501
    When expira su lease, Proceso B toma FenceToken 11 (sin emitir nuevo número porque 501 conserva ReservaActiva)
    And luego llega la respuesta HTTP tardía de Proceso A con CAE para 501
    Then Proceso A no puede liberar LeaseOwner ni sobrescribir SerieFiscal porque su FenceToken 10 ya no es vigente
    And registra la respuesta tardía como evidencia auditable sobre el intento 501 para su consolidación segura

  Scenario: Solicitud potencialmente activa aunque FECompConsultar informe inexistencia
    Given el intento 502 asignó CbteNumero 120 y quedó en RESULTADO_INCIERTO tras un timeout
    When Verificar o Recuperar recibe de FECompConsultar que 120 aún no figura y FECompUltimoAutorizado = 119
    Then el sistema NO libera automáticamente la reserva fiscal del 120 ni autoriza asignar el 120 a otra factura
    And mantiene la protección de la serie hasta contar con evidencia suficiente

  Scenario: Verificación concurrente con recuperación sobre el mismo comprobante
    Given el intento 503 está en RESULTADO_INCIERTO
    When un operador ejecuta Verificar (comprobantes:get) al mismo tiempo que otro ejecuta Recuperar (comprobantes:set)
    Then Verificar solo lee sin adquirir escritura ni mutar el comprobante
    And Recuperar serializa con lease/fencing y aplica una sola transición atómica

  Scenario: Mutación de configuración fiscal durante una solicitud activa
    Given el intento 504 inició con PuntoVenta = 4 y CUIT emisor original
    When durante el vuelo de FECAESolicitar un administrador cambia PuntoVentaAfip de la sucursal a 5
    Then la consolidación y cualquier recuperación posterior del intento 504 usan PuntoVenta = 4 y la identidad congelada original

  Scenario: Dos tenants compartiendo misma identidad fiscal en homologación (FIS-D08)
    Given Tenant 1 y Tenant 2 configuran en homologación el mismo CUIT de pruebas, entorno homologación y PuntoVenta 4
    When ambos solicitan Factura B concurrentemente
    Then SerieFiscal serializa sobre la clave única (CUIT, homologación, 4, 6) sin fragmentar por TenantId
    And nunca colisionan en el mismo CbteNumero ni se borran evidencias mutuamente

  Scenario: Emisión externa concurrente detectada en ARCA
    Given el intento 505 reservó CbteNumero 125 para Cliente A por $10.000
    And alguien emitió manualmente en "Comprobantes en línea" el mismo CbteNumero 125 para Cliente B o distinto payload
    When se ejecuta Recuperar sobre el intento 505
    Then el matching normaliza y compara todos los campos que FECompConsultar devuelve, incluido rango CbteDesde/Hasta e IVA/tributos
    And registra campos opcionales ausentes y no exige CondicionIVAReceptorId si la respuesta oficial no lo devuelve
    And si la respuesta no permite distinguir de manera inequívoca los payloads, no consolida automáticamente
    And marca el intento como INCONSISTENTE bloqueado para resolución supervisada / soporte (sin asignar el CAE externo)

  Scenario: Error transitorio durante recuperación no genera falso INCONSISTENTE
    Given el intento 506 está en RESULTADO_INCIERTO
    When al recuperar se produce un timeout o HTTP 503 de ARCA
    Then el intento permanece en RESULTADO_INCIERTO con su reserva activa, sin pasar a INCONSISTENTE

  Scenario: Rechazo sintético histórico y datos históricos incompletos (FIS-D12)
    Given existen comprobantes históricos con RECHAZADO sintético (DocTipo 99) o FacturaElectronica incompleta
    Then no se clasifican como RECHAZO_ARCA_CONFIRMADO
    And se excluyen automáticamente de bulk-reprocesar sin inventar CUIT ni entorno desde configuración actual

  Scenario: Pérdida de permisos antes de iniciar una acción fiscal
    Given un usuario tenía comprobantes:set en pantalla pero le fue revocado el permiso o acceso a la sucursal
    When ejecuta Solicitar, Recuperar o Reprocesar
    Then el servidor rechaza con 403 sin adquirir lease ni mutar estado

  Scenario: Gate productivo obligatorio para COMPARTIDA y POR_USUARIO
    Given el núcleo fiscal aún no implementó y aprobó los tests con PostgreSQL real de SPEC-FISC-003
    Then no se habilitan en producción las modalidades COMPARTIDA ni POR_USUARIO
    And la implementación y pruebas de cajas en entorno DEV continúan sin bloqueo
```

---

## 13. Referencias normativas y cierre de decisiones

- **Referencias normativas directas:** ver detalle verificado en [SPEC-FISC-005 §5](../politicas-autorizacion-fiscal/spec.md#5-marco-normativo-y-matriz-de-elegibilidad-fiscal) (`RG N° 1415/2003 Art. 13`, `RG N° 4290/2018`, `RG N° 4291/2018`, `RG N° 4540/2019`, `Manual WSFEv1 v4.8`).
- **Decisiones cerradas:**
  - `PD-F3-01` -> **Resuelta por `FIS-D08`** (serie única real sin `TenantId` incluso en homologación).
  - `PD-F3-02` -> **Resuelta por `FIS-D09`** (no otorgar nuevos permisos fiscales sensibles automáticamente en migración; preservar accesos comerciales vigentes).
  - `PD-F3-03` -> **Resuelta por `FIS-D10`** (resolución supervisada acotada con prohibición de manipular CAE/importes/reservas; casos irresolubles se derivan bloqueados a soporte).
- **Pendiente de diseño físico (`plan.md` futuro):** nombres exactos de tablas/columnas en Prisma (`SerieFiscal`, `IntentoFacturaElectronica`, `LoteAutorizacionFiscal`), estrategia de ejecución masiva resiliente sobre Vercel/PostgreSQL y timeouts acotados en `@arcasdk/core`.
