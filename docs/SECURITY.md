# 🔒 Seguridad — PuntoX

**Actualizado:** 2 de diciembre de 2026

Qué protege hoy al sistema, dónde está cada control en el código y qué queda pendiente. El historial de cada corrección está en [CHANGELOG.md](CHANGELOG.md); la versión anterior de este documento, en [archivo/SECURITY_ENERO_2026.md](archivo/SECURITY_ENERO_2026.md).

---

## 1. Controles vigentes

### Aislamiento entre comercios
- El comercio sale **solo** de la sesión (`app_metadata.tenantId`), nunca del body, la URL ni de `user_metadata` (editable por el usuario). Sin fallbacks del tipo `tenantId || 1`.
- Los ids de otras tablas que llegan en el body (cliente, rol, marca, rubro, unidad, lista de precios, componentes de combo) se validan contra el comercio con `src/lib/tenant/pertenencia.ts`.
- El header `x-sucursal-id` se valida en `getAuthContext`: un administrador solo puede usar sucursales de su comercio y un empleado solo las asignadas.

### Autenticación
- **Login del lado del servidor** (`POST /api/auth/login`): resuelve el usuario sin exponer el email, aplica el bloqueo por intentos fallidos (`src/lib/auth/intentosFallidos.ts`) y le pasa la IP real a Supabase en `Sb-Forwarded-For`.
- **Bloqueo por intentos**: después de N intentos (configurable por comercio, 5 por defecto) la cuenta queda bloqueada hasta que un administrador la desbloquea. No hay desbloqueo automático (decidido el 27/11/2026).
- **2FA (TOTP)** con Supabase MFA y dispositivos de confianza; el comercio puede forzarlo (`ProtectRoute` exige AAL2). No hay códigos de respaldo (el modelo `Codigo2FA` no se usa).
- **Sesiones activas** registradas por dispositivo: se pueden cerrar a distancia y la sesión cerrada deja de valer en la API (`getAuthContext` responde 401).
- **Aviso de dispositivo nuevo** (in-app), activable por comercio.
- **Recuperar contraseña** e **invitaciones** por email con token verificado en `/auth/confirm` (`verifyOtp`). Al restablecer, se piden 2FA si está activo y se cierran todas las sesiones.
- **Registro público de Supabase desactivado** (`disable_signup: true`): las cuentas se crean solo por invitación o desde el panel del superadmin.

### Autorización
- Permisos de tres niveles por módulo (`modulo:page|get|set`) verificados en cada handler con `getAuthContext({ req, permission })`.
- Rutas `/api/admin/*` y panel `/admin`: solo superadmin. Un administrador de comercio no puede crear ni editar roles de tipo `SUPERADMIN`.
- **Dueño del comercio**: otros administradores no pueden bloquearlo, cambiarle la contraseña, editarlo ni eliminarlo (`src/lib/tenant/dueno.ts`).
- `src/app/api/permisos-rutas.test.ts` fija el permiso de cada ruta corregida en la revisión del 27/11/2026.

### Límites de pedidos (`src/lib/rateLimit.ts`, tabla `RateLimit`)

IP y usuario se guardan hasheados. Al superar un límite la API responde **429** con `Retry-After`.

| Regla | Límite |
|---|---|
| Login por IP | 20 por minuto |
| Login por usuario | 10 cada 15 min (se reinicia con un login correcto) |
| Recuperar contraseña por IP / por usuario | 5 por hora / 3 por hora |
| Escrituras con sesión (POST/PUT/PATCH/DELETE) | 120 por minuto por usuario |
| Invitaciones por email | 20 por hora por comercio |
| Búsqueda de fotos (OpenFoodFacts) | 30 por minuto por usuario |
| ARCA | 30 por minuto por comercio; reproceso en lote 5 cada 5 min |
| Link público de un comprobante (`/c/[token]` y su PDF) | 30 por minuto por IP, entre los dos |

### Link público de un comprobante ([SPEC-COMP-002](../Specs/link-compartir-comprobante/spec.md))
- `/c/<código>` y `/api/publico/comprobantes/[token]/pdf` no piden sesión ni usan `getAuthContext`: el comercio sale del link (`EnlaceComprobante.Token` → `TenantId`) y todas las lecturas filtran por él. `/c/` está en `publicPaths` del proxy.
- El código es `crypto.randomBytes(16)` en base64url (128 bits): no se puede adivinar y nunca lleva el Id ni el número.
- Link inexistente, anulado o de un comprobante dado de baja: el mismo 404 ("Este link no está disponible"), sin decir si existió.
- `noindex` en la página y `X-Robots-Tag: noindex` en el PDF. La `Referrer-Policy` (`origin-when-cross-origin`) no deja salir el código hacia otros sitios.
- No se guarda la IP de quien lo abre; solo la cantidad de aperturas y la última.
- El link expone el nombre y el documento del cliente a quien lo tenga: el comercio lo puede anular desde el detalle.
- El servidor solo baja el logo del PDF desde el Storage de Supabase del proyecto (`https`, 2 MB, 3 s), para no hacer pedidos a sitios cargados en la configuración.
- El link sigue andando aunque la suscripción del comercio venza o se bloquee.

### Suscripción
- Vencida hace más de 7 días o desactivada → bloqueo total: la API responde 403 `SUSCRIPCION_BLOQUEADA` y el login lo rechaza. El superadmin nunca se bloquea.

### Datos sensibles
- Certificado y clave de ARCA cifrados con **AES-256-GCM** (`src/lib/services/crypto.service.ts`).
- Sin `console.log` con datos de clientes o comprobantes en el servidor (se quitaron los de ARCA); quedan solo los resúmenes de los crons y los `console.error` de fallas.
- `.env` fuera del repositorio (ver §3).

### Datos de tarjeta ([SPEC-PAGO-001](../Specs/gestion-medios-pago/spec.md))

- El sistema no pide, no guarda ni devuelve números de tarjeta, CVV ni PIN. De un pago guarda crédito o débito, una etiqueta, cuotas y cupón.
- El cupón y los nombres de tarjetas y plataformas rechazan un texto que parezca un número de tarjeta, y el mensaje no lo repite (`contieneNumeroDeTarjeta`).
- La columna `FormaPago_Tarjeta.NumeroTarjeta` sigue en la base pero nada la escribe ni la lee. Para consultar el detalle se usa `DETALLE_TARJETA`; un test falla si algún archivo de `src` la nombra. Qué falta: SEC-TARJETA-01 en el [ROADMAP](ROADMAP.md).

### Cabeceras HTTP (`next.config.ts`)
`Strict-Transport-Security`, `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: origin-when-cross-origin`.

### CSRF
No hay tokens CSRF. La API se usa con `fetch` + JSON y la cookie de sesión de Supabase. El modelo `TokenCsrf` existe en el schema pero **no se usa** (la guía vieja está en [archivo/CSRF_IMPLEMENTATION.md](archivo/CSRF_IMPLEMENTATION.md)).

---

## 2. Reglas al escribir código

1. Todo handler nuevo empieza con `getAuthContext({ req, permission })`. Sin `permission` solo si cualquier usuario con sesión puede usarlo, y dejarlo explícito en un comentario.
2. Filtrar **siempre** por `TenantId` (y por `SucursalId` cuando el dato es de una sucursal).
3. Validar el body con Zod y verificar la pertenencia de los ids que vengan en él.
4. Errores con `handleError(error)`: nunca devolver el stack ni el error crudo de Prisma.
5. No loguear datos personales ni respuestas completas de servicios externos.
6. Agregar la ruta a `permisos-rutas.test.ts` si es sensible.

---

## 3. Incidente del 26/11/2026

El `.env` con credenciales reales estuvo en el repositorio público desde el 08/12/2025.

**Hecho:**
- Credenciales rotadas (contraseña de la base, claves de Supabase con las *legacy* desactivadas, `CRON_SECRET`) y `.env` fuera del repo.
- Revisión de la base: se borraron una tabla de sondeo (`hermes_probe_1a3f99ad`) y un usuario de Auth de Burp Collaborator (`oastify.com`). Sin roles, funciones, triggers ni esquemas ajenos. La API REST pública de Supabase no expone tablas.
- Eliminadas las rutas públicas peligrosas: `POST /api/auth/register`, `get-email-by-username`, `registrar-intento-fallido`, `POST /api/auditoria-empleados` y `/api/test`.

**Pendiente** (decisiones del dueño del producto):
- [ ] Pedir a los usuarios que cambien su contraseña (los hashes pudieron copiarse).
- [ ] Evaluar el aviso a los titulares de datos (Ley 25.326) si la base contiene datos reales de clientes.

---

## 4. Pendientes y mejoras

- [ ] Monitoreo de errores (Sentry) y logging estructurado.
- [ ] Decidir qué hacer con los modelos sin uso `TokenCsrf` y `Codigo2FA`: borrarlos en una migración o implementar CSRF y códigos de respaldo del 2FA.
- [ ] Revisar `X-XSS-Protection` en `next.config.ts`: los navegadores actuales lo ignoran; la protección real sería una `Content-Security-Policy`.
