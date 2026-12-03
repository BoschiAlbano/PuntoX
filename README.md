# PuntoX

**PuntoX** es un SaaS de gestión comercial y punto de venta para comercios argentinos: ventas con facturación electrónica de ARCA, stock por sucursal, caja, cuentas corrientes de clientes y proveedores, compras, empleados con permisos y analíticas. Cada comercio tiene sus datos aislados y puede tener varias sucursales.

**Estado (03/12/2026):** pre-producción. 1158/1158 tests unitarios y las 14 fases E2E en verde. Ver [docs/ESTADO_ACTUAL.md](docs/ESTADO_ACTUAL.md).

## Stack

- **App:** Next.js 16 (App Router), React 19, TypeScript, HeroUI, Tailwind CSS 4, TanStack Query, Zustand
- **Datos:** PostgreSQL en Supabase con Prisma 6
- **Auth:** Supabase Auth (login por nombre de usuario, 2FA TOTP, sesiones por dispositivo)
- **Integraciones:** ARCA / ex AFIP (`@arcasdk/core`), Resend (emails), Supabase Storage (imágenes), Vercel (hosting y cron)
- **Tests:** Vitest + Testing Library, Playwright

## Inicio rápido

```bash
pnpm install          # también corre prisma generate
# crear .env con las variables de abajo
pnpm prisma:migrate   # aplica las migraciones
pnpm dev              # http://localhost:3000
```

### Variables de entorno

| Variable | Para qué |
|---|---|
| `DATABASE_URL` | Conexión de Prisma a PostgreSQL |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Cliente de Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | Operaciones de administración de Auth (login del lado del servidor, invitaciones) |
| `AFIP_ENCRYPTION_KEY` | Cifrado de los certificados de ARCA |
| `CRON_SECRET` | Protege los crons de `vercel.json` |
| `RESEND_API_KEY`, `EMAIL_FROM` | Emails de la app (resumen diario, cierre de caja, vencimiento) |
| `NEXT_PUBLIC_WHATSAPP_RENOVACION` | Número del botón "Renovar por WhatsApp" |
| `SESION_RETENTION_DAYS`, `MAX_ARTICLE_CODE` | Opcionales (retención de sesiones, código máximo de artículo) |

El `.env` **no se sube al repositorio**. Para los E2E: `.env.e2e` (ver `.env.e2e.example`).

## Scripts

| Comando | Qué hace |
|---|---|
| `pnpm dev` / `build` / `start` | Desarrollo, build de producción y servidor de producción |
| `pnpm lint` | ESLint |
| `pnpm test` / `test:watch` / `test:coverage` | Vitest |
| `pnpm test:e2e` / `test:e2e:ui` | Playwright |
| `pnpm prisma:generate` / `prisma:migrate` | Prisma Client y migraciones |
| `pnpm db-seed` / `db-seed:articulos` | Datos iniciales y catálogo de artículos de ejemplo |

## Funcionalidades

- **Ventas (POS):** búsqueda por código, código de barras (también con la cámara) o texto; precio especial `código*precio`; descuentos; varias formas de pago en la misma venta; ticket impreso.
- **Comprobantes:** Facturas A/B/C, presupuestos, remitos, **Notas de Crédito** (devolución de productos desde la factura) y **Notas de Débito** (recargo), con **CAE de ARCA** y reproceso individual o en lote.
- **Caja:** una por sucursal, arqueo con efectivo contado, gastos por concepto, cobro de facturas pendientes y email de cierre.
- **Stock:** artículos y combos compartidos por el comercio, cantidad por sucursal, listas de precios, actualización masiva, alertas de stock bajo, fotos WebP con cache por código de barras.
- **Clientes y proveedores:** DNI/CUIT validados, cuentas corrientes y compras que actualizan stock, costos y precios.
- **Multi-sucursal:** sucursal activa por usuario, punto de venta de ARCA por sucursal.
- **Empleados y seguridad:** roles con permisos por módulo (`page / get / set`), dueño del comercio protegido, auditoría, bloqueo por intentos, 2FA, sesiones por dispositivo, recuperar contraseña e invitaciones por email, límites de pedidos.
- **Dashboard y analíticas:** ventas netas (con NC y ND), KPIs, gráficos y filtro por sucursal.
- **SaaS:** planes con límites, avisos de vencimiento, 7 días de gracia y bloqueo; panel del superadmin con reset de tienda.

## Estructura

```
PuntoX/
├── prisma/            # schema.prisma (69 modelos), migraciones
├── src/
│   ├── proxy.ts       # Sesión de las páginas (ex middleware)
│   ├── app/           # App Router: (auth), (dashboard), (superAdmin), api/ (99 rutas)
│   ├── components/    # Por módulo + shared/ (GenericCrud, GenericTable)
│   ├── hooks/         # React Query por módulo, useGenericApi
│   ├── lib/           # Auth, servicios (ARCA), validaciones Zod, reglas de negocio
│   └── store/         # Zustand
├── e2e/               # Playwright: journey/ (14 fases)
├── testing/           # Documentación de los tests unitarios
└── docs/              # Documentación del proyecto
```

## Documentación

Todo arranca en **[docs/README.md](docs/README.md)**.

| Documento | Para qué |
|---|---|
| [docs/ESTADO_ACTUAL.md](docs/ESTADO_ACTUAL.md) | Qué está terminado y cómo están los tests |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Qué falta, por prioridad |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Cómo está armado |
| [docs/API.md](docs/API.md) | Todas las rutas de la API y su permiso |
| [docs/modules/README.md](docs/modules/README.md) | Un documento por módulo |
| [docs/SECURITY.md](docs/SECURITY.md) | Seguridad |
| [docs/TESTING.md](docs/TESTING.md) | Tests unitarios y E2E |
| [AGENTS.md](AGENTS.md) | Convenciones para escribir código |
| [DESIGN.md](DESIGN.md) | Sistema de diseño |
