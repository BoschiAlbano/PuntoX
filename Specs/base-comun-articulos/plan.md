# Plan técnico — SPEC-ART-001: base común de artículos (etapa 1)

Spec: [spec.md](spec.md) v1.1.0 · Tareas: [task.md](task.md)

**Estado:** ✅ Aprobado por Albano el 26/12/2026, con PD1 a PD16. 🟢 Implementado el 26/12/2026.

## 1. Objetivo

Que al crear un artículo se lo pueda buscar por código o por nombre en una base común a todos los comercios y copiar sus datos. El comercio completa costo, precio y stock.

- **Solo la etapa 1.** La carga masiva se decide después (Q5) y no tiene tareas acá.
- **Con migración**, solo de agregado (§5).
- **Sin permisos nuevos:** usa `productos:set` y el control de superadmin que ya existen.
- **No se toca:** el control de códigos repetidos, el límite del plan, el stock ni los precios.

## 2. Qué cambió desde que se escribió la spec

Contraste con el código del 26/12, ya con la spec 14 en master:

| Tema de la spec | Hoy | Consecuencia |
|---|---|---|
| Categorías comunes (E9) | Existen `CategoriaMarketplace` (13 cargadas en la base de prueba) y `RubroCategoriaMarketplace` | Se usan tal cual |
| `Contenido` ("118 g") | **El artículo no tiene ese campo**: ningún comercio puede aportarlo ni recibirlo | PD3 |
| Aporte después de guardar (D13) | La foto se comparte **antes** de crear el artículo, y al editar, dentro de la transacción. Si el alta falla, la foto ya quedó compartida | PD5 |
| El superadmin pisa entradas (E2) | Lo hace también al guardar un artículo cualquiera desde un comercio | PD7 |
| Marca y rubro se crean al guardar (D9) | El alta exige `MarcaId`, `RubroId` y `UnidadMedidaId` ya existentes | PD8 |
| Dígito verificador (D7) | Solo para 13 dígitos, dentro del lector de balanza | Función nueva para 8, 12, 13 y 14 |
| Comparar nombres (D9) | Ya existen `normalizarTexto()` y `assertDescripcionNoRepetida()` | Se reutilizan |
| IVA | Tabla común con 21 % y 10,5 % | Se busca por porcentaje |
| Términos de uso (Q1) | **No hay página de términos:** el texto del ingreso solo los menciona | PD16 |
| Contenido inicial | La base de prueba tiene 3 entradas, 1 con código inválido | La base arranca casi vacía |

## 3. Decisiones técnicas

| ID | Decisión | Por qué |
|---|---|---|
| **PD1** | **Código único.** Se guarda siempre en 13 dígitos: a uno de 12 se le suma el 0 adelante, y a uno de 14 que empieza con 0 se le quita. Al buscar se prueban todas las formas, así que las entradas viejas no se tocan. | Cumple D7 sin modificar datos existentes. |
| **PD2** | **Códigos que quedan afuera, además de 20 a 29:** los de uso interno 02 y 04, los de 8 dígitos que empiezan con 0 o 2, y los de 12 dígitos que empiezan con 100, que es el formato que genera PuntoX. | La marca `CodigoBarraGenerado` se puede perder, por ejemplo si se copia el código a mano. **Costo:** un producto real de 12 dígitos que empiece con 100 no se compartiría. |
| **PD3** | **`Contenido` lo carga solo el superadmin** y se muestra en los resultados. No se agrega un campo al artículo ni se suma a la descripción. | No hay de dónde tomarlo. Los comercios ya lo escriben en la descripción ("Oreo 118 g"). **Alternativa:** agregar el campo al artículo, con más pantallas para tocar. |
| **PD4** | **Escritura sin pisar, en dos pasos:** crear si no existe (`ON CONFLICT DO NOTHING`) y completar solo lo vacío en una sola sentencia, con la condición `Estado = SIN_REVISAR`. | Dos altas a la vez dejan una entrada y ninguna falla (R3). Una oculta o revisada no cambia. |
| **PD5** | **El aporte corre después de responder**, con `after()`, como ya hacen la caja y los lotes de ARCA. Un error se registra y no cambia la respuesta. | El alta no espera ni falla por el aporte (D13, R4). Aparece para otros a los pocos segundos. |
| **PD6** | **Qué guardados aportan:** el alta y la edición de un artículo activo, si la edición trae algún dato compartido. No aportan los combos, desactivar, reactivar, ni cambiar solo precio o stock. La foto se aporta solo si se cargó en ese guardado. | Evita trabajo inútil. El alta desde la recepción de un pedido usa la misma ruta y también aporta. |
| **PD7** | **El superadmin, cuando guarda un artículo desde un comercio, aporta como cualquiera.** Para corregir la base usa su panel. | Hoy pisaría una entrada revisada sin darse cuenta. **Cambia una regla de agosto** para las fotos. |
| **PD8** | **Marca, rubro y unidad nuevos los crea el servidor**, en la misma transacción del artículo, con `MarcaNueva`, `RubroNuevo` y `UnidadNueva` en el alta. Si ya hay uno activo con ese nombre, lo usa; si está desactivado, responde 409 y sugiere reactivarlo. | Si el alta falla, no quedan marcas sueltas. Crear cada uno desde el navegador antes de guardar sí las dejaría. |
| **PD9** | **Rubro sugerido:** primero, el único rubro del comercio relacionado con esa categoría; si no, uno con el mismo nombre; si no, se ofrece crearlo o elegir otro. | Amplía D10: sin el primer paso, a un proveedor que ya relacionó sus rubros se le propondría uno repetido. |
| **PD10** | **Confirmar el IVA es un control de la pantalla**, no del servidor. Elegir otro IVA también lo confirma. Si el porcentaje no coincide con una única opción activa, no se sugiere nada. | El artículo es del comercio y a mano puede poner el IVA que quiera. |
| **PD11** | **Buscar por texto:** desde 3 letras, por palabras en cualquier orden, en descripción y marca, sin distinguir acentos ni mayúsculas. Hasta 20, primero las revisadas. | "oreo gall" encuentra "Galletitas Oreo". Sin extensiones nuevas en PostgreSQL. |
| **PD12** | **Límite:** 60 búsquedas por minuto por usuario, aparte del de fotos. | Alcanza para cargar rápido con lector y frena copiar la base entera. |
| **PD13** | **La foto se copia con la ruta que ya existe** (`buscar-foto`), y solo si la entrada tiene foto. | No duplica código, y el artículo queda con su propia copia. |
| **PD14** | **Las entradas viejas con código inválido no se ofrecen** a los comercios en el buscador nuevo. Se listan en el panel. | Copiarlas repartiría un código mal cargado. |
| **PD15** | **Aprobar exige descripción, IVA y tipo de venta.** En grupo, aprueba las completas y dice cuáles quedaron y por qué. **Eliminar** avisa que el código puede volver a entrar; para evitarlo está Ocultar. | Una entrada revisada ya no la completa nadie más que el superadmin. |
| **PD16** | **Aviso de Q1:** una línea en el formulario de artículos. El texto de los términos de uso sigue en el ROADMAP, porque esa página no existe. | No corresponde inventar un texto legal dentro de esta spec. **Hacerlo antes de tener clientes reales.** |

## 4. Consecuencias

1. **Códigos mal tipeados:** el artículo se crea igual que hoy, pero no se comparte. No se avisa.
2. **Un primer dato equivocado queda** hasta que el superadmin lo corrija: los demás comercios no lo pisan (D8).
3. **Todos los comercios de la base de prueba aportan**, también el de los E2E. Antes de abrir el sistema a clientes hay que limpiar esas entradas.
4. **Código viejo con la base nueva:** la migración sola no rompe nada. Pero cuando exista una entrada **sin foto**, un código anterior a esta spec falla al leerla en "Buscar foto" y en el panel de imágenes. Afecta a Vercel hasta el merge y a tu compañero hasta que traiga master, porque comparten la base de prueba. El resto de Artículos no se ve afectado.

## 5. Migración `…_base_comun_articulos`

1. Enum `EstadoArticuloBase`.
2. En `ImagenProductoCache`: las columnas de la spec §5.1. Las existentes quedan `SIN_REVISAR`.
3. `ImageUrl` pasa a opcional.
4. Índices `[Estado, FechaCreacion]` y `[CategoriaId]`. El de `Descripcion` ya existe.
5. Clave foránea de `CategoriaId` a `CategoriaMarketplace`, que queda vacía si la categoría se borra. La spec no la pedía; evita que una entrada apunte a una categoría inexistente.

El modelo pasa a llamarse `ArticuloBase` solo en el código. No borra ni modifica datos. Se aplica **solo con autorización**, después de confirmar que tu compañero no tenga otra en curso.

## 6. Rutas

| Ruta | Método | Permiso | Qué |
|---|---|---|---|
| `/api/articulos-base` | GET `?codigoBarra=` o `?q=` | `productos:set` | Campos de D5, si está revisada y, si el comercio **ya tiene** ese código activo, el id y la descripción de su propio artículo |
| `/api/productos` | POST | sin cambios | Acepta PD8 y aporta |
| `/api/productos` | PATCH | sin cambios | Aporta |
| `/api/productos/buscar-foto`, `buscar-foto-texto` | GET | sin cambios | No devuelven ocultas ni sin foto. La de código usa PD1 |
| `/api/admin/articulos-base` | GET | Superadmin | Lista, filtros y contadores |
| | POST | | Agrega una entrada |
| | PATCH | | Edita una (`Id`), o hasta 100 en grupo: aprobar, ocultar, volver a "Sin revisar" o asignar categoría |
| | DELETE `?Id=` | | Borra la entrada y su foto |

`/api/admin/imagenes-cache` y su `[id]` se eliminan. La página vieja redirige a la nueva.

## 7. Pantallas

- **Nuevo artículo:** buscador arriba del formulario, en un componente aparte (`ProductoForm.tsx` ya tiene casi 1.600 líneas). Al elegir, completa los datos, dice qué completó y qué falta, y lleva el foco a Costo.
  - Escanear con la cámara, o apretar Enter en "Código de Barras" (lo que hace un lector USB), también busca. Si no hay resultado o falla, no molesta.
  - Con datos ya escritos, pregunta antes de reemplazarlos.
  - Si ya lo tiene, ofrece abrir su artículo.
  - Marca, rubro o unidad inexistentes se ven como "Se va a crear al guardar", y se puede elegir otra.
- **Editar artículo, combos y alta desde la recepción:** sin buscador.
- **Superadmin › Base de artículos:** contadores (Sin revisar, Revisados, Ocultos, Con datos faltantes y Código inválido) que filtran; edición de todos los campos; selección y acciones en grupo; origen de cada entrada. Primero, las que tienen datos faltantes.

"Datos faltantes" significa sin descripción, marca, categoría, IVA o foto.

## 8. Orden y pruebas

Reglas puras → migración → aporte y búsqueda en el servidor → formulario → panel → E2E → cierre.

- Cada escenario de la etapa 1 de la spec §6 queda en un test.
- **Concurrencia real en PostgreSQL**, con comercios y códigos propios de la prueba, activada por variable de entorno y con autorización.
- **E2E, fase 4:** crear un artículo, desactivarlo, y volver a cargarlo copiándolo de la base. Alcanza con un comercio, porque un artículo desactivado libera su código. Que un comercio encuentre lo de otro se prueba en la API y en la prueba de concurrencia.
- Suite E2E completa al cerrar. La 12.7 falla por un redondeo del propio test, ajeno a esta spec; mientras no se corrija, corta las pruebas que siguen en esa fase.

## 9. Riesgos

| Riesgo | Control |
|---|---|
| Se filtra un dato comercial o el origen | La respuesta se arma con una lista cerrada; un test falla si aparece otro campo (R1, R2) |
| El cambio en `POST /api/productos` rompe un alta existente | Los campos nuevos son opcionales; los tests de hoy tienen que pasar sin cambiar lo que esperan |
| Se crean marcas repetidas | Misma comparación que Marcas y Rubros; se ofrece elegir otra |
| La foto queda subida sin entrada | Si otro comercio ganó, se borra el archivo recién subido |
| La búsqueda por texto se pone lenta | Recorre toda la tabla: alcanza para decenas de miles de entradas. Medir al pasar las 50.000 |

## 10. Cruce con las specs del compañero (13 y 18)

- **13 y 18:** en principio, solo comparten `prisma/schema.prisma`, en otras partes. Confirmarlo con tu compañero antes de T2.
- **14, ya en master:** se leen sus categorías; no se modifica nada de lo suyo.
- **Migraciones de a una**, y avisarle por el punto 4 de §4.

## 11. Puntos de control

1. Aprobación de este plan y de las tareas. Para mirar en particular: **PD2, PD3 y PD7**.
2. Autorización de la migración (T2).
3. Autorización de la prueba de concurrencia (T3) y de las E2E (T8).
4. Autorización del commit, al cerrar.
