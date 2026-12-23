# 🤝 Especificación Técnica (SDD): Vínculos comerciales entre proveedor y tienda

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-PROV-003` |
| **Versión** | `1.2.3` |
| **Estado** | ✅ **APROBADA** (fase 1 de SDD): el usuario aprobó el texto el 06/12/2026. [Plan](plan.md) y [tareas](task.md) aprobados el 15/12/2026. 🟢 **Implementada y cerrada el 15/12/2026** (commit `3199719` en master) |
| **Fecha de actualización** | 2026-12-15 |
| **Módulos relacionados** | Portal del proveedor, Marketplace (tienda), Clientes, Proveedores, Permisos, Notificaciones |
| **Mapa** | [Portal de Proveedores](../README.md) — spec 6, etapa 1 |
| **Reglas** | [flujo-y-reglas](../flujo-y-reglas.md): es la dueña de `VINC-1` y, con las specs 8 y 12, de `VINC-3` |
| **Borrador de origen** | [portal-proveedores-marketplace.md](../../../docs/archivo/portal-proveedores-marketplace.md) §4.1, §2.6.3 (`/portal-proveedor/vinculos`), §2.6.4 (`/compras/marketplace/vincular/[token]`), §3.6 ("Proveedor local"), §5.2 ("Invitar a PuntoX"), §8.2 (`VinculoComercial`, `InvitacionVinculo`), §8.3 (reglas 1, 2, 5 y 9), §10.1 y §10.3 · `PROV-D9`, `PROV-D18` |
| **Depende de** | [SPEC-PROV-002](../tenant-proveedor/spec.md) (tipo de comercio, `modulos.ts`, `tipoComercio` en `getAuthContext`, `PerfilProveedor`) |
| **Habilita** | Publicaciones para clientes (spec 7), pedidos B2B (spec 8), cartera de preventa (spec 18) |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-04 | Borrador: relevamiento, decisiones D1 a D12 propuestas y preguntas Q1 a Q5. |
| 1.1.0 | 2026-12-04 | **Aprobada por el usuario**: D1 a D12 y Q1 a Q5 tal como se propusieron. |
| 1.2.0 | 2026-12-05 | Cambio propuesto por la revisión del flujo completo ([flujo-y-reglas](../flujo-y-reglas.md)); falta que el usuario apruebe el texto. D2 decía que lo que habilita cada estado lo definen las specs 7 y 8, y ninguna decía qué pasa con lo que ya estaba facturado o en camino. Nueva R11 (`VINC-3`): el estado del vínculo solo frena **lo nuevo**; lo ya facturado sigue su camino (entrega, cobro, recepción, pagos y NC). Escenarios nuevos. |
| 1.2.1 | 2026-12-06 | **Spec aprobada por el usuario** (06/12/2026): aprobó el texto completo, con las decisiones y las propuestas de las versiones anteriores. Sin cambios de contenido. |
| 1.2.2 | 2026-12-15 | **Plan aprobado** (15/12/2026). Correcciones de hecho del relevamiento sobre `1d1660c`: E3 y E9 (los permisos `vinculos` y `marketplace` no existían: los crea esta spec, con `tipos`), `Canal` en `InvitacionVinculo`, relación de `Proveedor.ProveedorTenantId`, ruta pública en `/api/publico/invitaciones/[token]`, archivos de §9. Decisiones de Albano D13 a D17 (PQ1 a PQ5 del plan): mail faltante, CUIT sin cargar, número comercial, invitación sobre un par ya vinculado y `callbackUrl`. |
| 1.2.3 | 2026-12-15 | **Cierre de la spec, sin cambiar decisiones.** Queda 🟢 implementada. Correcciones de hecho: la regla del CUIT vive en `src/lib/vinculos/cuit.ts` (sin dependencias de Node, la usan servidor y navegador) y el generador del token en `src/lib/utils/tokenPublico.ts`; el esquema de la tienda va en `src/lib/validations/marketplace.schema.ts`; `crearCliente()` en `src/lib/clientes/`. Ajustes aceptados: ruta extra `GET /api/marketplace/sucursales` (`marketplace:get`) para elegir la sucursal de entrega sin el permiso de Sucursales; `ProtectRoute` no redirige `/compras/marketplace/vincular/*` para que el proveedor que abre el link vea el 403 de la API (escenario de §6; con D5 de la spec 2, que redirige en silencio, el escenario no se cumplía); `GET /api/portal-proveedor/invitaciones` acepta `?q=`; los clientes creados desde una tienda llevan apellido `"-"` (obligatorio). Los dos escenarios con pedidos (R11) quedan para las specs 8 y 12 con `puedePedir()`. E2E: fase 14 nueva. |

---

## 1. Objetivo

Que un **proveedor** y una **tienda**, que son dos comercios distintos en PuntoX, queden **vinculados**: la tienda es un cliente del proveedor y el proveedor es un proveedor de la tienda, cada uno en su propio sistema. Sobre ese vínculo se apoya todo lo que viene: el catálogo para clientes (spec 7), los pedidos (spec 8), la entrega y la recepción.

Hay dos caminos, y en la etapa 1 el primero es el principal (`PROV-D18`), porque todavía no hay directorio:

1. **Invitación del proveedor:** desde la ficha de un cliente que ya tiene, el proveedor genera un link y se lo manda por WhatsApp o email. La tienda lo abre, elige la sucursal que recibe y acepta. El vínculo queda **aprobado** y asociado a ese cliente, con su lista de precios, su cuenta corriente y todo su historial.
2. **Solicitud de la tienda:** la tienda busca al proveedor **por CUIT** y le pide ser cliente. El proveedor la aprueba (asociándola a un cliente que ya tiene o creando uno) o la rechaza.

**Para quién:**
- El **proveedor**, que suma a sus clientes de siempre a PuntoX sin volver a cargarlos.
- La **tienda**, que queda lista para comprarle por PuntoX a sus proveedores.

**Éxito:** "Distribuidora Norte" abre la ficha de su cliente "Almacén Don Pepe" (6 meses de historial) y toca "Invitar a PuntoX". Le llega el link por WhatsApp. El dueño del almacén, que ya usa PuntoX, lo abre, elige "Casa Central" como sucursal de entrega y acepta. En la distribuidora, "Almacén Don Pepe" figura como "Tienda en PuntoX · Vinculada"; en el almacén, "Distribuidora Norte" queda asociada a su proveedor de siempre, sin partir el historial de compras.

---

## 2. Estado actual del código

Relevado el 04/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | El cliente es `Persona` + `Persona_Cliente`. El CUIT va en `Persona.Dni` (7 u 8 dígitos para DNI, 11 para CUIT). `Persona_Cliente` tiene la lista de precios, la cuenta corriente (`ActivarCtaCte`, `TieneLimiteCompra`, `MontoMaximoCtaCte`) y, con la spec 3, `DiasPlazoPago`. | `prisma/schema.prisma` (`Persona`, `Persona_Cliente`) |
| E2 | El proveedor de una tienda es `Proveedor`: razón social, CUIT, dirección, mail, **localidad y condición IVA obligatorias**. No tiene relación con otro comercio de PuntoX. | `prisma/schema.prisma` (`Proveedor`) |
| E3 | Los datos del comercio están en `Configuracion`: razón social, nombre de fantasía, CUIT, dirección, email, teléfono y logo (`Foto`); email, localidad y condición IVA **opcionales**. Un comercio nuevo queda con CUIT `00000000000` hasta que carga el suyo. | `prisma/schema.prisma` (`Configuracion`), `register-tenant.ts` |
| E4 | **No hay registro público de comercios**: solo el superadmin da de alta (`registerTenant`). | SPEC-PROV-002 E1 |
| E5 | El proxy manda al login a quien entra sin sesión, con `callbackUrl`, y el login vuelve a esa página. | `src/proxy.ts:101,180`, `CredentialsForm.tsx:159,399` |
| E6 | Ya hay links públicos con token: `EnlaceComprobante` (16 bytes aleatorios en base64url, nunca el Id) y la página `/c/[token]`. | SPEC-COMP-002, `src/app/c/[token]` |
| E7 | Notificaciones in-app con `notificarAdministradores()` y envío de emails. | `src/lib/notificaciones/notificar.ts:62`, `src/lib/email` |
| E8 | Límite de pedidos por IP para rutas públicas. | `src/lib/rateLimit.ts` |
| E9 | Con la spec 2: `Tenant.Tipo`, `PerfilProveedor` (descripción), `modulos.ts` (prefijos `/portal-proveedor` y `/compras/marketplace`) y `getAuthContext({ tipoComercio })`. Los módulos `vinculos` y `marketplace` solo están **reservados** (1.2.2): los crea esta spec. | [SPEC-PROV-002](../tenant-proveedor/spec.md) §5.5 |

---

## 3. Alcance

**Incluye:**
- `VinculoComercial` con sus estados, e `InvitacionVinculo`.
- **Invitación** desde la ficha del cliente: link por WhatsApp, email o copiado; vencimiento, revocación y aceptación.
- Una **página pública** de la invitación para quien abre el link sin sesión.
- **Búsqueda del proveedor por CUIT** y **solicitud** de la tienda.
- **Aprobación** del proveedor (asociando o creando el cliente, con sus condiciones), rechazo, suspensión, bloqueo y reactivación.
- Cancelación de la tienda (de una solicitud o del vínculo).
- `Proveedor.ProveedorTenantId`: el proveedor local de la tienda queda asociado al comercio en PuntoX.
- Pantallas: `/portal-proveedor/vinculos`, la sección "PuntoX" en la ficha del cliente, `/compras/marketplace/proveedores`, `/compras/marketplace/vincular/[token]` e `/invitacion/[token]`.
- Los módulos de permisos `vinculos` y `marketplace`.
- Notificaciones de cada cambio al otro lado.

**No incluye:**
- El **registro público** de comercios (Q1).
- Seguir proveedores y la pestaña de seguidores (spec 15). La regla "ser cliente activa el seguimiento" la implementa la spec 15.
- El directorio y la verificación del proveedor (spec 14).
- Qué puede hacer la tienda con el vínculo (ver el catálogo, pedir): specs 7 y 8. Esta spec define los estados; esas specs, sus efectos.
- Zona y preventista al aprobar (spec 18).
- Condiciones de pago propias del vínculo (contra entrega, anticipado): spec 8 (Q2).

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | El vínculo | `VinculoComercial` une un comercio `PROVEEDOR` con uno `TIENDA` (uno por par). Guarda el cliente del lado del proveedor (`PersonaClienteId`, al aprobarse; un cliente tiene como mucho un vínculo), la **sucursal de entrega** de la tienda, el estado, el origen (`SOLICITUD` o `INVITACION`), el mensaje de la solicitud y el último cambio (motivo, fecha y usuario). Solo una tienda puede ser cliente de un proveedor (`PROV-D9`). | ✅ Aprobada |
| D2 | Estados | `PENDIENTE` → `APROBADO` o `RECHAZADO`. `APROBADO` → `SUSPENDIDO` o `BLOQUEADO` (el proveedor, con motivo). `SUSPENDIDO` o `BLOQUEADO` → `APROBADO` (reactivar). La tienda puede pasar a `CANCELADO` una solicitud pendiente o un vínculo aprobado o suspendido (Q3). Desde `RECHAZADO` o `CANCELADO`, una nueva solicitud o invitación reutiliza la misma fila y vuelve a empezar. `BLOQUEADO` solo lo levanta el proveedor. Lo que habilita cada estado lo definen las specs 7 y 8, con un piso común desde 1.2.0: **el estado solo frena lo nuevo** (R11, `VINC-3`). | ✅ Aprobada |
| D3 | Invitación | Desde la ficha de un cliente **con CUIT** (11 dígitos), el proveedor genera una `InvitacionVinculo`: token de 16 bytes aleatorios en base64url (como `EnlaceComprobante`, nunca el Id), de **un solo uso**, que **vence a los 30 días** (Q5) y se puede revocar. Generar una nueva revoca la anterior sin usar del mismo cliente. Se manda por **WhatsApp** (`wa.me` al teléfono del cliente, con el texto armado), por **email** (si el cliente tiene mail) o se **copia** el link. No se puede invitar a un cliente que ya tiene un vínculo aprobado, suspendido o bloqueado. | ✅ Aprobada |
| D4 | Aceptar la invitación | La tienda, con sesión y `marketplace:set`, abre `/compras/marketplace/vincular/[token]`, ve al proveedor, elige su **sucursal de entrega** y su **proveedor local** (D7) y acepta. Si el **CUIT de la tienda** (`Configuracion.Cuit`) coincide con el del cliente invitado, el vínculo queda `APROBADO`, asociado a ese cliente. Si no coincide, queda `PENDIENTE` con origen `INVITACION`, para que el proveedor decida. La invitación queda usada en los dos casos. | ✅ Aprobada |
| D5 | Sin sesión | El link es `/invitacion/[token]`, una **página pública** que muestra solo el nombre y el logo del proveedor y si la invitación sigue vigente. Ofrece "Ya uso PuntoX: entrar", que va al login y vuelve a `/compras/marketplace/vincular/[token]` (E5), y "Todavía no uso PuntoX", que abre WhatsApp al número comercial de PuntoX con un mensaje armado (proveedor e invitación). Como no hay registro público (E4), el superadmin da de alta a la tienda y ella acepta después con el mismo link, si no venció (Q1). | ✅ Aprobada |
| D6 | Búsqueda y solicitud | La tienda busca un proveedor por **CUIT exacto** (11 dígitos): solo comercios `PROVEEDOR` activos, verificados o no (no es el directorio, Q4). Ve la razón social, el nombre de fantasía, el logo, la localidad y la descripción del `PerfilProveedor`. Envía la solicitud con un mensaje opcional, su sucursal de entrega y su proveedor local (D7). Queda `PENDIENTE` y se avisa al proveedor. | ✅ Aprobada |
| D7 | Proveedor local de la tienda | `Proveedor.ProveedorTenantId` asocia el proveedor de la tienda con el comercio en PuntoX (uno por tienda y proveedor). Se resuelve **en la acción de la tienda** (aceptar o solicitar), en su propia sesión: se sugiere el `Proveedor` con el mismo CUIT, para no partir el historial de compras; si no hay, se crea con los datos de `Configuracion` del proveedor. Si al proveedor le faltan la localidad o la condición IVA (E3), la tienda las completa en ese paso. | ✅ Aprobada |
| D8 | Aprobar una solicitud | El proveedor, con `vinculos:set`, **asocia** la solicitud a un cliente que ya tiene (se sugieren los de mismo CUIT) o **crea** uno nuevo con los datos de la tienda (razón social, CUIT, dirección, localidad y condición IVA de su `Configuracion`, y teléfono y email de contacto). Fija o confirma las condiciones del cliente: **lista de precios, cuenta corriente con su límite y plazo de pago** (los campos de `Persona_Cliente` que ya existen, Q2). Rechazar pide un motivo opcional. | ✅ Aprobada |
| D9 | Suspender, bloquear y reactivar | El proveedor puede suspender o bloquear un vínculo aprobado, con motivo, y reactivarlo. La tienda ve el estado y el motivo. El cliente del proveedor y su historial no cambian. | ✅ Aprobada |
| D10 | Qué ve cada uno | El proveedor ve de la tienda sus datos fiscales y de contacto (de su `Configuracion`) y la sucursal de entrega (nombre y dirección). La tienda ve del proveedor su perfil público (D6). **Nada más**: ni stock, ni ventas, ni clientes del otro (regla 5 de §8.3 del borrador). | ✅ Aprobada |
| D11 | Avisos | Con `notificarAdministradores()`: al proveedor, solicitud nueva, invitación aceptada (o pendiente por CUIT distinto) y vínculo cancelado por la tienda; a la tienda, solicitud aprobada o rechazada, vínculo suspendido, bloqueado o reactivado. | ✅ Aprobada |
| D12 | Permisos | Módulo `vinculos` (proveedor): `vinculos:page`, `:get` y `:set`. Módulo `marketplace` (tienda): `marketplace:page`, `:get` y `:set`; esta spec lo crea con "Mis proveedores", y las specs 7 y 8 suman sus pantallas bajo el mismo módulo. Los dos los tiene el Administrador de su tipo. Todas las rutas de `/api/portal-proveedor/*` piden `PROVEEDOR` y las de `/api/marketplace/*` piden `TIENDA`. | ✅ Aprobada |
| D13 | Mail faltante (1.2.2) | El mail es obligatorio en `Proveedor` y en el cliente, y opcional en `Configuracion`: si falta, quien hace la acción lo completa en el mismo paso, como la localidad y la condición IVA (la tienda al aceptar o solicitar; el proveedor al aprobar). Si al crear el cliente el mail ya lo usa otro cliente del proveedor: 409 "Ya tenés un cliente con ese mail: asociá la solicitud a ese cliente". | ✅ Aprobada (15/12/2026) |
| D14 | CUIT sin cargar (1.2.2) | Un CUIT que no pasa el dígito verificador cuenta como sin CUIT: la búsqueda nunca encuentra a ese proveedor, y la tienda sin CUIT válido no puede solicitar ni aceptar (400 "Cargá el CUIT de tu comercio en Configuración para vincularte con proveedores"). | ✅ Aprobada (15/12/2026) |
| D15 | Número comercial (1.2.2) | "Todavía no uso PuntoX" usa `NEXT_PUBLIC_WHATSAPP_COMERCIAL`; si no está, `NEXT_PUBLIC_WHATSAPP_RENOVACION`; si tampoco, el botón se reemplaza por "Pedile a tu proveedor que te ayude a darte de alta en PuntoX". | ✅ Aprobada (15/12/2026) |
| D16 | Invitación sobre un par ya vinculado (1.2.2) | Si la tienda ya tiene un vínculo con ese proveedor (por otro cliente): `APROBADO`, `SUSPENDIDO` o `BLOQUEADO` → 409 "Ya estás vinculado con este proveedor" y la invitación no se usa; `PENDIENTE` → la invitación lo resuelve como D4; `RECHAZADO` o `CANCELADO` → reutiliza la fila (D2). | ✅ Aprobada (15/12/2026) |
| D17 | Volver del login (1.2.2) | El `callbackUrl` del login rechaza `\` y caracteres de control, además de `//` (redirección abierta). | ✅ Aprobada (15/12/2026) |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
enum EstadoVinculo {
  PENDIENTE
  APROBADO
  RECHAZADO
  SUSPENDIDO
  BLOQUEADO
  CANCELADO
}

enum OrigenVinculo {
  SOLICITUD
  INVITACION
}

/// Proveedor ↔ tienda (SPEC-PROV-003 D1)
model VinculoComercial {
  Id                BigInt        @id @default(autoincrement())
  ProveedorTenantId BigInt
  TiendaTenantId    BigInt
  /// Cliente del proveedor (en su tenant), al aprobarse
  PersonaClienteId  BigInt?       @unique
  /// Sucursal de la tienda que recibe
  SucursalEntregaId BigInt
  Estado            EstadoVinculo @default(PENDIENTE)
  Origen            OrigenVinculo
  MensajeSolicitud  String?       @db.VarChar(500)
  /// Motivo del último cambio (rechazo, suspensión, bloqueo, cancelación)
  MotivoEstado      String?       @db.VarChar(500)
  FechaSolicitud    DateTime      @default(now())
  FechaEstado       DateTime      @default(now())
  /// Quién hizo el último cambio (sin relación a Usuario, como EnlaceComprobante)
  UsuarioEstadoId   BigInt?

  @@unique([ProveedorTenantId, TiendaTenantId])
  @@index([ProveedorTenantId, Estado])
  @@index([TiendaTenantId, Estado])
}

/// Invitación del proveedor a un cliente (SPEC-PROV-003 D3)
model InvitacionVinculo {
  Id                BigInt    @id @default(autoincrement())
  ProveedorTenantId BigInt
  PersonaClienteId  BigInt
  /// 16 bytes aleatorios en base64url. Nunca el Id.
  Token             String    @unique @db.VarChar(32)
  VenceEn           DateTime
  UsadaEn           DateTime?
  /// Tienda que la usó
  TiendaTenantId    BigInt?
  VinculoId         BigInt?
  Revocada          Boolean   @default(false)
  UsuarioCreadorId  BigInt
  FechaCreacion     DateTime  @default(now())

  @@index([ProveedorTenantId, PersonaClienteId])
}

model Proveedor {
  // ...campos actuales
  /// Comercio en PuntoX de este proveedor (SPEC-PROV-003 D7)
  ProveedorTenantId BigInt?

  @@unique([TenantId, ProveedorTenantId])
}
```

Las relaciones con `Tenant` (las dos), `Persona_Cliente` y `Sucursal` van como en el resto del esquema. La migración no toca datos.

### 5.2 Rutas

| Ruta | Métodos | Permiso | Tipo | Para qué |
|---|---|---|---|---|
| `/api/portal-proveedor/vinculos` | GET | `vinculos:get` | Proveedor | Paginado con `?estado=&q=`. `?Id=`: el vínculo con los datos de la tienda (D10) y los clientes sugeridos por CUIT. |
| `/api/portal-proveedor/vinculos` | PATCH | `vinculos:set` | Proveedor | `{ id, accion: APROBAR \| RECHAZAR \| SUSPENDER \| BLOQUEAR \| REACTIVAR, motivo?, cliente?: { personaClienteId } \| { crear: true }, condiciones? }` (D8, D9). |
| `/api/portal-proveedor/invitaciones` | GET · POST · DELETE | `vinculos:get` / `vinculos:set` | Proveedor | Listado (vigentes, usadas, vencidas, revocadas); `POST { personaClienteId, canal }` devuelve el link y, si es email, lo envía; `DELETE ?Id=` revoca (D3). |
| `/api/marketplace/proveedores/buscar` | GET | `marketplace:get` | Tienda | `?cuit=`: perfil público del proveedor y el estado del vínculo, si hay (D6). Con límite por usuario. |
| `/api/marketplace/vinculos` | GET · POST · PATCH | `marketplace:get` / `marketplace:set` | Tienda | Mis vínculos; `POST { proveedorTenantId, sucursalEntregaId, mensaje?, proveedorLocal }` solicita (D6, D7); `PATCH { id, accion: CANCELAR \| CAMBIAR_SUCURSAL, ... }`. |
| `/api/marketplace/invitaciones/[token]` | GET · POST | `marketplace:get` / `marketplace:set` | Tienda | Ver la invitación y aceptarla con `{ sucursalEntregaId, proveedorLocal }` (D4, D7). |
| `/api/publico/invitaciones/[token]` | GET | Pública | — | Nombre y logo del proveedor y vigencia (D5). Con límite por IP (E8). No devuelve datos del cliente invitado. |

Las rutas nuevas van a [docs/API.md](../../../docs/API.md), a `permisos-rutas.test.ts` y a `tipo-comercio-rutas.test.ts`. `/invitacion/[token]` se suma a las rutas públicas del proxy (`/api` ya lo es). `InvitacionVinculo` lleva además `Canal` (`WHATSAPP`, `EMAIL` o `LINK`; 1.2.2).

### 5.3 Reglas

1. **R1 — Cada lado filtra por su tenant:** en `/api/portal-proveedor/*`, `ProveedorTenantId = sesión`; en `/api/marketplace/*`, `TiendaTenantId = sesión`. Nunca se toma un tenant del body (regla 2 de §8.3).
2. **R2 — Cada uno escribe en su casa:** el proveedor crea o modifica sus clientes; la tienda crea o asocia su `Proveedor` local. Ninguna sesión escribe en las tablas propias del otro comercio; las dos escriben en `VinculoComercial`.
3. **R3 — Un vínculo por par y un cliente por vínculo:** `@@unique([ProveedorTenantId, TiendaTenantId])` y `PersonaClienteId @unique`. Asociar un cliente que ya está en otro vínculo se rechaza (409).
4. **R4 — Tipos:** el proveedor del vínculo es `PROVEEDOR` y la tienda es `TIENDA`. Un proveedor que abre una invitación recibe "Esta función es solo para tiendas" (D12; `PROV-D9`).
5. **R5 — Invitación válida:** existe, no está revocada, no se usó y no venció. Si no, "La invitación venció o ya se usó. Pedile una nueva a tu proveedor". Se marca usada en la misma transacción que crea o actualiza el vínculo, con una actualización condicional (`UsadaEn IS NULL`), para que dos aceptaciones simultáneas no creen dos vínculos.
6. **R6 — CUIT normalizado:** se comparan solo los dígitos.
7. **R7 — Transiciones válidas:** solo las de D2; otra transición responde 409 con el estado actual.
8. **R8 — Sucursal propia:** la sucursal de entrega es de la tienda de la sesión (`pertenencia.ts`); la lista de precios y el cliente, del proveedor de la sesión.
9. **R9 — La página pública no expone datos:** solo el nombre y el logo del proveedor, y la vigencia. Nada del cliente invitado.
10. **R10 — Lo que ya existe no cambia:** clientes, proveedores y compras que no participan de un vínculo quedan igual. Una tienda nunca ve la sección de vínculos del proveedor, ni al revés.
11. **R11 — El estado solo frena lo nuevo (1.2.0, `VINC-3`):** `SUSPENDIDO` manda los pedidos nuevos a revisión; `BLOQUEADO` y `CANCELADO` no dejan pedir (spec 8). **Lo que ya está facturado sigue su camino** con cualquier estado: el proveedor lo entrega, lo cobra y emite NC o devoluciones; la tienda ve el pedido y su comprobante, confirma la recepción y registra pagos y NC (spec 12). Los pedidos sin facturar quedan como estaban: el proveedor decide si los factura o los rechaza.

### 5.4 Interfaz

**Proveedor**
- **`/portal-proveedor/vinculos`**, tres pestañas con `GenericTable`:
  - **Solicitudes** (pendientes): tienda, CUIT, localidad, mensaje, origen y fecha. "Aprobar" abre un modal: cliente sugerido por CUIT o "Crear cliente nuevo", y las condiciones (lista de precios, cuenta corriente, límite y plazo de pago). "Rechazar" con motivo opcional.
  - **Tiendas vinculadas** (aprobadas, suspendidas y bloqueadas): tienda, cliente asociado, sucursal de entrega, estado y desde cuándo. Acciones: suspender, bloquear, reactivar, ver el cliente.
  - **Invitaciones**: cliente, canal, estado (vigente, usada, vencida, revocada) y vencimiento. Acciones: reenviar, copiar el link y revocar.
- **Ficha del cliente:** sección **"PuntoX"**: "Tienda en PuntoX · Vinculada" (o el estado), o el botón **"Invitar a PuntoX"** con WhatsApp, email y copiar. Si no tiene CUIT: "Cargá el CUIT del cliente para invitarlo".
- **Listado de clientes:** indicador "En PuntoX" en los vinculados.

**Tienda**
- **`/compras/marketplace/proveedores` ("Mis proveedores")**: lista de vínculos con estado y motivo; **"Buscar proveedor por CUIT"**, que muestra el perfil y "Solicitar ser cliente"; cancelar una solicitud o el vínculo; cambiar la sucursal de entrega.
- **`/compras/marketplace/vincular/[token]`**: el proveedor que invita, la sucursal de entrega, el proveedor local (sugerido por CUIT o "crear", con los datos que falten) y "Aceptar".

**Pública**
- **`/invitacion/[token]`**: "{Proveedor} te invita a comprarle por PuntoX", con "Ya uso PuntoX: entrar" y "Todavía no uso PuntoX". Si venció: "La invitación venció. Pedile una nueva a tu proveedor."

Los modales con `placement="center"`, `backdrop="opaque"` y los `motionProps` del proyecto.

---

## 6. Criterios de aceptación

```gherkin
Feature: Vínculos comerciales

  Scenario: La tienda acepta la invitación de su proveedor
    Given "Almacén Don Pepe" es cliente de "Distribuidora Norte", con CUIT 30-71234567-8 y 6 meses de historial
    And el proveedor le genera una invitación
    When el administrador de la tienda, con el mismo CUIT, la abre con sesión, elige "Casa Central" y acepta
    Then el vínculo queda APROBADO, asociado a ese cliente, con origen INVITACION
    And la invitación queda usada
    And el proveedor recibe el aviso "Almacén Don Pepe aceptó tu invitación"

  Scenario: CUIT distinto
    Given una invitación para un cliente con CUIT 30-71234567-8
    When la acepta una tienda con CUIT 20-11111111-2
    Then el vínculo queda PENDIENTE para que el proveedor decida

  Scenario: Invitación vencida o usada
    When se abre una invitación usada, revocada o de hace más de 30 días
    Then se ve "La invitación venció o ya se usó. Pedile una nueva a tu proveedor"

  Scenario: Dos aceptaciones simultáneas
    When dos usuarios de la tienda aceptan la misma invitación a la vez
    Then se crea un solo vínculo

  Scenario: Sin sesión
    When alguien sin sesión abre /invitacion/{token}
    Then ve el nombre y el logo del proveedor y las dos opciones
    And no ve ningún dato del cliente invitado

  Scenario: Volver al link después del login
    When elige "Ya uso PuntoX: entrar" e inicia sesión
    Then vuelve a /compras/marketplace/vincular/{token}

  Scenario: Un proveedor abre la invitación
    When el usuario de un comercio PROVEEDOR la abre
    Then ve "Esta función es solo para tiendas"

  Scenario: Proveedor local con el mismo CUIT
    Given la tienda ya tiene "Distribuidora Norte" como proveedor local, con el mismo CUIT
    When acepta la invitación
    Then se le sugiere ese proveedor y, al aceptar, queda asociado al comercio en PuntoX
    And su historial de compras no cambia

  Scenario: Solicitud por CUIT
    When la tienda busca el CUIT de "Distribuidora Norte" y solicita ser cliente
    Then el vínculo queda PENDIENTE con origen SOLICITUD
    And el proveedor recibe el aviso

  Scenario: Búsqueda de un CUIT que no es proveedor
    When la tienda busca el CUIT de otra tienda
    Then no encuentra ningún proveedor

  Scenario: Aprobar creando el cliente
    Given una solicitud pendiente de una tienda que no es cliente
    When el proveedor la aprueba con "Crear cliente nuevo", la lista "Mayorista" y cuenta corriente con límite de $500.000
    Then se crea el cliente con los datos de la tienda y esas condiciones
    And el vínculo queda APROBADO y la tienda recibe el aviso

  Scenario: Cliente ya vinculado
    When el proveedor aprueba asociando un cliente que ya tiene otro vínculo
    Then se rechaza con 409

  Scenario: Suspender y reactivar
    Given un vínculo APROBADO
    When el proveedor lo suspende con el motivo "Deuda vencida"
    Then la tienda ve "Suspendido: Deuda vencida"
    And al reactivarlo vuelve a APROBADO

  Scenario: La tienda cancela
    When la tienda cancela un vínculo aprobado
    Then queda CANCELADO y el cliente del proveedor y su historial siguen igual

  Scenario: Bloquear no frena lo ya facturado (1.2.0)
    Given un pedido de "Kiosco Central" facturado y en reparto
    When el proveedor bloquea el vínculo
    Then la tienda no puede enviar pedidos nuevos
    And el pedido facturado se entrega y se cobra, y la tienda puede confirmar su recepción

  Scenario: La tienda cancela con un pedido en camino
    Given un pedido facturado que todavía no llegó
    When la tienda cancela el vínculo
    Then el pedido sigue en "Mis pedidos" y la tienda puede confirmar su recepción y registrar pagos y NC

  Scenario: Volver a pedir después de un rechazo
    Given un vínculo RECHAZADO
    When la tienda vuelve a solicitar
    Then la misma fila vuelve a PENDIENTE

  Scenario: Multi-tenant
    Given otro proveedor con sus vínculos
    Then "Distribuidora Norte" no los ve ni puede cambiarlos

  Scenario: Una tienda no ve la sección del proveedor
    Given un comercio TIENDA
    Then /portal-proveedor/vinculos no está en el menú y su API responde 403
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Unitario (`src/lib/vinculos/estados.test.ts`) | Transiciones válidas e inválidas de D2 (R7). |
| Unitario (`src/lib/vinculos/invitacion.test.ts`) | Token, vencimiento, revocación, uso, CUIT normalizado (R5, R6). |
| API (`portal-proveedor/vinculos`, `portal-proveedor/invitaciones`, `marketplace/vinculos`, `marketplace/invitaciones/[token]`, `marketplace/proveedores/buscar`, `invitaciones/[token]`) | Cada camino de §6; permisos y tipo de comercio; multi-tenant (R1, R2, R8); 409 de R3 y R7; límite de la pública; la pública no devuelve datos del cliente (R9). Se suman a `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts`. |
| Concurrencia | Dos aceptaciones de la misma invitación crean un solo vínculo (R5). |
| Permisos (`permissions.test.ts`, `modulos.test.ts`) | `vinculos` solo proveedor y `marketplace` solo tienda; los prefijos de pantalla. |
| Componente | Pestañas de vínculos y modal de aprobación; sección "PuntoX" de la ficha; Mis proveedores con búsqueda; aceptación; página pública. |
| E2E | La fase E2E de la etapa 1 llega con la spec 9 (`PROV-D18`): esta spec deja los datos de prueba (un proveedor y una tienda del comercio de prueba) y el recorrido invitar → aceptar. Toca el schema: corresponde la suite completa al cerrar. |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/vinculos src/app/api/portal-proveedor src/app/api/marketplace src/app/api/publico/invitaciones src/lib/constants src/lib/tenant
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate        # vínculos, invitaciones y Proveedor.ProveedorTenantId (la aplica el líder)
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_vinculos_comerciales` | §5.1. |
| `src/lib/vinculos/estados.ts`, `invitacion.ts`, `proveedorLocal.ts`, `clienteDesdeTienda.ts` (nuevos) | D2 a D8, funciones puras donde se pueda. |
| `src/lib/validations/vinculos.schema.ts` (nuevo) | Zod de las rutas. |
| `src/app/api/portal-proveedor/vinculos`, `.../invitaciones`, `src/app/api/marketplace/vinculos`, `.../invitaciones/[token]`, `.../proveedores/buscar`, `src/app/api/publico/invitaciones/[token]` (nuevos) | §5.2. |
| `src/lib/constants/permissions.ts`, `src/lib/tenant/modulos.ts`, `Sidebar.tsx`, `src/proxy.ts` | Módulos, menú y ruta pública. |
| `src/app/(dashboard)/portal-proveedor/vinculos`, `src/app/(dashboard)/compras/marketplace/proveedores`, `.../vincular/[token]`, `src/app/invitacion/[token]` (nuevos) | Pantallas. |
| Ficha y listado de clientes (`ClienteForm.tsx` y la tabla de clientes) | Sección "PuntoX" e indicador, solo para proveedores (por `modulos.ts`). |
| `docs/API.md`, `docs/modules/clientes.md`, `docs/modules/proveedores.md`, `docs/modules/permisos.md` | Documentación. |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md). Los textos de la pantalla en lenguaje simple ("Tiendas vinculadas", "Invitar a PuntoX", "Solicitar ser cliente"). El token se genera con `crypto.randomBytes`, como en SPEC-COMP-002.

---

## 11. Límites

- **Siempre:** filtrar por el tenant del lado de la sesión (R1); tests de multi-tenant y de tipo de comercio; la suite completa de E2E al cerrar.
- **Preguntar antes:** mostrarle a un comercio cualquier dato del otro que no esté en D10; un registro público de comercios; cambiar qué habilita cada estado (es de las specs 7 y 8).
- **Nunca:** tomar un tenant del body; usar el Id del cliente en el link; escribir desde una sesión en las tablas propias del otro comercio (R2); que la página pública muestre datos del cliente invitado.

---

## 12. Preguntas

### 12.1 Decididas con el usuario (04/12/2026)

| # | Pregunta | Decisión |
|---|---|---|
| Q1 | El borrador dice que, si la tienda no usa PuntoX, el link "lleva al alta de comercio", pero **no hay registro público** (E4). ¿Se hace ahora? | **No por ahora.** La página pública ofrece entrar o pedir la cuenta por WhatsApp al número comercial de PuntoX; el superadmin da de alta la tienda y ella acepta con el mismo link (D5). El registro público (con plan, pago y verificación del CUIT) es una funcionalidad propia: va al ROADMAP, pensada para la etapa 3, cuando el Marketplace se abre a tiendas nuevas. |
| Q2 | El borrador guarda en el vínculo las condiciones de pago (cuenta corriente, contra entrega, anticipado). ¿Dónde van? | **En el cliente, como hoy**: lista de precios, cuenta corriente, límite y plazo de pago ya están en `Persona_Cliente` (y los usa el POS). Duplicarlas en el vínculo haría dos verdades. Si hacen falta "contra entrega" o "anticipado" para los pedidos, las define la spec 8. |
| Q3 | ¿La tienda puede terminar el vínculo? | **Sí**, pasa a `CANCELADO` (D2). El proveedor conserva su cliente y el historial; si la tienda quiere volver, solicita de nuevo o el proveedor la invita. |
| Q4 | ¿La búsqueda por CUIT encuentra proveedores no verificados? | **Sí**: es una búsqueda exacta, no el directorio. Sirve para la etapa 1, en la que todavía no hay verificación (spec 14). Solo muestra el perfil público. |
| Q5 | ¿Cuánto dura la invitación? | **30 días**, como propone el borrador. Se puede reenviar (genera una nueva y revoca la anterior). |
