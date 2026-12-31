# 📚 Documentación — PuntoX

**Actualizado:** 17 de diciembre de 2026

Punto de entrada a toda la documentación. Si es la primera vez: leer **Estado actual → Arquitectura → AGENTS.md**, y después el módulo en el que vayas a trabajar.

---

## 🚀 Empezar acá

| Documento | Para qué |
|---|---|
| 📍 [ESTADO_ACTUAL.md](ESTADO_ACTUAL.md) | Qué está terminado, cómo están los tests y qué falta (foto de hoy) |
| 🗺️ [ROADMAP.md](ROADMAP.md) | Solo lo pendiente, por prioridad, y lo descartado |
| 📝 [CHANGELOG.md](CHANGELOG.md) | Historial de cambios, del más reciente al más viejo |
| 🏗️ [ARCHITECTURE.md](ARCHITECTURE.md) | Capas, flujo de una petición, multi-tenancy, multi-sucursal, datos y servicios externos |
| 🔌 [API.md](API.md) | Las 99 rutas / 168 operaciones de la API con su permiso |
| 🔒 [SECURITY.md](SECURITY.md) | Controles de seguridad vigentes, reglas al programar e incidente del 26/11/2026 |
| 🧪 [TESTING.md](TESTING.md) | Vitest + las fases E2E 0 a 18 de Playwright: estado y cómo correrlas |
| 🤖 [AGENTS.md](../AGENTS.md) | Convenciones obligatorias para escribir código (personas y agentes de IA) |
| 🎨 [DESIGN.md](../DESIGN.md) | Sistema de diseño Kinetic Retail Ops (colores, tipografía, componentes) |

---

## 📂 Cómo está ordenada

Cada carpeta responde una pregunta distinta. Si no sabés dónde va un documento nuevo, preguntate qué busca quien lo va a leer:

```
docs/
├── *.md              📍 Referencia general: estado, roadmap, changelog, arquitectura, API, seguridad, tests
├── modules/          📦 ¿Cómo funciona el módulo X? Un documento por módulo, revisado contra el código
├── guias/            🛠️ ¿Cómo hago X bien? Patrones transversales: CRUD, tablas, rendimiento, imágenes, SEO
├── negocio/          🧭 ¿Qué necesita el negocio? Investigación del rubro, impuestos y ejemplos prácticos
├── email-templates/  📧 Plantillas de Supabase Auth
└── archivo/          🗄️ Documentos históricos que ya no reflejan el código (con el motivo)
Specs/                📐 Specs SDD: qué se va a construir y qué se acordó (en la raíz del repo)
testing/              🧪 Documentación de los tests unitarios (en la raíz del repo)
e2e/journey/          🎭 Estado y checklists de las fases E2E 0 a 18 (en la raíz del repo)
```

---

## 1. 📦 Módulos de negocio ([índice](modules/README.md))

| Módulo | Documento |
|---|---|
| 🛒 Ventas, Notas de Crédito y Débito | [modules/ventas.md](modules/ventas.md) |
| ⚡ Facturación electrónica (ARCA) | [modules/facturacion-afip.md](modules/facturacion-afip.md) |
| 💰 Caja, gastos y cobros | [modules/caja.md](modules/caja.md) |
| 👥 Clientes y cuenta corriente | [modules/clientes.md](modules/clientes.md) |
| 🚚 Proveedores y cuenta corriente | [modules/proveedores.md](modules/proveedores.md) |
| 📦 Compras | [modules/compras.md](modules/compras.md) |
| 🏷️ Catálogo y stock por sucursal | [modules/productos.md](modules/productos.md) · base común de artículos: [modules/base-comun-articulos.md](modules/base-comun-articulos.md) |
| 🏢 Sucursales | [modules/sucursales.md](modules/sucursales.md) |
| 👔 Empleados, roles y auditoría | [modules/empleados-roles.md](modules/empleados-roles.md) |
| 🛡️ Permisos | [modules/permisos.md](modules/permisos.md) |
| 🔐 Autenticación y sesiones | [modules/autenticacion.md](modules/autenticacion.md) |
| ⚙️ Configuración del comercio | [modules/configuracion.md](modules/configuracion.md) |
| 📊 Dashboard y analíticas | [modules/analiticas.md](modules/analiticas.md) |
| 🔔 Notificaciones in-app y emails | [modules/notificaciones.md](modules/notificaciones.md) |
| 🏭 Proveedor como tipo de comercio (perfil comercial, planes y permisos por tipo) | [modules/portal-proveedor.md](modules/portal-proveedor.md) |
| 🤝 Vínculos entre proveedor y tienda | [modules/vinculos-comerciales.md](modules/vinculos-comerciales.md) |
| 🛍️ Publicaciones del proveedor y catálogo de la tienda | [modules/publicaciones-proveedor.md](modules/publicaciones-proveedor.md) |
| 🧾 Pedidos B2B con reserva de stock y su venta (carrito, revisión, bandeja del proveedor, el POS no vende lo reservado, "Generar venta" en el POS, vencimiento de la reserva) | [modules/pedidos-b2b.md](modules/pedidos-b2b.md) |
| 🚚 Zonas de reparto y fecha de entrega (zonas, horario de corte, fechas sin reparto, fecha en el carrito y el pedido, aviso de facturado con el día) | [modules/reparto.md](modules/reparto.md) |
| 📋 Entregas, hoja de carga y cobro de lo entregado (cargas, paradas, parciales con NC, entregar en el local, pendientes para la caja) | [modules/entregas.md](modules/entregas.md) |
| 📥 Recepción en la tienda (contar y confirmar, la compra entra sola, artículos asociados, NC de proveedor, diferencias, registrar pago y NC) | [modules/recepcion-tienda.md](modules/recepcion-tienda.md) |
| 🧭 Preventa: zonas de venta, cartera, ruta del día, panel, y el preventista y el repartidor en la calle (módulo opcional del proveedor) | [modules/preventa.md](modules/preventa.md) |
| 💎 Planes, suscripción y superadmin | [modules/saas.md](modules/saas.md) · planes y límites: [modules/saas-planes.md](modules/saas-planes.md) · avisos y bloqueo: [modules/saas-avisos-vencimiento.md](modules/saas-avisos-vencimiento.md) |

## 2. 🛠️ Guías ([índice](guias/README.md))

| Guía | Qué cubre |
|---|---|
| [guias/crud-tablas-genericas.md](guias/crud-tablas-genericas.md) | `GenericCrud` + `GenericTable`: exportación, acciones masivas, paginación |
| [guias/seleccion-masiva-cross-page.md](guias/seleccion-masiva-cross-page.md) | Selección masiva y su reinicio al filtrar o paginar |
| [guias/heroui-table-overrides.md](guias/heroui-table-overrides.md) | Clases y slots de la tabla de HeroUI |
| [guias/configuracion-colores-hero-ui.md](guias/configuracion-colores-hero-ui.md) | Tokens de HeroUI para claro y oscuro |
| [guias/rendimiento.md](guias/rendimiento.md) | Reglas de rendimiento: paginar en la base, presets de React Query, consultas Prisma |
| [guias/rendimiento-auth.md](guias/rendimiento-auth.md) | Cachés de la sesión, del usuario y de las sucursales en `getAuthContext` |
| [guias/imagenes.md](guias/imagenes.md) | WebP en el navegador antes de subir a Supabase Storage |
| [guias/seo.md](guias/seo.md) | Metadata, imagen para compartir, robots, sitemap y pendientes de la landing |

## 3. 📐 Specs (SDD) ([índice](../Specs/README.md))

| Spec | Estado |
|---|---|
| [datos-impresion-comprobante](../Specs/datos-impresion-comprobante/spec.md) | 🟢 Implementada (03/12/2026) — foto de los datos del comprobante al emitir |
| [link-compartir-comprobante](../Specs/link-compartir-comprobante/spec.md) | 🟢 Implementada (03/12/2026) — link para compartir el comprobante y factura A4 en PDF |
| [instalar-app-pwa](../Specs/instalar-app-pwa/spec.md) | 🟢 Implementada (05/12/2026) — cartel para instalar la app (PWA) en el login y el dashboard |
| [correcciones-auditoria](../Specs/correcciones-auditoria/spec.md) | 🟢 Implementada (09/12/2026) — correcciones confirmadas de la [auditoría correctiva](Propuestas-Bugs/AUDITORIA-CORRECTIVA-PUNTOX.md): ARCA, pertenencia multi-tenant, caja, cobros, gastos, stock y precios |
| Núcleo transversal de cajas, pagos y fiscalidad | [SPEC-CAJA-001](../Specs/portal-proveedores/caja-compartida/spec.md), [SPEC-CAJA-002](../Specs/portal-proveedores/caja-por-usuario/spec.md), [SPEC-PAGO-001](../Specs/gestion-medios-pago/spec.md), [SPEC-FISC-003](../Specs/integridad-concurrencia-fiscal/spec.md), [SPEC-FISC-004](../Specs/gestion-general-comprobantes/spec.md), [SPEC-FISC-005](../Specs/politicas-autorizacion-fiscal/spec.md) — ver estado y dependencias en el [índice maestro de Specs](../Specs/README.md) |
| [cantidad-peso-balanza](../Specs/cantidad-peso-balanza/spec.md) | 🟢 Etapa A implementada (22/12/2026); Etapa B implementada, pendiente de prueba con una balanza real — campo Cantidad / Peso en el POS y lectura de la balanza desde el navegador (Web Serial) |
| [stock-tres-decimales](../Specs/stock-tres-decimales/spec.md) | ✅ Cerrada (23/12/2026) — stock, reservas y bajas con 3 decimales, para que las ventas por peso no desvíen el stock |
| [transferencias-stock](../Specs/portal-proveedores/transferencias-stock/spec.md) | ✅ Cerrada (23/12/2026) — transferencias de stock entre sucursales, con envío, recepción y diferencias |
| [portal-proveedores/](../Specs/portal-proveedores/README.md) | ✅ 26 specs aprobadas (la 23 descartada; la 4 y la 5 pospuestas) — **en implementación**: 🟢 la spec 1 (`SPEC-VENT-001`, núcleo de ventas y compras con la caja de la sucursal) el 09/12/2026, 🟢 la spec 2 (`SPEC-PROV-002`, el proveedor como tipo de comercio; [módulo](modules/portal-proveedor.md)) y 🟢 la spec 3 (`SPEC-CTA-001`, plazo de pago y deuda vencida; [módulo](modules/clientes.md)), las dos el 14/12/2026, 🟢 la spec 6 (`SPEC-PROV-003`, vínculos entre proveedor y tienda; [módulo](modules/vinculos-comerciales.md)) y 🟢 la spec 7 (`SPEC-PROV-004`, publicaciones y catálogo; [módulo](modules/publicaciones-proveedor.md)), las dos el 15/12/2026, 🟢 la spec 8 (`SPEC-PROV-005`, pedidos B2B con reserva de stock; [módulo](modules/pedidos-b2b.md)) y 🟢 la spec 9 (`SPEC-PROV-006`, del pedido a la venta y vencimiento de reservas; [módulo](modules/pedidos-b2b.md#10-del-pedido-a-la-venta-spec-prov-006)), las dos el 16/12/2026: con la spec 9 se cerró la etapa 1. De la etapa 2, 🟢 la spec 10 (`SPEC-PROV-007`, zonas de reparto y fecha de entrega; [módulo](modules/reparto.md)) y 🟢 la spec 25 (`SPEC-COMP-003`, devolución no fiscal; [módulo](modules/ventas.md#4-notas-de-crédito-devoluciones-y-notas-de-débito)), las dos el 17/12/2026, 🟢 la spec 11 (`SPEC-PROV-008`, entregas y hoja de carga; [módulo](modules/entregas.md)) el 18/12/2026 y 🟢 la spec 12 (`SPEC-PROV-009`, recepción en la tienda; [módulo](modules/recepcion-tienda.md)) el 22/12/2026. De la etapa 3, 🟢 la spec 14 (`SPEC-PROV-011`, directorio y verificación; [módulo](modules/directorio-verificacion.md)) y 🟢 la spec 15 (`SPEC-PROV-012`, seguir proveedores y comunicados; [módulo](modules/comunicados.md)), las dos el 26/12/2026, y 🟢 la spec 16 (`SPEC-PROV-013`, promociones del proveedor; [módulo](modules/promociones.md)) el 27/12/2026, y 🟢 la spec 17 (`SPEC-PREC-001`, cambios de precio programados; [módulo](modules/cambios-precio.md)) el 28/12/2026. De la etapa 4, 🟢 la spec 18 (`SPEC-CALLE-001`, preventa: zonas, cartera y ruta; [módulo](modules/preventa.md)) y la parte 1 de la spec 19 (`SPEC-CALLE-002`, el preventista en la calle) el 28/12/2026, 🟢 la spec 20 (`SPEC-CALLE-003`, repartidor y cobros a rendir) el 29/12/2026, y 🟢 la parte 2 de la spec 19 (entrega en el momento) y 🟢 la spec 22 (`SPEC-CALLE-004`, autoventa) el 30/12/2026. El proveedor como tenant que funciona igual que una tienda, Marketplace, pedidos que reservan stock, carga y entrega, comunicados y promociones, y preventa en la calle (cartera, rutas, pedidos, cobros a rendir, sin señal) |

## 4. 🧭 Negocio

| Documento | Qué cubre |
|---|---|
| [negocio/portal-proveedores-ejemplos.md](negocio/portal-proveedores-ejemplos.md) | Ejemplos prácticos del Portal de Proveedores: casos de punta a punta que recorren todas las specs |
| [negocio/portal-proveedores-investigacion.md](negocio/portal-proveedores-investigacion.md) | Investigación del rubro: cómo trabajan proveedores, preventistas y tiendas |
| [negocio/ingresos-brutos.md](negocio/ingresos-brutos.md) | Ingresos Brutos en Argentina: regímenes, percepciones (ARBA y AGIP), padrón, factura electrónica e implicancias para la spec de percepciones |

## 5. 🧪 Testing

| Documento | Qué cubre |
|---|---|
| [TESTING.md](TESTING.md) | Panorama y comandos |
| [../testing/README.md](../testing/README.md) | Documentación de Vitest (guía, plan, informes) |
| [../e2e/journey/README.md](../e2e/journey/README.md) | Estado de las fases E2E 0 a 18 |

## 6. Otros

| Documento | Qué cubre |
|---|---|
| [email-templates/README.md](email-templates/README.md) | Plantillas de email de Supabase Auth (recuperar contraseña, invitaciones) |
| [archivo/README.md](archivo/README.md) | Documentos históricos y por qué se archivaron (incluye el borrador de origen del Portal de Proveedores y las specs viejas de Notas de Crédito y pestañas de ventas) |

---

## 🛠️ Mantener la documentación al día

1. **Funcionalidad nueva**: arranca con una spec en [Specs/](../Specs/README.md) (`spec.md` → `plan.md` → `task.md`). No se escriben specs en `docs/`.
2. **Al terminar una funcionalidad o corrección**: tachar el ítem del [ROADMAP](ROADMAP.md), pasarlo al [CHANGELOG](CHANGELOG.md) con la fecha y actualizar el documento del módulo.
3. **Al agregar o cambiar una ruta de API**: actualizar [API.md](API.md) y la tabla de API del módulo.
4. **Al cambiar el estado de un módulo o de los tests**: actualizar [ESTADO_ACTUAL.md](ESTADO_ACTUAL.md).
5. **Documento nuevo**: módulo → `modules/`, patrón transversal → `guias/`, conocimiento del negocio → `negocio/`. Nada de bitácoras: lo que pasó va al CHANGELOG.
6. **Si un documento queda viejo** y no vale la pena actualizarlo: moverlo a [archivo/](archivo/README.md) con una línea que explique por qué.
7. Fechas siempre completas (`05/12/2026`) y en hora Argentina.
