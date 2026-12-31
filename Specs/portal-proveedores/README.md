# 🏢 Portal de Proveedores — mapa de specs

## Núcleo transversal de Caja, Pagos y Fiscalidad (CONSOLIDACION-FINAL-01)

Las specs 26 ([SPEC-CAJA-001 v2](caja-compartida/spec.md)) y 27 ([SPEC-CAJA-002](caja-por-usuario/spec.md)) son **núcleo transversal de PuntoX**, sin dependencia del Portal de Proveedores ni de `Tenant.Tipo`. Se mantienen aquí por su origen y porque este mapa ordena dependencias del roadmap; la ubicación no expresa propiedad funcional. La decisión actual es no moverlas: el índice de portal, reglas transversales y referencias existentes usan estas rutas. Se enlazan también desde el índice maestro de Specs. Un movimiento futuro requiere cambio coordinado de enlaces e historial, no es necesario para formalizar esta versión.

La ubicación de Caja se conserva por trazabilidad del roadmap: mover ahora rompería referencias existentes sin aportar al diseño transversal. Las rutas actuales se mantienen. Caja 26/27, Pago y Fiscalidad se diseñan e implementan en el núcleo común, independientes de `Tenant.Tipo` y Portal.

El alcance funcional de CAJA-001/002 fue aprobado el 09/12/2026. Albano aprobó las specs el 10/12/2026 (CAJA-001 2.2.0, CAJA-002 1.4.0); el plan/task de CAJA-001 se aprobó el 10/12/2026 y **CAJA-001 quedó implementada en DEV el 10–11/12/2026** (migración aplicada en la base de prueba, concurrencia PostgreSQL y E2E completa en verde). **CAJA-002 quedó implementada en DEV el 11/12/2026** (plan y tareas aprobados el 11/12/2026, sin migración, concurrencia PostgreSQL de 58 escenarios y fase 7 E2E en 25 tests). CAJA-001 precede a CAJA-002; `POR_USUARIO` depende de CAJA-001; el gate FISC-003 quedó cumplido el 14/12/2026 (regla de proceso) y falta medir la latencia real a la base antes de usarla con clientes. Unicidad de caja abierta: locks de Postgres (10/12/2026). PAGO-001, FISC-003/004/005 se registran como funcionalidad de núcleo consolidada, no como funciones del Portal. FISC-004/005 no son bloqueantes de Caja; FISC-003 era el gate productivo para COMPARTIDA y POR_USUARIO y está cerrada (14/12/2026): gate cumplido.

### Matriz de dependencias y clasificación

| Clase | Specs / capacidad | Dependencias y relación |
|---|---|---|
| **Núcleo transversal** | 26 `SPEC-CAJA-001`: `TURNO_UNICO`, `COMPARTIDA`, configuración, supervisión, arqueo y cierre. 27 `SPEC-CAJA-002`: `POR_USUARIO`, monitor multicaja y consolidados de sucursal/tenant. `SPEC-PAGO-001`: medios, plataformas manuales y pagos. `SPEC-FISC-003/004/005`: integridad fiscal, comprobantes y políticas. | Disponibles a todo tenant y comercio. 26 reutiliza el contrato de caja/sucursal de SPEC-VENT-001; 27 depende de 26. Pago y fiscalidad comparten contratos financieros/fiscales. No dependen de `Tenant.Tipo` ni de módulos comerciales. |
| **Funcionalidad comercial general** | Ventas/POS, compras, cuenta corriente, cobros, gastos, comprobantes y sucursales. | Consumidores del núcleo por permisos y contratos comunes. Mantienen reglas comerciales propias; las operaciones financieras usan caja del núcleo cuando corresponde. |
| **Específica del Portal de Proveedores** | Pedidos B2B, Marketplace y módulos de calle (preventa, reparto, autoventa). | Son consumidores opcionales; cuando necesitan caja, pasan por la misma sesión/API/servicio común. Su ausencia no reduce modalidades disponibles. Rendiciones y demás particularidades siguen en specs especializadas. |
| **Integraciones entre módulos** | Facturar pedidos B2B, resolver pendientes de entrega y recibir rendiciones. | La integración invoca caja común con usuario, sucursal y permiso funcional correspondientes. No crea subsistemas, cajas ni movimientos paralelos y no mueve reglas propias del módulo especializado al núcleo. |

### Specs transversales integradas y dependencias

Estas specs pertenecen al núcleo general de PuntoX y se enlazan aquí sólo para mantener el mapa de dependencias del roadmap. Los números 26/27 siguen reservados exclusivamente a Caja; no se reasignan otros identificadores.

| Spec núcleo | Estado documental | Dependencias / gate |
|---|---|---|
| [SPEC-CAJA-001 v2.2.1](caja-compartida/spec.md) · n.º 26 | ✅ Aprobada (10/12/2026) y 🟢 implementada en DEV (10–11/12/2026; T05C pasó a SPEC-PAGO-001); unicidad con locks de Postgres | Depende del contrato de operación de SPEC-VENT-001; precede a CAJA-002; Gate FISC-003 cumplido (14/12/2026): `COMPARTIDA` puede usarse con clientes (`TURNO_UNICO` es la predeterminada) |
| [SPEC-CAJA-002 v1.4.2](caja-por-usuario/spec.md) · n.º 27 | ✅ Aprobada (10/12/2026) y 🟢 implementada en DEV (11/12/2026) | Depende de CAJA-001; gate FISC-003 cumplido (14/12/2026, regla de proceso): `POR_USUARIO` puede usarse con clientes |
| [SPEC-PAGO-001 v0.4.2](../gestion-medios-pago/spec.md) | ✅ Aprobada (10/12/2026); plan y tareas aprobados (23/12/2026); 🟢 implementada y cerrada (24/12/2026) | Integración con Caja, Venta/Compra, CTA, Fiscalidad y Analytics; SEC-TARJETA-01 es backlog de Seguridad independiente |
| [SPEC-FISC-003 v1.3.0](../integridad-concurrencia-fiscal/spec.md) | ✅ Aprobada (10/12/2026). 🟢 Implementada y ✅ cerrada (11–14/12/2026; E2E completa en verde) | Depende de COR/VENT/COMP; **gate fiscal productivo para COMPARTIDA/POR_USUARIO cumplido** (regla de proceso, sin flags) |
| [SPEC-FISC-004 v1.2.2](../gestion-general-comprobantes/spec.md) | ✅ Aprobada (10/12/2026); 🟢 implementada y cerrada (24/12/2026) | Depende de FISC-003; no bloquea Caja |
| [SPEC-FISC-005 v1.3.0](../politicas-autorizacion-fiscal/spec.md) | ✅ Aprobada (10/12/2026); 🟢 implementada y cerrada (24/12/2026); `V1..V4` pendientes de validación contable | Depende de FISC-003/004 y VENT; no bloquea Caja |

Specs SDD del Portal de Proveedores, el Marketplace B2B y el módulo de calle. Cada spec tiene su carpeta con `spec.md`; el `plan.md` y el `task.md` se escriben al empezar a implementarla.

| Metadato | Detalle |
|---|---|
| **Borrador de origen** (archivado el 05/12/2026) | [docs/archivo/portal-proveedores-marketplace.md](../../docs/archivo/portal-proveedores-marketplace.md) (`SPEC-PROV-001`, v2.6.0) e [investigación del rubro](../../docs/negocio/portal-proveedores-investigacion.md) |
| **Ejemplos prácticos** | [docs/negocio/portal-proveedores-ejemplos.md](../../docs/negocio/portal-proveedores-ejemplos.md): un caso de punta a punta que recorre todas las specs |
| **Flujo y reglas** | [flujo-y-reglas.md](flujo-y-reglas.md): cómo trabaja el portal de punta a punta y las reglas transversales (caja, stock, cuenta corriente, comprobantes, tienda y calle), cada una con su spec dueña. 🟢 Reglas transversales de caja ratificadas el 09/12/2026 (1.5.2); resto conserva la aprobación de la 1.4.1 (06/12/2026, con T19 y T5 el 09/12/2026) |
| **Fecha de la división** | 2026-12-03 |
| **Convenciones** | [Specs/README.md](../README.md) (fases, equipo de agentes, E2E) |

---

## Cómo se usa este mapa

- El **borrador** ([docs/archivo/portal-proveedores-marketplace.md](../../docs/archivo/portal-proveedores-marketplace.md)) fue el origen del contenido de cada spec. **Las specs aprobadas son la referencia** de su parte. Con todas definidas, el borrador se archivó el 05/12/2026: ya no se usa para programar.
- Las decisiones del borrador se citan como **`PROV-D<n>`** (por ejemplo, `PROV-D19`) para no confundirlas con las decisiones propias de cada spec (`D1`, `D2`…). La tabla de abajo dice qué spec toma cada una.
- Las specs del **núcleo compartido** (marcadas *núcleo*) llevan el ID de su módulo y no el de proveedores, porque también las usan las tiendas. Ninguna de ellas pregunta por el tipo de comercio (regla 1 de §2.5 del borrador).
- Las **reglas transversales** (`CAJA-3`, `STOCK-1`, `CALLE-2`…) están en [flujo-y-reglas.md](flujo-y-reglas.md). Cada regla tiene una spec dueña; para cambiarla, se cambia primero ahí y en esa spec, con su historial, y después el código.
- Orden: se implementa en el orden de [Orden de trabajo](#orden-de-trabajo-plan-tareas-e-implementación). Una spec puede empezar cuando las de su columna **Depende de** están 🟢.

**Estados:** ⚪ Por escribir · 🟡 Borrador o cambios en revisión · ✅ Spec aprobada · 🔵 En implementación · 🟢 Implementada · ❌ Descartada

---

## Specs

| # | Spec | ID | Contenido | Depende de | Estado |
|---|---|---|---|---|---|
| **Etapa 0 — Preparación** | | | *Nada visible: el núcleo queda listo para el proveedor.* | | |
| 1 | [orquestacion-venta-compra](orquestacion-venta-compra/spec.md) | `SPEC-VENT-001` *(núcleo)* | `crearVenta()` y `crearCompra()` fuera de las rutas, con sucursal explícita y gancho `alConfirmar`. Sin cambios visibles, salvo la sucursal del header `x-sucursal-id`. Desde 1.2.0, la caja de la sucursal de la operación (`CAJA-3`) y `descuentaStock`. | — | 🟢 |
| 26 | [caja-compartida](caja-compartida/spec.md) | `SPEC-CAJA-001` *(núcleo)* | **Núcleo de caja, `TURNO_UNICO` y `COMPARTIDA`**: modalidad tenant/sucursal; permisos, supervisión, resumen y cierre íntegro. | 1 | ✅ Aprobada (10/12/2026) · 🟢 Implementada en DEV (10–11/12/2026); gate FISC-003 cumplido (14/12/2026), `COMPARTIDA` puede usarse con clientes |
| 27 | [caja-por-usuario](caja-por-usuario/spec.md) | `SPEC-CAJA-002` *(núcleo)* | `POR_USUARIO`, CAJA-4 (máximo una caja propia abierta por usuario en cada sucursal), monitor y consolidados de sucursal y tenant de sólo lectura. Depende de SPEC-CAJA-001 v2. | 26 | ✅ Aprobada (10/12/2026) y 🟢 implementada en DEV (11/12/2026); gate FISC-003 cumplido (14/12/2026), puede usarse con clientes |
| 2 | [tenant-proveedor](tenant-proveedor/spec.md) | `SPEC-PROV-002` | `Tenant.Tipo`, alta y superadmin, Plan Proveedor, módulos por tipo de comercio (menú, pantallas, API, roles y onboarding) y `PerfilProveedor` básico. | — | ✅ · 🟢 Implementada (14/12/2026) |
| **Etapa 1 — La distribuidora con sus clientes** | | | *El proveedor invita a sus clientes, publica para ellos, recibe pedidos que reservan stock y los factura en un clic, con plazo de pago (las percepciones, pospuestas).* | | |
| 3 | [plazo-pago-deuda-vencida](plazo-pago-deuda-vencida/spec.md) | `SPEC-CTA-001` *(núcleo)* | Plazo de pago por cliente, vencimiento en el comprobante, saldo único de la cuenta corriente y deuda vencida en cuentas corrientes, listado de clientes, POS y resumen diario; desde 1.2.0, cobro aplicado a una factura y estado de pago. Desde 1.3.0, imputación al comprobante de origen, vencimiento elegido por quien llama y cobros que esperan su factura. | 1 | ✅ · 🟢 Implementada (14/12/2026) |
| 4 | [percepciones-venta](percepciones-venta/spec.md) | `SPEC-FISC-001` *(núcleo)* | "Soy agente de percepción" (opcional), regímenes por provincia, padrón (ARBA y AGIP), certificados, impuestos internos, `TributoComprobante`, `Tributos` e `ImpTrib` a ARCA, NC y ND. Marco: [Ingresos Brutos](../../docs/negocio/ingresos-brutos.md). Requiere validar V1–V10 con el contador antes del plan. | 1 | ✅ ⏸️ pospuesta |
| 5 | [percepciones-compras-reporte](percepciones-compras-reporte/spec.md) | `SPEC-FISC-002` *(núcleo)* | Factura del proveedor y percepciones sufridas en la compra (sin tocar el costo), reportes de sufridas y practicadas en `/reportes/percepciones` y permiso `reportes_fiscales`. | 1, 4 | ✅ ⏸️ pospuesta |
| 6 | [vinculos-comerciales](vinculos-comerciales/spec.md) | `SPEC-PROV-003` | `VinculoComercial` y sus estados, invitación por link (con página pública), `Proveedor.ProveedorTenantId`, búsqueda por CUIT, solicitudes, `/portal-proveedor/vinculos` y "Mis proveedores" de la tienda. | 2 | ✅ |
| 7 | [publicaciones-proveedor](publicaciones-proveedor/spec.md) | `SPEC-PROV-004` | `PublicacionArticulo` con unidad de venta por bulto, mínimo y múltiplo, pantalla de publicaciones, y en la tienda el catálogo de sus proveedores vinculados (con su precio) y la página de cada uno. | 6 | ✅ |
| 8 | [pedidos-b2b-reserva](pedidos-b2b-reserva/spec.md) | `SPEC-PROV-005` | `PedidoB2B`, carrito, MOQ y múltiplos, monto mínimo, `CantidadReservada` y stock disponible (también en el POS), reserva mixta, `EN_REVISION`, bandeja, pedidos `INTERNO` y condición de pago. Desde 1.4.0, reparto o **retiro en el local**. | 3, 7 | ✅ · 🟢 Implementada (16/12/2026) |
| 9 | [pedidos-b2b-venta](pedidos-b2b-venta/spec.md) | `SPEC-PROV-006` | "Generar venta" (POS en modo pedido) con `crearVenta()`, forma de pago según la condición, vencimiento de reservas (tarea diaria) y "volver a reservar". Fase E2E 14 de la etapa 1. Desde 1.2.0, los pedidos también se facturan desde Caja › Cobros, y el entregado en la calle pasa directo a entregado. Desde 1.4.0, en un pedido cualquier comprobante descuenta stock (`STOCK-3`) y el contra entrega vence el día de la entrega. | 1, 3, 8 (4 opcional: sin percepciones hasta que valide el contador, `FISC-3`) | ✅ · 🟢 Implementada (16/12/2026) |
| **Etapa 2 — Entrega, recepción y devoluciones** | | | *La tienda deja de cargar la compra a mano.* | | |
| 10 | [fecha-entrega-zonas](fecha-entrega-zonas/spec.md) | `SPEC-PROV-007` | `ZonaReparto`, horario de corte, fechas sin reparto y fecha estimada en el carrito y el pedido; `Sucursal.LocalidadId`. Desde 1.2.0, la fecha **para retirar en el local**. | 8 | ✅ · 🟢 Implementada (17/12/2026) |
| 25 | [devolucion-no-fiscal](devolucion-no-fiscal/spec.md) | `SPEC-COMP-003` *(núcleo)* | **Devolución** no fiscal (`DEVOLUCION = 11`) para corregir presupuestos y remitos de venta, como la NC corrige facturas; `crearNotaCredito()` y `crearDevolucion()` con sucursal explícita; `DescontoStock`. La necesitan los parciales, las anulaciones y las devoluciones de pedidos facturados con presupuesto o remito (`COMP-2`, `STOCK-5`). Nueva (05/12/2026): va antes de la 11. | 1, 3 | ✅ · 🟢 Implementada (17/12/2026) |
| 11 | [entregas-hoja-carga](entregas-hoja-carga/spec.md) | `SPEC-PROV-008` | `Reparto`, pantalla de entregas, hoja de carga, entregado, parcial (NC con motivo) y no entregado; cobro al entregar aplicado a la factura (spec 3 en 1.2.0); si no paga, queda en la cuenta corriente. Desde 1.3.0, pendientes para la caja (`CAJA-6`), `registrarBaja()` del núcleo y anulación con NC o devolución. Desde 1.4.0, **entregar en el local** lo que el cliente pasa a buscar. | 9, 10, 25 | ✅ · 🟢 Implementada (18/12/2026) |
| 12 | [recepcion-tienda](recepcion-tienda/spec.md) | `SPEC-PROV-009` | Confirmación de la tienda, `AsociacionArticuloProveedor` con factor de conversión, compra con `crearCompra()`, Nota de Crédito de proveedor, diferencias informadas y recordatorio. Desde 1.3.0, contar y confirmar (`TIENDA-2`), "Registrar pago" y "Registrar nota de crédito" (`TIENDA-5`). | 11, 25 (5 opcional, `FISC-3`) | ✅ |
| 13 | [devoluciones-cambios](devoluciones-cambios/spec.md) | `SPEC-PROV-010` | `SolicitudDevolucion`, bandejas de la tienda y del proveedor, retiro en la carga, resolución (NC o cambio) y reporte. | 11, 12 | ✅ |
| **Etapa 3 — Marketplace abierto** | | | *Directorio, catálogo público, seguir y comunicados. Suma tiendas nuevas.* | | |
| 14 | [directorio-verificacion](directorio-verificacion/spec.md) | `SPEC-PROV-011` | Verificación por el superadmin, "Aparecer en el directorio", visibilidad `PUBLICA`, categorías comunes, directorio y catálogo general. | 7 | ✅ |
| 15 | [seguir-comunicados](seguir-comunicados/spec.md) | `SPEC-PROV-012` | `SeguimientoProveedor`, comunicados con audiencias, envío por lotes, productos nuevos agrupados, "Avisame cuando haya", novedades y silencios. | 14 | ✅ |
| 16 | [promociones-proveedor](promociones-proveedor/spec.md) | `SPEC-PROV-013` | `PromocionProveedor` (porcentaje o precio especial) con vigencia, audiencia y topes; aplicación en el carrito, el pedido y la factura; comunicado. | 8, 15 | ✅ |
| 17 | [precios-programados](precios-programados/spec.md) | `SPEC-PREC-001` *(núcleo)* | Cambios de precio con fecha de vigencia e historial de las actualizaciones masivas, tarea diaria, pantalla "Cambios de precio", aviso en el carrito y comunicado `CAMBIO_PRECIO`. | 15 (solo el comunicado) | ✅ |
| **Etapa 4 — Módulo de calle (opcional)** | | | *Preventa (la calle toma pedidos y puede entregarlos con la carga del preventista; factura la caja), autoventa desde la carga, reparto desde el teléfono, cobros a rendir y trabajo sin señal. Orden: 18, 19 (parte 1), 20, 19 (parte 2: carga y entrega en el momento, D20), 22, 24; la 21 cuando haga falta.* | | |
| 18 | [preventa-cartera](preventa-cartera/spec.md) | `SPEC-CALLE-001` | Activación del módulo, perfiles predefinidos, permisos de calle, zonas de venta, cartera, ruta del día y panel de preventa. | 9 | ✅ |
| 19 | [calle-preventista](calle-preventista/spec.md) | `SPEC-CALLE-002` | Vista `/calle`: ruta del día, ficha, visitas, pedido `PREVENTISTA`, **entrega en el momento con la carga del preventista** (remito de entrega con tipo propio y cobro a rendir; lo factura la caja), devoluciones, aviso de visita y pedido previo. | 18; la parte 2 (carga y entrega en el momento), también 11 y 20 | ✅ |
| 20 | [calle-reparto-caja](calle-reparto-caja/spec.md) | `SPEC-CALLE-003` | Repartidor desde el teléfono y **cobros a rendir** (sin otra caja): el recibo sale en la calle, la plata entra en la caja del local al recibir la rendición; cambio, gastos a rendir y faltantes. Desde 1.4.0, cobros que esperan la factura del pedido, cada medio en la rendición y anular un cobro a rendir. | 11, 19 (parte 1) | ✅ |
| 21 | [transferencias-stock](transferencias-stock/spec.md) | `SPEC-STOCK-001` *(núcleo)* | `TransferenciaStock`: el origen envía (baja su stock) y el destino recibe lo que llegó (con diferencias), anulación, "Completar con lo que le falta al destino", hoja para imprimir, permiso `transferencias` y `/sucursales/transferencias`. Desde 1.2.0, tampoco envía lo que está en la calle (`STOCK-13`). | — | ✅ |
| 22 | [autoventa](autoventa/spec.md) | `SPEC-CALLE-004` | **Volvió el 06/12/2026 (decisión del usuario).** "Vender" en `/calle` desde la carga, a cualquier cliente del comercio o a un alta rápida; pedido `AUTOVENTA` ya entregado, con remito de entrega y cobro a rendir; con deuda vencida o sin crédito, solo al contado. **Factura la caja.** | 19 (parte 2), 20 | ✅ |
| 23 | ~~ticket-bluetooth~~ | ~~`SPEC-CALLE-005`~~ | **Descartada (05/12/2026)**: sin factura en la calle no hay ticket que imprimir; el detalle de lo entregado se manda por WhatsApp (spec 19). | — | ❌ |
| 24 | [calle-sin-conexion](calle-sin-conexion/spec.md) | `SPEC-CALLE-006` | Paquete del día en el teléfono, cola de operaciones sin señal (visita, pedido, entrega en el momento, paradas, cobros, gastos) con clave única, sincronización con las reglas del servidor, "Para revisar" y service worker solo para `/calle`. Sin facturar en la calle, así que **sin CAEA**. | 19, 20 | ✅ |

## Orden de trabajo: plan, tareas e implementación

Todas las specs están aprobadas (06/12/2026). Lo que falta en cada una es su **`plan.md`** y su **`task.md`**, que se escriben **de a una y justo antes de implementarla**: el plan nombra archivos y funciones reales, y casi todas se apoyan en el código que deja la anterior. Por eso no se escriben todos los planes de entrada.

**Ciclo de cada paso** (detalle en [Specs/README.md](../README.md#fases)):
1. El líder escribe el `plan.md` y el usuario lo aprueba.
2. El líder escribe el `task.md`, con las fases E2E afectadas, y el usuario lo aprueba.
3. Tarea por tarea: implementa `sdd-implementador`, escribe los tests `sdd-tests` y valida el líder contra la spec.
4. Cierre: `pnpm test`, `npx tsc --noEmit`, `npx eslint src --quiet`, las fases E2E afectadas, la documentación y un commit. La spec pasa a 🟢.
5. Recién entonces empieza el paso siguiente. Mientras corren los E2E de un paso se puede ir escribiendo el plan del siguiente.

| Paso | Spec | Qué deja listo | Espera a | Plan y tareas |
|---|---|---|---|---|
| **Etapa 0 — Preparación** | | | | |
| 1 | 1 · [orquestacion-venta-compra](orquestacion-venta-compra/spec.md) | `crearVenta()` y `crearCompra()` fuera de las rutas, la caja de la sucursal (`buscarCajaAbierta()`, hoy `exigirCajaParaEscritura()`) (`CAJA-3`). Sin cambios visibles. | — | 🟢 [plan](orquestacion-venta-compra/plan.md) y [tareas](orquestacion-venta-compra/task.md) (09/12/2026) |
| 2 | 26 · [caja-compartida](caja-compartida/spec.md) | Modalidad tenant/sucursal, `TURNO_UNICO`/`COMPARTIDA`, supervisión y garantías de cierre. | Paso 1 | 🟢 en DEV (10–11/12/2026): [plan](caja-compartida/plan.md) y [tareas](caja-compartida/task.md) ejecutados; gate FISC-003 cumplido (14/12/2026), `COMPARTIDA` puede usarse con clientes |
| 2a | 27 · [caja-por-usuario](caja-por-usuario/spec.md) | `POR_USUARIO`, monitor multicaja y consolidados de sucursal y tenant. Gate FISC-003 cumplido (14/12/2026): se puede usar con clientes una vez cerrado y validado el paso 2. | Paso 2 | 🟢 en DEV (11/12/2026): [plan](caja-por-usuario/plan.md) y [tareas](caja-por-usuario/task.md) ejecutados; sin migración; gate FISC-003 cumplido (14/12/2026), `POR_USUARIO` puede usarse con clientes |
| 3 | 2 · [tenant-proveedor](tenant-proveedor/spec.md) | El comercio proveedor: tipo, Plan Proveedor, módulos y `PerfilProveedor`. | — | ✅ 🟢 [plan](tenant-proveedor/plan.md) y [tareas](tenant-proveedor/task.md) ejecutados; implementada y cerrada el 14/12/2026 (migración aplicada solo en la base de prueba; E2E completa en verde: 187 pasaron, 1 salteado); commit `f9d7dce` en master |
| **Etapa 1 — La distribuidora con sus clientes** | | | | |
| 4 | 3 · [plazo-pago-deuda-vencida](plazo-pago-deuda-vencida/spec.md) | Plazo de pago, saldo único, deuda vencida y cobros aplicados a una factura o que esperan su factura. | Paso 1 | ✅ 🟢 [plan](plazo-pago-deuda-vencida/plan.md) y [tareas](plazo-pago-deuda-vencida/task.md) ejecutados; implementada y cerrada el 14/12/2026 (spec 1.3.3; migración aplicada solo en la base de prueba; unitarios 5497 verdes; E2E: fases 5 y 8 en verde y suite completa con 2 esperas por tiempo de carga, repetidas en verde); commit `1d1660c` en master |
| 5 | 6 · [vinculos-comerciales](vinculos-comerciales/spec.md) | Invitaciones y vínculos entre proveedor y tienda. | Paso 3 | ✅ 🟢 [plan](vinculos-comerciales/plan.md) y [tareas](vinculos-comerciales/task.md) ejecutados; implementada y cerrada el 15/12/2026 (spec 1.2.3; migración aplicada solo en la base de prueba; unitarios 6126 verdes; E2E: fase 14 nueva y suite completa en verde tras corregir dos tests); commit `3199719` en master |
| 6 | 7 · [publicaciones-proveedor](publicaciones-proveedor/spec.md) | Publicaciones y el catálogo de cada proveedor en la tienda. | Paso 5 | ✅ 🟢 [plan](publicaciones-proveedor/plan.md) y [tareas](publicaciones-proveedor/task.md) ejecutados; implementada y cerrada el 15/12/2026 (spec 1.2.3; migración aplicada solo en la base de prueba; unitarios 6519 verdes; E2E: fase 14 con 5 tests nuevos y suite completa en verde salvo una demora de login, fase 4 repetida 13/13) |
| 7 | 8 · [pedidos-b2b-reserva](pedidos-b2b-reserva/spec.md) | Pedidos con reserva, revisión, retiro en el local y la **tabla única de estados** con su historial (`SIS-5`). | Pasos 4 y 6 | ✅ 🟢 [plan](pedidos-b2b-reserva/plan.md) y [tareas](pedidos-b2b-reserva/task.md) ejecutados; implementada y cerrada el 16/12/2026 (spec 1.7.5; migración aplicada solo en la base de prueba; unitarios 7206 verdes; concurrencia contra la base de prueba 17/17; E2E: fase 14 con 7 tests nuevos, 26/26 dos veces, y suite completa 🟢 219 pasaron, 1 salteado, 0 fallaron (49,8 min), sin repeticiones); [módulo](../../docs/modules/pedidos-b2b.md) |
| 8 | 9 · [pedidos-b2b-venta](pedidos-b2b-venta/spec.md) | La caja factura los pedidos, sin percepciones (`FISC-3`); aviso con el día de entrega. **Hito: E2E fase 14**, el circuito de la etapa 1 completo. | Pasos 2, 4 y 7 | ✅ 🟢 [plan](pedidos-b2b-venta/plan.md) y [tareas](pedidos-b2b-venta/task.md) ejecutados; implementada y ✅ cerrada (16/12/2026) (spec 1.5.3; migración aplicada solo en la base de prueba; unitarios 7562 verdes; concurrencia contra la base de prueba 24/24; E2E: fase 14 con 4 tests nuevos, 30/30 dos veces, y (suite E2E completa: 223 pasaron, 1 salteado, 0 fallaron, 52,9 min)); [módulo](../../docs/modules/pedidos-b2b.md#10-del-pedido-a-la-venta-spec-prov-006) |
| **Etapa 2 — Entrega, recepción y devoluciones** | | | | |
| 9 | 10 · [fecha-entrega-zonas](fecha-entrega-zonas/spec.md) | Zonas, horario de corte, fechas sin reparto y fecha de entrega o de retiro. | Paso 7 | ✅ 🟢 [plan](fecha-entrega-zonas/plan.md) y [tareas](fecha-entrega-zonas/task.md) ejecutados; implementada y ✅ cerrada (17/12/2026) (spec 1.3.3; migración aplicada solo en la base de prueba; unitarios 7982 verdes; E2E: fase 14 con los pasos 14.22 a 14.26 y la limpieza del reparto, 37/37 dos veces seguidas (13,3 y 13,1 min); suite completa 230 pasaron, 1 salteado, 0 fallaron (55,0 min)); [módulo](../../docs/modules/reparto.md) |
| 10 | 25 · [devolucion-no-fiscal](devolucion-no-fiscal/spec.md) | La devolución que corrige presupuestos y remitos. | Pasos 1 y 4 | ✅ 🟢 [plan](devolucion-no-fiscal/plan.md) y [tareas](devolucion-no-fiscal/task.md) ejecutados; implementada y ✅ cerrada (17/12/2026) (spec 1.0.3; migración aplicada solo en la base de prueba; unitarios 8224 verdes; E2E: fase 8 con la devolución de un presupuesto y suite completa (E2E: fase 8 16/16 dos veces seguidas (6,3 min cada una); suite completa 230 pasaron / 1 salteado; el 12.11 se corrigió y la fase 12 pasó 14/14)); [módulo](../../docs/modules/ventas.md#4-notas-de-crédito-devoluciones-y-notas-de-débito) |
| 11 | 11 · [entregas-hoja-carga](entregas-hoja-carga/spec.md) | Cargas, paradas, parciales, entregar en el local, pendientes para la caja y `registrarBaja()`. | Pasos 8, 9 y 10 | ✅ 🟢 [plan](entregas-hoja-carga/plan.md) y [tareas](entregas-hoja-carga/task.md) ejecutados; implementada y ✅ cerrada (18/12/2026) (spec 1.5.4; migración aplicada solo en la base de prueba; unitarios 8961 verdes; concurrencia contra la base de prueba 35/35; E2E: fase 14 con 14.27 a 14.33, 46/46 dos veces seguidas (21,8 y 22,2 min); suite completa 227 pasaron, 1 salteado, 1 falló y 2 no corrieron (1,2 h), con la fase 14 en 46/46; falló el 7.28 de Caja (`PUT /api/configuracion` respondió 500 al cortarse su transacción, código anterior a la spec) y, repetida, la fase 7 completa pasó 26/26); [módulo](../../docs/modules/entregas.md) |
| 12 | 12 · [recepcion-tienda](recepcion-tienda/spec.md) | La tienda cuenta, confirma y la compra entra sola. | Pasos 10 y 11 | 🟢 implementada y cerrada el 22/12/2026 ([plan](recepcion-tienda/plan.md), [tareas](recepcion-tienda/task.md); [módulo](../../docs/modules/recepcion-tienda.md)) |
| 13 | 13 · [devoluciones-cambios](devoluciones-cambios/spec.md) | Devoluciones y cambios entre tienda y proveedor. **Hito:** de punta a punta, del pedido a la recepción y la devolución. | Pasos 11 y 12 | ⚪ |
| **Etapa 3 — Marketplace abierto** | | | | |
| 14 | 14 · [directorio-verificacion](directorio-verificacion/spec.md) | Verificación, directorio y catálogo público. | Paso 6 | 🟢 [plan](directorio-verificacion/plan.md) y [tareas](directorio-verificacion/task.md); implementada y validada en local (26/12/2026); migración aplicada en la base de prueba el 26/12/2026; [módulo](../../docs/modules/directorio-verificacion.md) |
| 15 | 15 · [seguir-comunicados](seguir-comunicados/spec.md) | Seguir proveedores y comunicados. | Paso 14 | 🟢 [plan](seguir-comunicados/plan.md) y [tareas](seguir-comunicados/task.md); implementada y cerrada el 26/12/2026; migración aplicada en la base de prueba; [módulo](../../docs/modules/comunicados.md) |
| 16 | 16 · [promociones-proveedor](promociones-proveedor/spec.md) | Promociones en el carrito, el pedido y la factura. | Pasos 7 y 15 | 🟢 [plan](promociones-proveedor/plan.md) y [tareas](promociones-proveedor/task.md); implementada y cerrada el 27/12/2026; migración aplicada en la base de prueba; [módulo](../../docs/modules/promociones.md) |
| 17 | 17 · [precios-programados](precios-programados/spec.md) | Cambios de precio con fecha y su comunicado. | Paso 15 | 🟢 [plan](precios-programados/plan.md) y [tareas](precios-programados/task.md); implementada y cerrada el 28/12/2026; migración aplicada en la base de prueba; [módulo](../../docs/modules/cambios-precio.md) |
| **Etapa 4 — Módulo de calle** | | | | |
| 18 | 18 · [preventa-cartera](preventa-cartera/spec.md) | Módulo, perfiles, permisos, zonas de venta, cartera y panel. | Paso 8 | 🟢 [plan](preventa-cartera/plan.md) y [tareas](preventa-cartera/task.md); implementada y cerrada el 28/12/2026; migración aplicada en la base de prueba; [módulo](../../docs/modules/preventa.md) |
| 19 | 19 · [calle-preventista](calle-preventista/spec.md), parte 1 | `/calle`: ruta, ficha, visitas, pedido del preventista y devolución. | Paso 18 (la devolución, también el 13) | 🟢 [plan](calle-preventista/plan.md) y [tareas](calle-preventista/task.md); implementada y cerrada el 28/12/2026, salvo la devolución; migración aplicada en la base de prueba; [módulo](../../docs/modules/preventa.md) |
| 20 | 20 · [calle-reparto-caja](calle-reparto-caja/spec.md) | Repartidor en el teléfono, cobros a rendir y rendición al cajero de turno. | Pasos 11 y 19 | 🟢 [plan](calle-reparto-caja/plan.md) y [tareas](calle-reparto-caja/task.md); implementada y cerrada el 29/12/2026, salvo el retiro en la parada (espera la spec 13); migración aplicada en la base de prueba; [módulo](../../docs/modules/preventa.md) |
| 21 | 19 · [calle-preventista](calle-preventista/spec.md), parte 2 | Carga, entrega en el momento, remito de entrega y cobro al entregar (D20). | Paso 20 | 🟢 [plan](calle-preventista/plan-parte-2.md) y [tareas](calle-preventista/task-parte-2.md); cerrada el 30/12/2026 |
| 22 | 22 · [autoventa](autoventa/spec.md) | Vender desde la carga y alta rápida de clientes. | Paso 21 | 🟢 [plan](autoventa/plan.md) y [tareas](autoventa/task.md); implementada y cerrada el 30/12/2026; migración aplicada en la base de prueba; [módulo](../../docs/modules/preventa.md#10-autoventa) |
| 23 | 24 · [calle-sin-conexion](calle-sin-conexion/spec.md) | Trabajo sin señal. **Hito:** el día completo del ejemplo 7. | Paso 22 | ⚪ |
| **Cuando haga falta** | | | | |
| — | 21 · [transferencias-stock](transferencias-stock/spec.md) | Transferencias entre sucursales. No depende de nadie: entra cuando un comercio la necesite. | — | ✅ Cerrada el 23/12/2026 ([plan](transferencias-stock/plan.md) y [tareas](transferencias-stock/task.md)) |
| — | 4 · [percepciones-venta](percepciones-venta/spec.md) y 5 · [percepciones-compras-reporte](percepciones-compras-reporte/spec.md) | **Pospuestas** (decisión del usuario, 06/12/2026; `FISC-3`). Se retoman con el contador (V1 a V10 y V1 a V4) y después se suman a las specs 9 y 12. | El usuario | ⏸️ |

En la última columna: ⚪ sin escribir · 🟡 plan o tareas para aprobar · 🔵 en implementación · 🟢 implementada.

**Por qué este orden:**
- **El núcleo primero** (pasos 1 y 2): todo lo demás vende, cobra o compra a través de `crearVenta()`, `crearCompra()` y `exigirCajaParaEscritura()` (antes `buscarCajaAbierta()`). Hacerlos antes evita tocar dos veces las mismas rutas.
- **Una etapa usable por vez:** al final de la etapa 1 un proveedor ya trabaja con sus clientes, aunque falten el reparto y la calle.
- **La calle al final:** es un módulo opcional y se apoya en la entrega (paso 11) y en los cobros a rendir (paso 20). La spec 19 se parte en dos porque su segunda parte necesita la 20.

---

**Ya cubierto por otra spec:** el envío de la factura por WhatsApp con link público (§14.1 del borrador) lo resolvió [SPEC-COMP-002](../link-compartir-comprobante/spec.md).

**Notas del usuario para las specs que vienen:**
- **Cobro de lo entregado** (04/12/2026): la tienda pide, el pedido queda pendiente de pago, el proveedor entrega con la factura y cobra, y después registra en el sistema que la factura se pagó y con qué medio. Se reparte así:
  - spec 8: la condición de pago del pedido (cuenta corriente, contra entrega o anticipado);
  - spec 9: la venta sigue esa condición. A cuenta corriente, deuda con el vencimiento del plazo del cliente; **contra entrega, a cuenta corriente sin vencimiento hasta la entrega, y vence el día en que se entrega** (decisión del usuario del 05/12/2026, `CTA-4`; antes no vencía nunca); anticipado, se cobra en la venta;
  - spec 11: al marcar la entrega, registrar el cobro y su medio (efectivo, transferencia, cheque), con la caja abierta de la sucursal; sin ella, queda como "Cobro por registrar" (`CAJA-6`). **Decidido (✅ 04/12/2026):** el cobro se aplica **a esa factura**, que queda Pagada, Pago parcial o Pendiente (spec 3 en 1.2.0, su D8); si la tienda no paga en la entrega, la factura queda en la cuenta corriente;
  - spec 20: el repartidor cobra desde el teléfono como **cobro a rendir**: el recibo sale en el momento y la plata entra en la caja del local al recibir la rendición. Desde el 05/12/2026, **todo lo que se cobra en la calle es un cobro a rendir**, también lo que el preventista cobra al entregar en el momento, que espera la factura del pedido (`CALLE-2`).
- **Revisión del flujo completo** (05/12/2026): el usuario decidió la **carga del preventista** (lo que lleva sale del disponible y se concilia a la vuelta), que **todo lo que se cobra en la calle es un cobro a rendir**, que **en un pedido la factura, el presupuesto y el remito descuentan stock** (con la devolución no fiscal de la spec 25) y que **el contra entrega vence el día de la entrega**. Las reglas que salen de eso y los cambios en cada spec están en [flujo-y-reglas.md](flujo-y-reglas.md).
- **Proveedor con local** (06/12/2026): revisando un día completo (mostrador, Marketplace, preventistas y repartidores en la misma sucursal), el usuario pidió sumar la **caja compartida** (spec 26) y el **retiro en el local** (specs 8, 10 y 11), y después la **rendición al cajero de turno**, la **autoventa** (spec 22), la **tabla única de estados** y el **día de entrega en el aviso**. Todo aprobado el 06/12/2026. El día está contado en el [ejemplo 7](../../docs/negocio/portal-proveedores-ejemplos.md).

**Posteriores** (sin spec por ahora, §13 y §14.2 del borrador): pedido sugerido según stock mínimo, comisiones de preventistas, comunicados por email y WhatsApp, varios depósitos de salida por pedido, bonificaciones del rubro, COT, catálogo por link y comisión por venta. Fuera del portal, en el núcleo ([flujo-y-reglas §2.3](flujo-y-reglas.md)): historial de movimientos de stock, pantalla de bajas manuales y anular recibos de la oficina. La caja compartida ya tiene spec (la 26).

---

## Decisiones del borrador y spec que las toma

| Decisión | Resumen | Spec |
|---|---|---|
| PROV-D1 | Un comercio no es tienda y proveedor a la vez | 2 |
| PROV-D2 | Plan Proveedor único | 2 |
| PROV-D3 | Primero online; sin señal al final | 24 |
| PROV-D4 | El superadmin verifica al proveedor | 14 |
| PROV-D5 | La tienda confirma la recepción | 12 |
| PROV-D6 | La factura se emite al realizar la venta | 9 |
| PROV-D7 | Reserva mixta; el stock se descuenta al facturar | 8, 9 |
| PROV-N1 | Las reservas vencen a los días configurados | 9 |
| PROV-D8 | Se reutiliza el código de la tienda (Fase 0) | 1 y todas |
| PROV-D9 | Solo las tiendas compran en el Marketplace | 2 |
| PROV-D10 | Sin mínimo, el pedido no se envía | 8 |
| PROV-D11 | Un único monto mínimo por proveedor | 8 |
| PROV-D12 | Unidad de venta por bulto y factor de conversión | 7, 12 |
| PROV-D13 | Plazo de pago y deuda vencida | 3, 8 |
| PROV-D14 | Devoluciones después de la entrega | 13 |
| PROV-D15 | Cambios de precio con fecha de vigencia | 17 |
| PROV-D16 | Zonas de reparto en el núcleo, no en la preventa | 10 |
| PROV-D17 | Percepciones e impuestos internos en el primer lanzamiento | 4, 5 |
| PROV-D18 | Lanzamiento por etapas | este mapa |
| PROV-D19 | El POS no vende stock reservado | 8 |
| PROV-D20 | Preventa incluida en el Plan Proveedor | 2, 18 |
| PROV-D21 | Autoventa con el camión como sucursal `VEHICULO` | ❌ Descartada (05/12/2026). La autoventa volvió el 06/12/2026 sin camión como sucursal: vende desde la carga y factura la caja (spec 22) |
| PROV-D22 | En la calle, sin crédito o con deuda vencida: contado | En la autoventa, sí: solo al contado (spec 22, `CALLE-9`). En el pedido del preventista, el crédito lo manda a revisión (19) |
| PROV-D23 | Ticket por Bluetooth y por WhatsApp | ❌ Descartada (05/12/2026); el detalle por WhatsApp queda en la 19 |
| PROV-D24 | Diferencias en la entrega con NC y código de motivo | 11, 13 |
