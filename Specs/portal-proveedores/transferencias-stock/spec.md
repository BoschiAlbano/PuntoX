# 🔁 Especificación Técnica (SDD): Transferencias de stock entre sucursales

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-STOCK-001` *(núcleo)* |
| **Versión** | `1.4.0` |
| **Estado** | ✅ **APROBADA** (fase 1 de SDD): el usuario aprobó el texto el 06/12/2026. [Plan](plan.md) y [tareas](task.md) aprobados por Albano el 23/12/2026, con los cambios de la 1.3.0. **Implementada y cerrada el 23/12/2026** |
| **Fecha de actualización** | 2026-12-24 |
| **Módulos relacionados** | Sucursales, Productos (stock por sucursal), Notificaciones |
| **Mapa** | [Portal de Proveedores](../README.md): spec 21, etapa 4 (núcleo compartido) |
| **Reglas** | [flujo-y-reglas](../flujo-y-reglas.md): es la dueña de `STOCK-13`; usa el disponible de `STOCK-1` (specs 8 y 19) |
| **Borrador de origen** | [portal-proveedores-marketplace.md](../../../docs/archivo/portal-proveedores-marketplace.md): §5.8 ("Transferencias de stock"), §2.6 (`/sucursales/transferencias`), §8.2 (`TransferenciaStock`, `DetalleTransferenciaStock`), §8.3 (regla 12) y §10 (ruta del núcleo y permiso) |
| **Depende de** | Nada. Usa el disponible de la [spec 8](../pedidos-b2b-reserva/spec.md), que se implementa antes y lo calcula solo en `src/lib/stock/disponible.ts`: `Stock − CantidadReservada` y, desde la [spec 19](../calle-preventista/spec.md), `− CantidadEnCalle` (`STOCK-1`). |
| **Habilita** | — (sirve a cualquier comercio con varios locales o depósitos; la autoventa de la spec 22 no la usa: vende desde la carga de la spec 19) |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-05 | Primera versión: estados, envío y recepción atómicos, diferencias, anulación, permiso propio y sugerencia por stock mínimo. Preguntas Q1 a Q6. |
| 1.1.0 | 2026-12-05 | Spec aprobada por el usuario: D1 a D15 confirmadas y Q1 a Q6 resueltas con la propuesta (permiso propio `transferencias`; lo faltante se pierde y queda registrado, sin recibir de más; siempre dos pasos; sugerencia por stock mínimo; hoja para imprimir; solo el origen anula). |
| 1.1.1 | 2026-12-05 | Se actualizan referencias, sin cambiar decisiones: la autoventa (spec 22) y el ticket por Bluetooth (spec 23) se descartaron, la calle no factura (spec 19, 1.3.0) y la "caja de calle" pasó a ser cobros a rendir (spec 20). |
| 1.2.0 | 2026-12-05 | Cambio propuesto por la revisión del flujo completo ([flujo-y-reglas](../flujo-y-reglas.md)), por la decisión del usuario del 05/12/2026 sobre la **carga del preventista**: lo que lleva sale del disponible. Falta que el usuario apruebe el texto. Una transferencia envía solo lo disponible, sin lo reservado **ni lo que está en la calle** (`STOCK-13`), con la misma expresión que `src/lib/stock/disponible.ts`, para que la fórmula no quede repetida. Cambian E8, D5, R3, R7, §6, §7, §11 y §12 (nueva 12.2). |
| 1.2.1 | 2026-12-06 | **Spec aprobada por el usuario** (06/12/2026): aprobó el texto completo, con las decisiones y las propuestas de las versiones anteriores. Sin cambios de contenido. |
| 1.2.2 | 2026-12-22 | Las cantidades pasan a `Decimal(18, 3)`, por [SPEC-STOCK-002](../../stock-tres-decimales/spec.md) D7 (aprobada por Albano). Sin otros cambios. |
| 1.3.0 | 2026-12-23 | Cambios del [plan](plan.md#cambios-a-la-spec), aprobados por Albano: el número se guarda en `Tenant` (C1); la migración no carga permisos (C2); tres rutas de lectura más (C3); D13 vale también para dar de baja (C4); el reinicio del comercio borra las transferencias (C5); la sugerencia de D9 resta lo que está en camino (Q8). |
| 1.4.0 | 2026-12-24 | Desde [SPEC-PROV-011](../directorio-verificacion/spec.md#baja-de-productos-y-transferencias), aprobado por Agustín y **a comunicar a Albano**: (D16) no se da de baja un producto en una transferencia `ENVIADA` (409 `PRODUCTOS_CON_TRANSFERENCIAS`); borradores, recibidas y anuladas no lo impiden. (D17) El envío toma `FOR SHARE` sobre los artículos antes de controlar que estén activos y de descontar stock. Concurrencia verificada el 24/12/2026 en PostgreSQL local (11/11, los dos órdenes). |

---

## 1. Objetivo

Que un comercio con varias sucursales pueda **mover mercadería de una a otra** dentro de PuntoX:
- la sucursal de origen **envía**, y su stock baja;
- la de destino **recibe** lo que efectivamente llegó, y su stock sube;
- si llegó menos, **la diferencia queda registrada**.

Hoy PuntoX no tiene esto. Para pasar 10 cajas del depósito al local hay que editar el stock a mano en las dos sucursales, sin rastro de quién lo hizo ni de lo que se perdió en el camino.

Es del **núcleo**: sirve a cualquier comercio con varios locales o depósitos, tienda o proveedor.

**Para quién:**
- El **administrador** o el **encargado** que reparte mercadería entre locales.
- El **empleado del local** que la recibe.

**Éxito:**
1. El lunes, Marta (depósito) arma la transferencia N.º 12 al "Local Centro". Toca "Completar con lo que le falta al destino" y PuntoX propone 6 artículos por debajo del stock mínimo. Ajusta dos cantidades y toca **"Enviar"**: el stock del depósito baja enseguida.
2. Imprime la hoja y la manda con el flete.
3. En el Local Centro, Diego recibe el aviso "Transferencia N.º 12 en camino". Al llegar la mercadería, cuenta y carga **11 de 12 cajas** de un artículo.
4. El local suma lo recibido. La transferencia queda **Recibida con diferencias** (falta 1 caja) y Marta recibe el aviso.

---

## 2. Estado actual del código

Relevado el 05/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | El stock es por sucursal (`ArticuloStock`: `ArticuloId`, `SucursalId`, `Stock`, `StockMinimo`, `Ubicacion`). El artículo es del comercio; `Articulo.Stock` está deprecado. | `prisma/schema.prisma`, [multi-sucursal](../../../docs/modules/sucursales.md) |
| E2 | **No hay forma de mover stock entre sucursales.** Las únicas maneras de cambiar el stock son: venta y NC (`services/comprobantes.ts:240-275`), compra (`compras/route.ts:239`) y editar el artículo, que pisa el stock de la sucursal activa (`productos/route.ts:463` y `:772`). | — |
| E3 | Esas actualizaciones usan `upsert` con `increment`/`decrement`, sin condición. El control de "no vender más de lo que hay" se hace antes, en la ruta de ventas, y solo si el artículo no `PermiteStockNegativo`. | `api/comprobantes/route.ts:205-230` |
| E4 | **No hay un historial de movimientos de stock.** Cada cambio queda solo en su documento: comprobante, compra o `BajaArticulo`. | — |
| E5 | Los combos no tienen stock propio: la venta descuenta sus componentes. Un artículo con `DescuentaStock = false` no lleva stock. | `services/comprobantes.ts:236` |
| E6 | `/sucursales` administra las sucursales con `sucursales:page/get/set`. No se puede desactivar la principal ni una con la caja abierta. | `api/sucursales/[id]/route.ts:164-180` |
| E7 | La sucursal activa llega en el header `x-sucursal-id`, validada por `getAuthContext`: el administrador accede a todas las de su comercio y el empleado solo a las asignadas (`UsuarioSucursal`). | `src/lib/auth/getAuthUser.ts`, `verifyUserBranch.ts` |
| E8 | Con la spec 8: `ArticuloStock.CantidadReservada` y el **disponible** (`Stock − CantidadReservada`) en el depósito de pedidos. Con la spec 19 (1.5.0): `CantidadEnCalle`, lo que llevan las cargas de los preventistas, que también se resta (`STOCK-1`). | spec 8, D1; spec 19, D16 |
| E9 | Hay notificaciones internas: `notificarUsuarios()` y `notificarAdministradores()`. También existe `isLowStock()` para el stock mínimo. | `src/lib/notificaciones/notificar.ts`, `src/lib/stock/lowStock.ts` |

---

## 3. Alcance

**Incluye:**
- `TransferenciaStock` y su detalle, con número por comercio.
- Estados: borrador, enviada, recibida (con o sin diferencias) y anulada.
- **Envío** que descuenta el origen y **recepción** que suma al destino, cada paso atómico.
- Diferencias al recibir.
- Anulación de una enviada, con la devolución del stock al origen.
- La pantalla `/sucursales/transferencias`: listado, armado, envío, recepción e impresión de la hoja.
- "Completar con lo que le falta al destino", según el stock mínimo.
- Avisos al destino y al origen.
- El permiso propio `transferencias`.
- Funciones de servicio reutilizables (D14).

**No incluye:**
- Un tipo de sucursal (`LOCAL`, `DEPOSITO` o `VEHICULO`): todas las sucursales funcionan igual.
- Un historial general de movimientos de stock (kardex): queda como posterior.
- Importar la transferencia desde una planilla.
- Transferir entre comercios distintos: eso es la venta y la compra del portal.
- Costos y valorización contable de lo transferido: el artículo tiene un solo costo por comercio.

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | Dos pasos | El stock baja en el origen **al enviar** y sube en el destino **al recibir**. En el medio, la mercadería está "en camino": no se puede vender en ninguna de las dos sucursales. | ✅ Confirmada (05/12/2026) |
| D2 | Estados | `BORRADOR` → `ENVIADA` → `RECIBIDA`, o `ANULADA`.<br>• `BORRADOR`: se arma y se edita, sin tocar el stock.<br>• `ENVIADA`: ya no se edita.<br>• `RECIBIDA`: con la marca `ConDiferencias` si llegó menos de lo enviado.<br>Esto simplifica los estados del borrador (`RECIBIDA_CON_DIFERENCIAS` pasa a ser una marca). | ✅ Confirmada (05/12/2026) |
| D3 | Quién y desde dónde | El **origen es la sucursal activa** (header `x-sucursal-id`). El destino es cualquier otra sucursal **activa** del comercio, aunque el usuario no esté asignado a ella. Para **recibir**, la sucursal activa tiene que ser el destino. El administrador lo hace todo cambiando de sucursal, como hoy. | ✅ Confirmada (05/12/2026) |
| D4 | Qué se transfiere | Artículos del comercio que **descuentan stock** y **no son combos**: un combo se transfiere por sus componentes. Las cantidades pueden ser decimales, como el stock, siempre mayores que cero. Un artículo aparece una sola vez por transferencia. | ✅ Confirmada (05/12/2026) |
| D5 | Enviar | En una transacción:<br>• descuenta cada renglón del origen con una **actualización condicional**: solo si el **disponible** alcanza (`STOCK-1`: `Stock − CantidadReservada − CantidadEnCalle`, con la misma expresión de `src/lib/stock/disponible.ts`; `STOCK-13`);<br>• si un renglón no alcanza, no se envía nada y se informan los renglones que faltan;<br>• nunca deja stock negativo, aunque el artículo lo permita;<br>• pasa a `ENVIADA` con el usuario y la fecha;<br>• avisa a los usuarios del destino (D10). | ✅ Confirmada (05/12/2026) · lo en calle: ✅ aprobado (06/12/2026) |
| D6 | Recibir | En una transacción:<br>• por renglón, la **cantidad recibida**, entre 0 y la enviada (precargada con la enviada);<br>• suma lo recibido al destino (crea el `ArticuloStock` si no existía);<br>• pasa a `RECIBIDA`, con `ConDiferencias` si algún renglón llegó con menos, el usuario, la fecha y una observación opcional.<br>Una transferencia se recibe **una sola vez**. | ✅ Confirmada (05/12/2026) |
| D7 | Diferencias | Lo que no llegó **no vuelve a ningún stock**: ya salió del origen y no entró al destino. Queda registrado en la transferencia (enviada, recibida y diferencia por renglón) y en el filtro "Con diferencias". Si la mercadería aparece después, se corrige como hoy, editando el stock del artículo. No se puede recibir **más** de lo enviado (Q2). | ✅ Confirmada (05/12/2026) |
| D8 | Anular | • `BORRADOR`: se anula sin efecto en el stock.<br>• `ENVIADA`: solo desde el origen; **devuelve todo al stock del origen** en una transacción y avisa al destino.<br>• `RECIBIDA`: no se anula; para deshacerla se hace otra transferencia en sentido contrario. | ✅ Confirmada (05/12/2026) |
| D9 | Completar con lo que falta | En el borrador, **"Completar con lo que le falta al destino"** agrega los artículos cuyo stock en el destino está **en o por debajo del mínimo** (`ArticuloStock.StockMinimo` o, si no tiene, el del artículo; mismo criterio que `isLowStock()`).<br>• Cantidad = mínimo − stock del destino − lo que ya está en camino a ese destino, con tope en el disponible del origen. Si lo que está en camino alcanza a cubrir el mínimo, no se propone; si no, al menos 1 unidad (Q8).<br>• Los que el origen no tiene no se agregan, y se informan.<br>• Es solo una sugerencia: las cantidades se editan antes de enviar. | ✅ Confirmada (05/12/2026) |
| D10 | Avisos | Con `notificarUsuarios()`:<br>• al **enviar**, a los usuarios asignados al destino con `transferencias:set` y a los administradores: "Transferencia N.º 12 en camino desde Depósito (6 artículos)";<br>• al **recibir con diferencias**, a quien envió: "El Local Centro recibió la N.º 12 con diferencias";<br>• al **anular** una enviada, al destino.<br>En el listado, una enviada sin recibir hace más de 2 días se marca "Pendiente hace 3 días", sin tarea programada. | ✅ Confirmada (05/12/2026) |
| D11 | Permiso propio | Módulo nuevo **`transferencias`** (`page`, `get`, `set`) en `permissions.ts`, en lugar de `sucursales:set`, que también deja crear y editar sucursales. Así un encargado de local recibe sin poder tocar las sucursales. El administrador ya accede a todo por su tipo de perfil, así que la migración no carga permisos (1.3.0); a los demás roles los habilita cada comercio (Q1). | ✅ Confirmada (05/12/2026) |
| D12 | Hoja de transferencia | **"Imprimir"** una hoja A4 para el que lleva la mercadería: número, origen, destino, fecha, renglones (código, descripción, cantidad enviada y una columna en blanco para lo recibido) y firmas. Se imprime desde el navegador. | ✅ Confirmada (05/12/2026) |
| D13 | Sucursales y transferencias pendientes | No se puede **desactivar ni dar de baja** (1.3.0) una sucursal que sea origen o destino de una transferencia `ENVIADA`: "Tiene transferencias en camino: recibilas o anulalas antes". Es la misma regla que existe para la caja abierta (E6). | ✅ Confirmada (05/12/2026) |
| D14 | Servicio reutilizable | La lógica vive en `src/lib/stock/transferencias.ts`: `crearTransferencia()`, `enviarTransferencia()`, `recibirTransferencia()` y `anularTransferencia()`, cada una con su transacción o dentro de una recibida (`tx`), como `crearVenta()` (spec 1). Las rutas solo validan y llaman. Otra funcionalidad las puede usar sin copiar código. | ✅ Confirmada (05/12/2026) |
| D15 | Una sola sucursal | Con **una sola sucursal activa**, la pantalla muestra "Necesitás al menos dos sucursales para transferir stock" y el botón "Nueva" queda desactivado. Lo ven tiendas y proveedores: no depende del tipo de comercio. | ✅ Confirmada (05/12/2026) |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
enum EstadoTransferencia {
  BORRADOR
  ENVIADA
  RECIBIDA
  ANULADA
}

/// Movimiento de mercadería entre dos sucursales del mismo comercio (SPEC-STOCK-001)
model TransferenciaStock {
  Id                  BigInt              @id @default(autoincrement())
  TenantId            BigInt
  Numero              Int
  SucursalOrigenId    BigInt
  SucursalDestinoId   BigInt
  Estado              EstadoTransferencia @default(BORRADOR)
  ConDiferencias      Boolean             @default(false)
  Observacion         String?             @db.VarChar(500)  // al armarla
  ObservacionRecepcion String?            @db.VarChar(500)
  UsuarioCreacionId   BigInt
  FechaCreacion       DateTime            @default(now())
  UsuarioEnvioId      BigInt?
  FechaEnvio          DateTime?
  UsuarioRecepcionId  BigInt?
  FechaRecepcion      DateTime?
  UsuarioAnulacionId  BigInt?
  FechaAnulacion      DateTime?

  Detalles DetalleTransferenciaStock[]

  @@unique([TenantId, Numero])
  @@index([TenantId, Estado])
  @@index([TenantId, SucursalOrigenId, Estado])
  @@index([TenantId, SucursalDestinoId, Estado])
}

model DetalleTransferenciaStock {
  Id               BigInt   @id @default(autoincrement())
  TenantId         BigInt
  TransferenciaId  BigInt
  ArticuloId       BigInt
  CantidadEnviada  Decimal  @db.Decimal(18, 3)
  CantidadRecibida Decimal? @db.Decimal(18, 3)  // null hasta recibir

  @@unique([TransferenciaId, ArticuloId])
  @@index([TenantId, ArticuloId])
}
```

- El número sale de `Tenant.UltimoNumeroTransferencia` (campo nuevo; 1.3.0: `Configuracion` no es única por comercio y puede no existir), incrementado en la misma transacción que crea el borrador, como el número de pedido de la spec 8 (D12).
- La diferencia de cada renglón se calcula (`CantidadEnviada − CantidadRecibida`); no se guarda.
- Reiniciar el comercio (`resetearTienda`) borra las transferencias y vuelve el número a 0 (1.3.0).

### 5.2 Rutas

| Ruta | Métodos | Permiso | Para qué |
|---|---|---|---|
| `/api/sucursales/transferencias` | GET · POST | `transferencias:get` / `transferencias:set` | Listado paginado de las que tienen a la sucursal activa como origen o destino (`?q=`, `estado`, `direccion=ENVIADAS\|RECIBIDAS`, `conDiferencias`); el administrador puede pedir `?todas=true`. `POST`: crear el borrador `{ sucursalDestinoId, observacion?, renglones[] }`. |
| `/api/sucursales/transferencias?Id=` | GET | `transferencias:get` | Una transferencia con sus renglones, el stock del origen y del destino de cada artículo. |
| `/api/sucursales/transferencias/[id]` | PATCH | `transferencias:set` | `accion`: `EDITAR` (renglones, destino y observación, solo en borrador), `ENVIAR`, `RECIBIR { renglones: [{ articuloId, cantidadRecibida }], observacion? }` o `ANULAR`. |
| `/api/sucursales/transferencias/sugerencia` | GET | `transferencias:get` | `?sucursalDestinoId=`: lo de D9. |
| `/api/sucursales/transferencias/destinos` | GET | `transferencias:get` | Sucursales activas del comercio, menos la actual (1.3.0). |
| `/api/sucursales/transferencias/articulos` | GET | `transferencias:get` | `?q=&sucursalDestinoId=`: artículos transferibles, con el disponible del origen y el stock del destino (1.3.0). |
| `/api/sucursales/transferencias/[id]/imprimir` | GET | `transferencias:get` | La hoja de D12 en PDF A4 (1.3.0). |
| `/api/sucursales/[id]` (cambia) | PATCH · DELETE | `sucursales:set` | D13 al desactivar o dar de baja. |

Todas validan con Zod (`src/lib/validations/transferenciaStock.schema.ts`), toman el comercio de `getAuthContext` y comprueban que origen, destino y artículos son del comercio (`pertenencia.ts`). Van a [docs/API.md](../../../docs/API.md) y a `permisos-rutas.test.ts`.

### 5.3 Reglas

1. **R1. Mismo comercio:** origen, destino y artículos son del comercio de la sesión; origen ≠ destino; ambas sucursales activas al crear y al enviar.
2. **R2. Atómico:** enviar descuenta todos los renglones o ninguno; recibir suma todos o ninguno. Cada paso cambia el estado en la misma transacción.
3. **R3. Sin stock negativo:** enviar usa una actualización condicional (`Stock − CantidadReservada − CantidadEnCalle >= cantidad`, la expresión de `disponible.ts`), así que dos envíos o una venta al mismo tiempo no dejan el origen en negativo.
4. **R4. Una vez:** solo se envía un `BORRADOR`, y solo se recibe o se anula (con devolución) una `ENVIADA`. Las transiciones usan una actualización condicional del estado, y una segunda llamada responde 409.
5. **R5. Desde la sucursal que corresponde:** crear, editar, enviar y anular, con la sucursal activa como origen; recibir, con la sucursal activa como destino. Si no, 403.
6. **R6. Lo recibido no supera lo enviado:** `0 ≤ recibida ≤ enviada` por renglón.
7. **R7. Lo reservado y lo que está en la calle no se mueven (1.2.0, `STOCK-13`):** en el depósito de pedidos, lo reservado por pedidos B2B (spec 8) y lo que llevan las cargas de los preventistas (spec 19) no se puede enviar.
8. **R8. Nada cambia en ventas ni costos:** una transferencia no crea comprobantes, no toca la caja ni las analíticas de ventas.

### 5.4 Interfaz

**`/sucursales/transferencias`** (pestaña o entrada nueva en Sucursales, con `transferencias:page`):
- **Listado**: `GenericTable` con número, fecha, origen → destino, artículos, estado (con la marca "Con diferencias" o "Pendiente hace N días"). Filtros: "Enviadas" o "Recibidas" por esta sucursal, estado y con diferencias.
- **Nueva / editar borrador**:
  - destino;
  - buscador de artículos por código, código de barras o descripción, con el stock disponible del origen y el stock del destino;
  - cantidad por renglón;
  - "Completar con lo que le falta al destino" (D9);
  - "Guardar borrador" y **"Enviar"**, que pide confirmación: "Se van a descontar 6 artículos del Depósito".
- **Detalle**: renglones con enviada, recibida y diferencia, y quién hizo cada paso. Según el estado, "Imprimir", "Anular" o **"Recibir"**.
- **Recibir**: la tabla con la cantidad recibida precargada con la enviada, editable, y la observación. Los renglones con diferencia se resaltan antes de confirmar.

**Sucursales**: al desactivar, el mensaje de D13.

---

## 6. Criterios de aceptación

```gherkin
Feature: Transferencias de stock entre sucursales

  Scenario: Enviar descuenta el origen
    Given el Depósito tiene 40 cajas de yerba
    When Marta envía 12 cajas al Local Centro
    Then el Depósito queda con 28 y el Local Centro no cambia
    And la transferencia queda ENVIADA y el Local Centro recibe el aviso

  Scenario: Recibir con diferencias
    Given la transferencia N.º 12 ENVIADA con 12 cajas de yerba
    When Diego, con el Local Centro activo, recibe 11
    Then el Local Centro suma 11
    And la transferencia queda RECIBIDA con diferencias (falta 1)
    And Marta recibe el aviso

  Scenario: No alcanza el stock
    Given el Depósito tiene 5 cajas de yerba
    When Marta intenta enviar 12
    Then responde 400 con "Yerba: hay 5 disponibles"
    And no se descuenta ningún renglón

  Scenario: Lo reservado no se envía
    Given el depósito de pedidos tiene 40 cajas con 30 reservadas
    When se intenta enviar 15
    Then responde 400 con "Yerba: hay 10 disponibles"

  Scenario: Lo que está en la calle no se envía
    Given el depósito de pedidos tiene 40 cajas, 10 reservadas y 20 en la carga de Juan
    When se intenta enviar 15
    Then responde 400 con "Yerba: hay 10 disponibles"

  Scenario: Dos envíos al mismo tiempo
    Given el Depósito tiene 10 cajas
    When se envían a la vez dos transferencias de 8 cajas
    Then una se envía y la otra responde 400, y el stock no queda negativo

  Scenario: Recibir dos veces
    Given una transferencia RECIBIDA
    When se intenta recibir de nuevo
    Then responde 409 y el destino no suma otra vez

  Scenario: Recibir desde otra sucursal
    Given la transferencia va al Local Centro
    When un usuario con el Local Norte activo intenta recibirla
    Then responde 403

  Scenario: Recibir más de lo enviado
    When Diego carga 13 cajas recibidas de 12 enviadas
    Then responde 400 con "No podés recibir más de lo enviado"

  Scenario: Anular una enviada
    Given la transferencia N.º 12 ENVIADA con 12 cajas
    When Marta la anula
    Then el Depósito vuelve a sumar 12, la transferencia queda ANULADA y el Local Centro recibe el aviso

  Scenario: Completar con lo que falta
    Given el Local Centro tiene 2 cajas de yerba con mínimo 10, y el Depósito 40
    When Marta toca "Completar con lo que le falta al destino"
    Then se agrega la yerba con 8 cajas

  Scenario: Completar con mercadería en camino
    Given el Local Centro tiene 2 cajas de yerba con mínimo 10, y 8 en camino
    When Marta toca "Completar con lo que le falta al destino"
    Then la yerba no se agrega

  Scenario: Combos y artículos sin stock
    When se intenta agregar un combo o un artículo que no descuenta stock
    Then responde 400 y la pantalla no los ofrece

  Scenario: Desactivar una sucursal con transferencias en camino
    Given una transferencia ENVIADA al Local Centro
    When se intenta desactivar el Local Centro
    Then responde 400 con "Tiene transferencias en camino: recibilas o anulalas antes"

  Scenario: Otro comercio
    When se envía un destino o un artículo de otro comercio
    Then responde 404 y no se crea nada

  Scenario: Una sola sucursal
    Given el comercio tiene una sola sucursal activa
    Then la pantalla muestra "Necesitás al menos dos sucursales para transferir stock"
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Unitario (`src/lib/stock/transferencias.test.ts`) | Transiciones de estado (D2, R4); cálculo de diferencias; validaciones de renglones (D4, R6); sugerencia (D9) con mínimo de la sucursal o del artículo y tope del disponible; desde 1.2.0, el disponible sin lo reservado ni lo en calle (R3, R7). |
| Unitario con Prisma mockeado | Enviar con un renglón que no alcanza: no descuenta nada (R2, R3); anular una enviada devuelve todo; recibir crea el `ArticuloStock` que faltaba. |
| API (`api/sucursales/transferencias/**`) | Cada camino de §6, permisos (`transferencias:get/set`), R1 y R5, multi-tenant con ids de otro comercio. Se suma a `permisos-rutas.test.ts`. `api/sucursales/[id]` con D13. |
| Componente | Armado con buscador y sugerencia, confirmación al enviar, recepción con diferencias resaltadas, estado vacío con una sola sucursal. |
| E2E | La fase 11 (`10-sucursales.spec.ts`) suma: con la sucursal de prueba creada, enviar una transferencia desde la principal, cambiar de sucursal y recibirla con una diferencia; verificar el stock de las dos. Suite completa al cerrar. |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/stock src/app/api/sucursales
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate        # transferencias y permiso nuevo (la aplica el líder)
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_transferencias_stock` | §5.1 y `Tenant.UltimoNumeroTransferencia`. |
| `src/lib/stock/transferencias.ts` (nuevo) | D5 a D9 y D14. |
| `src/lib/validations/transferenciaStock.schema.ts` (nuevo) | Zod de las rutas. |
| `src/lib/constants/permissions.ts` | Módulo `transferencias` (D11). |
| `src/app/api/sucursales/transferencias/**` (nuevo) | §5.2. |
| `src/app/api/sucursales/[id]/route.ts` | D13. |
| `src/app/(dashboard)/sucursales/transferencias/**`, `src/components/sucursales/transferencias/**` (nuevos) | §5.4 y la hoja para imprimir. |
| Menú (`src/lib/tenant/modulos.ts` y la navegación) | Entrada "Transferencias" con `transferencias:page`, para cualquier tipo de comercio. |
| `docs/modules/sucursales.md`, `docs/modules/permisos.md`, `docs/API.md` | Documentación. |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md). Las transacciones y las actualizaciones condicionales siguen el patrón de la reserva de la spec 8. Importes y cantidades con `Number()` al mostrar. Textos en lenguaje simple: "En camino", "Recibida", "Con diferencias", "Falta 1", "Completar con lo que le falta al destino".

---

## 11. Límites

- **Siempre:** enviar y recibir atómicos (R2); actualización condicional del stock (R3) y del estado (R4); tests de concurrencia del envío; la suite completa al cerrar.
- **Preguntar antes:** dejar recibir más de lo enviado; que la diferencia vuelva sola al origen o se registre como baja; transferir combos; un historial general de stock.
- **Nunca:** dejar stock negativo por una transferencia; mover lo reservado o lo que está en la calle; escribir otra vez la fórmula del disponible en lugar de usar `disponible.ts`; sumar dos veces al destino; transferir entre comercios distintos.

---

## 12. Preguntas abiertas

### 12.1 Resueltas con el usuario (05/12/2026)

Todas se aprobaron con la propuesta.

| # | Pregunta | Decisión |
|---|---|---|
| Q1 | ¿Qué permiso piden las transferencias? El borrador decía `sucursales:set`. | **Uno propio, `transferencias`**, porque `sucursales:set` también deja crear y editar sucursales, y el que recibe en un local no debería poder hacerlo. |
| Q2 | Si llega **menos** de lo enviado, ¿qué pasa con lo que falta? ¿Y si llega **más**? | **Lo que falta se pierde y queda registrado** como diferencia de la transferencia, con aviso al que envió. Si aparece, se corrige el stock como hoy. **No se puede recibir más** de lo enviado: si sobra, hay un error en el envío y se resuelve con otra transferencia. |
| Q3 | ¿Hacen falta **dos pasos** (enviar y recibir) aunque la mercadería se mueva en el momento, por ejemplo del fondo del local al salón? | **Sí, siempre dos pasos.** Si la misma persona tiene las dos sucursales, envía y después recibe con la otra activa. Un paso único se puede sumar más adelante si hace falta. |
| Q4 | ¿Sumamos **"Completar con lo que le falta al destino"** según el stock mínimo? | **Sí**, como sugerencia editable, con tope en lo que tiene el origen. |
| Q5 | ¿Hace falta la **hoja para imprimir**? | **Sí**, A4 desde el navegador, con una columna en blanco para anotar lo recibido. |
| Q6 | ¿Quién puede **anular** una transferencia en camino? | **Solo el origen**, mientras no se recibió. La anulación devuelve el stock al origen. Si ya se recibió, se hace otra en sentido contrario. |

### 12.2 De la revisión del flujo completo (05/12/2026)

El usuario la **aprobó el 06/12/2026**.

| # | Pregunta | Decisión |
|---|---|---|
| Q7 | ¿Se puede transferir lo que lleva un preventista en su carga? | **No**: está en la calle y no es disponible (`STOCK-13`). Sigue a la decisión del usuario sobre la carga del preventista (spec 19, D16). |

### 12.3 Del plan (23/12/2026)

| # | Pregunta | Decisión |
|---|---|---|
| Q8 | ¿"Completar con lo que le falta al destino" resta lo que ya está en camino? | **Sí** (Albano, 23/12/2026), para no mandar dos veces lo mismo. |
