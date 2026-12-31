# 🗺️ Roadmap — PuntoX

**Actualizado:** 23 de diciembre de 2026

Solo lo que **falta**, en orden de prioridad. Lo terminado pasa a [CHANGELOG.md](CHANGELOG.md) con su fecha; el estado general está en [ESTADO_ACTUAL.md](ESTADO_ACTUAL.md).

**Punto de partida:** todo lo construido está terminado y probado (1158/1158 unitarios, E2E fases 0–13 en verde, `tsc` y ESLint sin errores al 03/12/2026).

---

## 🔴 1. Antes de salir a producción

- [ ] **A verificar con el contador: IVA contenido en el ticket** (Ley 27.743 de transparencia fiscal al consumidor). Hoy el ticket a consumidor final no lo informa. De paso, si el ticket tiene que mostrar la condición IVA del comercio, Ingresos Brutos y el inicio de actividades (hoy no los imprime; [SPEC-COMP-001](../Specs/datos-impresion-comprobante/spec.md) Q2).
- [ ] **Definir límites y precios de cada plan.** Hoy son de ejemplo: $25.000 / $40.000 / $60.000; el Intermedio tiene 1 sucursal a propósito. Falta también el **Plan Proveedor** (el superadmin lo carga desde `/admin/planes` con Para = Proveedores; precio a definir por el negocio). Ver [modules/saas-planes.md](modules/saas-planes.md).
- [ ] **Probar en homologación de ARCA** lo que queda (el resto se probó el 03/12/2026, ver [CHANGELOG](CHANGELOG.md)):
  - una factura del modo "puesto de caja separado" cobrada **otro día** que el de emisión;
  - una Nota de Crédito y una de Débito A sobre una factura autorizada ([archivo/nota-credito-afip.md](archivo/nota-credito-afip.md): falta confirmar el `Cuit` de `CbtesAsoc`);
  - **el cliente WSFEv1 propio de SPEC-FISC-003** (`wsfev1.client.ts`: último autorizado, solicitud de CAE y consulta con timeout de 25 s): todas sus pruebas usaron ARCA simulado, nunca ARCA real. Probar a mano en homologación una factura, `Verificar en ARCA` y `Recuperar` sobre un comprobante ya autorizado, y un timeout provocado (ver [modules/facturacion-afip.md](modules/facturacion-afip.md#510-limitaciones-conocidas)).
- [ ] Agregar las redes reales (X, Instagram, LinkedIn) a la metadata y al JSON-LD de la landing cuando existan.

## 🔴 2. Seguridad — decisiones pendientes

Por el incidente del 26/11/2026 ([SECURITY.md](SECURITY.md#3-incidente-del-26112026)):

- [ ] Pedir a los usuarios que cambien su contraseña (los hashes pudieron copiarse).
- [ ] Evaluar el aviso a los titulares de datos (Ley 25.326) si la base contiene datos reales de clientes.

Menores:

- [ ] Decidir qué hacer con los modelos sin uso `TokenCsrf` y `Codigo2FA`: borrarlos en una migración o implementar CSRF y códigos de respaldo del 2FA.
- [ ] Reemplazar `X-XSS-Protection` (ignorado por los navegadores) por una `Content-Security-Policy`.
- [ ] **SEC-TARJETA-01 (P0; Seguridad):** la parte preventiva se resolvió en SPEC-PAGO-001 (23/12/2026): nada escribe, lee ni devuelve números de tarjeta ([SECURITY.md](SECURITY.md)). **Falta**, con autorización de Albano: revisar si hay datos guardados en `FormaPago_Tarjeta.NumeroTarjeta` y eliminar la columna en una migración.

## 🟠 2b. Pendientes de la auditoría correctiva

Lo verificado y no corregido por [SPEC-COR-001](../Specs/correcciones-auditoria/spec.md) (§3). Detalle en la [auditoría](Propuestas-Bugs/AUDITORIA-CORRECTIVA-PUNTOX.md).

- [ ] **Límite de cuenta corriente (CTA-02):** el cobro diferido compara cada pago con `MontoMaximoCtaCte` sin restar la deuda actual, y la venta no controla el límite. SPEC-CTA-001 (cerrada el 14/12/2026) dejó el saldo único listo (`estadoDeClientes()` en `src/lib/cuentaCorriente/`) pero **no** cambió esta regla: el límite sigue sin bloquear. Falta decidir la política de crédito y aplicarla con ese saldo.
- [ ] **Revocación de permisos y sesión (SEC-06/07/08):** un permiso quitado sigue valiendo hasta que se renueva el JWT; `checkActiveSession` no lo usa ninguna ruta (el cierre de sesión forzado no corta la API); las caches de auth son por instancia. Decisión de producto. *Las escrituras y consultas de Caja ya no dependen del JWT: releen permisos y sucursal de la base dentro de la transacción (SPEC-CAJA-001, 11/12/2026).*
- [ ] **Dashboard sin permiso específico (SEC-16):** decidir qué roles ven datos financieros.
- [ ] **CTA-PAY-01 (owner CTA/VENT):** ~~`crearVenta` debe validar `ActivarCtaCte`~~ (hecho en SPEC-CTA-001, 14/12/2026: 400 "El cliente no tiene habilitada la cuenta corriente", también para el Consumidor Final). Falta: el cobro diferido debe validar la deuda previa antes de aceptar el pago (es lo mismo que CTA-02, arriba); mantener deuda, imputación y límites bajo CTA.
- [ ] **ANL-PAY-01 (owner Analytics):** corregir Cuenta Corriente incluida como cobranza, deuda real cobrada, NC en períodos sin ventas, conteos de operaciones/líneas/importes, ganancia vs efectivo, fechas/sucursal y reporte por medio. Cerrar con consultas/DTO identificados y casos reconciliados por `FormaPago.Id`, sin doble conteo. No crear una spec integral ni bloquear el núcleo de Caja.
- [ ] **Restos de SPEC-VENT-001:** el número del pago a proveedores se pide con sucursal `null` (la numeración sigue por comercio, igual que ventas y compras: pasarle la sucursal reiniciaba la serie).
- [ ] **Rarezas de E9 (SPEC-VENT-001):** el cliente inexistente en `crearVenta()` se lanza como `Error` común (responde 500); `crearCompra()` lee la `Configuracion` y no la usa (`ActualizaCostoDesdeCompra`, `ModificaPrecioVentaDesdeCompra`; COM-01); el control "No tienes una caja abierta para realizar cobros en cuenta corriente" de la venta es inalcanzable.
- [ ] **Sin verificar:** importes calculados en el navegador (DEC-02), alícuotas de IVA distintas de 21 y 10,5 (NC-03), flags de compra (COM-01), reversión de compras manuales (COM-02), borrado de comercio (ADM-01).

## 🟡 3. Funcionalidades nuevas

- [ ] **Portal de Proveedores & Marketplace B2B** — 26 specs SDD aprobadas (la 23 descartada; la 4 y la 5 pospuestas) ([mapa en Specs/portal-proveedores/](../Specs/portal-proveedores/README.md)). **Implementadas:** la spec 1 (`SPEC-VENT-001`, 09/12/2026), la spec 2 (`SPEC-PROV-002`, el proveedor como tipo de comercio, 14/12/2026, [módulo](modules/portal-proveedor.md)) la spec 3 (`SPEC-CTA-001`, plazo de pago y deuda vencida, 14/12/2026, [módulo](modules/clientes.md)) la spec 6 (`SPEC-PROV-003`, vínculos entre proveedor y tienda, 15/12/2026, [módulo](modules/vinculos-comerciales.md)), la spec 7 (`SPEC-PROV-004`, publicaciones del proveedor y catálogo de la tienda, 15/12/2026, [módulo](modules/publicaciones-proveedor.md)), la spec 8 (`SPEC-PROV-005`, pedidos B2B con reserva de stock, 16/12/2026, [módulo](modules/pedidos-b2b.md)) la spec 9 (`SPEC-PROV-006`, del pedido a la venta, vencimiento de reservas y la fase E2E 14 de la etapa 1, 16/12/2026, [módulo](modules/pedidos-b2b.md#10-del-pedido-a-la-venta-spec-prov-006)), la spec 10 (`SPEC-PROV-007`, zonas de reparto y fecha de entrega, 17/12/2026, [módulo](modules/reparto.md)) la spec 25 (`SPEC-COMP-003`, devolución no fiscal de presupuestos y remitos, 17/12/2026, [módulo](modules/ventas.md#4-notas-de-crédito-devoluciones-y-notas-de-débito)) la spec 11 (`SPEC-PROV-008`, entregas, hoja de carga y cobro de lo entregado, 18/12/2026, [módulo](modules/entregas.md)) y la spec 12 (`SPEC-PROV-009`, recepción en la tienda, 22/12/2026, [módulo](modules/recepcion-tienda.md)); también el núcleo transversal que se mantiene en la carpeta del portal (`SPEC-CAJA-001`, `SPEC-CAJA-002`) y `SPEC-FISC-003`. ~~Cerrar la etapa 1 con la spec 9~~ (hecho el 16/12/2026, ver [CHANGELOG](CHANGELOG.md)). ~~Spec 10 (`SPEC-PROV-007`, zonas y fecha de entrega; paso 9)~~ (hecho el 17/12/2026, ver [CHANGELOG](CHANGELOG.md)). ~~Spec 25 (`SPEC-COMP-003`, devolución no fiscal; paso 10)~~ (hecho el 17/12/2026, ver [CHANGELOG](CHANGELOG.md)). ~~Spec 11 (`SPEC-PROV-008`, entregas y hoja de carga; paso 11)~~ (hecho el 18/12/2026, ver [CHANGELOG](CHANGELOG.md)). ~~Spec 12 (`SPEC-PROV-009`, recepción en la tienda; paso 12)~~ (hecho el 22/12/2026, ver [CHANGELOG](CHANGELOG.md)). **Sigue:** la etapa 2 con el paso 13, la spec 13 ([devoluciones-cambios](../Specs/portal-proveedores/devoluciones-cambios/spec.md): devoluciones y cambios entre tienda y proveedor). **Implementada:** la spec 14 (`SPEC-PROV-011`, directorio y verificación, validada en local el 26/12/2026); migración aplicada en la base de prueba el 26/12/2026 ([módulo](modules/directorio-verificacion.md)). ~~Spec 15 (`SPEC-PROV-012`, seguir proveedores y comunicados)~~ (hecho el 26/12/2026, ver [CHANGELOG](CHANGELOG.md); [módulo](modules/comunicados.md)). ~~Spec 16 (`SPEC-PROV-013`, promociones del proveedor)~~ (hecho el 27/12/2026, ver [CHANGELOG](CHANGELOG.md); [módulo](modules/promociones.md)). ~~Spec 17 (`SPEC-PREC-001`, cambios de precio programados)~~ (hecho el 28/12/2026, ver [CHANGELOG](CHANGELOG.md); [módulo](modules/cambios-precio.md)). El borrador de origen está en [archivo/](archivo/portal-proveedores-marketplace.md).
- [ ] **Balanza en el POS, Etapa B: probar con una Systel Cuora Max real** ([SPEC-VENT-002](../Specs/cantidad-peso-balanza/spec.md), §7.6 y B7). ~~Construirla~~ (hecho el 23/12/2026 con una balanza simulada, ver [CHANGELOG](CHANGELOG.md)). Hasta esa prueba no se ofrece como función terminada. De paso, confirmar si el peso con tara es neto o bruto (R21).
- [ ] **Etiquetas de balanza con precio:** la cantidad se calcula a 3 decimales y el total puede diferir del impreso ($3.017 en la etiqueta, $3.017,50 en el POS). Decidir si se cobra el importe de la etiqueta.
- [ ] Notificaciones de pedidos B2B — después del Portal de Proveedores.
- [ ] **Caja en producción — antes de usar `COMPARTIDA` y `POR_USUARIO` con clientes:** el **gate fiscal ([SPEC-FISC-003](../Specs/integridad-concurrencia-fiscal/spec.md)) está cumplido** (14/12/2026, regla de proceso sin flags en el código). SPEC-CAJA-001 y SPEC-CAJA-002 están implementadas en DEV (11/12/2026, [CHANGELOG](CHANGELOG.md)) y las migraciones están aplicadas solo en la base de prueba. Lo que falta antes de habilitarlas: medir la latencia real a la base (con ~125 ms por consulta una venta tardó ~6 s y una operación que espera un lock exclusivo puede vencer el `lock_timeout` de 5 s, 409) y la prueba en homologación del cliente WSFEv1 (sección 1). El comercio que no cambie la modalidad sigue en `TURNO_UNICO`.
- [ ] **Retoques de SPEC-CAJA-001:** `e2e/global-setup.ts` encuentra dos inputs `placeholder="juan"` en `/signin` y no puede verificar el comercio (sin efecto en las fases); concurrencia real en PostgreSQL de compras, pagos a proveedor, cuenta corriente y NC/ND, y con un rol de supervisión que no sea ADMINISTRADOR.
- [ ] **Retoques de SPEC-CAJA-002:**
  - **Usuarios para los filtros del historial:** `Cajas.tsx` los saca de `GET /api/empleados?limit=100` (pide `empleados:get`; sin él cae a los usuarios de la página actual). Falta un endpoint de usuarios con permiso de caja.
  - **Aperturas simultáneas:** con la latencia actual (~125–260 ms por consulta), más de 4 o 5 aperturas a la vez en una misma sucursal pueden dar 409 por `lock_timeout` (se serializan con el lock exclusivo de la sucursal). Medir de nuevo y, si hace falta, acortar la transacción de apertura.
  - **Consolidado con sucursales desactivadas (revisar):** para ADMINISTRADOR/SUPERADMIN, `/api/cajas/consolidado` y `/api/cajas/abiertas` incluyen también las sucursales dadas de baja (`resolverAlcanceSupervision` no filtra `EstaEliminado`). Decidir si se muestran o se ocultan.
  - **Alta de empleado (E2E):** el selector de sucursal se deshace con Escape (queda sin sucursal y al iniciar sesión ve "No tienes sucursales"); hay que cerrar la lista con un clic afuera.
  - **Limpieza manual:** borrar de la base de prueba el empleado y el rol de prueba sobrantes `caj_e2e_1797031565825` (el cajero permanente `cajero_e2e` se queda).
  - **Referencias viejas a versiones de otras specs:** [gestion-medios-pago](../Specs/gestion-medios-pago/spec.md) cita "SPEC-CAJA-001 v2.1.3" y "SPEC-CAJA-002 v1.3.0", y la propia spec de CAJA-002 (§10 y los criterios de aceptación) cita "SPEC-CAJA-001 v2.1.3"; hoy son v2.2.1 y v1.4.x.
- [ ] **Retoques de SPEC-PROV-002** ([CHANGELOG](CHANGELOG.md), [módulo](modules/portal-proveedor.md)):
  - **Bug del filtro `plan` del listado de comercios:** `GET /api/admin/tenants?plan=` se aplica **después de paginar** y compara por nombre (en memoria, sobre la página ya traída), así que con el filtro los totales y las páginas no coinciden con lo que se ve. Hay que pasarlo al `where` por `PlanId`, como ya se hizo con `?tipo=`. Estaba antes de SPEC-PROV-002 y quedó fuera de su alcance.
  - **Nombres de plan escritos en el código:** el plan llamado exactamente `"Plan Ilimitado"` decide que el comercio no vence (`registerTenant` y `changePlan`) y el listado muestra `"Base"` si no hay plan. Si se renombra el plan, hay que tocar el código; conviene un dato del plan (por ejemplo, "sin vencimiento") en vez del nombre.
  - **Textos del onboarding:** el banner dice "Guardar cambios" y el paso "Perfil comercial" tiene el botón "Guardar". Unificar.
  - **ESLint de E2E:** `e2e/fixtures/auth.ts` tiene 2 errores `react-hooks/rules-of-hooks` preexistentes; el lint del proyecto es `eslint src`, así que no los ve.
- [ ] **Retoques de SPEC-CTA-001** ([CHANGELOG](CHANGELOG.md), [módulo](modules/clientes.md)):
  - **Notificación in-app del resumen diario:** no menciona la deuda vencida (la sección "Clientes con deuda vencida" va solo en el email, según D6). Decidir si `mensajeResumen()` suma una frase.
  - **Botón de deuda del listado de clientes:** es rojo con cualquier deuda (`CreditCardButton`, componente compartido con proveedores); lo vencido se distingue con la marca "Vencida". Si se quiere que solo lo vencido sea rojo, hay que separar el estilo del botón.
  - ~~**Devoluciones (spec 25):** `movimientos.ts` lee hoy solo las Notas de Crédito~~ (hecho el 17/12/2026 con SPEC-COMP-003: la devolución es HABER imputado a su origen).
  - **Cliente real llamado "Consumidor Final":** se trata como el genérico (sin cuenta corriente ni plazo) porque el criterio es por nombre y apellido, como ya era en `ensureConsumerFinal`. Conviene una marca en el modelo en vez del nombre.
  - **Sin E2E del aviso del POS** "Tiene $X vencidos hace N días": necesita deuda vencida real y las ventas de la fase 8 vencen en 15 días; lo cubren los tests de componente de `VentaFooter`.
- [ ] **Retoques de SPEC-PROV-008** ([CHANGELOG](CHANGELOG.md), [módulo](modules/entregas.md)):
  - **Datos del cheque (a confirmar):** D8 pide "con los datos del cheque, como hoy". En Cuentas corrientes hoy se cargan solo el medio y el monto, y la entrega hace lo mismo. Si hacen falta banco, número y vencimiento, hay que sumarlos en las dos pantallas.
  - **Totales por medio de "Cerrar carga":** cuentan lo cobrado desde esa pestaña del navegador (`sessionStorage`); en otra computadora no aparecen. Los recibos sí están guardados. Para verlos siempre hay que sumarlos en el servidor por carga.
  - **Motivo de baja repetido:** si dos depósitos registran a la vez la primera "Rotura en reparto" del comercio, `registrarBaja()` puede crear el motivo dos veces. Las bajas y el stock quedan bien.
  - ~~**Guardar la configuración con la base lenta**~~ (hecho el 22/12/2026: la transacción de `PUT /api/configuracion` tiene 30 s, como las de caja).
  - **Menú "Más opciones" de las tablas:** a veces abre pegado al borde, debajo del menú lateral (es de `GenericTable`, anterior a esta spec).
- [ ] **Lista de compras** (decidido con SPEC-PROV-009 el 21/12/2026): `/compras` es solo la pantalla de carga y las compras se ven únicamente en la cuenta corriente de cada proveedor. Falta una lista de compras (búsqueda, filtros, paginación, detalle) donde se vean también la Nota de Crédito de proveedor (tipo 13) y la marca "Marketplace" con link al pedido; mientras tanto se muestran en la cuenta corriente del proveedor.
- [ ] **Retoques de SPEC-PROV-009** ([CHANGELOG](CHANGELOG.md), [módulo](modules/recepcion-tienda.md)):
  - **Concurrencia con la base lenta:** el 22/12/2026, con ~300 ms por consulta desde la PC de desarrollo, tres casos de `pedidos.concurrent.test.ts` fallaron con el `lock_timeout` de 5 s (`src/lib/db/lock.ts`): en "facturar el mismo pedido a la vez" el que pierde recibe el 409 genérico "Otra operación está en curso…" en lugar de "Este pedido ya fue facturado", y en "las dos últimas paradas a la vez" (9d) la segunda recibe ese 409 en lugar de esperar. Pasan con el límite subido a 15 s (facturación) y 60 s (9d), sin datos rotos ni 500. Con la spec 11 (18/12/2026) habían pasado 35/35. Repetir con la latencia normal y, si siguen, decidir entre acortar esas transacciones o aceptar el 409 genérico.
  - **Región de Vercel:** `vercel.json` no fija `regions`; si las funciones corren en la región por defecto (EE. UU.) y la base está en São Paulo (`sa-east-1`), cada consulta suma latencia y las entregas o facturaciones simultáneas pueden dar el mismo 409. Verificar la región del proyecto y fijarla cerca de la base.
  - **Nota de Crédito de proveedor a mano:** hoy solo la crea la recepción; cargarla desde la pantalla de compras queda para después (fuera del alcance de la spec, §3).
- [ ] **Retoques de SPEC-COMP-003** ([CHANGELOG](CHANGELOG.md), [módulo](modules/ventas.md#4-notas-de-crédito-devoluciones-y-notas-de-débito)):
  - **"Productos vendidos" de Analíticas:** el KPI de `/api/analiticas/kpis` cuenta solo las ventas y no resta lo devuelto con NC ni con devoluciones (era así antes de la spec; ingresos, IVA y margen sí restan, con `resumenVentas()`). Decidir si resta.
  - **Permisos de los botones del detalle:** "Nota de Crédito" (y "Nota de Débito") se muestran con acceso a la página `/ventas` (`hasPermission("/ventas")`), y "Devolución" con `ventas:set`. Las dos rutas piden `ventas:set`; unificar el criterio de la pantalla.
  - **`NotaDebitoModal` sigue pidiendo `clienteCtaCteHabilitada`:** la ND solo ofrece cuenta corriente con `ActivarCtaCte` (y la ruta lo exige), mientras la NC y la devolución siguen `CTA-2`. Fuera del alcance de la spec; decidir si la ND también pasa a `CTA-2`.
  - **Tarjeta "Notas de crédito" de Analíticas:** muestra `notasCredito` y no la cantidad de devoluciones (`ResumenVentas.devoluciones` ya existe, pero `kpis` no la expone).
  - **Orden de los errores sin caja:** con `CTA-2` dentro de la transacción, una NC o devolución a cuenta corriente al Consumidor Final sin caja abierta responde primero el aviso de la caja (antes, la ruta controlaba la cuenta corriente antes que la caja).
- [ ] **Retoques de SPEC-PROV-007** ([CHANGELOG](CHANGELOG.md), [módulo](modules/reparto.md)):
  - **Vista previa con su propia lectura:** `/api/portal-proveedor/reparto/vista-previa` lee zonas, perfil y fechas sin reparto con una consulta propia (`leerDatos`) en vez de `datosDeReparto()` de `src/lib/reparto/contexto.ts`. Da el mismo resultado; unificar para que haya una sola lectura (R1).
  - **Retiro que el proveedor deja de ofrecer con el carrito en "retirar":** `validarCarrito()` no controla `permiteRetiro`, así que con `formaEntrega: "RETIRO"` sigue calculando la fecha de retiro (sin el depósito: "Listo para retirar en el local desde …"). La pantalla (`SeccionCarrito`) manda al validar la forma elegida, pero al enviar usa `REPARTO` si `ofreceRetiro` es falso: el pedido sale como reparto, con su fecha de reparto, mientras el carrito mostraba la de retiro. Si un cliente de la API envía `RETIRO`, el envío lo rechaza con 400 "Este proveedor no ofrece retiro en el local" (`evaluarPedido()`). Propuesta: que el validar trate el retiro no ofrecido como reparto (o devuelva el error) para que la fecha que se ve sea la que se guarda.
  - **La vista previa usa la configuración guardada:** en la pestaña "Configuración" calcula con lo último que se guardó, no con lo que se está editando; hay que guardar para ver el efecto. Decidir si se manda la configuración en edición.
  - **Texto del aviso de retiro con la fecha corrida:** "Tu pedido PED-000123 fue facturado. Cambió la fecha: listo para retirar en Casa Central desde el …" (`textoAvisoFactura()` en `src/lib/pedidos/facturarPedido.ts`) no está en la spec (D8 solo da el de reparto, "Cambió la fecha de entrega: ahora llega el …"). Confirmar la redacción.
- [ ] **Retoques de SPEC-PROV-006** ([CHANGELOG](CHANGELOG.md), [módulo](modules/pedidos-b2b.md#10-del-pedido-a-la-venta-spec-prov-006)):
  - **Resumen del pedido facturado:** dice "Facturado · Sin factura", porque `resumenPedido()` (`src/lib/pedidos/estado.ts`) fija el pago en "Sin factura". Desde SPEC-PROV-008 los detalles muestran aparte el estado de pago correcto, pero el encabezado del detalle del proveedor conserva este texto: hay que sacarlo o armarlo con `estadoPago.ts`.
  - **Factura que nunca obtiene CAE:** si ARCA la rechaza y nunca se corrige, la tarea diaria la vuelve a consultar todos los días (queda con `AvisoFacturaPendiente`). Decidir un tope o un aviso al proveedor.
  - **Artículo del pedido que ya no está en el POS:** el modo pedido lo carga sin IVA ni stock (`armarItemsDePedido` en `src/components/ventas/modoPedido.ts`) y lo valida el servidor al cobrar.
  - **Bandeja de pedidos al volver del POS:** depende del refresco de la tabla genérica; el detalle del pedido y la lista de Caja › Cobros ya refrescan al montar.
- [ ] **Retoques de SPEC-PROV-005** ([CHANGELOG](CHANGELOG.md), [módulo](modules/pedidos-b2b.md)):
  - **Pedido interno con un empleado:** quien no es administrador no puede leer el perfil del proveedor, así que la pantalla "Nuevo pedido" le ofrece "Cambiar a retiro" y las tres condiciones de pago aunque el proveedor no las acepte (la API lo rechaza igual con 400). Para ocultarlo hay que exponer `permiteRetiro` y las condiciones aceptadas en una ruta que no sea solo de administradores.
  - **Rendimiento del envío de un pedido:** ~3,3 s contra Supabase (medido en el test de concurrencia). Revisar las consultas de la transacción (contexto, cuenta corriente, renglones y reserva) antes de usarlo con clientes.
  - **Búsqueda de "Mis pedidos" de la tienda:** filtra solo la página visible; `GET /api/marketplace/pedidos` no tiene `?q=`. Sumarlo a la API (número o proveedor).
  - **E2E del cobro en el POS contra lo reservado:** la fase 14 prueba el freno de pantalla al agregar, no el rechazo del servidor al cobrar de más ("Stock insuficiente para…"), porque no abre caja en el comercio proveedor; lo cubren los unitarios de `crearVenta` y `comprobantes` y el test de concurrencia.
  - **Ícono del carrito:** está en el catálogo, la página del proveedor y "Mis pedidos", no en el encabezado global.
- [ ] **Retoques de SPEC-PROV-004** ([CHANGELOG](CHANGELOG.md), [módulo](modules/publicaciones-proveedor.md)):
  - **Ordenar el catálogo por precio** (D14): quedó afuera porque cada proveedor le da a la tienda una lista distinta y pide SQL a mano.
  - **Publicar artículos por peso y combos** (Q2): si un proveedor los necesita.
  - **"Publicar artículos" sin `productos:get`:** el buscador usa `/api/productos`; un empleado con `publicaciones:set` pero sin acceso a Artículos no puede buscar (sí publicar desde la tabla de Artículos).
  - **Vista previa con "Pocas unidades":** la fila del proveedor no trae el stock mínimo del depósito.
  - **Filtro de marca entre proveedores:** las marcas son por comercio; dos proveedores con la misma marca aparecen como dos opciones.
- [ ] **Retoques de SPEC-PROV-003** ([CHANGELOG](CHANGELOG.md), [módulo](modules/vinculos-comerciales.md)):
  - **Registro público de comercios (Q1 de la spec):** hoy quien no usa PuntoX pide la cuenta por WhatsApp y el superadmin lo da de alta. El registro público (con plan, pago y verificación del CUIT) es una funcionalidad propia, pensada para la etapa 3 del Portal, cuando el Marketplace se abre a tiendas nuevas.
  - **Número comercial de PuntoX:** cargar `NEXT_PUBLIC_WHATSAPP_COMERCIAL` en Vercel (hoy la página pública usa `NEXT_PUBLIC_WHATSAPP_RENOVACION`, o un texto si no hay ninguna).
  - **Bug de Configuración (preexistente, lo encontró el E2E):** un comercio sin mail no puede guardar `/configuracion`: la pantalla manda `email: ""` y `payloadSchema` de `src/app/api/configuracion/route.ts` lo rechaza (`z.string().email()`). Propuesta: tratar `""` como vacío. Los comercios que nacen con mail no lo notan.
  - **Menú "Invitar a PuntoX" de la ficha:** en el E2E un clic sin pasar antes el mouse lo abría y lo cerraba en el mismo instante (probable efecto del clic sintético, con el foco en "Nombre"). Es el mismo menú HeroUI que "Compartir comprobante"; probarlo a mano.
  - **Permisos nuevos en la base:** las claves `vinculos:*` y `marketplace:*` entran en la tabla `Permiso` al guardar un rol o con `scripts/sync-permisos.ts` (el Administrador no las necesita).
  - **Listado "Mis proveedores":** lee el perfil de cada proveedor por fila (N+1 acotado por la página) y filtra en el navegador (hasta 100 vínculos); si una tienda tiene muchos, pasar el filtro a la API.
  - **Sin E2E de "Crear cliente nuevo" al aprobar ni de los datos faltantes** (D8, D13): los cubren los tests de componente y de ruta.
- [x] ~~**SPEC-PAGO-001 — Gestión de medios, plataformas y canales**~~: cerrada el 24/12/2026 ([CHANGELOG](CHANGELOG.md)).
- [x] ~~**SPEC-FISC-004 — Gestión general de comprobantes**~~: cerrada el 24/12/2026 ([CHANGELOG](CHANGELOG.md)).
- [x] ~~**SPEC-FISC-005 — Políticas de autorización fiscal**~~: cerrada el 24/12/2026 ([CHANGELOG](CHANGELOG.md)).
- [ ] **Confirmar en Vercel que las fotos se guardan**, después de publicar la corrección del 26/12/2026 ([CHANGELOG](CHANGELOG.md)): crear y editar un artículo con foto. También logo, empleados y perfil, que usan la misma conversión.
- [x] ~~**SPEC-ART-001 — Base común de artículos, etapa 1**~~: implementada el 26/12/2026 ([CHANGELOG](CHANGELOG.md), [módulo](modules/base-comun-articulos.md)).
- [ ] **Base común de artículos, lo que falta** ([SPEC-ART-001](../Specs/base-comun-articulos/spec.md)):
  - **carga inicial:** el superadmin suma los artículos más vendidos desde su panel, escaneando los envases;
  - antes de abrir a clientes reales, borrar las entradas de prueba (la E2E deja "Galletitas Base E2E", 7790001119001);
  - revisar la entrada vieja con código inválido (7790580010035, "Aceite de Girasol 1.5L"): corregirla o eliminarla;
  - decidir la **etapa 2** (carga masiva), según cuántos artículos junte la base;
  - revisar la licencia de Open Food Facts, también por las fotos que ya se guardan desde ahí;
  - **antes de tener clientes reales**, avisar en los términos de uso que los datos no comerciales de los artículos se comparten (hoy lo dice solo el formulario; la página de términos no existe).
- [ ] **Consultas al contador de SPEC-FISC-005** ([spec](../Specs/politicas-autorizacion-fiscal/spec.md)). Hasta tener respuesta, V1 a V3 siguen en automático:
  - **V4 — la que frena el uso:** cuánto se puede demorar una Nota de Crédito o de Débito dentro de los 15 días de la RG 4540. **No activar `DELEGADA_CONTROLADA` en un comercio real antes de esto** (regla de proceso: el código no lo impide);
  - V1: venta de mostrador con entrega a un Responsable Inscripto o monotributista;
  - V2: cobro de una venta diferida que va entera a cuenta corriente;
  - V3: pedido B2B facturado antes del despacho y sin cobro.
- [ ] **Retoques de SPEC-FISC-005:** probar una nota postergada de punta a punta (emitir, ver la decisión en el historial y autorizar después) con un comercio en homologación. El comercio E2E no usa ARCA: ese camino está cubierto con tests unitarios y pantallas simuladas.
- [ ] **Retoques de SPEC-FISC-004** ([CHANGELOG](CHANGELOG.md), [módulo](modules/facturacion-afip.md)):
  - corregir fecha o tipo de una factura en `No` **sin registro de ARCA** no deja constancia en el historial: no hay intento donde anotarla;
  - las vistas fiscales se revisaron con respuestas simuladas, porque el comercio E2E no usa ARCA: mirarlas con un comercio real en homologación;
  - "Comprobantes" no está en el buscador global (Ctrl+K), que no filtra las pantallas por permiso.
- [ ] **Limitaciones técnicas de SPEC-FISC-003** ([detalle](modules/facturacion-afip.md#510-limitaciones-conocidas)):
  - el cliente WSFEv1 depende de clases internas de `@arcasdk/core` 1.3.1 (versión fija): revisarlo al actualizar el SDK;
  - el SDK guarda el ticket de WSAA dentro de `node_modules` (sin `ticketStorage`): confirmar en el entorno de despliegue y, si es de solo lectura, pasar un almacenamiento propio;
  - `verificarConexionArca` (Configuración › Fiscal) no tiene el timeout de 25 s;
  - el matching de `Recuperar` se limita a lo que devuelve `FECompConsultar`: dos solicitudes que difieran solo en datos que ARCA no devuelve no se distinguen y terminan en supervisión;
  - los contadores agregados del lote tienen una ventana de milisegundos entre lectura y escritura (el progreso se calcula desde los ítems y es exacto);
  - un incierto frena la serie hasta verificarlo, y una automatización de verificaciones y reintentos seguros queda para una spec futura (CAEA y contingencia, `FIS-D07`, también).
- [ ] **Comunicados: hora exacta de envío y reposición en el momento** — postergado hasta pasar a Vercel Pro (hoy salen una vez por día, desde las 8:00) ([módulo](modules/comunicados.md)).
- [ ] Elegir la hora del resumen diario por comercio — **postergado hasta pasar a Vercel Pro** (cron cada hora). Idea: campo `HoraResumenDiario` en Configuración y un cron horario que procese los comercios cuya hora ya llegó (el resumen ya evita duplicados por fecha).

## 🟢 4. Calidad de código

- [ ] **Fragilidades E2E preexistentes** (cierre de SPEC-PROV-011, 26/12/2026; también en master `748b851`): `cajaAbierta` (8.35) e `irACaja` (13.15) toman la respuesta de la pantalla anterior; el 12.7 compara una suma en coma flotante. Detalle en [tareas](../Specs/portal-proveedores/directorio-verificacion/task.md#cierre-26122026).
- [ ] **Marketplace, revisión de SPEC-PROV-011 (26/12/2026):** (a) las tarjetas de Explorar proveedores no muestran las categorías que pide D9; (b) `bloquearArticulos` usa `FOR UPDATE` y puede cruzarse con una venta simultánea: evaluar `FOR NO KEY UPDATE`; (c) el catálogo general lee el perfil de cada proveedor del directorio por separado en cada página; (d) la baja masiva de productos va de a uno y se detiene en el primero bloqueado, con los anteriores ya desactivados; (e) decidir si cambiar el CUIT o la razón social quita la verificación.
- [x] ~~**`api/precios/actualizar-masivo`:** actualizar los costos en orden para evitar deadlocks (auditoría de SPEC-PROV-011).~~ Hecho en SPEC-PREC-001 (28/12/2026).
- [ ] **Actualizar precios, tope del monto fijo:** el control de 500 pensado para el porcentaje también limita el monto fijo a $500. Definir un tope propio (SPEC-PREC-001).
- [ ] **Cambios de precio, volumen:** medir 30.000 renglones contra los 45 s de la tarea diaria (SPEC-PREC-001; medido hasta 3.000).
- [ ] **Devolución desde la calle:** sumarla a `/calle` cuando la spec 13 esté en master (SPEC-CALLE-002 D10).
- [ ] **`/calle` en un teléfono real:** probar ubicación, cámara y lector con https (SPEC-CALLE-002), la foto del remito y la firma con el dedo (SPEC-CALLE-003), y una autoventa completa (SPEC-CALLE-004).
- [ ] **Remito de entrega, consulta al contador (V1):** si hace falta el remito "R" con CAI para la mercadería que sale a la calle (SPEC-CALLE-002, parte 2, y SPEC-CALLE-004).
- [ ] **Autoventa sin señal:** hoy "Vender" necesita conexión; llega con la spec 24 (SPEC-CALLE-004 Q3).
- [ ] **Retiro en la parada:** sumar "Retiro" a `/calle/paradas/[id]` cuando la spec 13 esté en master (SPEC-CALLE-003, PQ1).
- [ ] **Preventa, volumen:** medir la cartera, la ruta y el panel con 2.000 clientes (SPEC-CALLE-001).
- [ ] **Eliminar un comercio desde el panel (`DELETE /api/admin/tenants`):** la transacción supera los 5 s por defecto (500, comprobado desde una PC el 28/12/2026). Además, según el código, borra los artículos antes que sus precios de lista y no borra listas ni sucursales.
- [ ] **Cambios de precio por hora:** postergado hasta pasar a Vercel Pro ([módulo](modules/cambios-precio.md)).
- [ ] **ESLint — warnings**: ~1100, mayormente `any` y variables sin usar.
- [ ] **E2E frágiles por tiempo de carga** (corrida completa del 14/12/2026, cierre de SPEC-CTA-001): el 7.12 (`/caja`) tardó más de 30 s y falló; el "Corrige a" de la Nota de Débito esperó más de 5 s y falló; y el de la Nota de Crédito también tardó en una corrida. Ninguna es una pantalla de SPEC-CTA-001 y las fases 7 y 8 completas pasaron 36/36 al repetirlas. 18 tests más no corrieron por la serie de la fase 7. Subir los tiempos de espera de esos tres puntos o precompilar mejor las rutas.
- [ ] **E2E del panel del superadmin** (`e2e/journey/00-admin-panel.spec.ts`, checklist en `e2e/journey/README-fase-00.md`): opcional, nunca se escribió. Hoy solo el `globalSetup` pasa por el panel.
- [ ] **`pnpm check-env` desactualizado**: `scripts/check-env.js` controla variables de NextAuth que ya no se usan y no las reales (`NEXT_PUBLIC_SUPABASE_*`, `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET`, `RESEND_API_KEY`, `AFIP_ENCRYPTION_KEY`). No hay `.env.example` (ver la lista en el [README](../README.md#variables-de-entorno)).
- [ ] **Fallback de comercio en el cliente**: `resolveTenantId` en `src/components/auth/sessionProvider.tsx` usa `NEXT_PUBLIC_TENANT_ID` / `DEFAULT_TENANT_ID` si la sesión no trae comercio, contra la regla de [AGENTS.md](../AGENTS.md). El servidor no lo usa (toma el comercio de `app_metadata`), pero conviene quitarlo.
- [ ] Refactor de pantallas largas: ventas, empleados, configuración.
- [ ] Optimización de consultas (N+1, índices faltantes).

## ⚪ 5. Infraestructura (backlog)

- [ ] Monitoreo con Sentry.
- [ ] Logging estructurado.
- [ ] Caché distribuido (Redis / Upstash).
- [ ] Documentación de la API interactiva (OpenAPI / Swagger). Mientras tanto: [API.md](API.md).

---

## Descartado

| Qué | Cuándo | Por qué |
|---|---|---|
| Factura E / Factura M (ARCA) | 30/11/2026 | No se implementa en el sistema. |
| Desbloqueo automático tras N minutos | 27/11/2026 | El bloqueo queda hasta que un administrador lo levanta; con el login del lado del servidor ya no se pueden bloquear cuentas ajenas. |
| Cambio de email del usuario | nov. 2026 | La app no permite cambiar el email. |
| Enviar factura o estado de cuenta por email al cliente final | nov. 2026 | Descartado por ahora. |
| Reset de tienda "desde una fecha" | 27/11/2026 | Por ahora el reset borra todos los movimientos, sin corte por fecha. |

## Decisiones vigentes

- **Dashboard visible para todos los usuarios** (27/11/2026): `/api/dashboard/*` queda solo con sesión; cualquier empleado ve el resumen de su sucursal. Excepción desde el 14/12/2026 (SPEC-FISC-003): `/api/dashboard/arca` pide `facturacion:get` o `comprobantes:get`.
- **Suscripción**: solo avisos hasta el vencimiento, 7 días de gracia y después bloqueo total. Los pagos se arreglan por fuera (sin pasarela) y el superadmin renueva.
- **Portal de Proveedores**: no se empieza hasta que el resto esté terminado y probado (cumplido al 02/12/2026).
