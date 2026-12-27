# 📣 Especificación Técnica (SDD): Seguir proveedores y comunicados

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-PROV-012` |
| **Versión** | `1.3.0` |
| **Estado** | 🟢 **IMPLEMENTADA** (26/12/2026). Aprobada (fase 1 de SDD): el usuario aprobó el texto el 06/12/2026. El 26/12/2026 aprobó la 1.3.0 con el [plan](plan.md) y las [tareas](task.md) |
| **Fecha de actualización** | 2026-12-26 |
| **Módulos relacionados** | Marketplace (tienda), Portal del proveedor (comunicados), Notificaciones, Publicaciones, Vínculos, Superadmin (planes) |
| **Mapa** | [Portal de Proveedores](../README.md) — spec 15, etapa 3 |
| **Reglas** | [flujo-y-reglas](../flujo-y-reglas.md): es la dueña de `VINC-2` |
| **Borrador de origen** | [portal-proveedores-marketplace.md](../../../docs/archivo/portal-proveedores-marketplace.md) §4.1 (seguir vs. ser cliente), §4.2 (comunicados), §4.4 (recepción en la tienda), §2.6.3 (`/portal-proveedor/comunicados`), §2.6.4 (`/compras/marketplace/novedades`), §8.2 (`SeguimientoProveedor`, `ComunicadoProveedor`), §9.2, §10.1 y §10.3, §12 ("Seguir a un proveedor") |
| **Depende de** | [SPEC-PROV-011](../directorio-verificacion/spec.md) (directorio y visibilidad); usa [SPEC-PROV-003](../vinculos-comerciales/spec.md) (vínculos), [SPEC-PROV-004](../publicaciones-proveedor/spec.md) (publicaciones) y [SPEC-PROV-007](../fecha-entrega-zonas/spec.md) (zonas) |
| **Habilita** | Promociones con comunicado (spec 16), cambios de precio con aviso (spec 17), aviso de visita del preventista (spec 18) |

### Historial de cambios

| Versión | Fecha | Cambios |
| 1.2.1 | 2026-12-06 | **Spec aprobada por el usuario** (06/12/2026): aprobó el texto completo, con las decisiones y las propuestas de las versiones anteriores. Sin cambios de contenido. |
|---|---|---|
| 1.0.0 | 2026-12-04 | Borrador: relevamiento, decisiones D1 a D14 propuestas y preguntas Q1 a Q6. |
| 1.1.0 | 2026-12-04 | Spec aprobada por el usuario: D1 a D14 confirmadas y Q1 a Q6 resueltas con la propuesta (seguir inmediato; quien deja de seguir no recibe comunicados; programación por día a las 8:00; "Avisame cuando haya" sin seguir; el proveedor ve a sus seguidores sin datos de contacto; 3 comunicados manuales por día). |
| 1.2.0 | 2026-12-05 | Cambio propuesto por la revisión del flujo completo ([flujo-y-reglas](../flujo-y-reglas.md)); falta que el usuario apruebe el texto. D14 decía "Invitar a ser cliente (spec 6)", pero la invitación de la spec 6 sale de un cliente del proveedor con CUIT, y un seguidor todavía no es cliente: el proveedor no tiene sus datos. Ahora el botón le manda a la tienda la sugerencia **"Pedí ser cliente"**, que abre la solicitud de la spec 6 con sus datos fiscales (`VINC-2`). Escenario nuevo. |
| 1.3.0 | 2026-12-26 | **Aprobada por Albano con el plan.** Cinco decisiones: reposición no se silencia (D2, D10); `ZONAS` solo alcanza a clientes (D4); un programado con la suscripción vencida vuelve a borrador (D6); retirar borra también el aviso de la campanita (D6); más de 20 productos nuevos van en un solo comunicado con 20 a la vista (D9). Faltantes corregidos: `FechaSugerenciaCliente`, `Notificado` y `PIDIERON_AVISO` en §5.1, rutas de imagen, editar y borrar en §5.2, cupo con los programados del día (D8, R4), lectura por tienda (D11), pedidos sin cancelados ni rechazados (D13). |

---

## 1. Objetivo

Que una tienda pueda **seguir** a un proveedor sin ser su cliente, y que el proveedor les **avise** cosas a sus seguidores y clientes en un solo paso, sin spam:
- productos nuevos;
- promociones;
- cambios de precio;
- "volvió el stock";
- "no hay reparto el lunes".

| | **Seguir** | **Ser cliente** (spec 6) |
|---|---|---|
| Para qué | Recibir novedades. | Comprar con condiciones propias. |
| Aprobación | No: es inmediato y se deshace cuando se quiera. | Sí: la aprueba el proveedor. |
| Relación | Seguir no hace cliente. | Al ser cliente, empieza a seguir solo. |

**Para quién:**
- El **proveedor**, que hoy manda las novedades por WhatsApp, una por una o en listas de difusión.
- La **tienda**, que quiere enterarse sin que la llenen de mensajes, y poder silenciar.

**Éxito:** "Distribuidora Norte" escribe "No hay reparto el feriado del lunes 8" para sus clientes de la zona "Centro" y lo envía. A los 34 clientes les aparece en la campanita y en "Novedades".

El martes publica 15 artículos nuevos con "Avisar a mis seguidores". Al otro día, a las 8:00, sale **un solo** comunicado: "15 productos nuevos". Lo reciben las 210 tiendas que la siguen, menos las que silenciaron "Productos nuevos".

En la pantalla del comunicado ve 210 alcanzados, 96 leídos, 41 clics y 7 pedidos con esos artículos en la semana.

---

## 2. Estado actual del código

Relevado el 04/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | `Notificacion` por comercio, con `UsuarioId` vacío = para todos los usuarios del comercio, `AccionUrl` y `EntidadTipo`/`EntidadId` para no repetir avisos (como las de stock bajo). La campanita consulta cada 30 segundos. La API **no filtra por permiso**: un aviso para todos lo ve cualquier usuario del comercio. | `prisma/schema.prisma`, `src/lib/services/notificaciones.ts`, `src/lib/notificaciones/notificar.ts` (`notificarAdministradores()`), `api/notificaciones/route.ts`, `useNotificaciones.ts` |
| E2 | Con las specs 6 y 14: vínculos, directorio, regla de visibilidad en `directorio.ts` y catálogo en `catalogo.ts`. | specs 6, 7 y 14 |
| E3 | Las tareas programadas de Vercel Hobby corren **una vez por día**. | `vercel.json`, `src/app/api/cron/` |
| E4 | Las peticiones a Vercel tienen un tope de 4,5 MB; las imágenes se suben comprimidas a Supabase Storage. | `api/configuracion/branding/route.ts` |
| E5 | `PlanSaaS` define los límites de cada plan. | `prisma/schema.prisma` |

---

## 3. Alcance

**Incluye:**
- **`SeguimientoProveedor`**: seguir, dejar de seguir, silenciar el proveedor o tipos de comunicado. El vínculo aprobado empieza a seguir solo.
- **Comunicados manuales** (`AVISO`, `NUEVO_PRODUCTO`, `CAMBIO_PRECIO`, `PROMOCION` con texto y artículos), con **audiencia**, imagen, artículos enlazados y envío inmediato o **programado**.
- **Comunicados automáticos**: productos nuevos (agrupados) y **reposición** ("Avisame cuando haya").
- **Límite diario** de comunicados manuales, por plan.
- **Novedades** de la tienda y sus **preferencias**.
- **Métricas** por comunicado.
- Que los comunicados solo los vean los usuarios con permiso de Marketplace.

**No incluye:**
- Promociones con vigencia que se aplican en el carrito (spec 16): esa spec vincula la promoción con el comunicado `PROMOCION`.
- El aviso automático de los precios programados (spec 17).
- El comunicado `VISITA` y la audiencia por preventista (spec 18).
- Email y WhatsApp como canales (posterior).

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | Seguir | `SeguimientoProveedor` (proveedor, tienda) único por par. La tienda sigue desde el directorio, la página del proveedor o el catálogo, a un proveedor **visible** (spec 14, R1) o con el que tiene vínculo. Es inmediato y se deshace cuando quiera. Al **aprobarse un vínculo**, se crea el seguimiento si no existía. | ✅ Confirmada (04/12/2026) |
| D2 | Silenciar | En cada seguimiento: **silenciar todo** o **silenciar tipos** (`NUEVO_PRODUCTO`, `PROMOCION`, `CAMBIO_PRECIO`, `AVISO`). Desde 1.3.0 la reposición no se silencia: la tienda la pidió para un artículo (D10). Los avisos de **pedidos, entregas y devoluciones no son comunicados**: no se silencian ni cuentan para el límite. | ✅ Confirmada (04/12/2026) |
| D3 | Quién recibe | Solo los **seguidores**. La audiencia achica entre ellos (D4). Un cliente que dejó de seguir no recibe comunicados (Q2). | ✅ Confirmada (04/12/2026) |
| D4 | Audiencias | `SEGUIDORES` (todos), `CLIENTES` (vínculo aprobado o suspendido), `LOCALIDADES`, `ZONAS` (zonas de reparto, spec 10) y `LISTA_PRECIO` (clientes con esas listas). La localidad de una tienda es la de su **sucursal de entrega** si es cliente, y si no, la de su comercio. Desde 1.3.0:<br>• `ZONAS` alcanza **solo a clientes**; para llegar a todos los de un lugar está `LOCALIDADES`;<br>• un cliente cuya sucursal no tiene localidad usa la que tiene como cliente del proveedor, igual que el reparto;<br>• un cliente sin lista propia cuenta en la lista por defecto.<br>Antes de enviar se muestra "Le llega a 34 tiendas". | ✅ Confirmada (04/12/2026) |
| D5 | Redacción | Tipo, **título** (hasta 80 caracteres), **mensaje** (hasta 1.000), **imagen** opcional (comprimida en el navegador, en un bucket público `comunicados/{tenantId}/…`), hasta **20 artículos enlazados** de sus publicaciones y audiencia. A quien no es cliente solo le aparecen los artículos públicos. | ✅ Confirmada (04/12/2026) |
| D6 | Envío y programación | **"Enviar ahora"** o **"Programar"** para un día: sale ese día a las **8:00** (hora Argentina) con la tarea diaria (E3). La hora exacta queda para cuando haya tareas más frecuentes (Q3). Estados: `BORRADOR` → `PROGRAMADO` → `ENVIADO`; un programado se puede editar o cancelar hasta que sale. Uno enviado no se edita: se puede **retirar** (deja de verse en Novedades y, desde 1.3.0, en la campanita). Desde 1.3.0: se programa desde mañana y hasta 90 días; con la tarea diaria de Vercel sale entre las 8:00 y las 8:59; y si ese día el proveedor tiene la suscripción vencida, **no sale y vuelve a borrador**, con un aviso al proveedor. | ✅ Confirmada (04/12/2026) |
| D7 | Cómo se entrega | Al enviar:<br>1. se resuelve la audiencia;<br>2. se descartan las tiendas que silenciaron ese tipo o al proveedor;<br>3. se guarda un `ComunicadoDestinatario` por tienda;<br>4. se crea una `Notificacion` por tienda (`EntidadTipo` `COMUNICADO_PROVEEDOR`, link a la novedad), **por lotes de 1.000** (`createMany`).<br>Si un envío no termina, lo completa la tarea diaria, sin repetir a quien ya lo recibió. | ✅ Confirmada (04/12/2026) |
| D8 | Límite diario | Comunicados **manuales** enviados por día (hora Argentina): `PlanSaaS.LimiteComunicadosDiarios` (**3** en el Plan Proveedor), editable desde el superadmin. Los automáticos no cuentan. Desde 1.3.0 el cupo de un día suma los enviados (aunque se retiren) y los programados para ese día. Al llegar al límite: "Ya enviaste 3 comunicados hoy. Podés programarlo para mañana". | ✅ Confirmada (04/12/2026) |
| D9 | Productos nuevos automáticos | Al publicar, la opción **"Avisar a mis seguidores"** (apagada por defecto). Los artículos marcados en el día se **juntan** y la tarea diaria envía uno solo a las 8:00: "Distribuidora Norte sumó 15 productos" con los artículos enlazados. Audiencia: todos los seguidores, y a quien no es cliente solo le llega si hay alguno público. Desde 1.3.0, con más de 20 el título dice el total, se enlazan 20 (primero los públicos) y hay un "Ver todos los nuevos". | ✅ Confirmada (04/12/2026) |
| D10 | Reposición | En el catálogo, un artículo sin stock muestra **"Avisame cuando haya"** (`AvisoReposicion` por tienda y publicación; se puede quitar). La tarea diaria revisa las publicaciones con avisos pendientes y, si hay disponible (spec 8), avisa a esas tiendas y borra el aviso. No hace falta seguir al proveedor (Q4), y llega aunque lo tenga silenciado (1.3.0). | ✅ Confirmada (04/12/2026) |
| D11 | Novedades de la tienda | `/compras/marketplace/novedades`: los comunicados recibidos, del más nuevo al más viejo, con filtros por proveedor y tipo, marca de leído e imagen, y los artículos enlazados con "Ver" (abren el catálogo). Abrir una novedad la marca **leída**; abrir un artículo cuenta un **clic**. La lectura es por tienda: también marca leído el aviso de la campanita (1.3.0). | ✅ Confirmada (04/12/2026) |
| D12 | Preferencias | `/compras/marketplace/seguidos`: los proveedores que sigue, con "Dejar de seguir", "Silenciar" y los tipos. También desde la página del proveedor. | ✅ Confirmada (04/12/2026) |
| D13 | Métricas | En el comunicado:<br>• **alcanzados**;<br>• **leídos**;<br>• **clics**;<br>• **pedidos** en los 7 días siguientes, de tiendas alcanzadas y con algún artículo enlazado, sin contar cancelados ni rechazados.<br>Se calculan de `ComunicadoDestinatario` y los pedidos; no se guardan contadores sueltos. | ✅ Confirmada (04/12/2026) |
| D14 | Seguidores y permisos | El proveedor ve **cuántos** lo siguen y la lista (nombre de fantasía y localidad, sin datos de contacto), con "Invitar a ser cliente" (Q5). Desde 1.2.0 (`VINC-2`): como el seguidor todavía no es cliente y el proveedor no tiene sus datos fiscales, el botón **no crea una invitación de la spec 6**: le manda a la tienda una notificación **"Distribuidora Norte te invita a ser su cliente: Pedí ser cliente"**, que abre la **solicitud** de la spec 6 con los datos fiscales de la tienda ya cargados. El proveedor la aprueba como cualquier solicitud. Una sugerencia por seguidor cada 30 días. Permisos: proveedor, módulo `comunicados` (`:page`, `:get`, `:set`); tienda, `marketplace:get` para ver novedades y `marketplace:set` para seguir y silenciar. Las notificaciones `COMUNICADO_PROVEEDOR` solo se muestran a usuarios con `marketplace:get` (cambio en la API de notificaciones, E1). | ✅ Confirmada (04/12/2026) |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
enum TipoComunicado {
  NUEVO_PRODUCTO
  PROMOCION
  CAMBIO_PRECIO
  REPOSICION
  AVISO
  VISITA            // la usa la spec 18
}

enum AudienciaComunicado {
  SEGUIDORES
  CLIENTES
  LOCALIDADES
  ZONAS
  LISTA_PRECIO
  PIDIERON_AVISO    // solo reposición, no se elige a mano (1.3.0)
}

enum EstadoComunicado {
  BORRADOR
  PROGRAMADO
  ENVIADO
  RETIRADO
}

/// Cruza dos comercios, como VinculoComercial — D1, D2
model SeguimientoProveedor {
  Id                BigInt           @id @default(autoincrement())
  ProveedorTenantId BigInt
  TiendaTenantId    BigInt
  Silenciado        Boolean          @default(false)
  TiposSilenciados  TipoComunicado[]
  FechaSeguimiento  DateTime         @default(now())
  FechaSugerenciaCliente DateTime?   // una invitación cada 30 días (D14)

  @@unique([ProveedorTenantId, TiendaTenantId])
  @@index([TiendaTenantId])
}

/// En el comercio del proveedor — D5, D6
model ComunicadoProveedor {
  Id               BigInt              @id @default(autoincrement())
  TenantId         BigInt              // proveedor
  Tipo             TipoComunicado
  Titulo           String              @db.VarChar(80)
  Mensaje          String              @db.VarChar(1000)
  ImagenPath       String?             @db.VarChar(300)
  ArticuloIds      BigInt[]            // ids de Articulo del proveedor (hasta 20)
  Audiencia        AudienciaComunicado
  AudienciaRefIds  BigInt[]            // localidades, zonas o listas
  Estado           EstadoComunicado    @default(BORRADOR)
  FechaProgramada  DateTime?           @db.Date
  FechaEnvio       DateTime?
  Automatico       Boolean             @default(false)
  UsuarioCreadorId BigInt?

  Destinatarios ComunicadoDestinatario[]

  @@index([TenantId, Estado, FechaProgramada])
}

/// Una fila por tienda alcanzada — D7, D11, D13
model ComunicadoDestinatario {
  Id             BigInt    @id @default(autoincrement())
  ComunicadoId   BigInt
  TiendaTenantId BigInt
  Notificado     Boolean   @default(false) // completa un envío cortado (R3)
  FechaLectura   DateTime?
  Clics          Int       @default(0)

  @@unique([ComunicadoId, TiendaTenantId])
  @@index([TiendaTenantId, ComunicadoId])
}

/// "Avisame cuando haya" — D10
model AvisoReposicion {
  Id             BigInt   @id @default(autoincrement())
  TiendaTenantId BigInt
  PublicacionId  BigInt
  Fecha          DateTime @default(now())

  @@unique([TiendaTenantId, PublicacionId])
  @@index([PublicacionId])
}

model PublicacionArticulo {
  // ...campos anteriores
  AvisarNuevoPendiente Boolean @default(false) // D9: entra en el próximo "productos nuevos"
}

model PlanSaaS {
  // ...campos actuales
  LimiteComunicadosDiarios Int @default(3)
}
```

La migración crea el seguimiento de todos los vínculos aprobados o suspendidos que ya existen (D1).

### 5.2 Rutas

| Ruta | Métodos | Permiso | Para qué |
|---|---|---|---|
| `/api/marketplace/proveedores/[id]/seguir` | POST · DELETE | `marketplace:set` | Seguir y dejar de seguir (D1). |
| `/api/marketplace/proveedores/[id]/preferencias` | PATCH | `marketplace:set` | `{ silenciado?, tiposSilenciados? }` (D2). |
| `/api/marketplace/seguidos` | GET | `marketplace:get` | D12. |
| `/api/marketplace/novedades` | GET · PATCH | `marketplace:get` | Listado (D11); `PATCH { comunicadoId, accion: LEER \| CLIC }`. |
| `/api/marketplace/avisos-reposicion` | POST · DELETE | `marketplace:set` | D10. |
| `/api/portal-proveedor/comunicados` | GET · POST · PATCH | `comunicados:get` / `comunicados:set` | Listado con métricas (D13); crear borrador; `PATCH { id, accion: ENVIAR \| PROGRAMAR \| CANCELAR \| RETIRAR, ... }`. |
| `/api/portal-proveedor/comunicados` | PATCH · DELETE | `comunicados:set` | `accion: EDITAR` y `DELETE ?Id=` de un borrador (1.3.0). |
| `/api/portal-proveedor/comunicados/imagen` | POST | `comunicados:set` | Subir la imagen (D5, 1.3.0). |
| `/api/portal-proveedor/comunicados/audiencia` | POST | `comunicados:get` | "Le llega a N tiendas" (D4). |
| `/api/portal-proveedor/seguidores` | GET · POST | `comunicados:get` / `comunicados:set` | D14: la lista y, con POST, "Invitar a ser cliente". |
| `/api/cron/comunicados` | GET | `CRON_SECRET` | Diaria a las 8:00: programados, productos nuevos agrupados, reposiciones y envíos sin terminar (D6, D7, D9, D10). Idempotente. |
| `/api/notificaciones` (existente) | GET | el de hoy | Oculta `COMUNICADO_PROVEEDOR` a quien no tiene `marketplace:get` (D14). |

Las rutas nuevas van a [docs/API.md](../../../docs/API.md), a `permisos-rutas.test.ts` y a `tipo-comercio-rutas.test.ts`. La tienda lee el comunicado y sus artículos por `src/lib/marketplace/novedades.ts`, que usa `catalogo.ts` para los artículos.

### 5.3 Reglas

1. **R1 — Solo seguidores y nunca silenciados:** un comunicado no llega a una tienda que no sigue al proveedor, que lo silenció o que silenció ese tipo. Única excepción: la reposición que la tienda pidió (D10).
2. **R2 — Visibilidad:** a una tienda que no es cliente solo le llega un comunicado si el proveedor sigue visible (spec 14, R1) en el momento del envío; y solo ve los artículos públicos.
3. **R3 — Una vez por tienda:** `@@unique([ComunicadoId, TiendaTenantId])`; reintentar un envío no duplica ni el destinatario ni la notificación.
4. **R4 — Límite diario:** D8, contado en hora Argentina; un programado cuenta el día que sale. Al programar se cuentan los otros programados de ese día. Si al salir ya no hay cupo, sale igual: el límite se controla al programar.
5. **R5 — Lo de los pedidos no es comunicado:** los avisos de las specs 8 a 13 no pasan por esta spec ni se silencian.
6. **R6 — Cada lado en su comercio:** el comunicado vive en el proveedor; la notificación se crea en la tienda por el servicio de envío, sin otra escritura en la tienda.
7. **R7 — Multi-tenant:** el proveedor ve solo sus comunicados y seguidores; la tienda solo sus novedades y seguimientos.

### 5.4 Interfaz

**Tienda**
- En el directorio, la página del proveedor y el catálogo: botón **"Seguir"** / "Siguiendo" (con el menú Silenciar y Dejar de seguir).
- **Novedades** (D11), con la cantidad sin leer en el menú.
- **Proveedores que sigo** (D12).
- En un artículo sin stock: **"Avisame cuando haya"**.

**Proveedor — "Comunicados"** (`/portal-proveedor/comunicados`)
- Listado con estado, tipo, fecha y métricas.
- **"Nuevo comunicado"**: tipo, título, mensaje, imagen, artículos, audiencia (con "Le llega a N tiendas"), "Enviar ahora" o "Programar". Muestra el cupo del día ("Te quedan 2 hoy").
- **Seguidores**: cantidad y lista, con "Invitar a ser cliente" (manda la sugerencia "Pedí ser cliente"; "Invitado el 05/12" mientras no pasen 30 días).
- En **Publicaciones**: la casilla "Avisar a mis seguidores" al publicar.

**Superadmin**
- En el plan: "Comunicados por día".

---

## 6. Criterios de aceptación

```gherkin
Feature: Seguir proveedores y comunicados

  Scenario: Seguir sin ser cliente
    Given "Kiosco Central" no es cliente de "Distribuidora Norte", que aparece en el directorio
    When toca "Seguir"
    Then la sigue al instante, sin aprobación

  Scenario: Invitar a ser cliente a un seguidor (1.2.0)
    Given "Kiosco Central" sigue a "Distribuidora Norte" y no es su cliente
    When el proveedor toca "Invitar a ser cliente"
    Then la tienda recibe "Distribuidora Norte te invita a ser su cliente" con "Pedí ser cliente"
    And al tocarlo se abre la solicitud de la spec 6 con sus datos fiscales
    And el proveedor no puede volver a invitarla hasta dentro de 30 días

  Scenario: El cliente aprobado sigue solo
    When el proveedor aprueba el vínculo de "Kiosco Central"
    Then "Kiosco Central" sigue a "Distribuidora Norte"

  Scenario: Aviso a los clientes de una zona
    Given 34 clientes de la zona "Centro" que siguen al proveedor
    When el proveedor envía un AVISO a la zona "Centro"
    Then le llega a las 34 tiendas en la campanita y en Novedades

  Scenario: Silenciar un tipo
    Given "Kiosco Central" silenció NUEVO_PRODUCTO de "Distribuidora Norte"
    When sale un comunicado de productos nuevos
    Then a "Kiosco Central" no le llega
    And los avisos de sus pedidos le siguen llegando

  Scenario: Dejar de seguir
    Given un cliente que dejó de seguir al proveedor
    When el proveedor envía un comunicado a CLIENTES
    Then a ese cliente no le llega

  Scenario: Productos nuevos agrupados
    Given el proveedor publicó 15 artículos con "Avisar a mis seguidores" el martes
    When corre la tarea del miércoles a las 8:00
    Then sale un solo comunicado "Distribuidora Norte sumó 15 productos"

  Scenario: Límite diario
    Given el proveedor ya envió 3 comunicados manuales hoy
    When intenta enviar otro
    Then responde 429 con "Ya enviaste 3 comunicados hoy. Podés programarlo para mañana"

  Scenario: Programado
    When el proveedor programa un comunicado para el lunes 07/12
    Then sale el 07/12 a las 8:00 y queda ENVIADO

  Scenario: Reposición
    Given "Kiosco Central" tocó "Avisame cuando haya" en "Yerba 1 kg" sin stock
    When el proveedor repone y corre la tarea diaria
    Then a "Kiosco Central" le llega "Volvió a haber Yerba 1 kg" y el aviso se borra

  Scenario: Proveedor que deja de ser visible
    Given el proveedor dejó de aparecer en el directorio
    When envía un comunicado a SEGUIDORES
    Then solo les llega a sus clientes

  Scenario: Métricas
    Given un comunicado alcanzó a 210 tiendas, 96 lo abrieron y 7 hicieron un pedido con sus artículos en 7 días
    Then el proveedor ve 210 alcanzados, 96 leídos y 7 pedidos

  Scenario: Usuario sin permiso de Marketplace
    Given un cajero de la tienda sin marketplace:get
    Then no ve las notificaciones de comunicados

  Scenario: Reintento sin duplicados
    Given un envío que se cortó después de 1.000 tiendas
    When lo completa la tarea diaria
    Then ninguna tienda lo recibe dos veces
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Unitario (`src/lib/comunicados/*.test.ts`) | Resolución de audiencias (D4) con silencios (R1) y visibilidad (R2), límite diario en hora Argentina (D8, R4), agrupación de productos nuevos (D9), métricas (D13). |
| Integración | Envío por lotes e idempotencia (D7, R3) y la tarea diaria. |
| API (`marketplace/proveedores/[id]/seguir`, `preferencias`, `seguidos`, `novedades`, `avisos-reposicion`, `portal-proveedor/comunicados/**`, `seguidores`, `cron/comunicados`, `notificaciones`) | Cada camino de §6; permisos; multi-tenant (R7); 429 del límite; la notificación oculta sin `marketplace:get`. Se suman a `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts`. |
| Componente | Botón Seguir con su menú, Novedades, Proveedores que sigo, Nuevo comunicado (audiencia y cupo), Seguidores. |
| E2E | La fase 14 suma: la tercera tienda sigue al proveedor, el proveedor envía un aviso y la tienda lo ve en Novedades. Suite completa al cerrar. |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/comunicados src/lib/marketplace src/app/api/marketplace src/app/api/portal-proveedor src/app/api/notificaciones src/app/api/cron
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate        # seguimientos, comunicados, destinatarios, avisos de reposición y límite por plan (la aplica el líder)
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_comunicados` | §5.1, con el seguimiento de los vínculos existentes y el bucket `comunicados`. |
| `src/lib/comunicados/` (nuevo): `audiencia.ts`, `envio.ts`, `limite.ts`, `automaticos.ts`, `metricas.ts` | D4 a D10 y D13. |
| `src/lib/marketplace/novedades.ts`, `seguimiento.ts` (nuevos) | Lado tienda (D1, D2, D11, D12). |
| `src/lib/vinculos/` (spec 6) | Seguir al aprobar un vínculo. |
| `src/app/api/marketplace/**`, `src/app/api/portal-proveedor/comunicados/**`, `.../seguidores`, `src/app/api/cron/comunicados` y `vercel.json` | §5.2. |
| `src/app/api/notificaciones/route.ts` | Filtro por permiso (D14). |
| `src/app/(dashboard)/compras/marketplace/novedades`, `.../seguidos`, `src/app/(dashboard)/portal-proveedor/comunicados` (y `seguidores`) | Pantallas. |
| `src/lib/constants/permissions.ts`, `Sidebar.tsx` | Módulo `comunicados`. |
| `docs/API.md`, documento del portal, `docs/modules/notificaciones` | Documentación. |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md). Las notificaciones se crean con `src/lib/notificaciones/notificar.ts`, ampliado con un envío por lotes a varios comercios. Fechas y cupo en hora Argentina (`rangoFechas.ts`). Textos en lenguaje simple ("Seguir", "Siguiendo", "Le llega a 34 tiendas", "Avisame cuando haya").

---

## 11. Límites

- **Siempre:** respetar silencios y visibilidad (R1, R2); envíos idempotentes (R3); la suite completa de E2E al cerrar.
- **Preguntar antes:** que un comunicado llegue a quien no sigue al proveedor; mostrar datos de contacto de los seguidores; sumar email o WhatsApp; subir el límite diario por defecto.
- **Nunca:** silenciar avisos de pedidos (R5); duplicar un envío; enviar comunicados de un proveedor oculto a tiendas que no son sus clientes.

---

## 12. Preguntas resueltas (04/12/2026)

El usuario aprobó las seis propuestas.

| # | Pregunta | Resolución |
|---|---|---|
| Q1 | ¿Seguir es **inmediato**, sin que el proveedor apruebe? | **Sí**: seguir solo sirve para recibir novedades y lo público del catálogo. Comprar sigue pidiendo el vínculo aprobado. |
| Q2 | Si un **cliente deja de seguir**, ¿le siguen llegando los comunicados para clientes (por ejemplo, "no hay reparto el lunes")? | **No**: se respeta lo que eligió. Lo importante de sus pedidos (facturado, en reparto, entregado) le sigue llegando, porque no son comunicados. Si al proveedor le hace falta, puede escribirle por WhatsApp. |
| Q3 | Con la tarea **una vez por día** (Vercel Hobby), ¿programar por **día** alcanza? | **Sí por ahora**: el programado sale ese día a las 8:00. La hora exacta, y que la reposición avise enseguida, quedan para cuando el plan de Vercel permita tareas más seguidas (va al ROADMAP, junto con lo de las reservas). |
| Q4 | **"Avisame cuando haya"**, ¿lo puede usar una tienda que no sigue al proveedor? | **Sí**: es un aviso puntual sobre un artículo que ve en el catálogo, no un comunicado general. Se borra después de avisar. |
| Q5 | ¿El proveedor puede ver **quiénes lo siguen**? | **Sí**, nombre de fantasía y localidad, sin teléfono ni email, con el botón "Invitar a ser cliente". Seguir es una acción visible, como en cualquier red. |
| Q6 | ¿El límite de **3 comunicados manuales por día** está bien? | **Sí, para empezar**, y el superadmin lo puede cambiar por plan. Los automáticos (productos nuevos agrupados, reposición) no cuentan. |
