# Tareas — SPEC-CALLE-003: repartidor y cobros a rendir

Spec: [spec.md](spec.md) v1.7.0 · Plan: [plan.md](plan.md)

**Estado:** 🟢 terminadas y cerradas el 29/12/2026; aprobadas por Albano ese día. ✅ hecha · 🟡 falta una parte · ⚪ pendiente.
**Fases E2E afectadas:** 5 Clientes (`04-clientes.spec.ts`), 7 Caja (`06-caja.spec.ts`), 10 Empleados y roles (`09-empleados-roles.spec.ts`), 14 Portal de proveedores (`13-portal-proveedores.spec.ts`) y 18 Preventa (`18-preventa.spec.ts`), que suma pasos desde el 18.13.
**Suite completa:** sí, al cierre: cambian el schema, el cobro de cuenta corriente y la caja.
**Migración:** una, `…_cobros_a_rendir`. Se aplica con autorización explícita y después se reinicia `next dev`.

## Reglas de ejecución

- **Sin agentes:** la sesión principal implementa cada tarea, escribe sus tests y la valida contra la spec.
- Una tarea por vez, con `tsc` y ESLint al terminar cada una.
- Los tests existentes siguen pasando sin cambiar lo que esperan.
- Toda ruta nueva: `contextoCalle()` (o `getAuthContext` en las de oficina), Zod estricto, `handleError` y su caso en `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts`.
- Un solo commit al cerrar, cuando Albano lo pida.

| ID | Tarea | Depende de | Estado |
|---|---|---|---|
| T01 | Spec al día, modelo de datos y migración | Aprobación | ✅ migración aplicada en la base de prueba el 29/12/2026 |
| T02 | Recibo en dos pasos | T01 | ✅ |
| T03 | La caja suma los movimientos de rendición | T01 | ✅ |
| T04 | Acceso del repartidor y chofer de la carga | T01 | ✅ |
| T05 | Rendición abierta, cobro y gasto | T02, T04 | ✅ |
| T06 | Paradas desde la calle | T05 | ✅ |
| T07 | Rendir, dar cambio y recibir | T03, T05 | ✅ |
| T08 | Anular un cobro y cobros que esperan la factura | T05, T07 | ✅ |
| T09 | Recibo para compartir y panel (servidor) | T05, T07 | ✅ |
| T10 | Pantallas del teléfono: cargas y parada | T06, T09 | ✅ |
| T11 | Pantallas del teléfono: cobrar, gasto y rendición | T07, T09 | ✅ |
| T12 | Pantallas de la oficina | T04, T07, T08, T09 | ✅ |
| T13 | Concurrencia en PostgreSQL y E2E | T10 a T12 | ✅ |
| T14 | Documentación y cierre | T13 | ✅ |

---

### T01 — Spec al día, modelo de datos y migración

- **Archivos:** `spec.md` (1.7.0), `prisma/schema.prisma`, `prisma/migrations/…_cobros_a_rendir/migration.sql`, `src/lib/tenant/reset.ts` y su test.
- **Qué:** PD1 a PD3, las respuestas a PQ1 a PQ6 y las correcciones del plan.
- **Aceptación:**
  - la única columna existente que cambia es el movimiento de caja del recibo, que pasa a ser opcional;
  - la base no admite dos rendiciones abiertas de la misma persona;
  - reiniciar los datos de un comercio con rendiciones funciona;
  - el espacio de fotos es privado y una base sin Supabase no falla.
- **Verificación:** `npx prisma validate`, `npx prisma generate`, `npx tsc --noEmit`. Con autorización: aplicar y comprobar que no hay diferencias de esquema.

### T02 — Recibo en dos pasos

- **Archivos:** `src/lib/services/comprobantes.ts` y sus tests.
- **Qué:** D3 y PD4. Primero el test que fija el resultado de hoy; después, la separación.
- **Aceptación:**
  - la oficina, las paradas y los pendientes escriben lo mismo que antes, en el mismo orden de bloqueos;
  - emitir sin caja deja el recibo con sus medios y ningún movimiento;
  - la deuda baja igual con un recibo a rendir que con uno en caja.
- **Verificación:** `npx vitest run src/lib/services src/lib/entregas src/lib/cuentaCorriente src/app/api/CtaCteCliente`.

### T03 — La caja suma los movimientos de rendición

- **Archivos:** `src/lib/caja/{resumenFinanciero,consolidadoCaja}.ts`, `src/app/api/caja/route.ts` y sus tests.
- **Qué:** PD9 y corrección 1.
- **Aceptación:**
  - el cambio y el faltante restan del efectivo esperado; la devolución del cambio y el sobrante suman;
  - cada uno queda a nombre de la persona de la calle;
  - la conciliación no marca diferencias falsas;
  - una caja sin rendiciones y las ya cerradas dan lo mismo que antes;
  - ventas y ganancia no cambian.
- **Verificación:** `npx vitest run src/lib/caja src/app/api/caja src/app/api/cajas`.

### T04 — Acceso del repartidor y chofer de la carga

- **Archivos:** `src/lib/calle/{contexto,acceso,cargas}.ts`, `src/lib/preventa/preventistas.ts`, `src/lib/permissions/routePermissions.ts`, `src/lib/tenant/modulos.ts`, `src/components/auth/ProtectRoute.tsx`, `src/lib/entregas/carga.ts`, `src/app/api/portal-proveedor/entregas/cargas/route.ts`, `src/app/api/calle/cargas/**` y sus tests.
- **Qué:** PQ6, R5, PD10 y corrección 10: listar repartidores, elegir y cambiar el chofer, ver sus cargas y marcar "Salí".
- **Aceptación:**
  - quien solo es repartidor entra a `/calle` y no ve clientes de ninguna cartera;
  - el preventista entra como hoy y no ve cargas si no es repartidor;
  - una carga o parada ajena responde 404, también para el administrador;
  - una carga con chofer escrito a mano sigue funcionando desde la oficina;
  - cambiar el chofer le saca la carga al anterior; con la carga cerrada, 409.
- **Verificación:** `npx vitest run src/lib/calle src/lib/entregas src/lib/permissions src/components/auth src/app/api/calle`.

### T05 — Rendición abierta, cobro y gasto

- **Archivos:** `src/lib/calle/{rendicion,cobro,gasto,operacion,foto}.ts`, `src/app/api/calle/{cobros,gastos,rendicion}/route.ts`, `src/lib/validations/calle.schema.ts` y sus tests.
- **Qué:** D3, D4, D7, D9, D17, PQ4, PD3, PD6 y correcciones 7 y 8.
- **Aceptación:**
  - el primer cobro o gasto abre la rendición; los siguientes se suman a la misma;
  - se cobra con o sin caja abierta en el depósito;
  - lo aplicado a la factura no supera lo que debe; el resto sale en otro recibo;
  - el preventista cobra a su cartera si `PreventistaCobra` está prendido (si no, 403); el repartidor, a clientes de sus paradas del día;
  - un gasto mayor al efectivo que tiene se rechaza y dice cuánto tiene;
  - la misma clave devuelve el mismo recibo o gasto; con otro contenido, 409.
- **Verificación:** `npx vitest run src/lib/calle src/app/api/calle`.

### T06 — Paradas desde la calle

- **Archivos:** `src/lib/entregas/parada.ts`, `src/lib/calle/parada.ts`, `src/app/api/calle/paradas/[id]/route.ts` y sus tests.
- **Qué:** D2, D5, D6, R4, R6, PD5, PD11 y corrección 12. Sin retiros (PQ1).
- **Aceptación:**
  - entregado con cobro: la factura queda pagada y el cobro, en la rendición de quien marcó;
  - parcial: la NC queda en "Pendientes de entregas" aunque la persona tenga caja abierta, y el monto sugerido descuenta esa NC;
  - con `PedirComprobanteEntrega`, entregar sin foto ni firma responde 400 con el texto de la spec; "No entregado" no la pide;
  - si la entrega falla, no queda ninguna foto suelta;
  - ya marcada: 409 "Ya estaba marcada por Ana a las 10:42";
  - los tests de paradas de la oficina pasan sin cambios.
- **Verificación:** `npx vitest run src/lib/entregas src/lib/calle src/app/api/calle src/app/api/portal-proveedor/entregas`.

### T07 — Rendir, dar cambio y recibir

- **Archivos:** `src/lib/calle/{rendicion,recibir}.ts`, `src/app/api/rendiciones/{route,cambio/route}.ts`, `src/app/api/gastos/route.ts` y sus tests.
- **Qué:** D10, D11, D12, D15, PQ2, PQ3, PD7, PD8 y corrección 11.
- **Aceptación:**
  - sin caja abierta no se rinde, con el texto de D11, y la rendición sigue abierta;
  - el ejemplo de la spec cierra: $20.000 de cambio, $624.630 en efectivo, $8.000 de nafta, $636.000 recibidos y faltante de $630;
  - al terminar, el efectivo esperado de la caja sube lo mismo que se recibió;
  - cada movimiento queda a nombre de la persona de la calle;
  - cheque no entregado: faltante, y la factura sigue pagada;
  - transferencia no acreditada: vuelve solo esa deuda y se avisa a la persona y a la tienda;
  - con caja compartida, otro usuario recibe 403 con el nombre de quien la abrió; con una caja por usuario, entra en la del cajero que recibe;
  - recibir sin que la persona haya rendido pide un motivo;
  - recibir dos veces: 409;
  - el gasto rendido no se edita ni se borra desde Gastos.
- **Verificación:** `npx vitest run src/lib/calle src/lib/caja src/app/api/rendiciones src/app/api/gastos`.

### T08 — Anular un cobro y cobros que esperan la factura

- **Archivos:** `src/lib/calle/cobro.ts`, `src/app/api/rendiciones/cobros/[id]/route.ts`, `src/lib/pedidos/{facturarPedido,estado}.ts`, las funciones de cancelar y rechazar pedidos, y sus tests.
- **Qué:** D14, D16, R9 y corrección 14.
- **Aceptación:**
  - anular pide motivo, devuelve la deuda, saca el cobro de la rendición y avisa;
  - con la rendición recibida: 400 "La rendición ya se recibió";
  - después de anular el cobro, la parada se puede corregir;
  - un cobro que espera se aplica a la factura de su pedido al facturar, y a lo más viejo si el pedido termina sin factura;
  - un pedido sin cobros en espera se factura, cancela y rechaza igual que hoy.
- **Verificación:** `npx vitest run src/lib/calle src/lib/pedidos src/lib/cuentaCorriente src/app/api/rendiciones`.

### T09 — Recibo para compartir y panel (servidor)

- **Archivos:** `src/lib/comprobantes/{compartible,representacion}.ts` y su diseño A4, `src/app/api/calle/cobros/[id]/enlace/route.ts`, `src/lib/preventa/panel.ts`, `src/app/api/CtaCteCliente/route.ts` y sus tests.
- **Qué:** D8, D13 y correcciones 5 y 6.
- **Aceptación:**
  - el recibo se ve y se descarga en A4 con cliente, medios y factura a la que se aplica;
  - cada uno comparte solo los recibos que cobró;
  - el link de un recibo anulado deja de estar disponible;
  - el panel muestra por persona lo cobrado, los gastos, las diferencias del mes y "Pedro: $200.000 sin rendir desde el 04/12";
  - la cuenta corriente marca "Cobrado por Pedro · a rendir" hasta que se recibe.
- **Verificación:** `npx vitest run src/lib/comprobantes src/lib/preventa src/app/api/calle src/app/api/CtaCteCliente`.

### T10 — Pantallas del teléfono: cargas y parada

- **Archivos:** `src/app/calle/{cargas,paradas/[id]}/page.tsx`, `src/components/calle/{Marco,Cargas,Parada,Cobro,Firma}.tsx` y sus tests.
- **Qué:** §5.4, D5, D6 y PD12.
- **Aceptación:**
  - la hoja muestra el total por artículo y las paradas en orden, y "Salí";
  - Llamar, WhatsApp y Google Maps solo si hay datos;
  - el monto a cobrar viene cargado y se puede cambiar;
  - después de cobrar ofrece "Compartir recibo";
  - un error o un corte de señal no borran lo cargado, y reintentar no duplica;
  - en 360 px nada se desborda y los botones miden 44 px o más.
- **Verificación:** tests de componente y revisión visual en teléfono.

### T11 — Pantallas del teléfono: cobrar, gasto y rendición

- **Archivos:** `src/app/calle/{rendicion,gasto}/page.tsx`, `src/components/calle/{Ficha,CobrarDeuda,Gasto,Rendicion}.tsx` y sus tests.
- **Qué:** D7, D9 y D11.
- **Aceptación:**
  - "Cobrar" aparece en la ficha solo si el preventista puede cobrar;
  - la rendición muestra cambio, cobros por medio, gastos y lo que tiene que entregar;
  - "Rendir" pide el efectivo contado y avisa si quedan paradas sin marcar, sin impedirlo;
  - sin caja abierta, explica que rinda cuando la abran.
- **Verificación:** tests de componente y revisión visual en teléfono.

### T12 — Pantallas de la oficina

- **Archivos:** `src/app/(dashboard)/caja/rendiciones/page.tsx`, `src/components/caja/{Rendiciones,RecibirRendicion,DarCambio,CajaActual,ModalCerrarCaja}.tsx`, `src/components/portal-proveedor/entregas/{ArmarCargaModal,CargaDetalle}.tsx`, el detalle del pedido, la cuenta corriente, el panel y el perfil, con sus tests.
- **Qué:** §5.4 (oficina), PQ2, PQ3, PQ5 y PQ6.
- **Aceptación:**
  - Rendiciones muestra las entregadas con "Recibir" y las abiertas, para saber quién tiene plata en la calle;
  - la diferencia se ve antes de confirmar;
  - quien no puede recibir no ve el botón y sabe quién puede;
  - al cerrar la caja, avisa lo que falta recibir y deja seguir;
  - el pedido muestra la foto o la firma y "Marcada por Pedro desde la calle";
  - una tienda, o un proveedor sin el módulo ni rendiciones, no ve nada nuevo en Caja.
- **Verificación:** tests de componente y revisión visual en computadora y teléfono.

### T13 — Concurrencia en PostgreSQL y E2E

- **Archivos:** `src/lib/calle/rendicion.concurrent.test.ts` (nuevo), `e2e/journey/18-preventa.spec.ts` y su README.
- **Qué:** contra la base:
  - dos primeros cobros a la vez, y el mismo cobro enviado dos veces;
  - dos cajeros recibiendo la misma rendición;
  - anular un cobro y recibir a la vez;
  - cobrar mientras se rinde;
  - la oficina y el teléfono marcando la misma parada;
  - una rendición de 60 cobros, con su tiempo.

  En E2E, con tamaño de teléfono: el repartidor ve su carga, marca una entrega con cobro, carga un gasto y rinde; la cajera recibe con un faltante y la caja cuadra.
- **Aceptación:** se puede repetir el mismo día y limpia lo que crea. No depende de la cámara. No toca "Zona test" ni "Villa Lujan" del proveedor de prueba.
- **Verificación:** con autorización, las pruebas de concurrencia, las fases afectadas y después la suite completa.

### T14 — Documentación y cierre

- **Archivos:** `docs/modules/{caja,entregas,preventa,clientes}.md`, `docs/{API,CHANGELOG,ROADMAP,ESTADO_ACTUAL,TESTING}.md`, `docs/modules/README.md`, el [mapa](../README.md), `flujo-y-reglas.md` (`CAJA-7`, si se aprueba PQ2), `spec.md`, `plan.md` y este archivo.
- **Aceptación:** cada escenario de §6 tiene su test; `pnpm test`, `npx tsc --noEmit`, `npx eslint src --quiet` y la compilación de producción sin errores. Quedan anotados en el ROADMAP el retiro en la parada (PQ1) y la prueba en un teléfono real.
