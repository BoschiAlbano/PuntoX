# 📍 Estado actual — PuntoX

**Actualizado:** 18 de diciembre de 2026 (cierre de SPEC-PROV-008; commit anterior: `d7b39de`, 17/12/2026, SPEC-COMP-003)
**Versión:** `0.1.0` — pre-producción

La foto de hoy: qué está terminado, cómo está la calidad y qué falta. Lo pendiente, ordenado por prioridad, está en [ROADMAP.md](ROADMAP.md); lo ya hecho, con fecha, en [CHANGELOG.md](CHANGELOG.md).

---

## 1. Verificación (17/12/2026)

| Chequeo | Resultado |
|---|---|
| Tests unitarios (Vitest) | 🟢 **8961 verdes, 133 salteados** (18/12/2026, cierre de SPEC-PROV-008; 8224 al cierre de SPEC-COMP-003, 7982 al cierre de SPEC-PROV-007, 7562 al cierre de SPEC-PROV-006 y 7206 al de SPEC-PROV-005) |
| Concurrencia PostgreSQL (base de prueba) | 🟢 Pedidos B2B (`PEDIDOS_DB_TESTS=1`): **35/35** en 1314 s (18/12/2026, con las entregas de SPEC-PROV-008; antes 24/24). Caja (`CAJA_DB_TESTS=1`): 58 escenarios |
| E2E fases 0–14 (Playwright, Chromium, 1 worker) | **Cierre de SPEC-PROV-008 (18/12/2026):** la fase 14 suma 14.27 a 14.33 (entregas): 46/46 dos veces seguidas (21,8 y 22,2 min), antes de las últimas correcciones. Suite completa, con las correcciones: 227 pasaron, 1 salteado, 1 falló y 2 no corrieron (1,2 h), con la fase 14 en 46/46; falló el 7.28 de Caja (`PUT /api/configuracion` respondió 500 al cortarse su transacción, código anterior a la spec) y, repetida, la fase 7 completa pasó 26/26. **Cierre de SPEC-COMP-003 (17/12/2026):** la fase 8 suma la devolución de un presupuesto (D16): 16/16 dos veces seguidas (6,3 min cada una). Suite completa: 230 pasaron, 1 salteado, 1 falló y 6 no corrieron (57,2 min): el 12.11 de Analíticas esperaba ventas netas sin restar las devoluciones (el test sumaba solo la NC como crédito); corregido el test, la fase 12 completa pasó 14/14. **Cierre de SPEC-PROV-007 (17/12/2026):** la fase 14 suma 14.22 a 14.26 (zonas de reparto y fecha de entrega) y la limpieza del reparto: 37/37 dos veces seguidas (13,3 y 13,1 min). Suite completa: 🟢 230 pasaron, 1 salteado, 0 fallaron (55,0 min). **Cierre de SPEC-PROV-006 (16/12/2026):** la fase 14 (30 tests, con 14.20 "Generar venta" y 14.21 "Volver a reservar") pasó 30/30 dos veces seguidas; (suite E2E completa: 223 pasaron, 1 salteado, 0 fallaron, 52,9 min). **Suite completa del cierre de SPEC-PROV-005 (16/12/2026): 🟢 219 pasaron, 1 salteado, 0 fallaron (49,8 min), sin repeticiones**. La fase 14 (26 tests, con los pedidos 14.15 a 14.19) pasó 26/26 dos veces seguidas. Antes, 🟢 **la del 15/12/2026 (cierre de SPEC-PROV-004): 203 pasaron, 1 salteado, 1 falló y 8 no corrieron** (el 4.5 no pasó del login en 25 s, demora de carga; repetida la fase 4: 13/13). Antes, **la del cierre de SPEC-PROV-003: 196 pasaron, 1 salteado, 2 fallaron y 9 no corrieron** por la serie (el 10.18 esperaba 16 módulos y la tienda ahora ve "Marketplace"; el 12.5c repetía un GET sin el header de sucursal: los dos tests corregidos); repetidas las fases 10 y 12 completas: 27/27. Antes, la del cierre de SPEC-CTA-001: 173 pasaron, 1 salteado, 2 fallaron por tiempo de carga (repetidas las fases 7 y 8: 36/36). Ver [TESTING.md](TESTING.md) |
| TypeScript (`npx tsc --noEmit`) | 🟢 0 errores |
| ESLint (`npx eslint src --quiet`) | 🟢 0 errores (quedan ~1100 warnings, ver roadmap) |

El test salteado es el 5.10 (paginación de clientes): se saltea solo cuando el comercio de prueba tiene una sola página de clientes.

---

## 2. Qué es PuntoX

SaaS de gestión comercial y punto de venta para comercios argentinos: ventas con facturación electrónica de ARCA, stock por sucursal, caja, cuentas corrientes de clientes y proveedores, compras, empleados con permisos y analíticas. Cada comercio (tenant) tiene sus datos aislados y puede tener varias sucursales.

Stack: Next.js 16 · React 19 · TypeScript · HeroUI · TanStack Query · Prisma 6 · PostgreSQL (Supabase) · Supabase Auth · ARCA (`@arcasdk/core`) · Resend · Vercel. Detalle en [ARCHITECTURE.md](ARCHITECTURE.md).

**Tamaño** (18/12/2026): 78 páginas, 138 rutas de API (232 operaciones, ver [API.md](API.md)), 89 modelos de Prisma, 38 migraciones.

---

## 3. Estado por módulo

🟢 terminado y probado · 🟡 terminado con algo por verificar · ⚪ no empezado

| Módulo | Estado | Qué incluye | Doc |
|---|---|---|---|
| Ventas (POS) | 🟢 | Carrito con búsqueda en pestañas, atajos, precio especial (`código*precio`), descuentos, varias formas de pago, unificar renglones, ticket impreso con la foto de los datos tomada al emitir (la reimpresión sale igual), barra de última venta con "Reimprimir" y "Compartir", link público del comprobante (WhatsApp o copiar) con factura A4 en PDF. Desde SPEC-PROV-006, el **modo pedido** (`/ventas?pedido=`) para facturar un pedido B2B | [modules/ventas.md](modules/ventas.md) |
| Notas de Crédito, Débito y Devoluciones | 🟢 | NC desde el detalle de la factura (productos y cantidades, sin superar lo facturado); ND con importe libre; ambas A/B/C con ARCA. Desde SPEC-COMP-003 (17/12/2026), la **Devolución** no fiscal (tipo 11) corrige presupuestos y remitos con el mismo cálculo ("Devuelto: 2 de 5", link público con "Documento no válido como factura"); la NC y la devolución devuelven stock solo si el origen lo descontó (`STOCK-5`) y van a cuenta corriente para cualquier cliente identificado (`CTA-2`) | [modules/ventas.md](modules/ventas.md) |
| Facturación electrónica (ARCA) | 🟡 | CAE de Facturas, NC y ND A/B/C; punto de venta por sucursal; reproceso individual y en lote; certificados cifrados; Factura A a monotributistas con la leyenda de la Ley 27.618 y condición IVA del receptor con los códigos de ARCA (RG 5616). Las facturas del "puesto de caja separado" se autorizan al cobrarlas. **Probado en homologación** (03/12/2026): Factura A a monotributista, B a consumidor final, descuento global en A/B y cobro del puesto de caja separado. El día del comprobante (`CbteFch` y QR) se toma en hora Argentina. Falta: NC/ND A, el cobro en otro día y escanear en homologación el QR de una reimpresión hecha otro día. **Integridad y concurrencia fiscal (SPEC-FISC-003, cerrada el 14/12/2026):** coordinador por serie fiscal con lease, fencing y reserva durable, 8 estados visibles, Verificar/Recuperar/Resolver, reproceso masivo por lotes y permisos `comprobantes`/`facturacion`/`facturacion_supervision`; probado con ARCA simulado (falta probar el cliente WSFEv1 nuevo en homologación) | [modules/facturacion-afip.md](modules/facturacion-afip.md) |
| Caja y gastos | 🟢 | Una caja por sucursal, arqueo con efectivo contado obligatorio, gastos por concepto, aviso si un gasto supera el efectivo, email de cierre. Desde SPEC-PROV-006, un proveedor ve en Caja › Cobros la pestaña "Pedidos para facturar" | [modules/caja.md](modules/caja.md) |
| Clientes y cuenta corriente | 🟢 | DNI o CUIT validado, condición de IVA, límite de crédito, cobros. **Plazo de pago y deuda vencida (SPEC-CTA-001, cerrada el 14/12/2026):** plazo por cliente y vencimiento en la venta, un solo saldo en cuentas corrientes, listado, POS y resumen diario, vencido y días de atraso, cobro aplicado a una factura y estado de pago de cada factura; el POS avisa la deuda vencida sin bloquear | [modules/clientes.md](modules/clientes.md) |
| Proveedores y compras | 🟢 | CUIT validado, cuenta corriente, compras que suben stock y costos y recalculan precios | [modules/proveedores.md](modules/proveedores.md), [modules/compras.md](modules/compras.md) |
| Catálogo y stock | 🟢 | Artículos y combos, códigos únicos, marcas/rubros/unidades sin repetidos, listas de precios, actualización masiva, stock por sucursal, fotos WebP y cache por código de barras. Desde SPEC-PROV-005, lo reservado por pedidos B2B: "Reservado: N", el POS vende solo el disponible y bajar el stock por debajo de lo reservado pide confirmación | [modules/productos.md](modules/productos.md) |
| Multi-sucursal | 🟢 | Sucursal activa por usuario, activar/desactivar, punto de venta propio, filtro en analíticas. Desde SPEC-PROV-007, localidad opcional de la sucursal (la usan los proveedores para la fecha de entrega) | [modules/sucursales.md](modules/sucursales.md) |
| Empleados, roles y auditoría | 🟢 | Alta con contraseña o invitación por email, dueño del comercio protegido, roles con permisos, auditoría (también de eliminaciones) | [modules/empleados-roles.md](modules/empleados-roles.md) |
| Permisos | 🟢 | Tres niveles por módulo; revisión de permisos de toda la API (27/11/2026) | [modules/permisos.md](modules/permisos.md) |
| Autenticación y seguridad | 🟢 | Login del lado del servidor, límites de pedidos, bloqueo por intentos, 2FA, sesiones y dispositivos, recuperar contraseña | [modules/autenticacion.md](modules/autenticacion.md), [SECURITY.md](SECURITY.md) |
| Configuración | 🟢 | Perfil del negocio (guardado atómico), preferencias de venta, datos fiscales, branding, seguridad, notificaciones | [modules/configuracion.md](modules/configuracion.md) |
| Dashboard y analíticas | 🟢 | Ventas netas con NC, ND y devoluciones, hora Argentina, filtro por sucursal, alertas de stock, tarjetas de ARCA | [modules/analiticas.md](modules/analiticas.md) |
| Notificaciones y emails | 🟢 | In-app (stock, crédito, seguridad, límite de plan, vencimiento); emails de resumen diario, cierre de caja y vencimiento | [modules/notificaciones.md](modules/notificaciones.md) |
| Planes y suscripción | 🟢 | Básico / Intermedio / Pro con límites, avisos de vencimiento, 7 días de gracia y bloqueo | [modules/saas.md](modules/saas.md) |
| Panel del superadmin | 🟢 | Comercios (con su tipo, tienda o proveedor, y filtro por tipo), planes (para tiendas, proveedores o ambos), renovación, reset de tienda, transferir propiedad, cache de imágenes | [modules/saas.md](modules/saas.md) |
| PWA instalable | 🟢 | Manifest con `id` y `start_url: /dashboard`; cartel para instalar en el login y el dashboard (Chrome, Edge y Safari de iPhone) que recuerda la respuesta en el navegador. Sin service worker (confirmado en Android y en la computadora) ni modo sin conexión. Falta probar en iPhone | [modules/autenticacion.md](modules/autenticacion.md) |
| Landing y SEO | 🟡 | Landing, imagen para compartir generada, `robots.txt` y `sitemap.xml` públicos, JSON-LD sin calificaciones inventadas. **Falta** verificar el dominio en Search Console | [guias/seo.md](guias/seo.md) |
| Portal de Proveedores / Marketplace B2B | 🔵 | 26 specs SDD aprobadas (la 23 descartada; la 4 y la 5 pospuestas). **Implementadas:** la spec 1, `SPEC-VENT-001` (núcleo de ventas y compras, caja de la sucursal, 09/12/2026), la spec 2, `SPEC-PROV-002` (14/12/2026) la spec 3, `SPEC-CTA-001` (plazo de pago y deuda vencida, 14/12/2026, núcleo; ver Clientes y cuenta corriente) y la spec 6, `SPEC-PROV-003` (vínculos entre proveedor y tienda: invitación por link con página pública, solicitud por CUIT, estados, "Tiendas vinculadas" y "Mis proveedores", 15/12/2026; [módulo](modules/vinculos-comerciales.md)), la spec 7, `SPEC-PROV-004` (publicaciones del proveedor con unidad de venta, mínimo y múltiplo, y el catálogo de la tienda en "Marketplace" con su precio y el stock del depósito de pedidos, 15/12/2026; [módulo](modules/publicaciones-proveedor.md)) y la spec 8, `SPEC-PROV-005` (pedidos B2B con reserva de stock: carrito por proveedor con monto mínimo, condición de pago y retiro en el local, reserva en el depósito de pedidos, revisión, bandeja "Pedidos" del proveedor con aceptar y rechazar, pedido interno, "Mis pedidos" de la tienda con la línea de tiempo, y el POS que no vende lo reservado, 16/12/2026; [módulo](modules/pedidos-b2b.md)) y la spec 9, `SPEC-PROV-006` ("Generar venta": el POS en modo pedido factura el pedido en un clic, descuenta el stock y libera la reserva en la misma transacción; "Pedidos para facturar" en Caja › Cobros; la tienda ve la factura con su link; vencimiento de la reserva con tarea diaria y "Volver a reservar", 16/12/2026; [módulo](modules/pedidos-b2b.md#10-del-pedido-a-la-venta-spec-prov-006)). **Con la spec 9 se cerró la etapa 1.** De la etapa 2 está implementada la spec 10, `SPEC-PROV-007` (zonas de reparto con sus días, horario de corte, días de preparación y fechas sin reparto en "Reparto"; la tienda ve en el carrito cuándo le llega o cuándo puede retirar; el pedido guarda la fecha y la zona, que solo se corren para adelante al aceptar y al facturar; el aviso de facturado dice el día, 17/12/2026; [módulo](modules/reparto.md)) y la spec 25, `SPEC-COMP-003` (núcleo: la Devolución no fiscal de presupuestos y remitos, `crearNotaCredito()` y `crearDevolucion()` con sucursal explícita y `DescontoStock`, 17/12/2026; [módulo](modules/ventas.md#4-notas-de-crédito-devoluciones-y-notas-de-débito)), y la spec 11, `SPEC-PROV-008` (entregas: cargas con su hoja impresa, paradas entregadas, parciales o no entregadas, cobro aplicado a la factura, entregar en el local, anular, pendientes para la caja y `registrarBaja()`, 18/12/2026; [módulo](modules/entregas.md)); sigue el paso 12, la spec 12 (recepción de la tienda). La spec 2 trajo: el proveedor como tipo de comercio (`Tenant.Tipo`), Plan Proveedor (`PlanSaaS.TipoComercio`), un solo lugar para pantallas, permisos y onboarding por tipo (`modulos.ts`), `getAuthContext` con `tipoComercio` y el perfil comercial básico (`/portal-proveedor/perfil`); para una tienda no cambia nada. El núcleo transversal que vive en la carpeta del portal (`SPEC-CAJA-001`, `SPEC-CAJA-002`) y `SPEC-FISC-003` también están implementados. El resto, sin código | [modules/portal-proveedor.md](modules/portal-proveedor.md), [modules/reparto.md](modules/reparto.md), [modules/entregas.md](modules/entregas.md), [Specs/portal-proveedores/](../Specs/portal-proveedores/README.md) |

**Descartado:** Factura E / Factura M (30/11/2026), desbloqueo automático por intentos (27/11/2026), cambio de email del usuario, envío de comprobantes y estados de cuenta por email (por ahora).

---

## 4. Testing

| Suite | Dónde | Estado |
|---|---|---|
| Unitarios y de integración | `src/**/*.test.ts(x)` | 🟢 8961 verdes y 133 salteados (18/12/2026, cierre de SPEC-PROV-008; 8224 al de SPEC-COMP-003) |
| Concurrencia de pedidos B2B (PostgreSQL) | `src/lib/pedidos/pedidos.concurrent.test.ts`, salteado sin `PEDIDOS_DB_TESTS=1`; usa los comercios propios "PROV-005 concurrencia" | 🟢 24/24 en 451 s (16/12/2026, cierre de SPEC-PROV-006, base de prueba, con autorización) |
| E2E "journey" | `e2e/journey/` (+ `e2e/auth/login-completo.spec.ts` y `global-setup.ts`) — 15 fases (la fase 14, de SPEC-PROV-003 a SPEC-PROV-008, usa un segundo comercio de prueba, "Proveedor E2E PuntoX"; 46 tests en la fase y 231 en `e2e/journey/`) | Cierre de SPEC-PROV-008 (18/12/2026): fase 14 46/46 dos veces seguidas (21,8 y 22,2 min); suite completa 227 pasaron, 1 salteado, 1 falló y 2 no corrieron (1,2 h), con la fase 14 en 46/46; falló el 7.28 de Caja (`PUT /api/configuracion` respondió 500 al cortarse su transacción, código anterior a la spec) y, repetida, la fase 7 completa pasó 26/26. Cierre de SPEC-COMP-003 (17/12/2026): fase 8 con la devolución de un presupuesto (E2E: fase 8 16/16 dos veces seguidas (6,3 min cada una); suite completa 230 pasaron / 1 salteado; el 12.11 se corrigió y la fase 12 pasó 14/14); suite completa (E2E: fase 8 16/16 dos veces seguidas (6,3 min cada una); suite completa 230 pasaron / 1 salteado; el 12.11 se corrigió y la fase 12 pasó 14/14). Cierre de SPEC-PROV-007 (17/12/2026): fase 14 37/37 dos veces seguidas (13,3 y 13,1 min); suite completa 🟢 230 pasaron, 1 salteado, 0 fallaron (55,0 min). Cierre de SPEC-PROV-006 (16/12/2026): fase 14 30/30 dos veces seguidas; (suite E2E completa: 223 pasaron, 1 salteado, 0 fallaron, 52,9 min). Corrida completa del cierre de SPEC-PROV-005 (16/12/2026): 🟢 219 pasaron, 1 salteado, 0 fallaron (49,8 min), sin repeticiones. Fase 14: 26/26 dos veces seguidas. La anterior (15/12/2026): 🟢 203 pasaron + 1 salteado (el total de la corrida incluye los smoke sueltos de `e2e/`); la fase 4 repetida en verde tras una demora del login |
| E2E del cartel de instalación | `e2e/pwa/cartel-instalar.spec.ts` — 5 tests, sin sesión | 🟢 5/5 (05/12/2026, fuera de la suite de 14 fases) |

Cómo correrlos y convenciones: [TESTING.md](TESTING.md).

---

## 5. Pendientes en una línea

- **Antes de producción:** definir precios y límites finales de los planes; probar en homologación las NC/ND A y el cobro de una factura del "puesto de caja separado" en otro día.
- **Seguridad (decisiones):** pedir cambio de contraseña a los usuarios y evaluar el aviso de la Ley 25.326 por el incidente del 26/11/2026.
- **Calidad:** ~1100 warnings de ESLint, refactor de pantallas largas, optimización de consultas.
- **Infraestructura:** Sentry, logging estructurado, caché distribuido, documentación OpenAPI.
- **Siguiente funcionalidad:** Portal de Proveedores.

Detalle y orden en [ROADMAP.md](ROADMAP.md).
