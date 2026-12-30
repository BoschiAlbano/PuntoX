# Tareas — SPEC-CALLE-002: el preventista en la calle (parte 2)

Spec: [spec.md](spec.md) v1.8.0 · Plan: [plan-parte-2.md](plan-parte-2.md)

**Estado:** aprobadas por Albano el 30/12/2026; cerradas ese día. ✅ hecha · 🟡 falta una parte · ⚪ pendiente.
**Fases E2E afectadas:** Caja (`06-caja.spec.ts`), Ventas (07), Analíticas (11), Portal de proveedores (`13-portal-proveedores.spec.ts`) y Preventa (`18-preventa.spec.ts`), que suma pasos.
**Suite completa:** sí, al cierre: cambian el schema, el disponible y la facturación de pedidos.
**Migración:** una, `…_carga_preventista`, solo de agregado. Se aplica con autorización explícita y después se reinicia `next dev`.

## Reglas de ejecución

- **Sin agentes:** la sesión principal implementa cada tarea, escribe sus tests y la valida contra la spec.
- Una tarea por vez, con `tsc` y ESLint al terminar cada una.
- Los tests existentes siguen pasando sin cambiar lo que esperan.
- Toda ruta nueva: `contextoCalle()` (o `getAuthContext` y `exigirModuloPreventa()` en las de oficina), Zod estricto, `handleError` y su caso en `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts`.
- Un solo commit al cerrar, cuando Albano lo pida.

| ID | Tarea | Depende de | Estado |
|---|---|---|---|
| T01 | Spec al día, modelo de datos y migración | Aprobación | ✅ migración aplicada en la base de prueba el 30/12/2026 |
| T02 | Lo que está en la calle resta del disponible | T01 | ✅ |
| T03 | Remito de entrega | T01 | ✅ |
| T04 | Salida y vuelta de la carga | T02 | ✅ |
| T05 | Tomar un pedido con lo que lleva | T04 | ✅ |
| T06 | Entregar en el momento y cobrar | T03, T04 | ✅ |
| T07 | Facturar lo entregado | T06 | ✅ |
| T08 | Deshacer la entrega y bloqueos | T06 | ✅ |
| T09 | Papeles, avisos y panel (servidor) | T07, T08 | ✅ |
| T10 | Pantallas del teléfono | T05, T09 | ✅ falta probar en un teléfono real |
| T11 | Pantallas de la oficina | T09 | ✅ |
| T12 | Concurrencia en PostgreSQL y E2E | T10, T11 | ✅ concurrencia 73/73; suite E2E 326 en verde y 1 salteado |
| T13 | Documentación y cierre | T12 | ✅ quedan en el ROADMAP la devolución, el teléfono real y V1 |

---

### T01 — Spec al día, modelo de datos y migración

- **Archivos:** `spec.md` (1.8.0), `prisma/schema.prisma`, `prisma/migrations/…_carga_preventista/migration.sql`, `src/lib/tenant/reset.ts` y su test.
- **Qué:** PD1, PD2, las respuestas a PQ1 a PQ3 y las correcciones del plan.
- **Aceptación:**
  - la migración solo agrega;
  - la base no admite dos cargas abiertas de la misma persona;
  - reiniciar los datos de un comercio con cargas funciona y deja en cero lo que está en la calle.
- **Verificación:** `npx prisma validate`, `npx prisma generate`, `npx tsc --noEmit`. Con autorización: aplicar y comprobar que no hay diferencias de esquema.

### T02 — Lo que está en la calle resta del disponible

- **Archivos:** `src/lib/stock/{disponible,enCalle}.ts`, `src/lib/services/comprobantes.ts`, `src/lib/ventas/{crearVenta,disponiblePos}.ts`, `src/lib/marketplace/{catalogo,stock}.ts`, `src/lib/stock/transferenciasConsultas.ts`, `src/lib/comunicados/automaticos.ts`, las rutas de productos, de productos del POS y de publicaciones, y sus tests.
- **Qué:** `STOCK-1`, `STOCK-10`, `STOCK-13`, PD3, PD4 y corrección 4.
- **Aceptación:**
  - con 30 en stock, 10 reservadas y 20 en la calle, ni el POS, ni el Marketplace, ni un pedido, ni una transferencia pueden tomar una más;
  - ningún movimiento deja el disponible negativo;
  - editar el stock por debajo de lo reservado más lo que está en la calle avisa cuánto hay de cada uno;
  - sin mercadería en la calle, todo da lo mismo que antes.
- **Verificación:** `npx vitest run src/lib/stock src/lib/ventas src/lib/marketplace src/lib/pedidos src/lib/services src/app/api/productos src/app/api/ventas`.

### T03 — Remito de entrega

- **Archivos:** `src/lib/constants/comprobantes.ts`, `src/lib/comprobantes/{remitoEntrega,compartible,representacion,listado}.ts` y el diseño A4, la validación de `POST /api/comprobantes` y sus tests.
- **Qué:** D14, PD8 y correcciones 1 y 9.
- **Aceptación:**
  - tiene numeración propia por sucursal, cliente y renglones con precio;
  - emitirlo no cambia ventas, ganancia, más vendidos, indicadores, caja, stock ni cuenta corriente;
  - el link y el A4 dicen "Remito de entrega" y "Documento no válido como factura";
  - no se puede crear desde el POS ni admite NC o devolución.
- **Verificación:** `npx vitest run src/lib/comprobantes src/lib/analiticas src/lib/caja src/app/api/comprobantes src/app/api/dashboard src/app/api/analiticas`.

### T04 — Salida y vuelta de la carga

- **Archivos:** `src/lib/calle/cargaPreventista.ts`, `src/app/api/portal-proveedor/preventa/cargas/route.ts`, `src/app/api/calle/carga/route.ts`, `src/lib/validations/calle.schema.ts`, `src/lib/proveedor/{perfil,depositoEnUso}.ts`, `src/lib/productos/bajaArticulos.ts` y sus tests.
- **Qué:** D16, D17, R12, PD9 y correcciones 2, 3 y 10 a 12.
- **Aceptación:**
  - con 20 disponibles, una salida de 25 responde 400 "Hay 20 disponibles" y no guarda nada;
  - registrar otra salida con la carga abierta suma a la misma;
  - vuelta de 17 sobre 18 esperadas: las 17 vuelven al disponible, sale una baja "Faltante en calle" de 1 a nombre del preventista, con su costo, y la carga se cierra;
  - si vuelve de más, avisa y el sobrante no mueve stock;
  - con una carga abierta no se apagan la entrega en el momento ni el módulo, no se cambia el depósito y no se da de baja el artículo;
  - el preventista ve su carga y no puede registrar la salida ni la vuelta.
- **Verificación:** `npx vitest run src/lib/calle src/lib/proveedor src/lib/productos src/app/api/portal-proveedor src/app/api/calle`.

### T05 — Tomar un pedido con lo que lleva

- **Archivos:** `src/lib/pedidos/{carrito,crearPedido,agregar}.ts`, `src/lib/calle/{articulos,repetir,pedido}.ts` y sus tests.
- **Qué:** PQ1.
- **Aceptación:**
  - con 0 en el depósito y 20 en su carga, un pedido de 12 se acepta, no reserva nada y queda "a reponer";
  - uno de 25 se rechaza por stock;
  - cada artículo informa lo que hay en la carga;
  - el Marketplace, el pedido interno y otro preventista no ven ni usan esa mercadería.
- **Verificación:** `npx vitest run src/lib/pedidos src/lib/calle src/app/api/calle src/app/api/marketplace`.

### T06 — Entregar en el momento y cobrar

- **Archivos:** `src/lib/calle/{entrega,cobro}.ts`, `src/app/api/calle/pedidos/[id]/route.ts`, `src/lib/validations/calle.schema.ts` y sus tests.
- **Qué:** D9, D14, D18, R9, PQ2, PD5 y correcciones 5 y 8.
- **Aceptación:**
  - el ejemplo de la spec cierra: 12 entregadas, 8 en la carga, reserva de 12, las 2 del depósito liberadas y recibo de $24.000 a rendir;
  - no alcanza la carga: 400 "Te quedan 3 en la carga" y no se guarda nada;
  - si cobra $30.000 por $24.000, los otros $6.000 salen en un recibo sin pedido;
  - un anticipado sin el cobro total se rechaza;
  - sin permiso para entregar, 403; sin carga, 400; en revisión, 409; de otra cartera, 404;
  - lo que no descuenta stock se entrega sin estar en la carga;
  - la misma clave devuelve la misma entrega; otra clave, 409 "Ya estaba entregado".
- **Verificación:** `npx vitest run src/lib/calle src/app/api/calle`.

### T07 — Facturar lo entregado

- **Archivos:** `src/lib/pedidos/{estado,facturarPedido,vencimiento}.ts`, `src/app/api/caja/pedidos-para-facturar/route.ts`, `src/app/api/comprobantes/route.ts` y sus tests.
- **Qué:** T9, D15 de la spec 9, `STOCK-3`, `STOCK-7`, PQ3, PD7 y correcciones 6 y 7.
- **Aceptación:**
  - el stock baja 12, la reserva queda en 0, el recibo se aplica y el pedido pasa a `ENTREGADO`;
  - cambiar cantidades, precios o artículos se rechaza;
  - lo no cobrado vence el día de la entrega, o según el plazo si la condición es cuenta corriente;
  - la tarea diaria no libera la reserva de un pedido entregado;
  - la lista de la caja marca "Entregado", hace cuántos días y lo que cobró el preventista;
  - la tienda puede confirmar la recepción;
  - los pedidos comunes se facturan igual que hoy.
- **Verificación:** `npx vitest run src/lib/pedidos src/lib/cuentaCorriente src/lib/marketplace src/app/api/caja src/app/api/comprobantes`.

### T08 — Deshacer la entrega y bloqueos

- **Archivos:** `src/lib/calle/entrega.ts`, `src/lib/pedidos/{estado,crearPedido,agregar}.ts`, `src/app/api/portal-proveedor/preventa/cargas/route.ts` y sus tests.
- **Qué:** T10, D19, PD6 y corrección 1.
- **Aceptación:**
  - lo entregado vuelve a la carga, el pedido vuelve a reservar lo que haya en el depósito y el link del remito deja de funcionar;
  - los cobros siguen esperando la factura del pedido;
  - facturado o con la carga cerrada, no se puede deshacer;
  - un pedido entregado no se cancela, no se rechaza, no admite agregados y no cambia la forma de entrega.
- **Verificación:** `npx vitest run src/lib/calle src/lib/pedidos src/app/api/portal-proveedor src/app/api/marketplace`.

### T09 — Papeles, avisos y panel (servidor)

- **Archivos:** `src/lib/calle/{ficha,entrega}.ts`, `src/lib/pedidos/facturarPedido.ts`, `src/lib/preventa/panel.ts`, la ruta del link del remito y sus tests.
- **Qué:** D13, D14 y D15.
- **Aceptación:**
  - la ficha muestra qué llevar en papel hasta que se toca "Papeles entregados";
  - al facturar, el preventista recibe "La factura del pedido N.º 123 está lista" y la puede compartir;
  - el panel muestra las cargas abiertas con su antigüedad, los faltantes con su costo, lo entregado sin facturar y los papeles pendientes.
- **Verificación:** `npx vitest run src/lib/calle src/lib/preventa src/lib/pedidos src/app/api/calle`.

### T10 — Pantallas del teléfono

- **Archivos:** `src/app/calle/carga/page.tsx`, `src/components/calle/{MiCarga,EntregarPedido,Pedido,PedidoBuscador,Ficha,Mas}.tsx` y sus tests.
- **Qué:** §5.4, PD10 y PQ1.
- **Aceptación:**
  - las cantidades vienen cargadas y se pueden bajar, con lo que queda en la carga a la vista;
  - el monto a cobrar cambia con las cantidades;
  - después de entregar ofrece compartir el remito y el recibo;
  - sin carga o sin el permiso, no aparece el botón;
  - un corte de señal no borra lo cargado, y reintentar no duplica;
  - en 360 px nada se desborda y los botones miden 44 px o más.
- **Verificación:** tests de componente y revisión visual en teléfono.

### T11 — Pantallas de la oficina

- **Archivos:** `src/app/(dashboard)/portal-proveedor/preventa/cargas/page.tsx`, los componentes de preventa, el perfil, el detalle del pedido, Caja › Cobros, el POS en modo pedido, y sus tests.
- **Qué:** §5.4 (oficina), PQ3 y PD10.
- **Aceptación:**
  - registrar la salida, sumar a la carga y registrar la vuelta, con lo esperado y lo contado;
  - los faltantes se ven antes de confirmar la vuelta;
  - "Deshacer entrega" pide confirmación y aparece solo cuando se puede;
  - el POS muestra bloqueados las cantidades y los precios de un pedido entregado, y explica por qué;
  - el detalle del pedido muestra juntos el remito, los recibos y la factura.
- **Verificación:** tests de componente y revisión visual en computadora y teléfono.

### T12 — Concurrencia en PostgreSQL y E2E

- **Archivos:** `src/lib/calle/entrega.concurrent.test.ts` (nuevo), `e2e/journey/18-preventa.spec.ts` y su README.
- **Qué:** contra la base:
  - dos salidas por el último stock, y una salida contra una venta del POS;
  - la misma entrega enviada dos veces;
  - entregar y facturar a la vez; entregar y cancelar a la vez;
  - entregar mientras se registra la vuelta;
  - deshacer y facturar a la vez.

  En E2E, con tamaño de teléfono: la oficina registra la salida; el preventista toma un pedido, lo entrega y cobra; la caja lo factura; la oficina registra la vuelta con un faltante y la cajera recibe la rendición.
- **Aceptación:** se puede repetir el mismo día y limpia lo que crea. No toca "Zona test" ni "Villa Lujan" del proveedor de prueba.
- **Verificación:** con autorización, las pruebas de concurrencia, las fases afectadas y después la suite completa.

### T13 — Documentación y cierre

- **Archivos:** `docs/modules/{preventa,pedidos-b2b,caja}.md`, `docs/{API,CHANGELOG,ROADMAP,ESTADO_ACTUAL,TESTING}.md`, `docs/modules/README.md`, el [mapa](../README.md), `flujo-y-reglas.md` (PQ1 a PQ3), `spec.md`, el plan y este archivo.
- **Aceptación:** cada escenario de la parte 2 tiene su test; `pnpm test`, `npx tsc --noEmit`, `npx eslint src --quiet` y la compilación de producción sin errores. Quedan en el ROADMAP la devolución desde la calle, la prueba en un teléfono real y la consulta al contador (V1).
