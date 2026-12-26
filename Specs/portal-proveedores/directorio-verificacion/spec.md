# 🔎 Especificación Técnica (SDD): Verificación, directorio y catálogo público

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-PROV-011` |
| **Versión** | `1.4.1` |
| **Estado** | ✅ **APROBADA** · 🟢 implementada y validada en local (26/12/2026); migración aplicada en la base de prueba el 26/12/2026 ([tareas](task.md#cierre-26122026)) |
| **Fecha de actualización** | 2026-12-25 |
| **Módulos relacionados** | Superadmin (comercios), Perfil del proveedor, Publicaciones, Marketplace (tienda), Vínculos comerciales, Zonas de reparto |
| **Mapa** | [Portal de Proveedores](../README.md) — spec 14, etapa 3 (Marketplace abierto) |
| **Borrador de origen** | [portal-proveedores-marketplace.md](../../../docs/archivo/portal-proveedores-marketplace.md) §2.3 (verificación), §2.6.2 (`/admin/tenants`), §2.6.4 (`/compras/marketplace`, `proveedores`, `proveedores/[id]`, `productos`), §3.1 (`PUBLICA`), §3.2 (directorio y catálogo general), §3.2.2 (cobertura), §8.2 (`PerfilProveedor.Verificado`), §8.3 regla 3, §10.2 y §10.3, §12 ("Proveedor sin verificar") · `PROV-D4` |
| **Depende de** | [SPEC-PROV-004](../publicaciones-proveedor/spec.md) (publicaciones y `catalogo.ts`); usa [SPEC-PROV-003](../vinculos-comerciales/spec.md) (solicitud de vínculo) y [SPEC-PROV-007](../fecha-entrega-zonas/spec.md) (zonas como cobertura) |
| **Habilita** | Seguir y comunicados (spec 15), promociones destacadas (spec 16) |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-04 | Borrador: relevamiento, decisiones D1 a D13 propuestas y preguntas Q1 a Q6. |
| 1.1.0 | 2026-12-04 | Spec aprobada por el usuario: D1 a D13 confirmadas y Q1 a Q6 resueltas con la propuesta (aparecer en el directorio lo elige el proveedor; precios públicos ocultos por defecto; categorías comunes; verificación manual con la constancia de ARCA; los proveedores no ven el Marketplace; sin posiciones pagas). |
| 1.2.0 | 2026-12-24 | Regla aprobada por Agustín: [baja de productos con transferencias en camino](#baja-de-productos-y-transferencias). Afecta a [SPEC-STOCK-001](../transferencias-stock/spec.md). Para comunicar a Albano. |
| 1.3.0 | 2026-12-24 | Aclaración de D7, aprobada por Agustín: con precios `OCULTOS`, "Pedí ser cliente para ver precios"; con `LISTA_POR_DEFECTO` y sin precio cargado en esa lista, "Precio no disponible". Reemplaza la lectura amplia de la decisión 4 del plan. |
| 1.3.1 | 2026-12-25 | Precisión de D11, pedida por Agustín (la lista de públicas faltaba en la pantalla): paginada; en ella "Solicitar ser cliente" abre la solicitud, y no se ofrece si ya hay una pendiente; quien llega desde una tarjeta del catálogo puede volver a él. |
| 1.4.0 | 2026-12-25 | Pedido por Agustín. **Extensión visual:** insignia "Proveedor verificado" en Explorar, en la ficha y en Mis proveedores, solo si `EstadoVerificacion` es `VERIFICADO`; las tres respuestas suman `verificado`. No es una garantía comercial ni financiera de PuntoX, y la insignia lo dice. Sin campos, estados ni migraciones nuevas. **Menú:** sección propia `Marketplace` (Explorar marketplace, Mis proveedores, Mis pedidos), que deja de estar dentro de Artículos; mismas rutas y permisos. |
| 1.4.1 | 2026-12-25 | Pedido por Agustín: la ruta superior del Marketplace es `Inicio > Marketplace > …`, sin pasar por Compras. Solo visual. |

---

## 1. Objetivo

Abrir el Marketplace: que una tienda pueda **encontrar proveedores que no conoce**, ver lo que venden y pedir ser su cliente. Para que eso sea confiable, PuntoX **verifica** a cada proveedor antes de mostrarlo (`PROV-D4`).

Hasta ahora (etapas 1 y 2) el proveedor trabaja solo con sus clientes, por invitación o por CUIT. Esta spec suma cuatro cosas:
- la **verificación** por el superadmin;
- la visibilidad **pública** de las publicaciones;
- el **directorio** de proveedores;
- el **catálogo general** de artículos.

**Para quién:**
- La **tienda**, que hoy depende de que el viajante pase por el local.
- El **proveedor**, que quiere sumar clientes nuevos.
- El **superadmin de PuntoX**, que cuida que en el directorio haya comercios reales.

**Éxito:**
1. "Distribuidora Norte" completa su perfil, activa "Aparecer en el directorio", marca 120 artículos como públicos y pide la verificación.
2. El superadmin revisa la constancia del CUIT y la verifica.
3. "Kiosco Central", en Bahía Blanca, busca "gaseosas" en el catálogo general. Ve los artículos de Distribuidora Norte con "Reparte en tu zona: martes y viernes" y "Pedido mínimo: $100.000", y toca "Solicitar ser cliente".

---

## 2. Estado actual del código

Relevado el 04/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | Solo el superadmin da de alta comercios. `/admin/tenants/[id]` muestra la ficha; con la spec 2 suma el tipo de comercio. | `src/app/(dashboard)/admin/tenants`, `api/admin/tenants` |
| E2 | `PerfilProveedor` (spec 2) tiene descripción y depósito de pedidos; razón social, CUIT, logo y contacto se leen de `Configuracion`. Las specs 8 a 13 le sumaron condiciones (monto mínimo, horario de corte, plazos). | [SPEC-PROV-002](../tenant-proveedor/spec.md) D8 |
| E3 | Las publicaciones tienen `SOLO_CLIENTES` y `PAUSADA`. El catálogo de la tienda sale de `catalogo.ts`, con una lista cerrada de campos y el precio de la lista del cliente o la lista por defecto. | [SPEC-PROV-004](../publicaciones-proveedor/spec.md) D2, D6, D8 |
| E4 | La tienda busca un proveedor por **CUIT exacto** (verificado o no) y le envía la solicitud de vínculo. | [SPEC-PROV-003](../vinculos-comerciales/spec.md) D6 |
| E5 | Las zonas de reparto tienen localidades y días; el perfil tiene `DiasEntregaFueraZona` opcional. | [SPEC-PROV-007](../fecha-entrega-zonas/spec.md) |
| E6 | Los **rubros** y las **marcas** son de cada comercio: el rubro "Bebidas" de un proveedor no es el mismo registro que el de otro. No hay categorías comunes entre comercios. | `prisma/schema.prisma` (`Rubro`, `Marca`) |
| E7 | El módulo `marketplace` es solo de tiendas (spec 2): los proveedores no ven el Marketplace. | [SPEC-PROV-002](../tenant-proveedor/spec.md) |

---

## 3. Alcance

**Incluye:**
- **Verificación**: el proveedor la pide; el superadmin verifica, rechaza o quita la verificación.
- **"Aparecer en el directorio"**: una opción del proveedor (Q1).
- **Categorías del Marketplace**: una lista común y la relación de cada rubro del proveedor con una categoría.
- Visibilidad **`PUBLICA`** en las publicaciones.
- **Directorio** (`/compras/marketplace/proveedores`) y **página pública del proveedor**.
- **Catálogo general** (`/compras/marketplace/productos`), con buscador y filtros.
- **Precios públicos** a elección del proveedor (Q2).
- El inicio del Marketplace (`/compras/marketplace`) con buscador y accesos.

**No incluye:**
- **Seguir** proveedores y comunicados (spec 15). El botón "Seguir" aparece con esa spec.
- Promociones destacadas (spec 16).
- Registro público de comercios: las altas las sigue haciendo el superadmin (pedido por WhatsApp, spec 6).
- Posiciones pagas o destacadas en el directorio.
- Que un proveedor vea el directorio o el catálogo de otros (E7).

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | Datos de verificación | `PerfilProveedor` suma:<br>• `EstadoVerificacion`: `SIN_SOLICITAR`, `PENDIENTE`, `VERIFICADO` o `RECHAZADO`;<br>• fecha de solicitud y de verificación;<br>• el usuario superadmin que verificó;<br>• una observación (motivo del rechazo o nota interna). | ✅ Confirmada (04/12/2026) |
| D2 | Pedir la verificación | Desde el perfil, **"Pedir verificación"**. Solo se habilita con el perfil completo:<br>• razón social, CUIT, dirección y teléfono (de `Configuracion`);<br>• logo;<br>• descripción;<br>• al menos una zona de reparto o días de entrega fuera de zona;<br>• al menos un artículo publicado.<br>Si falta algo, la pantalla dice qué. | ✅ Confirmada (04/12/2026) |
| D3 | Verificar | El superadmin ve en `/admin/tenants` el filtro **"Pendientes de verificación"**. En la ficha tiene:<br>• los datos del perfil;<br>• el link a la **constancia de inscripción de ARCA** con el CUIT;<br>• la fecha de alta y el plan.<br>Con eso **verifica** o **rechaza** con un motivo, que ve el proveedor. **Quitar la verificación** pide un motivo y saca al proveedor del directorio y del catálogo público al instante. Los vínculos existentes no cambian. | ✅ Confirmada (04/12/2026) |
| D4 | Aparecer en el directorio | `PerfilProveedor.MostrarEnDirectorio` (**apagado por defecto**, Q1). Se muestra en el directorio y en el catálogo público si está **verificado y con la opción prendida** y la suscripción está activa. El proveedor la puede apagar cuando quiera, sin perder la verificación. | ✅ Confirmada (04/12/2026) |
| D5 | Visibilidad `PUBLICA` | La publicación suma `PUBLICA`: la ve **cualquier tienda** en el catálogo general y en la página del proveedor, si el proveedor se muestra (D4). Si no se muestra, una publicación `PUBLICA` se comporta como `SOLO_CLIENTES`, con el aviso "Visible solo para clientes hasta que aparezcas en el directorio". Acción masiva "Hacer pública". | ✅ Confirmada (04/12/2026) |
| D6 | Qué ve una tienda que no es cliente | Los campos de `catalogo.ts` (spec 7, D8), con estas diferencias:<br>• **precio** según D7;<br>• **stock**: solo "Disponible" o "Sin stock", nunca cantidades;<br>• **no puede agregar al carrito**: en su lugar ve "Solicitar ser cliente".<br>Una tienda con vínculo aprobado o suspendido ve lo de siempre (spec 7), públicas y para clientes. | ✅ Confirmada (04/12/2026) |
| D7 | Precios públicos | `PerfilProveedor.PreciosPublicos`: `OCULTOS` (por defecto, "Pedí ser cliente para ver precios") o `LISTA_POR_DEFECTO`, que muestra el precio de esa lista con la leyenda "Precio de referencia" (Q2); si el artículo no tiene precio en esa lista, "Precio no disponible", sin inventar uno. Los clientes ven siempre su lista, como en la spec 7. | ✅ Confirmada (04/12/2026) |
| D8 | Categorías del Marketplace | Una lista **común** `CategoriaMarketplace`, que administra el superadmin. Viene cargada con: Almacén, Bebidas, Golosinas y kiosco, Lácteos y frescos, Fiambres y quesos, Congelados, Panificados, Limpieza, Perfumería e higiene, Cigarrillos, Mascotas, Bazar y Otros. El proveedor relaciona **cada rubro suyo con una categoría** (`RubroCategoriaMarketplace`); el artículo hereda la categoría de su rubro. Para publicar en `PUBLICA`, el rubro tiene que tener categoría (Q3). | ✅ Confirmada (04/12/2026) |
| D9 | Directorio | `/compras/marketplace/proveedores`: tarjetas con:<br>• logo, nombre de fantasía (o razón social), localidad y descripción corta;<br>• las **categorías** (las de sus artículos públicos);<br>• **"Reparte en tu zona"** con los días, o "Entrega fuera de zona: 5 días", o "No reparte en tu zona";<br>• el pedido mínimo;<br>• el estado del vínculo ("Sos cliente", "Solicitud enviada").<br>Filtros: texto, categoría y "Solo los que reparten en mi zona". Orden: primero los que reparten en la zona de la tienda, después por nombre. Sin posiciones pagas. | ✅ Confirmada (04/12/2026) |
| D10 | Zona de la tienda | Se usa la localidad de la **sucursal activa** (o la del comercio si la sucursal no tiene, spec 10). "Reparte en tu zona" = la localidad está en una zona del proveedor (spec 10). Si el proveedor tiene entrega fuera de zona, se muestra con sus días. | ✅ Confirmada (04/12/2026) |
| D11 | Página del proveedor | `/compras/marketplace/proveedores/[id]` (amplía la de la spec 7): perfil, condiciones (mínimo, días de reparto en tu zona, condiciones de pago que acepta) y catálogo. Una tienda que no es cliente ve las públicas (D6) y el botón **"Solicitar ser cliente"**, que abre la solicitud de la spec 6. Las públicas van paginadas, con las tarjetas y las reglas de precio y stock del catálogo general; sin ninguna, se avisa. Desde la tarjeta del catálogo se llega a esta página y se puede volver. | ✅ Confirmada (04/12/2026) |
| D12 | Catálogo general | `/compras/marketplace/productos`: busca por texto o código de barras en lo que la tienda puede ver:<br>• las publicaciones de sus proveedores (públicas y para clientes);<br>• las públicas de los proveedores que se muestran.<br>Filtros: categoría, proveedor, marca (por nombre), "Solo mis proveedores" y "Solo los que reparten en mi zona". Cada resultado muestra el proveedor y, si no es cliente, D6. Paginado de a 24, sin poder pedir más de 100 por página. | ✅ Confirmada (04/12/2026) |
| D13 | Inicio del Marketplace | `/compras/marketplace`: el buscador del catálogo general, "Mis proveedores", "Proveedores que reparten en tu zona" (hasta 8) y el acceso al directorio. Las novedades y las promociones se suman con las specs 15 y 16. | ✅ Confirmada (04/12/2026) |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
enum EstadoVerificacion {
  SIN_SOLICITAR
  PENDIENTE
  VERIFICADO
  RECHAZADO
}

enum PreciosPublicos {
  OCULTOS
  LISTA_POR_DEFECTO
}

enum VisibilidadPublicacion {
  SOLO_CLIENTES
  PAUSADA
  PUBLICA            // SPEC-PROV-011
}

model PerfilProveedor {
  // ...campos anteriores
  EstadoVerificacion        EstadoVerificacion @default(SIN_SOLICITAR)
  FechaSolicitudVerificacion DateTime?
  FechaVerificacion         DateTime?
  VerificadoPorUsuarioId    BigInt?
  ObservacionVerificacion   String?            @db.VarChar(500)
  MostrarEnDirectorio       Boolean            @default(false)
  PreciosPublicos           PreciosPublicos    @default(OCULTOS)

  @@index([EstadoVerificacion, MostrarEnDirectorio])
}

/// Lista común, sin TenantId (la administra el superadmin) — D8
model CategoriaMarketplace {
  Id            BigInt  @id @default(autoincrement())
  Nombre        String  @unique @db.VarChar(80)
  Orden         Int     @default(0)
  EstaEliminado Boolean @default(false)
}

/// Rubro del proveedor → categoría común — D8
model RubroCategoriaMarketplace {
  Id                     BigInt @id @default(autoincrement())
  TenantId               BigInt // proveedor
  RubroId                BigInt
  CategoriaMarketplaceId BigInt

  @@unique([TenantId, RubroId])
  @@index([CategoriaMarketplaceId])
}

model PublicacionArticulo {
  // ...campos de la spec 7
  @@index([Visibilidad, TenantId])
}
```

La migración agrega el valor al enum, carga las categorías iniciales y deja a todos los proveedores `SIN_SOLICITAR` y fuera del directorio: no cambia nada hasta que el proveedor lo pida.

### 5.2 Rutas

| Ruta | Métodos | Permiso | Para qué |
|---|---|---|---|
| `/api/portal-proveedor/perfil` (spec 2) | GET · PATCH | Administrador (como en la spec 2) | Suma `MostrarEnDirectorio`, `PreciosPublicos` y la lista de lo que falta para pedir la verificación (D2). |
| `/api/portal-proveedor/perfil/verificacion` | POST | Administrador | Pedir la verificación (D2): `PENDIENTE`. |
| `/api/portal-proveedor/categorias` | GET · PUT | `publicaciones:get` / `publicaciones:set` | Rubros del proveedor y su categoría (D8). |
| `/api/portal-proveedor/publicaciones` (spec 7) | — | `publicaciones:*` | Acepta `PUBLICA` y la acción masiva "Hacer pública". |
| `/api/admin/tenants/[id]/verificacion` | PATCH | superadmin | `{ accion: VERIFICAR \| RECHAZAR \| QUITAR, observacion? }` (D3). |
| `/api/admin/categorias-marketplace` | GET · POST · PATCH · DELETE | superadmin | D8. |
| `/api/marketplace/proveedores` | GET | `marketplace:get` | Directorio (D9, D10), paginado con `?q=&categoriaId=&soloMiZona=`. |
| `/api/marketplace/proveedores/[id]` | GET | `marketplace:get` | Página del proveedor (D11). |
| `/api/marketplace/productos` | GET | `marketplace:get` | Catálogo general (D12). |

Todo lo que ve la tienda sale de `src/lib/marketplace/catalogo.ts` (artículos) y de `src/lib/marketplace/directorio.ts` (perfiles), con listas cerradas de campos. Las rutas nuevas van a [docs/API.md](../../../docs/API.md), a `permisos-rutas.test.ts` y a `tipo-comercio-rutas.test.ts`.

### 5.3 Reglas

1. **R1 — Visible = verificado + en el directorio + suscripción activa:** un proveedor que no cumple las tres no aparece en el directorio ni en las búsquedas de tiendas que no son sus clientes. La regla está en un solo lugar (`directorio.ts`) y la usan las tres rutas de la tienda.
2. **R2 — Sin vínculo no se pide:** una tienda que no es cliente no puede agregar al carrito ni enviar pedidos (spec 8 ya lo exige: 403).
3. **R3 — Solo campos públicos:** a quien no es cliente nunca le llegan cantidades de stock, ni precios si están ocultos, ni otras listas (test de campos, como el R1 de la spec 7).
4. **R4 — Clientes, como siempre:** para una tienda con vínculo, nada de esta spec cambia lo que ya veía.
5. **R5 — Quitar la verificación es inmediato:** desde ese momento, ninguna tienda sin vínculo ve al proveedor ni sus públicas.
6. **R6 — Solo tiendas:** el directorio y el catálogo general responden 403 a un proveedor (módulo `marketplace`, E7).
7. **R7 — Paginado con tope:** como máximo 100 resultados por página en las tres rutas; la búsqueda pide al menos 2 caracteres.

### 5.4 Interfaz

**Proveedor**
- **Perfil** (`/portal-proveedor/perfil`):
  - el bloque **"Directorio del Marketplace"**, con el estado de la verificación ("Sin pedir", "En revisión", "Verificado ✓", "Rechazada: …");
  - la lista de lo que falta y el botón "Pedir verificación";
  - el interruptor "Aparecer en el directorio";
  - "Precios para quienes no son clientes" (Ocultos o Lista por defecto).
- **Categorías**: una tabla con cada rubro y su categoría del Marketplace.
- **Publicaciones**: la opción "Pública" y la acción masiva "Hacer pública"; el aviso de D5 y "Sin categoría" en los rubros sin relacionar.

**Superadmin**
- `/admin/tenants`: el filtro "Pendientes de verificación" y la marca "Verificado".
- Ficha del comercio: el bloque de verificación con el link a ARCA y los botones Verificar, Rechazar y Quitar verificación.
- `/admin/categorias-marketplace`: CRUD de la lista común.

**Tienda**
- **Inicio del Marketplace** (D13), **Directorio** (D9), **Página del proveedor** (D11) y **Catálogo general** (D12).
- En los artículos de proveedores que no son suyos: "Pedí ser cliente para ver precios" o "Precio de referencia", "Disponible" y "Solicitar ser cliente".

---

### Baja de productos y transferencias

No se da de baja un producto que está en una transferencia `ENVIADA` (en camino): 409 `PRODUCTOS_CON_TRANSFERENCIAS` con el número, el origen y el destino, para que se reciba o se anule. No se escribe nada ni se toca la transferencia. Un borrador no impide la baja: al enviarlo se rechaza el producto dado de baja. Las recibidas y anuladas no impiden la baja y conservan su historial. Vale para la baja individual y para la baja desde un rubro. Para que un envío y una baja simultáneos no se crucen, el envío toma `FOR SHARE` sobre las filas de `Articulo` (ascendente, antes del stock) y recién después controla que estén activos.

## 6. Criterios de aceptación

```gherkin
Feature: Verificación, directorio y catálogo público

  Scenario: Pedir la verificación con el perfil incompleto
    Given un proveedor sin logo ni zonas de reparto
    Then "Pedir verificación" está deshabilitado y dice "Falta: logo, zona de reparto"

  Scenario: El superadmin verifica
    Given "Distribuidora Norte" pidió la verificación
    When el superadmin la verifica
    Then queda VERIFICADO con la fecha y el usuario

  Scenario: Verificado pero sin aparecer
    Given un proveedor verificado con "Aparecer en el directorio" apagado
    Then no aparece en el directorio
    And sus publicaciones públicas solo las ven sus clientes

  Scenario: Proveedor sin verificar
    Given "Distribuidora Nueva" todavía no fue verificada
    Then no aparece en el directorio ni en el catálogo general de tiendas que no son sus clientes
    And se la puede encontrar por CUIT exacto, como en la spec 6

  Scenario: Directorio con zona
    Given "Kiosco Central" con sucursal en Bahía Blanca
    And "Distribuidora Norte" reparte en Bahía Blanca martes y viernes
    When abre el directorio
    Then ve a "Distribuidora Norte" primero, con "Reparte en tu zona: martes y viernes"

  Scenario: Artículo público con precios ocultos
    Given una publicación PUBLICA y precios públicos OCULTOS
    When una tienda que no es cliente la ve en el catálogo general
    Then ve "Pedí ser cliente para ver precios", "Disponible" y "Solicitar ser cliente"
    And la respuesta no trae precio ni cantidad de stock

  Scenario: Precio de referencia
    Given precios públicos LISTA_POR_DEFECTO
    Then la tienda que no es cliente ve el precio de la lista por defecto con "Precio de referencia"

  Scenario: Un cliente ve lo de siempre
    Given "Kiosco Central" es cliente de "Distribuidora Norte" con la lista Mayorista
    Then en el catálogo general ve las públicas y las de solo clientes con su precio Mayorista y su stock

  Scenario: Sin vínculo no se pide
    When una tienda que no es cliente intenta agregar al carrito
    Then responde 403

  Scenario: Solicitar ser cliente desde el directorio
    When la tienda toca "Solicitar ser cliente"
    Then se crea la solicitud de vínculo de la spec 6

  Scenario: Quitar la verificación
    Given un proveedor que aparece en el directorio
    When el superadmin le quita la verificación con un motivo
    Then desaparece del directorio y del catálogo general al instante
    And sus clientes siguen comprando como antes

  Scenario: Rubro sin categoría
    Given el rubro "Varios" sin categoría del Marketplace
    When el proveedor intenta hacer pública una publicación de ese rubro
    Then responde 400 con "Elegí la categoría del Marketplace para el rubro Varios"

  Scenario: Un proveedor no ve el directorio
    When un proveedor llama al directorio
    Then responde 403
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Unitario (`src/lib/marketplace/directorio.test.ts`) | R1 (las tres condiciones), zona de la tienda (D10), orden del directorio, lo que falta para pedir la verificación (D2). |
| Unitario (`catalogo.test.ts`, se amplía) | D6 y D7: cliente o no cliente, precio oculto o de referencia, stock sin cantidades; R3 con test de campos. |
| API (`marketplace/proveedores`, `proveedores/[id]`, `productos`, `portal-proveedor/perfil/verificacion`, `categorias`, `admin/tenants/[id]/verificacion`, `admin/categorias-marketplace`) | Cada camino de §6; permisos; superadmin; R5, R6, R7; multi-tenant con dos proveedores (uno visible y otro no) y dos tiendas (cliente y no cliente). Se suman a `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts`. |
| Componente | Bloque de directorio del perfil, categorías, verificación en el superadmin, directorio, página del proveedor, catálogo general. |
| E2E | La fase 14 suma: el superadmin verifica al proveedor de prueba, el proveedor aparece y una tercera tienda sin vínculo lo encuentra y solicita ser cliente. Suite completa al cerrar. |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/marketplace src/app/api/marketplace src/app/api/portal-proveedor src/app/api/admin
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate        # verificación, directorio, categorías y PUBLICA (la aplica el líder)
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_directorio` | §5.1, con las categorías iniciales. |
| `src/lib/marketplace/directorio.ts` (nuevo) | R1, D9, D10. |
| `src/lib/marketplace/catalogo.ts` (spec 7) | D5 a D7 y D12. |
| `src/app/api/marketplace/proveedores/**`, `.../productos` | §5.2. |
| `src/app/api/portal-proveedor/perfil/**`, `.../categorias` | Perfil, verificación y categorías. |
| `src/app/api/admin/tenants/[id]/verificacion`, `src/app/api/admin/categorias-marketplace` (nuevos) | Superadmin. |
| `src/app/(dashboard)/compras/marketplace` (inicio, `proveedores`, `proveedores/[id]`, `productos`) | Pantallas de la tienda. |
| `src/app/(dashboard)/portal-proveedor/perfil`, `.../categorias`, publicaciones | Pantallas del proveedor. |
| `src/app/(dashboard)/admin/tenants`, `.../categorias-marketplace` | Pantallas del superadmin. |
| `docs/API.md`, documento del portal, `docs/modules/` (superadmin) | Documentación. |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md). Lo que ve la tienda sale de `catalogo.ts` y `directorio.ts`, nunca de una consulta directa a otro comercio. Textos en lenguaje simple ("Reparte en tu zona", "Pedí ser cliente para ver precios", "Solicitar ser cliente", "En revisión").

---

## 11. Límites

- **Siempre:** la regla de visibilidad en un solo lugar (R1); el test de campos para quien no es cliente (R3); tests con proveedores visibles y no visibles; la suite completa de E2E al cerrar.
- **Preguntar antes:** mostrar cantidades de stock o precios ocultos a quien no es cliente; dejar que un proveedor vea el directorio; agregar posiciones pagas; un índice de texto (`pg_trgm`) si la búsqueda resulta lenta.
- **Nunca:** mostrar en el directorio a un proveedor sin verificar o con la opción apagada; aceptar pedidos de tiendas sin vínculo; leer artículos de otro comercio fuera de `catalogo.ts`.

---

## 12. Preguntas resueltas (04/12/2026)

El usuario aprobó las seis propuestas.

| # | Pregunta | Resolución |
|---|---|---|
| Q1 | ¿Un proveedor verificado aparece **solo** en el directorio, o lo elige él? | **Lo elige él**, con "Aparecer en el directorio" apagado por defecto. Muchas distribuidoras quieren usar PuntoX solo con sus clientes y no mostrarse. |
| Q2 | ¿Las tiendas que **no son clientes** ven precios? | **Lo decide el proveedor**: por defecto **ocultos** ("Pedí ser cliente para ver precios"), o el precio de su lista por defecto como "Precio de referencia". Muchos no quieren que la competencia vea sus precios. |
| Q3 | Los rubros son de cada comercio. ¿Cómo filtramos por categoría entre proveedores? | Con una **lista común de categorías** que administra el superadmin. Cada proveedor relaciona sus rubros con una categoría una sola vez, y sus artículos la heredan. Para hacer pública una publicación, su rubro tiene que tener categoría. |
| Q4 | ¿Qué revisa el superadmin para verificar? | El **CUIT en la constancia de inscripción de ARCA** (link directo desde la ficha), que la razón social coincida, que tenga actividad mayorista o de distribución y que el perfil esté completo. Por ahora la revisión es manual: consultar el padrón de ARCA automáticamente queda para después. |
| Q5 | ¿Los **proveedores** pueden ver el directorio y el catálogo de otros proveedores? | **No**: el Marketplace es de las tiendas (spec 2). Así un proveedor no puede mirar los catálogos de la competencia. |
| Q6 | ¿Hace falta un **orden** pago o destacado en el directorio? | **No por ahora**: primero los que reparten en la zona de la tienda y después por nombre. Si más adelante se quiere destacar proveedores, va en una spec propia. |
