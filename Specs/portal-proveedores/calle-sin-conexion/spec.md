# 📶 Especificación Técnica (SDD): La calle sin señal

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-CALLE-006` |
| **Versión** | `1.1.0` |
| **Estado** | ✅ **APROBADA** (fase 1 de SDD; el plan y las tareas se escriben al empezar a implementarla) |
| **Fecha de actualización** | 2026-12-05 |
| **Módulos relacionados** | Módulo de calle (`/calle`), Pedidos B2B, Entregas, Cobros a rendir, PWA |
| **Mapa** | [Portal de Proveedores](../README.md): spec 24, la última de la etapa 4 |
| **Borrador de origen** | [portal-proveedores-marketplace.md](../../../docs/archivo/portal-proveedores-marketplace.md): §5.5 ("Conectividad": cola local y sincronización), §13 (etapa 4, "Preventa y autoventa sin conexión") · `PROV-D3`. **Sin CAEA**: la calle no factura (spec 19, 1.3.0), así que la facturación sin señal del borrador ya no hace falta. |
| **Depende de** | [SPEC-CALLE-002](../calle-preventista/spec.md) (preventista en `/calle`) y [SPEC-CALLE-003](../calle-reparto-caja/spec.md) (repartidor y cobros a rendir); toca la decisión D9 de [SPEC-PWA-001](../../instalar-app-pwa/spec.md) (sin service worker) |
| **Habilita** | — |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-05 | Primera versión: paquete del día en el teléfono, cola de operaciones con clave única, sincronización con las reglas del servidor, service worker solo para `/calle`. Preguntas Q1 a Q7. |
| 1.1.0 | 2026-12-05 | Spec aprobada por el usuario: D1 a D17 confirmadas y Q1 a Q7 resueltas con la propuesta. Sobre Q1, el usuario **autoriza usar el service worker en toda la app si hace falta**: se arranca solo con `/calle` (lo único que necesita trabajar sin señal), y extenderlo ya no pide preguntar, solo anotarlo en la spec que lo use. |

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
2. En "Almacén Don Pepe" no hay señal. Juan registra la visita, toma un pedido de 14 artículos, lo entrega en el momento con lo que lleva y anota $24.000 en efectivo. La pantalla muestra **"3 operaciones sin enviar"**.
3. Dos cuadras después vuelve la señal y el teléfono envía todo. El pedido reserva lo disponible, el remito se emite y Juan lo comparte por WhatsApp. El pedido aparece en Caja › Cobros con el cobro anotado.
4. Una de las operaciones no se pudo aplicar, porque el cliente ya no está en su cartera. Queda en **"Para revisar"** con el motivo.

---

## 2. Estado actual del código

Relevado el 05/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | PuntoX se instala como app (PWA) con `public/manifest.json`, **sin service worker**: la spec de la PWA lo descartó (D9) porque uno mal hecho puede dejar a los comercios con una versión vieja después de un deploy, y pidió preguntar antes de sumarlo. | [SPEC-PWA-001](../../instalar-app-pwa/spec.md) D9 y §11 |
| E2 | No se guardan datos de negocio en el teléfono: `localStorage` solo tiene preferencias (tema, aviso de instalación, sesión). No hay IndexedDB ni librerías de almacenamiento local. | `src/hooks/useInstalacionPwa.ts`, `useTheme.ts` |
| E3 | Con la spec 19: `/calle` online. El borrador del pedido se guarda en el teléfono, y sin señal "no se puede enviar" (R8). | spec 19, D8 y R8 |
| E4 | Con la spec 20: marcar paradas, cobros a rendir, gastos y rendición, todo online. | spec 20 |
| E5 | La sesión es de Supabase: el token de acceso se renueva con conexión. Las rutas toman el comercio de `getAuthContext`. | `src/lib/supabase/`, `src/proxy.ts` |
| E6 | Vercel acepta hasta 4,5 MB por request; las fotos ya se comprimen en el navegador y van a buckets privados (spec 13, D13). | specs 13 y 20 |
| E7 | Next.js 16 con App Router: las pantallas de `/calle` las arma el servidor si nadie decide otra cosa. Sin conexión, una pantalla que no está guardada no abre. | `next` 16.1 |

---

## 3. Alcance

**Incluye:**
- **Service worker solo para `/calle`**: guarda las pantallas y los archivos de `/calle` para que abran sin señal.
- **Paquete del día** en el teléfono (IndexedDB), según el rol:
  - para el preventista: ruta, cartera, fichas, artículos y precios;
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
| D2 | Pantallas que abren sin señal | Las pantallas de `/calle` **leen de una capa de datos local**:<br>• con señal, piden a la API y guardan;<br>• sin señal, leen lo guardado.<br>Ruta, ficha, pedido, devolución, carga, parada y mi rendición abren sin señal. La ficha de un cliente que no está en el paquete dice "Sin datos de este cliente: conectate". Es un cambio de cómo se construyen las pantallas de las specs 19 y 20, no de lo que hacen. | ✅ Confirmada (05/12/2026) |
| D3 | Paquete del día | `GET /api/calle/paquete` arma lo del usuario:<br>• **preventista:** la ruta de hoy, toda su cartera con la ficha (saldo, vencido, crédito disponible, último pedido, pedidos previos, papeles pendientes, ubicación), los artículos activos con **los precios de las listas de sus clientes**, el disponible y las promociones vigentes;<br>• **repartidor:** sus cargas abiertas con paradas, facturas, montos a cobrar y retiros.<br>Se baja al abrir `/calle` con señal, se **actualiza solo** cada 15 minutos mientras hay señal y con "Actualizar". Arriba se ve "Datos de las 7:40". | ✅ Confirmada (05/12/2026) |
| D4 | Datos viejos | Si el paquete **no es de hoy** (hora Argentina), arriba aparece "Tus datos son de ayer: conectate para actualizar". Se puede seguir trabajando: el servidor recalcula todo al recibir. Sin paquete (primer uso sin señal), `/calle` dice que hace falta conectarse una vez. | ✅ Confirmada (05/12/2026) |
| D5 | Qué se puede hacer sin señal | Visita, pedido, "Entregado en el momento", devolución, marcar parada (con foto o firma), cobro a rendir, gasto y "Papeles entregados". **No**: rendir, guardar ubicación del cliente (se encola), invitar a PuntoX ni nada de la oficina. Lo que necesita señal muestra "Necesitás señal para esto". | ✅ Confirmada (05/12/2026) |
| D6 | La cola | Cada operación se guarda en el teléfono con:<br>• una **clave única** generada en el teléfono;<br>• el tipo, los datos y el usuario;<br>• la **fecha y hora del teléfono**;<br>• el orden.<br>Las fotos y firmas se guardan comprimidas junto a la operación. Lo que se ve en pantalla se actualiza enseguida: el cliente pasa a "con pedido" y la parada a "entregada", con la marca **"Sin enviar"**. | ✅ Confirmada (05/12/2026) |
| D7 | Sincronizar | Al volver la señal (y cada 30 segundos mientras haya pendientes), el teléfono:<br>1. sube cada foto al bucket con un link firmado;<br>2. manda las operaciones **en orden**, de a 25, a `POST /api/calle/sincronizar`.<br>El servidor aplica cada una **en su propia transacción**, con el mismo código que la ruta online, y responde el resultado de cada una. Una operación que depende de otra (la entrega de un pedido tomado sin señal) espera a que la primera se aplique. | ✅ Confirmada (05/12/2026) |
| D8 | Nada dos veces | El servidor guarda cada clave en `OperacionCalle`. Si la clave **ya se aplicó**, devuelve el mismo resultado sin volver a hacerla. Así un envío cortado a la mitad se puede repetir sin duplicar pedidos, cobros ni bajas. | ✅ Confirmada (05/12/2026) |
| D9 | El servidor decide | Al aplicar, valen **las reglas del momento del envío**, no las del paquete:<br>• **precios:** los del servidor (nunca los del teléfono, spec 19); si cambiaron respecto de los que vio el cliente, el pedido lleva la marca "Precio distinto del que se mostró" (Q3);<br>• **reserva:** reserva lo disponible; lo que falta queda **"a reponer"**, como en la spec 8 (D4), y el preventista recibe el aviso (Q2);<br>• **crédito y deuda vencida:** si corresponde, el pedido queda **en revisión**, como online. | ✅ Confirmada (05/12/2026) |
| D10 | Entregar sin señal | "Entregado en el momento" sin señal **se permite solo si, según el paquete, el pedido no tendría motivo de revisión** (crédito y vencido). El remito se emite al sincronizar y recién ahí se puede compartir: WhatsApp también necesita señal. Si al sincronizar el pedido cae igual en revisión, queda **en revisión con la marca "Entregado"** y la administración lo resuelve antes de que pase a la caja (Q4). | ✅ Confirmada (05/12/2026) |
| D11 | Paradas y cobros | Una parada marcada sin señal se aplica al sincronizar. Si **la oficina ya la marcó**, gana la primera: la del teléfono va a "Para revisar" con "La oficina ya marcó esta parada como Entregado". Los cobros a rendir se aplican al sincronizar y recién ahí bajan la deuda. El recibo se comparte después. | ✅ Confirmada (05/12/2026) |
| D12 | Para revisar | Las operaciones que el servidor rechaza quedan en **"Para revisar"** con el motivo en lenguaje simple: "El cliente ya no está en tu cartera", "El artículo está inactivo" o "La parada ya estaba marcada". Se pueden **corregir y reenviar** (por ejemplo, sacar un artículo) o **descartar**, con confirmación. Nada se borra solo. | ✅ Confirmada (05/12/2026) |
| D13 | Fecha de lo hecho | Se guarda la **fecha y hora del teléfono** (`FechaDispositivo`) además de la del servidor. La visita cuenta para el día del teléfono (spec 19, R4), si no es futura ni de hace más de 7 días; si no, se usa la del servidor y queda marcada. | ✅ Confirmada (05/12/2026) |
| D14 | Sesión y seguridad | • La cola es **del usuario**: si en el teléfono entra otro usuario, no se envía y se avisa.<br>• **Cerrar sesión borra los datos locales**. Si hay operaciones sin enviar, avisa: "Tenés 3 operaciones sin enviar: si cerrás sesión se pierden".<br>• Si la sesión venció sin señal, se sigue trabajando; al volver la señal se pide iniciar sesión y después se envía.<br>• Se pide al navegador **almacenamiento persistente** para que no borre los datos por falta de espacio. | ✅ Confirmada (05/12/2026) |
| D15 | Rendir con pendientes | "Rendir" (spec 20) se bloquea mientras haya operaciones sin enviar o para revisar: "Tenés 3 operaciones sin enviar: conectate antes de rendir". | ✅ Confirmada (05/12/2026) |
| D16 | Panel | El panel de preventa suma, por persona, el **último envío del teléfono** ("hace 2 h") y las operaciones que llegaron con más de un día de atraso. | ✅ Confirmada (05/12/2026) |
| D17 | Dónde se guarda | IndexedDB, con la librería **`idb`** (muy chica, solo una capa sobre IndexedDB) o sin librería (Q5). Límites: el paquete del día se arma solo con las listas de precios de su cartera, y las fotos de la cola tienen un tope de 100; al llegar al tope se pide conectarse. | ✅ Confirmada (05/12/2026) |

---

## 5. Diseño técnico

### 5.1 Modelo de datos (servidor)

```prisma
enum EstadoOperacionCalle {
  APLICADA
  RECHAZADA
}

/// Una operación hecha en la calle y enviada desde el teléfono (SPEC-CALLE-006 D8)
model OperacionCalle {
  Id               BigInt               @id @default(autoincrement())
  TenantId         BigInt
  UsuarioId        BigInt
  Clave            String               @db.VarChar(40)   // generada en el teléfono
  Tipo             String               @db.VarChar(30)   // VISITA, PEDIDO, ENTREGA, DEVOLUCION, PARADA, COBRO, GASTO, PAPELES, UBICACION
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
- **Marcas "Sin enviar"** en la ruta, el pedido, la parada y el cobro hasta que se aplican.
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
    Then queda en la cola y, al sincronizar, se emite el remito y el pedido aparece en Caja › Cobros

  Scenario: Entregar sin señal a un cliente con deuda vencida
    Given el paquete dice que el cliente tiene deuda vencida
    Then Juan no puede marcar "Entregado en el momento" sin señal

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

  Scenario: Cerrar sesión con pendientes
    When Juan toca "Cerrar sesión" con 3 operaciones sin enviar
    Then ve "Tenés 3 operaciones sin enviar: si cerrás sesión se pierden"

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
| Unitario (`src/lib/calle/offline/cola.test.ts`) | Orden, dependencias, reintentos, descartar, la cola por usuario (R3, R5, R6), con IndexedDB simulada (`fake-indexeddb` en desarrollo, Q5). |
| Unitario (`src/lib/calle/offline/paquete.test.ts`) | Armado por rol, datos viejos (D4), la regla para entregar sin señal (D10). |
| Unitario (`src/lib/calle/sincronizar.test.ts`) | Aplicar cada tipo con el código online; la clave repetida (R1); rechazo con motivo; dependencias (R3). |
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
pnpm prisma:migrate        # OperacionCalle y FechaDispositivo (la aplica el líder)
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_calle_sin_conexion` | §5.1. |
| `public/calle/sw.js` o la ruta `/calle/sw.js` (nuevo) | D1; con el encabezado `Service-Worker-Allowed` en `next.config`. |
| `src/lib/calle/offline/` (nuevo): `db.ts`, `paquete.ts`, `cola.ts`, `sincronizador.ts`, `useDatosCalle.ts` | La capa de datos local (D2 a D7, D12, D14, D17). |
| `src/lib/calle/sincronizar.ts` (nuevo) | Aplicar operaciones en el servidor con el código online (D7 a D13). |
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
- **Nunca:** tomar precios del teléfono; aplicar dos veces una operación; enviar operaciones de un usuario con la sesión de otro; servir una versión vieja con señal.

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
| Q7 | Al **cerrar sesión** con operaciones sin enviar, ¿qué hacemos? | **Avisar y dejar decidir**: si confirma, se pierden. Guardarlas para el próximo usuario sería mezclar datos de dos personas. |
