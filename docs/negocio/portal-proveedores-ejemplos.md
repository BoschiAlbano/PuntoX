# 🧭 Portal de Proveedores — ejemplos prácticos

Un caso completo, de punta a punta, que recorre **todas las specs aprobadas** del Portal de Proveedores, el Marketplace B2B y el módulo de calle. Sirve para entender cómo encajan las piezas antes de leer cada spec.

| Metadato | Detalle |
|---|---|
| **Fecha** | 2026-12-05 |
| **Specs** | [Mapa en Specs/portal-proveedores/](../../Specs/portal-proveedores/README.md): 22 aprobadas; la 22 (autoventa) y la 23 (ticket Bluetooth) se descartaron |
| **Estado del código** | Nada implementado todavía: los ejemplos describen cómo **va a** funcionar |

> Los ejemplos son ilustrativos. Si algo de acá no coincide con una spec, **manda la spec**. Los nombres, montos y fechas son inventados; las fechas usan el calendario real de diciembre de 2026.

---

## Los personajes

| Quién | Qué es | Detalle |
|---|---|---|
| **Distribuidora Norte** | Comercio de tipo **proveedor**, en Quilmes | Sucursales: **Casa Central** (depósito de pedidos) y **Depósito Sur**. Agente de percepción de IIBB en ARBA. |
| Marta | Administradora de Distribuidora Norte | Arma cargas, publica, aprueba devoluciones. |
| Laura | Cajera de Distribuidora Norte | Tiene la caja abierta en Casa Central: factura, cobra y recibe rendiciones. |
| Juan | Preventista | Recorre su cartera con el teléfono. |
| Pedro | Repartidor | Hace las cargas con el camión. |
| **Almacén Don Pepe** | Comercio de tipo **tienda** que usa PuntoX, en Bernal | Responsable inscripto, en el padrón de ARBA con 3 %. |
| **Kiosco Sur** | Cliente de la distribuidora que **no usa PuntoX** | Monotributista, cuenta corriente con plazo de 15 días. |
| **Mercadito Ana** | Tienda que usa PuntoX y todavía no es cliente | Encuentra a la distribuidora en el directorio. |
| Superadmin | El equipo de PuntoX | Da de alta comercios y verifica proveedores. |

**Artículos de la distribuidora** (precios con IVA, lista "Mayorista"):

| Artículo | Unidad de venta | Precio | Stock en Casa Central |
|---|---|---|---|
| Yerba 1 kg | Caja x 10 | $9.000 | 200 cajas |
| Gaseosa Cola 500 ml | Caja x 12 | $12.000 | 150 cajas |

---

## Ejemplo 1 — Poner en marcha la distribuidora

**Specs:** 1, 2, 4, 6, 7, 10.

1. **Alta (spec 2).** El superadmin da de alta "Distribuidora Norte" con **Tipo de comercio: Proveedor** y el **Plan Proveedor**. Se crea su perfil comercial con Casa Central como depósito de pedidos. Cuando Marta entra, el menú muestra la sección **Proveedor** y el onboarding suma el paso "Perfil comercial". Las pantallas de tienda (por ejemplo, el Marketplace de compras) no aparecen: el tipo de comercio no se cambia nunca.
2. **El núcleo listo (spec 1).** No se ve, pero desde ahora ventas y compras pasan por `crearVenta()` y `crearCompra()`, con la sucursal que el usuario tiene elegida. Es lo que después usan "Generar venta" (spec 9) y la recepción de la tienda (spec 12) para vender y comprar con las mismas reglas que el POS.
3. **Percepciones (spec 4).** En Configuración › Fiscal, Marta prende **"Soy agente de percepción"** y da de alta el régimen de **ARBA**. Importa el padrón: el navegador filtra el archivo de millones de líneas y sube solo los CUIT de sus clientes. Don Pepe queda con **3 %**; Kiosco Sur, con **0 %**.
4. **Zonas de reparto (spec 10).** En Reparto crea la zona **"Sur"** (Quilmes y Bernal), que reparte **martes y viernes**. Configura corte a las **18 h** y **1 día de preparación**, y carga el **8/12** como fecha sin reparto (feriado).
5. **Publicar (spec 7).** En Publicaciones elige los dos artículos: la yerba como "Caja x 10" (mínimo 2, de a 2) y la gaseosa como "Caja x 12". Los dos son **solo para clientes**, con el stock por rango ("Disponible", "Pocas unidades", "Sin stock").
6. **Invitar a Don Pepe (spec 6).** Desde la ficha del cliente "Almacén Don Pepe", que tiene CUIT, Marta genera una **invitación** y se la manda por WhatsApp. Don Pepe abre el link, inicia sesión y elige:
   - su sucursal de entrega, "Bernal";
   - su proveedor local, "Distribuidora Norte", el que ya usaba para cargar compras a mano.

   Como el CUIT coincide, el vínculo queda **aprobado** enseguida. Don Pepe ve ahora el catálogo de la distribuidora **con su precio** (spec 7).

---

## Ejemplo 2 — Del pedido a la góndola

**Specs:** 3, 4, 5, 8, 9, 10, 11, 12, 16, 17.

### El pedido (lunes 7/12, 10 h)

1. **Promoción vigente (spec 16).** Marta había creado "Yerba -10 %", del 7 al 13/12, con un tope de 10 cajas por pedido. Don Pepe ve la yerba con el precio tachado y **$8.100**.
2. **Carrito (spec 8).** Don Pepe arma el pedido: 10 cajas de yerba a $8.100 ($81.000) y 5 cajas de gaseosa a $12.000 ($60.000). **Total: $141.000**, más que el monto mínimo de $100.000 de la distribuidora. Elige la condición **contra entrega**.
3. **Fecha de entrega (spec 10).** El carrito dice **"Te llega el viernes 11/12"**: el martes 8 es feriado y la zona reparte martes y viernes.
4. **Aviso de precio (spec 17).** Marta ya programó un **+8 % para el lunes 14/12**. El carrito avisa "La yerba sube el 14/12 a $9.720" en la lista de Don Pepe. El pedido enviado hoy conserva sus precios.
5. **Reserva (spec 8).** Al enviar, el pedido **PED-000001** queda **pendiente** y reserva el stock: en Casa Central, la yerba pasa a 200 en stock con 10 reservadas (190 disponibles). En el POS de la distribuidora se ve "190 (10 reservadas)", y el mostrador no puede vender lo reservado.

### La factura (martes 9/12)

6. **Facturar desde la caja (spec 9).** En **Caja › Cobros › Pedidos para facturar**, Laura ve el PED-000001 y toca **"Facturar"**. Se abre el POS en modo pedido con todo cargado. Emite la **Factura A**:
   - renglones: $141.000;
   - **percepción IIBB ARBA 3 %: $4.230** (spec 4);
   - **total: $145.230**.

   Como es contra entrega, va a **cuenta corriente sin vencimiento**. Ahora el stock real de la yerba baja a 190 y la reserva queda en 0. El pedido pasa a **facturado**, y Don Pepe recibe el aviso con el **link de su factura**.

### La entrega (viernes 11/12)

7. **La carga (spec 11).** En Entregas › Para entregar, Marta elige los pedidos de la zona Sur y arma la **carga N.º 1** con Pedro como chofer. Imprime la **hoja de carga**, con el total por artículo para preparar y las paradas en orden, y toca "Salió".
8. **Al volver, "Cerrar carga" (spec 11).** Pedro cuenta cómo le fue. Como la NC y el cobro necesitan la caja abierta, la carga la cierra **Laura**. En lo de Don Pepe llegó **una caja de gaseosa rota**: Laura marca la parada **entregado parcial**, con 4 de 5 cajas y motivo **ROTURA**, y en el mismo paso:
   - se emite la **Nota de Crédito** por la caja rota: $12.000 más la percepción proporcional de $360, en total **$12.360**;
   - se registra la **baja** de la caja rota;
   - registra el **cobro**: Don Pepe pagó **$132.870 en efectivo** (lo que quedaba), aplicado a esa factura. Pedro le da la plata a Laura, que entra en su caja.

   La factura queda **Pagada** (spec 3) y Don Pepe recibe el aviso "entregado parcial", con la NC.

### La recepción en la tienda (viernes 11/12, a la tarde)

9. **Confirmar (spec 12).** Don Pepe abre **Mis pedidos › Confirmar recepción**. PuntoX asocia cada artículo de la distribuidora con uno suyo:
   - **Yerba**: "Caja x 10" con su "Yerba 1 kg" por unidad, factor **10**. Entran **100 unidades**, con un costo de **$810** por unidad ($8.100 ÷ 10).
   - **Gaseosa**: factor **12**. Entraron 4 cajas, así que suben **48 unidades** con un costo de **$1.000**.

   La pantalla muestra los precios de venta nuevos según sus porcentajes de ganancia, y Don Pepe confirma. Se crean, en su comercio y con su caja abierta:
   - la **compra** por la factura completa ($145.230);
   - la **Nota de Crédito de proveedor** por $12.360;
   - el **pago** sugerido: $132.870 en efectivo, lo mismo que registró la distribuidora. Su deuda con la distribuidora queda en $0.
10. **La percepción del lado de la tienda (spec 5).** La compra trae la **percepción sufrida** de $4.230 (y la NC devuelve $360). **No va al costo** de los artículos. Aparece en el reporte **/reportes/percepciones › Sufridas** de Don Pepe. Del lado de la distribuidora, la misma percepción figura en **Practicadas**, a depositar en ARBA.

---

## Ejemplo 3 — Una devolución

**Spec:** 13.

1. El martes 15/12, Don Pepe encuentra **una caja de yerba con humedad**. En Mis pedidos › Devoluciones carga una solicitud con motivo **DAÑADO**, una foto y como resolución **Nota de Crédito**. No tiene que saber de qué factura viene: PuntoX la asigna sola a la **factura más reciente** de ese artículo, la del 9/12, que está dentro de los 30 días de plazo.
2. Marta la **aprueba**. En la próxima carga (viernes 18/12), la devolución aparece como una **parada de retiro**: la hoja dice "Retirar: 1 caja de yerba".
3. Pedro la retira. Se emite la **NC** a los precios de esa factura: $8.100 más la percepción de $243, en total **$8.343**. Como es DAÑADO, la caja **no vuelve a la venta**: se registra la baja "Devolución: dañado".
4. Don Pepe recibe el aviso y toca **"Registrar nota de crédito"**: se crea su NC de proveedor, que saca 10 unidades de su stock.

Si en cambio hubiera pedido **cambio**, sería mercadería por mercadería: una caja buena por la dañada, **sin comprobantes**.

---

## Ejemplo 4 — Crecer en el Marketplace

**Specs:** 6, 14, 15, 16, 17.

1. **Verificación (spec 14).** Con el perfil completo (logo, descripción y al menos una zona), Marta toca "Pedir verificación". El superadmin revisa la constancia de ARCA del CUIT y la **verifica**. Marta prende **"Aparecer en el directorio"** y deja los **precios públicos ocultos**, que es como viene por defecto.
2. **Publicaciones públicas (spec 14).** Pasa la gaseosa a visibilidad **pública**. Las categorías comunes del Marketplace la ubican en "Bebidas".
3. **Mercadito Ana la encuentra (spec 14).** Ana entra al **directorio** y ve "Distribuidora Norte · **Reparte en tu zona**: martes y viernes". En la página del proveedor ve la gaseosa con "Disponible" y "Pedí ser cliente para ver precios". No puede agregarla al carrito.
4. **Seguir (spec 15).** Ana toca **"Seguir"**. Desde ahora recibe sus **comunicados**.
5. **Comunicados (spec 15).**
   - Al publicar 15 artículos nuevos con "Avisar a mis seguidores", PuntoX los **junta** y a las 8:00 del día siguiente sale **un solo** comunicado: "Distribuidora Norte sumó 15 productos".
   - Marta puede mandar hasta **3 comunicados manuales por día** con el Plan Proveedor.
   - Ana silencia los de "Cambio de precio" y sigue recibiendo los demás.
6. **Promoción con comunicado (spec 16).** La promo de la yerba salió con "Avisar a mis seguidores": el comunicado `PROMOCION` llegó el 7/12 a las 8:00, solo a los **clientes** de la audiencia. Ana no lo recibe, porque todavía no es cliente, y tampoco ve la yerba, que es solo para clientes. Si un artículo **público** está en promoción, una tienda que no es cliente ve la marca "En promoción", sin el precio.
7. **Hacerse cliente (spec 6).** Ana busca a la distribuidora por **CUIT** y manda una **solicitud**. Marta la aprueba y crea el cliente con los datos fiscales de Ana. Ahora Ana ve los precios de su lista y puede pedir.
8. **"Avisame cuando haya" (spec 15).** La gaseosa se quedó sin stock. Ana toca "Avisame cuando haya", y cuando vuelve a haber disponible, la tarea diaria le avisa.
9. **El cambio de precio (spec 17).** El lunes 14/12 a las 00:05 se aplica el +8 %. En **Productos › Cambios de precio**, Marta ve el historial: anterior, nuevo y si algún precio "había cambiado" mientras tanto.

---

## Ejemplo 5 — Un día en la calle

**Specs:** 3, 9, 18, 19, 20, 24.

### Preparación (spec 18)

- Marta prende el **módulo de preventa** en el perfil comercial. Se crean los perfiles **"Preventista"** y **"Repartidor"**, que asigna a Juan y a Pedro.
- Prende **"Los preventistas pueden entregar en el momento"** (viene apagado).
- Crea la **zona de venta "Bernal Este"**, con visita los **lunes**, y arma la **cartera** de Juan: Don Pepe, Kiosco Sur y otros 39 clientes, cada semana. Pega el link de Google Maps de cada uno para guardar la ubicación.
- Como prendió el **aviso de visita** (spec 19), el domingo a las 8:00 Don Pepe recibe "Mañana pasa Juan de Distribuidora Norte".

### Juan, el preventista (lunes 14/12)

1. **Bajar el día (spec 24).** A las 7:40, con el wifi de su casa, Juan abre `/calle`. El teléfono guarda su ruta, la ficha de sus 41 clientes y los artículos con los precios de sus clientes. Arriba dice "Datos de las 7:40".
2. **Ruta del día (spec 19).** Ve "0 de 41". Don Pepe tiene la marca **"Pedido previo"**: el domingo mandó un pedido por el Marketplace. Juan toca **"Agregar a este pedido"** y le suma 2 cajas de yerba.
3. **Kiosco Sur: deuda vencida (specs 3 y 20).** La ficha muestra que Kiosco Sur debe **$50.000** de una factura del 20/11 con plazo de 15 días, **vencida el 5/12** (9 días de atraso). El kiosco le paga a Juan en efectivo. Juan toca **"Cobrar"**, aplica los $50.000 a esa factura y le manda el **recibo por WhatsApp**:
   - la factura queda **Pagada** al instante;
   - la plata queda **"a rendir"**, en poder de Juan.
4. **Pedido y entrega en el momento (specs 19 y 9).** Con la deuda saldada, Juan toma un pedido de **2 cajas de gaseosa ($24.000)**, que queda **pendiente**. Juan lleva gaseosas en el auto, así que toca **"Entregado en el momento"**:
   - anota que cobró **$24.000 en efectivo**;
   - se emite el **remito de entrega**, sin caja y sin mover stock, y Juan lo manda por WhatsApp;
   - el kiosco quiere los papeles impresos, así que Juan marca **"El cliente quiere los papeles impresos"**.

   Juan **no factura**: el pedido va a la caja.
5. **Sin señal (spec 24).** En "Almacén La Esquina", en un sótano, no hay señal. Juan registra la visita y toma un pedido; la pantalla dice **"Sin señal · 2 sin enviar"**. Dos cuadras después vuelve la señal y el teléfono envía todo solo. Como la yerba ya no alcanzaba para todo, el pedido reserva lo disponible, deja el resto **"a reponer"** y a Juan le llega el aviso.

### En la oficina (lunes 14/12, a la tarde)

6. **Facturar lo entregado (spec 9).** En **Caja › Cobros › Pedidos para facturar**, Laura ve el pedido de Kiosco Sur con las marcas **"Entregado"** y **"Cobró Juan: $24.000 en efectivo"**. Juan le da la plata, y Laura factura de contado con las cantidades entregadas, que no se pueden cambiar:
   - el stock baja recién ahora, una sola vez;
   - el pedido pasa directo a **entregado**, sin ir a "Para entregar";
   - a Juan le llega "La factura del pedido está lista" y la comparte desde la ficha.
7. **Rendición de Juan (spec 20).** Juan toca **"Rendir"** y declara $50.000. Laura, en **Caja › Rendiciones**, cuenta y **recibe**: el cobro entra en **su** caja con Juan como usuario. Los $24.000 del kiosco no van en la rendición: ya entraron con la factura.
8. **Los papeles (spec 19).** El lunes siguiente, la ficha de Kiosco Sur muestra **"Llevar en papel: remito N.º 45 y factura A 0003-00000128"**. Juan los lleva impresos y toca "Papeles entregados".

### Pedro, el repartidor (martes 15/12)

1. **El cambio.** Antes de salir, Laura le da **$20.000 de cambio** desde la caja.
2. **La carga desde el teléfono (spec 20).** En `/calle`, Pedro ve la carga del día y toca "Salí". En cada parada marca el resultado:
   - **Entregado**, con una **foto del remito firmado**;
   - **cobro a rendir** aplicado a la factura, y el recibo por WhatsApp.
3. **Un parcial.** En una parada llegan 2 cajas rotas. Pedro marca **entregado parcial** con motivo ROTURA. La **NC queda por emitir**: Laura la emite después desde **Caja › Cobros**, y ahí se registra la baja. La calle no emite comprobantes fiscales.
4. **Un gasto.** Carga **$8.000 de nafta**, con la foto del ticket, como gasto a rendir.
5. **La rendición.** Pedro cobró $300.000 en efectivo. Al volver toca **"Rendir"**: lo esperado en efectivo es $20.000 + $300.000 − $8.000 = **$312.000**, y declara $312.000. Laura cuenta **$311.500** y la recibe:
   - los cobros entran en su caja;
   - la nafta queda como gasto de su caja;
   - se registra un **faltante de $500 a nombre de Pedro**.
6. **El panel de preventa** muestra, por persona: visitas, pedidos, cobrado, lo que cada uno tiene **sin rendir**, faltantes del mes y el último envío de cada teléfono.

---

## Ejemplo 6 — Mover mercadería entre depósitos

**Spec:** 21.

1. Casa Central se está quedando sin gaseosa. Marta entra con la sucursal **Depósito Sur** activa y crea una transferencia a Casa Central. Toca **"Completar con lo que le falta al destino"**: PuntoX propone 60 cajas, según el stock mínimo de Casa Central.
2. Toca **"Enviar"**: el stock de Depósito Sur baja enseguida. Imprime la hoja y la manda con el flete. En Casa Central llega el aviso "Transferencia N.º 12 en camino".
3. Al llegar, Laura, con Casa Central activa, cuenta **58 cajas** y recibe la transferencia. Casa Central suma 58, y la transferencia queda **recibida con diferencias** (faltan 2). Marta recibe el aviso. Las 2 cajas no vuelven a ningún stock: quedan registradas en la transferencia.

Esta función sirve a **cualquier comercio** con varios locales o depósitos, tienda o proveedor.

---

## Qué spec cubre cada ejemplo

| # | Spec | Dónde aparece |
|---|---|---|
| 1 | [Orquestación de venta y compra](../../Specs/portal-proveedores/orquestacion-venta-compra/spec.md) | Ej. 1 (paso 2); la usan los ej. 2 y 5 |
| 2 | [Tenant proveedor](../../Specs/portal-proveedores/tenant-proveedor/spec.md) | Ej. 1 |
| 3 | [Plazo de pago y deuda vencida](../../Specs/portal-proveedores/plazo-pago-deuda-vencida/spec.md) | Ej. 2 (factura pagada), ej. 5 (Kiosco Sur) |
| 4 | [Percepciones en la venta](../../Specs/portal-proveedores/percepciones-venta/spec.md) | Ej. 1 y 2 |
| 5 | [Percepciones en las compras y reportes](../../Specs/portal-proveedores/percepciones-compras-reporte/spec.md) | Ej. 2 (paso 10) |
| 6 | [Vínculos comerciales](../../Specs/portal-proveedores/vinculos-comerciales/spec.md) | Ej. 1 (invitación), ej. 4 (solicitud) |
| 7 | [Publicaciones](../../Specs/portal-proveedores/publicaciones-proveedor/spec.md) | Ej. 1 |
| 8 | [Pedidos y reserva](../../Specs/portal-proveedores/pedidos-b2b-reserva/spec.md) | Ej. 2 |
| 9 | [Venta desde el pedido](../../Specs/portal-proveedores/pedidos-b2b-venta/spec.md) | Ej. 2 (factura desde la caja), ej. 5 (lo entregado en la calle) |
| 10 | [Fecha de entrega y zonas](../../Specs/portal-proveedores/fecha-entrega-zonas/spec.md) | Ej. 1 y 2 |
| 11 | [Entregas y hoja de carga](../../Specs/portal-proveedores/entregas-hoja-carga/spec.md) | Ej. 2 |
| 12 | [Recepción en la tienda](../../Specs/portal-proveedores/recepcion-tienda/spec.md) | Ej. 2 |
| 13 | [Devoluciones y cambios](../../Specs/portal-proveedores/devoluciones-cambios/spec.md) | Ej. 3 |
| 14 | [Directorio y verificación](../../Specs/portal-proveedores/directorio-verificacion/spec.md) | Ej. 4 |
| 15 | [Seguir y comunicados](../../Specs/portal-proveedores/seguir-comunicados/spec.md) | Ej. 4 |
| 16 | [Promociones](../../Specs/portal-proveedores/promociones-proveedor/spec.md) | Ej. 2 y 4 |
| 17 | [Precios programados](../../Specs/portal-proveedores/precios-programados/spec.md) | Ej. 2 y 4 |
| 18 | [Preventa y cartera](../../Specs/portal-proveedores/preventa-cartera/spec.md) | Ej. 5 |
| 19 | [El preventista en la calle](../../Specs/portal-proveedores/calle-preventista/spec.md) | Ej. 5 |
| 20 | [Repartidor y cobros a rendir](../../Specs/portal-proveedores/calle-reparto-caja/spec.md) | Ej. 5 |
| 21 | [Transferencias de stock](../../Specs/portal-proveedores/transferencias-stock/spec.md) | Ej. 6 |
| 22 | ~~Autoventa~~ | Descartada: la calle solo toma pedidos y puede entregarlos; factura la caja |
| 23 | ~~Ticket por Bluetooth~~ | Descartada: sin factura en la calle no hay ticket; remito y factura van por link |
| 24 | [La calle sin señal](../../Specs/portal-proveedores/calle-sin-conexion/spec.md) | Ej. 5 |

## Reglas que se repiten en todos los ejemplos

- **Cada comercio ve solo lo suyo.** La tienda nunca ve el stock, las ventas ni los clientes del proveedor, y al revés.
- **Una caja por sucursal.** Factura y cobra quien tiene la caja abierta. Lo que se cobra en la calle va **a rendir** y entra en la caja al recibir la rendición.
- **La calle no emite comprobantes fiscales.** Toma pedidos, entrega con remito, cobra con recibo y deja las NC por emitir.
- **El servidor manda.** Precios, reserva, crédito y percepciones se calculan siempre en el servidor, también cuando el teléfono trabajó sin señal.
- **El pedido conserva su precio.** Una promoción que termina o un aumento programado no cambian un pedido ya enviado.
