# Tareas — SPEC-CALLE-004: autoventa desde la carga

Spec: [spec.md](spec.md) v1.1.0 · Plan: [plan.md](plan.md)

**Estado:** aprobadas por Albano, implementadas y cerradas el 30/12/2026. ✅ hecha · 🟡 falta una parte · ⚪ pendiente.
**Fases E2E afectadas:** Clientes (`04-clientes.spec.ts`), Caja (06), Ventas (07), Portal de proveedores (13) y Preventa (`18-preventa.spec.ts`), que suma pasos.
**Suite completa:** sí, al cierre: cambian el schema, los pedidos y el crédito. La fase 14 necesita pausar "Zona test", con permiso.
**Migración:** una, `…_autoventa`, solo de agregado. Se aplica con autorización explícita y después se reinicia `next dev`.

## Reglas de ejecución

- **Sin agentes:** la sesión principal implementa cada tarea, escribe sus tests y la valida contra la spec.
- Una tarea por vez, con `tsc` y ESLint al terminar cada una.
- Los tests existentes siguen pasando sin cambiar lo que esperan, salvo los del crédito en T02.
- Toda ruta nueva: `contextoCalle()` (o `getAuthContext` y `exigirModuloPreventa()` en las de oficina), Zod estricto, `handleError` y su caso en `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts`.
- Las pruebas contra la base de prueba (concurrencia y E2E) se corren con autorización.
- Un solo commit al cerrar, cuando Albano lo pida.

| ID | Tarea | Depende de | Estado |
|---|---|---|---|
| T01 | Spec al día, modelo de datos, permiso y migración | Aprobación | ✅ |
| T02 | Condiciones de pago y crédito | T01 | ✅ |
| T03 | Separar los pasos de la entrega | T01 | ✅ |
| T04 | Carga y acceso del vendedor | T01 | ✅ |
| T05 | Registrar la autoventa | T02, T03, T04 | ✅ |
| T06 | Buscar clientes y alta rápida | T02 | ✅ |
| T07 | Facturar, deshacer, avisos y panel (servidor) | T05, T06 | ✅ |
| T08 | Pantallas del teléfono | T07 | ✅ |
| T09 | Pantallas de la oficina | T07 | ✅ |
| T10 | Concurrencia en PostgreSQL y E2E | T08, T09 | ✅ |
| T11 | Documentación y cierre | T10 | ✅ |

---

### T01 — Spec al día, modelo de datos, permiso y migración

- **Archivos:** `spec.md` (1.1.0), `prisma/schema.prisma`, `prisma/migrations/…_autoventa/migration.sql`, `src/lib/constants/permissions.ts`, `src/lib/permissions/routePermissions.ts`, `src/lib/proveedor/perfil.ts`, `src/lib/validations/perfilProveedor.schema.ts` y sus tests.
- **Qué:** D1, D2, PD1, PD2, las respuestas a PQ1 a PQ3 y las correcciones del plan.
- **Aceptación:**
  - la migración solo agrega, y los clientes existentes quedan como revisados;
  - la opción nace apagada;
  - `calle_autoventa` aparece al editar un perfil solo con el módulo prendido, y no está en Preventista ni en Repartidor;
  - quien solo tiene ese permiso entra directo a `/calle`.
- **Verificación:** `npx prisma validate`, `npx prisma generate`, `npx tsc --noEmit`, `npx vitest run src/lib/constants src/lib/permissions src/lib/proveedor src/lib/preventa src/lib/validations`. Con autorización: aplicar y comprobar que no hay diferencias de esquema.

### T02 — Condiciones de pago y crédito

- **Archivos:** `src/lib/pedidos/revision.ts`, `src/lib/calle/autoventa.ts` y sus tests.
- **Qué:** D7, PD3, PQ1, PQ2 y corrección 1.
- **Aceptación:**
  - cuenta corriente solo con la cuenta activa, sin deuda vencida fuera de la tolerancia, con crédito para el total, el vínculo sin suspender y el alta revisada;
  - si no, solo contado, con el motivo: "Solo al contado: tiene $85.000 vencidos";
  - si el usuario no puede cobrar, no hay contado;
  - con un límite de $200.000 y una venta al contado de $36.000 cobrada y sin facturar, el crédito sigue en $200.000;
  - sin entregas en la calle, el crédito da lo mismo que antes.
- **Verificación:** `npx vitest run src/lib/pedidos src/lib/calle src/lib/cuentaCorriente`.

### T03 — Separar los pasos de la entrega

- **Archivos:** `src/lib/calle/entrega.ts` y, si hace falta, un archivo nuevo al lado.
- **Qué:** PD5. Es una reorganización: no cambia ningún resultado.
- **Aceptación:**
  - los tests de la entrega pasan sin tocarlos;
  - con autorización, la concurrencia de la entrega da 11/11, como hoy.
- **Verificación:** `npx vitest run src/lib/calle src/app/api/calle`.

### T04 — Carga y acceso del vendedor

- **Archivos:** `src/lib/calle/{contexto,cargaPreventista,pedido}.ts`, `src/lib/preventa/preventistas.ts`, `src/lib/calle/recibir.ts`, `src/lib/proveedor/perfil.ts`, las rutas de calle de carga, pedidos, papeles, gastos y rendición, la ruta de preventistas y sus tests.
- **Qué:** D3 y correcciones 5 y 7.
- **Aceptación:**
  - un repartidor con autoventa recibe una carga; uno sin autoventa, no;
  - con autoventa prendida y "entregar en el momento" apagada, al vendedor se le registra la carga y a un preventista sin autoventa, no;
  - con una carga abierta no se apagan las opciones ni el módulo;
  - quien solo tiene `calle_autoventa` ve su carga y sus ventas, comparte papeles, carga gastos y rinde;
  - ese mismo usuario no accede a la ruta, las carteras, las fichas ni las paradas.
- **Verificación:** `npx vitest run src/lib/calle src/lib/preventa src/lib/proveedor src/app/api`.

### T05 — Registrar la autoventa

- **Archivos:** `src/lib/calle/autoventa.ts`, `src/lib/pedidos/{carrito,crearPedido,estado}.ts`, `src/lib/validations/calle.schema.ts`, `src/app/api/calle/autoventa/route.ts` y sus tests.
- **Qué:** D6, D8, D12, R1 a R7, R9, R10, PD4, PD6, PD7 (T3), PQ3 y correcciones 8, 10 y 12.
- **Aceptación:**
  - con 20 cajas en la carga y a $12.000, vender 3 al contado deja 17 en la calle y 3 reservadas, sin cambiar el disponible, con remito y recibo;
  - vender 25 responde 400 "Te quedan 20 en la carga" y no guarda nada;
  - cobrar $30.000 de $36.000 al contado responde 400 "Faltan $6.000 para el total";
  - cobrar $40.000 genera un recibo de $36.000 para el pedido y otro de $4.000 a cuenta;
  - a cuenta corriente se puede cobrar una parte o nada;
  - no pide monto mínimo, mínimo ni múltiplo, y nunca queda en revisión;
  - si el total cambió, 409 y no guarda nada;
  - la misma clave devuelve la misma venta;
  - funciona sin caja abierta, y `?validar=true` no guarda nada;
  - con la opción o el módulo apagados, 403; con un cliente de otro comercio, 404.
- **Verificación:** `npx vitest run src/lib/calle src/lib/pedidos src/lib/stock src/app/api/calle`.

### T06 — Buscar clientes y alta rápida

- **Archivos:** `src/lib/clientes/{altaRapida,crearCliente}.ts`, `src/lib/calle/autoventa.ts`, `src/app/api/calle/autoventa/clientes/route.ts`, `src/app/api/portal-proveedor/preventa/altas/route.ts`, sus validaciones y tests.
- **Qué:** D4, D5, Q1, R8, PD8 y correcciones 2 a 4.
- **Aceptación:**
  - la búsqueda trae cualquier cliente activo del comercio, nunca el Consumidor Final ni los dados de baja;
  - cada resultado dice si es solo al contado y por qué;
  - nombre, dirección y localidad son obligatorios; Responsable Inscripto y Monotributo piden CUIT;
  - con un CUIT o DNI existente, 409 "Ya existe Kiosco Sur", con el cliente para usarlo;
  - con el mismo nombre en la misma localidad, avisa y deja seguir;
  - reintentar con la misma clave no crea otro cliente;
  - si lo cargó un preventista, queda en su cartera; si no, sin cartera;
  - la oficina lo ve entre los nuevos y, al marcarlo revisado, deja de estar limitado al contado;
  - el alta de clientes de siempre sigue pidiendo apellido y mail.
- **Verificación:** `npx vitest run src/lib/clientes src/lib/calle src/lib/vinculos src/app/api/clientes src/app/api/calle src/app/api/portal-proveedor/preventa`.

### T07 — Facturar, deshacer, avisos y panel (servidor)

- **Archivos:** `src/lib/calle/{entrega,cargaPreventista}.ts`, `src/lib/pedidos/estado.ts`, `src/app/api/caja/pedidos-para-facturar/route.ts`, `src/lib/preventa/{panel,visitas,cargasPanel}.ts`, las rutas de pedidos de las dos partes y sus tests.
- **Qué:** D9 a D11, PD7 (T10) y correcciones 9 y 11.
- **Aceptación:**
  - la caja ve "Autoventa · Pedro" y factura con las cantidades y los precios vendidos;
  - el stock baja una sola vez, el recibo queda aplicado y el pedido pasa a entregado;
  - deshacer una autoventa la cancela: la mercadería vuelve a la carga, el remito queda anulado, los cobros dejan de esperar y el tope de la promoción se devuelve;
  - deshacer la entrega de un pedido común lo deja pendiente, como hoy;
  - facturada o con la carga cerrada, no se deshace;
  - se avisa a la administración y, si usa PuntoX, a la tienda, tanto al vender como al deshacer;
  - el panel separa las autoventas (contado y cuenta corriente) de los pedidos tomados, y suma los clientes sin revisar y lo vendido de cada carga.
- **Verificación:** `npx vitest run src/lib/pedidos src/lib/calle src/lib/preventa src/app/api/caja src/app/api/portal-proveedor src/app/api/marketplace`.

### T08 — Pantallas del teléfono

- **Archivos:** `src/app/calle/vender/*`, `src/components/calle/` (`Marco`, `Mas`, `api` y los componentes de "Vender") y sus tests.
- **Qué:** §5.4 de la spec, del lado de `/calle`.
- **Aceptación:**
  - "Vender" aparece con el permiso y la opción; sin carga, dice "Pedí tu carga en el depósito para vender";
  - los tres pasos muestran precio, promoción, total y lo que queda en la carga;
  - "Cuenta corriente" aparece desactivada con el motivo cuando no corresponde;
  - al terminar se comparten el remito y el recibo, y se puede marcar "quiere los papeles impresos";
  - si se corta la señal, reintentar no repite la venta;
  - se usa bien con una mano a 360 px de ancho.
- **Verificación:** `npx vitest run src/components/calle src/app/calle` y revisión en el navegador.

### T09 — Pantallas de la oficina

- **Archivos:** `src/components/portal-proveedor/{SeccionPreventaPerfil,PerfilComercialForm}.tsx`, `src/components/portal-proveedor/preventa/`, la bandeja y el detalle de pedidos, `src/components/cobros/PedidosParaFacturar.tsx` y sus tests.
- **Qué:** §5.4 de la spec, del lado de la administración.
- **Aceptación:**
  - la opción se prende y se apaga en Perfil comercial;
  - al registrar una salida se elige entre preventistas y vendedores;
  - "Clientes nuevos de la calle" permite completar los datos, asignar la cartera y marcar revisado;
  - la carga muestra sus autoventas, y deshacer una avisa que el pedido se cancela;
  - Caja muestra "Autoventa · Pedro".
- **Verificación:** `npx vitest run src/components/portal-proveedor src/components/cobros` y revisión en el navegador.

### T10 — Concurrencia en PostgreSQL y E2E

- **Archivos:** `src/lib/calle/entrega.concurrent.test.ts` (usa los mismos datos de prueba), `e2e/journey/18-preventa.spec.ts` y su README.
- **Qué:** las carreras y el recorrido completo. Necesita autorización.
- **Aceptación:**
  - dos envíos con la misma clave: una venta, un remito y un recibo;
  - vender y entregar a la vez las últimas unidades: gana uno solo;
  - dos ventas a cuenta corriente que juntas pasan el crédito: entra una;
  - vender mientras se registra la vuelta, y deshacer mientras se factura: gana uno solo y el stock cuadra;
  - E2E: carga, venta al contado, alta rápida con venta, factura desde la caja, deshacer otra venta, vuelta y rendición;
  - la suite completa pasa y los datos de ejemplo quedan como estaban.
- **Verificación:** las pruebas de concurrencia de calle y pedidos, y las fases 0 a 18.

### T11 — Documentación y cierre

- **Archivos:** `docs/{API,ESTADO_ACTUAL,ROADMAP,CHANGELOG,TESTING}.md`, los documentos de los módulos afectados, `spec.md`, `plan.md`, este archivo, [flujo-y-reglas](../flujo-y-reglas.md) y el [mapa](../README.md).
- **Aceptación:**
  - `pnpm test`, `npx tsc --noEmit`, `npx eslint src --quiet` y el build de producción sin errores;
  - la documentación dice lo que hace el código;
  - el ROADMAP conserva lo pendiente: V1 del contador, la venta sin señal y la prueba en un teléfono real.
- **Verificación:** los comandos anteriores y los links de los documentos.
