# 🔎 Portal de Proveedores — Investigación del rubro y propuesta para completar la idea

| | |
|---|---|
| **Complementa** | [SPEC-PROV-001 v2.4.2](../archivo/portal-proveedores-marketplace.md), hoy archivado; las specs vigentes están en [Specs/portal-proveedores/](../../Specs/portal-proveedores/README.md) (no la modifica) |
| **Fecha** | 2 de diciembre de 2026 |
| **Estado** | Decidido el 02/12/2026 (§7): G1 resuelto en el código; G2–G7 y el plan por etapas incorporados a la spec v2.5.0; autoventa (G8) y CAEA (G12) en la etapa 4 (spec v2.6.0). El resto (G9–G11, G13 y G14) queda como idea a futuro. |

---

## 1. La idea completa en una página

**PuntoX para proveedores** convierte a la distribuidora en un comercio más de PuntoX (mismo sistema: stock, ventas con ARCA, caja, cuentas corrientes, empleados) y le suma un canal digital hacia las tiendas que le compran.

| Para quién | Problema hoy | Qué le da PuntoX |
|---|---|---|
| **Distribuidora / mayorista** | Pedidos por WhatsApp, teléfono o preventista, que alguien vuelve a cargar a mano; listas de precios en PDF que cambian varias veces por mes; reparto armado en papel; cobranza y rendición difíciles de controlar. | Pedidos que entran solos y reservan stock, venta y factura desde el pedido, hoja de carga consolidada, entregas con confirmación, comunicados a sus clientes y (opcional) preventa y reparto desde el teléfono. |
| **Tienda (almacén, kiosco, autoservicio)** | Arma el pedido a mano, recibe aumentos sin aviso y después carga la factura, el stock y los costos en su sistema. | Ve el catálogo y sus precios, pide desde PuntoX y, al confirmar la recepción, **la compra, el stock, los costos y la deuda con el proveedor se cargan solos**. |

**Por qué crece la red**: cada distribuidora trae a sus clientes (el preventista los invita a PuntoX, §5.2 de la spec) y cada tienda que ya usa PuntoX trae a sus proveedores (los ve en "Proveedores" y los invita). Es el mismo efecto que buscan BEES (Quilmes) o Juntos+ (Coca-Cola FEMSA), pero abierto a cualquier distribuidora y no a una sola marca.

**Lo que nos diferencia de un marketplace como Centralo o REPO**: ellos solo conectan el pedido; la distribuidora sigue facturando, controlando stock y cobrando en otro sistema, y la tienda sigue cargando la compra a mano. En PuntoX **el pedido, la factura, el stock y la cuenta corriente son el mismo sistema en las dos puntas**.

---

## 2. Cómo trabajan hoy los proveedores en Argentina

### 2.1 Canales

| Canal | Cómo funciona | Qué tomar |
|---|---|---|
| **Distribuidor con preventa y reparto** | El preventista recorre su cartera con visitas programadas, toma el pedido; el depósito lo prepara y se reparte al día siguiente en otro vehículo. | Ya está en la spec (módulo de preventa). |
| **Autoventa (venta en ruta)** | El vendedor sale con la mercadería en el camión: vende, entrega y cobra en la misma visita y emite el comprobante en el momento. Al cierre se concilia lo vendido, lo cobrado y lo que volvió. Muchas distribuidoras usan las dos según el cliente. | Incorporada a la spec v2.6.0 (§5.8, etapa 4; §4, G8). |
| **Apps de marca** | BEES (Quilmes): las tiendas piden a cualquier hora desde el teléfono; según la propia empresa, casi todos sus pedidos entran por ahí y el preventista pasó de "tomar pedidos" a asesorar. Tiene "pedido fácil", promociones en tiempo real y puntos. Coca-Cola FEMSA lanzó Juntos+ (web, app y WhatsApp). | Pedido sugerido / repetir pedido (ya en la spec), promociones con vigencia (ya está), el preventista como asesor. |
| **Marketplaces mayoristas** | Centralo y REPO: el mayorista publica, la tienda pide, cada mayorista entrega y se paga contra entrega. Centralo cobra **comisión por venta** al mayorista y el alta es gratis. | Modelo de cobro alternativo (§4, G14). |
| **WhatsApp** | Canal principal de pedidos y de envío de listas de precios en el comercio de barrio. | Pedido `INTERNO` (ya en la spec) y envío por `wa.me` (§14 de la spec). |

### 2.2 El circuito de un día

```
Preventa / pedidos  →  corte  →  preparación (picking)  →  consolidado de carga  →  reparto  →  cobranza  →  rendición
                                                         ↑ autoventa: el camión sale cargado y se vende en la ruta
```

- La **hoja de carga** del rubro indica por reparto el código y la cantidad de **bultos y unidades** a cargar, para que un controlador verifique el armado.
- Los ERP de distribución (Softland, Flexxus, CHESS) arman viajes desde los pedidos, siguen estados del reparto (en preparación, en tránsito, entregado), registran **rendición de cobranzas y viáticos**, cobran con **QR de Mercado Pago** vinculado a la hoja de ruta y generan la **nota de crédito si hay rechazo en la ruta**.
- Para la preventa en la calle, las guías del rubro piden que la app sea **el mismo sistema que factura y controla stock**, que funcione **sin señal** y sincronice sin duplicar, y que emita factura en el momento con **CAEA** cuando no hay conexión.

### 2.3 Precios con inflación
- Las listas cambian seguido: almaceneros reportan **cambios de lista varias veces por mes** y aumentos de proveedores del 10 % al 25 % en una sola lista.
- Hay **rechazo a los aumentos no avisados** en el momento de la entrega (grupos de WhatsApp de almaceneros).
- Consecuencia para el diseño: el **precio del pedido tiene que quedar congelado** (la spec ya lo hace con `PrecioUnitarioSnapshot`) y los cambios de precio tienen que **anunciarse con fecha de vigencia** (§4, G5).

### 2.4 Condiciones comerciales
- Cuenta corriente con **plazo** ("a 7, 15 o 30 días"), contado contra entrega, transferencia, **echeq** y QR.
- El control no es solo el **límite de crédito**: también la **deuda vencida** (§4, G3).

### 2.5 Devoluciones y cambios
Práctica habitual del consumo masivo (guía de operación de distribuidoras):
- Motivos: **vencido o próximo a vencer**, **dañado** en el traslado, **entrega incorrecta** (otro artículo o cantidad), sobrestock de promoción.
- El vencido suele absorberlo el distribuidor, porque el vendedor controló la cantidad pedida.
- Circuito: el vendedor identifica (con foto y motivo) → autoriza si está dentro de los criterios (por ejemplo, vence en menos de 14 días) o escala → se retira en la visita o en el próximo reparto → **nota de crédito** (o cambio por producto) → destino en el depósito (reventa, devolución al fabricante, destrucción).
- Indicadores: porcentaje de devoluciones por artículo y por ruta.

La spec cubre las diferencias **en la entrega**, pero no las devoluciones **después** de recibida la mercadería (§4, G4).

### 2.6 Fiscal y regulatorio

| Tema | Qué dice | Impacto |
|---|---|---|
| **Factura A a monotributistas** (RG 5003/2021, Ley 27.618) | Un Responsable Inscripto emite **Factura A** a un monotributista, con IVA discriminado y una **leyenda** que limita el cómputo del crédito fiscal. | **Hoy PuntoX emite Factura B** en ese caso (`ComprobanteSelector.tsx`). Afecta a toda tienda RI y, sobre todo, a un distribuidor: la mayoría de sus clientes son monotributistas (§4, G1). |
| **Percepciones de Ingresos Brutos** | Las empresas que superan cierto volumen son **agentes de percepción**: cobran a sus clientes un porcentaje como pago a cuenta según el **padrón** (ARBA lo publica mensualmente) y lo depositan. Hay regímenes por rubro. | Las facturas de una distribuidora mediana llevan percepciones. PuntoX manda siempre `ImpTrib: 0` a ARCA (§4, G7). |
| **Impuestos internos** | Bebidas alcohólicas, cigarrillos y otros productos. | Mismo campo de tributos de la factura (§4, G7). |
| **COT** (ARBA, Provincia de Buenos Aires; AGIP en CABA) | El traslado de mercadería tiene que ir con un **Código de Operación de Traslado** cuando supera los mínimos de peso o valor. | La hoja de carga debería poder registrar el COT (§4, G11). |
| **CAEA** | ARCA permite emitir comprobantes con un código anticipado y reportarlos después. | Habilita facturar en la calle sin señal (§4, G12). |
| **Transparencia fiscal al consumidor** (Ley 27.743) | Los comprobantes a consumidor final deben informar el **IVA contenido**. | El ticket de PuntoX no lo muestra. **A verificar con el contador** (alcance y fechas). Es del núcleo, no del portal. |

---

## 3. Lo que la spec ya resuelve bien

| Necesidad del rubro | Cómo la cubre SPEC-PROV-001 |
|---|---|
| Un solo sistema que factura, controla stock y toma pedidos | El proveedor es un tenant que reutiliza ventas, ARCA, stock y caja (§2). |
| Stock real visible para las tiendas | Reserva mixta con vencimiento (§3.3). |
| Precio congelado al pedir | `PrecioUnitarioSnapshot` en el pedido; la venta lo respeta (§3.4). |
| Consolidado de carga | Hoja de carga con total por artículo y paradas (§3.5). |
| Rechazos en la ruta | Entrega parcial con nota de crédito (§3.5). |
| La tienda no recarga la factura | Confirmación de recepción → compra, stock y cuenta corriente con el proveedor (§3.6). |
| Pedidos por teléfono o WhatsApp | Pedido `INTERNO` (§3.3) y envío por `wa.me` (§14). |
| Preventa, cartera, rutas, visitas, caja de calle y rendición | Módulo opcional (§5). |
| Clientes que no usan PuntoX | El pedido y la venta funcionan igual; la invitación los suma a la red (§5.2). |
| Promociones y novedades | Comunicados con audiencia, límites anti-spam y promociones con vigencia (§4). |

---

## 4. Brechas y propuesta

Prioridad: 🔴 bloquea el uso real · 🟡 importante para el núcleo · ⚪ posterior o módulo opcional.

### G1 🔴 Factura A a monotributistas (núcleo, antes del portal)
- **Hoy**: un emisor RI le hace Factura B a un cliente monotributista.
- **Propuesta**: si el emisor es RI y el receptor es **Responsable Inscripto o Monotributista**, Factura A; con monotributista, agregar la leyenda de la Ley 27.618 en la factura y el ticket. Validar el CUIT del cliente (ya se exige para la A). Aplica a tiendas y proveedores.
- **Dónde**: `ComprobanteSelector.tsx`, `TicketImpresion.tsx`, `determinarTipoCbteAfip` y tests.

### G2 🔴 Unidad de venta del proveedor ≠ unidad de stock de la tienda
- **En el rubro**: el distribuidor vende **por bulto** (caja de 12, display de 20, pack de 6) y la tienda vende y cuenta **por unidad**.
- **Hoy en la spec**: hay MOQ y múltiplo, pero la recepción suma al stock de la tienda la misma cantidad que facturó el proveedor: 2 bultos entrarían como 2 unidades.
- **Propuesta**:
  - `PublicacionArticulo.UnidadesPorBulto` (o en `Articulo`), visible en el Marketplace: "Caja x 12".
  - `AsociacionArticuloProveedor.Factor` (unidades de la tienda por unidad del proveedor), que se pide la primera vez y se recuerda; se sugiere con `UnidadesPorBulto`.
  - En la recepción: stock de la tienda = cantidad × factor; costo unitario = costo del renglón ÷ factor.
- **Fase**: 4 y 5 de la spec.

### G3 🟡 Plazo de pago y deuda vencida
- **En el rubro**: "cuenta corriente a 15 días"; un cliente puede estar dentro del límite pero con facturas vencidas.
- **Propuesta**:
  - Condición de pago con **días de plazo** por cliente (vínculo o `Persona_Cliente`), y vencimiento en cada venta a cuenta corriente.
  - Nuevo motivo de revisión `DEUDA_VENCIDA` (§3.3): con facturas vencidas hace más de N días, el pedido entra `EN_REVISION`.
  - La tienda ve en "Mis pedidos" y en la página del proveedor lo que debe y lo vencido.
- **Fase**: 4.

### G4 🟡 Devoluciones y cambios después de la entrega
- **Propuesta**: "Solicitar devolución" desde "Mis pedidos" de la tienda (o cargada por el proveedor / preventista para clientes sin PuntoX):
  - `SolicitudDevolucion`: pedido o factura, renglones, cantidades, **motivo** (`VENCIDO`, `PROXIMO_A_VENCER`, `DAÑADO`, `ENTREGA_INCORRECTA`, `OTRO`), foto opcional, estado (`PENDIENTE` → `APROBADA` | `RECHAZADA` → `RETIRADA` → `ACREDITADA`).
  - Al aprobar, se suma como "retiro" a la próxima hoja de carga de ese cliente.
  - Al retirar: **nota de crédito** (módulo existente) o **cambio** por el mismo artículo (venta en $0 neto: NC + nueva venta).
  - En la tienda: la NC baja la deuda con el proveedor y el stock sale al confirmar el retiro.
  - Reporte de devoluciones por artículo, cliente y motivo.
- **Fase**: 5 (después de la recepción).

### G5 🟡 Cambios de precio con fecha de vigencia
- **En el rubro**: listas que cambian varias veces por mes y rechazo a los aumentos sin aviso.
- **Propuesta**:
  - **Lista programada**: cargar los precios nuevos con "vigentes desde" (por ejemplo, lunes 00:00). Una tarea los aplica a esa hora.
  - Al programarla se ofrece el comunicado `CAMBIO_PRECIO` con los artículos y la fecha (ya existe el tipo).
  - Los pedidos enviados antes de la fecha conservan su precio (ya pasa con el snapshot).
  - En el carrito: "Este precio sube el lunes 9/12 a $X".
- **Fase**: 3 (comunicados) o 4.

### G6 🟡 Días de reparto y horario de corte, sin el módulo de preventa
- **Hoy**: la fecha estimada sale de `TiempoEntregaEstimadoDias`; las zonas con días de reparto solo existen en el módulo opcional.
- **Propuesta**: en el perfil comercial, **días de reparto por localidad** (o mover `ZonaVenta` al núcleo, sin preventista) y **horario de corte** ("pedidos hasta las 18 h salen al día siguiente"). La fecha estimada se calcula con eso y se muestra en el carrito antes de enviar.
- **Fase**: 4.

### G7 🟡 Percepciones e impuestos internos en la factura
- **Hoy**: `ImpTrib` siempre en 0; no se envían `Tributos` a ARCA.
- **Propuesta mínima**:
  - En el perfil fiscal del proveedor: "Soy agente de percepción de IIBB" por jurisdicción.
  - Alícuota de percepción **por cliente** (cargada a mano o importada del padrón de ARBA/AGIP, que se publica mensualmente).
  - Impuestos internos por artículo (bebidas alcohólicas, cigarrillos).
  - La factura suma los tributos, los informa a ARCA (`Tributos`, `ImpTrib`) y el ticket los muestra.
  - En la tienda, la recepción registra la percepción sufrida (crédito fiscal del comprador).
- **Fase**: posterior al núcleo; **imprescindible** para distribuidoras medianas que son agentes. Validar el alcance con un contador.

### G8 ⚪ Autoventa y stock por vehículo
- **Propuesta**: el **vehículo como un depósito más** (`Sucursal` de tipo vehículo o un modelo `Vehiculo` con su `ArticuloStock`):
  - **Transferencia de stock** depósito → vehículo al cargar (hoy PuntoX **no tiene transferencias entre sucursales**: hace falta igual para proveedores con varios depósitos).
  - Venta en la ruta con `crearVenta()` usando el vehículo como sucursal.
  - Cierre: conciliación de lo vendido, lo cobrado (caja de calle, ya en la spec) y lo que vuelve (transferencia vehículo → depósito), con diferencias.
- **Fase**: dentro del módulo opcional, junto con la preventa (7).
- **Decidido** (02/12/2026, spec v2.6.0, §5.8 y D21–D23): va en la **etapa 4**; el camión es una `Sucursal` de tipo `VEHICULO` y las transferencias de stock pasan al núcleo. En la calle, cuenta corriente solo dentro del crédito y sin deuda vencida; si no, **solo contado**. Ticket por **impresora Bluetooth y por WhatsApp**.

### G9 ⚪ Bonificaciones del rubro
- **Unidades sin cargo** ("13 × 12": llevás 13 y pagás 12). Hoy `PromocionCantidad` solo hace porcentaje.
- **Escalas por cantidad**: precio distinto desde 5 bultos, desde 10.
- **Descuento por pronto pago**.
- **Propuesta**: sumar el tipo `UNIDADES_SIN_CARGO` y escalas a `PromocionProveedor`; el pedido guarda el renglón bonificado a $0 para que la venta y la recepción lo reflejen.
- **Fase**: 3 o posterior.

### G10 ⚪ Medios de cobro en la calle
- **Echeq** (número, banco, fecha de pago) y **transferencia / QR** con referencia, además de efectivo y cheque.
- **Fase**: módulo de preventa (7). A futuro, cobro con QR de Mercado Pago vinculado a la hoja de carga.

### G11 ⚪ COT en la hoja de carga
- Campo para registrar el **COT** (ARBA / AGIP) por hoja de carga o por remito, y avisar cuando el traslado supera los mínimos.
- **Fase**: 5 (solo registro); integración con el web service de ARBA, posterior.

### G12 ⚪ Factura sin señal con CAEA
- La spec dice que sin señal solo se toman pedidos. Con **CAEA** el preventista podría facturar sin conexión y PuntoX informar los comprobantes después.
- **Fase**: 8 (preventa sin conexión). Requiere pedir el CAEA por quincena e informar lo emitido.
- **Decidido** (02/12/2026): entra en la etapa 4, en "Preventa y autoventa sin conexión".

### G13 ⚪ Catálogo por link para tiendas que no usan PuntoX
- Página pública del proveedor (`/p/[slug]`) con su catálogo y un carrito simple: la tienda sin cuenta arma el pedido y lo envía; entra como pedido `EN_REVISION` del cliente (o como solicitud de alta) y se le ofrece crear su cuenta.
- Es el reemplazo directo del "mandame el pedido por WhatsApp" y otra vía de crecimiento.
- **Fase**: posterior al núcleo.

### G14 ⚪ Cómo se cobra el servicio al proveedor
- La spec define un **Plan Proveedor** de abono fijo (D2). Los marketplaces del rubro (Centralo) cobran **comisión por venta** con alta gratuita.
- **Propuesta**: mantener el abono (es más simple y coherente con las tiendas) y evaluar más adelante un plan de entrada con **comisión sobre los pedidos del Marketplace** para bajar la barrera de entrada. Requiere medir el monto de los pedidos `MARKETPLACE` (ya queda en `PedidoB2B`).

---

## 5. Recomendación para las decisiones abiertas de la spec

Resueltas el 02/12/2026: N2 como se recomienda (D24), N3 al revés de la recomendación (D19: el POS **no** vende stock reservado) y N4 al revés (D20: la preventa va **incluida**).

| # | Pregunta | Recomendación |
|---|---|---|
| N2 | ¿Cómo se corrigen las diferencias en la entrega? | **Nota de crédito por la diferencia**, como propone la spec. Es lo que hacen los ERP del rubro ("si hay un rechazo en la ruta, se genera la nota de crédito"). Sumar el **código de motivo** para el reporte de devoluciones (G4). |
| N3 | ¿El POS del proveedor puede vender stock reservado? | **Sí, solo con permiso** y con aviso, como propone la spec. Sin permiso, el POS no deja vender por debajo del disponible. |
| N4 | ¿La preventa va incluida en el Plan Proveedor? | **Adicional**: la usan las distribuidoras con fuerza de venta propia, que son las que más facturan; una distribuidora chica con un solo vendedor no la necesita. Se modela como característica del plan en `src/lib/planes/features.ts`. |

---

## 6. Lanzamiento por etapas (adoptado)

Para salir antes y aprender con distribuidoras reales, sin esperar las 8 fases. Es el plan de §13 de la spec v2.5.0:

| Etapa | Qué incluye | Por qué primero |
|---|---|---|
| **0. Antes de empezar** | G1 (✅ hecho el 02/12/2026) y la Fase 0 de la spec (`crearVenta()` / `crearCompra()`). | Sin G1 un distribuidor RI no puede facturar bien a sus clientes. |
| **1. Distribuidora con sus clientes** | Tenant proveedor, publicaciones `SOLO_CLIENTES` con unidad de venta (G2), vínculo por invitación, pedido con reserva, **Generar venta**, plazo y deuda vencida (G3), **percepciones e impuestos internos (G7)**. Sin directorio público ni verificación todavía. | Es el valor central: el pedido entra solo y se factura en un clic. La distribuidora invita a sus propios clientes. |
| **2. Entrega y recepción** | Zonas de reparto y horario de corte (G6), hoja de carga, entregas, confirmación de la tienda con conversión de bultos, devoluciones (G4). | Cierra el circuito: la tienda deja de cargar la compra a mano. |
| **3. Marketplace abierto** | Directorio, verificación, catálogo público, seguir, comunicados, promociones, precios programados (G5). | Suma tiendas nuevas una vez que el circuito básico funciona. |
| **4. Módulo de calle** | Preventa, **autoventa (G8)**, reparto desde el teléfono, cobros (G10) y trabajo sin señal con **CAEA (G12)**. | Para distribuidoras con fuerza de venta. |
| **Después** | COT (G11), catálogo por link (G13), comisión (G14), bonificaciones (G9). | Según lo que pidan los primeros clientes. |

---

## 7. Decisiones

**Tomadas el 02/12/2026:**
1. ✅ **G1** corregido en el código: Factura A a monotributistas con la leyenda de la Ley 27.618 y, de paso, la condición IVA del receptor con los códigos de ARCA (estaban cruzados). Falta probarlo en homologación.
2. ✅ **G2, G3, G4, G5 y G6** sumadas a la spec (v2.5.0, decisiones D12–D16).
3. ✅ **Percepciones e impuestos internos (G7)** en el **primer lanzamiento** (D17).
4. ✅ **Lanzamiento por etapas** (D18, §13 de la spec).

5. ✅ **N3**: el POS del proveedor **no** vende stock reservado; vuelve a la venta cuando la reserva se libera (D19 en la spec).
6. ✅ **N4**: el módulo de preventa va **incluido** en el Plan Proveedor (D20).

7. ✅ **Autoventa (G8)** en la **etapa 4**, junto a la preventa (D21). En la calle, cuenta corriente solo dentro del crédito y sin deuda vencida; si no, **solo contado** (D22). Ticket por **impresora Bluetooth y por WhatsApp** (D23). Spec v2.6.0, §5.8.
8. ✅ **N2**: las diferencias en la entrega se corrigen con **nota de crédito** y código de motivo (D24).

No quedan decisiones pendientes.

---

## 8. Fuentes

- Avisos de empleo de preventistas en consumo masivo: [Computrabajo](https://ar.computrabajo.com/ofertas-de-trabajo/oferta-de-trabajo-de-preventistas--canal-mayorista-empresa-multinacional-en-quilmes-65FD81EEEB64A8F961373E686DCF3405), [Bumeran (Randstad)](https://www.bumeran.com.ar/empleos/preventista-activador-canal-mayorista-randstad-argentina-1118411658.html).
- Canales de distribución: [Mercado — La constante evolución de los canales de distribución](https://mercado.com.ar/marketing/la-constante-evolucion-de-los-canales-de-distribucion) (contexto histórico).
- BEES / Quilmes: [Forbes Argentina](https://www.forbesargentina.com/lifestyle/quilmes-sigue-apostando-bees-su-app-ayudar-crecer-comerciantes-n8478), [Infonegocios](https://infonegocios.info/plus/te-gustaria-que-tu-producto-tenga-la-misma-distribucion-que-quilmes-con-la-app-de-bees-ahora-es-posible).
- Coca-Cola FEMSA Juntos+: [Mercado](https://mercado.com.ar/ruta-digital/coca-cola-femsa-introduce-juntos-app-en-argentina-para-digitalizar-la-gestion-de-comercios).
- Centralo: [Forbes Argentina](https://www.forbesargentina.com/innovacion/crearon-una-app-abastecerse-mayoristas-vende-articulo-segundo-n9315), [Infonegocios](https://infonegocios.info/default/asi-funciona-centralo-el-marketplace-para-mayoristas-y-minoristas-que-opera-en-cordoba-y-busca-cubrir-todo-el-pais).
- REPO: [Diario de Cuyo](https://www.diariodecuyo.com.ar/noticias/repo-la-app-que-revoluciono-las-compras-en-los-mayoristas-113269) (2022).
- Preventa y autoventa: [YoFacturo — Sistema de preventa y autoventa](https://yo-facturo.com/blog/sistema-preventa-autoventa/).
- ERP de distribución, reparto y rendición: [Softland — Producción y Distribución](https://softland.com/ar/?p=26833), [Segundo Enfoque — ERP para distribuidoras](https://segundoenfoque.com/que-funcionalidades-debe-tener-un-erp-para-distribuidoras), [CACE — Logística](https://cace.org.ar/wp-content/uploads/2023/10/ENFASISLogisticaMayo2023.pdf), [bcnsoft](https://www.comparasoftware.com/bcn-soft).
- Devoluciones en consumo masivo: [Rework — Devoluciones, daños y frescura](https://resources.rework.com/es/libraries/fmcg-distribution-growth/returns-damages-freshness-fifo) (guía de consultoría; cifras sin estudio publicado).
- Precios e inflación en el comercio de barrio: [El Cronista — grupo de WhatsApp de almaceneros](https://www.cronista.com/economia-politica/quieren-vender-bajen-los-precios-el-grupo-de-whatsapp-que-hace-temblar-a-las-grandes-marcas), [El Cronista — distribuidores con precios remarcados](https://www.cronista.com/negocios/con-precios-remarcados-distribuidores-de-alimentos-venden-solo-lo-indispensable), [La Voz de San Justo](https://www.lavozdesanjusto.com.ar/golpe-al-bolsillo-almacenes-de-barrio-suben-los-precios-hasta-dos-veces-por-semana), [Mercado — WhatsApp en los negocios](https://mercado.com.ar/finanzas/whatsapp-y-redes-sociales-aliados-en-los-negocios-digitales).
- Factura A a monotributistas: [RG 5003/21 (Colegio de Escribanos)](https://www.colegio-escribanos.org.ar/noticias/2021_06_02_AFIP-Res-Gral-5003-21.pdf), [Contadores en Red](https://contadoresenred.com/factura-a-para-monotributistas-la-obligacion-comienza-manana-que-hay-que-tener-en-cuenta/).
- Percepciones de IIBB: [ARBA — RN 27/2018 (padrón)](https://web.arba.gov.ar/sites/default/files/2023-10/RN%2027-2018.pdf), [iProfesional — piso para agentes de recaudación](https://www.iprofesional.com/impuestos/396885-ingresos-brutos-arba-sube-monto-para-ser-agente-de-recaudacion).
- COT: [ARBA — COT](https://web.arba.gov.ar/sites/default/files/2024-02/COT%20C%C3%B3digo%20de%20Operaci%C3%B3n%20Traslado%20o%20Transporteggti.pdf), [Resolución Normativa 31/2019](https://normas.gba.gob.ar/ar-b/resolucion/2019/31/206944), [GCBA — COT en CABA](https://buenosaires.gob.ar/tramites/generacion-del-codigo-de-operacion-de-transporte).
- Impuestos internos: [ARCA — Impuestos internos (tabaco)](https://www.afip.gob.ar/tabaco/impuestos-tabaco/impuestos-internos.asp).

Varias fuentes de prensa son de 2020–2022 (Centralo, REPO): sirven para entender el modelo, no para cifras actuales. Los umbrales fiscales (agentes de percepción, mínimos del COT) cambian por año y hay que verificarlos con un contador antes de implementar.
