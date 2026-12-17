# Tareas — SPEC-PROV-007: zonas de reparto, horario de corte y fecha de entrega

Fase 3 SDD. Spec: [spec.md](spec.md) v1.3.2 · Plan técnico: [plan.md](plan.md), aprobado por Albano el 16/12/2026 (PD1 a PD8; PQ1 a PQ4 = D12 a D15 de la spec).

**Estado:** 🟢 Implementada y ✅ cerrada el 17/12/2026 (tareas hechas el 16 y 17/12/2026).
**Base:** `master` en `8d88946` (hasta PROV-006 integrada).
**Migración:** una (T01). Se aplica en la base de prueba sólo con autorización explícita de Albano en ese momento; después se reinicia `next dev`.

**Fases E2E afectadas:** la 14 suma un paso (D15); sucursales y el carrito tienen que seguir en verde sin cambios.
**Suite completa:** sí, al cierre.

## Reglas de ejecución

- Una tarea por Implementador (Sonnet), con sus tests; el Líder (Opus) valida contra la spec y corre `pnpm test`, `tsc` y ESLint entre tareas.
- Nunca dos agentes sobre el mismo archivo. Dueños:
  - `permissions.ts`, `modulos.ts`, `routePermissions.ts`, `Sidebar.tsx` (+ tests) → T02;
  - `src/lib/reparto/fechaEntrega.ts` (+ test) → T03;
  - `src/lib/reparto/contexto.ts` (+ test) → T04;
  - `src/app/api/portal-proveedor/reparto/**`, `src/lib/validations/reparto.schema.ts` → T05;
  - `carrito.ts`, `crearPedido.ts`, `facturarPedido.ts`, `pedido.schema.ts`, rutas `marketplace/carrito`, `marketplace/pedidos`, `marketplace/proveedores/[id]`, `portal-proveedor/pedidos`, `cron/reservas-pedidos` (texto del aviso) → T06;
  - `/api/sucursales`, `SucursalForm.tsx`, schema de sucursales → T07;
  - pantalla `/portal-proveedor/reparto`, `components/portal-proveedor/pedidos/*` → T08;
  - `components/marketplace/*` (carrito, página del proveedor, pedidos), `useMarketplace.ts` → T09;
  - `permisos-rutas.test.ts`, `tipo-comercio-rutas.test.ts`, `errors/types.ts` → los integra el Líder.
- **R1:** la fecha solo sale de `calcularFechaEntrega()`. **R2:** días en hora Argentina (`rangoFechas.ts`), nunca sumando horas a un `Date` UTC. **R3:** nunca del body. **R5:** al aceptar y al facturar, solo para adelante. **R6:** sin zonas, todo igual que hoy (salvo el retiro).
- **D18 (spec 8):** `PedidoB2B.Estado` solo se escribe en `estado.ts`; los cambios de fecha son el hecho `FECHA_ENTREGA`.
- Toda ruta nueva: `getAuthContext({ permission, tipoComercio })`, `handleError`, Zod, casos en `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts` y línea en `docs/API.md` (T11).
- Un solo commit al cerrar la spec, cuando Albano lo pida.

## Tareas

| ID | Tarea | Depende de |
|---|---|---|
| PROV-007-T01 | Esquema y migración | — |
| PROV-007-T02 | Módulo `reparto`: permisos, módulos, ruta y menú | — |
| PROV-007-T03 | `calcularFechaEntrega()` y sus textos | — |
| PROV-007-T04 | Contexto: localidad de entrega, fecha del pedido y corrimiento | T01, T03 |
| PROV-007-T05 | Rutas de reparto | T01, T02, T03 |
| PROV-007-T06 | Pedidos: carrito, envío, interno, forma de entrega, aceptar, facturación, aviso y rutas | T04 |
| PROV-007-T07 | Sucursales: localidad | T01 |
| PROV-007-T08 | Interfaz del proveedor | T05, T06 |
| PROV-007-T09 | Interfaz de la tienda | T06 |
| PROV-007-T10 | E2E: fase 14 y suite completa | T07, T08, T09 |
| PROV-007-T11 | Documentación y cierre | T10 |

Orden: (T01 ∥ T02 ∥ T03) → (T04 ∥ T05 ∥ T07) → T06 → (T08 ∥ T09) → T10 → T11.

### Tarea 1 — Esquema y migración

- **Archivos:** `prisma/schema.prisma`; `prisma/migrations/20261216200000_zonas_reparto/migration.sql` (nueva).
- **Criterios de aceptación:** PD1 y §5.1 con las relaciones de la corrección 1 (`Restrict`): `ZonaReparto` (`DiasReparto Int[]`), `ZonaRepartoLocalidad` (`@@unique([TenantId, LocalidadId])`), `FechaSinReparto` (`@@unique([TenantId, Fecha])`, `@db.Date`), `PerfilProveedor.HorarioCorte`, `DiasPreparacion @default(1)`, `DiasEntregaFueraZona`, `PedidoB2B.FechaEntregaEstimada @db.Date`, `ZonaRepartoId` con su índice, `Sucursal.LocalidadId`. Aditiva. `prisma validate`/`generate` limpios.
- **Pruebas:** `npx prisma validate`; `npx tsc --noEmit`.
- ✅ **Escrita 16/12/2026** (`20261216200000_zonas_reparto`, aditiva: 3 tablas nuevas, 6 columnas, 4 claves foráneas `Restrict`; `validate`, `generate` y `tsc` limpios). Sin claves foráneas a `Tenant` en las tablas nuevas, como dice §5.1. ✅ **Aplicada 16/12/2026** en la base Supabase de prueba, autorizada por Albano; sin drift.

### Tarea 2 — Módulo `reparto`

- **Archivos:** `src/lib/constants/permissions.ts` (+ test), `src/lib/tenant/modulos.ts` (+ test), `src/lib/permissions/routePermissions.ts` (+ test), `src/components/dashboard/Sidebar.tsx` (+ test), `RolForm.test.tsx` si cambian los números.
- **Criterios de aceptación:** D10 y PD7: módulo `reparto` (`page/get/set`, `tipos: ["PROVEEDOR"]`); el proveedor pasa a 20 módulos y 57 claves, la tienda sigue igual. Menú Proveedor → "Reparto" (`/portal-proveedor/reparto`) después de "Pedidos"; `routePermissions` mapea la ruta a `reparto:page`.
- **Pruebas:** los tests de esos archivos.

✅ **Hecha 16/12/2026.** Módulo `reparto` (`REPARTO`, solo `PROVEEDOR`) en `permissions.ts`; `modulos.ts` no se tocó porque lo deriva de las definiciones (proveedor 20 módulos y 57 claves, tienda igual); `routePermissions` mapea `/portal-proveedor/reparto` a `reparto:page`; menú Proveedor → "Reparto" (ícono de camión) después de "Pedidos". Tests ajustados y nuevos en permisos, módulos, rutas, Sidebar y RolForm; vitest (16 archivos, 156 tests), `tsc` y `eslint` limpios.

### Tarea 3 — `calcularFechaEntrega()` y sus textos

- **Archivos:** `src/lib/reparto/fechaEntrega.ts` (nueva), `src/lib/reparto/fechaEntrega.test.ts` (nueva).
- **Criterios de aceptación:** PD2, D4, D5, D6, D11, D13, R2. Función pura con días `AAAA-MM-DD` en hora Argentina, corte estricto, búsqueda de 60 días, retiro sin zonas. Textos: carrito ("Si pedís antes de las 18 h, te llega el viernes 11/12", "Te llega el martes 15/12", fuera de zona aproximada o "consultá con el proveedor", "Listo para retirar en Casa Central desde el martes 15/12"), pedido ("Entrega estimada: viernes 11/12", "Para retirar desde el martes 15/12", aproximada) y página del proveedor (D14).
- **Pruebas:** todos los escenarios de fecha de la spec §6 y la estrategia §7 (antes, en y después del corte; sin corte; preparación 0, 1 y 3; fechas sin reparto seguidas; cruce de semana, mes y año; fuera de zona; hora Argentina frente a UTC; retiro).

✅ **Hecha 16/12/2026.** `fechaEntrega.ts` (función pura en días `AAAA-MM-DD` de hora Argentina; `calcularFechaEntrega`, `textoDia`, `textoCarrito`, `textoPedido`, `textoDiasReparto`, `textoZonaTienda`, `textoCambioFecha`, `esPosterior`) y 78 tests en verde; `tsc` y ESLint limpios.

### Tarea 4 — Contexto

- **Archivos:** `src/lib/reparto/contexto.ts` (nueva, + test).
- **Criterios de aceptación:** PD3 y PD4: `localidadDeEntrega`, `fechaParaPedido` (lee zonas activas, perfil y fechas sin reparto del proveedor) y `correrFechaSiHaceFalta` (solo para adelante, hecho `FECHA_ENTREGA` con "Del viernes 11/12 al martes 15/12"). Sin zonas devuelve lo mismo que hoy (sin fecha), salvo retiro.
- **Pruebas:** unitarios con Prisma mockeado.

✅ **Hecha 16/12/2026.** `contexto.ts` (`localidadDeEntrega`, `datosDeReparto`, `fechaParaPedido`, `fechaDeDb`/`fechaADb`, `correrFechaSiHaceFalta`) y 30 tests con Prisma mockeado en verde; `tsc` y ESLint limpios. `correrFechaSiHaceFalta` devuelve en `nueva` la fecha con la que queda el pedido; con `soloAdelante=false` también corrige la zona si cambió sin que cambie el día (sin ensuciar el historial).

### Tarea 5 — Rutas de reparto

- **Archivos:** `src/app/api/portal-proveedor/reparto/{zonas,configuracion,vista-previa}/route.ts` (nuevas, + tests), `src/lib/validations/reparto.schema.ts` (nueva, + test).
- **Criterios de aceptación:** PD5 completo: 409 con "Quilmes ya está en la zona Centro", baja que libera localidades, borrado definitivo con `ejecutarBorradoFisico`, configuración con fechas sin reparto, vista previa; permisos y tipo de comercio.

✅ **Hecha 16/12/2026.** `reparto.schema.ts` (Zod `.strict()`), `/reparto/zonas` (GET paginado, `?Id=`, `?localidades=ocupadas`; POST, PATCH y DELETE con baja que libera localidades, reactivación sin localidades y borrado permanente con `ejecutarBorradoFisico`; 409 "Quilmes ya está en la zona Centro" con control previo y P2002 traducido), `/reparto/configuracion` (GET y PUT; sin perfil, 409) y `/reparto/vista-previa` (con `calcularFechaEntrega()`, texto del carrito y frase de D9; lectura de datos local, a unificar con `datosDeReparto` de T04). Tests de rutas y del schema en verde; `tsc` y ESLint limpios. Faltan, a cargo del Líder, los casos de `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts`.

### Tarea 6 — Pedidos

- **Archivos:** `src/lib/pedidos/carrito.ts`, `crearPedido.ts`, `facturarPedido.ts` (+ tests), `src/lib/validations/pedido.schema.ts`, rutas `marketplace/carrito/validar`, `marketplace/pedidos`, `marketplace/proveedores/[id]`, `portal-proveedor/pedidos`, `cron/reservas-pedidos` (+ tests).
- **Criterios de aceptación:** PD4, PD6, D7, D8, D11, D12, D14 y la corrección 2: fecha en el carrito; fecha y zona guardadas al enviar y en el interno; recálculo al cambiar la forma de entrega, al aceptar y al facturar (los dos últimos solo para adelante); aviso de facturado con el día; rutas que devuelven fecha, zona y texto; filtro por zona en la bandeja; "Reparte en tu zona" en la página del proveedor. Sin zonas, igual que hoy (R6).

✅ **Hecha 16/12/2026.** Todo sale de `fechaParaPedido()` y `correrFechaSiHaceFalta()` (R1, R3). `validarCarrito()` suma `entrega: { fecha, tipo, texto, zonaNombre }` (el validar recibe ahora `sucursalEntregaId` y `formaEntrega` opcionales, validados contra la tienda; sin zonas, `tipo: "SIN_ZONAS"` y `texto: null`). `enviarPedido()` y `crearPedidoInterno()` guardan `FechaEntregaEstimada` y `ZonaRepartoId` dentro de su transacción (también en revisión); `cambiarFormaEntrega()` recalcula en cualquier sentido y `aceptarPedido()` y `alConfirmar` solo para adelante, con el hecho `FECHA_ENTREGA`. El aviso de facturado dice el día (`textoAvisoFactura` con `fechaEntrega` y `fechaCambio`; `huboCorrimientoAlFacturar()` lo deduce del historial: un `FECHA_ENTREGA` posterior al último `FACTURAR`). Las rutas de pedidos de ambos lados devuelven `entrega: { fecha, zonaId, zonaNombre, texto }` (helper nuevo `src/lib/pedidos/entrega.ts`); la bandeja suma `?zonaId=` y `?sortBy=fechaEntrega&sortOrder=`; `GET /api/marketplace/proveedores/[id]` suma `repartoEnTuZona`. Tests nuevos y ajustados en carrito, crearPedido, facturarPedido, las cuatro rutas y los esquemas; los de componentes de marketplace y portal-proveedor pasan sin cambios; `tsc` y ESLint limpios.

### Tarea 7 — Sucursales

- **Archivos:** `src/app/api/sucursales/route.ts` (+ test), su schema, `src/components/sucursales/SucursalForm.tsx` (+ test).
- **Criterios de aceptación:** `localidadId` opcional, validado contra el catálogo; campo "Localidad" con `SelectorLocalidad` y la ayuda "Tus proveedores la usan para calcular cuándo te entregan".

✅ **Hecha 16/12/2026.** `localidadId` opcional (número positivo, `null` la quita, ausente no la toca) en `POST /api/sucursales` y `PATCH /api/sucursales/[id]`, validado contra el catálogo global (`Localidad.EstaEliminado = false`, sin `TenantId`) con 400 "La localidad no existe"; GET (lista y detalle), POST y PATCH devuelven `localidadId` y `localidad` (`id`, `nombre`, `departamento`, `provincia`). Helper nuevo `src/lib/sucursal/localidad.ts`. `SucursalForm` suma "Localidad" (opcional) con `SelectorLocalidad`, la ayuda, la localidad actual con "Quitar localidad", y manda `localidadId` solo si cambió al editar; la tabla de `/sucursales` la muestra bajo la dirección. 152 tests en verde en `api/sucursales`, `components/sucursales` y la página; `tsc` y ESLint limpios.

### Tarea 8 — Interfaz del proveedor

- **Archivos:** `src/app/(dashboard)/portal-proveedor/reparto/` (nueva), componentes nuevos en `src/components/portal-proveedor/reparto/`, `src/components/portal-proveedor/pedidos/*` (+ tests).
- **Criterios de aceptación:** PD8 (proveedor): pestañas "Zonas" y "Configuración" con la vista previa y el aviso de D13; bandeja con "Entrega estimada", "Zona" y filtro por zona; detalle con la fecha.

✅ **Hecha 16/12/2026.** `/portal-proveedor/reparto` (`page.tsx` + `RepartoTabs`) con "Zonas" (`ZonasCRUD` con `GenericCrud`: nombre, días como chips, localidades; baja con confirmación que avisa cuántas se liberan, reactivación con aviso "cargá sus localidades", borrado definitivo por acción masiva; `ZonaForm` con días, `SelectorLocalidades` con buscador y las ocupadas marcadas "En la zona X" y deshabilitadas, y los 409 de la API dentro del modal) y "Configuración" (corte, preparación, fuera de zona, fechas sin reparto, aviso D13, aviso y bloqueo sin perfil, PUT y `VistaPreviaReparto` con localidad, forma de entrega y momento). Hooks en `useReparto.ts`. Bandeja: columnas "Entrega estimada" (sin el prefijo) y "Zona", filtro por zona (solo si hay zonas legibles) y orden por fecha de entrega con `sortBy`/`sortOrder` del servidor (no por columna, porque `GenericTable` ordena solo la página); detalle: la fecha bajo el número y la zona en "Entrega". Tests nuevos y ajustados; vitest (31 archivos, 276 tests), `tsc` y ESLint limpios.

### Tarea 9 — Interfaz de la tienda

- **Archivos:** `src/components/marketplace/**` (carrito, `PaginaProveedor.tsx`, pedidos) y `src/hooks/useMarketplace.ts` (+ tests).
- **Criterios de aceptación:** PD8 (tienda): texto del carrito por proveedor, "Reparte en tu zona" (D14), fecha en Mis pedidos y en el detalle.

✅ **Hecha 16/12/2026.** `useValidarCarrito()` recibe la sucursal de entrega y la forma de entrega elegidas y las incluye en la queryKey (al cambiarlas se recalcula la fecha); el body del validar suma `sucursalEntregaId` solo si la tienda eligió una y `formaEntrega: "RETIRO"` solo con retiro (sin elegir, el body queda igual que antes). `SeccionCarrito` muestra `entrega.texto` debajo del total con ícono de camión (tienda para retiro), solo si no es `null`. `PaginaProveedor` muestra `repartoEnTuZona` bajo la localidad. "Mis pedidos" suma el texto de entrega en la columna "Entrega" y en las tarjetas; el detalle lo muestra en la cabecera. Tipos `EntregaCarritoDto` y `EntregaPedidoDto` en `useMarketplace.ts` (campos opcionales) y fixtures con `entrega` sin fecha. Tests nuevos en carrito, página del proveedor, Mis pedidos y detalle; `vitest` de `components/marketplace`, `hooks` y `compras` (38 archivos, 318 tests), `tsc` y ESLint limpios.

### Tarea 10 — E2E: fase 14 y suite completa

- **Archivos:** `e2e/journey/13-portal-proveedores.spec.ts`.
- **Criterios de aceptación:** D15. Fase 14 en verde dos veces y la suite completa en verde.

✅ **Hecha 17/12/2026.** Fase 14 37/37 dos veces seguidas (13,3 y 13,1 min); suite completa 🟢 230 pasaron, 1 salteado, 0 fallaron (55,0 min).

### Tarea 11 — Documentación y cierre

- **Archivos:** documento del portal o `docs/modules/reparto.md`, `docs/modules/pedidos-b2b.md`, `docs/modules/sucursales.md`, `docs/API.md`, `docs/CHANGELOG.md`, `docs/ROADMAP.md`, `docs/ESTADO_ACTUAL.md`, `docs/TESTING.md`; spec, plan, task y mapa cerrados.

✅ **Hecha 17/12/2026.** Módulo nuevo `docs/modules/reparto.md` (en `docs/modules/README.md` y `docs/README.md`); actualizados `pedidos-b2b.md` (sección 11: fecha y zona del pedido, aviso con el día, filtro y orden por zona y fecha), `sucursales.md` (localidad opcional), `portal-proveedor.md` y `permisos.md` (módulo `reparto`; proveedor con 20 módulos y 57 claves); `docs/API.md` con las 3 rutas de `/api/portal-proveedor/reparto/` y los cambios en carrito, pedidos, página del proveedor y sucursales (recontadas: 130 rutas y 220 operaciones); `CHANGELOG` (17/12/2026), `ROADMAP` (spec 10 tachada, sigue el paso 10 y "Retoques de SPEC-PROV-007"), `ESTADO_ACTUAL` y `TESTING`; spec 1.3.3, plan y mapa cerrados. Los números de la fase 14 y de la suite completa los completa el Líder al terminar T10.
