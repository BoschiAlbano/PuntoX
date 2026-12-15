# 🛍️ Especificación Técnica (SDD): Publicaciones del proveedor y catálogo para sus clientes

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-PROV-004` |
| **Versión** | `1.2.3` |
| **Estado** | ✅ **APROBADA** (fase 1 de SDD): el usuario aprobó el texto el 06/12/2026. [Plan](plan.md) y [tareas](task.md) aprobados el 15/12/2026. 🟢 **Implementada y cerrada el 15/12/2026** |
| **Fecha de actualización** | 2026-12-15 |
| **Módulos relacionados** | Portal del proveedor, Artículos, Listas de precios, Stock por sucursal, Marketplace (tienda), Permisos |
| **Mapa** | [Portal de Proveedores](../README.md) — spec 7, etapa 1 |
| **Reglas** | [flujo-y-reglas](../flujo-y-reglas.md): muestra el disponible de `STOCK-1` y es dueña, con la spec 8, de `STOCK-11`; `TIENDA-1` (lista cerrada de campos) |
| **Borrador de origen** | [portal-proveedores-marketplace.md](../../../docs/archivo/portal-proveedores-marketplace.md) §3.1, §3.2 (página del proveedor y catálogo), §2.6.3 (`/portal-proveedor/publicaciones`), §2.6.4, §8.2 (`PublicacionArticulo`), §8.3 (regla 3), §10.1 y §10.3 · `PROV-D12` (la parte del proveedor) |
| **Depende de** | [SPEC-PROV-003](../vinculos-comerciales/spec.md) (vínculos y sus estados), [SPEC-PROV-002](../tenant-proveedor/spec.md) (`PerfilProveedor.DepositoPedidosId`, módulo `publicaciones`) |
| **Habilita** | Carrito y pedidos (spec 8), catálogo público (spec 14), promociones (spec 16) |

### Historial de cambios

| Versión | Fecha | Cambios |
| 1.2.1 | 2026-12-06 | **Spec aprobada por el usuario** (06/12/2026): aprobó el texto completo, con las decisiones y las propuestas de las versiones anteriores. Sin cambios de contenido. |
|---|---|---|
| 1.0.0 | 2026-12-04 | Borrador: relevamiento, decisiones D1 a D11 propuestas y preguntas Q1 a Q6. |
| 1.1.0 | 2026-12-04 | **Aprobada por el usuario**: D1 a D11 y Q1 a Q6 tal como se propusieron. |
| 1.2.0 | 2026-12-05 | Cambio propuesto por la revisión del flujo completo ([flujo-y-reglas](../flujo-y-reglas.md)); falta que el usuario apruebe el texto. D5: el disponible también resta lo que lleva el preventista en su carga (`STOCK-1`, spec 19), y un artículo que no descuenta stock se puede publicar, no reserva y no muestra cantidad aunque la publicación diga `EXACTO` (`STOCK-11`). Escenario nuevo. |
| 1.2.2 | 2026-12-15 | **Plan aprobado** (15/12/2026). Correcciones de hecho del relevamiento sobre `3199719`: E6 y D11 (el módulo `publicaciones` no existía: lo crea esta spec, con `tipos: ["PROVEEDOR"]`), menú "Marketplace" junto a "Mis proveedores" y "Ver catálogo" desde cada vínculo, `/api/marketplace/proveedores/[id]` junto a `buscar`, stock mínimo por sucursal y lista del POS sin lista por defecto, archivos de §9. Decisiones de Albano D12 a D17 (PQ1 a PQ6 del plan). |
| 1.2.3 | 2026-12-15 | **Cierre** (15/12/2026): implementada con T01 a T10. Migración `20261215140000_publicaciones` aplicada solo en la base de prueba. Unitarios 6519 verdes; fase 14 con 5 tests nuevos (19/19 dos veces); suite completa: 203 pasaron, 1 salteado, 1 falla de login por demora (fase 4 repetida 13/13). Documentado en [publicaciones-proveedor.md](../../../docs/modules/publicaciones-proveedor.md). Sin cambios de decisiones. |

---

## 1. Objetivo

Que el **proveedor publique para sus clientes** artículos que ya tiene en su módulo de Artículos, sin cargar un catálogo aparte, y que la **tienda vinculada** vea ese catálogo con **su** precio, la unidad de venta ("Caja x 12") y el stock disponible.

Es el paso previo al pedido: esta spec arma la vidriera y la spec 8 suma el carrito. En la etapa 1 todo es **para clientes**: el catálogo público llega con el directorio (spec 14).

**Para quién:**
- El **proveedor**, que decide qué artículos ofrece, en qué unidad y con qué mínimo.
- La **tienda vinculada**, que ve el catálogo de sus proveedores en un solo lugar.

**Éxito:** "Distribuidora Norte" publica "Coca-Cola 500 ml" (su artículo es la caja) como "Caja x 12", mínimo 2 cajas, para clientes. "Almacén Don Pepe", vinculado con la lista "Mayorista", entra a Marketplace, busca "coca" y ve "Coca-Cola 500 ml · Caja x 12 · $14.400 la caja ($1.200 por unidad) · Mínimo 2 cajas · Disponible". Otra tienda que no es cliente no lo ve.

---

## 2. Estado actual del código

Relevado el 04/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | `Articulo` es global por comercio: descripción, detalle, código de barras, marca, rubro, foto, IVA, `StockMinimo`, `DescuentaStock`, `TipoVenta` (`UNIDAD` o `PESO`), `EsCombo`, y datos internos (`PrecioCosto`, `Ubicacion`). | `prisma/schema.prisma` (`Articulo`) |
| E2 | El stock está por sucursal en `ArticuloStock`. | `docs/modules/productos.md` |
| E3 | Los precios están en `PrecioLista` (artículo × lista, con IVA incluido). `ListaPrecio` tiene `PorDefecto`. El cliente tiene `Persona_Cliente.ListaPrecioId`; sin lista, el POS usa la lista por defecto y, si no hay ninguna marcada, la primera por nombre (1.2.2). El stock mínimo también existe por sucursal (`ArticuloStock.StockMinimo`, que hereda del artículo). | `prisma/schema.prisma` (`ListaPrecio`, `PrecioLista`), `PriceListSelector.tsx` |
| E4 | La foto está en `Articulo.Foto` y se comparte por código de barras real entre comercios (caché de imágenes). | `docs/modules/productos-cache-imagenes.md` |
| E5 | `GenericCrud` y `GenericTable` con selección y acciones masivas. | `docs/guias/crud-tablas-genericas.md` |
| E6 | Con la spec 2: `PerfilProveedor.DepositoPedidosId` (la sucursal que abastece los pedidos); el módulo `publicaciones` solo estaba **reservado** y lo crea esta spec (1.2.2). Con la spec 6: `VinculoComercial` con sus estados y el módulo `marketplace` de la tienda. | [SPEC-PROV-002](../tenant-proveedor/spec.md), [SPEC-PROV-003](../vinculos-comerciales/spec.md) |

---

## 3. Alcance

**Incluye:**
- `PublicacionArticulo`: visibilidad, unidad de venta, cantidad mínima, múltiplo, cómo se muestra el stock, si se puede pedir sin stock y descripción larga.
- La pantalla **`/portal-proveedor/publicaciones`**, con alta de varios artículos a la vez, edición y acciones masivas, y la acción masiva "Publicar" en la tabla de artículos.
- En la tienda: el **catálogo de mis proveedores** (`/compras/marketplace`) y la **página del proveedor** (`/compras/marketplace/proveedores/[id]`).
- La lectura segura entre comercios: solo campos públicos.
- El módulo de permisos `publicaciones`.

**No incluye:**
- La visibilidad **pública**, el directorio y la categoría del Marketplace (spec 14, Q1).
- El carrito, el monto mínimo, la reserva y el control de cantidad mínima y múltiplo al pedir (spec 8). Acá se cargan y se muestran.
- Promociones (spec 16) y comunicados al publicar (spec 15).
- Lo que la tienda debe al proveedor en su página (spec 8).
- La asociación con los artículos de la tienda y el factor de conversión (spec 12).
- Artículos por peso y combos (Q2).

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | La publicación | `PublicacionArticulo`, una por artículo del proveedor. No copia datos del artículo: descripción, foto, marca, rubro, IVA y precio se leen siempre del artículo y sus listas. Se publican solo artículos activos, por unidad y que no son combos (Q2). | ✅ Aprobada |
| D2 | Visibilidad | `SOLO_CLIENTES` (por defecto) o `PAUSADA` (no se muestra y conserva la configuración). `PUBLICA` la agrega la spec 14 (Q1). | ✅ Aprobada |
| D3 | Unidad de venta | El artículo del proveedor **es** la unidad que vende (la caja). La publicación dice cómo se llama (`NombreUnidadVenta`, por defecto "Unidad") y cuántas unidades trae (`UnidadesPorBulto`, por defecto 1). El catálogo muestra "Caja x 12", el precio de la caja y el precio por unidad (precio ÷ unidades). Las cantidades del pedido, la reserva y la factura van en cajas (`PROV-D12`); la conversión a las unidades de la tienda es de la spec 12. | ✅ Aprobada |
| D4 | Mínimo y múltiplo | `CantidadMinima` y `MultiploVenta`, enteros, en la unidad de venta (por defecto 1 y 1). La cantidad mínima tiene que ser múltiplo del múltiplo ("mínimo 2 de a 2", no "mínimo 3 de a 2"). Se muestran en el catálogo; los controla el carrito (spec 8). | ✅ Aprobada |
| D5 | Stock que ve la tienda | El **disponible** del depósito de pedidos (`PerfilProveedor.DepositoPedidosId`): hoy su `ArticuloStock`; la spec 8 le resta lo reservado y la spec 19 lo que está en la calle (**Disponible = Stock − Reservado − En calle**, `STOCK-1`). `MostrarStock`: `EXACTO` ("38 cajas") o `RANGO` (por defecto): "Disponible", "Pocas unidades" (disponible menor o igual al `StockMinimo` del artículo) o "Sin stock". Un artículo que no descuenta stock (`DescuentaStock = false`) **se puede publicar**, no reserva (spec 8), no muestra cantidad aunque la publicación diga `EXACTO` y siempre figura "Disponible" (`STOCK-11`). `PermitePedirSinStock` se guarda acá y lo usa la spec 8. | ✅ Aprobada · en calle y `STOCK-11`: ✅ aprobada (06/12/2026) |
| D6 | Precio que ve la tienda | El de **su lista** (`Persona_Cliente.ListaPrecioId` del cliente asociado al vínculo) o, si no tiene, el de la **lista por defecto** del proveedor, como en el POS (E3). Un artículo sin precio en esa lista **no se muestra** a esa tienda, y el proveedor lo ve marcado en sus publicaciones (Q3). El precio se muestra con IVA, y a la tienda Responsable Inscripta también sin IVA (Q5). | ✅ Aprobada |
| D7 | Quién ve el catálogo | La tienda con un vínculo `APROBADO` o `SUSPENDIDO` (la suspensión afecta los pedidos, spec 8, no el catálogo; Q4). Con `PENDIENTE`, `RECHAZADO`, `BLOQUEADO` o `CANCELADO`, nada. Si la suscripción del proveedor está bloqueada, su catálogo no se muestra ("El proveedor no está disponible por ahora", Q6). | ✅ Aprobada |
| D8 | Lectura entre comercios | La tienda **nunca** lee `Articulo` del proveedor directamente: una sola función, `src/lib/marketplace/catalogo.ts`, arma el catálogo con una **lista cerrada de campos** (descripción, descripción larga o detalle, foto, código de barras, marca, rubro, alícuota de IVA, precio de la lista que corresponde, unidad de venta, mínimo, múltiplo y stock según D5). Nunca `PrecioCosto`, `Ubicacion`, el stock de otras sucursales ni otras listas (regla 3 de §8.3 del borrador). | ✅ Aprobada |
| D9 | Pantalla del proveedor | `/portal-proveedor/publicaciones` con `GenericCrud`: artículo, unidad de venta, mínimo, múltiplo, visibilidad, stock disponible, precio de la lista por defecto y avisos ("Sin precio en la lista Mayorista", "Artículo dado de baja"). **"Publicar artículos"**: buscar y elegir varios, con una configuración común. Edición en modal. Acciones masivas: pausar, reanudar, cambiar mínimo y múltiplo, cambiar unidad, quitar. En **Artículos**, acción masiva "Publicar para clientes" (solo proveedor). | ✅ Aprobada |
| D10 | Pantallas de la tienda | **`/compras/marketplace`** ("Marketplace", bajo Compras): el catálogo de todos los proveedores vinculados, con buscador (descripción, marca, código de barras) y filtros por proveedor, marca y rubro, en tarjetas con foto. **`/compras/marketplace/proveedores/[id]`**: el perfil del proveedor, el estado del vínculo y su catálogo con los mismos filtros. Desde "Mis proveedores" (spec 6) se llega a cada página. Sin botón de pedido hasta la spec 8. | ✅ Aprobada |
| D11 | Permisos | Módulo `publicaciones` (proveedor): `:page`, `:get` y `:set`. La tienda usa `marketplace:page` y `marketplace:get` (spec 6). Rutas de `/api/portal-proveedor/*` con `PROVEEDOR` y de `/api/marketplace/*` con `TIENDA`. | ✅ Aprobada |
| D12 | Lista cuando la del cliente no sirve (1.2.2) | Si la lista del cliente está dada de baja se usa la lista por defecto; si el proveedor no tiene ninguna por defecto, la primera lista no eliminada por nombre, como el POS. Sin ninguna lista, la tienda no ve nada de ese proveedor y el proveedor ve el aviso "No tenés listas de precios". | ✅ Aprobada (15/12/2026) |
| D13 | Stock mínimo y rangos (1.2.2) | "Pocas unidades" compara con el stock mínimo del depósito de pedidos y, si no tiene, con el del artículo. Con disponible 0 o menos, "Sin stock" gana; con mínimo 0, nunca "Pocas unidades". Con `EXACTO` se muestran unidades de venta enteras (hacia abajo). | ✅ Aprobada (15/12/2026) |
| D14 | Orden del catálogo (1.2.2) | `?orden=` admite **A-Z** (por defecto) y **"Más nuevos"** (fecha de publicación). Sin orden por precio (cada proveedor usa una lista distinta); si hace falta, va al ROADMAP. | ✅ Aprobada (15/12/2026) |
| D15 | Listas que controla el aviso "Sin precio" (1.2.2) | La lista por defecto y las listas de los clientes con vínculo `APROBADO` o `SUSPENDIDO`; un aviso por lista sin precio. El filtro "Con avisos" junta sin precio, artículo dado de baja y por peso o combo (si cambió después de publicarlo). | ✅ Aprobada (15/12/2026) |
| D16 | E2E ahora (1.2.2) | La fase 14 suma los pasos de publicar, ver el catálogo con su precio, pausar y ver la página del proveedor, sin esperar a la spec 9. | ✅ Aprobada (15/12/2026) |
| D17 | Proveedor no disponible en el catálogo general (1.2.2) | Con la suscripción bloqueada o el comercio desactivado, sus artículos no aparecen en `/compras/marketplace` y en el filtro de proveedores figura deshabilitado con "(no disponible por ahora)"; su página muestra el mensaje de Q6. | ✅ Aprobada (15/12/2026) |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
enum VisibilidadPublicacion {
  SOLO_CLIENTES
  PAUSADA
  // PUBLICA: la agrega SPEC-PROV-011 (spec 14)
}

enum MostrarStock {
  EXACTO
  RANGO
}

/// Artículo publicado por un proveedor (SPEC-PROV-004 D1)
model PublicacionArticulo {
  Id                   BigInt                 @id @default(autoincrement())
  TenantId             BigInt                 // el proveedor
  ArticuloId           BigInt                 @unique
  Visibilidad          VisibilidadPublicacion @default(SOLO_CLIENTES)
  NombreUnidadVenta    String                 @default("Unidad") @db.VarChar(30)
  UnidadesPorBulto     Int                    @default(1)
  CantidadMinima       Int                    @default(1)
  MultiploVenta        Int                    @default(1)
  MostrarStock         MostrarStock           @default(RANGO)
  PermitePedirSinStock Boolean                @default(false)
  /// Si está vacía, se muestra Articulo.Detalle
  DescripcionLarga     String?                @db.VarChar(2000)
  FechaPublicacion     DateTime               @default(now())
  FechaActualizacion   DateTime               @updatedAt
  EstaEliminado        Boolean                @default(false)

  @@index([TenantId, Visibilidad, EstaEliminado])
}
```

Relaciones con `Tenant` y `Articulo`. La migración no toca datos.

### 5.2 Rutas

| Ruta | Métodos | Permiso | Tipo | Para qué |
|---|---|---|---|---|
| `/api/portal-proveedor/publicaciones` | GET | `publicaciones:get` | Proveedor | Paginado con `?q=&visibilidad=&aviso=`; `?Id=` una publicación. Incluye stock disponible, precio de la lista por defecto y avisos. |
| `/api/portal-proveedor/publicaciones` | POST | `publicaciones:set` | Proveedor | `{ articuloIds: [...], configuracion }`: publica varios a la vez. Ignora los ya publicados y responde cuáles no se pudieron (por peso, combo o dado de baja). |
| `/api/portal-proveedor/publicaciones` | PATCH | `publicaciones:set` | Proveedor | `{ id, ... }` edita una; `{ ids: [...], cambios }` aplica una acción masiva. |
| `/api/portal-proveedor/publicaciones` | DELETE | `publicaciones:set` | Proveedor | `?Id=` alterna la baja lógica (quitar y volver a publicar). |
| `/api/marketplace/catalogo` | GET | `marketplace:get` | Tienda | Paginado con `?q=&proveedorId=&marcaId=&rubroId=&orden=`: el catálogo de los proveedores vinculados (D6 a D8). Devuelve también los filtros disponibles (proveedores, marcas, rubros). |
| `/api/marketplace/proveedores/[id]` | GET | `marketplace:get` | Tienda | `[id]` es el comercio del proveedor: perfil público y estado del vínculo. Responde 404 si no hay vínculo que permita verlo. |

Las rutas nuevas van a [docs/API.md](../../../docs/API.md), a `permisos-rutas.test.ts` y a `tipo-comercio-rutas.test.ts`.

### 5.3 Reglas

1. **R1 — Solo campos públicos:** el catálogo sale de `catalogo.ts` con su lista cerrada de campos (D8). Un test falla si la respuesta trae un campo fuera de la lista.
2. **R2 — Solo proveedores vinculados:** el catálogo filtra por los vínculos `APROBADO` o `SUSPENDIDO` de la tienda de la sesión; nunca toma el comercio del proveedor como dato de confianza sin ese vínculo.
3. **R3 — Precio de su lista:** cada tienda ve el precio de la lista de su cliente asociado o la lista por defecto; sin precio, el artículo no aparece (D6).
4. **R4 — Se publica lo que se puede vender:** artículo del proveedor de la sesión, activo, por unidad y que no es combo. Si después se da de baja, la publicación deja de mostrarse sola y queda marcada.
5. **R5 — Valores válidos:** `UnidadesPorBulto`, `CantidadMinima` y `MultiploVenta` de 1 a 100.000; mínimo múltiplo del múltiplo; nombre de unidad de 1 a 30 caracteres.
6. **R6 — Stock del depósito de pedidos:** el disponible es solo el de `DepositoPedidosId`, nunca la suma de sucursales.
7. **R7 — Multi-tenant del proveedor:** en `/api/portal-proveedor/publicaciones`, artículos y publicaciones del comercio de la sesión.
8. **R8 — Lo que ya existe no cambia:** artículos, precios y stock no se modifican al publicar. El POS no cambia.

### 5.4 Interfaz

**Proveedor**
- **Menú Proveedor → "Publicaciones"**.
- **`/portal-proveedor/publicaciones`**: tabla con foto, artículo, "Caja x 12", mínimo y múltiplo, visibilidad (chip), stock disponible, precio por defecto y avisos. Filtro rápido "Con avisos". Botón **"Publicar artículos"**: buscador con selección múltiple y una configuración común (unidad, unidades por bulto, mínimo, múltiplo, stock, visibilidad).
- **Modal de edición**: los mismos campos, la descripción larga y una vista previa de la tarjeta como la ve la tienda.
- **Artículos (`/productos`)**: acción masiva "Publicar para clientes", que abre la misma configuración común.

**Tienda**
- **Menú Compras → "Marketplace"**.
- **`/compras/marketplace`**: buscador arriba, filtros a la izquierda (proveedor, marca, rubro), tarjetas con foto, descripción, proveedor, "Caja x 12", precio de la caja y por unidad (y sin IVA si la tienda es RI), mínimo y stock. Si no tiene proveedores vinculados: "Todavía no tenés proveedores en PuntoX. Pedile a tu proveedor que te invite o buscalo por CUIT", con el link a "Mis proveedores".
- **`/compras/marketplace/proveedores/[id]`**: logo, nombre, descripción, localidad, estado del vínculo ("Suspendido: Deuda vencida" si corresponde) y su catálogo.

---

## 6. Criterios de aceptación

```gherkin
Feature: Publicaciones y catálogo para clientes

  Scenario: Publicar varios artículos
    Given "Distribuidora Norte" elige 3 artículos en "Publicar artículos"
    And configura "Caja", 12 unidades, mínimo 2 y múltiplo 2
    When confirma
    Then quedan 3 publicaciones SOLO_CLIENTES con esa configuración
    And los artículos, sus precios y su stock no cambian

  Scenario: Un cliente ve el catálogo con su precio
    Given "Almacén Don Pepe" tiene un vínculo APROBADO y su cliente tiene la lista "Mayorista"
    And "Coca-Cola 500 ml" está publicada como "Caja x 12" con $14.400 en "Mayorista"
    When busca "coca" en Marketplace
    Then ve "Caja x 12 · $14.400 la caja ($1.200 por unidad)"

  Scenario: Cliente sin lista
    Given el cliente asociado no tiene lista de precios
    Then ve el precio de la lista por defecto del proveedor

  Scenario: Sin precio en su lista
    Given un artículo publicado sin precio en "Mayorista"
    Then "Almacén Don Pepe" no lo ve
    And el proveedor lo ve con el aviso "Sin precio en la lista Mayorista"

  Scenario: Tienda RI
    Given la tienda es Responsable Inscripta y el artículo tiene IVA 21 %
    Then ve también el precio sin IVA

  Scenario: Una tienda que no es cliente
    Given una tienda sin vínculo, o con el vínculo PENDIENTE, RECHAZADO, BLOQUEADO o CANCELADO
    Then no ve el catálogo del proveedor
    And /api/marketplace/proveedores/{id} responde 404

  Scenario: Vínculo suspendido
    Given el vínculo está SUSPENDIDO
    Then la tienda ve el catálogo y el aviso de la suspensión

  Scenario: Publicación pausada
    When el proveedor pausa una publicación
    Then deja de verse en el catálogo y conserva su configuración

  Scenario: Stock por rango
    Given el depósito de pedidos tiene 3 cajas y el StockMinimo es 5
    Then la tienda ve "Pocas unidades"
    And con 0 ve "Sin stock"

  Scenario: Stock exacto
    Given MostrarStock EXACTO y 38 cajas en el depósito de pedidos
    Then la tienda ve "38 cajas"
    And no ve el stock de otras sucursales

  Scenario: Artículo que no descuenta stock (1.2.0)
    Given un artículo con DescuentaStock en falso, publicado con MostrarStock EXACTO
    Then la tienda ve "Disponible", sin cantidad
    And puede pedirlo aunque su ArticuloStock sea 0

  Scenario: Lo que está en la calle no se ofrece (1.2.0, con la spec 19)
    Given 38 cajas en el depósito, 10 reservadas y 18 en la carga de un preventista
    Then la tienda ve "10 cajas" con MostrarStock EXACTO

  Scenario: Campos privados
    When la tienda pide el catálogo
    Then la respuesta no trae PrecioCosto, Ubicacion, otras listas ni stock de otras sucursales

  Scenario: Artículo por peso o combo
    When el proveedor intenta publicar un artículo por peso o un combo
    Then queda fuera con el motivo "Por ahora solo se publican artículos por unidad"

  Scenario: Mínimo que no es múltiplo
    When configura mínimo 3 y múltiplo 2
    Then se rechaza con "La cantidad mínima tiene que ser múltiplo de 2"

  Scenario: Artículo dado de baja
    Given una publicación de un artículo que después se da de baja
    Then deja de verse en el catálogo
    And el proveedor la ve con el aviso "Artículo dado de baja"

  Scenario: Proveedor con la suscripción bloqueada
    Then la tienda ve "El proveedor no está disponible por ahora" y no ve su catálogo

  Scenario: Una tienda no ve las publicaciones del proveedor
    Given un comercio TIENDA
    Then /portal-proveedor/publicaciones no está en su menú y la API responde 403
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Unitario (`src/lib/marketplace/catalogo.test.ts`) | Lista cerrada de campos (R1), precio de la lista del cliente o por defecto, sin precio no aparece (R3), precio por unidad y sin IVA, stock por rango y exacto del depósito de pedidos (D5, R6), visibilidad y estados del vínculo (D7). |
| Unitario (`src/lib/marketplace/publicacion.test.ts`) | Validaciones de R4 y R5. |
| API (`portal-proveedor/publicaciones`, `marketplace/catalogo`, `marketplace/proveedores/[id]`) | Alta múltiple con rechazados, acciones masivas, baja lógica; catálogo multi-tenant (dos proveedores, dos tiendas); 404 sin vínculo; suscripción bloqueada; permisos y tipo de comercio. Se suman a `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts`. |
| Permisos (`permissions.test.ts`, `modulos.test.ts`) | `publicaciones` solo proveedor. |
| Componente | Tabla de publicaciones con avisos, alta múltiple, modal con vista previa; catálogo con filtros y estado vacío; página del proveedor. |
| E2E | Llega con la fase de la etapa 1 (spec 9): publicar → la tienda vinculada lo ve. Toca el schema: suite completa al cerrar. |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/marketplace src/app/api/portal-proveedor src/app/api/marketplace src/lib/constants src/lib/tenant
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate        # PublicacionArticulo (la aplica el líder)
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_publicaciones` | §5.1. |
| `src/lib/marketplace/catalogo.ts` (nuevo) | Armado del catálogo de la tienda (D5 a D8). |
| `src/lib/marketplace/publicacion.ts` (nuevo) | Validaciones (R4, R5) y avisos. |
| `src/lib/validations/publicacion.schema.ts` (nuevo) | Zod. |
| `src/app/api/portal-proveedor/publicaciones`, `src/app/api/marketplace/catalogo`, `src/app/api/marketplace/proveedores/[id]` (nuevos) | §5.2. |
| `src/lib/constants/permissions.ts`, `src/lib/tenant/modulos.ts`, `Sidebar.tsx` | Módulo `publicaciones` y menús. |
| `src/app/(dashboard)/portal-proveedor/publicaciones`, `src/app/(dashboard)/compras/marketplace` (página y `proveedores/[id]`) (nuevos) | Pantallas. |
| Tabla de artículos (`/productos`) | Acción masiva "Publicar para clientes", solo proveedor. |
| `docs/API.md`, `docs/modules/permisos.md`, documento nuevo del portal en `docs/modules/` | Documentación. |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md). Importes con `Number()` antes de calcular; el precio por unidad y sin IVA se calculan en `catalogo.ts`, no en el navegador. Los textos en lenguaje simple ("Publicar para clientes", "Caja x 12", "Pocas unidades").

---

## 11. Límites

- **Siempre:** el catálogo solo por `catalogo.ts` (R1); tests multi-tenant con dos proveedores y dos tiendas; la suite completa de E2E al cerrar.
- **Preguntar antes:** mostrarle a la tienda un campo del artículo que no esté en D8; publicar artículos por peso o combos; hacer visible algo a tiendas sin vínculo (es la spec 14).
- **Nunca:** leer `Articulo` del proveedor desde una ruta de la tienda sin `catalogo.ts`; mostrar `PrecioCosto`, `Ubicacion`, otras listas o el stock de otras sucursales; modificar artículos, precios o stock al publicar.

---

## 12. Preguntas

### 12.1 Decididas con el usuario (04/12/2026)

| # | Pregunta | Decisión |
|---|---|---|
| Q1 | ¿La visibilidad `PUBLICA` entra ahora? | **No**: la agrega la spec 14, junto con la verificación y el directorio. En la etapa 1 todo es para clientes; tenerla antes confundiría al proveedor (la marcaría y nadie más la vería). |
| Q2 | ¿Se publican artículos por peso y combos? | **Por ahora no.** Por peso pide cantidades con decimales en el carrito, la reserva y la recepción; los combos descuentan el stock de sus componentes. Van al ROADMAP si un proveedor los necesita. |
| Q3 | Si el artículo no tiene precio en la lista del cliente, ¿qué ve la tienda? | **No lo ve**, para que no pueda pedir algo sin precio, y el proveedor lo ve marcado para corregirlo (D6). |
| Q4 | ¿Una tienda suspendida ve el catálogo? | **Sí**, como dice el borrador: la suspensión limita los pedidos (spec 8), no la vidriera. Ve el aviso con el motivo. |
| Q5 | ¿Precio con o sin IVA? | **Con IVA**, como en toda la aplicación; a la tienda **Responsable Inscripta** también sin IVA, porque es el que le importa (el IVA lo recupera). |
| Q6 | ¿Qué pasa si la suscripción del proveedor está bloqueada? | **El catálogo no se muestra** y la tienda ve "El proveedor no está disponible por ahora". Así no le piden a un proveedor que no puede entrar a ver los pedidos. |
