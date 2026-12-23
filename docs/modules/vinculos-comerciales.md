# Módulo: vínculos comerciales entre proveedor y tienda

> **Spec:** [SPEC-PROV-003](../../Specs/portal-proveedores/vinculos-comerciales/spec.md) (v1.2.2), cerrada el 15/12/2026. Es la spec 6 del [Portal de Proveedores](../../Specs/portal-proveedores/README.md).

Un **proveedor** y una **tienda** (dos comercios de PuntoX, ver [portal-proveedor.md](portal-proveedor.md)) quedan **vinculados**: la tienda es un cliente del proveedor y el proveedor es un proveedor de la tienda, cada uno en su propio sistema. Sobre el vínculo se apoyan el catálogo para clientes ([publicaciones-proveedor.md](publicaciones-proveedor.md), spec 7) y los pedidos ([pedidos-b2b.md](pedidos-b2b.md), spec 8). Hay dos caminos:

1. **Invitación del proveedor:** desde la ficha de un cliente con CUIT, el proveedor genera un link y lo manda por WhatsApp, email o copiado. La tienda lo abre, elige la sucursal que recibe y acepta.
2. **Solicitud de la tienda:** la tienda busca al proveedor por CUIT exacto y le pide ser cliente; el proveedor la aprueba (asociando un cliente que ya tiene o creando uno) o la rechaza.

## 1. Reglas de negocio

1. **Un vínculo por par** de proveedor y tienda, y **un cliente por vínculo** (`@@unique` del par y `PersonaClienteId @unique`). Asociar un cliente que ya está en otro vínculo responde 409 (R3).
2. **Estados** (D2): `PENDIENTE` → `APROBADO` o `RECHAZADO`; `APROBADO` → `SUSPENDIDO` o `BLOQUEADO` (el proveedor, con motivo); `SUSPENDIDO` o `BLOQUEADO` → `APROBADO` (reactivar, el proveedor). La tienda pasa a `CANCELADO` una solicitud pendiente o un vínculo aprobado o suspendido. Desde `RECHAZADO` o `CANCELADO`, una solicitud o invitación nueva reutiliza la misma fila. Cualquier otra transición: 409 con el estado actual (R7). Las reglas viven en `transicion()` de `src/lib/vinculos/estados.ts`.
3. **El estado solo frena lo nuevo** (R11, `VINC-3`): `puedePedir(estado)` devuelve `SI` (aprobado), `REVISION` (suspendido) o `NO`. La usan los pedidos (spec 8, cerrada el 16/12/2026): con `SI` el pedido reserva al enviarse, con `REVISION` entra en revisión con el motivo `VINCULO_SUSPENDIDO` (la página del proveedor lo dice: "Podés ver el catálogo y pedir: tus pedidos van a revisión del proveedor antes de reservar") y con `NO` la tienda no puede pedir (409); la spec 12 también la va a usar. Cambiar el vínculo no cambia los pedidos ya enviados. Lo ya facturado sigue su camino con cualquier estado.
4. **Invitación** (D3, R5): token de 16 bytes al azar (`generarTokenPublico()`, el mismo generador que los links de comprobantes), **un solo uso**, vence a los **30 días**, se puede revocar; generar una nueva revoca las vigentes del mismo cliente. Solo para clientes con **CUIT válido** y sin vínculo aprobado, suspendido o bloqueado.
5. **Aceptar** (D4, D16): si el CUIT de la tienda coincide con el del cliente invitado, el vínculo queda `APROBADO` con ese cliente; si no, `PENDIENTE` (origen `INVITACION`) para que el proveedor decida. Si la tienda ya está vinculada con ese proveedor (por otro cliente), 409 "Ya estás vinculado con este proveedor" y la invitación no se usa. La invitación se marca usada con un `updateMany` condicional (`UsadaEn IS NULL`, no revocada, no vencida): dos aceptaciones simultáneas crean un solo vínculo.
6. **CUIT** (R6, D14): se comparan solo los dígitos. Un CUIT que no pasa el dígito verificador, o el `00000000000` con el que nace todo comercio, cuenta como **sin CUIT**: la búsqueda no encuentra a ese proveedor y la tienda sin CUIT no puede solicitar ni aceptar ("Cargá el CUIT de tu comercio en Configuración para vincularte con proveedores"). La regla está en `src/lib/vinculos/cuit.ts` (sin dependencias de Node: la usan servidor y navegador). **No usar `esCuitValido` directo:** da por bueno el CUIT de once ceros.
7. **Cada uno escribe en su casa** (R2): el proveedor crea o modifica su cliente; la tienda crea o asocia su `Proveedor` local. Los dos escriben `VinculoComercial`. La única escritura cruzada son las notificaciones (D11).
8. **Qué ve cada uno** (D10, R9): el proveedor ve de la tienda sus datos fiscales y de contacto y la sucursal de entrega; la tienda ve del proveedor su perfil público (razón social, fantasía, logo, localidad y descripción). Todo sale de los lectores de `src/lib/vinculos/perfiles.ts`, con las claves fijadas por test. La página pública solo muestra nombre, logo y vigencia: **nada del cliente invitado**.
9. **Datos que faltan** (D7, D8, D13): si al crear el cliente (proveedor) o el proveedor local (tienda) falta el mail, la localidad o la condición IVA de la `Configuracion` del otro comercio, quien hace la acción los completa en ese paso (la API responde 400 con `details.faltan`). Un mail que ya usa otro cliente del proveedor: 409 "Ya tenés un cliente con ese mail: asociá la solicitud a ese cliente".
10. **Proveedor local** (D7): si la tienda ya tiene un `Proveedor` asociado a ese comercio, se reutiliza; si no, se sugieren los de mismo CUIT o se crea uno con los datos del proveedor. Al cancelar, la asociación queda (es historial de compras).

## 2. Datos (Prisma)

| Modelo | Campos |
|---|---|
| `VinculoComercial` | `ProveedorTenantId`, `TiendaTenantId`, `PersonaClienteId?` (único), `SucursalEntregaId`, `Estado` (`EstadoVinculo`), `Origen` (`SOLICITUD` o `INVITACION`), `MensajeSolicitud`, `MotivoEstado`, `FechaSolicitud`, `FechaEstado`, `UsuarioEstadoId`. Único por par; índices por cada lado y estado |
| `InvitacionVinculo` | `ProveedorTenantId`, `PersonaClienteId`, `Token` (único), `Canal` (`WHATSAPP`, `EMAIL` o `LINK`), `VenceEn`, `UsadaEn?`, `TiendaTenantId?`, `VinculoId?`, `Revocada`, `UsuarioCreadorId`, `FechaCreacion` |
| `Proveedor` | `ProveedorTenantId?`: el comercio en PuntoX de ese proveedor de la tienda, único por tienda |

Migración `20261215120000_vinculos_comerciales` (aditiva). Las FK son `RESTRICT`.

## 3. API

Todas en [API.md](../API.md): `/api/portal-proveedor/vinculos` e `/invitaciones` (proveedor, `vinculos:*`), `/api/marketplace/proveedores/buscar`, `/vinculos`, `/invitaciones/[token]` y `/sucursales` (tienda, `marketplace:*`) y `/api/publico/invitaciones/[token]` (pública, 30 por minuto por IP). La búsqueda por CUIT tiene un límite de 20 por minuto por usuario y los emails de invitación usan el límite de emails del comercio (20 por hora). `GET /api/clientes` suma `VinculoPuntoX` solo para proveedores.

## 4. Pantallas

| Ruta | Para | Qué hace |
|---|---|---|
| `/portal-proveedor/vinculos` ("Tiendas vinculadas") | Proveedor, `vinculos:page` | Pestañas **Solicitudes** (aprobar con cliente sugerido o nuevo y sus condiciones; rechazar), **Tiendas vinculadas** (suspender, bloquear, reactivar, ver el cliente) e **Invitaciones** (copiar, reenviar, revocar) |
| Ficha del cliente, sección "PuntoX" | Proveedor, al editar | Estado del vínculo o "Invitar a PuntoX" (WhatsApp, email, copiar link); sin CUIT válido, "Cargá el CUIT del cliente para invitarlo" |
| Listado de clientes | Proveedor | Chip "En PuntoX" |
| `/compras/marketplace/proveedores` ("Mis proveedores") | Tienda, `marketplace:page` | Vínculos con estado y motivo, buscar proveedor por CUIT y solicitar, cancelar, cambiar la sucursal de entrega |
| `/compras/marketplace/vincular/[token]` | Tienda | Aceptar la invitación (sucursal y proveedor local). `ProtectRoute` no redirige esta pantalla: un proveedor que abre el link ve "Esta función es solo para tiendas", que responde la API |
| `/invitacion/[token]` | Pública | "{Proveedor} te invita a comprarle por PuntoX", "Ya uso PuntoX: entrar" (vuelve al link después del login) y "Todavía no uso PuntoX" (WhatsApp a `NEXT_PUBLIC_WHATSAPP_COMERCIAL`, si no `NEXT_PUBLIC_WHATSAPP_RENOVACION`; sin ninguna, "Pedile a tu proveedor que te ayude a darte de alta en PuntoX") |

El login acepta como destino solo rutas internas (`destinoSeguro()` en `src/lib/auth/`, D17): rechaza `//`, `\` y caracteres de control.

**Avisos** (D11, con `notificarAdministradores`): al proveedor, solicitud nueva, invitación aceptada (o aceptada con otro CUIT) y cancelación; a la tienda, aprobación, rechazo, suspensión, bloqueo y reactivación.

## 5. Tests

- **Unitarios:** `src/lib/vinculos/*.test.ts` (transiciones por lado, invitación, CUIT, cliente desde la tienda, proveedor local, perfiles con claves fijas), `src/lib/clientes/crearCliente.test.ts`, las rutas de `src/app/api/portal-proveedor/{vinculos,invitaciones}`, `src/app/api/marketplace/**` (incluida la concurrencia de dos aceptaciones) y `src/app/api/publico/invitaciones/[token]`, `permisos-rutas.test.ts`, `src/lib/auth/destinoSeguro.test.ts` y los componentes de `src/components/portal-proveedor/vinculos`, `src/components/marketplace` y `src/components/clientes/SeccionPuntoX`.
- **E2E:** fase 14 (`e2e/journey/13-portal-proveedores.spec.ts`), con el segundo comercio de prueba "Proveedor E2E PuntoX": menús cruzados, invitar desde la ficha, página pública sin sesión, aceptar después del login, invitación usada, suspender y reactivar, búsqueda por CUIT, cancelar, volver a solicitar y aprobar. Las specs 7 y 8 le suman las publicaciones (14.11 a 14.14) y los pedidos con reserva (14.15 a 14.19); la spec 9 la completa con la factura y la entrega.

## 6. Limitaciones y pendientes

- **Sin registro público de comercios** (Q1): quien no usa PuntoX pide la cuenta por WhatsApp; el superadmin da de alta la tienda y ella acepta con el mismo link si no venció.
- **Sin directorio ni seguidores:** la búsqueda es por CUIT exacto (specs 14 y 15).
- **Condiciones de pago propias del vínculo:** no hay. La spec 8 las configura por proveedor, en su perfil (contra entrega y anticipado, iguales para todas las tiendas); la cuenta corriente depende de la ficha del cliente.
- **"Mis proveedores"** filtra y busca en el navegador (hasta 100 vínculos por tienda).
