# Módulo: zonas de reparto y fecha de entrega

> **Spec:** [SPEC-PROV-007](../../Specs/portal-proveedores/fecha-entrega-zonas/spec.md) (v1.3.3), cerrada el 17/12/2026. Es la spec 10 del [Portal de Proveedores](../../Specs/portal-proveedores/README.md) (paso 9) y abre la etapa 2 (entrega, recepción y devoluciones).

En el rubro se reparte **por zona en días fijos** ("martes y viernes en Centro") y con un **horario de corte** ("lo que entra hasta las 18 h sale al día siguiente"). El proveedor lo configura una vez en **Proveedor → Reparto** y la tienda ve en el carrito, antes de enviar, cuándo le llega: "Si pedís antes de las 18 h, te llega el viernes 11/12".

El pedido guarda la fecha y la zona. La fecha se recalcula al aceptar y al facturar, **solo para adelante**, y el aviso de facturado dice el día. Es del **núcleo del proveedor** (`PROV-D16`): la van a usar las entregas (spec 11), el directorio (spec 14) y la preventa (spec 18).

**Para quién:**

- el **proveedor**, que deja de contestar "¿cuándo me llega?" por teléfono y ve sus pedidos por zona y por fecha;
- la **tienda**, que planifica su compra sabiendo el día de entrega o de retiro.

## 1. Reglas de negocio

1. **Zonas** (D1): cada proveedor arma sus `ZonaReparto` con nombre, **días de reparto** (al menos uno; 1 = lunes … 7 = domingo) y localidades del catálogo (`Localidad → Departamento → Provincia`).
   - **Una localidad está en una sola zona** del proveedor (R4): se controla antes de escribir (409 "Quilmes ya está en la zona Centro") y lo garantiza el índice único `[TenantId, LocalidadId]` (un P2002 se traduce al mismo 409).
   - **Nombre único entre las zonas activas** (sin distinguir mayúsculas): 409 "Ya hay una zona con ese nombre". Se sumó en la implementación.
   - **Baja lógica:** desactivar una zona **borra sus localidades**, para que queden libres; los pedidos conservan la zona que tenían. Reactivarla la deja **sin localidades** (la pantalla avisa "cargá sus localidades") y controla que el nombre no lo use otra activa.
   - **Una zona desactivada no se edita** (409 "La zona está desactivada: reactivala antes de editarla"). Se sumó en la implementación.
   - **Borrado definitivo** (`&permanente=true`): solo de una zona ya desactivada y sin pedidos que la usen (clave foránea `Restrict`, con `ejecutarBorradoFisico`: 409 "No se puede eliminar definitivamente: hay pedidos que usan esta zona.").
2. **Configuración** (D2), en `PerfilProveedor`:
   - **horario de corte** `HH:mm` en hora Argentina (vacío = sin corte);
   - **días de preparación**, corridos (0 a 30; por defecto 1);
   - **días fuera de zona** (vacío = no se estima; 1 a 60);
   - **fechas sin reparto** (`FechaSinReparto`: fecha y motivo opcional; feriados, vacaciones, inventario). Al guardar se reemplazan las de hoy en adelante; las pasadas no se tocan ni se devuelven. Fechas repetidas: 400.
   - **Hace falta el perfil comercial:** sin perfil el GET devuelve los valores por defecto y el PUT responde 409 "Completá primero tu perfil comercial". Se sumó en la implementación.
3. **Cálculo** (D4, R1, R2): una sola función pura, `calcularFechaEntrega()` en [`src/lib/reparto/fechaEntrega.ts`](../../src/lib/reparto/fechaEntrega.ts), que trabaja con días `AAAA-MM-DD` de **hora Argentina** (nunca suma horas a un `Date` en UTC):
   1. **día base:** hoy si no hay corte o si es antes del corte; si no, mañana. **El corte es estricto:** a las 18:00 en punto ya es después del corte;
   2. se suman los **días de preparación**;
   3. la **fecha estimada** es el primer día de reparto de la zona, desde ahí, que no sea una fecha sin reparto. Busca hasta 60 días; si no encuentra, no hay fecha.

   Devuelve `{ fecha, tipo, zonaId, zonaNombre, corte, diasReparto, antesDelCorte }`, con `tipo` `ZONA`, `FUERA_DE_ZONA`, `SIN_FECHA`, `RETIRO` o `SIN_ZONAS`.
4. **Fuera de zona** (D5): con días fuera de zona, fecha = **día base + esos días** ("Fuera de las zonas de reparto: fecha aproximada, viernes 11/12"); sin ese dato, no hay fecha ("Fuera de las zonas de reparto: consultá con el proveedor"). **El pedido se puede enviar igual** (Q3). La fecha aproximada se guarda **sin zona**, y las pantallas la muestran con "(aproximada)".
5. **Sin zonas** (D6, D13): un proveedor sin zonas activas no muestra fecha de reparto en ningún lado, **aunque tenga días fuera de zona**: todo queda como en las specs 8 y 9 (R6). La configuración avisa "Cargá al menos una zona para que tus clientes vean la fecha".
6. **Retiro en el local** (D11, R8): con `formaEntrega: RETIRO` no se miran zonas ni días de reparto: la fecha es el **día base + los días de preparación**, corrida al siguiente día que no sea una fecha sin reparto (vale como día sin atención, Q6). No guarda zona y **tiene fecha siempre**, aunque el proveedor no tenga zonas o la tienda esté fuera de ellas.
7. **Localidad de entrega** (D3): la de la **sucursal de entrega** de la tienda si la tiene cargada (`Sucursal.LocalidadId`, nuevo y opcional); si no, la del **cliente en el proveedor** (`Persona.LocalidadId`, que siempre existe). En un pedido interno de un cliente sin PuntoX, la del cliente. La sucursal es de otro comercio: se lee solo por el id que ya trae el vínculo o el pedido (`localidadDeEntrega()`).
8. **El servidor decide** (R3): la fecha nunca llega en el body; los esquemas son estrictos y la rechazan.
9. **Multi-tenant** (R7): zonas, configuración y fechas sin reparto son del comercio de la sesión. La tienda solo ve el resultado del cálculo y el texto de su zona.

## 2. Dónde se usa la fecha

Todo sale de `fechaParaPedido()` y `correrFechaSiHaceFalta()` de [`src/lib/reparto/contexto.ts`](../../src/lib/reparto/contexto.ts), que leen zonas activas, perfil, fechas sin reparto y la localidad de entrega y llaman a `calcularFechaEntrega()` (R1).

| Momento | Qué pasa | Sentido |
|---|---|---|
| **Carrito** (`validarCarrito()`, D7) | Devuelve `entrega: { fecha, tipo, texto, zonaNombre }` con la sucursal y la forma de entrega que la tienda está eligiendo. Texto: "Si pedís antes de las 18 h, te llega el viernes 11/12"; pasado el corte (o sin corte), "Te llega el martes 15/12"; fuera de zona, los de la regla 4; retiro, "Listo para retirar en Casa Central desde el martes 15/12". Sin zonas, `tipo: "SIN_ZONAS"` y `texto: null` | — |
| **Enviar** (`enviarPedido()`) y **pedido interno** (`crearPedidoInterno()`) (D8) | Guardan `FechaEntregaEstimada` y `ZonaRepartoId` dentro de su transacción, también si el pedido queda en revisión | — |
| **Cambiar la forma de entrega** (`cambiarFormaEntrega()`, D11) | Recalcula con la forma nueva y registra `FECHA_ENTREGA` si cambia el día; si solo cambia la zona, la corrige sin ensuciar el historial | Cualquiera |
| **Aceptar** un pedido en revisión (`aceptarPedido()`, D12) | Recalcula con la hora de la aceptación, con el hecho `FECHA_ENTREGA` y sin notificación aparte | Solo adelante (R5) |
| **Facturar** (`alConfirmar` de `facturarPedido.ts`, D8) | Recalcula con la hora de la factura dentro de la transacción de la venta; el hecho `FECHA_ENTREGA` queda después de `FACTURAR` | Solo adelante (R5) |

- **Historial:** cada cambio deja el hecho `FECHA_ENTREGA` con "Del viernes 11/12 al martes 15/12" (spec 8, D19). La tienda lo ve como "{proveedor} cambió la fecha de entrega".
- **Aviso de facturado** (D8; corrección 2 del plan; `textoAvisoFactura()`): dice siempre el día. Reparto: "Tu pedido PED-000123 fue facturado. Llega el martes 15/12"; si se corrió al facturar, "… Cambió la fecha de entrega: ahora llega el jueves 17/12". Retiro: "… Listo para retirar en Casa Central desde el martes 15/12"; si se corrió, "… Cambió la fecha: listo para retirar en Casa Central desde el …" (este último texto no está en la spec: ver [pendientes](#8-limitaciones-y-pendientes)). Sin fecha, como antes: "Te avisamos el día de entrega" o "Listo para retirar en Casa Central". `huboCorrimientoAlFacturar()` lo deduce del historial (un `FECHA_ENTREGA` posterior al último `FACTURAR`). El mismo texto sale en el aviso a la tienda, en "Compartir aviso" y en la tarea diaria.
- **Pedidos de ambos lados:** las rutas devuelven `entrega: { fecha, zonaId, zonaNombre, texto }` ([`src/lib/pedidos/entrega.ts`](../../src/lib/pedidos/entrega.ts), con `textoPedido()`): "Entrega estimada: viernes 11/12", "Entrega estimada: viernes 11/12 (aproximada)" (reparto sin zona) o "Para retirar desde el martes 15/12". Sin fecha, todo `null`.
- **Página del proveedor para la tienda** (D14, `textoZonaTienda()`): con la localidad de la sucursal de entrega del vínculo o la del cliente (D3), "Reparte en tu zona: martes y viernes · Corte 18 h"; fuera de zona, "Tu localidad está fuera de sus zonas de reparto"; sin zonas, nada.

## 3. Datos (Prisma)

Migración `20261216200000_zonas_reparto` (aditiva: 3 tablas, 6 columnas y 4 claves foráneas `Restrict`; no toca datos), aplicada **solo en la base de prueba** con autorización de Albano el 16/12/2026, sin drift.

| Modelo | Campos |
|---|---|
| `ZonaReparto` (nuevo) | `TenantId`, `Nombre` (100), `DiasReparto Int[]` (1 = lunes … 7 = domingo), `EstaEliminado`. Índice `[TenantId]` |
| `ZonaRepartoLocalidad` (nuevo) | `TenantId`, `ZonaId` → `ZonaReparto`, `LocalidadId` → `Localidad`. Único `[TenantId, LocalidadId]` (R4) e índice `[ZonaId]` |
| `FechaSinReparto` (nuevo) | `TenantId`, `Fecha @db.Date`, `Motivo?` (100). Único `[TenantId, Fecha]` |
| `PerfilProveedor` | Suma `HorarioCorte String? @db.VarChar(5)`, `DiasPreparacion Int @default(1)` y `DiasEntregaFueraZona Int?` |
| `PedidoB2B` | Suma `FechaEntregaEstimada DateTime? @db.Date` y `ZonaRepartoId BigInt?` → `ZonaReparto`, con el índice `[ProveedorTenantId, ZonaRepartoId, FechaEntregaEstimada]` |
| `Sucursal` | Suma `LocalidadId BigInt?` → `Localidad` (D3, Q1) |

Las tablas nuevas no tienen clave foránea a `Tenant`, como dice §5.1 de la spec. Las fechas `@db.Date` se leen con `fechaDeDb()` / `fechaDbAString()`.

## 4. Código

| Archivo | Qué |
|---|---|
| [`src/lib/reparto/fechaEntrega.ts`](../../src/lib/reparto/fechaEntrega.ts) | Puro: `calcularFechaEntrega()` y los textos `textoDia()` ("viernes 11/12"), `textoDiasReparto()`, `textoCarrito()`, `textoPedido()`, `textoZonaTienda()`, `textoCambioFecha()` y `esPosterior()` |
| [`src/lib/reparto/contexto.ts`](../../src/lib/reparto/contexto.ts) | `localidadDeEntrega()` (D3), `datosDeReparto()`, `fechaParaPedido()`, `correrFechaSiHaceFalta()` (con `soloAdelante`), `fechaDeDb()` / `fechaADb()` |
| [`src/lib/pedidos/entrega.ts`](../../src/lib/pedidos/entrega.ts) | `entregaDelPedido()` y `SELECT_ENTREGA_PEDIDO`: la entrega de un pedido para las pantallas |
| [`src/lib/validations/reparto.schema.ts`](../../src/lib/validations/reparto.schema.ts) | Zod estrictos de zonas, configuración y vista previa |
| [`src/lib/sucursal/localidad.ts`](../../src/lib/sucursal/localidad.ts) | `localidadId` de la sucursal: esquema, validación contra el catálogo y forma de respuesta |
| `src/lib/pedidos/{carrito,crearPedido,facturarPedido}.ts` | El carrito, el envío, el interno, el cambio de forma de entrega, aceptar, facturar y el aviso (ver la sección 2) |
| `src/components/portal-proveedor/reparto/` | `RepartoTabs`, `ZonasCRUD`, `ZonaForm`, `SelectorLocalidades`, `ConfiguracionReparto`, `VistaPreviaReparto` y `useReparto.ts` |

## 5. API

Todas en [API.md](../API.md). Las tres rutas nuevas son solo de proveedores (`tipoComercio: "PROVEEDOR"`):

- `GET · POST · PATCH · DELETE /api/portal-proveedor/reparto/zonas` (`reparto:get` / `reparto:set`): listado paginado (`?q=` por zona o localidad, `?incluirInactivos=true`), `?Id=`, `?localidades=ocupadas[&excluirZonaId=]` (las ya usadas, para el modal); alta y edición con `{ nombre, diasReparto, localidadIds }` (la edición reemplaza las localidades); `DELETE ?Id=` alterna la baja y `&permanente=true` borra de verdad.
- `GET · PUT /api/portal-proveedor/reparto/configuracion` (`reparto:get` / `reparto:set`): corte, preparación, días fuera de zona y fechas sin reparto; el GET suma `hayZonas` y `tienePerfil`.
- `GET /api/portal-proveedor/reparto/vista-previa` (`reparto:get`): `?localidadId=&momento=&formaEntrega=`, con la fecha, el texto que vería la tienda y la frase para el proveedor.

**Cambian:** `POST /api/marketplace/carrito/validar` (`sucursalEntregaId` y `formaEntrega` opcionales; `entrega`), `GET`/`POST /api/marketplace/pedidos` (`entrega`), `GET`/`PATCH /api/portal-proveedor/pedidos` (`entrega`, `?zonaId=`, `?sortBy=fechaEntrega&sortOrder=`, el aviso con el día), `GET /api/marketplace/proveedores/[id]` (`repartoEnTuZona`) y `/api/sucursales`, `/api/sucursales/[id]` (`localidadId` y `localidad`).

## 6. Pantallas

| Ruta | Para | Qué hace |
|---|---|---|
| `/portal-proveedor/reparto` ("Reparto", menú Proveedor, después de "Pedidos") | Proveedor, `reparto:page` | Pestaña **"Zonas"** (`GenericCrud`): nombre, días como chips y localidades; el modal pide nombre, días y localidades con buscador (las que ya están en otra zona salen marcadas "En la zona X" y no se pueden elegir; los 409 se muestran dentro del modal). Desactivar pide confirmación y avisa cuántas localidades se liberan; reactivar avisa que vuelve sin localidades; el borrado definitivo va por la acción masiva. Pestaña **"Configuración"**: horario de corte, días de preparación, días fuera de zona, fechas sin reparto con motivo, el aviso de D13 sin zonas, el aviso y el bloqueo sin perfil comercial ("Completá primero tu perfil comercial… Ir al perfil") y la **vista previa** (localidad, forma de entrega y momento): "Un pedido de Quilmes que entra hoy a las 19 h llega el martes 15/12" |
| `/portal-proveedor/pedidos` y el detalle | Proveedor | Columnas **"Entrega estimada"** y **"Zona"**, filtro **"Todas las zonas"** (solo si hay zonas) y orden "Más recientes primero", "Entrega más próxima primero" o "Entrega más lejana primero" (lo ordena el servidor). El detalle muestra la fecha bajo el número y la zona en "Entrega" |
| `/compras/marketplace/carrito` | Tienda | Debajo del total de cada proveedor, el texto de la entrega (camión para reparto, tienda para retiro). Cambiar la sucursal de entrega o "¿Cómo lo recibís?" recalcula la fecha |
| `/compras/marketplace/proveedores/[id]` | Tienda | "Reparte en tu zona: martes y viernes · Corte 18 h" bajo la localidad del proveedor |
| `/compras/marketplace/pedidos` ("Mis pedidos") y el detalle | Tienda | "Entrega estimada: viernes 11/12" o "Para retirar desde el martes 15/12" en la columna "Entrega", en las tarjetas y en la cabecera del detalle |
| `/sucursales` | Todos | Campo **"Localidad"** (opcional) con el buscador de localidades, la ayuda "Tus proveedores la usan para calcular cuándo te entregan" y "Quitar localidad"; la tabla la muestra bajo la dirección. Ver [sucursales.md](sucursales.md) |

## 7. Permisos

- Módulo nuevo **`reparto`** ("Reparto", `page`/`get`/`set`, `tipos: ["PROVEEDOR"]`, D10). El proveedor pasa a **20 módulos y 57 claves**; la tienda sigue con **17 y 48**. Ver [permisos.md](permisos.md).
- `routePermissions` mapea `/portal-proveedor/reparto` a `reparto:page`.
- La fecha del carrito y la página del proveedor usan `marketplace:get`; los pedidos, los permisos de siempre (`pedidos_b2b`, `marketplace`).

## 8. Limitaciones y pendientes

Detalle en el [ROADMAP](../ROADMAP.md) ("Retoques de SPEC-PROV-007"):

- la **vista previa** lee los datos con su propia consulta y no con `datosDeReparto()` (mismo resultado; unificar);
- la **vista previa** calcula con la configuración **guardada**, no con la que se está editando;
- si el proveedor deja de ofrecer retiro con un carrito en "retirar", el validar sigue calculando el retiro y la pantalla puede mostrar "Listo para retirar en el local desde …" mientras el pedido se envía como reparto;
- el texto del aviso de retiro con fecha corrida ("Cambió la fecha: listo para retirar en … desde …") no está en la spec: confirmar la redacción;
- la fecha de la carga (spec 11, D14) y la cobertura en el directorio (spec 14) llegan con sus specs. No hay calendario oficial de feriados (Q2).

## 9. Tests

- **Unitarios:**
  - cálculo: `src/lib/reparto/fechaEntrega.test.ts` (78 casos: antes, en y después del corte; sin corte; preparación 0, 1 y 3; fechas sin reparto seguidas; cruce de semana, mes y año; fuera de zona; hora Argentina frente a UTC; retiro) y `src/lib/reparto/contexto.test.ts` (30, con Prisma mockeado);
  - rutas: `src/app/api/portal-proveedor/reparto/{zonas,configuracion,vista-previa}/route.test.ts`, `src/lib/validations/reparto.schema.test.ts`, y ampliados `marketplace/{carrito/validar,pedidos,proveedores/[id]}`, `portal-proveedor/pedidos`, `sucursales`, `sucursales/[id]`, `permisos-rutas.test.ts` y `src/lib/validations/pedido.schema.test.ts`;
  - pedidos: `src/lib/pedidos/{carrito,crearPedido,facturarPedido}.test.ts` (fecha en el carrito y el pedido, recálculo solo para adelante al aceptar y facturar, aviso con el día y sin zonas igual que antes, R6);
  - permisos: `permissions.test.ts`, `modulos.test.ts`, `routePermissions.test.ts`, `Sidebar.test.tsx` y `RolForm.test.tsx`;
  - pantallas: `src/components/portal-proveedor/reparto/*.test.tsx`, `src/app/(dashboard)/portal-proveedor/reparto/page.test.tsx`, y ampliados `PedidosBandeja`, `PedidoDetalle`, `PaginaCarrito`, `PaginaProveedor`, `MisPedidos`, `DetallePedido` y `SucursalForm`.

  Total del proyecto al cierre: **7982 verdes**.
- **E2E:** fase 14, pasos 14.22 a 14.26 y la limpieza del reparto (`e2e/journey/13-portal-proveedores.spec.ts`, D15): el proveedor crea "E2E Zona" con la localidad de la tienda, fija el corte y la preparación y ve la vista previa; la tienda ve el texto del carrito, envía y el pedido queda con la fecha y la zona; la página del proveedor dice "Reparte en tu zona"; con retiro, "Listo para retirar en … desde …" y el pedido sin zona. La limpieza cancela los pedidos, borra la zona y restaura la configuración, así el resto de la fase sigue sin zonas.
