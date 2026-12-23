# FASE 14 — Portal de proveedores, etapa 1: vínculos comerciales (SPEC-PROV-003)

## Estado: ✅ Completada — 55/55 (22/12/2026, Chromium, un worker): vínculos, publicaciones, pedidos, la venta del pedido, zonas de reparto, entregas y la recepción en la tienda

Vínculos (SPEC-PROV-003): dos corridas seguidas en verde (14 pasaron cada una, 3,7 y 3,8 min); la segunda prueba la idempotencia (cancela el vínculo que dejó la primera, reusa el cliente y el proveedor local).

Publicaciones (SPEC-PROV-004, 14.11 a 14.14 más su preparación): dos corridas seguidas de la fase entera en verde (19 tests cada una, 5,0 y 4,9 min); la segunda prueba que los datos y las publicaciones se limpian y rearman solos. El comercio proveedor lo creó a mano Albano en `/admin/tenants/new` (el `SA_PASSWORD` de `.env.e2e` no era el del SuperAdmin); el `global-setup` lo detecta por login y no toca al SuperAdmin.

Pedidos (SPEC-PROV-005, 14.15 a 14.19 más su preparación y limpieza): dos corridas seguidas de la fase entera en verde (26 tests cada una, 7,4 y 7,5 min, 16/12/2026); la segunda prueba que no queda nada abierto de la primera. Una corrida intermedia falló por un `ECONNRESET` del servidor de desarrollo en el 14.1 (ajeno a los pasos nuevos) y otra por la lista de claves del catálogo, que ganó `articuloId` con SPEC-PROV-005 (14.12 ajustado a 17 claves).

Recepción en la tienda (SPEC-PROV-009, 14.34 a 14.40 más su preparación y limpieza; 55 tests en la fase): 55/55 en dos corridas, en la madrugada del 22/12/2026 (41,8 min) y dentro de la suite completa del mismo día (39,1 min), con la base de prueba lenta (~300 ms por consulta).

## Objetivo

Recorrer, con **dos comercios a la vez** (cada uno en su contexto de navegador), el ciclo de vida de un vínculo entre un proveedor y una tienda: invitación → página pública → aceptación → suspensión y reactivación → búsqueda por CUIT → cancelación → nueva solicitud → aprobación. Con el vínculo aprobado, sigue con las **publicaciones del proveedor** (SPEC-PROV-004): el proveedor publica artículos, la tienda los ve en Marketplace, el proveedor pausa uno y la tienda deja de verlo, y la página del proveedor muestra su catálogo. Con SPEC-PROV-005, la fase suma los **pedidos con reserva** (14.15 a 14.19): la tienda pide desde el carrito, cancela, el proveedor acepta o rechaza desde la bandeja y el POS no vende lo reservado. La spec 9 (facturar y entregar) va a sumar tests a esta misma fase.

## Archivos

- `e2e/journey/13-portal-proveedores.spec.ts` — la fase (en serie, un login por comercio).
- `e2e/fixtures/e2e-tenant.ts` — `E2E_PROVEEDOR` (nuevo) y `E2E_TENANT.cuit`.
- `e2e/fixtures/auth.ts` — `loginAsE2EProveedor` y el fixture `proveedorPage` (contexto propio, para usarlo junto a `e2ePage`).
- `e2e/fixtures/cuit.ts` — arma y compara CUIT (dígito verificador).
- `e2e/global-setup.ts` — ahora asegura **los dos** comercios: la tienda (`TIENDA`) y el proveedor (`PROVEEDOR`), los dos por `/admin/tenants/new`, idempotente.

## El segundo comercio de prueba

| Campo | Valor |
|---|---|
| Nombre | `Proveedor E2E PuntoX` (también su nombre de fantasía: así lo ve la tienda) |
| Tipo | `PROVEEDOR` (radio "Proveedor" de `/admin/tenants/new`; plan: "Plan Básico" si existe para el tipo, si no el primero) |
| Administrador | `admin_prov_e2e` · `admin.prov.e2e@puntox-test.com` |
| Contraseña | la misma de `admin_e2e` (`E2E_ADMIN_PASSWORD` de `.env.e2e`; no hay variable nueva) |
| Razón social / dirección | `Proveedor E2E S.R.L.` / `Av. Proveedor 456, Buenos Aires` |
| CUIT | `30-71500002-0` |

CUIT de la tienda E2E: `30-71500001-2` (la tienda nacía con el placeholder `00000000000`, que no vale). CUIT válido que no es de nadie, para la búsqueda sin resultado: `30-71500003-9`. Los tres tienen dígito verificador correcto (`e2e/fixtures/cuit.ts`) y no chocan con los de la Fase 6.

Si no se puede usar el SuperAdmin, el comercio se puede crear a mano en `/admin/tenants/new` con esos datos (tipo Proveedor, "Definir la contraseña ahora" con la contraseña del admin E2E).

## Preparación (tests sin número, idempotentes)

1. **El proveedor completa el onboarding** — un comercio nuevo cae en `/onboarding`; se avanza por los 6 pasos (el de proveedor suma "Perfil comercial") y se finaliza. Si ya lo completó, no hace nada.
2. **El proveedor tiene sus datos y su CUIT** — `/configuracion` (razón social, dirección, provincia → departamento → localidad) y `/configuracion/fiscal` (condición IVA y CUIT), solo si falta.
3. **La tienda tiene un CUIT válido** — `/configuracion/fiscal`; solo el CUIT (la condición IVA de la tienda no se toca porque define sus facturas).
4. **Sin vínculo vivo de una corrida anterior** — si la tienda tiene con el proveedor E2E un vínculo `PENDIENTE`, `APROBADO` o `SUSPENDIDO`, lo cancela desde "Mis proveedores" (uno `BLOQUEADO` lo reactiva antes el proveedor por la API). Así la fase se puede repetir.

5. **Datos de las publicaciones (SPEC-PROV-004)** — al final de la fase, con el vínculo ya aprobado, el proveedor E2E necesita dos artículos con precio en la lista que le toca a la tienda. Se crean por la API con la sesión del proveedor (`page.request`), solo si faltan, con nombres y códigos de barras fijos (ver "Datos que deja la fase"). Además se **quitan las publicaciones activas** de esos artículos que haya dejado una corrida anterior (`DELETE ?Id=`), para que la fase se pueda repetir. La lista de precios es la del cliente "Tienda E2E Vinculada" si la tiene; si no, la por defecto o la primera por nombre; y si el proveedor no tiene ninguna, se crea "Lista E2E Pub" como por defecto.

## Tests

- [x] **14.1** Una tienda no ve "Tiendas vinculadas" en el menú y `/portal-proveedor/vinculos` la devuelve a `/dashboard` (su API: 403); un proveedor no ve "Mis proveedores", `/compras/marketplace/proveedores` lo devuelve a `/dashboard` y su API da 403.
- [x] **14.2** El proveedor crea (o reusa) el cliente **"Tienda E2E Vinculada"** con el CUIT de la tienda, abre su ficha y en la sección "PuntoX" elige "Invitar a PuntoX" → "Copiar link". Se verifica la respuesta (token de 22 caracteres base64url, link `/invitacion/{token}`, vence a 30 días), el portapapeles (permiso `clipboard-read`) y la pestaña Invitaciones ("Vigente", canal "Link").
- [x] **14.3** Sin sesión, `/invitacion/{token}` dice "Proveedor E2E PuntoX te invita a comprarle por PuntoX", ofrece "Ya uso PuntoX: entrar" (con `callbackUrl` al link de aceptación) y "Todavía no uso PuntoX" (o el texto de ayuda si no hay número comercial), y **no** muestra el nombre, el mail ni el CUIT del cliente invitado. La API pública solo devuelve `{ nombre, logo }` y la vigencia.
- [x] **14.4** Desde esa misma página, "Ya uso PuntoX: entrar" lleva al login y **vuelve** a `/compras/marketplace/vincular/{token}`; la tienda elige "Casa Central" y el proveedor local (crear en la primera corrida; después se sugiere el ya asociado) y acepta → "¡Listo! Ya estás vinculado con Proveedor E2E PuntoX." (CUIT coincidente → `APROBADO`). Se ve en "Mis proveedores" ("Vinculado"), en "Tiendas vinculadas" del proveedor ("Vinculada", con su cliente y la sucursal), en Invitaciones ("Usada") y en la ficha ("Tienda en PuntoX · Vinculada", sin botón de invitar).
- [x] **14.5** La invitación usada, abierta sin sesión, dice "La invitación venció. Pedile una nueva a tu proveedor." (igual que un token inventado); con sesión de tienda, "La invitación venció o ya se usó…"; un proveedor que abre el link ve "Esta función es solo para tiendas".
- [x] **14.6** El proveedor suspende con motivo "Deuda vencida" (sin motivo el botón está deshabilitado) → la tienda ve "Suspendido: Deuda vencida"; al reactivar vuelve a "Vinculado".
- [x] **14.7** La tienda busca por CUIT: el suyo y uno válido inexistente → "No encontramos un proveedor con ese CUIT."; el del proveedor E2E → su perfil público (solo las 6 claves de D10), "Tu vínculo con este proveedor: Vinculado" y sin "Solicitar ser cliente".
- [x] **14.8** La tienda cancela el vínculo (con motivo) → "Cancelado"; el proveedor ya no la ve en "Tiendas vinculadas", su cliente sigue y la ficha dice "Tienda en PuntoX · Cancelada. Podés invitarla de nuevo."
- [x] **14.9** La tienda vuelve a solicitar desde la búsqueda por CUIT (sucursal, mensaje, proveedor local) → "Solicitud enviada"; la misma fila queda "Pendiente".
- [x] **14.10** El proveedor la ve en "Solicitudes", abre "Aprobar", el cliente sugerido por CUIT viene elegido, aprueba → "Solicitud aprobada"; los dos ven el vínculo aprobado.

### Publicaciones del proveedor (SPEC-PROV-004, D16)

- [x] **14.11** El proveedor abre `/portal-proveedor/publicaciones` → "Publicar artículos": busca y elige **E2E Pub Alfajor Triple** y lo publica como "Caja", 12 unidades, mínimo 2, múltiplo 2 (se verifica el cuerpo del POST, la respuesta `{ publicadas: 1, yaPublicadas: 0, rechazadas: [] }`, el toast "1 publicado" y que el modal se cierra). Después publica **E2E Pub Galletitas Dulces** con la configuración por defecto ("Unidad", mínimo 1, múltiplo 1); la configuración del modal es común a los elegidos, por eso van en dos tandas. En la tabla aparecen los dos: "Caja x 12" y "Mín. 2 · De a 2", "Para clientes".
- [x] **14.12** La tienda entra a `/compras/marketplace` y busca "E2E Pub": el catálogo trae 2 artículos y cada item tiene exactamente las 17 claves de la lista cerrada (R1; `articuloId` se sumó con SPEC-PROV-005), sin nada de costo (`/costo/i` no aparece en el JSON). La tarjeta del alfajor dice "Caja x 12", "$14.400 la caja", "($1.200 por unidad)", "Mínimo 2 cajas · De a 2", el nombre del proveedor y "Disponible"; la de las galletitas, "$9.600 la unidad" y sin mínimo. El buscador del catálogo achica la grilla al artículo buscado.
- [x] **14.13** El proveedor selecciona el alfajor en la tabla → "Más opciones" → **Pausar** (acción masiva) → "Publicaciones pausadas" y el chip "Pausada"; el otro sigue "Para clientes". La tienda, al buscar de nuevo, ve un solo artículo (`total` 1): el pausado ya no está.
- [x] **14.14** La tienda abre "Mis proveedores" → "Ver catálogo" y llega a `/compras/marketplace/proveedores/{id}`: ve el nombre del proveedor, "Vinculado" y su catálogo con las galletitas (activas) y sin el alfajor (pausado).

### Pedidos con reserva (SPEC-PROV-005, D27)

Todos con "E2E Pub Galletitas Dulces" (las únicas publicadas al final de 14.14), la tienda en `/compras/marketplace` y el proveedor en `/portal-proveedor`. Los pedidos de la corrida se identifican por el número que devuelve la pantalla (`PED-000123`), nunca por conteos: la bandeja se filtra buscando ese número. Lo reservado se verifica con la API del POS del proveedor (`GET /api/ventas/productos` con el `x-sucursal-id` de su depósito de pedidos: `Stock`, `CantidadReservada` y `Disponible`), siempre **relativo al stock de partida** que mide la preparación.

- [x] **Preparación de pedidos** (sin número): la tienda cancela por la API los pedidos abiertos que haya dejado una corrida cortada, el proveedor apaga "Revisar todos los pedidos" si quedó prendido y se mide el stock de partida (sin reservas; hacen falta al menos 3 unidades).
- [x] **14.15** La tienda busca las galletitas en el catálogo, toca "Agregar" (el ícono "Carrito" cuenta 1), va al carrito, ve su sección y toca "Enviar pedido" → `PED-…` **Pendiente** (no pasa por revisión) con 1 reservada, "Enviaste el pedido" en la línea de tiempo; el disponible del proveedor baja 1 y el stock físico no se toca.
- [x] **14.16** La tienda abre el pedido → "Cancelar pedido" → confirma en el modal → "Pedido cancelado", chip **Cancelado**, reservado "—", sin botón de cancelar, "Cancelaste el pedido" y la fila de "Mis pedidos" dice "Cancelado". El disponible vuelve al de partida y el proveedor lo ve en su pestaña **Cancelados**.
- [x] **14.17** El proveedor prende "Revisar todos los pedidos" en su perfil (sección "Pedidos" → "Guardar"). La tienda envía un pedido de casi todo el disponible (deja 1) → **En revisión** (`REVISION_MANUAL`), sin reserva (el disponible no cambia); la tienda ve "El proveedor tiene que revisar el pedido…" y el motivo en su línea de tiempo. El proveedor lo ve en **En revisión** con "Revisión manual", abre "Revisar" ("En revisión: Revisión manual") y lo **acepta** → "Pedido aceptado", **Pendiente** con todo reservado; el disponible baja lo reservado y el pedido figura en "Pendientes".
- [x] **14.18** La tienda envía otro pedido (1 unidad) → **En revisión**. El proveedor lo abre, toca "Rechazar": el botón del modal está deshabilitado sin motivo; con "Sin reparto esa semana" → "Pedido rechazado", pestaña **Rechazados**. La tienda ve "Rechazado: Sin reparto esa semana" en el detalle y en "Mis pedidos"; nunca reservó: el disponible no se movió.
- [x] **14.19** POS del proveedor (`/ventas`) con el pedido de 14.17 reservando: al buscar "E2E Pub", la tarjeta de las galletitas dice "Disponible: 1 (49 reservadas)" y la del alfajor (sin reservas) "Stock: N". Agregar 1 unidad entra; agregar otra se frena con "no tiene suficiente stock disponible… (Disponible: 1, hay 49 reservadas para pedidos)". La venta se vacía antes y después (se guarda en el navegador).
- [x] **Limpieza** (sin número): la tienda cancela el pedido pendiente de 14.17 (se libera la reserva), no queda ningún otro abierto, el proveedor apaga "Revisar todos los pedidos" y el stock queda como al empezar. Además, el `afterAll` de la fase hace la misma limpieza por la API si algún paso falló a mitad.

### Recepción en la tienda (SPEC-PROV-009, D25)

El pedido de la tienda pasa por el camino del proveedor (factura B a cuenta corriente, carga armada por la API y "Salió") y la tienda lo recibe. Se usan las "E2E Pub Galletitas Dulces" ($9.600 la unidad) y un artículo propio de la tienda, **E2E Rec Galletitas unidad** (barras `E2EREC0001`, costo $1.000, precio $1.500 con 50 % de ganancia en todas sus listas): el proveedor las vende por unidad y la tienda las recibe de a 6 (factor 6). Todo se mide **relativo** al saldo que tenía la tienda con el proveedor al empezar (`saldoAlEmpezar`) y al stock del artículo (0). La caja de la tienda se cierra y se abre por la pantalla; al empezar se anota si estaba abierta o cerrada para dejarla igual.

- [x] **Preparación de la recepción** (sin número): las entregas del proveedor (pedidos, cargas, deuda, stock y su caja abierta), el artículo "E2E Rec" de la tienda con sus maestros (si falta lo crea por la API), sin compras ni asociaciones de corridas cortadas (`limpiarLaRecepcionDeLaFase`), el estado de la caja de la tienda y el saldo de partida.
- [x] **14.34** La tienda pide 4 galletitas (REPARTO); el proveedor las factura ($38.400), arma la carga y toca "Salió": el pedido queda **En reparto** y la tienda ve "Tu pedido está en camino" con "Contar / Confirmar recepción" (sin conteo guardado). Todavía no hay compra ni stock ni asociación (renglón `SIN_ASOCIAR`).
- [x] **14.35** Con la **caja de la tienda cerrada** (la cierra por la pantalla si estaba abierta) abre la recepción: "Falta asociar 1 artículo" con "Confirmar recepción" deshabilitado; busca y elige el artículo E2E Rec, pone factor 6, recibió 3 de 4 con motivo FALTANTE y ve "Entran 18 unidades", el costo $1.000 → $1.600 y "Sube 60 %". El motivo de que no se pueda confirmar nombra la caja abierta; "Guardar conteo" responde 200 y el conteo queda guardado, sin compra, sin stock, sin saldo nuevo y sin caja.
- [x] **14.36** Abre la caja de la tienda y confirma el conteo ya cargado **con el pedido todavía en reparto** (D22): "Recibido el …", link a la cuenta corriente, "Según el proveedor: $38.400", sin diferencia. Una compra por $38.400, stock 18, costo $1.600, precio $2.400 en cada lista, saldo +$38.400 con la marca de Marketplace en la cuenta corriente del proveedor. Confirmar de nuevo falla y no duplica nada.
- [x] **14.37** El proveedor ve en la parada "La tienda confirmó 3 de 4"; el modal abre en "Entregado parcial" con 3 entregadas, "No entregado" bloqueado (con su aviso) y el cobro sin tildar. Al confirmar: NC por una galletita ($9.600) y la carga se cierra. La tienda ve la NC pendiente → "Registrar nota de crédito" (no mueve stock ni caja): el saldo baja a $28.800. Registrarla otra vez da 409.
- [x] **14.38** El proveedor cobra en efectivo los $28.800 que quedaban: la tienda ve "Registrar pago" ($28.800), lo registra una sola vez (sale de su caja, un único pago atado al cobro del proveedor) y el saldo vuelve al de partida. Registrarlo otra vez da 409 "Ese pago ya está registrado".
- [x] **14.39** Segundo pedido de 2 galletitas, entregado por el proveedor (sin cobro): la tienda ya tiene la asociación (no pregunta), recibe 1 con ROTURA y un comentario → diferencia **Informada**, stock +6. El proveedor la ve en "Diferencias informadas" y toca "Aceptar con NC" con "No volvió" (NC por $9.600 y baja). La tienda la ve "Aceptada con NC", registra la NC y debe $9.600.
- [x] **14.40** `/compras/marketplace/asociaciones` lista la asociación creada: galletitas del proveedor → E2E Rec Galletitas unidad, factor 6 (también por la API).
- [x] **Limpieza de la recepción** (sin número): el proveedor cobra lo del segundo pedido y se restauran sus entregas y su caja; en la tienda se borran las compras, NC y pagos de los pedidos (devolviendo el efectivo a la caja), la asociación, y el artículo vuelve a costo $1.000, precio $1.500 y stock 0; el saldo vuelve al de partida y la caja queda abierta o cerrada como estaba. El `afterAll` repite la limpieza por si un paso falló a mitad.

> El control del POS se verifica en la pantalla (el aviso al agregar). El rechazo del servidor al **cobrar** más que el disponible ("Stock insuficiente para …") no se prueba acá porque la fase no abre caja en el comercio proveedor; lo cubren los tests unitarios de `comprobantes`.

## Hallazgos de la corrida

- **Un comercio creado sin mail no puede guardar su Perfil** (`/configuracion`): la pantalla manda `email: ""` y `PUT /api/configuracion` responde 400 `email: Invalid email address` (`z.string().email().optional().nullable()` rechaza el vacío). Los comercios del `global-setup` nacen con mail; el proveedor creado a mano no. Propuesta: `z.preprocess` que convierta `""` en `null` en `payloadSchema` (`src/app/api/configuracion/route.ts`). La fase lo esquiva cargando el mail del proveedor. No se tocó `src/`.
- **El clic de Playwright en "Invitar a PuntoX" cierra el menú al instante** si el cursor no estaba encima y el foco sigue en "Nombre" (`autoFocus` de la ficha); con `hover()` previo funciona y con teclado también. Probablemente es un artefacto del clic sintético, pero conviene mirarlo a mano en el navegador.

## ⚠️ Datos que deja la fase

- **Proveedor E2E:** el cliente `Tienda E2E Vinculada` (mail `tienda.vinculada.e2e@test.com`, CUIT de la tienda) y el vínculo, que **termina `APROBADO`** (la corrida siguiente lo cancela al empezar). Queda además un historial de invitaciones.
- **Tienda E2E:** el CUIT `30-71500001-2` en su Configuración, el proveedor local `Proveedor E2E S.R.L.` (asociado al comercio en PuntoX; aparece en `/proveedores`) y el vínculo con el proveedor.
- **Por SPEC-PROV-005 (pedidos):** la fase **no deja pedidos abiertos**: al terminar, los pedidos de la corrida quedan `CANCELADO` (14.16 y la limpieza) o `RECHAZADO` (14.18), el stock de las galletitas queda como estaba (50, sin reservas) y "Revisar todos los pedidos" queda **apagado**. Se acumulan, eso sí, los pedidos cancelados y rechazados (3 por corrida: aparecen en las pestañas "Cancelados" y "Rechazados" del proveedor y en "Mis pedidos" de la tienda), con su historial. El carrito de la tienda (en su navegador) queda vacío.
- **Proveedor E2E, por SPEC-PROV-004:**
  - Maestros: marca `Marca E2E Pub`, rubro `Rubro E2E Pub` y unidad de medida `Unidad E2E Pub`.
  - Lista de precios `Lista E2E Pub` (por defecto), **solo si el proveedor no tenía ninguna lista**; si ya tenía, se usa la de su cliente / la por defecto / la primera por nombre y no se crea nada.
  - Dos artículos con IVA 21 %, stock 50 en su depósito de pedidos y precio en esa lista: `E2E Pub Alfajor Triple` (código de barras `E2EPUB0001`, $14.400) y `E2E Pub Galletitas Dulces` (`E2EPUB0002`, $9.600).
  - Sus publicaciones: al terminar quedan el alfajor **pausado** y las galletitas **para clientes**; la corrida siguiente las quita (baja lógica) al empezar y las vuelve a publicar desde la UI, que las reactiva con la configuración nueva.
- **Por SPEC-PROV-009 (recepción):** en la tienda, marca `Marca E2E Rec`, rubro `Rubro E2E Rec`, unidad `Unidad E2E Rec` y el artículo `E2E Rec Galletitas unidad` (barras `E2EREC0001`, costo $1.000, precio $1.500, sin stock). Las compras, notas de crédito, pagos y asociaciones **se borran** al terminar y la caja de la tienda queda como estaba. Quedan como historia, como en las demás specs, los dos pedidos B2B (recibidos, sin compra), sus eventos y avisos, las facturas y NC del proveedor, el cobro de lo entregado, la numeración consumida (contadores) y los cierres y aperturas de caja de la tienda de esa corrida.
- Los pedidos de SPEC-PROV-005 se apoyan en ese vínculo aprobado, en su cliente y en esas publicaciones. La spec 9 (facturar y entregar) puede seguir sumando tests acá.

## Detalles que conviene saber

- **Logins:** uno por comercio para toda la fase, más el de "Ya uso PuntoX: entrar" (14.4), que es el que prueba el `callbackUrl`. El límite de login es por IP y lo comparten las demás fases; hay un reintento si salta "Demasiados intentos".
- **HeroUI:** el switch tiene el input transparente (clic en `role=switch`); los desplegables dentro de un modal dejan las opciones `aria-hidden` y duplican las opciones en un `<select>` oculto, por eso `elegirOpcion` filtra `[role='option']` visibles.
- **Servidor de desarrollo:** si `/api/auth/login` (o las rutas nuevas de `/api/portal-proveedor` y `/api/marketplace`) responden 404 con el servidor levantado, el observador de archivos de `next dev` quedó desactualizado; "tocar" (`touch`) los `route.ts` afectados lo arregla sin reiniciar.
- **Tarjetas de Marketplace:** `data-testid="tarjeta-catalogo"` y `stock-catalogo`. Los botones de HeroUI que navegan (`as={Link}`, p. ej. "Ver catálogo") son `button` para Playwright: se ubican por su `aria-label`, no con `getByRole("link")`.
- **Link de la invitación:** se lee de la respuesta del POST (`url`, `token`) y se contrasta con el portapapeles; el origen del link es el del pedido (`http://localhost:3000`).

## Cómo ejecutar

```bash
npx playwright test e2e/journey/13-portal-proveedores.spec.ts --project=chromium --workers=1
```

Antes: `pnpm dev` levantado y, la primera vez, rutas precompiladas (`/signin`, `/compras/marketplace/proveedores`, `/compras/marketplace`, `/portal-proveedor/vinculos`, `/portal-proveedor/publicaciones`, `/invitacion/x`, `/clientes/new`, `/configuracion`). Las publicaciones (14.11 a 14.14) necesitan la migración `20261215140000_publicaciones` aplicada y el servidor reiniciado después de aplicarla. El comercio proveedor tiene que existir (el `global-setup` lo crea con el SuperAdmin si `SA_PASSWORD` es válido; si no, crearlo a mano).

## Dependencias

- Fase 0 (los dos comercios) y Fase 2 (la tienda con su onboarding y su localidad; si falta, el vínculo igual se acepta, pero crear un proveedor local necesita los datos del proveedor, que la fase carga).
- No depende de otras fases ni deja datos que otras usen (salvo la spec 9).
