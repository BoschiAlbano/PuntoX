# 📚 Especificación Técnica (SDD): Base común de artículos

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-ART-001` *(núcleo compartido)* |
| **Versión** | `1.2.0` |
| **Estado** | ✅ **APROBADA** por Albano el 24/12/2026. 🟢 Etapa 1 implementada el 26/12/2026 ([plan](plan.md), [tareas](task.md)). Etapa 2, por decidir |
| **Fecha de actualización** | 2026-12-26 |
| **Módulos relacionados** | Artículos (alta y edición), Superadmin ("Base de artículos"), Marketplace (categorías comunes) |
| **Depende de** | [SPEC-PROV-011](../portal-proveedores/directorio-verificacion/spec.md) (spec 14), por la lista común `CategoriaMarketplace` (su D8) |
| **Habilita** | — |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 0.1.0 | 2026-12-24 | Borrador a partir de una idea de Albano: relevamiento, decisiones D1 a D14 y preguntas Q1 a Q5. Albano ya definió que lo que carga un comercio aparece enseguida como "Sin revisar" (D3). |
| 1.0.0 | 2026-12-24 | Spec aprobada por Albano: D1 a D14 confirmadas y Q1 a Q5 resueltas con la propuesta (aportan todos los comercios; avisar errores, más adelante; no se crean artículos sin precio; sin datos de Open Food Facts por ahora; primero la etapa 1). |
| 1.1.0 | 2026-12-26 | Albano aprobó el plan y las tareas de la etapa 1. Se pasan a la spec: más códigos excluidos (D7, PD2), quién carga el contenido (D5, PD3), el superadmin aporta como cualquiera desde un comercio (D8, PD7), marca, rubro y unidad nuevos se crean junto con el artículo (D9, PD8), rubro sugerido por relación (D10, PD9) y requisitos para aprobar (D4, PD15). La carga inicial la hace el superadmin desde su panel. |
| 1.2.0 | 2026-12-26 | Cierre de la etapa 1. Precisiones de la implementación: al escanear se conserva el código tal como se leyó, para que lo encuentre la caja; "Con datos faltantes" no cuenta las ocultas; una entrada con código inválido no se puede aprobar; el IVA de una entrada tiene que ser uno activo del sistema. |

---

## 1. Problema y objetivo

Todos los comercios venden más o menos los mismos artículos, y cada uno los carga de cero. La foto ya se comparte; el resto de los datos, no.

**Objetivo:** que un artículo que ya cargó otro comercio se pueda **buscar y copiar** con su foto y sus datos. El comercio completa solo lo suyo: costo, precio y stock.

**Para quién:** cualquier comercio, tienda o proveedor. Sirve sobre todo al que recién empieza y tiene cientos de artículos por cargar.

**Éxito:**
1. "Kiosco Central" toca "Nuevo artículo" y escanea unas Oreo que nunca cargó.
2. Ve "Galletitas Oreo 118 g", con su foto, y la elige.
3. El formulario se completa. Pone costo, precio y stock, y guarda.
4. Escanea un alfajor regional que no está en la base y lo carga a mano, como hoy.
5. El próximo comercio que escanea ese alfajor ya lo encuentra, marcado "Sin revisar".
6. El superadmin lo revisa, le corrige el nombre y lo aprueba.

**Se entrega en dos etapas.** La 1 sirve sola.

| Etapa | Qué es |
|---|---|
| **1** | Buscar y copiar un artículo al crearlo, aporte automático de los comercios y revisión del superadmin |
| **2** | Carga masiva: elegir una categoría, tildar muchos artículos y completar solo los precios |

---

## 2. Cómo funciona hoy

Relevado el 24/12/2026:

| # | Hecho | Referencia |
|---|---|---|
| E1 | Ya hay una tabla común a todos los comercios, `ImagenProductoCache`: **código de barras (único), descripción y foto**. Se llena sola al guardar un artículo con foto y código real. | `schema.prisma`, `imagenProductoCache.ts` |
| E2 | Un comercio nunca pisa lo que ya está; el superadmin, sí. Dos altas a la vez del mismo código no están coordinadas. | `guardarEnCacheSiCorresponde()` |
| E3 | Un artículo **sin foto** no aporta nada: la foto es obligatoria en esa tabla. | `ImageUrl` |
| E4 | Los códigos que genera PuntoX se marcan con `CodigoBarraGenerado` y no se comparten. **No hay control de los códigos de balanza** (13 dígitos que empiezan con 20 a 29) ni del dígito verificador: un código mal tipeado entra a la base común. | `ProductoForm.tsx`, `imagenProductoCache.ts` |
| E5 | "Buscar foto" busca por código y después por descripción, primero en esta tabla y después en Open Food Facts. Trae **solo la foto**. La copia al almacenamiento del comercio. | `buscar-foto`, `buscar-foto-texto`, `SeleccionarFotoModal.tsx` |
| E6 | El superadmin tiene un panel para buscar, reemplazar y borrar fotos. | `/admin/imagenes-cache` |
| E7 | **Marca, rubro y unidad de medida** son de cada comercio y son obligatorios en el artículo. El **IVA** es una tabla común. | `schema.prisma`, `producto.schema.ts` |
| E8 | Los artículos se crean en un solo lugar: `POST /api/productos`. Ahí se controlan los códigos repetidos y el límite de artículos del plan. | `api/productos/route.ts` |
| E9 | No hay categorías comunes entre comercios. Las crea la spec 14 (`CategoriaMarketplace`), donde el proveedor relaciona sus rubros con ellas (`RubroCategoriaMarketplace`). | SPEC-PROV-011 D8 |
| E10 | Hay un archivo con "los 50 artículos más vendidos" para cargar un comercio desde un script. **No sirve como carga inicial de la base:** 40 de los 50 códigos de barras no pasan el dígito verificador. | `prisma/json/articulos.json`, `seed-catalogo-tenant.ts` |

---

## 3. Alcance

**Incluye (etapa 1):**
- Ampliar la tabla de E1 con marca, contenido, categoría, IVA, tipo de venta, unidad y estado de revisión.
- Buscar por código de barras o por texto al crear un artículo, y completar el formulario.
- El aporte automático de los comercios al guardar un artículo.
- La pantalla del superadmin para revisar, corregir, aprobar, ocultar y agregar.

**Incluye (etapa 2):**
- La pantalla de carga masiva, por categoría o por búsqueda.

**No incluye:**
- **Precios, costos o precios sugeridos** de otros comercios, en ninguna etapa.
- Actualizar artículos ya creados cuando cambia la base (D2).
- Artículos sin código de barras real: fiambres por peso, elaboración propia, combos.
- Importar un catálogo completo de un tercero (ver Q4).
- Importar artículos desde un Excel.

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | Una sola base | Se **amplía la tabla de fotos**; no se crea otra. Lo que ya está pasa a ser el contenido inicial. En el código pasa a llamarse `ArticuloBase`; en la base de datos conserva su nombre, para no mover datos. | ✅ Confirmada (24/12/2026) |
| D2 | Se copia, no se vincula | El artículo creado es del comercio, que puede cambiar todo. Corregir la base **no** cambia artículos ya creados. Es lo mismo que hoy con la foto. | ✅ Confirmada (24/12/2026) |
| D3 | Cuándo aparece | Lo que carga un comercio aparece **enseguida**, marcado **"Sin revisar"**. | ✅ Albano (24/12/2026) |
| D4 | Estados | `SIN_REVISAR`, `REVISADO` y `OCULTO`. Un oculto no aparece en las búsquedas y su código no vuelve a entrar solo. Lo cargado hasta hoy queda `SIN_REVISAR`. Para aprobar hacen falta descripción, IVA y tipo de venta. | ✅ Confirmada (24/12/2026) |
| D5 | Qué se comparte | Lista cerrada: código de barras, descripción, marca, contenido, categoría, IVA, tipo de venta, unidad de medida y foto. El contenido ("118 g") lo carga solo el superadmin, porque el artículo del comercio no tiene ese campo. | ✅ Confirmada (24/12/2026) |
| D6 | Qué no se comparte nunca | Precios, costos, stock, proveedor, ubicación, código interno, `Detalle` (texto libre) y **qué comercio lo cargó**. El origen lo ve solo el superadmin, para detectar cargas malas. | ✅ Confirmada (24/12/2026) |
| D7 | Qué códigos entran | Solo los de 8, 12, 13 o 14 dígitos con dígito verificador correcto. Quedan afuera los generados por PuntoX y los de uso interno: los de balanza (20 a 29), 02 y 04, y los de 8 dígitos que empiezan con 0 o 2. También los de 12 dígitos que empiezan con 100, el formato que genera PuntoX, aunque no estén marcados. Un código de 12 dígitos y el mismo con un 0 adelante son el mismo artículo. | ✅ Confirmada (24/12/2026) |
| D8 | Quién escribe | El primer comercio crea la entrada. Los siguientes solo **completan lo que está vacío** mientras siga "Sin revisar"; nunca pisan un dato. Una entrada revisada la cambia solo el superadmin, desde su panel: si guarda un artículo desde un comercio, aporta como cualquiera. | ✅ Confirmada (24/12/2026) |
| D9 | Marca y unidad | Viajan como texto. Al copiar, se busca en el comercio una con el mismo nombre, sin distinguir mayúsculas, acentos ni espacios. Si no existe, se propone crearla y **se crea recién al guardar**, junto con el artículo: si el alta falla, no queda nada suelto. Si está desactivada, se avisa para reactivarla o elegir otra. Vale igual para el rubro. | ✅ Confirmada (24/12/2026) |
| D10 | Rubro | El nombre del rubro de un comercio **no se comparte**: es suyo. Se comparte la **categoría común** de la spec 14. Al copiar, se propone el único rubro del comercio relacionado con esa categoría; si no hay uno solo, el que tiene el mismo nombre; si tampoco, se ofrece crearlo o elegir otro. | ✅ Confirmada (24/12/2026) |
| D11 | De dónde sale la categoría | Del rubro del comercio, si está relacionado con una categoría o se llama igual. Si no, queda vacía y la completa el superadmin, de a una o en grupo. | ✅ Confirmada (24/12/2026) |
| D12 | IVA | Viene sugerido. En una entrada **"Sin revisar"**, el comercio tiene que confirmarlo antes de guardar: un error termina en sus facturas. En una revisada, no hace falta. | ✅ Confirmada (24/12/2026) |
| D13 | Que no moleste | Buscar en la base es una ayuda, nunca un paso obligatorio. Si no encuentra nada o falla, el alta sigue igual que hoy. El aporte se hace después de guardar y **nunca** puede hacer fallar el alta. | ✅ Confirmada (24/12/2026) |
| D14 | Carga masiva (etapa 2) | Hasta 100 artículos por vez. Cada uno necesita **precio de venta** para crearse: sin eso se vendería a $0. Se saltean, con aviso, los que el comercio ya tiene. Si supera el límite del plan, avisa antes de crear. | ✅ Confirmada (24/12/2026) |

> **Cambio respecto de lo conversado:** no hace falta "unir repetidos". El código de barras es único en la base, así que el mismo código no puede estar dos veces. Un producto con dos códigos, por ejemplo por un envase promocional, son dos entradas válidas.

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
enum EstadoArticuloBase {
  SIN_REVISAR
  REVISADO
  OCULTO
}

/// Base común a todos los comercios, sin TenantId (SPEC-ART-001 D1)
model ArticuloBase {
  // Lo que ya existe
  Id                BigInt             @id @default(autoincrement())
  CodigoBarra       String             @unique @db.VarChar(100)
  Descripcion       String?            @db.VarChar(250)
  ImageUrl          String?            @db.VarChar(1000) // pasa a opcional (E3)
  Fuente            ImagenCacheFuente
  CreadoPorTenantId BigInt?            // solo lo ve el superadmin (D6)
  CreadoPorUserId   BigInt?
  FechaCreacion     DateTime           @default(now())
  ModificadoEn      DateTime           @updatedAt

  // Lo que se suma
  Marca             String?            @db.VarChar(250)
  Contenido         String?            @db.VarChar(40)   // "118 g", "2,25 L"
  CategoriaId       BigInt?            // CategoriaMarketplace (spec 14)
  IvaPorcentaje     Decimal?           @db.Decimal(18, 2)
  TipoVenta         TiposVenta?
  UnidadMedida      String?            @db.VarChar(250)
  Estado            EstadoArticuloBase @default(SIN_REVISAR)
  RevisadoEn        DateTime?
  RevisadoPorUserId BigInt?

  @@index([Descripcion])
  @@index([Estado, FechaCreacion])
  @@index([CategoriaId])
  @@map("ImagenProductoCache")
}
```

La migración agrega columnas y deja la foto como opcional. No borra ni modifica datos. Las entradas cuyo código no cumple D7 las lista el panel del superadmin, para que decida: no se borran solas.

### 5.2 Rutas

| Ruta | Métodos | Permiso | Para qué |
|---|---|---|---|
| `/api/articulos-base` | GET | `productos:set` | `?codigoBarra=` (exacto) o `?q=` (texto, hasta 20 resultados). Solo los campos de D5 y si está revisado. Límite de pedidos por usuario. |
| `/api/productos` (existente) | POST · PATCH | `productos:set` | Después de guardar, aporta a la base (D8). Su respuesta no cambia. |
| `/api/productos/buscar-foto`, `buscar-foto-texto` (existentes) | GET | `productos:get` | Siguen igual, pero no devuelven entradas ocultas ni sin foto. |
| `/api/admin/articulos-base` | GET · POST · PATCH · DELETE | Superadmin | Reemplaza a `/api/admin/imagenes-cache`. Filtros por estado, categoría y datos faltantes; aprobar u ocultar en grupo. |
| `/api/productos/carga-masiva` (etapa 2) | POST | `productos:set` | `{ articulos: [{ articuloBaseId, precioCosto, precios, stock? }] }`, hasta 100. Responde creados y salteados, con su motivo. |

Las rutas nuevas van a [docs/API.md](../../docs/API.md) y a `permisos-rutas.test.ts`.

### 5.3 Reglas

1. **R1 — Nada comercial sale de un comercio.** La API arma la respuesta con una lista cerrada de campos (D5). Un test falla si aparece otro.
2. **R2 — El origen es privado:** ninguna ruta de comercio devuelve quién cargó una entrada.
3. **R3 — No pisar:** completar datos vacíos es una escritura condicional en la base. Dos altas simultáneas del mismo código dejan una sola entrada y ninguna falla.
4. **R4 — El alta manda:** un error al aportar se registra y no cambia la respuesta.
5. **R5 — El comercio sale de la sesión.** Las marcas, los rubros y las unidades que se proponen o se crean son siempre del comercio que está cargando.
6. **R6 — Mismas validaciones:** crear desde la base pasa por los mismos controles que un alta a mano: código repetido, límite del plan y referencias del comercio.
7. **R7 — Núcleo sin tipo de comercio:** nada de esta spec pregunta si es tienda o proveedor.

### 5.4 Pantallas

**Nuevo artículo**
- Arriba del formulario: "Buscá el artículo por nombre o escaneá el código".
- Cada resultado muestra foto, descripción, marca, contenido y, si corresponde, "Sin revisar".
- Al elegir uno, se completa el formulario y el foco va a **Costo**. Un aviso dice qué se completó y qué falta.
- Si el comercio **ya tiene** ese código, en lugar de copiarlo ofrece abrir su artículo.
- Escanear en el campo "Código de Barras", como hoy, también busca en la base. Si ya hay datos escritos, pregunta antes de reemplazarlos.

**Superadmin › Base de artículos** (antes "Caché de imágenes")
- Contadores: Sin revisar, Revisados, Ocultos, Con datos faltantes y Código inválido.
- Edición de todos los campos, y acciones en grupo: aprobar, ocultar y asignar categoría.

**Carga masiva (etapa 2)**
- Se elige una categoría o se busca, se tildan artículos y se completa una grilla con costo, precio y stock.
- Los que el comercio ya tiene aparecen marcados y no se pueden tildar.

---

## 6. Criterios de aceptación

```gherkin
Feature: Base común de artículos

  Scenario: Copiar un artículo que cargó otro comercio
    Given "Almacén Sur" cargó "Galletitas Oreo 118 g" con foto, marca e IVA
    When "Kiosco Central" escanea ese código en un artículo nuevo
    Then el formulario se completa con descripción, marca, IVA y foto
    And costo, precio y stock quedan vacíos
    And no se ve qué comercio lo cargó

  Scenario: Lo comercial no se comparte
    When un comercio busca en la base
    Then la respuesta no trae precio, costo, stock, proveedor, ubicación ni detalle

  Scenario: Aparece enseguida
    When un comercio guarda un artículo nuevo con un código real
    Then otro comercio lo encuentra, marcado "Sin revisar"

  Scenario: Artículo sin foto
    When un comercio guarda un artículo con código real y sin foto
    Then entra igual a la base
    And si después otro comercio lo guarda con foto, se le suma

  Scenario: No se pisa
    Given una entrada con descripción "Galletitas Oreo 118 g"
    When otro comercio guarda ese código como "oreo x3"
    Then la entrada conserva su descripción
    And el artículo de ese comercio queda como él lo escribió

  Scenario Outline: Códigos que no entran
    When un comercio guarda un artículo con <codigo>
    Then el artículo se crea y la base no cambia

    Examples:
      | codigo                                    |
      | un código generado por PuntoX             |
      | un código de balanza, que empieza con 20  |
      | un código con el dígito verificador mal   |

  Scenario: Confirmar el IVA
    Given una entrada "Sin revisar"
    When el comercio la copia
    Then no puede guardar hasta confirmar el IVA

  Scenario: Marca que el comercio no tiene
    Given "Kiosco Central" no tiene la marca "Oreo"
    When copia el artículo y lo guarda
    Then la marca se crea en su comercio
    But si cancela, no se crea nada

  Scenario: Corregir no cambia lo ya copiado
    Given "Kiosco Central" copió un artículo
    When el superadmin le corrige la descripción en la base
    Then el artículo de "Kiosco Central" no cambia

  Scenario: Ocultar
    When el superadmin oculta una entrada
    Then deja de aparecer en las búsquedas
    And no vuelve a entrar cuando un comercio guarda ese código

  Scenario: La base falla
    Given la búsqueda o el aporte dan error
    Then el alta del artículo funciona igual que hoy

  Scenario: Dos comercios a la vez
    When dos comercios guardan el mismo código nuevo al mismo tiempo
    Then los dos artículos se crean y queda una sola entrada en la base

  Scenario: Carga masiva (etapa 2)
    Given un kiosco nuevo elige 30 artículos de "Golosinas y kiosco"
    And completa el precio de 28
    When confirma
    Then se crean 28 y la pantalla dice qué 2 faltan y por qué
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Unitario | Validación de códigos (D7), búsqueda por nombre sin mayúsculas ni acentos (D9), qué se completa y qué no (D8). |
| API | Permisos, lista cerrada de campos (R1, R2), alta que no falla si falla el aporte (R4), superadmin, límites. |
| Concurrencia en PostgreSQL | Dos aportes simultáneos del mismo código (R3). Requiere autorización. |
| Componente | Buscador, completar el formulario, confirmar el IVA, artículo que ya existe, panel del superadmin. |
| E2E | Fase 4 (Productos): copiar un artículo de la base y crear uno que no está. Suite completa al cerrar. |

---

## 8. Límites

- **Siempre:** la lista cerrada de campos (D5); copiar la foto al almacenamiento del comercio.
- **Preguntar antes:** compartir un campo nuevo; importar datos de un tercero; borrar entradas existentes.
- **Nunca:** mostrar o usar precios de otro comercio, ni siquiera como promedio; decir qué comercio cargó un dato; cambiar un artículo ya creado desde la base.

---

## 9. Riesgos

| Riesgo | Cómo se cuida |
|---|---|
| **Datos malos que se copian a todos** | "Sin revisar" a la vista, confirmar el IVA, no pisar y revisión del superadmin. |
| **La revisión se acumula** | La base funciona sin revisar. El panel ordena primero lo que tiene datos faltantes. |
| **Al principio hay poco** | Arranca con las fotos ya cargadas. Antes de ofrecer la etapa 2 conviene que el superadmin cargue los artículos más vendidos, escaneando los envases: el archivo que ya existe no sirve (E10). |
| **Alguien copia la base entera** | Límite de pedidos, pocos resultados por búsqueda y solo para usuarios que pueden crear artículos. |

---

## 10. Preguntas resueltas (24/12/2026)

Albano aprobó las cinco propuestas.

| # | Pregunta | Resolución |
|---|---|---|
| Q1 | ¿Aportan **todos** los comercios, o cada uno elige? | **Todos**, como ya pasa con las fotos, y avisarlo en el formulario y en los términos de uso. No se comparte nada comercial. |
| Q2 | ¿Un comercio puede **avisar que un dato está mal**? | **Más adelante.** Mientras tanto, corrige el suyo y la base la corrige el superadmin. |
| Q3 | En la carga masiva, ¿se puede crear un artículo **sin precio**? | **No**: se vendería a $0. |
| Q4 | Open Food Facts también tiene nombre, marca y contenido. ¿Los guardamos en la base? | **No por ahora.** Su licencia (ODbL) pone condiciones para reutilizar los datos en una base propia, y hay que revisarla antes. También conviene revisar las fotos que ya se guardan desde ahí. |
| Q5 | ¿Las dos etapas se hacen seguidas? | **Primero la 1.** La 2 se decide después de ver cuántos artículos juntó la base. |
