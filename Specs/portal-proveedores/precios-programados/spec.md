# 🗓️ Especificación Técnica (SDD): Cambios de precio programados

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-PREC-001` *(núcleo compartido)* |
| **Versión** | `1.2.0` |
| **Estado** | ✅ **APROBADA** (fase 1 de SDD). El 28/12/2026 el usuario aprobó la 1.2.0 con el [plan](plan.md) y las [tareas](task.md). 🟢 Implementada y cerrada el 28/12/2026 |
| **Fecha de actualización** | 2026-12-28 |
| **Módulos relacionados** | Artículos y precios (actualizar precios), Listas de precios, Tareas programadas, Comunicados (solo proveedor), Marketplace (carrito y catálogo) |
| **Mapa** | [Portal de Proveedores](../README.md) — spec 17, etapa 3 |
| **Borrador de origen** | [portal-proveedores-marketplace.md](../../../docs/archivo/portal-proveedores-marketplace.md) §3.10, §2.2 (núcleo compartido), §2.6.3 (`/productos/precios-programados`), §8.2 (`CambioPrecioProgramado`, `CambioPrecioProgramadoDetalle`), §10.1 (`/api/cron/precios-programados`), §12 ("Cambio de precio programado") · `PROV-D15` |
| **Depende de** | Nada del portal para lo central (usa la actualización masiva de hoy). El comunicado usa [SPEC-PROV-012](../seguir-comunicados/spec.md); el aviso en el carrito, [SPEC-PROV-005](../pedidos-b2b-reserva/spec.md) |
| **Habilita** | — |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-04 | Borrador: relevamiento, decisiones D1 a D12 propuestas y preguntas Q1 a Q6. |
| 1.1.0 | 2026-12-04 | Spec aprobada por el usuario: D1 a D12 confirmadas y Q1 a Q6 resueltas con la propuesta (precio calculado al programar; se aplica aunque haya cambiado, con marca; aviso en el carrito siempre; 00:05 hora Argentina; historial también de "Aplicar ahora"; núcleo para todos los comercios). |
| 1.2.0 | 2026-12-28 | Aprobada por el usuario con el plan: Q7 a Q11 (PQ1 a PQ5 del plan) y las once correcciones, en §12.1 y §12.2. Se ajustan los ejemplos (la regla sobre listas mueve el margen, no el precio), D8, D10, el modelo, las rutas y los criterios. |

---

## 1. Objetivo

Que cualquier comercio, tienda o proveedor, pueda **programar un cambio de precios** para una fecha ("los lácteos suben 8 % desde el lunes 07/12") en lugar de aplicarlo en el momento. Además:
- queda un **historial** de los cambios masivos;
- el proveedor puede **avisar a sus clientes con anticipación**, y el carrito les muestra lo que va a cambiar.

En el rubro, las listas cambian varias veces por mes y los aumentos sin aviso generan reclamos (`PROV-D15`). Es **núcleo compartido**: una tienda también lo usa para preparar el aumento del lunes un viernes a la tarde.

**Para quién:**
- **Cualquier comercio**, que hoy tiene que entrar el mismo día a actualizar los precios.
- El **proveedor**, que además quiere avisar a sus clientes.
- La **tienda cliente**, que quiere saber qué va a subir para comprar antes.

**Éxito:**
1. El miércoles, "Distribuidora Norte" elige los 40 lácteos, aplica +8 % al costo (las listas suben lo mismo, con su margen) y elige "Programar para el lunes 07/12". Ve la vista previa y marca "Avisar a mis clientes".
2. Sus clientes reciben "Desde el lunes 07/12 actualizamos los precios de 40 lácteos", con el precio actual y el nuevo de su lista.
3. "Kiosco Central" ve en el carrito "Sube el 07/12 a $10.800" y envía el pedido el viernes con el precio viejo.
4. El lunes a la madrugada se aplican los precios; el pedido del viernes conserva su precio.
5. En "Cambios de precio" queda el registro: quién, cuándo, cuántos artículos y cuántos se omitieron.

---

## 2. Estado actual del código

Relevado el 04/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | **Actualizar precios** (`/productos/actualizar-precios`) cambia los precios de varios artículos de una vez:<br>• **en qué:** todas las listas, una lista o el costo;<br>• **cómo:** porcentaje o monto fijo, para arriba o para abajo, con redondeo opcional (`ceil`, `ceil_99`, `floor`);<br>• **con el costo**, las listas se recalculan con su margen.<br>Lo aplica **en el momento**, en una transacción, con `productos:set`. **No queda registro** de qué se cambió. | `api/precios/actualizar-masivo/route.ts`, `actualizar-precios.schema.ts`, `components/productos/ActualizarPrecios/` |
| E2 | `PrecioLista` guarda `PrecioFinal` y `PorcentajeGanancia` por artículo y lista; `Articulo.PrecioCosto`. Una compra también cambia el costo y recalcula las listas. | `prisma/schema.prisma`, `api/compras/route.ts` |
| E3 | Las tareas programadas corren **una vez por día** (Vercel Hobby), y Vercel puede ejecutarlas en cualquier momento dentro de la hora fijada. | `vercel.json` |
| E4 | Con la spec 8, el pedido guarda el precio del momento del envío. Con la spec 15, existen el comunicado `CAMBIO_PRECIO`, sus audiencias y el límite diario. | specs 8 y 15 |

---

## 3. Alcance

**Incluye:**
- En **Actualizar precios**: elegir **"Aplicar ahora"** o **"Programar"** con una fecha.
- **`CambioPrecio`** con el detalle por artículo y lista: los precios **anteriores y nuevos**, calculados al programar.
- La tarea diaria que aplica los cambios del día, y **"Aplicar ahora"** sobre uno programado.
- La pantalla **"Cambios de precio"** (`/productos/cambios-precio`): programados, aplicados y cancelados, con su detalle.
- Para el proveedor: el **comunicado** `CAMBIO_PRECIO` y el **aviso en el catálogo y el carrito** de sus clientes.

**No incluye:**
- Programar a una **hora** exacta (necesita tareas más frecuentes; va al ROADMAP).
- Cambios de precio por artículo desde su ficha (siguen siendo en el momento).
- Deshacer un cambio aplicado: se programa uno nuevo en sentido contrario.
- Historial de los cambios de precio que hacen las compras o la ficha del artículo.

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | Cuándo | En el paso de confirmación de Actualizar precios: **"Aplicar ahora"** (como hoy) o **"Programar para"** un día **posterior a hoy** (hora Argentina). Se aplica ese día a la madrugada (D5). | ✅ Confirmada (04/12/2026) |
| D2 | Qué se guarda | `CambioPrecio` (fecha de vigencia, descripción, la regla usada, estado, usuario) y un `CambioPrecioDetalle` por artículo y lista (o por costo), con el **precio anterior** y el **nuevo**, ya calculados y redondeados. Lo que se anuncia es exactamente lo que se aplica (Q1). | ✅ Confirmada (04/12/2026) |
| D3 | Historial también de lo inmediato | "Aplicar ahora" también crea su `CambioPrecio`, ya **aplicado**. Así la pantalla de cambios de precio es el historial de todas las actualizaciones masivas. | ✅ Confirmada (04/12/2026) |
| D4 | Estados | `PROGRAMADO` → `APLICADO` o `CANCELADO`. Un programado se puede **cancelar** o **aplicar ahora** hasta que se aplique. No se edita: se cancela y se programa de nuevo. Uno aplicado no se deshace. | ✅ Confirmada (04/12/2026) |
| D5 | La tarea diaria | `/api/cron/precios-programados`, programada a las **00:05 hora Argentina** (03:05 UTC). Aplica los `PROGRAMADO` con fecha de hoy o anterior, del más viejo al más nuevo (por fecha y después por número). Si Vercel la corre más tarde dentro de esa hora, no cambia nada. | ✅ Confirmada (04/12/2026) |
| D6 | Cómo se aplica | Cada renglón del detalle escribe su precio nuevo (en el costo, `PrecioCosto`; en una lista, `PrecioFinal` y `PorcentajeGanancia`) y queda marcado como aplicado. Se trabaja **por lotes** de 500 renglones, cada uno en su transacción. Si la tarea se corta, la próxima corrida sigue desde el primer renglón sin aplicar. El cambio queda `APLICADO` cuando no queda ninguno pendiente. | ✅ Confirmada (04/12/2026) |
| D7 | Si el precio cambió mientras tanto | Al aplicar, si el precio actual ya no es el **anterior** guardado (por ejemplo, una compra cambió el costo), **igual se aplica el nuevo** y el renglón queda marcado **"Había cambiado"**. La pantalla muestra cuántos. Un artículo dado de baja o una lista borrada se **omiten** y también se cuentan (Q2). | ✅ Confirmada (04/12/2026) |
| D8 | Dos cambios para el mismo artículo | Se permiten. Al programar, si un artículo ya tiene otro cambio programado, la vista previa lo avisa ("12 artículos ya tienen un cambio programado para el 05/12"). Se aplican en orden (D5), así que gana el último: los dos se calculan sobre el precio de hoy y no se suman (Q8). "Aplicar ahora" da el mismo aviso (C1). | ✅ Confirmada (04/12/2026) |
| D9 | Pantalla "Cambios de precio" | `/productos/cambios-precio` (`GenericTable`):<br>• **listado:** fecha de vigencia, descripción, regla ("+8 % al costo, redondeo a $99"), artículos, estado, usuario y resultados (aplicados, omitidos, "había cambiado");<br>• **detalle:** cada artículo con su precio anterior y el nuevo por lista;<br>• **acciones:** cancelar y aplicar ahora.<br>Permisos: `productos:get` para ver, `productos:set` para programar, cancelar y aplicar. | ✅ Confirmada (04/12/2026) |
| D10 | Aviso a los clientes (solo proveedor) | Al programar, el proveedor puede marcar **"Avisar a mis clientes"**. Se crea un comunicado `CAMBIO_PRECIO` (spec 15) que:<br>• sale **enseguida**;<br>• va a los **clientes** (se puede elegir otra audiencia; si el cambio es de una sola lista, propone los de esa lista, C4);<br>• dice "Desde el lunes 07/12 actualizamos los precios de 40 artículos";<br>• lleva hasta 20 artículos enlazados.<br>En la novedad, la tienda ve **todos** los artículos con su precio actual y el nuevo **de su lista**. Cuenta para el límite diario (como en la spec 16). | ✅ Confirmada (04/12/2026) |
| D11 | Aviso en el catálogo y el carrito | Para una tienda cliente, si un artículo tiene un cambio programado en **su lista**, el catálogo y el carrito muestran **"Sube el 07/12 a $10.800"** (o "Baja el…"). El pedido enviado antes de la fecha conserva su precio (spec 8). Si el proveedor no avisó con un comunicado, el aviso en el carrito **igual se muestra** (Q3). | ✅ Confirmada (04/12/2026) |
| D12 | Promociones | Un precio especial (spec 16) no cambia con un cambio programado. Un porcentaje de promoción se calcula sobre el precio de lista que esté vigente ese día. | ✅ Confirmada (04/12/2026) |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
enum EstadoCambioPrecio {
  PROGRAMADO
  APLICADO
  CANCELADO
}

/// Núcleo compartido (SPEC-PREC-001 D2)
model CambioPrecio {
  Id                 BigInt             @id @default(autoincrement())
  TenantId           BigInt
  Numero             Int
  VigenteDesde       DateTime           @db.Date
  Descripcion        String?            @db.VarChar(200)
  Regla              Json               // el body de actualizar-masivo: objetivo, tipo, valor, redondeo
  Estado             EstadoCambioPrecio @default(PROGRAMADO)
  CantidadArticulos  Int
  Omitidos           Int                @default(0)
  HabiaCambiado      Int                @default(0)
  FechaInicioAplicacion DateTime?       // con un lote aplicado ya no se cancela (C7)
  FechaAplicacion    DateTime?
  FechaCancelacion   DateTime?
  ComunicadoId       BigInt?            @unique // solo proveedor (D10)
  UsuarioId          BigInt
  FechaCreacion      DateTime           @default(now())

  Detalles CambioPrecioDetalle[]

  @@unique([TenantId, Numero])
  @@index([Estado, VigenteDesde])
}

model CambioPrecioDetalle {
  Id               BigInt    @id @default(autoincrement())
  TenantId         BigInt
  CambioId         BigInt
  ArticuloId       BigInt
  ListaPrecioId    BigInt?   // vacío = el costo
  PrecioAnterior   Decimal   @db.Decimal(18, 2)
  PrecioNuevo      Decimal   @db.Decimal(18, 2)
  PorcentajeNuevo  Decimal?  @db.Decimal(18, 2) // margen de la lista, si cambia
  AplicadoEn       DateTime?
  Resultado        ResultadoCambioPrecio? // APLICADO | OMITIDO | HABIA_CAMBIADO
  // Artículo y lista con borrado en cascada (C9)

  @@index([CambioId, AplicadoEn, ArticuloId])
  @@index([ArticuloId, ListaPrecioId])
}
```

Con el objetivo **costo**, el detalle guarda el costo y también cada lista recalculada por su margen (como hoy, E1), para que la vista previa y el aviso a los clientes muestren los precios finales.

### 5.2 Rutas

| Ruta | Métodos | Permiso | Para qué |
|---|---|---|---|
| `/api/precios/actualizar-masivo` (existente) | PATCH | `productos:set` | Suma `vigenteDesde?` (vacío = ahora), `descripcion?` y `aviso?` con la audiencia (solo proveedor, y pide además `comunicados:set`, C3). El cálculo de hoy pasa a `src/lib/precios/cambioPrecio.ts` y lo usan la vista previa, lo inmediato y lo programado (D2, D3). |
| `/api/precios/actualizar-masivo/vista-previa` | POST | `productos:get` | Precio anterior y nuevo por artículo y lista, y el aviso de D8, sin guardar. |
| `/api/precios/cambios` | GET · PATCH | `productos:get` / `productos:set` | Listado y detalle (`?Id=`); `PATCH { id, accion: CANCELAR \| APLICAR_AHORA }` (D4, D9). |
| `/api/cron/precios-programados` | GET | `CRON_SECRET` | D5 y D6. Idempotente. Corre a las 00:05 y, con `?repaso=1`, a las 05:00 (hora Argentina) para terminar lo que haya quedado. |
| `/api/marketplace/carrito/validar`, `.../productos`, `.../novedades` (specs 8, 14 y 15) | — | `marketplace:get` | El aviso de D11 y los precios de la novedad (D10), por `catalogo.ts`. |

Las rutas nuevas van a [docs/API.md](../../../docs/API.md) y a `permisos-rutas.test.ts`.

### 5.3 Reglas

1. **R1 — Lo anunciado es lo aplicado:** el precio nuevo se calcula al programar y no se recalcula al aplicar (D2).
2. **R2 — Idempotente:** un renglón aplicado no se vuelve a aplicar; correr la tarea dos veces no cambia nada.
3. **R3 — Fechas en hora Argentina:** "posterior a hoy" y "llegó la fecha" se cuentan con `rangoFechas.ts`.
4. **R4 — Orden:** los cambios del mismo día se aplican por fecha y número; gana el último.
5. **R5 — El pedido conserva su precio:** un cambio aplicado no toca pedidos enviados, facturas ni presupuestos.
6. **R6 — Mismo cálculo:** "Aplicar ahora" y "Programar" usan la misma función, con el mismo resultado que la actualización masiva de hoy (test de caracterización).
7. **R7 — Multi-tenant:** cada comercio ve y aplica solo sus cambios; la tarea filtra por comercio en cada renglón.
8. **R8 — Núcleo sin tipo de comercio:** nada de esta spec pregunta si es tienda o proveedor, salvo la opción del comunicado, que se muestra según el módulo `comunicados` (`modulos.ts`).

### 5.4 Interfaz

- **Actualizar precios** (`/productos/actualizar-precios`), en el modal de confirmación:
  - "Aplicar ahora" o "Programar para" con un selector de fecha;
  - "Descripción" opcional ("Aumento lácteos diciembre");
  - la vista previa con el precio anterior y el nuevo, más el aviso de D8;
  - para el proveedor, "Avisar a mis clientes".
- **Cambios de precio** (`/productos/cambios-precio`, en el menú de Artículos): listado y detalle (D9).
- **Tienda cliente**: "Sube el 07/12 a $10.800" en el catálogo y el carrito (D11); en la novedad, la tabla de precios actuales y nuevos (D10).

---

## 6. Criterios de aceptación

```gherkin
Feature: Cambios de precio programados

  Scenario: Programar un aumento
    Given 40 lácteos y hoy es miércoles 02/12
    When el comercio aplica +8 % al costo con redondeo y elige "Programar para el 07/12"
    Then se guarda un cambio PROGRAMADO con el precio anterior y el nuevo de cada artículo y lista
    And los precios de hoy no cambian

  Scenario: La tarea lo aplica en la fecha
    When el 07/12 a las 00:05 corre la tarea
    Then los precios de lista pasan a los nuevos y el cambio queda APLICADO
    And si la tarea corre otra vez, no cambia nada

  Scenario: Aplicar ahora también queda en el historial
    When el comercio aplica un cambio en el momento
    Then los precios cambian y aparece en "Cambios de precio" como APLICADO

  Scenario: Cancelar
    Given un cambio PROGRAMADO
    When se cancela antes de la fecha
    Then queda CANCELADO y nunca se aplica

  Scenario: El precio cambió entre medio
    Given un cambio programado del costo de "Leche 1 l" de $900 a $970
    And una compra cambió el costo a $950 antes de la fecha
    When se aplica
    Then el costo queda en $970 y el renglón figura "Había cambiado"

  Scenario: Artículo dado de baja
    Given un artículo del cambio se dio de baja
    When se aplica
    Then ese artículo se omite y el cambio muestra "1 omitido"

  Scenario: Tarea cortada
    Given un cambio de 3.000 renglones y la tarea se corta después de 1.500
    When corre de nuevo
    Then aplica los 1.500 que faltan, sin repetir los otros

  Scenario: El pedido conserva su precio
    Given el proveedor programó "Yerba 1 kg" de $4.000 a $4.500 para el lunes
    And el viernes "Kiosco Central" envía un pedido con la yerba a $4.000
    When el lunes se aplica el cambio
    Then el precio de lista pasa a $4.500 y el pedido del viernes conserva $4.000

  Scenario: Aviso en el carrito
    Given un cambio programado para la lista Mayorista
    When "Kiosco Central", con la lista Mayorista, agrega ese artículo
    Then ve "Sube el 07/12 a $10.800"

  Scenario: Avisar a los clientes
    When el proveedor programa con "Avisar a mis clientes"
    Then sale enseguida un comunicado CAMBIO_PRECIO a sus clientes
    And cada tienda ve los precios actuales y nuevos de su lista

  Scenario: Avisado y cancelado
    Given un cambio avisado a los clientes
    When el proveedor lo cancela antes de la fecha
    Then la novedad dice "Este cambio se canceló" y el carrito deja de mostrar el aviso
    And no sale otro comunicado

  Scenario: Aplicar ahora con algo programado
    Given un artículo con un cambio programado para el lunes
    When el comercio le aplica otro cambio en el momento
    Then antes de confirmar ve que el lunes ese precio se va a reemplazar

  Scenario: Aviso al comercio
    When la tarea diaria termina de aplicar un cambio
    Then el comercio recibe una notificación con los artículos actualizados, los que habían cambiado y los omitidos

  Scenario: Más de 90 días
    When se intenta programar para dentro de 91 días
    Then responde 400

  Scenario: Fecha pasada
    When se intenta programar para hoy o una fecha anterior
    Then responde 400 con "Elegí una fecha a partir de mañana o aplicalo ahora"

  Scenario: Mismo resultado que hoy
    Given los mismos artículos y la misma regla
    Then "Aplicar ahora" deja los mismos precios que la actualización masiva actual
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Unitario (`src/lib/precios/cambioPrecio.test.ts`) | El cálculo (porcentaje, fijo, redondeos, costo con listas recalculadas) y el test de caracterización contra la ruta de hoy (R6). |
| Unitario (`src/lib/precios/aplicar.test.ts`) | Orden (R4), "había cambiado" y omitidos (D7), lotes y continuación (D6, R2), fechas en hora Argentina (R3). |
| API (`precios/actualizar-masivo`, `vista-previa`, `precios/cambios`, `cron/precios-programados`) | Cada camino de §6, permisos, multi-tenant (R7), 400 por fecha. `actualizar-masivo` mantiene sus tests actuales. |
| API (marketplace, se amplía) | El aviso de D11 solo para la lista del cliente; la novedad con sus precios. |
| Componente | Modal con programar, vista previa con el aviso de D8, pantalla de cambios de precio. |
| E2E | La fase de Artículos suma: programar un cambio, verlo en "Cambios de precio" y cancelarlo. La fase 14 suma el aviso en el carrito. Suite completa al cerrar. |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/precios src/app/api/precios src/app/api/cron src/app/api/marketplace
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate        # cambios de precio y su detalle (la aplica el líder)
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_cambios_precio` | §5.1. |
| `src/lib/precios/cambioPrecio.ts`, `aplicar.ts` (nuevos) | El cálculo que hoy está en la ruta, la aplicación por lotes (D2 a D8). |
| `src/app/api/precios/actualizar-masivo/route.ts` (+ `vista-previa`), `src/app/api/precios/cambios` (nuevo), `src/app/api/cron/precios-programados` (nuevo) y `vercel.json` | §5.2. |
| `src/components/productos/ActualizarPrecios/ConfirmarModal.tsx`, `useActualizarPrecios.ts` | Programar y vista previa. |
| `src/app/(dashboard)/productos/cambios-precio` (nuevo), `Sidebar.tsx` | Pantalla e ítem de menú. |
| `src/lib/marketplace/catalogo.ts`, `novedades.ts`, `src/lib/comunicados/` (specs 7, 14 y 15) | Aviso en el carrito y comunicado. |
| `docs/API.md`, `docs/modules/productos.md`, documento del portal | Documentación. |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md). El cálculo sale de la ruta a una función pura en `src/lib/precios/`, como se hizo con las NC; importes con `Number()` y el redondeo de hoy sin cambios. Textos en lenguaje simple ("Programar para", "Sube el 07/12 a $10.800", "Había cambiado", "Omitido").

---

## 11. Límites

- **Siempre:** el test de caracterización con la actualización masiva de hoy (R6); la tarea idempotente (R2); la suite completa de E2E al cerrar.
- **Preguntar antes:** recalcular los precios al aplicar en lugar de usar los guardados; programar por hora; deshacer cambios aplicados.
- **Nunca:** tocar precios de pedidos, facturas o presupuestos ya hechos (R5); aplicar dos veces un renglón; contar los días en UTC.

---

## 12. Preguntas resueltas (04/12/2026)

El usuario aprobó las seis propuestas.

| # | Pregunta | Resolución |
|---|---|---|
| Q1 | El precio nuevo, ¿se calcula **al programar** o **el día que se aplica**? | **Al programar**: lo que se ve en la vista previa y se anuncia a los clientes es exactamente lo que se aplica. Si el costo cambia entre medio, el cambio igual pone el precio anunciado. |
| Q2 | Si entre medio una compra cambió el precio, ¿qué hacemos al aplicar? | **Se aplica igual** y el renglón queda marcado "Había cambiado", para revisarlo. Frenar el cambio dejaría los precios a medio actualizar. |
| Q3 | El aviso **"Sube el 07/12 a $X"** en el carrito de los clientes, ¿se muestra siempre, o solo si el proveedor eligió avisar? | **Siempre**, para la lista de ese cliente: es información útil para comprar y evita reclamos. El comunicado es opcional. |
| Q4 | ¿A qué hora se aplica? | A las **00:05 hora Argentina**, con la tarea diaria. Por cómo funciona Vercel Hobby, puede correr hasta una hora más tarde. A esa hora casi nadie está vendiendo. |
| Q5 | ¿Guardamos también los cambios **"Aplicar ahora"**? | **Sí**: así "Cambios de precio" es el historial de todas las actualizaciones masivas, con quién y cuándo. |
| Q6 | ¿Las tiendas también lo tienen? | **Sí**, es del núcleo: cualquier comercio puede programar. El aviso a clientes es solo para el proveedor. |

### 12.1 Resueltas al aprobar el plan (28/12/2026)

| # | Pregunta | Resolución |
|---|---|---|
| Q7 (PQ1) | ¿"+8 % en las listas" sube el precio o el margen? | **El margen, como hoy.** Con costo $1.000 y ganancia 30 %, pasa de $1.300 a $1.324. Para subir todo un 8 % se usa "+8 % al costo" ($1.404). |
| Q8 (PQ2) | Dos cambios programados para el mismo artículo, ¿se suman? | **No.** Se calculan sobre el precio de hoy y gana el último. La vista previa lo aclara. |
| Q9 (PQ3) | Si se cancela un cambio ya avisado, ¿qué ven las tiendas? | La novedad dice **"Este cambio se canceló"** y el aviso sale del carrito. No sale otro comunicado. |
| Q10 (PQ4) | ¿Se le avisa al comercio cuando se aplica solo? | **Sí, en la campanita**, con los que habían cambiado y los omitidos. |
| Q11 (PQ5) | ¿Hasta cuándo se puede programar? | **Hasta 90 días.** |

### 12.2 Correcciones (28/12/2026)

| # | Corrección |
|---|---|
| C1 | "Aplicar ahora" también avisa si el artículo tiene un cambio programado, que después reemplaza ese precio. |
| C2 | El costo y la regla nunca llegan a las tiendas. |
| C3 | "Avisar a mis clientes" pide además `comunicados:set`. |
| C4 | Con un cambio de una sola lista, la audiencia propuesta son los clientes de esa lista. |
| C5 | En la novedad, cada tienda ve los artículos publicados que puede ver y que cambian en su lista. Quien no es cliente la ve sin importes. Se enlazan hasta 20 artículos publicados; sin ninguno, no se puede avisar. |
| C6 | El aviso llega a los clientes que siguen al proveedor. |
| C7 | Un cambio a medio aplicar no se cancela. "Aplicar ahora" sobre uno programado le pone la fecha de hoy: si se corta, lo termina la tarea diaria. |
| C8 | Un lote no parte un artículo: su costo y sus listas cambian juntos. |
| C9 | El historial no impide borrar definitivamente un producto: se van sus renglones y quedan los totales. |
| C10 | Los artículos dados de baja no se programan. En "Aplicar ahora" siguen permitidos, como hoy. |
| C11 | Con una promoción vigente, el aviso dice "El precio de lista sube el…". |
