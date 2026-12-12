# 👤 Especificación Técnica (SDD): Núcleo de cajas — `POR_USUARIO` y consolidados

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-CAJA-002` *(núcleo — Etapa 2)* |
| **Número de seguimiento** | `27` (en mapa de dependencias; funcionalidad transversal, no exclusiva del Portal de Proveedores) |
| **Versión** | `1.4.2` |
| **Estado** | 🟢 **IMPLEMENTADA EN DEV (11/12/2026)**. Aprobada por Albano el 10/12/2026 (1.4.0); [plan.md](plan.md) ✅ aprobado el 11/12/2026 (D1 y D3; D2 descartada), [task.md](task.md) ✅ aprobado el 11/12/2026 y ejecutado (T01–T17). Sin migración. **`POR_USUARIO` no se usa con clientes reales hasta implementar y verificar SPEC-FISC-003** (regla de proceso, sin flags en el código) |
| **Fecha de actualización** | 2026-12-11 |
| **Clasificación** | Núcleo transversal de PuntoX; disponible para comercios generales y proveedores sin depender de `Tenant.Tipo` ni del Portal de Proveedores |
| **Módulos relacionados** | Caja, Supervisión de Caja, Ventas/POS, Cobros diferidos, Cuenta Corriente, Compras, Pagos a Proveedores, Gastos, NC/ND/Devoluciones, Configuración, Sucursales, Roles y Reportes |
| **Depende de** | [SPEC-CAJA-001 v2.2.1](../caja-compartida/spec.md) ([plan.md](../caja-compartida/plan.md), [task.md](../caja-compartida/task.md)), [SPEC-VENT-001](../orquestacion-venta-compra/spec.md), [SPEC-COR-001](../../correcciones-auditoria/spec.md), [SPEC-CTA-001](../plazo-pago-deuda-vencida/spec.md) |
| **Gate productivo** | **No habilitar `POR_USUARIO` en producción** sin: (1) `SPEC-CAJA-001` implementada y validada, (2) requisitos de `SPEC-CAJA-002` implementados y validados, (3) gate obligatorio de [SPEC-FISC-003 v1.3.0](../../integridad-concurrencia-fiscal/spec.md) aprobado en PostgreSQL real, (4) pruebas reales de concurrencia/revocación y gate financiero/fiscal completo |
| **Integración relacionada** | [SPEC-FISC-004 v1.2.1](../../gestion-general-comprobantes/spec.md), [SPEC-FISC-005](../../politicas-autorizacion-fiscal/spec.md), [SPEC-PAGO-001 v0.4.0](../../gestion-medios-pago/spec.md), [flujo-y-reglas.md](../flujo-y-reglas.md) |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-09 | Borrador funcional inicial de modalidad `POR_USUARIO`, `CAJA-4`, monitor multicaja y consolidados de lectura. |
| 1.1.0 | 2026-12-09 | Aprobación funcional conjunta (09/12/2026) ratificando carácter transversal y dependencia de `SPEC-CAJA-001 v2`. |
| 1.2.0 | 2026-12-10 | Consolidación (`CAJA-002-CIERRE-01`): amplía el núcleo de `SPEC-CAJA-001 v2.1.2` sin duplicar servicios; formaliza matriz de reutilización sobre `SPEC-CAJA-001`, contratos de `buscarCajaAbierta()` y consumidores verificados en código, flujos completos (ventas, diferidos, CtaCte, compras, gastos, NC/ND, devoluciones, B2B y rendiciones), revocación de permisos, concurrencia en cierre de últimas cajas, monitor de múltiples cajas, consolidación financiera por sucursal/tenant de solo lectura, compatibilidad con `PAGO-D01..D09` y `SPEC-FISC-003..005 v1.1.0`, **Matriz de evolución y retirada de código obsoleto**, wireframes breves y 42 criterios de aceptación verificables. |
| 1.3.0 | 2026-12-10 | CONSOLIDACION-FINAL-01: agrega dos criterios PostgreSQL para ordenar revocación del responsable frente al último cierre operativo, con revocación siempre no bloqueante por motivos comerciales; precisa que la estrategia de unicidad sigue en decisión conjunta antes de CAJA-001 T03. No cambia modalidad, reglas financieras ni alcance de consolidación. |
| 1.4.0 | 2026-12-10 | **Decisiones de Albano al revisar:** (1) `CAJA-4` pasa a ser por sucursal: un usuario puede tener una caja abierta en cada sucursal a la vez. (2) `ADMINISTRADOR` y `SUPERADMIN` tienen todas las capacidades de `caja_supervision` (monitor, consolidados y cierre excepcional) sin asignación de rol; `SUPERADMIN` deja de estar excluido. El resto de la spec se aprueba como está. |
| 1.4.1 | 2026-12-11 | **Corrección de Albano (11/12/2026):** el escenario 06 (aperturas concurrentes del mismo usuario) se acota a la misma sucursal; en sucursales distintas se permiten ambas, coherente con `CAJA-4` por sucursal (v1.4.0) y el escenario 05. |
| 1.4.2 | 2026-12-11 | **Implementada en DEV (T01–T17).** Sin cambios de alcance ni de reglas. Estado a 🟢. Decisiones del plan aprobado y de la implementación: D1 (las escrituras toman `caja:{t}:{s}` compartido; apertura, cierre, cambio de modalidad y baja de sucursal, exclusivo), D2 descartada (sin interruptor en código; el gate FISC-003 es regla de proceso) y D3. Rutas nuevas `GET /api/cajas/abiertas` y `GET /api/cajas/consolidado`; `resumenDia`, `buscarCajaAbierta()` y `modalidadCajaPredeterminadaDisponible` retirados; `tipoCierre=ORDINARIO` no incluye los cierres anteriores al snapshot (confirmado por Albano el 11/12/2026); un `lock_timeout` de una consulta del ORM responde 409 `CONCURRENCIA`. Verificación: concurrencia PostgreSQL de 58 escenarios y fase 7 E2E de 25 tests; el resultado de la suite E2E completa de cierre se registra en [task.md](task.md). |

---

## 1. Resumen ejecutivo

[SPEC-CAJA-001](../caja-compartida/spec.md) evoluciona el núcleo de caja de PuntoX para soportar `TURNO_UNICO` y `COMPARTIDA` (una sesión abierta por sucursal). Sin embargo, supermercados, mayoristas, distribuidoras y comercios con múltiples puestos necesitan que cada cajero autorizado opere simultáneamente **su propia caja individual dentro de la misma sucursal**, con arqueo y responsabilidad independiente y visibilidad consolidada para supervisión.

`SPEC-CAJA-002` extiende **el mismo núcleo financiero y de sesión** de `SPEC-CAJA-001` para habilitar la modalidad **`POR_USUARIO`** (`CAJA-1`, `CAJA-3`, `CAJA-4`, `CAJA-8`):
1. Múltiples usuarios autorizados pueden mantener abierta y operar simultáneamente **su propia caja** en la misma sucursal, conservando **máximo una caja propia abierta por usuario en cada sucursal** (`CAJA-4`); un usuario puede tener cajas abiertas en distintas sucursales a la vez.
2. Reutiliza íntegramente `ModalidadCaja`, locks transaccionales, autoría, clasificador por `FormaPago.Id`, `ResumenFinancieroCierre v1`, arqueo individual, cierre ordinario/excepcional y `caja_supervision`. **No** crea un servicio paralelo (`CajaUsuarioService` / `CajaCompartidaService`) ni una segunda entidad de sesión.
3. Añade **Monitor de múltiples cajas** y **Consolidados de solo lectura por sucursal y por tenant** (limitados a sucursales autorizadas), separando estrictamente efectivo esperado abierto, flujos del período y arqueos históricos cerrados, sin permitir gastos/transferencias desde consolidados ni diseñar Tesorería.
4. Sustituye y unifica mecanismos heredados del código actual (`soloAbierta` por `findFirst` sin titular, `resumenDia=true` con hora UTC y acumuladores) para impedir código muerto y duplicación contable.

---

## 2. Problema actual y brecha frente a código existente y `SPEC-CAJA-001`

Es obligatorio distinguir tres planos reales (relevados sobre rama `Varela-features-v1`, commit `9e47fe6`):

| Plano | Qué existe o está definido | Estado actual real | Limitación para `POR_USUARIO` |
|---|---|---|---|
| **A. Código actual en el repo** | `buscarCajaAbierta()` filtra por `UsuarioAperturaId` + `SucursalId` (`src/lib/caja/buscarCajaAbierta.ts`). `GET /api/caja?soloAbierta=true` y `PATCH /api/caja?accion=cerrar` hacen `findFirst` por `TenantId + SucursalId` **sin titular** (`src/app/api/caja/route.ts:272, 949`). `POST /api/caja` bloquea si hay *cualquier* caja abierta en la sucursal (`L751-773`). `resumenDia=true` calcula totales del día con `hoy.setHours(0,0,0,0)` en UTC y acumuladores sin filtrar por sucursal (`L458-520`). `/api/cajas` sin `sucursalId` consulta todo el tenant sin validar `UsuarioSucursal` (`src/app/api/cajas/route.ts:54-61`). | **Implementado en código** | No soporta múltiples cajas en una sucursal; `soloAbierta` / `cerrar` / `resumenDia` mezclan o eligen cajas arbitrariamente y no existe consolidado seguro ni monitor multicaja. |
| **B. Núcleo especificado en `SPEC-CAJA-001`** | `ModalidadCaja` (`TURNO_UNICO \| COMPARTIDA \| POR_USUARIO`) en `Configuracion`, `Sucursal` y `Caja`; `Gasto.UsuarioId`; `EfectivoEsperadoCierre`, `DiferenciaCierre`, `MotivoDiferencia`, `TipoCierre`, `MotivoCierreExcepcional`, `ResumenFinancieroCierre v1`; `caja_supervision:page/get/set`; `autorizacionCaja.ts`, `resumenFinanciero.ts` (`FormaPago.Id`), `pendientesCaja.ts`, `calcularArqueo.ts`; orden único de `bloquearClave()`. | **Documentado y planificado (`plan.md`/`task.md`), todavía NO implementado** | Etapa 1 habilita solo `TURNO_UNICO` y `COMPARTIDA` y rechaza `POR_USUARIO` en API/UI. |
| **C. Ampliación de `SPEC-CAJA-002`** | Habilitación de `POR_USUARIO` en config/sucursal/apertura/resolver; `GET /api/caja` y operaciones por caja propia vs supervisada; monitor de sucursales/cajas abiertas; consolidados de lectura por sucursal y tenant autorizados; cierre simultáneo de últimas cajas con pendientes; retirada de `resumenDia` legacy y `findFirst` ciego. | **Objeto de esta spec (Etapa 2)** | — |

---

## 3. Objetivos

1. Habilitar **`POR_USUARIO`** como tercera modalidad del núcleo común de cajas (`Configuracion` + herencia/override en `Sucursal`), disponible para cualquier comercio o proveedor (`Tenant.Tipo` agnóstico).
2. Permitir que múltiples usuarios operen simultáneamente cajas independientes en una misma sucursal, manteniendo **`CAJA-4`** (máximo una caja propia abierta por usuario en cada sucursal).
3. Extender el resolver común (`buscarCajaAbierta()` + autorización en transacción) sin duplicar lógica por modalidad, rechazando cualquier `CajaId` ajeno o `findFirst` ambiguo.
4. Proveer **Monitor multicaja** y **Consolidación financiera de solo lectura** por sucursal y por tenant autorizado usando el mismo agregador canónico (`FormaPago.Id` + snapshots).
5. Definir la **Matriz de evolución y retirada de código** para eliminar implementaciones paralelas y código muerto al implementar Etapa 1 y Etapa 2.

---

## 4. Alcance y exclusiones

### Incluye
- Activación de `POR_USUARIO` en configuración general, sucursales, apertura, resolución de caja operativa, writers financieros, arqueo y cierre.
- Coexistencia uniforme de las tres modalidades (`TURNO_UNICO`, `COMPARTIDA`, `POR_USUARIO`).
- Monitor multicaja para supervisores autorizados sobre cajas abiertas de sus sucursales permitidas.
- Consolidación financiera de lectura a nivel **Sucursal** y **Tenant** (reemplazando `resumenDia` legacy).
- Reglas de revocación granular por titular en `POR_USUARIO` vs sesión compartida en `COMPARTIDA`.
- Reglas de cierre concurrente cuando restan múltiples cajas o las últimas cajas con ventas pendientes en la sucursal.
- Ampliación de filtros de Historial de Cajas (`Cajas.tsx` + `/api/cajas`).
- Compatibilidad funcional con `SPEC-FISC-003..005` y `SPEC-PAGO-001 v0.4.0` (`PAGO-D01..D09`, `PAGO-P01..P07`); todas son núcleo transversal.

### Excluye explícitamente (§22)
- **Tesorería integral**, caja fuerte, cuentas bancarias, conciliación bancaria y liquidaciones de plataformas.
- **Transferencias internas** entre cajas o movimientos automáticos de fondos al cerrar.
- **Cajas físicas permanentes** o terminales POS fijas (las sesiones operativas continúan vinculadas a usuario responsable y sucursal, sin evidencia que justifique entidad física nueva).
- Cierres o arqueos consolidados (cada caja tiene su propio arqueo y cierre; el consolidado es solo lectura y nunca permite gastar, retirar o transferir).
- Conteo ciego, arqueo por denominación, reapertura de cajas cerradas o transferencia de titularidad de caja abierta.
- Rendiciones avanzadas de repartidores (conservan `CAJA-7` en specs de calle), integraciones externas de pago, **CAEA** (`FIS-D07`), nuevos sistemas contables o arquitectura financiera paralela.

---

## 5. Decisiones funcionales preservadas y comparativa de modalidades

| ID | Decisión preservada (`SPEC-CAJA-001 v2.1.2` y `REDESIGN-03..05`) |
|---|---|
| **`CAJA2-D01`** | **Tres modalidades sobre un solo núcleo:** `TURNO_UNICO` (default), `COMPARTIDA` y `POR_USUARIO`. No existe `CajaCompartida` booleano ni servicios paralelos por modalidad. |
| **`CAJA2-D02`** | **Configuración tenant/sucursal:** predeterminado del tenant + `Sucursal.ModalidadCaja` propia o heredada (`null`). Congelada en `Caja.ModalidadCaja` al abrir. Cambios bloqueados con `409` si hay cajas abiertas afectadas. |
| **`CAJA2-D03`** | **`CAJA-4` por sucursal:** un usuario no puede tener más de una caja propia abierta en la misma sucursal; sí puede tener cajas abiertas en distintas sucursales a la vez (decisión de Albano, 10/12/2026). |
| **`CAJA2-D04`** | **Resolución estricta sin ambigüedad:** en `POR_USUARIO`, cada operador usa únicamente su caja propia abierta en la sucursal de la operación. Nunca operar la caja de otro usuario como si fuera `COMPARTIDA`. |
| **`CAJA2-D05`** | **Autoría separada:** `UsuarioAperturaId` (responsable/titular), `Movimiento.UsuarioId` / `Gasto.UsuarioId` (actor efectivo), `UsuarioCierreId` (quien cierra) y cierre excepcional auditado con `TipoCierre = EXCEPCIONAL` y motivo obligatorio. |
| **`CAJA2-D06`** | **Cierre individual e inmutable:** solo el responsable (con permisos y acceso vigentes) cierra ordinariamente su caja; supervisión (`caja_supervision:set`) puede realizar cierre excepcional con motivo y arqueo. Diferencia != 0 exige motivo. Cero reaperturas ni escrituras post-cierre. |
| **`CAJA2-D07`** | **Pendientes de sucursal:** cerrar una caja individual mientras queda al menos otra caja **operativa** habilitada abierta en la sucursal se permite e informa pendientes; cerrar la **última** caja operativa con ventas diferidas pendientes bloquea cierre ordinario y habilita solo excepción supervisada sin tocar estados de pendientes. |
| **`CAJA2-D08`** | **Monitor y consolidados de solo lectura:** supervisión ve cajas abiertas de sus sucursales autorizadas; consolidados de Sucursal y Tenant nunca escriben ni duplican flujos, separan efectivo abierto / flujos del período / arqueos cerrados y nunca cuentan fondo inicial como ingreso. |
| **`CAJA2-D09`** | **Revocación granular:** perder autorización del titular en `POR_USUARIO` suspende escrituras/cierre ordinario solo de su caja, sin afectar cajas válidas de otros cajeros; en `COMPARTIDA` suspende toda la sesión compartida. |
| **`CAJA2-D10`** | **`ADMINISTRADOR` y `SUPERADMIN`:** `ADMINISTRADOR` y `SUPERADMIN` supervisan/consolidan todas las sucursales del comercio, con todas las capacidades de `caja_supervision`, sin asignación de rol (10/12/2026). Empleados actuales no reciben supervisión automáticamente. |
| **`CAJA2-D11`** | **Independencia de `Tenant.Tipo` y Portal:** las operaciones B2B/pendientes autorizadas consumen el mismo contrato común del núcleo sin acoplar reglas comerciales al ledger de caja. Rendiciones de calle conservan `CAJA-7`. |
| **`CAJA2-D12`** | **Gate fiscal y compatibilidad de pagos:** `POR_USUARIO` exige superar `SPEC-FISC-003` con PostgreSQL real (PV fiscal compartido por sucursal, sin locks durante ARCA) y preserva `FormaPago` y `PAGO-D01..D09`. |

### Comparativa entre modalidades

| Dimensión | `TURNO_UNICO` (Etapa 1) | `COMPARTIDA` (Etapa 1) | `POR_USUARIO` (Etapa 2 — esta spec) |
|---|---|---|---|
| **Cajas abiertas simultáneas / sucursal** | Máximo 1 | Máximo 1 | **Múltiples (hasta 1 por usuario autorizado)** |
| **Regla por usuario (`CAJA-4`)** | Máx. 1 caja propia por sucursal | Máx. 1 caja propia por sucursal | Máx. 1 caja propia por sucursal |
| **Quién opera la sesión** | Solo responsable de apertura | Responsable + operadores autorizados de la sucursal | **Solo titular de cada caja** (nunca terceros) |
| **Cierre ordinario** | Solo responsable vigente | Solo responsable vigente | **Solo titular vigente** de esa caja |
| **Cierre excepcional** | Supervisor (`caja_supervision:set`) + motivo + arqueo | Supervisor (`caja_supervision:set`) + motivo + arqueo | Supervisor (`caja_supervision:set`) + motivo + arqueo |
| **Revocación del titular** | Suspende escrituras/cierre ordinario de la sesión | Suspende escrituras/cierre ordinario de toda la sesión compartida | **Suspende solo la caja de ese titular; otras cajas de la sucursal siguen activas** |
| **Pendientes al cerrar** | Única caja -> bloquea cierre ordinario | Única caja -> bloquea cierre ordinario | Si queda otra caja **operativa** abierta -> permite e informa; si es la **última** -> bloquea cierre ordinario |
| **Monitor y consolidados** | Consulta supervisora de etapa 1 | Consulta supervisora de etapa 1 | **Monitor multicaja + Consolidados Sucursal / Tenant (solo lectura)** |

---

## 6. Dependencias y matriz de reutilización sobre `SPEC-CAJA-001`

**Regla arquitectónica prioritaria:** cero servicios paralelos (`CajaCompartidaService`, `CajaUsuarioService`). Todo corre sobre los mismos módulos de `SPEC-CAJA-001` mediante discriminación limpia por `ModalidadCaja`:

| Pieza del núcleo (`SPEC-CAJA-001`) | Uso en `SPEC-CAJA-002` | Qué se modifica o extiende |
|---|---|---|
| **Modelo de datos (`Caja`, `Sucursal`, `Configuracion`, `Gasto`, `Movimiento`)** | **Reutiliza sin cambios de fondo** | `ModalidadCaja.POR_USUARIO` ya existe en enum (`SPEC-CAJA-001 T03`). Solo habilitar su selección en API/UI y ajustar índice/guarda de unicidad abierta por sucursal para permitir múltiples en `POR_USUARIO` manteniendo `CAJA-4`. |
| **Configuración tenant/sucursal (`configuracionModalidad.ts`, `/api/configuracion`, `/api/sucursales`)** | **Extiende opciones válidas** | Habilitar valor `POR_USUARIO` en validación Zod y selectores de `ConfiguracionCaja.tsx` y `SucursalForm.tsx`. Mantiene serialización contra aperturas y bloqueo `409` por cajas abiertas. |
| **Resolver central (`buscarCajaAbierta.ts` + `autorizacionCaja.ts`)** | **Extiende estrategia por modalidad** | En lugar de buscar 1 caja por sucursal, cuando `modalidadEfectiva === POR_USUARIO` busca la caja abierta donde `UsuarioAperturaId === usuarioId` en esa sucursal (ver §7). Valida titular vigente y capacidades. |
| **Orden único de locks (`bloquearClave()`)** | **Reutiliza orden canónico** | Ver §12: cuando hay múltiples cajas por sucursal (ej. cierre de las últimas cajas o bloqueo mutuo), conserva el orden estable `caja-config` → `auth-usuario` → `auth-rol` → `caja:{tenant}:{sucursal}` → `contador` → filas por tabla/ID ascendente. |
| **Clasificador y agregado (`resumenFinanciero.ts`)** | **Reutiliza 100% por sesión + agrega por colección de cajas** | La consolidación por sucursal/tenant agrega usando la **misma fuente deduplicada `(TenantId, FormaPago.Id)`** y snapshots v1 cerrados, sin duplicar nunca un movimiento ni crear otro ledger. |
| **Arqueo, pendientes y cierre (`pendientesCaja.ts`, `calcularArqueo.ts`, `PATCH /api/caja`)** | **Extiende validación de última caja y selección explícita de `cajaId`** | Al cerrar en `POR_USUARIO`, `cajaId` o resolución propia impide ambigüedad; `pendientesCaja` verifica `otrasCajasOperativasAbiertas > 0` bajo lock de sucursal. |
| **Email y reporte imprimible (`ReporteCajaImprimible.tsx`, `emailCierre.ts`)** | **Reutiliza sin cambios** | Cada caja individual sigue generando su propio reporte y email de cierre con `ResumenFinancieroCierre v1`. |
| **Permisos (`caja` + `caja_supervision`)** | **Reutiliza catálogo sin crear módulos nuevos** | `caja_supervision:page/get` cubre monitor multicaja y consolidados dentro de sucursales autorizadas; `set` cubre cierre excepcional. |
| **Monitor multicaja y Consolidados (UI + `/api/cajas`)** | **Ampliación exclusiva de `SPEC-CAJA-002`** | Listado supervisado de cajas abiertas simultáneas y vista de consolidado por sucursal / tenant en `Cajas` / `Caja`. |

---

## 7. Resolución de la caja operativa (`buscarCajaAbierta()` y validación en TX)

### 7.1 Reglas del resolver común

Toda lectura operativa y toda transacción financiera (que **siempre** revalida dentro de `$transaction` tras adquirir locks, nunca fiándose de una lectura previa ni de un `cajaId` enviado por frontend) ejecuta el mismo contrato:
1. Contexto autenticado: `tenantId` (sesión), `usuarioId` (DB, activo/no eliminado), `sucursalId` (header `x-sucursal-id` validado o default del usuario), capacidades/permisos frescos desde DB (`autorizacionCaja.ts`).
2. Obtiene modalidad efectiva de la sucursal (`Sucursal.ModalidadCaja ?? Configuracion.ModalidadCajaPredeterminada`).
3. Aplica regla única por modalidad:
   - **`TURNO_UNICO`**: busca caja abierta de `(tenantId, sucursalId, FechaCierre: null)`. Si existe y `UsuarioAperturaId === usuarioId` (y titular habilitado) -> operable; si es de otro usuario -> solo consultable según permiso, **no operable**.
   - **`COMPARTIDA`**: busca caja abierta de `(tenantId, sucursalId, FechaCierre: null)`. Verifica que el **responsable de apertura** siga habilitado/con acceso/permiso `caja:set` (si no, sesión suspendida para todos) y que el operador tenga `caja:set` + acceso a sucursal + permiso funcional.
   - **`POR_USUARIO`**: busca **exclusivamente** la caja abierta de `(tenantId, sucursalId, UsuarioAperturaId: usuarioId, FechaCierre: null)`.
     - **Prohibido** usar `findFirst` sin `UsuarioAperturaId` en una sucursal donde puedan convivir varias cajas.
     - Si el frontend envía un `cajaId` (por ej. en consulta supervisada o cierre excepcional), el backend **siempre** verifica: pertenencia al `tenantId`, sucursal autorizada, estado (`FechaCierre === null` para operaciones/cierres), coincidencia de titularidad/capacidad (`ordinario` requiere `UsuarioAperturaId === usuarioId`; `excepcional` requiere `caja_supervision:set`). **Nunca** acepta un `cajaId` ajeno para operar.
4. Si en esa sucursal no encuentra caja aplicable al usuario, responde que no tiene caja abierta en esta sucursal. Tener una caja abierta en otra sucursal no impide abrir ni operar en esta (`CAJA-4` por sucursal).

### 7.2 Catálogo unificado de errores explícitos

| Situación | Código HTTP | Mensaje / Contrato de error |
|---|---|---|
| **Usuario sin caja propia** en `POR_USUARIO` (o sin caja disponible) | `400` *(o `409` en cierre)* | `"No tenés una caja abierta en esta sucursal. Abrí tu caja para operar."` |
| **Segunda caja propia en la misma sucursal (`CAJA-4`)** | `409` | `"Ya tenés una caja abierta en esta sucursal."` |
| **Intento sobre `cajaId` de otro usuario** (operar o cierre ordinario) | `403` | `"No podés operar ni cerrar ordinariamente la caja de otro usuario."` |
| **Caja cerrada** (carrera o reintento sobre sesión cerrada) | `409` | `"La caja ya se encuentra cerrada y no admite modificaciones."` |
| **Usuario sin permisos** (`caja:set`, `caja_supervision`, o funcional) | `403` | `"Permiso insuficiente para ejecutar esta acción."` |
| **Sucursal no autorizada / desactivada** | `403` / `409` | `"No tenés acceso habilitado a esta sucursal."` |
| **Modalidad incompatible** (ej. intentar `POR_USUARIO` antes de Etapa 2 o cambio con abiertas) | `409` | `"La operación es incompatible con la modalidad activa o existen cajas abiertas afectadas."` |
| **Sesión operativa suspendida** (titular revocado o deshabilitado) | `403` / `409` | `"La sesión de caja está suspendida por pérdida de autorización del responsable; requiere cierre excepcional supervisado o restitución."` |

---

## 8. Reglas de negocio (`CAJA2-RN-*`)

- **`CAJA2-RN-01`**: En `POR_USUARIO`, cada usuario con `caja:set` y acceso vigente a la sucursal puede abrir su propia caja aunque otros usuarios ya tengan cajas abiertas en esa misma sucursal.
- **`CAJA2-RN-02` (`CAJA-4`)**: Ningún usuario puede tener más de una caja propia abierta en la misma sucursal; puede tener cajas abiertas en distintas sucursales a la vez.
- **`CAJA2-RN-03`**: En `POR_USUARIO`, toda operación financiera de un usuario se imputa exclusivamente a **su** caja propia abierta; nunca toma ni escribe en la caja de otro cajero.
- **`CAJA2-RN-04`**: La supervisión (`caja_supervision`) no habilita operar ventas, compras, gastos, cobros ni pagos sobre cajas propias o ajenas.
- **`CAJA2-RN-05`**: Una caja cerrada jamás se reabre ni recibe escrituras; un cierre ordinario es facultad exclusiva del titular con autorización vigente.
- **`CAJA2-RN-06`**: Revocar permisos, acceso a sucursal o deshabilitar al titular en `POR_USUARIO` suspende nuevas escrituras y cierre ordinario únicamente de **su** caja, sin afectar a otros cajeros de la sucursal ni reasignar su caja a un tercero.
- **`CAJA2-RN-07`**: En `POR_USUARIO`, la existencia de ventas diferidas pendientes en la sucursal permite el cierre ordinario de una caja individual siempre que reste **al menos otra caja operativa habilitada abierta** en esa sucursal (las sesiones suspendidas no cuentan como operativas). Al intentar cerrar la **última** caja operativa con pendientes financieros de sucursal, se bloquea el cierre ordinario (permitiéndose solo cierre excepcional supervisado con motivo).
- **`CAJA2-RN-08`**: Los consolidados de Sucursal y Tenant son **consultas de solo lectura**: no poseen fondo inicial, apertura, cierre, arqueo ni movimientos propios, y no habilitan gastos, retiros ni transferencias.
- **`CAJA2-RN-09`**: Los consolidados separan obligatoriamente: (a) **Efectivo esperado de cajas abiertas**, (b) **Flujos financieros del período** (`FormaPago` deduplicados por ID), y (c) **Arqueos históricos de sesiones cerradas** (el fondo inicial nunca cuenta como ingreso comercial).
- **`CAJA2-RN-10`**: Los consolidados de Tenant agregan únicamente sucursales a las que el consultante tenga acceso autorizado (o todas en su tenant si es `ADMINISTRADOR`); `SUPERADMIN` tiene el mismo alcance que `ADMINISTRADOR`.
- **`CAJA2-RN-11`**: Toda autorización fiscal ([SPEC-FISC-003](../../integridad-concurrencia-fiscal/spec.md)) corre fuera de transacciones y locks de Caja; el punto de venta fiscal pertenece a la sucursal (`FIS-D01`), nunca se crea un PV por caja o usuario.

---

## 9. Flujos operativos, consumidores verificados y supervisión

### 9.1 Consumidores de `buscarCajaAbierta()` y flujos financieros en `POR_USUARIO`

Inventario verificado sobre el código actual y contratos de `SPEC-CAJA-001` (`SPEC-VENT-001`, `SPEC-CTA-001`, `SPEC-COMP-003`, `SPEC-PROV-006`, `SPEC-CALLE-003`):

| Flujo | Estado actual en código | Resolución vía núcleo común en `POR_USUARIO` | Usuario y efectos / Sin caja |
|---|---|---|---|
| **Venta / POS inmediata** | `src/lib/ventas/crearVenta.ts:279` llama `buscarCajaAbierta()` (hoy previo a `$transaction`; `CAJA-001-T07` lo pasa dentro de `$transaction`). | Dentro de TX (con lock de usuario + sucursal), resuelve **caja propia del vendedor**. | `Movimiento.UsuarioId = usuarioId`. Exige `ventas:set` + `caja:set`. Sin caja propia -> `400` ("Abrí tu caja"). ARCA va post-commit. |
| **Venta diferida (`PuestoCajaSeparado`)** | `crearVenta.ts` cuando `diferido = true` guarda `Comprobante_Factura.Estado = PENDIENTE` sin caja ni `FormaPago`. | No exige caja propia al emitir la orden; serializa con lock de sucursal para no perder pendientes frente al cierre (`SPEC-CAJA-001 T07/T12`). | Crea factura pendiente comercial de sucursal sin movimientos monetarios ni `FormaPago`. |
| **Cobro de venta diferida** | `src/app/api/cobros/[id]/route.ts:78` llama `buscarCajaAbierta()`. | Resuelve **caja propia del cajero que cobra** (puede ser distinto del vendedor que originó la venta diferida — ¡prohibido atribuir retroactivamente al vendedor original!). | Reclamo condicional sobre pendiente de esa sucursal. `Movimiento.UsuarioId = cajero que cobra`. Sin caja propia -> `400`. |
| **Cobro CtaCte clientes** | `src/app/api/CtaCteCliente/route.ts:276` llama `buscarCajaAbierta()`. | Resuelve **caja propia del operador que cobra** (`Recibo` tipo 7). | Ingresa sus `FormaPago` reales en su caja; mantiene imputación `SPEC-CTA-001` sin tocar ARCA. |
| **Compra y Pago a proveedor** | `src/lib/compras/crearCompra.ts:69` y `src/app/api/proveedores/cta-cte/route.ts:183`. | Resuelve **caja propia del operador** que confirma/paga la compra o deuda de proveedor. | Salida solo por `FormaPago` monetarios (crédito de proveedor no es salida física). Sin caja -> `400`. |
| **Gastos** | `src/app/api/gastos/route.ts:231` llama `buscarCajaAbierta()`. | Resuelve **caja propia del titular** para crear/editar/bajar gasto (`Gasto.UsuarioId` asignado en server); supervisores no editan gastos ajenos. | Verifica sesión abierta dentro de TX; nunca muta gastos de otra caja o cerrada. |
| **Nota de Crédito / Débito** | `nota-credito/route.ts:117` y `nota-debito/route.ts:107`. | Resuelve **caja propia del operador**. Si devuelve/cobra dinero -> flujo monetario en su caja; si va a CtaCte -> ajuste de crédito sin flujo físico en efectivo. | Preserva bloqueo `FOR UPDATE` sobre factura origen y regla `STOCK-5`. |
| **Devolución no fiscal (`SPEC-COMP-003`)** | Futuro `crearDevolucion()` (`DEVOLUCION = 11`). | Consume el mismo resolver común dentro de su TX en la sucursal correspondiente (`CAJA-3`, `CAJA-5`). | Igual criterio monetario/CtaCte que NC, sin ARCA. |
| **Pedidos B2B / Recepción tienda (`SPEC-PROV-006 / 008 / 009`)** | Consumen `crearVenta()`, `crearCompra()` y reclamos atómicos sobre `PendienteCaja`. | El operador que factura el pedido o resuelve pendientes/recepción usa **su propia caja abierta** en la sucursal/depósito del pedido (`CAJA-3`, `STOCK-4`). | Reclamo atómico impide doble facturación o doble cobro entre dos cajeros viendo la misma bandeja. |
| **Rendiciones de calle (`SPEC-CALLE-003`)** | Fuera de implementación actual (`CAJA-7`). | Preservan sus propias reglas aprobadas en `flujo-y-reglas.md`: la calle cobra a rendir (no usa caja por usuario en la calle) y rinde en la caja del local/cajero de turno sin redistribuir ni duplicar cobros. | Cualquier particularidad operativa de múltiples cajas recibiendo rendiciones se resolverá antes de implementar calle sin alterar aquí `CAJA-7`. |

### 9.2 Flujo de supervisión multicaja y cierre excepcional
1. Supervisor (`caja_supervision:page + get`) abre **Caja › Supervisión** (o listado supervisado): visualiza todas las cajas abiertas en sucursales autorizadas con responsable, hora de apertura, fondo inicial, entradas/salidas, efectivo esperado, composición por medio (`ResumenFinanciero`), última actividad y estado (`Activa` | `Suspendida por revocación`).
2. Al ingresar al detalle de una caja ajena (`CajaActual` en modo **solo lectura supervisada** o detalle equivalente): consulta movimientos, gastos y métricas completas, sin botones de registrar pagos/gastos ni editar movimientos.
3. Si posee `caja_supervision:set`, puede ejecutar **Cierre excepcional**: informa efectivo contado, motivo de diferencia (si diferencia != 0) y **motivo de cierre excepcional obligatorio**; el servidor serializa bajo locks, valida invariantes financieras y cierra esa sesión específica con `TipoCierre = EXCEPCIONAL` y `ResumenFinancieroCierre v1`.

### 9.3 Carrera de cierre simultáneo de las últimas cajas con pendientes
1. Ana y Martín tienen abiertas las últimas dos cajas operativas de Sucursal Central (hay 1 venta diferida pendiente en esa sucursal).
2. Ambos envían `PATCH /api/caja?accion=cerrar` al mismo tiempo:
   - Cada uno toma primero `auth-usuario` / `auth-rol` y luego el **lock de sucursal `caja:{tenantId}:{sucursalId}`** antes de contar cajas abiertas y pendientes.
   - Quien entra primero encuentra `otrasCajasOperativasAbiertas === 1` (la del otro cajero vigente) -> el servidor permite su cierre ordinario, persiste su snapshot/arqueo y libera el lock.
   - Quien entra segundo reevalúa dentro de la transacción y encuentra `otrasCajasOperativasAbiertas === 0` y `pendientesCount > 0` -> su cierre ordinario se rechaza con **`409`** explicando que es la última caja operativa con ventas pendientes en la sucursal (requiere cobrar/anular pendientes o intervención excepcional supervisada).

---

## 10. Revocación de permisos y suspensión operativa

Alineado íntegramente con `SPEC-CAJA-001 v2.1.3` y su protocolo de locking:
- Toda mutación de usuario (deshabilitar, baja lógica), asignación/revocación de roles o permisos de caja, y cambio de acceso a sucursal (`UsuarioSucursal`) toma en TX los locks en el orden global `auth-usuario` / `auth-rol` / `caja:{tenant}:{sucursal}`.
- **En `POR_USUARIO`:** si el titular pierde `caja:set`, pierde acceso a la sucursal, o es deshabilitado/eliminado:
  - Cualquier nueva operación o cierre ordinario de **su** caja se rechaza inmediatamente (`403` / `409 Sesión suspendida`).
  - La sesión **no** se cierra ni borra automáticamente, ni se transfiere a otro empleado.
  - Queda visible para supervisión como **Suspendida** hasta restituir acceso o ejecutar **Cierre excepcional supervisado**.
  - **Las cajas de los demás usuarios de la misma sucursal siguen operando con total normalidad.**
- **En `COMPARTIDA`:** se preserva íntegramente la regla vigente de `SPEC-CAJA-001 v2.1.3`: si el responsable de apertura pierde autorización, se suspenden nuevas escrituras y el cierre ordinario para **todos** los operadores de esa sesión compartida hasta restitución o cierre excepcional.

---

## 11. Permisos (`caja` + `caja_supervision`)

Reutiliza 100% los módulos de `SPEC-CAJA-001` sin crear permisos redundantes:

| Capacidad funcional | Permiso requerido | Reglas de alcance |
|---|---|---|
| Abrir / operar caja propia | `caja:page + caja:set` + permiso de dominio + acceso a sucursal | Solo sobre sesión propia (`UsuarioAperturaId === usuarioId`) en `POR_USUARIO`. |
| Consultar caja propia e historial propio | `caja:page + caja:get` | En `POR_USUARIO`, `caja:get` sin supervisión no muestra movimientos ni detalles de cajas ajenas. |
| Cierre ordinario propio | `caja:set` (titular vigente + acceso a sucursal) | Prohibido cerrar ordinariamente una caja donde `UsuarioAperturaId !== usuarioId`. |
| **Supervisar múltiples cajas abiertas e historial ajeno** | `caja_supervision:page + caja_supervision:get` | Limitado a sucursales autorizadas al supervisor (`ADMINISTRADOR` ve todo su tenant). No habilita operar ventas/pagos/gastos. |
| **Consultar consolidados (Sucursal y Tenant)** | `caja_supervision:page + caja_supervision:get` | Solo lectura; el consolidado Tenant agrega **únicamente** las sucursales autorizadas del consultante. |
| **Cierre excepcional supervisado** | `caja_supervision:page + get + set` | Exige motivo obligatorio, arqueo y auditoría. `set` por sí solo no concede operación financiera. |
| `ADMINISTRADOR` y `SUPERADMIN` | — | **Todas las capacidades de `caja_supervision` (monitor, consolidados y cierre excepcional) sin asignación de rol.** |

---

## 12. Concurrencia, locks e invariantes (`SPEC-COR-001 D5`)

- Se reutiliza el orden único de adquisición `bloquearClave()` de [SPEC-CAJA-001/plan.md](../caja-compartida/plan.md):
  `(1) caja-config:{tenantId}` → `(2) auth-usuario:{tenantId}:{usuarioId}` → `(3) auth-rol:{tenantId}:{rolId}` → `(4) caja:{tenantId}:{sucursalId}` → `(5) contador:{tenantId}:{tipo}` → `(6) filas Caja / Comprobante / Movimiento / Gasto / FormaPago` (en orden ascendente de IDs cuando intervengan múltiples registros o sucursales).
- Todas las escrituras financieras y cierres incluyen además reclamo condicional `WHERE Id = :cajaId AND FechaCierre IS NULL` (retornando `409 Conflict` con rollback limpio ante `0` filas afectadas, `lock_timeout` `55P03`, deadlock `40P01` o `P2034`).
  - **Unicidad decidida (Albano, 10/12/2026): locks de Postgres**, igual que `SPEC-COR-001 D5`; sin índices únicos parciales. Los locks deben hacer cumplir estas **invariantes obligatorias**:
    1. `(TenantId, SucursalId, UsuarioAperturaId)` con `FechaCierre IS NULL` y `EstaEliminado = false`: máximo **1** sesión abierta por usuario en cada sucursal (`CAJA-4`).
    2. `(TenantId, SucursalId)` con `FechaCierre IS NULL` y `ModalidadCaja IN ('TURNO_UNICO', 'COMPARTIDA')`: máximo **1** sesión abierta por sucursal.
    3. En `ModalidadCaja = POR_USUARIO`: se permiten **N** sesiones abiertas simultáneas en una misma sucursal siempre que correspondan a `UsuarioAperturaId` distintos.
    4. Toda carrera de apertura simultánea para el mismo usuario en la misma sucursal, escritura vs cierre o doble cierre de la misma caja debe resolverse atómicamente con un único ganador y `409` para el perdedor.

---

## 13. Consolidación financiera de lectura (Sucursal y Tenant)

1. **Naturaleza exclusiva de solo lectura:** nunca crea movimientos, nunca tiene fondo inicial propio ni arqueo consolidado, nunca abre o cierra y nunca habilita gastar, retirar o transferir fondos virtuales.
2. **Fuente única canónica:** reutiliza exactamente la agregación por `(TenantId, FormaPago.Id)` deduplicado + `ResumenFinancieroCierre v1` de `SPEC-CAJA-001`, sobre las cajas pertenecientes al `TenantId` y **solo las sucursales autorizadas** al consultante.
3. **Separación estricta de métricas y períodos:**
   - **Bloque A — Cajas actualmente abiertas** (`FechaCierre IS NULL`, sin filtrar por fecha de cierre): muestra por cada caja y en suma consolidada su **Fondo inicial**, entradas, salidas y **Efectivo esperado actual** (`FondoInicial + EntradasEfectivo - SalidasEfectivo`), más totales por medio de pago (`EFECTIVO`, `TARJETA`, `TRANSFERENCIA`, `CHEQUE`) manteniendo `CUENTA_CORRIENTE` separada como crédito otorgado.
   - **Bloque B — Flujos financieros del período seleccionado** (`desde..hasta` en hora Argentina `rangoFechas.ts`): suma exclusivamente movimientos monetarios efectivos reales ocurridos dentro del rango (cajas abiertas y cerradas con actividad en ese período), **sin sumar el fondo inicial como ingreso comercial** y **sin sumar dos veces** líneas de un mismo `FormaPago.Id`.
   - **Bloque C — Arqueos históricos de sesiones cerradas** (en el período o filtro): lista los valores persistidos de cada cierre (`MontoInicial`, `EfectivoEsperadoCierre`, `MontoCierre` contado, `DiferenciaCierre`, motivo, tipo cierre) sin recomputar ni mezclar arqueos cerrados como flujo comercial del período.

### Ejemplo conceptual

Sucursal Central (modalidad `POR_USUARIO`, 3 cajas actualmente abiertas):
- Caja de Ana: fondo inicial `$20.000` + entradas efectivo `$105.000` − salidas `$0` = **Efectivo esperado `$125.000`**.
- Caja de Martín: fondo inicial `$15.000` + entradas efectivo `$80.000` − gastos efectivo `$10.000` = **Efectivo esperado `$85.000`**.
- Caja de Lucía: fondo inicial `$10.000` + entradas efectivo `$50.000` − salidas `$0` = **Efectivo esperado `$60.000`**.
- **Consolidado de Sucursal Central (solo lectura):**
  - *Cajas abiertas:* 3 sesiones | Fondos iniciales `$45.000` | Entradas efectivo `$235.000` | Salidas efectivo `$10.000` | **Efectivo esperado consolidado `$270.000`**.
  - Si Martín cierra su caja al turno tarde con `$84.500` contados (`Diferencia -$500`), su arqueo y cierre quedan persistidos individualmente en su sesión cerrada; las cajas de Ana y Lucía permanecen abiertas sin alterarse, y el consolidado distingue `$185.000` en cajas abiertas de los `$84.500` contados en sesiones cerradas.

---

## 14. Experiencia de usuario y wireframes textuales

Se preserva la navegación y componentes actuales (`Sidebar`, `CajaActual`, `Cajas`, `CajaHistorialDetalleScreen`, `GenericTable`, HeroUI/Tailwind Kinetic Retail Ops). No se crea un shell nuevo.

### 14.1 Usuario operativo (`/caja` — `CajaActual`)
En `POR_USUARIO`, consulta únicamente su sesión propia; si no tiene una abierta, muestra `ModalAbrirCaja`; si tiene otra caja abierta en otra sucursal, igual puede abrir la de esta (`CAJA-4` por sucursal); nunca obliga a navegar por cajas de terceros.

```text
+-------------------------------------------------------------------------+
| Caja Actual (Sucursal Central · Modalidad: Por usuario)    [Cerrar caja]|
| Titular: Laura M. | Apertura: 10/12 08:00 | Fondo inicial: $ 20.000,00  |
|-------------------------------------------------------------------------|
| Efectivo esperado: $ 125.000,00 | Tarjeta: $ 48.000 | Transf.: $ 31.000 |
| [ Movimientos recientes ]  [ Gastos propios ]  [ Ir a Comprobantes ]    |
+-------------------------------------------------------------------------+
```

### 14.2 Usuario supervisor — Monitor multicaja y Consolidados (`/caja/cajas` o pestañas dentro de `Caja`)
Visible únicamente con `caja_supervision:page + get` (desacoplado de operación financiera):

```text
+---------------------------------------------------------------------------------------------+
| Supervisión de Cajas   Vistas: [ Cajas abiertas (Monitor) | Consolidados | Historial ]      |
| Sucursal: [Todas autorizadas v]  Responsable: [Todos v]  Estado: [Abiertas v]  [Hoy 10/12]  |
|---------------------------------------------------------------------------------------------|
| Consolidado de lectura (Sucursal Central · 3 cajas abiertas · solo lectura):                |
| Esperado efectivo abierto: $ 270.000 | Flujos período (Tarj/Transf/Ef): $ ... | Arqueos: 0  |
|---------------------------------------------------------------------------------------------|
| Sucursal | Titular   | Apertura    | Modo        | Estado   | Esperado Ef. | Acciones       |
|----------|-----------|-------------|-------------|----------|--------------|----------------|
| Central  | Ana G.    | 10/12 08:00 | Por usuario | Activa   | $ 125.000,00 | Ver | Cierre ex|
| Central  | Martín R. | 10/12 08:05 | Por usuario | Activa   | $ 85.000,00  | Ver | Cierre ex|
| Norte    | Pedro L.  | 09/12 19:00 | Por usuario | Suspend. | $ 42.000,00  | Ver | Cierre ex|
+---------------------------------------------------------------------------------------------+
```
- **En móvil (`< sm`):** tarjetas apilables con Sucursal, Titular, Estado, Esperado efectivo y acciones accesibles por teclado.
- **Historial (`Cajas.tsx`):** amplía filtros sobre el listado paginado actual para filtrar por **Usuario responsable**, **Sucursal**, **Modalidad**, **Fecha**, **Estado** (`Abierta`/`Cerrada`), **Tipo de cierre** (`Ordinario`/`Excepcional`) y **Usuario de cierre**.

---

## 15. Compatibilidad con Medios de Pago y Fiscalidad

- **Medios de pago ([SPEC-PAGO-001 v0.4.0](../../gestion-medios-pago/spec.md), `PAGO-D01..D09`, `PAGO-P01..P07`):**
  - `SPEC-CAJA-002` **no** modifica modelos de pago, **no** duplica catálogos ni acumuladores por usuario, y exige usar `FormaPago` (con múltiples líneas permitidas por medio, `TipoPago` 1..5 sin coerción de `0`, débito/crédito/plataformas manuales futuras como metadato no monetario).
  - Un pago registrado en tarjeta/transferencia o plataforma externa manual **nunca** suma como efectivo físico en arqueo ni representa acreditación bancaria o disponibilidad en Tesorería.
  - **Dependencia documentada:** la spec PAGO está aprobada funcionalmente y consolidada para aprobación humana. Una futura versión de lectura del reporte/consolidado (`VersionResumenCierre >= 2`) podrá desglosar por plataforma/canal como dimensión informativa **sin alterar signos, importes ni `ResumenFinancieroCierre v1`** de cierres históricos.
- **Fiscalidad ([SPEC-FISC-003 v1.3.0](../../integridad-concurrencia-fiscal/spec.md), FISC-004/005):**
  - El punto de venta fiscal ARCA pertenece a la sucursal (`FIS-D01`); múltiples cajas en `POR_USUARIO` comparten el mismo PV sin crear PVs por cajero.
  - Toda solicitud ARCA ocurre **después** de liberar locks y confirmar transacciones de caja (`SPEC-COR-001 R5`).
  - Cualquier autorización, verificación o recuperación posterior desde `/comprobantes` cuando la caja ya cerró **jamás** reabre la caja ni altera arqueos o snapshots cerrados (`F3-RN-05`).
  - **Gate productivo obligatorio:** prohibido habilitar `POR_USUARIO` en producción hasta superar `SPEC-FISC-003` con PostgreSQL real (concurrencia, *fencing*, reservas inciertas y recuperación). `SPEC-FISC-004` y `SPEC-FISC-005` conviven limpiamente sin bloquear DEV ni rollout de cajas.

---

## 16. Compatibilidad histórica y modelo conceptual

Reutiliza 100% los campos aditivos definidos en `SPEC-CAJA-001`: `Configuracion.ModalidadCajaPredeterminada`, `Sucursal.ModalidadCaja`, `Caja.ModalidadCaja`, `Caja.UsuarioAperturaId`, `Caja.UsuarioCierreId`, `Gasto.UsuarioId`, `EfectivoEsperadoCierre`, `DiferenciaCierre`, `MotivoDiferencia`, `TipoCierre`, `MotivoCierreExcepcional`, `ResumenFinancieroCierre` y `VersionResumenCierre`. **No** se crea una segunda tabla de sesión por usuario ni un segundo ledger.

- **Sesiones históricas:** mantienen su `ModalidadCaja` (`TURNO_UNICO`), `UsuarioAperturaId`/`UsuarioCierreId`, `Gasto.UsuarioId = NULL` donde falte autor, y snapshots cerrados inmutables (legados sin `ResumenFinancieroCierre` se marcan legacy sin reconstruir arqueos ni atribuir responsables ficticios).
- **Alcance físico adicional mínimo para Etapa 2 (a confirmar en futuro `plan.md`):** revisar únicamente el índice/restricción de unicidad abierta por sucursal en BD (ver §12) y eventuales índices de lectura para filtros de historial/consolidado (`[TenantId, SucursalId, FechaApertura]`, `[TenantId, UsuarioAperturaId, FechaCierre]`).

---

## 17. Matriz de evolución del código existente y retirada segura de código obsoleto

Inventario verificado sobre el código actual (`Varela-features-v1`, `9e47fe6`) + piezas de `SPEC-CAJA-001` planificadas:

| Elemento / Archivo actual | Estado hoy | Acción | Justificación y prevención de código muerto / retirada segura |
|---|---|---|---|
| `src/lib/caja/buscarCajaAbierta.ts` + consumidores (`crearVenta.ts`, `crearCompra.ts`, `cobros/[id]/route.ts`, `CtaCteCliente/route.ts`, `proveedores/cta-cte/route.ts`, `nota-credito/route.ts`, `nota-debito/route.ts`, `gastos/route.ts`) | Implementado (`UsuarioAperturaId`) | **C. AMPLIAR / E. UNIFICAR** *(sobre extensión `SPEC-CAJA-001`)* | Un solo helper central resuelve las 3 modalidades. Prohibido crear `CajaUsuarioService` o dejar consultas directas en rutas. |
| `src/app/api/caja/route.ts` — consulta `?soloAbierta=true` (`L259-348`) | Implementado con `findFirst` por sucursal sin titular + notificación cruzada | **F. SUSTITUIR / G. RETIRAR notificación cruzada inapropiada** | Sustituir `findFirst` ciego por resolución según modalidad + capacidad. Retirar creación automática de notificación "caja abierta por otro" en `POR_USUARIO` (en `POR_USUARIO` es normal que otros tengan caja abierta). |
| `src/app/api/caja/route.ts` — consulta `?resumenDia=true` (`L458-560`) + `fetchResumenDia` en `useCaja.ts` | Implementado con UTC `setHours(0,0,0,0)`, acumuladores y sin filtro sucursal | **F. SUSTITUIR → G. RETIRAR** *(tras migrar consumidores)* | Queda obsoleto frente a los Consolidados canónicos basados en `resumenFinanciero.ts` + hora Argentina + alcance por sucursales. Verificar antes de retirar si algún widget del dashboard aún llama `useResumenDiaQuery`. |
| `src/app/api/caja/route.ts` — `POST` apertura (`L748-888`) | Implementado con bloqueo único por sucursal (`caja:{tenant}:{sucursal}`) + `CAJA-4` | **C. AMPLIAR** *(sobre `SPEC-CAJA-001`)* | En `POR_USUARIO`, permite múltiples cajas de usuarios distintos en la sucursal manteniendo `CAJA-4` por sucursal y orden global de locks. |
| `src/app/api/caja/route.ts` — `PATCH ?accion=cerrar` (`L947-1076`) | Implementado (`findFirst` por sucursal, pendientes globales sin sucursal) | **B. CORREGIR / C. AMPLIAR** | Validar `cajaId` o caja propia exacta + `otrasCajasOperativasAbiertas` bajo lock de sucursal + cierre excepcional vía `caja_supervision:set`. |
| `src/app/api/cajas/route.ts` + `src/hooks/useCajasQuery.ts` | Implementado (sin filtro `UsuarioSucursal` cuando falta `sucursalId`, N+1 en `GananciaVentas`) | **B. CORREGIR / C. AMPLIAR** | Exigir filtro estricto de sucursales autorizadas; añadir filtros de responsable, modalidad, tipo cierre y cerrador; evitar N+1. |
| `src/lib/caja/resumenFinanciero.ts`, `pendientesCaja.ts`, `calcularArqueo.ts`, `autorizacionCaja.ts`, `configuracionModalidad.ts` (`SPEC-CAJA-001`) | Implementados en `SPEC-CAJA-001` (DEV, 11/12/2026) | **A. REUTILIZAR / C. AMPLIAR** | Reutilizados íntegramente; `resumenFinanciero.ts` provee agregación multi-caja de lectura para Monitor y Consolidados; `pendientesCaja.ts` suma chequeo de otras cajas operativas. |
| `Caja.TotalEntrada*`, `TotalSalida*` y `DetalleCaja` | Implementados en Prisma y APIs | **H. PRESERVAR POR COMPATIBILIDAD** | Se conservan por compatibilidad histórica y reconciliación de legacy (`SPEC-CAJA-001`), **prohibiendo** sumarlos como ledger o duplicarlos por usuario. |
| `Caja.Ganancia` y `src/lib/caja/ganancias.ts` | Implementados (`Total - Costo`) | **H. PRESERVAR / I. RESERVAR** | No representa efectivo ni entra en arqueo/consolidado de caja; su semántica comercial pertenece a Analíticas (`CAJA-001` plan T02). |
| `src/hooks/useCaja.ts` (`fetchCajaActual`, `fetchCajaById`, tipos `Caja`) | Implementado | **C. AMPLIAR / E. UNIFICAR** | Recibe modalidad, capacidades, y reemplaza `useResumenDia` obsoleto por hook/query de monitor y consolidado tras migrar sus consumidores. |
| `src/hooks/useConfiguracion.ts` y `src/components/configuracion/ventas/ConfiguracionCaja.tsx` | Implementados (`PuestoCajaSeparado`, sin modalidad) | **C. AMPLIAR** *(sobre `SPEC-CAJA-001`)* | Desbloquea opción `POR_USUARIO` junto a `TURNO_UNICO` y `COMPARTIDA`. Mantiene `PuestoCajaSeparado` separado. |
| `src/components/sucursales/SucursalForm.tsx` y `/api/sucursales*` | Implementados (sin modalidad sucursal) | **C. AMPLIAR** *(sobre `SPEC-CAJA-001`)* | Habilita seleccionar `POR_USUARIO` en override por sucursal además de heredada/TURNO_UNICO/COMPARTIDA. |
| `src/components/caja/CajaActual.tsx` + `ModalAbrirCaja.tsx` | Implementados | **A. REUTILIZAR / D. REFACTORIZAR** | En `POR_USUARIO` muestra siempre la caja propia del usuario (y vista solo lectura cuando un supervisor abre un `cajaId` ajeno desde el Monitor). No duplicar componente. |
| `src/components/caja/CajaResumenCompartido.tsx` | Implementado (lee acumuladores heredados) | **D. REFACTORIZAR / F. SUSTITUIR** *(en `SPEC-CAJA-001` T16)* | Pasa a consumir DTO único de `resumenFinanciero.ts` y snapshots, evitando leer acumuladores como fuente única. |
| `src/components/caja/Cajas.tsx` y `CajaHistorialDetalleScreen.tsx` | Implementados | **C. AMPLIAR** | Suma filtros de modalidad/responsable/tipo cierre/cerrador y acceso a vistas de Monitor y Consolidado según `caja_supervision`. |
| `src/components/gastos/GastosView.tsx` y `src/components/cobros/CobrosScreen.tsx` | Implementados (consultan `useCaja`) | **A. REUTILIZAR** | Funcionan transparentemente con la caja propia devuelta por el resolver común en `POR_USUARIO`; conservan validaciones de autoría/sucursal. |
| `src/components/caja/ReporteCajaImprimible.tsx` y `src/lib/caja/emailCierre.ts` | Implementados (`SPEC-CAJA-001` añade bloque Por usuario/snapshot) | **A. REUTILIZAR** | Cada cierre individual en `POR_USUARIO` usa exactamente el mismo reporte imprimible y correo. |
| `src/components/dashboard/Sidebar.tsx`, `src/lib/constants/permissions.ts`, `RolForm.tsx` | Implementados | **A. REUTILIZAR / C. AMPLIAR** | Reutilizan módulo `caja_supervision` de `SPEC-CAJA-001` actualizando descripciones/navegación de Monitor y Consolidados cuando Etapa 2 se habilite. |
| **Consultas/endpoints de Consolidado y Monitor multicaja** | No existen hoy | **J. CREAR (en `plan.md` de Etapa 2)** | Endpoint/parámetros de lectura (`GET /api/caja/consolidado` o extensión limpia de `/api/cajas`) y componente compacto reutilizando `GenericTable`/`StatCard`. Justificado porque ninguna pantalla actual consolida múltiples cajas abiertas/cerradas multitenant/sucursal de forma segura. |
| **Suites de pruebas (`*.test.ts(x)` y `e2e/journey/06-caja.spec.ts`)** | Existentes + ampliación `CAJA-001` | **A. REUTILIZAR / C. AMPLIAR** | Ampliar fixtures de `buscarCajaAbierta.test.ts`, `caja.concurrent.test.ts`, `route.test.ts` y `06-caja.spec.ts` parametrizando modalidades sin duplicar suites completas. |

---

## 18. Criterios de aceptación verificables (44 escenarios obligatorios)

```gherkin
Feature: Modalidad POR_USUARIO, concurrencia, supervisión y consolidación (SPEC-CAJA-002)

  # --- Compatibilidad de modalidades previas ---
  Scenario: 01. Compatibilidad con TURNO_UNICO
    Given una sucursal configurada en TURNO_UNICO con Etapa 2 desplegada
    When Laura abre la caja y Sofía intenta operar o abrir otra
    Then se conserva operación exclusiva de Laura y unicidad de una caja por sucursal

  Scenario: 02. Compatibilidad con COMPARTIDA
    Given una sucursal configurada en COMPARTIDA con caja abierta por Laura
    When Sofía (con caja:set y permiso de venta) cobra una venta
    Then entra en la caja compartida de Laura con UsuarioId = Sofía

  # --- Apertura y CAJA-4 ---
  Scenario: 03. Apertura simultánea de cajas de usuarios diferentes
    Given la sucursal Casa Central opera en POR_USUARIO
    And Laura tiene su caja propia abierta en Casa Central
    When Sofía (con caja:set y acceso a Casa Central) abre su caja propia en Casa Central
    Then ambas cajas quedan abiertas simultáneamente vinculadas a sus respectivos UsuarioAperturaId

  Scenario: 04. Rechazo de segunda caja del mismo usuario en la misma sucursal
    Given Laura tiene una caja propia abierta en Casa Central
    When intenta abrir otra caja en Casa Central
    Then el backend rechaza la segunda apertura manteniendo CAJA-4

  Scenario: 05. Caja del mismo usuario en otra sucursal
    Given Laura tiene una caja propia abierta en Casa Central
    When cambia a Sucursal Norte y abre su caja allí
    Then la apertura se permite y Laura queda con una caja abierta en cada sucursal
    And cada operación usa la caja de la sucursal en la que se hace

  Scenario: 06. Aperturas concurrentes del mismo usuario
    Given Laura no tiene caja abierta y dispara dos POST /api/caja concurrentes en la misma sucursal
    When ambas transacciones compiten bajo locks en PostgreSQL
    Then exactamente una crea la sesión y la otra falla con conflicto 409 sin crear segunda caja
    And si las dos aperturas son en sucursales distintas, se permiten ambas (CAJA-4 por sucursal, escenario 05)

  # --- Resolución de caja y seguridad ---
  Scenario: 07. Resolución correcta de caja propia
    Given Laura y Sofía tienen cajas abiertas en Casa Central bajo POR_USUARIO
    When Sofía consulta /caja o realiza una operación
    Then el resolver devuelve exclusivamente la caja propia de Sofía

  Scenario: 08. Rechazo de CajaId ajeno manipulado
    Given Sofía envía en un request de operación o cierre ordinario el cajaId perteneciente a Laura
    Then el servidor valida titularidad y rechaza con 403 sin leer ni mutar la caja de Laura

  Scenario: 09. Usuario sin caja propia en POR_USUARIO
    Given Laura tiene caja abierta en Casa Central pero Pedro (con caja:set) no abrió la suya
    When Pedro intenta cobrar una venta inmediata
    Then la operación se rechaza con "No tenés una caja abierta" sin imputar el movimiento a la caja de Laura

  # --- Operaciones comerciales y financieras ---
  Scenario: 10. Venta en caja propia
    Given Laura tiene su caja abierta en POR_USUARIO
    When registra una venta al contado de $15.000
    Then el movimiento, las líneas FormaPago y el efectivo esperado impactan únicamente en la caja de Laura

  Scenario: 11. Cobro de venta diferida creada por otro usuario
    Given Pedro creó una factura diferida pendiente de cobro (Separar venta y cobro)
    When Sofía cobra esa venta desde Caja › Cobros usando su caja propia abierta
    Then el cobro y Movimiento.UsuarioId se registran en la caja de Sofía y a nombre de Sofía, nunca en Pedro

  Scenario: 12. Cobro de cuenta corriente
    Given Laura cobra $30.000 de deuda de un cliente en efectivo/transferencia
    Then emite Recibo tipo 7 e ingresa el flujo en la caja propia de Laura con autoría de Laura

  Scenario: 13. Gasto con autoría correcta
    Given Sofía registra un gasto de $2.500 en efectivo desde Gastos
    Then el gasto queda asociado a la caja propia de Sofía con Gasto.UsuarioId = Sofía

  Scenario: 14. Pago a proveedor
    Given Laura registra un pago de compra o CtaCte a un proveedor en efectivo
    Then la salida se imputa exclusivamente a la caja propia de Laura

  Scenario: 15. Nota de crédito con devolución en efectivo
    Given Laura emite una NC con devolución monetaria de $4.000
    Then registra salida por las líneas FormaPago en la caja propia de Laura

  Scenario: 16. Nota de crédito aplicada a saldo (cuenta corriente)
    Given Sofía emite una NC acreditada a Cuenta Corriente sin devolver plata
    Then reduce deuda del cliente sin sumar egreso físico en el efectivo esperado de su caja

  Scenario: 17. Nota de débito
    Given Laura emite una ND cobrada en el momento vs una ND cargada a Cuenta Corriente
    Then solo la cobrada ingresa flujo monetario a la caja de Laura; la a CtaCte no suma dinero físico recibido

  # --- Cierres y concurrencia ---
  Scenario: 18. Escritura financiera concurrente con cierre
    Given Laura cobra una venta al mismo instante en que se ejecuta el cierre de su caja
    Then el orden de locks y el reclamo condicional FechaCierre IS NULL serializan ambas operaciones sin escritura posterior al cierre ni cierre parcial

  Scenario: 19. Cierre individual ordinario
    Given Laura cierra su caja contando $125.000 frente a $125.000 esperados
    Then persiste arqueo, ResumenFinancieroCierre v1 y UsuarioCierreId = Laura sin afectar cajas abiertas de terceros

  Scenario: 20. Rechazo de cierre ordinario por otro operador
    Given Laura y Sofía tienen cajas propias abiertas
    When Sofía (sin caja_supervision:set) intenta cerrar la caja de Laura
    Then la UI oculta la acción y la API rechaza con 403

  Scenario: 21. Cierre excepcional supervisado
    Given un supervisor con caja_supervision:page+get+set cierra la caja de Laura por emergencia
    When ingresa monto contado y motivo de cierre excepcional obligatorio
    Then la caja cierra con TipoCierre = EXCEPCIONAL, conservando UsuarioAperturaId = Laura, UsuarioCierreId = supervisor y auditoría íntegra

  Scenario: 22. Diferencia de arqueo con motivo
    Given Laura intenta cerrar su caja con $124.500 frente a $125.000 esperados sin motivo
    Then el cierre se rechaza exigiendo motivo; al ingresarlo persiste DiferenciaCierre = -500 y MotivoDiferencia

  # --- Revocación de permisos ---
  Scenario: 23. Revocación del titular de una caja propia
    Given Laura tiene caja abierta en POR_USUARIO y un administrador le revoca caja:set, la deshabilita o le quita acceso a la sucursal
    Then cualquier nueva escritura o cierre ordinario en la caja de Laura se rechaza inmediatamente
    And la caja queda disponible únicamente para cierre excepcional supervisado o restitución

  Scenario: 24. Continuidad de cajas válidas de otros usuarios
    Given en Casa Central conviven las cajas abiertas de Laura (revocada/suspendida) y Sofía (habilitada)
    When se suspende la caja de Laura
    Then Sofía continúa vendiendo, cobrando y cerrando su propia caja sin interrupción ni reasignación de la caja de Laura

  Scenario: 25. Revocación del responsable de caja COMPARTIDA
    Given una sucursal en modalidad COMPARTIDA tiene caja abierta por Laura y operada por Sofía
    When Laura pierde autorización vigente
    Then se suspenden las nuevas escrituras y cierre ordinario de toda la sesión compartida conforme a SPEC-CAJA-001 v2.1.3

  # --- Supervisión y consolidados ---
  Scenario: 26. Supervisión restringida a sucursales autorizadas
    Given un supervisor tiene caja_supervision:get asignado solo a Sucursal A (no B)
    When consulta Monitor multicaja o Historial
    Then ve exclusivamente cajas de Sucursal A y recibe 403 si solicita una caja de Sucursal B

  Scenario: 27. Consolidado por sucursal
    Given Ana ($125.000), Martín ($85.000) y Lucía ($60.000) tienen cajas abiertas en Casa Central
    When el supervisor consulta el consolidado de Casa Central
    Then ve $270.000 de efectivo esperado en cajas abiertas desglosado por sesión, sin poder operar ni retirar fondos desde esa vista

  Scenario: 28. Consolidado por tenant autorizado
    Given un supervisor autorizado solo en Sucursales A y B (y no C) consulta el consolidado general del tenant
    Then el agregado incluye únicamente cajas de A y B y excluye completamente C; ADMINISTRADOR y SUPERADMIN ven todas las sucursales del comercio

  Scenario: 29. Consolidado sin duplicar movimientos ni importes
    Given existen pagos mixtos, múltiples líneas del mismo medio, gastos y cierres con snapshot v1 dentro del período
    When se consulta el consolidado
    Then cada FormaPago.Id cuenta una sola vez, los fondos iniciales no suman como ingresos y los arqueos cerrados se separan de los flujos del período

  # --- Pendientes y últimas cajas ---
  Scenario: 30. Cierre de una caja cuando permanecen otras operativas disponibles
    Given Ana y Sofía tienen cajas activas en Casa Central y existe 1 factura diferida pendiente en la sucursal
    When Ana ejecuta cierre ordinario de su propia caja
    Then se permite el cierre informando la existencia de pendientes en la sucursal sin alterarlos

  Scenario: 31. Cierre de la última caja operativa con ventas diferidas pendientes
    Given Sofía quedó con la última caja operativa abierta (otra caja eventualmente suspendida no cuenta como operativa) y hay pendientes financieros en la sucursal
    When Sofía intenta cierre ordinario
    Then el cierre ordinario se bloquea; solo un supervisor autorizado puede realizar cierre excepcional con motivo conservando intactos los pendientes

  Scenario: 32. Cierre simultáneo de las últimas cajas
    Given Ana y Sofía tienen las dos últimas cajas operativas con pendientes financieros en la sucursal y cierran exactamente al mismo tiempo
    When PostgreSQL serializa ambas peticiones bajo el lock de sucursal
    Then la primera cierra ordinariamente y la segunda es bloqueada (409) por quedar como última caja con pendientes

  # --- Configuración, históricos y snapshots ---
  Scenario: 33. Cambio de modalidad con cajas abiertas
    Given una sucursal tiene al menos una caja abierta en cualquiera de las modalidades
    When un administrador intenta cambiar la modalidad efectiva (propia o heredada affected)
    Then el cambio se rechaza con 409 identificando las sucursales bloqueantes

  Scenario: 34. Configuración heredada y propia por sucursal
    Given el tenant define modalidad predeterminada POR_USUARIO y Sucursal Sur tiene override TURNO_UNICO
    Then al abrir caja en Sucursal Norte (heredada) la sesión guarda POR_USUARIO y en Sucursal Sur guarda TURNO_UNICO

  Scenario: 35. Preservación de históricos
    Given existen cajas cerradas históricas previas (TURNO_UNICO, sin Gasto.UsuarioId o sin snapshot)
    Then conservan modalidad, totales heredados e historial sin atribuir autores ficticios ni recalcular arqueos

  Scenario: 36. Inmutabilidad del snapshot
    Given una caja en POR_USUARIO se cerró generando ResumenFinancieroCierre v1
    Then su consulta posterior, impresión y consolidación leen ese snapshot inmutable

  # --- Medios de pago, Fiscalidad, Integración y Limpieza técnica ---
  Scenario: 37. Múltiples líneas del mismo medio de pago
    Given una venta o gasto se registra con dos líneas separadas de TRANSFERENCIA (o TARJETA) en la misma operación
    Then cada fila FormaPago.Id se conserva y suma exactamente una vez en la caja y en el consolidado

  Scenario: 38. Separación de efectivo físico y pagos externos
    Given una caja recibe cobros con tarjeta, transferencia o futura plataforma manual
    Then esos montos suman en su medio correspondiente sin inflar EfectivoEsperado ni simular acreditación bancaria

  Scenario: 39. Autorización fiscal posterior a un cierre
    Given una factura cobrada en la caja de Ana quedó con estado fiscal "Por verificar" o "No" y Ana cerró su caja
    When luego se autoriza o recupera el CAE desde Comprobantes (SPEC-FISC-003/004)
    Then la factura obtiene CAE sin reabrir la caja cerrada ni modificar arqueo, pagos ni snapshot de Ana

  Scenario: 40. Ausencia de duplicaciones comerciales, financieras y fiscales
    Given un proveedor factura un pedido B2B (o comercio vende en POS) bajo POR_USUARIO con ARCA habilitada
    Then el pedido/venta, los pagos, el stock, el movimiento de caja y el CAE se registran una sola vez sin bloqueos cruzados Caja-ARCA

  Scenario: 41. Ausencia de mecanismos paralelos de resolución de caja
    Given el código ya pasó a Etapa 2
    Then ningún endpoint ni pantalla mantiene findFirst por sucursal sin titular ni una segunda implementación de resolución de caja o resumenDia UTC legacy sin migrar

  Scenario: 42. Retirada segura de componentes sustituidos durante la futura implementación
    Given al ejecutar las futuras tareas de Etapa 2 se sustituye resumenDia legacy por el servicio consolidado
    Then se verifica que no queden consumidores vivos antes de retirar el endpoint/hook obsoleto manteniendo intactos datos e históricos de Caja

  # --- Revocación concurrente con el cierre final operativo ---
  Scenario: 43. La revocación de Martín se serializa antes de que Ana valide el último cierre
    Given Martín es el responsable y operador de una caja POR_USUARIO en la sucursal y hay deuda diferida pendiente
    When la revocación de Martín adquiere primero los locks comunes y confirma su deshabilitación o pérdida de acceso
    And luego Ana solicita cerrar la última caja operativa
    Then Martín queda suspendido y no puede operar ni cerrar ordinariamente
    And el cierre ordinario de Ana ve los pendientes y se bloquea
    And sólo se permite el cierre excepcional con supervisión, motivo, arqueo y auditoría conforme a las reglas aprobadas

  Scenario: 44. El cierre válido de Ana se serializa antes de la revocación de Martín
    Given Ana solicita válidamente cerrar su propia caja mientras Martín aún tiene acceso vigente
    When el cierre de Ana toma primero los locks comunes, valida el estado vigente y confirma el cierre atómico
    And luego se confirma la revocación o deshabilitación de Martín
    Then el cierre de Ana permanece terminal e inmutable y Martín queda suspendido
    And la revocación no se bloquea ni revierte por motivos comerciales y no altera el cierre confirmado
    And cualquier recuperación posterior requiere restaurar permisos o supervisión según las reglas existentes, sin mutación retroactiva
```

---

## 19. Estrategia de pruebas futura (§24)

Reutiliza y extiende la pirámide de `SPEC-CAJA-001` sin duplicar suites completas:
- **Unitarias y de servicio (`vitest`)**: extender `src/lib/caja/buscarCajaAbierta.test.ts` (resolución en las 3 modalidades, `CAJA-4`, rechazo de `CajaId` ajeno), `pendientesCaja.test.ts` (`otrasCajasOperativasAbiertas`, exclusión de sesiones suspendidas) y `resumenFinanciero.test.ts` (agregado multi-caja por sucursal y tenant, múltiples líneas por medio, separación abiertos/período/arqueos).
- **API y seguridad (`vitest`)**: `src/app/api/caja/route.test.ts`, `/api/cajas/route.test.ts`, consolidado, aislamiento tenant/sucursal (`UsuarioSucursal`), acceso de `ADMINISTRADOR`/`SUPERADMIN`, cierre ordinario/excepcional y consumidores financieros (`crearVenta`, `crearCompra`, `cobros/[id]`, `CtaCteCliente`, `gastos`, `nota-credito`, `nota-debito`).
- **Concurrencia con PostgreSQL real (`caja.concurrent.test.ts`, obligatoria — no bastan mocks)**: aperturas simultáneas de usuarios distintos en misma sucursal, carrera `CAJA-4` del mismo usuario en la misma sucursal, aperturas válidas del mismo usuario en dos sucursales, cierre simultáneo de las dos últimas cajas con pendientes, escritura vs cierre y ambos órdenes de serialización de revocación del responsable contra el cierre final operativo (escenarios 43–44). Revocación no puede ser bloqueada por conveniencia comercial.
- **Componentes (`vitest`/RTL)**: `CajaActual` (`POR_USUARIO` propia + modo solo lectura supervisor), vista Monitor y Consolidados, filtros extendidos en `Cajas.tsx`, selectores habilitados en `ConfiguracionCaja` y `SucursalForm`, responsive y accesibilidad.
- **E2E (`e2e/journey/06-caja.spec.ts` y suite completa)**: ampliar fase 7 con dos cajeros operando simultáneamente sus cajas propias, cierre individual, monitor, consolidado y verificación post-gate.

---

## 20. Riesgos, gates productivos y decisiones pendientes

### Riesgos y mitigaciones
- **Riesgo de N+1 o sobrecarga en Monitor y Consolidados:** evitar calcular `calcularGananciaVentasCaja` por fila o sumar en memoria miles de movimientos sin agregación SQL agrupada/indexada sobre `FormaPago` y `ResumenFinancieroCierre`.
- **Riesgo de desfase entre `CAJA-001` y `CAJA-002` al redactar `plan.md`:** dado que `SPEC-CAJA-001` ya está implementada en DEV (11/12/2026), el futuro `plan.md` de `SPEC-CAJA-002` deberá partir del código realmente integrado tras concluir `SPEC-CAJA-001`.
- **Riesgo fiscal concurrente al compartir PV entre cajeros:** mitigado por el gate duro con `SPEC-FISC-003` (`FIS-D01`).

### Gate productivo obligatorio (§18)
`POR_USUARIO` **permanecerá bloqueado en producción** (selector oculto/deshabilitado y rechazo `409` en API) hasta verificar conjuntamente:
1. `SPEC-CAJA-001` implementada y aprobada en DEV y E2E.
2. Todos los requisitos y pruebas PostgreSQL reales de `SPEC-CAJA-002` superados.
3. Gate productivo completo de [SPEC-FISC-003](../../integridad-concurrencia-fiscal/spec.md) aprobado con pruebas reales de concurrencia (mocks fiscales insuficientes).

### Decisiones / pendientes realmente necesarios (ninguna pregunta abierta funcional)
1. **Unicidad: resuelta** (10/12/2026) con locks de Postgres, igual que SPEC-COR-001 D5; rige también para múltiples sesiones `POR_USUARIO`.
2. **Compatibilidad con SPEC-PAGO-001 v0.4.0:** un desglose informativo futuro por plataforma/canal sólo podrá agregarse en `VersionResumenCierre >= 2`, sin modificar v1, signos ni importes; la aprobación funcional de Pago no implementa cambios aquí.
3. **Retirada de `resumenDia=true`:** CAJA-001 T02/T16 identifica consumidores reales y documenta reemplazo/compatibilidad o retiro seguro antes de habilitar consolidación multi-caja.
