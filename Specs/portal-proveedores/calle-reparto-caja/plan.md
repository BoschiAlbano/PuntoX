# SPEC-CALLE-003 — Plan de implementación

> **Estado:** ✅ **aprobado por Albano el 29/12/2026**, con las propuestas de PQ1 a PQ6 y las [tareas](task.md).
>
> Relevado sobre `master` en `7deefac` el 29/12/2026 (incluye la parte 1 de SPEC-CALLE-002).

**Objetivo:** que el repartidor haga su carga desde el teléfono y cobre en la puerta con recibo. La plata queda a su nombre hasta que el cajero recibe la rendición, y recién ahí entra en la caja del local.

**Arquitectura:**

- **Pantallas:** se suman a `/calle` (mis cargas, parada, cobrar, mi rendición) y a Caja (Rendiciones y "Dar cambio").
- **Servidor:** `src/lib/calle/` (cobro, rendición, gasto) y rutas en `/api/calle/*` y `/api/rendiciones/*`.
- **Paradas:** la misma función que usa la oficina (`marcarParada()`), con un modo "desde la calle". No se copia ninguna regla de entrega.
- **Recibo:** la misma función de hoy, separada en dos pasos: emitir el recibo e ingresarlo en la caja.

**Fuera del alcance:** entregar en el momento con la carga del preventista (spec 19, parte 2), autoventa (22), trabajar sin señal (24) y anular recibos de la oficina.

**Forma de trabajo:** sin agentes, como en las specs 18 y 19. La sesión principal implementa, prueba y valida cada tarea.

## Decisiones para Albano

| # | Pregunta | Propuesta |
|---|---|---|
| **PQ1** | Los **retiros** de mercadería en una parada usan la spec 13, que hace tu compañero y no está en `master`. ¿Los esperamos? | **No.** Se hace todo menos el botón "Retiro", que se suma cuando la 13 esté en `master`, junto con la devolución que quedó pendiente de la 19. |
| **PQ2** | La spec dice que recibe **quien abrió la caja**. Con la modalidad "una caja por usuario", posterior a esa decisión, puede haber varias abiertas a la vez. ¿Quién recibe? | **Cualquier cajero con su propia caja abierta en el depósito**, y la plata entra en la suya. Con turno único o caja compartida no cambia nada: solo quien la abrió. |
| **PQ3** | Si el repartidor **no puede tocar "Rendir"** (perdió el teléfono, dejó de trabajar, se apagó el módulo), su plata queda trabada para siempre. ¿Cómo se destraba? | El cajero puede **recibirla igual**, escribiendo el motivo. Queda marcado que la persona no la declaró. |
| **PQ4** | ¿Puede cargar un **gasto mayor al efectivo que tiene**? La caja quedaría debiéndole plata, y la spec no dice qué hacer. | **No.** Avisa "Tenés $5.000 en efectivo". Si puso plata propia, la oficina lo carga como un gasto común, igual que hoy. |
| **PQ5** | El cajero cierra la caja con **rendiciones entregadas sin recibir**. ¿Se lo impedimos? | **No, solo avisa:** "Pedro entregó $636.630 y falta recibirla". La puede recibir el turno siguiente. |
| **PQ6** | Hoy el **chofer es un texto libre**, así que el sistema no sabe qué carga es de quién. ¿Cómo lo asignamos? | Al armar la carga se **elige de la lista de repartidores**, o se escribe un nombre si es alguien de afuera, que no la verá en el teléfono. Se puede cambiar hasta que la carga se cierra. |

## Correcciones a la spec

Aparecieron al compararla con el código actual. No cambian lo que ya decidiste.

1. **Cambio, faltante y sobrante:** la caja solo admite movimientos con un comprobante, y estos no tienen. Va una tabla propia, `MovimientoRendicion`, que la caja suma como tercera fuente. Usar gastos para esto ensuciaría los reportes de gastos.
2. **Cheques:** hoy se guarda solo el monto (lo confirmaste el 21/12), sin ficha en la cartera. "No entregado" queda en la rendición y como faltante, sin nada que dar de baja.
3. **Confirmar cada medio:** un recibo puede tener dos cheques. Se confirma cada línea de pago, no el recibo entero.
4. **Sin caja abierta:** la spec pide responder 400. Todo el resto de Caja usa 409, y lo seguimos.
5. **Link de un recibo anulado:** la spec pide que diga "Anulado". Los links ya publicados de comprobantes dados de baja responden "Este link no está disponible", y se mantiene igual.
6. **Compartir el recibo:** el link actual no admite recibos y crearlo pide permiso de ventas. Se suma el recibo al diseño A4 y una ruta de calle para los suyos.
7. **Cobro del repartidor:** la ficha del cliente es de la cartera del preventista. El repartidor cobra una deuda vieja desde la parada, sin ver la ficha.
8. **Medios:** efectivo, transferencia y cheque, los mismos de la entrega. Tarjeta no.
9. **Permisos:** los perfiles Preventista y Repartidor ya nacieron con los suyos, así que la migración no los toca. `calle_autoventa` todavía no existe: lo suma la spec 22.
10. **Entrada a `/calle`:** hoy pide el permiso de preventista. Pasa a aceptar también el de repartidor, y cada uno ve solo sus solapas.
11. **Gasto rendido:** no se puede editar ni borrar desde Gastos, porque la rendición dejaría de cuadrar.
12. **Corregir una parada:** con el cobro anulado se puede volver a marcar. Hoy un cobro la bloquea para siempre.
13. **Reiniciar los datos de un comercio:** tiene que borrar también las rendiciones; si no, la operación falla.
14. **Cobro que espera la factura (D14):** queda hecho y probado en el servidor. Recién se va a ver en pantalla con la parte 2 de la spec 19, que es la que lo genera.

## Restricciones globales

- **R2 y R3:** un cobro de la calle no suma a ninguna caja hasta recibir la rendición, y entra una sola vez.
- **R5:** cada uno ve solo sus cargas, sus paradas y su rendición. Lo ajeno responde 404.
- **R6:** la calle no emite facturas ni NC, aunque quien marca tenga permiso de ventas y una caja abierta.
- **Oficina:** el cobro de cuenta corriente, las paradas y los pendientes dan el mismo resultado que hoy. Sus tests pasan sin cambiar lo que esperan.
- **Ventas y ganancia:** recibir una rendición no las cambia.
- **Migración:** con autorización explícita y en la base de prueba. Nunca un reset.
- **Cierre:** un solo commit, cuando Albano lo pida, y la suite E2E completa.

## Punto de partida

| Tema | Hoy |
|---|---|
| Recibo | `registrarPagoCuentaCorriente()` emite e ingresa en caja en un solo paso. El recibo exige un movimiento de caja. |
| Deuda del cliente | Se calcula con los recibos vigentes, no con la caja: un recibo sin caja ya baja la deuda y uno dado de baja ya no cuenta. |
| Parada | `marcarParada()` resuelve todo en una transacción. Sin caja, deja la NC y el cobro como pendientes. |
| Caja | El efectivo esperado sale de las formas de pago de comprobantes y gastos. |
| Doble envío | `OperacionCalle` y `unaSolaVez()`, de la spec 19. |
| Fotos privadas | El espacio `visitas`, con links que vencen. |
| Chofer | La base admite un empleado; la pantalla solo manda texto. |
| Rol Repartidor | Existe con sus permisos. Ninguna pantalla los usa. |

## Decisiones de implementación

- **PD1 — Datos:** `RendicionCalle`, `GastoCalle`, `RendicionCalleMedio` (por línea de pago) y `MovimientoRendicion` (cambio, devolución del cambio, faltante, sobrante). En el recibo, `RendicionCalleId` y `PedidoB2BId`; en la parada, el comprobante de entrega y la marca "desde la calle"; en el perfil, los dos interruptores y el último número de rendición.
- **PD2 — Migración `…_cobros_a_rendir`:** agrega tablas y columnas y el espacio privado `entregas`. Tiene un solo cambio sobre algo existente: el movimiento de caja del recibo pasa a ser opcional. No modifica datos.
- **PD3 — Una rendición abierta por persona:** lo garantiza un índice único en la base, además del bloqueo. Dos cobros a la vez no abren dos.
- **PD4 — Recibo en dos pasos:** `emitirRecibo()` e `ingresarEnCaja()`. La función actual llama a los dos. Primero se escribe un test que fija el resultado de hoy y después se separa.
- **PD5 — Parada desde la calle:** `marcarParada()` recibe el modo `CALLE`. Con ese modo nunca busca una caja: la NC va a "Pendientes de entregas" y el cobro, a la rendición. Todo en la misma transacción que la clave del envío.
- **PD6 — Lo esperado:** una sola función pura calcula efectivo, cheques y transferencias. La usan el teléfono, la caja y el panel. Se calcula al leer y se guarda recién al recibir.
- **PD7 — Recibir:** bloquea la caja, después la rendición y por último la numeración de recibos, siempre en ese orden. Los movimientos se guardan en bloque: la cantidad de consultas no depende de cuántos cobros haya, para no pasarse del tiempo con la base lenta.
- **PD8 — Transferencia no acreditada:** anula el recibo; si tenía otros medios, emite uno nuevo con ellos y la misma aplicación.
- **PD9 — Libro de caja:** `leerFilasMonetarias()` suma `MovimientoRendicion`. El resumen del cierre conserva su formato y las cajas ya cerradas se leen igual.
- **PD10 — Acceso:** `contextoCalle()` acepta uno o varios permisos. `cargaMia()` y `paradaMia()` son el único control de R5 del repartidor, como `clienteDeMiCartera()` para el preventista.
- **PD11 — Foto o firma:** la firma se convierte en imagen y sigue el mismo camino que la foto. Se sube antes de la transacción y se borra si la entrega falla.
- **PD12 — Pantallas:** el repartidor ve "Cargas", "Rendición" y "Más"; el preventista suma "Rendición"; quien tiene los dos roles ve todo.

## Riesgos

| Riesgo | Cómo se cubre |
|---|---|
| Romper el cobro de cuenta corriente al separarlo | Test del resultado actual antes de tocarlo, más las fases E2E de Caja y Clientes. |
| Que la caja no cuadre | Pruebas de arqueo con cambio, cobros, gasto, faltante y sobrante, también si el cambio salió de un turno y la rendición entra en otro. |
| Plata contada dos veces | Actualización condicional al recibir, y prueba en PostgreSQL de dos cajeros a la vez. |
| Anular un cobro mientras se recibe la rendición | Los dos bloquean la rendición; el segundo ve el estado nuevo. |
| Cobro duplicado por mala señal | Clave por envío, con prueba de dos envíos a la vez. |
| La oficina y el teléfono marcan la misma parada | Gana la primera, con prueba de concurrencia. |
| Una rendición con muchos cobros tarda demasiado | Escritura en bloque (PD7) y una prueba con 60 cobros. |
| Chocar con el compañero (spec 13) | Los dos tocamos `parada.ts`, `schema.prisma`, `movimientos.ts` y las pantallas de entregas. Avisarle antes de empezar y antes de migrar, y traer `master` al empezar y al cerrar. |

## Puntos de control

1. **Después de T01:** migración revisada y, con autorización, aplicada.
2. **Después de T03:** el cobro de la oficina y la caja dan lo mismo que antes.
3. **Después de T09:** toda la parte del servidor, validada antes de hacer pantallas.
4. **Al cierre:** E2E completa y revisión visual en teléfono y computadora.
