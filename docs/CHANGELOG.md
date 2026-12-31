# 📝 Changelog — PuntoX

Historial de cambios, del más reciente al más viejo. Lo pendiente está en [ROADMAP.md](ROADMAP.md).

> Hasta febrero de 2026 el registro es por sesión de trabajo; desde marzo, por mes y por tema, armado con el historial de git y los ítems cerrados del roadmap. Los encabezados de diciembre de 2025 a febrero de 2026 decían por error 2024 y 2025: se corrigieron el 02/12/2026 contra las fechas de los commits.

---

## 30/12/2026 — Autoventa: vender desde el vehículo (SPEC-CALLE-004)

Spec [SPEC-CALLE-004](../Specs/portal-proveedores/autoventa/spec.md); [módulo](modules/preventa.md#10-autoventa).
- **Vender:** se prende en Perfil comercial y necesita el permiso de autoventa en el rol. Desde el teléfono se vende lo que hay en la carga a cualquier cliente del comercio, con su lista de precios. La venta queda ya entregada, con remito y, si se cobró, recibo a rendir.
- **Al contado o a cuenta:** cuenta corriente solo si el cliente está al día y tiene crédito. Si no, se cobra el total, y el teléfono dice por qué.
- **Cliente nuevo:** se carga en la calle y queda para revisar en Preventa › Clientes nuevos. Hasta entonces, compra solo al contado.
- **En la oficina:** la caja la factura en Pedidos para facturar, con la marca "Autoventa". Se puede deshacer sin facturar y con la carga abierta: el pedido se cancela y la mercadería vuelve a la carga. El panel suma las ventas por persona.
- **Todavía no:** vender sin señal, que llega con la spec 24.
- **Base de prueba:** migración `20261230200000_autoventa` aplicada el 30/12/2026.
- **Pruebas:** unitarios, 13221 pasaron, 274 salteados y 0 fallaron (716 archivos, en dos mitades); E2E, 330 tests en una sola corrida de 1,6 h: 329 en verde y 1 salteado (5.10); concurrencia en PostgreSQL, 16/16 en cargas, entregas y autoventa, 10/10 en rendiciones, 7/7 en la calle y 45/45 en pedidos. Ver [TESTING](TESTING.md). Sin probar en un teléfono real.

## 30/12/2026 — El preventista entrega en el momento (SPEC-CALLE-002, parte 2)

Spec [SPEC-CALLE-002](../Specs/portal-proveedores/calle-preventista/spec.md); [módulo](modules/preventa.md).
- **Carga del preventista:** la oficina registra en Preventa › Cargas lo que sale y lo que vuelve. Lo que está en la calle sigue en el stock, pero no se puede vender. Lo que falta al volver sale del stock a nombre del preventista.
- **Entrega en el momento:** se prende en Perfil comercial. El preventista entrega de su carga, cobra si corresponde y comparte el remito. La oficina puede deshacer la entrega mientras no esté facturada y la carga siga abierta.
- **Factura en la caja:** un pedido ya entregado se factura sin cambiar artículos, cantidades ni precios, siempre a cuenta corriente; lo cobrado se descuenta solo.
- **Anticipado:** se entrega solo si se cobra el total.
- **Panel:** mercadería en la calle, faltantes al costo, entregados sin facturar y papeles por llevar.
- **Todavía no:** la devolución desde la calle, que espera la spec 13.
- **Base de prueba:** migración `20261230120000_carga_preventista` aplicada el 30/12/2026.
- **Pruebas:** unitarios, 13126 pasaron, 269 salteados y 0 fallaron (712 archivos, en dos mitades); E2E, 326 en verde y 1 salteado (5.10); concurrencia en PostgreSQL, 11/11 en cargas y entregas, 10/10 en rendiciones, 7/7 en la calle y 45/45 en pedidos. Ver [TESTING](TESTING.md). Sin probar en un teléfono real.

## 29/12/2026 — Repartidor y cobros a rendir (SPEC-CALLE-003)

Spec [SPEC-CALLE-003](../Specs/portal-proveedores/calle-reparto-caja/spec.md); [módulo](modules/preventa.md).
- **El repartidor en `/calle`:** ve sus cargas, marca cada parada (entregado, parcial o no entregado) y puede sumar foto del remito y firma.
- **Cobros a rendir:** el recibo sale en la puerta y la factura baja en el momento. La plata queda a nombre de quien cobró y entra en la caja del local cuando el cajero recibe la rendición.
- **Rendición:** suma el cambio que se le dio y resta sus gastos. Si al recibirla falta o sobra plata, la diferencia queda registrada a su nombre.
- **Caja:** pantalla "Rendiciones", botón "Dar cambio" y aviso, al cerrar, de lo que falta recibir. Con caja por usuario recibe cualquier cajero con la suya abierta; en las otras modalidades, solo quien la abrió.
- **Chofer de la carga:** un repartidor de la lista o el nombre de alguien de afuera; se puede cambiar hasta el cierre de la carga.
- **Todavía no:** el retiro en la parada, que espera la spec 13.
- **Base de prueba:** migración `20261229150000_cobros_a_rendir` aplicada el 29/12/2026.
- **Pruebas:** unitarios, 13000 pasaron, 258 salteados y 0 fallaron; E2E, 322 en verde y 1 salteado (5.10), en tandas; concurrencia en PostgreSQL, 10/10 en rendiciones, 7/7 en la calle y 44/45 en pedidos (el restante pasó al repetirlo). Ver [TESTING](TESTING.md). Sin probar en un teléfono real.

## 28/12/2026 — El preventista en la calle, parte 1 (SPEC-CALLE-002)

Spec [SPEC-CALLE-002](../Specs/portal-proveedores/calle-preventista/spec.md); [módulo](modules/preventa.md).
- **`/calle`, para el teléfono:** la ruta de hoy, la ficha de cada cliente, la visita y el pedido. Quien tiene solo permisos de calle entra directo ahí y ve solo su cartera.
- **Visitas:** resultado, motivo, notas, foto y ubicación. Si está a más de 300 m avisa y deja seguir.
- **Pedidos:** con las reglas de siempre; se puede repetir el último o agregar a uno sin facturar. Reintentar después de un corte no lo duplica, y el borrador queda en el teléfono.
- **Panel:** visitas de cada día, no visitados y clientes con tres visitas seguidas sin pedido. La bandeja de pedidos filtra por preventista.
- **Aviso de visita:** la tienda recibe una novedad la víspera. Se prende en Perfil comercial y se puede silenciar.
- **Corrección:** en celular, una tabla ancha corría toda la pantalla y cerraba el menú "Más opciones", en las pantallas con pestañas.
- **Todavía no:** la devolución desde la calle (espera la spec 13) y la parte 2 (carga, entrega y cobro).
- **Base de prueba:** migración `20261228230000_calle_preventista` aplicada el 28/12/2026.
- **Pruebas:** unitarios, 12859 pasaron, 247 salteados y 0 fallaron (695 archivos, en dos mitades); concurrencia en PostgreSQL, 7/7 en la calle y 44/44 en pedidos; E2E, 319 en verde y 1 salteado (5.10), en tandas (ver [TESTING](TESTING.md)). Sin probar en un teléfono real.

## 28/12/2026 — Preventa: zonas, cartera y ruta (SPEC-CALLE-001)

Spec [SPEC-CALLE-001](../Specs/portal-proveedores/preventa-cartera/spec.md); [módulo](modules/preventa.md).
- **Módulo opcional del proveedor:** se prende y se apaga en Perfil comercial. Al prenderlo aparecen el menú Preventa y los roles Preventista y Repartidor; al apagarlo no se borra nada.
- **Zonas de venta:** con días de visita y preventista. Al cambiarlas, pregunta si pasar el cambio a sus clientes.
- **Cartera:** preventista, días, frecuencia y ubicación de cada cliente, con asignación a muchos a la vez.
- **Ruta del día:** los clientes que tocan, en orden y en el mapa.
- **Panel:** clientes, visitas de hoy, vendido, deuda vencida y sin compras en 30 días, por preventista.
- **Mapa:** MapLibre con OpenFreeMap, sin costo. La ubicación se carga con un link de Google Maps, buscando la dirección o moviendo el punto. Sin ubicación, se abre en la localidad del proveedor.
- **Listados:** donde está disponible, vuelve la opción de seleccionar todos los resultados de la búsqueda.
- **Corrección:** el número de sucursal ya no se agrega a los pedidos del navegador a otros sitios.
- **Base de prueba:** migración `20261228210000_preventa_cartera` aplicada el 28/12/2026.
- **Pruebas:** unitarios, 12688 pasaron, 239 salteados y 0 fallaron (673 archivos, con `--maxWorkers=4`); E2E, 314 en verde y 1 salteado (5.10) (ver [TESTING](TESTING.md)). Sin medir con 2.000 clientes.

## 28/12/2026 — Cambios de precio programados (SPEC-PREC-001)

Spec [SPEC-PREC-001](../Specs/portal-proveedores/precios-programados/spec.md); [módulo](modules/cambios-precio.md).
- **Actualizar precios:** además de aplicar ahora, se puede programar el cambio para una fecha, hasta 90 días. Muestra el resumen y avisa si un artículo ya tiene otro cambio programado.
- **Productos › Cambios de precio:** el historial de los cambios masivos, con el precio de antes y el de después. Uno programado se puede cancelar o aplicar antes.
- **Se aplica solo** a las 00:05, con un repaso a las 05:00, y avisa en la campanita.
- **Proveedor:** puede avisar a sus clientes al programarlo; cuenta para el límite diario de comunicados.
- **Tienda:** "Sube el…" o "Baja el…" en el catálogo y el carrito, y la tabla de precios en Novedades. Los pedidos enviados conservan su precio.
- **Corrección:** la actualización masiva cambia los artículos siempre en el mismo orden, para que no se trabe con una compra a la vez.
- **Corrección:** en celular, un título largo corría la pantalla de Comunicados y cerraba el menú "Más opciones".
- **Base de prueba:** migración `20261228120000_cambios_precio` aplicada el 28/12/2026.
- **Pruebas:** unitarios, 12477 pasaron, 239 salteados y 0 fallaron (658 archivos, con `--maxWorkers=4`); concurrencia 28/28, con hasta 3.000 renglones (30.000 sin medir); E2E, 291 en verde y 1 salteado (5.10), con la fase 15 repetida tras la corrección de Comunicados (ver [TESTING](TESTING.md)).

## 27/12/2026 — Promociones del proveedor (SPEC-PROV-013)

Spec [SPEC-PROV-013](../Specs/portal-proveedores/promociones-proveedor/spec.md); [módulo](modules/promociones.md).
- **Proveedor › Promociones:** un porcentaje o un precio especial por artículo, con fechas, para todos los clientes o por zona, localidad o lista, y con topes por pedido y en total. Se puede pausar, reanudar y terminar hoy, y muestra lo vendido con cada una.
- **Aviso:** al crearla se puede avisar a los clientes que lo siguen; cuenta para el límite diario de comunicados.
- **Tienda:** precio tachado, descuento y fecha en el catálogo y en Novedades, filtro "En promoción", y las promociones en el inicio y en su página.
- **Carrito y pedido:** el descuento se aplica solo y se ve cuánto se ahorra. Lo que pasa el tope va al precio de siempre, en otro renglón. Si el precio subió con el carrito abierto, avisa y no envía el pedido.
- **Factura, entrega y recepción** respetan el precio del pedido aunque la promoción haya terminado.
- **Carrito en celular:** la cantidad y el subtotal pasan debajo del artículo, para que el texto tenga lugar.
- **Base de prueba:** migración `20261227120000_promociones_proveedor` aplicada el 27/12/2026.
- **Pruebas:** 12254 unitarios en verde y 0 fallos; concurrencia 16/16; E2E, 299 en verde y 1 salteado (5.10) en tres corridas (ver [TESTING](TESTING.md)).

## 26/12/2026 — Seguir proveedores y comunicados (SPEC-PROV-012)

Spec [SPEC-PROV-012](../Specs/portal-proveedores/seguir-comunicados/spec.md); [módulo](modules/comunicados.md).
- **Tienda:** seguir y silenciar proveedores, "Novedades" con la cantidad sin leer en el menú, "Proveedores que sigo" y "Avisame cuando haya" en los artículos sin stock.
- **Proveedor › Comunicados:** escribir, elegir a quién le llega, ver a cuántas tiendas alcanza, enviar o programar, y retirar. Muestra alcanzados, leídos, clics y pedidos de los 7 días siguientes.
- **Seguidores:** quiénes lo siguen, con "Invitar a ser cliente".
- **Productos nuevos:** con "Avisar a mis seguidores" al publicar, sale un solo comunicado a la mañana siguiente.
- **Superadmin:** "Comunicados por día" en el plan (3 por defecto).
- **Quien ya era cliente** quedó siguiendo a su proveedor.
- **Base de prueba:** migración `20261226230000_comunicados` aplicada el 26/12/2026.
- **Pruebas:** suite E2E completa con 288 en verde, 1 salteado (5.10) y 0 fallos (1,1 h); concurrencia 6/6. Unitarios: 11870 en verde y 3 fallos en la corrida completa, resueltos y repetidos solos (31/31; ver [TESTING](TESTING.md)).

## 26/12/2026 — Base común de artículos, etapa 1 (SPEC-ART-001)

Spec [SPEC-ART-001](../Specs/base-comun-articulos/spec.md); [módulo](modules/base-comun-articulos.md).
- **Nuevo artículo:** se busca por nombre, marca o código, o se escanea, y se copian los datos que ya cargó otro comercio, con la foto. El costo, el precio y el stock los pone cada uno.
  - Si nadie revisó el artículo, hay que confirmar el IVA antes de guardar.
  - Si ya lo tenés, ofrece abrirlo. Si ya habías escrito datos, pregunta antes de reemplazarlos.
  - La marca, el rubro o la unidad que falten se crean recién al guardar.
- **Aporte automático:** al guardar un artículo con código de fábrica, sus datos no comerciales completan la base. Nunca precio, costo, stock ni proveedor, ni quién lo cargó.
- **Superadmin › Base de artículos** reemplaza a "Imágenes (Caché)": revisar, corregir, aprobar, ocultar y agregar, de a uno o en grupo.
- **Base de prueba:** migración `20261226180000_base_comun_articulos` aplicada el 26/12/2026.

## 26/12/2026 — Corrección: las fotos no se guardaban en Vercel

- **Causa:** `sharp` 0.35.3, instalada el 05/08/2026 para convertir las fotos a WebP. Next 16 no incluye sus archivos de Linux al publicar, y la conversión fallaba siempre, aunque en la PC funcionara. Reproducido en Linux; se vuelve a la 0.34.5, la misma que usa Next. Alcanza también a logos, empleados y perfil.
- **Aviso:** si la foto de un artículo no se puede guardar, el artículo se guarda igual y la pantalla lo dice. Antes mostraba solo "Éxito".
- **Edición de artículos y combos:** la foto se sube antes de la transacción; un guardado que falla ya no borra la foto elegida ni los cambios; volver a la ventana no los pisa, y la X quita la foto guardada.
- Un test falla si se instala una versión de `sharp` que Next no sabe empaquetar.

## 25/12/2026 — Marketplace: menú propio e insignia de verificado (SPEC-PROV-011 1.4.0)

- El menú de la tienda tiene la sección `Marketplace`; sus ítems salieron de Artículos.
- Insignia "Proveedor verificado" en Explorar, la ficha y Mis proveedores (no es una garantía comercial ni financiera).
- El buscador del encabezado ya no pisa la ruta superior y la ruta del Marketplace es `Inicio > Marketplace > …`.
- Corrección (26/12/2026): desactivar un producto desde la pantalla de Productos (`PATCH`) ahora tiene el mismo control de reservas y transferencias que el `DELETE`; antes se podía dar de baja igual.
- Cierre de la spec (26/12/2026): validada en local ([TESTING.md](TESTING.md)); migración aplicada en la base de prueba el 26/12/2026 y E2E contra esa base.

## Diciembre 2026

### Verificación, directorio y catálogo público (24/12/2026; en master el 26/12/2026)
Spec [SPEC-PROV-011](../Specs/portal-proveedores/directorio-verificacion/spec.md); [módulo](modules/directorio-verificacion.md).
- **Proveedor:** pide la verificación, elige aparecer en el directorio, categoriza sus rubros y publica para todas las tiendas. La baja de un rubro con productos permite moverlos o darlos de baja en el mismo paso.
- **Tienda:** explora proveedores, busca en el catálogo general y pide ser cliente.
- **SuperAdmin:** verifica proveedores y administra las categorías comunes.
- **Stock:** no se da de baja un producto con reservas o con una transferencia en camino.
- **Base de prueba:** migración `20261223120000_directorio_verificacion` aplicada el 26/12/2026 ([TESTING.md](TESTING.md)).

### Autorizar las notas en ARCA al confirmar o después (24/12/2026)
Spec [SPEC-FISC-005](../Specs/politicas-autorizacion-fiscal/spec.md) (v1.3.0; plan y tareas aprobados el 24/12/2026).
- **Qué cambia para el usuario:**
  - **Por defecto, nada:** todos los comercios siguen autorizando al confirmar.
  - **Configuración › Fiscal:** con ARCA habilitada, se puede permitir que las Notas de Crédito y de Débito se autoricen después, en todo el comercio o por sucursal.
  - **Al emitir la nota:** quien tiene permiso para modificar Facturación ve "Solicitar autorización en ARCA". Si lo desmarca, la nota queda en "No" y se autoriza desde Ventas › Comprobantes.
  - **Historial fiscal:** dice quién la dejó para después, cuándo y con qué fecha original.
  - **Fechas:** si ARCA ya no acepta la fecha de un comprobante (más de 5 días, o anterior a la última autorizada de su serie), PuntoX avisa y no lo envía. La fecha nueva la elige el usuario.
  - **Ventas y cobros** se autorizan siempre al momento.
- **Antes de activarlo en un comercio real:** falta que el contador responda cuánto se puede demorar una nota (`V4`). El código no lo impide; la pantalla lo avisa.
- **Qué cambia por dentro:**
  - Migración `20261224210000_politica_autorizacion_fiscal`, de solo agregado. Aplicada **solo en la base de prueba**, con autorización de Albano.
  - Una única regla (`src/lib/facturacion/politicaAutorizacion.ts`) decide lo que ofrece la pantalla y lo que acepta el servidor.
  - La decisión se guarda en la misma transacción que la nota.
  - Rutas nuevas: `/api/configuracion/fiscal/politica` y `/api/facturacion/politica-autorizacion` ([API.md](API.md)).
  - No se tocaron el coordinador de series, la recuperación ni la emisión.
- **Pruebas:**
  - Unitarios: 10677 pasaron, 170 salteados, 0 fallaron.
  - E2E: suite completa con 269 en verde, 1 salteado (5.10) y 0 fallos (1,0 h; 270 tests).
  - Revisión visual en computadora y teléfono, con respuestas de ARCA simuladas.
  - Sin probar contra la base: una nota postergada de punta a punta, porque el comercio E2E no usa ARCA.

### Gestión general de comprobantes (24/12/2026)
Spec [SPEC-FISC-004](../Specs/gestion-general-comprobantes/spec.md) (v1.2.2; plan y tareas aprobados el 24/12/2026).
- **Qué cambia para el usuario:**
  - **Ventas › Comprobantes:** todos los comprobantes de las sucursales del usuario, también los de cajas cerradas, con búsqueda, filtros y contadores por estado. Los filtros quedan en la dirección.
  - **Autorizar o verificar varios a la vez,** hasta 500. Antes de confirmar se ve cuántos entran, cuáles no y por qué. Una factura de más de 5 días pide una fecha nueva.
  - **Actividad fiscal:** los lotes siguen ahí al recargar, con cada resultado por separado, y las últimas acciones individuales con quién las hizo.
  - **Ticket:** una factura o nota sin CAE dice "DOCUMENTO NO VÁLIDO COMO FACTURA", también en un comercio sin ARCA.
  - **Compartir:** no se crean links nuevos de una factura sin autorizar. Los que ya existían siguen abriendo.
  - **Dashboard:** los contadores ya no se cortan a los 5 días y llevan al listado filtrado. Reemplazan a "Pendientes" y "Rechazadas".
  - **Caja Actual** enlaza a los comprobantes de esa caja.
  - En un comercio sin ARCA no aparece nada fiscal en el listado.
  - **Permiso:** la pantalla pide `comprobantes:page`. El administrador ya lo tiene; a los demás roles hay que dárselo.
- **Qué cambia por dentro:**
  - Migración `20261224150000_gestion_comprobantes`, de solo agregado. Aplicada **solo en la base de prueba**, con autorización de Albano.
  - Los 8 estados se calculan también en la base (`src/lib/facturacion/estadoVisibleDb.ts`): el listado, sus contadores y el Dashboard cuentan igual. Una solicitud abandonada figura `Por verificar`.
  - Rutas nuevas: `GET /api/comprobantes` sin `id`, `/api/comprobantes/resumen`, `/api/facturacion/actividad` y `/api/facturacion/lotes` con `previa` y `verificar` ([API.md](API.md)). `/api/dashboard/arca` ya no devuelve `dias`.
  - No se tocaron el coordinador de series, la recuperación ni la emisión.
- **Pruebas:**
  - Unitarios: 10584 pasaron, 170 salteados, 0 fallaron.
  - Concurrencia fiscal contra PostgreSQL, con autorización de Albano: 41 de 41. Después se ajustó un resultado de la verificación masiva y se repitió ese caso.
  - E2E: suite completa con 268 en verde, 1 salteado (5.10) y 1 fallo (59,8 min): el 8.32 leía tarde una respuesta. Corregido el test, la fase 8 completa pasó 26/26.
  - El inicio de sesión de las pruebas fallaba si el clic llegaba antes de que la página se activara; ahora reintenta solo en ese caso.
  - Revisión visual en computadora y teléfono; las vistas fiscales, con respuestas simuladas.

### Medios, tarjetas y plataformas de pago (24/12/2026)
Spec [SPEC-PAGO-001](../Specs/gestion-medios-pago/spec.md) (v0.4.2; plan y tareas aprobados el 23/12/2026).
- **Qué cambia para el usuario:**
  - **Configuración › Ventas:** se eligen los medios de pago que acepta el comercio y se cargan tarjetas y plataformas (Mercado Pago, Payway). Lo deshabilitado deja de ofrecerse.
  - **Tarjeta pide crédito o débito.** Cuotas, cupón, tarjeta y plataforma son opcionales. Con efectivo no hay pasos nuevos.
  - Un medio se puede repetir en la misma operación: dos transferencias, por ejemplo.
  - El detalle, el ticket y los gastos muestran "Tarjeta de crédito · 3 cuotas · Payway". Los pagos anteriores, "Tarjeta (sin especificar)".
  - El pago a un proveedor también admite Tarjeta.
  - Sin Cuenta Corriente habilitada no se puede vender, comprar ni recibir un pedido a cuenta.
- **Qué cambia por dentro:**
  - Migración `20261223180000_medios_pago`, de solo agregado y compatible con el código anterior. Aplicada **solo en la base de prueba**, con autorización de Albano.
  - Una sola validación para todas las operaciones: `validarLineasDePago()` (`src/lib/pagos/lineas.ts`). Un campo que la operación no usa se rechaza.
  - Rutas nuevas `/api/medios-pago` y `/api/plataformas-pago`. `/api/tarjetas` pasa de `caja:get` a `configuracion:get` y suma alta, edición y baja.
  - **Seguridad:** nada escribe, lee ni devuelve números de tarjeta. De SEC-TARJETA-01 queda revisar lo guardado y eliminar la columna.
  - Se borró `PaymentModal`, sin uso.
- **Pruebas:**
  - Unitarios: 10446 pasaron, 169 salteados, 0 fallaron.
  - E2E: suite completa con 245 en verde, 1 salteado (5.10), 1 fallo y 5 sin correr por ese fallo (57,3 min): el test de la fase 13 buscaba "EFECTIVO" en mayúsculas. Corregido el texto, la fase completa pasó 18/18. Seis pruebas nuevas en las fases 7, 8 y 9.
  - Concurrencia de caja contra PostgreSQL, con autorización de Albano: 58 de 58 en 13,1 min, con los datos adaptados al crédito o débito obligatorio.

### Peso en vivo desde la balanza (23/12/2026, pendiente de prueba con una balanza real)
Etapa B de [SPEC-VENT-002](../Specs/cantidad-peso-balanza/spec.md) (v1.3.1; plan, tareas y decisiones aprobados el 23/12/2026). Se construyó con una balanza simulada: **no se probó con ninguna real** y se cierra recién con una Systel Cuora Max (§7.6). Sin migraciones, rutas, permisos ni dependencias nuevas.
- **Qué cambia para el usuario:**
  - **Configuración › Ventas › "Balanza de esta computadora":** conectar, detectar el modelo, ver lo que manda y pasar una prueba de peso obligatoria. Solo en Chrome o Edge.
  - **En la venta,** el campo Peso sigue a la balanza y Enter carga el peso estable. Escribir manda sobre la balanza y, sin conexión, se carga a mano.
  - El mismo peso no se carga dos veces sin vaciar la balanza.
  - Sin configurar una balanza, no cambia nada.
- **Qué cambia por dentro:**
  - `src/lib/balanza/`: perfiles y lectores separados de la conexión. Cinco protocolos de Systel y uno de texto configurable.
  - Solo se envían pedidos de peso: la Cuora tiene órdenes que borran artículos o cierran ventas.
  - Balanza simulada para desarrollar; en producción no existe.
- **Pruebas:**
  - Unitarios: 10309 pasaron, 150 salteados, 0 fallaron. Los lectores se prueban con dos mensajes del manual de Systel y uno de una Cuora real, publicado por terceros.
  - E2E: suite completa con 244 en verde, 1 salteado (5.10) y 1 fallo (55,6 min): el 4.13 no pasó del inicio de sesión en 25 s, sin error en la pantalla ni relación con este cambio; repetida la fase 4 completa, 13/13. La fase 8 suma 8.33 y 8.34 en un test.
  - Compilación de producción correcta; ahí la balanza simulada no se puede activar.

### Transferencias de stock entre sucursales (23/12/2026)
Spec [SPEC-STOCK-001](../Specs/portal-proveedores/transferencias-stock/spec.md) (v1.3.0; plan y tareas aprobados el 23/12/2026), implementada y cerrada el 23/12/2026. Es la spec 21 del [Portal de Proveedores](../Specs/portal-proveedores/README.md). Módulo: [sucursales.md](modules/sucursales.md#5-transferencias-de-stock-sucursalestransferencias).
- **Qué cambia para el usuario:**
  - **Sucursales › Transferencias:** el origen envía y su stock baja; el destino recibe lo que llegó y su stock sube. En el medio, la mercadería está en camino y no se vende en ninguna de las dos.
  - **Diferencias:** si llegó menos, queda registrado por artículo. Lo que falta no vuelve a ningún stock.
  - **Anular** una enviada devuelve todo al origen.
  - **"Completar con lo que le falta al destino"** propone lo que está en el mínimo o por debajo, descontando lo que ya está en camino.
  - El buscador funciona con lector de códigos. Hay hoja A4 para quien lleva la mercadería y avisos al destino y a quien envió.
  - No se puede desactivar ni dar de baja una sucursal con transferencias en camino.
  - **Permiso propio** `transferencias`: el administrador ya lo tiene; a los demás roles hay que habilitarlos.
- **Qué cambia por dentro:**
  - Migración `20261223120000_transferencias_stock`, aditiva: dos tablas y `Tenant.UltimoNumeroTransferencia`. Aplicada **solo en la base de prueba**, con autorización de Albano.
  - Núcleo en `src/lib/stock/transferencias.ts`; `descontarDisponible()` en `disponible.ts`, única fórmula del disponible. Siete operaciones nuevas en seis rutas ([API.md](API.md)).
  - Reiniciar un comercio borra sus transferencias.
- **Pruebas:**
  - Unitarios: 10238 pasaron, 150 salteados y 1 falló por el límite de 5 s con la máquina cargada (`BuscarProveedorModal`, de otra pantalla); repetido solo, pasó 3 de 3.
  - Concurrencia contra PostgreSQL, con autorización: 9 de 9.
  - E2E: 244 pasaron y 1 salteado (5.10), en dos corridas porque la primera se cortó en la fase 14. El 10.18 falló en la primera por contar 17 módulos; se actualizó a 18 y las fases 10 y 14 se repitieron enteras (68/68). La fase 11 suma el 11.13.
  - Se corrigió un test intermitente de la edición de artículos (el aviso de stock reservado), ajeno a la spec.

### Tres arreglos chicos (23/12/2026)
Pendientes del ROADMAP vistos al cerrar SPEC-VENT-002 y SPEC-STOCK-002. Sin migraciones ni rutas nuevas.
- **Recepción en la tienda:** "Monto del medio de pago", "Costo por unidad", "Ganancia en tus listas" y los porcentajes de ganancia por lista muestran los valores con coma ("1000,5"); antes se veían vacíos. Pasan a texto con teclado decimal, como "Recibido" y "Factor".
- **"Sumar stock"** (artículos y combos): si el guardado falla, muestra el mensaje del servidor y deja el modal abierto. El aviso de lo reservado (D15) no aplica: solo sale cuando el stock baja.
- **Sin permiso responde 403 y no 500** en `/api/configuracion/fiscal`, `branding`, `notificaciones` y `preferencias`, y en `/api/conceptos-gastos` (GET y PUT o POST): el control de la sesión estaba fuera del `try`. Los tests de esas rutas lo tapaban y ahora exigen el 403.

### Stock con 3 decimales (23/12/2026)
Spec [SPEC-STOCK-002](../Specs/stock-tres-decimales/spec.md) (v1.1.0; plan y tareas aprobados el 22/12/2026), implementada y cerrada el 23/12/2026. Sin rutas ni permisos nuevos.
- **Qué cambia para el usuario:**
  - **El stock baja los gramos exactos:** con 10 kg, vender 0,355 deja 9,645. Antes se guardaba con 2 decimales y cada venta por peso podía desviarlo hasta 5 g. Vale también para compras, combos, bajas, pedidos, entregas y recepción.
  - **Con el stock justo se puede vender:** 0,1 + 0,2 kg con 0,3 en stock ya no avisa que falta.
  - **Factor de conversión con 3 decimales** en la recepción: 2 cajas de 4,535 suman 9,070.
  - Stock y stock mínimo de un artículo por peso se cargan en pasos de 0,001. Las cantidades se muestran sin ceros de más: `9,645`, `9,5`, `12`.
  - **Corregido:** en la recepción, los campos de lo recibido y del factor se veían vacíos si el valor tenía decimales.
- **Qué cambia por dentro:**
  - Migración `20261222230000_stock_tres_decimales`: 13 columnas de cantidad a `Decimal(18, 3)`. Aplicada **solo en la base de prueba**, con autorización de Albano; 544 filas comparadas, ninguna cambió.
  - Nuevo `src/lib/stock/cantidad.ts`: todas las cuentas de cantidades pasan por ahí. `redondear2` queda para importes.
  - Las ventas y las compras redondean la cantidad a 3 decimales al validar el pedido a la API.
- **Lo ya desviado no se corrige solo:** se arregla contando y cargando el stock.
- **Pruebas:**
  - Unitarios: 10110 pasaron, 141 salteados y 0 fallaron; `tsc` y ESLint sin errores. Ningún importe esperado cambió. Después de esa corrida se ajustó el orden de la validación de compras y se repitieron los tests de compras, validaciones y recepción (752/752).
  - Concurrencia en la base de prueba: 42/43 en 21,7 min, con las 4 nuevas de 3 decimales en verde. La que falló (facturar el mismo pedido dos veces a la vez) recibía el 409 por espera del bloqueo y no el texto exacto; ella y su par aceptan ahora los dos avisos, como las de entregas, y repetidas pasan 2/2.
  - E2E: suite completa **243 pasaron, 1 salteado (5.10) y 0 fallaron** (55,7 min). 8.31 y 8.32 controlan que el stock baje 355 g y 250 g. Después del ajuste de compras se repitió la fase 9 con el login: 12/12.

### Cantidad o peso en el POS, Etapa A (22/12/2026)
Spec [SPEC-VENT-002](../Specs/cantidad-peso-balanza/spec.md) (v1.2.1; plan y tareas aprobados el 22/12/2026), implementada y cerrada el 22/12/2026. Módulo: [ventas.md](modules/ventas.md#cantidad-y-peso). Sin migraciones ni rutas nuevas.
- **Qué cambia para el usuario:**
  - **Campo "Cantidad" o "Peso (kg)"** al lado del buscador: se busca el artículo, Enter, se escribe la cantidad o el peso, Enter, y entra a la venta. El foco vuelve al buscador.
  - **Con lector de código de barras**, escanear el artículo siguiente confirma el anterior con 1 unidad. Si el anterior es por peso, avisa que falta el peso.
  - **Las etiquetas de balanza**, con peso o con precio, siguen entrando directo.
  - **No se cobra** con un artículo sin confirmar.
- **Qué cambia por dentro:**
  - Nuevos `src/lib/ventas/cantidadPos.ts`, `CantidadInput.tsx` y `useArticuloEnEspera.ts`. `ProductSearch` informa de dónde salió cada artículo.
  - El carrito redondea la cantidad a 3 decimales y el subtotal a centavos, y la grilla muestra ese subtotal.
  - **Fuera de la spec, a pedido de Albano:** la transacción de `PUT /api/configuracion` pasa de 5 a 30 s. Con la base lenta se cortaba y respondía 500 al cambiar la modalidad de caja.
- **Pruebas:**
  - Unitarios: 9942 pasaron, 137 salteados y 0 fallaron en la última corrida completa en verde; en otra, con la máquina cargada, 3 tests de otras pantallas pasaron su límite de 5 s y, repetidos solos, sus tres archivos pasaron 78/78. Después del cambio a 30 s se corrieron los de esa ruta (45/45), no la suite completa; `tsc` y ESLint sin errores.
  - E2E: suite completa **243 pasaron, 1 salteado (5.10) y 0 fallaron** (56,2 min). La fase 8 suma 8.30 a 8.32 y su preparación. Después del cambio a 30 s se repitió la fase 7: 26/26.
  - La conexión local a la base pasó del puerto 6543 al 5432: de unos 300 a 65 ms por consulta ([TESTING](TESTING.md#base-de-datos-para-los-e2e)).
  - Albano la probó con un lector y una cámara reales el 23/12/2026.

### Recepción en la tienda (22/12/2026)
Spec [SPEC-PROV-009](../Specs/portal-proveedores/recepcion-tienda/spec.md) (v1.4.3; plan aprobado el 21/12/2026), implementada el 21 y 22/12/2026 y cerrada el 22/12/2026. Es la spec 12 del [Portal de Proveedores](../Specs/portal-proveedores/README.md) (paso 12, etapa 2). Módulo: [recepcion-tienda.md](modules/recepcion-tienda.md).
- **Estado:** ✅ **cerrada el 22/12/2026**.
  - Migraciones `20261221120000_recepcion_tienda` y `20261222120000_compra_observacion` aplicadas **solo en la base de prueba** con autorización de Albano. Son aditivas.
- **Qué cambia para el usuario:**
  - **La tienda confirma la recepción** de un pedido de un proveedor con PuntoX, desde "Mis pedidos" (`/compras/marketplace/pedidos/[id]/recepcion`), y **la compra entra sola**: stock por lo recibido en las unidades de la tienda (con el factor: una caja de 12 entra como 12 unidades), costo, precios de cada lista y la deuda o el pago con el proveedor.
  - **Contar y confirmar:** cualquiera con permiso cuenta lo recibido y toca "Guardar conteo", sin caja y sin tocar stock ni compra; confirma quien tiene la caja abierta de la sucursal de entrega. También se puede confirmar con el pedido todavía en reparto.
  - **Artículos asociados:** la primera vez se elige qué artículo de la tienda es cada artículo del proveedor (o se crea uno) y con qué factor; desde la segunda, entra solo. Se corrigen en `/compras/marketplace/asociaciones`.
  - **Avisos de costo:** "Sube 18 %" o "Baja 12 %" si el costo nuevo se aparta más del 10 %, y "Pediste a $10.000, se facturó a $10.800". Solo informan.
  - **Nota de Crédito de proveedor** (tipo 13): la NC de la entrega y las que el proveedor emita después ("Registrar nota de crédito") restan de la deuda, sin mover stock ni caja.
  - **"Registrar pago":** cuando el proveedor registra un cobro después de la recepción, la tienda lo registra con un toque y su cuenta con el proveedor coincide con la del proveedor ("Según Distribuidora Norte: $…").
  - **Diferencias:** lo que la tienda recibió de menos y ninguna NC cubre le llega al proveedor, que lo **acepta con NC** o lo **rechaza** con un comentario. En la parada el proveedor ve "La tienda confirmó 3 de 4" con las cantidades precargadas.
  - **"Sin confirmar"** en "Mis pedidos" y su número en el menú; un recordatorio diario a las 48 h y avisos en la campanita de pagos y NC por registrar.
  - **Cuenta corriente del proveedor:** la compra con la marca "Marketplace" y link al pedido, y la NC como "Nota de crédito".
- **Qué cambia por dentro:**
  - **`src/lib/marketplace/recepcion/`** (nuevo): `lectura.ts` (la única lectura de datos del proveedor, `TIENDA-1`, con un test que lo controla), `calculos.ts`, `pantalla.ts`, `contar.ts`, `confirmar.ts`, `pendientes.ts`, `asociaciones.ts`, `comprasTienda.ts`, `avisos.ts` y `sinConfirmar.ts`.
  - **Compras:** `crearCompra()` suma `cantidadStock` por renglón, `pedidoB2BId` y `observacion`; nuevos `crearNotaCreditoProveedor()` y `registrarPagoProveedor()` (extraído de `POST /api/proveedores/cta-cte`). Antes de tocar `crearCompra()`, tests de caracterización.
  - **Proveedor:** `src/lib/pedidos/diferencias.ts` (`aceptarDiferencia()`, `rechazarDiferencia()`); `recepcionDeLaTienda()` y `marcarParada()` en `src/lib/entregas/parada.ts` leen lo que confirmó la tienda.
  - **Datos:** `AsociacionArticuloProveedor` (nueva); campos de recepción y diferencia en `PedidoB2B` y `DetallePedidoB2B`; `PedidoB2BId`, `Observacion`, `CompraOrigenId` y `MueveStock` en `Comprobante_Compra`; `PedidoB2BId` y `CobroProveedorId` en `Comprobante_CtaCteProveedor`; tres acciones nuevas del pedido; `TIPO_COMPROBANTE_COMPRA.NOTA_CREDITO_PROVEEDOR = 13`.
  - **API:** 5 rutas nuevas ([API.md](API.md), 143 rutas y 240 operaciones): `/api/marketplace/pedidos/[id]/recepcion`, `/pago` y `/nota-credito`, `/api/marketplace/asociaciones` y `/api/cron/recepciones-pendientes` (con su entrada en `vercel.json`). Cambian `GET /api/marketplace/pedidos`, `GET`/`PATCH /api/portal-proveedor/pedidos` (`ACEPTAR_DIFERENCIA`, `RECHAZAR_DIFERENCIA`), las paradas, la entrega en el local, `GET /api/proveedores` y `/api/proveedores/cta-cte`.
  - **Decisiones de Albano:** plan aprobado (21/12/2026) con PQ1 a PQ8 como se propusieron (D18 a D25). Durante la implementación: la compra suma `Observacion` (D19) y, como no hay lista de compras, la marca "Marketplace" y la NC se ven en la cuenta corriente del proveedor (la lista de compras va al ROADMAP).
- **Pruebas:**
  - Unitarios: **9735 pasaron, 137 salteados**; `tsc` y ESLint sin errores.
  - Concurrencia contra la base de prueba: **36/39** (37 min), con los casos nuevos de recepción en verde (dos y tres confirmaciones a la vez, dos "Registrar pago" a la vez). Fallaron dos casos de "facturar el mismo pedido a la vez" y el 9d de entregas por el `lock_timeout` de 5 s con la base lenta de ese día (~300 ms por consulta); pasan con el límite subido. Quedan en el [ROADMAP](ROADMAP.md).
  - E2E: la **fase 14** suma 14.34 a 14.40: 55/55 en dos corridas (41,8 y 39,1 min).
  - Corrida completa (1,1 h): 143 pasaron, 12 fallaron y 85 no corrieron, todos los fallos en las fases 4 a 12 y por tiempo; repetidas, 92 pasaron, 5 fallaron y 24 no corrieron, otra vez por tiempo. Albano cerró la spec con estos resultados.

### Entregas, hoja de carga y cobro de lo entregado (18/12/2026)
Spec [SPEC-PROV-008](../Specs/portal-proveedores/entregas-hoja-carga/spec.md) (v1.5.4; plan aprobado el 17/12/2026), implementada el 17 y 18/12/2026 y cerrada el 18/12/2026. Es la spec 11 del [Portal de Proveedores](../Specs/portal-proveedores/README.md) (paso 11, etapa 2). Módulo: [entregas.md](modules/entregas.md).
- **Estado:** ✅ **cerrada el 18/12/2026**.
  - Migración `20261217180000_entregas` aplicada **solo en la base de prueba** con autorización de Albano. Es aditiva.
- **Qué cambia para el usuario:**
  - **Proveedor → "Entregas"** (`/portal-proveedor/entregas`, permiso nuevo `entregas`): "Para entregar", "Para retirar" y "Cargas". Con los pedidos facturados se arma la **carga** (fecha, zona, vehículo y chofer) y se imprime la **hoja de carga**, en A4 o en ticket de 80 mm, con el total por artículo y cuánto cobrar en cada parada.
  - **Cada parada se marca** entregada, parcial o no entregada, de a una o desde "Cerrar carga". En el parcial se emite la Nota de Crédito (o la devolución, si se facturó con presupuesto o remito) y la mercadería vuelve al stock; lo roto o vencido se da de baja. Lo no entregado vuelve a "Para entregar".
  - **El cobro se registra en el mismo paso**, en efectivo, transferencia o cheque, y queda aplicado a la factura del pedido. Lo que sobra va a cuenta y lo que falta queda en la cuenta corriente. Un contra entrega vence el día que se entrega.
  - **"Entregar en el local"** un pedido que el cliente pasa a buscar, desde "Para retirar" o el detalle del pedido, sin carga.
  - **Caja › Cobros › "Pendientes de entregas":** si quien marca no puede usar la caja del depósito, o la factura todavía no tiene CAE, la entrega se marca igual y la Nota de Crédito o el cobro quedan para la caja.
  - **"Anular pedido"** facturado que no salió o no se entregó, con su Nota de Crédito o devolución, y **"Enviar a entregas"** una venta hecha en el POS.
  - **La tienda** ve en "Mis pedidos" el día de llegada, el resultado de la entrega y si la factura está pagada, parcial o pendiente.
- **Qué cambia por dentro:**
  - **`src/lib/entregas/`** (nuevo): `carga.ts`, `hoja.ts`, `parada.ts`, `pendientes.ts`, `anular.ts` y `fiscalNc.ts`. Cada parada es una sola transacción y la NC va a ARCA después del commit.
  - **Núcleo:** `registrarBaja()` (`src/lib/stock/bajas.ts`) y `bloquearContador()` (`src/lib/services/contadores.ts`), que ordena los cobros simultáneos sobre una misma factura.
  - **Estados del pedido:** `EN_REPARTO`, `ENTREGADO`, `ENTREGADO_PARCIAL`, `NO_ENTREGADO` y `ANULADO`, con las filas T11 a T17 y T13b ([flujo-y-reglas](../Specs/portal-proveedores/flujo-y-reglas.md) 1.6.3).
  - **Datos:** `Reparto`, `ParadaReparto` y `PendienteCaja` (nuevos); campos de entrega en `PedidoB2B` y `DetallePedidoB2B`; autor y responsable en `BajaArticulo`.
  - **Permisos:** módulo `entregas`, solo para proveedores, que pasan a 21 módulos y 60 claves. La tienda sigue con 17 y 48.
  - **API:** 7 rutas nuevas ([API.md](API.md), 138 rutas y 232 operaciones): `/api/portal-proveedor/entregas`, `/cargas`, `/cargas/[id]/imprimir`, `/paradas` y `/local`, `/api/portal-proveedor/pedidos/desde-factura` y `/api/caja/pendientes-entregas`. `PATCH /api/portal-proveedor/pedidos` suma `ANULAR`.
  - **Decisiones de Albano:** plan aprobado (17/12/2026) con PQ1 a PQ5 como se propusieron (D19 a D23) y seis decisiones de implementación (D24 a D29).
- **Correcciones al validar (18/12/2026):** dos cobros simultáneos de una misma factura podían aplicarle más de lo que debía; corregir una parada podía pisar un pedido que ya había salido en otra carga o se había entregado en el local; y faltaban "Entregar en el local" en el detalle del pedido y el cheque entre los medios del cobro.
- **Pruebas:**
  - Unitarios: **8961 pasaron, 133 salteados**; `tsc` y ESLint sin errores.
  - Concurrencia contra la base de prueba: **35/35** (21,9 min), con 11 casos nuevos de entregas.
  - E2E: la **fase 14** suma 14.27 a 14.33: 46/46 dos veces seguidas (21,8 y 22,2 min), antes de las últimas correcciones.
  - Corrida completa de cierre, con las correcciones: 227 pasaron, 1 salteado, 1 falló y 2 no corrieron (1,2 h), con la fase 14 en 46/46; falló el 7.28 de Caja (`PUT /api/configuracion` respondió 500 al cortarse su transacción, código anterior a la spec) y, repetida, la fase 7 completa pasó 26/26.

### Devolución de presupuestos y remitos (17/12/2026)
Spec [SPEC-COMP-003](../Specs/portal-proveedores/devolucion-no-fiscal/spec.md) (v1.0.3; plan aprobado el 17/12/2026), implementada y cerrada el 17/12/2026. Es la spec 25 del [Portal de Proveedores](../Specs/portal-proveedores/README.md) (paso 10, etapa 2) y es **núcleo**: la usa cualquier comercio. Módulo: [ventas.md](modules/ventas.md#4-notas-de-crédito-devoluciones-y-notas-de-débito).
- **Estado:** ✅ **cerrada el 17/12/2026**.
  - Migración `20261217120000_devolucion_no_fiscal` aplicada **solo en la base de prueba** con autorización de Albano (17/12/2026). Es aditiva (`Comprobante.DescontoStock` y la tabla `Comprobante_Devolucion` con su índice y dos claves foráneas): los comprobantes anteriores quedan con `DescontoStock` en `null` y siguen la configuración de hoy.
- **Qué cambia para el usuario:**
  - **"Devolución" en el detalle de un presupuesto o remito de venta** (con `ventas:set` y si queda algo por devolver): abre el modal de la Nota de Crédito en modo devolución ("Sobre el Presupuesto #00000120"), con lo que queda de cada renglón y la forma de devolución (efectivo, transferencia, tarjeta o cuenta corriente). Sale la **"Devolución N.º 00000008"**, un comprobante **no fiscal** (tipo 11): sin letra, CAE ni QR, con "Documento no válido como factura" y la referencia "Devolución del Presupuesto N.º 00000120" en el PDF y el link público. Se comparte como cualquier comprobante.
  - **El origen muestra lo devuelto:** la lista "Devoluciones" y, por renglón, **"Devuelto: 2 de 5"**. Una segunda devolución no pasa de lo que queda. La devolución muestra el link a su presupuesto o remito. No se anula (Q2).
  - **Una factura sigue con "Nota de Crédito"**; pedir una devolución sobre una factura responde "Las facturas se corrigen con una Nota de Crédito".
  - **Stock espejo (`STOCK-5`), también en la NC:** la NC y la devolución devuelven stock **solo si el comprobante que corrigen lo había descontado**, aunque después se haya cambiado la configuración. Los comprobantes anteriores, sin el dato, siguen la configuración de hoy, como antes.
  - **Cuenta corriente (`CTA-2`), también en la NC:** se puede devolver a cuenta corriente a cualquier cliente identificado, tenga o no la cuenta corriente activa; nunca al Consumidor Final ("El Consumidor Final no tiene cuenta corriente. Elegí otra forma de devolución."). Antes la NC pedía `ActivarCtaCte`.
  - **Caja (D13):** la devolución sigue a su origen. Como el presupuesto y el remito no cuentan como plata (regla 19 de caja), la devolución deja su `Movimiento` de salida como registro pero **no resta de los totales ni del arqueo**, aunque sea en efectivo. Necesita la caja abierta de la sucursal.
  - **Ventas, ganancia y cuenta corriente:** resta en ventas netas y en la ganancia como la NC; en la cuenta corriente es un haber que se imputa primero a su presupuesto o remito; la etiqueta "Devolución" aparece en Caja actual y en cuentas corrientes.
- **Qué cambia por dentro:**
  - **Núcleo (D10):** `crearNotaCredito()` y `crearDevolucion()` (`src/lib/comprobantes/`, nuevos) reciben la **sucursal explícita** y corren todo en una transacción con `acreditarEnTransaccion()` (lock timeout → caja de la sucursal → `FOR UPDATE` del origen → contador → escrituras) y el gancho `alConfirmar`, para que los pedidos (specs 11, 13 y 20) las llamen con su depósito. El paso común `acreditarComprobante()` (`acreditar.ts`) controla `CTA-2`, calcula con `calcularNotaCredito()` contra lo ya acreditado (por artículo), decide el stock y numera. La ruta de NC quedó fina (de ~230 a 86 líneas) y ARCA sigue después del commit.
  - **Servicio:** `createBaseComprobante()` guarda `DescontoStock` en facturas, presupuestos y remitos; trata cualquier crédito (`TIPOS_CREDITO_VENTA`) como salida que suma stock; la devolución no afecta los totales de caja (`afectaTotalesCaja`). `createDevolucion()` crea `Comprobante_Devolucion`.
  - **Constantes:** `TIPO_COMPROBANTE_VENTA.DEVOLUCION = 11`, la etiqueta "Devolución" y `TIPOS_CREDITO_VENTA = [NOTA_CREDITO, DEVOLUCION]`.
  - **Lecturas:** `analiticas/ventas.ts` (`TIPOS_VENTA_NETA`, `signoVenta` y el campo nuevo `ResumenVentas.devoluciones`, aparte de `notasCredito`), `caja/ganancias.ts`, `caja/resumenFinanciero.ts` (`TIPOS_SIN_DINERO` suma el 11), `cuentaCorriente/movimientos.ts` (HABER con el origen de `Comprobante_Devolucion`), `dashboard/payment-methods` y `CtaCteCliente`.
  - **Representación:** `compartible.ts`, `representacion.ts` (campo `referencia`), `datosImpresion.ts` (letra y cliente del origen), `pdf/FacturaA4.tsx` y `/c/[token]`.
  - **Interfaz:** `NotaCreditoModal` con `modo: "nota-credito" | "devolucion"` y la prop `clienteEsConsumidorFinal` (en lugar de `clienteCtaCteHabilitada`); `ComprobanteDetalleScreen` con el botón, la lista y "Devuelto: N de M".
  - **API:** 1 ruta nueva ([API.md](API.md), 131 rutas y 222 operaciones): `/api/comprobantes/devolucion` (POST `ventas:set`, GET `?comprobanteId=` `ventas:get`), sumada a `permisos-rutas.test.ts` junto con el POST de NC. Cambian `POST /api/comprobantes/nota-credito` (`STOCK-5`, `CTA-2`) y `GET /api/comprobantes?id=` (`devoluciones`, `disponibleDevolucion`, `origenDevolucion` y el cliente de presupuestos y remitos).
  - **Decisiones de Albano:** plan aprobado (17/12/2026) con PQ1 a PQ4 como se propusieron (D13 a D16 de la spec 1.0.2): la devolución sigue a su origen en la caja; numeración por comercio con contador propio del tipo 11; un tipo que no es 4 ni 5 responde 400 ("Un remito de entrega no se devuelve" lo suma la spec 19); la fase 8 suma un paso. Correcciones del plan: lo devuelto se cuenta por artículo, como la NC, y `DescontoStock` es el interruptor del comprobante.
- **Pruebas:**
  - Unitarios: **8224 pasaron, 122 salteados**; `tsc` y ESLint sin errores. Antes de tocar la NC, caracterización de su comportamiento (45 tests de la ruta y 25 del servicio).
  - E2E: la **fase 8** suma la devolución de un presupuesto (D16): 16/16 dos veces seguidas (6,3 min cada una) (6 tests nuevos, 8.24 a 8.29).
  - Corrida completa de cierre: 230 pasaron, 1 salteado, 1 falló y 6 no corrieron (57,2 min): el 12.11 de Analíticas esperaba ventas netas sin restar las devoluciones (el test sumaba solo la NC como crédito); corregido el test, la fase 12 completa pasó 14/14.

### Zonas de reparto y fecha de entrega (17/12/2026)
Spec [SPEC-PROV-007](../Specs/portal-proveedores/fecha-entrega-zonas/spec.md) (v1.3.3; plan aprobado el 16/12/2026), implementada el 16 y 17/12/2026 y cerrada el 17/12/2026. Es la spec 10 del [Portal de Proveedores](../Specs/portal-proveedores/README.md) (paso 9) y abre la etapa 2 (entrega, recepción y devoluciones). Módulo: [reparto.md](modules/reparto.md).
- **Estado:** ✅ **cerrada el 17/12/2026**.
  - Migración `20261216200000_zonas_reparto` aplicada **solo en la base de prueba** con autorización de Albano (16/12/2026), sin drift. Es aditiva (3 tablas, 6 columnas, 4 claves foráneas `Restrict`) y no toca datos: los pedidos anteriores quedan sin fecha y un proveedor sin zonas sigue igual que antes.
- **Qué cambia para el usuario:**
  - **El proveedor configura su reparto** en la pantalla nueva **Proveedor → "Reparto"** (`/portal-proveedor/reparto`, permiso nuevo `reparto`):
    - pestaña **"Zonas"**: nombre, días de reparto y localidades con buscador; una localidad que ya está en otra zona aparece marcada y no se puede elegir ("Quilmes ya está en la zona Centro"). Desactivar una zona libera sus localidades;
    - pestaña **"Configuración"**: horario de corte, días de preparación, días fuera de zona y fechas sin reparto (feriados, vacaciones) con su motivo, y una **vista previa**: "Un pedido de Quilmes que entra hoy a las 19 h llega el martes 15/12". Sin zonas avisa "Cargá al menos una zona para que tus clientes vean la fecha"; sin perfil comercial no deja guardar.
  - **La tienda ve cuándo le llega**, antes de enviar: el carrito dice "Si pedís antes de las 18 h, te llega el viernes 11/12" (pasado el corte, "Te llega el martes 15/12"); fuera de las zonas, "Fuera de las zonas de reparto: fecha aproximada, …" o "consultá con el proveedor", y el pedido se puede enviar igual; para retirar, "Listo para retirar en Casa Central desde el martes 15/12". Cambiar la sucursal de entrega o la forma de entrega recalcula la fecha. La página del proveedor dice "Reparte en tu zona: martes y viernes · Corte 18 h".
  - **El pedido guarda la fecha y la zona:** "Mis pedidos" y su detalle muestran "Entrega estimada: viernes 11/12" o "Para retirar desde el martes 15/12"; la bandeja del proveedor suma las columnas **"Entrega estimada"** y **"Zona"**, el filtro por zona y el orden por fecha de entrega.
  - **La fecha solo se corre para adelante:** se recalcula al aceptar un pedido que estuvo en revisión y al facturarlo; al cambiar la forma de entrega, en cualquier sentido. Cada cambio queda en el historial ("Del viernes 11/12 al martes 15/12") y la tienda lo ve como "{proveedor} cambió la fecha de entrega".
  - **El aviso de facturado dice el día:** "Tu pedido PED-000123 fue facturado. Llega el martes 15/12" (o "Listo para retirar en Casa Central desde el martes 15/12"); si se corrió al facturar, "Cambió la fecha de entrega: ahora llega el jueves 17/12". Sin fecha queda como antes ("Te avisamos el día de entrega"). Vale también para "Compartir aviso" y la tarea diaria.
  - **Sucursales** suma el campo **"Localidad"** (opcional), con la ayuda "Tus proveedores la usan para calcular cuándo te entregan".
  - **Un proveedor sin zonas no cambia nada** (R6), salvo el retiro, que tiene fecha siempre.
- **Qué cambia por dentro:**
  - **`src/lib/reparto/`:** `fechaEntrega.ts` (nuevo, puro: `calcularFechaEntrega()` en días de hora Argentina con corte estricto, búsqueda de 60 días, fuera de zona, sin zonas y retiro, y los textos) y `contexto.ts` (nuevo: `localidadDeEntrega()`, `datosDeReparto()`, `fechaParaPedido()` y `correrFechaSiHaceFalta()`, solo para adelante con el hecho `FECHA_ENTREGA`).
  - **Pedidos:** `validarCarrito()`, `enviarPedido()`, `crearPedidoInterno()`, `cambiarFormaEntrega()`, `aceptarPedido()` y `alConfirmar` de la facturación usan esas funciones (R1, R3). `textoAvisoFactura()` suma `fechaEntrega` y `fechaCambio`, y `huboCorrimientoAlFacturar()` lo deduce del historial. `src/lib/pedidos/entrega.ts` (nuevo) arma la entrega de un pedido para las pantallas.
  - **Datos:** `ZonaReparto`, `ZonaRepartoLocalidad` (única por comercio y localidad) y `FechaSinReparto` (nuevos); `PerfilProveedor.HorarioCorte`, `DiasPreparacion` (1) y `DiasEntregaFueraZona`; `PedidoB2B.FechaEntregaEstimada` y `ZonaRepartoId` (con su índice); `Sucursal.LocalidadId` opcional.
  - **Permisos:** módulo `reparto` (`tipos: ["PROVEEDOR"]`); el proveedor pasa a 20 módulos y 57 claves, la tienda sigue con 17 y 48.
  - **API:** 3 rutas nuevas ([API.md](API.md), 130 rutas y 220 operaciones): `/api/portal-proveedor/reparto/zonas` (GET · POST · PATCH · DELETE), `/configuracion` (GET · PUT) y `/vista-previa` (GET), con `reparto:get` / `reparto:set`. Cambian `POST /api/marketplace/carrito/validar` (`sucursalEntregaId` y `formaEntrega` opcionales; `entrega`), `/api/marketplace/pedidos` y `/api/portal-proveedor/pedidos` (`entrega`, `?zonaId=`, `?sortBy=fechaEntrega`), `GET /api/marketplace/proveedores/[id]` (`repartoEnTuZona`) y `/api/sucursales` y `/api/sucursales/[id]` (`localidadId`).
  - **Decisiones de Albano:** plan aprobado (16/12/2026) con PQ1 a PQ4 como se propusieron (D12 a D15 de la spec 1.3.2): recalcular al aceptar, solo para adelante; sin zonas no hay fecha aunque haya días fuera de zona; "Reparte en tu zona" en la página del proveedor; un paso nuevo en la fase 14. En la implementación se sumaron el nombre de zona único entre las activas, que una zona desactivada no se edita, que la configuración exige el perfil comercial y el texto del aviso de retiro con la fecha corrida (spec 1.3.3; la redacción queda a confirmar, ver el [ROADMAP](ROADMAP.md)).
- **Pruebas:**
  - Unitarios: **7982 pasaron**; `tsc` y ESLint sin errores.
  - E2E: la **fase 14** suma 14.22 a 14.26 (zona con la localidad de la tienda, configuración y vista previa, texto del carrito con el pedido que guarda fecha y zona, "Reparte en tu zona" y el retiro) y la limpieza del reparto: 37/37 dos veces seguidas (13,3 y 13,1 min).
  - Corrida completa de cierre: 🟢 230 pasaron, 1 salteado, 0 fallaron (55,0 min), sin repeticiones. Retoque: el aviso de desactivar una zona con una sola localidad dice "Se libera su localidad".

### Del pedido a la venta y vencimiento de reservas (16/12/2026)
Spec [SPEC-PROV-006](../Specs/portal-proveedores/pedidos-b2b-venta/spec.md) (v1.5.3; plan aprobado el 16/12/2026), implementada y cerrada el 16/12/2026. Es la spec 9 del [Portal de Proveedores](../Specs/portal-proveedores/README.md) (paso 8) y **cierra la etapa 1**: la distribuidora invita a sus clientes, publica, recibe pedidos que reservan stock y los factura en un clic. Módulo: [pedidos-b2b.md](modules/pedidos-b2b.md#10-del-pedido-a-la-venta-spec-prov-006).
- **Estado:** ✅ **cerrada el 16/12/2026**.
  - Migración `20261216140000_pedidos_venta` aplicada **solo en la base de prueba** con autorización de Albano (16/12/2026), sin drift. Es aditiva: los pedidos que ya tenían reserva quedan sin vencimiento hasta que se vuelvan a reservar.
- **Qué cambia para el usuario:**
  - **"Generar venta"** en el detalle de un pedido `PENDIENTE` o `EN_REVISION` abre el **POS en modo pedido** (`/ventas?pedido={id}`): franja "Facturando el pedido PED-000123 de Almacén Don Pepe · Cuenta corriente" con "Salir del pedido", renglones con "pedido: N" y los agregados marcados "Agregado", cliente fijo, precios del pedido (se cambian con los permisos de siempre) y la forma de pago de la condición (cuenta corriente para `CTA_CTE` y `CONTRA_ENTREGA`; si se cambia, "La condición del pedido es …"). Se pueden bajar, quitar, subir y agregar artículos. Si la sucursal activa no es el depósito, "Este pedido se factura desde Depósito Central. Cambiá de sucursal" y no deja cobrar. Al terminar vuelve al detalle del pedido.
  - **En la misma operación** se emite el comprobante (factura, presupuesto o remito), se descuenta el stock (siempre, sin mirar la configuración), se libera la reserva y el pedido queda **"Facturado"**; lo no facturado se libera y el pedido se cierra. Facturar uno en revisión cuenta como aceptado. Nunca queda diferida, aunque el comercio separe venta y cobro.
  - **Caja › Cobros** suma, para un proveedor, la pestaña **"Pedidos para facturar"**: los pedidos del depósito de la sucursal con "Facturar". Desde la caja alcanza con `ventas:set` y la caja abierta en esa sucursal; con la caja en otra sucursal, "Tu caja está abierta en Local Centro: cambiá a esa sucursal".
  - **La tienda se entera:** "Tu pedido PED-000123 fue facturado. Te avisamos el día de entrega" (o "Listo para retirar en Casa Central"), con lo que cambió y el link a la factura. Con ARCA, el aviso sale cuando la factura tiene CAE; mientras tanto "Mis pedidos" dice "Facturado: la factura se está corrigiendo". En "Mis pedidos": estado y filtro "Facturado", la factura con "Ver factura", lo facturado frente a lo pedido, los agregados y "Reserva vencida". "Repetir pedido" saltea los renglones agregados.
  - **El proveedor ve la factura** en el detalle (con "Ver factura" y quién facturó), lo pedido frente a lo facturado y **"Compartir aviso"** por WhatsApp para un cliente que no usa PuntoX. La bandeja suma la pestaña **"Facturados"**, la columna **"Reserva vence"** y el filtro **"Por vencer hoy"**.
  - **La reserva vence:** "Días de vigencia de la reserva" en el perfil comercial (por defecto 3; 0 = no vence). Vence a las 23:59 (hora Argentina) del último día; la tarea diaria de las 6:00 la libera y avisa a proveedor y tienda, y le avisa al proveedor las que vencen ese día. El pedido sigue pendiente con "Reserva vencida el dd/MM" y **"Volver a reservar"** reserva lo que haya con un vencimiento nuevo.
- **Qué cambia por dentro:**
  - **`crearVenta()`** suma cuatro opciones genéricas, apagadas por defecto (sin ellas, el resultado es idéntico al de antes): `reservaPropia`, `antesDeComprobante`, `permitirDiferido` y `permitirCtaCteSinActivar`.
  - **`src/lib/pedidos/`:** `facturarPedido.ts` (nuevo: `prepararVentaPedido`, `alConfirmar`, `avisarFactura` después del commit y `datosParaVenta`), `vencimiento.ts` (nuevo: vencimiento en hora Argentina, selección, liberación idempotente y volver a reservar), `facturaDelPedido.ts` (nuevo, solo lectura) y la fila **T8** en `estado.ts` (desde `PENDIENTE` o `EN_REVISION`). `crearPedido.ts` guarda `ReservaVenceEn` al reservar.
  - **POS:** `useVentaStore` suma el estado `pedido` (no persistido); `usePedidoVenta`, `modoPedido.ts` y `FranjaPedido` nuevos.
  - **Datos:** `FACTURADO`; `PerfilProveedor.DiasVigenciaReserva`; `PedidoB2B.ReservaVenceEn`, `ReservaVencida`, `ComprobanteVentaId` (único), `FechaFacturacion`, `UsuarioFacturacionId` y `AvisoFacturaPendiente`; `DetallePedidoB2B.CantidadFacturada` y `AgregadoAlFacturar`.
  - **API:** 2 rutas nuevas ([API.md](API.md), 127 rutas y 213 operaciones): `GET /api/caja/pedidos-para-facturar` (`caja:get`) y `GET /api/cron/reservas-pedidos` (`CRON_SECRET`, `0 9 * * *` en `vercel.json`). Cambian `POST /api/comprobantes` (`pedidoB2BId`), `/api/portal-proveedor/pedidos` (venta, reserva, `textoAviso`, `?paraVenta=true`, `porVencerHoy`, `FACTURADO`, `VOLVER_A_RESERVAR`), `/api/marketplace/pedidos` (`factura`, `cantidadFacturada`, `reservaVencida`), `/api/portal-proveedor/perfil` (`diasVigenciaReserva`) y `GET /api/ventas/clientes` (`?Id=`).
  - **Decisiones de Albano:** plan aprobado (16/12/2026) con PQ1 a PQ5 como se propusieron (D16 a D20 de la spec): T8 también desde revisión (flujo-y-reglas 1.6.2); lo que depende de las specs 10, 19, 20 y 22 queda para ellas; test de concurrencia contra la base de prueba; forma de pago cambiada con aviso; fase 14 con "Generar venta" y "Volver a reservar". Al validar T04 el Líder corrigió que el servidor **no** traba los precios del pedido (D2).
- **Pruebas:**
  - Unitarios: **7562 pasaron**; `tsc` y ESLint sin errores.
  - **Concurrencia contra la base de prueba** (`pedidos.concurrent.test.ts`, `PEDIDOS_DB_TESTS=1`), corrida el 16/12/2026 con autorización: **24/24 en 451 s** (suma dos y tres facturaciones simultáneas del mismo pedido, la tarea de reservas dos veces a la vez y una venta que falla sin cambiar el pedido ni el stock).
  - E2E: la **fase 14** suma 14.20 ("Generar venta" con un renglón reducido y un artículo agregado) y 14.21 ("Volver a reservar"), con su preparación y limpieza: **30/30 dos veces seguidas**; `e2e/journey/` tiene 209 tests.
  - Corrida completa de cierre: (suite E2E completa: 223 pasaron, 1 salteado, 0 fallaron, 52,9 min)

### Pedidos B2B con reserva de stock (16/12/2026)
Spec [SPEC-PROV-005](../Specs/portal-proveedores/pedidos-b2b-reserva/spec.md) (v1.7.5; plan aprobado el 16/12/2026), implementada y cerrada el 16/12/2026. Es la spec 8 del [Portal de Proveedores](../Specs/portal-proveedores/README.md) (paso 7). Módulo: [pedidos-b2b.md](modules/pedidos-b2b.md).
- **Estado:** ✅ **cerrada el 16/12/2026** (commit `5e2ead2` en master).
  - Migración `20261216120000_pedidos_b2b` aplicada **solo en la base de prueba** con autorización de Albano (16/12/2026). Es aditiva y deja `CantidadReservada` en 0: para un comercio sin pedidos no cambia nada.
- **Qué cambia para el usuario:**
  - **La tienda pide desde el catálogo.** Cada tarjeta de Marketplace suma la cantidad (desde el mínimo, de a múltiplo) y **"Agregar"**; el ícono **Carrito** cuenta los renglones.
    - Pantalla nueva **Carrito** (`/compras/marketplace/carrito`): una sección por proveedor, validada en el servidor en cada cambio, con errores por renglón ("Se vende de a 2 cajas", "Quedan 3 cajas de Coca-Cola"), total con IVA, la **barra hacia el monto mínimo** ("Te faltan $12.400 para el mínimo de $100.000"), lo que debe "Según {proveedor}", condición de pago, sucursal de entrega, "¿Cómo lo recibís?" (si el proveedor ofrece retiro) y notas. **"Enviar pedido"** queda deshabilitado con el motivo mientras no llegue al mínimo o haya errores.
    - Pantalla nueva **"Mis pedidos"** (`/compras/marketplace/pedidos` y el detalle): estado, renglones con lo reservado y lo "a reponer", "Rechazado: {motivo}", línea de tiempo, **"Cancelar pedido"** y **"Repetir pedido"** (vuelve a armar el carrito con los precios y el stock de hoy; pregunta si sumar o reemplazar).
  - **El pedido reserva el stock** en el depósito de pedidos del proveedor: otra tienda ve menos disponible y el cajero del proveedor no puede venderlo. Con un motivo (vínculo suspendido, deuda vencida, supera el crédito o "Revisar todos los pedidos") entra **en revisión** y reserva cuando el proveedor lo acepta. Cada pedido tiene su número (`PED-000123`).
  - **El proveedor recibe los pedidos.** Pantalla nueva **"Pedidos"** (`/portal-proveedor/pedidos`, permiso nuevo `pedidos_b2b`), con el número de pedidos en revisión en el menú.
    - Bandeja con pestañas **En revisión** (destacada, con el motivo), **Pendientes**, **Rechazados** y **Cancelados**; búsqueda por número o cliente y filtros por origen y cliente.
    - Detalle con renglones (pedido, reservado, a reponer), la revisión, la línea de tiempo completa, **"Aceptar"**, **"Rechazar"** (con motivo) y "Cambiar a retiro" / "Cambiar a reparto".
    - **"Nuevo pedido"** (`/portal-proveedor/pedidos/new`): el pedido **interno** que llega por teléfono o WhatsApp, para cualquier cliente, use o no PuntoX; avisa la deuda vencida o el crédito antes de guardar ("Guardar igual").
    - **Perfil comercial**, sección **"Pedidos"**: monto mínimo, condiciones de pago que acepta, días de tolerancia de deuda vencida, "Revisar todos los pedidos" y "Los clientes pueden retirar en el local".
  - **Avisos in-app:** al proveedor, pedido nuevo (o en revisión, con el motivo) y cancelado; a la tienda, aceptado (con lo que quedó sin reserva), rechazado, cargado a su nombre y cambio de la entrega.
  - **Cambios en el núcleo (para todos los comercios, visibles solo con reservas):**
    - **POS:** controla contra el **disponible** (`Stock − reservado`) y la tarjeta dice "Disponible: 1 (49 reservadas)". Un artículo que permite stock negativo se sigue vendiendo, con el aviso amarillo "Stock comprometido" después de cobrar.
    - **Artículos:** "Reservado: N" bajo el stock; bajar el stock por debajo de lo reservado pide confirmación ("Hay 8 reservadas para pedidos: el stock quedaría por debajo").
    - **Depósito en uso:** el depósito de pedidos no se cambia en el perfil con pedidos abiertos ("Hay 3 pedidos sin entregar en Casa Central…") y su sucursal no se desactiva en Sucursales ("Es el depósito de pedidos: cambialo antes en el perfil").
  - **Error al cobrar en el POS:** el toast mostraba "[object Object]" cuando el servidor respondía `{ message }`; ahora muestra el texto real (`extractErrorMessage` en `VentaFooter`).
  - **Decisiones de Albano:**
    - **Plan aprobado (16/12/2026)** con PQ1 a PQ6 como se propusieron (D22 a D27): el carrito no muestra percepción mientras la spec 4 esté pospuesta (`percepcionEstimada: null`); con stock por rango, "No hay stock suficiente de X para esa cantidad", sin número; test de concurrencia contra la base de prueba; aviso `avisosStock` en el POS; carrito en el navegador por comercio y usuario; la fase 14 suma pedir, cancelar, aceptar, rechazar y el POS.
    - **16/12/2026 (spec 1.7.3):** el 409 de una transición inválida usa el texto de pantalla ("El pedido está facturado: no se puede cancelar"); la cancelación y el pedido interno se ven en la línea de tiempo de la tienda; una acción del otro lado responde 403.
    - **16/12/2026 (spec 1.7.4):** la tienda ve en su línea de tiempo el motivo de la revisión ("Debe $85.000 vencidos hace 12 días"); con el vínculo suspendido la página del proveedor dice "Podés ver el catálogo y pedir: tus pedidos van a revisión del proveedor antes de reservar".
- **Qué cambia por dentro:**
  - **`src/lib/stock/disponible.ts`:** el único lugar del disponible; `reservar()`, `reservarHasta()` y `liberar()` con SQL condicional dentro de la transacción del pedido (nunca negativo); `comprometido()` para el aviso de D15.
  - **`src/lib/pedidos/`:**
    - `estado.ts`: la **tabla única de estados** (hoy T1, T2, T5, T6 y T7), `transicionarPedido()` con actualización condicional y el historial `PedidoB2BEvento` en la misma transacción. Es el único que escribe `PedidoB2B.Estado`: un test recorre `src/` y falla si hay otra escritura.
    - `revision.ts` (motivos de D7), `carrito.ts` (validación, precio, mínimo, condiciones), `crearPedido.ts` (enviar, interno, aceptar, rechazar, cancelar, cambiar la entrega) y `numero.ts` (`PED-`).
  - **`src/lib/marketplace/precioTienda.ts`:** la lista y el precio de cada tienda, compartidos por el catálogo y el carrito. El catálogo resta lo reservado y cada item suma `articuloId`.
  - **`src/lib/proveedor/depositoEnUso.ts`** (D16) y **`src/store/useCarritoB2BStore.ts`** (carrito en `localStorage`).
  - **POS:** `crearVenta()` controla contra el disponible y arma `avisosStock`; el descuento atómico de `createBaseComprobante()` pasó a un `UPDATE` SQL con `"Stock" - "CantidadReservada" >= cantidad`. Sin reservas, todo da igual que antes (tests de caracterización).
  - **Datos:** `ArticuloStock.CantidadReservada`, los campos de pedidos de `PerfilProveedor`, `PedidoB2B`, `DetallePedidoB2B` y `PedidoB2BEvento`, con sus enums.
  - **API:** 4 rutas nuevas ([API.md](API.md), 125 rutas y 211 operaciones): `marketplace/carrito/validar`, `marketplace/pedidos`, `portal-proveedor/pedidos` y `portal-proveedor/pedidos/resumen`. Cambian `PATCH /api/productos` (`STOCK_BAJO_COMPROMETIDO`), `POST /api/comprobantes` (`avisosStock`), `GET /api/ventas/productos` (`CantidadReservada` y `Disponible`), `/api/sucursales` y `/api/sucursales/[id]` (D16) y `/api/portal-proveedor/perfil` (campos de pedidos y D16).
  - **Permisos:** módulo `pedidos_b2b` (solo proveedores). El proveedor ve 19 módulos y 54 claves en el editor de roles; la tienda sigue con 17 y 48 y pide con `marketplace:get` / `marketplace:set`.
- **Pruebas:**
  - Unitarios: 413 archivos, **7206 pasaron** (más 115 salteados); `tsc` y ESLint sin errores.
  - **Concurrencia contra la base de prueba** (`src/lib/pedidos/pedidos.concurrent.test.ts`, `PEDIDOS_DB_TESTS=1`), corrida el 16/12/2026 con autorización: **17/17 en 264 s** (último stock con dos pedidos a la vez, venta del POS contra un pedido, cancelar y rechazar liberan, aceptar y cancelar a la vez, reserva nunca negativa). Crea los comercios "PROV-005 concurrencia" (proveedor y tienda) y el usuario `prov005conc_admin`, que quedan para reutilizar. Enviar un pedido tardó ~3,3 s contra Supabase (anotado en el ROADMAP).
  - E2E: la **fase 14** suma 7 tests (14.15 a 14.19, la preparación y la limpieza) y pasó dos veces seguidas, **26/26**; `e2e/journey/` tiene 205 tests.
  - Corrida completa de cierre: 🟢 219 pasaron, 1 salteado, 0 fallaron (49,8 min), sin repeticiones.

### Publicaciones del proveedor y catálogo para sus clientes (15/12/2026)
Spec [SPEC-PROV-004](../Specs/portal-proveedores/publicaciones-proveedor/spec.md) (v1.2.3; plan y tareas aprobados el 15/12/2026), implementada y cerrada el 15/12/2026. Es la spec 7 del [Portal de Proveedores](../Specs/portal-proveedores/README.md) (paso 6). Módulo: [publicaciones-proveedor.md](modules/publicaciones-proveedor.md).
- **Estado:** ✅ **cerrada el 15/12/2026**.
  - Migración `20261215140000_publicaciones` aplicada **solo en la base de prueba** con autorización de Albano (0 publicaciones al aplicarla).
- **Qué cambia para el usuario:**
  - **El proveedor publica para sus clientes.** Pantalla nueva **"Publicaciones"** (`/portal-proveedor/publicaciones`, permiso nuevo `publicaciones`).
    - Publica varios artículos a la vez con una configuración común: unidad de venta ("Caja x 12"), mínimo y múltiplo, cómo se muestra el stock y visibilidad.
    - Edita con vista previa de la tarjeta.
    - Acciones masivas: pausar, reanudar, cambiar mínimo y múltiplo, cambiar unidad y quitar.
    - Avisos: "Sin precio en la lista X", "Artículo dado de baja", y el filtro "Con avisos".
    - En **Artículos**, la acción masiva **"Publicar para clientes"**.
  - **La tienda ve el catálogo.** Pantalla nueva **"Marketplace"** (`/compras/marketplace`): los artículos de sus proveedores vinculados, en tarjetas.
    - Buscador, filtros de proveedor, marca y rubro, y orden A-Z o "Más nuevos".
    - Cada tarjeta muestra el **precio de su lista** (la caja, por unidad y sin IVA si es Responsable Inscripta), el mínimo y el stock del depósito de pedidos.
    - Cada proveedor tiene su página (`/compras/marketplace/proveedores/[id]`), a la que se llega con **"Ver catálogo"** desde Mis proveedores.
    - Sin botón de pedido: llega con la spec 8.
  - **Decisiones de Albano (15/12/2026):**
    - **Lista de precios** (D12): si la lista del cliente está dada de baja, se usa la por defecto; si el proveedor no tiene ninguna por defecto, la primera por nombre, como el POS.
    - **"Pocas unidades"** (D13): compara con el stock mínimo del depósito y, si no tiene, con el del artículo. Con stock exacto se muestran cajas enteras.
    - **Orden** (D14): A-Z y "Más nuevos", sin orden por precio.
    - **Avisos** (D15): "Sin precio" se controla en la lista por defecto y en las de los clientes con vínculo activo.
    - **E2E** (D16): los pasos se suman ya a la fase 14.
    - **Proveedor con la suscripción bloqueada** (D17): sale del catálogo y figura "(no disponible por ahora)".
- **Qué cambia por dentro:**
  - **`src/lib/marketplace/`:**
    - `publicacion.ts`: qué se puede publicar, cantidades, avisos y lista de cada cliente.
    - `stock.ts`: disponible del depósito, rangos y plural de la unidad.
    - `importes.ts`: precio por unidad y sin IVA.
    - `catalogo.ts`: el **único** lector de la tienda, con una lista cerrada de campos fijada por test. Nunca devuelve costo, ubicación, otras listas ni stock de otras sucursales.
  - **Datos:** `PublicacionArticulo` (enums `VisibilidadPublicacion` y `MostrarStock`).
  - **API:** 3 rutas nuevas ([API.md](API.md)): `portal-proveedor/publicaciones`, `marketplace/catalogo` y `marketplace/proveedores/[id]`.
  - **Permisos:** módulo `publicaciones` (solo proveedores). El proveedor ve 18 módulos en el editor de roles y la tienda, 17.
  - **Nada cambia en artículos, precios, stock ni el POS.**
- **Pruebas:**
  - Unitarios **6519 verdes** (más 98 salteados); `tsc` y ESLint sin errores.
  - E2E: la **fase 14** suma 5 tests (14.11 a 14.14 y la preparación de datos) y pasó dos veces seguidas, 19/19.
  - Corrida completa de cierre (15/12/2026, Chromium, un worker, `pnpm dev` con las rutas precompiladas, 47,2 min): **203 pasaron, 1 salteado (5.10), 1 falló y 8 no corrieron** por la serie. El que falló fue el 4.5: el login del fixture no redirigió en 25 s (demora de carga, antes de llegar a la pantalla de Artículos). **Repetida la fase 4 completa: 13/13.** La fase 14 pasó entera, con sus 5 tests nuevos.

### Vínculos comerciales entre proveedor y tienda (15/12/2026)
Spec [SPEC-PROV-003](../Specs/portal-proveedores/vinculos-comerciales/spec.md) (v1.2.2; plan y tareas aprobados el 15/12/2026), implementada y cerrada el 15/12/2026. Es la spec 6 del [Portal de Proveedores](../Specs/portal-proveedores/README.md) (paso 5). Detalle en [modules/vinculos-comerciales.md](modules/vinculos-comerciales.md) y [API.md](API.md#marketplace-de-la-tienda-apimarketplace).
- **Estado:** ✅ **cerrada el 15/12/2026** (commit `3199719` en master). Migración `20261215120000_vinculos_comerciales` aplicada **solo en la base de prueba** con autorización de Albano: 0 vínculos, 0 invitaciones y 0 de 26 proveedores asociados. Para quien no usa vínculos no cambia nada.
- **Qué cambia para el usuario:**
  - **El proveedor invita a sus clientes.** La ficha del cliente (solo en un comercio proveedor) suma la sección **"PuntoX"**: el estado del vínculo o **"Invitar a PuntoX"** por WhatsApp, email o link copiado. El link vence a los 30 días, es de un solo uso y reenviar revoca el anterior. Sin CUIT válido: "Cargá el CUIT del cliente para invitarlo". El listado de clientes marca **"En PuntoX"**.
  - **Pantalla "Tiendas vinculadas"** (`/portal-proveedor/vinculos`, permiso nuevo `vinculos`): solicitudes (aprobar asociando un cliente sugerido por CUIT o creándolo con los datos de la tienda, con lista de precios, cuenta corriente, límite y plazo; rechazar), tiendas vinculadas (suspender o bloquear con motivo, reactivar) e invitaciones (copiar, reenviar, revocar).
  - **La tienda acepta o pide.** Página pública **`/invitacion/[token]`** ("{Proveedor} te invita a comprarle por PuntoX", con "Ya uso PuntoX: entrar", que vuelve al link después del login, y "Todavía no uso PuntoX" por WhatsApp); **"Mis proveedores"** (`/compras/marketplace/proveedores`, permiso nuevo `marketplace`) con buscar proveedor por CUIT, "Solicitar ser cliente", cancelar y cambiar la sucursal de entrega; y la aceptación en `/compras/marketplace/vincular/[token]`, donde se eligen la sucursal que recibe y el proveedor local (el de mismo CUIT, para no partir el historial de compras, o uno nuevo). Si el CUIT de la tienda coincide con el del cliente invitado queda vinculada al instante; si no, el proveedor decide.
  - **Decisiones de Albano (15/12/2026):** si falta el mail del otro comercio se completa en el paso, como la localidad y la condición IVA (D13); un CUIT inválido o el `00000000000` con que nace un comercio cuenta como sin CUIT: la búsqueda no lo encuentra y la tienda sin CUIT no puede vincularse (D14); número comercial en `NEXT_PUBLIC_WHATSAPP_COMERCIAL` (D15); una invitación sobre un par ya vinculado da 409 y no se gasta (D16).
  - **Seguridad del login (D17):** el destino después de iniciar sesión (`callbackUrl`) solo acepta rutas internas: rechaza `//`, `\` y caracteres de control (antes `/\otro-sitio` podía redirigir afuera).
  - **Avisos** in-app de cada cambio al otro comercio (solicitud, aceptación, aprobación, rechazo, suspensión, bloqueo, reactivación y cancelación).
- **Qué cambia por dentro:**
  - **`src/lib/vinculos/`:** `estados.ts` (transiciones de D2 por lado, 409 con el estado actual; `puedePedir()` para las specs 8 y 12), `invitacion.ts`, `cuit.ts` (regla del CUIT sin dependencias de Node), `perfiles.ts` (lo único que un comercio ve del otro, con claves fijadas por test), `clienteDesdeTienda.ts`, `proveedorLocal.ts`, `cuitTienda.ts`, `emailInvitacion.ts` y `urlInvitacion.ts`. `generarTokenPublico()` (`src/lib/utils/tokenPublico.ts`) lo comparten los links de comprobantes y las invitaciones. `crearCliente()` (`src/lib/clientes/`) sale del `POST /api/clientes` sin cambiar su comportamiento.
  - **Datos:** `VinculoComercial`, `InvitacionVinculo` (enums `EstadoVinculo`, `OrigenVinculo` y `CanalInvitacion`) y `Proveedor.ProveedorTenantId`.
  - **API:** 7 rutas nuevas ([API.md](API.md)): `portal-proveedor/{vinculos,invitaciones}`, `marketplace/{proveedores/buscar,vinculos,invitaciones/[token],sucursales}` y `publico/invitaciones/[token]`; `GET /api/clientes` suma `VinculoPuntoX` solo para proveedores. Aceptar marca la invitación con una actualización condicional: dos aceptaciones simultáneas crean un solo vínculo. Límites nuevos: búsqueda por CUIT (20 por minuto por usuario) y la pública (30 por minuto por IP).
  - **Permisos:** módulos `vinculos` (solo proveedores) y `marketplace` (solo tiendas), los primeros con `tipos`; cada tipo ve 17 módulos en el editor de roles. `ProtectRoute` no redirige `/compras/marketplace/vincular/*`, para que un proveedor que abre el link vea "Esta función es solo para tiendas".
- **Pruebas:** unitarios **6126 verdes** (más 98 salteados), `tsc` y ESLint sin errores. E2E: **fase 14 nueva** (`13-portal-proveedores.spec.ts`, 14 tests, con el segundo comercio de prueba "Proveedor E2E PuntoX"), en verde dos veces seguidas. **Suite completa (15/12/2026): 196 pasaron, 1 salteado, 2 fallaron y 9 no corrieron** por la serie: el 10.18 esperaba 16 módulos y ahora la tienda ve "Marketplace" (cambio esperado, test actualizado) y el 12.5c repetía un GET sin el header de sucursal (fragilidad del test, corregida); **repetidas las fases 10 y 12 completas: 27/27.** El E2E encontró un bug preexistente de Configuración (un comercio sin mail no puede guardar), anotado en el [ROADMAP](ROADMAP.md).

### Plazo de pago y deuda vencida en la cuenta corriente (14/12/2026)
Spec [SPEC-CTA-001](../Specs/portal-proveedores/plazo-pago-deuda-vencida/spec.md) (v1.3.3, plan y tareas aprobados el 14/12/2026), implementada y cerrada el 14/12/2026. Es la spec 3 del [Portal de Proveedores](../Specs/portal-proveedores/README.md) y es núcleo: la usan las tiendas con sus clientes y, después, los proveedores con las tiendas. Detalle en [modules/clientes.md](modules/clientes.md), [ventas.md](modules/ventas.md) y [API.md](API.md#clientes).
- **Estado:** ✅ **cerrada el 14/12/2026**; commit `1d1660c` en master. Migración `20261214130000_plazo_pago` aplicada **solo en la base de prueba** con autorización de Albano: 0 clientes con plazo, 0 comprobantes con vencimiento y 0 de los 6 cobros con factura o en espera. Sin plazo cargado ni factura elegida, las ventas y la pantalla de cuentas corrientes quedan como antes.
- **Qué cambia para el usuario:**
  - **Plazo de pago por cliente.** La ficha del cliente suma "Plazo de pago (días)" en la sección de cuenta corriente (de 0 a 365; vacío = sin plazo, 0 = contado; deshabilitado si la cuenta corriente no está activa). Una venta con una parte a cuenta corriente guarda su **vencimiento** (día de la venta en hora Argentina + plazo), igual que la Nota de Débito a cuenta corriente y, desde el día del cobro, el cobro de una venta diferida a cuenta corriente. Cambiar el plazo después no toca lo ya emitido.
  - **Deuda vencida a la vista.** Cuentas corrientes muestra tres tarjetas (**Saldo**, **Vencido** y **Días de atraso**, las dos últimas en rojo si hay deuda vencida), las columnas **Vence** y **Estado** (Pagada, Pago parcial: faltan $X o Pendiente, más la marca "Vencida") y, en el cobro, el selector opcional **"Aplicar a la factura"**. El listado de clientes marca con "Vencida", el monto y los días de atraso a quien la tiene, y el resumen diario por email suma la sección **"Clientes con deuda vencida"** (los más atrasados primero). Lo que vence hoy todavía no está vencido; mañana sí.
  - **Un solo saldo en las cuatro pantallas** (cuentas corrientes, listado de clientes, POS y resumen diario). **Cambios visibles de saldo, aprobados en la spec (Q2):**
    - en el **listado de clientes** y el **resumen diario**, una Nota de Crédito a cuenta corriente ya **no suma** a la deuda: **resta** (antes la sumaba);
    - el **POS** ahora cuenta los **presupuestos** a cuenta corriente;
    - el POS y las demás pantallas muestran el saldo de **cualquier cliente identificado**, tenga o no la cuenta corriente activa (antes el POS lo calculaba solo con la marca).
  - **POS:** al elegir un cliente con saldo muestra **"Saldo en cuenta corriente: $X"** (antes no se mostraba en ningún lado) y, si tiene deuda vencida, **"Tiene $X vencidos hace N días"**. Solo avisa: no bloquea la venta.
  - **Cuenta corriente activa = poder comprar a plazo.** `crearVenta()` responde **400 "El cliente no tiene habilitada la cuenta corriente"** si una forma de pago es cuenta corriente y el cliente no la tiene activa o es el Consumidor Final (antes solo lo controlaba el POS); no escribe nada. Decisión de Albano (14/12/2026).
  - **Cobro de una venta diferida a cuenta corriente:** el vencimiento se cuenta desde el **día del cobro**, que es cuando el comercio da el crédito. Decisión de Albano (14/12/2026).
  - **Errores y fechas:** el error al registrar un cobro ya no se ve como "[object Object]" (muestra el texto real); el selector "Aplicar a la factura" mostraba el día de la factura en UTC (una venta de las 22 h figuraba al día siguiente), ahora en hora Argentina. El bug lo encontraron los E2E.
- **Qué cambia por dentro:**
  - **`src/lib/cuentaCorriente/`**, el único lugar donde se calcula un saldo: `leerMovimientosCtaCte()` (lectura por lotes, filtrada por comercio, sin mirar `ActivarCtaCte`), `estadoCuentaCorriente()` (función pura con la imputación: cobros con factura elegida, Notas de Crédito a su comprobante de origen, cobros que esperan la factura de un pedido fuera de la imputación y lo que sobra del más viejo al más nuevo), `estadoDeClientes()`, `fijarVencimientoPago()` y `resolverCobrosEnEspera()`. El resumen diario ya no tiene SQL propio de saldo; `r1.pantallas.test.ts` comprueba que las cuatro pantallas dan el mismo saldo, vencido y días de atraso.
  - **Datos:** `Persona_Cliente.DiasPlazoPago`, `Comprobante.FechaVencimientoPago` (`@db.Date`, se lee con `fechaDbAString()` y no con `fechaArgentina()`), `Comprobante_CuentaCorriente.FacturaImputadaId` (índice y FK a `Comprobante`) y `EsperaFactura`. La imputación se calcula, no se guarda.
  - **API, sin rutas nuevas** ([API.md](API.md#clientes)): `/api/clientes` (`DiasPlazoPago`, `VencidoCtaCte`, `DiasAtrasoCtaCte`), `/api/CtaCteCliente` (GET con `resumen`, `facturasPendientes` y los campos de cada movimiento; POST con `facturaImputadaId` y `.strict()`: un campo de más da 400), `/api/ventas/clientes` (`vencido` y `diasAtraso`, sin filtro de marca) y el 400 nuevo de `POST /api/comprobantes`.
  - **Piezas para las specs que siguen** (sin pantalla ni ruta): `crearVenta({ opciones: { vencimientoPago } })` con `PLAZO_CLIENTE`, `SIN_VENCIMIENTO` o `FECHA`; `registrarPagoCuentaCorriente(…, { facturaImputadaId?, esperaFactura? })`; `esConsumidorFinal()` en `src/lib/clientes/consumidorFinal.ts`; `sumarDias`, `fechaDbAString` y `fechaStringADb` en `rangoFechas.ts`.
- **Pruebas:** unitarios **5497 verdes** (más 98 salteados), `tsc` y ESLint sin errores. E2E: nuevos 5.12 a 5.14 (plazo en la ficha, límites 0–365, tarjetas de cuentas corrientes) y 8.21 a 8.23 (venta a cuenta corriente con vencimiento y cobro aplicado a la factura); la fase 5 pasa de 14 a 17 tests y la 8, de 7 a 10; fases 5 y 8: **26 pasaron**. **Suite completa (14/12/2026): 173 pasaron, 1 salteado y 2 fallaron por tiempo de carga** (7.12 `/caja` tardó más de 30 s y "Corrige a" de la Nota de Débito más de 5 s: ninguna pantalla de esta spec) **y 18 no corrieron** por la serie de la fase 7; repetidas las fases 7 y 8 completas: **36/36**.
- **Pendiente** (en el [ROADMAP](ROADMAP.md)): la notificación in-app del resumen diario no menciona la deuda vencida (solo el email); el botón de deuda del listado es rojo con cualquier deuda (componente compartido con proveedores), lo vencido se distingue con la marca "Vencida"; las devoluciones (spec 25) se suman a `movimientos.ts` cuando existan; un cliente real llamado "Consumidor Final" se trata como el genérico (criterio por nombre, ya existente); y la fragilidad de tres esperas de los E2E.

### El proveedor como tipo de comercio: Plan Proveedor y perfil comercial (14/12/2026)
Spec [SPEC-PROV-002](../Specs/portal-proveedores/tenant-proveedor/spec.md) (v1.1.7, plan y tareas aprobados el 14/12/2026), implementada y cerrada el 14/12/2026. Es la spec 2 del [Portal de Proveedores](../Specs/portal-proveedores/README.md). Detalle en [modules/portal-proveedor.md](modules/portal-proveedor.md), [saas-planes.md](modules/saas-planes.md#8-planes-por-tipo-de-comercio-spec-prov-002), [permisos.md](modules/permisos.md#5-permisos-por-tipo-de-comercio-spec-prov-002) y [API.md](API.md#portal-del-proveedor-apiportal-proveedor).
- **Estado:** ✅ **cerrada el 14/12/2026** (commit `f9d7dce`, en master el 14/12/2026). Migración `20261214120000_tenant_proveedor` aplicada **solo en la base de prueba** con autorización de Albano: los 7 comercios existentes quedaron `TIENDA`, los 4 planes con `TipoComercio` nulo y 0 perfiles. **Para una tienda no cambia nada** (menú, pantallas, onboarding de 5 pasos, editor de roles y API iguales; regla R8, con tests en cada pieza compartida).
- **Qué cambia para el usuario:**
  - **Dos tipos de comercio, tienda y proveedor.** Se elige al dar de alta desde `/admin/tenants/new` (opción "Tipo de comercio", Tienda por defecto, antes del plan) y **no se cambia nunca**: la ficha lo muestra de solo lectura. El listado de comercios tiene una columna **Tipo** y un filtro por tipo.
  - **Planes por tipo.** `/admin/planes` suma el campo **Para** (Tiendas / Proveedores / Ambos). El **Plan Proveedor** lo carga el superadmin como un plan más (Para = Proveedores, los límites del Plan Pro y ARCA incluido; el precio lo define el negocio); no va en el seed. Los cuatro planes existentes quedaron "para ambos". En el alta y en el cambio de plan solo se ofrecen y se aceptan los del tipo del comercio o sin tipo (400 "Ese plan es para proveedores" / "…para tiendas"). Por decisión de Albano (1.1.6), marcar un plan solo para un tipo mientras lo usan comercios del otro responde 409 ("Este plan lo usan tiendas: no se puede marcar solo para proveedores" / "Este plan lo usan proveedores: no se puede marcar solo para tiendas"); pasarlo a "para los dos" siempre se puede.
  - **Perfil comercial del proveedor.** Pantalla `/portal-proveedor/perfil` (solo el administrador): razón social, CUIT, logo, dirección y contacto de Configuración de solo lectura (con enlace para editarlos), más la **descripción** (hasta 1.000 caracteres) y el **depósito de pedidos** (una sucursal activa del comercio; en el alta, Casa Central). El menú del proveedor suma la sección **Proveedor** con "Perfil comercial" y el onboarding suma el paso **Perfil comercial** después de "Perfil de Negocio". Una tienda no ve la sección, `/portal-proveedor/perfil` la devuelve a `/dashboard` y la API le responde 403 "Esta función es solo para proveedores".
  - **Roles:** el editor muestra solo los módulos del tipo del comercio y `POST`/`PATCH /api/roles` rechazan con 400 las claves de otro tipo. Hoy los dos tipos ven los mismos 16 módulos: la spec no agrega permisos (cada spec del portal agrega el suyo; los nombres quedaron fijados en [permisos.md](modules/permisos.md#5-permisos-por-tipo-de-comercio-spec-prov-002)).
- **Qué cambia por dentro:**
  - **Un solo lugar pregunta por el tipo** (R2): `getAuthContext` (devuelve `tipoComercio` siempre, de la misma consulta del tenant que ya hace para la suscripción y con su caché de 30 s, sin consultas extra; la opción `tipoComercio` da 403 también al superadmin) y `src/lib/tenant/modulos.ts` (funciones puras: `rutaPermitida`, `modulosDePermisos`, `clavesDeTipo`, `pasosOnboarding`; un tipo vacío o desconocido cuenta como tienda). `PERMISSION_DEFINITIONS` admite `tipos` por módulo (ninguno de los 16 lo usa).
  - **Datos:** `enum TipoTenant`, `Tenant.Tipo` (default `TIENDA`), `PlanSaaS.TipoComercio` y `PerfilProveedor` (1:1 con el comercio, FK a `Tenant` y `Sucursal`). `registerTenant` recibe `tipo`, valida el plan antes de crear la cuenta de Auth y de nuevo dentro de la transacción, y para un proveedor crea el perfil con Casa Central como depósito.
  - **API:** nueva `GET`/`PATCH /api/portal-proveedor/perfil` (solo comercio `PROVEEDOR`, solo administrador o superadmin, sin permiso nuevo; depósito de otro comercio, desactivado, eliminado o inexistente: 400 con el mismo mensaje genérico y el perfil no cambia); `GET /api/admin/tenants` y `GET /api/admin/planes` aceptan `?tipo=` (en el `where`: el total cuenta bien; valor inválido, 400). Guardia `src/app/api/tipo-comercio-rutas.test.ts`: toda ruta de `/api/portal-proveedor/*` tiene que pedir `PROVEEDOR` y toda de `/api/marketplace/*`, `TIENDA`.
  - **Desvíos aceptados:** el `GET` del perfil devuelve además `depositoPedidosNombre`; el `PATCH` acepta `descripcion: null`; el mensaje de R6 es genérico ("La sucursal elegida no existe o no está activa en este comercio"); `rutasSoloAdministrador.ts` evita que un empleado vea `/portal-proveedor/perfil`; el botón Guardar es azul, como el de Configuración.
- **Pruebas:** unitarios 5186 verdes (más los salteados), `tsc` y ESLint sin errores. E2E: fases 2 y 10 **30/30** (nuevos 2.16, 2.17 y 10.18; el 2.2 ahora comprueba que la tienda no ve "Perfil comercial") y **suite completa en verde: 187 pasaron, 1 salteado (41,6 min, 14/12/2026)**. El alta del `global-setup` marca "Tienda" de forma explícita y se corrigió que no elegía "Definir contraseña ahora" antes de cargar la contraseña (solo afectaba si hubiera que recrear el comercio E2E).
- **Pendiente** (en el [ROADMAP](ROADMAP.md)): el bug del filtro `plan` del listado de comercios (se aplica después de paginar), los nombres de plan escritos en el código ("Plan Ilimitado"), los textos "Guardar cambios" / "Guardar" del onboarding y dos errores de ESLint preexistentes en `e2e/fixtures/auth.ts`.

### Integridad y concurrencia fiscal: nunca dos comprobantes con el mismo número (14/12/2026)
Spec [SPEC-FISC-003](../Specs/integridad-concurrencia-fiscal/spec.md) (v1.3.0, plan y tareas aprobados el 11/12/2026), implementada entre el 11 y el 14/12/2026. Detalle en [modules/facturacion-afip.md](modules/facturacion-afip.md) y [API.md](API.md#ventas-comprobantes-y-facturación-electrónica).
- **Estado:** ✅ **cerrada el 14/12/2026**. Unitarios 5017 verdes, concurrencia PostgreSQL 40/40 (fiscal) y 58/58 (caja), E2E completa en verde el 14/12/2026 (183 pasaron, 1 salteado; la PWA que falló por un doble render del login pasó sola 5/5). Migración `20261211120000_fisc003_serie_fiscal` aplicada **solo en la base de prueba** (11/12/2026, con autorización de Albano). Con este cierre queda **cumplido el gate para usar `COMPARTIDA` y `POR_USUARIO` con clientes** (regla de proceso, sin flags en el código; [SPEC-CAJA-001](../Specs/portal-proveedores/caja-compartida/spec.md) y [SPEC-CAJA-002](../Specs/portal-proveedores/caja-por-usuario/spec.md)). Antes de usarlas conviene medir la latencia real a la base (ver [ROADMAP](ROADMAP.md)).
- **Qué cambia para el usuario:**
  - **Ocho estados fiscales visibles** en Caja actual, el detalle del comprobante y el tablero: `Sí`, `No`, `Pendiente`, `Procesando`, `Rechazada`, `Por verificar`, `Inconsistente` y `No aplica`. Un corte de red o un timeout ya no se muestra como rechazo: queda **Por verificar** y no se vuelve a emitir.
  - **Acciones nuevas:** *Verificar en ARCA* (solo lectura), *Recuperar autorización* y, para supervisión, *Resolver inconsistencia* (con motivo, sin poder ingresar un CAE ni liberar numeración). El detalle del comprobante tiene la sección *Historial fiscal* con cada intento y sus constancias.
  - **Reproceso masivo por lotes:** crea un lote y sigue aunque se cierre el navegador (tramos con `after()`, continuación firmada con `CRON_SECRET` y red de seguridad diaria en `/api/cron/lotes-fiscales`); Caja actual muestra el progreso y permite cancelar. Excluye con motivo autorizados, pendientes, por verificar, inconsistentes e históricos sin evidencia, procesa por fecha y ya **no crea rechazos sintéticos**.
  - **Permisos nuevos:** `comprobantes`, `facturacion` y `facturacion_supervision`. **Aviso para roles existentes:** reprocesar, autorizar pendientes, Recuperar, corregir un comprobante rechazado y el reproceso masivo pasan de `ventas:set` a **`comprobantes:set`**; el tablero ARCA pide `facturacion:get` o `comprobantes:get`. Ningún rol los recibe solo: hay que asignarlos en Empleados › Roles (ADMINISTRADOR conserva todo). Las claves se crean al guardar un rol o con `scripts/sync-permisos.ts`.
  - **Más seguridad por sucursal:** consultar, corregir y reprocesar un comprobante exige acceso a la sucursal **del comprobante**, no solo al header. La fecha del reproceso masivo se guarda al mediodía de Argentina (antes quedaba a las 00:00 UTC, el día anterior desde las 21 h).
  - Venta, cobro, nota de crédito y nota de débito devuelven el estado real en un bloque `fiscal` y las pantallas avisan con éxito solo en `Sí` o `No aplica`; el cobro ya no dice "RECHAZADO" cuando el resultado es incierto.
- **Qué cambia por dentro:**
  - **Coordinador `SerieFiscal`** por `(CUIT, entorno, punto de venta, tipo)` **sin `TenantId`**: lease de 60 s, token de fencing, reserva durable del número antes de enviar y transacciones cortas; nunca hay una transacción abierta durante una llamada a ARCA. Timeout de 25 s por llamada SOAP con un cliente WSFEv1 propio (`wsfev1.client.ts`, `soap` como dependencia directa).
  - **Sin borrados:** se eliminó el borrado de la factura propia y de la de otro comprobante que chocaba con un número. Una respuesta vacía o ambigua es incierta, no rechazo; solo un `R` explícito es rechazo confirmado.
  - **Historial append-only:** modelos `IntentoFacturaElectronica`, `EventoIntentoFiscal`, `LoteAutorizacionFiscal` y `LoteAutorizacionFiscalItem`; índices únicos parciales y `CHECK` en SQL. Backfill idempotente, sin inventar CUIT, entorno ni intentos: en la base de prueba, 74 autorizadas intactas y 2 rechazos sintéticos históricos marcados `HISTORICO_SIN_EVIDENCIA`.
  - **Recuperación segura:** matching canónico contra `FECompConsultar` (casos A a D). Corrige además un bug previo: la recuperación leía una forma de respuesta que el SDK real no devuelve y nunca reconocía un CAE ya emitido (riesgo de doble autorización).
- **Bugs corregidos al probar con PostgreSQL real (T14):** una emisión normal en vuelo respondía "serie con reserva activa" en lugar de "serie ocupada" (409 reintentable); Recuperar con una consolidación tardía dejaba el lease colgado hasta el TTL (ahora lo libera y responde `YA_AUTORIZADO`); los contadores del lote quedaban desfasados tras perder el lease (`recalcularContadoresLote`).
- **Pruebas:** `pnpm test` 5013 en verde (más los salteados que solo corren contra PostgreSQL); concurrencia real en PostgreSQL con ARCA simulado `FISC_DB_TESTS=1`: **40 escenarios** (los 12 de la spec, dos cajas `POR_USUARIO` simultáneas con números distintos, lotes, fencing, índices y CHECK) y `caja.concurrent.test.ts` adaptado al flujo nuevo, 58/58. `tsc` y ESLint sin errores.
- **Pendiente y limitaciones** (en el [ROADMAP](ROADMAP.md)): lo que pasa a SPEC-FISC-004 (listado `/comprobantes` con filtros, "Actividad fiscal", nombre del usuario en el historial, corregir un comprobante sin FE, tablero que distinga un lease vencido), la dependencia de clases internas del SDK, el ticket de WSAA en `node_modules`, `verificarConexionArca` sin timeout y el matching limitado a lo que devuelve `FECompConsultar`.

### Caja por usuario, monitor y consolidados: `POR_USUARIO` (11/12/2026)
Spec [SPEC-CAJA-002](../Specs/portal-proveedores/caja-por-usuario/spec.md) (v1.4.x), implementada el 11/12/2026 sobre el núcleo de SPEC-CAJA-001. Detalle en [modules/caja.md](modules/caja.md) y [API.md](API.md#caja-gastos-y-cobros).
- **Estado:** implementada en DEV, **sin migración** (los índices de `Caja` ya existían). **`COMPARTIDA` y `POR_USUARIO` no se usan con clientes reales hasta implementar y verificar [SPEC-FISC-003](../Specs/integridad-concurrencia-fiscal/spec.md)**: es una regla de proceso, sin flags en el código (el interruptor propuesto, D2, se descartó).
- **`POR_USUARIO`:** se puede elegir para el comercio y por sucursal (Configuración › Ventas › Caja por usuario; Sucursales). Cada cajero abre su propia caja en la sucursal (una por usuario y sucursal) y solo él la opera y la cierra ordinariamente; ventas, compras, gastos, cobros, NC, ND y cuentas corrientes se imputan a su caja, y el cobro de una venta diferida va a la caja de quien cobra. Sin caja propia: 409 "No tenés una caja abierta en esta sucursal". Si el titular pierde permiso, acceso o queda bloqueado, solo su caja queda suspendida.
- **Cierre:** el ordinario es sobre la caja propia; el excepcional (supervisión, con motivo) cierra cualquier caja abierta de la sucursal. Con cobros pendientes, el ordinario se permite si quedan otras cajas operativas (`pendientesInformados`) y es 409 `COBROS_PENDIENTES` si es la última.
- **Locks (D1):** las escrituras financieras toman el lock de la sucursal en modo compartido, así que dos cajeros no se esperan al vender; apertura, cierre, cambio de modalidad y baja de la sucursal siguen exclusivos. En `COMPARTIDA`, los operadores de una misma caja se siguen ordenando por la fila de `Caja`. Corregido de paso: un `lock_timeout` de una consulta del ORM (fila de `Caja`) llegaba como error sin código de Postgres y respondía 500; ahora es 409 `CONCURRENCIA`.
- **Supervisión (`/caja/supervision`, solo lectura):** pestañas *Cajas abiertas* (monitor, con "Ver" y cierre excepcional) y *Consolidados* por sucursal y por comercio, con tres bloques que no se mezclan (cajas abiertas, flujos del período en hora Argentina y arqueos cerrados). Rutas nuevas `GET /api/cajas/abiertas` y `GET /api/cajas/consolidado`; entrada "Supervisión de caja" en el menú y el buscador. Permisos de ruta: `/caja/supervision` exige `caja_supervision:page`; `/caja/historial` acepta `caja:page` o `caja_supervision:page`.
- **Historial:** filtros de responsable, modalidad, estado, tipo de cierre y usuario de cierre, validados en el servidor (400 si el valor no existe), y la ganancia de cada caja sale de una sola consulta agrupada (antes una por fila). Sin supervisión, las cajas `POR_USUARIO` ajenas no se listan.
- **Retirado:** `GET /api/caja?resumenDia=true` (el parámetro se ignora), `buscarCajaAbierta()`, `modalidadCajaPredeterminadaDisponible` y el 400 que rechazaba `POR_USUARIO` en configuración y sucursales.
- **Pruebas:** 28 de caracterización y 62 de writers en `POR_USUARIO` (`*.porUsuario.test.ts`); concurrencia real en PostgreSQL **58 escenarios** (los 32 de CAJA-001 y 26 nuevos, con D1 medido); E2E: la fase 7 pasó de 11 a **25 tests** (+14, bloque "Caja por usuario" con el cajero permanente `cajero_e2e`) y la fase 8 sigue en verde. Sin cubrir en E2E: los escenarios 26/28 (una sola sucursal activa) y 31 (venta y cobro separados), que cubren los tests de API y de concurrencia. Pendientes y observaciones en el [ROADMAP](ROADMAP.md): con la latencia actual, más de 4–5 aperturas simultáneas en una sucursal pueden dar 409 por `lock_timeout`.

### Núcleo transversal de caja: `TURNO_UNICO` y `COMPARTIDA` (11/12/2026)
Spec [SPEC-CAJA-001](../Specs/portal-proveedores/caja-compartida/spec.md) (v2.2.1), implementada el 10–11/12/2026. Es núcleo general: no depende de `Tenant.Tipo` ni del Portal de Proveedores. Detalle en [modules/caja.md](modules/caja.md) y [API.md](API.md#caja-gastos-y-cobros).
- **Estado:** implementada en DEV, con la migración `20261210120000_caja_nucleo_transversal` aplicada solo en la base de prueba. **`COMPARTIDA` sigue bloqueada en producción hasta completar el gate fiscal [SPEC-FISC-003](../Specs/integridad-concurrencia-fiscal/spec.md)**; `TURNO_UNICO` es la predeterminada y conserva el comportamiento de siempre.
- **Modalidad por comercio y por sucursal:** `Configuracion.ModalidadCajaPredeterminada` y `Sucursal.ModalidadCaja` (propia o heredada), con la efectiva en cada respuesta. Cambiarla, desactivar o dar de baja una sucursal con caja abierta responde 409. `POR_USUARIO` existía en el modelo pero la API la rechazaba; la habilitó SPEC-CAJA-002 (arriba).
- **Una sesión por sucursal, con responsable:** la sucursal es obligatoria al abrir y cerrar; la caja guarda la modalidad con la que se abrió; un usuario puede tener una caja abierta en cada sucursal (CAJA-4 por sucursal). Las ventas, compras, NC, ND, cobros, gastos y pagos de cuenta corriente resuelven la caja dentro de su transacción, con locks de Postgres en un orden único (`caja-config` → autorización → sucursal) y `lock_timeout` de 5 s: un conflicto responde 409 `CONCURRENCIA` sin cambios parciales.
- **Permisos releídos de la base:** el nuevo módulo `caja_supervision` (consulta y cierre excepcional) no se asigna a ningún rol por migración; ADMINISTRADOR y SUPERADMIN supervisan su comercio. Revocar un usuario o un rol se serializa con las escrituras de caja. `GET`/`PATCH /api/caja` y `GET /api/cajas` ya no piden permiso en `getAuthContext`: autorizan por capacidades. Corregido de paso: el listado de cajas caía a las cajas sin sucursal cuando faltaba acceso, y `GET/PUT /api/configuracion` respondían 500 sin permiso (ahora 403).
- **Cierre con arqueo:** efectivo esperado, contado, diferencia y motivo (obligatorio si hay diferencia, también en `TURNO_UNICO`), cierre ordinario (solo el responsable) o excepcional (supervisión, con motivo), terminal y atómico. Los cobros pendientes **de la sucursal** bloquean el cierre ordinario (`COBROS_PENDIENTES`; antes contaba los de todo el comercio); el excepcional los exceptúa sin tocarlos y los informa. Los pagos con asociación inconsistente bloquean los dos (`INTEGRIDAD_FINANCIERA_INCONSISTENTE`).
- **Resumen por usuario y medio sobre `FormaPago`:** sin el límite de 50 movimientos, sin doble conteo y con la cuenta corriente aparte (no es dinero). Se guarda como snapshot v1 al cerrar y lo usan la pantalla, el historial, el reporte imprimible y el correo; las cajas cerradas antes quedan marcadas como legacy, sin arqueo reconstruido. Los gastos nuevos guardan su autor. `resumenDia` contaba el día en hora Argentina (se retiró después, en SPEC-CAJA-002) y `fechaHasta` de `/api/cajas` incluye el día completo.
- **Reglas de plata:** un gasto o un pago a proveedor con cuenta corriente se rechaza (400), igual que cobrar una deuda con cuenta corriente; los medios válidos son 1 a 5. La pantalla de gastos ya no ofrece Cuenta Corriente. La venta diferida ("Separar venta y cobro") exige `ventas:set` y no `caja:set`. En el contado del cierre el punto es separador de miles ("6.000" = seis mil). Se perdió el aviso "tu caja está abierta en otra sucursal": ahora responde "No hay una caja abierta en esta sucursal".
- **Pantallas:** selector de modalidad en Configuración › Ventas › Caja y pagos, "Usar la del comercio" o propia en Sucursales, ayuda por nivel de supervisión en Roles, estado de la sesión y arqueo en Caja actual, y en el cierre el punto separa miles ("6.000" = seis mil).
- **Pruebas:** `pnpm test` 3778 (más 32 salteados que solo corren contra PostgreSQL con `CAJA_DB_TESTS=1`); concurrencia real en PostgreSQL 32/32; E2E completa (login + fases 1–13, un worker) 153 pasaron y 1 salteado. Riesgo observado: con latencia remota a la base una venta puede tardar varios segundos reteniendo el lock de la sucursal y una segunda operación puede vencer los 5 s (ver [ROADMAP](ROADMAP.md)).

### Ventas y compras en el núcleo, con la caja de la sucursal (09/12/2026)
Spec [SPEC-VENT-001](../Specs/portal-proveedores/orquestacion-venta-compra/spec.md), la primera del Portal de Proveedores.
- **Núcleo:** `crearVenta()` (`src/lib/ventas/`) y `crearCompra()` (`src/lib/compras/`) concentran las reglas que estaban en las rutas, con sucursal explícita y el gancho `alConfirmar(tx, comprobante)` para que el portal sume efectos en la misma transacción. Las rutas de ventas y compras quedaron como capas finas, cubiertas antes por tests de caracterización.
- **Sucursal del selector:** ventas, compras, cobros de cuenta corriente, pagos a proveedores, NC, ND y cobros diferidos usan la sucursal del header `x-sucursal-id` (o la predeterminada del usuario). El pago a proveedores dejó de leer la sesión de Supabase.
- **Caja de la sucursal:** `buscarCajaAbierta()` (`src/lib/caja/`; se retiró en SPEC-CAJA-002, hoy lo hace `exigirCajaParaEscritura()`) da la caja de cada operación. Con la caja abierta en otra sucursal, la operación se rechaza diciendo en cuál; antes podía entrar en la caja de otra sucursal. Abrir caja con otra abierta en cualquier sucursal responde 400 "Ya tenés una caja abierta en …".
- Correcciones de paso: el cobro en cuenta corriente desde la venta recibía caja y sucursal invertidas; una venta sin sucursal respondía 500.
- Tests: unos 600 nuevos entre caracterización, núcleo, helper y rutas.

### Correcciones de la auditoría correctiva (09/12/2026)
Spec [SPEC-COR-001](../Specs/correcciones-auditoria/spec.md), a partir de la [auditoría correctiva](Propuestas-Bugs/AUDITORIA-CORRECTIVA-PUNTOX.md) verificada contra el código.
- **ARCA (FIS-01/02/03):** un error de red o timeout al pedir el CAE deja la factura **PENDIENTE** (antes, RECHAZADA, y el reintento emitía otro número). La recuperación del CAE compara importe, tipo y número de documento, y si la consulta a ARCA falla no reemite. El reproceso masivo ya no borra la factura antes de autorizar ni borra facturas de otros comprobantes ante un conflicto de número; no cambia fecha ni tipo de una factura PENDIENTE. Los dos reprocesos usan la sucursal del comprobante (antes, la del primer usuario del comercio).
- **Multi-comercio (SEC-01/02/03/04/05):** pagos a proveedores, pagos de cuenta corriente, ventas y notificaciones validan que proveedor, cliente, tarjeta, cheque y usuario sean del comercio. La deuda de cuenta corriente de una venta va siempre al cliente de la venta.
- **Acceso (SEC-12/13/15):** un empleado no opera en una sucursal dada de baja; guardar las preferencias de venta exige `configuracion:set`; abrir caja con una sucursal sin acceso responde 403 (antes abría una caja sin sucursal).
- **Dinero y caja (COB-01/03, CAJ-01/02, GAS-01/02, NUM-01):** confirmar un cobro, cerrar la caja y borrar o editar un gasto reclaman el registro con una escritura condicional (409 si otro pedido llegó antes). Abrir caja y numerar comprobantes toman un lock de Postgres (`pg_advisory_xact_lock`, `src/lib/db/lock.ts`). Los gastos mueven `DetalleCaja` y suman en la caja todos los pagos de un mismo medio (antes contaba solo el último). El listado de cobros devuelve el `ClienteId` correcto.
- **Stock (INV-01/02):** dentro de la transacción de la venta, un artículo sin stock negativo se descuenta solo si alcanza ("Stock insuficiente para …"). Editar un producto y "Sumar stock" aplican la diferencia con `StockAnterior` en lugar de pisar el stock.
- **Precios (PRE-01/02/03):** `ceil_99` redondea siempre hacia arriba (1299,10 → 1399), compartido entre la ruta y la vista previa (`src/lib/precios/redondeo.ts`); sobre listas se omiten los artículos sin costo, y la pantalla aclara que se ajusta el % de ganancia.
- **Notas de crédito y Storage (NC-01, STO-01/02):** lo ya acreditado de un artículo repetido se descuenta primero del renglón más caro; las fotos viejas de productos y empleados se borran después de guardar en la base.
- Tests: unos 330 nuevos. Fuera de esta spec (ver ROADMAP): límite y saldo de cuenta corriente, caja por sucursal, revocación de permisos y sesión, y la serialización entre emisiones fiscales simultáneas.

### Documentación: `docs/` reordenada por tipo de documento (05/12/2026)
- Cuatro lugares según lo que busca quien lee: **referencia** en la raíz de `docs/` (estado, roadmap, arquitectura, API, seguridad, tests), **`modules/`** (cómo funciona cada módulo), **`guias/`** (patrones transversales) y **`negocio/`** (investigación del rubro, impuestos y ejemplos). Las specs viven solo en `Specs/`.
- A `modules/` se sumaron productos, sucursales, notificaciones y planes (antes en `productos/`, `multi-sucursal/`, `features/` y `saas/`). A `guias/` pasaron los documentos vigentes de `ui/` y `optimizaciones/`, la optimización de imágenes y la guía de SEO. A `negocio/` pasaron Ingresos Brutos y los dos documentos del Portal de Proveedores (investigación y ejemplos).
- 11 documentos revisados contra el código pasaron a [archivo/](archivo/README.md), cada uno con su motivo: bitácoras de optimización y de UI, una guía de peticiones que contradecía `queryDefaults.ts`, el formato de modales viejo y las specs ya implementadas de Notas de Crédito y pestañas de ventas. Las reglas de `CbtesAsoc` de las Notas de Crédito pasaron a [modules/facturacion-afip.md](modules/facturacion-afip.md).
- Se borraron las carpetas `features/`, `fiscal/`, `optimizaciones/`, `productos/`, `saas/`, `multi-sucursal/` y `ui/`. Links actualizados en `AGENTS.md`, `docs/`, `Specs/` y los comentarios `@see` de `GenericCrud`, `GenericTable` y `useGenericApi`; 0 links rotos.

### E2E: se borran los tests sueltos del usuario legacy (05/12/2026)
- Se borraron los 14 archivos de E2E anteriores a las fases (`e2e/{analiticas,caja,clientes,configuracion,dashboard,empleados,navegacion,productos,sucursales,ventas}/` y `e2e/auth/login-dashboard.spec.ts`, `login-ventas.spec.ts`), unos 37 tests. Entraban con el usuario `E2E_USER` (`e2euser`), que ya no existe en la base de desarrollo, así que fallaban todos en el login. Las 14 fases de `e2e/journey/` cubren lo mismo con el comercio de prueba.
- Se sacaron el fixture `authenticatedPage`, `loginAsUser` y las credenciales `E2E_USER` / `E2E_PASSWORD` (`e2e/fixtures/`, `.env.e2e.example`). Cierra el ítem "E2E sueltos" del ROADMAP.

### PWA: cartel para instalar la app en el login y el dashboard (05/12/2026)
Spec [SPEC-PWA-001](../Specs/instalar-app-pwa/spec.md).
- **Cartel de instalación** en `/signin` y `/dashboard` (`src/components/pwa/InstalarAppAviso.tsx`): "Instalá PuntoX en este dispositivo" con **Instalar** y **No, gracias** en Chrome, Edge y similares, y las instrucciones "Agregá PuntoX a tu pantalla de inicio" en Safari de iPhone y iPad. No es un modal: tarjeta compacta que no tapa ni bloquea nada y no toma el foco. Aparece 3 s después de cargar, tanto en el login como en el dashboard. Va siempre arriba, en celular y en computadora (desde `md`, en la esquina superior derecha; en el dashboard, debajo del encabezado), así no tapa el formulario ni los botones. Entra con un deslizamiento suave de arriba hacia abajo y respeta `prefers-reduced-motion`.
- **Cuándo no aparece** — si se abre como app instalada (`display-mode` o `navigator.standalone`), si el usuario ya respondió, en Firefox, en Safari de Mac y en los navegadores dentro de otras apps. "No, gracias", la cruz o cancelar el diálogo del navegador guardan "rechazada" y no vuelve nunca en ese navegador; aceptar o el evento `appinstalled` guardan "instalada". La respuesta queda en el `localStorage` (`puntox_pwa_instalacion`), no en la base.
- **Captura temprana del evento** — un script mínimo en el `<head>` del layout raíz (`src/lib/pwa/capturaTemprana.ts`) escucha `beforeinstallprompt` desde el arranque, lo guarda y evita la barrita propia de Chrome en todas las pantallas; el hook `useInstalacionPwa` lo usa cuando el usuario llega al login o al dashboard. La decisión de mostrar es lógica pura en `src/lib/pwa/{instalacion,plataforma}.ts`.
- **Manifest** (`public/manifest.json`): se agregó `id: "/"`, `start_url` pasó de `/` (la landing) a `/dashboard` (con sesión abre el panel; sin sesión, el login) y se sacó `orientation`, así la app instalada gira con el dispositivo. Sin service worker ni modo sin conexión: confirmado en Android y en la computadora, donde instala igual sin él.
- E2E nuevo `e2e/pwa/cartel-instalar.spec.ts` (5 casos, sin sesión, con `beforeinstallprompt` simulado): aparece, "No, gracias" lo cierra y no vuelve al recargar, "Instalar" con `accepted` deja "instalada", el login sigue usable con el cartel visible y el cartel queda arriba del botón "Iniciar sesión".
- Tests: 143 nuevos entre manifest, `capturaTemprana`, `instalacion`, `plataforma`, `useInstalacionPwa` y `InstalarAppAviso`. Suite: 1786/1786 en 219 archivos.
- Probado por el usuario en el punto de control: instala en Android y en la computadora y la app abre en el login o, con sesión, en el dashboard. Pendiente: probar en Safari de iPhone.

### Comprobantes: link para compartir y factura A4 en PDF (03/12/2026)
Spec [SPEC-COMP-002](../Specs/link-compartir-comprobante/spec.md).
- **Botón "Compartir"** en el detalle del comprobante, junto a "Reimprimir", con tres opciones: **WhatsApp** (`wa.me` con el teléfono del cliente si lo tiene y el mensaje "Hola {nombre}, te compartimos tu Factura B 0001-00000123 de {comercio}: {link}"), **Copiar link** y **Anular link** (con confirmación, solo si ya hay uno). Aparece si el usuario tiene `ventas:set` y el comprobante se puede compartir (`src/lib/comprobantes/compartible.ts`): facturas A, B y C, notas, presupuestos y remitos; una factura o nota que pasó por ARCA, solo con CAE (`CompartirComprobante.tsx`, `src/lib/utils/whatsapp.ts`).
- **Barra de última venta** en la pantalla de venta: después de cobrar muestra el comprobante con "Reimprimir" (antes no había forma de volver a imprimir el ticket de la venta) y "Compartir". Se va al cargar el primer artículo de la venta siguiente o con la cruz; no aparece en modo diferido. El buscador de clientes de la venta ahora trae el teléfono.
- **Un link por comprobante** — tabla `EnlaceComprobante` (migración `20261203180000_enlace_comprobante`): código aleatorio de 22 caracteres (`crypto.randomBytes(16)`, nunca el Id ni el número), sin vencimiento; compartir de nuevo devuelve el mismo; anulado deja de andar y el siguiente es otro (`src/lib/comprobantes/enlaces.ts`). API `/api/comprobantes/enlace` (GET `ventas:get`; POST y DELETE `ventas:set`).
- **Página pública `/c/<código>`** sin sesión ni menú, `noindex`, pensada para celular: comercio, tipo y número, fecha, cliente, total, estado de ARCA y "Descargar PDF". Cuenta las aperturas (no los prefetch). Un link inexistente o anulado muestra "Este link no está disponible" con 404, sin distinguir.
- **Factura A4 en PDF** generada al vuelo en el servidor con `@react-pdf/renderer` y `qrcode` (`src/lib/comprobantes/pdf/FacturaA4.tsx`): letra y código, emisor y receptor de la foto de impresión, condición de venta, renglones, totales (en la A, neto e IVA por alícuota de `FacturaElectronicaIva`, lo mismo que se informó a ARCA), CAE y QR, leyendas y pie; presupuestos y remitos con "X" y "Documento no válido como factura". El logo solo se baja del Storage de Supabase del proyecto (2 MB, 3 s). Ruta pública `/api/publico/comprobantes/[token]/pdf`; con 30 renglones tarda ~140 ms y pesa 16 KB.
- **Límite por IP** para la página y el PDF: 30 pedidos por minuto (`LIMITES_PUBLICO.comprobante` en `rateLimit.ts`).
- **Fecha del comprobante en hora Argentina** — el QR del ticket usaba el día en que se imprimía (una reimpresión en otro día llevaba otra fecha) y a ARCA se le informaba el día en UTC (una factura de entre las 21 y las 24 salía con el día siguiente). Ahora `diaComprobante()` es la única fuente del día para el `CbteFch`, el QR del ticket y el del PDF (`src/lib/comprobantes/{fechaComprobante,qrArca}.ts`); al corregir la fecha de una factura rechazada se guarda al mediodía de Argentina.
- E2E: la fase 8 comparte la factura, abre el link en un navegador sin sesión y descarga el PDF.
- Tests: 485 nuevos entre las 10 tareas: los módulos de `src/lib/comprobantes` (`fechaComprobante`, `qrArca`, `enlaces`, `compartible`, `representacion`, `discriminacionIva`), el PDF (92), las dos rutas de la API, la página pública y el proxy, `whatsapp.test.ts` (13), `CompartirComprobante.test.tsx` (27), `VentaFooter.ultimaVenta.test.tsx` (12) y casos sumados al detalle, al buscador de clientes y a `permisos-rutas.test.ts`. Suite: 1643/1643 en 213 archivos.

### Comprobantes: foto de los datos de impresión (03/12/2026)
Spec [SPEC-COMP-001](../Specs/datos-impresion-comprobante/spec.md), la primera hecha con SDD en la carpeta [Specs/](../Specs/README.md) y el equipo de agentes.
- **Foto al emitir** — cada comprobante de venta guarda en `Comprobante.DatosImpresion` (JSON, versión 1) lo que se imprime y no está en los renglones: comercio, sucursal, cliente, leyenda fiscal y pie. Se toma en la misma transacción en facturas, presupuestos, remitos, notas de crédito y débito y movimientos de cuenta corriente; si falla, la venta no se guarda (`src/lib/comprobantes/datosImpresion.ts`). Migración `20261203120000_datos_impresion`.
- **Foto al autorizar** — cuando ARCA da el CAE (también si se recupera uno que no había llegado a guardarse) se vuelve a tomar, para que lo impreso coincida con lo autorizado; con CAE ya no cambia. Si falla, el CAE se guarda igual.
- **La reimpresión sale igual que el original** — el ticket de la venta, el del cobro en Caja › Cobros y la reimpresión desde el detalle usan la foto: `POST` y `GET ?id=` de `/api/comprobantes` y `POST /api/cobros/[id]` devuelven `datosImpresion`, con `origen` `EMISION` (foto guardada) o `ACTUAL` (comprobantes anteriores, armados con los datos de hoy). De paso se corrigió que la reimpresión imprimía un pie fijo en vez del configurado y que los presupuestos y remitos se reimprimían como Consumidor Final. El CUIT del QR de ARCA también sale de la foto.
- `src/lib/comprobantes/leyendaFiscal.ts` pasó a `datosImpresion.ts`: las respuestas ya no traen el campo suelto `leyendaFiscal`, la leyenda va dentro de `datosImpresion`.
- **Leyenda de la Ley 27.618 al final del ticket** — pedido del usuario: pasa a ser lo último del ticket (debajo del QR, si lo hay) en letra de 8 px, en vez de ir entre las formas de pago y el CAE.
- Tests: 177 nuevos — `datosImpresion.test.ts` (57), `comprobantes.test.ts` (+47, la foto en cada tipo), `facturacion.service.test.ts` (+12), `comprobantes/route.test.ts` (+14), `cobros/[id]/route.test.ts` (+7), `TicketImpresion.test.tsx` (25), `ComprobanteDetalleScreen.test.tsx` (9), `VentaFooter.datosImpresion.test.tsx` (3) y `CobrarModal.test.tsx` (3); se fueron los 4 de `leyendaFiscal.test.ts`. Suite: 1158/1158 en 196 archivos.

### Facturación: probado en homologación de ARCA (03/12/2026)
Autorizados con CAE en homologación, en un comercio Responsable Inscripto:
- Factura A a un monotributista, con la leyenda de la Ley 27.618 (confirma los códigos de condición IVA corregidos el 02/12/2026).
- Factura A a un Responsable Inscripto, sin la leyenda.
- Factura B a consumidor final.
- Factura A y Factura B con descuento global.
- Factura del modo "puesto de caja separado" cobrada en Caja › Cobros.

### Ventas: Factura A sin CUIT y stock según el tipo de comprobante (03/12/2026)
- **Factura A sin CUIT** — se guardaba y quedaba sin CAE hasta corregir el cliente y reprocesarla desde Caja. Ahora `POST /api/comprobantes` no la guarda si el cliente no es Responsable Inscripto o monotributista, o si no tiene un CUIT válido en "DNI / CUIT", y el mensaje dice qué falta (`errorClienteFacturaA` en `src/lib/comprobantes/reglasVenta.ts`).
- **Stock según el tipo de comprobante** — al renumerar los tipos (antes 1 Factura, 2 Presupuesto, 3 Remito), la Factura B quedó siguiendo también la opción "Presupuesto descuenta stock" y la C la de "Remito descuenta stock": con la opción de facturas apagada, una B o una C podían descontar stock igual. Ahora las tres facturas siguen solo la opción de facturas (`comprobanteDescuentaStock`). Además, si el comprobante no descuenta stock, ya no se controla que alcance (un presupuesto que no descuenta no se bloquea por falta de stock).
- Tests: `reglasVenta.test.ts` (6) y 4 casos más en `comprobantes/route.test.ts`.

### Ventas: la Factura A no aparecía para clientes monotributistas (03/12/2026)
Encontrado al probar en homologación. El selector de comprobante decide la letra con la condición IVA del cliente, pero el buscador de clientes de la venta no la traía: `GET /api/ventas/clientes` no la devolvía y `ClienteSearch` no la pasaba. Todos los clientes quedaban como Consumidor Final y solo se ofrecía la Factura B (o la C). Ahora la API devuelve `condicionIvaId` y el cliente elegido la lleva. Tests: `ClienteSearch.test.tsx` (2) y un caso más en `ventas/clientes/route.test.ts`.

### Facturación: Factura A a monotributistas y condición IVA del receptor (02/12/2026)
Encontrado en la investigación del Portal de Proveedores ([negocio/portal-proveedores-investigacion.md](negocio/portal-proveedores-investigacion.md), G1).
- **Condición IVA del receptor con los códigos de ARCA** (RG 5616/2024) — `CONDICION_IVA_AFIP` tenía los códigos corridos: a un monotributista se lo informaba como 4 (exento), a un exento como 5 (consumidor final), a un consumidor final como 6 (monotributo) y "No Responsable" como 3, que no existe. Ahora siguen la tabla oficial de ARCA "Tipos de responsables" (06/02/2025): 1 RI, 4 exento, 5 consumidor final, 6 monotributo, 13 monotributista social, 15 IVA no alcanzado (para "No Responsable"), 16 monotributo promovido (`condicionIvaAfipDesdeDescripcion` en `src/lib/constants/afip.ts`). Con la letra cruzada, ARCA rechaza el CAE.
- **Factura A a monotributistas** (RG 5003/2021) — un comercio Responsable Inscripto le hacía Factura B a un monotributista. Ahora: RI a RI o monotributista → A; RI a cualquier otro → B; emisor monotributista o exento → C (`letraFacturaLocal`). El selector de la venta corrige solo la letra al cambiar de cliente.
- **Leyenda de la Ley 27.618** en el ticket de los comprobantes A a monotributistas (factura y notas), al vender, al cobrar y al reimprimir (`src/lib/comprobantes/leyendaFiscal.ts`).
- **Validación antes de pedir el CAE**: si la letra no corresponde a la condición del cliente, no se envía a ARCA y el mensaje dice qué comprobante corresponde (antes, error 10243 de ARCA).
- Tests: `afip.test.ts`, `facturacion.service.test.ts`, `leyendaFiscal.test.ts`, `ComprobanteSelector.test.tsx` (23 nuevos). Falta probarlo en homologación.

### Correcciones encontradas al revisar la documentación (02/12/2026)
- **Facturas del "puesto de caja separado" sin CAE** — con ese modo, las facturas A/B/C se emiten en el mostrador sin cobrar y no se enviaban a ARCA ni al emitirlas ni al cobrarlas en Caja › Cobros: quedaban sin CAE salvo un reproceso manual. Ahora `POST /api/cobros/[id]` las autoriza al cobrarlas, con el punto de venta de la sucursal donde se emitieron (o la de la caja si no tiene). Si ARCA rechaza o no responde, el cobro queda hecho, el ticket sale sin QR y avisa para reintentar desde Caja. El ticket del cobro lleva CAE, número de ARCA y QR. Tests nuevos: `src/app/api/cobros/[id]/route.test.ts` (8).
- **Calificación inventada en la landing** — se quitó el `aggregateRating` (4,8 / 127) del JSON-LD de `src/app/page.tsx`: no había reseñas reales y Google penaliza los datos estructurados falsos.
- **Cobros en la caja de otra sucursal** — `POST /api/cobros/[id]` tomaba **cualquier** caja abierta del comercio: con varias sucursales, el cobro (y su movimiento de dinero) podía entrar en la caja de otra sucursal. Ahora usa la caja abierta por el propio usuario en la sucursal activa (la misma regla que gastos) y rechaza las facturas emitidas en otra sucursal. Además, `GET /api/cobros` (lista y contador del menú) muestra solo las facturas pendientes de la sucursal activa (antes, las de todas). Tests nuevos: `src/app/api/cobros/route.test.ts` (4) y 5 casos más en `cobros/[id]`.

### Documentación (02/12/2026)
- Documentación reorganizada: `ESTADO_ACTUAL`, `ARCHITECTURE` y `SECURITY` reescritos contra el código; nuevo inventario de la API ([API.md](API.md)); `ROADMAP` solo con pendientes; documentos obsoletos a [archivo/](archivo/README.md).
- Verificación completa: 932/932 tests unitarios, E2E fases 0–13 con 152 en verde y 1 salteado, `tsc` y ESLint sin errores.

### Correcciones encontradas por las fases E2E 11–13 (01/12/2026)
- **Analíticas, Dashboard y resumen diario con los mismos números** — una sola definición de ventas netas (`src/lib/analiticas/ventas.ts`): ventas + ND − NC, sin volver a restar el descuento, sin compras ni cobros de cuenta corriente. Corrige Ingresos Netos, IVA Facturado, Margen, medios de pago, "Ventas del día" y el resumen diario (contaba dos veces las ventas a cuenta corriente). Días y meses en hora Argentina (antes, después de las 21 h las ventas caían en el día siguiente).
- **Filtro por sucursal en Analíticas** — selector "Sucursal" (con "Todas"); un administrador elige cualquiera del comercio y un empleado las asignadas. Se aplica a KPIs, gráficos y datos complementarios (`?sucursal=<Id>`, `src/lib/analiticas/filtroSucursal.ts`).
- **Dashboard: alertas de stock y tarjetas de ARCA** — la tarjeta "Alertas" abre la lista de inventario crítico. "Pendientes" y "Rechazadas" cuentan facturas, NC y ND de la sucursal sin autorizar o con error de ARCA en los últimos 5 días y llevan a Caja; "Estado" muestra la configuración de la facturación electrónica (`/api/dashboard/arca`). "Gastos del día" y "Neto del día" usan los gastos de todas las cajas del día.
- **Sucursales: acciones e inactivas** — la tabla tiene Ver, Editar y Activar/Desactivar; "Mostrar inactivos" permite reactivarlas. Una sucursal inactiva no cuenta para el límite del plan (reactivarla sí); no se puede desactivar la principal ni una con la caja abierta (`src/lib/sucursal/nombreDuplicado.ts`).
- **Marcas, rubros y unidades sin nombres repetidos** — alta, edición y reactivación rechazan el nombre de otro registro activo (sin distinguir mayúsculas, acentos ni espacios); si coincide con uno desactivado, sugiere reactivarlo. Los errores se ven también al crearlos desde Productos y Combos (antes "[object Object]"). `src/lib/catalogos/descripcionRepetida.ts`.
- **Perfil del negocio sin guardados a medias** — nombre y dominio del comercio se guardan en la misma transacción que la configuración (`PUT /api/configuracion` con `tenant`). El logo se sube después y, si falla, avisa que los datos sí se guardaron.
- **Auditoría de empleados eliminados** — se auditaba apuntando al empleado ya borrado y la clave foránea rechazaba el registro; ahora queda con nombre, mail e ids en el detalle.
- **Método de pago al quitar un pago** — en Ventas y Compras, quitar el único pago dejaba el selector en "Tarjeta"; ahora vuelve al método del pago quitado.
- Fase 2 de E2E independiente de los datos de corridas anteriores.

---

## Noviembre 2026

### Ventas y facturación
- **Notas de Débito A/B/C con ARCA** (30/11) — botón en el detalle de una factura ya cobrada (y autorizada, si el comercio usa ARCA). Importe libre con concepto, alícuota (21 / 10,5 / 27; la C no discrimina) y forma de cobro (cuenta corriente, efectivo o transferencia). Va a ARCA con la factura asociada (códigos 2/7/12); suma a la caja y a la cuenta corriente; no mueve stock. Tipo local `NOTA_DEBITO = 10`, tabla `Comprobante_NotaDebito`, renglones sin artículo (`DetalleComprobante.ArticuloId` opcional), migración `20261130120000_nota_debito`.
- **Nota de Crédito desde la factura** (30/11) — se quitó del punto de venta (la factura se indicaba solo por número y podía asociarse a otra). Ahora desde el detalle de la factura: productos y cantidades a devolver con los precios, descuento y letra de la factura, sin superar lo facturado (`POST /api/comprobantes/nota-credito`, `src/lib/comprobantes/notaCredito.ts`).
- **Ticket de NC y ND** con letra y con el número que autorizó ARCA (antes el interno); QR con el código correcto.
- **CUIT de clientes** (30/11) — DNI (7-8 dígitos) o CUIT (11, con dígito verificador), guardado solo con números (`src/lib/validations/documento.ts`, migración `20261130180000_documento_cuit`). Un comprobante A sin CUIT no se envía a ARCA y avisa.
- **ARCA con descuento global (A/B)** (30/11) — neto e IVA se calculan con el descuento y cierran al centavo con el total (verificado con tests; falta probarlo en homologación).
- **Mismo producto en dos renglones** (30/11) — en Ventas y Compras fallaba al guardar con precio especial (`código*precio`) o con "unificar renglones" desactivado.
- **Código de barras único** (30/11) entre productos activos del comercio (`src/lib/productos/codigos.ts`).

### Caja, clientes y proveedores
- **Cierre de caja con monto obligatorio** (30/11) — hay que escribir el efectivo contado (0 si no quedó); antes un campo vacío cerraba como $0.
- **Aviso de gasto o compra mayor al efectivo en caja** (30/11 y 01/12) — informa y deja confirmar.
- **Conceptos de gasto sin repetir** (30/11).
- **Edición de clientes y proveedores** (30/11) — la pantalla de edición mostraba el primer registro de la lista (la API ignoraba `?Id=`); en clientes además no cargaba condición de IVA, ubicación ni cuenta corriente.
- **CUIT de proveedores** (30/11) — 11 dígitos con dígito verificador; los ya cargados no cambian hasta editarlos.

### Seguridad
- **Incidente del 26/11** — `.env` con credenciales en el repo público: credenciales rotadas, `.env` fuera del repo, base revisada (detalle en [SECURITY.md](SECURITY.md#3-incidente-del-26112026)).
- **Eliminada `POST /api/auth/register`** (26/11): era pública y permitía crear un empleado confirmado en cualquier comercio. Registro público de Supabase desactivado.
- **Límites de pedidos en `/api/auth`** (26/11) — login 20/min por IP y 10/15 min por usuario; recuperar contraseña 5/h por IP y 3/h por usuario (`src/lib/rateLimit.ts`, tabla `RateLimit`). Respuesta 429 con `Retry-After`.
- **Login del lado del servidor** (27/11, `POST /api/auth/login`) — el bloqueo por intentos se aplica de verdad y el email no sale del servidor. Se eliminaron `get-email-by-username` y `registrar-intento-fallido`. IP real a Supabase con `Sb-Forwarded-For`.
- **Revisión de permisos de toda la API** (27/11) — un administrador podía cambiar un rol a tipo SUPERADMIN (crítico; nadie lo usó); `x-sucursal-id` sin validar para administradores; tasas de IVA editables por cualquier comercio; venta, cobro y empleado aceptaban ids de otro comercio (`src/lib/tenant/pertenencia.ts`); permisos faltantes en ARCA, onboarding y nombre del comercio. Eliminados `POST /api/auditoria-empleados` y `/api/test`. Test: `src/app/api/permisos-rutas.test.ts`.
- **`/api/admin/*` solo para superadmin** (27/11), incluidas `configuracion/perfil` y `preferencias-venta`, que tomaban el comercio de `user_metadata`.
- **Dueño del comercio** (27/11) — `Tenant.UsuarioDuenoId` (migración `20261127200000_tenant_dueno`); otros administradores no pueden bloquearlo, editarlo ni eliminarlo. Insignia "Dueño" y transferencia de propiedad solo por el superadmin (`TRANSFERIR_PROPIEDAD`).
- **Límite de pedidos en las APIs con sesión** (30/11) — escrituras 120/min por usuario; invitaciones 20/h por comercio; fotos 30/min; ARCA 30/min y reproceso en lote 5 cada 5 min.
- **Sesiones**: cerrar sesión solo cierra el dispositivo actual; aviso de dispositivo nuevo en los otros; interruptor "Alertar nuevo dispositivo" de vuelta en Configuración › Seguridad; `cerrar-otras` ya no cierra la propia si no la identifica (409).
- `console.log` de ARCA eliminados (volcaban datos del cliente).

### Emails y notificaciones
- **Plantillas de Supabase Auth en castellano** (25/11) y dominio `mail.puntox.com.ar` en Resend como SMTP ([email-templates/](email-templates/README.md)).
- **Recuperar contraseña** (25/11) — `/recuperar-contrasena` → email → `/auth/confirm` → `/restablecer-contrasena` (pide 2FA y cierra todas las sesiones).
- **Invitación de empleados por email** (26/11) con "Reenviar invitación"; **alta de comercio por invitación** (27/11).
- **Resumen diario por email** a las 07:00 con el día anterior completo, stock bajo, clientes sobre su límite y cajas con diferencia; **email al cerrar caja** con el arqueo (26/11, interruptor `NotificacionesCierreCaja`).
- **Notificaciones de seguridad** in-app (27/11): dispositivo nuevo, cuenta bloqueada, contraseña cambiada por un admin, 2FA activado o desactivado.
- **Aviso de límite de plan alcanzado** (27/11) a los administradores.

### Suscripción, planes y superadmin
- **Avisos de vencimiento** (26/11) — email, notificación y banner a 7 días, 1 día y al vencer, con botón "Renovar por WhatsApp".
- **Gracia y bloqueo** (27/11) — 7 días de gracia; al día 8 bloqueo total (API 403, login rechazado, `/suscripcion-vencida`). Desactivar a mano también bloquea. Renovar suma 30 días.
- **Planes Básico / Intermedio / Pro** (27/11) — límites como campos validados en `/admin/planes`; ARCA en todos; Premium renombrado a Pro. Prueba manual del bloqueo (30/11) y botón "Nuevo" con candado al llegar al límite.
- **Reset de tienda** (27/11) — solo superadmin, confirmando con el nombre del comercio; borra movimientos y deja el stock en cero; conserva catálogo, clientes, proveedores, empleados y configuración (`src/lib/tenant/reset.ts`).
- Panel del superadmin con el mismo aspecto que el de tiendas; cambiar la contraseña de un usuario de otro comercio desde el panel.

### Landing y SEO (27/11)
- Imagen para compartir generada por código (`opengraph-image.tsx`, `twitter-image.tsx`); `robots.txt` y `sitemap.xml` públicos en el proxy (antes redirigían al login); sin rutas inexistentes en el sitemap; se borró `/pruebas`.

### Testing
- **Suite unitaria reparada** (25/11) — 596/596 (tests de API con el `handleError` real, suite colgada, errores de ESLint de 13 a 0). Destapó que un Administrador no podía cambiar contraseñas de otros empleados.
- **E2E fases 0 a 13** (30/11) — las 14 fases del viaje del usuario escritas y en verde; contraseñas fuera del código (`.env.e2e`).

---

## Octubre 2026

- Cambio de logo y paleta de colores en todo el sistema (sistema de diseño Kinetic Retail Ops, [DESIGN.md](../DESIGN.md)); spinner con el logo.
- Documentación organizada para trabajar con specs (SDD) y spec del Portal de Proveedores (sin código).
- Correcciones de paginación, actualización de precios y modales.

## Septiembre 2026

- Nuevo diseño del login y carga de autenticación unificada; rediseño de la barra y el hero de la landing.
- Build sin warnings de Prisma y HeroUI.

## Agosto 2026

- Fotos optimizadas a WebP en el navegador antes de subirlas.
- Cache compartido de fotos de productos por código de barras (`ImagenProductoCache`).
- Filtros en la URL para no perder la página filtrada al navegar; íconos de PWA.

## Julio 2026

- **Planes SaaS con límites** que bloquean sucursales, usuarios y artículos según el plan.
- Correcciones de Nota de Crédito con ARCA y del mensaje de certificados de homologación en producción.
- Usuarios únicos entre comercios; búsqueda de productos en ventas y compras; primeros tests de la lista de errores.

## Junio 2026

- **ARCA**: facturación electrónica, reproceso de comprobantes en lote y pantalla de detalle del comprobante.
- Panel del superadmin, planes y alta de comercio; onboarding inicial de la tienda.
- Combos separados de artículos; promociones por cantidad; módulo de caja con reportes.
- CRUD y pantallas de edición de clientes, proveedores, productos, empleados y roles; PWA y splash screen.

## Mayo 2026

- Primera integración con AFIP/ARCA; código de barras para artículos por peso y por unidad (balanza).
- Cobro diferido; unificar renglones al ingresar el mismo artículo en ventas y compras.
- Seguridad: bloqueo por intentos fallidos y dispositivos de confianza.
- Resumen diario como notificación; fotos de productos y empleados; migración de npm a pnpm.

## Abril 2026

- **2FA** con Google Authenticator, cierre remoto de sesiones y tarjetas de seguridad.
- Proveedores y compras; cuentas corrientes de proveedores.
- Listas de precios y actualización de precios por porcentaje; acciones masivas en ventas.
- Una única caja abierta y aviso si queda abierta para el turno siguiente; permisos por ruta.

## Marzo 2026

- Rediseño de colores, logo y páginas; UI de analíticas y configuración.

### Sesión: Acciones masivas, filtros, paginación y optimizaciones React Query

**Fecha:** Febrero 2026  
**Rama:** `Varela-features-v1`

#### Acciones masivas en tablas

- ✅ **Barra de selección** visible solo con 2+ filas seleccionadas
- ✅ **Dropdown "Más acciones"** con: Cambiar estado, Actualizar precios (productos), Editar campos comunes, Exportar seleccionados
- ✅ **Eliminar seleccionados** siempre visible con selección
- ✅ **Layout mobile** en 2 filas para que no se corte
- ✅ Aplicado a: ProductoCRUD, ClienteCRUD, MarcaCRUD, RubroCRUD, UnidadMedidaCRUD, UsuariosCRUD, AuditoriasCRUD

#### Filtro Bajo stock (server-side)

- ✅ **API productos:** `?bajoStock=true` filtra por `Stock <= StockMinimo` en BD
- ✅ Query raw para comparar Stock/StockMinimo (sucursal o global)
- ✅ Botón toggle junto a búsqueda; reset de página al activar/desactivar

#### Selector de filas y paginación

- ✅ **Filas: 10 ▼** a la izquierda del paginador
- ✅ Opciones: 10, 30, 50, 100, Todas
- ✅ Al cambiar límite, página se resetea a 1

#### Optimizaciones React Query

- ✅ **keepPreviousData** para evitar parpadeo al cambiar página/filtros
- ✅ **staleTime: 60s** para listados dinámicos (menos refetches)
- ✅ **queryKey completa:** `[queryKey, { search, page, limit, extraParams }]`
- ✅ **extraParams** en useGenericApi para filtros como `bajoStock`

#### Corrección bug checkboxes

- ✅ HeroUI envía `"all"` al seleccionar todos; ahora se expande a las keys reales
- ✅ Keys normalizadas a string para evitar fallos numéricos

#### Documentación

- ✅ `docs/ui/crud-tablas-genericas.md` - Guía de CRUD, tablas, acciones masivas y optimizaciones

#### Archivos modificados

- `src/components/shared/GenericTable.tsx`
- `src/components/shared/GenericCrud.tsx`
- `src/hooks/useGenericApi.ts`
- `src/lib/react-query/queryDefaults.ts`
- `src/app/api/productos/route.ts`
- `src/components/productos/ProductoCRUD.tsx`
- `src/components/clientes/ClienteCRUD.tsx`
- `src/components/marcas/MarcaCRUD.tsx`
- `src/components/rubros/RubroCRUD.tsx`
- `src/components/unidad-medida/UnidadMedidaCRUD.tsx`
- `src/components/empleados/UsuariosCRUD.tsx`
- `src/components/empleados/AuditoriasCRUD.tsx`

---

### Sesión: Unificación de formato CRUD y corrección de bugs

**Fecha:** Febrero 2026  
**Rama:** `Varela-features-v1`

#### Formato unificado en formularios CRUD

- ✅ **Estilo de modal tipo panel administrativo**
  - Aplicado a todos los formularios: Marca, Rubro, Unidad de Medida, Cliente, Producto, Usuario
  - Modal con bordes redondeados (`rounded-2xl`), sombra y borde `#e5e7eb`
  - Header con acento superior 3px `#67afc3` y fondo `#67afc3/5`
  - Footer con borde y fondo `#f8fafc`
  - Botón cerrar con hover `#67afc3/10`
  - Título 28px, subtexto "Completa la información..." en creación

- ✅ **Inputs unificados**
  - `inputClassNames` con borde `#e5e7eb`, focus `#67afc3` y ring suave
  - Aplicado en MarcaForm, RubroForm, UnidadMedidaForm, ClienteForm, UsuarioForm, ProductoForm

- ✅ **Botones consistentes**
  - Cancelar: variant light, hover gris `#f1f5f9`
  - Crear/Actualizar: fondo `#67afc3`, hover `#4a8d9e`, altura 11, bordes redondeados

- ✅ **Formularios con Accordion (Cliente, Usuario, Producto)**
  - Secciones colapsables con chips Completo/Pendiente
  - Íconos por sección (User, MapPin, CreditCard, FileText, Tags, DollarSign, Package, Settings)
  - Lógica de completitud en tiempo real
  - Paleta: `#67afc3`, `#90c472`, `#f59e0b`, `#e5e7eb`, `#0f172a`

- ✅ **Formularios simples (Marca, Rubro, Unidad de Medida)**
  - Mismo estilo de modal sin accordion (contenido lineal)

#### Mejoras en ProductoForm

- ✅ Consolidación de imports (`addToast` en import principal)
- ✅ Renombrado `fetchUnidadesv` → `fetchUnidadesMedida`
- ✅ Accordion con `className` en lugar de `classNames` (compatibilidad TypeScript/HeroUI)

#### API de productos

- ✅ **GET /api/productos/[id]**
  - Include ampliado: Marca, Rubro, UnidadMedida, Iva
  - Campo `SucursalNombre` en respuesta para formulario de edición

#### Correcciones de bugs

- ✅ **UsuariosCRUD – EsDefault**
  - Tipo `SucursalUsuario` creado con `{ Id, Nombre, EsDefault }`
  - `Usuario.sucursales` tipado correctamente según respuesta de API
  - UsuarioForm actualizado para usar `SucursalUsuario`

- ✅ **GenericTable – handlePrint**
  - `onPress={handlePrint}` → `onPress={() => handlePrint()}` para compatibilidad con `PressEvent` de HeroUI

- ✅ Eliminado `console.log` en ClienteForm
- ✅ Validación `producto.schema.ts`: `.min(1)` en MarcaId, RubroId, UnidadMedidaId, IvaId

#### Archivos modificados

- `src/components/marcas/MarcaForm.tsx`
- `src/components/rubros/RubroForm.tsx`
- `src/components/unidad-medida/UnidadMedidaForm.tsx`
- `src/components/clientes/ClienteForm.tsx`
- `src/components/empleados/UsuarioForm.tsx`
- `src/components/empleados/UsuariosCRUD.tsx`
- `src/components/productos/ProductoForm.tsx`
- `src/components/shared/GenericTable.tsx`
- `src/app/api/productos/[id]/route.ts`
- `src/lib/validations/producto.schema.ts`

---

## Enero 2026

### Sesión: Implementación de Login por Username y Mejoras en Configuración

**Fecha:** Enero 2026  
**Rama:** `agustin-v1`

#### Sistema de Autenticación por Username

- ✅ **Login por Nombre de Usuario**
  - Cambio completo del sistema de autenticación de email a username
  - Todos los usuarios (empleados, administradores y SuperAdmin) ahora inician sesión con username
  - Nuevo endpoint `/api/auth/get-email-by-username` para resolver username a email para Supabase Auth
  - Normalización automática de usernames (lowercase, sin espacios, caracteres especiales permitidos)

- ✅ **Emails Automáticos para Empleados**
  - Los empleados reciben emails automáticos generados: `username@puntox.com`
  - Función `generateInternalEmail()` para generar emails estándar
  - El campo `Persona.Mail` ahora es nullable para permitir emails internos

- ✅ **Eliminación de Invitación por Email**
  - Removida funcionalidad de "Enviar invitación por correo" en creación de empleados
  - Todos los usuarios se crean con `email_confirm: true` automáticamente
  - Simplificación del flujo de creación de usuarios

- ✅ **Mejoras en UI de Empleados**
  - Tabla de empleados ahora muestra "Usuario" en lugar de "Correo"
  - Búsqueda actualizada para incluir username
  - Removido botón de "Enviar email" de la tabla

#### Mejoras en Configuración

- ✅ **Validación de Campos Obligatorios**
  - Campos obligatorios claramente marcados en la UI con asteriscos rojos (*)
  - Descripción "Campo obligatorio" en campos requeridos
  - Validación mejorada en backend con mensajes de error descriptivos
  - Campos obligatorios: Razón Social, CUIT, Dirección, Localidad

- ✅ **Resolución Mejorada de TenantId**
  - Función `resolveTenantId()` mejorada para buscar tenantId en múltiples ubicaciones
  - Fallback a consulta en base de datos si no está en JWT metadata
  - Logging detallado para diagnóstico de problemas de autenticación
  - Mensajes de error más descriptivos cuando no se puede determinar el tenant

- ✅ **Protección de Rutas de Admin**
  - Layout `src/app/admin/layout.tsx` que protege todas las rutas `/admin/*`
  - Verificación de SuperAdmin en server actions
  - Removida ruta `/admin/tenants/new` de `publicPaths` en middleware

#### Correcciones de Permisos y JWT

- ✅ **Sincronización de Permisos en JWT**
  - Actualización automática de JWT después de crear tenant
  - Endpoint `/api/permisos` ahora siempre calcula permisos desde DB para usuarios regulares
  - Comparación y actualización en background si hay discrepancias
  - Corrección del mapeo de permisos para ruta `/empleados` (`empleados:admin`)

- ✅ **Corrección de Mapeo de Permisos**
  - Actualizado `routePermissions.ts` para mapear correctamente `/empleados` a `empleados:admin`
  - Soporte mejorado para permisos con formato `clave:accion`
  - Removidas verificaciones manuales redundantes en favor de `usePagePermission`

#### Archivos Modificados

- `src/components/auth/CredentialsForm.tsx` - Login por username
- `src/app/api/auth/get-email-by-username/route.ts` - Nuevo endpoint
- `src/lib/auth/generateInternalEmail.ts` - Nuevo helper
- `src/app/api/empleados/route.ts` - Emails automáticos, sin invitación
- `src/app/(dashboard)/empleados/page.tsx` - UI actualizada
- `src/components/empleados/EmpleadoCRUD.tsx` - Muestra username
- `src/app/actions/register-tenant.ts` - Soporte para username de admin
- `src/app/admin/tenants/new/page.tsx` - Campo username agregado
- `src/app/admin/layout.tsx` - Nuevo layout de protección
- `src/app/api/configuracion/route.ts` - Validación y resolución mejorada
- `src/app/(dashboard)/configuracion/page.tsx` - Campos obligatorios marcados
- `src/lib/permissions/routePermissions.ts` - Mapeo corregido
- `src/lib/auth/updateUserPermissions.ts` - Sincronización mejorada
- `prisma/schema.prisma` - `Persona.Mail` ahora nullable

#### Migraciones de Base de Datos

- `20260102215319_make_persona_mail_nullable` - Hace el campo Mail nullable en Persona

---

## Diciembre 2025

### Sesión 6: Implementación Completa del Módulo de Analíticas

**Fecha:** Diciembre 2025  
**Rama:** `agustin-V1`  
**Commit:** `8595f2e`

#### Nuevo Módulo de Analíticas

- ✅ **Dashboard Completo de Analíticas**
  - Página principal con tabs: Dashboard y Logs
  - Filtros por período (semanal/mensual), rango de fechas y agrupación
  - Integración con Recharts para gráficas interactivas
  - Polling automático para actualización en tiempo real

- ✅ **KPIs (Key Performance Indicators)**
  - Tarjetas de métricas con variación porcentual
  - KPIs implementados:
    - Ingresos netos del período
    - Descuentos aplicados
    - IVA facturado
    - Tickets vs. notas de crédito
    - Estado de caja
    - Margen de ganancia
    - Ticket promedio
    - Productos vendidos
    - Clientes activos
    - Eficiencia de caja
  - Comparación con período anterior
  - Formato de moneda con `Intl.NumberFormat`

- ✅ **Gráficas Implementadas**
  - **Gráfica de Ingresos**: Línea temporal de ingresos y descuentos
  - **Gráfica de Pagos**: Gráfico circular (pie) del mix de medios de pago
  - **Gráfica de Productos**: Barras horizontales de top 10 productos con colores por margen
  - Todas las gráficas manejan estados vacíos con mensajes informativos

- ✅ **Panel de Alertas**
  - Alertas de stock crítico (productos con stock <= stock mínimo)
  - Alertas de cobranzas vencidas (cuenta corriente)
  - Alertas de actividad del equipo (auditoría con severidad alta)
  - Alertas de cheques por vencer (próximos 7 días)
  - Alertas de cajas inactivas (sin actividad reciente)
  - Tablas detalladas para cada tipo de alerta
  - Cálculo de tiempo estimado de agotamiento de stock

- ✅ **Endpoints API Creados**
  - `GET /api/analiticas/kpis` - KPIs con comparación de períodos
  - `GET /api/analiticas/graficas` - Datos para gráficas (ingresos, pagos, productos, stock, cuenta-corriente, gastos)
  - `GET /api/analiticas/alertas` - Alertas y acciones pendientes
  - `GET /api/analiticas/complementarios` - Datos complementarios (gastos, usuarios activos, feed auditoría, compras, márgenes, comparación empleados, alertas de seguridad)
  - Todos los endpoints requieren permiso `analiticas:view`
  - Filtrado por tenant automático

- ✅ **Hook Personalizado `useAnaliticas`**
  - `useKPIs` - Fetch de KPIs con polling de 2 minutos
  - `useGraficas` - Fetch de datos de gráficas con polling de 3 minutos
  - `useAlertas` - Fetch de alertas con polling de 1 minuto
  - `useComplementarios` - Fetch de datos complementarios con polling de 5 minutos
  - Configuración de `staleTime` para caché optimizado

- ✅ **Componentes Visuales**
  - `KPICard` - Tarjeta reutilizable para métricas
  - `GraficaIngresos` - Gráfica de línea temporal
  - `GraficaPagos` - Gráfica circular (pie chart)
  - `GraficaProductos` - Gráfica de barras horizontales
  - `PanelAlertas` - Panel completo de alertas con tablas

- ✅ **Script de Permisos**
  - `src/scripts/agregar-permiso-analiticas.ts` - Script para agregar permiso "analiticas" a tenants existentes
  - Asigna permiso automáticamente a roles de administrador

- ✅ **Documentación Completa**
  - `docs/ANALITICAS.md` - Documentación exhaustiva del módulo
  - Incluye: descripción general, endpoints, hooks, componentes, guía de uso, permisos, ejemplos de código, troubleshooting

#### Correcciones de Build

- ✅ **Errores de TypeScript en Gráficas**
  - Corregido tipo de `label` en `GraficaPagos.tsx` (PieLabelRenderProps)
  - Corregido tipo de `formatter` en `GraficaProductos.tsx` (Tooltip formatter)
  - Manejo explícito de valores `undefined` en formatters

#### Archivos Creados

- `src/app/api/analiticas/kpis/route.ts`
- `src/app/api/analiticas/graficas/route.ts`
- `src/app/api/analiticas/alertas/route.ts`
- `src/app/api/analiticas/complementarios/route.ts`
- `src/hooks/useAnaliticas.ts`
- `src/components/analiticas/KPICard.tsx`
- `src/components/analiticas/GraficaIngresos.tsx`
- `src/components/analiticas/GraficaPagos.tsx`
- `src/components/analiticas/GraficaProductos.tsx`
- `src/components/analiticas/PanelAlertas.tsx`
- `src/scripts/agregar-permiso-analiticas.ts`
- `docs/ANALITICAS.md`

#### Archivos Modificados

- `src/app/(dashboard)/analiticas/page.tsx` - Implementación completa del dashboard
- `package.json` - Agregada dependencia `recharts`
- `docs/README.md` - Referencia a documentación de Analíticas

---

### Sesión 5: Mejoras de UI/UX en Empleados, Login y Dashboard

**Fecha:** Diciembre 2025  
**Rama:** `agustin-V1`  
**Commit:** `8595f2e` (y anteriores)

#### Mejoras en Página de Empleados

- ✅ **Alerta de Invitaciones Pendientes (Sticky)**
  - Alerta siempre visible en la parte superior del tab "Usuarios"
  - Badge con contador de invitaciones pendientes
  - Botón "Enviar recordatorio" para reenviar invitaciones masivamente
  - Botón "Ver invitados" para filtrar lista
  - Diseño destacado con gradiente amarillo y borde
  - Endpoint: `POST /api/empleados/reenviar-invitacion`

- ✅ **Formulario de Alta Convertido a Modal**
  - Formulario inline reemplazado por modal "Crear nuevo usuario"
  - Organización en secciones lógicas: Información personal, Credenciales, Ubicación, Configuración
  - Campos requeridos marcados con `isRequired`
  - Descripciones contextuales para cada campo
  - Layout responsive con grid de 2 columnas
  - Bordes laterales de color por sección

- ✅ **Eliminación del Campo "Usuario de Acceso"**
  - El sistema genera automáticamente el nombre de usuario desde el email
  - Manejo de duplicados con numeración secuencial (ej: `usuario1`, `usuario2`)
  - Backend actualizado para aceptar `nombreUsuario` como opcional

- ✅ **Integración con GenericCrud/GenericTable**
  - Componente `EmpleadoCRUD` para consistencia con otras páginas
  - Paginación con límite por defecto de 15 registros
  - Búsqueda integrada con debounce
  - Reset automático de página al cambiar búsqueda
  - Adaptador `empleado.adapter.ts` para transformar datos

- ✅ **Botón de Refresh**
  - Icono `RefreshCw` con animación de rotación al cargar
  - Disponible en tabla de empleados y sección de roles
  - Estilo consistente en toda la aplicación

- ✅ **Mejoras en Sección de Roles**
  - Botón "Crear nuevo rol" con mismo formato que "Crear nuevo usuario"
  - Modal "Nuevo rol" mejorado con estructura similar al de usuarios
  - Secciones organizadas: Información básica, Permisos
  - Botón de refresh para roles

- ✅ **Paginación en Auditoría de Accesos**
  - Reemplazo de botones manuales por componente HeroUI `Pagination`
  - Renderizado condicional (solo muestra si hay más de 1 página)
  - Estilo consistente

#### Mejoras en Login

- ✅ **Jerarquía Visual Mejorada**
  - Logo más grande (`h-20 w-20`)
  - Subtítulo más pequeño y gris suave
  - Card con sombra y borde más sutil

- ✅ **Inputs Modernos**
  - Iconos dentro de los inputs (Mail, Lock)
  - Estados de focus mejorados con borde azul y glow suave
  - Padding ajustado para acomodar iconos

- ✅ **CTA Más Fuerte**
  - Botón más alto (`py-3`)
  - Hover con gradiente más intenso
  - Sombra suave al pasar el mouse

- ✅ **Mensajes de Ayuda Mejorados**
  - Mensaje "Registro deshabilitado" convertido a alerta suave
  - Icono Info con fondo azul claro
  - Mejor posicionamiento visual

#### Mejoras en Dashboard Header

- ✅ **Breadcrumbs Dinámicos**
  - Reemplazo de barra de búsqueda genérica por breadcrumbs
  - Mapeo de rutas a nombres amigables
  - Icono Home para navegación
  - Chevrons como separadores
  - Página actual en negrita

#### Archivos Modificados

- `src/app/(dashboard)/empleados/page.tsx` - Refactorización completa
- `src/components/empleados/EmpleadoCRUD.tsx` - Nuevo componente
- `src/lib/adapters/empleado.adapter.ts` - Nuevo adaptador
- `src/app/api/empleados/reenviar-invitacion/route.ts` - Nuevo endpoint
- `src/app/api/empleados/route.ts` - Generación automática de usuario
- `src/components/auth/CredentialsForm.tsx` - Mejoras visuales
- `src/app/(auth)/signin/page.tsx` - Mejoras de jerarquía
- `src/components/dashboard/DashboardHeader.tsx` - Breadcrumbs
- `src/components/shared/GenericTable.tsx` - Botón de refresh
- `docs/modules/empleados-roles.md` - Documentación actualizada

---

### Sesión 4: Correcciones en Configuración Fiscal y Unificación de Documentación

**Fecha:** 29 de diciembre de 2025  
**Rama:** `agustin-V1`  
**Commit:** Pendiente

#### Correcciones

- ✅ **Selector de Condición IVA vacío**
  - Problema: El selector no mostraba opciones disponibles
  - Causa: Faltaba la función `fetchCondicionesIva` en el hook `useConfiguracion`
  - Solución: Agregada función `fetchCondicionesIva` al hook
  - Resultado: Selector ahora carga y muestra condiciones correctamente

- ✅ **Error en guardado de configuración fiscal**
  - Problema: Error `[object Object]` al guardar configuración fiscal
  - Causa: Manejo de errores incorrecto en `saveFiscal`
  - Solución: Mejorado manejo de errores para extraer mensajes correctamente
  - Resultado: Mensajes de error más descriptivos y útiles

- ✅ **Cliente de Prisma desactualizado**
  - Problema: Prisma no reconocía campos fiscales (`Moneda`, `ZonaHoraria`, etc.)
  - Causa: Cliente de Prisma no sincronizado con schema
  - Solución: Regenerado cliente de Prisma con `npx prisma generate`
  - Resultado: Todos los campos fiscales ahora reconocidos correctamente

#### Mejoras

- ✅ **Unificación de documentación**
  - Problema: 18 archivos .md dispersos en la raíz del proyecto
  - Solución: Consolidados en estructura organizada en `docs/`
  - Estructura creada:
    - `docs/README.md` - Índice principal
    - `docs/ARCHITECTURE.md` - Análisis del proyecto
    - `docs/CHANGELOG.md` - Historial de cambios
    - `docs/SECURITY.md` - Seguridad y correcciones
    - `docs/ROADMAP.md` - Próximos pasos
    - `docs/TESTING.md` - Guía de testing
    - `docs/modules/` - Documentación por módulo (6 archivos)
  - Resultado: Documentación organizada y fácil de navegar

- ✅ **Mejoras en UI de errores**
  - Agregado manejo de errores en selector de Condición IVA
  - Mensajes informativos cuando no hay condiciones disponibles
  - Indicadores de carga mejorados

#### Archivos Modificados

- `src/hooks/useConfiguracion.ts` - Agregada función `fetchCondicionesIva`
- `src/app/(dashboard)/configuracion/page.tsx` - Mejorado manejo de errores
- `docs/` - Nueva estructura de documentación creada

#### Archivos Eliminados

- 18 archivos .md de la raíz (consolidados en `docs/`)

---


### Sesión 1: Mejoras en Configuración Fiscal y Sistema de Permisos

**Fecha:** Diciembre 2025  
**Rama:** `agustin-V1`  
**Commit:** `7792b2b`

#### Nuevas Funcionalidades

- ✅ **Campos fiscales y regionales en Configuracion**
  - Agregados campos: `Moneda`, `ZonaHoraria`, `Idioma`, `CondicionIvaId`, `PuntoVenta`, `InicioActividades`
  - Migración de base de datos aplicada
  - API `/api/configuracion/fiscal` para gestión completa

- ✅ **Sistema de Condiciones IVA**
  - Modelo `CondicionIva` creado y relacionado con `Configuracion`
  - API `/api/condiciones-iva` con seed automático
  - Selector funcional en página de configuración

- ✅ **Mejoras visuales en sección Facturación y región**
  - Diseño modular con cards individuales
  - Iconos temáticos por campo
  - Descripciones claras para cada opción

- ✅ **Mejoras en manejo de errores**
  - Función `fetchCondicionesIva` agregada al hook
  - Manejo mejorado de errores en `saveFiscal`
  - Mensajes de error más descriptivos

#### Correcciones

- ✅ Cliente de Prisma regenerado para reconocer nuevos campos
- ✅ Manejo de errores mejorado para evitar `[object Object]`
- ✅ Validación de fechas en `InicioActividades`

---

### Sesión 2: Sistema de Permisos Opción B

**Fecha:** Diciembre 2025  
**Rama:** `agustin-V1`  
**Commit:** `d9c479b`

#### Cambios Principales

- ✅ **Implementación de Opción B de permisos**
  - Solo SuperAdmin tiene acceso automático completo
  - Administradores y Empleados requieren permisos explícitos
  - Bypass automático para SuperAdmin en `requirePermiso()`

- ✅ **Actualización de API de permisos**
  - Agregado campo `isSuperAdmin` en respuesta
  - Agregado campo `esAdministrador` en respuesta
  - Verificación case-insensitive para SuperAdmin

- ✅ **Corrección de acceso en página de empleados**
  - SuperAdmin ahora puede acceder correctamente
  - Verificación de permisos mejorada

- ✅ **Corrección de visualización de localidades**
  - Localidades se muestran correctamente en lista de empleados
  - Filtrado de localidades eliminadas implementado

---

### Sesión 3: Correcciones Críticas de Seguridad

**Fecha:** Diciembre 2025  
**Rama:** `agustin-V1`  
**Commit:** `9736124`

#### Correcciones de Seguridad

- ✅ **Eliminación de fallbacks peligrosos de TenantId**
  - Removidos todos los `Number(tenantId) || 1` en `/api/productos`
  - Validación estricta de `tenantId` antes de usar
  - Validación de pertenencia de recursos al tenant

- ✅ **Sistema centralizado de manejo de errores**
  - Migrados 9 endpoints a `handleError`
  - Eliminados ~15 `console.log/error` redundantes
  - Códigos de error estandarizados

- ✅ **Correcciones de Prisma**
  - Regenerado cliente de Prisma
  - Corregidos errores de campos desconocidos

#### Mejoras

- ✅ **Tests implementados: 19 tests pasando**
  - Tests de permisos (4 tests)
  - Tests de cálculos de ventas (11 tests)
  - Tests de serialización (4 tests)

- ✅ **Documentación completa**
  - 6 documentos de análisis y mejoras creados
  - Changelog detallado de la sesión

---

### Estadísticas de diciembre de 2025

#### Archivos Modificados
- **Total:** 42+ archivos
- **API Routes:** 15+ archivos
- **Frontend:** 10+ archivos
- **Librerías:** 5+ archivos

#### Código
- **Líneas agregadas:** 3,617+
- **Líneas eliminadas:** 920+
- **Neto:** +2,697 líneas

#### Tests
- **Total:** 19 tests
- **Cobertura:** ~5-10%
- **Estado:** ✅ Todos pasando

#### Seguridad
- **Vulnerabilidades críticas corregidas:** 4
- **Endpoints con validación mejorada:** 9+
- **Manejo de errores centralizado:** ✅

---

## Agosto 2025

- Proyecto creado con Create Next App; primeros pasos con Prisma y autenticación.

