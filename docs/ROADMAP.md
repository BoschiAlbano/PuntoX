# 🎯 Roadmap y Próximos Pasos — PuntoX

**Estado Actual:** 🟢 9/10
**Objetivo:** 🟢 10/10
**Última actualización:** 25 de noviembre de 2026

> Para el detalle módulo por módulo ver [ESTADO_ACTUAL.md](ESTADO_ACTUAL.md).
> Este documento lista solo lo que falta y en qué orden conviene hacerlo.

---

## ✅ Resuelto desde el roadmap anterior (dic. 2024)

| Ítem | Estado |
|---|---|
| Eliminar fallbacks `tenantId \|\| 1` | ✅ No queda ninguno en `src/` |
| Transacciones en productos (POST/PATCH) | ✅ |
| Migrar endpoints a `handleError` | ✅ 86 de 94 rutas (las 8 restantes son auth internas, cron y `api/test`) |
| Tests unitarios | ✅ 596/596 en verde (146 archivos en `src/`) |
| Enforcement de Planes SaaS (API + UI) | ✅ Implementado, falta prueba manual |
| Búsqueda en pestañas POS (Carrito / Buscar) | ✅ Commit `4cdefce` |
| Notas de Crédito A/B/C (ARCA) | ✅ |
| Paginación, filtros por URL, actualización masiva de precios | ✅ |
| Errores de TypeScript | ✅ `npx tsc --noEmit` limpio (25/11/2026) |

---

## 🔴 Prioridad 1 — Cerrar cabos sueltos

- [x] **Planes Básico / Intermedio / Pro** (27/11/2026): límites verificados contra la base real; `/admin/planes` con campos validados en lugar de JSON a mano; ARCA incluido en todos; Premium renombrado a Pro (todo ilimitado). Ver [saas/planes-saas.md](saas/planes-saas.md).
- [x] **Prueba manual de planes** (30/11/2026) en "Test Plan Basico": se bloquean la 2da sucursal, el 4to usuario y los artículos (probado bajando el límite a 1 y restaurándolo a 1.000). El botón "Nuevo" ahora se ve con un candado y al tocarlo avisa "Llegaste al límite de tu plan" (antes quedaba apagado sin fondo).
- [ ] **Definir límites y precios de cada plan** antes de salir a producción (hoy de ejemplo: $25.000 / $40.000 / $60.000; el Intermedio tiene 1 sucursal a propósito por ahora).
- [x] **Interruptor "Alertar nuevo dispositivo"** — ahora visible en Configuración › Seguridad (se había quitado de la pantalla en un refactor) y conectado al aviso in-app de dispositivo nuevo. Activado por defecto.
- [x] **Landing / SEO** (27/11/2026): imagen para compartir generada por código (`src/app/opengraph-image.tsx` y `twitter-image.tsx`, 1200x630, fuentes de la landing). `robots.txt` y `sitemap.xml` redirigían al login (también en producción) y Google no podía leerlos: ahora son públicos en el proxy. `robots` excluye las rutas reales de la app (antes `/(dashboard)/`, que no es una ruta) y se borró el `public/robots.txt` duplicado; el sitemap ya no lista `/login` ni `/register` (no existen). Todo con `www.puntox.com.ar`. Se quitaron el handle `@puntox` y los links de redes de ejemplo. Se borró la página de prueba `/pruebas`.
- [ ] Agregar las redes reales (X, Instagram, LinkedIn) a la metadata y al JSON-LD de la landing cuando existan.

## 🔴 Prioridad 2 — Seguridad

**Incidente 26/11/2026** — `.env` con credenciales reales estuvo en el repo público desde el 08/12/2025:
- [x] Credenciales rotadas (contraseña de la base, claves de Supabase con las *legacy* desactivadas, `CRON_SECRET`) y `.env` fuera del repo.
- [x] Revisión de la base: tabla de sondeo `hermes_probe_1a3f99ad` creada con acceso directo a Postgres (entre 18/03/2026 y 26/11/2026) y usuario de Auth de Burp Collaborator (`oastify.com`, 25/07/2026): ambos borrados. Sin roles, funciones, triggers ni esquemas ajenos. La API REST pública de Supabase no expone tablas (`anon`/`authenticated` sin permisos).
- [x] Eliminada `POST /api/auth/register`: era pública y permitía crear un empleado confirmado en cualquier comercio (no se usaba).
- [x] Registro público de Supabase desactivado (`disable_signup: true`, verificado 26/11/2026).
- [ ] Pedir a los usuarios que cambien su contraseña (los hashes pudieron copiarse).
- [ ] Evaluar aviso a titulares de datos (Ley 25.326) si la base contiene datos reales de clientes.

- [x] **Rate limiting en rutas públicas de `/api/auth`** (`src/lib/rateLimit.ts`, tabla `RateLimit` en Postgres, IP/usuario hasheados): login 20/min por IP y 10/15 min por usuario (este se reinicia con un login correcto); recuperar contraseña 5/h por IP y 3/h por usuario. Respuesta 429 con `Retry-After`.
- [x] Cron `cleanup-sesiones` acepta GET (Vercel Cron usa GET; antes respondía 405 y nunca corría). Además purga `RateLimit`.
- [x] **Login del lado del servidor** (`POST /api/auth/login`, 27/11/2026): el bloqueo por intentos fallidos ahora se aplica de verdad y el email no sale del servidor. Se eliminaron las rutas públicas `get-email-by-username` (revelaba el email) y `registrar-intento-fallido` (permitía bloquear cuentas ajenas).
- [x] `security_sb_forwarded_for_enabled` activado en Supabase (27/11/2026): sus límites propios usan la IP real del usuario (header `Sb-Forwarded-For` que manda `/api/auth/login` con la clave secreta) y no la de Vercel.
- ~~Desbloqueo automático tras N minutos~~ — **descartado** (27/11/2026): el bloqueo por intentos queda hasta que un administrador desbloquea la cuenta. Desde el login del lado del servidor ya no se pueden bloquear cuentas ajenas por una ruta pública, y el límite por usuario frena los intentos.
- [x] **Dueño del comercio** (27/11/2026) — `Tenant.UsuarioDuenoId` (migración `20261127200000_tenant_dueno`; los comercios existentes tomaron como dueño al primer administrador). Otros administradores no pueden bloquearlo, cambiarle la contraseña, editarlo ni eliminarlo (`src/lib/tenant/dueno.ts`); el dueño no se puede eliminar. Insignia "Dueño" en Empleados y en el panel del superadmin, que es el único que transfiere la propiedad ("Hacer dueño", auditado como `TRANSFERIR_PROPIEDAD`).
- [x] **Límite de pedidos en las APIs con sesión** (30/11/2026) — `LIMITES_API` en `src/lib/rateLimit.ts`. Escrituras (POST/PUT/PATCH/DELETE): 120 por minuto por usuario, en `getAuthContext` (las lecturas no se cuentan). Más estrictos donde hay costo: invitaciones por email 20/hora por comercio (cupo de Resend), búsqueda de fotos en OpenFoodFacts 30/min por usuario, ARCA 30/min por comercio y reproceso en lote 5 cada 5 min. Responde 429 con `Retry-After`.
- [x] **Revisión de permisos** (27/11/2026) — inventario de los 164 métodos de `/api`. Corregido:
  - **Crítico:** un administrador de comercio podía cambiar un rol común a tipo SUPERADMIN (el PATCH de roles no lo impedía) y entrar al panel de la plataforma. Verificado en la base que nadie lo usó.
  - `x-sucursal-id`: para administradores no se validaba que la sucursal fuera de su comercio.
  - Tasas de IVA (catálogo global): cualquier comercio podía cambiarlas o borrarlas para todos → solo superadmin.
  - Venta, cobro y edición de empleado aceptaban un cliente o rol de otro comercio; productos y clientes, marca/rubro/unidad/lista de precios/componentes de otro comercio (`src/lib/tenant/pertenencia.ts`).
  - Permisos faltantes: certificados y puntos de venta ARCA, verificar ARCA, editar comprobante rechazado, reprocesar facturas, completar onboarding, nombre del comercio.
  - Eliminados: `POST /api/auditoria-empleados` (permitía cargar entradas falsas) y la ruta `/api/test`.
  - Test que fija el permiso de cada ruta corregida: `src/app/api/permisos-rutas.test.ts`.
- **Dashboard visible para todos los usuarios** — decidido (27/11/2026): `/api/dashboard/*` (ventas del día, medios de pago, más vendidos) queda solo con sesión; cualquier empleado ve el resumen de su sucursal.

## 📧 Envío de emails

Emails de Auth (recuperar contraseña, invitaciones) vía Supabase con SMTP de Resend (`mail.puntox.com.ar`); emails propios de la app (resumen diario, cierre de caja, vencimientos) vía API de Resend (`src/lib/email/`). Plan gratis de Resend: 100 emails/día.

**Requisito previo**
- [x] Dominio `mail.puntox.com.ar` verificado en Resend (SPF/DKIM/DMARC en Vercel DNS) y conectado como SMTP de Supabase; plantillas en `docs/email-templates/`.

**1. Acceso y cuenta** — vía Supabase Auth (plantillas de Supabase + SMTP propio)
- [x] **"Olvidé mi contraseña"** — `/recuperar-contrasena` → `POST /api/auth/recuperar-contrasena` → email → `/auth/confirm` (`verifyOtp`) → `/restablecer-contrasena` (pide 2FA si está activo y cierra todas las sesiones). Usuarios con email interno (`@puntox.com`) siguen dependiendo del admin.
- [x] **Invitación de empleados** — en el alta, "Invitar por email" (`inviteUserByEmail` con usuario y comercio en el email) → `/auth/confirm` → "Creá tu contraseña" → login con el usuario precargado. Botón "Reenviar invitación" en la tabla (si Supabase rechaza la reinvitación, envía un link de recuperación). Si falla la base al crear el empleado, se borra el usuario de Auth.
- [x] **Alta de comercio por invitación** — el SuperAdmin elige "Invitar por email" (por defecto) y el dueño elige su contraseña (mismo flujo que empleados). Reemplaza "confirmación de email" y "bienvenida". Además: el nombre de usuario se valida globalmente antes de crear la cuenta y, si falla la base, se borra la cuenta de Auth.
- ~~Cambio de email~~ — descartado: la app no permite cambiar el email de un usuario.

**2. Seguridad** — solo notificaciones in-app, sin email (`src/lib/notificaciones/seguridad.ts`)
- [x] **Inicio de sesión desde dispositivo nuevo** — al usuario, si el comercio tiene activado `AlertarNuevoDispositivo` (navegador nunca usado antes por ese usuario; el primer inicio de sesión no cuenta).
- [x] **Cuenta bloqueada por intentos fallidos** — a los administradores.
- [x] **Contraseña cambiada por un admin** — al empleado.
- [x] **2FA activado / desactivado** — al usuario; si se desactiva, también a los administradores. `POST /api/auth/mfa-evento` verifica el estado real en Supabase antes de notificar.

**3. Notificaciones operativas** — envío desde la app (hoy solo in-app)
- [x] **Resumen diario por email** — 07:00 (Argentina) con el día anterior completo (antes resumía un día corrido 3 h por usar UTC). Email a administradores solo si hubo ventas; la notificación in-app siempre (`src/lib/resumen/diario.ts`).
- [x] **Email al cerrar caja** — arqueo (efectivo esperado/contado/diferencia), ventas por medio de pago, salidas y ganancia; interruptor propio `NotificacionesCierreCaja` (migración `20261126220000_notificaciones_cierre_caja`); se envía en segundo plano con `after()` (`src/lib/caja/emailCierre.ts`).
- [ ] Elegir la hora del resumen diario por comercio — **postergado hasta pasar a Vercel Pro** (cron cada hora). Por ahora todos a las 07:00 (Argentina) con el día anterior. Idea: campo `HoraResumenDiario` en Configuración y cron horario que procese los comercios cuya hora ya llegó (el resumen ya evita duplicados por fecha).
- [x] **Detalle en el resumen diario** — stock bajo (los 5 más críticos + total), clientes sobre su límite de crédito (saldo de cta. cte. > `MontoMaximoCtaCte`) y cajas cerradas con diferencia en el arqueo.

**4. Suscripción SaaS (PuntoX → comercios)**
- [x] **Aviso de vencimiento** — email + notificación + banner a los 7 días, 1 día y al vencer, con botón "Renovar por WhatsApp" ([saas/avisos-vencimiento.md](saas/avisos-vencimiento.md)). Política: solo avisos, sin bloqueo.
- [x] **Bloqueo al vencer / al desactivar** (27/11/2026) — reglas en `src/lib/suscripcion/vencimiento.ts`:
  - Vence → 7 días de gracia con el banner rojo y el botón de WhatsApp; el sistema se usa normal.
  - Día 8 → **bloqueo total**: `getAuthContext` responde 403 (`SUSCRIPCION_BLOQUEADA`), el login lo rechaza con el botón de WhatsApp, y los usuarios conectados van a `/suscripcion-vencida` (heartbeat o al cargar). El superadmin nunca se bloquea.
  - Desactivado a mano (`EstaActivo = false`) → bloqueo total igual.
  - Avisos: 7 días antes, 1 día antes, al vencer (con fecha de bloqueo), último día de gracia y el día del bloqueo.
  - **Renovar** (+30 días): al día o en gracia, desde el vencimiento; ya bloqueado, desde hoy. Al renovar, el acceso vuelve en menos de 30 s (cache).
  - Los pagos se arreglan por fuera (sin pasarela) y el superadmin renueva desde `/admin/tenants/[id]`.
- [x] `GET /api/admin/check-subscriptions` y `configuracion/perfil` / `preferencias-venta` solo para superadmin (27/11/2026). Las dos últimas tomaban el comercio de `user_metadata`, editable por el usuario.
- [x] Bienvenida al registrar el comercio — cubierta por el alta por invitación.
- [x] **Límite del plan alcanzado** — notificación in-app a los administradores al llegar al máximo de sucursales, usuarios o artículos (sin email; no se repite mientras esté sin leer).

**5. Comercio → clientes finales** (funcionalidades nuevas)
- ~~Enviar factura/comprobante por email~~ — descartado por ahora.
- ~~Estado de cuenta corriente / recordatorio de saldo~~ — descartado por ahora.
- [ ] Notificaciones de pedidos B2B — después del Portal de Proveedores.

## 🟡 Prioridad 3 — Testing

- [x] **Tests de rutas de API** — 266/266 en verde (25/11/2026). Destapó un bug real ya corregido: un Administrador no podía cambiar la contraseña de otro empleado (`api/empleados/cambiar-password`).
- [x] **Tests de componentes y `lib/`** — suite completa 596/596 en verde (25/11/2026).
- [x] Tipo `Sucursal` en `src/hooks/useSucursales.ts` ahora declara `Id` (como la API); `UsuarioForm` ya no usa `s.Id || s.id`.
- [x] Tests de `api/configuracion/seguridad/sesiones/cerrar-otras`. Además: si no identifica la sesión actual ya no cierra todas (incluida la propia); responde 409. Usa `sessionIdDesdeCookies` como el heartbeat.

### E2E

Estado en [e2e/journey/README.md](../e2e/journey/README.md): las 14 fases escritas (30/11/2026). Pendientes (`test.fixme`) por errores de la app: ver abajo.

- [x] Fase 7 — Caja
- [x] Fase 8 — Ventas (incluye Nota de Débito y de Crédito)
- [x] Fase 5 — Clientes
- [x] Fase 6 — Proveedores
- [x] Fase 9 — Compras
- [x] Fase 10 — Empleados y Roles
- [x] Fase 11 — Sucursales
- [x] Fases 12, 13 — Analytics y Viaje completo
- [x] **Errores encontrados por las fases 11–13** (01/12/2026, detalle en `e2e/journey/README-fase-11.md`, `-12.md` y `-13.md`): todos corregidos.
- [x] **Auditoría de empleados eliminados** (01/12/2026) — la eliminación se auditaba apuntando al empleado y al usuario ya borrados: la clave foránea la rechazaba y el registro se perdía (nunca quedó ninguno). Ahora queda con el nombre, mail e ids en el detalle.
- [x] **Dashboard: alertas de stock y tarjetas de ARCA** (01/12/2026) — la tarjeta "Alertas" abre la lista de inventario crítico. "Pendientes" y "Rechazadas" cuentan facturas, NC y ND de la sucursal sin autorizar o con error de ARCA en los últimos 5 días y llevan a Caja; "Estado" muestra la configuración de la facturación electrónica (`/api/dashboard/arca`). "Gastos del día" y "Neto del día" usan los gastos de todas las cajas del día, no solo la abierta.

- [x] **Código de barras único** (30/11/2026) — no puede repetirse entre productos activos del comercio (alta, edición y reactivación; igual que el código interno). `src/lib/productos/codigos.ts`.
- [x] **Cierre de caja con monto obligatorio** (30/11/2026) — hay que escribir el efectivo contado (0 si no quedó); antes un campo vacío cerraba como $0.
- [x] **Nota de Crédito desde la factura** (30/11/2026) — se quitó del punto de venta, donde la factura se indicaba solo por número (cada tipo numera aparte y podía quedar asociada a otra). Botón en el detalle de la factura: productos y cantidades a devolver, con precios, descuento y letra de la factura; no se puede acreditar más de lo facturado (`POST /api/comprobantes/nota-credito`, cálculo en `src/lib/comprobantes/notaCredito.ts`).
- [x] **Aviso de gasto o compra mayor al efectivo en caja** (30/11/2026; compras 01/12/2026) — informa y deja confirmar.
- [x] **Edición de clientes y proveedores** (30/11/2026) — la pantalla de edición mostraba el primer registro de la lista (la API ignoraba `?Id=`); en clientes además no cargaba condición de IVA, ubicación ni cuenta corriente.
- [x] **Perfil del negocio sin guardados a medias** (01/12/2026) — nombre y dominio del comercio se guardan en la misma transacción que la configuración (`PUT /api/configuracion` con `tenant`); si falta un dato obligatorio no se guarda nada. El logo se sube después y, si falla, avisa que los datos sí se guardaron. Dominio repetido entre comercios → aviso claro.
- [x] **Marcas, rubros y unidades sin nombres repetidos** (01/12/2026) — alta, edición y reactivación rechazan el nombre de otro registro activo (sin distinguir mayúsculas, acentos ni espacios); si coincide con uno desactivado, sugiere reactivarlo. Los errores se ven también al crearlos desde Productos y Combos (antes mostraban "[object Object]"). `src/lib/catalogos/descripcionRepetida.ts`.
- [x] **Sucursales: acciones e inactivas** (01/12/2026) — la tabla tiene Ver (perfil con el equipo), Editar y Activar/Desactivar; "Mostrar inactivos" permite reactivarlas. Una sucursal inactiva no cuenta para el límite del plan (reactivarla sí lo controla); no se puede desactivar la principal ni una con la caja abierta. El nombre repetido avisa si es de una inactiva o eliminada (`src/lib/sucursal/nombreDuplicado.ts`).
- [x] **Filtro por sucursal en Analíticas** (01/12/2026) — selector "Sucursal" (con "Todas las sucursales"); un administrador elige cualquiera del comercio y un empleado las asignadas. Se aplica a KPIs, gráficos y datos complementarios (`?sucursal=<Id>`, `src/lib/analiticas/filtroSucursal.ts`).
- [x] **Números de Analíticas, Dashboard y resumen diario** (01/12/2026) — una sola definición de ventas netas (`src/lib/analiticas/ventas.ts`): ventas + ND − NC, sin volver a restar el descuento, sin compras ni cobros de cuenta corriente. Corrige Ingresos Netos, IVA Facturado, Margen, medios de pago, "Ventas del día" y el resumen diario por email (contaba dos veces las ventas a cuenta corriente). Días y meses en hora Argentina (antes, después de las 21 h las ventas caían en el día siguiente).
- [x] **Método de pago al quitar un pago** (01/12/2026) — en Ventas y Compras, quitar el único pago dejaba el selector en "Tarjeta" y el siguiente cobro se registraba como tarjeta aunque fuera efectivo. Ahora vuelve al método del pago quitado.
- [x] **Mismo producto en dos renglones** (30/11/2026) — en Ventas y Compras fallaba al guardar ("Uno o más productos no fueron encontrados"): pasaba con precio especial (`código*precio`) o con "unificar renglones" desactivado.
- [x] **CUIT de clientes** (30/11/2026) — el documento admite DNI (7-8) o CUIT (11, con dígito verificador), guardado solo con números (`src/lib/validations/documento.ts`, migración `20261130180000_documento_cuit`). Un comprobante A sin CUIT no se envía a ARCA y avisa. El ticket muestra el documento del cliente.
- [x] **CUIT de proveedores** (30/11/2026) — 11 dígitos con dígito verificador, guardado solo con números; la búsqueda acepta guiones. Los ya cargados no cambian: al editar uno inválido hay que corregirlo (en "PuntoX - Administración" hay 5, parecen datos de ejemplo).
- [x] **ARCA con descuento global (A/B)** (30/11/2026) — neto e IVA se calculan con el descuento del comprobante y cierran al centavo con el total (verificado con tests; falta probarlo en homologación).
- [x] **Conceptos de gasto sin repetir** (30/11/2026) — sin distinguir mayúsculas, acentos ni espacios. Los errores de gastos muestran el mensaje de la API.

## 🟡 Prioridad 4 — Funcionalidades nuevas

- [ ] **Portal de Proveedores & Marketplace B2B** — spec `SPEC-PROV-001` escrita, sin código ([features/portal-proveedores-marketplace.md](features/portal-proveedores-marketplace.md)).
- [x] **Notas de Débito A/B/C (ARCA)** (30/11/2026) — botón "Nota de Débito" en el detalle de una Factura A/B/C ya cobrada (y autorizada, si el comercio usa ARCA). Importe libre: concepto, importe con IVA incluido, alícuota (21 / 10,5 / 27; la C no discrimina IVA) y forma de cobro (cuenta corriente, efectivo o transferencia). La letra sale de la factura y se envía a ARCA con la factura asociada (códigos 2/7/12). Suma a la caja y al saldo de cuenta corriente; no mueve stock. Tipo local `NOTA_DEBITO = 10`, tabla `Comprobante_NotaDebito` y renglones sin artículo (`DetalleComprobante.ArticuloId` opcional), migración `20261130120000_nota_debito`. `POST /api/comprobantes/nota-debito`. El detalle del comprobante muestra "Corrige a Factura X" y las notas de débito de cada factura; el ticket lleva la letra. También se corrigió el ticket de la Nota de Crédito (al emitirla y al reimprimirla): salía sin letra y el QR con el código de Factura B. Con CAE, el ticket imprime el número que autorizó ARCA (antes el interno, que puede no coincidir). Al emitir una NC con `comprobanteAsociadoId`, la factura ahora se busca dentro del comercio.
- [x] **Reset de tienda** (27/11/2026) — solo superadmin, desde `/admin/tenants/[id]` (zona de peligro), confirmando con el nombre exacto del comercio. Borra todos los movimientos (comprobantes, facturas electrónicas incluidas las de ARCA, cajas, gastos, cheques, cuentas corrientes, bajas, numeración local) en una sola transacción y deja el stock en cero; conserva productos, clientes, proveedores, empleados, sucursales y configuración. Audita (`RESET_TIENDA`) y avisa a los administradores del comercio. `src/lib/tenant/reset.ts` (con modo `simular`, validado contra la base real). Por ahora sin "desde una fecha".
- [x] ~~**Factura E / Factura M (ARCA)**~~ — descartado (30/11/2026): no se implementa en el sistema.

## 🟢 Prioridad 5 — Calidad de código

- [x] **ESLint — errores**: 13 → 0 (25/11/2026).
- [ ] **ESLint — warnings**: ~1100, mayormente `any` y variables sin usar.
- [x] `console.log` en el servidor: quedan solo los resúmenes de los crons. Se quitaron los de ARCA, que volcaban el comprobante y la respuesta de AFIP (datos del cliente) en los logs. Los `console.error/warn` de fallas se mantienen.
- [ ] Refactor de pantallas largas: ventas, empleados, configuración.
- [ ] Optimización de queries (N+1, índices faltantes).

## ⚪ Infraestructura (backlog)

- [ ] Monitoreo con Sentry
- [ ] Logging estructurado
- [ ] Caché distribuido (Redis / Upstash)
- [ ] Documentación API interactiva (Swagger / OpenAPI)
