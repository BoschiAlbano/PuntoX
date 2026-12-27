# 🏷️ Especificación Técnica (SDD): Promociones del proveedor

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-PROV-013` |
| **Versión** | `1.2.1` |
| **Estado** | 🟢 **IMPLEMENTADA** (27/12/2026). Aprobada (fase 1 de SDD): el usuario aprobó el texto el 06/12/2026. El 27/12/2026 aprobó la 1.2.0 con el [plan](plan.md) y las [tareas](task.md) |
| **Fecha de actualización** | 2026-12-27 |
| **Módulos relacionados** | Portal del proveedor (promociones), Marketplace (catálogo, carrito, pedidos), POS en modo pedido, Comunicados |
| **Mapa** | [Portal de Proveedores](../README.md) — spec 16, etapa 3 |
| **Borrador de origen** | [portal-proveedores-marketplace.md](../../../docs/archivo/portal-proveedores-marketplace.md) §4.3, §4.2 (tipo `PROMOCION`), §2.6.4 (inicio del Marketplace: promociones destacadas), §8.2 (`PromocionProveedor`, `PromocionProveedorArticulo`; `DetallePedidoB2B.PromocionId`) |
| **Depende de** | [SPEC-PROV-005](../pedidos-b2b-reserva/spec.md) (carrito y pedido), [SPEC-PROV-012](../seguir-comunicados/spec.md) (comunicado `PROMOCION` y audiencias); usa [SPEC-PROV-006](../pedidos-b2b-venta/spec.md) (facturar el pedido) y [SPEC-PROV-011](../directorio-verificacion/spec.md) (catálogo público) |
| **Habilita** | Pedidos de la calle con promociones (spec 19) |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-04 | Borrador: relevamiento, decisiones D1 a D13 propuestas y preguntas Q1 a Q6. |
| 1.1.0 | 2026-12-04 | Spec aprobada por el usuario: D1 a D13 confirmadas y Q1 a Q6 resueltas con la propuesta (la promoción por cantidad vale pero no se suma; la factura respeta el precio del pedido; lo agregado al facturar va a precio de lista; sin promociones en el mostrador; el comunicado cuenta para el límite; sin "llevá 10, pagá 9"). |
| 1.1.1 | 2026-12-05 | Se actualizan referencias, sin cambiar decisiones; falta que el usuario apruebe el texto. La autoventa (spec 22) se descartó: los pedidos de la calle con promociones son solo de la spec 19. Que el pedido ya enviado conserva su precio cuando termina una promoción queda también en [flujo-y-reglas](../flujo-y-reglas.md) §6.7. |
| 1.1.2 | 2026-12-06 | **Spec aprobada por el usuario** (06/12/2026): aprobó el texto completo, con las decisiones y las propuestas de las versiones anteriores. Sin cambios de contenido. |
| 1.2.0 | 2026-12-27 | **Aprobada por Albano con el plan.** Cinco decisiones: si el total subió desde lo que mostraba el carrito, el pedido no se envía y se avisa (D7); el pedido interno lleva las mismas promociones (D7); quien no es cliente ve solo las de todos los clientes (D2); anular devuelve las unidades del tope, facturar menos no (D4); lo que pasa el tope paga el precio por cantidad si el total pedido lo alcanza (D4, D6). Faltantes corregidos: dos renglones del mismo artículo en la factura, el POS y la recepción (D8), `PromocionCantidadId` sin relación, topes con 3 decimales, nombre de 80, hasta 200 artículos y 90 días (D1), zona por la sucursal del vínculo (D2), qué pasa con el aviso si la promoción cambia (D11). |
| 1.2.1 | 2026-12-27 | Precisiones de la implementación, sin cambiar decisiones: el filtro "En promoción" está solo en el catálogo general (D12); el aviso de una promoción llega solo a clientes que siguen al proveedor, también por localidad (D11); reanudar no vuelve a programar el aviso, y si cambia el inicio el aviso se mueve al día nuevo (D11); un solo mensaje cuando cambia el precio o se agota el tope (D7). En la recepción, los dos renglones de un artículo llevan la misma asociación, factor y porcentajes. Limitaciones en el [módulo](../../../docs/modules/promociones.md). |

---

## 1. Objetivo

Que el proveedor arme **promociones con fecha de inicio y fin** para sus clientes. Hay dos tipos:
- un porcentaje sobre varios artículos ("20 % en galletitas hasta el viernes");
- un precio especial por artículo ("Yerba 1 kg a $3.800 esta semana").

La promoción puede ser para todos los clientes o solo para algunas zonas, localidades o listas, y puede tener tope de unidades. El carrito la aplica sola, el pedido guarda el precio con descuento y la factura lo respeta. Con un toque, el proveedor avisa a sus seguidores.

Hoy el POS solo tiene la promoción por cantidad del artículo ("llevando 6, 10 % off", sin fechas). No alcanza para el rubro: el proveedor necesita promociones con vigencia y para un grupo de clientes.

**Para quién:**
- El **proveedor**, que hoy manda la promo por WhatsApp y después la aplica a mano en cada factura.
- La **tienda**, que ve el descuento en el catálogo y lo encuentra aplicado en el carrito.

**Éxito:**
1. El lunes, "Distribuidora Norte" crea "Semana de la galletita": 20 % en 12 artículos, del 07/12 al 13/12, para la zona "Centro", con tope de 500 cajas, y marca "Avisar a mis seguidores".
2. El 07/12 a las 8:00 sale el comunicado.
3. "Kiosco Central" ve los precios tachados, pide 10 cajas y el carrito ya trae el descuento.
4. El viernes el proveedor factura el pedido con los precios de la promo, aunque la promo ya terminó.
5. Al final de la semana ve: 412 cajas vendidas en promoción, en 38 pedidos, con $280.000 de descuento.

---

## 2. Estado actual del código

Relevado el 04/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | `PromocionCantidad` (artículo, cantidad mínima, porcentaje, activa), **sin fechas ni audiencia**. El POS la aplica **en el navegador** al armar el renglón: toma la de mayor cantidad alcanzada. Un precio fijado a mano (`precioOverride`) la desactiva. | `prisma/schema.prisma`, `src/store/ventaStore.ts:79-91`, `api/productos/route.ts` |
| E2 | Con la spec 8:<br>• el carrito se valida en el servidor (`carrito/validar`) con los precios vigentes;<br>• el renglón del pedido guarda el **precio unitario con IVA** de la lista del cliente y una foto del artículo;<br>• el monto mínimo se compara con el total con IVA y sin percepciones. | [SPEC-PROV-005](../pedidos-b2b-reserva/spec.md) D3, D5, D11 |
| E3 | Con la spec 9, "Generar venta" abre el POS con los renglones y los **precios del pedido**; lo agregado al facturar toma el precio de la lista del cliente. | [SPEC-PROV-006](../pedidos-b2b-venta/spec.md) D1, D2 |
| E4 | Con la spec 15: comunicado `PROMOCION`, audiencias (`CLIENTES`, `LOCALIDADES`, `ZONAS`, `LISTA_PRECIO`), límite diario y envío a las 8:00 de lo programado. | [SPEC-PROV-012](../seguir-comunicados/spec.md) |
| E5 | El permiso `comunicados` lo usan también las promociones (spec 2). | [SPEC-PROV-002](../tenant-proveedor/spec.md) |

---

## 3. Alcance

**Incluye:**
- **`PromocionProveedor`** y sus artículos: porcentaje o precio especial, vigencia, audiencia y topes.
- La pantalla **`/portal-proveedor/promociones`** con sus resultados.
- La promoción en el **catálogo**, el **carrito**, el **pedido** y la **factura** del pedido.
- La relación con la **promoción por cantidad** de hoy (Q1).
- El **comunicado** de la promoción.
- La sección **"Promociones"** del Marketplace de la tienda.

**No incluye:**
- Promociones en las ventas del mostrador del proveedor (POS sin pedido) (Q4).
- Combos, "2x1" o regalos ("llevando 10, 1 gratis").
- Cupones o códigos de descuento.
- Cambios de precio de lista con fecha (spec 17).

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | Qué es | `PromocionProveedor` en el comercio del proveedor: nombre, **tipo** (`PORCENTAJE` o `PRECIO_ESPECIAL`), **vigencia** (desde y hasta, días completos en hora Argentina, de las 00:00 a las 23:59) y artículos (`PromocionProveedorArticulo`):<br>• con **porcentaje**, uno solo para todos los artículos (de 1 a 90 %);<br>• con **precio especial**, uno por artículo, con IVA y por unidad de venta (la caja).<br>Solo artículos publicados.<br>Nombre de hasta 80 caracteres (es el título del comunicado), hasta 200 artículos, y empieza como mucho 90 días más adelante. | ✅ Confirmada (04/12/2026) |
| D2 | Para quién | **Audiencia**, la misma de los comunicados (spec 15) pero solo entre **clientes**: `CLIENTES` (todos), `ZONAS`, `LOCALIDADES` o `LISTA_PRECIO`. Una tienda que no es cliente ve la marca "En promoción" en lo público (y el precio, si el proveedor muestra precios, spec 14), pero no puede comprar sin vínculo. Quien no es cliente ve solo las promociones para **todos los clientes** (PQ3 del plan). La zona y la localidad de un cliente salen de la sucursal de su vínculo, igual que en los comunicados: no cambian al elegir otra sucursal en el carrito. | ✅ Confirmada (04/12/2026) |
| D3 | Precio con promoción | **Porcentaje:** precio de la lista del cliente × (1 − %). **Precio especial:** el precio especial, salvo que la lista del cliente ya sea más barata. La promoción **nunca sube** un precio. Se redondea a centavos. | ✅ Confirmada (04/12/2026) |
| D4 | Topes | Opcionales:<br>• **por pedido**: hasta cuántas unidades de cada artículo van con promoción en un pedido;<br>• **total**: unidades en promoción entre todos los pedidos.<br>Lo que pasa el tope va en un **segundo renglón** sin esta promoción ("10 con promoción + 2 sin promoción"). Al enviar el pedido, el total se descuenta de forma atómica (`UnidadesUsadas`); si se agotó mientras la tienda armaba el carrito, el carrito lo avisa y recalcula. Un pedido cancelado o rechazado devuelve sus unidades. También las devuelve un pedido **anulado** después de facturar; facturar menos no las devuelve, y tampoco una reserva de stock vencida (PQ4). Un pedido en revisión toma sus unidades al enviarse. El segundo renglón lleva el precio por cantidad de D6 si el **total** pedido lo alcanza (PQ5). | ✅ Confirmada (04/12/2026) |
| D5 | Dos promociones en el mismo artículo | Si para un cliente hay más de una vigente, se aplica la de **menor precio**, una sola. Al crear una promoción que se superpone con otra en fechas, artículos y audiencia, la pantalla avisa ("Yerba 1 kg ya está en 'Semana del mate' del 05/12 al 10/12"). | ✅ Confirmada (04/12/2026) |
| D6 | Con la promoción por cantidad de hoy | En el carrito también se aplica la **promoción por cantidad** del artículo (E1), como en el mostrador. Si un renglón alcanza las dos, se toma el **menor precio**; **no se suman** (Q1). La cantidad que cuenta es la total pedida del artículo. El catálogo la muestra ("Llevando 6: -10 %"). | ✅ Confirmada (04/12/2026) |
| D7 | Carrito y pedido | `carrito/validar` (spec 8) calcula el precio con promoción en el servidor y devuelve, por renglón, el precio de lista, el precio final, la promoción, el ahorro y el tope. El **monto mínimo** se compara con el total **con** los descuentos (lo que la tienda paga). Cada renglón del pedido guarda: `PrecioListaSnapshot`, `PrecioUnitario` (final), `PromocionId` o `PromocionCantidadId`, y el porcentaje aplicado. El carrito manda el **total que mostraba**: si el del servidor es mayor, el pedido no se envía (409), avisa y recalcula (PQ1). El pedido que carga el proveedor lleva las mismas promociones (PQ2). | ✅ Confirmada (04/12/2026) |
| D8 | El pedido respeta la promoción | Un pedido enviado dentro de la vigencia **conserva sus precios** aunque se facture después de que termine, o aunque el proveedor la pause o la cambie. Al facturar (spec 9), el POS en modo pedido carga el precio del renglón como **precio fijo** y **no aplica** encima la promoción por cantidad (no hay doble descuento). Con dos renglones del mismo artículo, la factura, el POS, la entrega y la recepción tratan cada uno con su cantidad y su precio. | ✅ Confirmada (04/12/2026) |
| D9 | Lo que se agrega al facturar | Un artículo que el proveedor agrega en el POS al facturar (spec 9) toma el precio de la lista del cliente, como ahora, y la promoción por cantidad del POS de siempre. Las promociones de esta spec no se aplican ahí: el proveedor puede bajar el precio a mano con sus permisos (Q3). | ✅ Confirmada (04/12/2026) |
| D10 | Estados | Se calculan con las fechas y el interruptor `EstaActiva`: **Programada** (empieza más adelante), **Vigente**, **Agotada** (llegó al tope total), **Pausada** (apagada a mano) y **Terminada**. Una promoción que ya tiene pedidos no se borra: se pausa o se termina. Mientras está vigente se pueden cambiar la fecha de fin, los topes y el interruptor. Lo demás se cambia solo si todavía no empezó. "Terminar hoy" la deja vigente hasta las 23:59; para cortarla en el momento se pausa. El tope total no puede quedar por debajo de lo usado. | ✅ Confirmada (04/12/2026) |
| D11 | Comunicado | La opción **"Avisar a mis seguidores"** crea un comunicado `PROMOCION` (spec 15) con:<br>• el nombre, los artículos y la vigencia ("20 % hasta el 13/12");<br>• la audiencia de la promoción.<br>Sale **el día que empieza** a las 8:00, o enseguida si ya empezó. **Cuenta para el límite diario** de comunicados manuales, porque lo decide el proveedor (Q5).<br>Se puede elegir otro día. Llega a los clientes de la audiencia que siguen al proveedor. Si la promoción se pausa, se termina o se borra antes de que salga, vuelve a borrador; si cambia el inicio, se mueve. | ✅ Confirmada (04/12/2026) |
| D12 | En la tienda | En el catálogo y en la página del proveedor:<br>• el precio de lista tachado y el precio con promoción;<br>• la marca "-20 %" o "Promo";<br>• "Hasta el 13/12" y, si hay tope, "Máx. 10 por pedido".<br>El filtro **"En promoción"** en el catálogo general. En el inicio del Marketplace, la sección **"Promociones"** (hasta 8) de sus proveedores, y la página `/compras/marketplace/promociones` con todas las que le corresponden. | ✅ Confirmada (04/12/2026) |
| D13 | Resultados | En la promoción:<br>• **unidades vendidas** con la promoción (de los pedidos facturados);<br>• **pedidos**;<br>• **importe descontado** (lista − final);<br>• **unidades usadas del tope**.<br>Se calculan de los renglones de los pedidos. | ✅ Confirmada (04/12/2026) |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
enum TipoPromocionProveedor {
  PORCENTAJE
  PRECIO_ESPECIAL
}

/// En el comercio del proveedor (SPEC-PROV-013 D1)
model PromocionProveedor {
  Id                    BigInt                       @id @default(autoincrement())
  /// El comercio proveedor
  TenantId              BigInt
  Nombre                String                       @db.VarChar(80)
  Tipo                  TipoPromocionProveedor
  /// Solo con PORCENTAJE
  Porcentaje            Decimal?                     @db.Decimal(5, 2)
  /// Días completos en hora Argentina, los dos incluidos (R4)
  FechaDesde            DateTime                     @db.Date
  FechaHasta            DateTime                     @db.Date
  /// CLIENTES, LOCALIDADES, ZONAS o LISTA_PRECIO (D2)
  Audiencia             AudienciaComunicado
  AudienciaRefIds       BigInt[]
  /// De cada artículo, por pedido
  TopeUnidadesPorPedido Decimal?                     @db.Decimal(18, 3)
  /// Entre todos los artículos y pedidos
  TopeUnidadesTotal     Decimal?                     @db.Decimal(18, 3)
  /// Se suma al enviar el pedido, con una actualización condicional (R6)
  UnidadesUsadas        Decimal                      @default(0) @db.Decimal(18, 3)
  EstaActiva            Boolean                      @default(true)
  ComunicadoId          BigInt?                      @unique
  /// Sin relación a Usuario, como ComunicadoProveedor
  UsuarioCreadorId      BigInt?
  FechaCreacion         DateTime                     @default(now())
  EstaEliminado         Boolean                      @default(false)
  Tenant                Tenant                       @relation(fields: [TenantId], references: [Id], onDelete: Cascade)
  Comunicado            ComunicadoProveedor?         @relation(fields: [ComunicadoId], references: [Id], onDelete: SetNull)
  Articulos             PromocionProveedorArticulo[]
  DetallesPedido        DetallePedidoB2B[]

  @@index([TenantId, FechaDesde, FechaHasta])
}

model PromocionProveedorArticulo {
  Id             BigInt             @id @default(autoincrement())
  TenantId       BigInt
  PromocionId    BigInt
  ArticuloId     BigInt
  /// Solo con PRECIO_ESPECIAL: con IVA, por unidad de venta
  PrecioEspecial Decimal?           @db.Decimal(18, 2)
  Promocion      PromocionProveedor @relation(fields: [PromocionId], references: [Id], onDelete: Cascade)
  Articulo       Articulo           @relation(fields: [ArticuloId], references: [Id], onDelete: Cascade)

  @@unique([PromocionId, ArticuloId])
  @@index([TenantId, ArticuloId])
}

model DetallePedidoB2B {
  // ...campos de las specs 8 a 13
  PrecioListaSnapshot  Decimal? @db.Decimal(18, 2)
  PromocionId          BigInt?
  PromocionCantidadId  BigInt?  // sin relación: guardar el producto las borra y recrea
  PorcentajeDescuento  Decimal? @db.Decimal(5, 2)
}
```

`TopeUnidadesTotal` y `UnidadesUsadas` se comparan en la misma actualización condicional que reserva el stock (spec 8): `UPDATE … SET UnidadesUsadas = UnidadesUsadas + n WHERE UnidadesUsadas + n <= TopeUnidadesTotal`.

### 5.2 Rutas

| Ruta | Métodos | Permiso | Para qué |
|---|---|---|---|
| `/api/portal-proveedor/promociones` | GET · POST · PATCH · DELETE | `comunicados:get` / `comunicados:set` | `GenericCrud`: listado con estado y resultados (D10, D13); `?Id=`; crear; editar según D10; `DELETE` solo sin pedidos. |
| `/api/portal-proveedor/promociones/superposiciones` | POST | `comunicados:get` | El aviso de D5 antes de guardar. |
| `/api/marketplace/carrito/validar` (spec 8) | POST | `marketplace:get` | Suma promociones y topes (D3 a D7). |
| `/api/marketplace/pedidos` (spec 8) | POST | `marketplace:set` | Guarda los precios con promoción y descuenta el tope total (D4, D7). |
| `/api/marketplace/productos`, `.../proveedores/[id]` (spec 14) | GET | `marketplace:get` | Precio con promoción y filtro "En promoción" (D12). |
| `/api/marketplace/promociones` | GET | `marketplace:get` | D12. |

El cálculo vive en `src/lib/marketplace/promociones.ts`, puro y testeable, y lo usan el catálogo, el carrito y el pedido. Las rutas nuevas van a [docs/API.md](../../../docs/API.md), a `permisos-rutas.test.ts` y a `tipo-comercio-rutas.test.ts`.

### 5.3 Reglas

1. **R1 — El servidor calcula:** el precio con promoción sale de `promociones.ts`; nunca del navegador (R2 de la spec 8).
2. **R2 — Una sola rebaja por renglón:** el menor precio entre la lista, las promociones vigentes y la promoción por cantidad; nunca se suman (D5, D6).
3. **R3 — Nunca sube:** el precio final es menor o igual que el de la lista del cliente.
4. **R4 — Vigencia en hora Argentina:** vale del día "desde" a las 00:00 hasta el día "hasta" a las 23:59, con `rangoFechas.ts`.
5. **R5 — El pedido manda:** el precio guardado en el renglón no cambia por lo que pase después con la promoción (D8).
6. **R6 — Tope atómico:** el tope total nunca se pasa, aunque dos tiendas envíen a la vez.
7. **R7 — Solo clientes compran:** la audiencia es entre clientes; la promoción no habilita a pedir sin vínculo (R2 de la spec 14).
8. **R8 — Multi-tenant:** el proveedor ve sus promociones; la tienda solo las que le corresponden, por `promociones.ts`.

### 5.4 Interfaz

**Proveedor — "Promociones"** (`/portal-proveedor/promociones`)
- Listado (`GenericCrud`) con nombre, vigencia, estado, audiencia, artículos y resultados.
- **Formulario** (modal, `placement="center"`):
  - nombre y tipo;
  - porcentaje, o precio especial por artículo, con el precio de la lista por defecto al lado;
  - fechas y audiencia;
  - topes;
  - artículos (buscador entre sus publicaciones);
  - "Avisar a mis seguidores";
  - el aviso de superposición.
- Acciones: pausar, reanudar y terminar hoy.

**Tienda**
- Catálogo, página del proveedor y carrito con precio tachado, marca y vigencia (D12); filtro "En promoción".
- En el carrito: "Ahorrás $24.000" y, si pasa el tope, el segundo renglón sin promoción.
- **Inicio del Marketplace**: sección "Promociones"; página `/compras/marketplace/promociones`.
- **Mis pedidos**: en el renglón, "Promo: Semana de la galletita (-20 %)".

**POS en modo pedido (spec 9)**
- El renglón con la marca "Precio del pedido (promo)" y sin la promoción por cantidad encima.

---

## 6. Criterios de aceptación

```gherkin
Feature: Promociones del proveedor

  Scenario: Porcentaje para una zona
    Given "Semana de la galletita": 20 % del 07/12 al 13/12 para la zona "Centro"
    And "Kiosco Central" es cliente en la zona "Centro" con la lista Mayorista ($10.000 la caja)
    When agrega 10 cajas al carrito el 08/12
    Then el precio es $8.000 la caja, con $10.000 tachado
    And el pedido guarda $8.000, el precio de lista y la promoción

  Scenario: Fuera de la audiencia
    Given "Almacén Sur" es cliente en la zona "Sur"
    Then ve el precio de su lista, sin promoción

  Scenario: Precio especial más caro que su lista
    Given un precio especial de $3.800 y la lista del cliente en $3.600
    Then el cliente paga $3.600

  Scenario: Tope por pedido
    Given un tope de 10 cajas por pedido
    When la tienda pide 12
    Then el carrito muestra 10 con promoción y 2 sin promoción

  Scenario: Tope total agotado
    Given quedan 5 cajas del tope total
    When dos tiendas envían 5 cajas cada una al mismo tiempo
    Then una recibe la promoción y a la otra el carrito le avisa "Se agotó la promoción" y recalcula

  Scenario: El precio subió antes de enviar
    Given el carrito muestra $80.000 con la promoción
    When la promoción termina y la tienda envía el pedido
    Then no se crea, avisa que cambiaron los precios y recalcula

  Scenario: Lo que pasa el tope con promoción por cantidad
    Given un tope de 10 cajas al 20 % y "llevando 6, 10 % off"
    When la tienda pide 12
    Then 10 van al 20 % y 2 al 10 %

  Scenario: Pedido cancelado devuelve el tope
    When la tienda cancela un pedido con 10 cajas en promoción
    Then las 10 vuelven al tope total

  Scenario: Se factura después de terminada
    Given un pedido enviado el 12/12 con la promoción
    When el proveedor lo factura el 15/12
    Then la factura lleva los precios con promoción

  Scenario: Sin doble descuento
    Given el artículo tiene además "llevando 6, 10 % off"
    And el pedido tiene 10 cajas al 20 %
    When el proveedor genera la venta en el POS
    Then el precio es el del pedido, sin el 10 % encima

  Scenario: La mejor de dos promociones
    Given el artículo está en una promoción del 15 % y en otra del 20 % para el mismo cliente
    Then se aplica el 20 %, una sola vez

  Scenario: El monto mínimo con los descuentos
    Given un monto mínimo de $100.000 y un carrito de $110.000 de lista que con promoción queda en $95.000
    Then el botón "Enviar pedido" sigue deshabilitado y dice que faltan $5.000

  Scenario: Aviso a los seguidores
    Given una promoción con "Avisar a mis seguidores" que empieza el 07/12
    Then el 07/12 a las 8:00 sale un comunicado PROMOCION con su audiencia
    And cuenta para el límite diario de ese día

  Scenario: No se borra con pedidos
    Given una promoción con pedidos
    When el proveedor intenta borrarla
    Then responde 409 y le ofrece pausarla o terminarla

  Scenario: Tienda que no es cliente
    Given una publicación pública en promoción y precios públicos ocultos
    Then la tienda que no es cliente ve "En promoción" y "Solicitar ser cliente", sin precio
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Unitario (`src/lib/marketplace/promociones.test.ts`) | D3 (porcentaje, precio especial, nunca sube, redondeo), audiencia (D2), vigencia en hora Argentina (R4, último día a las 23:59), dos promociones (D5), promoción por cantidad (D6), topes y segundo renglón (D4), estados (D10). |
| Integración | Tope total atómico con dos pedidos a la vez (R6) y devolución al cancelar o rechazar. |
| API (`portal-proveedor/promociones/**`, `marketplace/carrito/validar`, `marketplace/pedidos`, `marketplace/productos`, `marketplace/promociones`) | Cada camino de §6, permisos, multi-tenant (R8), 409 al borrar con pedidos, monto mínimo con descuentos. Se suman a `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts`. |
| Unitario (`ventaStore.test.ts`, se amplía) | En modo pedido, el precio del renglón es fijo y no aplica la promoción por cantidad (D8). |
| Componente | Formulario de promoción (tipos, superposición), catálogo con precio tachado, carrito con dos renglones, sección de promociones. |
| E2E | La fase 14 suma: el proveedor crea una promoción, la tienda la ve aplicada en el carrito y la factura sale con ese precio. Suite completa al cerrar (incluida la fase de Ventas, por el POS). |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/marketplace src/store src/app/api/marketplace src/app/api/portal-proveedor
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate        # promociones y precios con promoción en el pedido (la aplica el líder)
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_promociones_proveedor` | §5.1. |
| `src/lib/marketplace/promociones.ts` (nuevo) | El cálculo (D2 a D7). |
| `src/lib/marketplace/catalogo.ts`, `carrito.ts`, `pedido.ts` (specs 7, 8 y 14) | Usan el cálculo y el tope. |
| `src/lib/comunicados/` (spec 15) | Comunicado de la promoción (D11). |
| `src/store/ventaStore.ts` | Precio fijo en modo pedido (D8). |
| `src/app/api/portal-proveedor/promociones/**`, `src/app/api/marketplace/promociones` (nuevos) | §5.2. |
| `src/app/(dashboard)/portal-proveedor/promociones`, `src/app/(dashboard)/compras/marketplace/promociones` (nuevos) e inicio del Marketplace | Pantallas. |
| `Sidebar.tsx` | "Promociones" en el menú del proveedor (permiso `comunicados`). |
| `docs/API.md`, documento del portal | Documentación. |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md). El cálculo es una función pura, como `notaCredito.ts`; importes con `Number()` y redondeo a centavos en un solo lugar. Textos en lenguaje simple ("Promo", "Hasta el 13/12", "Ahorrás $24.000", "Se agotó la promoción").

---

## 11. Límites

- **Siempre:** el cálculo solo en `promociones.ts` (R1); el tope total atómico (R6); la suite completa de E2E al cerrar.
- **Preguntar antes:** sumar descuentos en un mismo renglón; aplicar estas promociones en el mostrador o a lo agregado al facturar; promociones del tipo "llevá 10, pagá 9".
- **Nunca:** cambiar el precio de un pedido ya enviado (R5); dejar pasar el tope total; vender a quien no es cliente por una promoción.

---

## 12. Preguntas resueltas (04/12/2026)

El usuario aprobó las seis propuestas.

| # | Pregunta | Resolución |
|---|---|---|
| Q1 | El artículo puede tener además la **promoción por cantidad** de hoy ("llevando 6, 10 % off"). ¿Se aplica también en el Marketplace? ¿Se suma a la otra? | **Se aplica**, como en el mostrador, pero **no se suma**: si un renglón alcanza las dos, se toma el menor precio. |
| Q2 | Si la promoción **termina** mientras el pedido espera ser facturado, ¿qué precio lleva la factura? | **El del pedido**, con la promoción. La tienda pidió cuando estaba vigente. |
| Q3 | Lo que el proveedor **agrega al facturar** en el POS, ¿lleva la promoción? | **No automáticamente**: toma el precio de la lista del cliente, como ahora. El proveedor lo puede bajar a mano, con sus permisos. |
| Q4 | ¿Las promociones valen también para las ventas del **mostrador** del proveedor (POS sin pedido)? | **No en esta spec**: son del Marketplace. Los pedidos que tome el preventista en la calle sí las van a usar (spec 19), porque son pedidos. |
| Q5 | El comunicado de la promoción, ¿cuenta para el **límite de 3 por día**? | **Sí**: lo decide el proveedor, como un comunicado escrito a mano. El cupo se controla al guardar la promoción, como en cualquier programado (R4 de la spec 15): si ese día ya no tiene cupo, la pantalla lo avisa y se puede elegir otro día para el aviso. |
| Q6 | ¿Hace falta **"llevá 10, pagá 9"** o regalos? | **No por ahora**: el porcentaje y el precio especial cubren la mayoría de los casos. Si hace falta, va en otra spec. |
