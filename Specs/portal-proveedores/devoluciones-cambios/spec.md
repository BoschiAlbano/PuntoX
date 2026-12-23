# ↩️ Especificación Técnica (SDD): Devoluciones y cambios

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-PROV-010` |
| **Versión** | `1.3.2` |
| **Estado** | ✅ **APROBADA** (fase 1 de SDD): el usuario aprobó el texto el 06/12/2026. El plan y las tareas se escriben al empezar a implementarla |
| **Fecha de actualización** | 2026-12-22 |
| **Módulos relacionados** | Portal del proveedor (devoluciones, entregas), Marketplace (tienda), Notas de Crédito, Bajas de artículos, Compras de la tienda (NC de proveedor), Reportes, Notificaciones, Permisos |
| **Mapa** | [Portal de Proveedores](../README.md) — spec 13, etapa 2 (cierra la etapa) |
| **Reglas** | [flujo-y-reglas](../flujo-y-reglas.md): usa `COMP-2`, `STOCK-4` a `STOCK-6`, `CTA-3`, `CTA-9`, `CAJA-6`, `COMP-3` y `TIENDA-5` |
| **Borrador de origen** | [portal-proveedores-marketplace.md](../../../docs/archivo/portal-proveedores-marketplace.md) §3.9, §3.5 (retiros en la carga), §2.6.3 (`/portal-proveedor/devoluciones`), §2.6.4 (`/compras/marketplace/devoluciones`), §8.2 (`SolicitudDevolucion`, `DetalleSolicitudDevolucion`, `DiasPlazoDevolucion`), §8.3 regla 10, §10.1 y §10.3, §12 (escenarios de devoluciones) · `PROV-D14`, `PROV-D24` (reporte) |
| **Depende de** | [SPEC-PROV-008](../entregas-hoja-carga/spec.md) (cargas, paradas, NC, `registrarBaja()` y pendientes para la caja), [SPEC-PROV-009](../recepcion-tienda/spec.md) (NC de proveedor en la tienda y asociación de artículos), [SPEC-COMP-003](../devolucion-no-fiscal/spec.md) (`crearNotaCredito()` y `crearDevolucion()`) |
| **Habilita** | Devoluciones desde la calle (spec 19) |

### Historial de cambios

| Versión | Fecha | Cambios |
| 1.3.2 | 2026-12-22 | Las cantidades pasan a `Decimal(18, 3)`, por [SPEC-STOCK-002](../../stock-tres-decimales/spec.md) D7 (aprobada por Albano). Sin otros cambios. |
| 1.3.1 | 2026-12-06 | **Spec aprobada por el usuario** (06/12/2026): aprobó el texto completo, con las decisiones y las propuestas de las versiones anteriores. Sin cambios de contenido. |
|---|---|---|
| 1.0.0 | 2026-12-04 | Borrador: relevamiento, decisiones D1 a D14 propuestas y preguntas Q1 a Q6. |
| 1.1.0 | 2026-12-04 | Spec aprobada por el usuario: D1 a D14 confirmadas y Q1 a Q6 resueltas con la propuesta (factura asignada por el sistema; cambio sin comprobantes; plazo desde la factura; reporte con diferencias de entrega y recepción; foto opcional; lo próximo a vencer vuelve a la venta por defecto). Se aplican sus cambios a la spec 11 (1.2.0: paradas de retiro) y a la spec 12 (1.2.0: NC de proveedor con `MueveStock`). |
| 1.2.0 | 2026-12-05 | Cambio aprobado con la [SPEC-CALLE-002](../calle-preventista/spec.md) (su D10): `OrigenDevolucion` suma `PREVENTISTA` y la solicitud guarda `PreventistaUsuarioId`. Nace `PENDIENTE`, o `APROBADA` si el preventista tiene `devoluciones:set`. |
| 1.3.0 | 2026-12-05 | Cambio propuesto por la revisión del flujo completo ([flujo-y-reglas](../flujo-y-reglas.md)), con la decisión del usuario del 05/12/2026 de que un pedido se puede facturar con presupuesto o remito; falta que el usuario apruebe el texto. **Comprobante de origen** (`COMP-2`, D3, D9): puede ser una factura (se acredita con NC) o un presupuesto o remito de venta (con la devolución no fiscal de la spec 25); la asignación saltea los renglones ya acreditados. **NC en el depósito de la carga y a cuenta corriente** (`STOCK-4`, `STOCK-5`, `CTA-9`, D9). **Pendientes para la caja y ARCA** (`CAJA-6`, `COMP-3`, D9). **Bajas** con `registrarBaja()` (D10, D11; E4 corregido). En la tienda, "Registrar nota de crédito" de la spec 12 (D12, `TIENDA-5`, `TIENDA-7`). Escenarios y tests nuevos. |

---

## 1. Objetivo

Que la tienda pueda **devolver mercadería después de recibirla** y que el proveedor lo resuelva sin papeles sueltos. Es la mercadería vencida o por vencer, dañada, o un artículo equivocado que aparece en la góndola. Las diferencias **en la entrega** ya se corrigen en las specs 11 y 12.

El circuito:
1. La tienda pide la devolución, o el proveedor la carga por ella.
2. El proveedor la aprueba o la rechaza.
3. Lo aprobado se retira en el próximo reparto.
4. Al retirarlo, se resuelve con una **nota de crédito** o con un **cambio** por el mismo artículo en buen estado.
5. Un **reporte** muestra qué se devuelve, quién lo devuelve y por qué.

**Para quién:**
- La **tienda**, que hoy llama por teléfono, separa la mercadería y espera.
- El **proveedor**, que hoy anota los retiros en papel y emite las NC a mano.

**Éxito:** "Kiosco Central" pide devolver 6 "Yogur 1 l" vencidos. "Distribuidora Norte" la aprueba y el retiro aparece en la carga del martes. El chofer trae los 6 y, al cerrar la carga:
- se emite la NC sobre la factura de origen;
- los 6 yogures se dan de baja como vencidos;
- la deuda de la tienda baja.

La tienda registra la NC con un toque. A fin de mes, el proveedor ve que el yogur tiene un 4 % de devoluciones por vencimiento, casi todas de la zona "Sur".

---

## 2. Estado actual del código

Relevado el 04/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | La **Nota de Crédito** se emite sobre una factura, por renglones, y devuelve el stock a la sucursal donde se hace. Con la spec 25: `crearNotaCredito()` con sucursal explícita, la **devolución** no fiscal para presupuestos y remitos, y el stock devuelto solo si el origen lo descontó. | `api/comprobantes/nota-credito/route.ts`, `src/lib/comprobantes/notaCredito.ts`, [spec 25](../devolucion-no-fiscal/spec.md) |
| E2 | Con la spec 11:<br>• cargas y paradas (una por pedido);<br>• la NC con motivo en la entrega;<br>• la baja automática de lo roto o vencido;<br>• "Cerrar carga", con una transacción por parada. | [SPEC-PROV-008](../entregas-hoja-carga/spec.md) |
| E3 | Con la spec 12:<br>• la Nota de Crédito de proveedor en las compras de la tienda;<br>• `AsociacionArticuloProveedor` con su factor;<br>• "Registrar nota de crédito" en la tienda (cada lado escribe en su comercio). | [SPEC-PROV-009](../recepcion-tienda/spec.md) |
| E4 | `BajaArticulo` y `MotivoBajas` por comercio, **sin código que registre bajas** (relevado el 05/12/2026); la spec 11 crea `registrarBaja()` en el núcleo. | `prisma/schema.prisma`, [spec 11](../entregas-hoja-carga/spec.md) D16 |
| E5 | El módulo de permisos `devoluciones` (proveedor) ya está definido en la spec 2. | [SPEC-PROV-002](../tenant-proveedor/spec.md) |
| E6 | Las imágenes se suben a Supabase Storage desde el servidor (como el logo del comercio, comprimido). Las peticiones a Vercel tienen un tope de 4,5 MB. | `api/configuracion/branding/route.ts` |

---

## 3. Alcance

**Incluye:**
- **`SolicitudDevolucion`** y sus renglones, con motivo, foto opcional y resolución pedida.
- **Solicitar** desde la tienda (`/compras/marketplace/devoluciones`) y **cargar** desde el proveedor para un cliente (sin PuntoX o por teléfono).
- **Bandeja del proveedor** (`/portal-proveedor/devoluciones`): aprobar (ajustando cantidades), rechazar y seguir el retiro.
- **Retiros en la carga** (cambio a la spec 11): la devolución aprobada es una parada.
- **Resolver al retirar**: NC sobre la factura de origen, o cambio.
- **Registrar la NC en la tienda**, que esta vez sí saca el stock.
- **Plazo máximo** para pedir devoluciones.
- **Reporte de devoluciones**.

**No incluye:**
- Devoluciones desde la calle con el preventista (spec 19).
- Devoluciones de la tienda a proveedores que no usan PuntoX (se siguen haciendo a mano).
- Reclamos sin mercadería (precio mal cobrado): se resuelven con una NC o ND común.

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | La solicitud | Vive en el comercio del **proveedor** (`TenantId` = proveedor), con el cliente (`PersonaClienteId`), la tienda (`TiendaTenantId`, vacío sin PuntoX), el origen (`TIENDA` o `PROVEEDOR`) y la **resolución pedida** (`NOTA_DE_CREDITO` o `CAMBIO`). Lleva número propio por proveedor (DEV-000045). | ✅ Confirmada (04/12/2026) |
| D2 | Renglones | Artículo del proveedor, cantidad (en la unidad del proveedor), **motivo** (`VENCIDO`, `PROXIMO_A_VENCER`, `DANADO`, `ENTREGA_INCORRECTA`, `OTRO`), observaciones y **una foto** opcional. La tienda elige entre los artículos que ese proveedor le facturó. | ✅ Confirmada (04/12/2026) |
| D3 | Factura de origen | La tienda no tiene que saber de qué factura viene cada unidad. El sistema la asigna sola: la **factura más reciente** de ese artículo a ese cliente que todavía tenga cantidad para devolver; si no alcanza, sigue con la anterior. Un renglón puede quedar repartido en varias facturas (Q1). Desde 1.3.0 (`COMP-2`): el origen puede ser una factura A, B o C **o un presupuesto o remito de venta** (nunca un remito de entrega de la spec 19); se toman por fecha, todos juntos. Se cuenta **por renglón**: un renglón ya acreditado entero (por una NC de entrega, una diferencia aceptada u otra devolución) se saltea y se sigue con el comprobante anterior. | ✅ Confirmada (04/12/2026) · 1.3.0: ✅ aprobado (06/12/2026) |
| D4 | Cuánto se puede devolver | Por factura y artículo: lo facturado, menos lo acreditado por NC (incluidas las de la entrega, spec 11), menos lo que está en otras devoluciones pendientes, aprobadas o en reparto. Más que eso se rechaza (400). | ✅ Confirmada (04/12/2026) |
| D5 | Plazo | `PerfilProveedor.DiasPlazoDevolucion Int?` (vacío = sin límite). Se cuenta desde la fecha de la factura de origen. Las facturas fuera de plazo no se asignan (D3); si no queda ninguna, el renglón se rechaza con "Fuera del plazo de devolución (30 días)". | ✅ Confirmada (04/12/2026) |
| D6 | Estados | `PENDIENTE` → `APROBADA` \| `RECHAZADA`; `APROBADA` → `EN_REPARTO` (en una carga) → `RESUELTA` (retirada y resuelta en el mismo paso), o vuelve a `APROBADA` si no se retiró. La tienda puede **cancelarla** mientras esté `PENDIENTE` o `APROBADA` y fuera de una carga. La que carga el proveedor nace `APROBADA`. | ✅ Confirmada (04/12/2026) |
| D7 | Aprobar | Con `devoluciones:set`, el proveedor aprueba ajustando la cantidad de cada renglón (de 0 a lo pedido), puede **cambiar la resolución** (por ejemplo, ofrecer cambio en lugar de NC) y deja un comentario. Rechazar pide motivo. La tienda recibe el aviso en los dos casos. | ✅ Confirmada (04/12/2026) |
| D8 | Retiro en la carga | Cambio a la spec 11: "Para entregar" suma las **devoluciones aprobadas** del comercio, con los mismos filtros (zona por la localidad de la sucursal de entrega del cliente). Al armar la carga, cada devolución es una **parada de retiro**, que pasa a `EN_REPARTO`. La hoja de carga:<br>• muestra en cada parada **"Retirar"** con lo que hay que traer;<br>• junta el retiro con la entrega si es el mismo cliente;<br>• suma al total por artículo **lo que sale para los cambios**. | ✅ Confirmada (04/12/2026) |
| D9 | Resolver con NC | Al marcar la parada de retiro, se carga lo **retirado** por renglón (hasta lo aprobado). Se emite **una NC por cada factura de origen** con el núcleo de NC, a los precios de esa factura (descuentos y percepciones incluidos, como hoy). El cliente con deuda la ve bajar; el que ya pagó queda con saldo a favor. Desde 1.3.0: con `crearNotaCredito()`, o **`crearDevolucion()`** si el origen es un presupuesto o remito (`COMP-2`); en el **depósito de la carga que retiró** (`Reparto.DepositoId`), adonde vuelve la mercadería, que vuelve al stock solo si el origen lo descontó (`STOCK-4`, `STOCK-5`); forma de devolución **cuenta corriente**, que baja primero la deuda de ese comprobante (`CTA-3`) o deja saldo a favor, y la caja puede devolver la plata (`CTA-9`). Si quien marca no puede usar la caja del depósito, o una factura no tiene CAE, la NC queda **por emitir** como en la spec 11 (D15; `CAJA-6`, `COMP-3`). | ✅ Confirmada (04/12/2026) · 1.3.0: ✅ aprobado (06/12/2026) |
| D10 | ¿Vuelve a la venta? | Cada renglón dice si lo retirado vuelve al stock vendible. Por defecto **no** con `VENCIDO` y `DANADO`, y **sí** con los demás; el proveedor lo cambia al retirar. Lo que no vuelve se da de baja después de la NC con el motivo "Devolución: vencido", "Devolución: dañado", etc., como la rotura en la spec 11. Desde 1.3.0, con `registrarBaja()` (spec 11, D16), en la misma transacción que su NC (`STOCK-6`). | ✅ Confirmada (04/12/2026) |
| D11 | Resolver con cambio | El cambio es **mercadería por mercadería, sin comprobantes fiscales**: la factura original no cambia y la cuenta corriente tampoco. En el proveedor, el reemplazo sale del depósito y lo retirado entra o se da de baja según D10. Si no vuelve a la venta, queda una baja con motivo "Cambio: vencido" por lo retirado (con `registrarBaja()`, 1.3.0). Lo retirado y lo entregado tienen que ser iguales en artículo y cantidad. Si al chofer no le alcanza el reemplazo, lo que falta se resuelve con NC (Q2). | ✅ Confirmada (04/12/2026) |
| D12 | En la tienda | **Con NC:** a la tienda le llega el aviso y "Registrar nota de crédito" crea su NC de proveedor (spec 12, D16; `TIENDA-5`); si en el proveedor fue una devolución no fiscal, la NC de proveedor va sin datos fiscales (`TIENDA-7`). Esta vez **saca del stock** lo retirado × factor, en la sucursal de entrega; la tienda lo puede poner en 0 si ya lo había dado de baja. **Con cambio:** a la tienda no le cambia nada (sale y entra lo mismo); solo ve la devolución resuelta. | ✅ Confirmada (04/12/2026) |
| D13 | Foto | Una por renglón, opcional. Se comprime en el navegador (lado mayor de 1600 px, menos de 1 MB) y se guarda en un bucket **privado** de Supabase (`devoluciones/{proveedorTenantId}/…`). Se muestra con un link firmado de corta duración a las dos partes. | ✅ Confirmada (04/12/2026) |
| D14 | Reporte | `/portal-proveedor/devoluciones/reporte` (`devoluciones:get`): por período, cantidad e importe devuelto por **artículo, cliente, zona y motivo**, y el **porcentaje sobre lo vendido** de cada artículo. Suma las diferencias de la entrega (spec 11) y las de la recepción aceptadas (spec 12), cada una con su origen. Se exporta en CSV y XLS (Q4). | ✅ Confirmada (04/12/2026) |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
enum OrigenDevolucion {
  TIENDA
  PROVEEDOR
  PREVENTISTA       // 1.2.0, SPEC-CALLE-002
}

enum ResolucionDevolucion {
  NOTA_DE_CREDITO
  CAMBIO
}

enum EstadoDevolucion {
  PENDIENTE
  APROBADA
  RECHAZADA
  EN_REPARTO
  RESUELTA
  CANCELADA
}

enum MotivoDevolucion {
  VENCIDO
  PROXIMO_A_VENCER
  DANADO
  ENTREGA_INCORRECTA
  OTRO
}

/// En el comercio del proveedor (SPEC-PROV-010 D1)
model SolicitudDevolucion {
  Id                  BigInt               @id @default(autoincrement())
  TenantId            BigInt               // proveedor
  Numero              Int
  PersonaClienteId    BigInt
  TiendaTenantId      BigInt?
  Origen              OrigenDevolucion
  ResolucionPedida    ResolucionDevolucion
  Resolucion          ResolucionDevolucion // la del proveedor al aprobar
  Estado              EstadoDevolucion     @default(PENDIENTE)
  Observaciones       String?              @db.VarChar(500)
  ComentarioProveedor String?              @db.VarChar(500)
  MotivoRechazo       String?              @db.VarChar(500)
  UsuarioSolicitudId  BigInt?              // de la tienda o del proveedor
  FechaSolicitud      DateTime             @default(now())
  UsuarioAprobacionId BigInt?
  FechaAprobacion     DateTime?
  FechaResolucion     DateTime?
  NotaCreditoRegistradaEnTienda Boolean    @default(false)

  Renglones DetalleSolicitudDevolucion[]

  @@unique([TenantId, Numero])
  @@index([TenantId, Estado])
  @@index([TiendaTenantId, Estado])
}

model DetalleSolicitudDevolucion {
  Id                 BigInt           @id @default(autoincrement())
  TenantId           BigInt
  SolicitudId        BigInt
  ArticuloId         BigInt           // del proveedor
  DescripcionSnapshot String          @db.VarChar(250)
  Motivo             MotivoDevolucion
  CantidadSolicitada Decimal          @db.Decimal(18, 3)
  CantidadAprobada   Decimal?         @db.Decimal(18, 3)
  CantidadRetirada   Decimal?         @db.Decimal(18, 3)
  VuelveAlStock      Boolean?
  FotoPath           String?          @db.VarChar(300)
  Observaciones      String?          @db.VarChar(300)

  Asignaciones AsignacionDevolucionFactura[]
}

/// Qué parte del renglón sale de cada factura (D3)
model AsignacionDevolucionFactura {
  Id            BigInt  @id @default(autoincrement())
  TenantId      BigInt
  DetalleId     BigInt
  ComprobanteId BigInt  // factura de origen
  Cantidad      Decimal @db.Decimal(18, 3)
  NotaCreditoId BigInt? // la NC que la resolvió (D9)

  @@index([ComprobanteId])
}

model ParadaReparto {         // spec 11
  // ...campos actuales; PedidoId pasa a ser opcional
  PedidoId              BigInt?
  SolicitudDevolucionId BigInt?
  // exactamente uno de los dos (validado en el servicio y con un CHECK en la migración)
}

model PerfilProveedor {
  // ...campos anteriores
  DiasPlazoDevolucion        Int?
  UltimoNumeroDevolucion     Int  @default(0)
}
```

- **NC de proveedor en la tienda** (spec 12): suma `MueveStock Boolean` (por defecto `false`, como en la spec 12) y `SolicitudDevolucionId`. Con una devolución va en `true` (D12).
- Los motivos de baja ("Devolución: vencido", "Cambio: dañado"…) se crean en `MotivoBajas` del proveedor la primera vez que hacen falta.

### 5.2 Rutas

| Ruta | Métodos | Permiso | Para qué |
|---|---|---|---|
| `/api/marketplace/devoluciones` | GET · POST | `marketplace:get` / `marketplace:set` | Mis devoluciones; solicitar una nueva con `{ proveedorTenantId, resolucionPedida, renglones: [{ articuloProveedorId, cantidad, motivo, observaciones?, foto? }] }`. |
| `/api/marketplace/devoluciones/articulos` | GET | `marketplace:get` | Artículos de ese proveedor que se pueden devolver, con el máximo de cada uno (D3 a D5). |
| `/api/marketplace/devoluciones/[id]` | PATCH | `marketplace:set` | `accion: CANCELAR`. |
| `/api/marketplace/devoluciones/[id]/nota-credito` | POST | `marketplace:set` + `compras:set` | Registra la NC en la tienda (D12). |
| `/api/portal-proveedor/devoluciones` | GET · POST · PATCH | `devoluciones:get` / `devoluciones:set` | Bandeja; cargar para un cliente (nace `APROBADA`); `PATCH { id, accion: APROBAR \| RECHAZAR, renglones?, resolucion?, comentario? }`. |
| `/api/portal-proveedor/devoluciones/reporte` | GET | `devoluciones:get` | D14, con `?desde=&hasta=&agrupar=`. |
| `/api/portal-proveedor/entregas/**` (spec 11) | — | `entregas:*` | Las devoluciones en "Para entregar", las paradas de retiro y su resultado (`renglones: [{ detalleId, cantidadRetirada, vuelveAlStock }]`), que emite las NC o registra el cambio. Resolver con NC pide además el permiso de NC. |

La foto sube por la ruta de la solicitud, ya comprimida; el servidor valida tipo (JPEG, PNG o WebP) y tamaño. La tienda lee los datos del proveedor solo por `src/lib/marketplace/devoluciones.ts`, con lista cerrada de campos. Las rutas nuevas van a [docs/API.md](../../../docs/API.md), a `permisos-rutas.test.ts` y a `tipo-comercio-rutas.test.ts`.

### 5.3 Reglas

1. **R1 — Nunca más de lo facturado:** D4, controlado al solicitar, al aprobar y al retirar (puede haber cambiado por otra NC).
2. **R2 — Cada lado en su comercio:** la solicitud, las NC, las bajas y el cambio se escriben en el proveedor; la NC de proveedor, en la tienda, por su acción (spec 6 R2).
3. **R3 — Una parada por transacción** (spec 11 R1): retiro, NC, bajas, cambio y estado se confirman juntos.
4. **R4 — Precios de la factura de origen:** la NC (o la devolución) acredita a los precios con que se facturó, nunca a los de hoy.
5. **R5 — El cambio no toca la plata:** sin comprobantes ni movimientos de cuenta corriente; el reemplazo es igual a lo retirado.
6. **R6 — Transiciones válidas:** D6; otra responde 409.
7. **R7 — Foto privada:** solo la ven el proveedor y la tienda de esa solicitud, con link firmado.
8. **R8 — Multi-tenant:** la tienda solo ve y crea solicitudes de sus vínculos (`TiendaTenantId = sesión`) y sobre lo que se le facturó a ella.
9. **R9 — NC donde vuelve la mercadería (1.3.0, `STOCK-4`):** la NC o la devolución se emite en el depósito de la carga que retiró, a cuenta corriente (`CTA-9`), y devuelve stock solo si el origen lo descontó (`STOCK-5`).

### 5.4 Interfaz

**Tienda — "Devoluciones"** (`/compras/marketplace/devoluciones`)
- Listado con estado y proveedor.
- **"Nueva devolución"**: proveedor, resolución pedida, artículos (buscador entre lo que ese proveedor le facturó, con "Podés devolver hasta 18"), cantidad, motivo, foto y observaciones.
- También **"Solicitar devolución"** desde el detalle de un pedido recibido, con sus artículos precargados.
- Detalle: estado, lo aprobado, el comentario del proveedor, la fecha del retiro y, con NC, **"Registrar nota de crédito"**.

**Proveedor — "Devoluciones"** (`/portal-proveedor/devoluciones`)
- Bandeja por estado, con filtros por cliente, zona y motivo.
- Detalle: renglones con foto, la factura asignada a cada uno, "Aprobar" (cantidades, resolución, comentario) y "Rechazar".
- "Nueva devolución" para un cliente.
- **Reporte** (D14), con exportación.

**Entregas (spec 11)**
- "Para entregar" con la pestaña **"Retiros"**.
- En la hoja de carga, la parada con "Retirar: 6 Yogur 1 l (vencido)" y, si es cambio, "Llevar: 6 Yogur 1 l".
- En "Cerrar carga", el retiro con lo retirado y "¿Vuelve a la venta?" por renglón.

---

## 6. Criterios de aceptación

```gherkin
Feature: Devoluciones y cambios

  Scenario: La tienda devuelve mercadería vencida
    Given a "Kiosco Central" se le facturaron 24 "Yogur 1 l" en la factura del 20/11
    When solicita devolver 6 con motivo VENCIDO y resolución NOTA_DE_CREDITO
    And el proveedor la aprueba
    Then la devolución aparece en "Para entregar" como retiro
    When se arma la carga y se marca retirada con las 6
    Then se emite una NC por 6 sobre la factura del 20/11, a sus precios
    And las 6 se dan de baja con "Devolución: vencido"
    And la devolución queda RESUELTA y la tienda recibe el aviso

  Scenario: La tienda registra la NC
    Given una devolución resuelta con NC
    When la tienda toca "Registrar nota de crédito"
    Then se crea su NC de proveedor y su deuda con el proveedor baja
    And salen de su stock 6 unidades (factor 1)

  Scenario: No más de lo facturado
    Given a la tienda se le facturaron 24 y ya hay una NC de entrega por 4
    When solicita devolver 30
    Then responde 400 con "Podés devolver hasta 20"

  Scenario: Repartida en dos facturas
    Given dos facturas con 10 y 8 "Yogur 1 l"
    When solicita devolver 15
    Then se asignan 8 a la más reciente y 7 a la anterior
    And al retirar se emiten dos NC, una por factura

  Scenario: Fuera de plazo
    Given un plazo de devolución de 30 días
    And la única factura del artículo es de hace 45 días
    Then el renglón se rechaza con "Fuera del plazo de devolución (30 días)"

  Scenario: Aprobar con menos y como cambio
    When el proveedor aprueba 4 de 6 y cambia la resolución a CAMBIO
    Then la tienda ve "Aprobada: 4, como cambio"

  Scenario: Cambio
    Given una devolución de 4 "Yogur 1 l" dañados aprobada como cambio
    When el chofer retira 4 y entrega 4
    Then no se emite ningún comprobante y la cuenta corriente no cambia
    And en el depósito salen 4 de reemplazo y se registra la baja de 4 con "Cambio: dañado"
    And a la tienda no le cambia el stock

  Scenario: Lo que vuelve a la venta
    Given un retiro con motivo ENTREGA_INCORRECTA
    When se marca retirado con "Vuelve a la venta"
    Then la NC devuelve el stock y no hay baja

  Scenario: No retirado
    When la parada de retiro se marca "No retirado"
    Then la devolución vuelve a APROBADA para otra carga

  Scenario: Cancelar
    Given una devolución PENDIENTE
    When la tienda la cancela
    Then queda CANCELADA y libera las cantidades

  Scenario: El proveedor la carga para un cliente sin PuntoX
    When el proveedor carga una devolución para "Almacén Ramos"
    Then nace APROBADA y entra en "Para entregar"

  Scenario: Reporte
    Given devoluciones de noviembre
    When el proveedor abre el reporte por artículo
    Then ve "Yogur 1 l: 36 devueltos de 900 vendidos (4 %), 30 vencidos"
  Scenario: Devolución de algo facturado con presupuesto (1.3.0)
    Given a la tienda se le facturaron 10 "Yogur 1 l" con el presupuesto N.º 120, a cuenta corriente
    When se retiran 4 de una devolución aprobada con NC
    Then se emite una devolución no fiscal por 4 sobre el presupuesto N.º 120, en el depósito de la carga
    And la deuda de ese presupuesto baja

  Scenario: El renglón más reciente ya está acreditado
    Given la factura del 20/11 tiene 6 "Yogur 1 l" ya acreditados enteros por una NC de entrega
    And la factura del 10/11 tiene 8
    When solicita devolver 5
    Then se asignan las 5 a la factura del 10/11

  Scenario: Factura pagada
    Given la factura de origen está pagada
    When se emite la NC de la devolución
    Then va a cuenta corriente y queda saldo a favor de la tienda

  Scenario: Quien marca el retiro no tiene la caja del depósito
    Given Marta no tiene caja abierta en el depósito de la carga
    When marca la parada de retiro con lo retirado
    Then la devolución queda RESUELTA y la NC queda "por emitir" en Caja › Cobros del depósito, con la baja de lo que no vuelve a la venta
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Unitario (`src/lib/devoluciones/*.test.ts`) | Asignación a facturas (D3, más reciente primero, reparto entre varias), máximo (D4 con NC y otras devoluciones), plazo (D5), transiciones (R6), vuelve al stock por defecto (D10), cambio (R5). 1.3.0: presupuestos y remitos como origen (NC o devolución según el tipo), renglón ya acreditado salteado, depósito de la carga (R9), NC por emitir. |
| Integración | La parada de retiro en una transacción (R3): si falla una NC, no queda nada de esa parada. |
| API (`marketplace/devoluciones/**`, `portal-proveedor/devoluciones/**`, `entregas` con retiros) | Cada camino de §6, permisos, multi-tenant (R8), R1 al aprobar y al retirar, foto (tipo y tamaño). Se suman a `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts`. |
| Reporte | Agrupaciones, porcentaje sobre lo vendido, inclusión de diferencias de entrega y recepción. |
| Componente | Nueva devolución (máximos), bandeja y aprobación, retiro en "Cerrar carga", registrar NC. |
| E2E | La fase 14 suma: la tienda solicita, el proveedor aprueba, se retira en la carga con NC y la tienda la registra. Es el ciclo completo de la etapa 2 (publicación → pedido → venta → carga → entrega → recepción → devolución). Suite completa al cerrar. |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/devoluciones src/lib/entregas src/lib/marketplace src/app/api/marketplace src/app/api/portal-proveedor
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate        # devoluciones, paradas de retiro y NC de proveedor con stock (la aplica el líder)
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_devoluciones` | §5.1, con el bucket privado `devoluciones` en Supabase. |
| `src/lib/devoluciones/` (nuevo): `asignacion.ts`, `solicitud.ts`, `resolucion.ts`, `reporte.ts` | D3 a D11 y D14. |
| `src/lib/entregas/` (spec 11) | Paradas de retiro y hoja de carga (D8). |
| `src/lib/marketplace/devoluciones.ts` (nuevo) | Lectura acotada para la tienda y registro de la NC (D12). |
| `src/lib/compras/crearCompra.ts` (NC de proveedor, spec 12) | `MueveStock`. |
| `src/app/api/marketplace/devoluciones/**`, `src/app/api/portal-proveedor/devoluciones/**` (nuevos) | §5.2. |
| `src/app/(dashboard)/compras/marketplace/devoluciones`, `src/app/(dashboard)/portal-proveedor/devoluciones` (y `reporte`) (nuevos) | Pantallas. |
| `src/lib/constants/permissions.ts`, `Sidebar.tsx` | Módulo `devoluciones` (spec 2) en el menú. |
| `docs/API.md`, `docs/modules/`, documento del portal | Documentación. |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md). Las NC usan el núcleo de NC, las bajas `BajaArticulo` y la NC de la tienda el código de la spec 12. Lo propio de las devoluciones vive en `src/lib/devoluciones/`. Importes con `Number()`; fechas del plazo en hora Argentina (`rangoFechas.ts`). Textos en lenguaje simple ("Podés devolver hasta 18", "Retirar", "¿Vuelve a la venta?").

---

## 11. Límites

- **Siempre:** una transacción por parada de retiro; el control de lo facturado en los tres momentos (R1); la suite completa de E2E al cerrar.
- **Preguntar antes:** emitir comprobantes en un cambio; acreditar a precios distintos de los de la factura; fotos públicas o más de una por renglón.
- **Nunca:** acreditar más de lo facturado; escribir en el comercio del otro (R2); mover el stock de la tienda sin su acción.

---

## 12. Preguntas resueltas (04/12/2026)

El usuario aprobó las seis propuestas.

| # | Pregunta | Resolución |
|---|---|---|
| Q1 | ¿La tienda elige **de qué factura** devuelve, o lo decide el sistema? | **El sistema**: la factura más reciente de ese artículo con cantidad para devolver, y si no alcanza, la anterior. La tienda solo elige artículo y cantidad. El proveedor ve la factura asignada antes de aprobar. |
| Q2 | En un **cambio**, ¿se hacen comprobantes (NC y factura nueva) o es mercadería por mercadería? | **Mercadería por mercadería**, sin comprobantes: es lo que se hace en el rubro y la cuenta no cambia. En el proveedor queda registrado el movimiento: sale el reemplazo y, si lo retirado no sirve, se da de baja. Si el chofer no tiene el reemplazo, lo que falta se resuelve con NC. |
| Q3 | ¿El **plazo** se cuenta desde la factura o desde la entrega? | **Desde la factura**: está siempre, también en las ventas del POS sin pedido. La diferencia es de pocos días. |
| Q4 | El reporte, ¿incluye las **diferencias de la entrega y de la recepción**? | **Sí**, cada una con su origen ("Entrega", "Recepción", "Devolución"), para ver todo lo que vuelve por artículo. Se puede filtrar por origen. |
| Q5 | ¿Hace falta **foto**? | **Opcional**, una por renglón. El proveedor la ve antes de aprobar; ayuda con lo dañado. |
| Q6 | Lo **próximo a vencer**, ¿vuelve a la venta en el proveedor? | **Sí por defecto** (todavía se puede vender, por ejemplo en oferta), y el proveedor lo cambia a "no" al retirar si no le sirve. |
