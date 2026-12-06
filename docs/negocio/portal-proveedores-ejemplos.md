# 🧭 Portal de Proveedores — ejemplos prácticos

Un caso completo, de punta a punta, que recorre **las specs** del Portal de Proveedores, el Marketplace B2B y el módulo de calle. Sirve para entender cómo encajan las piezas antes de leer cada spec.

| Metadato | Detalle |
|---|---|
| **Fecha** | 2026-12-06 |
| **Specs** | [Mapa en Specs/portal-proveedores/](../../Specs/portal-proveedores/README.md): 26 specs; la 23 (ticket Bluetooth) se descartó y la 22 (autoventa) volvió el 06/12/2026. ✅ Aprobadas por el usuario el 06/12/2026 |
| **Reglas** | [flujo-y-reglas.md](../../Specs/portal-proveedores/flujo-y-reglas.md): cómo trabaja el portal de punta a punta y las reglas de caja, stock, cuenta corriente, comprobantes, tienda y calle, cada una con su spec dueña |
| **Estado del código** | Nada implementado todavía: los ejemplos describen cómo **va a** funcionar |

> Los ejemplos son ilustrativos. Si algo de acá no coincide con una spec o con las reglas de [flujo-y-reglas.md](../../Specs/portal-proveedores/flujo-y-reglas.md), **mandan la spec y las reglas**. Los nombres, montos y fechas son inventados; las fechas usan el calendario real de diciembre de 2026.

---

## Los personajes

| Quién | Qué es | Detalle |
|---|---|---|
| **Distribuidora Norte** | Comercio de tipo **proveedor**, en Quilmes | Sucursales: **Casa Central** (depósito de pedidos) y **Depósito Sur**. Agente de percepción de IIBB en ARBA. |
| Marta | Administradora de Distribuidora Norte | Arma cargas, publica, aprueba devoluciones. |
| Laura | Cajera de Distribuidora Norte | Tiene la caja abierta en Casa Central: factura, cobra y recibe rendiciones. |
| Juan | Preventista | Recorre su cartera con el teléfono. |
| Pedro | Repartidor | Hace las cargas con el camión. |
| Sofía | Vendedora del salón de ventas de Casa Central | Tiene permiso de caja (ejemplo 7). |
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
2. **El núcleo listo (spec 1).** No se ve, pero desde ahora ventas y compras pasan por `crearVenta()` y `crearCompra()`, con la sucursal que el usuario tiene elegida y la caja abierta de esa sucursal (`CAJA-3`). Es lo que después usan "Generar venta" (spec 9) y la recepción de la tienda (spec 12) para vender y comprar con las mismas reglas que el POS.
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

   Como es contra entrega, va a **cuenta corriente sin vencimiento hasta que se entregue** (`CTA-4`). Ahora el stock real de la yerba baja a 190 y la reserva queda en 0. El pedido pasa a **facturado**, y Don Pepe recibe el aviso con el **día de entrega** y el **link de su factura**. En el detalle del pedido, la línea de tiempo suma "Facturado" (`SIS-5`).

   Laura podría haber emitido un presupuesto o un remito en lugar de la factura. En un pedido, cualquiera de los tres baja el stock, sin importar la configuración del mostrador (`STOCK-3`); el presupuesto y el remito van sin percepciones y se corrigen con una **devolución** en lugar de una NC (spec 25).

### La entrega (viernes 11/12)

7. **La carga (spec 11).** En Entregas › Para entregar, Marta elige los pedidos de la zona Sur y arma la **carga N.º 1** con Pedro como chofer. Imprime la **hoja de carga**, con el total por artículo para preparar y las paradas en orden, y toca "Salió".
8. **Al volver, "Cerrar carga" (spec 11).** Pedro cuenta cómo le fue. Como la NC y el cobro necesitan la caja abierta, la carga la cierra **Laura**. En lo de Don Pepe llegó **una caja de gaseosa rota**: Laura marca la parada **entregado parcial**, con 4 de 5 cajas y motivo **ROTURA**, y en el mismo paso:
   - se emite la **Nota de Crédito** por la caja rota: $12.000 más la percepción proporcional de $360, en total **$12.360**;
   - se registra la **baja** de la caja rota;
   - registra el **cobro**: Don Pepe pagó **$132.870 en efectivo** (lo que quedaba), aplicado a esa factura. Pedro le da la plata a Laura, que entra en su caja.

   La factura queda **Pagada** (spec 3) y Don Pepe recibe el aviso "entregado parcial", con la NC.

   Si la carga la cerrara Marta, que no tiene caja, las paradas se marcarían igual, y la NC y el cobro quedarían pendientes en **Caja › Cobros › "Pendientes de entregas"** hasta que Laura los confirme (`CAJA-6`). Y si Don Pepe no hubiera pagado, la factura quedaría en su cuenta corriente con **vencimiento el 11/12**, el día de la entrega: desde el día siguiente, un pedido nuevo suyo iría a revisión por deuda vencida (`CTA-4`, `CTA-8`).

### La recepción en la tienda (viernes 11/12, a la tarde)

9. **Confirmar (spec 12).** Don Pepe abre **Mis pedidos › Confirmar recepción**. PuntoX asocia cada artículo de la distribuidora con uno suyo:
   - **Yerba**: "Caja x 10" con su "Yerba 1 kg" por unidad, factor **10**. Entran **100 unidades**, con un costo de **$810** por unidad ($8.100 ÷ 10).
   - **Gaseosa**: factor **12**. Entraron 4 cajas, así que suben **48 unidades** con un costo de **$1.000**.

   La pantalla muestra los precios de venta nuevos según sus porcentajes de ganancia, y Don Pepe confirma. Se crean, en su comercio y con su caja abierta:
   - la **compra** por la factura completa ($145.230);
   - la **Nota de Crédito de proveedor** por $12.360;
   - el **pago** sugerido: $132.870 en efectivo, lo mismo que registró la distribuidora. Su deuda con la distribuidora queda en $0.

   Si contara la mercadería un empleado sin caja, tocaría **"Guardar conteo"**, que todavía no cambia nada, y la recepción la confirmaría después quien tenga la caja abierta de Bernal (`TIENDA-2`).
10. **La percepción del lado de la tienda (spec 5).** La compra trae la **percepción sufrida** de $4.230 (y la NC devuelve $360). **No va al costo** de los artículos. Aparece en el reporte **/reportes/percepciones › Sufridas** de Don Pepe. Del lado de la distribuidora, la misma percepción figura en **Practicadas**, a depositar en ARBA.

---

## Ejemplo 3 — Una devolución

**Spec:** 13.

1. El martes 15/12, Don Pepe encuentra **una caja de yerba con humedad**. En Mis pedidos › Devoluciones carga una solicitud con motivo **DAÑADO**, una foto y como resolución **Nota de Crédito**. No tiene que saber de qué factura viene: PuntoX la asigna sola a la **factura más reciente** de ese artículo, la del 9/12, que está dentro de los 30 días de plazo.
2. Marta la **aprueba**. En la próxima carga (viernes 18/12), la devolución aparece como una **parada de retiro**: la hoja dice "Retirar: 1 caja de yerba".
3. Pedro la retira y, al cerrar la carga, Laura emite la **NC** a los precios de esa factura: $8.100 más la percepción de $243, en total **$8.343**. Como es DAÑADO, la caja **no vuelve a la venta**: en el mismo paso se registra la baja "Devolución: dañado". La factura ya estaba pagada, así que la NC deja **$8.343 a favor** de Don Pepe en su cuenta corriente; Laura también podría devolverle la plata (`CTA-9`).
4. Don Pepe recibe el aviso y toca **"Registrar nota de crédito"**: se crea su NC de proveedor, que saca 10 unidades de su stock.

Si en cambio hubiera pedido **cambio**, sería mercadería por mercadería: una caja buena por la dañada, **sin comprobantes**.

Si el pedido se hubiera facturado con presupuesto o remito, en lugar de la NC sería una **devolución** no fiscal, sin percepción (spec 25), y Don Pepe la registraría como NC de proveedor sin datos fiscales (`TIENDA-7`).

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

**Specs:** 3, 9, 11, 18, 19, 20, 24.

### Preparación (spec 18)

- Marta prende el **módulo de preventa** en el perfil comercial. Se crean los perfiles **"Preventista"** y **"Repartidor"**, que asigna a Juan y a Pedro, con acceso a **Casa Central**, el depósito de pedidos: todo lo de la calle pasa ahí (`CALLE-8`).
- Prende **"Los preventistas pueden entregar en el momento"** (viene apagado). **"Los preventistas pueden cobrar"** ya viene prendido.
- Crea la **zona de venta "Bernal Este"**, con visita los **lunes**, y arma la **cartera** de Juan: Don Pepe, Kiosco Sur y otros 39 clientes, cada semana. Pega el link de Google Maps de cada uno para guardar la ubicación.
- Como prendió el **aviso de visita** (spec 19), el domingo a las 8:00 Don Pepe recibe "Mañana pasa Juan de Distribuidora Norte".

### Juan, el preventista (lunes 14/12)

1. **La carga (spec 19).** A las 7:30, en Casa Central, Juan sube **10 cajas de gaseosa** al auto y Marta registra la **salida de su carga**. Salen del **disponible**, no del stock: el stock de la gaseosa no cambia, pero hay 10 cajas disponibles menos, que el mostrador, el Marketplace y los pedidos ya no cuentan. Solo se carga lo disponible: si no alcanzara, Marta vería "Hay 6 disponibles".
2. **Bajar el día (spec 24).** A las 7:40, con el wifi del depósito, Juan abre `/calle`. El teléfono guarda su ruta, la ficha de sus 41 clientes, los artículos con los precios de sus clientes y su carga: en **"Mi carga"** ve las 10 cajas de gaseosa. Arriba dice "Datos de las 7:40".
3. **Ruta del día (spec 19).** Ve "0 de 41". Don Pepe tiene la marca **"Pedido previo"**: el domingo mandó un pedido por el Marketplace. Juan toca **"Agregar a este pedido"** y le suma 2 cajas de yerba.
4. **Kiosco Sur: deuda vencida (specs 3 y 20).** La ficha muestra que Kiosco Sur debe **$50.000** de una factura del 20/11 con plazo de 15 días, **vencida el 5/12** (9 días de atraso). El kiosco le paga a Juan en efectivo. Juan toca **"Cobrar"**, aplica los $50.000 a esa factura y le manda el **recibo por WhatsApp**:
   - la factura queda **Pagada** al instante;
   - la plata queda **"a rendir"**, en poder de Juan.
5. **Pedido y entrega en el momento (specs 19, 20 y 9).** Con la deuda saldada (si no, el pedido iría a revisión y no se podría entregar), Juan toma un pedido de **2 cajas de gaseosa ($24.000)**, que queda **pendiente** y reserva 2 cajas en Casa Central. Como las lleva en su carga, toca **"Entregado en el momento"**:
   - las 2 cajas salen de su carga, que queda con **8**, y pasan a ser la reserva del pedido; las 2 que el pedido tenía reservadas en Casa Central vuelven a estar disponibles;
   - se emite el **remito de entrega**: un comprobante propio, que documenta la entrega y **no es una venta** (sin caja, sin cuenta corriente y sin mover stock);
   - el kiosco paga los $24.000 en efectivo. Es un **cobro a rendir**, como el de la deuda: el recibo sale en el momento, el saldo del kiosco baja al instante y la plata queda en poder de Juan. El recibo queda vinculado al pedido y **espera su factura**;
   - Juan manda el remito y el recibo por WhatsApp, y como el kiosco quiere los papeles impresos, marca **"El cliente quiere los papeles impresos"**.

   Juan **no factura**: el pedido va a la caja con la marca "Entregado". Solo se entrega lo que hay en la carga: con un pedido de 12 cajas, el teléfono habría dicho "Te quedan 10 en la carga".
6. **Sin señal (spec 24).** En "Almacén La Esquina", en un sótano, no hay señal. Juan registra la visita y toma un pedido; la pantalla dice **"Sin señal · 2 sin enviar"**. Dos cuadras después vuelve la señal y el teléfono envía todo solo. Como la yerba ya no alcanzaba para todo, el pedido reserva lo disponible, deja el resto **"a reponer"** y a Juan le llega el aviso. Con un cobro o una entrega sin enviar, el teléfono no lo habría dejado cerrar sesión.

### En la oficina (lunes 14/12, a la tarde)

7. **La vuelta de la carga (spec 19).** A las 18 h, Juan vuelve con **7 cajas de gaseosa**. Marta registra la **vuelta**: se esperaban **8** (10 que salieron − 2 entregadas). Las 7 vuelven al disponible, y la que falta sale por una **baja "Faltante en calle" a nombre de Juan**. La carga queda **cerrada**. La caja que falta no se descuenta de la rendición, que es de plata: queda a nombre de Juan, y el panel la muestra con su costo.
8. **Facturar lo entregado (spec 9).** En **Caja › Cobros › Pedidos para facturar**, Laura ve el pedido de Kiosco Sur con las marcas **"Entregado"** y **"Cobró Juan: $24.000, recibo a rendir"**. Factura con las cantidades entregadas, que no se pueden cambiar:
   - el stock de Casa Central baja recién ahora, una sola vez, y se consume la reserva del pedido;
   - la factura va a la cuenta corriente del kiosco y, en el mismo paso, se le aplica el recibo de Juan: queda **Pagada**. Lo que hubiera quedado sin cobrar vencería el día de la entrega, o con el plazo de 15 días si el pedido era a cuenta corriente (`CTA-5`);
   - el pedido pasa directo a **entregado**, sin ir a "Para entregar";
   - a Juan le llega "La factura del pedido está lista" y la comparte desde la ficha.

   La plata no pasa por la caja al facturar: va en la rendición de Juan.
9. **Rendición de Juan (spec 20).** Juan toca **"Rendir"** y declara **$74.000**: los $50.000 de la deuda vencida y los $24.000 de la entrega. Laura, en **Caja › Rendiciones**, cuenta y **recibe**: los dos cobros entran en **su** caja con Juan como usuario. El orden no importa: si Juan hubiera rendido antes de la factura, la plata entraba igual y el recibo seguía esperando la factura.
10. **Los papeles (spec 19).** El lunes siguiente, la ficha de Kiosco Sur muestra **"Llevar en papel: remito de entrega N.º 45 y factura A 0003-00000128"**. Juan los lleva impresos y toca "Papeles entregados".

### Pedro, el repartidor (martes 15/12)

1. **El cambio.** Antes de salir, Laura le da **$20.000 de cambio** desde la caja.
2. **El reparto desde el teléfono (spec 20).** En `/calle`, Pedro ve la carga de reparto del día (la que Marta armó en Entregas, spec 11) y toca "Salí". En cada parada marca el resultado:
   - **Entregado**, con una **foto del remito firmado**;
   - **cobro a rendir** aplicado a la factura, y el recibo por WhatsApp.
3. **Un parcial.** En una parada llegan 2 cajas rotas. Pedro marca **entregado parcial** con motivo ROTURA. La calle no emite comprobantes fiscales, así que la **NC queda por emitir** en **Caja › Cobros › "Pendientes de entregas"**: Laura la emite después, y en el mismo paso se registra la baja. Si el pedido se hubiera facturado con presupuesto o remito, sería una devolución (spec 25).
4. **Un gasto.** Carga **$8.000 de nafta**, con la foto del ticket, como gasto a rendir.
5. **La rendición.** Pedro cobró $300.000 en efectivo y una **transferencia de $40.000**. Al volver toca **"Rendir"**: lo esperado en efectivo es $20.000 + $300.000 − $8.000 = **$312.000**, y declara $312.000. Laura cuenta **$311.500**, confirma que la transferencia se acreditó y la recibe:
   - los cobros entran en su caja;
   - la nafta queda como gasto de su caja;
   - se registra un **faltante de $500 a nombre de Pedro**.

   Si la transferencia no se hubiera acreditado, Laura la marcaría **"no acreditada"**: el recibo se anula, la deuda del cliente vuelve y a Pedro le llega el aviso.
6. **El panel de preventa** muestra, por persona: visitas, pedidos, cobrado, lo que cada uno tiene **sin rendir**, las **cargas abiertas**, los faltantes del mes (de plata, como los $500 de Pedro, y de mercadería, como la caja de gaseosa de Juan) y el último envío de cada teléfono.

---

## Ejemplo 6 — Mover mercadería entre depósitos

**Spec:** 21.

1. Casa Central se está quedando sin gaseosa. Marta entra con la sucursal **Depósito Sur** activa y crea una transferencia a Casa Central. Toca **"Completar con lo que le falta al destino"**: PuntoX propone 60 cajas, según el stock mínimo de Casa Central.
2. Toca **"Enviar"**: el stock de Depósito Sur baja enseguida. Imprime la hoja y la manda con el flete. En Casa Central llega el aviso "Transferencia N.º 12 en camino".
3. Al llegar, Laura, con Casa Central activa, cuenta **58 cajas** y recibe la transferencia. Casa Central suma 58, y la transferencia queda **recibida con diferencias** (faltan 2). Marta recibe el aviso. Las 2 cajas no vuelven a ningún stock: quedan registradas en la transferencia.

Esta función sirve a **cualquier comercio** con varios locales o depósitos, tienda o proveedor.

---

## Ejemplo 7 — Un día completo de un proveedor con local

**Specs:** 8, 9, 10, 11, 19, 20 y 26.

Distribuidora Norte abrió un **salón de ventas** en Casa Central, la misma sucursal que el depósito de pedidos. El mismo día trabajan el mostrador, los pedidos del Marketplace, la preventa y el reparto, con **el mismo stock y la misma caja**. Marta prendió dos opciones:
- **"Caja compartida"** (spec 26): todos los de Casa Central con permiso de caja cobran en la caja abierta, y cada movimiento queda a nombre de quien lo hizo.
- **"Los clientes pueden retirar en el local"** (spec 8).

| Quién | Qué hace ese día |
|---|---|
| Laura | Abre la caja y atiende el mostrador. Es la cajera de turno: recibe las rendiciones. |
| Sofía | Vende en el mostrador y cobra en la misma caja. |
| Marta | Registra la carga de Juan, factura los pedidos y arma el reparto, con la misma caja. |
| Juan | Sale con su carga a tomar pedidos y a entregar en el momento. |
| Pedro | Reparte los pedidos ya facturados. |

### Antes de abrir

Las tareas automáticas: a las 00:05 se aplican los precios programados; a las 6:00 se liberan las reservas vencidas (nunca la de un pedido ya entregado en la calle); a las 8:00 salen los comunicados y los avisos de visita del día siguiente.

### La mañana (martes 15/12)

1. **Apertura (spec 26).** A las 7:30, Laura abre la caja de Casa Central con $30.000. Es la única caja de la sucursal, y la usan todos los que tienen permiso de caja.
2. **Las salidas (specs 19 y 11).** Marta registra la salida de la carga de Juan: 10 cajas de gaseosa salen del disponible. Pedro sale con la carga de reparto de la zona Sur, que Marta armó ayer con pedidos ya facturados, y Laura le da $20.000 de cambio.
3. **Marketplace (spec 8).** A las 10, Don Pepe pide 5 cajas de gaseosa: el pedido reserva en Casa Central y queda pendiente, con la fecha del próximo reparto de su zona. Si tuviera deuda vencida, también de una compra fiada en el mostrador, el pedido iría a revisión.
4. **Mostrador (spec 26).** A las 10:30, Sofía vende 3 cajas de gaseosa a un almacén del barrio y las cobra en la misma caja que abrió Laura; el movimiento queda a nombre de Sofía.
   - El mostrador vende solo lo disponible: no puede vender lo reservado para pedidos ni lo que está en el auto de Juan.
   - Los interruptores de "descuenta stock" de la configuración valen para el mostrador, no para los pedidos.
5. **Preventa (spec 19).** A las 11, Juan toma un pedido de 2 cajas de gaseosa para Kiosco Sur, que no usa PuntoX, y el pedido reserva 2 cajas en Casa Central. Como las lleva, lo entrega en el momento con su carga: deja el remito de entrega y cobra los $24.000 a rendir.
6. **Retiro en el local (specs 8, 10 y 11).** El lunes, Mercadito Ana pidió 4 cajas de gaseosa ($48.000) contra entrega, con **"Lo retiro en Casa Central"**. El carrito le dijo "Listo para retirar desde el martes 15/12", y Marta lo facturó esa tarde. A las 11:30 pasa Ana a buscarlo, y Laura toca **"Entregar en el local"** y cobra los $48.000 en efectivo:
   - el cobro entra en la caja aplicado a esa factura, que queda **Pagada**;
   - el pedido pasa a **entregado** sin pasar por una carga;
   - si Ana no hubiera pagado, la factura vencía ese mismo día.

   A la tarde, en su negocio, Ana confirma la recepción y la compra le entra sola.
7. **Reparto (spec 20).** Pedro marca cada parada desde el teléfono y cobra a rendir. En una parada llega una caja rota y la NC queda por emitir en "Pendientes de entregas". Como la caja es compartida, Marta la emite desde la oficina, y la baja se registra en el mismo paso.

### La tarde

8. **Facturación (spec 9).** Desde **"Pedidos para facturar"**, Marta factura el pedido de Don Pepe y el de Kiosco Sur, que pasa directo a entregado con el recibo de Juan aplicado. Mientras tanto, Laura y Sofía siguen cobrando en el mostrador: las tres usan la misma caja a la vez. Al mediodía Laura salió a almorzar, y la caja siguió funcionando.
9. **El reparto de mañana (spec 11).** Marta arma la próxima carga con lo facturado. Las 5 cajas de Don Pepe siguen en el depósito, ya facturadas, hasta que salgan.
10. **Vueltas y rendiciones (specs 19 y 20).**
    - Juan vuelve con 7 cajas. Falta 1, que sale por una baja "Faltante en calle" a su nombre.
    - Juan rinde sus $24.000, y Pedro lo cobrado en el reparto, con la nafta como gasto.
    - Laura, la cajera de turno, recibe las dos rendiciones: cada cobro entra con el usuario de la calle. Aunque la caja es compartida, Marta no puede recibirlas.
    - Si Laura no hubiera abierto la caja, nadie rendía ese día: Juan y Pedro se quedaban con la plata a rendir y seguían trabajando, y los pedidos seguían entrando.

### El cierre

11. A las 20, Laura cierra la caja. Hay un solo arqueo, con el efectivo de todo el día. El reporte suma el bloque **"Por usuario"**: lo que cobraron Laura y Sofía en el mostrador, el retiro de Ana, la NC que emitió Marta y los cobros rendidos de Juan y Pedro.

### El stock de la gaseosa en Casa Central

| Hora | Qué pasa | Stock | Reservado | En calle | Disponible |
|---|---|---|---|---|---|
| 7:30 | Sale la carga de Juan con 10 | 150 | 0 | 10 | **140** |
| 10:00 | Don Pepe pide 5 por el Marketplace | 150 | 5 | 10 | **135** |
| 10:30 | Sofía vende 3 en el mostrador | 147 | 5 | 10 | **132** |
| 11:00 | Juan toma un pedido de 2 para Kiosco Sur, que reserva | 147 | 7 | 10 | **130** |
| 11:05 | …y lo entrega de su carga: el depósito libera esas 2 | 147 | 7 | 8 | **132** |
| 15:00 | Marta factura lo de Don Pepe | 142 | 2 | 8 | **132** |
| 15:10 | Marta factura lo de Kiosco Sur, ya entregado | 140 | 0 | 8 | **132** |
| 18:00 | Juan vuelve con 7; la que falta sale por una baja | 139 | 0 | 0 | **139** |

Las 4 cajas de Ana no aparecen: bajaron del stock el lunes, al facturar. Ningún canal puede vender dos veces la misma caja.

### Sin la caja compartida

Con la opción apagada, todo funciona igual, pero solo Laura puede cobrar:
- Sofía vende en diferido y Laura le cobra.
- Marta no puede facturar pedidos, emitir la NC ni recibir rendiciones.
- Si Laura sale a almorzar, nadie factura.

La otra salida es armar el local como otra sucursal, con su propia caja y su propio stock, y reponerlo con transferencias (spec 21).

---

## Qué spec cubre cada ejemplo

| # | Spec | Dónde aparece |
|---|---|---|
| 1 | [Orquestación de venta y compra](../../Specs/portal-proveedores/orquestacion-venta-compra/spec.md) | Ej. 1 (paso 2); la usan los ej. 2 y 5 |
| 2 | [Tenant proveedor](../../Specs/portal-proveedores/tenant-proveedor/spec.md) | Ej. 1 |
| 3 | [Plazo de pago y deuda vencida](../../Specs/portal-proveedores/plazo-pago-deuda-vencida/spec.md) | Ej. 2 (contra entrega y factura pagada), ej. 5 (Kiosco Sur y el recibo que espera la factura) |
| 4 | [Percepciones en la venta](../../Specs/portal-proveedores/percepciones-venta/spec.md) | Ej. 1 y 2 |
| 5 | [Percepciones en las compras y reportes](../../Specs/portal-proveedores/percepciones-compras-reporte/spec.md) | Ej. 2 (paso 10) |
| 6 | [Vínculos comerciales](../../Specs/portal-proveedores/vinculos-comerciales/spec.md) | Ej. 1 (invitación), ej. 4 (solicitud) |
| 7 | [Publicaciones](../../Specs/portal-proveedores/publicaciones-proveedor/spec.md) | Ej. 1 |
| 8 | [Pedidos y reserva](../../Specs/portal-proveedores/pedidos-b2b-reserva/spec.md) | Ej. 2; ej. 7 (retiro en el local) |
| 9 | [Venta desde el pedido](../../Specs/portal-proveedores/pedidos-b2b-venta/spec.md) | Ej. 2 (factura desde la caja), ej. 5 (lo entregado en la calle) |
| 10 | [Fecha de entrega y zonas](../../Specs/portal-proveedores/fecha-entrega-zonas/spec.md) | Ej. 1 y 2; ej. 7 (fecha para retirar) |
| 11 | [Entregas y hoja de carga](../../Specs/portal-proveedores/entregas-hoja-carga/spec.md) | Ej. 2 y 3; ej. 5 (pendientes para la caja); ej. 7 (entregar en el local) |
| 12 | [Recepción en la tienda](../../Specs/portal-proveedores/recepcion-tienda/spec.md) | Ej. 2 |
| 13 | [Devoluciones y cambios](../../Specs/portal-proveedores/devoluciones-cambios/spec.md) | Ej. 3 |
| 14 | [Directorio y verificación](../../Specs/portal-proveedores/directorio-verificacion/spec.md) | Ej. 4 |
| 15 | [Seguir y comunicados](../../Specs/portal-proveedores/seguir-comunicados/spec.md) | Ej. 4 |
| 16 | [Promociones](../../Specs/portal-proveedores/promociones-proveedor/spec.md) | Ej. 2 y 4 |
| 17 | [Precios programados](../../Specs/portal-proveedores/precios-programados/spec.md) | Ej. 2 y 4 |
| 18 | [Preventa y cartera](../../Specs/portal-proveedores/preventa-cartera/spec.md) | Ej. 5 |
| 19 | [El preventista en la calle](../../Specs/portal-proveedores/calle-preventista/spec.md) | Ej. 5 (ruta, carga del preventista y entrega en el momento) |
| 20 | [Repartidor y cobros a rendir](../../Specs/portal-proveedores/calle-reparto-caja/spec.md) | Ej. 5 (cobros a rendir y rendiciones) |
| 21 | [Transferencias de stock](../../Specs/portal-proveedores/transferencias-stock/spec.md) | Ej. 6 |
| 22 | [Autoventa](../../Specs/portal-proveedores/autoventa/spec.md) | Sin ejemplo todavía: vender desde la carga a un cliente o a un alta rápida; factura la caja |
| 23 | ~~Ticket por Bluetooth~~ | Descartada: sin factura en la calle no hay ticket; remito y factura van por link |
| 24 | [La calle sin señal](../../Specs/portal-proveedores/calle-sin-conexion/spec.md) | Ej. 5 |
| 25 | [Devolución de presupuestos y remitos](../../Specs/portal-proveedores/devolucion-no-fiscal/spec.md) | Ej. 2, 3 y 5: corrige lo facturado con presupuesto o remito, como la NC corrige la factura |
| 26 | [Caja compartida](../../Specs/portal-proveedores/caja-compartida/spec.md) | Ej. 7: varias personas cobran en la caja de Casa Central |

## Reglas que se repiten en todos los ejemplos

Son un resumen. La lista completa, con la spec dueña de cada regla, está en [flujo-y-reglas.md](../../Specs/portal-proveedores/flujo-y-reglas.md).

- **Cada comercio ve solo lo suyo.** La tienda nunca ve el stock, las ventas ni los clientes del proveedor, y al revés (`TIENDA-1`).
- **Una caja por sucursal.** Factura y cobra quien puede usar la caja abierta de la sucursal de la operación: hoy, quien la abrió; con la caja compartida, todos los de la sucursal con permiso de caja, cada movimiento a su nombre. Quien no puede usarla no carga datos falsos: deja la NC o el cobro **pendiente para la caja** (`CAJA-3`, `CAJA-6`, `CAJA-8`).
- **Todo lo que se cobra en la calle es un cobro a rendir.** El recibo sale en el momento y la plata entra en la caja al recibir la rendición. Lo cobrado al entregar en el momento espera la factura del pedido. La rendición la recibe solo el cajero de turno; sin caja abierta no se rinde, pero los pedidos siguen entrando (`CALLE-2`, `CAJA-7`).
- **La calle no emite comprobantes fiscales.** Toma pedidos, entrega con el remito de entrega (que no es una venta), cobra con recibo y deja las NC por emitir (`CALLE-1`, `COMP-4`).
- **La mercadería se cuenta una sola vez.** Disponible = stock − reservado − en calle. El pedido reserva, la carga del preventista sale del disponible y el stock baja al facturar, con factura, presupuesto o remito (`STOCK-1`, `STOCK-3`, `STOCK-8`).
- **Cada comprobante se corrige con el suyo.** La factura, con NC; el presupuesto o el remito, con devolución (`COMP-2`).
- **El contra entrega vence el día de la entrega.** Hasta entonces, la deuda no vence (`CTA-4`).
- **El servidor manda.** Precios, reserva, crédito y percepciones se calculan siempre en el servidor, también cuando el teléfono trabajó sin señal.
- **El pedido conserva su precio.** Una promoción que termina o un aumento programado no cambian un pedido ya enviado.
