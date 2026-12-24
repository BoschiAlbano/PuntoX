# Módulo: Empleados, roles y auditoría

**Actualizado:** 2 de diciembre de 2026

Las personas que usan el sistema en un comercio: su ficha, su usuario de acceso, su rol (con permisos) y la bitácora de lo que se hace sobre ellos. Cómo funcionan los permisos está en [permisos.md](permisos.md); el login, en [autenticacion.md](autenticacion.md).

---

## 1. Empleados

### Alta (`POST /api/empleados`)
- **Nombre de usuario obligatorio y único en toda la plataforma** (se valida antes de crear la cuenta). Se ingresa con ese usuario, no con el email.
- **Email**: si el empleado no tiene uno, se genera uno interno `usuario@puntox.com` (`src/lib/auth/generateInternalEmail.ts`).
- **Modo de acceso** (`modoAcceso`):
  - `password` — el administrador define la contraseña (mínimo 8 caracteres).
  - `invitacion` — se envía un email de Supabase ("Te invitaron a PuntoX") y el empleado elige su contraseña en `/restablecer-contrasena?modo=invitacion`. No sirve con un email interno.
- **Límite del plan**: al llegar al máximo de usuarios responde 403 y el botón "Nuevo" muestra un candado (`assertDentroDeLimite`). Los usuarios incluyen al dueño.
- **Sucursales asignadas** y **foto** opcionales.
- Si falla la base después de crear la cuenta de Auth, la cuenta se borra (no quedan usuarios huérfanos).

### Otras operaciones
| Operación | Ruta | Notas |
|---|---|---|
| Editar datos y rol | `PUT /api/empleados` | Por `personaId`. Audita `EDITAR_USUARIO` y `CAMBIAR_ROL` |
| Suspender / reactivar | `PATCH /api/empleados` | `{ usuarioId, bloquear }`. También desbloquea a quien se bloqueó por intentos fallidos |
| Eliminar | `DELETE /api/empleados` | `personaId` en el body. Audita con nombre, mail e ids en el detalle (el registro ya no apunta a filas borradas) |
| Cambiar contraseña de otro | `PUT /api/empleados/cambiar-password` | Notifica al empleado. Audita `CAMBIAR_PASSWORD` |
| Reenviar invitación | `POST /api/empleados/reenviar-invitacion` | `{ usuarioId }`; si Supabase rechaza la reinvitación, manda un link de recuperación. Máx. 20 emails por hora por comercio |

### Dueño del comercio
`Tenant.UsuarioDuenoId` marca al dueño (insignia "Dueño" en la tabla). **Otros administradores no pueden** bloquearlo, cambiarle la contraseña, editarlo ni eliminarlo (`src/lib/tenant/dueno.ts`). Solo el superadmin transfiere la propiedad ("Hacer dueño", auditado como `TRANSFERIR_PROPIEDAD`).

## 2. Roles

- Un rol (`Perfiles`) tiene nombre, descripción, **tipo** (`ADMINISTRADOR` o `EMPLEADO`) y una lista de permisos (`PerfilPermiso`).
- `ADMINISTRADOR` tiene todos los permisos; `EMPLEADO`, los que se le marquen.
- **Permisos fiscales** (SPEC-FISC-003): el formulario del rol suma `comprobantes`, `facturacion` y `facturacion_supervision`, con su ayuda. **Los roles existentes no los reciben solos:** reprocesar, autorizar pendientes, recuperar, corregir un comprobante rechazado y el reproceso masivo piden ahora `comprobantes:set` (antes `ventas:set`), así que hay que marcarlo en el rol de quien lo necesite. Ver [facturacion-afip.md](facturacion-afip.md#6-permisos).
- **Módulos según el tipo de comercio** (SPEC-PROV-002): el formulario del rol muestra solo los módulos del tipo del comercio (tienda o proveedor) y `POST`/`PATCH /api/roles` responden 400 si llega una clave de un módulo de otro tipo; 17 módulos sirven a los dos tipos y el resto es de uno solo. Ver [permisos.md](permisos.md#5-permisos-por-tipo-de-comercio-spec-prov-002).
- Un administrador de comercio **no puede** crear ni cambiar un rol a tipo `SUPERADMIN`.
- No se puede eliminar un rol con usuarios asignados ni un rol del sistema.
- Al cambiar los permisos de un rol, los usuarios los reciben en su JWT (`POST /api/auth/sync-permissions` o el recálculo de `getAuthContext`).

## 3. Auditoría (`AuditoriaEmpleado`)

`registrarAuditoria()` (`src/lib/auditoria/registrarAuditoria.ts`) guarda actor, acción, severidad, entidades afectadas, detalle, valores anterior y nuevo, IP y user agent. Si falla, no corta la operación.

| Severidad | Acciones |
|---|---|
| CRITICAL | `ELIMINAR_USUARIO`, `ELIMINAR_ROL`, `RESET_TIENDA` |
| WARNING | `CAMBIAR_ROL`, `EDITAR_ROL`, `SUSPENDER_USUARIO`, `BLOQUEO_AUTOMATICO`, `INTENTO_FALLIDO_ROL_PRIVILEGIADO`, `TRANSFERIR_PROPIEDAD`, `CAMBIAR_CONFIG_SEGURIDAD`, `CAMBIAR_PASSWORD` |
| INFO | `CREAR_USUARIO`, `EDITAR_USUARIO`, `INVITAR_USUARIO`, `REENVIAR_INVITACION`, `ACEPTAR_INVITACION`, `REACTIVAR_USUARIO`, `CREAR_ROL` |

La auditoría solo se lee (`GET /api/auditoria-empleados`, permiso `auditoria:get`): la ruta POST que permitía cargar entradas a mano se eliminó.

## 4. API

| Ruta | Métodos | Acceso |
|---|---|---|
| `/api/empleados` | GET · POST · PUT · PATCH · DELETE | `empleados:get` / `empleados:set` (filtros `?q=`, `?rol=`, `?estado=`, `?sucursal=`) |
| `/api/empleados/cambiar-password` | PUT | `empleados:set` |
| `/api/empleados/reenviar-invitacion` | POST | `empleados:set` |
| `/api/roles` | GET · POST · PATCH · DELETE | `empleados:get` / `empleados:set` |
| `/api/auditoria-empleados` | GET | `auditoria:get` |

## 5. Pantallas y componentes

| Ruta | Componente |
|---|---|
| `/empleados` | `components/empleados/UsuariosCRUD.tsx` |
| `/empleados/new` y `/empleados/[id]` | `UsuarioForm.tsx`, `ChangePasswordModal.tsx` |
| `/empleados/roles`, `/empleados/roles/nuevo`, `/empleados/roles/[id]` | `RolesCRUD.tsx`, `RolForm.tsx` |
| `/empleados/auditoria` | `AuditoriasCRUD.tsx` (formato en `app/(dashboard)/empleados/auditoria-utils.ts`) |

Hooks: `useEmpleados`, `useRoles`, `useUsuario`. Adaptador: `src/lib/adapters/empleado.adapter.ts`.

## 6. Tests

- **Unitarios**: `src/app/api/{empleados,empleados/cambiar-password,empleados/reenviar-invitacion,roles,auditoria-empleados}/route.test.ts`, `src/components/empleados/*.test.tsx`, `src/lib/empleados/invitacion.test.ts`, `src/lib/tenant/dueno.test.ts`, `src/lib/auditoria/registrarAuditoria.test.ts`, `auditoria-utils.test.ts`, `src/test/validation/{roles,usuario}-validation.test.ts`.
- **E2E**: Fase 10 — `e2e/journey/09-empleados-roles.spec.ts` (rol con permisos, alta de empleado, cambio de contraseña, auditoría, eliminar empleado y rol; el 10.18 comprueba que el editor de roles de una tienda ofrece los 16 módulos de siempre y ninguno de proveedor).
