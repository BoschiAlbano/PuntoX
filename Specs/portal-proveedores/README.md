# 🏢 Portal de Proveedores — mapa de specs

Specs SDD del Portal de Proveedores, el Marketplace B2B y el módulo de calle. Cada spec tiene su carpeta con `spec.md`; el `plan.md` y el `task.md` se escriben al empezar a implementarla.

| Metadato | Detalle |
|---|---|
| **Borrador de origen** (archivado el 05/12/2026) | [docs/archivo/portal-proveedores-marketplace.md](../../docs/archivo/portal-proveedores-marketplace.md) (`SPEC-PROV-001`, v2.6.0) e [investigación del rubro](../../docs/negocio/portal-proveedores-investigacion.md) |
| **Ejemplos prácticos** | [docs/negocio/portal-proveedores-ejemplos.md](../../docs/negocio/portal-proveedores-ejemplos.md): un caso de punta a punta que recorre todas las specs |
| **Fecha de la división** | 2026-12-03 |
| **Convenciones** | [Specs/README.md](../README.md) (fases, equipo de agentes, E2E) |

---

## Cómo se usa este mapa

- El **borrador** ([docs/archivo/portal-proveedores-marketplace.md](../../docs/archivo/portal-proveedores-marketplace.md)) fue el origen del contenido de cada spec. **Las specs aprobadas son la referencia** de su parte. Con todas definidas, el borrador se archivó el 05/12/2026: ya no se usa para programar.
- Las decisiones del borrador se citan como **`PROV-D<n>`** (por ejemplo, `PROV-D19`) para no confundirlas con las decisiones propias de cada spec (`D1`, `D2`…). La tabla de abajo dice qué spec toma cada una.
- Las specs del **núcleo compartido** (marcadas *núcleo*) llevan el ID de su módulo y no el de proveedores, porque también las usan las tiendas. Ninguna de ellas pregunta por el tipo de comercio (regla 1 de §2.5 del borrador).
- Orden: se implementa en el orden de la tabla. Una spec puede empezar cuando las de su columna **Depende de** están 🟢.

**Estados:** ⚪ Por escribir · 🟡 Borrador o cambios en revisión · ✅ Spec aprobada · 🔵 En implementación · 🟢 Implementada · ❌ Descartada

---

## Specs

| # | Spec | ID | Contenido | Depende de | Estado |
|---|---|---|---|---|---|
| **Etapa 0 — Preparación** | | | *Nada visible: el núcleo queda listo para el proveedor.* | | |
| 1 | [orquestacion-venta-compra](orquestacion-venta-compra/spec.md) | `SPEC-VENT-001` *(núcleo)* | `crearVenta()` y `crearCompra()` fuera de las rutas, con sucursal explícita y gancho `alConfirmar`. Sin cambios visibles, salvo la sucursal del header `x-sucursal-id`. | — | ✅ |
| 2 | [tenant-proveedor](tenant-proveedor/spec.md) | `SPEC-PROV-002` | `Tenant.Tipo`, alta y superadmin, Plan Proveedor, módulos por tipo de comercio (menú, pantallas, API, roles y onboarding) y `PerfilProveedor` básico. | — | ✅ |
| **Etapa 1 — La distribuidora con sus clientes** | | | *El proveedor invita a sus clientes, publica para ellos, recibe pedidos que reservan stock y los factura en un clic, con percepciones y plazo de pago.* | | |
| 3 | [plazo-pago-deuda-vencida](plazo-pago-deuda-vencida/spec.md) | `SPEC-CTA-001` *(núcleo)* | Plazo de pago por cliente, vencimiento en el comprobante, saldo único de la cuenta corriente y deuda vencida en cuentas corrientes, listado de clientes, POS y resumen diario; desde 1.2.0, cobro aplicado a una factura y estado de pago. | 1 | ✅ |
| 4 | [percepciones-venta](percepciones-venta/spec.md) | `SPEC-FISC-001` *(núcleo)* | "Soy agente de percepción" (opcional), regímenes por provincia, padrón (ARBA y AGIP), certificados, impuestos internos, `TributoComprobante`, `Tributos` e `ImpTrib` a ARCA, NC y ND. Marco: [Ingresos Brutos](../../docs/negocio/ingresos-brutos.md). Requiere validar V1–V10 con el contador antes del plan. | 1 | ✅ |
| 5 | [percepciones-compras-reporte](percepciones-compras-reporte/spec.md) | `SPEC-FISC-002` *(núcleo)* | Factura del proveedor y percepciones sufridas en la compra (sin tocar el costo), reportes de sufridas y practicadas en `/reportes/percepciones` y permiso `reportes_fiscales`. | 1, 4 | ✅ |
| 6 | [vinculos-comerciales](vinculos-comerciales/spec.md) | `SPEC-PROV-003` | `VinculoComercial` y sus estados, invitación por link (con página pública), `Proveedor.ProveedorTenantId`, búsqueda por CUIT, solicitudes, `/portal-proveedor/vinculos` y "Mis proveedores" de la tienda. | 2 | ✅ |
| 7 | [publicaciones-proveedor](publicaciones-proveedor/spec.md) | `SPEC-PROV-004` | `PublicacionArticulo` con unidad de venta por bulto, mínimo y múltiplo, pantalla de publicaciones, y en la tienda el catálogo de sus proveedores vinculados (con su precio) y la página de cada uno. | 6 | ✅ |
| 8 | [pedidos-b2b-reserva](pedidos-b2b-reserva/spec.md) | `SPEC-PROV-005` | `PedidoB2B`, carrito, MOQ y múltiplos, monto mínimo, `CantidadReservada` y stock disponible (también en el POS), reserva mixta, `EN_REVISION`, bandeja, pedidos `INTERNO` y condición de pago. | 3, 7 | ✅ |
| 9 | [pedidos-b2b-venta](pedidos-b2b-venta/spec.md) | `SPEC-PROV-006` | "Generar venta" (POS en modo pedido) con `crearVenta()`, forma de pago según la condición, vencimiento de reservas (tarea diaria) y "volver a reservar". Fase E2E 14 de la etapa 1. Desde 1.2.0, los pedidos también se facturan desde Caja › Cobros, y el entregado en la calle pasa directo a entregado. | 1, 4, 8 | ✅ |
| **Etapa 2 — Entrega, recepción y devoluciones** | | | *La tienda deja de cargar la compra a mano.* | | |
| 10 | [fecha-entrega-zonas](fecha-entrega-zonas/spec.md) | `SPEC-PROV-007` | `ZonaReparto`, horario de corte, fechas sin reparto y fecha estimada en el carrito y el pedido; `Sucursal.LocalidadId`. | 8 | ✅ |
| 11 | [entregas-hoja-carga](entregas-hoja-carga/spec.md) | `SPEC-PROV-008` | `Reparto`, pantalla de entregas, hoja de carga, entregado, parcial (NC con motivo) y no entregado; cobro al entregar aplicado a la factura (spec 3 en 1.2.0); si no paga, queda en la cuenta corriente. | 9, 10 | ✅ |
| 12 | [recepcion-tienda](recepcion-tienda/spec.md) | `SPEC-PROV-009` | Confirmación de la tienda, `AsociacionArticuloProveedor` con factor de conversión, compra con `crearCompra()`, Nota de Crédito de proveedor, diferencias informadas y recordatorio. | 5, 11 | ✅ |
| 13 | [devoluciones-cambios](devoluciones-cambios/spec.md) | `SPEC-PROV-010` | `SolicitudDevolucion`, bandejas de la tienda y del proveedor, retiro en la carga, resolución (NC o cambio) y reporte. | 11, 12 | ✅ |
| **Etapa 3 — Marketplace abierto** | | | *Directorio, catálogo público, seguir y comunicados. Suma tiendas nuevas.* | | |
| 14 | [directorio-verificacion](directorio-verificacion/spec.md) | `SPEC-PROV-011` | Verificación por el superadmin, "Aparecer en el directorio", visibilidad `PUBLICA`, categorías comunes, directorio y catálogo general. | 7 | ✅ |
| 15 | [seguir-comunicados](seguir-comunicados/spec.md) | `SPEC-PROV-012` | `SeguimientoProveedor`, comunicados con audiencias, envío por lotes, productos nuevos agrupados, "Avisame cuando haya", novedades y silencios. | 14 | ✅ |
| 16 | [promociones-proveedor](promociones-proveedor/spec.md) | `SPEC-PROV-013` | `PromocionProveedor` (porcentaje o precio especial) con vigencia, audiencia y topes; aplicación en el carrito, el pedido y la factura; comunicado. | 8, 15 | ✅ |
| 17 | [precios-programados](precios-programados/spec.md) | `SPEC-PREC-001` *(núcleo)* | Cambios de precio con fecha de vigencia e historial de las actualizaciones masivas, tarea diaria, pantalla "Cambios de precio", aviso en el carrito y comunicado `CAMBIO_PRECIO`. | 15 (solo el comunicado) | ✅ |
| **Etapa 4 — Módulo de calle (opcional)** | | | *Preventa (la calle toma pedidos y puede entregarlos; factura la caja), reparto desde el teléfono, cobros a rendir y trabajo sin señal.* | | |
| 18 | [preventa-cartera](preventa-cartera/spec.md) | `SPEC-CALLE-001` | Activación del módulo, perfiles predefinidos, permisos de calle, zonas de venta, cartera, ruta del día y panel de preventa. | 9 | ✅ |
| 19 | [calle-preventista](calle-preventista/spec.md) | `SPEC-CALLE-002` | Vista `/calle`: ruta del día, ficha, visitas, pedido `PREVENTISTA`, **entrega en el momento** (con remito de entrega por link; lo factura la caja), devoluciones, aviso de visita y pedido previo. | 18 | ✅ |
| 20 | [calle-reparto-caja](calle-reparto-caja/spec.md) | `SPEC-CALLE-003` | Repartidor desde el teléfono y **cobros a rendir** (sin otra caja): el recibo sale en la calle, la plata entra en la caja del local al recibir la rendición; cambio, gastos a rendir y faltantes. | 11, 19 | ✅ |
| 21 | [transferencias-stock](transferencias-stock/spec.md) | `SPEC-STOCK-001` *(núcleo)* | `TransferenciaStock`: el origen envía (baja su stock) y el destino recibe lo que llegó (con diferencias), anulación, "Completar con lo que le falta al destino", hoja para imprimir, permiso `transferencias` y `/sucursales/transferencias`. | — | ✅ |
| 22 | ~~autoventa~~ | ~~`SPEC-CALLE-004`~~ | **Descartada (05/12/2026)**: el usuario decidió que en la calle solo se toman pedidos y la caja los factura y cobra; si el preventista lleva mercadería, entrega el pedido en el momento (spec 19, 1.3.0). Sin camión como sucursal ni venta en la calle. | — | ❌ |
| 23 | ~~ticket-bluetooth~~ | ~~`SPEC-CALLE-005`~~ | **Descartada (05/12/2026)**: sin factura en la calle no hay ticket que imprimir; el detalle de lo entregado se manda por WhatsApp (spec 19). | — | ❌ |
| 24 | [calle-sin-conexion](calle-sin-conexion/spec.md) | `SPEC-CALLE-006` | Paquete del día en el teléfono, cola de operaciones sin señal (visita, pedido, entrega en el momento, paradas, cobros, gastos) con clave única, sincronización con las reglas del servidor, "Para revisar" y service worker solo para `/calle`. Sin facturar en la calle, así que **sin CAEA**. | 19, 20 | ✅ |

**Ya cubierto por otra spec:** el envío de la factura por WhatsApp con link público (§14.1 del borrador) lo resolvió [SPEC-COMP-002](../link-compartir-comprobante/spec.md).

**Notas del usuario para las specs que vienen:**
- **Cobro de lo entregado** (04/12/2026): la tienda pide, el pedido queda pendiente de pago, el proveedor entrega con la factura y cobra, y después registra en el sistema que la factura se pagó y con qué medio. Se reparte así:
  - spec 8: la condición de pago del pedido (cuenta corriente, contra entrega o anticipado);
  - spec 9 (✅): la venta sigue esa condición. A cuenta corriente, deuda con el vencimiento del plazo del cliente; **contra entrega, a cuenta corriente sin vencimiento** (si no paga, queda así en la cuenta corriente); anticipado, se cobra en la venta;
  - spec 11: al marcar la entrega, registrar el cobro y su medio (efectivo, transferencia, cheque), con la caja abierta. **Decidido (✅ 04/12/2026):** el cobro se aplica **a esa factura**, que queda Pagada, Pago parcial o Pendiente (spec 3 en 1.2.0, su D8); si la tienda no paga en la entrega, la factura queda en la cuenta corriente;
  - spec 20 (✅): el repartidor cobra desde el teléfono como **cobro a rendir**: el recibo sale en el momento y la plata entra en la caja del local al recibir la rendición.

**Posteriores** (sin spec por ahora, §13 y §14.2 del borrador): pedido sugerido según stock mínimo, comisiones de preventistas, comunicados por email y WhatsApp, varios depósitos de salida por pedido, bonificaciones del rubro, COT, catálogo por link y comisión por venta.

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
| PROV-D21 | Autoventa con el camión como sucursal `VEHICULO` | ❌ Descartada (05/12/2026) |
| PROV-D22 | En la calle, sin crédito o con deuda vencida: contado | No aplica: la calle no vende; el crédito manda el pedido a revisión (19) |
| PROV-D23 | Ticket por Bluetooth y por WhatsApp | ❌ Descartada (05/12/2026); el detalle por WhatsApp queda en la 19 |
| PROV-D24 | Diferencias en la entrega con NC y código de motivo | 11, 13 |
