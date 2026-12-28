# Tareas — SPEC-PREC-001: cambios de precio programados

Spec: [spec.md](spec.md) v1.2.0 · Plan: [plan.md](plan.md)

**Estado:** 🟢 aprobadas por Albano y cerradas el 28/12/2026.
**Fases E2E afectadas:** 4 Productos (`03-productos.spec.ts`), 9 Compras (`08-compras.spec.ts`), 14 Portal de proveedores (`13-portal-proveedores.spec.ts`), 15 Seguir y comunicados (`15-seguir-comunicados.spec.ts`), 16 Promociones (`16-promociones.spec.ts`) y una nueva, la 17.
**Suite completa:** sí, al cierre: cambia el schema, la escritura de precios y el catálogo.
**Migración:** una, `…_cambios_precio`, solo de agregado. Se aplica con autorización explícita y después se reinicia `next dev`.

## Reglas de ejecución

- Una tarea por agente, con sus tests; el líder valida contra la spec y corre `tsc` y ESLint entre tareas.
- Dos agentes a la vez solo con archivos distintos.
- Los tests existentes siguen pasando sin cambiar lo que esperan, salvo los que fijan los campos del catálogo, el carrito y las novedades, que suman los nuevos.
- Toda ruta nueva: `getAuthContext({ permission })`, Zod, `handleError` y su caso en `permisos-rutas.test.ts` (lo integra el líder). Son del núcleo: no filtran por tipo de comercio.
- Un solo commit al cerrar la spec, cuando Albano lo pida.

| ID | Tarea | Depende de | Estado |
|---|---|---|---|
| T01 | Spec al día, modelo de datos y migración | Aprobación | ✅ (migración aplicada en la base de prueba el 28/12/2026, sin diferencias de esquema) |
| T02 | Cálculo compartido | — | ✅ |
| T03 | Aplicación por lotes | T01 | ✅ (el SQL se prueba contra PostgreSQL en la T11) |
| T04 | Aplicar ahora, programar, cancelar e historial | T02, T03 | ✅ (el SQL se prueba contra PostgreSQL en la T11) |
| T05 | Tarea diaria y aviso al comercio | T03 | ✅ |
| T06 | Aviso a los clientes | T04 | ✅ |
| T07 | Catálogo, carrito y novedad de la tienda | T01 | ✅ (las consultas se prueban contra PostgreSQL en la T11) |
| T08 | Pantalla Actualizar precios | T04, T06 | ✅ (revisión visual en computadora y celular el 28/12/2026) |
| T09 | Pantalla Cambios de precio | T04 | ✅ (revisión visual en computadora y celular el 28/12/2026) |
| T10 | Pantallas de la tienda | T07 | ✅ (revisión visual en computadora y celular el 28/12/2026) |
| T11 | Concurrencia y volumen en PostgreSQL | T04, T05 | ✅ 28/12/2026: 28 de 28 en la base de prueba, hasta 3.000 renglones (falta medir 30.000) |
| T12 | E2E | T05 a T11 | ✅ 28/12/2026: 292 tests en la suite completa (1,3 h): 288 en verde, 1 salteado (5.10), falló el 15.9 y 2 no corrieron. Era un defecto real en celular: los títulos largos ensanchaban la tabla de Comunicados. Corregido, la fase 15 pasó 11/11 y la 17, 7/7 |
| T13 | Documentación y cierre | T12 | ✅ 28/12/2026: unitarios, 12477 pasaron, 239 salteados y 0 fallaron (658 archivos, con `--maxWorkers=4`); `tsc`, ESLint y compilación de producción sin errores |

**En paralelo:** T01 y T02; T04 y T07; T05 y T06; T08, T09 y T10.

---

### T01 — Spec al día, modelo de datos y migración

- **Archivos:** `spec.md` (1.2.0, con lo aprobado), `prisma/schema.prisma`, `prisma/migrations/…_cambios_precio/migration.sql`.
- **Qué:** PD1, PD2, las respuestas a PQ1 a PQ5 y las correcciones del plan.
- **Aceptación:** solo agrega; borrar definitivamente un producto con historial sigue funcionando; eliminar un comercio también.
- **Verificación:** `npx prisma validate`, `npx prisma generate`, `npx tsc --noEmit`. Con autorización: aplicar y comprobar que no hay diferencias de esquema.

### T02 — Cálculo compartido

- **Archivos:** `src/lib/precios/cambioPrecio.ts` y su test, `src/app/api/precios/actualizar-masivo/route.ts`, `src/hooks/useActualizarPrecios.ts`.
- **Qué:** PD3 y R6. Primero el test que fija los resultados de hoy; después se mueve el cálculo.
- **Aceptación:**
  - los cuatro ajustes, los tres objetivos y los redondeos dan lo mismo que hoy, en la ruta y en la vista previa;
  - costo $1.000 y ganancia 30 %: +8 % a las listas da $1.324; +8 % al costo da $1.404;
  - sin costo, el artículo se omite y se informa con el mismo texto;
  - los tests de la ruta y del hook pasan sin cambios.
- **Verificación:** `npx vitest run src/lib/precios src/app/api/precios src/hooks/useActualizarPrecios.test.tsx`.

### T03 — Aplicación por lotes

- **Archivos:** `src/lib/precios/aplicar.ts` y su test.
- **Qué:** PD5, D6, D7, R2, R4, R7 y correcciones 7 y 8.
- **Aceptación:**
  - el costo cambia con `PrecioCosto`; la lista, con `PrecioFinal` y `PorcentajeGanancia`;
  - costo programado de $900 a $970 y hoy en $950: queda en $970, "Había cambiado";
  - artículo dado de baja, lista inactiva o borrada, o sin precio en la lista: omitido y contado;
  - editar la ficha del producto después de programar no impide aplicar;
  - cortada a la mitad, sigue con lo que falta; repetida, no cambia nada;
  - ningún lote parte un artículo; nunca escribe en otro comercio.
- **Verificación:** `npx vitest run src/lib/precios`.

### T04 — Aplicar ahora, programar, cancelar e historial

- **Archivos:** `src/lib/precios/cambios.ts`, `src/lib/validations/actualizar-precios.schema.ts`, `src/app/api/precios/actualizar-masivo/{route,vista-previa/route}.ts`, `src/app/api/precios/cambios/route.ts` y sus tests.
- **Qué:** PD4, PD7, PD8, D1 a D4, D8, D9, PQ2, PQ5 y correcciones 1, 7 y 10.
- **Aceptación:**
  - sin fecha, aplica como hoy, todo o nada, y queda en el historial como `APLICADO`;
  - programar no cambia ningún precio; hoy o antes, 400 "Elegí una fecha a partir de mañana o aplicalo ahora"; más de 90 días, 400;
  - la vista previa y las dos acciones informan qué artículos ya tienen algo programado y para cuándo;
  - cancelar: solo `PROGRAMADO` y sin renglones aplicados; si no, 409;
  - "Aplicar ahora" sobre uno programado le pone la fecha de hoy y usa la T03;
  - listado y detalle paginados, con filtros; un Id de otro comercio responde 404;
  - `productos:get` para leer, `productos:set` para escribir.
- **Verificación:** `npx vitest run src/lib/precios src/app/api/precios`.

### T05 — Tarea diaria y aviso al comercio

- **Archivos:** `src/lib/precios/tareaDiaria.ts`, `src/app/api/cron/precios-programados/route.ts`, `vercel.json` y sus tests.
- **Qué:** PD6, D5, R3, R4 y PQ4.
- **Aceptación:**
  - aplica lo de hoy y lo atrasado, por fecha y número; lo de mañana no;
  - a las 23:30 de Argentina todavía no es el día siguiente, aunque en UTC sí;
  - un error en un comercio no frena a los demás y no saltea el orden dentro del mismo comercio;
  - sin tiempo, corta entre lotes y lo informa; el repaso lo termina;
  - una sola notificación por cambio, con los que habían cambiado y los omitidos;
  - sin `CRON_SECRET` válido, 401.
- **Verificación:** `npx vitest run src/lib/precios src/app/api/cron`.

### T06 — Aviso a los clientes

- **Archivos:** `src/lib/precios/aviso.ts`, `src/lib/comunicados/` (parte común que hoy está en `promociones/aviso.ts`), `src/lib/precios/cambios.ts` y sus tests.
- **Qué:** PD9, D10 y correcciones 2 a 6.
- **Aceptación:**
  - el comunicado sale al guardar y cuenta para el cupo; sin cupo, 429 y no se guarda el cambio;
  - pide `comunicados:set` además de `productos:set`; una tienda que lo manda recibe 400;
  - de una sola lista, propone los clientes de esa lista;
  - con 45 artículos publicados enlaza 20 y dice el total; sin publicados, 400;
  - el título y el mensaje nunca nombran el costo ni la regla;
  - los tests de promociones pasan sin cambios.
- **Verificación:** `npx vitest run src/lib/precios src/lib/promociones src/lib/comunicados`.

### T07 — Catálogo, carrito y novedad de la tienda

- **Archivos:** `src/lib/marketplace/{cambiosDePrecio,catalogo,novedades}.ts`, `src/lib/pedidos/carrito.ts`, `src/app/api/marketplace/novedades/route.ts` y sus tests.
- **Qué:** PD10, PD11, D10, D11, D12, PQ3 y correcciones 2, 5 y 11.
- **Aceptación:**
  - el cliente de la lista Mayorista ve el cambio de Mayorista; el de otra lista sin cambios, nada;
  - con dos cambios programados, ve el más próximo; aplicado o cancelado, ninguno;
  - se muestra aunque el proveedor no haya avisado; quien no es cliente no ve importes;
  - la novedad pagina todos los artículos visibles con el precio de antes y el nuevo, y dice si se aplicó o se canceló;
  - ninguna respuesta trae el costo, la regla, otras listas ni quién lo cargó (test de campos cerrados);
  - una consulta por página, no por artículo.
- **Verificación:** `npx vitest run src/lib/marketplace src/lib/pedidos src/app/api/marketplace`.

### T08 — Pantalla Actualizar precios

- **Archivos:** `src/components/productos/ActualizarPrecios/{ConfirmarModal,index}.tsx`, `src/hooks/useActualizarPrecios.ts` y sus tests.
- **Qué:** PD12 y §5.4.
- **Aceptación:**
  - "Aplicar ahora" queda elegido y funciona como hoy;
  - al programar muestra la fecha, la descripción y "Se calcula sobre el precio de hoy";
  - avisa las superposiciones en los dos casos;
  - "Avisar a mis clientes" aparece solo al proveedor con `comunicados:set`, con "Le llega a N tiendas";
  - un error no borra lo escrito.
- **Verificación:** tests de componente y revisión visual en computadora y celular.

### T09 — Pantalla Cambios de precio

- **Archivos:** `src/app/(dashboard)/productos/cambios-precio/page.tsx`, `src/components/productos/CambiosPrecio/`, `Sidebar.tsx` y sus tests.
- **Qué:** D9 y PD12.
- **Aceptación:** la regla se lee en palabras ("+8 % al costo, redondeo a $99"); el detalle muestra antes y después por lista y filtra "Había cambiado" y "Omitidos"; las acciones dependen del estado y piden confirmación; sin `productos:set` es solo lectura.
- **Verificación:** tests de componente y revisión visual en computadora y celular.

### T10 — Pantallas de la tienda

- **Archivos:** `src/components/marketplace/` (tarjeta del catálogo, `carrito/FilaCarrito`, `Novedades` y su detalle) y sus tests.
- **Qué:** §5.4 (Tienda), D10, D11 y corrección 11.
- **Aceptación:** "Sube el 07/12 a $10.800" o "Baja el…"; con promoción, "El precio de lista sube…"; la novedad muestra la tabla y, si corresponde, "Este cambio se canceló".
- **Verificación:** tests de componente y revisión visual en computadora y celular.

### T11 — Concurrencia y volumen en PostgreSQL

- **Archivos:** `src/lib/precios/cambios.concurrent.test.ts` (se activa con `PRECIOS_DB_TESTS=1`).
- **Aceptación:**
  - la tarea y "Aplicar ahora" a la vez sobre el mismo cambio: cada renglón se aplica una vez;
  - cancelar y aplicar a la vez: gana uno solo, sin estados a medias;
  - una compra y un cambio sobre los mismos artículos terminan las dos, sin deadlock;
  - mide 3.000 y 30.000 renglones: tiempo y espacio en la base, anotados al cierre.
  - Usa comercios propios y limpia lo que crea.
- **Verificación:** con autorización, contra la base de prueba.

### T12 — E2E

- **Archivos:** `e2e/journey/17-cambios-precio.spec.ts` (nuevo) y su README.
- **Qué:** el proveedor programa un aumento y avisa; la tienda lo ve en Novedades, el catálogo y el carrito, y envía un pedido; el proveedor aplica el cambio y el pedido conserva su precio; programa otro y lo cancela; los dos quedan en "Cambios de precio".
- **Aceptación:** se puede repetir el mismo día y deja los precios como estaban.
- **Verificación:** con autorización, las fases afectadas y después la suite completa.

### T13 — Documentación y cierre

- **Archivos:** `docs/modules/cambios-precio.md` (nuevo), `docs/{API,CHANGELOG,ROADMAP,ESTADO_ACTUAL,TESTING,README}.md`, `docs/modules/{README,productos,comunicados}.md`, `Specs/README.md`, el [mapa](../README.md), `spec.md`, `plan.md` y este archivo.
- **Qué:** tachar del ROADMAP el orden de la actualización masiva, resuelto en la T04, y anotar el tope de $500 del monto fijo.
- **Aceptación:** cada escenario de la spec tiene su test; `pnpm test`, `npx tsc --noEmit`, `npx eslint src --quiet` y la compilación de producción sin errores.
