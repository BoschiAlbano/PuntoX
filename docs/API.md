# 🔌 Inventario de la API — PuntoX

**Actualizado:** 2 de diciembre de 2026 · **99 rutas, 168 operaciones** (`src/app/api/**/route.ts`)

Todas las rutas de la API, agrupadas por módulo, con el permiso que exige cada una. Sirve para ubicar un endpoint y para revisar la seguridad: si una ruta nueva no aparece acá, falta documentarla.

**Cómo leer la columna "Acceso":**
- `modulo:get` / `modulo:set` — permiso que pide `getAuthContext({ req, permission })`. Cuando hay dos, el primero es para leer (GET) y el segundo para escribir (POST/PUT/PATCH/DELETE). Administrador y superadmin pasan siempre.
- **Sesión** — cualquier usuario con sesión iniciada, sin permiso específico.
- **Superadmin** — solo el rol de plataforma.
- **Pública** — sin sesión (con límites de pedidos donde corresponde).
- **Cron** — exige `Authorization: Bearer $CRON_SECRET`.

Convenciones de los CRUD (paginación `?q=&page=&limit=&sortBy=&sortOrder=`, baja lógica con `DELETE ?Id=`): ver [AGENTS.md](../AGENTS.md#-api-y-hooks).

---

## Autenticación y sesión

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/auth/login` | POST | Pública (límites) | Login del lado del servidor: resuelve el usuario, aplica intentos fallidos y bloqueo |
| `/api/auth/recuperar-contrasena` | POST | Pública (límites) | Envía el email de recuperación (misma respuesta exista o no el usuario) |
| `/api/auth/me` | GET | Sesión | Usuario actual con perfiles y permisos |
| `/api/auth/sync-permissions` | POST | Sesión | Recalcula los permisos y los guarda en el JWT |
| `/api/auth/registrar-sesion` | POST · DELETE | Sesión | Registra la sesión del dispositivo / la cierra |
| `/api/auth/session-status` | GET | Sesión | Heartbeat: sesión activa y estado de la suscripción |
| `/api/auth/mfa-evento` | POST | Sesión | Notifica que se activó o desactivó el 2FA (verifica en Supabase) |
| `/api/auth/trusted-device` | DELETE | Sesión | Olvida el dispositivo de confianza actual |
| `/api/auth/trusted-device/verify` | GET | Sesión | ¿Este dispositivo es de confianza? (para saltear el 2FA) |
| `/api/auth/cleanup-sesiones` | GET · POST | Cron | Limpia sesiones vencidas y la tabla `RateLimit` |

## Ventas, comprobantes y facturación electrónica

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/comprobantes` | GET · POST · PATCH | `ventas:get` / `ventas:set` | Listar y emitir comprobantes; PATCH corrige fecha o tipo de uno rechazado por ARCA. El POST y el detalle (`GET ?id=`) devuelven `datosImpresion`: la foto de lo que se imprime (comercio, cliente, leyenda fiscal y pie), con `origen` `EMISION` (foto guardada) o `ACTUAL` (comprobantes anteriores, armada con los datos de hoy) |
| `/api/comprobantes/enlace` | GET · POST · DELETE | `ventas:get` / `ventas:set` | Link público para compartir un comprobante (`?comprobanteId=`). GET devuelve el link vigente (`token`, `ruta`, accesos) o `null`; POST lo crea o devuelve el que ya existe (201 / 200); una factura o nota que pasó por ARCA solo se comparte con CAE (400 si no); DELETE lo anula. Ver [SPEC-COMP-002](../Specs/link-compartir-comprobante/spec.md) |
| `/api/comprobantes/nota-credito` | POST | `ventas:set` | Nota de Crédito desde una factura (productos y cantidades a devolver); caja de la sucursal activa |
| `/api/comprobantes/nota-debito` | POST | `ventas:set` | Nota de Débito sobre una factura (concepto e importe libre); caja de la sucursal activa |
| `/api/ventas/productos` | GET | `ventas:get` | Búsqueda de productos del punto de venta (código exacto o texto) |
| `/api/ventas/clientes` | GET | `clientes:get` | Búsqueda de clientes del punto de venta (máx. 50) |
| `/api/contadores` | GET | Según el tipo de comprobante | Próximo número de comprobante |
| `/api/facturacion/electronica/[id]/reprocesar` | POST | `ventas:set` | Reintenta el CAE de un comprobante con la sucursal del comprobante (o del header); 400 si no hay ninguna |
| `/api/facturacion/electronica/bulk-reprocesar` | POST | `ventas:set` | Reintenta en lote los comprobantes sin CAE; no cambia fecha ni tipo de uno con FE PENDIENTE |
| `/api/tarjetas` | GET | `caja:get` | Tarjetas configuradas |

## Caja, gastos y cobros

**Caja de la sucursal** ([SPEC-VENT-001](../Specs/portal-proveedores/orquestacion-venta-compra/spec.md), D8): toda ruta que mueve plata (ventas, compras, NC, ND, cobros, gastos, pagos de cuenta corriente de clientes y proveedores) usa la caja abierta del usuario en la sucursal de la operación. Si la tiene abierta en otra sucursal, responde 400 "Tu caja está abierta en {sucursal}: cambiá a esa sucursal".

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/caja` | GET · POST · PATCH | `caja:get` / `caja:set` | Caja actual; POST abre (403 si `?sucursalId=` no es accesible; 400 "Ya tenés una caja abierta en …" si el usuario tiene otra abierta en cualquier sucursal); PATCH cierra (409 si ya estaba cerrada) o agrega un gasto |
| `/api/cajas` | GET | `caja:get` | Historial de cajas |
| `/api/gastos` | GET · POST · PUT · DELETE | `caja:get` / `caja:set` | Gastos de la caja; PUT y DELETE responden 409 si el gasto ya fue modificado o eliminado |
| `/api/conceptos-gastos` | GET · POST | `caja:get` / `caja:set` | Conceptos de gasto (sin nombres repetidos) |
| `/api/cobros` | GET | `caja:get` | Facturas pendientes de cobro de la sucursal activa (modo "puesto de caja separado"), de la más vieja a la más nueva |
| `/api/cobros/[id]` | POST | `caja:set` | Cobrar una factura pendiente en la caja abierta del usuario (misma sucursal) y autorizarla en ARCA; devuelve `datosImpresion` para el ticket. 409 si ya fue cobrada |

## Clientes

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/clientes` | GET · POST · PATCH · DELETE | `clientes:get` / `clientes:set` | CRUD de clientes (`?Id=` trae uno) |
| `/api/CtaCteCliente` | GET · POST | `clientes:get` / `clientes:set` | Cuenta corriente: movimientos y pagos (404 si el cliente no es del comercio); el pago usa la sucursal del header (o la predeterminada) y su caja |

## Proveedores y compras

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/proveedores` | GET · POST · PATCH · DELETE | `proveedores:get` / `proveedores:set` | CRUD de proveedores (`?Id=` trae uno) |
| `/api/proveedores/cta-cte` | GET · POST | `proveedores:get` / `proveedores:set` | Cuenta corriente del proveedor y pagos (404 si el proveedor no es del comercio); el pago usa la sucursal del header (o la predeterminada) y su caja |
| `/api/compras` | POST | `compras:set` | Registrar una compra (stock, costos, pagos) en la sucursal del header (o la predeterminada) |
| `/api/compras/productos` | GET | `compras:get` | Búsqueda de productos con precio de costo |

## Productos y catálogos

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/productos` | GET · POST · PATCH · DELETE | `productos:get` / `productos:set` | CRUD de artículos y combos (filtros, bajo stock). PATCH con `StockAnterior` aplica la diferencia de stock |
| `/api/productos/[id]` | GET | `productos:get` | Un artículo con stock y precios |
| `/api/productos/con-precios` | GET | `productos:get` | Artículos con sus precios por lista |
| `/api/productos/ultimo-codigo` | GET | `productos:get` | Próximo código interno libre |
| `/api/productos/buscar-foto` | GET | `productos:get` | Foto por código de barras (cache propio u OpenFoodFacts) |
| `/api/productos/buscar-foto-texto` | GET | `productos:get` | Foto por descripción (OpenFoodFacts) |
| `/api/precios/actualizar-masivo` | PATCH | `productos:set` | Actualización masiva de costos o del % de ganancia de las listas (sin costo, el artículo se omite) |
| `/api/listas-precios` | GET · POST · PATCH · DELETE | `productos:get` / `productos:set` | Listas de precios |
| `/api/marcas` | GET · POST · PATCH · DELETE | `productos:get` / `productos:set` | Marcas (sin nombres repetidos) |
| `/api/rubros` | GET · POST · PATCH · DELETE | `productos:get` / `productos:set` | Rubros (sin nombres repetidos) |
| `/api/unidades-medidas` | GET · POST · PATCH · DELETE | `productos:get` / `productos:set` | Unidades de medida (sin nombres repetidos) |
| `/api/ivas` | GET · POST · PATCH · DELETE | `productos:get` / Superadmin | Tasas de IVA (catálogo global de la plataforma) |

## Sucursales

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/sucursales` | GET · POST · DELETE | `sucursales:get` / `sucursales:set` | Listar, crear (controla el plan) y dar de baja (`?Id=`) |
| `/api/sucursales/[id]` | GET · PATCH · DELETE | `sucursales:get` / `sucursales:set` | Ver, editar, activar/desactivar una sucursal |
| `/api/sucursales/cambiar` | POST | Sesión | Cambiar la sucursal activa del usuario |

## Empleados, roles y auditoría

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/empleados` | GET · POST · PUT · PATCH · DELETE | `empleados:get` / `empleados:set` | CRUD de empleados y su usuario (alta con contraseña o invitación) |
| `/api/empleados/cambiar-password` | PUT | `empleados:set` | Cambiar la contraseña de otro empleado (no la del dueño) |
| `/api/empleados/reenviar-invitacion` | POST | `empleados:set` | Reenviar la invitación por email |
| `/api/roles` | GET · POST · PATCH · DELETE | `empleados:get` / `empleados:set` | Roles y sus permisos (no se puede crear tipo SUPERADMIN) |
| `/api/permisos` | GET | Sesión | Permisos del usuario actual |
| `/api/auditoria-empleados` | GET | `auditoria:get` | Bitácora de acciones sobre empleados |

## Configuración del comercio

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/configuracion` | GET · PUT | `configuracion:get` / `configuracion:set` | Perfil del negocio y preferencias (guardado atómico con el nombre del comercio) |
| `/api/configuracion/preferencias` | GET · PUT | `configuracion:get` / `configuracion:set` | Preferencias de venta |
| `/api/configuracion/notificaciones` | GET · PUT | `configuracion:get` / `configuracion:set` | Interruptores de notificaciones y emails |
| `/api/configuracion/branding` | GET · PUT | `configuracion:get` / `configuracion:set` | Logo y colores |
| `/api/configuracion/fiscal` | GET · PUT | `configuracion:get` / `configuracion:set` | Datos fiscales y facturación electrónica |
| `/api/configuracion/fiscal/certificados` | POST · DELETE | `configuracion:set` | Subir / borrar el certificado de ARCA (cifrado) |
| `/api/configuracion/fiscal/puntos-venta` | GET · PUT | `configuracion:get` / `configuracion:set` | Punto de venta de ARCA por sucursal |
| `/api/configuracion/fiscal/arca/verificar` | GET | `configuracion:get` | Probar la conexión con ARCA |
| `/api/configuracion/seguridad` | GET · PUT | Sesión / `configuracion:set` | Políticas de seguridad (2FA, bloqueo, sesiones, aviso de dispositivo) |
| `/api/configuracion/seguridad/sesiones` | GET | `configuracion:get` | Sesiones activas |
| `/api/configuracion/seguridad/sesiones/cerrar-otras` | POST | `configuracion:set` | Cerrar las demás sesiones del usuario |
| `/api/configuracion/seguridad/dispositivos` | GET · DELETE | `configuracion:get` / `configuracion:set` | Dispositivos de confianza |
| `/api/configuracion/seguridad/estadisticas` | GET | `configuracion:get` | Tarjetas de la pantalla de seguridad |
| `/api/configuracion/seguridad/auditoria` | GET | `configuracion:get` | Eventos de seguridad recientes |
| `/api/tenant` | GET · PUT | Sesión / `configuracion:set` | Nombre del comercio |
| `/api/onboarding/complete` | POST | `configuracion:set` | Terminar el onboarding inicial |
| `/api/perfil/foto` | PATCH | Sesión | Foto de perfil del usuario |

## Dashboard y analíticas

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/dashboard/summary` | GET | Sesión | Ventas, gastos y neto del día de la sucursal |
| `/api/dashboard/payment-methods` | GET | Sesión | Cobranza del día por medio de pago |
| `/api/dashboard/top-products` | GET | Sesión | Más vendidos del día |
| `/api/dashboard/low-stock` | GET | Sesión | Inventario crítico (stock ≤ mínimo) |
| `/api/dashboard/arca` | GET | Sesión | Comprobantes pendientes / rechazados por ARCA y estado de la configuración |
| `/api/analiticas/kpis` | GET | `analiticas:get` | KPIs del período (`?sucursal=`) |
| `/api/analiticas/graficas` | GET | `analiticas:get` | Series para los gráficos |
| `/api/analiticas/complementarios` | GET | `analiticas:get` | Panel de gastos del período por concepto |

## Notificaciones y suscripción

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/notificaciones` | GET · POST · PATCH | Sesión (escritura: administrador) | Notificaciones in-app del usuario (POST: 400 si `UsuarioId` no es del comercio) |
| `/api/suscripcion/estado` | GET | Sesión | Estado de la suscripción para el banner |

## Datos geográficos y fiscales (públicos)

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/provincias` | GET | Pública | Provincias |
| `/api/departamentos` | GET | Pública | Departamentos de una provincia |
| `/api/localidades` | GET | Pública | Localidades de un departamento |
| `/api/condiciones-iva` | GET | Pública | Condiciones frente al IVA |

## Públicas (sin sesión)

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/c/[token]` (página) | — | Pública, mismo límite por IP que el PDF | Resumen del comprobante compartido y botón "Descargar PDF". `noindex`; cada apertura suma un acceso. Ver [SPEC-COMP-002](../Specs/link-compartir-comprobante/spec.md) |
| `/api/publico/comprobantes/[token]/pdf` | GET | Pública, límite por IP (30 por minuto) | PDF A4 de un comprobante a partir de su link para compartir. El comercio sale del link; si no existe, está anulado o el comprobante está dado de baja responde 404 con el mismo mensaje. Ver [SPEC-COMP-002](../Specs/link-compartir-comprobante/spec.md) |

## Panel del superadmin (`/api/admin/*`)

Todas exigen **Superadmin**.

| Ruta | Métodos | Para qué |
|---|---|---|
| `/api/admin/dashboard` | GET | Resumen de la plataforma |
| `/api/admin/tenants` | GET · PATCH · DELETE | Comercios: listar, editar (plan, vencimiento, renovar, activar) y eliminar |
| `/api/admin/tenants/[id]` | GET | Detalle de un comercio |
| `/api/admin/tenants/[id]/usuarios` | GET · PATCH | Usuarios del comercio: contraseña, bloqueo, transferir propiedad |
| `/api/admin/tenants/[id]/reset` | GET · POST | Simular / ejecutar el reset de tienda |
| `/api/admin/planes` | GET · POST · PATCH · DELETE | Planes y sus límites |
| `/api/admin/auditoria` | GET | Auditoría de la plataforma |
| `/api/admin/check-subscriptions` | GET | Revisión manual de suscripciones |
| `/api/admin/configuracion/perfil` | GET · PUT | Perfil de la plataforma |
| `/api/admin/configuracion/preferencias-venta` | GET · PUT | Preferencias de venta por defecto |
| `/api/admin/imagenes-cache` | GET | Cache compartido de fotos por código de barras |
| `/api/admin/imagenes-cache/[id]` | PATCH · DELETE | Reemplazar / borrar una foto del cache |
| `/api/admin/notificaciones` | GET | Notificaciones del superadmin |
| `/api/admin/notificaciones/marcar-leidas` | POST | Marcar todas como leídas |

## Tareas programadas

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/cron/resumen-diario` | GET | Cron | Resumen del día anterior (07:00 Argentina) |
| `/api/cron/suscripciones` | GET | Cron | Avisos de vencimiento y bloqueos (09:00 Argentina) |

El alta de un comercio desde el panel del superadmin no es una ruta de API: es la server action `src/app/actions/register-tenant.ts`.
