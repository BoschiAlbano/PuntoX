# Módulo: Caja, gastos y cobros

**Actualizado:** 11 de diciembre de 2026

El turno de caja de cada sucursal: apertura con fondo inicial, todo el dinero que entra y sale (ventas, cobros, gastos, compras), cierre con arqueo y supervisión.

Es **núcleo general de PuntoX** ([SPEC-CAJA-001](../../Specs/portal-proveedores/caja-compartida/spec.md), implementada en DEV el 10–11/12/2026): lo usa todo comercio, sin mirar `Tenant.Tipo` ni si tiene el Portal de Proveedores. Cada sucursal tiene una modalidad de caja y toda operación de plata pasa por el mismo resolver de sesión.

> **Producción:** `TURNO_UNICO` es la modalidad predeterminada y la única que conserva el comportamiento de siempre. **`COMPARTIDA` (y `POR_USUARIO`, de [SPEC-CAJA-002](../../Specs/portal-proveedores/caja-por-usuario/spec.md)) siguen bloqueadas en producción hasta completar el gate fiscal [SPEC-FISC-003](../../Specs/integridad-concurrencia-fiscal/spec.md).** La migración está aplicada solo en la base de prueba.

---

## 1. Reglas de negocio

### Modalidades y sesión

1. **Modalidad de caja** (`ModalidadCaja`): `TURNO_UNICO` (predeterminada), `COMPARTIDA` y `POR_USUARIO`. Esta última existe en el enum pero **no está disponible**: la API la rechaza (400 al configurarla, 409 al abrir) hasta SPEC-CAJA-002. La modalidad del comercio es `Configuracion.ModalidadCajaPredeterminada` (Configuración › Ventas › Caja y pagos); cada sucursal puede tener la suya (`Sucursal.ModalidadCaja`) o heredar la del comercio (`null`). La que rige es la **efectiva**: propia o, si no hay, la del comercio.
2. **Cambiar la modalidad con cajas abiertas se bloquea (409).** Cambiar la del comercio responde 409 si alguna sucursal que la hereda tiene caja abierta (lista cuáles); cambiar la efectiva de una sucursal, desactivarla o darla de baja con la caja abierta también. Cambio y apertura se serializan con locks de Postgres.
3. **Una caja abierta por sucursal** en `TURNO_UNICO` y `COMPARTIDA`. Abrir con otra abierta en esa sucursal responde 409 y dice quién la tiene; en `TURNO_UNICO` ajena crea la notificación "Caja abierta sin cerrar" (una sola mientras no se lea). Un usuario puede tener **una caja propia abierta en cada sucursal** (CAJA-4 por sucursal): la abierta en otra sucursal no impide abrir esta.
4. **Sesión y responsable:** la sesión es la `Caja` abierta de la sucursal. Al abrir se copia la modalidad efectiva a `Caja.ModalidadCaja` y no cambia durante la sesión. El **responsable** es quien la abrió (`UsuarioAperturaId`). La sucursal es obligatoria al abrir y cerrar (ya no se crean cajas "sin sucursal"). Una sucursal inactiva no se opera (ni se abre o cierra ordinariamente), pero su caja abierta sigue consultable y admite el cierre excepcional.

### Quién puede hacer qué

| Capacidad | Requiere |
|---|---|
| Consultar | `caja:get` con acceso a la sucursal, o supervisión de consulta |
| Operar (vender, cobrar, gastar, comprar…) | `caja:set` y el permiso de la operación (`ventas:set`, etc.), con acceso a una sucursal **activa**. `TURNO_UNICO`: solo el responsable. `COMPARTIDA`: cualquiera con esos permisos, mientras el responsable siga habilitado |
| Cierre ordinario | `caja:set` y ser el responsable, en ambas modalidades. Un operador de una caja compartida **no** cierra la caja de otro |
| Cierre excepcional | Supervisión con `caja_supervision:page` + `:get` + `:set` y acceso a la sucursal |

5. **Supervisión** (`caja_supervision`, "Supervisión de caja"): `page` es navegación, `get` consulta cajas abiertas e historial, `set` habilita el cierre excepcional. No concede `caja:set`: supervisar no es operar. El módulo no se asigna a ningún rol por migración. **ADMINISTRADOR** (de su comercio) y **SUPERADMIN** tienen consulta y cierre excepcional sin asignación de rol, sobre todas las sucursales de su comercio.
6. **Si el responsable de una `COMPARTIDA` pierde `caja:set`, pierde el acceso a la sucursal o queda bloqueado**, la sesión queda *suspendida*: nadie opera ni cierra ordinariamente (403 `SESION_SUSPENDIDA`) y solo queda el cierre excepcional. Si pierde el permiso un operador común, solo él deja de operar; la sesión no se cierra sola.
7. **Los permisos se releen de la base en cada escritura** (usuario, roles, permisos y sucursal), dentro de la transacción y con locks compartidos. El JWT y las cachés no son autoridad para la caja. Las revocaciones (bloquear o dar de baja un usuario, cambiar su rol o sus sucursales, editar o borrar un rol, bloqueo por intentos fallidos) toman el mismo lock en modo exclusivo, así que se serializan con las escrituras de caja.

### Operaciones de plata

8. **Para vender con cobro, gastar, comprar o cobrar hay que tener la caja abierta en la sucursal de la operación** ([SPEC-VENT-001](../../Specs/portal-proveedores/orquestacion-venta-compra/spec.md), D8): ventas, compras, NC, ND, cobros diferidos, gastos, cobros de cuenta corriente y pagos a proveedores la resuelven con `exigirCajaParaEscritura()` (`src/lib/caja/sesionCaja.ts`) **dentro de su transacción**, por comercio y sucursal. La sucursal es la del selector (header `x-sucursal-id`) o la predeterminada del usuario; en gastos, `?sucursalId=`. Sin caja abierta en esa sucursal: 409 "No hay una caja abierta en esta sucursal". Ya no existe el aviso "tu caja está abierta en {sucursal}". `buscarCajaAbierta()` quedó como código sin consumidores de producción.
9. **Puesto de caja separado** (`Configuracion.PuestoCajaSeparado`, rotulado **"Separar venta y cobro"**, independiente de la modalidad): las facturas A/B/C se emiten en el mostrador sin cobrar y quedan **pendientes**; el cajero las cobra en **Caja › Cobros**, de la más vieja a la más nueva. La venta diferida exige `ventas:set` y acceso a la sucursal, pero no `caja:set` ni caja abierta (no mueve plata); si trae formas de pago se rechaza con 400. La lista muestra solo las de la sucursal activa y cada factura se cobra en la sucursal donde se emitió (409 si no). **Al cobrarlas se autorizan en ARCA** (si el comercio la tiene habilitada), después del commit y nunca bajo lock; si ARCA falla, el cobro queda hecho y se reintenta desde Caja.
10. **Cada movimiento y cada gasto guardan quién lo hizo** (`Movimiento.UsuarioId`, `Gasto.UsuarioId`), no quién abrió la caja. Los gastos anteriores a la migración quedan sin autor ("Sin autor (histórico)"): nunca se atribuyen. El gasto y el movimiento solo se crean, editan o borran con la caja abierta.
11. **La cuenta corriente no es plata.** Un gasto o un pago a proveedor con `TipoPago` 4 se rechaza (no hay acreedor; pagar deuda con deuda no es dinero), igual que cobrar una deuda de cliente con cuenta corriente. Los medios válidos son `TipoPago` 1 a 5 (sin coerción de 0).

### Cierre y arqueo

12. **Cierre con efectivo contado obligatorio** (0 si no quedó). El **efectivo esperado** es `MontoInicial` + entradas en efectivo − salidas en efectivo, calculado sobre el ledger. `DiferenciaCierre` = contado − esperado; si no es cero, el **motivo es obligatorio** (hasta 500 caracteres), también en `TURNO_UNICO`. `MontoCierre` sigue siendo el efectivo contado. La ganancia comercial no entra al arqueo. En la pantalla del contado, el punto separa miles y la coma es decimal ("6.000" = seis mil).
13. **Cierre ordinario o excepcional.** El ordinario es del responsable. El excepcional lo hace un supervisor sobre una caja ajena (o de un responsable sin autorización), con `cajaId` y motivo obligatorios; queda registrado el tipo, el motivo, el supervisor (`UsuarioCierreId`) y el responsable. El cierre es **terminal**: no se reabre ni admite escrituras después.
14. **Cobros pendientes por sucursal:** antes de cerrar se cuentan las facturas A/B/C en estado PENDIENTE de **esa** sucursal (409 `COBROS_PENDIENTES`); no depende del estado en ARCA ni cuenta ventas a cuenta corriente. Los pendientes históricos sin sucursal no bloquean: se informan aparte. Bloquean el cierre **ordinario**; el **excepcional** (supervisión, motivo obligatorio) los exceptúa, no cambia su estado y los informa en `pendientesExceptuados` (V11).
15. **Integridad:** si algún pago tiene una asociación inconsistente (misma `FormaPago` en cajas, direcciones o actores incompatibles) el cierre responde 409 `INTEGRIDAD_FINANCIERA_INCONSISTENTE` y no escribe nada.
16. **Montos máximos** de apertura, cierre y gastos: 999.999.999.999 (`MONTO_CAJA_MAX`). Conceptos de gasto sin repetir (sin distinguir mayúsculas, acentos ni espacios). Aviso de efectivo insuficiente: si un gasto o una compra en efectivo supera el efectivo de la caja, avisa y deja confirmar.
17. **Email al cerrar** (si el comercio activó `NotificacionesCierreCaja`): arqueo, resumen por usuario y medio, salidas y el crédito de cuenta corriente aparte, a los administradores. Sale en segundo plano **después del commit**: un fallo no deshace el cierre (`src/lib/caja/emailCierre.ts`).

### Resumen financiero (ledger por `FormaPago`)

18. **La fuente del dinero es cada `FormaPago`** no eliminada de la caja (`src/lib/caja/resumenFinanciero.ts`), leída completa, **sin el límite de 50 movimientos**. Se deduplica por `(TenantId, FormaPago.Id)` antes de agrupar: dos líneas iguales son dos pagos. La dirección sale del `Movimiento` (o es salida en un gasto) y el actor, de `Movimiento.UsuarioId` / `Gasto.UsuarioId`. Los `Total*` de `Caja`, `DetalleCaja` y `Movimiento.Monto` **nunca se suman**: son proyecciones legacy que solo se concilian (`desfases`) y no cambian el esperado.
19. **Distinción comercial vs. financiero:** lo que mueve la caja es el pago real. Una NC o ND cuenta solo por las `FormaPago` que tenga (una NC aplicada a crédito, o una ND agregada a la cuenta corriente sin cobro, no es flujo); presupuestos y remitos no son plata; la **cuenta corriente** es crédito y se informa aparte (`creditoOtorgado`, `creditoRecibido`), sin entrar en el efectivo ni en `totalCaja`. La **ganancia** (`GananciaVentas`, total − costo) es una métrica comercial: no es efectivo y no entra al arqueo. `Caja.Ganancia` se escribe una vez al abrir (siempre 0) y no es la ganancia real.
20. **Snapshot v1:** al cerrar se guarda en `Caja.ResumenFinancieroCierre` (con `VersionResumenCierre = 1`) el agregado `{ filas: [{ usuarioId, usuarioNombre, tipoPago, direccion, monto }] }`, con importes como texto de 2 decimales y sin totales duplicados. Pantalla, historial, reporte imprimible y correo leen ese snapshot (`src/lib/caja/presentacionCierre.ts`); no suman de nuevo. Una caja abierta se calcula del ledger vigente.
21. **`LEGACY`:** las cajas cerradas antes del snapshot no tienen filas por usuario/medio ni esperado, diferencia o motivo. Se muestran con lo que tienen guardado (contado y acumuladores), marcadas como anteriores, **sin reconstruir un arqueo**. Un snapshot de versión desconocida no se interpreta.
22. **Resumen del día en hora Argentina:** `GET /api/caja?resumenDia=true&sucursalId=` agrupa las cajas de **una** sucursal abiertas en el día calendario argentino (`rangoDiaArgentina()`, `src/lib/utils/rangoFechas.ts`; el servidor corre en UTC). Las fechas `fechaHasta` de `/api/cajas` incluyen el día argentino completo. La pantalla actual no usa ese endpoint.

### Concurrencia

23. **Sin carreras** ([SPEC-COR-001](../../Specs/correcciones-auditoria/spec.md) y SPEC-CAJA-001): todas las escrituras financieras y los cierres se serializan con locks advisory de Postgres (`src/lib/db/lock.ts`), siempre en este orden: `caja-config:{tenant}` → `auth-usuario` → `auth-rol` (ids ascendentes, compartidos en las escrituras y exclusivos en las revocaciones) → `caja:{tenant}:{sucursal}` (exclusivo) → contador y filas. No hay índices únicos parciales: la unicidad de la caja abierta la dan los locks. Cerrar, confirmar un cobro y editar o borrar un gasto además reclaman el registro con una escritura condicional y responden 409 si otro pedido llegó antes. ARCA nunca se llama dentro de la transacción.
24. **Conflictos = 409 sin cambios parciales:** toda transacción de caja fija `lock_timeout` de 5 s; un lock vencido (`55P03`), un deadlock (`40P01`), un fallo de serialización (`40001`) o `P2034` responden 409 con `details.motivo = CONCURRENCIA` ("recargá y probá de nuevo"). Nunca se reintenta solo.

> **Riesgo observado (T18):** como una venta con cobro retiene el lock exclusivo de la caja de la sucursal hasta el commit, con latencia remota a la base (~125 ms por consulta al pooler una venta tardó ~6 s) una segunda operación en la misma sucursal puede esperar más que el `lock_timeout` de 5 s y recibir 409. Es el comportamiento diseñado (falla limpio y se reintenta), pero conviene medir la latencia real antes de habilitar `COMPARTIDA` en producción, donde varias personas venden a la vez.

---

## 2. Datos (Prisma)

| Modelo | Qué guarda |
|---|---|
| `Configuracion` | `ModalidadCajaPredeterminada` (default `TURNO_UNICO`) y `PuestoCajaSeparado` |
| `Sucursal` | `ModalidadCaja` propia (nullable: `null` hereda) |
| `Caja` | Sucursal, `ModalidadCaja` de la sesión, usuario que abrió (responsable) y que cerró, fechas, `MontoInicial`, `MontoCierre` (efectivo contado), `EfectivoEsperadoCierre`, `DiferenciaCierre`, `MotivoDiferencia`, `TipoCierre` (`ORDINARIO`/`EXCEPCIONAL`), `MotivoCierreExcepcional`, `ResumenFinancieroCierre` + `VersionResumenCierre`, los acumuladores legacy por medio de pago y `Ganancia` (no es la ganancia real) |
| `Movimiento` | Cada entrada o salida de la caja (`TipoMovimiento` 1 = entrada, 2 = salida) con su comprobante, la sucursal y el usuario que operó |
| `DetalleCaja` | Proyección legacy de montos por tipo de pago; no es fuente |
| `Gasto` | Caja, concepto, fecha, descripción, monto, `UsuarioId` (autor; nulo en los anteriores); pagos en `FormaPago` |
| `FormaPago` | Fuente del dinero: una fila por cada línea de pago (puede haber varias del mismo medio) |
| `ConceptoGastos` | Conceptos de gasto del comercio |

Enums `ModalidadCaja` (`TURNO_UNICO` · `COMPARTIDA` · `POR_USUARIO`) y `TipoCierreCaja`. La migración `20261210120000_caja_nucleo_transversal` es aditiva, con preflight que aborta ante una caja abierta sin sucursal o dos abiertas en una sucursal; las cajas históricas quedan en `TURNO_UNICO` y sin snapshot ni arqueo. Tres CHECK de la base protegen el arqueo: la diferencia es contado − esperado, una diferencia distinta de cero exige motivo y el cierre excepcional exige motivo (todos admiten `NULL` para las cajas históricas).

## 3. API

Contrato completo (permisos por capacidades, códigos y cuerpos) en [docs/API.md](../API.md#caja-gastos-y-cobros).

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/caja` | GET · POST · PATCH | GET y PATCH por capacidades (sin permiso en `getAuthContext`); POST `caja:set` | Caja actual con `sesion` y capacidades; POST abre; PATCH cierra (ordinario o excepcional) |
| `/api/cajas` | GET | `caja:get`, supervisión de consulta o ADMIN/SUPERADMIN | Historial paginado (`pagination`), por sucursal, con filtros |
| `/api/gastos` | GET · POST · PUT · DELETE | `caja:get` / `caja:set` | Gastos de la caja de la sucursal, con autor |
| `/api/conceptos-gastos` | GET · POST | `caja:get` / `caja:set` | Conceptos de gasto |
| `/api/cobros` | GET | `caja:get` | Facturas pendientes de cobro de la sucursal activa (puesto de caja separado) |
| `/api/cobros/[id]` | POST | `caja:set` | Cobrar una factura pendiente (y autorizarla en ARCA) |
| `/api/tarjetas` | GET | `caja:get` | Tarjetas para los pagos |
| `/api/configuracion` · `/api/sucursales*` | GET · PUT / PATCH | permisos de configuración y sucursales | Modalidad predeterminada y propia/heredada/efectiva |

## 4. Pantallas y componentes

| Ruta | Componente principal | Qué muestra |
|---|---|---|
| `/caja` | `components/caja/CajaActual.tsx` | Caja actual: abrir (`ModalAbrirCaja`), estado de la sesión con modalidad, responsable y capacidades (`EstadoSesionCaja`), movimientos con columna de usuario, resumen por usuario y medio (`CajaResumenCompartido`), cierre con arqueo (`ModalCerrarCaja`: esperado, diferencia en vivo, motivo) y cierre excepcional. Los botones salen de `sesion.capacidades` |
| `/caja/historial` y `/caja/historial/[id]` | `Cajas.tsx`, `CajaHistorialDetalleScreen.tsx` | Cajas anteriores (con columna de arqueo y paginación) y su detalle de solo lectura; reporte imprimible (`ReporteCajaImprimible`) |
| `/caja/gastos` y `/caja/gastos/[id]` | `components/gastos/GastosView.tsx`, `GastoDetalleScreen.tsx` | Gastos de la caja y su detalle |
| `/caja/cobros` | `components/cobros/CobrosScreen.tsx`, `CobrarModal.tsx` | Facturas pendientes de cobro |
| `/configuracion` › Ventas › Caja y pagos | `components/configuracion/ventas/ConfiguracionCaja.tsx` | Selector Turno único / Caja compartida con confirmación y el 409 con las sucursales que bloquean; "Separar venta y cobro" |
| `/sucursales` | `components/sucursales/SucursalForm.tsx` | "Usar la del comercio" o modalidad propia; chip Heredada / Propia |
| `/empleados` › Roles | `components/empleados/RolForm.tsx` | Permisos de `caja_supervision` con ayuda por nivel |

Hooks: `useCaja` (tipos de sesión, capacidades, resumen y arqueo), `useCajasQuery`, `useGastos`, `useConfiguracion`.

## 5. Tests

- **Unitarios**: `src/lib/caja/*.test.ts` (`autorizacionCaja`, `sesionCaja`, `configuracionModalidad`, `resumenFinanciero`, `pendientesCaja`, `calcularArqueo`, `presentacionCierre`, `emailCierre`, `buscarCajaAbierta`), `src/app/api/{caja,cajas,gastos,conceptos-gastos,tarjetas,cobros,cobros/[id],configuracion,sucursales,roles,empleados}/route.test.ts`, `src/app/api/permisos-rutas.test.ts`, `src/components/caja/*.test.tsx`, `ConfiguracionCaja.test.tsx`, hooks `useCaja`, `useCajasQuery`, `useGastos`, `useConfiguracion`. Al cierre de CAJA-001: `pnpm test` 3778 (más 32 salteados), `tsc` y ESLint sin errores.
- **Concurrencia en PostgreSQL** (`src/lib/caja/caja.concurrent.test.ts`): 32 casos con locks reales (aperturas simultáneas, CAJA-4 por sucursal, revocación contra operación, venta/gasto/pendiente contra cierre, doble cierre y doble cobro, conflictos de lock → 409, fixture de pagos mixtos con ARCA simulado). Solo corre con `CAJA_DB_TESTS=1` contra una base de prueba aislada; `pnpm test` lo saltea. No cubre la concurrencia real de compras, pagos a proveedor, cuenta corriente ni NC/ND (esas tienen tests unitarios).
- **E2E**: Fase 7 — `e2e/journey/06-caja.spec.ts` (abrir, gastos, cobros, cierre con monto obligatorio y motivo si el contado no coincide con el esperado, historial); el cierre con el efectivo contado y la reapertura también en la Fase 13. La suite completa (login + fases 1–13, un worker) corrió el 11/12/2026: 153 pasaron, 1 salteado.
