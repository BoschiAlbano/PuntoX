# 📚 Documentación — PuntoX

**Actualizado:** 2 de diciembre de 2026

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
| 🧪 [TESTING.md](TESTING.md) | Vitest + las 14 fases E2E de Playwright: estado y cómo correrlas |
| 🤖 [AGENTS.md](../AGENTS.md) | Convenciones obligatorias para escribir código (personas y agentes de IA) |
| 🎨 [DESIGN.md](../DESIGN.md) | Sistema de diseño Kinetic Retail Ops (colores, tipografía, componentes) |

---

## 📂 Carpetas

```
docs/
├── modules/          📦 Un documento por módulo de negocio (ventas, caja, clientes, ...)
├── productos/        🏷️ Catálogo, stock por sucursal e imágenes
├── multi-sucursal/   🏢 Sucursal activa, asignación y aislamiento
├── saas/             💎 Planes, suscripción y panel del superadmin
├── features/         🚀 Specs de funcionalidades (incluido el Portal de Proveedores)
├── ui/               🎨 GenericCrud/GenericTable, modales, tablas HeroUI
├── optimizaciones/   ⚡ React Query, caching de auth y permisos
├── email-templates/  📧 Plantillas de Supabase Auth
└── archivo/          🗄️ Documentos históricos que ya no reflejan el código
testing/              🧪 Documentación de los tests unitarios (en la raíz del repo)
e2e/journey/          🎭 Estado y checklists de las 14 fases E2E (en la raíz del repo)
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
| 👔 Empleados, roles y auditoría | [modules/empleados-roles.md](modules/empleados-roles.md) |
| 🛡️ Permisos | [modules/permisos.md](modules/permisos.md) |
| 🔐 Autenticación y sesiones | [modules/autenticacion.md](modules/autenticacion.md) |
| ⚙️ Configuración del comercio | [modules/configuracion.md](modules/configuracion.md) |
| 📊 Dashboard y analíticas | [modules/analiticas.md](modules/analiticas.md) |

## 2. 🏷️ Catálogo y stock ([índice](productos/README.md))

| Documento | Qué cubre |
|---|---|
| [productos/stock-por-sucursal.md](productos/stock-por-sucursal.md) | Artículo compartido, cantidad por sucursal (`ArticuloStock`) |
| [productos/cache-imagenes-plan.md](productos/cache-imagenes-plan.md) | Fotos por código de barras compartidas entre comercios |
| [productos/optimizacion-imagenes.md](productos/optimizacion-imagenes.md) | WebP en el navegador antes de subir a Supabase Storage |

## 3. 🏢 Multi-sucursal

[multi-sucursal/README.md](multi-sucursal/README.md) — qué es de cada sucursal, sucursal activa (`x-sucursal-id`), administración y límites del plan.

## 4. 💎 SaaS ([índice](saas/README.md))

| Documento | Qué cubre |
|---|---|
| [saas/planes-saas.md](saas/planes-saas.md) | Planes Básico / Intermedio / Pro y sus límites |
| [saas/planes-saas-implementacion.md](saas/planes-saas-implementacion.md) | Implementación del enforcement (completa) |
| [saas/avisos-vencimiento.md](saas/avisos-vencimiento.md) | Avisos, gracia y bloqueo de la suscripción |

## 5. 🚀 Features ([índice](features/README.md))

| Documento | Estado |
|---|---|
| [../Specs/datos-impresion-comprobante/spec.md](../Specs/datos-impresion-comprobante/spec.md) | 🟢 Implementada (03/12/2026) — foto de los datos del comprobante al emitir (SDD: spec, plan y tareas en [Specs/](../Specs/README.md)) |
| [../Specs/link-compartir-comprobante/spec.md](../Specs/link-compartir-comprobante/spec.md) | 🟢 Implementada (03/12/2026) — link para compartir el comprobante y factura A4 en PDF |
| [../Specs/instalar-app-pwa/spec.md](../Specs/instalar-app-pwa/spec.md) | 🟢 Implementada (05/12/2026) — cartel para instalar la app (PWA) en el login y el dashboard |
| [../Specs/portal-proveedores/README.md](../Specs/portal-proveedores/README.md) | 🟡 Specs en escritura (24, por etapas) — **próxima funcionalidad** |
| [features/portal-proveedores-marketplace.md](features/portal-proveedores-marketplace.md) | 📝 Borrador de origen de las specs del Portal de Proveedores |
| [features/notificaciones.md](features/notificaciones.md) | 🟢 Notificaciones in-app y emails |
| [features/nota-credito-afip.md](features/nota-credito-afip.md) | 🟢 Spec original de las Notas de Crédito |
| [features/ventas-busqueda-tabs.md](features/ventas-busqueda-tabs.md) | 🟢 Pestañas Carrito / Buscar en ventas |

## 6. 🎨 UI ([índice](ui/README.md))

| Documento | Qué cubre |
|---|---|
| [ui/crud-tablas-genericas.md](ui/crud-tablas-genericas.md) | `GenericCrud` + `GenericTable`: exportación, acciones masivas, paginación |
| [ui/formato-crud.md](ui/formato-crud.md) | Modales, formularios y colores de los CRUD |
| [ui/consistencia-formato-paginas.md](ui/consistencia-formato-paginas.md) | Estructura de las páginas del panel |
| [ui/heroui-table-overrides.md](ui/heroui-table-overrides.md) | Clases y slots de la tabla de HeroUI |
| [ui/configuracion-colores-hero-ui.md](ui/configuracion-colores-hero-ui.md) | Tokens de HeroUI para claro y oscuro |
| [ui/seleccion-masiva-cross-page.md](ui/seleccion-masiva-cross-page.md) | Selección masiva y su reinicio al filtrar o paginar |
| [ui/ux-improvements.md](ui/ux-improvements.md) | Bitácora de mejoras de UX |

## 7. ⚡ Rendimiento ([índice](optimizaciones/README.md))

[optimizaciones/peticiones-http.md](optimizaciones/peticiones-http.md) · [optimizaciones/auth-optimizacion.md](optimizaciones/auth-optimizacion.md) · [optimizaciones/auth-resumen.md](optimizaciones/auth-resumen.md) · [optimizaciones/permisos-rendimiento.md](optimizaciones/permisos-rendimiento.md) · [optimizaciones/optimizaciones-generales.md](optimizaciones/optimizaciones-generales.md)

## 8. 🧪 Testing

| Documento | Qué cubre |
|---|---|
| [TESTING.md](TESTING.md) | Panorama y comandos |
| [../testing/README.md](../testing/README.md) | Documentación de Vitest (guía, plan, informes) |
| [../e2e/journey/README.md](../e2e/journey/README.md) | Estado de las 14 fases E2E |

## 9. Otros

| Documento | Qué cubre |
|---|---|
| [SEO-GUIA.md](SEO-GUIA.md) | Metadata, imagen para compartir, robots, sitemap y pendientes de la landing |
| [email-templates/README.md](email-templates/README.md) | Plantillas de email de Supabase Auth (recuperar contraseña, invitaciones) |
| [archivo/README.md](archivo/README.md) | Documentos históricos y por qué se archivaron |

---

## 🛠️ Mantener la documentación al día

1. **Al terminar una funcionalidad o corrección**: tachar el ítem del [ROADMAP](ROADMAP.md), pasarlo al [CHANGELOG](CHANGELOG.md) con la fecha y actualizar el documento del módulo.
2. **Al agregar o cambiar una ruta de API**: actualizar [API.md](API.md) y la tabla de API del módulo.
3. **Al cambiar el estado de un módulo o de los tests**: actualizar [ESTADO_ACTUAL.md](ESTADO_ACTUAL.md).
4. **Si un documento queda viejo** y no vale la pena actualizarlo: moverlo a [archivo/](archivo/README.md) con una línea que explique por qué.
5. Fechas siempre completas (`02/12/2026`) y en hora Argentina.
