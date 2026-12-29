# SPEC-CALLE-002 — Plan de implementación (parte 1)

> **Estado:** 🟢 **aprobado por Albano el 28/12/2026**, con las cinco propuestas (PQ1 a PQ5) y las [tareas](task.md); implementada y cerrada ese día. Las decisiones están en la [spec](spec.md) 1.7.0.
>
> Relevado sobre `master` en `2f5faf3` (incluye SPEC-CALLE-001 1.3.1).

**Objetivo:** que el preventista haga su día desde el teléfono: ver su ruta, abrir la ficha del cliente, registrar la visita y tomar el pedido. La administración ve los pedidos al instante y el avance de la ruta.

**Arquitectura:**

- **Pantallas:** `src/app/calle/`, con su propio diseño de teléfono, sin el menú lateral.
- **Servidor:** `src/lib/calle/` (ruta, ficha, visita, pedido) y rutas en `/api/calle/*`. Todas filtran por la cartera del usuario.
- **Pedido:** el mismo núcleo que ya usan el Marketplace y el pedido interno (`src/lib/pedidos/`), con un origen nuevo. No se copia ninguna regla de precios, promociones, mínimo ni reserva.

**Fuera del alcance:** la parte 2 (carga, entregar en el momento, remito, papeles y cobro), que va después de la spec 20; el repartidor y los cobros (spec 20); trabajar sin señal (spec 24).

**Forma de trabajo:** sin agentes, como en la spec 18. La sesión principal implementa, prueba y valida cada tarea.

## Decisiones para Albano

| # | Pregunta | Propuesta |
|---|---|---|
| **PQ1** | La **devolución desde la calle** (D10) usa las devoluciones de la spec 13, que está haciendo tu compañero y todavía no está en `master`. ¿La esperamos? | **No.** Hacemos la parte 1 sin devolución y sin el botón. Se suma cuando la 13 esté en `master`, como una tarea corta aparte. |
| **PQ2** | En la calle la señal se corta. Si el pedido llega pero la respuesta no, el preventista toca "Enviar" otra vez y **queda duplicado**. La spec 20 ya resuelve esto para los cobros, con una clave por envío. ¿La adelantamos? | **Sí.** Creamos ahora esa tabla (`OperacionCalle`) y la usan los pedidos. El segundo envío devuelve el pedido ya creado. La spec 20 la reutiliza. |
| **PQ3** | El preventista **agrega artículos a un pedido previo** ya aceptado, y con eso el cliente se pasa del crédito. Hoy un pedido aceptado no puede volver a revisión. ¿Qué hacemos? | **No se agrega.** Avisa "Con esto supera el crédito" y ofrece cargarlo como un pedido aparte, que queda en revisión. Así no se frena un pedido que ya estaba aceptado. |
| **PQ4** | La spec guarda **notas, foto y distancia** de cada visita, pero no dice dónde las ve la oficina. | Sumar al panel la lista **"Visitas del día"**: cliente, hora, resultado, motivo, notas, foto y si fue lejos. Se filtra por preventista. |
| **PQ5** | **"No visitados"** se calcula con la cartera. Si ayer le cambiaste el día a un cliente, la cuenta de la semana pasada cambia sola. | Previstos y no visitados se ven **por día**, de hoy hasta 30 días atrás, con la aclaración "según la cartera actual". Semana y mes muestran solo lo que ocurrió: visitas, resultados y pedidos. |

## Correcciones a la spec

Aparecieron al compararla con el código. No cambian lo que ya decidiste.

1. **Buscar artículos:** el perfil Preventista no tiene acceso a Productos, porque muestra el costo. Hace falta una ruta propia, `/api/calle/articulos`, con precio del cliente, promoción y disponible, **sin costo**.
2. **Crédito disponible:** la ficha descuenta también los pedidos sin facturar, igual que el control que manda a revisión. Con la cuenta de la spec (límite − saldo) la ficha diría que alcanza y el pedido quedaría en revisión igual.
3. **Condición de pago:** el pedido interno acepta cualquiera. El del preventista, solo las habilitadas para ese cliente, como en el Marketplace.
4. **Total a la vista:** si el precio subió mientras armaba el pedido, avisa y no lo envía, como en el carrito (SPEC-PROV-013).
5. **"Con pedido" no se elige a mano:** lo pone solo el envío de un pedido. Registrar después otro resultado el mismo día no lo borra; sí se pueden cambiar las notas y la foto.
6. **Mis pedidos:** la spec no dice cómo se entera el preventista de que le aceptaron o rechazaron un pedido. En "Más" ve los suyos de los últimos 30 días, con su estado y el motivo.
7. **Doble factor y suscripción:** `/calle` queda fuera de las pantallas actuales, así que tiene que usar el mismo control de acceso (`ProtectRoute`). Si no, se salteaba el doble factor obligatorio.
8. **Entrar directo a `/calle`:** vale para quien solo tiene permisos de calle. Con el módulo apagado ve un mensaje y puede cerrar sesión, sin quedar dando vueltas entre pantallas.
9. **Administrador:** puede abrir `/calle`, pero solo ve clientes si tiene el rol Preventista y una cartera, como en la spec 18.
10. **Foto:** las del teléfono pesan más de lo que acepta el servidor. Se achican en el navegador antes de enviarlas y se guardan en un espacio privado, con un link que vence.
11. **GPS impreciso:** si el teléfono informa un error mayor a 300 m, la visita se guarda sin el aviso de "lejos".
12. **Guardar ubicación:** si el cliente ya tiene una, pregunta antes de reemplazarla.
13. **Aviso de visita:** le llega solo a quien es cliente y no silenció las visitas. Uno por tienda y día, aunque la tarea corra dos veces.
14. **Fase E2E:** se suma a la 18 como 18.8 en adelante, en tamaño de teléfono.

## Restricciones globales

- **R1:** toda ruta de `/api/calle/*` comprueba que el cliente esté en la cartera del usuario. Si no, 404, también para el administrador.
- **R2:** el teléfono manda artículos y cantidades, nunca precios. El total que manda es solo para comparar.
- **R3:** con un motivo de revisión, el pedido queda `EN_REVISION` y lo decide la administración.
- **R6:** no tener ubicación nunca impide registrar una visita ni un pedido. No se guarda la ubicación fuera de la visita.
- **R7:** con el módulo apagado, 403.
- **Marketplace y pedido interno:** no cambian. Sus tests pasan sin tocar lo que esperan.
- **Migración:** solo de agregado, con autorización explícita y en la base de prueba. Nunca un reset.
- **Cierre:** un solo commit, cuando Albano lo pida, y la suite E2E completa.

## Punto de partida

| Tema | Hoy |
|---|---|
| Ruta y cartera | `rutaDelDia()` y la lectura de la cartera de un preventista (spec 18). |
| Permisos | `calle_preventa` y el rol Preventista existen. Ninguna pantalla los usa. |
| Pedido | `crearPedidoInterno()` y `enviarPedido()`. El origen `PREVENTISTA` y la acción `AGREGAR` ya están en la base; falta el código. |
| Bandeja de pedidos | Ya conoce el origen "Preventista"; falta filtrar por persona. |
| Cuenta del cliente | `leerSituacionCliente()` da saldo, vencido, atraso y pedidos en curso. |
| Aviso de visita | El tipo `VISITA` existe y se puede silenciar; nadie lo envía. |
| Cámara | El lector de códigos del POS (`CameraScannerModal`) sirve igual. |
| Fotos privadas | No hay ninguna: los espacios actuales son públicos. |

## Decisiones de implementación

- **PD1 — Datos:** `Visita` (§5.1), `OperacionCalle` (PQ2, con el modelo de la spec 20), `PedidoB2B.PreventistaUsuarioId` y `PerfilProveedor.AvisarVisita`. Nada de la parte 2. Un usuario con visitas no se borra definitivamente: se bloquea. Las visitas se borran con el cliente o el comercio.
- **PD2 — Migración `…_calle_preventista`:** dos tablas, dos columnas opcionales o con valor por defecto y el espacio privado `visitas`. No toca datos.
- **PD3 — Contexto de la calle:** `contextoCalle(req, permiso)` reúne sesión, módulo activo y acceso al depósito. Sin acceso, 403 con "Pedile al administrador que te dé acceso a Casa Central". El depósito sale del perfil, no de la sucursal que elija el teléfono.
- **PD4 — Cartera:** `clienteDeMiCartera()` es el único control de R1. Un test recorre las rutas y comprueba que ninguna lo saltee.
- **PD5 — Pedido:** `crearPedidoPreventista()` usa el mismo camino que los otros dos, sacando a una función común lo que hoy repiten. En la misma transacción crea el pedido, registra la clave y pasa la visita a `CON_PEDIDO`.
- **PD6 — Agregar (D12):** bloquea el pedido y suma renglones con el precio de hoy; los que ya estaban conservan el suyo. Reserva solo lo agregado, recalcula el total y deja el evento `AGREGAR`. Un pedido en revisión también admite agregados, sin reservar. Si se facturó en el medio, 409.
- **PD7 — Visita:** una por cliente, preventista y día. El servidor calcula la distancia con las coordenadas; el teléfono no la manda.
- **PD8 — Repetir:** copia el último pedido facturado con los precios de hoy. Lo inactivo o sin stock queda marcado y no bloquea el resto.
- **PD9 — Borrador:** en el teléfono, separado por usuario y cliente. Se borra al enviar. Guarda la clave, para que el reintento sea el mismo envío.
- **PD10 — Acceso:** `/calle` pide `calle_preventa:page` y el módulo prendido, en `modulos.ts` y `routePermissions.ts`. El ingreso directo se decide en un solo lugar, con tests de que no hay vueltas infinitas.
- **PD11 — Aviso de visita:** una parte más de la tarea de las 8:00, sin cron nuevo. Un comunicado por preventista, con las tiendas de su ruta de mañana. No cuenta para el límite diario.
- **PD12 — Panel:** suma visitas y pedidos tomados con una consulta por dato, sin depender de cuántos clientes haya.
- **PD13 — Pantallas:** barra de abajo con "Ruta", "Clientes" y "Más"; botones de 44 px como mínimo. Los modales no tapan el botón principal con el teclado abierto.

## Riesgos

| Riesgo | Cómo se cubre |
|---|---|
| Romper el pedido del Marketplace o el interno al sacar la función común | Sus tests no cambian. Se corren además las pruebas de concurrencia y la fase 14. |
| Un preventista ve clientes de otro | Un solo control (PD4), con tests de dos preventistas en cada ruta. |
| Pedido duplicado por mala señal | Clave por envío (PQ2), con prueba de dos envíos a la vez contra la base. |
| Agregar y facturar el mismo pedido a la vez | Bloqueo del pedido y prueba de concurrencia. |
| Alguien queda sin poder entrar por la redirección | Tests por tipo de usuario: solo calle, mixto, administrador, sin sucursal y con el módulo apagado. |
| El teléfono no da la ubicación o no abre la cámara | Son ayudas: todo se puede hacer sin ellas. Los dos piden conexión segura (https), que Vercel ya da. Se prueba en un teléfono real antes de usarlo con clientes. |
| La tarea de las 8:00 no llega a terminar con muchas distribuidoras | Respeta el corte de tiempo que ya tiene. Lo que falte ese día no se manda después: el aviso ya no serviría. |
| Chocar con el compañero (spec 13) | Coinciden `schema.prisma`, `src/lib/pedidos/`, el panel y las fotos privadas. Avisarle antes de migrar y traer `master` al empezar y al cerrar. |

## Puntos de control

1. **Después de T01:** migración revisada y, con autorización, aplicada.
2. **Después de T08:** toda la parte del servidor, validada antes de hacer pantallas.
3. **Al cierre:** E2E completa y revisión visual en teléfono y computadora.
