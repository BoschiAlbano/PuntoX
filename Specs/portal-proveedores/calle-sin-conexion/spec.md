# 📶 Especificación Técnica (SDD): La calle sin señal

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-CALLE-006` |
| **Versión** | `1.3.1` |
| **Estado** | ✅ **APROBADA** (fase 1 de SDD): el usuario aprobó el texto el 06/12/2026 y los cambios de la 1.3.0 el 09/12/2026. El plan y las tareas se escriben al empezar a implementarla |
| **Fecha de actualización** | 2026-12-09 |
| **Módulos relacionados** | Módulo de calle (`/calle`), Pedidos B2B, Entregas, Cobros a rendir, PWA |
| **Mapa** | [Portal de Proveedores](../README.md): spec 24, la última de la etapa 4 |
| **Reglas** | [flujo-y-reglas](../flujo-y-reglas.md): es la dueña de `CALLE-7`; comparte `STOCK-9` y `CALLE-5`; usa `STOCK-8` y `CALLE-4` (spec 19) y `CALLE-2` (spec 20) |
| **Borrador de origen** | [portal-proveedores-marketplace.md](../../../docs/archivo/portal-proveedores-marketplace.md): §5.5 ("Conectividad": cola local y sincronización), §13 (etapa 4, "Preventa y autoventa sin conexión") · `PROV-D3`. **Sin CAEA**: la calle no factura (spec 19, 1.3.0), así que la facturación sin señal del borrador ya no hace falta. |
| **Depende de** | [SPEC-CALLE-002](../calle-preventista/spec.md) (preventista en `/calle`) y [SPEC-CALLE-003](../calle-reparto-caja/spec.md) (repartidor y cobros a rendir); desde 1.3.0, [SPEC-CALLE-004](../autoventa/spec.md) (autoventa, D19); toca la decisión D9 de [SPEC-PWA-001](../../instalar-app-pwa/spec.md) (sin service worker) |
| **Habilita** | — |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-05 | Primera versión: paquete del día en el teléfono, cola de operaciones con clave única, sincronización con las reglas del servidor, service worker solo para `/calle`. Preguntas Q1 a Q7. |
| 1.1.0 | 2026-12-05 | Spec aprobada por el usuario: D1 a D17 confirmadas y Q1 a Q7 resueltas con la propuesta. Sobre Q1, el usuario **autoriza usar el service worker en toda la app si hace falta**: se arranca solo con `/calle` (lo único que necesita trabajar sin señal), y extenderlo ya no pide preguntar, solo anotarlo en la spec que lo use. |
| 1.2.0 | 2026-12-05 | Cambio propuesto por la revisión del flujo completo ([flujo-y-reglas](../flujo-y-reglas.md)), con dos decisiones del usuario del 05/12/2026: la **carga del preventista** y **todo lo que se cobra en la calle es un cobro a rendir**. Falta que el usuario apruebe el texto. **Carga sin señal** (nueva D18, `STOCK-8`, `STOCK-9`, `CALLE-4`): el paquete trae la carga; sin señal se entrega solo lo que queda en ella; al sincronizar, lo entregado sale de la carga y no queda "a reponer"; se define qué pasa si el pedido cae en revisión, ya se facturó o la carga ya se cerró (con `corregirBaja()`). **Cerrar sesión** (D14, `CALLE-7`): con cobros, gastos, entregas o paradas sin enviar no se puede (la Q7 pasa a la Q8). **Clave de envío** (D8): `OperacionCalle` la crea la spec 20 (D17) y esta spec le suma la cola. El ejemplo de §1 ya no anota lo cobrado: es un cobro a rendir. Cambian §1, el estado actual, el alcance, D2, D3, D8, D10, D11, D14, el modelo, la interfaz, §6, §7, §8, §9, §11 y §12 (nueva 12.2). |
| 1.2.1 | 2026-12-06 | **Spec aprobada por el usuario** (06/12/2026): aprobó el texto completo, con las decisiones y las propuestas de las versiones anteriores. Sin cambios de contenido. |
| 1.3.0 | 2026-12-09 | Propuesta desde las [propuestas de evolución v0.4](../../../docs/Propuestas-Bugs/PROPUESTAS-EVOLUCION-PORTAL-PROVEEDORES-v0.4.md) (DIS-01, DIS-04); falta que el usuario apruebe el texto. **Autoventa sin señal** (nueva D19): la spec 22 (Q3) la dejó para esta spec, que no la tenía; `OperacionCalle.Tipo` suma `AUTOVENTA` y `ALTA_RAPIDA`. **Entrega sin señal de un pedido facturado:** usa la transición nueva T19 de [flujo-y-reglas](../flujo-y-reglas.md) 1.4.0. Preguntas Q11 a Q13. |
| 1.3.1 | 2026-12-09 | **Aprobada por el usuario** (09/12/2026): aprobó el texto completo y las preguntas tal como se propusieron. Sin cambios de contenido. |

---

## 1. Objetivo

Que el preventista y el repartidor **sigan trabajando donde no hay señal**: en el sótano de un supermercado, en un pueblo o en la ruta.

- A la mañana, con señal, el teléfono **baja su día**: ruta, clientes, precios, cargas.
- Sin señal, puede:
  - **registrar visitas**;
  - **tomar pedidos**;
  - **entregarlos en el momento**;
  - **marcar paradas**;
  - **cobrar** y **cargar gastos**.

  Todo queda guardado en el teléfono.
- Cuando vuelve la señal, el teléfono **envía todo solo**. El servidor aplica cada operación con las reglas de siempre: reserva, crédito y precios.

Nada se pierde ni se registra dos veces. Lo que el servidor no puede aplicar queda a la vista para corregirlo.

**Para quién:**
- El **preventista** y el **repartidor**, que hoy sin señal vuelven al papel.
- La **administración**, que recibe todo igual, aunque un rato más tarde.

**Éxito:**
1. A las 7:40, Juan abre `/calle` con wifi y el teléfono baja su día: 41 clientes, 320 artículos con los precios de sus clientes y la ficha de cada uno.
2. En "Almacén Don Pepe" no hay señal. Juan registra la visita, toma un pedido de 14 artículos, lo entrega en el momento con lo que lleva en su carga y cobra $24.000 en efectivo, a rendir. La pantalla muestra **"3 operaciones sin enviar"**.
3. Dos cuadras después vuelve la señal y el teléfono envía todo. El pedido se crea, lo entregado sale de su carga, el remito y el recibo se emiten y Juan los comparte por WhatsApp. El pedido aparece en Caja › Cobros con "Cobró Juan: $24.000, recibo a rendir".
4. Una de las operaciones no se pudo aplicar, porque el cliente ya no está en su cartera. Queda en **"Para revisar"** con el motivo.

---

## 2. Estado actual del código

Relevado el 05/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | PuntoX se instala como app (PWA) con `public/manifest.json`, **sin service worker**: la spec de la PWA lo descartó (D9) porque uno mal hecho puede dejar a los comercios con una versión vieja después de un deploy, y pidió preguntar antes de sumarlo. | [SPEC-PWA-001](../../instalar-app-pwa/spec.md) D9 y §11 |
| E2 | No se guardan datos de negocio en el teléfono: `localStorage` solo tiene preferencias (tema, aviso de instalación, sesión). No hay IndexedDB ni librerías de almacenamiento local. | `src/hooks/useInstalacionPwa.ts`, `useTheme.ts` |
| E3 | Con la spec 19: `/calle` online. El borrador del pedido se guarda en el teléfono, y sin señal "no se puede enviar" (R8). Desde su 1.5.0: la carga del preventista (D16) y la entrega en el momento con cobro a rendir (D9, D18). | spec 19, D8, R8, D9, D16 y D18 |
| E4 | Con la spec 20: marcar paradas, cobros a rendir, gastos y rendición, todo online. Desde su 1.4.0, `OperacionCalle` con la clave de cada envío (D17). | spec 20 |
| E5 | La sesión es de Supabase: el token de acceso se renueva con conexión. Las rutas toman el comercio de `getAuthContext`. | `src/lib/supabase/`, `src/proxy.ts` |
| E6 | Vercel acepta hasta 4,5 MB por request; las fotos ya se comprimen en el navegador y van a buckets privados (spec 13, D13). | specs 13 y 20 |
| E7 | Next.js 16 con App Router: las pantallas de `/calle` las arma el servidor si nadie decide otra cosa. Sin conexión, una pantalla que no está guardada no abre. | `next` 16.1 |

---

## 3. Alcance

**Incluye:**
- **Service worker solo para `/calle`**: guarda las pantallas y los archivos de `/calle` para que abran sin señal.
- **Paquete del día** en el teléfono (IndexedDB), según el rol:
  - para el preventista: ruta, cartera, fichas, artículos, precios y su carga;
  - para el repartidor: cargas, paradas y montos.
- **Cola de operaciones sin señal**:
  - visita;
  - pedido;
  - "Entregado en el momento";
  - devolución;
  - marcar parada (con foto o firma);
  - cobro a rendir;
  - gasto;
  - "Papeles entregados".
- **Sincronización** automática al volver la señal, con **clave única por operación** y el resultado de cada una.
- **"Para revisar"**: las operaciones que el servidor no pudo aplicar, con el motivo, para corregirlas o descartarlas.
- El estado en pantalla: "Sin señal", "3 sin enviar", "Datos de las 7:40".
- Lo que el panel suma: el último envío de cada teléfono.

**No incluye:**
- Facturar, emitir notas de crédito o usar el CAEA: la calle no factura (spec 19, 1.3.0).
- Rendir sin señal: la rendición se hace al volver (spec 20).
- Trabajar sin señal en el resto de PuntoX (POS, caja, oficina).
- Notificaciones push.
- Mapas sin conexión.

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | Service worker solo para `/calle` | Un service worker propio, con **alcance `/calle/`**, escrito a mano y sin librerías:<br>• con señal, **siempre pide la versión nueva** (red primero) y actualiza lo guardado;<br>• sin señal, usa lo guardado;<br>• cada deploy cambia su versión y borra lo viejo.<br>El resto de PuntoX sigue sin service worker, como decidió la spec de la PWA. Se cambia esa decisión solo para `/calle` (Q1); el usuario autorizó extenderlo a toda la app si hace falta. | ✅ Confirmada (05/12/2026) |
| D2 | Pantallas que abren sin señal | Las pantallas de `/calle` **leen de una capa de datos local**:<br>• con señal, piden a la API y guardan;<br>• sin señal, leen lo guardado.<br>Ruta, ficha, pedido, devolución, carga (la del repartidor y "Mi carga" del preventista), parada y mi rendición abren sin señal. La ficha de un cliente que no está en el paquete dice "Sin datos de este cliente: conectate". Es un cambio de cómo se construyen las pantallas de las specs 19 y 20, no de lo que hacen. | ✅ Confirmada (05/12/2026) |
| D3 | Paquete del día | `GET /api/calle/paquete` arma lo del usuario:<br>• **preventista:** la ruta de hoy, toda su cartera con la ficha (saldo, vencido, crédito disponible, último pedido, pedidos previos, papeles pendientes, ubicación), los artículos activos con **los precios de las listas de sus clientes**, el disponible, las promociones vigentes y, desde 1.2.0, **su carga abierta** (lo que le queda de cada artículo, spec 19, D16);<br>• **repartidor:** sus cargas abiertas con paradas, facturas, montos a cobrar y retiros.<br>Se baja al abrir `/calle` con señal, se **actualiza solo** cada 15 minutos mientras hay señal y con "Actualizar". Arriba se ve "Datos de las 7:40". | ✅ Confirmada (05/12/2026) · carga: ✅ aprobado (06/12/2026) |
| D4 | Datos viejos | Si el paquete **no es de hoy** (hora Argentina), arriba aparece "Tus datos son de ayer: conectate para actualizar". Se puede seguir trabajando: el servidor recalcula todo al recibir. Sin paquete (primer uso sin señal), `/calle` dice que hace falta conectarse una vez. | ✅ Confirmada (05/12/2026) |
| D5 | Qué se puede hacer sin señal | Visita, pedido, "Entregado en el momento", devolución, marcar parada (con foto o firma), cobro a rendir, gasto y "Papeles entregados". **No**: rendir, guardar ubicación del cliente (se encola), invitar a PuntoX ni nada de la oficina. Lo que necesita señal muestra "Necesitás señal para esto". | ✅ Confirmada (05/12/2026) |
| D6 | La cola | Cada operación se guarda en el teléfono con:<br>• una **clave única** generada en el teléfono;<br>• el tipo, los datos y el usuario;<br>• la **fecha y hora del teléfono**;<br>• el orden.<br>Las fotos y firmas se guardan comprimidas junto a la operación. Lo que se ve en pantalla se actualiza enseguida: el cliente pasa a "con pedido" y la parada a "entregada", con la marca **"Sin enviar"**. | ✅ Confirmada (05/12/2026) |
| D7 | Sincronizar | Al volver la señal (y cada 30 segundos mientras haya pendientes), el teléfono:<br>1. sube cada foto al bucket con un link firmado;<br>2. manda las operaciones **en orden**, de a 25, a `POST /api/calle/sincronizar`.<br>El servidor aplica cada una **en su propia transacción**, con el mismo código que la ruta online, y responde el resultado de cada una. Una operación que depende de otra (la entrega de un pedido tomado sin señal) espera a que la primera se aplique. | ✅ Confirmada (05/12/2026) |
| D8 | Nada dos veces | El servidor guarda cada clave en `OperacionCalle` (la tabla la crea la spec 20, D17, para los envíos con señal; esta spec le suma el estado, la fecha del teléfono y el motivo). Si la clave **ya se aplicó**, devuelve el mismo resultado sin volver a hacerla. Así un envío cortado a la mitad se puede repetir sin duplicar pedidos, cobros ni bajas. | ✅ Confirmada (05/12/2026) · tabla de la spec 20: ✅ aprobado (06/12/2026) |
| D9 | El servidor decide | Al aplicar, valen **las reglas del momento del envío**, no las del paquete:<br>• **precios:** los del servidor (nunca los del teléfono, spec 19); si cambiaron respecto de los que vio el cliente, el pedido lleva la marca "Precio distinto del que se mostró" (Q3);<br>• **reserva:** reserva lo disponible; lo que falta queda **"a reponer"**, como en la spec 8 (D4), y el preventista recibe el aviso (Q2);<br>• **crédito y deuda vencida:** si corresponde, el pedido queda **en revisión**, como online. | ✅ Confirmada (05/12/2026) |
| D10 | Entregar sin señal | "Entregado en el momento" sin señal **se permite solo si, según el paquete, el pedido no tendría motivo de revisión** (crédito y vencido). El remito se emite al sincronizar y recién ahí se puede compartir: WhatsApp también necesita señal. Si al sincronizar el pedido cae igual en revisión, queda **en revisión con la marca "Entregado"** y la administración lo resuelve antes de que pase a la caja (Q4). Desde 1.2.0, solo con lo que le queda en la carga; lo que pasa al sincronizar está en D18. | ✅ Confirmada (05/12/2026) · carga: ✅ aprobado (06/12/2026) |
| D11 | Paradas y cobros | Una parada marcada sin señal se aplica al sincronizar. Si **la oficina ya la marcó**, gana la primera: la del teléfono va a "Para revisar" con "La oficina ya marcó esta parada como Entregado". Los cobros a rendir se aplican al sincronizar y recién ahí bajan la deuda; el cobro al entregar en el momento se aplica con su entrega y espera la factura del pedido (spec 20, D14). El recibo se comparte después. | ✅ Confirmada (05/12/2026) · cobro al entregar: ✅ aprobado (06/12/2026) |
| D12 | Para revisar | Las operaciones que el servidor rechaza quedan en **"Para revisar"** con el motivo en lenguaje simple: "El cliente ya no está en tu cartera", "El artículo está inactivo" o "La parada ya estaba marcada". Se pueden **corregir y reenviar** (por ejemplo, sacar un artículo) o **descartar**, con confirmación. Nada se borra solo. | ✅ Confirmada (05/12/2026) |
| D13 | Fecha de lo hecho | Se guarda la **fecha y hora del teléfono** (`FechaDispositivo`) además de la del servidor. La visita cuenta para el día del teléfono (spec 19, R4), si no es futura ni de hace más de 7 días; si no, se usa la del servidor y queda marcada. | ✅ Confirmada (05/12/2026) |
| D14 | Sesión y seguridad | • La cola es **del usuario**: si en el teléfono entra otro usuario, no se envía y se avisa.<br>• **Cerrar sesión borra los datos locales**. Desde 1.2.0 (`CALLE-7`), con **cobros, gastos, entregas en el momento o paradas sin enviar no se puede cerrar sesión**: "Tenés 2 cobros sin enviar: conectate antes de cerrar sesión", porque perderlos dejaría plata o mercadería sin registrar. Con otras operaciones sin enviar (visitas, pedidos, devoluciones, papeles), avisa: "Tenés 3 operaciones sin enviar: si cerrás sesión se pierden".<br>• Si la sesión venció sin señal, se sigue trabajando; al volver la señal se pide iniciar sesión y después se envía.<br>• Se pide al navegador **almacenamiento persistente** para que no borre los datos por falta de espacio. | ✅ Confirmada (05/12/2026) · cerrar sesión: ✅ aprobado (06/12/2026) |
| D15 | Rendir con pendientes | "Rendir" (spec 20) se bloquea mientras haya operaciones sin enviar o para revisar: "Tenés 3 operaciones sin enviar: conectate antes de rendir". | ✅ Confirmada (05/12/2026) |
| D16 | Panel | El panel de preventa suma, por persona, el **último envío del teléfono** ("hace 2 h") y las operaciones que llegaron con más de un día de atraso. | ✅ Confirmada (05/12/2026) |
| D17 | Dónde se guarda | IndexedDB, con la librería **`idb`** (muy chica, solo una capa sobre IndexedDB) o sin librería (Q5). Límites: el paquete del día se arma solo con las listas de precios de su cartera, y las fotos de la cola tienen un tope de 100; al llegar al tope se pide conectarse. | ✅ Confirmada (05/12/2026) |
| D18 | Carga y entrega sin señal (1.2.0, `STOCK-8`, `STOCK-9`, `CALLE-4`, `CALLE-7`) | • El paquete del preventista trae **su carga abierta**. Sin señal, "Entregado en el momento" deja entregar solo lo que le queda según el paquete ("Te quedan 3 en la carga") y lo descuenta enseguida de "Mi carga", con la marca "Sin enviar".<br>• Al sincronizar valen la carga y las reglas del servidor (D9): lo entregado sale de la carga y pasa a la reserva del pedido. Un pedido tomado y entregado sin señal **no queda "a reponer"** ni manda ese aviso (`STOCK-9`).<br>• Si el pedido **cae en revisión** al sincronizar, la entrega se aplica igual, porque la mercadería ya la tiene el cliente: sale de la carga y el pedido queda en revisión con la marca "Entregado" (Q4). La administración lo acepta para que pase a la caja o, si la mercadería vuelve, deshace la entrega (spec 19, D19); no lo puede rechazar (spec 19, D9).<br>• Si el pedido **ya se facturó** y no salió en el reparto, la entrega se aplica: sale de la carga, el pedido pasa a `ENTREGADO` (sale de "Para entregar"), se fija el vencimiento del contra entrega (`CTA-4`) y el cobro se aplica a la factura, sin esperar. El stock no se toca, porque bajó al facturar.<br>• Si la **carga ya se cerró** (la vuelta se registró antes de sincronizar), la entrega se aplica contra el faltante de esa carga: la baja "Faltante en calle" baja en lo entregado y ese stock vuelve (`corregirBaja()`, §5.1). Así el preventista no queda con un faltante de lo que entregó.<br>• Si no se puede aplicar (el pedido salió en el reparto, se entregó, se canceló o se anuló, o la carga no alcanza), va a **"Para revisar"** con el motivo y la mercadería sigue contando en su carga hasta que se resuelva: la administración marca "No entregado" la parada del reparto, o arma un pedido interno con lo entregado, y el preventista reenvía la entrega.<br>La pantalla de la vuelta (spec 19, D17) muestra "Último envío del teléfono de Juan: hace 2 h" (D16), para no cerrar la carga con entregas sin enviar. | ✅ Aprobada (06/12/2026) |
| D19 | Autoventa sin señal (1.3.0, spec 22 Q3) | Con las reglas que fijó la spec 22 (Q3) y las de la entrega sin señal (D18):<br>• se vende **solo lo que queda en la carga** según el paquete (`CALLE-4`), y se descuenta enseguida de "Mi carga" con la marca "Sin enviar";<br>• **contado**, siempre; **cuenta corriente**, solo si según el paquete el cliente no tiene deuda vencida y le alcanza el crédito (como Q4);<br>• el **alta rápida** sin señal se guarda en el teléfono y se crea al sincronizar, antes que la venta que la usa (`ALTA_RAPIDA` y después `AUTOVENTA`, en ese orden en la cola); si el CUIT o DNI ya existe, la venta se asigna al cliente existente (el 409 de la spec 22) y queda con la marca "Para revisar: alta rápida" (Q12);<br>• al sincronizar valen las reglas del servidor (D9) y la operación se aplica igual, porque la mercadería ya la tiene el cliente: el pedido queda `PENDIENTE`, entregado en la calle (T3), nunca en revisión. Si el cliente ya no estaba al día, la marca "Para revisar: vendida sin señal" se ve en "Pedidos para facturar" y la caja decide al facturar (Q13);<br>• el cobro es un cobro a rendir, como siempre (`CALLE-2`). Cerrar sesión con autoventas sin enviar no se permite (`CALLE-7`). | ✅ Aprobada (09/12/2026) |

---

## 5. Diseño técnico

### 5.1 Modelo de datos (servidor)

```prisma
enum EstadoOperacionCalle {
  APLICADA
  RECHAZADA
}

/// Una operación enviada desde /calle. La tabla la crea la spec 20 (D17: Clave, Tipo y Resultado);
/// esta spec le suma Estado, FechaDispositivo y Motivo para la cola sin señal (D8).
model OperacionCalle {
  Id               BigInt               @id @default(autoincrement())
  TenantId         BigInt
  UsuarioId        BigInt
  Clave            String               @db.VarChar(40)   // generada en el teléfono
  Tipo             String               @db.VarChar(30)   // VISITA, PEDIDO, ENTREGA, DEVOLUCION, PARADA, COBRO, GASTO, PAPELES, UBICACION, AUTOVENTA, ALTA_RAPIDA (1.3.0)
  Estado           EstadoOperacionCalle
  FechaDispositivo DateTime
  FechaRecepcion   DateTime             @default(now())
  Resultado        Json                 // ids creados o el motivo del rechazo
  Motivo           String?              @db.VarChar(300)

  @@unique([TenantId, UsuarioId, Clave])
  @@index([TenantId, UsuarioId, FechaRecepcion])
}

model Visita {            // spec 19
  // ...campos actuales
  FechaDispositivo DateTime?
}
```

- Las operaciones online siguen igual. Desde `/calle`, toda escritura lleva su clave, para que el mismo código sirva con y sin señal.
- `corregirBaja(tx, { tenantId, bajaArticuloId, cantidad })` (núcleo, en `src/lib/stock/bajas.ts`, junto a `registrarBaja()` de la spec 11): resta esa cantidad de una baja, sin dejarla negativa, y la devuelve al stock de su sucursal. La usa D18 para una entrega que llega con la carga cerrada; no sabe de cargas ni de pedidos (`SIS-4`).
- En el teléfono (IndexedDB): `paquete` (lo del día y su fecha), `cola` (operaciones pendientes, en orden), `revisar` (las rechazadas) y `archivos` (fotos y firmas).

### 5.2 Rutas

| Ruta | Métodos | Permiso | Para qué |
|---|---|---|---|
| `/api/calle/paquete` | GET | `calle_preventa:get` o `calle_reparto:get` | El paquete del día según los permisos del usuario (D3). |
| `/api/calle/sincronizar` | POST | `calle_preventa:set` o `calle_reparto:set`, según el tipo de cada operación | Hasta 25 operaciones en orden; responde el resultado de cada una (D7 a D13). |
| `/api/calle/archivos` | POST | `calle_preventa:set` o `calle_reparto:set` | Link firmado para subir una foto o firma antes de su operación. |
| `/calle/sw.js` | — | Público | El service worker de `/calle` (D1), con `Service-Worker-Allowed: /calle/`. |

Las de `/api/calle/*` responden 403 con el módulo apagado (spec 18, R1). Van a [docs/API.md](../../../docs/API.md), a `permisos-rutas.test.ts` y a `tipo-comercio-rutas.test.ts`.

### 5.3 Reglas

1. **R1. Una vez:** una clave se aplica una sola vez; repetirla devuelve el mismo resultado (D8).
2. **R2. El servidor manda:** precios, reserva, crédito, cartera y permisos se controlan al aplicar, con el mismo código que online (D9).
3. **R3. En orden:** las operaciones de un usuario se aplican en el orden en que se hicieron; una que depende de otra rechazada también se rechaza, con el motivo.
4. **R4. Cada una en su transacción:** el rechazo de una no frena a las siguientes que no dependen de ella.
5. **R5. Nada se borra solo:** una operación sale de la cola solo cuando el servidor la aplicó, o cuando el usuario la descarta.
6. **R6. Del usuario:** la cola y el paquete son del usuario que inició sesión; con otro usuario no se envían ni se muestran.
7. **R7. Versión nueva con señal:** el service worker nunca sirve una versión vieja si hay señal (D1).
8. **R8. Solo `/calle`:** el service worker no controla ninguna otra pantalla de PuntoX.

### 5.4 Interfaz

**`/calle`**
- **Barra de estado** arriba:
  - con señal: "Datos de las 7:40";
  - sin señal: **"Sin señal · 3 sin enviar"**;
  - al enviar: "Enviando 3…";
  - con rechazos: "1 para revisar" en rojo.
- **Marcas "Sin enviar"** en la ruta, el pedido, la parada, el cobro y "Mi carga" (D18) hasta que se aplican.
- **Para revisar**: la lista con el motivo, y en cada una "Corregir" o "Descartar".
- **Después de enviar**: "Remitos para compartir" y "Recibos para compartir", con lo que se hizo sin señal.
- Al cerrar sesión con pendientes, el aviso de D14.

**Oficina**
- Panel de preventa: "Último envío del teléfono" por persona.
- En el pedido o la parada: "Hecho sin señal a las 10:12, recibido a las 10:31".

---

## 6. Criterios de aceptación

```gherkin
Feature: La calle sin señal

  Scenario: Bajar el día
    Given Juan abre /calle con señal
    Then el teléfono guarda su ruta, su cartera con las fichas y los artículos con los precios de sus clientes
    And arriba dice "Datos de las 7:40"

  Scenario: Tomar un pedido sin señal
    Given Juan bajó su día y se queda sin señal
    When registra la visita y toma un pedido en "Almacén Don Pepe"
    Then la pantalla muestra "Sin señal · 2 sin enviar" y el cliente aparece "con pedido · sin enviar"
    When vuelve la señal
    Then el teléfono envía las dos operaciones y la administración ve el pedido

  Scenario: Envío cortado a la mitad
    Given el teléfono envió un pedido y se cortó antes de recibir la respuesta
    When lo vuelve a enviar con la misma clave
    Then el servidor responde el mismo pedido y no crea otro

  Scenario: Ya no hay stock al sincronizar
    Given Juan tomó sin señal 10 cajas de yerba y al sincronizar hay 6 disponibles
    Then el pedido reserva 6, deja 4 "a reponer" y Juan recibe el aviso

  Scenario: El precio cambió
    Given el precio de la yerba cambió entre que Juan bajó el día y el envío
    Then el pedido se crea con el precio del servidor y la marca "Precio distinto del que se mostró"

  Scenario: Entregar sin señal
    Given un pedido tomado sin señal a un cliente sin deuda vencida y con crédito
    When Juan lo marca "Entregado en el momento"
    Then su carga lo descuenta enseguida y la entrega queda en la cola
    And al sincronizar lo entregado sale de la carga sin quedar "a reponer", se emite el remito y el pedido aparece en Caja › Cobros

  Scenario: Entregar sin señal a un cliente con deuda vencida
    Given el paquete dice que el cliente tiene deuda vencida
    Then Juan no puede marcar "Entregado en el momento" sin señal

  Scenario: Entregar sin señal más de lo que queda en la carga
    Given según el paquete a Juan le quedan 3 gaseosas en la carga
    When intenta entregar 5 sin señal
    Then ve "Te quedan 3 en la carga" y no se encola nada

  Scenario: La entrega cae en revisión al sincronizar
    Given Juan entregó sin señal un pedido y al sincronizar el cliente supera su crédito
    Then la entrega se aplica igual y lo entregado sale de su carga
    And el pedido queda en revisión con la marca "Entregado" y no se puede rechazar

  Scenario: La entrega llega con la carga cerrada
    Given Juan entregó 2 gaseosas sin señal
    And la administración registró la vuelta antes de que el teléfono sincronizara, con un faltante de 2
    When el teléfono sincroniza
    Then la entrega se aplica, la baja "Faltante en calle" queda en 0 y el stock recupera las 2

  Scenario: Parada que ya marcó la oficina
    Given Pedro marcó sin señal la parada de "Kiosco Sur"
    And la oficina la marcó antes como Entregado
    When el teléfono sincroniza
    Then la operación de Pedro queda en "Para revisar" con "La oficina ya marcó esta parada como Entregado"

  Scenario: Cobro sin señal
    When Pedro cobra $50.000 sin señal
    Then la deuda del cliente baja recién al sincronizar
    And el cobro queda en su rendición, con el recibo para compartir

  Scenario: Rendir con pendientes
    Given Pedro tiene 2 operaciones sin enviar
    Then "Rendir" muestra "Tenés 2 operaciones sin enviar: conectate antes de rendir"

  Scenario: Otro usuario en el mismo teléfono
    Given quedaron operaciones de Juan sin enviar
    When Ana inicia sesión en ese teléfono
    Then no ve los datos de Juan y no se envían a su nombre

  Scenario: Cerrar sesión con visitas sin enviar
    When Juan toca "Cerrar sesión" con 3 visitas sin enviar
    Then ve "Tenés 3 operaciones sin enviar: si cerrás sesión se pierden"

  Scenario: Cerrar sesión con cobros sin enviar
    When Juan toca "Cerrar sesión" con 2 cobros sin enviar
    Then ve "Tenés 2 cobros sin enviar: conectate antes de cerrar sesión" y no puede cerrarla

  Scenario: Versión nueva después de un deploy
    Given hay una versión nueva de PuntoX
    When Juan abre /calle con señal
    Then ve la versión nueva, no la guardada

  Scenario: El resto de PuntoX no cambia
    When un usuario abre el POS o la caja
    Then no hay service worker que los controle
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Unitario (`src/lib/calle/offline/cola.test.ts`) | Orden, dependencias, reintentos, descartar, la cola por usuario (R3, R5, R6) y no cerrar sesión con cobros, gastos, entregas o paradas sin enviar (D14), con IndexedDB simulada (`fake-indexeddb` en desarrollo, Q5). |
| Unitario (`src/lib/calle/offline/paquete.test.ts`) | Armado por rol, datos viejos (D4), la regla para entregar sin señal (D10) y la carga del paquete (D18). |
| Unitario (`src/lib/calle/sincronizar.test.ts`) | Aplicar cada tipo con el código online; la clave repetida (R1); rechazo con motivo; dependencias (R3). Desde 1.2.0, los casos de D18: en revisión, ya facturado, carga cerrada con `corregirBaja()` y "Para revisar". |
| API (`calle/paquete`, `calle/sincronizar`, `calle/archivos`) | Permisos por tipo de operación, multi-tenant, cartera, lote de 25, cada caso de D9 a D11. Se suman a `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts`. |
| Service worker | Red primero con señal, lo guardado sin señal, limpieza de versiones viejas, alcance solo `/calle/` (R7, R8). |
| E2E | La fase de preventa suma, con `setOffline` de Playwright y viewport de teléfono: bajar el día, cortar la señal, visita, pedido y entrega, volver la señal y ver todo en la oficina; parada y cobro del repartidor sin señal. Se corre también la fase 1 (login) para ver que fuera de `/calle` no hay service worker. Suite completa al cerrar. |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/calle src/app/api/calle
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate        # Estado, FechaDispositivo y Motivo de OperacionCalle (la tabla la crea la spec 20) y FechaDispositivo de la visita (la aplica el líder)
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_calle_sin_conexion` | §5.1. |
| `public/calle/sw.js` o la ruta `/calle/sw.js` (nuevo) | D1; con el encabezado `Service-Worker-Allowed` en `next.config`. |
| `src/lib/calle/offline/` (nuevo): `db.ts`, `paquete.ts`, `cola.ts`, `sincronizador.ts`, `useDatosCalle.ts` | La capa de datos local (D2 a D7, D12, D14, D17). |
| `src/lib/calle/sincronizar.ts` (nuevo) | Aplicar operaciones en el servidor con el código online (D7 a D13 y D18). |
| `src/lib/stock/bajas.ts` (spec 11) | `corregirBaja()` (D18). |
| `src/app/api/calle/paquete`, `sincronizar`, `archivos` (nuevos) | §5.2. |
| Pantallas de `/calle` (specs 19 y 20) | Leer y escribir a través de la capa local; barra de estado; "Para revisar". |
| Panel de preventa | D16. |
| `Specs/instalar-app-pwa/spec.md` | Nota: el service worker de `/calle` es la excepción a su D9. |
| `docs/API.md`, documento del portal | Documentación. |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md). El servidor aplica las operaciones con las mismas funciones que las rutas online, sin una segunda versión de las reglas. Lo del teléfono vive en `src/lib/calle/offline/`. Textos simples: "Sin señal", "3 sin enviar", "Para revisar", "Datos de las 7:40", "Necesitás señal para esto".

---

## 11. Límites

- **Siempre:** clave única por operación (R1); reglas del servidor al aplicar (R2); service worker con red primero (R7) y, mientras nadie lo extienda, solo en `/calle` (R8); probar con `setOffline`; la suite completa al cerrar.
- **Preguntar antes:** sumar dependencias además de `idb` y `fake-indexeddb`; facturar o emitir comprobantes fiscales sin señal; borrar operaciones sin que el usuario lo pida.
- **Nunca:** tomar precios del teléfono; aplicar dos veces una operación; enviar operaciones de un usuario con la sesión de otro; dejar cerrar sesión con cobros, gastos, entregas o paradas sin enviar; servir una versión vieja con señal.

---

## 12. Preguntas abiertas

### 12.1 Resueltas con el usuario (05/12/2026)

Todas se aprobaron con la propuesta. En Q1, además, el usuario autorizó el service worker en toda la app si hace falta.

| # | Pregunta | Decisión |
|---|---|---|
| Q1 | La spec de la PWA decidió **no tener service worker**. Sin él, las pantallas no abren sin señal. ¿Lo sumamos? | **Sí, solo para `/calle`** y escrito a mano: con señal siempre trae la versión nueva, así se evita el problema de la versión vieja que motivó esa decisión. El resto de PuntoX sigue sin service worker. |
| Q2 | Si al sincronizar ya **no hay stock** para todo el pedido, ¿qué pasa? | **Se reserva lo que hay y el resto queda "a reponer"**, como ya pasa en la spec 8 con los artículos que se pueden pedir sin stock, y el preventista recibe el aviso para hablar con el cliente. Rechazar el pedido entero obligaría a volver a tomarlo. |
| Q3 | Si el **precio cambió** entre que bajó el día y el envío, ¿qué precio vale? | **El del servidor**, como siempre (nunca el del teléfono), con la marca "Precio distinto del que se mostró" para que la administración lo vea antes de facturar. En el día los cambios programados se aplican a las 00:05, así que es raro. |
| Q4 | ¿Se puede **entregar en el momento sin señal**? | **Sí, solo si según los datos del paquete el cliente no tiene deuda vencida y le alcanza el crédito.** Si al sincronizar igual cae en revisión, queda en revisión con la marca "Entregado" y lo resuelve la administración. |
| Q5 | ¿Sumamos la librería **`idb`** para IndexedDB (y `fake-indexeddb` solo para los tests)? | **Sí**: son muy chicas y evitan errores con la API de IndexedDB, que es incómoda. La alternativa es escribir esa capa a mano. |
| Q6 | ¿Cada cuánto se **actualiza el paquete** con señal? | **Cada 15 minutos y al tocar "Actualizar"**, así el disponible y los saldos no quedan muy viejos. |
| Q7 | Al **cerrar sesión** con operaciones sin enviar, ¿qué hacemos? | **Cambió en 1.2.0 (Q8).** Era: **avisar y dejar decidir**: si confirma, se pierden. Guardarlas para el próximo usuario sería mezclar datos de dos personas. |

### 12.2 De la revisión del flujo completo (05/12/2026)

Eran propuestas de esta revisión (la carga en el paquete sigue a la decisión del usuario sobre la carga del preventista); el usuario las **aprobó el 06/12/2026**.

| # | Pregunta | Decisión |
|---|---|---|
| Q8 | ¿Se puede cerrar sesión con cobros o entregas sin enviar? (reemplaza la Q7 para esas operaciones) | **Propuesta: no** (`CALLE-7`). Perderlas deja un recibo sin registrar con la plata en manos del preventista, o mercadería entregada que su carga sigue contando. Con visitas, pedidos, devoluciones o papeles, se avisa como antes (D14). |
| Q9 | ¿Qué pasa con una entrega sin señal que llega cuando la vuelta de la carga ya se registró? | **Propuesta:** se aplica contra el faltante de esa carga: la baja baja y el stock vuelve (D18). |
| Q10 | ¿Y si al sincronizar el pedido ya se facturó, salió en el reparto o se canceló? | **Propuesta:** facturado y sin salir, se aplica y el pedido pasa a entregado; en los otros casos, "Para revisar", con la salida que propone D18. |

### 12.3 Preguntas de la 1.3.0 (09/12/2026)

El usuario las **aprobó el 09/12/2026** tal como se propusieron.

| # | Pregunta | Propuesta |
|---|---|---|
| Q11 | Un pedido facturado que se entrega sin señal con **menos** de lo facturado (no le alcanzó la carga), ¿cómo queda? | **`ENTREGADO_PARCIAL`** con el motivo "Faltante en la carga" y la NC por emitir en la caja, como la entrega parcial del reparto (T14, T19). |
| Q12 | Un alta rápida sin señal con un CUIT o DNI que ya existe, ¿qué pasa? | **La venta va al cliente existente** y queda "Para revisar: alta rápida", para que la administración confirme que es el mismo. No se crea un duplicado. |
| Q13 | Una autoventa a cuenta corriente sin señal de un cliente que, al sincronizar, ya no estaba al día, ¿qué pasa? | **Se aplica igual** (la mercadería ya se entregó) con la marca "Para revisar: vendida sin señal"; la caja decide al facturar. La autoventa nunca queda en revisión (T3). |
