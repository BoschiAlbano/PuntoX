# Tareas — SPEC-CALLE-002: el preventista en la calle (parte 1)

Spec: [spec.md](spec.md) v1.7.0 · Plan: [plan.md](plan.md)

**Estado:** 🟢 aprobadas por Albano el 28/12/2026, con PQ1 a PQ5 del plan; implementada y cerrada ese día.
**Fases E2E afectadas:** 10 Empleados y roles (`09-empleados-roles.spec.ts`), 14 Portal de proveedores (`13-portal-proveedores.spec.ts`), 15 Seguir y comunicados (`15-seguir-comunicados.spec.ts`), 16 Promociones (`16-promociones.spec.ts`) y 18 Preventa, que suma pasos.
**Suite completa:** sí, al cierre: cambian el schema, el núcleo de pedidos y el ingreso.
**Migración:** una, `…_calle_preventista`, solo de agregado. Se aplica con autorización explícita y después se reinicia `next dev`.

## Reglas de ejecución

- **Sin agentes:** la sesión principal implementa cada tarea, escribe sus tests y la valida contra la spec.
- Una tarea por vez, con `tsc` y ESLint al terminar cada una.
- Los tests existentes siguen pasando sin cambiar lo que esperan.
- Toda ruta nueva: `contextoCalle()` (o `getAuthContext` y `exigirModuloPreventa()` en las de oficina), Zod estricto, `handleError` y su caso en `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts`.
- Un solo commit al cerrar, cuando Albano lo pida.

| ID | Tarea | Depende de | Estado |
|---|---|---|---|
| T01 | Spec al día, modelo de datos y migración | Aprobación | 🟢 28/12/2026; `20261228230000_calle_preventista` aplicada en la base de prueba, sin diferencias de esquema |
| T02 | Acceso a `/calle` y control de cartera | T01 | 🟢 28/12/2026 |
| T03 | Ruta con estados y ficha del cliente | T02 | 🟢 28/12/2026 |
| T04 | Visitas, foto y ubicación | T02 | 🟢 28/12/2026 |
| T05 | Pedido del preventista | T02, T04 | 🟢 28/12/2026 |
| T06 | Repetir y agregar a un pedido previo | T05 | 🟢 28/12/2026 |
| T07 | Aviso de visita | T01 | 🟢 28/12/2026 |
| T08 | Panel y bandeja (servidor) | T04, T05 | 🟢 28/12/2026 |
| T09 | Pantallas: diseño, ruta, clientes y "Más" | T03 | 🟢 28/12/2026 |
| T10 | Pantallas: ficha y visita | T04, T09 | 🟢 28/12/2026 |
| T11 | Pantalla: pedido | T06, T10 | 🟢 28/12/2026 |
| T12 | Pantallas de la oficina | T07, T08 | 🟢 28/12/2026 |
| T13 | Concurrencia en PostgreSQL y E2E | T09 a T12 | 🟢 28/12/2026; concurrencia en PostgreSQL, 7/7 en la calle y 44/44 en pedidos; E2E, 319 en verde y 1 salteado (5.10), en tandas |
| T14 | Documentación y cierre | T13 | 🟢 28/12/2026 |

---

### T01 — Spec al día, modelo de datos y migración

- **Archivos:** `spec.md` (1.7.0), `prisma/schema.prisma`, `prisma/migrations/…_calle_preventista/migration.sql`.
- **Qué:** PD1, PD2, las respuestas a PQ1 a PQ5 y las correcciones del plan.
- **Aceptación:** solo agrega; nada de la parte 2; borrar un cliente sin movimientos sigue funcionando; el espacio de fotos es privado y una base sin Supabase no falla.
- **Verificación:** `npx prisma validate`, `npx prisma generate`, `npx tsc --noEmit`. Con autorización: aplicar y comprobar que no hay diferencias de esquema.

### T02 — Acceso a `/calle` y control de cartera

- **Archivos:** `src/lib/calle/contexto.ts` (nuevo), `src/lib/tenant/modulos.ts`, `src/lib/permissions/routePermissions.ts`, `src/components/auth/ProtectRoute.tsx`, `src/app/(dashboard)/layout.tsx` y sus tests.
- **Qué:** D1, R1, R7, PD3, PD4, PD10 y correcciones 7 a 9.
- **Aceptación:**
  - quien tiene solo permisos de calle entra a `/calle`; con otros permisos, al inicio de siempre;
  - módulo apagado: 403 en la API y mensaje en pantalla, sin redirecciones en círculo;
  - sin acceso al depósito: 403 con el texto de D1;
  - el doble factor obligatorio y la suscripción vencida rigen también en `/calle`;
  - para una tienda no cambia nada.
- **Verificación:** `npx vitest run src/lib/calle src/lib/tenant src/lib/permissions src/components/auth`.

### T03 — Ruta con estados y ficha del cliente

- **Archivos:** `src/lib/calle/{ruta,ficha}.ts`, `src/app/api/calle/{ruta,clientes,clientes/[id]}/route.ts` y sus tests.
- **Qué:** D2, D3, D4, la detección del pedido previo de D12 y corrección 2.
- **Aceptación:**
  - la ruta de hoy sale en orden, con estado, avance, "Pedido previo" y "Deuda vencida";
  - "Fuera de ruta" busca en toda su cartera y en ninguna otra;
  - la ficha da cuenta, último pedido, 5 visitas, pedidos previos y promociones vigentes para ese cliente;
  - el crédito disponible coincide con el del control de revisión;
  - el cliente de otro preventista responde 404;
  - la cantidad de consultas de la ruta no depende de la cantidad de clientes.
- **Verificación:** `npx vitest run src/lib/calle src/app/api/calle`.

### T04 — Visitas, foto y ubicación

- **Archivos:** `src/lib/calle/{visita,distancia,foto}.ts`, `src/app/api/calle/visitas/route.ts`, `src/app/api/calle/clientes/[id]/ubicacion/route.ts` y sus tests.
- **Qué:** D5, D6, R4, R6, PD7 y correcciones 5, 10, 11 y 12.
- **Aceptación:**
  - registrar dos veces el mismo día actualiza la misma visita, en hora Argentina;
  - la distancia la calcula el servidor; sin ubicación, la visita se guarda igual;
  - `CON_PEDIDO` no se acepta desde el teléfono y otro resultado no lo pisa;
  - "sin pedido" pide el motivo;
  - la foto es una imagen real, queda privada y al reemplazarla se borra la anterior.
- **Verificación:** `npx vitest run src/lib/calle src/app/api/calle`.

### T05 — Pedido del preventista

- **Archivos:** `src/lib/pedidos/{crearPedido,carrito}.ts`, `src/lib/calle/{pedido,operacion}.ts`, `src/app/api/calle/{articulos,pedidos}/route.ts`, `src/lib/validations/calle.schema.ts` y sus tests.
- **Qué:** D7, R2, R3, PQ2, PD5 y correcciones 1, 3 y 4.
- **Aceptación:**
  - usa la lista y las promociones del cliente; sin llegar al mínimo no se envía;
  - sin motivos queda `PENDIENTE` y reserva; con alguno queda `EN_REVISION` y no reserva;
  - la misma clave devuelve el pedido ya creado; la misma clave con otro contenido, 409;
  - la visita pasa a `CON_PEDIDO` en la misma transacción;
  - avisa a la administración y, si usa PuntoX, a la tienda;
  - la búsqueda de artículos no devuelve el costo ni la ganancia;
  - los tests del Marketplace y del pedido interno pasan sin cambios.
- **Verificación:** `npx vitest run src/lib/pedidos src/lib/calle src/app/api/calle src/app/api/marketplace src/app/api/portal-proveedor/pedidos`.

### T06 — Repetir y agregar a un pedido previo

- **Archivos:** `src/lib/calle/repetir.ts`, `src/lib/pedidos/agregar.ts` (nuevo), `src/app/api/calle/pedidos/[id]/route.ts` y sus tests.
- **Qué:** D8, D12, PQ3, PD6 y PD8.
- **Aceptación:**
  - repetir trae cantidades del último facturado con precios de hoy y marca lo inactivo o sin stock;
  - lo agregado va con el precio de hoy y lo anterior conserva el suyo;
  - reserva solo lo agregado; el total y el tope de las promociones quedan bien;
  - si el agregado lleva a revisión un pedido aceptado, 409 y no cambia nada;
  - facturado, cancelado o rechazado: 409;
  - queda el evento `AGREGAR` con quién lo hizo.
- **Verificación:** `npx vitest run src/lib/pedidos src/lib/calle src/app/api/calle`.

### T07 — Aviso de visita

- **Archivos:** `src/lib/comunicados/{visitas,tareaDiaria}.ts`, `src/lib/proveedor/perfil.ts`, `src/lib/validations/perfilProveedor.schema.ts`, `src/components/marketplace/Novedades.tsx` y sus tests.
- **Qué:** D11, PD11 y corrección 13.
- **Aceptación:**
  - con el aviso o el módulo apagados no sale nada;
  - llega a los clientes con PuntoX de la ruta de mañana, con el nombre del preventista;
  - no llega a quien silenció las visitas ni con la suscripción vencida;
  - correr la tarea dos veces no repite avisos;
  - no cuenta para el límite diario.
- **Verificación:** `npx vitest run src/lib/comunicados src/lib/proveedor src/components/marketplace`.

### T08 — Panel y bandeja (servidor)

- **Archivos:** `src/lib/preventa/{panel,visitas}.ts`, `src/app/api/portal-proveedor/preventa/{panel,visitas}/route.ts`, `src/app/api/portal-proveedor/pedidos/route.ts` y sus tests.
- **Qué:** D13 sin cargas ni faltantes, PQ4, PQ5, PD12 y el filtro por preventista en Pedidos.
- **Aceptación:**
  - por preventista: visitados sobre previstos, resultados, motivos, pedidos tomados con su monto, no visitados, sin pedido en 3 visitas y visitas lejos;
  - los pedidos cancelados, rechazados o anulados no suman;
  - la foto se ve con un link que vence y solo desde el mismo comercio;
  - la bandeja muestra "Preventista: Juan" y filtra por él.
- **Verificación:** `npx vitest run src/lib/preventa src/app/api/portal-proveedor`.

### T09 — Pantallas: diseño, ruta, clientes y "Más"

- **Archivos:** `src/app/calle/{layout,page}.tsx`, `src/app/calle/{clientes,mas}/page.tsx`, `src/components/calle/` y sus tests.
- **Qué:** §5.4, D1, D2, PD13 y corrección 6.
- **Aceptación:**
  - en 360 px nada se desborda y los botones miden 44 px o más;
  - la ruta muestra avance, estados y marcas; sin clientes hoy, lo explica;
  - "Más" tiene Mis pedidos, mi perfil y cerrar sesión;
  - sin conexión, aparece el aviso.
- **Verificación:** tests de componente y revisión visual en teléfono.

### T10 — Pantallas: ficha y visita

- **Archivos:** `src/app/calle/clientes/[id]/page.tsx`, `src/components/calle/{Ficha,RegistrarVisita}.tsx`, `src/lib/utils/achicarImagen.ts` y sus tests.
- **Qué:** D4, D5, D6 y correcciones 10 a 12.
- **Aceptación:**
  - Llamar, WhatsApp y Google Maps solo si hay datos;
  - el vencido se destaca; "Invitar a PuntoX", solo con permiso;
  - negar la ubicación no impide guardar;
  - "Estás a 1,2 km de…" avisa y deja seguir;
  - un error no borra lo escrito.
- **Verificación:** tests de componente y revisión visual en teléfono.

### T11 — Pantalla: pedido

- **Archivos:** `src/app/calle/clientes/[id]/pedido/page.tsx`, `src/components/calle/Pedido*`, `src/store/useBorradorCalle.ts` y sus tests.
- **Qué:** D7, D8, D12, R8 y PD9.
- **Aceptación:**
  - buscar por nombre o con la cámara; precio, promoción y disponible en cada renglón;
  - total, mínimo y lo que falta siempre a la vista;
  - antes de enviar avisa si queda en revisión y por qué;
  - "Sin conexión: no se puede enviar" y el borrador sigue al recargar;
  - reintentar después de un corte no duplica el pedido;
  - el borrador de un usuario no lo ve otro en el mismo teléfono.
- **Verificación:** tests de componente y revisión visual en teléfono.

### T12 — Pantallas de la oficina

- **Archivos:** `src/components/portal-proveedor/preventa/{PanelPreventa,VisitasDelDia}.tsx`, `src/components/portal-proveedor/SeccionPreventaPerfil.tsx`, `src/components/portal-proveedor/pedidos/{PedidosBandeja,PedidoDetalle}.tsx` y sus tests.
- **Qué:** D11, D13, PQ4 y PQ5.
- **Aceptación:**
  - el panel suma las visitas sin perder lo que ya mostraba;
  - "Visitas del día" con su foto y filtro por preventista;
  - el interruptor "Avisar a los clientes la víspera de la visita";
  - el texto del perfil deja de decir que la pantalla de calle llega más adelante.
- **Verificación:** tests de componente y revisión visual en computadora y teléfono.

### T13 — Concurrencia en PostgreSQL y E2E

- **Archivos:** `src/lib/calle/calle.concurrent.test.ts` (nuevo), `e2e/journey/18-preventa.spec.ts` y su README.
- **Qué:** dos envíos con la misma clave, agregar y facturar a la vez, dos agregados por el último stock y dos visitas a la vez. En E2E, con tamaño de teléfono: el preventista inicia sesión, cae en `/calle`, registra una visita, envía un pedido y la administración lo ve en Pedidos y en el panel; otro cliente le responde 404.
- **Aceptación:** se puede repetir el mismo día y limpia lo que crea. No depende del GPS real, de la cámara ni del mapa.
- **Verificación:** con autorización, las pruebas de concurrencia, las fases afectadas y después la suite completa.

### T14 — Documentación y cierre

- **Archivos:** `docs/modules/preventa.md`, `docs/{API,CHANGELOG,ROADMAP,ESTADO_ACTUAL,TESTING,README}.md`, `docs/modules/{README,pedidos-b2b,comunicados}.md`, el [mapa](../README.md), `spec.md`, `plan.md` y este archivo.
- **Aceptación:** cada escenario de la parte 1 tiene su test, salvo la devolución (PQ1); `pnpm test`, `npx tsc --noEmit`, `npx eslint src --quiet` y la compilación de producción sin errores. Quedan anotados en el ROADMAP la devolución desde la calle y la prueba en un teléfono real.
