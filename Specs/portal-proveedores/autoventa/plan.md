# SPEC-CALLE-004 — Plan de implementación

> **Estado:** ✅ **aprobado por Albano el 30/12/2026**, con las propuestas de PQ1 a PQ3, las correcciones y las [tareas](task.md). Implementado y cerrado el 30/12/2026.
>
> Relevado sobre `master` en `5b0f69c` el 30/12/2026 (incluye las specs 19 y 20 completas).

**Objetivo:** que el vendedor venda lo que lleva en el vehículo a un negocio que no había pedido nada, deje el remito y cobre. La caja factura después.

**Alcance:** la [spec](spec.md) completa, D1 a D13.

**Arquitectura:** no hay tablas nuevas. La venta es un pedido que nace entregado y reutiliza lo que ya funciona:

- **Venta:** `src/lib/calle/autoventa.ts`. Usa el armado de renglones y el alta de pedidos del núcleo, la carga, el remito de entrega y el cobro a rendir.
- **Quién paga cómo:** una sola función del servidor decide si se permite cuenta corriente. La pantalla solo muestra el resultado.
- **Alta rápida:** `src/lib/clientes/altaRapida.ts`, sobre `crearCliente()`.
- **Factura:** sin cambios. Es la misma de un pedido entregado en la calle.

**Fuera del alcance:** vender sin señal (24), devoluciones en la calle (13), facturar en la calle y vender a Consumidor Final.

**Forma de trabajo:** sin agentes, como en las specs 18 a 20.

## Decisiones para Albano

| # | Pregunta | Propuesta |
|---|---|---|
| **PQ1** | El perfil comercial tiene **días de tolerancia** para la deuda vencida, y los pedidos los respetan. La spec de autoventa dice "sin deuda vencida", sin mencionarlos. Con 5 días de tolerancia y una deuda vencida hace 2, ¿se le vende a cuenta corriente? | **Sí: usar la misma tolerancia que los pedidos.** Si no, al mismo cliente se le acepta un pedido a cuenta corriente y se le niega una venta. Con tolerancia 0, es exactamente lo que dice la spec. |
| **PQ2** | ¿Se le puede vender a una tienda con el **vínculo suspendido**? En los pedidos, eso los manda a revisión, y una autoventa nunca queda en revisión. | **Sí, pero solo al contado**, con el motivo a la vista. |
| **PQ3** | Un artículo publicado puede tener **cantidad mínima y múltiplo** (por ejemplo, de a 6). ¿Valen en la autoventa? | **No.** Es el mismo criterio que ya aprobaste para el monto mínimo: en el vehículo se vende lo que el cliente quiere. |

## Correcciones a la spec

Aparecieron al compararla con el código. No cambian lo que ya decidiste.

1. **Crédito disponible:** hoy, un cobro que espera su factura baja la deuda, pero la venta al contado que lo originó no cuenta como pendiente. Hasta que la caja facture, el cliente parecería tener más crédito del real: por una venta de $36.000, $36.000 de más. Lo ya entregado sin facturar pasa a contar siempre. También corrige los pedidos contra entrega que el preventista entrega en el momento.
2. **Apellido y mail:** la spec no los pide, pero el alta de clientes de hoy los exige. El alta rápida guarda "-" como apellido, igual que los clientes que vienen de una tienda, y deja el mail vacío. El formulario de Clientes no cambia.
3. **Alta rápida sin duplicar:** también lleva clave por envío. Sin eso, un reintento con mala señal crea dos clientes si no se cargó CUIT ni DNI.
4. **CUIT o DNI de un cliente dado de baja:** tampoco deja crear otro. Dice "Kiosco Sur está dado de baja: pedile a la oficina que lo reactive".
5. **Dos opciones independientes:** hoy solo se registra una carga con "entregar en el momento" prendido. Ahora alcanza con esa o con autoventa, según lo que haga cada usuario. Ninguna de las dos se apaga con cargas abiertas, como hoy.
6. **"Los preventistas pueden cobrar" apagado:** limita al preventista, como dice la spec. El repartidor y quien solo tiene autoventa cobran siempre.
7. **Vendedor que no es preventista ni repartidor:** tiene que poder ver su carga y sus ventas, compartir papeles, cargar gastos y rendir. No ve carteras ni cobra deudas fuera de una venta. También se le puede dar acceso al depósito desde la pantalla de preventistas.
8. **Visita del día:** venderle a un cliente de su propia cartera lo marca como visitado con pedido. Si no, seguiría pendiente en la ruta. Con los clientes de otros no se registra visita.
9. **Panel:** hoy suma como "pedidos tomados" todo lo que tiene un usuario de la calle. Las autoventas van aparte, para no contarlas como preventa.
10. **Cambio de precio a mitad de la venta:** si el total ya no es el que vio el vendedor, no se registra y muestra el nuevo. Vale si sube o si baja, porque ya puede haber cobrado.
11. **Deshacer:** además de cancelar, devuelve las unidades al tope de la promoción. Si el cliente usa PuntoX, se le avisa, porque ya vio la compra.
12. **Combos y artículos por peso:** no se venden, igual que en los pedidos y la carga.

## Restricciones globales

- **R1:** se vende solo lo que hay en la carga propia. Si no alcanza, no se registra nada.
- **R2 y R3:** el precio, el total y la condición los decide el servidor.
- **R5:** la calle no emite factura ni nota de crédito y no toca la caja.
- **R6:** una autoventa nunca queda en revisión.
- **R9:** un cliente o artículo de otro comercio responde 404.
- **Con la opción apagada, todo da lo mismo que hoy,** salvo la corrección 1. Los demás tests existentes pasan sin cambiar lo que esperan.
- **Migración:** solo de agregado, con autorización explícita y en la base de prueba. Nunca un reset.
- **Cierre:** un solo commit, cuando Albano lo pida, y la suite E2E completa.

## Punto de partida

| Tema | Hoy |
|---|---|
| Origen y acción `AUTOVENTA` | Ya existen en la base y en los textos de la bandeja. Falta la fila T3 en la tabla de estados. |
| Deshacer | T10 deja el pedido pendiente. Falta el destino "cancelado" para la autoventa. |
| Entregar | `entrega.ts` hace todo en una función, para un pedido que ya existe. Hay que separar los pasos que se comparten. |
| Armar renglones | El modo del preventista cuenta el depósito más la carga. La autoventa cuenta solo la carga. |
| Cobro | `registrarCobroARendir()` ya separa lo que supera el total en otro recibo sin pedido. |
| Permisos de calle | `contextoCalle()` acepta varios permisos. Conoce solo preventa y reparto. |
| Pedidos para facturar | Ya muestra quién entregó y cuánto cobró. Falta la marca "Autoventa". |

## Decisiones de implementación

- **PD1 — Datos:** `PerfilProveedor.Autoventa` y los tres campos del alta en `CarteraCliente`, como en §5.1. Los clientes actuales quedan como revisados.
- **PD2 — Permiso `calle_autoventa`:** pide el módulo de preventa y no entra en ningún perfil predefinido (Q4).
- **PD3 — Condiciones:** `condicionesAutoventa()` devuelve qué se permite y el motivo. Lleva otro nombre que en la spec porque `condicionesPermitidas()` ya existe en los pedidos.
- **PD4 — Modo `AUTOVENTA` en el núcleo:** mismo precio y promociones. Sin monto mínimo, sin mínimo ni múltiplo, y con el disponible de la carga. No reserva en el depósito.
- **PD5 — Entrega compartida:** se separan de `entregarPedido()` los pasos de mover la carga, emitir el remito y marcar la entrega. Los usan las dos operaciones, sin copiar código. Se hace antes que la venta y sin cambiar ningún resultado.
- **PD6 — Orden de bloqueos:** clave, perfil, carga, artículos, stock, remito, rendición y recibo. Es el mismo de la entrega. El bloqueo del perfil también evita que dos ventas simultáneas usen el mismo crédito.
- **PD7 — Estados:** T3 (alta) y T10 con dos destinos: pendiente para un pedido, cancelado para una autoventa. Lo elige el servidor según el origen.
- **PD8 — Búsqueda de clientes:** paginada, con la deuda y el crédito calculados solo para los de la página. Solo muestra lo necesario para vender.
- **PD9 — Pantallas:** "Vender" con tres pasos en el teléfono. En la oficina, "Clientes nuevos de la calle" dentro de Preventa y la opción en Perfil comercial.

## Riesgos

| Riesgo | Cómo se cubre |
|---|---|
| Romper la entrega en el momento al separar sus pasos | Tarea propia (T03). Sus tests y la concurrencia pasan sin cambios antes de seguir. |
| Cambiar el crédito de los pedidos comunes | La corrección 1 solo alcanza a lo ya entregado sin facturar. Tests con y sin entregas. |
| Vender dos veces la misma unidad | Venta y entrega bloquean la misma carga. Prueba en PostgreSQL. |
| Dos vendedores usan el mismo crédito a la vez | Bloqueo del perfil. Prueba en PostgreSQL. |
| Venta o cliente duplicado por mala señal | Clave por envío, con prueba de dos envíos a la vez. |
| Mostrar de más a un vendedor | Test de permisos: con solo `calle_autoventa` no accede a carteras, rutas ni fichas. |
| Chocar con el compañero (spec 13) | Los dos tocamos `schema.prisma`, `src/lib/pedidos/` y el panel. Avisarle antes de migrar y traer `master` al empezar y al cerrar. |

**Pendiente con el contador (V1):** si alcanza el remito de PuntoX o hace falta un remito "R" con CAI. En la autoventa pesa más, porque la mercadería sale sin un pedido previo. No frena el desarrollo, pero conviene resolverlo antes de usarla en un comercio real.

## Puntos de control

1. **Después de T01:** migración revisada y, con autorización, aplicada.
2. **Después de T03:** la entrega en el momento se comporta igual que antes.
3. **Después de T07:** toda la parte del servidor, validada antes de hacer pantallas.
4. **Al cierre:** E2E completa y revisión visual en teléfono y computadora.
