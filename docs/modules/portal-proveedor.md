# Módulo: el proveedor como tipo de comercio

**Actualizado:** 17 de diciembre de 2026 (menú "Reparto" y módulo `reparto`, por SPEC-PROV-007; "Días de vigencia de la reserva" en el perfil, por SPEC-PROV-006; antes, sección "Pedidos" del perfil, depósito en uso y menú "Pedidos", por SPEC-PROV-005)

PuntoX tiene dos tipos de comercio: la **tienda** (lo de siempre) y el **proveedor** (distribuidora, mayorista o fabricante). El proveedor usa la misma aplicación que una tienda, con todos sus módulos, y suma los suyos. Esta spec ([SPEC-PROV-002](../../Specs/portal-proveedores/tenant-proveedor/spec.md), cerrada el 14/12/2026) arma la base, sin funciones de negocio nuevas: el tipo, el Plan Proveedor, un único lugar que dice qué tiene cada tipo y el perfil comercial básico. Las pantallas del proveedor (vínculos, publicaciones, pedidos…) las suman las specs siguientes del [Portal de Proveedores](../../Specs/portal-proveedores/README.md).

> **Para una tienda no cambia nada:** el menú, las pantallas, el onboarding de 5 pasos, el editor de roles y la API son los de antes (regla R8, cubierta con tests y con las fases 2 y 10 del E2E).

---

## 1. Reglas de negocio

1. **El tipo se elige al alta y no cambia** (`Tenant.Tipo`, R1). Ningún endpoint, acción ni pantalla lo modifica. Todos los comercios que existían antes quedaron como `TIENDA`.
2. **Solo el superadmin da de alta comercios** (no hay registro público). Si es proveedor, el alta crea también su perfil comercial con "Casa Central" como depósito de pedidos, en la misma transacción.
3. **El plan tiene que ser del tipo del comercio o no tener tipo** (R4): en el alta y en cada cambio de plan; si no, 400 "Ese plan es para proveedores" o "Ese plan es para tiendas". Un plan sin tipo (el Ilimitado de uso interno, por ejemplo) sirve para los dos. Tampoco se puede marcar un plan solo para un tipo mientras lo usan comercios del otro: 409 "Este plan lo usan tiendas: no se puede marcar solo para proveedores" (o "Este plan lo usan proveedores: no se puede marcar solo para tiendas"); pasarlo a "Ambos" siempre se puede.
4. **Un solo lugar pregunta por el tipo** (R2): en el servidor, `getAuthContext`; en el frontend, `src/lib/tenant/modulos.ts`. El resto del código recibe la respuesta ("¿esta ruta es para este tipo?") y nunca compara `tipo === "PROVEEDOR"`.
5. **La seguridad está en la API** (R3): el menú y `ProtectRoute` solo ocultan. Toda ruta de `/api/portal-proveedor/*` pide `tipoComercio: "PROVEEDOR"` y toda ruta de `/api/marketplace/*` pide `"TIENDA"`; un test recorre las carpetas y falla si falta.
6. **El tipo no se saltea con el superadmin:** si su sesión está en una tienda, `/api/portal-proveedor/*` también le responde 403 "Esta función es solo para proveedores". No es un permiso, es lo que el comercio es. Las rutas `/api/admin/*` no piden tipo.
7. **Permisos coherentes con el tipo** (R5): el rol de un comercio solo guarda claves de módulos de su tipo. `POST` y `PATCH /api/roles` responden 400 si llega una clave de un módulo de otro tipo, y el rol no cambia. Las claves que no existen se siguen descartando en silencio, como siempre. Desde SPEC-PROV-003, SPEC-PROV-004, SPEC-PROV-005 y SPEC-PROV-007, `vinculos`, `publicaciones`, `pedidos_b2b` y `reparto` son solo de proveedores y `marketplace` solo de tiendas; los otros 16 sirven a los dos.
8. **Perfil comercial:** descripción (hasta 1.000 caracteres) y depósito de pedidos. **No repite** lo que ya está en `Configuracion` (razón social, nombre de fantasía, CUIT, logo, dirección y contacto): la pantalla los muestra de solo lectura con un enlace a Configuración.
9. **El depósito de pedidos tiene que ser una sucursal activa del mismo comercio** (R6): existente, no eliminada, activa y del comercio de la sesión. Si no, 400 "La sucursal elegida no existe o no está activa en este comercio" (el mismo mensaje para los cuatro casos, para no revelar si el id existe en otro comercio) y el perfil no cambia. **Depósito en uso** ([SPEC-PROV-005](../../Specs/portal-proveedores/pedidos-b2b-reserva/spec.md), D16, `STOCK-12`; cierra esta R6): el depósito no se cambia mientras tenga pedidos abiertos (cualquier estado salvo `CANCELADO` y `RECHAZADO`): 400 "Hay 3 pedidos sin entregar en Casa Central: terminalos antes de cambiar el depósito". Volver a guardar el mismo depósito no cuenta. La sucursal que es el depósito tampoco se desactiva ni se da de baja en Sucursales: "Es el depósito de pedidos: cambialo antes en el perfil". Una sola función, `depositoEnUso()` (`src/lib/proveedor/depositoEnUso.ts`). Ver [pedidos-b2b.md](pedidos-b2b.md).
10. **Configuración de pedidos** (SPEC-PROV-005, D5, D6, D7, D17): monto mínimo del pedido (con IVA y sin percepciones; 0 = sin mínimo), condiciones de pago que acepta (contra entrega, por defecto sí; anticipado, por defecto no), días de tolerancia de deuda vencida (0 a 365, por defecto 0), "Revisar todos los pedidos" (apagado) y "Los clientes pueden retirar en el local" (apagado). Desde SPEC-PROV-006 (D11): **"Días de vigencia de la reserva"** (`DiasVigenciaReserva`, entero de 0 a 30, por defecto 3; 0 = la reserva no vence; ver [pedidos-b2b.md](pedidos-b2b.md#105-vencimiento-de-la-reserva-d11-a-d13)). `UltimoNumeroPedido` no se edita: lo mueve solo el envío de pedidos.
11. **Solo el administrador (o el superadmin) del comercio ve y edita el perfil** (D9). No hay permiso de módulo nuevo: el empleado recibe 403 en la API y no ve la pantalla ni el menú.
12. **Multi-tenant:** el perfil se lee y se guarda con el `tenantId` de la sesión (R7). El body es estricto (`.strict()`): un `tenantId` de más se rechaza.

## 2. Cómo se da de alta un proveedor

1. Entrar como superadmin a `/admin/planes` y **cargar el Plan Proveedor** si todavía no existe: "Nuevo plan", campo **Para = Proveedores**, los límites del Plan Pro (sin límites) y ARCA incluido. El precio lo define el negocio. El plan no va en el seed: se carga como cualquier otro. Ver [saas-planes.md](saas-planes.md#8-planes-por-tipo-de-comercio-spec-prov-002).
2. Ir a `/admin/tenants/new`. Elegir **Tipo de comercio = Proveedor** (la opción por defecto es Tienda): la lista de planes se filtra y solo ofrece los del tipo o sin tipo. Si se cambia el tipo con un plan ya elegido que no corresponde, el plan se limpia.
3. Completar los datos y dar de alta (por invitación al dueño, por defecto). El comercio queda con `Tipo = PROVEEDOR` y su perfil con "Casa Central" como depósito.
4. El administrador entra, completa el onboarding (el proveedor suma el paso **Perfil comercial**, después de "Perfil de Negocio") y ve el menú de una tienda más la sección **Proveedor**.

En el listado `/admin/tenants` hay una columna **Tipo** y un filtro "Todos los tipos / Tiendas / Proveedores"; en la ficha `/admin/tenants/[id]` el tipo se ve pero no se edita, y el selector de plan solo ofrece los del tipo del comercio o sin tipo.

## 3. Datos (Prisma)

Migración `20261214120000_tenant_proveedor` (aditiva, sin backfill; aplicada solo en la base de prueba el 14/12/2026 con autorización de Albano: los 7 comercios quedaron `TIENDA`, los 4 planes con `TipoComercio` nulo y 0 perfiles).

| Modelo | Campos nuevos |
|---|---|
| `enum TipoTenant` | `TIENDA`, `PROVEEDOR` |
| `Tenant` | `Tipo TipoTenant @default(TIENDA)`; relación `PerfilProveedor?` |
| `PlanSaaS` | `TipoComercio TipoTenant?` (nulo = para los dos tipos) |
| `PerfilProveedor` | `TenantId` (PK, 1:1 con `Tenant`), `Descripcion VarChar(1000)?`, `DepositoPedidosId` (FK a `Sucursal`), `FechaActualizacion`. Ambas FK con `RESTRICT`; sin índice en `DepositoPedidosId` (se consulta por `TenantId`). Desde SPEC-PROV-005 (migración `20261216120000_pedidos_b2b`): `MontoMinimoPedido`, `AceptaContraEntrega`, `AceptaAnticipado`, `DiasToleranciaDeudaVencida`, `RevisarTodosLosPedidos`, `PermiteRetiro` y `UltimoNumeroPedido`. Desde SPEC-PROV-006 (migración `20261216140000_pedidos_venta`): `DiasVigenciaReserva` (3). Desde SPEC-PROV-007 (migración `20261216200000_zonas_reparto`): `HorarioCorte` (`HH:mm`, vacío = sin corte), `DiasPreparacion` (1) y `DiasEntregaFueraZona` (vacío = no se estima); se editan en `/portal-proveedor/reparto` ([reparto.md](reparto.md)), no en el perfil |

`Tipo` llega al frontend sin cambios de código: `/api/auth/me` ya devuelve el tenant completo y queda en `useUserStore.tenant.Tipo`.

## 4. API

Detalle y permisos en [API.md](../API.md#portal-del-proveedor-apiportal-proveedor).

| Ruta | Métodos | Acceso | Qué hace |
|---|---|---|---|
| `/api/portal-proveedor/perfil` | GET · PATCH | Comercio `PROVEEDOR`; ADMINISTRADOR o SUPERADMIN | `GET` devuelve `{ perfil, comercio, sucursales }`; `PATCH { descripcion?, depositoPedidosId?, montoMinimoPedido?, aceptaContraEntrega?, aceptaAnticipado?, diasToleranciaDeudaVencida?, revisarTodosLosPedidos?, permiteRetiro?, diasVigenciaReserva? }` guarda lo que llega y responde `{ perfil }` |
| `/api/admin/tenants` | GET · PATCH · DELETE | Superadmin | `GET` suma `tipo` y el filtro `?tipo=TIENDA\|PROVEEDOR` (en el `where`, antes de paginar: el total cuenta bien; otro valor, 400); `PATCH changePlan` rechaza un plan de otro tipo (400) y ninguna acción cambia el tipo |
| `/api/admin/tenants/[id]` | GET | Superadmin | Suma `tipo` |
| `/api/admin/planes` | GET · POST · PATCH · DELETE | Superadmin | Suma `TipoComercio`; `GET ?tipo=` devuelve los del tipo o sin tipo; `PATCH` responde 409 si el plan queda solo para un tipo y lo usan comercios del otro |
| `/api/roles` | GET · POST · PATCH · DELETE | `empleados:get` / `empleados:set` | `POST` y `PATCH` responden 400 si una clave es de un módulo de otro tipo |
| `registerTenant` (acción de servidor) | — | Superadmin | Recibe `tipo` (por defecto `TIENDA`); valida que el plan exista y sea del tipo o sin tipo, antes de crear la cuenta de Auth y de nuevo dentro de la transacción |

**Respuesta de `GET /api/portal-proveedor/perfil`:**
- `perfil`: `descripcion`, `depositoPedidosId`, `depositoPedidosNombre` (el nombre del depósito aunque después se haya desactivado), `fechaActualizacion` y, desde SPEC-PROV-005, `montoMinimoPedido`, `aceptaContraEntrega`, `aceptaAnticipado`, `diasToleranciaDeudaVencida`, `revisarTodosLosPedidos` y `permiteRetiro` (con sus valores por defecto si no hay perfil), y desde SPEC-PROV-006 `diasVigenciaReserva`. Un proveedor sin perfil (que no debería existir) recibe todo en `null`.
- `comercio`: `razonSocial`, `nombreFantasia`, `cuit`, `logo`, `direccion`, `telefono`, `celular`, `email` (de `Configuracion`; `null` si todavía no la cargó).
- `sucursales`: `[{ id, nombre }]` de las activas, para el selector.

**`PATCH`:** al menos un campo; `descripcion` hasta 1.000 caracteres, recortada, vacía o `null` = sin descripción; `depositoPedidosId` entero positivo; `montoMinimoPedido` de 0 a 999.999.999.999 (redondeado a centavos); `diasToleranciaDeudaVencida` entero de 0 a 365; `diasVigenciaReserva` entero de 0 a 30; los demás, booleanos. Un proveedor que no tiene perfil lo recibe al guardar (con el depósito pedido o la sucursal principal activa).

**Errores:** 403 "Esta función es solo para proveedores" (tienda) o "Solo el administrador del comercio puede ver y editar el perfil comercial" (empleado); 400 por el depósito (R6 o D16) o por el body.

## 5. Un solo lugar para los módulos (`modulos.ts`)

`src/lib/tenant/modulos.ts` son funciones puras, sin Prisma, importables desde el cliente. Un tipo vacío o desconocido se trata como `TIENDA` (R8).

| Función | Qué responde |
|---|---|
| `tipoComercioDe(valor)` | Normaliza a `TIENDA` o `PROVEEDOR` (todo lo que no sea `PROVEEDOR` es `TIENDA`) |
| `rutaPermitida(tipo, ruta)` | `/portal-proveedor` es solo del proveedor y `/compras/marketplace` solo de la tienda (se comparan por segmento); el resto es de los dos |
| `modulosDePermisos(tipo)` / `clavesDeTipo(tipo)` | Definiciones y claves `page/get/set` del tipo, leyendo `tipos` de `PERMISSION_DEFINITIONS` |
| `pasosOnboarding(tipo)` | Los 5 pasos de hoy; el proveedor suma `perfil-comercial` después de `perfil` |

Quién la usa: el menú (`Sidebar`), `ProtectRoute`, el onboarding y el editor de roles. En el servidor, `getAuthContext` devuelve `tipoComercio` siempre (sale de la misma consulta del tenant que ya hace para la suscripción, con su caché de 30 s: sin consultas extra) y acepta la opción `tipoComercio`.

Los permisos por tipo (`tipos`) y los nombres de los módulos que vienen están en [permisos.md](permisos.md#5-permisos-por-tipo-de-comercio-spec-prov-002).

## 6. Pantallas y componentes

| Ruta | Componente | Para quién |
|---|---|---|
| `/portal-proveedor/perfil` | `app/(dashboard)/portal-proveedor/perfil/page.tsx` + `components/portal-proveedor/PerfilComercialForm.tsx` | Administrador de un proveedor |
| `/onboarding` (paso "Perfil comercial") | reutiliza `PerfilComercialForm` | Proveedor |
| `/admin/tenants/new`, `/admin/tenants`, `/admin/tenants/[id]`, `/admin/planes` | campo "Tipo de comercio", columna y filtro, tipo de solo lectura y campo "Para" | Superadmin |

- **Menú:** sección **Proveedor** con "Perfil comercial" (`/portal-proveedor/perfil`), solo para un proveedor y solo para el administrador o el superadmin, "Tiendas vinculadas" (`/portal-proveedor/vinculos`, SPEC-PROV-003), "Publicaciones" (`/portal-proveedor/publicaciones`, SPEC-PROV-004) y "Pedidos" (`/portal-proveedor/pedidos`, SPEC-PROV-005), con el **número de pedidos en revisión** al lado (`GET /api/portal-proveedor/pedidos/resumen`, cada 30 s; 99+ si pasa de 99), y "Reparto" (`/portal-proveedor/reparto`, SPEC-PROV-007, con `reparto:page`) después de "Pedidos". La tienda tiene "Marketplace" (`/compras/marketplace`, el catálogo), "Mis proveedores" (`/compras/marketplace/proveedores`) y "Mis pedidos" (`/compras/marketplace/pedidos`) después de "Compras". Ver [vinculos-comerciales.md](vinculos-comerciales.md), [publicaciones-proveedor.md](publicaciones-proveedor.md), [pedidos-b2b.md](pedidos-b2b.md) y [reparto.md](reparto.md).
- **`ProtectRoute`:** vuelve a `/dashboard` en una pantalla de otro tipo de comercio y, en `/portal-proveedor/perfil`, para un empleado. Como esa ruta no tiene permiso de módulo, la lista de pantallas "solo administrador" está en `components/portal-proveedor/rutasSoloAdministrador.ts` (la usan el menú y `ProtectRoute`; la API lo valida igual).
- **Pantalla del perfil:** tarjeta "Datos del comercio" de solo lectura (razón social, nombre de fantasía, CUIT, logo, dirección y contacto) con el enlace "Editar en Configuración"; "Perfil comercial" con la descripción (contador `n/1000`) y el selector "Depósito de pedidos" con las sucursales activas (un depósito que ya no está activo se muestra con su nombre, deshabilitado); desde SPEC-PROV-005, la sección **"Pedidos"** (`SeccionPedidosPerfil`): "Monto mínimo del pedido", "Condiciones de pago que aceptás", "Días de tolerancia de deuda vencida", "Revisar todos los pedidos", "Los clientes pueden retirar en el local" y, desde SPEC-PROV-006, "Días de vigencia de la reserva"; botón **Guardar** azul, como Configuración. Hook `usePerfilProveedor`.
- **Onboarding:** los pasos salen de `pasosOnboarding(tipo)`. El del proveedor tiene 6: Perfil de Negocio, **Perfil comercial**, Facturación (AFIP), Preferencias, Seguridad y Notificaciones.
- **Editor de roles:** `RolForm` recorre `modulosDePermisos(tipo)`; el proveedor ve 20 módulos (los 16 comunes, `vinculos`, `publicaciones`, `pedidos_b2b` y `reparto`) y la tienda 17 (los 16 comunes y `marketplace`).

## 7. Limitaciones y pendientes

- **Módulos de permisos del proveedor:** cada spec agrega el suyo con su pantalla (`vinculos`, desde SPEC-PROV-003; `publicaciones`, desde SPEC-PROV-004; `pedidos_b2b`, desde SPEC-PROV-005; `reparto`, desde SPEC-PROV-007).
- **Sin otros campos del perfil** (horario de corte, verificación): los agrega la spec que los usa. El monto mínimo, las condiciones de pago, la tolerancia, la revisión y el retiro llegaron con SPEC-PROV-005; la vigencia de la reserva, con SPEC-PROV-006.
- **Empleados y el pedido interno:** como el perfil es solo del administrador, un empleado con `pedidos_b2b:set` no lee `permiteRetiro` ni las condiciones aceptadas, y la pantalla del pedido interno le ofrece todas (la API las rechaza igual). Ver el [ROADMAP](../ROADMAP.md).
- **Sin cambio de tipo:** si un comercio se dio de alta con el tipo equivocado, hay que crear otro.
- **Sin registro público:** el alta de proveedores es solo del superadmin.
- **Textos del onboarding:** el banner dice "Guardar cambios" y el paso "Perfil comercial" tiene el botón "Guardar"; unificarlos queda en el [ROADMAP](../ROADMAP.md).

## 8. Tests

- **Unitarios:** `src/lib/tenant/modulos.test.ts` (R8 contra todas las pantallas; al cerrar SPEC-PROV-002, 16 módulos y 45 claves; desde SPEC-PROV-003, 17 y 48 por tipo), `src/lib/constants/permissions.test.ts`, `src/lib/auth/getAuthUser.test.ts` (`tipoComercio`, superadmin, contexto cacheado), `src/lib/tenant/pertenencia.test.ts` (`assertSucursalActivaDelTenant`), `src/lib/proveedor/perfil.test.ts`, `src/lib/validations/perfilProveedor.schema.test.ts`, `src/app/api/portal-proveedor/perfil/route.test.ts`, `src/app/api/permisos-rutas.test.ts`, `src/app/api/roles/route.test.ts`, `src/app/api/admin/{tenants,tenants/[id],planes}/route.test.ts`, `src/app/actions/register-tenant.test.ts`, `src/components/admin/PlanForm.test.tsx`, `src/components/empleados/RolForm.test.tsx`, `src/components/dashboard/Sidebar.test.tsx`, `src/components/auth/ProtectRoute.test.tsx`, `src/components/portal-proveedor/*.test.ts(x)`, `src/app/(dashboard)/portal-proveedor/perfil/page.test.tsx` y `src/app/(dashboard)/onboarding/page.test.tsx`.
- **Guardia:** `src/app/api/tipo-comercio-rutas.test.ts` recorre `src/app/api/portal-proveedor` y `src/app/api/marketplace` y falla si un `route.ts` no llama a `getAuthContext` con el `tipoComercio` que le corresponde.
- **E2E (el comercio de prueba es una tienda):** fase 2 (2.2 ampliado: el onboarding sigue con 5 pasos y sin "Perfil comercial"; 2.16: el menú de una tienda no muestra "Proveedor" ni "Perfil comercial"; 2.17: `/portal-proveedor/perfil` devuelve a `/dashboard`), fase 10 (10.18: el editor de roles ofrece los 16 módulos de siempre y ninguno de proveedor) y el alta del `global-setup`, que marca "Tienda" explícito. La fase propia del proveedor es la 14 (`13-portal-proveedores.spec.ts`, specs 6 a 10 del Portal).

Spec, plan y tareas: [spec.md](../../Specs/portal-proveedores/tenant-proveedor/spec.md) · [plan.md](../../Specs/portal-proveedores/tenant-proveedor/plan.md) · [task.md](../../Specs/portal-proveedores/tenant-proveedor/task.md).
