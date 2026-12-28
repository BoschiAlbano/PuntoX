# 🧭 Especificación Técnica (SDD): Módulo de preventa — activación, zonas y cartera

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-CALLE-001` |
| **Versión** | `1.3.1` |
| **Estado** | ✅ **APROBADA** (fase 1 de SDD): el usuario aprobó el texto el 06/12/2026 y, el 28/12/2026, la 1.3.0 con el [plan](plan.md) y las [tareas](task.md); implementada y cerrada el 28/12/2026 |
| **Fecha de actualización** | 2026-12-28 |
| **Módulos relacionados** | Perfil del proveedor, Perfiles y permisos, Empleados y usuarios, Clientes, Zonas de reparto, Vínculos (invitación) |
| **Mapa** | [Portal de Proveedores](../README.md) — spec 18, etapa 4 (módulo de calle, opcional) |
| **Reglas** | [flujo-y-reglas](../flujo-y-reglas.md): es la dueña de `CALLE-8`; el panel muestra lo de `STOCK-7` y `STOCK-8` |
| **Borrador de origen** | [portal-proveedores-marketplace.md](../../../docs/archivo/portal-proveedores-marketplace.md) §5 (intro), §5.1, §5.2, §5.3 (zonas de venta y ruta), §5.7 (panel), §2.6.5 (`/portal-proveedor/preventa`, `zonas`, `cartera`), §7.2 (perfiles predefinidos), §8.2 (`CarteraCliente`, `ZonaVenta`) · `PROV-D20` |
| **Depende de** | [SPEC-PROV-006](../pedidos-b2b-venta/spec.md) (el circuito de pedido y venta que la calle va a usar); usa [SPEC-PROV-002](../tenant-proveedor/spec.md) (plan y permisos), [SPEC-PROV-003](../vinculos-comerciales/spec.md) (invitación) y [SPEC-PROV-007](../fecha-entrega-zonas/spec.md) (zonas de reparto) |
| **Habilita** | La vista de calle del preventista (spec 19) y la del repartidor (spec 20) |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-04 | Borrador: relevamiento, decisiones D1 a D12 propuestas y preguntas Q1 a Q6. |
| 1.1.0 | 2026-12-04 | Spec aprobada por el usuario: D1 a D12 confirmadas y Q1 a Q6 resueltas con la propuesta (frecuencia cada 1, 2 o 4 semanas; preventista por cliente; zonas de venta distintas de las de reparto; sin mapa propio; perfiles Preventista y Repartidor; al apagar se conservan los datos). |
| 1.1.1 | 2026-12-05 | Se actualizan referencias, sin cambiar decisiones: la autoventa (spec 22) y el ticket por Bluetooth (spec 23) se descartaron, la calle no factura (spec 19, 1.3.0) y la "caja de calle" pasó a ser cobros a rendir (spec 20). |
| 1.2.0 | 2026-12-05 | Cambio propuesto por la revisión del flujo completo ([flujo-y-reglas](../flujo-y-reglas.md)); falta que el usuario apruebe el texto. **Acceso al depósito** (`CALLE-8`, nueva D13): todo lo de la calle pasa en el depósito de pedidos, y `getAuthContext` rechaza una sucursal que el usuario no tiene asignada; la pantalla de preventistas y repartidores lo muestra y lo asigna. **Panel** (D11): suma las cargas abiertas del preventista, los faltantes de mercadería con su costo (spec 19), los pedidos "Entregado sin facturar hace N días" (spec 9) y las rendiciones sin recibir (spec 20; antes decía "cajas sin rendir"). Escenarios nuevos. |
| 1.2.1 | 2026-12-06 | **Spec aprobada por el usuario** (06/12/2026): aprobó el texto completo, con las decisiones y las propuestas de las versiones anteriores. Sin cambios de contenido. |
| 1.3.0 | 2026-12-28 | Aprobada con el plan. **Mapa** con MapLibre y OpenFreeMap (cambian D9 y Q4) y **"Buscar por dirección"**; el perfil Preventista **sin consulta de artículos**, que muestra el costo (D3); el administrador es preventista solo si tiene el perfil (D4); los días de una zona no cambian solos los de sus clientes (D7). Correcciones de §12.2. |
| 1.3.1 | 2026-12-28 | Pedido del usuario al probarla: sin ubicación cargada, el mapa del cliente se abre en la **localidad del proveedor** y no en todo el país (D9). |

---

## 1. Objetivo

Preparar el **módulo opcional de preventa** (`PROV-D20`, incluido en el Plan Proveedor) para las distribuidoras que salen a la calle con preventistas. Esta spec hace la parte de oficina:
- **activar** el módulo, con los **perfiles predefinidos** Preventista y Repartidor;
- armar las **zonas de venta**;
- asignar a cada cliente su **preventista, sus días de visita y su frecuencia** (la **cartera**);
- calcular la **ruta del día** de cada preventista;
- ver un **panel** de la fuerza de venta.

Lo que el preventista hace con el teléfono (visitas, pedidos, entregas en el momento y devoluciones) es de la spec 19; el repartidor y los cobros a rendir, de la spec 20.

**Para quién:**
- La **administración del proveedor**, que hoy lleva la cartera en una planilla.
- Los **preventistas**, que van a ver su ruta en la spec 19.

**Éxito:**
1. "Distribuidora Norte" activa la preventa. Da de alta a Juan como empleado con el perfil "Preventista" y crea la zona de venta "Centro" (lunes y jueves), unida a la zona de reparto "Centro".
2. Elige 80 clientes y les asigna, en una sola acción, la zona "Centro", el preventista Juan y la frecuencia semanal.
3. A dos kioscos les cambia la frecuencia a "cada 2 semanas", y a "Almacén Don Pepe" le anota "cierra a la siesta".
4. El lunes, el panel muestra que Juan tiene 41 clientes para visitar hoy, que 3 clientes de su cartera tienen deuda vencida y que vendió $1.240.000 a su cartera en la semana.

---

## 2. Estado actual del código

Relevado el 04/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | **Empleados** (`Persona_Empleado`) con su **usuario**. **Perfiles** por comercio (`Perfiles`, tipo `ADMINISTRADOR` o `EMPLEADO`) con sus permisos (`PerfilPermiso`). El alta del comercio crea solo el perfil Administrador; los demás los arma el comercio en Roles. No hay perfiles predefinidos de empleado. | `prisma/schema.prisma`, `src/app/actions/register-tenant.ts`, `api/roles/route.ts` |
| E2 | Permisos de tres niveles por módulo, con los tipos de comercio que los ven (spec 2). Los permisos de la calle se definen en las specs 18 a 22. | `src/lib/constants/permissions.ts`, [SPEC-PROV-002](../tenant-proveedor/spec.md) |
| E3 | `Persona_Cliente` con dirección y localidad, lista de precios, cuenta corriente, límite y plazo (spec 3). | `prisma/schema.prisma` |
| E4 | Con la spec 6: el vínculo asocia un cliente a una tienda en PuntoX (`PersonaClienteId @unique`) y la invitación por link. Con la spec 10: zonas de reparto con localidades y días. | specs 6 y 10 |
| E5 | `src/lib/tenant/modulos.ts` es el único lugar del frontend que decide qué módulos se ven. | spec 2 |

---

## 3. Alcance

**Incluye:**
- `PerfilProveedor.ModuloPreventaActivo` y la pantalla para **activar o desactivar** el módulo.
- Los **perfiles predefinidos** "Preventista" y "Repartidor", y los permisos nuevos del módulo de calle.
- **Zonas de venta** (`/portal-proveedor/preventa/zonas`).
- **Cartera** (`/portal-proveedor/preventa/cartera`): preventista, zona, días, frecuencia, orden, ubicación, horario y observaciones de cada cliente, con acciones masivas, e "Invitar a PuntoX".
- La función **`rutaDelDia()`**.
- El **panel de preventa** (`/portal-proveedor/preventa`), con lo que ya existe (cartera, pedidos, ventas y deuda). Las specs 19 y 20 le suman visitas, cobros, rendiciones, cargas y faltantes de mercadería.
- El **acceso de la calle al depósito de pedidos** (D13).

**No incluye:**
- La vista `/calle`, las visitas, el pedido con origen `PREVENTISTA` y el comunicado `VISITA` (spec 19).
- El repartidor en el teléfono, los cobros a rendir y la rendición (spec 20).
- Calcular solo el mejor recorrido por las calles u ordenar por cercanía.
- Comisiones de los preventistas (posterior).

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | Activar | `PerfilProveedor.ModuloPreventaActivo` (apagado por defecto). Lo prende o apaga el **administrador** desde el perfil comercial. Sin costo extra: va en el Plan Proveedor. Al prenderlo se crean los perfiles predefinidos (D3) y aparece el menú **"Preventa"**. Al apagarlo se ocultan el menú y `/calle`, y **se conservan los datos** (Q6). | ✅ Confirmada (04/12/2026) |
| D2 | Permisos nuevos | Solo para proveedores con el módulo activo:<br>• **`preventa`** (`:page`, `:get`, `:set`): la administración de zonas, cartera y panel;<br>• **`calle_preventa`**: lo que hace el preventista en `/calle` (lo usa la spec 19);<br>• **`calle_reparto`**: lo que hace el repartidor (lo usa la spec 20).<br>`modulos.ts` los muestra solo con el módulo activo, y las rutas responden 403 si está apagado. | ✅ Confirmada (04/12/2026) |
| D3 | Perfiles predefinidos | Al activar, si no existen, se crean **"Preventista"** (`calle_preventa`; desde 1.3.0 sin consulta de artículos, porque ese permiso muestra el costo) y **"Repartidor"** (`calle_reparto`). Quedan marcados con `Perfiles.Clave` (`PREVENTISTA`, `REPARTIDOR`). Las specs 19 y 20 les suman sus permisos con una migración, **solo a los marcados**. El comercio los puede editar como cualquier perfil. Un empleado puede tener los dos (Q5). | ✅ Confirmada (04/12/2026) |
| D4 | Quién es preventista | Un **usuario del comercio con permiso `calle_preventa`**, no un tipo de usuario nuevo. Lo tiene por un perfil: el administrador aparece solo si además tiene uno (1.3.0). Los selectores de preventista muestran solo esos usuarios, activos. | ✅ Confirmada (04/12/2026) |
| D5 | Zonas de venta | `ZonaVenta` por comercio:<br>• nombre;<br>• **preventista sugerido**;<br>• **días de visita** (1 = lunes … 7 = domingo);<br>• **zona de reparto** opcional (spec 10), de la que se muestran los días de entrega ("se entrega martes y viernes").<br>Las cargas y la fecha de entrega siguen usando las zonas de reparto. Baja lógica; una zona con clientes no se borra de verdad. | ✅ Confirmada (04/12/2026) |
| D6 | Cartera | `CarteraCliente`, 1:1 con el cliente, con:<br>• **preventista** y **zona de venta**;<br>• **días de visita** (por defecto, los de la zona);<br>• **frecuencia**: cada 1, 2 o 4 semanas, con una **fecha de referencia** (Q1);<br>• **orden en la ruta**;<br>• **ubicación** (latitud y longitud, opcional);<br>• **horario de atención** y **observaciones**.<br>Un cliente sin cartera no está en ninguna ruta. Si el cliente tiene tienda en PuntoX, se ve por su vínculo (spec 6), sin repetir el dato. | ✅ Confirmada (04/12/2026) |
| D7 | Preventista por cliente | El preventista se guarda **en cada cliente**. Al asignar una zona, se propone el preventista de la zona, que se puede cambiar. Cambiar el preventista de una zona **no** cambia los clientes ya asignados; hay una acción para pasar todos los clientes de la zona al nuevo (Q2). Desde 1.3.0, lo mismo con los **días**: al guardar la zona pregunta si pasarlos, e informa los clientes con días propios, que no se tocan salvo que se elija incluirlos. | ✅ Confirmada (04/12/2026) |
| D8 | Ruta del día | `rutaDelDia(preventistaId, fecha)` en `src/lib/preventa/ruta.ts`, pura. Toma los clientes de su cartera:<br>• cuyo día de visita es el de la fecha;<br>• y que tocan por frecuencia, es decir, cuando las semanas desde la fecha de referencia son múltiplo de la frecuencia.<br>Los ordena por **orden en la ruta** y después por dirección. La usan el panel (D11) y la spec 19. Las fechas van en hora Argentina. | ✅ Confirmada (04/12/2026) |
| D9 | Ubicación | La ubicación se carga **pegando un link de Google Maps** (se toman las coordenadas), **marcándola en el mapa** o con **"Buscar por dirección"** (Georef; propone y la persona confirma), las dos desde 1.3.0, o, en la spec 19, con **"Guardar ubicación"** desde el teléfono en la visita. Se muestra "Abrir en Google Maps" con las coordenadas o, si no hay, con la dirección (Q4). Sin ubicación cargada, el mapa se abre en la localidad del proveedor: la de Configuración, si no la de su depósito de pedidos y, si no hay ninguna o el servicio no responde, en Argentina (1.3.1). | ✅ Confirmada (04/12/2026) |
| D10 | Pantalla de cartera | `GenericCrud` sobre los clientes del comercio:<br>• **columnas:** cliente, localidad, zona, preventista, días, frecuencia, tienda en PuntoX (sí o no) y saldo;<br>• **filtros:** zona, preventista, "sin asignar", localidad y día;<br>• **acciones masivas:** asignar zona, preventista, días o frecuencia, y quitar de la cartera;<br>• **edición:** en modal;<br>• **cliente sin tienda en PuntoX:** **"Invitar a PuntoX"** (la invitación de la spec 6, por WhatsApp).<br>El orden de la ruta se ajusta en la vista "Ruta" de un preventista y un día, con subir y bajar. | ✅ Confirmada (04/12/2026) |
| D11 | Panel de preventa | `/portal-proveedor/preventa`, por preventista y período:<br>• clientes en cartera;<br>• **clientes para visitar hoy** (D8);<br>• pedidos y monto vendido **a su cartera**;<br>• clientes con **deuda vencida** (spec 3) y su monto;<br>• clientes **sin compras** en los últimos 30 días.<br>Las specs 19 y 20 suman visitas, no visitados, cobros y rendiciones sin recibir. Desde 1.2.0 suman también: las **cargas abiertas** del preventista (salida, lo que lleva y lo entregado, spec 19); los **faltantes de mercadería** del período (bajas "Faltante en calle" a su nombre, con su costo, `STOCK-8`); y los pedidos **"Entregado sin facturar hace N días"** (spec 9, `STOCK-7`). | ✅ Confirmada (04/12/2026) · 1.2.0: ✅ aprobado (06/12/2026) |
| D12 | Lo que ve cada uno | La administración (`preventa:get`) ve todo. El preventista **solo ve su cartera** en `/calle` (spec 19). Los perfiles predefinidos **no** incluyen las pantallas generales de Clientes o Cuentas corrientes, que muestran a todos los clientes. | ✅ Confirmada (04/12/2026) |
| D13 | Acceso al depósito (1.2.0, `CALLE-8`) | Todo lo que hace la calle (pedidos, entregas en el momento, cobros a rendir, cargas) pasa **en el depósito de pedidos**, y `/calle` manda siempre su `x-sucursal-id`. Como `getAuthContext` rechaza una sucursal que el usuario no tiene asignada, el preventista y el repartidor necesitan el depósito en `UsuarioSucursal`. La pantalla de preventistas (y la de repartidores, spec 20) muestra la columna **"Depósito"** con "Sin acceso" y la acción **"Dar acceso al depósito"**, que lo suma sin cambiar su sucursal por defecto (salvo que no tenga ninguna). Al abrir `/calle` sin ese acceso: "Pedile al administrador que te dé acceso a Casa Central". Si el depósito cambia (`STOCK-12`), la misma pantalla marca a quienes les falta el nuevo. No toca la pantalla de usuarios del núcleo. | ✅ Aprobada (06/12/2026) |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
model PerfilProveedor {
  // ...campos anteriores
  ModuloPreventaActivo Boolean @default(false)
}

model Perfiles {
  // ...campos actuales
  /// Perfil predefinido del sistema (PREVENTISTA, REPARTIDOR). SPEC-CALLE-001 D3
  Clave String? @db.VarChar(30)

  @@unique([TenantId, Clave])
}

/// SPEC-CALLE-001 D5
model ZonaVenta {
  Id                   BigInt  @id @default(autoincrement())
  TenantId             BigInt
  Nombre               String  @db.VarChar(80)
  PreventistaUsuarioId BigInt?
  DiasVisita           Int[]   // 1 = lunes … 7 = domingo
  ZonaRepartoId        BigInt?
  EstaEliminado        Boolean @default(false)
  // Nombre único entre las activas: se controla al guardar (1.3.0)
}

/// 1:1 con Persona_Cliente del proveedor — D6
model CarteraCliente {
  PersonaClienteId     BigInt    @id
  TenantId             BigInt
  PreventistaUsuarioId BigInt?
  ZonaVentaId          BigInt?
  DiasVisita           Int[]
  FrecuenciaSemanas    Int       @default(1)   // 1, 2 o 4
  FechaReferencia      DateTime  @db.Date       // ancla de la frecuencia
  OrdenRuta            Int?
  Latitud              Decimal?  @db.Decimal(9, 6)
  Longitud             Decimal?  @db.Decimal(9, 6)
  HorarioAtencion      String?   @db.VarChar(150)
  Observaciones        String?   @db.VarChar(500)
  FechaActualizacion   DateTime  @updatedAt

  @@index([TenantId, PreventistaUsuarioId])
  @@index([TenantId, ZonaVentaId])
}
```

### 5.2 Rutas

| Ruta | Métodos | Permiso | Para qué |
|---|---|---|---|
| `/api/portal-proveedor/perfil` (spec 2) | PATCH | Administrador | Suma `moduloPreventaActivo` (D1); al prenderlo crea los perfiles predefinidos (D3) en la misma transacción. |
| `/api/portal-proveedor/preventa/zonas` | GET · POST · PATCH · DELETE | `preventa:get` / `preventa:set` | Zonas de venta (D5); `PATCH { id, accion: REASIGNAR_CLIENTES }` (D7). |
| `/api/portal-proveedor/preventa/cartera` | GET · PATCH | `preventa:get` / `preventa:set` | Listado paginado con filtros; edición de un cliente; `PATCH { ids, accion: ASIGNAR \| QUITAR, ... }` masivo (D10). |
| `/api/portal-proveedor/preventa/ruta` | GET · PATCH | `preventa:get` / `preventa:set` | `?preventistaId=&fecha=` → `rutaDelDia()` (D8); `PATCH` reordenar. |
| `/api/portal-proveedor/preventa/ubicacion` | POST | `preventa:set` | `{ link }` o `{ direccion, localidadId }` → coordenadas propuestas; no guarda (1.3.0). |
| `/api/portal-proveedor/preventa/panel` | GET | `preventa:get` | D11. |
| `/api/portal-proveedor/preventa/preventistas` | GET · PATCH | `preventa:get` / `preventa:set` | Usuarios con `calle_preventa` (D4), con su acceso al depósito; `PATCH { usuarioId, accion: DAR_ACCESO_DEPOSITO }` (D13, 1.2.0). |

Todas responden 403 si el comercio no es proveedor o el módulo está apagado. Van a [docs/API.md](../../../docs/API.md), a `permisos-rutas.test.ts` y a `tipo-comercio-rutas.test.ts`.

### 5.3 Reglas

1. **R1 — Módulo apagado = nada de calle:** sin `ModuloPreventaActivo`, las rutas de preventa y de calle responden 403 y el menú no las muestra, aunque el usuario tenga los permisos.
2. **R2 — Perfiles idempotentes:** prender, apagar y volver a prender el módulo no duplica perfiles (`@@unique([TenantId, Clave])`) ni pisa los cambios que hizo el comercio.
3. **R3 — Preventista válido:** el preventista de una zona o de un cliente es un usuario activo del comercio con `calle_preventa`; si no, 400.
4. **R4 — Cartera del comercio:** cada `CarteraCliente` es de un cliente del comercio de la sesión.
5. **R5 — Valores válidos:** días de 1 a 7 sin repetir, frecuencia 1, 2 o 4, latitud de −90 a 90, longitud de −180 a 180.
6. **R6 — Ruta pura y en hora Argentina:** `rutaDelDia()` no lee la base, para testearla; "hoy" y el día de la semana salen de `rangoFechas.ts`.
7. **R7 — Un preventista dado de baja:** sus clientes quedan "sin preventista" en la cartera y el panel lo avisa; no se borran asignaciones en silencio.

### 5.4 Interfaz

**Perfil comercial**
- El bloque **"Preventa"** con el interruptor "Usar el módulo de preventa" y lo que hace: "Crea los perfiles Preventista y Repartidor y suma el menú Preventa".

**Menú "Preventa"** (con el módulo activo)
- **Panel** (D11): tarjetas por preventista y tabla de clientes con deuda vencida y sin compras.
- **Zonas de venta** (D5): `GenericCrud`.
- **Cartera** (D10): tabla con filtros, acciones masivas, edición en modal (con "Pegar link de Google Maps" y "Abrir en Google Maps") e "Invitar a PuntoX".
- **Ruta**: un preventista y un día, con el orden editable.

**Empleados y Roles**
- Los perfiles "Preventista" y "Repartidor" con la marca "Predefinido".

---

## 6. Criterios de aceptación

```gherkin
Feature: Módulo de preventa: activación, zonas y cartera

  Scenario: Activar el módulo
    Given "Distribuidora Norte" con el módulo de preventa apagado
    When el administrador lo prende
    Then se crean los perfiles "Preventista" y "Repartidor"
    And aparece el menú "Preventa"

  Scenario: Apagar y volver a prender
    Given el módulo activo con zonas y cartera cargadas
    When se apaga y se vuelve a prender
    Then las zonas y la cartera siguen ahí
    And no hay perfiles repetidos

  Scenario: Módulo apagado
    Given el módulo apagado
    When un usuario con preventa:get llama a la cartera
    Then responde 403

  Scenario: Asignación masiva
    Given 80 clientes de la localidad Centro sin cartera
    When la administración les asigna la zona "Centro" y el preventista Juan
    Then los 80 quedan con Juan, la zona y los días lunes y jueves

  Scenario: Ruta del día semanal
    Given 41 clientes de Juan con visita los lunes y frecuencia semanal
    When se consulta la ruta de Juan del lunes 07/12
    Then aparecen los 41, en el orden de la ruta

  Scenario: Cada 2 semanas
    Given un cliente con visita los lunes, frecuencia de 2 semanas y referencia el 07/12
    Then está en la ruta del 07/12 y del 21/12, y no en la del 14/12

  Scenario: Preventista inválido
    When se asigna como preventista a un usuario sin calle_preventa
    Then responde 400

  Scenario: Cambiar el preventista de una zona
    Given la zona "Centro" con Juan y 80 clientes
    When se cambia el preventista de la zona a Ana sin reasignar
    Then los 80 clientes siguen con Juan
    When se usa "Pasar los clientes de la zona a Ana"
    Then los 80 quedan con Ana

  Scenario: Ubicación desde un link
    When se pega un link de Google Maps con las coordenadas -38.7183,-62.2663
    Then el cliente queda con esa latitud y longitud

  Scenario: Invitar a PuntoX
    Given un cliente de la cartera sin tienda en PuntoX
    When la administración toca "Invitar a PuntoX"
    Then se genera la invitación de la spec 6 para enviar por WhatsApp

  Scenario: Panel
    Given Juan con 3 clientes con deuda vencida
    Then el panel muestra "3 clientes con deuda vencida" con el monto

  Scenario: Panel con la carga y los faltantes (1.2.0, con la spec 19)
    Given Juan volvió con una caja de menos y tiene un pedido entregado sin facturar hace 2 días
    Then el panel muestra "Faltantes: 1 caja de Coca-Cola ($12.000)" y "1 pedido entregado sin facturar hace 2 días"

  Scenario: Preventista sin acceso al depósito (1.2.0)
    Given Juan tiene el perfil Preventista y solo la sucursal Local Centro
    Then la pantalla de preventistas lo muestra "Sin acceso" al depósito Casa Central
    And al tocar "Dar acceso al depósito" puede trabajar en /calle y su sucursal por defecto no cambia
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Unitario (`src/lib/preventa/ruta.test.ts`) | D8: días, frecuencia 1, 2 y 4 con fecha de referencia, cambio de mes y de año, orden, hora Argentina (R6). |
| Unitario (`src/lib/preventa/ubicacion.test.ts`) | Coordenadas desde links de Google Maps en sus formatos comunes; rechazos (R5). |
| API (`portal-proveedor/perfil` con el módulo, `preventa/zonas`, `cartera`, `ruta`, `panel`, `preventistas`) | Cada camino de §6; R1 (403 con el módulo apagado), R2 (perfiles idempotentes), R3, R4, multi-tenant. Se suman a `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts`. |
| Unitario (`modulos.test.ts`, se amplía) | Los permisos de calle solo con el módulo activo. |
| Componente | Interruptor del módulo, zonas, cartera con acciones masivas, ruta con reordenar, panel. |
| E2E | Una fase nueva del módulo de calle (`e2e/journey/18-preventa.spec.ts`), que arranca acá: activar, crear zona, asignar cartera y ver la ruta. Las specs 19 a 24 la amplían. Suite completa al cerrar. |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/preventa src/lib/tenant src/app/api/portal-proveedor
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate        # preventa: módulo, perfiles con clave, zonas de venta y cartera (la aplica el líder)
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_preventa_cartera` | §5.1. |
| `src/lib/preventa/` (nuevo): `ruta.ts`, `ubicacion.ts`, `perfiles.ts`, `panel.ts` | D3, D8, D9, D11. |
| `src/lib/constants/permissions.ts`, `src/lib/tenant/modulos.ts` | Permisos `preventa`, `calle_preventa` y `calle_reparto`, visibles con el módulo activo (D2). |
| `src/app/api/portal-proveedor/preventa/**` (nuevo), `.../perfil` | §5.2. |
| `src/app/(dashboard)/portal-proveedor/preventa` (panel, `zonas`, `cartera`, `ruta`) (nuevos) y el perfil | Pantallas. |
| `Sidebar.tsx` | Menú "Preventa". |
| `e2e/journey/18-preventa.spec.ts` (nuevo) | Fase E2E del módulo. |
| `docs/API.md`, `docs/modules/` (preventa), documento del portal | Documentación. |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md). La ruta es una función pura; fechas en hora Argentina con `rangoFechas.ts`. El módulo se consulta en un solo lugar (`modulos.ts` en el frontend y un helper en el servidor). Textos en lenguaje simple ("Para visitar hoy", "Cada 2 semanas", "Sin preventista", "Invitar a PuntoX").

---

## 11. Límites

- **Siempre:** el 403 con el módulo apagado (R1); perfiles idempotentes (R2); tests de la ruta con fechas límite; la suite completa de E2E al cerrar.
- **Preguntar antes:** usar una API de mapas paga; dar a los perfiles predefinidos acceso a las pantallas generales de Clientes; borrar de verdad zonas o carteras.
- **Nunca:** cobrar aparte el módulo (`PROV-D20`); pisar los cambios del comercio en los perfiles predefinidos; mostrar a un preventista clientes fuera de su cartera.

---

## 12. Preguntas resueltas (04/12/2026)

El usuario aprobó las seis propuestas.

| # | Pregunta | Resolución |
|---|---|---|
| Q1 | ¿Cómo se define la **frecuencia** de visita? | **Cada 1, 2 o 4 semanas**, con una fecha de referencia ("cada 2 semanas desde el lunes 07/12"). Es más simple y previsible que "quincenal" o "mensual", que no siempre caen el mismo día. |
| Q2 | ¿El preventista se asigna **por zona** o **por cliente**? | **Por cliente**, con el de la zona como sugerencia. En la calle pasa que un preventista atiende a algunos clientes de otra zona. Hay una acción para pasar toda la zona a otro preventista. |
| Q3 | ¿Qué relación tienen las **zonas de venta** con las **zonas de reparto**? | Son distintas: la de venta es por dónde pasa el preventista; la de reparto, por dónde pasa el camión. La de venta puede apuntar a una de reparto para mostrar los días de entrega. Las cargas siguen con las de reparto. |
| Q4 | ¿Hace falta un **mapa** dentro de PuntoX? | *Reemplazada por Q7.* **No por ahora**: la ubicación se carga pegando un link de Google Maps o desde el teléfono en la visita, y se abre en Google Maps. Un mapa propio necesita una API paga; queda para después. |
| Q5 | ¿Qué perfiles se crean al activar? | **"Preventista" y "Repartidor"**, editables. Un empleado puede tener los dos. |
| Q6 | Si el proveedor **apaga el módulo**, ¿qué pasa con los datos? | **Se conservan**: se ocultan el menú y `/calle`, y nadie puede usarlos. Al volver a prenderlo, todo sigue como estaba. |

### 12.1 Resueltas al aprobar el plan (28/12/2026)

| # | Pregunta | Resolución |
|---|---|---|
| Q7 (PQ1) | ¿Sumamos un mapa? | **Sí, MapLibre con OpenFreeMap:** gratis, sin clave y con uso comercial permitido. Si no carga, todo lo demás funciona igual. |
| Q8 (PQ2) | ¿"Buscar por dirección"? | **Sí, cliente por cliente**, con Georef. Viajan solo la dirección y la localidad. |
| Q9 (PQ3) | ¿El Preventista consulta artículos? | **No con `productos:get`**, que muestra el costo. Los ve desde `/calle` (spec 19). |
| Q10 (PQ4) | ¿El dueño puede tener cartera? | **Sí, si además tiene el perfil Preventista.** |
| Q11 (PQ5) | ¿Cambiar los días de una zona cambia los de sus clientes? | **No solos:** pregunta al guardar. |

### 12.2 Correcciones (28/12/2026)

| # | Corrección |
|---|---|
| C1 | **Link corto de Google Maps:** el que comparte el teléfono (`maps.app.goo.gl/…`) no trae las coordenadas. El servidor lo abre para obtenerlas, y solo si es de Google. |
| C2 | **Orden de la ruta:** es un solo número por cliente, aunque se lo visite dos días. Al reordenar los lunes, se intercambian lugares solo entre los clientes de esa ruta. Si alguno también se visita los jueves, la pantalla avisa que ese orden vale para los dos días. |
| C3 | **Frecuencia:** las semanas se cuentan de lunes a domingo. Así, un cliente que se visita lunes y jueves cada 2 semanas cae los dos días en la misma semana. La fecha de referencia propuesta es la próxima visita. |
| C4 | **Preventista dado de baja:** un empleado se borra de verdad si no tiene movimientos. En ese caso el cliente queda "Sin preventista". Si está bloqueado o perdió el permiso, se conserva su nombre con el aviso "Ya no es preventista". El panel cuenta los dos casos. |
| C5 | **Perfiles con el mismo nombre:** si el comercio ya creó un rol "Preventista", el predefinido se llama "Preventista (PuntoX)". El rol del comercio no se toca. |
| C6 | **Editar un rol con el módulo apagado** no debe borrarle los permisos de calle que no se ven en pantalla. El servidor los conserva. |
| C7 | **"Invitar a PuntoX"** necesita `vinculos:set`, como hoy. Sin ese permiso, el botón no aparece. Sin CUIT, avisa que falta cargarlo. |
| C8 | **"Vendió a su cartera"** suma todo lo vendido a sus clientes de hoy, también lo del local, menos las devoluciones. No es lo que vendió el preventista: eso llega con la spec 19. |
| C9 | **"Dar acceso al depósito"** queda en la auditoría, solo sirve para el depósito de pedidos y para usuarios con permiso de calle. Puede tardar hasta 30 segundos en notarse. |
| C10 | **Clientes dados de baja** y el Consumidor Final no aparecen en la cartera ni en la ruta. Al reactivar un cliente, vuelve con su cartera. |
| C11 | **Panel:** las cargas, los faltantes, los "entregado sin facturar" y las rendiciones necesitan las specs 19 y 20. Se suman ahí, y no se muestran tarjetas vacías. |
| C12 | **Hasta la spec 19**, un empleado con el perfil Preventista entra y ve solo el inicio. La pantalla de activación lo aclara. |
| C13 | **Fase E2E:** la 14 ya existe; esta es la **18**, `e2e/journey/18-preventa.spec.ts`. |
