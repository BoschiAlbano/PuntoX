# Tareas — SPEC-PROV-013: promociones del proveedor

Spec: [spec.md](spec.md) v1.2.1 · Plan: [plan.md](plan.md)

**Estado:** ✅ Aprobadas por Albano el 27/12/2026; 🟢 implementadas y cerradas el mismo día.
**Fases E2E afectadas:** 8 Ventas (`07-ventas.spec.ts`), 14 Portal de proveedores (`13-portal-proveedores.spec.ts`), 15 Seguir y comunicados (`15-seguir-comunicados.spec.ts`) y una nueva, la 16.
**Suite completa:** sí, al cierre: cambia el schema, el POS y el precio de los pedidos.
**Migración:** una, `…_promociones_proveedor`, solo de agregado. Se aplica con autorización explícita y después se reinicia `next dev`.

## Reglas de ejecución

- Una tarea por agente, con sus tests; el líder valida contra la spec y corre `tsc` y ESLint entre tareas.
- Dos agentes a la vez solo con archivos distintos.
- Los tests existentes siguen pasando sin cambiar lo que esperan, salvo los que fijan los campos del catálogo y del carrito, que suman los nuevos.
- Toda ruta nueva: `getAuthContext({ permission, tipoComercio })`, Zod, `handleError`, y su caso en `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts` (los integra el líder).
- Un solo commit al cerrar la spec, cuando Albano lo pida.

| ID | Tarea | Depende de | Estado |
|---|---|---|---|
| T01 | Spec al día, modelo de datos y migración | Aprobación | ✅ (aplicada en la base de prueba el 27/12/2026) |
| T02 | Cálculo del precio | — | ✅ |
| T03 | Qué promociones le tocan a un cliente | T01, T02 | ✅ |
| T04 | Carrito y pedido, con el tope | T03 | ✅ |
| T05 | Factura y POS con dos renglones | T04 | ✅ |
| T06 | Entregas y recepción con dos renglones | T04 | ✅ |
| T07 | Alta, cambios y resultados | T01, T02 | ✅ |
| T08 | Aviso a los seguidores | T07 | ✅ |
| T09 | Catálogo y promociones de la tienda | T03 | ✅ |
| T10 | Pantallas del proveedor | T08 | ✅ |
| T11 | Pantallas de la tienda | T04, T09 | ✅ |
| T12 | Concurrencia en PostgreSQL | T04 | ✅ (16/16 en la base de prueba, 27/12/2026) |
| T13 | E2E | T05, T06, T10, T11, T12 | ✅ (fase 16: 11/11; 299 en verde y 1 salteado en total) |
| T14 | Documentación y cierre | T13 | ✅ |

**En paralelo:** T01 y T02; T04 y T07; T05, T06 y T09; T10 y T11.

---

### T01 — Spec al día, modelo de datos y migración

- **Archivos:** `spec.md` (1.2.0, con lo aprobado), `prisma/schema.prisma`, `prisma/migrations/…_promociones_proveedor/migration.sql`.
- **Qué:** PD1, PD2 y las correcciones del plan.
- **Aceptación:** solo agrega; los pedidos existentes no cambian; editar un producto con promociones por cantidad sigue funcionando aunque haya pedidos que las usaron.
- **Verificación:** `npx prisma validate`, `npx prisma generate`, `npx tsc --noEmit`. Con autorización: aplicar y comprobar que no hay diferencias de esquema.

### T02 — Cálculo del precio

- **Archivos:** `src/lib/marketplace/promociones.ts` y su test.
- **Qué:** PD3, PQ5, D3 a D6 y D10 (estados).
- **Aceptación:**
  - 20 % sobre $10.000 da $8.000; un precio especial de $3.800 con lista de $3.600 da $3.600;
  - entre 15 % y 20 % aplica 20 %, una vez; nunca se suma con la promoción por cantidad;
  - tope de 10 y pedido de 12: tramos de 10 y 2; con "llevando 6, 10 %", los 2 van al 10 %;
  - si la promoción por cantidad es mejor, un solo tramo y no usa tope;
  - el último día vale hasta las 23:59 de Argentina, no de UTC;
  - los cinco estados.
- **Verificación:** `npx vitest run src/lib/marketplace/promociones.test.ts`.

### T03 — Qué promociones le tocan a un cliente

- **Archivos:** `src/lib/marketplace/promocionesVigentes.ts`, `src/lib/comunicados/audiencia.ts` (separa la regla) y sus tests.
- **Qué:** PD4, corrección 6 y PQ3.
- **Aceptación:**
  - todos, zona, localidad y lista, con la lista por defecto para quien no tiene una propia;
  - un cliente sin PuntoX usa su localidad en el proveedor;
  - sin vínculo, solo las de todos los clientes;
  - pausada, agotada, borrada o de otro proveedor, nunca;
  - los tests de `audiencia.ts` pasan sin cambios.
- **Verificación:** `npx vitest run src/lib/marketplace src/lib/comunicados`.

### T04 — Carrito y pedido, con el tope

- **Archivos:** `src/lib/pedidos/carrito.ts`, `src/lib/pedidos/crearPedido.ts`, `src/lib/pedidos/topePromocion.ts` (nuevo), `src/lib/entregas/anular.ts`, `src/lib/validations/pedido.schema.ts`, `src/app/api/marketplace/pedidos/route.ts` y sus tests.
- **Qué:** PD5, PD6, PD7, D7, D8, PQ1, PQ2 y PQ4.
- **Aceptación:**
  - el pedido guarda precio de lista, precio final, promoción y porcentaje;
  - 12 con tope de 10 se guardan en dos renglones; stock, mínimo y múltiplo se controlan sobre 12 y lo reservado suma 12;
  - el mínimo se compara con el total con descuento;
  - si el total subió, 409 y no queda nada (ni número, ni reserva, ni tope); si bajó, se envía;
  - cancelar, rechazar y anular devuelven las unidades una sola vez;
  - el pedido interno lleva las mismas promociones;
  - Mis pedidos y la bandeja del proveedor muestran la promoción de cada renglón.
- **Verificación:** `npx vitest run src/lib/pedidos src/lib/entregas src/app/api/marketplace src/app/api/portal-proveedor/pedidos`.

### T05 — Factura y POS con dos renglones

- **Archivos:** `src/lib/pedidos/facturarPedido.ts`, `src/components/ventas/{modoPedido.ts,VentaGrid.tsx}`, `src/store/ventaStore.ts` y sus tests.
- **Qué:** PD8, D8 y D9.
- **Aceptación:**
  - 10 + 2 se facturan 10 y 2, no 12 y 12; con 9 vendidas al precio promo, 9 y 2;
  - cambiar o quitar un renglón no toca el otro;
  - vencida o pausada la promoción, la factura lleva el precio del pedido, sin la promoción por cantidad encima;
  - un artículo agregado toma la lista del cliente;
  - una venta común y un pedido sin promoción dan lo mismo que hoy.
- **Verificación:** `npx vitest run src/lib/pedidos src/store src/components/ventas`.

### T06 — Entregas y recepción con dos renglones

- **Archivos:** `src/lib/marketplace/recepcion/{calculos,comun,pantalla}.ts` y tests de `src/lib/entregas`, `src/lib/marketplace/recepcion` y `src/lib/pedidos/diferencias.ts`.
- **Qué:** PD9 y corrección 1.
- **Aceptación:**
  - una nota de crédito por 2 cubre 2 en total, no 2 en cada renglón;
  - sin aviso falso de precio; el costo de la compra es el promedio pagado;
  - la compra suma 12 unidades y el importe de la factura;
  - la hoja de carga suma los dos renglones; la entrega parcial acredita lo que falta, una vez.
- **Verificación:** `npx vitest run src/lib/entregas src/lib/marketplace/recepcion src/lib/pedidos`.

### T07 — Alta, cambios y resultados

- **Archivos:** `src/lib/promociones/{promociones,resultados}.ts`, `src/lib/validations/promociones.schema.ts`, `src/app/api/portal-proveedor/promociones/{route,superposiciones/route}.ts` y sus tests.
- **Qué:** D1, D5, D10, D13, PD11, PD13 y correcciones 4, 5 y 8.
- **Aceptación:**
  - porcentaje de 1 a 90; precio especial mayor a 0 en cada artículo; solo artículos publicados y propios;
  - empezada, solo se cambian la fecha de fin, los topes y el interruptor (409 en lo demás);
  - el tope total no baja de lo usado;
  - con pedidos no se borra: 409 que ofrece pausar o terminar;
  - avisa la superposición y no impide guardar;
  - los resultados no cuentan pedidos anulados ni sin facturar.
- **Verificación:** `npx vitest run src/lib/promociones src/app/api/portal-proveedor/promociones`.

### T08 — Aviso a los seguidores

- **Archivos:** `src/lib/promociones/aviso.ts`, `src/lib/comunicados/comunicados.ts` y sus tests.
- **Qué:** D11, PD12 y correcciones 5, 7 y 10.
- **Aceptación:**
  - empieza otro día: queda programado con la audiencia de la promoción; empieza hoy: sale al guardar;
  - cuenta para el cupo; sin cupo, 429 y la promoción no se guarda;
  - pausar, terminar o borrar antes de que salga lo devuelve a borrador; cambiar el inicio lo mueve;
  - con 45 artículos enlaza 20 y dice el total.
- **Verificación:** `npx vitest run src/lib/promociones src/lib/comunicados`.

### T09 — Catálogo y promociones de la tienda

- **Archivos:** `src/lib/marketplace/catalogo.ts`, `src/lib/validations/directorio.schema.ts`, `src/app/api/marketplace/promociones/route.ts` y sus tests.
- **Qué:** D2, D12, PD10 y PQ3.
- **Aceptación:**
  - el precio del catálogo es el mismo que devuelve el carrito para una unidad, salvo que ya no quede tope;
  - "En promoción" pagina bien y no trae artículos que no bajan;
  - con precios ocultos, quien no es cliente ve "En promoción" sin importe;
  - la respuesta nunca trae audiencia, tope total ni unidades usadas (test de campos cerrados).
- **Verificación:** `npx vitest run src/lib/marketplace src/app/api/marketplace`.

### T10 — Pantallas del proveedor

- **Archivos:** `src/app/(dashboard)/portal-proveedor/promociones/page.tsx`, `src/components/portal-proveedor/promociones/`, `Sidebar.tsx`, `routePermissions.ts` y sus tests.
- **Qué:** §5.4 (Proveedor) y PD14.
- **Aceptación:** el formulario muestra el precio de lista al lado del especial, a cuántas tiendas llega el aviso y la superposición; un error no borra lo escrito; las acciones dependen del estado; sin `comunicados:set` es solo lectura.
- **Verificación:** tests de componente y revisión visual en computadora y celular.

### T11 — Pantallas de la tienda

- **Archivos:** `TarjetaCatalogo`, `TarjetaProductoPublico`, `CatalogoFiltros`, `CatalogoGeneral`, `InicioMarketplace`, `carrito/{FilaCarrito,SeccionCarrito}`, `pedidos/` y la página `compras/marketplace/promociones`, con sus tests. Si queda grande, se divide en catálogo y carrito.
- **Qué:** §5.4 (Tienda), PD14 y PQ1.
- **Aceptación:** precio tachado, marca, vigencia y máximo por pedido; el carrito muestra los dos precios y "Ahorrás"; ante un cambio de precio avisa, recalcula y no pierde las cantidades; "Repetir pedido" junta los dos renglones en uno.
- **Verificación:** tests de componente y revisión visual en computadora y celular.

### T12 — Concurrencia en PostgreSQL

- **Archivos:** `src/lib/pedidos/promociones.concurrent.test.ts` (se activa con `PEDIDOS_DB_TESTS=1`).
- **Aceptación:** con 5 cajas de tope, dos pedidos de 5 a la vez dejan pasar uno con promoción; el otro recibe el aviso; cancelar dos veces devuelve una; bajar el tope mientras entra un pedido nunca lo deja pasado. Usa comercios propios y limpia lo que crea.
- **Verificación:** con autorización, contra la base de prueba.

### T13 — E2E

- **Archivos:** `e2e/journey/16-promociones.spec.ts` (nuevo) y su README.
- **Qué:** el proveedor crea una promoción con tope por pedido y aviso; la tienda la encuentra en Novedades y en el catálogo; pide más que el tope y ve los dos precios; el proveedor pausa la promoción y factura con el precio del pedido; ve los resultados.
- **Aceptación:** se puede repetir el mismo día y deja la promoción terminada.
- **Verificación:** la suscripción del comercio E2E se extendió hasta el 30/12/2027. Con autorización, las fases afectadas y después la suite completa, con los 15 tests sin sesión.

### T14 — Documentación y cierre

- **Archivos:** `docs/modules/promociones.md` (nuevo), `docs/{API,CHANGELOG,ROADMAP,ESTADO_ACTUAL,TESTING,README}.md`, `docs/modules/{README,comunicados}.md`, `Specs/README.md`, el [mapa](../README.md), `spec.md`, `plan.md` y este archivo.
- **Aceptación:** cada escenario de la spec tiene su test; `pnpm test`, `npx tsc --noEmit`, `npx eslint src --quiet` y la compilación de producción sin errores.
