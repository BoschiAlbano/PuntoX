# 📦 Módulos de negocio — PuntoX

Un documento por módulo, con la misma estructura: reglas de negocio, datos (Prisma), API, pantallas y componentes, y tests. Revisados contra el código el 02/12/2026; productos, sucursales, notificaciones y planes se sumaron el 05/12/2026 al reordenar `docs/`; el proveedor como tipo de comercio, el 14/12/2026; los vínculos entre proveedor y tienda y las publicaciones, el 15/12/2026; los pedidos B2B con reserva de stock, el 16/12/2026; las zonas de reparto y la fecha de entrega, el 17/12/2026; las entregas y la hoja de carga, el 18/12/2026.

| Módulo | Documento | Qué cubre | APIs principales |
|---|---|---|---|
| 🛒 Ventas y comprobantes | [ventas.md](ventas.md) | Punto de venta, formas de pago, Notas de Crédito y Débito | `/api/comprobantes`, `/api/ventas/*` |
| ⚡ Facturación electrónica | [facturacion-afip.md](facturacion-afip.md) | CAE de ARCA, puntos de venta, serie fiscal con lease y reserva, 8 estados visibles, verificar/recuperar/resolver, lotes y reproceso | `/api/facturacion/*`, `/api/configuracion/fiscal/*` |
| 💰 Caja, gastos y cobros | [caja.md](caja.md) | Turnos, arqueo, gastos, facturas pendientes de cobro | `/api/caja`, `/api/cajas`, `/api/gastos`, `/api/cobros` |
| 👥 Clientes | [clientes.md](clientes.md) | Clientes, DNI/CUIT, cuenta corriente, plazo de pago y deuda vencida | `/api/clientes`, `/api/CtaCteCliente` |
| 🚚 Proveedores | [proveedores.md](proveedores.md) | Proveedores, CUIT, cuenta corriente | `/api/proveedores`, `/api/proveedores/cta-cte` |
| 📦 Compras | [compras.md](compras.md) | Ingreso de mercadería, costos y precios | `/api/compras` |
| 🏷️ Catálogo y stock | [productos.md](productos.md) | Artículos, combos, catálogos, stock por sucursal, fotos y [base común de artículos](base-comun-articulos.md) | `/api/productos`, `/api/marcas`, `/api/rubros`, … |
| 🏢 Sucursales | [sucursales.md](sucursales.md) | Sucursal activa, asignación, punto de venta, transferencias de stock | `/api/sucursales` |
| 👔 Empleados, roles y auditoría | [empleados-roles.md](empleados-roles.md) | Alta con contraseña o invitación, dueño, roles, bitácora | `/api/empleados`, `/api/roles`, `/api/auditoria-empleados` |
| 🛡️ Permisos | [permisos.md](permisos.md) | `modulo:page/get/set`, verificación en API y en pantalla | `getAuthContext` |
| 🔐 Autenticación y sesiones | [autenticacion.md](autenticacion.md) | Login, 2FA, sesiones, recuperar contraseña, invitaciones | `/api/auth/*` |
| ⚙️ Configuración | [configuracion.md](configuracion.md) | Perfil, ventas, fiscal, seguridad, notificaciones | `/api/configuracion/*`, `/api/tenant` |
| 📊 Dashboard y analíticas | [analiticas.md](analiticas.md) | Ventas netas, KPIs, gráficos, filtro por sucursal | `/api/dashboard/*`, `/api/analiticas/*` |
| 🔔 Notificaciones | [notificaciones.md](notificaciones.md) | Alertas in-app (stock crítico, límite de cuenta corriente, descuadre de caja) y emails | `/api/notificaciones` |
| 🏭 Proveedor como tipo de comercio | [portal-proveedor.md](portal-proveedor.md) | Tienda o proveedor (`Tenant.Tipo`), Plan Proveedor, un solo lugar para pantallas, permisos y onboarding por tipo, perfil comercial y depósito de pedidos | `/api/portal-proveedor/perfil`, `/api/admin/{tenants,planes}` |
| 🛍️ Publicaciones y catálogo | [publicaciones-proveedor.md](publicaciones-proveedor.md) | El proveedor publica artículos para sus clientes (unidad de venta, mínimo, múltiplo); la tienda vinculada ve el catálogo con su precio y el stock del depósito de pedidos | `/api/portal-proveedor/publicaciones`, `/api/marketplace/catalogo`, `/api/marketplace/proveedores/[id]` |
| 🧾 Pedidos B2B con reserva y su venta | [pedidos-b2b.md](pedidos-b2b.md) | Carrito por proveedor, monto mínimo, condición de pago y retiro, reserva del stock en el depósito de pedidos, revisión, bandeja del proveedor, pedido interno, tabla única de estados con su historial; el POS no vende lo reservado. Desde SPEC-PROV-006: "Generar venta" (POS en modo pedido), estado Facturado, "Pedidos para facturar" en Caja › Cobros, vencimiento de la reserva con tarea diaria y "Volver a reservar" | `/api/marketplace/{carrito/validar,pedidos}`, `/api/portal-proveedor/pedidos` (+ `/resumen`), `/api/caja/pedidos-para-facturar`, `/api/cron/reservas-pedidos` |
| 🚚 Zonas de reparto y fecha de entrega | [reparto.md](reparto.md) | Zonas con sus localidades y días de reparto, horario de corte, días de preparación, fechas sin reparto; la fecha estimada de entrega o de retiro en el carrito, el pedido, la aceptación y la factura (solo para adelante); localidad de la sucursal | `/api/portal-proveedor/reparto/{zonas,configuracion,vista-previa}` |
| 📋 Entregas y hoja de carga | [entregas.md](entregas.md) | Cargas con su hoja (A4 y ticket), paradas (entregado, parcial, no entregado), cobro aplicado a la factura, entregar en el local, anular, pendientes para la caja y `registrarBaja()` | `/api/portal-proveedor/entregas/*`, `/api/portal-proveedor/pedidos/desde-factura`, `/api/caja/pendientes-entregas` |
| 📥 Recepción en la tienda | [recepcion-tienda.md](recepcion-tienda.md) | La tienda cuenta y confirma lo que recibió de un proveedor con PuntoX: la compra entra sola (stock por lo recibido × factor, costo y precios), artículos asociados, Nota de Crédito de proveedor (tipo 13), diferencias que resuelve el proveedor, "Registrar pago" y "Registrar nota de crédito", recordatorio diario | `/api/marketplace/pedidos/[id]/{recepcion,pago,nota-credito}`, `/api/marketplace/asociaciones`, `/api/cron/recepciones-pendientes` |
| 🤝 Vínculos proveedor–tienda | [vinculos-comerciales.md](vinculos-comerciales.md) | Invitación por link (con página pública), solicitud por CUIT, estados del vínculo, cliente y proveedor local de cada lado | `/api/portal-proveedor/{vinculos,invitaciones}`, `/api/marketplace/*`, `/api/publico/invitaciones/[token]` |
| 🗂️ Verificación, directorio y catálogo público | [directorio-verificacion.md](directorio-verificacion.md) | Verificación del proveedor, directorio, publicaciones públicas, categorías comunes, catálogo general y baja de rubros con productos (migración aplicada en la base de prueba el 26/12/2026) | `/api/marketplace/{proveedores,productos}`, `/api/admin/categorias-marketplace` |
| 📣 Seguir proveedores y comunicados | [comunicados.md](comunicados.md) | Seguir y silenciar proveedores, comunicados con audiencia, programación, cupo por plan y métricas, novedades de la tienda, productos nuevos agrupados, "Avisame cuando haya" e invitar a ser cliente | `/api/portal-proveedor/{comunicados,seguidores}`, `/api/marketplace/{novedades,seguidos,avisos-reposicion}`, `/api/cron/comunicados` |
| 🏷️ Promociones del proveedor | [promociones.md](promociones.md) | Porcentaje o precio especial con fechas, audiencia y topes; precio en el catálogo, el carrito, el pedido y la factura; aviso a los seguidores y resultados | `/api/portal-proveedor/promociones`, `/api/marketplace/promociones` |
| 🗓️ Cambios de precio programados | [cambios-precio.md](cambios-precio.md) | Programar una actualización masiva, historial, tarea diaria, aviso a los clientes y "Sube el…" en el catálogo y el carrito | `/api/precios/actualizar-masivo`, `/api/precios/cambios` |
| 🧭 Preventa (módulo opcional del proveedor) | [preventa.md](preventa.md) | Prender y apagar, roles Preventista y Repartidor, zonas de venta, cartera, ruta del día con mapa, panel y las cargas de los preventistas y la pantalla de la calle (`/calle`) para el preventista, que también entrega en el momento, y el repartidor | `/api/portal-proveedor/preventa/{zonas,cartera,ruta,preventistas,ubicacion,panel,cargas}` |
| 💎 Planes y suscripción | [saas.md](saas.md) | Planes y límites por tipo de comercio ([saas-planes.md](saas-planes.md)), avisos, gracia y bloqueo ([saas-avisos-vencimiento.md](saas-avisos-vencimiento.md)), panel del superadmin | `/api/admin/*` |

El permiso de cada ruta está en [API.md](../API.md). Plantillas de email de Supabase Auth: [email-templates/](../email-templates/README.md). Patrones transversales (CRUD, tablas, rendimiento): [guias/](../guias/README.md).

## Patrón común

1. **Datos**: modelos en `prisma/schema.prisma` con `TenantId` y baja lógica (`EstaEliminado`).
2. **API**: `src/app/api/<modulo>/route.ts`, protegida con `getAuthContext({ req, permission })` y errores con `handleError()`.
3. **Validación**: schemas Zod en `src/lib/validations/*.schema.ts` (o en la ruta).
4. **Pantallas**: `src/app/(dashboard)/<modulo>/`, con componentes en `src/components/<modulo>/` y datos vía React Query (`useGenericApi` o hooks del módulo).

## Cómo documentar un módulo nuevo

Copiar la estructura de [caja.md](caja.md) (reglas → datos → API → pantallas → tests), sumarlo a esta tabla y a [docs/README.md](../README.md), y agregar sus rutas a [API.md](../API.md).
