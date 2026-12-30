# SPEC-CALLE-002 — Plan de implementación (parte 2)

> **Estado:** ✅ **aprobado por Albano el 30/12/2026**, con las propuestas de PQ1 a PQ3, las correcciones y las [tareas](task-parte-2.md). Implementado y cerrado el 30/12/2026.
>
> Relevado sobre `master` en `633c979` el 30/12/2026 (incluye SPEC-CALLE-003). La parte 1 está cerrada ([plan](plan.md)).

**Objetivo:** que el preventista salga con mercadería, la entregue en el momento y cobre. La oficina registra lo que sale y lo que vuelve, la caja factura después y lo que falta queda a nombre del preventista.

**Alcance:** D9 y D14 a D19 de la [spec](spec.md), y lo de cargas, faltantes y papeles del panel (D13, D15).

**Arquitectura:**

- **Stock:** `ArticuloStock.CantidadEnCalle`, que resta del disponible en todo el sistema. Solo se mueve desde `src/lib/stock/`.
- **Calle:** `src/lib/calle/{cargaPreventista,entrega}.ts` y la acción `ENTREGAR` en la ruta de pedidos que ya existe.
- **Remito de entrega:** función del núcleo, `crearRemitoEntrega()`, que no sabe de pedidos.
- **Cobro:** el mismo cobro a rendir de la spec 20. Ya sabe esperar la factura del pedido.
- **Factura:** el POS en modo pedido, con las cantidades entregadas.

**Fuera del alcance:** la devolución desde la calle (espera la spec 13), la autoventa (22) y trabajar sin señal (24).

**Forma de trabajo:** sin agentes, como en las specs 18 a 20. La sesión principal implementa, prueba y valida cada tarea.

## Decisiones para Albano

| # | Pregunta | Propuesta |
|---|---|---|
| **PQ1** | Juan lleva las 20 gaseosas que había y en el depósito no queda ninguna. Un cliente le pide 12. Hoy el pedido se rechaza por falta de stock, salvo que el artículo permita pedir sin stock, y **no podría entregar lo que lleva encima**. ¿Qué hacemos? | **Contar también lo que lleva en su carga** al tomar el pedido. En el depósito se reserva lo que haya y el resto queda "a reponer" hasta que lo entregue. El teléfono muestra "En tu carga: 20". Los demás pedidos no cambian. |
| **PQ2** | Un pedido con condición **anticipado** se paga antes de recibirlo. ¿El preventista lo puede entregar sin cobrar? La spec no lo dice. | **No.** Tiene que cobrar el total de lo que entrega. Si el comercio no deja cobrar a los preventistas, ese pedido no se entrega en el momento: lo factura la caja, como hoy. |
| **PQ3** | Al facturar un pedido ya entregado, la spec impide cambiar cantidades, pero no dice nada del **precio**. ¿La caja lo puede cambiar? | **No.** El cliente ya tiene un remito y quizás un recibo con esos importes. La caja solo elige el comprobante. Para corregir un precio se factura y se hace una NC, o se deshace la entrega. |

## Correcciones a la spec

Aparecieron al compararla con el código. No cambian lo que ya decidiste.

1. **Link de un remito anulado:** la spec pide que diga "Anulado". Los links de comprobantes dados de baja responden "Este link no está disponible", y se mantiene igual, como con los recibos (spec 20).
2. **Apagar la preventa:** la spec impide apagar "entregar en el momento" con cargas abiertas. Tampoco se tiene que poder apagar el módulo entero: nadie podría registrar la vuelta y ese stock quedaría trabado.
3. **Más bloqueos con mercadería en la calle:** no se puede dar de baja el artículo ni hacer que deje de descontar stock. El depósito de pedidos tampoco se cambia (`STOCK-12`).
4. **Editar el stock a mano:** quien cuenta el depósito no ve lo que está en el vehículo y puede corregirlo de menos. El aviso que ya existe suma "20 en la calle".
5. **Reserva vencida:** un pedido con la reserva vencida también se puede entregar. Una vez entregado, no vence más.
6. **Factura en cuenta corriente siempre:** hoy un pedido anticipado se cobra al facturar. Si ya se entregó en la calle, va a cuenta corriente y se le aplica el recibo (spec 9, D15). Vale aunque el cliente no tenga la cuenta corriente activa.
7. **Aviso a la tienda:** hoy, al facturar, dice "Te avisamos el día de entrega" o "Llega el martes". Para lo ya entregado dirá "Ya lo recibiste".
8. **Volver a entregar después de deshacer:** el cobro anterior sigue vinculado al pedido. El monto a cobrar lo descuenta, para no cobrar dos veces.
9. **El tipo 12 no se carga a mano:** el POS y la ruta de comprobantes no lo aceptan. Aparece en el listado de comprobantes, sin estado de pago.
10. **Qué puede ir en la carga:** artículos por unidad que descuentan stock y no son combos, igual que en los pedidos.
11. **Costo del faltante:** la baja no guarda el costo. Se guarda en el renglón de la carga el del día de la vuelta, así el panel no cambia cuando cambia el costo.
12. **A quién se le registra una carga:** por ahora, solo a preventistas. El permiso de autoventa lo suma la spec 22.
13. **Reiniciar los datos de un comercio:** tiene que borrar también las cargas y dejar en cero lo que está en la calle.

## Restricciones globales

- **R1:** el preventista entrega solo pedidos de clientes de su cartera, y solo desde su carga. Lo ajeno responde 404.
- **R9:** se entrega una sola vez y nunca más de lo que hay en la carga.
- **R10:** el stock baja una sola vez, al facturar. Ningún paso deja el disponible negativo.
- **R11:** el remito de entrega no cambia ventas, ganancia, caja, stock ni cuenta corriente.
- **R12:** la salida y la vuelta las registra la administración.
- **Sin cargas abiertas, todo da lo mismo que hoy:** POS, Marketplace, pedidos y transferencias. Sus tests pasan sin cambiar lo que esperan.
- **Migración:** solo de agregado, con autorización explícita y en la base de prueba. Nunca un reset.
- **Cierre:** un solo commit, cuando Albano lo pida, y la suite E2E completa.

## Punto de partida

| Tema | Hoy |
|---|---|
| Disponible | `disponible.ts` calcula stock menos reservado. La venta repite esa cuenta en su propio SQL (`services/comprobantes.ts`) y varias pantallas leen las dos columnas. |
| Estados del pedido | La acción `ENTREGADO_EN_CALLE` existe. Faltan T9 (facturar lo ya entregado) y T10 (deshacer). |
| Facturar | `facturarPedido.ts` ya aplica los cobros que esperan la factura, salvo en un anticipado. |
| Cobro a rendir | `registrarCobroARendir()` acepta el pedido y la espera. Falta separar el excedente, que no va vinculado al pedido. |
| Bajas | `registrarBaja()` ya guarda el responsable. |
| Doble envío | `unaSolaVez()`, con clave por envío. |
| Remito tipo 12 | Número reservado; nada más. El listado y la numeración toman los tipos de la constante, así que lo suman solos. |
| Recepción de la tienda | Acepta un pedido `ENTREGADO`. |

## Decisiones de implementación

- **PD1 — Datos:** `CargaPreventista` y sus renglones (§5.1, más el costo del faltante), `ArticuloStock.CantidadEnCalle`, los campos de entrega y papeles en `PedidoB2B`, y `EntregaEnCalle` y el número de carga en el perfil.
- **PD2 — Migración `…_carga_preventista`:** dos tablas y columnas opcionales o con valor por defecto. No modifica datos. Un índice único impide dos cargas abiertas de la misma persona.
- **PD3 — Disponible:** `CantidadEnCalle` es obligatoria en el tipo que recibe `disponible()`. Así el compilador marca toda consulta que se la olvide. Las consultas SQL se revisan a mano, con un test cada una.
- **PD4 — Mover lo de la calle:** tres funciones en `src/lib/stock/enCalle.ts`: sacar del disponible, pasar a la reserva del pedido y liberar. Cada una es una actualización condicional.
- **PD5 — Entregar:** una transacción con la clave del envío. Bloquea el pedido, la carga y el stock (por artículo), y recién después numera el remito y el cobro. Siempre en ese orden, igual que al facturar.
- **PD6 — Estados:** T9 y T10 van a la tabla única. Un solo control rechaza cancelar, rechazar, agregar y cambiar la forma de entrega de un pedido entregado: 400 "Ya se entregó: se factura o se deshace la entrega".
- **PD7 — Facturar lo entregado:** el servidor compara artículos, cantidades y precios con lo entregado y rechaza cualquier diferencia. El POS los muestra bloqueados.
- **PD8 — Remito:** `crearRemitoEntrega()` guarda el comprobante sin formas de pago ni movimiento de caja. Usa el link público y el diseño A4 actuales.
- **PD9 — Vuelta:** libera todo lo que estaba en la calle y registra una baja por cada faltante. Si se cargó mal una salida, se registra la vuelta completa y se hace otra.
- **PD10 — Pantallas:** el preventista suma "Mi carga" en "Más" y "Entregado en el momento" en el pedido. La oficina suma Preventa › Cargas.

## Riesgos

| Riesgo | Cómo se cubre |
|---|---|
| Una pantalla sigue ofreciendo lo que está en la calle | PD3, y un test por cada lugar que muestra o descuenta stock. |
| La misma unidad contada dos veces | Prueba de punta a punta con los números de la spec: 20 salen, 12 se entregan, se factura y vuelve el resto. |
| El remito suma como venta | Test de ventas, ganancia, más vendidos, indicadores y caja, antes y después de emitirlo. |
| Romper la facturación de los pedidos comunes | Sus tests no cambian. Se corren las pruebas de concurrencia de pedidos y la fase 14. |
| Entregar mientras la caja factura el mismo pedido | Los dos bloquean el pedido. El segundo ve el estado nuevo. Prueba en PostgreSQL. |
| Entregar mientras la oficina registra la vuelta | Los dos bloquean la carga. Prueba en PostgreSQL. |
| Entrega duplicada por mala señal | Clave por envío, con prueba de dos envíos a la vez. |
| Chocar con el compañero (spec 13) | Los dos tocamos `schema.prisma`, `src/lib/pedidos/` y el panel. Avisarle antes de migrar y traer `master` al empezar y al cerrar. |

**Pendiente con el contador (V1):** si alcanza el remito de PuntoX o hace falta un remito "R" con CAI. No frena el desarrollo, pero conviene resolverlo antes de que un comercio real entregue con esto.

## Puntos de control

1. **Después de T01:** migración revisada y, con autorización, aplicada.
2. **Después de T02:** sin cargas abiertas, el stock se comporta igual que antes.
3. **Después de T09:** toda la parte del servidor, validada antes de hacer pantallas.
4. **Al cierre:** E2E completa y revisión visual en teléfono y computadora.
