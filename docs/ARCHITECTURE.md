# 🏗️ Arquitectura — PuntoX

**Actualizado:** 2 de diciembre de 2026

Cómo está armado PuntoX por dentro: capas, flujo de una petición, aislamiento por comercio y sucursal, datos y servicios externos. Para el estado funcional de cada módulo ver [ESTADO_ACTUAL.md](ESTADO_ACTUAL.md); para las reglas al escribir código, [AGENTS.md](../AGENTS.md).

---

## 1. Visión general

PuntoX es una aplicación **Next.js (App Router)** desplegada en **Vercel**. La misma app sirve la landing, el panel de cada comercio, el panel del superadmin y la API. Los datos viven en **PostgreSQL de Supabase** (vía Prisma) y la autenticación es **Supabase Auth**.

```mermaid
flowchart LR
    U[Navegador] -->|páginas| PX[proxy.ts<br/>sesión de páginas]
    U -->|fetch + x-sucursal-id| API[Route Handlers<br/>src/app/api]
    PX --> P[Páginas App Router]
    API --> AC[getAuthContext<br/>sesión · comercio · suscripción<br/>límite de escrituras · sucursal · permiso]
    AC --> L[Lógica + Zod]
    L --> DB[(PostgreSQL<br/>Supabase · Prisma)]
    L --> ARCA[ARCA / WSFE]
    L --> RS[Resend<br/>emails]
    L --> ST[Supabase Storage<br/>fotos y logos]
    CR[Vercel Cron] --> API
```

---

## 2. Stack

| Capa | Tecnología | Versión |
|---|---|---|
| Framework | Next.js (App Router) + React | 16.1 / 19.1 |
| Lenguaje | TypeScript (estricto) | 5.9 |
| UI | HeroUI + Tailwind CSS + Framer Motion | 2.8 / 4 / 12 |
| Datos en el cliente | TanStack Query + Zustand | 5.90 / 5 |
| ORM y base | Prisma + PostgreSQL (Supabase) | 6.14 |
| Autenticación | Supabase Auth (`@supabase/ssr`) + TOTP | 0.8 |
| Validación | Zod | 4.1 |
| Facturación electrónica | `@arcasdk/core` (WSFE de ARCA) | 1.3 |
| Gráficos | Recharts | 3.6 |
| Emails | Resend (API) y SMTP de Resend en Supabase | — |
| Tests | Vitest + Testing Library · Playwright | 4 · 1.58 |

---

## 3. Estructura de carpetas

```
PuntoX/
├── prisma/
│   ├── schema.prisma          # 69 modelos, 3 enums
│   ├── migrations/            # 26 migraciones
│   └── generated/prisma/      # Prisma Client generado (no editar)
├── src/
│   ├── proxy.ts               # Proxy de Next 16 (ex middleware): sesión de las páginas
│   ├── app/
│   │   ├── (auth)/            # /signin, /recuperar-contrasena
│   │   ├── (dashboard)/       # Panel del comercio: ventas, caja, productos, clientes, ...
│   │   ├── (superAdmin)/admin # Panel de la plataforma: comercios, planes, auditoría, ...
│   │   ├── api/               # 99 route handlers, 168 métodos (ver API.md)
│   │   ├── auth/confirm/      # Valida los links de email (recuperar / invitación)
│   │   ├── restablecer-contrasena/, suscripcion-vencida/, not-branches/
│   │   └── page.tsx, robots.ts, sitemap.ts, opengraph-image.tsx   # Landing y SEO
│   ├── components/            # Por módulo (ventas/, caja/, ...) + shared/ (GenericCrud, GenericTable)
│   ├── hooks/                 # useGenericApi y hooks por módulo (React Query)
│   ├── store/                 # Zustand: venta, compra, usuario, breadcrumb
│   ├── lib/                   # Lógica de servidor y utilidades (ver §8)
│   ├── DB/prisma.ts           # Instancia única de PrismaClient (+ BigInt.toJSON)
│   └── test/                  # Setup de Vitest y tests de validación de fronteras
├── e2e/                       # Playwright: journey/ (fases 0–13) y specs sueltos
├── testing/                   # Documentación de testing unitario
└── docs/                      # Esta documentación
```

---

## 4. Flujo de una petición

### Páginas

`src/proxy.ts` corre antes de cada página. Deja pasar la landing, `/api`, los estáticos, el login, la recuperación de contraseña, los archivos de SEO y el link público de un comprobante (`/c/<código>`, [SPEC-COMP-002](../Specs/link-compartir-comprobante/spec.md)). Para el resto verifica la cookie de sesión de Supabase (con un cache de 10 s) y redirige a `/signin` si no hay sesión. **No** chequea permisos: eso lo hace cada página con `routePermissions` y cada API con `getAuthContext`.

### API

Cada handler empieza con `getAuthContext({ req, permission })` (`src/lib/auth/getAuthUser.ts`), que en este orden:

1. **Sesión**: valida el JWT de Supabase (cache 60 s).
2. **Comercio**: lee `TenantId` de `app_metadata`; sin él, 401.
3. **Sesión activa**: si la sesión se cerró desde otro dispositivo, responde 401.
4. **Usuario**: lo busca en la base (cache 30 s) y rechaza a los bloqueados.
5. **Suscripción**: si el comercio está bloqueado (vencido hace más de 7 días o desactivado) responde 403 `SUSCRIPCION_BLOQUEADA`. El superadmin nunca se bloquea.
6. **Sucursal**: si viene el header `x-sucursal-id`, verifica que el usuario tenga acceso (administradores: cualquier sucursal de su comercio; empleados: solo las asignadas).
7. **Permiso**: compara contra los permisos del JWT; si no está, recalcula desde la base por si el token quedó viejo. Administrador y superadmin pasan siempre.
8. **Límite de escrituras**: POST/PUT/PATCH/DELETE cuentan contra 120 por minuto por usuario (`LIMITES_API` en `src/lib/rateLimit.ts`).

Después el handler valida el body con **Zod**, opera con **Prisma** filtrando siempre por `TenantId` y devuelve errores con **`handleError(error)`** (`src/lib/errors/handler.ts`), que traduce errores de Zod, Prisma y `createError.*` a respuestas JSON con el status correcto.

---

## 5. Aislamiento por comercio (multi-tenancy)

- Un **comercio** es un `Tenant`. Casi todas las tablas tienen `TenantId`.
- El `TenantId` sale **solo** de la sesión (`app_metadata`, que el usuario no puede editar). Nunca del body, de la URL ni de `user_metadata`. **Prohibido** usar fallbacks como `tenantId || 1`.
- Cuando el body trae ids de otras tablas (cliente, rol, marca, lista de precios…), se verifica que pertenezcan al comercio con `src/lib/tenant/pertenencia.ts`.
- **Dueño del comercio** (`Tenant.UsuarioDuenoId`): otros administradores no pueden bloquearlo, editarlo ni borrarlo (`src/lib/tenant/dueno.ts`). Solo el superadmin transfiere la propiedad.
- **Superadmin**: rol de plataforma (`PerfilTipo.SUPERADMIN`). Las rutas `/api/admin/*` y el panel `/admin` son solo para él.

## 6. Multi-sucursal

- `Sucursal` pertenece al comercio; `UsuarioSucursal` asigna empleados a sucursales y guarda cuál es la activa.
- El cliente agrega el header **`x-sucursal-id`** a cada `fetch` (wrapper en `src/components/auth/sessionProvider.tsx`); `getAuthContext` lo valida y devuelve `sucursalId`.
- Cambiar de sucursal: `POST /api/sucursales/cambiar`. Un empleado sin sucursales asignadas va a `/not-branches`.
- Por sucursal: **stock** (`ArticuloStock`), **caja** (`Caja`), **comprobantes**, **gastos** y **punto de venta de ARCA**. El catálogo (`Articulo`), clientes y proveedores son del comercio.

Detalle en [modules/sucursales.md](modules/sucursales.md).

## 7. Permisos y roles

- Tres niveles por módulo en `src/lib/constants/permissions.ts` (fuente única): **`modulo:page`** (ver la pantalla), **`modulo:get`** (leer la API) y **`modulo:set`** (modificar). Se usan como `GET_PERMISSIONS.VENTAS`, `SET_PERMISSIONS.CAJA`, etc.
- Roles (`Perfiles`) de tipo `ADMINISTRADOR` (todos los permisos), `EMPLEADO` (los que se le asignen) y `SUPERADMIN`.
- Los permisos viajan en el JWT (`app_metadata.permissions`) y se recalculan con `POST /api/auth/sync-permissions` al cambiar un rol.
- El test `src/app/api/permisos-rutas.test.ts` fija el permiso de las rutas sensibles.

Detalle en [modules/permisos.md](modules/permisos.md).

---

## 8. Capa de lógica (`src/lib/`)

| Carpeta | Qué contiene |
|---|---|
| `auth/` | `getAuthContext`, intentos fallidos, sesión actual, permisos del usuario |
| `constants/` | Permisos, tipos de comprobante y de pago, códigos de ARCA |
| `services/` | `facturacion.service` y `arca.service` (ARCA), contadores, comprobantes, cifrado de certificados (AES-256-GCM), cache de imágenes |
| `ventas/`, `compras/` | **Núcleo** de ventas y compras: `crearVenta()` y `crearCompra()` (SPEC-VENT-001), con sucursal explícita y el gancho `alConfirmar(tx, comprobante)`; las rutas son capas finas |
| `comprobantes/` | Cálculo de la Nota de Crédito a partir de la factura |
| `analiticas/` | Definición única de **ventas netas** (`ventas.ts`) y filtro por sucursal |
| `caja/` | Sesión y autorización de caja (`sesionCaja.ts`: `exigirCajaParaEscritura()` resuelve la caja de la sucursal, o la propia en `POR_USUARIO`, dentro de cada transacción), modalidades, arqueo y snapshot, resumen financiero por `FormaPago`, consolidados y monitor de supervisión (`consolidadoCaja.ts`), ganancia de la caja y email de cierre |
| `planes/` | Límites del plan (`assertDentroDeLimite`) y avisos al alcanzarlos |
| `suscripcion/` | Reglas de vencimiento, gracia, bloqueo y avisos |
| `notificaciones/` | Notificaciones in-app (incluidas las de seguridad) |
| `resumen/` | Resumen diario (in-app y email) |
| `email/` | Envío con Resend, layout y destinatarios |
| `tenant/` | Pertenencia, dueño, reset de tienda, asignación de plan |
| `catalogos/`, `productos/`, `sucursal/` | Reglas de nombres y códigos repetidos |
| `validations/` | Schemas Zod (`*.schema.ts`) |
| `errors/` | `handleError`, `createError` |
| `rateLimit.ts` | Límites de pedidos (tabla `RateLimit`) |

---

## 9. Datos (Prisma)

- **69 modelos**. Ids `BigInt` autoincrementales; `src/DB/prisma.ts` define `BigInt.prototype.toJSON` para que las respuestas JSON los serialicen como número.
- **Baja lógica** con `EstaEliminado: true` (las bajas físicas son excepcionales).
- **Importes** en `Decimal(18, 2)`; en el cliente se formatean con `src/lib/utils/formatCurrency.ts`. Prisma devuelve los `Decimal` como texto en el JSON: convertirlos a número antes de sumar.
- **Comprobantes**: una tabla `Comprobante` (cabecera) con tablas 1:1 por tipo (`Comprobante_Factura`, `_NotaCredito`, `_NotaDebito`, `_Compra`, …), renglones en `DetalleComprobante` y pagos en `FormaPago` (+ `_Tarjeta`, `_CtaCte`, `_Cheque`). Los datos fiscales de ARCA van en `FacturaElectronica`. Lo que se imprime y no está en los renglones (comercio, cliente, leyenda y pie) se guarda como foto en `Comprobante.DatosImpresion` al emitir y al autorizar ([SPEC-COMP-001](../Specs/datos-impresion-comprobante/spec.md)). El link público para compartir un comprobante está en `EnlaceComprobante` ([SPEC-COMP-002](../Specs/link-compartir-comprobante/spec.md)); el PDF A4 se arma al vuelo, no se guarda.
- **Stock**: `Articulo` es del comercio; las cantidades están en `ArticuloStock (ArticuloId, SucursalId)`, con 3 decimales (`Decimal(18, 3)`); los importes siguen con 2. Las cuentas de cantidades pasan por `src/lib/stock/cantidad.ts` ([SPEC-STOCK-002](../Specs/stock-tres-decimales/spec.md)).
- Migraciones con `prisma migrate` en `prisma/migrations/` (la más reciente: `20261203180000_enlace_comprobante`).

## 10. Frontend

- **Grupos de rutas**: `(auth)` sin layout del panel, `(dashboard)` con sidebar y header del comercio, `(superAdmin)` con el panel de la plataforma.
- **React Query** con presets en `src/lib/react-query/queryDefaults.ts`: datos estáticos (marcas, rubros…) 10 min de `staleTime`; listados `staleTime: 0` con refetch al montar y al volver a la ventana; analíticas 1 min. El dashboard refresca cada 2 min.
- **CRUD**: `GenericCrud` + `GenericTable` + `useGenericApi` (ver [guias/crud-tablas-genericas.md](guias/crud-tablas-genericas.md)).
- **Estado local**: Zustand para la venta y la compra en curso (`src/store/`).
- **Diseño**: HeroUI con los tokens de [DESIGN.md](../DESIGN.md).

---

## 11. Servicios externos

| Servicio | Para qué | Dónde |
|---|---|---|
| **Supabase Auth** | Login, 2FA (TOTP), recuperar contraseña, invitaciones | `src/lib/supabase/`, `POST /api/auth/login` |
| **Supabase Postgres** | Base de datos | Prisma |
| **Supabase Storage** | Fotos de productos y empleados, logos | `ImageUploadField`, `src/lib/utils/imageOptimizer.ts` (WebP en el navegador) |
| **ARCA (ex AFIP)** | CAE de facturas y notas A/B/C | `src/lib/services/arca.service.ts` |
| **Resend** | Emails de la app (resumen diario, cierre de caja, vencimiento) y SMTP de Supabase Auth | `src/lib/email/`, [email-templates/](email-templates/README.md) |
| **OpenFoodFacts** | Foto sugerida por código de barras | `GET /api/productos/buscar-foto` |
| **Vercel** | Hosting y cron | `vercel.json` |

## 12. Tareas programadas (`vercel.json`)

| Ruta | Horario (UTC) | Hora Argentina | Qué hace |
|---|---|---|---|
| `/api/auth/cleanup-sesiones` | `0 3 * * *` | 00:00 | Limpia sesiones vencidas y la tabla `RateLimit` |
| `/api/cron/resumen-diario` | `0 10 * * *` | 07:00 | Resumen del día anterior (in-app y email a administradores si hubo ventas) |
| `/api/cron/comunicados` | `0 11 * * *` | 08:00 | Comunicados programados, productos nuevos, reposición y envíos sin terminar |
| `/api/cron/suscripciones` | `0 12 * * *` | 09:00 | Avisos de vencimiento, gracia y bloqueo de suscripciones |

Todas exigen `Authorization: Bearer $CRON_SECRET`.

## 13. Suscripción y planes

- `PlanSaaS` define límites (sucursales, usuarios, artículos) y si incluye ARCA. `assertDentroDeLimite` corta con 403 al superarlos.
- `Tenant.FechaVencimiento` maneja la suscripción: avisos a 7 y 1 día, 7 días de gracia y bloqueo total al día 8 (`src/lib/suscripcion/vencimiento.ts`).

Detalle en [modules/saas.md](modules/saas.md).
