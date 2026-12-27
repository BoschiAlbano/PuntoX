# SPEC-PROV-013 — Plan de implementación

> **Estado (27/12/2026):** ✅ **aprobado por Albano**, con las [tareas](task.md) y las cinco propuestas; 🟢 implementado el mismo día. Las decisiones y correcciones ya están en la [spec](spec.md) 1.2.0.
>
> Relevado sobre `master` en `a901996` (incluye SPEC-PROV-011 y SPEC-PROV-012).

**Objetivo:** que el proveedor arme promociones con fechas para sus clientes, que el carrito las aplique solo y que el pedido y la factura respeten ese precio.

**Arquitectura:**

- **Cálculo:** `src/lib/marketplace/promociones.ts`, funciones puras. Lo usan el catálogo, el carrito y el pedido.
- **Lectura:** `src/lib/marketplace/promocionesVigentes.ts`, qué promociones le tocan a un cliente.
- **Lado proveedor:** `src/lib/promociones/` (alta, cambios, aviso y resultados).

**Fuera del alcance:** mostrador, "llevá 10, pagá 9", cupones, precios programados (17) y pedidos del preventista (19), que después usan este mismo cálculo.

## Decisiones de Albano (27/12/2026)

Aprobó las cinco propuestas.

| # | Pregunta | Propuesta |
|---|---|---|
| **PQ1** | La tienda ve $8.000 en el carrito y, al enviar, la promoción se agotó o terminó. Hoy el pedido saldría a $10.000 sin decirle nada. | **No se envía si el total subió.** El carrito manda el total que mostraba; si el del servidor es mayor, avisa ("Se agotó la promoción" o "Cambiaron los precios"), recalcula y la tienda decide. Vale para cualquier suba, también de lista. Si bajó, se envía. |
| **PQ2** | Un pedido que carga el proveedor (por teléfono, por ejemplo), ¿lleva las promociones? La spec solo habla del carrito. | **Sí**, las mismas que tendría la tienda si lo pidiera sola. Si no, al cliente le conviene no llamar. |
| **PQ3** | Una promoción solo para la zona "Centro" o la lista Mayorista, ¿la ve una tienda que no es cliente? | **No.** Quien no es cliente ve solo las que son para **todos los clientes**. No se le muestra un precio que quizás no le toque. |
| **PQ4** | La spec devuelve las unidades del tope total si el pedido se cancela o se rechaza. ¿Y si se factura menos o se anula después de facturar? | **Si se anula, vuelven. Si se factura menos, no.** |
| **PQ5** | Tope de 10 cajas al 20 %, el artículo además tiene "llevando 6, 10 % off" y la tienda pide 12. ¿Qué pagan las 2 que pasan el tope? | **El 10 %**, porque está llevando 12. Las 10 primeras van al 20 %. Sin promoción por cantidad, las 2 van a precio de lista. |

**Efecto de algo que ya aprobaste (D6):** la promoción por cantidad de cada artículo empieza a valer también en el Marketplace. Un proveedor que hoy la usa solo en el mostrador la va a ver aplicada en los pedidos. Propongo mostrarla en el catálogo ("Llevando 6: -10 %").

## Correcciones a la spec

Son faltantes que aparecieron al compararla con el código. No cambian lo que ya decidiste.

1. **Dos renglones del mismo artículo (D4):** es el punto más delicado. Hoy cuatro lugares suponen uno solo:
   - al facturar, cada renglón quedaría con la cantidad de los dos sumados (12 y 12 en vez de 10 y 2);
   - en el POS, cambiar la cantidad de un renglón cambiaría los dos;
   - en la recepción, una nota de crédito por 2 taparía una diferencia de 2 en cada renglón;
   - también en la recepción, saldría un aviso falso de "el precio no es el del pedido".
2. **Referencia a la promoción por cantidad:** guardar un producto borra y vuelve a crear sus promociones por cantidad. `PromocionCantidadId` se guarda sin relación; lo que vale es el porcentaje guardado.
3. **Topes con 3 decimales** en la base, como todas las cantidades desde SPEC-STOCK-002. En pantalla son enteros: se vende por unidad de venta.
4. **Nombre de hasta 80 caracteres**, no 100: es el título del comunicado.
5. **Límites que faltaban:** hasta 200 artículos por promoción y empezar hasta 90 días para adelante, que es lo máximo que se programa un comunicado. El comunicado enlaza hasta 20 artículos y dice el total.
6. **Zona de un cliente (D2):** sale de la sucursal del vínculo, igual que en los comunicados. El precio no cambia si elige otra sucursal de entrega en el carrito, y coincide con el del catálogo.
7. **Aviso y cambios:** si la promoción se pausa, se termina o se borra antes de que salga el aviso, el comunicado vuelve a borrador. Si cambia la fecha de inicio, el aviso se mueve.
8. **"Terminar hoy"** deja la promoción vigente hasta las 23:59. Para cortarla en el momento está "Pausar"; la pantalla lo aclara.
9. **Pedido en revisión:** toma sus unidades del tope al enviarse, porque conserva el precio. Una reserva de stock vencida no las devuelve.
10. **Quién recibe el aviso:** es para clientes, pero llega solo a los que siguen al proveedor. El formulario dice "Le llega a N tiendas".

## Restricciones globales

- **R1 a R3:** el precio sale solo de `promociones.ts`, en el servidor. Se aplica una sola rebaja y nunca sube. El total que manda el carrito se usa para comparar, jamás como precio.
- **R5:** nada recalcula un pedido enviado.
- **R6:** el tope total se descuenta con una actualización condicional dentro de la transacción del pedido.
- **R8:** el comercio sale de la sesión. Artículos, zonas, listas y localidades del body se validan contra el proveedor; un id ajeno responde 400.
- La tienda nunca ve a quién apunta una promoción, ni sus resultados, ni cuánto queda del tope total.
- Un pedido sin promociones se comporta igual que hoy en toda la cadena.
- **Migración:** solo de agregado, con autorización explícita y en la base de prueba. Nunca un reset.
- **Cierre:** un solo commit, cuando Albano lo pida, y la suite E2E completa.

## Punto de partida

| Tema | Hoy |
|---|---|
| Precio del pedido | `armarRenglones()` lo toma de la lista. Lo comparten el carrito, el envío y el pedido interno. |
| Envíos a la vez | `tomarNumeroPedido()` bloquea el perfil del proveedor: sus pedidos ya se crean de a uno. |
| Catálogo | Dos lectores en `catalogo.ts` y un solo armador de ítem para clientes (`itemDeCliente()`). Un test fija los campos. |
| Audiencia | `resolverAudiencia()` va del proveedor a muchas tiendas. Para el precio se necesita lo inverso: un cliente. |
| POS en modo pedido | Ya fija el precio del pedido (`precioOverride`), así que no hay doble descuento. Pero el botón de promo de la grilla lo puede sacar. |
| Nota de crédito | Con un artículo repetido empieza por el renglón de mayor precio. Favorece al cliente y no se toca. |
| Permisos | `comunicados` ya existe. El proveedor sigue en 66 claves y la tienda en 51. |

## Decisiones de implementación

- **PD1 — Datos:** §5.1 de la spec con las correcciones 2 a 4. Relaciones: artículos → promoción en cascada; renglón del pedido → promoción sin borrado (`Restrict`); promoción → comunicado `SetNull`. Índice en `DetallePedidoB2B.PromocionId`.
- **PD2 — Migración `…_promociones_proveedor`:** dos tablas, un enum y cuatro columnas opcionales en el renglón del pedido. Los pedidos viejos quedan sin esos datos y se muestran como hoy.
- **PD3 — Cálculo:** `calcularTramos({ precioLista, cantidad, promociones, promosCantidad })` devuelve uno o dos tramos con cantidad, precio y origen.
  1. Precio de base: el menor entre la lista y la promoción por cantidad, elegida como en el POS (la de mayor cantidad alcanzada, sobre el total pedido, PQ5).
  2. De las promociones con unidades disponibles, la de menor precio. Con igual precio, la de Id más bajo.
  3. Si no mejora el precio de base, un solo tramo y no usa tope.
  4. Si lo mejora, va hasta el tope por pedido o lo que queda del total. El resto, al precio de base.
- **PD4 — Qué promociones le tocan:** `promocionesDeCliente()` filtra por vigencia en hora Argentina, activa, no agotada y audiencia. La regla "este cliente está en esta audiencia" se separa de `audiencia.ts` y la usan los dos: sigue en un solo lugar.
- **PD5 — Un renglón armado por artículo:** `RenglonArmado` sigue siendo uno por artículo, con sus tramos adentro. Mínimo, múltiplo, stock y reserva no cambian. Recién al guardar se abre en dos `DetallePedidoB2B`, con lo reservado repartido entre ambos (primero el de promoción).
- **PD6 — Tope total:** al enviar, se calcula después de tomar el número y al final se descuenta con la condición de R6, en orden de Id. `devolverTope()` corre dentro de la transacción de cancelar, rechazar y anular (PQ4), cuyo cambio de estado ya garantiza una sola vez.
- **PD7 — Precio que cambió (PQ1):** `totalVisto` opcional en `POST /api/marketplace/pedidos`; si el total es mayor, 409 `PRECIOS_CAMBIARON` sin crear nada. Es opcional para no romper una pestaña abierta con la versión anterior.
- **PD8 — Factura:** lo vendido se reparte entre los renglones del artículo por precio, después hasta lo pedido en cada uno, y el sobrante va al último. Con un solo renglón da lo mismo que hoy. En el POS cada renglón tiene su propio Id, la marca "Precio del pedido (promo)" y sin el botón de promo automática.
- **PD9 — Recepción:** lo que cubre una nota de crédito se reparte entre los renglones del artículo, sin contarlo dos veces. El aviso de precio compara contra el promedio del pedido.
- **PD10 — Catálogo:** el ítem de cliente suma `promocion` (precio, marca, hasta cuándo, máximo por pedido) y `promoCantidad`. El de quien no es cliente suma "En promoción", y el precio solo si el proveedor muestra precios. "En promoción" filtra en la base por los artículos que de verdad bajan de precio.
- **PD11 — Alta y cambios:** todo dentro de una transacción con la fila de la promoción bloqueada. Estados calculados (D10), nunca guardados; el listado los filtra en la base. El tope total no puede quedar por debajo de lo usado. Borrar es una baja lógica, y con pedidos responde 409.
- **PD12 — Aviso:** se elige el día (por defecto, el que empieza). Si es hoy, sale después de guardar; si no, queda programado. Sin cupo ese día, 429, no se guarda nada y el formulario conserva lo escrito.
- **PD13 — Resultados:** se calculan para la página que se está viendo, en una consulta agrupada. Vendidas y descuento salen de lo facturado en pedidos no anulados.
- **PD14 — Pantallas:**
  - **Proveedor:** "Promociones" en el menú, con listado, formulario, aviso de superposición (no impide guardar) y Pausar, Reanudar y Terminar hoy.
  - **Tienda:** precio tachado, marca y vigencia en el catálogo, la página del proveedor y las novedades; "Ahorrás $24.000" y los dos precios en el carrito; "Promociones" en el inicio y en su página; la promoción en el renglón de Mis pedidos.

## Riesgos

| Riesgo | Cómo se cubre |
|---|---|
| Romper pedidos, facturas o entregas que hoy andan | PD5 limita los dos renglones a lo guardado. Un test recorre envío, factura, entrega parcial y recepción con 10 + 2. Los tests actuales siguen sin cambios. |
| El catálogo muestra un precio y el carrito, otro | La misma función en los dos; test que los compara. |
| Pasar el tope total | Condición en la base (R6) y prueba de concurrencia en PostgreSQL. |
| Mostrar una promoción a quien no le toca | Un solo lugar decide (PD4); tests por audiencia y de campos cerrados. |
| Chocar con el compañero (specs 13 y 18) | La 13 toca entregas, recepción y pedidos, igual que esta. Avisarle antes de empezar y traer `master` al empezar y antes del cierre. |
| **La suscripción del comercio E2E vence el 30/12/2026** | Renovarla antes de la T13; vencida, las escrituras se bloquean y la suite falla. |

## Puntos de control

1. **Después de T01:** migración revisada y, con autorización, aplicada.
2. **Después de T06:** la cadena completa con dos renglones, validada antes de hacer pantallas.
3. **Al cierre:** concurrencia, E2E completa y revisión visual en computadora y celular.
