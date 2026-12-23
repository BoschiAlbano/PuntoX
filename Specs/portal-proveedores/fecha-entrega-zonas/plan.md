# SPEC-PROV-007 — Plan de implementación

> **Estado (17/12/2026):** ✅ **plan APROBADO por Albano el 16/12/2026**, con PQ1 a PQ4 como se propusieron (D12 a D15 de la spec 1.3.2), **ejecutado y cerrado el 17/12/2026** (spec 1.3.3). Las [tareas](task.md) están hechas; la documentación está en [reparto.md](../../../docs/modules/reparto.md).
>
> El plan parte del código de `master` en `8d88946`, que ya integra hasta SPEC-PROV-006 (pedido a venta), relevado el 16/12/2026. No hay clientes reales: todo corre en DEV y en la base de prueba.

**Objetivo:** que el proveedor cargue una vez sus zonas de reparto, su horario de corte, sus días de preparación y sus fechas sin reparto, y que la tienda vea en el carrito, antes de enviar, cuándo le llega el pedido ("Si pedís antes de las 18 h, te llega el viernes 11/12"). El pedido guarda la fecha y la zona; al facturar la fecha solo se corre para adelante y el aviso de facturado la incluye.

**Arquitectura:**

- **Cálculo (puro):** `src/lib/reparto/fechaEntrega.ts` con `calcularFechaEntrega()` (D4, D5, D11) y los textos. No toca la base.
- **Datos del cálculo:** `src/lib/reparto/contexto.ts` lee zonas, perfil, fechas sin reparto y la localidad de entrega (D3) y llama al cálculo. Lo usan el carrito, el envío, el pedido interno, el cambio de forma de entrega, la facturación y la vista previa (R1).
- **Rutas:** `/api/portal-proveedor/reparto/{zonas,configuracion,vista-previa}` nuevas; el carrito, los pedidos, la facturación y `/api/sucursales` suman campos.

**Stack:** Next.js App Router, TypeScript, Prisma/PostgreSQL, Zod, TanStack Query, Zustand, HeroUI/Tailwind, Vitest y Playwright.

**Spec:** [spec.md](spec.md) v1.3.1: D1 a D11, R1 a R8 y 16 escenarios.

## Restricciones globales

- **R1:** un solo cálculo (`calcularFechaEntrega()`), con tests de hora Argentina (R2).
- **R3:** la fecha del pedido se calcula en el servidor; nunca se toma del body.
- **R5:** al facturar, la fecha solo se corre para adelante.
- **R6:** un proveedor sin zonas queda exactamente como hoy (salvo el retiro, D11). Lo cubren tests de caracterización del carrito, el envío y el aviso.
- **D18 (spec 8):** el estado del pedido solo lo cambia `transicionarPedido()`; los cambios de fecha son hechos (`FECHA_ENTREGA`) con `registrarEventoPedido()`.
- **Rutas:** `getAuthContext({ permission, tipoComercio })` y `handleError`; el tenant sale de la sesión; los ids del body (localidades, sucursales) se validan.
- **Migración:** solo con autorización explícita de Albano, en la base de prueba. Después se reinicia `next dev`.
- **Cierre:** un solo commit al cerrar la spec, cuando Albano lo pida. Suite E2E completa al cerrar (toca el schema, sucursales y el carrito).

## Punto de partida (código en `8d88946`)

| Tema | Hoy |
|---|---|
| **Localidades** | `Persona.LocalidadId` obligatorio (`Localidad → Departamento → Provincia`). `GET /api/localidades?q=&departamentoId=` y el componente `SelectorLocalidad.tsx` (marketplace) ya existen. |
| **Sucursal** | Sin localidad (solo `Direccion` en texto). Formulario `src/components/sucursales/SucursalForm.tsx`, ruta `/api/sucursales`. |
| **Carrito (spec 8)** | `validarCarrito()` en `src/lib/pedidos/carrito.ts:815`; el contexto de la tienda (`contextoTienda`, `:308`) trae el vínculo con su `SucursalEntregaId`; el envío (`enviarPedidoSchema`) recibe `sucursalEntregaId` y `formaEntrega`. |
| **Pedido** | `enviarPedido()` (`crearPedido.ts:290`), `crearPedidoInterno()` (`:443`), `aceptarPedido()` (`:608`), `cambiarFormaEntrega()` (`:817`). `AccionPedidoB2B.FECHA_ENTREGA` ya existe, es un hecho (`ACCIONES_HECHO`) y la tienda lo ve en su línea de tiempo. |
| **Facturación (spec 9)** | `alConfirmar` de `facturarPedido.ts` pasa el pedido a `FACTURADO`; `avisarFactura()` arma el aviso con `textoAvisoFactura()` (`facturarPedido.ts:79`), que hoy dice "Te avisamos el día de entrega" o "Listo para retirar en X", esperando esta spec. El mismo texto sale en "Compartir aviso" y en la tarea diaria. |
| **Módulos** | No existe `reparto` en `permissions.ts` ni en `modulos.ts` (el proveedor tiene hoy 19 módulos y 54 claves). `tipo-comercio-rutas.test.ts` y `permisos-rutas.test.ts` existen. |
| **Fechas** | `rangoFechas.ts`: `fechaArgentina`, `sumarDias`, `parseFechaHasta`, `rangoDiaArgentina`. No hay feriados en el código. |

## Correcciones a la spec (a publicar como 1.3.2 al aprobar)

1. **Relaciones que faltan en §5.1:** `ZonaReparto` ↔ `ZonaRepartoLocalidad` ↔ `Localidad`, `PedidoB2B.ZonaRepartoId` → `ZonaReparto` y `Sucursal.LocalidadId` → `Localidad`, todas `Restrict`. Así el borrado definitivo de una zona usada por pedidos responde 409 con `ejecutarBorradoFisico` (AGENTS.md), y la baja lógica la deja como está la spec (libera sus localidades).
2. **Texto del aviso de facturado (spec 9, D17):** esta spec reemplaza "Te avisamos el día de entrega" por "Llega el martes 15/12" y "Listo para retirar en Casa Central" por "Listo para retirar en Casa Central desde el martes 15/12" (spec 9, D10). Sin fecha (proveedor sin zonas o fuera de zona sin días) queda "Te avisamos el día de entrega". Si al facturar se corrió: "Cambió la fecha de entrega: ahora llega el jueves 17/12" (D8). Cambian `textoAvisoFactura()`, su uso en "Compartir aviso" y la tarea diaria.
3. **Fuera de zona con fecha aproximada:** se guarda en `FechaEntregaEstimada` con `ZonaRepartoId` vacío; las pantallas muestran "aproximada" cuando el pedido es de reparto sin zona. No hace falta otro campo.

## Decisiones de Albano (16/12/2026)

- **PQ1 — Pedido aceptado después de la revisión.** ✅ Aprobada como se propuso. La spec recalcula al enviar y al facturar (D8), pero no al **aceptar** un pedido que estuvo en revisión: si se acepta dos días después, la fecha guardada al enviar puede haber quedado en el pasado. **Propuesta:** al aceptar también se recalcula, **solo para adelante** (R5), con el hecho `FECHA_ENTREGA` en el historial y sin notificación aparte (la tienda ya recibe "aceptado" y verá la fecha nueva en Mis pedidos).
- **PQ2 — Proveedor sin zonas pero con "días fuera de zona".** ✅ Aprobada como se propuso. D6 dice que sin zonas no se muestra fecha. **Propuesta:** se respeta D6: sin zonas, los días fuera de zona no se usan, y la pantalla de configuración lo avisa ("Cargá al menos una zona para que tus clientes vean la fecha"). El retiro sí tiene fecha siempre (D11).
- **PQ3 — "Reparte en tu zona" en la página del proveedor (D7).** ✅ Aprobada como se propuso. La tienda ve los días de **su** zona. **Propuesta:** la localidad sale de la sucursal de entrega del vínculo (o del cliente, D3) y el texto es "Reparte en tu zona: martes y viernes · Corte 18 h"; fuera de zona, "Tu localidad está fuera de sus zonas de reparto"; sin zonas, nada.
- **PQ4 — E2E (fase 14).** ✅ Aprobada como se propuso. **Propuesta:** un paso nuevo crea una zona en el proveedor E2E con la localidad de la tienda E2E, fija el corte y la preparación, verifica el texto del carrito (antes o después del corte según la hora real, calculando lo esperado con la misma función) y que el pedido enviado guarda fecha y zona; al final borra la zona y restaura la configuración, para que el resto de la fase siga "sin zonas" (D6). El retiro se verifica con su texto "Listo para retirar en … desde …".

## Decisiones de implementación

- **PD1 — Schema (§5.1 + corrección 1):** `ZonaReparto` (con `DiasReparto Int[]`, 1 = lunes … 7 = domingo), `ZonaRepartoLocalidad` (`@@unique([TenantId, LocalidadId])`), `FechaSinReparto` (`@@unique([TenantId, Fecha])`, `@db.Date`), `PerfilProveedor.HorarioCorte`, `DiasPreparacion @default(1)`, `DiasEntregaFueraZona`, `PedidoB2B.FechaEntregaEstimada @db.Date`, `ZonaRepartoId` (con índice `[ProveedorTenantId, ZonaRepartoId, FechaEntregaEstimada]`) y `Sucursal.LocalidadId`. Migración `…_zonas_reparto`, aditiva.
- **PD2 — `calcularFechaEntrega()` (D4, D5, D11, R2):** recibe `{ ahora, localidadId, formaEntrega, zonas, perfil, fechasSinReparto }` y devuelve `{ fecha: "AAAA-MM-DD" | null, zonaId, tipo: "ZONA" | "FUERA_DE_ZONA" | "SIN_FECHA" | "RETIRO" | "SIN_ZONAS", corte, diasReparto }`. Trabaja con días calendario en hora Argentina (strings `AAAA-MM-DD`, nunca sumando horas a un `Date`); el corte es estricto (a las 18:00 ya es después); busca hasta 60 días. Funciones de texto: `textoCarrito()`, `textoFecha()` ("viernes 11/12"), `textoPedido()` ("Entrega estimada: viernes 11/12", "Para retirar desde …", "… (aproximada)").
- **PD3 — Localidad de entrega (D3):** `localidadDeEntrega(db, { sucursalEntregaId, personaClienteId })`: la de la sucursal de entrega si la tiene; si no, la del cliente en el proveedor. Lectura cross-tenant de la sucursal de la tienda solo por el id que ya trae el vínculo o el pedido.
- **PD4 — Contexto y escritura (R1, R3, R5):** `src/lib/reparto/contexto.ts` con `fechaParaPedido(db, { proveedorTenantId, sucursalEntregaId, personaClienteId, formaEntrega, ahora })` y `correrFechaSiHaceFalta(tx, { pedido, ahora, usuarioId })` (solo para adelante, con el hecho `FECHA_ENTREGA` y su detalle "Del viernes 11/12 al martes 15/12"). Se usa en:
  - `validarCarrito()` (D7): suma `entrega: { fecha, texto, tipo, zona }` por proveedor, según la sucursal de entrega y la forma de entrega elegidas;
  - `enviarPedido()` y `crearPedidoInterno()`: guardan `FechaEntregaEstimada` y `ZonaRepartoId` (D8);
  - `cambiarFormaEntrega()` (D11): recalcula sin restricción de sentido (cambia el tipo de entrega) y registra `FECHA_ENTREGA`;
  - `aceptarPedido()` (si PQ1 se aprueba) y `alConfirmar` de la facturación: solo para adelante (R5); el aviso de facturado usa la fecha final y, si se corrió, el texto de D8.
- **PD5 — Rutas nuevas (§5.2):**
  - `/api/portal-proveedor/reparto/zonas`: GET paginado con `?q=` (zona o localidad), `?Id=`; POST/PATCH con `{ nombre, diasReparto, localidadIds }`; 409 "Quilmes ya está en la zona Centro" (controlado antes y garantizado por el índice único, P2002 traducido); DELETE `?Id=` alterna la baja (al desactivar borra sus localidades); `&permanente=true` con `ejecutarBorradoFisico`.
  - `/api/portal-proveedor/reparto/configuracion`: GET y PUT de corte (`HH:mm`), preparación (0–30), días fuera de zona (vacío o 1–60) y fechas sin reparto (reemplaza la lista; sin fechas repetidas).
  - `/api/portal-proveedor/reparto/vista-previa?localidadId=&momento=&formaEntrega=`: el resultado de PD2 con el texto.
  - Permisos `reparto:get` / `reparto:set`, `tipoComercio: "PROVEEDOR"`; casos en `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts`.
- **PD6 — Rutas existentes:** `carrito/validar` (D7), `marketplace/pedidos` y `portal-proveedor/pedidos` (fecha, zona y texto; la bandeja suma filtro `?zonaId=` y orden por fecha), `/api/marketplace/proveedores/[id]` (página del proveedor, PQ3), `/api/sucursales` (`localidadId` opcional, validado contra el catálogo).
- **PD7 — Módulo `reparto` (D10):** `permissions.ts`, `modulos.ts` (`tipos: ["PROVEEDOR"]`; el proveedor pasa a 20 módulos y 57 claves), `routePermissions.ts` (`/portal-proveedor/reparto`) y menú Proveedor → "Reparto" después de "Pedidos".
- **PD8 — Interfaz (§5.4):**
  - **Proveedor:** `/portal-proveedor/reparto` con pestañas "Zonas" (`GenericCrud`: nombre, días como chips, cantidad de localidades; modal con días y localidades con buscador, las que ya están en otra zona marcadas y deshabilitadas) y "Configuración" (corte, preparación, días fuera de zona, fechas sin reparto con motivo y la vista previa con localidad y momento). Bandeja: columnas "Entrega estimada" y "Zona" y filtro por zona; detalle: la fecha con su texto.
  - **Tienda:** carrito (texto debajo del total de cada proveedor), página del proveedor (PQ3), Mis pedidos y detalle ("Entrega estimada: viernes 11/12", "Para retirar desde …").
  - **Sucursales:** campo "Localidad" opcional con `SelectorLocalidad` y la ayuda "Tus proveedores la usan para calcular cuándo te entregan".

## Tareas (resumen; el detalle va en task.md al aprobar)

| # | Tarea | Depende de |
|---|---|---|
| T01 | Schema (PD1) y migración `…_zonas_reparto`. La aplica el líder, con autorización. | — |
| T02 | Módulo `reparto`: permisos, módulos, ruta y menú (PD7). | — |
| T03 | `fechaEntrega.ts` puro y sus textos (PD2), con tests de hora Argentina. | — |
| T04 | `contexto.ts`: localidad de entrega, fecha para el pedido y corrimiento (PD3, PD4). | T01, T03 |
| T05 | Rutas de reparto: zonas, configuración y vista previa (PD5). | T01, T02, T03 |
| T06 | Pedidos: carrito, envío, interno, forma de entrega, aceptar (PQ1), facturación y aviso (PD4, PD6), y rutas de pedidos de ambos lados. | T04 |
| T07 | Sucursales: `localidadId` en la API y el formulario (PD6, PD8). | T01 |
| T08 | Interfaz del proveedor: pantalla de reparto, bandeja y detalle (PD8). | T05, T06 |
| T09 | Interfaz de la tienda: carrito, página del proveedor y Mis pedidos (PD8, PQ3). | T06 |
| T10 | E2E: fase 14 (PQ4) y suite completa. | T07, T08, T09 |
| T11 | Documentación. | T10 |

**Qué puede ir en paralelo:** T01, T02 y T03 entre sí; T04, T05 y T07; T08 y T09.

## Verificación al cerrar

- `npx vitest run` completo, `npx tsc --noEmit`, `npx eslint src --quiet` y `git diff --check`.
- Fase 14 en verde dos veces y la suite E2E completa.
