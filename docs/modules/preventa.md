# Módulo: preventa (zonas, cartera, ruta y calle)

Spec [SPEC-CALLE-001](../../Specs/portal-proveedores/preventa-cartera/spec.md) · [plan](../../Specs/portal-proveedores/preventa-cartera/plan.md) · [tareas](../../Specs/portal-proveedores/preventa-cartera/task.md)

Spec [SPEC-CALLE-002](../../Specs/portal-proveedores/calle-preventista/spec.md), parte 1 · [plan](../../Specs/portal-proveedores/calle-preventista/plan.md) · [tareas](../../Specs/portal-proveedores/calle-preventista/task.md)

> **Estado (28/12/2026):** zonas, cartera y ruta, implementado y cerrado. La calle (`/calle`), parte 1 implementada y cerrada; sin probar en un teléfono real. Migraciones `20261228210000_preventa_cartera` y `20261228230000_calle_preventista` aplicadas en la base de prueba el 28/12/2026.

Módulo opcional de los proveedores, incluido en el plan. Organiza a los clientes por zona, preventista y día de visita. El preventista trabaja desde el teléfono, en `/calle` (sección 8).

## 1. Reglas de negocio

- **Prender y apagar:** en Perfil comercial. Prenderlo suma el menú Preventa y crea los roles Preventista y Repartidor. Apagarlo oculta todo y no borra nada. Apagado, la API responde 403 también al administrador.
- **Roles predefinidos:** nacen solo con los permisos de su módulo y se editan como cualquiera. Si el comercio ya tiene un rol "Preventista", el nuevo se llama "Preventista (PuntoX)". Volver a prender no los duplica ni pisa los cambios.
- **Preventista** es un usuario activo, sin bloqueo, con `calle_preventa:get` en un rol de tipo empleado. Un administrador que sale a vender necesita también ese rol.
- **Acceso al depósito:** el preventista necesita la sucursal del depósito de pedidos. Se da con un clic y puede tardar hasta 30 segundos en notarse.
- **Zona de venta:** nombre, días de visita, preventista propuesto y, si se quiere, la zona de reparto. Una zona con clientes se desactiva, no se borra.
- **El preventista y los días se guardan en cada cliente.** Cambiar la zona no los toca: al guardar pregunta si pasarlos, y avisa cuántos clientes tienen días propios.
- **Frecuencia:** cada 1, 2 o 4 semanas, contadas por semana de lunes a domingo desde la fecha de referencia.
- **Orden de la ruta:** un solo lugar por cliente, que vale para todos sus días. Los clientes sin lugar van al final, por dirección. Al cambiar de preventista se pierde el lugar, salvo que pase la zona entera.
- **Quitar de la cartera** borra zona, preventista, días, ubicación, horario y observaciones de visita. El cliente, su cuenta y sus ventas no se tocan.
- **Panel:** lo vendido es neto (con notas de crédito y débito) y se asigna al preventista que el cliente tiene hoy.

## 2. Datos (Prisma)

- `ZonaVenta` y `CarteraCliente` (un registro por cliente; se borra con él).
- `Visita` (una por cliente, preventista y día) y `OperacionCalle` (clave de cada envío).
- `CargaPreventista` y `CargaPreventistaRenglon` (lo que salió, se entregó, volvió y faltó), y `ArticuloStock.CantidadEnCalle`.
- `PerfilProveedor.ModuloPreventaActivo`, `AvisarVisita`, `EntregaEnCalle` y `Perfiles.Clave`, que marca los roles predefinidos.

## 3. Permisos

`preventa` (administración), `calle_preventa` y `calle_reparto`, con los tres niveles de siempre. Solo existen para un proveedor con el módulo prendido. Rutas en [API.md](../API.md).

## 4. Pantallas

Menú **Preventa** (`/portal-proveedor/preventa`): Panel (con las visitas de cada día), Cartera, Ruta del día, Zonas de venta, Preventistas y Cargas. En Cartera, "Seleccionar los N" marca todos los resultados de la búsqueda, hasta 2.000.

## 5. Mapa y direcciones

- **Mapa:** MapLibre (`src/components/mapa/`) con las calles de OpenFreeMap, gratis y sin clave ni garantía. Se descarga solo donde se usa. Los clientes no viajan al servicio: los puntos se dibujan en el navegador. Los créditos de OpenStreetMap son obligatorios.
- **Cambiar de servicio:** variable opcional `NEXT_PUBLIC_MAPA_ESTILO_URL`, con la dirección de un estilo de MapLibre. Se lee al compilar.
- **Buscar por dirección:** Georef (`apis.datos.gob.ar`), desde el servidor. Le llegan solo la dirección, la localidad y la provincia. Propone; la persona elige.
- **Dónde se abre:** sin ubicación cargada, en la localidad del proveedor (Configuración o, si no, la del depósito de pedidos). Si falta o Georef no responde, en Argentina.
- **Worker del mapa:** lo sirve PuntoX; `MapaInterno.tsx` le dice a MapLibre dónde está (`setWorkerUrl`). Sin eso el mapa no carga.
- **Pedidos a otros sitios:** `sessionProvider` agrega `x-sucursal-id` solo a los pedidos a PuntoX (`vaAlMismoOrigen()`). Antes iba a todos, y OpenFreeMap los rechazaba.
- **Si no responden**, la pantalla lo avisa y se puede guardar igual.

## 6. Código

- **Módulo activo:** `src/lib/preventa/modulo.ts` (`exigirModuloPreventa`, sin caché) y `modulosActivos()` de `src/lib/tenant/modulos.ts` para el menú y los roles.
- **Reglas puras:** `ruta.ts` (qué clientes tocan un día) y `ubicacion.ts` (leer un link), en `src/lib/preventa/`.
- **Quién es preventista:** `preventistasDelComercio()`, único lector.
- **Ventas por cliente:** `ventasPorCliente()` de `src/lib/analiticas/ventas.ts`.
- **Pantallas:** `src/components/portal-proveedor/preventa/`.

## 7. Pruebas

Unitarios junto al código y la fase E2E 18 (`e2e/journey/18-preventa.spec.ts`). Tiempos en la base de prueba desde una PC, con ~65 ms por consulta: cartera 1,35 s, ruta 1,2 s, panel 2,2 s. Sin medir con 2.000 clientes.

## 8. La calle (`/calle`)

**Quién entra:** un usuario con `calle_preventa` o `calle_reparto`, el módulo prendido y acceso al depósito de pedidos. Quien solo tiene permisos de calle cae en `/calle` al iniciar sesión. Cada uno ve **solo lo suyo** (su cartera, sus cargas), también el administrador.

**Pantallas:** el preventista ve Ruta, Clientes, Rendición y Más; el repartidor, Cargas, Rendición y Más; quien tiene los dos roles, todo.

**Visitas**
- Una por cliente, preventista y día; registrar de nuevo la cambia. El resultado es sin pedido (con motivo), cerrado o no atendió. "Con pedido" lo pone solo el envío de un pedido, también al agregar a uno previo.
- Guarda la ubicación solo al registrar; no hay seguimiento. A más de 300 m avisa y deja seguir. Sin permiso de ubicación, se guarda igual.
- La foto se achica en el teléfono y queda en una carpeta privada.

**Pedidos**
- Origen `PREVENTISTA`, con las mismas reglas que los demás ([pedidos-b2b.md](pedidos-b2b.md)). El preventista no decide la revisión: si hay un motivo, el pedido queda en revisión. Desde esta pantalla la entrega es siempre a domicilio.
- **Sin duplicados:** cada envío lleva una clave (`OperacionCalle`). Si se corta la señal, reintentar no lo repite.
- **Borrador:** queda en el teléfono, separado por comercio, usuario y cliente. Sin conexión no se puede enviar.
- **Agregar a un pedido previo:** lo nuevo va con el precio de hoy. Si el pedido ya estaba aceptado y pasaría a revisión, ofrece hacer uno aparte. Avisa a la administración y a la tienda; el evento no aparece en la línea de tiempo de la tienda.

**Reparto y cobros a rendir (SPEC-CALLE-003)**
- **Paradas:** el repartidor ve las cargas donde es el chofer y marca entregado, parcial o no entregado, con foto o firma. En Perfil comercial se puede hacer obligatoria.
- **Cobros:** el recibo sale en el momento y baja la deuda; la plata queda en la **rendición abierta** de quien cobró, sin entrar en ninguna caja. El recibo se comparte con un link. Los preventistas cobran salvo que se apague en Perfil comercial.
- **Gastos:** hasta el efectivo que tiene, con foto opcional del ticket.
- **Rendir:** declara el efectivo contado. La caja la recibe en Caja › Rendiciones ([caja.md](caja.md)).
- **Sin duplicados:** cada envío lleva su clave. Sin respuesta, la pantalla deja lo cargado fijo y solo ofrece "Reintentar".
- **Panel:** por persona, lo cobrado por medio, gastos, entregas, diferencias del mes y lo que tiene sin rendir.

**Entrega en el momento (SPEC-CALLE-002, parte 2):** sección 9.

**Aviso de visita:** en Perfil comercial, apagado por defecto. Le avisa a cada tienda la víspera ([comunicados.md](comunicados.md)).

**Oficina:** el panel muestra visitados sobre previstos, no visitados, resultados, visitas lejos y clientes con tres visitas seguidas sin pedido. Los previstos y no visitados se ven por día, hasta 30 días atrás.

**Todavía no:** devoluciones y retiros desde la calle (esperan la spec 13); trabajar sin señal (spec 24).

**Código:** `src/lib/calle/`, `src/lib/pedidos/agregar.ts`, `src/components/calle/`, `src/store/useBorradorCalle.ts`. Toda ruta de `/api/calle` empieza con `contextoCalle()`.

**Para probar en un teléfono** hace falta https: sin eso el navegador no da la ubicación ni la cámara.

## 9. Carga y entrega en el momento

Apagada por defecto. Se prende en Perfil comercial, "Los preventistas pueden entregar en el momento".

**La carga**
- La oficina registra la salida en Preventa › Cargas, con la sucursal activa en el depósito de pedidos. Cada preventista tiene **una sola carga abierta**: otra salida suma a la misma.
- Lo que sale **no baja el stock**: baja el disponible (`Disponible = Stock − Reservado − En la calle`). Se llevan solo artículos por unidad, que descuenten stock y que no sean combos.
- A la vuelta se cuenta lo que trae. Lo que falta sale del stock como baja "Faltante en calle", a nombre del preventista y con el costo de ese día. Si vuelve de más, avisa y no toca el stock.
- Con cargas abiertas no se apagan la entrega ni el módulo, no se cambia el depósito y no se da de baja un artículo que está en la calle.

**El pedido:** el del preventista cuenta lo disponible en el depósito más lo que le queda en su carga. Nadie más ve ni usa esa mercadería.

**La entrega**
- Entrega un pedido aceptado de su cartera, entero o en parte, solo con lo de su carga. Sale con un **remito de entrega** (tipo 12, con numeración propia), que no es factura ni mueve caja, stock o ventas.
- Puede cobrar: es un cobro a rendir que espera la factura del pedido. Un pedido anticipado se entrega solo si cobra el total.
- El pedido queda "Entregado, sin facturar": no se cancela, no se rechaza y su reserva no vence.
- **"Deshacer entrega"**, desde la carga: solo con la carga abierta y el pedido sin facturar. La mercadería vuelve a la carga y el remito se anula.

**La factura** la hace la caja, tal cual se entregó: el POS no deja cambiar artículos, cantidades ni precios. Va siempre a cuenta corriente y lo cobrado se descuenta solo. Recién ahí baja el stock y el pedido pasa a "Entregado".

**Papeles:** el remito, el recibo y la factura se comparten por link. Si el cliente los quiere impresos, la ficha se lo recuerda al preventista hasta que toca "Papeles entregados".

**Pantallas:** en el teléfono, `/calle/carga` y `/calle/pedidos/[id]`; en la oficina, Preventa › Cargas y "Entregas en el momento" en el panel.

**Código:** `cargaPreventista.ts`, `entrega.ts` y `loQueLleva.ts` en `src/lib/calle/`; `src/lib/stock/enCalle.ts`; `src/lib/comprobantes/remitoEntrega.ts`; `src/lib/preventa/cargasPanel.ts`.

**Pruebas a la vez:** `src/lib/calle/entrega.concurrent.test.ts`, contra la base de prueba y con autorización.

## 10. Autoventa

Spec [SPEC-CALLE-004](../../Specs/portal-proveedores/autoventa/spec.md) · [plan](../../Specs/portal-proveedores/autoventa/plan.md) · [tareas](../../Specs/portal-proveedores/autoventa/task.md). Migración `20261230200000_autoventa`.

Apagada por defecto. Se prende en Perfil comercial, "Se puede vender desde el vehículo (autoventa)". Vende quien tenga el permiso `calle_autoventa` en su rol: no viene en ningún rol predefinido.

**La venta** ("Vender", en `/calle/vender`)
- Se vende solo lo que hay en la carga de esa persona, más los artículos que no descuentan stock. Los combos y lo que va por peso, no.
- A cualquier cliente activo del comercio, no solo a los de su cartera, con los precios de su lista y las promociones vigentes. No valen el monto mínimo, la cantidad mínima ni el múltiplo.
- Nace como pedido con origen `AUTOVENTA`, ya entregado, con remito de entrega y, si cobra, recibo a rendir. Nunca queda en revisión y no necesita una caja abierta.
- Si el total cambió desde que se mostró, no se registra y se muestra el nuevo.

**Condición de pago**
- **Cuenta corriente:** solo con la cuenta activa, sin deuda vencida más allá de la tolerancia, con crédito para el total, el vínculo sin suspender y el alta revisada.
- **Al contado:** en cualquier otro caso, cobrando el total. El teléfono dice por qué. Lo que se cobre de más es otro cobro a rendir, a cuenta.
- Quien no puede cobrar vende solo a cuenta corriente.

**Cliente nuevo**
- Pide nombre, dirección y localidad; teléfono y CUIT o DNI son opcionales. Un documento repetido no se da de alta. Con un nombre parecido en la misma localidad, avisa y deja seguir.
- Queda para revisar en Preventa › Clientes nuevos. Hasta que se marque revisado, compra solo al contado.

**Después**
- La factura la hace la caja, en Pedidos para facturar, con la marca "Autoventa" y quién vendió.
- "Deshacer venta", desde la carga: solo sin facturar y con la carga abierta. El pedido **se cancela** y la mercadería vuelve a la carga. Si se devolvió la plata, el cajero anula el cobro.
- El panel muestra las autoventas por persona y los clientes sin revisar. No cuentan como pedidos tomados.
- La opción no se apaga con cargas abiertas.

**Código:** `src/lib/calle/autoventa.ts` y `condiciones.ts`; `src/lib/clientes/altaRapida.ts`; `src/lib/preventa/altas.ts`; en el teléfono, `src/store/useVentaCalle.ts` guarda la venta sin confirmar para no perderla ni registrarla dos veces.
