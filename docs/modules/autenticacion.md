# Módulo: Autenticación y sesiones

**Actualizado:** 5 de diciembre de 2026

Cómo entra un usuario, cómo se mantiene y se cierra su sesión, el 2FA y la recuperación de la cuenta. Qué puede hacer una vez adentro está en [permisos.md](permisos.md); el panorama de seguridad, en [SECURITY.md](../SECURITY.md).

---

## 1. Resumen

- **Identidad**: Supabase Auth (email + contraseña). El usuario **ingresa con su nombre de usuario**, nunca con el email.
- **Datos de la app**: la tabla `Usuario` (con `AuthUserId`) vincula la cuenta de Supabase con el comercio, el empleado, el rol y las sucursales.
- **Comercio**: `app_metadata.tenantId` (el usuario no lo puede editar).
- **Superadmin**: usuario con un rol (`Perfiles`) de tipo `SUPERADMIN`.

## 2. Login (`POST /api/auth/login`)

`components/auth/CredentialsForm.tsx` manda usuario y contraseña al servidor y guarda la sesión que vuelve con `supabase.auth.setSession(...)`. En el servidor:

1. **Límites**: 20 intentos por minuto por IP y 10 cada 15 minutos por usuario (este se reinicia con un login correcto). Al superarlos responde 429 y el formulario muestra una cuenta regresiva.
2. Busca el `Usuario` por nombre y obtiene el email desde Supabase (`admin.getUserById`): **el email nunca llega al navegador**.
3. Valida con `signInWithPassword` y le pasa la IP real a Supabase en `Sb-Forwarded-For`.
4. **Contraseña incorrecta** → suma un intento fallido (`src/lib/auth/intentosFallidos.ts`) y, al llegar al umbral del comercio (`Configuracion.BloquearTrasIntentos`, 5 por defecto), bloquea la cuenta y avisa a los administradores. Administradores y superadmins no se bloquean solos.
5. **Cuenta bloqueada** con la contraseña correcta → revoca la sesión recién creada y responde 403. El bloqueo dura hasta que un administrador lo levanta (Empleados › Suspender/activar).
6. **Suscripción bloqueada** → rechaza el login con el botón "Renovar por WhatsApp".
7. Si todo está bien, reinicia el contador de intentos y devuelve los tokens.

Usuario inexistente y contraseña incorrecta responden igual (401), sin revelar si la cuenta existe.

Después del login el formulario sigue con el **2FA** (si corresponde), el **dispositivo de confianza** y el **registro de la sesión**.

### Usuarios con email interno
Si un empleado no tiene email, se le genera `usuario@puntox.com` (`generateInternalEmail.ts`). Esos usuarios no pueden recuperar la contraseña por email: se la cambia un administrador.

## 3. Doble factor (2FA)

- **TOTP** con Supabase MFA (`supabase.auth.mfa.enroll / challenge / verify`), configurado en `components/auth/MfaSetup.tsx` con Google Authenticator u otra app.
- **Forzar 2FA** por comercio (`Configuracion.Forzar2FA`): `components/auth/ProtectRoute.tsx` exige el nivel AAL2 y manda a configurar el 2FA a quien no lo tenga.
- **Dispositivos de confianza** (`DispositivoConfiable`): permiten saltear el 2FA en ese navegador (`/api/auth/trusted-device/verify`); se administran en Configuración › Seguridad.
- Al activar o desactivar el 2FA, `POST /api/auth/mfa-evento` verifica el estado real en Supabase y notifica (al usuario; si se desactiva, también a los administradores).
- **No hay códigos de respaldo**: el modelo `Codigo2FA` existe en el schema pero no se usa.

## 4. Sesiones

| Qué | Cómo |
|---|---|
| Registro | `POST /api/auth/registrar-sesion` crea una `SesionActiva` (dispositivo, IP, ubicación, user agent) ligada al `session_id` de Supabase |
| Heartbeat | `sessionProvider.tsx` consulta `GET /api/auth/session-status` cada 30 s: si la sesión se cerró en otro lado o la suscripción se bloqueó, cierra la sesión local o manda a `/suscripcion-vencida` |
| Cerrar sesión | Cierra **solo este dispositivo** (`DELETE /api/auth/registrar-sesion`) |
| Cerrar las demás | `POST /api/configuracion/seguridad/sesiones/cerrar-otras`; si no identifica la sesión actual responde 409 y no cierra nada |
| Vencimiento | Con `Configuracion.ExpirarSesiones30Dias`, el cron `cleanup-sesiones` cierra las sesiones sin actividad por más de `DiasExpiracionSesion` días |
| Dispositivo nuevo | Si el comercio activó `AlertarNuevoDispositivo`, notificación in-app al usuario cuando entra desde un navegador nunca usado (el primer login no cuenta) |
| En la API | `getAuthContext` rechaza con 401 una sesión marcada como inactiva |

## 5. Recuperar contraseña e invitaciones

Ambos usan plantillas de Supabase enviadas por el SMTP de Resend ([email-templates/](../email-templates/README.md)) y la ruta propia `/auth/confirm`, que valida el token con `verifyOtp` (funciona aunque el email se abra en otro dispositivo).

| Flujo | Recorrido |
|---|---|
| "¿Olvidaste tu contraseña?" | `/recuperar-contrasena` → `POST /api/auth/recuperar-contrasena` (5/h por IP, 3/h por usuario; misma respuesta exista o no) → email → `/auth/confirm?type=recovery` → `/restablecer-contrasena` (pide 2FA si está activo y cierra todas las sesiones) |
| Invitación de empleado | Alta con "Invitar por email" o "Reenviar invitación" → email → `/auth/confirm?type=invite` → `/restablecer-contrasena?modo=invitacion` ("Creá tu contraseña") → login con el usuario precargado |
| Alta de comercio | El superadmin crea el comercio "por invitación" (por defecto) y el dueño elige su contraseña por el mismo flujo |

El registro público de Supabase está desactivado: no hay alta de cuentas por fuera de estos flujos.

## 6. Páginas protegidas

`src/proxy.ts` (el antiguo `middleware.ts`, renombrado en Next 16) verifica la cookie de sesión de Supabase en cada página y manda a `/signin` si no hay sesión. Deja pasar la landing, el login, la recuperación de contraseña, `/auth/confirm`, `/api` (cada ruta se protege sola) y los archivos de SEO.

## 7. Cartel para instalar la app

Spec [SPEC-PWA-001](../../Specs/instalar-app-pwa/spec.md). En `/signin` (y en `/dashboard`) un cartel ofrece instalar PuntoX como app (`src/components/pwa/InstalarAppAviso.tsx`).

- **Cuándo aparece**: 3 s después de cargar (en el login y en el dashboard), solo desde el navegador (no si ya se abrió como app instalada) y solo si el navegador avisa que se puede instalar (Chrome, Edge y similares, con "Instalar") o es Safari de iPhone o iPad (con las instrucciones de "Agregar a inicio"). En Firefox, Safari de Mac y navegadores dentro de otras apps no aparece.
- **Se recuerda la respuesta en el navegador**: "No, gracias", la cruz o cancelar el diálogo guardan "rechazada" y no vuelve más; instalar guarda "instalada". Va en el `localStorage` (`puntox_pwa_instalacion`), no en la base: vale para todos los usuarios de esa computadora o celular. Si no se toca nada, vuelve a ofrecerse la próxima vez.
- **Dónde va**: siempre arriba, en celular y en computadora (desde `md`, en la esquina superior derecha; en el dashboard, debajo del encabezado). Es compacto y entra con un deslizamiento suave de arriba hacia abajo. No es un modal ni toma el foco: el login se completa con el cartel visible.
- **Sin service worker**: confirmado en Android y en la computadora, donde instala igual. Falta probar en iPhone.
- **La app instalada** abre en `/dashboard` (`start_url` del manifest): con sesión entra al panel y sin sesión, al login.

## 8. Crear un superadmin

No hay pantalla: se asigna en la base un rol (`Perfiles`) con `Tipo = SUPERADMIN` al usuario (`PerfilUsuario`). Un administrador de comercio no puede crear ni editar roles de ese tipo.

## 9. Archivos clave

| Archivo | Qué hace |
|---|---|
| `src/app/api/auth/login/route.ts` | Login del lado del servidor |
| `src/components/auth/CredentialsForm.tsx` | Formulario de login, 2FA y dispositivo de confianza |
| `src/components/auth/sessionProvider.tsx` | Sesión en el cliente, header `x-sucursal-id`, registro y heartbeat |
| `src/components/auth/ProtectRoute.tsx` | 2FA forzado y acceso por permisos a cada página |
| `src/lib/auth/getAuthUser.ts` | `getAuthContext` para la API |
| `src/lib/auth/intentosFallidos.ts` | Intentos fallidos y bloqueo |
| `src/lib/notificaciones/seguridad.ts` | Notificaciones de seguridad |
| `src/app/auth/confirm/route.ts` | Validación de links de email |
| `src/components/pwa/InstalarAppAviso.tsx` | Cartel para instalar la app |
| `src/hooks/useInstalacionPwa.ts`, `src/lib/pwa/` | Estado del cartel, captura temprana del evento y reglas de cuándo mostrarlo |

## 10. Tests

`src/app/api/auth/**/route.test.ts` (login, me, mfa-evento, recuperar-contrasena, registrar-sesion, session-status, sync-permissions), `src/lib/auth/*.test.ts`, `src/components/auth/CredentialsForm*.test.ts(x)`, `src/app/auth/confirm/route.test.ts`, `src/lib/notificaciones/seguridad.test.ts`, `src/lib/rateLimit.test.ts`. `src/lib/pwa/*.test.ts`, `src/hooks/useInstalacionPwa.test.ts`, `src/components/pwa/InstalarAppAviso.test.tsx`. E2E: Fase 1 — `e2e/auth/login-completo.spec.ts`; cartel de instalación — `e2e/pwa/cartel-instalar.spec.ts`.
