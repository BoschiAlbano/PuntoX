# SPEC-CAJA-001 v2 — Plan de implementación

> **Estado (10/12/2026):** alcance funcional aprobado y paquete documental consolidado por CONSOLIDACION-FINAL-01, pendiente de aprobación humana conjunta. Implementación no iniciada; migración y verificaciones técnicas no ejecutadas; gate productivo pendiente de SPEC-FISC-003 y controles conjuntos. **La aprobación funcional no autoriza ahora implementación, migraciones ni producción.** No usar el plan histórico [plan-v1-obsoleto.md](plan-v1-obsoleto.md).

**Objetivo:** implementar en el núcleo común de PuntoX `TURNO_UNICO` y `COMPARTIDA`, con configuración tenant/sucursal, supervisión, cierre íntegro y reportes coherentes, sin depender de tipo de tenant ni de módulos especializados.

**Arquitectura:** reutilizar la resolución central `buscarCajaAbierta()` y las rutas, servicios, componentes y permisos actuales. Guardar modalidad efectiva por sesión y cambios de configuración con bloqueos/serialización; validar autorización de consulta, operación y cierre como capacidades distintas. Mantener las operaciones financieras y el cierre en transacciones con reclamo condicional de sesión abierta.

**Stack:** Next.js App Router, TypeScript, Prisma/PostgreSQL, Zod, TanStack Query, HeroUI/Tailwind, Vitest y Playwright.

**Spec:** [spec.md](spec.md) §§1–13, especialmente §13. La etapa 2 `POR_USUARIO` pertenece a [SPEC-CAJA-002](../caja-por-usuario/spec.md), no se implementa aquí.

## Restricciones globales

- Núcleo transversal; no condicionar por `Tenant.Tipo` ni módulos del Portal.
- `TURNO_UNICO` es la modalidad efectiva inicial. `CajaCompartida` no existe en Prisma: no migrar desde ese campo.
- La sucursal y el tenant proceden de contexto autenticado/autorizado; sin fallbacks de tenant.
- `COMPARTIDA` requiere `caja:set`, acceso vigente a sucursal y permiso funcional de la operación.
- Cierre ordinario sólo por responsable; cierre excepcional supervisor con motivo, arqueo y auditoría.
- Diferencia requiere motivo; caja cerrada no reabre ni recibe escrituras financieras.
- No cambiar contratos de `PuestoCajaSeparado`; sólo copy visible “Separar venta y cobro”.
- No implementar `POR_USUARIO`, monitor multicaja, consolidados de tenant, Tesorería ni correcciones supervisadas generales.
- No ejecutar contra producción. Pruebas de concurrencia real sólo en PostgreSQL DEV aislado y autorizado.

## Contratos técnicos resueltos en TASK-01

### Datos y migración futura

Reutilizar en `Caja` `UsuarioAperturaId` como responsable y `UsuarioCierreId` como actor efectivo del cierre. `MontoCierre` conserva su semántica actual de efectivo contado. No crear equivalentes ni volver a calcular datos históricos cerrados.

| Modelo | Campo propuesto | Tipo/semántica |
|---|---|---|
| `Configuracion` | `ModalidadCajaPredeterminada` | Enum `ModalidadCaja` (`TURNO_UNICO`, `COMPARTIDA`, `POR_USUARIO`), `NOT NULL`, default `TURNO_UNICO`; leer/escribir en la fila canónica que ya selecciona `/api/configuracion` (`TenantId`, última `Id`), sin crear segunda configuración ni asumir unicidad que el schema no declara. Etapa 1 API/UI sólo acepta `TURNO_UNICO`/`COMPARTIDA`. |
| `Sucursal` | `ModalidadCaja` | Enum nullable; `NULL` hereda el valor del tenant, valor explícito es override propio. |
| `Caja` | `ModalidadCaja` | Enum `NOT NULL`, default `TURNO_UNICO`, copia efectiva inmutable de la sesión. |
| `Gasto` | `UsuarioId` | `BigInt?`, relación opcional named `Gasto_UsuarioIdToUsuario` con `onDelete: SetNull`, índice compuesto `[TenantId, CajaId, UsuarioId]`. Requerido por el servicio al crear gastos nuevos; nullable para históricos sin autor y sin backfill. |
| `Caja` | `EfectivoEsperadoCierre`, `DiferenciaCierre` | `Decimal(18,2)?`; snapshot persistido del efectivo esperado y `MontoCierre - EfectivoEsperadoCierre`. |
| `Caja` | `MotivoDiferencia` | `String? @db.VarChar(500)`; requerido en cierres nuevos cuando diferencia != 0. |
| `Caja` | `TipoCierre` | Enum nullable para filas históricas; valores nuevos `ORDINARIO` y `EXCEPCIONAL`. |
| `Caja` | `MotivoCierreExcepcional` | `String? @db.VarChar(500)`; requerido sólo para `EXCEPCIONAL`. El actor y el responsable se resuelven con los campos de usuario existentes. |
| `Caja` | `ResumenFinancieroCierre`, `VersionResumenCierre` | `Json?` y `Int?`; snapshot versionado, escrito en la misma transacción del cierre, para fijar montos, medios, dirección, actor/etiqueta histórica y totales consumidos por historial, impresión y email. No es un movimiento ni se suma al ledger. |

Declarar enums Prisma `ModalidadCaja` con `TURNO_UNICO`, `COMPARTIDA` y `POR_USUARIO`, y `TipoCierreCaja` con `ORDINARIO`/`EXCEPCIONAL`; relaciones inversas opcionales de `Usuario` a `Gasto`; agregar índices de búsqueda `[TenantId, UsuarioAperturaId, FechaCierre]` y `[TenantId, SucursalId, FechaCierre]` a `Caja`. El enum ya conoce el modo de etapa 2 para que la activación posterior no requiera reconstruir contratos; las APIs de etapa 1 sólo aceptan `TURNO_UNICO` y `COMPARTIDA`, y rechazan explícitamente un valor almacenado no disponible. **La estrategia de unicidad sigue pendiente de decisión conjunta antes de T03**; no se selecciona unilateralmente entre: (A) advisory locks con inventario y evidencia de cobertura de todos los writers/revocadores; (B) índices únicos parciales SQL, con verificación de persistencia frente a `migrate diff`; (C) restricciones únicas estándar y columnas auxiliares nullable sólo si se demuestra que ningún writer puede omitirlas o calcularlas de forma inconsistente. Cualquier opción debe garantizar CAJA-4 global por usuario, una caja abierta por sucursal en `TURNO_UNICO`/`COMPARTIDA`, varias cajas de distintos responsables en `POR_USUARIO`, incompatibilidad de modalidades, aperturas atómicas concurrentes y escrituras/cierres serializados. Los advisory locks siguen siendo el protocolo transaccional de servicio aunque una restricción de base los complemente. Revisar las migraciones existentes y `migrate diff`; ante duplicados abiertos, abortar sin autocorrección. No crear historial de arqueos sintético ni asignar autores históricos. Albano y el Líder SDD deben decidir conjuntamente la estrategia y actualizar SPEC-COR-001/este plan antes de aprobar T03. T03 está en NO-GO hasta entonces; este pendiente no bloquea la entrega documental.

**Versiones verificadas del tooling (10/12/2026):** `package.json` declara Prisma `^6.14.0`; `pnpm-lock.yaml` resuelve `prisma@6.19.3`. No se asume drift ni que el número de versión resuelva la discrepancia sobre índices: confirmar binarios/cliente instalados cuando inicie la implementación y revisar el SQL generado y los objetos existentes.

La migración suma `CHECK` SQL para que, cuando los campos nuevos estén informados, diferencia sea contado menos esperado, una diferencia no nula exija motivo, y cierre excepcional exija motivo; permite todos esos campos `NULL` en sesiones históricas. Las FK aseguran existencia de Caja/Sucursal/Usuario; pertenencia del usuario al tenant y acceso vigente a sucursal se revalidan en servicios/transacción porque los modelos actuales no tienen claves compuestas que los impongan. **La estrategia para garantizar las aperturas únicas sigue pendiente de decisión conjunta antes de T03.** La alternativa elegida deberá combinar el protocolo transaccional de servicio con una garantía de integridad persistente adecuada en PostgreSQL; los índices únicos parciales son una opción evaluable, no una decisión tomada.

`ResumenFinancieroCierre` versión 1 tiene exactamente la forma `{ filas: [{ usuarioId: string | null, usuarioNombre: string, tipoPago: number, direccion: "ENTRADA" | "SALIDA", monto: string }] }`; importes Decimal(18,2) son strings; las filas están agrupadas por actor/medio/dirección. `VersionResumenCierre = 1`. No incluye campos agregados de totales/cantidades: sus consumidores derivan totales desde `filas`, sin duplicar datos; los nombres quedan congelados. El arqueo usa columnas escalares de Caja y queda fuera del JSON. Esta versión no contiene plataforma/canal. Futura dimensión requiere versión nueva y lectores explícitos, sin reinterpretar snapshots existentes.

| Invariante | PostgreSQL | Servicio de etapa 1 | Contrato preparado para etapa 2 |
|---|---|---|---|
| Modalidad válida | Enum de tres valores; defaults y nullabilidad anteriores | Selector/API sólo expone TURNO_UNICO/COMPARTIDA; modo efectivo se copia a sesión | POR_USUARIO usa el mismo campo y tipos; sólo SPEC-CAJA-002 lo habilita |
| Caja abierta | Restricciones definitivas pendientes de decisión conjunta; claves/FKs/índices de búsqueda se validan en implementación | Bloqueos transaccionales + reconsulta + reclamo atómico; la alternativa elegida debe producir errores 409 y cubrir todos los writers | `POR_USUARIO` admite responsables distintos en una sucursal, pero CAJA-4 conserva una única caja propia abierta por usuario en todo el tenant |
| Unicidad y drift Prisma | Comparar advisory locks, índices parciales SQL y restricciones estándar con columnas auxiliares; Prisma no representa predicados parciales en schema | Revisar SQL histórico y `migrate diff`, persistencia en shadow/DEV y cobertura real de cada writer. Sin decisión conjunta, T03 no aplica migración | Cualquier cambio de modalidad/invariante exige tarea y revisión conjunta antes de desplegar |
| Cierre financiero | Tipos Decimal/FK; campos de snapshot opcionales para legados | Cierre condicional `FechaCierre IS NULL`, actor/permisos/arqueo y snapshot en misma transacción | Los mismos invariantes corren por caja individual |
| Autoría | FK nullable de gasto para preservar histórico | Usuario autenticado se fija en server, no en body | Actor de cualquier caja es el operador efectivo; opener sigue siendo responsable |

El servicio de sesión expone un resultado pequeño y común (sesión, modalidad efectiva, propietario/responsable y capacidades `consultar`, `operar`, `cerrarOrdinariamente`, `cerrarExcepcionalmente`). No crear Strategy/Factory ni abstracciones de transporte por modalidad. En etapa 1 la política permite sólo una sesión por sucursal y mantiene la restricción vigente de una caja propia por usuario en todo tenant; POR_USUARIO se agrega en el resolver de SPEC-CAJA-002 con `UsuarioAperturaId` ya existente, aprovechando la misma clave tenant-global de usuario.

**Migración temprana DEV (T03, sólo después de aprobación humana de task.md y decisión conjunta de unicidad):** revisar backup/aislamiento y conteos; ejecutar preflight de cajas abiertas sin sucursal, duplicados CAJA-4 y múltiples TURNO_UNICO/COMPARTIDA abiertas por sucursal; abortar sin autocorrección si hay conflictos. Generar SQL con `npx prisma migrate dev --create-only`; revisar SQL/preflight, restricción elegida, CHECKs, objetos de migración existentes y `migrate diff`. Sólo aplicar con autorización humana explícita y entorno validado. Después verificar PostgreSQL, ejecutar `pnpm prisma:generate` y `npx prisma validate`, registrar migración aplicada/versión del cliente. Reutilizar DEV sin resetear ni borrar datos; cada migración posterior regenera cliente antes de usar campos. Valores históricos Caja→`TURNO_UNICO`; arqueo/cierre excepcional/resumen permanecen `NULL` en cajas ya cerradas; gastos viejos conservan `UsuarioId = NULL`. Sesiones abiertas válidas mantienen sucursal, reciben `TURNO_UNICO` y se cierran por flujo nuevo. Si hay caja abierta sin sucursal, se aborta y resuelve de forma trazable fuera de esta spec; nunca inferir sucursal ni arqueo. T03 permanece NO-GO antes de resolver estrategia/compatibilidad con SPEC-COR-001 D5. No ejecutar migraciones en esta revisión documental.

### Locks, transacciones y conflictos

Usar `bloquearClave()` (`pg_advisory_xact_lock(hashtextextended(...))`) dentro de la misma transacción que lee y escribe, siguiendo SPEC-COR-001 R4/D5 y el contrato transaccional de SPEC-VENT-001. Ningún `buscarCajaAbierta()` previo a la transacción autoriza por sí solo una escritura: resolver caja, modo efectivo, permiso vigente y sucursal de nuevo dentro de `tx`.

**Orden único de adquisición:** (1) `caja-config:{tenantId}` cuando se lee/cambia modalidad o se abre; (2) `auth-usuario:{tenantId}:{usuarioId}` para escritura financiera y cambios de estado/acceso/roles de un usuario; (3) `auth-rol:{tenantId}:{rolId}` para roles efectivos, en orden ascendente si hay más de uno; (4) `caja:{tenantId}:{sucursalId}`; si una operación toca varias sucursales, en orden ascendente de ID; (5) `contador:{tenantId}:{tipo}` del contrato SPEC-COR-001; (6) filas de Caja, Comprobante/pendiente, Movimiento, Gasto y FormaPago en orden estable por tabla e ID. No adquirir una clave/tabla anterior después de una posterior. El cambio de permisos de un rol bloquea el mismo `auth-rol`; una asignación/revocación de usuario bloquea `auth-usuario`. Writers bloquean y releen roles efectivos/estado/acceso después de tomar esas claves. Adaptar callers actuales que reclaman contador antes de caja a respetar el orden.

- Apertura: configuración → usuario → roles efectivos por ID → sucursal; revisar autorización, modalidad/caja de sucursal y caja propia después de los locks. Dos aperturas de la misma sucursal se serializan; un mismo usuario en sucursales distintas se serializa por clave global y ve la primera sesión creada (CAJA-4).
- Cambio de modalidad tenant: configuración → todas las sucursales afectadas, IDs ascendentes; rechazar si hay sesión abierta en alguna afectada. Cambio de override: configuración → sucursal; rechazar con sesión abierta en esa sucursal. Una apertura nunca observa una modalidad parcialmente actualizada.
- Escritura financiera/pending: lock de usuario → roles efectivos → sucursal antes de resolver caja o insertar evento; guardar en una transacción todas las filas de comprobante, pagos, movimiento, acumuladores y callback `alConfirmar`. Incluir ventas diferidas con pendiente aunque aún no tengan caja para serializarlas frente al cierre.
- Gasto editar/eliminar: autorización usuario/roles → lock de sucursal → reclamo `updateMany` condicional (`EstaEliminado=false` y sesión aún abierta) al comienzo → actualizar gasto/FormaPago/acumuladores en la misma transacción. No permitir cambio de caja o edición posterior al cierre.
- Cierre: autorización usuario/roles → lock de sucursal → validar pendiente de sucursal → calcular arqueo y snapshot sobre lectura lógica única → validar motivo/actor → `updateMany` condicional sobre `Id` y `FechaCierre IS NULL`, persistir arqueo, resumen, actor y fecha en la misma transacción. El efectivo esperado usa saldo inicial + flujos físicos entrada − salida; caja cerrada no admite escrituras.
- Creación de pendiente, cobro y cierre comparten el lock de sucursal: el cierre o ve la pendiente confirmada y se bloquea, o precede al alta de forma serializada; nunca la omite por carrera. El filtro incluye tenant y sucursal. Pendientes históricos con sucursal nula se reportan como no asignados y no se atribuyen a una sucursal automáticamente.
- La lectura agregada del cierre ocurre tras tomar el lock y en la misma transacción; todos los escritores financieros de la sucursal deben respetarlo. Si alguna ruta no puede entrar a esa transacción, se adapta o se bloquea antes de ejecutar la tarea. No se mantiene una transacción de snapshot esperando locks de sucursal.
- Aun con el lock, cada escritura que actualiza la sesión incluye condición `FechaCierre IS NULL`; si afecta cero filas, rollback/conflict 409. El lock resuelve el orden; el reclamo condicional protege ante bypass o una ruta que aún no comparte el protocolo.
- Usar `SET LOCAL lock_timeout = '5s'` dentro de la transacción, menor que el timeout de hasta 30s de las operaciones. Lock timeout PostgreSQL (`55P03`), condición de reclamo con cero filas, deadlock (`40P01`) y serialización abortada (`40001`/Prisma `P2034`) responden 409 sin escrituras parciales. No reintentar automáticamente comandos financieros ni ARCA; la interfaz recarga estado antes de permitir reenvío. Errores de validación/permisos siguen con 4xx existentes. Evitar ciclos con el orden anterior y verificar con PostgreSQL DEV aislado.

### Fiscalidad y pendientes

SPEC-COR-001 R5 y SPEC-VENT-001 R3/D4 se preservan: ARCA se llama después del commit de venta, nunca dentro de la transacción; los locks de Caja terminan antes de la llamada externa. Una autorización fiscal en curso, `FacturaElectronica.PENDIENTE` o reproceso no retienen locks ni revierten pagos. El cierre se decide por cobro financiero, no por estado ARCA. CAJA no reabre sesiones para autorizar/recuperar CAE ni cambia arqueos, stock, pagos o movimientos durante recuperación posterior.

AUD-FISC-01 registra que la corrección base de SPEC-COR-001 mejoró `PENDIENTE`, matching y reproceso, pero la recuperación fiscal actual no constituye garantía definitiva mientras falte serialización entre emisiones concurrentes. Las pruebas mock de los mecanismos vigentes son regresión necesaria para Caja, pero no resuelven esa carencia ni bastan para habilitar modalidades en producción. La coordinación distribuida de secuencias fiscales corresponde a la spec ya formalizada [SPEC-FISC-003 v1.2.0 — Integridad y concurrencia fiscal](../../integridad-concurrencia-fiscal/spec.md), consolidada para aprobación humana, sin plan/task ni implementación. Su identidad de secuencia debe considerar CUIT emisor, ambiente fiscal, punto de venta y tipo de comprobante; Caja no selecciona ni implementa mecanismo fiscal. Varias cajas pueden compartir el punto de venta de una sucursal y no se crean PV por caja/usuario.

`SPEC-CAJA-001` puede implementarse y probarse por separado en DEV una vez aprobadas sus tareas; no incorporar correcciones fiscales en su código. `COMPARTIDA` y `POR_USUARIO` no pueden habilitarse en producción hasta que SPEC-FISC-003 resuelva los hallazgos críticos, sus pruebas de concurrencia/recovery pasen en entorno fiscal simulado, y se supere el gate conjunto financiero/fiscal descrito abajo. El gate no declara seguro el mecanismo fiscal presente sólo por pasar mocks.

Decisiones fiscales aprobadas que Caja preserva sólo como contexto de integración (no amplían alcance):

| ID | Decisión preservada |
|---|---|
| FIS-D01 | Varias cajas de una sucursal pueden compartir su punto de venta fiscal. |
| FIS-D02 | Mantener configuración fiscal actual entre sucursales; validar requisitos antes de restringirla. |
| FIS-D03 | Gestión general futura de comprobantes comerciales y fiscales. |
| FIS-D04 | Autorización automática por defecto; decisión delegada sólo en operaciones legalmente elegibles. |
| FIS-D05 | Permisos fiscales separados de caja y ventas. |
| FIS-D06 | Documento comercial sin CAE debe diferenciarse claramente y no presentarse como factura fiscal autorizada. |
| FIS-D07 | CAEA y contingencias se investigarán en futura especificación. |

No implementar switch fiscal, bandeja general, CAEA, puntos de venta por usuario/caja ni nuevas políticas fiscales en CAJA.

Para el bloqueo por cobros pendientes, filtrar Facturas A/B/C no eliminadas, `Comprobante_Factura.Estado = PENDIENTE`, tenant y sucursal. Confirmar diferido por el contrato vigente (`PuestoCajaSeparado`: factura sin caja y sin formas de pago); si una llamada envía formas al flujo diferido, rechazar el payload antes de cualquier escritura para no persistir pagos huérfanos. Excluir crédito legítimo identificado por `FormaPago` tipo cuenta corriente y la relación de cuenta corriente. `FacturaElectronica.Estado` no se usa para clasificar cobro. No modificar automáticamente estados comerciales/fiscales. La prueba cubre venta diferida, deuda válida, comprobante de otra sucursal, fiscal PENDIENTE y cobro concurrente.

### Permisos efectivos

`caja_supervision:page` sólo muestra navegación; `page + caja_supervision:get` habilitan consultas; `page + get + caja_supervision:set` habilitan únicamente cierre excepcional. `set` no concede consulta implícita ni operación ordinaria. El cierre ordinario requiere `caja:set`, el responsable de apertura habilitado y con acceso a sucursal; para operar en `COMPARTIDA`, `caja:set` más el permiso funcional del comando y acceso vigente a esa sucursal. Un operador compartido nunca gana cierre ordinario ajeno.

En backend, un helper acotado de caja consulta usuario, perfil/permisos efectivos, `UsuarioSucursal` y estado de sucursal en DB; `app_metadata`, JWT y cachés no son autoridad financiera. Revalidar dentro de cada transacción. El escritor toma lock de autorización de usuario, luego roles efectivos y después sucursal; endpoints de bloqueo/deshabilitación, asignación de roles y revocación de acceso usan las mismas claves antes de confirmar. Un write ya serializado puede terminar antes de que retorne la revocación; cualquier operación iniciada después de que ésta confirme se deniega. Cambios de permisos de rol toman su lock y los writers revalidan roles efectivos. T02 identifica todas las rutas; T04/T14 no pasan si un revocador queda fuera del protocolo. Para sucursal: cambio/desactivación de estado bloquea primero configuración cuando corresponda y luego sucursal; revocar acceso de una persona toma usuario y sucursal en el orden global. `ADMINISTRADOR` supervisa sólo en su tenant; `SUPERADMIN` queda fuera de superficies financieras incluso si auth lo eleva a `*`. No cambiar auth global. Si la persona responsable de una caja `COMPARTIDA` queda bloqueada, deshabilitada, pierde acceso a esa sucursal o pierde `caja:set`, se suspende la sesión compartida completa: ningún otro operador puede iniciar nuevas escrituras ni el responsable cerrar ordinariamente mientras persista la revocación. Una supervisora/supervisor con `caja_supervision:page+get+set` puede cerrar excepcionalmente con motivo, arqueo y auditoría. No cerrar ni borrar automáticamente la sesión. Si se restituye acceso antes del cierre, permisos y responsabilidad vuelven a resolverse desde DB en cada operación; no se usa estado cacheado.

| Modalidad/capacidad | Abrir | Operar flujo financiero | Consultar otra sesión | Cierre ordinario | Cierre excepcional |
|---|---|---|---|---|---|
| `TURNO_UNICO` | usuario habilitado con `caja:set`, sucursal vigente, ninguna caja abierta en esa sucursal | responsable + `caja:set` + permiso de dominio | `caja:get` según alcance | sólo responsable habilitado con sucursal/permisos vigentes | supervisor `page+get+set`, motivo y arqueo |
| `COMPARTIDA` | igual a TURNO_UNICO | usuario habilitado asignado a sucursal + `caja:set` + permiso de dominio; se guarda usuario actuante | `caja:get` según alcance | sólo responsable que abrió | supervisor `page+get+set`, motivo y arqueo |
| `POR_USUARIO` (SPEC-CAJA-002) | contrato común; usuario propietario, CAJA-4 global por tenant | usuario propietario + permisos de dominio | monitor/consolidados por SPEC-CAJA-002 | dueño responsable | contrato común supervisor sólo si SPEC-CAJA-002 lo habilita; no implementar ahora |

La consulta/supervisión queda limitada por tenant y permisos de sucursal; ADMINISTRADOR tiene todas las sucursales propias de su tenant. SUPERADMIN no accede a datos financieros. En administración/eliminación lógica de una sucursal, si existe una sesión abierta se rechaza el cambio con 409 hasta el cierre; no borrar ni esconder la sesión/historial.

### Contrato HTTP y ciclo de vida

Mantener rutas existentes y DTOs camelCase. `PUT /api/configuracion` agrega `modalidadCajaPredeterminada: TURNO_UNICO|COMPARTIDA`; lectura devuelve el mismo valor. Las rutas existentes de sucursal agregan `modalidadCaja: TURNO_UNICO|COMPARTIDA|null` (null = heredar) y devuelven `modalidadCajaPropia`, `modalidadCajaEfectiva`, `modalidadHeredada`. `GET /api/caja?soloAbierta=true&sucursalId=...` incluye sesión y capacidades; `POST /api/caja?sucursalId=...` mantiene body `{ montoInicial }`; `PATCH /api/caja?accion=cerrar&sucursalId=...` para cierre ordinario recibe `{ montoCierre, motivoDiferencia? }`; cierre excepcional recibe además `cajaId` y `motivoCierreExcepcional` obligatorio. Valores de tenant, actor y capacidades salen de sesión/DB, nunca del payload. `montoCierre` conserva semántica de efectivo contado. Respuesta de lectura expone modalidad, responsable, actor, estado, capacidades calculadas en backend, arqueo y agregados. Errores: 401 sesión/usuario ausente; 403 permiso efectivo/tenant/sucursal/estado usuario; 400 schema o regla de negocio inválida; 404 caja/sucursal inexistente dentro del tenant; 409 carrera, sesión ya cerrada, caja incompatible, cambio de modo/sucursal bloqueado, pendiente financiero o conflicto de lock; 500 sólo error inesperado. Mantener formato común de errores y `handleError`.

Ciclo de vida: configuración efectiva → apertura (fija modalidad y responsable) → operaciones validadas dentro de transacción con actor y caja abierta → consulta/supervisión de sólo lectura → cierre ordinario por responsable o excepcional auditado → snapshot inmutable en historial/impresión/email. Estado cerrado es terminal: sin reapertura, edición o eliminación financiera. Desactivar sucursal, revocar permiso, bloquear/deshabilitar usuario o retirar acceso nunca cierra ni borra una sesión; impide nuevas escrituras y deja disponible el cierre excepcional.

### Ledger y reportes

El detalle de `FormaPago` asociado al comprobante/caja, y `FormaPago` asociado a `Gasto`, contiene el importe por medio (incluidos pagos mixtos). `Movimiento` aporta evento de caja, signo/dirección, caja y usuario actuante para operaciones comerciales; `Gasto.UsuarioId` aporta actor de gastos nuevos. `DetalleCaja` y los acumuladores de Caja son proyecciones históricas, nunca una segunda fuente que se sume a `FormaPago`. `Movimiento.Monto` representa total del comprobante y no se reparte por medios ni se suma al detalle por medio.

El clasificador distingue evento comercial/fiscal de flujo financiero efectivo. Facturas, NC y ND pueden corregir ventas, impuestos, saldos o documentos sin mover dinero: `Comprobante.Total`, `Movimiento.Monto`, emisión/CAE y el signo comercial nunca bastan para crear entrada/salida de caja. `FormaPago` es la fuente de líneas declaradas por medio, pero `TipoPago=CUENTA_CORRIENTE` representa crédito otorgado (o cuenta por pagar), no dinero recibido/pagado; no se agrega a efectivo ni a cobranza. Sólo cobros/pagos posteriores efectivamente confirmados crean sus propias líneas monetarias una vez. Una NC con devolución pagada es salida por sus formas monetarias; NC aplicada a saldo/crédito sin devolución no es flujo. Una ND efectivamente cobrada es entrada por sus formas; ND cargada a cuenta corriente sin cobro no es caja. Otros usos fiscales/comerciales que no representen pago no crean flujo por su `Total`. Gastos son salidas monetarias sólo por las formas efectivamente registradas; Presupuesto y Remito se excluyen cuando no representan plata. El medio conserva la semántica vigente de `TIPO_PAGO`; no representa plataforma, canal, destino ni condición comercial. La regla de efectivo esperado se calcula sólo desde la clasificación del medio físico: `EfectivoEsperado = MontoInicial + entradas EFECTIVO - salidas EFECTIVO`; fondos iniciales no son ingreso comercial. Entradas/salidas por persona y medio suman cada fila monetaria `FormaPago` una sola vez, agrupada con el `Movimiento.UsuarioId` del comprobante o `Gasto.UsuarioId`; actor histórico inexistente se agrupa como “Sin autor (histórico)”. El resumen no se limita a 50 movimientos ni usa paginación de pantalla. Mantener separada la selección de filas monetarias y la clasificación de efectivo de las dimensiones de agrupación del reporte, para que una futura dimensión de plataforma no altere el signo, el medio ni el arqueo.

La identidad de una forma para deduplicación es `FormaPago.Id` dentro del tenant (clave de lectura `(TenantId, FormaPago.Id)`); el agregador conserva ese ID hasta deduplicar la unión de fuentes y agrupa después. No deduplicar por monto, medio, comprobante o actor: dos filas con igual importe son dos pagos legítimos. Si una consulta trae la misma fila por joins de Movimiento/Comprobante o Caja/DetalleCaja, contarla una sola vez por ID. `Movimiento.Monto`, totales de comprobante, `DetalleCaja` y acumuladores sólo sirven para reconciliación y nunca se suman a `FormaPago`.

En el cierre guardar en `ResumenFinancieroCierre` únicamente las filas ya clasificadas del contrato v1 y su versión; no guardar totales/cantidades agregados duplicados. Caja actual, historial, impresión y email consumen el mismo agregado; abierta se calcula desde ledger vigente sin límite de 50 salvo las listas visuales; cerrada nueva se renderiza desde snapshot. Históricos sin snapshot sólo exponen importes persistidos, con `MontoCierre` como contado y acumuladores marcados legacy, sin arqueo reconstruido. Los acumuladores son proyecciones de reconciliación, nunca segunda suma.

Antes de cerrar, el clasificador conserva cada fila identificada por `(TenantId, FormaPago.Id)` y comprueba que sus relaciones producen un único contexto coherente de tenant/sucursal/caja, dirección y actor. Repeticiones idénticas por joins se deduplican; si una fila aparece asociada a cajas, direcciones o actores incompatibles, se devuelve un detalle de inconsistencia por ID y contextos/importe, sin escoger uno arbitrariamente. Una inconsistencia que impida asignar el flujo con certeza bloquea tanto cierre ordinario como excepcional con `409 INTEGRIDAD_FINANCIERA_INCONSISTENTE`; no se escribe snapshot ni se corrigen datos automáticamente. La consulta de pre-cierre también compara el ledger canónico con `DetalleCaja`/acumuladores. Desfases de proyección quedan explícitamente reportados y nunca cambian el efectivo esperado; se muestran al responsable/supervisor antes del cierre. Si el desfase revela una asociación o un importe primario no unívoco, aplica el bloqueo 409 anterior. Nunca modificar históricos para ocultar discrepancias.

La etapa 2 se extiende a nivel de consulta/servicio con la misma sesión, ledger, snapshot y claves de lock: filtros de monitor por tenant/sucursal, owner único por tenant y agregados de sucursal/tenant sólo lectura. No añadir en etapa 1 tablas de monitor, consolidados, transferencias ni un segundo ledger.

### Gate de integridad financiera y fiscal para producción

Antes de habilitar `COMPARTIDA` o `POR_USUARIO` en producción, incluso con código desplegado y modalidad efectiva `TURNO_UNICO`, deben cumplirse todos estos gates: (1) conciliación de fixtures de pagos mixtos, cuenta corriente, gastos, NC/ND y fondos iniciales; una fila `FormaPago.Id` una vez y arqueo/snapshot iguales en API, historial, impresión/email; (2) concurrencia de apertura, revocación, operación/cierre, doble cierre, gasto y pendiente en PostgreSQL DEV; (3) SPEC-FISC-003 aprobada e implementada, hallazgos críticos de AUD-FISC-01 corregidos y secuencias simultáneas verificadas contra ARCA simulado; (4) regresión integrada de Caja/fiscalidad que demuestra autorización post-commit, `PENDIENTE`, recovery idempotente, sin reemisión ante consulta incierta, sin cambio retroactivo de stock/pagos/movimientos/arqueos y ninguna llamada ARCA dentro de tx; (5) migración/preflight verificados y Prisma Client regenerado; (6) revisión conjunta de líder técnico y responsable fiscal, más aprobación humana del informe de salida. DEV de Caja puede completarse independientemente; mocks de la implementación fiscal actual, por sí solos, no satisfacen el gate productivo. Nunca llamar ARCA real para pruebas. Si falta cualquier requisito, mantener `TURNO_UNICO` y bloquear flags de modalidades nuevas en producción.

### Evolución futura: plataformas de pago (fuera de CAJA-PLAN-02)

AUD-PAGO-01 informa catálogos reutilizables `Tarjeta`, `Banco`, `CuentaBancarias`, `Cheque` y `DepositoCheques` y detalles de tarjeta por pago. `SPEC-PAGO-001 — Gestión de medios, plataformas y canales de pago` ya está formalizada como spec independiente del núcleo transversal, versión 0.3.0, consolidada para aprobación humana, sin plan/task ni implementación. El ID está en los índices. CAJA preserva sus contratos sin implementar los cambios de pago:

1. **PAGO-D01:** reutilizar `Tarjeta`, distinguir débito/crédito y admitir marca, cuotas y cupón opcionales; no guardar números completos de tarjeta.
2. **PAGO-D02:** habilitar/deshabilitar medios de pago por tenant y preservar históricos.
3. **PAGO-D03:** catálogo manual de plataformas por tenant, asociación opcional por línea `FormaPago` y preparación para integración posterior; sin asumir convenio.
4. **PAGO-D04:** canales opcionales de cobro (QR, terminal POS, link u otros justificados).
5. **PAGO-D05:** permitir múltiples líneas del mismo medio; sin unicidad por `(ComprobanteId, TipoPago)`.
6. **PAGO-D06:** separar ventas, cobranzas, crédito otorgado, egresos, efectivo físico y rentabilidad.
7. **PAGO-D07:** preservar `Banco`, `CuentaBancarias`, `Cheque` y `DepositoCheques` hasta diseñar Tesorería.
8. **PAGO-D08:** verificar semántica de `Caja.Ganancia`, `DetalleCaja` y acumuladores; corregir reportes sin inventar información histórica.
9. **PAGO-D09:** resolver los defectos de integridad asignados y diseñar evolución de pagos en spec independiente.

Estas decisiones no agregan capacidad a CAJA-PLAN-02.

No existen convenios ni integraciones oficiales con SIRO, Mercado Pago, Payway u otros; los nombres son ejemplos conceptuales. Plataforma comercial, integración técnica, medio, canal, destino financiero, registro manual, confirmación externa y acreditación son conceptos distintos. Una plataforma manual podrá vincularse en el futuro a una integración preservando identidad/referencias/históricos; no significa convenio, pago verificado automáticamente ni fondos acreditados. Conectores, credenciales, webhooks, QR dinámicos, links de pago y conciliación no están aprobados para esta etapa ni para CAJA.

La spec de Pago define el lifecycle del catálogo manual por tenant, asociación opcional de plataforma y referencia externa por línea FormaPago, registro manual de pagos verificados por el comercio, reportes por medio/plataforma sin duplicar importes y conservación de históricos. El alta no valida automáticamente pagos ni representa convenio. Los canales/destinos sólo se persisten si el plan aprobado acredita necesidad. CAJA conserva `FormaPago` como fuente única del importe, múltiples filas del mismo medio, `Movimiento`/`Gasto` como fuentes del evento/actor, clasificación financiera independiente de plataforma/canal, arqueo sólo sobre efectivo físico, snapshots v1 con dimensiones actuales y lectores explícitos por versión, sin backfills ficticios. No añadir modelos, campos, enums, migraciones, APIs ni permisos de pago dentro de CAJA. Metadatos futuros no alteran importes ni duplican movimientos; snapshot de versión futura podrá congelar ID/etiqueta del clasificador sin cambiar arqueos históricos.

### Incorporación de AUD-PAGO-01 — alcance y ownership

La tabla separa defectos existentes y nuevas funciones. Los arreglos asignados a CAJA son sólo los necesarios para resolver la caja y preservar importes/autoría/integridad; no convierten en alcance de caja todos los defectos de pagos.

| Categoría | Hallazgo | Evidencia | Prioridad | Spec/tarea responsable | Acción propuesta | Dependencias |
|---|---|---|---|---|---|---|
| Corrección de cajas | Aislamiento de sucursal en escritores, gastos, consultas y cierres | AUD-PAGO-01; APIs `caja`, `cajas`, `gastos`, consultas de cierres | Alta | CAJA-001 T02, T05B, T07–T14; Implementador asignado | Validar tenant+sucursal dentro de tx/queries; sin vistas cruzadas no autorizadas. | T19 E2E sucursal |
| Corrección de cajas | Pendientes financieros y venta diferida | AUD-PAGO-01; `/api/cobros/[id]`, `Comprobante_Factura.Estado`, `FacturaElectronica.Estado` | Alta | CAJA-001 T10B/T12; Implementador asignado | Filtrar tenant+sucursal; distinguir pendiente de cobro, crédito corriente y estado fiscal; serializar alta/cobro/cierre. | SPEC-COR-001/AUD-FISC-01 |
| Corrección de cajas | Resumen diario y zona horaria Argentina | AUD-PAGO-01; `src/lib/utils/rangoFechas.ts`, `useCaja.ts` | Media | CAJA-001 T02/T13/T16; Implementador asignado | Tenant+sucursal en query; rango según día Argentina; agregación temporal full-range aunque la lista pagine. | Fixtures de T13/T16 |
| Corrección de integridad | Writes financieros y tipo de pago desconocido | AUD-PAGO-01; `TIPO_PAGO` en `src/lib/constants/comprobantes.ts` (1..5) | Alta | CAJA-001 T07–T13; Implementador asignado | Validar writes 1..5; rechazar 0/unknown sin coerción; legacy desconocido visible para reconciliar, nunca efectivo por default; cada operación atómica. | T03, SPEC-COR-001 |
| Corrección de cajas | Autoría y sucursal de movimientos/gastos | AUD-PAGO-01; `Movimiento.UsuarioId`, `Gasto.UsuarioId` aditivo del plan | Alta | CAJA-001 T06–T14; Implementador asignado | Actor/tenant/sucursal autenticados; gasto nuevo conserva actor; históricos nulos sin atribución. | T03/T06/T11 |
| Integración CTA | Cuenta corriente es crédito, no dinero recibido | AUD-PAGO-01; `FormaPago_CtaCte`, rutas de cobro/pago y SPEC-CTA-001 | Alta | CAJA-001 T09/T10B; SPEC-CTA-001; Líder SDD coordina | CAJA sólo cuenta el cobro/pago real; cambios de saldo/imputación corresponden a CTA; conservar guards COR-001. | Contratos SPEC-CTA-001/COR-001 |
| Corrección de cajas | FormaPago múltiple y doble conteo | AUD-PAGO-01; `FormaPago.Id` PK, `ComprobanteId` y `GastoId` opcionales en `schema.prisma` | Alta | CAJA-001 T07–T13; Implementador asignado | Deduplicar `(TenantId, FormaPago.Id)`, no por tipo/monto/comprobante; múltiples líneas por medio; no sumar `Movimiento.Monto`, acumuladores ni `DetalleCaja`. | T13 classifier |
| Corrección de cajas | Paginación e histórico de agregados | AUD-PAGO-01; listado visual de movimientos con límite y snapshot Caja en plan | Alta | CAJA-001 T13/T16/T17; Implementador asignado | Full-range para agregados, paginar sólo listas; snapshot inmutable/lector versionado; no inventar arqueo legacy. | T12–T13 |
| Corrección de cajas | Consistencia pantalla/arqueo/snapshot/impresión/email | AUD-PAGO-01; contrato `ResumenFinancieroCierre` | Alta | CAJA-001 T12/T13/T16/T17; Implementador asignado | Mismo agregado/snapshot sin volver a sumar fuentes; igualdad de importes en gate. | T18 gate |
| Fuera de alcance Caja | `Caja.Ganancia`/`calcularGananciaVentasCaja()` | Código leído `src/lib/caja/ganancias.ts`: `Total − costos` de comprobantes asociados a Movimiento; resta NC, suma Factura/Remito/ND | Media, dueño Analíticas debe decidir | T02 caracteriza; Analytics/negocio decide | No es efectivo ni flujo neto; mapear consumidores antes de cambio, mantener separado y no reconstruir históricos. | Definir producto/consumidores |
| Defecto preexistente de seguridad | Riesgo de captura/almacenamiento/exposición de PAN completo u otros datos de tarjeta | AUD-PAGO-01; campo `FormaPago_Tarjeta.NumeroTarjeta` y sus writers/lectores a inventariar | P0 | SEC-TARJETA-01; owner responsable SDD Seguridad, fuera de CAJA/PAGO | Bloquear entradas/escrituras sensibles, proteger respuestas/logs/tickets/email/reportes, definir campos permitidos y criterio de cierre con evidencia. No inspeccionar ni borrar históricos sin aprobación separada; no asumir PAN ni last4. | `docs/ROADMAP.md` §2; antes de habilitar escritores nuevos de tarjeta |
| Defecto preexistente | Default ID 0 vs `TIPO_PAGO` 1..5 | AUD-PAGO-01; constantes canónicas en `comprobantes.ts` | Alta para writes | CAJA-001 T07–T11; luego SPEC-PAGO | Usar constantes y validar; no mapear cero silenciosamente ni cambiar históricos sin plan. | T03/T07–T11 |
| Defecto preexistente | Pérdida silenciosa de metadatos de tarjeta | AUD-PAGO-01; `Tarjeta` y `FormaPago_Tarjeta` en Prisma | Media | [SPEC-PAGO-001 v0.3.0](../../gestion-medios-pago/spec.md), núcleo transversal | Reutilizar catálogo/relación; conservar metadatos; subtipo crédito/débito y detalles opcionales; no guardar datos sensibles. Plan/task futuros propios, sin cambios de pago en Caja. | Aprobación humana y plan/task PAGO |
| Defecto preexistente CTA | `crearVenta` no valida `ActivarCtaCte`; cobro diferido no valida deuda previa; `TipoPago=4` puede aparecer en recibo tipo 7; gasto a cuenta corriente puede carecer de acreedor | AUD-PAGO-01 y REV-CRUZADA-01A; `FormaPago_CtaCte`, rutas CTA/VENT/Gastos | Alta | CTA-PAY-01/02 owner CTA/VENT; CAJA-PAY-01 owner CAJA T11 coordinado con CTA; `docs/ROADMAP.md` | Asignar a tareas concretas de SPEC-CTA-001/SPEC-VENT-001/CAJA T11; rechazar inválidos antes de writes y contar sólo dinero recibido. No redefinir saldo/imputación de CTA. | Líderes CTA/VENT/CAJA coordinan contratos y orden |
| Defecto preexistente analíticas | Indicadores potencialmente incorrectos en dashboard/reportes | AUD-PAGO-01; dashboard, Analytics y métodos/hook de datos | Media | ANL-PAY-01 owner Analytics, fuera de CAJA salvo DTO | Separar venta/cobranza/crédito/egresos/efectivo/rentabilidad; corregir NC en períodos sin venta, granularidad de conteos, fecha/sucursal y desglose de medios; reconciliar sin sumar varias fuentes. | `docs/ROADMAP.md`; evidencia por período/sucursal |
| Evolución futura | Bancos, cuentas, cheques, depósitos y acumuladores | AUD-PAGO-01; modelos `Banco`, `CuentaBancarias`, `Cheque`, `DepositoCheques` | Futura | Tesorería; CAJA T01/T02 sólo caracteriza/reconcilia | Preservar modelos/consumidores, no borrar ni inventar históricos antes de la spec de Tesorería. | SPEC-TES futura |
| Funcionalidad futura aprobada conceptualmente | Medios/plataformas/canales manuales | AUD-PAGO-01 PAGO-D01…D09; [SPEC-PAGO-001 v0.3.0](../../gestion-medios-pago/spec.md) | Futura | SPEC-PAGO-001, núcleo transversal; consolidada para aprobación humana, sin plan/task ni implementación | No duplicar movimientos ni crear integraciones; decisiones/alcance permanecen en Pago. No crear schema/campos/routes dentro de Caja. | Aprobación humana y plan/task propios |

### Interfaz, compatibilidad y DEV

La especificación funcional existente es autoridad para navegación: Preferencias de Venta → Caja y pagos; override heredado/propio en sucursales; permisos en roles; supervisión en navegación común de Caja. Usar componentes/estilos actuales y selector de modalidad, nunca un interruptor. Texto “Separar venta y cobro” sigue separado de modalidad. No usar capturas para definir la integración, no crear sistema paralelo, no consultar `Tenant.Tipo` ni módulos del Portal.

La auditoría previa informó DEV local (app 3001, Supabase 54321, PostgreSQL 54322, 27 migraciones y tenant de demo 2), pero antes de cualquier futura migración/prueba real el líder verifica procesos/puertos, URLs/credenciales efectivas, que las conexiones no sean productivas, tenant y sucursales esperados, backups, datos/reset y disponibilidad de disco. No usar seeds, `reset`, `clean` ni borrar datos persistentes. Esta sesión no ejecutó pruebas ni migraciones.

## Foco de revisión

- Cambio de modalidad concurrente con apertura: una sesión no debe abrirse con modalidad incompatible ni quedar fuera del bloqueo.
- Responsable pierde permiso, estado activo o acceso de sucursal: nuevas escrituras ordinarias se rechazan y sólo queda cierre excepcional.
- Gastos con pagos mixtos, datos antiguos sin autor o edición/borrado concurrente: no atribuir autoría retroactiva ni duplicar/restar dos veces.
- Una caja cierra mientras llega una operación financiera: exactamente una secuencia válida, sin parcialidad ni escritura post cierre.
- Más de 50 movimientos y múltiples medios: agregados completos idénticos en pantalla, impresión y email.

## Relevamiento de contratos y archivos

| Área | Archivos/contratos actuales | Afectación prevista |
|---|---|---|
| Datos | `prisma/schema.prisma`: `Caja` (UsuarioAperturaId, UsuarioCierreId, MontoInicial, MontoCierre, FechaCierre, acumuladores y relaciones); `Movimiento.UsuarioId`; `Gasto` no tiene usuario; `DetalleCaja` resume medios; `Configuracion` tiene `PuestoCajaSeparado` y `NotificacionesCierreCaja`; `Sucursal` es multi-tenant. No existe `CajaCompartida`. | Contrato definitivo de campos, enums, relaciones, índices, defaults y nulos históricos está en “Datos y migración futura” arriba; migración aditiva y preflight sin atribución histórica. |
| Resolución | `src/lib/caja/buscarCajaAbierta.ts`; implementada para dueño+tenant+sucursal; filtra `FechaCierre` y `UsuarioCierreId`; retorna null o error si la caja del usuario está en otra sucursal. | Extender con modalidad/capacidades, conservar una sola decisión central y firma de compatibilidad para consumidores. Resolver autorización de usuario/sucursal desde contexto validado; no confiar en body. |
| Operación/cierre | `src/app/api/caja/route.ts`: GET/POST/PATCH; permisos `caja:get`/`caja:set`; apertura, movimientos, GET caja e historial/resumen; cierre y pendientes. | Separar las capacidades devueltas y aplicadas; serializar apertura/cambio; cierre condicional y atómico; clasificación de pendientes, arqueo obligatorio y excepcional. |
| Consumidores | `src/lib/ventas/crearVenta.ts`, `src/lib/compras/crearCompra.ts`, `src/lib/services/comprobantes.ts`; `src/app/api/CtaCteCliente/route.ts`, `proveedores/cta-cte/route.ts`, `cobros/[id]/route.ts`, `comprobantes/route.ts`, `comprobantes/nota-credito/route.ts`, `nota-debito/route.ts`, `gastos/route.ts`. Todos usan `buscarCajaAbierta()` tras SPEC-VENT-001. | Verificar en transacción sesión abierta y capacidades del ejecutor sin duplicar selector. Cada consumidor conserva su permiso funcional y reglas de dominio. No agregar dependencias B2B/calle al core. |
| Autorización | `src/lib/constants/permissions.ts` deriva catálogo; `src/lib/constants/comprobantes.ts` reexporta; `/api/roles` valida `ALL_PERMISSIONS`; `RolForm.tsx` construye tabla por módulo; `getAuthUser.ts` administra ADMINISTRADOR/SUPERADMIN y permisos. | Incorporar permiso supervisor al catálogo/UI/API de roles; guardas específicas de alcance y rol. ADMINISTRADOR supervisa tenant; SUPERADMIN no tiene acceso financiero automático. |
| Settings/sucursales | `src/components/configuracion/ventas/ConfiguracionCaja.tsx`; `src/hooks/useConfiguracion.ts`; `src/app/api/configuracion/route.ts`; `src/components/sucursales/SucursalForm.tsx`; `/api/sucursales` y `/api/sucursales/[id]`. | Extender configuración general existente. Resolver valor propio/heredado/efectivo; rechazo con lista de sucursales bloqueantes. Mantener contratos de pagos existentes. Copy de `PuestoCajaSeparado` sólo cambia a “Separar venta y cobro”. |
| Pantallas de caja | `CajaActual.tsx`, `useCaja.ts`, `CajaHistorialDetalleScreen.tsx`, `Cajas.tsx`, `GastosView.tsx`, `CobrosScreen.tsx`; rutas `/caja`, `/caja/historial`, `/caja/gastos`, `/caja/cobros`. | Desglosar caja existente/consultable/operable/responsable/cierre; reusar vistas y extraer unidades enfocadas para evitar concentrar estado en CajaActual. Supervisión real en navegación común, historial y excepcional sin monitor multicaja. |
| Reportes | `ReporteCajaImprimible.tsx`; `src/lib/caja/emailCierre.ts`; `/api/caja` actualmente genera datos y agrupa. | Un servicio/consulta agregada completa por usuario y medio (sin paginación truncante), consumida por pantalla, impresión y email. No sumar tanto `DetalleCaja` como formas de pago para la misma operación. |
| Pruebas | `src/lib/caja/buscarCajaAbierta.test.ts`; API `src/app/api/caja/route.test.ts`, gastos, ventas, cobros y permisos; componentes CajaActual/Cajas y hooks; `emailCierre.test.ts`; `permisos-rutas.test.ts`; E2E `e2e/journey/06-caja.spec.ts`, `07-ventas.spec.ts`. | Caracterización de comportamiento compatible, tests unitarios/API/UX, escenarios concurrentes transaccionales en DEV y fases E2E afectadas. |

## Permisos: decisión aprobada en PLAN-01

El módulo `caja_supervision` (`caja_supervision:page`, `:get`, `:set`) tiene etiqueta “Supervisión de caja”, visible agrupado junto a Caja en `RolForm`:

- `page`: acceso a la sección de supervisión.
- `get`: consultar cajas, movimientos, gastos autorizados, historial y arqueo del alcance autorizado.
- `set`: únicamente ejecutar cierre excepcional auditado; nunca escribir movimientos/gastos ni operar ventas.

El sistema actual deriva permisos por módulo y `RolForm`/`ALL_PERMISSIONS` depende de esa definición; el permiso aislado `caja:supervisar` no encaja sin excepciones a esa convención. Este módulo permite delegar lectura sin delegar cierre. Mantener guardas explícitas: ADMINISTRADOR obtiene supervisión sólo en su tenant; SUPERADMIN se excluye de las rutas de información y cierre financiero aun cuando el mecanismo genérico lo eleve a `*`; empleados no reciben el nuevo módulo por migración. `caja:set` sigue siendo requisito del responsable para cierre ordinario. Es una resolución técnica del plan, sin cambio de reglas funcionales.

## Bloques y camino crítico

```text
A. Contratos y caracterización
   └── B. Modelo + migración DEV temprana + Prisma Client
       ├── C. Permisos/revocación + configuración y locks
       │   └── D. Resolver y apertura
       │       └── E. Writers financieros y fiscales compatibles
       │           └── F. T13 clasificador/agregado
       │               └── G. T12 pendientes/arqueo/cierre atómico
       │                   ├── H. supervisión/historial/reporte UX
       │                   └── I. impresión/email + navegación
       └── J. revisión visual por Implementador asignado, con DTOs congelados
           └── K. gate DEV financiero/fiscal + E2E + documentación
```

Camino crítico: T01/T02 → T03 (migración y cliente temprano, sólo tras revalidar índices) → T04/T05/T05B/T05C → T06 → T07–T11 → T13 → T12 → T14/T16/T17 → T18/T19 → T20/T21. La relación T13 → T12 es obligatoria: el snapshot se genera desde el agregado ya caracterizado. UX visual puede avanzar después de congelar contratos sin bloquear el desarrollo backend, pero la habilitación productiva espera el gate completo.

### Propiedad de archivos y distribución propuesta

| Área | Propiedad propuesta | Límite/solapamiento |
|---|---|---|
| Auditoría | Auditor independiente coordinado por el usuario | Revisión sin edición concurrente de archivos asignados a implementación. |
| Schema, SQL de migración, cliente Prisma, locks, permisos, APIs y servicios | Implementador asignado por el Líder SDD | Un solo propietario por archivo compartido (`schema.prisma`, migración, auth, API, hooks); integración con otras specs coordinada antes de editar. |
| Visual de configuración y sucursal | Implementador asignado a componentes | `ConfiguracionCaja.tsx`, `SucursalForm.tsx` y pruebas acordadas, con DTO/API congelados; sin API, hooks, auth, permisos ni schema salvo asignación separada. |
| Visual de roles, caja actual, historial y reporte | Implementador asignado a componentes | Componentes listados (`RolForm.tsx`, `CajaActual.tsx`, `CajaHistorialDetalleScreen.tsx`, `Cajas.tsx`, `CajaResumenCompartido.tsx`, `ReporteCajaImprimible.tsx`); dueño por archivo registrado antes de empezar. |
| Hooks, DTOs cliente, integración de APIs y navegación | Implementador asignado con ownership explícito | `useConfiguracion.ts`, `useCaja.ts`, `useCajasQuery.ts`, `src/components/dashboard/Sidebar.tsx` y páginas de Caja; un editor por archivo compartido. |
| Pruebas API/DB/unitarias y seguridad | Agente de Pruebas, validado por Líder SDD | Las pruebas fijan aceptación; no se cambia producción para acomodar caracterización. PostgreSQL y E2E se ejecutan de forma serial. |
| Migración DEV, gate financiero/fiscal, índices, documentación y cierre | Implementador(es) asignado(s), bajo gates del Líder SDD y aprobación humana | Sólo tras aprobación de `task.md` y autorización de entorno; T03 no habilita rollout. Revisión humana final obligatoria. |

Coordinación SDD: el Líder SDD decide secuencia y delegación según la política vigente del equipo; no se prescribe herramienta, cantidad de agentes ni nivel de razonamiento. Cada tarea tiene un Implementador, archivos de propiedad explícita y validación del Agente de Pruebas. La auditoría independiente se coordina por el usuario. Codex, Claude y Antigravity son herramientas opcionales, no propietarios. Nunca se solapan ediciones de archivos compartidos ni tareas sobre DEV, migraciones o suites E2E.

### Bloques de trabajo

1. **Contratos aditivos tempranos:** schema/migración, valores iniciales `TURNO_UNICO`, sesión histórica, autoría, persistencia del arqueo, motivo y auditoría excepcional. Tras preflight y backup, aplicar primero a DEV aislado, verificar índices/CHECKs y regenerar Prisma Client; abortar ante duplicados o datos no interpretables.
2. **Permisos/configuración serializada:** añadir catálogo y roles supervisor; APIs `/api/configuracion` y sucursales con GET/PUT, herencia, modalidad efectiva y detección de sesiones abiertas. Serializar `setMode` con apertura por tenant/sucursal. No aplicar `caja_supervision` a roles existentes.
3. **Resolver central:** evolucionar `buscarCajaAbierta()` con modo y capacidades explícitas (consulta/operación/responsabilidad/cierre); sumar autorización tenant/sucursal y cierre actual. Mantener adapters compatibles hasta migrar consumidores.
4. **Writers financieros y fiscales:** ventas, compras, cobros, CtaCte clientes/proveedores, NC/ND y gastos; verificar dentro de transacción caja y permisos, preservar usuario actuante y exigir caja abierta para toda escritura financiera. Aplicar `AUD-FISC-01`: ARCA posterior al commit, PENDIENTE preservado, recuperación idempotente y sin reemisión ante incertidumbre. Ajuste comercial/fiscal sin `FormaPago` no es movimiento de caja.
5. **T13 clasificador/agregado antes de cierre:** identificar cada `FormaPago.Id`, deduplicar antes de agrupar; entradas/salidas por usuario y medio full-range, sin sumar Movimiento/DetalleCaja/acumuladores.
6. **T12 apertura/cierre/pendientes:** locks y parcial unique para concurrencia; contar sólo pendientes financieros no ingresados de la sucursal y distinguir venta pendiente de cuenta corriente/estado fiscal. Cierre ordinario responsable; excepcional supervisor + motivo; persistir esperado/contado/diferencia; irreversible; ninguna escritura tras cierre. Consume el agregado T13.
7. **Supervisión y consultas:** agregar navegación común Caja, vistas de caja abierta/historial, filtro tenant/sucursal, gasto autorizado, arqueos/diferencias y acción excepcional sólo con permiso `set`.
8. **Reporte financiero:** uso común del agregado validado en Caja actual, reporte imprimible y correo; ninguna forma ni importe se vuelve a sumar.
9. **Integración UX y navegación:** Configuración Caja y pagos, sucursal propio/heredado, roles, CajaActual, Historial, Gastos, Cobros y navegación común; capacidades/copy correctos; aclarar “Separar venta y cobro”. Responsive/a11y.
10. **Gate DEV y documentación:** conciliación financiera, regresión AUD-FISC-01 con mocks, revocaciones/índices en concurrencia, E2E focal y suite; docs/API/módulo, índices/referencias. No habilitar producción antes de superar el gate.

## Criterios y estrategia de pruebas

| Nivel | Qué demostrar | Requiere DEV |
|---|---|---|
| Caracterización | Contratos actuales TURNO_UNICO, pagos separados, mensajes de caja, totales de caja y correo. | No |
| Unitario | Resolver por modalidad/capacidad; agregador >50/pagos mixtos; efectivo esperado/arqueo; cierre y pendientes; autoría y clasificación financiera. | No |
| API/contratos | Zod, permisos, ADMIN/SUPERADMIN, alcance tenant/sucursal, estado de sesión, operación por sucursal, motivo y respuesta de conflicto. | No, mocks |
| Prisma/migración | Defaults, nullabilidad de históricos, relación Usuario-Gasto, enum de tres modalidades, preflight de cajas abiertas sin sucursal y persistencia del modo/arqueo. | DEV aislado para aplicar y verificar |
| Concurrencia PostgreSQL | Dos aperturas; cambio de modo vs apertura; operación vs cierre; cierre doble; gasto PUT/DELETE concurrentes. No basta mock para garantía de lock/aislamiento. | Sí, PostgreSQL DEV aislado autorizado; prohibido prod |
| Componentes | Capacidades distintas, no presentar acción no permitida, cambios sin guardar, error/bloqueo con sucursales, supervisor e historial, móvil/a11y. | No |
| E2E focal | Fases SDD 7 Caja (`06-caja.spec.ts`), 8 Ventas (`07-ventas.spec.ts`), 9 Compras (`08-compras.spec.ts`), 10 Empleados y Roles (`09-empleados-roles.spec.ts`), 11 Sucursales (`10-sucursales.spec.ts`); sumar fase 12 Analytics (`11-analiticas.spec.ts`) si el resumen cambia. Ejecutar fixtures compartidos secuencialmente respetando dependencias. | Sí, DEV operativo |
| E2E cierre | Suite completa: setup 0 y fases 1–13 (14 fases totales, según numeración de Specs/README); Chromium, un worker, una sesión y sin edición concurrente. Obligatoria porque la spec afecta Prisma, permisos y multi-sucursal. | Sí, DEV operativo |
| Manual/visual | Configuración tenant/sucursal, roles, apertura/cierre normal/excepcional, historial y email/impresión; escritorio y móvil. | DEV y navegador de prueba |

No ejecutar pruebas de DEV durante esta planificación. Antes de implementarlas, verificar aislamiento, tenant/sucursales y política de reset; conservar datos persistentes, no usar seeds/reset/limpieza global. El plan no ejecutó pruebas ni solicita acceso a producción.

## Coordinación con SPEC-PROV-002

Solapamientos probables: `prisma/schema.prisma` + migraciones; `/api/configuracion` y `useConfiguracion`; `SucursalForm` y APIs de sucursal; `permissions.ts`, `comprobantes.ts`, `/api/roles`, `RolForm`; auth/getAuthUser; Caja navigation/layout; `Specs/README.md`, docs/API y `docs/modules/caja.md`.

- Serializar integración de Prisma/migraciones: ramas pueden desarrollar modelos localmente sólo con interfaces acordadas, una migración se integra y aplica por vez.
- Permitir independencia en piezas sin archivos comunes, por ejemplo la caracterización de email o copy label de caja, sólo con ownership explícito y después de revisar la base común.
- Un único responsable integra catálogo de permisos, auth y configuración compartida; no paralelizar cambios a mismos archivos.
- Confirmar antes del inicio el estado real de SPEC-PROV-002; la spec y código de proveedor no se modifican bajo esta planificación.

## Coordinación con specs fiscales y de cuenta corriente

Archivos compartidos de alto conflicto: `prisma/schema.prisma` y `prisma/migrations/*`; `src/lib/ventas/crearVenta.ts`; `src/lib/services/comprobantes.ts` y `facturacion.service.ts`; `/api/comprobantes/*`, `/api/cobros/[id]`, `/api/caja`, `/api/gastos` y `/api/CtaCteCliente`; `FormaPago` y sus relaciones; `src/lib/caja/resumenFinanciero.ts`; snapshots de cierre. Para SPEC-COR-001 y AUD-FISC-01, CAJA consume y preserva el contrato de autorización/recovery pero no altera CAE, numeración, retry, criterios de matching ni eliminación de `FacturaElectronica`. Para SPEC-CTA-001, CAJA integra sólo el cobro/pago efectivamente confirmado y no redefine saldo, imputación ni vencimiento. Antes de que cualquier spec fiscal/CTA modifique un archivo compartido, líderes coordinan contratos y asignan un único editor por archivo; cambios de schema/migración se integran en serie y regeneran Prisma Client antes de que consumidores compilen. Una modificación funcional fiscal que cambie el momento/dirección financiera requiere actualizar primero la spec dueña y reconciliar este plan, sin fusionar ownership. Aud-FISC hallazgos se validan con mocks; ninguna prueba llama ARCA real.

## Preparación para SPEC-CAJA-002

Persistir modalidad efectiva en sesión y separar resolver/capacidades de configuración para que `POR_USUARIO` pueda agregarse después. Mantener `UsuarioAperturaId` y la invariante tenant-global CAJA-4; la estrategia física elegida conjuntamente antes de T03 deberá permitir sesiones de responsables distintos en una sucursal sin permitir dos propias abiertas del mismo responsable. Reutilizar tenant/sucursal, autorizaciones, movimientos, clasificador por `FormaPago.Id`, arqueo y snapshot versionado; SPEC-CAJA-002 añade sólo su resolver/UX/consultas de múltiples cajas y consolidados de sólo lectura. Los módulos comerciales generales y el Portal consumen interfaces del núcleo sin incorporar reglas comerciales al ledger. No crear tablas, pantallas, permisos ni lógica multicaja antes de esa spec; no agregar monitor ni consolidados tenant en etapa 1.

## Riesgos de implementación y controles

1. Las rutas de escritura que no usen el resolver compartido podrían no tomar el lock de sucursal: la caracterización de tarea 1 identifica todas; bloquear el cierre funcional hasta cubrirlas.
2. El estado de sucursal nula en cajas/pedidos históricos no se atribuye automáticamente. Preflight bloquea migración si hay sesiones abiertas sin sucursal.
3. Diferencias entre `FormaPago`, `DetalleCaja` y acumuladores históricos se muestran como discrepancia legada; el proceso no “corrige” datos en automático.
4. Los datos de aislamiento DEV reportados por la auditoría deben revalidarse en la futura ejecución; ahora no se han ejecutado pruebas ni cambiado datos.
5. Coordinar propiedad de `prisma/schema.prisma`, configuración, permisos y sucursales con SPEC-PROV-002 antes de implementación; no tocar esa spec ni compartir edición de archivos.

**Estado:** alcance funcional aprobado; paquete técnico-documental consolidado por CONSOLIDACION-FINAL-01 y pendiente de aprobación humana conjunta. Implementación no iniciada; migración y verificaciones técnicas pendientes. T03 está NO-GO hasta decisión conjunta de unicidad/reconciliación de SPEC-COR-001 D5; gate productivo financiero/fiscal sigue pendiente. No hay autorización vigente para implementación, migraciones ni producción.
