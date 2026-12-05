# 💎 Modelo SaaS y Planes de Suscripción — PuntoX

**Actualizado:** 2 de diciembre de 2026

Planes de suscripción, límites de uso, vencimiento de la suscripción y panel del superadmin.

---

## Documentos

| Documento | Descripción |
|---|---|
| 📜 [planes-saas.md](saas-planes.md) | Definición de los planes (Básico, Intermedio, Pro e Ilimitado interno) y qué cuenta para cada límite |
| 🛠️ [planes-saas-implementacion.md](../archivo/saas-planes-implementacion.md) | Implementación del enforcement (completa) y bitácora |
| ⏰ [avisos-vencimiento.md](saas-avisos-vencimiento.md) | Avisos, 7 días de gracia y bloqueo al vencer o desactivar |

---

## Tiers de Suscripción

| Plan | Precio (ejemplo) | Sucursales | Usuarios | Artículos | ARCA | Para quién |
|---|---|---|---|---|---|---|
| Plan Básico | $25.000 | 1 | 3 | 1.000 | ✅ | Negocio chico, una sucursal |
| Plan Intermedio | $40.000 | 1 | 8 | 5.000 | ✅ | Negocio más grande, una sucursal |
| Plan Pro | $60.000 | Sin límite | Sin límite | Sin límite | ✅ | Varias sucursales |
| Plan Ilimitado | $0 | Sin límite | Sin límite | Sin límite | ✅ | Uso interno (administración) |

Precios de ejemplo (vigente desde 27/11/2026). Los usuarios incluyen al dueño o administrador.

---

## Enforcement en Código

- **Definición de Tipos**: `src/lib/planes/features.ts`
- **Servidor** (`src/lib/planes/features.ts`):
  - `assertDentroDeLimite(tenantId, "sucursales" | "usuarios" | "articulos")` — 403 al superar el límite (POST de sucursales, empleados y productos/combos).
  - `notificarSiAlcanzoLimite(...)` — aviso in-app a los administradores al llegar al máximo.
  - `planIncluyeAFIP(tenantId)` — emisión y reproceso de comprobantes ARCA.
  - `parsePlanFeatures` / `serializarPlanFeatures` — JSON de `PlanSaaS.Caracteristicas`.
- **Cliente**: `usePlanFeatures()` (`puedeCrearSucursal`, `puedeCrearUsuario`, `puedeCrearArticulo`, `tieneAFIP`) para desactivar botones.
- **Validación de planes**: `src/lib/validations/planSaas.schema.ts` (Zod) en `/api/admin/planes`.
- **Endpoints de SuperAdmin**: `/admin/planes` y `/admin/tenants/[id]` para asignación y control de vencimiento (`FechaVencimiento`).
- Las sucursales **inactivas** no cuentan para el límite; reactivar una sí lo controla (01/12/2026).

---

## Suscripción

`Tenant.FechaVencimiento` y `Tenant.EstaActivo` (reglas en `src/lib/suscripcion/vencimiento.ts`):

- Avisos por email, notificación y banner a 7 días, 1 día y al vencer, con botón "Renovar por WhatsApp".
- **7 días de gracia** después de vencer; al **día 8, bloqueo total** (API 403 `SUSCRIPCION_BLOQUEADA`, login rechazado, `/suscripcion-vencida`).
- Desactivar el comercio (`EstaActivo = false`) también bloquea.
- Renovar suma 30 días. Los pagos se arreglan por fuera (sin pasarela).

Detalle en [avisos-vencimiento.md](saas-avisos-vencimiento.md).

---

## Panel del superadmin (`/admin`)

| Pantalla | Qué hace |
|---|---|
| `/admin/dashboard` | Resumen de la plataforma |
| `/admin/tenants` | Comercios: plan, vencimiento, renovar, activar/desactivar, eliminar |
| `/admin/tenants/new` | Alta de comercio (por invitación al dueño, por defecto) — server action `src/app/actions/register-tenant.ts` |
| `/admin/tenants/[id]` | Detalle: usuarios (contraseña, bloqueo, "Hacer dueño"), renovación y **reset de tienda** (zona de peligro) |
| `/admin/planes` | Planes y límites con campos validados |
| `/admin/auditoria` | Auditoría de la plataforma |
| `/admin/imagenes-cache` | Cache compartido de fotos por código de barras |
| `/admin/configuracion` | Perfil y preferencias de venta de la plataforma |

**Reset de tienda** (`src/lib/tenant/reset.ts`): borra todos los movimientos (comprobantes, facturas electrónicas, cajas, gastos, cheques, cuentas corrientes, bajas, numeración) en una sola transacción y deja el stock en cero; conserva productos, clientes, proveedores, empleados, sucursales y configuración. Hay que confirmar con el nombre exacto del comercio; tiene modo `simular` (`GET .../reset`), se audita como `RESET_TIENDA` y avisa a los administradores del comercio.

Todas las rutas `/api/admin/*` son solo para superadmin ([API.md](../API.md#panel-del-superadmin-apiadmin)).
