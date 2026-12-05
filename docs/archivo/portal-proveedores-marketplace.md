# 📦 Especificación Técnica (SDD): Proveedores, Preventistas y Marketplace B2B

> **🗄️ Archivado el 05/12/2026.** Este documento fue el borrador de origen del Portal de Proveedores. Se dividió en specs SDD, que son la referencia vigente: ver el mapa en [Specs/portal-proveedores/README.md](../../Specs/portal-proveedores/README.md). Varias decisiones cambiaron al escribirlas: por ejemplo, no hay "caja de calle" (cobros a rendir), la calle no factura y la autoventa y el ticket por Bluetooth se descartaron.

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-PROV-001` |
| **Versión** | `2.6.0` |
| **Estado** | 🟡 **PROPUESTO / EN REVISIÓN** |
| **Fecha de actualización** | 2026-12-02 |
| **Investigación del rubro** | [portal-proveedores-investigacion.md](../negocio/portal-proveedores-investigacion.md) |
| **Módulos relacionados** | Artículos, Stock, Ventas, Facturación Electrónica, Notas de Crédito, Caja, Empleados y Perfiles, Clientes, Cuentas Corrientes, Compras, Notificaciones |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.1.0 | 2026-10-09 | Portal del proveedor con 6 secciones, catálogo Público/Privado, pedidos B2B, cuenta corriente B2B propia. |
| 2.0.0 | 2026-12-01 | El proveedor pasa a ser un Tenant que reutiliza los módulos de la tienda. Se separa **seguir** (notificaciones) de **ser cliente**. Comunicados y promociones para seguidores. Módulo de preventistas y reparto. Se eliminan `CuentaProveedor`, `ArticuloProveedor` y `MovimientoCtaCteB2B`. |
| 2.1.0 | 2026-12-01 | Decisiones D1–D7 resueltas. **Nuevo flujo del pedido**: el pedido reserva stock, la venta se emite como en una tienda (factura electrónica o no) y descuenta el stock real, y la entrega es una etapa posterior con pantalla de carga del vehículo y confirmación de la tienda. **Plan Proveedor** único. Verificación por el superadmin. **Preventa pasa a ser un módulo opcional** que se implementa al final. Idea a futuro: envío de la factura por link de WhatsApp. |
| 2.2.0 | 2026-12-01 | **Reserva mixta**: los pedidos de clientes aprobados reservan stock al enviarse; los que necesitan revisión (tienda sin vínculo, vínculo suspendido, límite de crédito superado) entran `EN_REVISION` sin reserva hasta que el proveedor los acepta. **Las reservas vencen** a los días configurados (N1 resuelta). Nueva sección **§2.5 Arquitectura y reutilización de código** y **Fase 0** de preparación del código compartido. |
| 2.3.0 | 2026-12-01 | **D9**: solo las tiendas compran a proveedores (sin compras entre proveedores). Nueva sección **§2.6 Inventario de pantallas** (reutilizadas sin cambios, con ajustes y nuevas). Las solicitudes de vínculo pasan a `/portal-proveedor/vinculos`. |
| 2.4.0 | 2026-12-01 | **Monto mínimo de compra** (§3.2.1): mínimo general del proveedor y mínimo propio por cliente, barra de avance en el carrito, validación en el backend con el total recalculado, excepciones con motivo en pedidos cargados por el proveedor. Nueva pregunta abierta N6 (recargo y mínimo por zona). |
| 2.4.1 | 2026-12-01 | **D10**: un pedido por debajo del monto mínimo no se envía, sin recargo ni excepciones, cualquiera sea su origen. Se elimina la excepción con motivo para pedidos internos y de preventista. N6 queda solo para el mínimo por zona. |
| 2.4.2 | 2026-12-01 | **D11**: un único monto mínimo por proveedor, igual para todas las tiendas. Se eliminan el mínimo propio por tienda (`VinculoComercial.MontoMinimoPedido`) y la pregunta N6 sobre el mínimo por zona. |
| 2.5.0 | 2026-12-02 | Cambios surgidos de la [investigación del rubro](../negocio/portal-proveedores-investigacion.md): **unidad de venta por bulto** y conversión en la recepción (§3.1, §3.6); **fecha de entrega** por zonas de reparto y horario de corte (§3.2.2); **plazo de pago y deuda vencida** (§3.8, motivo `DEUDA_VENCIDA`); **devoluciones y cambios** después de la entrega (§3.9); **cambios de precio con fecha de vigencia** (§3.10); **percepciones e impuestos internos** en la factura, en el primer lanzamiento (§3.11). **Vínculo por invitación** del proveedor, sin depender del directorio (§4.1). **Plan por etapas** (§13). Decisiones D12–D18. Requisito previo cumplido: Factura A a monotributistas y condición IVA del receptor con los códigos de ARCA (02/12/2026). |
| 2.5.1 | 2026-12-02 | **D19 (ex N3)**: el POS del proveedor no puede vender stock reservado (ni con permiso ni con stock negativo); vuelve a la venta cuando la reserva se libera. **D20 (ex N4)**: el módulo de preventa va incluido en el Plan Proveedor. |
| 2.6.0 | 2026-12-02 | **Autoventa** en el módulo de calle (§5.8, etapa 4): el camión es una sucursal de tipo `VEHICULO`, el stock se mueve con **transferencias** (núcleo compartido) y el día cierra con conciliación. **D21–D23**: autoventa en la etapa 4; en la calle, cuenta corriente solo dentro del crédito y sin deuda vencida (si no, contado); ticket por impresora Bluetooth y por WhatsApp. **D24 (ex N2)**: las diferencias en la entrega se corrigen con nota de crédito y código de motivo. CAEA para facturar sin señal. No quedan decisiones abiertas. |

---

## 1. Resumen Ejecutivo y Objetivos

### 1.1 Contexto y Problema
Hoy las Tiendas en PuntoX gestionan a sus proveedores como registros locales pasivos (`Proveedor`) y cargan a mano comprobantes de compra, costos y listas de precios cuando reciben mercadería. No hay un canal digital para que los distribuidores publiquen su catálogo, reciban pedidos, avisen novedades a sus clientes ni organicen la entrega.

A la vez, un distribuidor necesita casi todo lo que PuntoX ya ofrece a una tienda: artículos con stock por depósito, ventas con facturación electrónica, caja, empleados con perfiles y permisos, y clientes con cuenta corriente.

### 1.2 Solución Propuesta
Sumar a los **Proveedores** como un segundo tipo de cuenta de PuntoX. **Funciona igual que una tienda**, incluida la venta al público, y agrega:

1. **Publicar artículos** en el Marketplace B2B para que las tiendas los vean y hagan pedidos.
2. **Ser seguido por tiendas** y enviarles **comunicados**: nuevo producto, nueva promoción, cambio de precio, vuelta de stock, avisos generales.
3. **Gestionar la entrega** de lo vendido: qué hay que cargar en el vehículo, qué se entregó y la confirmación de la tienda.
4. **Módulo opcional de calle**: preventistas y repartidores que recorren tiendas físicas (usen PuntoX o no) para tomar pedidos, vender, entregar y cobrar, y **autoventa** desde el camión (§5.8). Se implementa al final y puede activarse o no.

```mermaid
graph LR
    P[🏢 Proveedor] -->|Publica catálogo y comunicados| T[🏬 Tienda]
    P -->|Factura y entrega| T
    T -->|Sigue, pide y confirma la recepción| P
    T -->|Vende con POS y factura| C[👤 Cliente Final]
    P -.->|Venta al público con POS| C
    PV[🧑‍💼 Preventista - módulo opcional] -.->|Visita, toma pedidos, vende y cobra| T
```

### 1.3 Proceso principal

1. El **proveedor publica** sus artículos en el Marketplace.
2. La **tienda hace un pedido**. Si es un cliente aprobado y el pedido cumple sus condiciones, el stock del proveedor queda **comprometido** (reservado) en ese momento y las demás tiendas ven el stock disponible real. Si el pedido necesita revisión (por ejemplo, una tienda nueva o que supera su límite de crédito), queda en revisión y reserva cuando el proveedor lo acepta (§3.3).
3. El **proveedor genera la venta** a partir del pedido y emite la factura, electrónica o no, igual que una venta de tienda. **En ese momento se descuenta el stock real** y se libera la reserva.
4. El proveedor ve en la **pantalla de entregas** los pedidos facturados que tiene que entregar y la **cantidad total de cada producto**, para cargar el vehículo.
5. Al volver del reparto, **marca los pedidos como entregados**.
6. La **tienda confirma la recepción**. Recién entonces se registra la compra y entra el stock en la tienda.

```mermaid
graph LR
    A[Publicación] --> B[Pedido<br/>stock reservado]
    B --> C[Venta + factura<br/>stock descontado]
    C --> D[Carga del vehículo]
    D --> E[Entregado]
    E --> F[La tienda confirma<br/>compra + stock en la tienda]
```

### 1.4 Actores

| Actor | Quién es | Qué hace en PuntoX |
|---|---|---|
| **Tienda** | Tenant de tipo `TIENDA` (lo que existe hoy). | Vende con el POS. Sigue proveedores, recibe comunicados, compra en el Marketplace y confirma recepciones. |
| **Proveedor** | Tenant de tipo `PROVEEDOR` (distribuidora, mayorista, fabricante). | Todo lo que hace una tienda, incluida la venta al público, más publicaciones, pedidos B2B, comunicados y entregas. |
| **Vendedor / administración del proveedor** | Empleados del proveedor con los perfiles habituales. | Gestionan pedidos, generan las ventas, arman la carga y marcan las entregas. |
| **Preventista** *(módulo opcional)* | Empleado del proveedor con el perfil "Preventista". | Visita su cartera, toma pedidos, genera ventas, cobra y rinde su caja. |
| **Repartidor** *(módulo opcional)* | Empleado del proveedor con el perfil "Repartidor". | Marca entregas y cobros desde el teléfono. Sin el módulo, la administración marca las entregas desde el panel. |
| **Vendedor de autoventa** *(módulo opcional)* | Empleado del proveedor con el perfil "Autoventa". | Sale con el camión cargado y en cada cliente vende, factura, entrega y cobra; al volver, rinde la caja y lo que queda en el camión (§5.8). |
| **Cliente final** | Cliente de una tienda o del proveedor en el mostrador. | Sin cambios. |

### 1.5 Fuera de alcance
- **Un comercio no puede ser tienda y proveedor a la vez.** El tipo se elige al darse de alta y no cambia. No hace falta: el proveedor ya tiene todas las funciones de una tienda, incluida la venta al público.
- **Compras entre proveedores en el Marketplace.** Solo las tiendas compran a proveedores. Un proveedor registra lo que compra a sus propios proveedores con los módulos de Proveedores y Compras, como hoy.
- Pago online dentro del Marketplace (pasarela). Los pagos se registran como hoy: efectivo, transferencia, cheque, cuenta corriente.
- WhatsApp Business API (cuenta de Meta). Los envíos por WhatsApp se plantean con links `wa.me` (ver §14).
- Logística de terceros y seguimiento GPS en vivo del vehículo.

---

## 2. Principio de diseño: el proveedor es un Tenant

En la v1.1 el proveedor era una entidad aparte (`CuentaProveedor`) con su propio catálogo (`ArticuloProveedor`) y su propia cuenta corriente (`MovimientoCtaCteB2B`). Eso duplicaba modelos que ya existen y obligaba a reconstruir ventas, caja, empleados y permisos.

Desde la v2.0 se agrega `Tipo` al `Tenant` (`TIENDA` | `PROVEEDOR`) y el proveedor usa la misma aplicación. **Regla general: todo funciona como en una tienda; lo nuevo es la publicación, el pedido, la entrega y, opcionalmente, la preventa.**

### 2.1 Qué se reutiliza

| Necesidad del proveedor | Módulo existente que la cubre | Ajuste necesario |
|---|---|---|
| Catálogo de productos | `Articulo`, `Marca`, `Rubro`, `UnidadMedida`, `Iva` | Publicación aparte en `PublicacionArticulo` (§3.1). |
| Stock por depósito | `Sucursal` + `ArticuloStock` | Las sucursales del proveedor funcionan como depósitos. Se agrega `CantidadReservada` (§3.3). |
| Venta al público | POS / Ventas | Vende solo el stock **disponible** (descontando lo reservado); lo reservado no se puede vender (D19). |
| Venta de un pedido B2B | Ventas + `Comprobante` + `FacturaElectronica` (ARCA) | La venta se genera desde el pedido, con los mismos comprobantes, reglas de facturación y descuento de stock que hoy (§3.4). |
| Diferencias en la entrega | Notas de Crédito (ARCA) | Faltantes, roturas o rechazos se corrigen con una nota de crédito (§3.5). |
| Precios mayoristas y por cliente | `ListaPrecio` + `PrecioLista` + `Persona_Cliente.ListaPrecioId` | Se asigna una lista por cliente (reemplaza el "descuento especial" de la v1.1). |
| Promociones por cantidad | `PromocionCantidad` | Se muestran en el Marketplace. Las promociones con vigencia se suman en §4.3. |
| Clientes (las tiendas que le compran) | `Persona` + `Persona_Cliente` | Vínculo con la tienda en PuntoX (§4.1). Con preventa, datos de cartera (§5.2). |
| Cuenta corriente con las tiendas | `Movimiento_CuentaCorriente` + cobros | Sin cambios: una venta en cuenta corriente debita como siempre. |
| Caja | `Caja` (ya guarda `UsuarioAperturaId`) | Sin cambios. Con preventa, cada preventista abre su caja de calle (§5.6). |
| Empleados, perfiles y permisos | `Persona_Empleado`, `Usuario`, `Perfiles`, `PerfilPermiso` | Permisos nuevos (§7). Con preventa, perfiles "Preventista" y "Repartidor". |
| Notificaciones | `Notificacion` | Pedidos, entregas y comunicados llegan como notificaciones (§4.4). |
| Analíticas | Módulo de analíticas | Reportes por cliente y, con preventa, por preventista y zona. |

### 2.2 Qué hay que construir

| Área | Entidades nuevas | Alcance |
|---|---|---|
| Perfil, publicación y Marketplace | `PerfilProveedor`, `PublicacionArticulo`, `ArticuloStock.CantidadReservada` | Núcleo |
| Pedidos y entregas | `PedidoB2B`, `DetallePedidoB2B`, `Reparto` (hoja de carga) | Núcleo |
| Seguir y vínculo comercial | `SeguimientoProveedor`, `VinculoComercial` | Núcleo |
| Comunicados y promociones | `ComunicadoProveedor`, `PromocionProveedor`, `PromocionProveedorArticulo` | Núcleo |
| Lado tienda | `Proveedor.ProveedorTenantId`, `AsociacionArticuloProveedor` (con `Factor` de conversión) | Núcleo |
| Unidad de venta | `PublicacionArticulo.UnidadesPorBulto` / `NombreUnidadVenta` | Núcleo |
| Fecha de entrega | `ZonaReparto`, `PerfilProveedor.HorarioCorte` | Núcleo |
| Plazo de pago | `Persona_Cliente.DiasPlazoPago`, `Comprobante.FechaVencimientoPago` | Núcleo **compartido** (sirve también a las tiendas) |
| Devoluciones y cambios | `SolicitudDevolucion`, `DetalleSolicitudDevolucion` | Núcleo |
| Precios con fecha de vigencia | `CambioPrecioProgramado`, `CambioPrecioProgramadoDetalle` | Núcleo **compartido** |
| Percepciones e impuestos internos | `RegimenPercepcion`, `AlicuotaPercepcionCliente`, `Articulo.ImpuestoInterno*`, `TributoComprobante` | Núcleo **compartido** |
| Preventa | `ZonaVenta`, `CarteraCliente`, `Visita` | **Módulo opcional** |
| Autoventa | `Sucursal.Tipo = VEHICULO`, `CierreVehiculo`, `DetalleCierreVehiculo` | **Módulo opcional** |
| Transferencias de stock | `TransferenciaStock`, `DetalleTransferenciaStock` | Núcleo **compartido** (se construye en la etapa 4 para la autoventa; sirve a cualquier comercio con varios depósitos) |

"Núcleo compartido" = vive en el núcleo (ventas, cuentas corrientes, precios, facturación) y lo usa cualquier comercio, sea tienda o proveedor, sin condiciones por tipo (regla 1 de §2.5).

### 2.3 Plan, alta y verificación
- **Plan Proveedor**: un plan nuevo y único para proveedores. Incluye todo lo del **Plan Pro** de las tiendas más los módulos de proveedor (publicaciones, pedidos B2B, comunicados y entregas) y el **módulo de preventa** (D20), que el proveedor activa si lo usa. Se carga como un `PlanSaaS` más, desde el superadmin.
- **Alta**: el tipo (`TIENDA` o `PROVEEDOR`) se elige al registrarse o al crear el tenant desde el superadmin, y no se cambia después.
- **Verificación**: la hace el **superadmin**, que revisa el CUIT y la actividad, desde la ficha del tenant. Hasta que esté verificado, el proveedor puede usar todo el sistema y trabajar con sus clientes aprobados, pero **no aparece en el directorio** del Marketplace y sus publicaciones públicas solo las ven sus clientes.

### 2.4 Navegación
El proveedor entra al mismo panel (`(dashboard)`) que una tienda, con el POS y todos los módulos habituales. El menú suma los módulos de proveedor según los permisos del usuario:

```
Panel del Proveedor
├── 📊 Dashboard                     (KPIs de distribución, ver §6)
├── 🛒 Ventas / POS                  (módulo existente: venta al público y ventas de pedidos)
├── 📦 Artículos / Stock / Precios   (módulos existentes; el stock muestra lo reservado)
├── 🌐 Publicaciones                 /portal-proveedor/publicaciones
├── 📑 Pedidos B2B                   /portal-proveedor/pedidos
├── 🚚 Entregas                      /portal-proveedor/entregas
├── 👥 Clientes                      (módulo existente, con indicador de vínculo)
├── 🤝 Tiendas vinculadas            /portal-proveedor/vinculos (solicitudes, clientes y seguidores)
├── 📣 Comunicados y Promociones     /portal-proveedor/comunicados
├── 💵 Caja / Cuentas Corrientes     (módulos existentes)
├── 🧑‍💼 Empleados y Perfiles          (módulo existente)
├── 🧭 Preventa                      /portal-proveedor/preventa   ← solo con el módulo activo
└── ⚙️ Perfil comercial              /portal-proveedor/perfil
```

Con el módulo de preventa activo, preventistas y repartidores tienen además una vista móvil, `/calle` (§5).

### 2.5 Arquitectura y reutilización de código

**Decisión**: el proveedor **reutiliza el código de la tienda**. No se crea una aplicación, un dashboard ni pantallas paralelas para artículos, ventas, caja, clientes o empleados.

**Por qué**:
- Lo más caro y riesgoso del sistema (facturación electrónica con ARCA, notas de crédito, transacciones de stock por sucursal, cierres de caja, cuentas corrientes, permisos y aislamiento entre comercios) es exactamente lo que el proveedor necesita igual que una tienda, y ya está probado.
- Duplicarlo implica corregir cada error dos veces y que las dos versiones se separen con el tiempo.
- Los tests del núcleo (Vitest y Playwright) sirven para los dos tipos de comercio en lugar de tener que escribirse de nuevo.
- El esfuerzo se concentra en lo realmente nuevo: Marketplace, pedidos, entregas, comunicados y preventa.

Separar solo tendría sentido si los proveedores fueran otro producto (otra marca, otro equipo o una forma de uso muy distinta), que no es el caso.

**Reglas para que la reutilización no ensucie el código**:

1. **El núcleo compartido no se ramifica por tipo de comercio.** Artículos, stock, ventas, caja, cuentas corrientes, clientes y empleados funcionan igual para tiendas y proveedores. Dentro de sus pantallas y servicios no aparece `if (tenant.Tipo === "PROVEEDOR")`.

2. **Lo exclusivo del proveedor y del Marketplace vive en carpetas propias:**

   | Qué | Dónde |
   |---|---|
   | Pantallas del proveedor | `src/app/(dashboard)/portal-proveedor/*` |
   | Pantallas del Marketplace (tienda) | `src/app/(dashboard)/compras/marketplace/*` |
   | Vista móvil de preventa | `src/app/(dashboard)/calle/*` |
   | Endpoints | `src/app/api/portal-proveedor/*`, `src/app/api/marketplace/*`, `src/app/api/calle/*` |
   | Lógica de negocio | `src/lib/marketplace/*` (publicaciones, reservas, pedidos, entregas, comunicados), `src/lib/preventa/*` |
   | Componentes | `src/components/portal-proveedor/*`, `src/components/marketplace/*` |
   | Validaciones | `src/lib/validations/marketplace.schema.ts`, `src/lib/validations/pedido-b2b.schema.ts` |

3. **El tipo de comercio se resuelve en un solo lugar.** Un módulo central (por ejemplo, `src/lib/tenant/modulos.ts`) define qué módulos tiene cada tipo de comercio y si el módulo de preventa está activo. Lo consumen:
   - el menú: [Sidebar.tsx](../../src/components/dashboard/Sidebar.tsx) ya filtra las secciones por permisos; se le suma el filtro por módulos;
   - la protección de rutas (`src/lib/permissions/routePermissions.ts`);
   - el backend: los endpoints de `/api/portal-proveedor/*` exigen un tenant `PROVEEDOR` y los de `/api/marketplace/*` un tenant `TIENDA` (D9), con un helper junto a `getAuthContext`.

4. **El núcleo expone funciones; el módulo de proveedor las llama.** El núcleo no importa nada de `src/lib/marketplace/*`. Cuando un flujo del proveedor necesita hacer algo dentro de una operación del núcleo (por ejemplo, liberar la reserva en la misma transacción que la venta), el núcleo ofrece un **gancho** (`alConfirmar(tx, comprobante)`) en lugar de conocer los pedidos.

5. **Se separa la orquestación de ventas y compras antes de empezar (Fase 0).** Hoy los creadores de cada comprobante ya están en `src/lib/services/comprobantes.ts` (`createFacturaA/B/C`, `createRemito`, `createNotaCredito`…). Pero la **orquestación de una venta** está dentro del `POST` de [src/app/api/comprobantes/route.ts](../../src/app/api/comprobantes/route.ts): usuario y sucursal, caja abierta, validación del cliente, transacción, aviso de stock bajo y autorización en ARCA. Lo mismo pasa con las compras en [src/app/api/compras/route.ts](../../src/app/api/compras/route.ts). Se extraen:
   - `crearVenta()` en `src/lib/ventas/`: recibe la sucursal explícita (para el pedido, la del depósito) y el gancho opcional. La usan el POS, "Generar venta" de un pedido y, más adelante, el preventista.
   - `crearCompra()` en `src/lib/compras/`: la usan la pantalla de compras y la confirmación de recepción del Marketplace.

   Es una refactorización **sin cambios visibles**, cubierta por los tests existentes de las rutas. Sigue el patrón ya usado con las notas de crédito (`src/lib/comprobantes/notaCredito.ts`).

6. **El stock disponible se calcula en una sola función** (`Stock − CantidadReservada`), usada por el POS, el módulo de artículos y el Marketplace.

7. **Las reglas del núcleo valen también para el proveedor.** Por ejemplo, si una venta en cuenta corriente exige caja abierta, "Generar venta" de un pedido también la exige.

8. **Los ajustes en pantallas compartidas se hacen por puntos de extensión**, no con condiciones sueltas. Por ejemplo: el dashboard arma sus tarjetas a partir de los módulos activos; la tabla de artículos recibe columnas y acciones masivas extra desde el módulo de Marketplace (ver §2.6).

**A evitar**:
- Copiar pantallas existentes (ventas, artículos, clientes) dentro de `portal-proveedor/`.
- Tablas que dupliquen `Articulo`, `Persona_Cliente` o los movimientos de cuenta corriente.
- Condiciones por tipo de comercio repartidas en componentes compartidos.

**Tests**:
- Los tests del núcleo se corren también con un tenant proveedor.
- Se agregan tests de acceso cruzado: una tienda no entra a `/portal-proveedor/*` ni a `/api/portal-proveedor/*`, y un proveedor no entra a `/compras/marketplace` ni a `/api/marketplace/*`.

### 2.6 Inventario de pantallas: qué se reutiliza y qué es nuevo

Relevado sobre las pantallas existentes en `src/app/(dashboard)` y `src/app/(superAdmin)`.

#### 2.6.1 Se reutilizan sin cambios (el proveedor las usa tal cual)

| Área | Pantallas | Uso en el proveedor |
|---|---|---|
| Caja | `/caja`, `/caja/cobros`, `/caja/gastos`, `/caja/gastos/[id]`, `/caja/historial`, `/caja/historial/[id]` | Caja del local, cobros de cuentas corrientes (incluidos los contra entrega) y gastos. |
| Empleados | `/empleados`, `/empleados/[id]`, `/empleados/new`, `/empleados/auditoria`, `/empleados/roles`, `/empleados/roles/[id]`, `/empleados/roles/nuevo` | Vendedores, administración, choferes y, con el módulo, preventistas. |
| Catálogos de artículos | `/productos/marcas`, `/productos/rubros`, `/productos/unidades`, `/productos/listas-precios`, `/productos/promociones-combo` (y sus detalles) | Listas mayoristas, "Marketplace" y por cliente. |
| Clientes | `/clientes/cuentas-corrientes` | Deuda de las tiendas y movimientos. |
| Proveedores propios | `/proveedores`, `/proveedores/[id]`, `/proveedores/new`, `/proveedores/cuentas-corrientes` | Los fabricantes o mayoristas a los que el proveedor le compra (fuera del Marketplace). |
| Compras | `/compras` | Ingreso de mercadería que el proveedor compra a sus propios proveedores. |
| Sucursales | `/sucursales` | Depósitos (el de pedidos se elige en el perfil comercial). |
| Configuración | `/configuracion`, `/configuracion/notificaciones`, `/configuracion/seguridad`, `/configuracion/ventas` | Igual que una tienda: seguridad, preferencias. |
| Otras | `/perfil`, `/analiticas` | Perfil del usuario; analíticas de ventas (los reportes B2B se suman después). |

#### 2.6.2 Se reutilizan con ajustes

| Pantalla | Quién | Ajuste |
|---|---|---|
| `/dashboard` | Proveedor | Tarjetas de distribución (§6), registradas por el módulo de Marketplace. |
| `/ventas` (POS) | Proveedor | Stock **disponible** (`Stock − CantidadReservada`): **no deja vender lo reservado** (D19), ni siquiera si el artículo permite stock negativo; el aviso dice cuánto hay reservado y por cuántos pedidos. Se puede abrir **precargada desde un pedido** (`/ventas?pedido=123`): cliente, renglones, precios y condición de pago; al emitir, libera la reserva y vincula la venta al pedido. |
| `/productos`, `/productos/[id]`, `/productos/new` | Proveedor | Columnas "Publicado" y "Reservado"; acciones masivas "Publicar / Pausar en Marketplace"; en la ficha, acceso directo a su publicación. Para cualquier comercio: **impuesto interno** del artículo (§3.11). |
| `/productos/actualizar-precios` | Ambos | Además de "aplicar ahora", **programar** el cambio para una fecha (§3.10). |
| `/configuracion/fiscal` | Ambos | Igual que hoy (ARCA, puntos de venta) más **percepciones**: regímenes en los que el comercio es agente e importación del padrón (§3.11). |
| `/clientes`, `/clientes/[id]`, `/clientes/new` | Proveedor | Indicador "Tienda en PuntoX" y estado del vínculo; en la ficha, pestaña con el vínculo, los pedidos B2B, **invitar a PuntoX** (§4.1) y (con preventa) los datos de cartera. Para cualquier comercio: **plazo de pago** (§3.8) y **alícuota de percepción** del cliente (§3.11). |
| `/comprobantes/[id]` | Proveedor | Enlace al pedido de origen. A futuro, botón "Enviar por WhatsApp" (§14). |
| `/proveedores`, `/proveedores/[id]` | Tienda | Indicador "En PuntoX" y enlace a la página del proveedor en el Marketplace; ofrecer vincular un proveedor local con el mismo CUIT. |
| `/compras` | Tienda | Las compras generadas al confirmar una recepción del Marketplace muestran su origen y enlazan al pedido. |
| `/configuracion/notificaciones` | Tienda | Preferencias generales de las novedades de proveedores (el silencio por proveedor está en el Marketplace). |
| `/onboarding` | Proveedor | Pasos propios: perfil comercial, depósito de pedidos y condiciones de venta. |
| Sidebar | Ambos | Menú según el tipo de comercio y los módulos activos (§2.4). |
| `/admin/tenants`, `/admin/tenants/new`, `/admin/tenants/[id]` | Superadmin | Tipo de comercio al crear; filtro por tipo y "pendientes de verificación"; verificar o quitar la verificación. |
| `/admin/planes` | Superadmin | Sin cambios de pantalla: el Plan Proveedor se carga como un plan más. |

#### 2.6.3 Pantallas nuevas del proveedor — `/portal-proveedor/*`

| Pantalla | Contenido | Base reutilizable |
|---|---|---|
| `/portal-proveedor/perfil` | Perfil comercial: logo, descripción, depósito de pedidos, monto mínimo, tiempo de entrega, condiciones de pago, zonas de cobertura, vigencia de reserva, "revisar todos los pedidos". | Formularios de configuración existentes. |
| `/portal-proveedor/publicaciones` | Tabla de artículos publicados con visibilidad, MOQ, múltiplo y stock disponible; edición en modal; acciones masivas. | `GenericCrud` + `GenericTable`. |
| `/portal-proveedor/pedidos` | Bandeja por estado, con los `EN_REVISION` destacados (motivo) y las reservas por vencer. | `GenericTable` con filtros. |
| `/portal-proveedor/pedidos/[id]` | Detalle: renglones (pedido, reservado, facturado, entregado), aceptar, rechazar, volver a reservar, **Generar venta**, diferencias informadas por la tienda, historial de estados. | — |
| `/portal-proveedor/pedidos/new` | Pedido `INTERNO` (teléfono, WhatsApp). | Mismo armado de pedido que el carrito del Marketplace. |
| `/portal-proveedor/entregas` | Pedidos facturados para entregar, filtros por fecha y localidad, selección para **armar carga**. | `GenericTable` con selección masiva. |
| `/portal-proveedor/entregas/cargas/[id]` | Hoja de carga: total por artículo, paradas, impresión A4 y ticket, marcar entregado / parcial / no entregado. | Impresión de comprobantes existente. |
| `/portal-proveedor/vinculos` | Tres pestañas: **solicitudes** para ser cliente (aprobar asociando o creando cliente), **clientes vinculados** (condiciones, suspender, bloquear) y **seguidores**. | `GenericTable`. |
| `/portal-proveedor/comunicados` | Lista con métricas (alcanzados, leídos, clics, pedidos generados) y estado. | `GenericTable`. |
| `/portal-proveedor/comunicados/new` y `/[id]` | Editor: tipo, audiencia, mensaje, imagen, artículos o promoción enlazados, programación. | — |
| `/portal-proveedor/promociones` y `/[id]` | Promociones con vigencia, artículos, audiencia y topes. | Pantallas de `/productos/promociones-combo`. |
| `/portal-proveedor/devoluciones` | Bandeja de solicitudes de devolución y cambio: aprobar, rechazar, agregar el retiro a una carga, acreditar (§3.9). | `GenericTable` con filtros. |
| `/portal-proveedor/reparto` | Zonas de reparto (localidades y días) y horario de corte (§3.2.2). | Formularios de configuración. |

**Nueva compartida (cualquier comercio)**: `/productos/precios-programados`, lista de cambios de precio programados, con su fecha de vigencia y su estado (§3.10).

#### 2.6.4 Pantallas nuevas de la tienda — `/compras/marketplace/*`

| Pantalla | Contenido |
|---|---|
| `/compras/marketplace` | Inicio: buscador de artículos, proveedores que sigo, novedades recientes y promociones destacadas. |
| `/compras/marketplace/proveedores` | Directorio de proveedores verificados con filtros por rubro y zona. |
| `/compras/marketplace/proveedores/[id]` | Página del proveedor: perfil, catálogo, promociones, comunicados; botones **Seguir**, **Solicitar ser cliente** y preferencias de silencio. |
| `/compras/marketplace/productos` | Catálogo general con filtros por proveedor, categoría, marca y promociones. |
| `/compras/marketplace/carrito` | Un carrito por proveedor con barra de avance hacia el monto mínimo y sugerencias para completarlo; checkout (sucursal de entrega, condición de pago, notas, validaciones de MOQ, mínimo y stock). |
| `/compras/marketplace/pedidos` | Mis pedidos (incluye los tomados por preventistas), con estado, factura, fecha estimada y "repetir pedido". |
| `/compras/marketplace/pedidos/[id]` | Detalle y **confirmar recepción**: cantidades recibidas, diferencias, asociación de artículos nuevos y **factor de conversión** (bultos → unidades) antes de impactar el stock. Botón **Solicitar devolución** después de recibido. |
| `/compras/marketplace/devoluciones` | Mis solicitudes de devolución y cambio, con su estado (§3.9). |
| `/compras/marketplace/novedades` | Historial de comunicados de los proveedores que sigo. |
| `/compras/marketplace/vincular/[token]` | Aceptar la invitación de un proveedor (§4.1). |

#### 2.6.5 Pantallas nuevas del módulo opcional de preventa

| Pantalla | Contenido |
|---|---|
| `/portal-proveedor/preventa` | Panel de la fuerza de venta: visitas, pedidos, cobros, clientes no visitados, cajas sin rendir. |
| `/portal-proveedor/preventa/zonas` | Zonas de venta. |
| `/portal-proveedor/preventa/cartera` | Asignación de clientes a preventistas: zona, días de visita, ubicación, invitación a PuntoX. |
| `/calle` | Vista móvil: ruta del día. |
| `/calle/clientes/[id]` | Ficha del cliente: deuda, último pedido, visita, tomar pedido, generar venta y cobrar. |
| `/calle/carga` | Hoja de carga del repartidor y registro de entregas. |
| `/calle/caja` | Abrir y cerrar la caja de calle (reutiliza la lógica de `/caja`). |
| `/portal-proveedor/preventa/camiones` | Autoventa: camiones, armado de la carga del día (sugerida por lo vendido en la ruta) y cierres con su conciliación (§5.8). |
| `/calle/camion` | Autoventa: confirmar la carga recibida, ver el stock del camión y hacer el cierre con el conteo de lo que vuelve. |

La **rendición** se controla en `/caja/historial/[id]`, a la que se le agrega "aceptar rendición" cuando el módulo está activo.

**Nueva compartida (cualquier comercio)**: `/sucursales/transferencias`, transferencias de stock entre sucursales o depósitos (§5.8).

#### 2.6.6 A futuro
- `/f/[token]`: página pública de solo lectura para ver una factura enviada por WhatsApp (§14).

#### 2.6.7 Resumen

| | Proveedor | Tienda | Preventa (opcional) | Superadmin |
|---|---|---|---|---|
| Reutilizadas sin cambios | 33 | — | — | — |
| Reutilizadas con ajustes | 12 (+ menú) | 6 (+ menú) | 1 | 3 |
| Nuevas | 15 (+2 compartidas) | 10 (+2 compartidas) | 9 | 0 |

El proveedor arranca con unas 45 pantallas existentes y suma 15 propias. Lo nuevo se concentra en el Marketplace, los pedidos, las entregas, las devoluciones y los comunicados. Los ajustes de precios programados, plazo de pago y percepciones son del núcleo y los ganan también las tiendas.

---

## 3. Funcionalidad 1: Publicación, pedidos, venta y entrega

### 3.1 Publicar artículos (lado proveedor)
El proveedor no carga un catálogo aparte: **publica artículos que ya tiene en su módulo de Artículos**. Cada publicación define:

- **Visibilidad**:
  - 🌐 `PUBLICA`: la ve cualquier tienda en el Marketplace (si el proveedor está verificado).
  - 🔒 `SOLO_CLIENTES`: la ven solo las tiendas con vínculo comercial `APROBADO` (§4.1).
  - 🚫 `PAUSADA`: no se muestra; se conserva la configuración.
- **Precio que se muestra**: el de la lista de precios "Marketplace" del proveedor. Si la tienda es cliente aprobado, ve el de **su** lista asignada (`Persona_Cliente.ListaPrecioId`).
- **Unidad de venta**: el proveedor vende por bulto (caja, display, pack) y la tienda cuenta unidades. Cada publicación define `NombreUnidadVenta` ("Caja") y `UnidadesPorBulto` (12); por defecto, 1 = se vende por unidad. El Marketplace muestra "Caja x 12" y el precio por bulto y por unidad. Las cantidades del pedido, la reserva y la factura del proveedor van **en la unidad del proveedor** (su `Articulo`); la conversión a unidades de la tienda se hace en la recepción (§3.6).
- **Cantidad mínima (MOQ)** y **múltiplo de venta**, en la unidad de venta (por ejemplo, "mínimo 2 cajas").
- **Stock que ve la tienda**: el **disponible** del depósito de pedidos (`Stock − CantidadReservada`). El proveedor elige mostrar la cantidad exacta o solo "Disponible / Pocas unidades / Sin stock".
- **Sin stock disponible**: el proveedor elige si se puede pedir igual (queda pendiente de reposición, sin reserva) o se bloquea.
- **Datos de vidriera**: descripción larga, fotos (se reutiliza `Articulo.Foto` y el caché de imágenes por EAN) y categoría del Marketplace.

Acciones masivas desde la tabla de artículos: publicar, pausar, cambiar visibilidad y asignar MOQ a varios artículos a la vez (selección masiva de `GenericTable`).

**Depósito de pedidos**: en el perfil comercial, el proveedor elige qué sucursal o depósito abastece los pedidos del Marketplace. Ese depósito es donde se reserva y desde donde se factura. Varios depósitos por pedido quedan para más adelante.

### 3.2 Marketplace (lado tienda) — `/compras/marketplace`
- **Directorio de proveedores verificados**: buscador por nombre, rubro y zona de cobertura. Cada proveedor muestra logo, descripción, monto mínimo de pedido, tiempo de entrega, botón **Seguir** y botón **Solicitar ser cliente**.
- **Página del proveedor**: perfil, catálogo, promociones vigentes y comunicados recientes.
- **Catálogo general**: todos los artículos que la tienda puede ver, con filtros por proveedor, categoría, marca, promociones y "solo proveedores que sigo".
- **Carrito B2B**: un carrito por proveedor (cada proveedor recibe su propio pedido). Valida MOQ, múltiplos, monto mínimo del proveedor y stock disponible.
- **Checkout**: sucursal de entrega, condición de pago (solo las que el proveedor habilitó para esa tienda) y notas.
- **Mis pedidos**: historial con estado, factura, fecha estimada de entrega, **confirmar recepción** y **repetir pedido**.
- **Pedido sugerido** (fase posterior): arma un carrito con los artículos asociados a ese proveedor que están por debajo del `StockMinimo` en la sucursal.

#### 3.2.1 Monto mínimo de compra
Cada proveedor puede exigir un **monto mínimo por pedido**: la tienda no puede enviar un pedido cuyo total no lo supere. Es distinto de la cantidad mínima por artículo (MOQ): el MOQ limita cada renglón y el monto mínimo limita el pedido completo.

**Configuración (proveedor)**:
- **Un único monto mínimo** en el perfil comercial (`PerfilProveedor.MontoMinimoPedido`), igual para todas las tiendas. `0` o vacío = sin mínimo.
- No hay mínimos distintos por tienda ni por zona.
- Cambiar el mínimo no afecta a los pedidos ya enviados.

**Qué monto se compara**: el **total final del pedido** que la tienda ve en el carrito, con descuentos de su lista, promociones e IVA incluidos, **sin percepciones** (son un pago a cuenta de impuestos de la tienda, no compra; §3.11). El renglón pedido sin stock (si la publicación lo permite) cuenta para el total.

**Cómo lo ve la tienda**:
- En el directorio y en la página del proveedor: "Pedido mínimo: $100.000".
- En el carrito de ese proveedor, una barra de avance: "Te faltan $23.500 para llegar al mínimo de $100.000".
- Mientras no llegue, el botón **Enviar pedido** está deshabilitado, con el motivo. Se sugieren artículos para completar: promociones vigentes del proveedor y artículos que la tienda le compró antes.
- Como hay un carrito por proveedor, cada uno se valida contra su propio mínimo.

**Validación en el backend**: `POST /api/marketplace/pedidos` vuelve a calcular el total con los precios y promociones vigentes al momento del envío y rechaza el pedido si no llega al mínimo (código `MONTO_MINIMO_NO_ALCANZADO`, con el mínimo y el faltante). Nunca se confía en el total que manda el navegador. Si el precio cambió mientras la tienda armaba el carrito y el total quedó por debajo, la tienda ve el nuevo total y lo que falta.

**Sin excepciones**: un pedido que no llega al mínimo **no se envía**, sea cual sea su origen: `MARKETPLACE`, `INTERNO` o, con el módulo, `PREVENTISTA`. No hay recargo que lo habilite ni excepción por motivo.
- Si el proveedor quiere aceptar pedidos más chicos, baja su monto mínimo (vale para todas las tiendas).
- Una venta directa en `/ventas` (por ejemplo, en el mostrador) no es un pedido B2B y no tiene monto mínimo.

**Después de enviado**:
- Si al **facturar** el proveedor reduce cantidades por falta de stock y el total queda por debajo del mínimo, la venta sigue igual: la diferencia es responsabilidad del proveedor, no de la tienda.
- La tienda no puede editar un pedido enviado (solo cancelarlo), así que no puede bajarlo del mínimo después de enviarlo.
- El pedido guarda el mínimo aplicado (`MontoMinimoAplicado`) para auditoría y reportes.

#### 3.2.2 Fecha de entrega: zonas de reparto y horario de corte
En el rubro se reparte por zona en días fijos ("martes y viernes en Centro") y los pedidos tienen un **horario de corte** ("hasta las 18 h sale al día siguiente"). Esto es parte del núcleo, no del módulo de preventa.

**Configuración (proveedor, `/portal-proveedor/reparto`)**:
- **Zonas de reparto** (`ZonaReparto`): nombre, localidades que cubre y **días de reparto** de la semana. Una localidad está en una sola zona.
- **Horario de corte** (`PerfilProveedor.HorarioCorte`, hora Argentina) y **días de preparación** (`DiasPreparacion`, por defecto 1).
- Las zonas definen también la **cobertura** que se muestra en el directorio (reemplazan a `ZonasCobertura`).

**Cálculo de la fecha estimada** (`src/lib/marketplace/fechaEntrega.ts`):
1. Fecha base: hoy si el pedido entra antes del corte; si no, mañana. Se le suman los días de preparación.
2. Fecha estimada: el **primer día de reparto** de la zona de la localidad de entrega, a partir de la fecha base.
3. Si la localidad no está en ninguna zona: `TiempoEntregaEstimadoDias` del perfil (como hasta ahora) y la tienda ve "Fuera de las zonas de reparto: consultá con el proveedor".

**Cómo se usa**:
- La tienda ve la fecha **en el carrito, antes de enviar**: "Si pedís antes de las 18 h, te llega el viernes 6/12".
- El pedido guarda `FechaEntregaEstimada` al enviarse y se recalcula al facturar si cambió.
- La pantalla de entregas filtra por zona y día de reparto para armar las cargas (§3.5).
- Con el módulo de preventa, una `ZonaVenta` puede apuntar a una `ZonaReparto`.

### 3.3 Pedido y reserva de stock (esquema mixto)
**Reservar** significa sumar la cantidad del renglón a `ArticuloStock.CantidadReservada` en el depósito de pedidos. El stock físico no cambia; lo que baja es el **disponible** que ven las demás tiendas y el POS.

**Cuándo reserva un pedido**:

| Pedido | Estado inicial | Reserva |
|---|---|---|
| Total por debajo del monto mínimo del proveedor | — | No se puede enviar (§3.2.1). |
| Cliente con vínculo `APROBADO`, dentro de su límite de cuenta corriente | `PENDIENTE` | **Al enviarse**, sin intervención del proveedor. |
| Tienda sin vínculo aprobado (compra del catálogo público) | `EN_REVISION` | Cuando el proveedor lo acepta. |
| Vínculo `SUSPENDIDO` | `EN_REVISION` | Cuando el proveedor lo acepta. |
| El total supera el crédito disponible del cliente (límite − deuda − pedidos en curso en cuenta corriente) | `EN_REVISION` | Cuando el proveedor lo acepta. |
| El cliente tiene **deuda vencida** (facturas en cuenta corriente vencidas hace más de la tolerancia del proveedor; §3.8) | `EN_REVISION` | Cuando el proveedor lo acepta. |
| El proveedor activó "Revisar todos los pedidos" en su perfil | `EN_REVISION` | Cuando el proveedor lo acepta. |
| Vínculo `BLOQUEADO` | — | No puede enviar pedidos. |

**Por qué mixto**:
- **Si siempre hubiera que confirmar**, mientras el proveedor no confirma varias tiendas pueden pedir el mismo stock. Al confirmar tendría que rechazar o recortar pedidos, y el stock del Marketplace dejaría de ser real. Además, el proveedor ya revisa cada pedido cuando genera la venta, así que un "confirmar" extra para clientes conocidos sería trabajo repetido.
- **Si siempre se reservara sin control**, una tienda desconocida o con deuda podría bloquear stock (por ejemplo, el de una promoción) con un pedido que nunca se factura.
- El esquema mixto da reserva inmediata a los clientes de confianza y deja en manos del proveedor los casos que necesitan una decisión.

**Pedidos en revisión**:
- El proveedor los ve destacados en la bandeja con el **motivo** ("Tienda nueva", "Supera el límite de crédito por $45.000", etc.).
- Puede **aceptarlos** (en ese momento reservan; si ya no alcanza el stock, ajusta cantidades), **rechazarlos** con motivo, o **generar la venta directamente**, lo que también los acepta.
- Al aceptar el pedido de una tienda sin vínculo, el proveedor puede aprobar el vínculo comercial en el mismo paso.
- La tienda ve el pedido como "En revisión del proveedor" y puede cancelarlo.
- En la tienda, el stock que se muestra es orientativo hasta que el pedido es aceptado.

**Reglas de la reserva**:
- Se hace en una sola transacción y **solo si hay disponible suficiente** (actualización condicional). Si dos tiendas piden a la vez el último stock, la segunda recibe un aviso con la cantidad que queda y ajusta su carrito.
- Los renglones pedidos sin stock (si la publicación lo permite) no reservan nada.
- Se libera cuando:
  - la tienda cancela el pedido (mientras está `EN_REVISION` o `PENDIENTE`);
  - el proveedor lo rechaza;
  - se genera la venta: lo facturado pasa a descuento real y lo no facturado se libera;
  - **vence** (ver abajo).

**Vencimiento de la reserva**:
- Cada proveedor configura en su perfil los **días de vigencia de la reserva** (por defecto 3; `0` = no vence). El plazo corre desde que el pedido reserva.
- **24 h antes** de vencer, el proveedor recibe una notificación con los pedidos por vencer.
- Al vencer, una tarea programada (siguiendo el patrón de `src/app/api/cron/*`) **libera la reserva**. El pedido **no se cancela**: sigue `PENDIENTE`, marcado "Reserva vencida", y se notifica a la tienda y al proveedor.
- Un pedido con reserva vencida se puede facturar igual, con el stock que haya en ese momento, o rechazar. Desde la bandeja, el proveedor puede **volver a reservar** si hay disponible.

**Origen del pedido**: `MARKETPLACE` (lo hizo la tienda), `INTERNO` (lo cargó la administración, por ejemplo, por teléfono) o `PREVENTISTA` (módulo opcional). Los pedidos `INTERNO` y `PREVENTISTA` siguen las mismas reglas de reserva según el cliente.

### 3.4 Generar la venta y facturar
Desde la bandeja de pedidos, el vendedor (o el preventista, con el módulo activo) pulsa **Generar venta** sobre un pedido `PENDIENTE` o `EN_REVISION` (en este último caso, generar la venta equivale a aceptarlo). La venta se crea con `crearVenta()` (§2.5), la misma función que usa el POS:

1. Se abre el flujo de ventas existente, **precargado** con el cliente, los artículos, las cantidades y los precios del pedido (lista del cliente y promociones vigentes al momento del pedido).
2. Puede ajustar cantidades si falta mercadería. Los cambios de precio siguen los permisos habituales del módulo de ventas.
3. Elige el comprobante igual que en cualquier venta: **factura electrónica** (A/B/C según la condición de IVA del cliente) o **comprobante no fiscal**.
4. La forma de pago sigue la condición del pedido:
   - **Cuenta corriente**: se debita la cuenta del cliente, como hoy, con **fecha de vencimiento** según el plazo del cliente (§3.8).
   - **Contado contra entrega**: la venta va a cuenta corriente y el cobro se registra al entregar con el módulo de cobros existente.
   - **Pago anticipado** (por ejemplo, transferencia): se cobra en la venta, como hoy.
5. **Al emitir el comprobante se descuenta el stock real** del depósito, y la reserva de ese pedido se libera **en la misma transacción** (mediante el gancho `alConfirmar` de `crearVenta()`).
   - Si el proveedor es agente de percepción o vende artículos con impuestos internos, la factura suma esos **tributos** y los informa a ARCA, igual que cualquier venta del núcleo (§3.11).
   - La letra sale de la condición del cliente: un proveedor Responsable Inscripto le hace **Factura A** a una tienda monotributista, con la leyenda de la Ley 27.618 (ya resuelto en el núcleo el 02/12/2026).
6. El pedido pasa a `FACTURADO` con la referencia a la venta y una **fecha estimada de entrega** (por defecto, la del perfil comercial).
7. La tienda recibe una notificación: "Tu pedido fue facturado. Entrega estimada: jueves 3/12", con acceso a la factura y el detalle de lo que no se pudo facturar, si hubo diferencias.

Una venta que necesita entrega pero no viene de un pedido del Marketplace (por ejemplo, una venta telefónica) se carga como pedido `INTERNO`, para que aparezca en la pantalla de entregas.

### 3.5 Entregas y carga del vehículo — `/portal-proveedor/entregas`
**Pedidos para entregar**: lista de pedidos `FACTURADO`, con filtros por fecha estimada de entrega, zona de reparto (§3.2.2), localidad y cliente. Al lado, las **devoluciones aprobadas** pendientes de retiro (§3.9).

**Armar carga**: el proveedor selecciona pedidos y genera una **hoja de carga** (`Reparto`) con:
- **Total por artículo** de todos los pedidos seleccionados, para cargar el vehículo, ordenado por rubro o por ubicación en el depósito.
- **Lista de paradas**: cliente, dirección y teléfono de la sucursal de entrega, número de factura, bultos y monto a cobrar si es contra entrega. Si el cliente tiene una devolución aprobada, la parada incluye el **retiro** con lo que hay que traer.
- Vehículo y chofer (texto libre o un empleado).
- Impresión en A4 y en formato ticket.

Los pedidos de la hoja pasan a `EN_REPARTO`.

**Al volver del reparto**, se marca cada pedido:
- `ENTREGADO`: la tienda recibe la notificación para confirmar la recepción. Si era contra entrega, se registra el cobro.
- `ENTREGADO_PARCIAL`: se cargan las cantidades entregadas y el motivo (faltante, rotura, rechazo). La diferencia se corrige con una **nota de crédito** desde el módulo existente, que devuelve el stock y ajusta la cuenta corriente (D24). El motivo de cada renglón (`MotivoDiferencia`) se suma al reporte de devoluciones (§3.9).
- `NO_ENTREGADO` (cerrado, no atendió, rechazado): vuelve a "Pedidos para entregar" para otra carga. Si finalmente no se entrega, se anula con nota de crédito por el total y el pedido pasa a `ANULADO`.

### 3.6 Confirmación de la tienda
Cuando el proveedor marca un pedido como entregado, la tienda (si usa PuntoX) debe **confirmar la recepción** desde "Mis pedidos":

- Confirma lo recibido o **informa diferencias** por renglón. El proveedor las ve en el pedido y las resuelve con nota de crédito.
- Al confirmar se registra en la tienda:
  - la **compra** (`Comprobante_Compra`), con la referencia a la factura del proveedor;
  - la **entrada de stock** en la sucursal de entrega;
  - la **deuda** con el proveedor (`Movimiento_CuentaCorrienteProveedor`) si la condición es cuenta corriente.
- **Nunca se toca el stock de la tienda sin su confirmación.** Si no confirma en 48 h, recibe un recordatorio.
- Para clientes que no usan PuntoX, el pedido termina cuando el proveedor lo marca como entregado.

**Asociación de artículos**: cada renglón se asocia a un `Articulo` de la tienda. Primero por `AsociacionArticuloProveedor` (guardada en compras anteriores), después por código de barras. Lo que no se pueda asociar se muestra en "Asociar o crear artículo" antes de impactar el stock. La asociación se recuerda.

**Conversión de unidades** (`AsociacionArticuloProveedor.Factor`): cuántas unidades de la tienda trae una unidad de venta del proveedor. La primera vez se sugiere con `UnidadesPorBulto` de la publicación y la tienda puede corregirlo (por ejemplo, si vende el display entero como una unidad, factor 1). Al confirmar:
- **stock de la tienda** = cantidad recibida × factor;
- **costo unitario** de la tienda = costo del renglón ÷ factor (de ahí se recalculan sus precios de venta, como en una compra común).

**Percepciones sufridas**: si la factura del proveedor trae percepciones, la compra de la tienda las registra (`TributoComprobante`), para el crédito fiscal y los reportes de su contador. No suman al costo de la mercadería (§3.11).

**Proveedor local**: si la tienda no tiene un `Proveedor` con ese `ProveedorTenantId`, se crea al seguir o al primer pedido (con razón social y CUIT del `PerfilProveedor`). Si ya tenía uno con el mismo CUIT, se le ofrece vincularlo, para no partir su historial de compras.

### 3.7 Ciclo de vida del pedido B2B

```mermaid
stateDiagram-v2
    [*] --> PENDIENTE: cliente aprobado dentro de sus condiciones (reserva stock)
    [*] --> EN_REVISION: tienda nueva, suspendida o fuera de su crédito (sin reserva)
    EN_REVISION --> PENDIENTE: el proveedor acepta (reserva stock)
    EN_REVISION --> RECHAZADO: el proveedor rechaza
    EN_REVISION --> CANCELADO: la tienda cancela
    EN_REVISION --> FACTURADO: se genera la venta directamente
    PENDIENTE --> PENDIENTE: la reserva vence (se libera, el pedido sigue)
    PENDIENTE --> CANCELADO: la tienda cancela (libera la reserva)
    PENDIENTE --> RECHAZADO: el proveedor rechaza (libera la reserva)
    PENDIENTE --> FACTURADO: se genera la venta (descuenta stock, libera la reserva)
    FACTURADO --> EN_REPARTO: entra en una hoja de carga
    EN_REPARTO --> ENTREGADO
    EN_REPARTO --> ENTREGADO_PARCIAL: diferencia corregida con nota de crédito
    EN_REPARTO --> NO_ENTREGADO
    NO_ENTREGADO --> EN_REPARTO: nueva carga
    NO_ENTREGADO --> ANULADO: nota de crédito por el total
    ENTREGADO --> [*]
    ENTREGADO_PARCIAL --> [*]
    ANULADO --> [*]
```

La **confirmación de la tienda** no es un estado: es un campo del pedido (`RecepcionConfirmada`, con fecha y diferencias informadas), porque los clientes sin PuntoX nunca la completan.

### 3.8 Condiciones de pago: plazo y deuda vencida
En el rubro, la cuenta corriente tiene **plazo** ("a 15 días") y el control no es solo el límite: un cliente puede estar dentro de su límite pero con facturas vencidas.

**Núcleo compartido** (lo usan también las tiendas con sus clientes):
- `Persona_Cliente.DiasPlazoPago` (vacío o 0 = contado). Se carga en la ficha del cliente o al aprobar el vínculo.
- Cada venta en cuenta corriente guarda `Comprobante.FechaVencimientoPago` = fecha de la venta + plazo.
- **Deuda vencida** de un cliente = saldo pendiente de sus ventas en cuenta corriente con vencimiento anterior a hoy (los cobros se imputan de la más vieja a la más nueva, como hoy).
- La ficha del cliente y `/clientes/cuentas-corrientes` muestran el saldo, lo vencido y los días de atraso. El resumen diario suma "clientes con deuda vencida".

**En el portal**:
- `PerfilProveedor.DiasToleranciaDeudaVencida` (por defecto 0): si el cliente tiene deuda vencida hace más días que la tolerancia, su pedido entra `EN_REVISION` con motivo `DEUDA_VENCIDA` y el monto ("Debe $85.000 vencidos hace 12 días").
- La tienda ve en la página del proveedor y en "Mis pedidos" lo que le debe y lo vencido.
- Las condiciones de pago que el proveedor habilita por cliente (cuenta corriente, contra entrega, anticipado) se guardan en el vínculo (`VinculoComercial.CondicionesPago`).

### 3.9 Devoluciones y cambios después de la entrega
Las diferencias **en la entrega** se corrigen con nota de crédito (§3.5). Esto cubre lo que pasa **después**: mercadería vencida o por vencer, dañada, o un artículo equivocado que se detecta en la góndola.

**Solicitud** (`SolicitudDevolucion`):
- La inicia la tienda desde "Mis pedidos" (sobre un pedido recibido) o el proveedor desde la ficha del cliente (para clientes sin PuntoX, o con el módulo de preventa, el preventista en la visita).
- Renglones con cantidad y **motivo**: `VENCIDO`, `PROXIMO_A_VENCER`, `DAÑADO`, `ENTREGA_INCORRECTA`, `OTRO`; foto y observaciones opcionales.
- **Resolución** pedida: `NOTA_DE_CREDITO` o `CAMBIO` (el mismo artículo en buen estado).
- Cantidad máxima por renglón: lo facturado de ese artículo al cliente en las facturas de la solicitud, menos lo ya devuelto.

**Estados**: `PENDIENTE` → `APROBADA` | `RECHAZADA` → `RETIRADA` → `RESUELTA`. La tienda puede cancelarla mientras está `PENDIENTE`.

**Circuito**:
1. El proveedor la aprueba (puede ajustar cantidades) o la rechaza con motivo. Puede fijar en el perfil un **plazo máximo** para pedir devoluciones desde la entrega (`DiasPlazoDevolucion`, vacío = sin límite).
2. Una solicitud aprobada se agrega como **retiro** a la próxima hoja de carga de esa zona: aparece en la lista de paradas con lo que hay que traer (§3.5).
3. Al marcarla `RETIRADA`:
   - **Nota de crédito**: se emite con el módulo existente sobre la factura correspondiente (devuelve el stock al depósito si corresponde y ajusta la cuenta corriente).
   - **Cambio**: nota de crédito por lo devuelto y una venta por lo entregado en reemplazo, en el mismo reparto; el saldo neto queda en 0.
   - Lo dañado o vencido entra al depósito como **no vendible**: se da de baja con `BajaArticulo` y su motivo, en lugar de volver al stock disponible.
4. En la tienda (si usa PuntoX): la nota de crédito baja la deuda con el proveedor y el stock sale al confirmar el retiro.

**Reportes**: devoluciones por artículo, cliente, zona y motivo, en porcentaje sobre lo vendido.

### 3.10 Cambios de precio con fecha de vigencia
Con listas que cambian varias veces por mes, el rubro rechaza los aumentos sin aviso. **Núcleo compartido** (también para las tiendas):
- Desde `/productos/actualizar-precios` el cambio se puede **aplicar ahora** o **programar** con una fecha "vigente desde" (`CambioPrecioProgramado` + detalle por artículo y lista).
- Una tarea diaria aplica a las **00:00 (hora Argentina)** los cambios cuya fecha llegó (el cron horario necesita Vercel Pro, ver el ROADMAP; mientras tanto, la granularidad es el día). Es idempotente: un cambio aplicado no se vuelve a aplicar.
- `/productos/precios-programados` lista los cambios con su fecha y estado (`PROGRAMADO` | `APLICADO` | `CANCELADO`); se pueden cancelar antes de aplicarse.

**En el portal**:
- Al programar, se ofrece enviar el comunicado `CAMBIO_PRECIO` con los artículos y la fecha (§4.2).
- El carrito y la página del artículo avisan: "Este precio sube el lunes 9/12 a $X".
- Los pedidos enviados antes de la fecha conservan su precio (ya pasa con `PrecioUnitarioSnapshot`).

### 3.11 Percepciones e impuestos internos
Va en el **primer lanzamiento** (D17): las distribuidoras medianas son agentes de percepción y sin esto no pueden facturar desde PuntoX. Es **núcleo compartido**: lo usa cualquier comercio que sea agente o venda artículos con impuestos internos, desde `crearVenta()`, sin condiciones por tipo de comercio.

**Configuración**:
- **Regímenes de percepción** del comercio (`RegimenPercepcion`), en `/configuracion/fiscal`: tipo (`IIBB` o `IVA`), jurisdicción (por ejemplo, ARBA o AGIP), monto mínimo de la operación y regla para el cliente que no figura en el padrón (sin percepción o alícuota por defecto).
- **Alícuota por cliente** (`AlicuotaPercepcionCliente`): se importa del **padrón** que publica la jurisdicción (por ejemplo, el padrón mensual de ARBA, por CUIT) o se carga a mano, con vigencia desde/hasta.
- **Impuestos internos por artículo** (`Articulo.ImpuestoInternoTipo` porcentaje o monto fijo, y `ImpuestoInternoValor`): bebidas alcohólicas, cigarrillos y otros.

**En la venta**:
- `crearVenta()` calcula los tributos sobre el neto gravado del comprobante y los guarda en `TributoComprobante` (tipo, descripción, base imponible, alícuota, importe).
- El total del comprobante suma los tributos; la cuenta corriente debita el total.
- La factura electrónica informa a ARCA el arreglo `Tributos` (códigos de la tabla de tributos de ARCA, por ejemplo IIBB y impuestos internos) y `ImpTrib`, que hoy se envía siempre en 0.
- El ticket y el detalle del comprobante muestran cada tributo.
- Las notas de crédito y débito replican los tributos de su factura en proporción.

**En la compra de la tienda**: la recepción (§3.6) y la carga manual de compras registran las percepciones sufridas, para el crédito fiscal.

**Reporte**: percepciones practicadas por período y jurisdicción, para la declaración jurada del agente.

**A validar con un contador antes de implementar**: base imponible de cada régimen, tratamiento en Factura B, clientes fuera del padrón, exclusiones y redondeos.

---

## 4. Funcionalidad 2: Seguir proveedores y comunicados

### 4.1 Seguir vs. ser cliente

| | **Seguir** | **Ser cliente (vínculo comercial)** |
|---|---|---|
| Para qué | Recibir comunicados: novedades, promociones, precios. | Comprar con condiciones propias. |
| Aprobación | No. Es inmediato y la tienda lo puede deshacer cuando quiera. | Sí. El proveedor aprueba o rechaza. |
| Qué habilita | Comunicados y catálogo público. | Catálogo `SOLO_CLIENTES`, lista de precios asignada, cuenta corriente con límite, condiciones de pago. |
| Relación | Seguir no hace cliente. | Ser cliente aprobado activa el seguimiento automáticamente. |

**Solicitud de vínculo**: la tienda la envía desde el Marketplace con su CUIT y la sucursal de entrega. El proveedor la ve en Tiendas vinculadas → Solicitudes y, al aprobar:
- La asocia a un cliente existente (se sugiere por CUIT) o crea un `Persona_Cliente` nuevo.
- Asigna lista de precios, condición de pago y límite de cuenta corriente. Con el módulo de preventa activo, también zona y preventista.

Estados del vínculo: `PENDIENTE` → `APROBADO` | `RECHAZADO`. Un vínculo aprobado puede pasar a `SUSPENDIDO` (por ejemplo, por deuda: la tienda ve el catálogo pero no puede pedir en cuenta corriente) o a `BLOQUEADO`.

**Invitación del proveedor (núcleo, D18)**: es la vía principal en la **etapa 1** (§13), antes de que exista el directorio, y se mantiene después.
- Desde la ficha de un cliente (`Persona_Cliente`) o desde Tiendas vinculadas, el proveedor genera una **invitación**: un link con token aleatorio, de un solo uso y con vencimiento (propuesta: 30 días), para enviar por WhatsApp (`wa.me`) o email.
- Si la tienda **ya usa PuntoX**, abre el link (`/compras/marketplace/vincular/[token]`), elige la sucursal de entrega y acepta: el vínculo queda `APROBADO`, asociado a ese cliente, con su lista de precios, condiciones y todo su historial.
- Si **no usa PuntoX**, el link lleva al alta de comercio y, al terminarla, se aplica igual.
- Se valida que el CUIT de la tienda coincida con el del cliente invitado; si no coincide, la invitación queda como solicitud `PENDIENTE` para que el proveedor decida.
- La tienda también puede buscar al proveedor **por CUIT** (sin directorio) y enviar la solicitud.
- La invitación de §5.2 (preventa) usa este mismo mecanismo.

### 4.2 Comunicados del proveedor — `/portal-proveedor/comunicados`
Un comunicado es un mensaje del proveedor a un grupo de tiendas. Tipos:

| Tipo | Ejemplo | Cómo se origina |
|---|---|---|
| `NUEVO_PRODUCTO` | "Llegó la línea de bebidas X" | Automático al publicar un artículo (opcional por publicación) o manual. |
| `PROMOCION` | "20% en galletitas hasta el viernes" | Automático al activar una promoción (§4.3) o manual. |
| `CAMBIO_PRECIO` | "Actualizamos precios de lácteos desde el lunes" | Manual, con los artículos afectados. |
| `REPOSICION` | "Volvió a haber stock de X" | Automático cuando un artículo publicado vuelve a tener disponible. Solo para tiendas que lo pidieron sin stock o marcaron "avisame". |
| `AVISO` | "No hay reparto el feriado del lunes" | Manual. |
| `VISITA` *(módulo de preventa)* | "Mañana pasa tu preventista" | Automático la víspera según la ruta. Solo al cliente visitado. |

**Audiencia**: todos los seguidores, solo clientes aprobados, clientes de ciertas localidades o con cierta lista de precios. Con preventa, además, por zona o por preventista.

**Redacción**: título, mensaje, imagen opcional, artículos o promoción enlazados (la notificación abre directo esa página del Marketplace), y envío inmediato o **programado**. Estados: `BORRADOR` → `PROGRAMADO` → `ENVIADO`.

**Métricas por comunicado**: tiendas alcanzadas, leídos, clics y pedidos generados en los 7 días siguientes con artículos del comunicado.

**Límites anti-spam**:
- Máximo de comunicados manuales por proveedor por día (configurable desde el superadmin; propuesta inicial: 3).
- Los automáticos del mismo tipo se agrupan: si se publican 15 artículos en una hora, sale un solo "15 productos nuevos".
- Deduplicación con `EntidadTipo` / `EntidadId` (mismo mecanismo que las notificaciones de stock).

### 4.3 Promociones con vigencia
`PromocionCantidad` cubre "llevando X, Y% off" sin fechas. Para el Marketplace hace falta además:
- Precio especial o porcentaje de descuento sobre uno o varios artículos.
- Fecha de inicio y fin.
- Audiencia (todas las tiendas, solo clientes, localidades, listas de precios).
- Tope opcional de unidades por pedido o de stock en promoción.

El carrito aplica la promoción vigente, el pedido guarda el precio con descuento y la venta generada desde el pedido lo respeta. Activar una promoción puede disparar un comunicado `PROMOCION`.

### 4.4 Recepción en la tienda
- Cada comunicado llega como `Notificacion` en el tenant de la tienda (`EntidadTipo = "COMUNICADO_PROVEEDOR"`, `EntidadId = ComunicadoId`), visible para los usuarios con permiso de Marketplace.
- En el Marketplace hay una sección **Novedades de proveedores** con el historial de comunicados de los proveedores que sigue.
- **Preferencias por proveedor**: la tienda puede silenciar tipos de comunicado, silenciar el proveedor entero o dejar de seguirlo.
- **Envío masivo**: la creación de notificaciones se hace por lotes (`createMany`) fuera de la request del proveedor. Con el polling actual de 2 minutos, la demora es aceptable.
- Las notificaciones de pedidos (facturado, en reparto, entregado, diferencias) **no** son comunicados: no se pueden silenciar y no cuentan para el límite diario.
- **Canales futuros**: email y WhatsApp, respetando las preferencias de cada tienda (§14).

---

## 5. Funcionalidad 3: Módulo opcional de Preventa

> **Alcance**: módulo **opcional** que se implementa **al final** (fases 7 y 8). El núcleo (publicación, pedidos, venta, entregas y comunicados) funciona sin él. Se activa por proveedor (`PerfilProveedor.ModuloPreventaActivo`) y va **incluido en el Plan Proveedor**, sin costo adicional (D20). Se documenta ahora para que el diseño del núcleo no lo bloquee.

### 5.1 Quiénes son
Preventistas y repartidores son **empleados del proveedor**: se dan de alta en el módulo de Empleados (`Persona_Empleado` + `Usuario`) y se les asigna el perfil predefinido "Preventista" o "Repartidor" (o ambos). No hay un tipo de usuario nuevo.

Cada uno ve **solo su cartera, su ruta y su caja**. La administración ve todo.

### 5.2 Cartera de clientes
Los clientes del proveedor son `Persona_Cliente` de su tenant. La tabla `CarteraCliente` les agrega lo que necesita la preventa:

- **Tienda en PuntoX** (`TiendaTenantId`), opcional: **muchas tiendas físicas que visita el preventista no usan PuntoX**. Igual son clientes, con su cuenta corriente, sus ventas y sus pedidos; simplemente no reciben nada dentro de la app.
- Preventista asignado y zona de venta.
- Días de visita y frecuencia (semanal, quincenal, mensual).
- Dirección de entrega con coordenadas, para ordenar la ruta.
- Horario de atención y observaciones ("tocar timbre del costado", "cierra a la siesta").

**Invitar a PuntoX**: desde la ficha de un cliente sin cuenta, el preventista o la administración envía una invitación (link por WhatsApp o email). Cuando la tienda se registra con ese link, el vínculo comercial queda `APROBADO` y asociado al cliente existente, con todo su historial. Es la principal vía de crecimiento de la red. Usa el mecanismo de invitación del núcleo (§4.1).

### 5.3 Zonas y rutas
- **Zonas de venta**: agrupan clientes por área (nombre, preventista responsable, días de visita) y pueden apuntar a una **zona de reparto** del núcleo (§3.2.2), de la que toman los días de entrega. El filtro de entregas y el armado de cargas usan las zonas de reparto.
- **Ruta del día del preventista**: los clientes de su cartera que tocan visitar hoy, ordenados por cercanía o por un orden manual. Puede agregar visitas fuera de ruta.
- La víspera, los clientes con cuenta en PuntoX pueden recibir el comunicado `VISITA` ("Mañana pasa Juan; si querés, dejá tu pedido armado"). Los pedidos que la tienda arme desde el Marketplace aparecen en la ruta como "pedido previo".

### 5.4 Visitas
En cada visita el preventista registra:
- **Check-in** con fecha, hora y ubicación del dispositivo.
- **Resultado**: `CON_PEDIDO` | `SIN_PEDIDO` (con motivo: tiene stock, sin dinero, compra a otro, etc.) | `CERRADO` | `NO_ATENDIO`.
- Notas y foto opcional (por ejemplo, de la góndola).
- Cobros realizados en la visita (§5.6).

### 5.5 Pedidos y ventas en la calle
Desde la ficha del cliente en `/calle`, el preventista:
1. Ve la deuda de cuenta corriente, el límite disponible, el último pedido y las promociones vigentes para ese cliente.
2. Arma el pedido con la lista de precios del cliente, MOQ, múltiplos y stock disponible. Puede partir de "repetir último pedido". Ve cuánto falta para el monto mínimo del proveedor; si no llega, no puede enviar el pedido (§3.2.1).
3. Lo envía con origen `PREVENTISTA`. Sigue las mismas reglas de reserva que un pedido del Marketplace (§3.3): un cliente dentro de sus condiciones reserva al instante; si supera su crédito, queda `EN_REVISION` y la administración decide. La tienda (si usa PuntoX) recibe una notificación.
4. Si tiene permiso, puede **generar la venta y emitir la factura** de los pedidos de su cartera, desde el teléfono, con las mismas reglas de §3.4. El pedido sigue el circuito normal de entregas.

**Conectividad**:
- **Primera fase: online.** Requiere conexión para tomar pedidos y facturar.
- **Fase posterior: cola local y sincronización.** Los pedidos tomados sin señal se guardan en el dispositivo y se envían al recuperar conexión. La reserva de stock recién se toma al sincronizar; si ya no hay disponible, el preventista recibe el aviso y ajusta. La factura electrónica siempre requiere conexión (ARCA), así que sin señal solo se toman pedidos.

### 5.6 Repartidor, cobranza y caja de calle
- El **repartidor** ve en `/calle` su hoja de carga del día (§3.5) y marca cada entrega desde el teléfono (entregado, parcial o no entregado, con firma o foto opcional), en lugar de que lo haga la administración al volver.
- **Cobranza**: el preventista o el repartidor registra cobros al cliente (efectivo, transferencia, cheque con banco y fecha), aplicados a la cuenta corriente o a una venta contra entrega. Se emite el recibo como hoy.
- **Caja de calle**: al empezar el día abre una caja propia (`Caja` con su `UsuarioAperturaId`). Los cobros en la calle ingresan a esa caja, no a la del local.
- **Rendición**: al volver hace el cierre declarando efectivo, cheques y transferencias. La administración controla y acepta la rendición. Las diferencias quedan como descuadre, con el mecanismo de cierre de caja que ya existe.

### 5.7 Seguimiento de la fuerza de venta — `/portal-proveedor/preventa`
- Por preventista: clientes visitados / previstos, pedidos tomados, monto vendido, monto cobrado y caja pendiente de rendir.
- Clientes **no visitados** en su frecuencia y clientes **sin pedido** en las últimas N visitas.
- **Comisiones** (posterior): porcentaje configurable por preventista sobre lo vendido o lo cobrado, con liquidación mensual.

### 5.8 Autoventa (venta desde el camión)
El vendedor sale con la mercadería cargada y en cada cliente **vende, factura, entrega y cobra en la misma visita**, sin pedido previo ni reserva. Va en la **etapa 4**, dentro del módulo de calle (D21). El mismo vendedor puede, además, tomar un pedido normal (§5.5) de lo que no lleva en el camión.

| | Preventa | Autoventa |
|---|---|---|
| Mercadería | En el depósito, reservada por el pedido | Ya en el camión |
| Factura | Cuando se procesa el pedido | En el momento, en la casa del cliente |
| Entrega | Otro día, con el reparto | En la misma visita |
| Para quién | Volúmenes grandes, pedidos armados | Kioscos y almacenes chicos, alta rotación |

**El camión es una sucursal** de tipo `VEHICULO` (`Sucursal.Tipo`). Así reutiliza el stock por sucursal (`ArticuloStock`), la caja, la numeración, `crearVenta()` y las analíticas por sucursal (ventas por camión), y tiene su **propio punto de venta de ARCA**. Reglas:
- Los camiones **no cuentan** para el límite de sucursales del plan y **no** son depósito de pedidos: su stock no se ve en el Marketplace ni se reserva.
- El vendedor se asigna al camión con `UsuarioSucursal`; durante la autoventa su sucursal activa es el camión.
- En un camión **no se vende más de lo que hay** (sin stock negativo, aunque el artículo lo permita).

**Transferencias de stock** (`TransferenciaStock`, núcleo compartido, `/sucursales/transferencias`): hoy PuntoX no puede mover stock entre sucursales. Una transferencia descuenta el stock del origen al enviarse y lo suma en el destino al recibirse, con las cantidades **recibidas** (las diferencias quedan registradas). Sirve también para proveedores y tiendas con varios depósitos o locales.

**Un día de autoventa**:
1. **Carga**: la administración arma la carga del camión en `/portal-proveedor/preventa/camiones`. PuntoX la **sugiere** con lo vendido en esa ruta en las últimas semanas y los pedidos facturados que ese camión tiene que entregar. Se envía como transferencia depósito → camión (`CARGA_VEHICULO`).
2. **Recepción de la carga**: el vendedor la confirma en `/calle/camion` ("recibí la carga") o informa diferencias.
3. **Caja de calle**: la abre como en §5.6, con la sucursal del camión.
4. **En cada cliente** (`/calle/clientes/[id]`):
   - vende del stock del camión, con la lista de precios del cliente, promociones vigentes y los descuentos que su perfil permite;
   - emite la **factura en el momento** con `crearVenta()`: letra según la condición del cliente, percepciones e impuestos internos (§3.11);
   - cobra en efectivo, transferencia, echeq o cuenta corriente. **Cuenta corriente solo si el cliente está dentro de su crédito y sin deuda vencida** (§3.8); si no, **solo de contado** (D22). En la calle no hay pedido `EN_REVISION` ni autorización a distancia;
   - entrega el **ticket** por **impresora térmica Bluetooth** y/o por **WhatsApp** (link `wa.me` con el enlace a la factura, §14.1) (D23);
   - hace **cambios** de vencidos o dañados en el momento, con stock del camión: nota de crédito por lo que retira y venta por lo que deja (§3.9); lo retirado vuelve en el camión como no vendible;
   - si el cliente tenía un pedido facturado cargado en el camión, lo entrega (§3.5).
5. **Cierre** (`/calle/camion`, al volver):
   - cuenta lo que vuelve en el camión, artículo por artículo;
   - PuntoX calcula lo esperado = carga recibida − vendido − entregado en cambios + retirado de clientes, y muestra **faltantes y sobrantes** (`CierreVehiculo`);
   - lo vendible vuelve al depósito con una transferencia camión → depósito (`DESCARGA_VEHICULO`); lo dañado o vencido se da de baja (`BajaArticulo`, con su motivo);
   - cierra la caja de calle; la administración acepta la **rendición** de la caja y del camión juntas.

**Ticket por Bluetooth**: se imprime desde el navegador con Web Bluetooth en impresoras térmicas ESC/POS (Chrome en Android). En iPhone el navegador no tiene Web Bluetooth: ahí se usa el envío por WhatsApp. El formato es el del ticket actual (`TicketImpresion`).

**Sin señal**: la primera versión necesita conexión para facturar. En la fase sin conexión (§5.5) se suma el **CAEA** de ARCA: el camión factura sin señal con un código anticipado por quincena y PuntoX informa los comprobantes al recuperar la conexión.

**Seguimiento**: en el panel de preventa, por camión y vendedor: ventas, cobros, cambios, faltantes del cierre y cajas sin rendir.

---

## 6. Dashboard del Proveedor
El dashboard existente muestra, para un tenant `PROVEEDOR`:
- Facturación del mes y comparación con el mes anterior (incluye venta al público y ventas de pedidos).
- Pedidos `EN_REVISION` esperando una decisión, con su motivo.
- Pedidos `PENDIENTE` de facturar, con antigüedad, y **reservas por vencer** en las próximas 24 h.
- Pedidos facturados **pendientes de entrega** y entregas de hoy.
- Entregas **sin confirmar** por la tienda y diferencias informadas sin resolver.
- **Stock comprometido**: valor total reservado y artículos con poco disponible.
- Saldo total a cobrar en cuentas corrientes y clientes por encima de su límite.
- Tiendas seguidoras, clientes activos y solicitudes de vínculo pendientes.
- Rendimiento de los últimos comunicados.
- Con preventa: actividad de preventistas del día (visitas, pedidos, cobros, cajas sin rendir).

---

## 7. Permisos y perfiles

### 7.1 Permisos nuevos
Se agregan al catálogo global `Permiso` y a las constantes de permisos del backend.

| Permiso | Alcance | Para qué |
|---|---|---|
| `PUBLICACIONES_VER` / `PUBLICACIONES_EDITAR` | Proveedor | Ver y gestionar publicaciones del Marketplace. |
| `PEDIDOS_B2B_VER` / `PEDIDOS_B2B_GESTIONAR` | Proveedor | Bandeja de pedidos, rechazo y generación de la venta (además requiere el permiso de ventas existente). |
| `ENTREGAS_GESTIONAR` | Proveedor | Armar cargas y marcar entregas. |
| `VINCULOS_GESTIONAR` | Proveedor | Aprobar solicitudes y fijar condiciones comerciales. |
| `COMUNICADOS_CREAR` | Proveedor | Redactar y enviar comunicados y promociones. |
| `MARKETPLACE_VER` | Tienda | Ver directorio, catálogo, novedades y pedidos. |
| `MARKETPLACE_PEDIR` | Tienda | Seguir, solicitar vínculo, aceptar invitaciones, enviar pedidos, confirmar recepciones y solicitar devoluciones. |
| `DEVOLUCIONES_GESTIONAR` | Proveedor | Aprobar, rechazar y resolver devoluciones y cambios (§3.9). |
| `REPARTO_CONFIGURAR` | Proveedor | Zonas de reparto y horario de corte (§3.2.2). |
| `PREVENTA_ADMINISTRAR` | Proveedor (módulo opcional) | Zonas, carteras, rutas y panel de preventistas. |
| `PREVENTA_OPERAR` | Proveedor (módulo opcional) | Ruta propia, visitas, pedidos y cobros de su cartera. |
| `REPARTO_OPERAR` | Proveedor (módulo opcional) | Hoja de carga propia, entregas y cobros desde `/calle`. |
| `AUTOVENTA_OPERAR` | Proveedor (módulo opcional) | Confirmar la carga, vender, facturar, cobrar y hacer cambios desde el camión, y su cierre (§5.8). |
| `AUTOVENTA_ADMINISTRAR` | Proveedor (módulo opcional) | Camiones, armado de cargas, conciliación de cierres y aceptación de la rendición. |

La verificación de proveedores la hace el **superadmin** (rol existente), sin permiso nuevo.

Los cambios del núcleo compartido (plazo de pago, precios programados, percepciones e impuestos internos) usan los permisos existentes: `clientes:set`, `productos:set` y `configuracion:set`.

**En el código**: los permisos de la plataforma son de tres niveles por módulo (`modulo:page`, `modulo:get`, `modulo:set`, en `src/lib/constants/permissions.ts`; ver [modules/permisos.md](../modules/permisos.md)). Los nombres de esta tabla se implementan como módulos nuevos de `PERMISSION_DEFINITIONS` (por ejemplo, `PUBLICACIONES_VER` / `PUBLICACIONES_EDITAR` → `publicaciones:get` / `publicaciones:set`, más `publicaciones:page` para la pantalla), y sus rutas se suman a `src/app/api/permisos-rutas.test.ts`.

### 7.2 Perfiles predefinidos (módulo de preventa)
Se crean al activar el módulo:
- **Preventista**: `PREVENTA_OPERAR`, crear ventas (limitado a su cartera), consulta de artículos y stock, consulta de cuenta corriente de su cartera, apertura y cierre de su caja.
- **Repartidor**: `REPARTO_OPERAR`, registrar cobros, apertura y cierre de su caja.
- **Autoventa**: `AUTOVENTA_OPERAR`, crear ventas desde su camión, registrar cobros, notas de crédito por cambios, apertura y cierre de su caja.

Las **transferencias de stock** del núcleo usan el permiso existente `sucursales:set`.

---

## 8. Modelo de Datos (Prisma)

### 8.1 Cambios a modelos existentes

```prisma
enum TipoTenant {
  TIENDA
  PROVEEDOR
}

model Tenant {
  // ...campos actuales
  /// Se elige al alta y no cambia
  Tipo TipoTenant @default(TIENDA)
}

model ArticuloStock {
  // ...campos actuales
  /// Comprometido por pedidos B2B pendientes de facturar.
  /// Disponible = Stock - CantidadReservada
  CantidadReservada Decimal @default(0) @db.Decimal(18, 2)
}

model Proveedor {
  // ...campos actuales (proveedor local de la tienda)
  /// Cuenta PuntoX del proveedor, si está vinculado
  ProveedorTenantId BigInt?
}

// ── Núcleo compartido (tiendas y proveedores) ──

model Persona_Cliente {
  // ...campos actuales
  /// Plazo de la cuenta corriente en días (vacío o 0 = contado) — §3.8
  DiasPlazoPago Int?
}

model Comprobante {
  // ...campos actuales
  /// Vencimiento de una venta en cuenta corriente — §3.8
  FechaVencimientoPago DateTime?
  /// Suma de TributoComprobante (percepciones e impuestos internos) — §3.11
  ImporteTributos Decimal @default(0) @db.Decimal(18, 2)
}

model Articulo {
  // ...campos actuales
  /// Impuestos internos — §3.11
  ImpuestoInternoTipo  TipoImpuestoInterno? // PORCENTAJE | MONTO_FIJO
  ImpuestoInternoValor Decimal?             @db.Decimal(18, 4)
}
```

El **Plan Proveedor** es un registro más de `PlanSaaS`, sin cambios de esquema.

### 8.2 Entidades nuevas

```mermaid
erDiagram
    Tenant ||--o| PerfilProveedor : "perfil comercial"
    Articulo ||--o| PublicacionArticulo : "se publica"
    Tenant ||--o{ SeguimientoProveedor : "sigue / es seguido"
    Tenant ||--o{ VinculoComercial : "solicita / aprueba"
    VinculoComercial |o--o| Persona_Cliente : "queda asociado a"
    Tenant ||--o{ ComunicadoProveedor : "envía"
    Tenant ||--o{ PromocionProveedor : "ofrece"
    PromocionProveedor ||--o{ PromocionProveedorArticulo : "incluye"
    Persona_Cliente ||--o{ PedidoB2B : "pide (lado proveedor)"
    PedidoB2B ||--o{ DetallePedidoB2B : "contiene"
    PedidoB2B |o--o| Comprobante : "se factura en"
    Reparto ||--o{ PedidoB2B : "carga"
    Reparto ||--o{ SolicitudDevolucion : "retira"
    Persona_Cliente ||--o{ SolicitudDevolucion : "devuelve"
    SolicitudDevolucion ||--o{ DetalleSolicitudDevolucion : "contiene"
    Tenant ||--o{ ZonaReparto : "reparte en"
    Tenant ||--o{ InvitacionVinculo : "invita"
    Tenant ||--o{ CambioPrecioProgramado : "programa"
    Tenant ||--o{ RegimenPercepcion : "es agente en"
    RegimenPercepcion ||--o{ AlicuotaPercepcionCliente : "alícuota por cliente"
    Comprobante ||--o{ TributoComprobante : "lleva"
    Persona_Cliente ||--o| CarteraCliente : "preventa (opcional)"
    ZonaVenta ||--o{ CarteraCliente : "agrupa (opcional)"
    CarteraCliente ||--o{ Visita : "recibe (opcional)"
```

```
PerfilProveedor           (1:1 con Tenant PROVEEDOR)
  TenantId PK/FK, RazonSocial, CUIT UK, Descripcion, LogoUrl, Rubros,
  EmailPedidos, TelefonoWhatsApp, DireccionDeposito,
  DepositoPedidosId (Sucursal desde la que se reserva y factura),
  MontoMinimoPedido,
  TiempoEntregaEstimadoDias (si la localidad no está en ninguna ZonaReparto),
  HorarioCorte, DiasPreparacion (default 1),
  CondicionesPagoHabilitadas,
  DiasToleranciaDeudaVencida (default 0), DiasPlazoDevolucion (vacío = sin límite),
  DiasVigenciaReserva (default 3; 0 = no vence), RevisarTodosLosPedidos (default false),
  Verificado, VerificadoPorUsuarioId, FechaVerificacion,
  ModuloPreventaActivo

PublicacionArticulo
  Id, TenantId (proveedor), ArticuloId UK,
  Visibilidad (PUBLICA | SOLO_CLIENTES | PAUSADA),
  NombreUnidadVenta ("Caja", "Display"…), UnidadesPorBulto (default 1),
  CantidadMinima (MOQ), MultiploVenta, MostrarStock (EXACTO | RANGO),
  PermitePedirSinStock, DescripcionLarga, CategoriaMarketplace,
  NotificarAlPublicar, FechaPublicacion, EstaEliminado

SeguimientoProveedor
  Id, ProveedorTenantId, TiendaTenantId,  @@unique([ProveedorTenantId, TiendaTenantId])
  Silenciado, TiposSilenciados (lista de TipoComunicado), FechaSeguimiento

VinculoComercial
  Id, ProveedorTenantId, TiendaTenantId,  @@unique([ProveedorTenantId, TiendaTenantId])
  PersonaClienteId (cliente en el tenant del proveedor, al aprobar),
  SucursalEntregaId (sucursal de la tienda),
  Estado (PENDIENTE | APROBADO | RECHAZADO | SUSPENDIDO | BLOQUEADO),
  CondicionesPago (CTA_CTE | CONTRA_ENTREGA | ANTICIPADO, las habilitadas para esta tienda),
  Origen (SOLICITUD | INVITACION),
  MensajeSolicitud, MotivoRespuesta, FechaSolicitud, FechaRespuesta, UsuarioRespuestaId

InvitacionVinculo  (§4.1)
  Id, ProveedorTenantId, PersonaClienteId, Token UK (aleatorio), CanalEnvio (WHATSAPP | EMAIL | LINK),
  VenceEn, UsadaEn, VinculoId (al aceptarse), UsuarioCreadorId, Revocada

ComunicadoProveedor
  Id, TenantId (proveedor),
  Tipo (NUEVO_PRODUCTO | PROMOCION | CAMBIO_PRECIO | REPOSICION | AVISO | VISITA),
  Titulo, Mensaje, ImagenUrl, ArticuloIds, PromocionId,
  Audiencia (SEGUIDORES | CLIENTES | LOCALIDADES | LISTA_PRECIO | ZONAS | PREVENTISTA), AudienciaRefIds,
  Estado (BORRADOR | PROGRAMADO | ENVIADO), FechaProgramada, FechaEnvio,
  Automatico, Alcanzados, Leidos, Clics, UsuarioCreadorId

PromocionProveedor
  Id, TenantId, Nombre, Tipo (PORCENTAJE | PRECIO_FIJO), Valor,
  FechaDesde, FechaHasta, Audiencia, AudienciaRefIds,
  TopeUnidadesPorPedido, TopeUnidadesTotal, EstaActiva, EstaEliminado
PromocionProveedorArticulo
  PromocionId, ArticuloId

PedidoB2B
  Id, ProveedorTenantId, PersonaClienteId (siempre),
  TiendaTenantId (null si la tienda no usa PuntoX), SucursalEntregaId (de la tienda, opcional),
  NumeroPedido (PED-2026-000001, numeración por proveedor),
  Origen (MARKETPLACE | INTERNO | PREVENTISTA), PreventistaUsuarioId, VisitaId,
  Estado (EN_REVISION | PENDIENTE | CANCELADO | RECHAZADO | FACTURADO | EN_REPARTO |
          ENTREGADO | ENTREGADO_PARCIAL | NO_ENTREGADO | ANULADO),
  DepositoId (donde reserva y factura),
  CondicionPago (CTA_CTE | CONTRA_ENTREGA | ANTICIPADO), Subtotal, Descuento, Total,
  NotasTienda, NotasProveedor, MotivoRechazo,
  -- monto mínimo
  MontoMinimoAplicado,
  -- revisión y reserva
  MotivoRevision (SIN_VINCULO | VINCULO_SUSPENDIDO | SUPERA_CREDITO | DEUDA_VENCIDA | REVISION_MANUAL),
  DetalleRevision (texto: "Debe $85.000 vencidos hace 12 días"),
  FechaAceptacion, UsuarioAceptacionId,
  FechaReserva, ReservaVenceEn, ReservaVencida,
  -- venta
  ComprobanteVentaId, FechaFacturacion, FechaEntregaEstimada,
  -- entrega
  RepartoId, FechaEntrega, UsuarioEntregaId, MotivoNoEntrega, NotaCreditoId,
  -- confirmación de la tienda
  RecepcionConfirmada, FechaRecepcion, UsuarioRecepcionId, ComprobanteCompraId,
  FechaCreacion, FechaActualizacion

DetallePedidoB2B
  Id, PedidoId, ArticuloId (del proveedor),
  CodigoSnapshot, DescripcionSnapshot, CodigoBarraSnapshot,
  NombreUnidadVentaSnapshot, UnidadesPorBultoSnapshot,
  CantidadPedida, CantidadReservada, CantidadFacturada,   (en la unidad de venta del proveedor)
  CantidadEntregada, CantidadRecibida (informada por la tienda), MotivoDiferencia,
  PrecioUnitarioSnapshot, DescuentoSnapshot, PromocionId, Subtotal

Reparto (hoja de carga)
  Id, TenantId, Fecha, DepositoId, ZonaRepartoId (opcional), Vehiculo,
  ChoferUsuarioId (opcional), ChoferNombre,
  Estado (ARMADO | EN_CURSO | CERRADO), Observaciones

ZonaReparto  (§3.2.2)
  Id, TenantId, Nombre, LocalidadIds (una localidad en una sola zona del proveedor),
  DiasReparto (lista de días de la semana), EstaEliminado

SolicitudDevolucion  (§3.9)
  Id, ProveedorTenantId, PersonaClienteId, TiendaTenantId (null sin PuntoX), PedidoId (opcional),
  Origen (TIENDA | PROVEEDOR | PREVENTISTA), Resolucion (NOTA_DE_CREDITO | CAMBIO),
  Estado (PENDIENTE | APROBADA | RECHAZADA | RETIRADA | RESUELTA | CANCELADA),
  MotivoRechazo, RepartoId (retiro), NotaCreditoId, VentaCambioId,
  FechaSolicitud, FechaAprobacion, FechaRetiro, UsuarioAprobacionId
DetalleSolicitudDevolucion
  Id, SolicitudId, ArticuloId (del proveedor), ComprobanteVentaId (factura de origen),
  CantidadSolicitada, CantidadAprobada, CantidadRetirada,
  Motivo (VENCIDO | PROXIMO_A_VENCER | DAÑADO | ENTREGA_INCORRECTA | OTRO), FotoUrl, Observaciones

AsociacionArticuloProveedor  (en el tenant de la tienda)
  Id, TenantId (tienda), ProveedorTenantId, ArticuloProveedorId, ArticuloId (de la tienda),
  Factor (unidades de la tienda por unidad de venta del proveedor; default UnidadesPorBulto),
  @@unique([TenantId, ProveedorTenantId, ArticuloProveedorId])

-- Núcleo compartido (tiendas y proveedores) --

CambioPrecioProgramado  (§3.10)
  Id, TenantId, VigenteDesde (fecha, hora Argentina), Descripcion,
  Estado (PROGRAMADO | APLICADO | CANCELADO), FechaAplicacion, ComunicadoId (opcional), UsuarioId
CambioPrecioProgramadoDetalle
  Id, CambioId, ArticuloId, ListaPrecioId (null = solo costo), PrecioCostoNuevo,
  PorcentajeGananciaNuevo, PrecioFinalNuevo

RegimenPercepcion  (§3.11)
  Id, TenantId, Tipo (IIBB | IVA), Jurisdiccion (ARBA | AGIP | ...), CodigoTributoArca,
  MontoMinimo, ReglaSinPadron (SIN_PERCEPCION | ALICUOTA_DEFECTO), AlicuotaDefecto, Activo
AlicuotaPercepcionCliente
  Id, TenantId, RegimenId, PersonaClienteId, Alicuota, Origen (PADRON | MANUAL),
  VigenteDesde, VigenteHasta
TributoComprobante
  Id, TenantId, ComprobanteId, Tipo (PERCEPCION_IIBB | PERCEPCION_IVA | IMPUESTO_INTERNO | OTRO),
  CodigoTributoArca, Descripcion, BaseImponible, Alicuota, Importe,
  Sufrido (true en las compras: percepción que le cobraron al comercio)

-- Módulo opcional de preventa --

CarteraCliente            (1:1 con Persona_Cliente del proveedor)
  PersonaClienteId PK/FK, TenantId, TiendaTenantId (opcional),
  PreventistaUsuarioId, ZonaVentaId, DiasVisita, Frecuencia (SEMANAL | QUINCENAL | MENSUAL),
  OrdenRuta, Latitud, Longitud, HorarioAtencion, Observaciones,
  InvitacionToken, InvitacionEnviadaEn

ZonaVenta
  Id, TenantId, Nombre, PreventistaUsuarioId, ZonaRepartoId (opcional), DiasVisita, EstaEliminado

Visita
  Id, TenantId, PersonaClienteId, PreventistaUsuarioId, Fecha,
  Latitud, Longitud, Resultado (CON_PEDIDO | SIN_PEDIDO | CERRADO | NO_ATENDIO),
  MotivoSinPedido, Notas, FotoUrl, FueraDeRuta

-- Autoventa (módulo opcional, §5.8) --

Sucursal  (cambio)
  Tipo (LOCAL | DEPOSITO | VEHICULO), default LOCAL. Un VEHICULO no cuenta para el
  límite del plan ni puede ser depósito de pedidos.

CierreVehiculo
  Id, TenantId, VehiculoSucursalId, Fecha, VendedorUsuarioId, CajaId,
  TransferenciaCargaId, TransferenciaDescargaId,
  Estado (ABIERTO | CERRADO | RENDIDO), UsuarioRendicionId, FechaRendicion
DetalleCierreVehiculo
  Id, CierreId, ArticuloId, Cargado, Vendido, EntregadoEnCambios, RetiradoDeClientes,
  Esperado, Contado, Diferencia, CantidadNoVendible

-- Núcleo compartido --

TransferenciaStock
  Id, TenantId, SucursalOrigenId, SucursalDestinoId,
  Tipo (ENTRE_SUCURSALES | CARGA_VEHICULO | DESCARGA_VEHICULO),
  Estado (BORRADOR | ENVIADA | RECIBIDA | RECIBIDA_CON_DIFERENCIAS | ANULADA),
  UsuarioEnvioId, FechaEnvio, UsuarioRecepcionId, FechaRecepcion, Observaciones
DetalleTransferenciaStock
  Id, TransferenciaId, ArticuloId, CantidadEnviada, CantidadRecibida
```

### 8.3 Reglas de multi-tenancy y consistencia
`SeguimientoProveedor`, `VinculoComercial`, `PedidoB2B` y la lectura de `PublicacionArticulo` cruzan dos tenants. Reglas:

1. Ninguna tabla nueva usa fallbacks de tenant. Todo endpoint obtiene el tenant de `getAuthContext({ req, permission })`.
2. En tablas con dos tenants, la consulta filtra por la columna del lado de la sesión: `ProveedorTenantId = sesión` en `/api/portal-proveedor/*` y `TiendaTenantId = sesión` en `/api/marketplace/*`.
3. Una tienda **nunca** consulta `Articulo` directamente con el `TenantId` de un proveedor. Lee a través de `PublicacionArticulo` con un select de campos públicos (sin `PrecioCosto`, sin `Ubicacion`, sin stock por depósito) y verificando visibilidad, vínculo y verificación del proveedor.
4. Los efectos en la tienda (§3.6) se escriben en una transacción aparte con el `TenantId` de la tienda, iniciada por la confirmación de la tienda, no por el proveedor.
5. Un proveedor no puede leer datos de la tienda más allá del vínculo y sus propios pedidos (nada de stock, ventas ni clientes de la tienda).
6. **Reserva atómica**: la reserva usa una actualización condicional (`Stock - CantidadReservada >= cantidad`) dentro de la transacción del pedido (al enviarlo o al aceptarlo). Generar la venta, cancelar, rechazar, anular y vencer ajustan `CantidadReservada` en la misma transacción que cambia el pedido, para que la reserva nunca quede desfasada.
7. **Vencimiento idempotente**: la tarea programada libera solo los renglones de pedidos con `ReservaVencida = false` y `ReservaVenceEn` cumplido, y marca `ReservaVencida = true` en la misma transacción. Si corre dos veces, no libera dos veces.
8. **Crédito disponible**: el control de límite que decide `EN_REVISION` usa la deuda de la cuenta corriente más los pedidos en curso en cuenta corriente, calculado dentro de la misma transacción que crea el pedido. La **deuda vencida** (§3.8) se calcula en la misma transacción.
9. **Invitaciones**: el token es aleatorio, de un solo uso y con vencimiento; nunca se usa el Id del cliente. Aceptarla solo crea el vínculo con el tenant de la sesión y no da acceso a otros datos del proveedor.
10. **Devoluciones**: una tienda solo ve y crea solicitudes de sus propios pedidos; las cantidades se validan contra lo facturado a ese cliente.
11. **Precios programados y tributos** son del núcleo: se guardan con el `TenantId` del comercio que los carga y se aplican solo a sus artículos y comprobantes.
12. **Transferencias atómicas**: enviar descuenta el origen y recibir suma el destino, cada paso en una sola transacción con el cambio de estado; no se puede enviar más que el stock del origen. Origen y destino son sucursales del mismo comercio.
13. **Autoventa**: un vendedor solo vende desde el camión que tiene asignado y abierto en su caja de calle; el cierre se calcula dentro de una transacción con la descarga, para que el stock del camión quede en cero o en lo declarado.

---

## 9. Flujos Integrados

### 9.1 Del pedido a la recepción en la tienda

```mermaid
sequenceDiagram
    actor Tienda
    actor Vend as Vendedor del proveedor
    participant API
    participant DBP as Tenant Proveedor
    participant DBT as Tenant Tienda

    Tienda->>API: POST /api/marketplace/pedidos
    alt Cliente aprobado dentro de sus condiciones
        API->>DBP: PedidoB2B PENDIENTE + reserva (CantidadReservada)
        API-->>Vend: Notificación "Nuevo pedido"
    else Necesita revisión
        API->>DBP: PedidoB2B EN_REVISION (sin reserva, con motivo)
        API-->>Vend: Notificación "Pedido para revisar"
        Vend->>API: PATCH /api/portal-proveedor/pedidos/[id]/aceptar
        API->>DBP: PENDIENTE + reserva
    end
    Vend->>API: POST /api/portal-proveedor/pedidos/[id]/venta
    rect rgb(240, 248, 255)
        API->>DBP: Venta + factura (electrónica o no), como en una tienda
        API->>DBP: Descuenta Stock y libera la reserva
        API->>DBP: Cuenta corriente o cobro según la condición
        API->>DBP: Pedido FACTURADO + fecha estimada de entrega
    end
    API-->>Tienda: Notificación "Pedido facturado, entrega estimada..."
    Vend->>API: POST /api/portal-proveedor/entregas/cargas (hoja de carga)
    API->>DBP: Pedidos EN_REPARTO
    Vend->>API: PATCH /api/portal-proveedor/entregas/[pedidoId] (ENTREGADO)
    API-->>Tienda: Notificación "Pedido entregado, confirmá la recepción"
    Tienda->>API: POST /api/marketplace/pedidos/[id]/recibir
    rect rgb(240, 255, 240)
        API->>DBT: Asocia artículos (o pide asociar los nuevos)
        API->>DBT: Comprobante_Compra + ArticuloStock en la sucursal de entrega
        API->>DBT: Movimiento_CuentaCorrienteProveedor si es cuenta corriente
    end
```

### 9.2 Envío de un comunicado

```mermaid
sequenceDiagram
    actor Admin as Proveedor
    participant API
    participant Job as Envío por lotes
    participant DBT as Tenants de las tiendas

    Admin->>API: POST /api/portal-proveedor/comunicados (audiencia, programación)
    API->>API: Valida límite diario y agrupa automáticos
    API->>Job: Encola el envío (inmediato o en FechaProgramada)
    Job->>Job: Resuelve audiencia y descarta tiendas que silenciaron ese tipo
    Job->>DBT: createMany Notificacion (EntidadTipo COMUNICADO_PROVEEDOR)
    Job->>API: Estado ENVIADO, Alcanzados = N
```

### 9.3 Día de un preventista (módulo opcional)

```mermaid
sequenceDiagram
    actor PV as Preventista
    participant Calle as /calle (móvil)
    participant API

    PV->>Calle: Abre su caja de calle
    Calle->>API: GET /api/calle/ruta?fecha=hoy
    loop Cada cliente de la ruta
        PV->>Calle: Check-in (ubicación)
        PV->>Calle: Revisa deuda, límite y último pedido
        alt Hace pedido
            PV->>API: POST /api/calle/pedidos (reserva stock)
            opt Factura en el momento
                PV->>API: POST /api/calle/pedidos/[id]/venta
            end
        else No hace pedido
            PV->>API: POST /api/calle/visitas (SIN_PEDIDO + motivo)
        end
        opt Cobra
            PV->>API: POST /api/calle/cobros (ingresa a su caja)
        end
    end
    PV->>API: Cierre de caja (declara efectivo y cheques)
    API-->>PV: Rendición pendiente de control por la administración
```

---

## 10. Contratos de API

### 10.1 Proveedor — `/api/portal-proveedor/*`

| Método | Endpoint | Permiso | Descripción |
|---|---|---|---|
| `GET` / `PATCH` | `/api/portal-proveedor/perfil` | Administrador | Perfil comercial, depósito de pedidos y condiciones de venta. |
| `GET` | `/api/portal-proveedor/publicaciones` | `PUBLICACIONES_VER` | Artículos publicados, paginado con `?q=` y filtro por visibilidad. |
| `POST` / `PATCH` / `DELETE` | `/api/portal-proveedor/publicaciones` | `PUBLICACIONES_EDITAR` | Publicar, editar y despublicar (`?Id=`). |
| `POST` | `/api/portal-proveedor/publicaciones/masivo` | `PUBLICACIONES_EDITAR` | Publicar, pausar o cambiar visibilidad de varios artículos. |
| `GET` | `/api/portal-proveedor/pedidos` | `PEDIDOS_B2B_VER` | Bandeja con filtros por estado, origen y cliente. |
| `POST` | `/api/portal-proveedor/pedidos` | `PEDIDOS_B2B_GESTIONAR` | Cargar un pedido `INTERNO` (teléfono, WhatsApp). Valida el monto mínimo del proveedor igual que el Marketplace. |
| `PATCH` | `/api/portal-proveedor/pedidos/[id]/aceptar` | `PEDIDOS_B2B_GESTIONAR` | Aceptar un pedido `EN_REVISION` (reserva stock; opcionalmente aprueba el vínculo). |
| `PATCH` | `/api/portal-proveedor/pedidos/[id]/rechazar` | `PEDIDOS_B2B_GESTIONAR` | Rechazar con motivo y liberar la reserva. |
| `PATCH` | `/api/portal-proveedor/pedidos/[id]/reservar` | `PEDIDOS_B2B_GESTIONAR` | Volver a reservar un pedido con reserva vencida, si hay disponible. |
| `POST` | `/api/portal-proveedor/pedidos/[id]/venta` | `PEDIDOS_B2B_GESTIONAR` + permiso de ventas | Generar la venta y emitir el comprobante con la lógica de `/api/ventas`; descuenta stock y libera la reserva. |
| `GET` | `/api/portal-proveedor/entregas` | `ENTREGAS_GESTIONAR` | Pedidos facturados pendientes de entrega. |
| `POST` | `/api/portal-proveedor/entregas/cargas` | `ENTREGAS_GESTIONAR` | Armar hoja de carga con los pedidos elegidos. |
| `GET` | `/api/portal-proveedor/entregas/cargas/[id]` | `ENTREGAS_GESTIONAR` | Hoja de carga: total por artículo y paradas. |
| `PATCH` | `/api/portal-proveedor/entregas/[pedidoId]` | `ENTREGAS_GESTIONAR` | Marcar `ENTREGADO`, `ENTREGADO_PARCIAL` o `NO_ENTREGADO`. |
| `GET` | `/api/portal-proveedor/seguidores` | `VINCULOS_GESTIONAR` | Tiendas seguidoras. |
| `GET` | `/api/portal-proveedor/vinculos` | `VINCULOS_GESTIONAR` | Solicitudes y vínculos, filtrados por estado. |
| `PATCH` | `/api/portal-proveedor/vinculos/[id]` | `VINCULOS_GESTIONAR` | Aprobar (asociando o creando cliente), rechazar, suspender o bloquear. |
| `GET` / `POST` / `PATCH` | `/api/portal-proveedor/comunicados` | `COMUNICADOS_CREAR` | Redactar, programar, enviar y ver métricas. |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/portal-proveedor/promociones` | `COMUNICADOS_CREAR` | Promociones con vigencia. |
| `POST` | `/api/portal-proveedor/invitaciones` | `VINCULOS_GESTIONAR` | Generar la invitación de un cliente (link con token) (§4.1). |
| `PATCH` | `/api/portal-proveedor/invitaciones/[id]/revocar` | `VINCULOS_GESTIONAR` | Revocar una invitación sin usar. |
| `GET` / `PUT` | `/api/portal-proveedor/reparto` | `REPARTO_CONFIGURAR` | Zonas de reparto, horario de corte y días de preparación (§3.2.2). |
| `GET` | `/api/portal-proveedor/devoluciones` | `DEVOLUCIONES_GESTIONAR` | Bandeja de solicitudes por estado (§3.9). |
| `POST` | `/api/portal-proveedor/devoluciones` | `DEVOLUCIONES_GESTIONAR` | Cargar una solicitud para un cliente (sin PuntoX o tomada por teléfono). |
| `PATCH` | `/api/portal-proveedor/devoluciones/[id]` | `DEVOLUCIONES_GESTIONAR` | Aprobar (con cantidades), rechazar, asignar a una carga, marcar retirada y resolver (nota de crédito o cambio). |

La nota de crédito por diferencias o anulación usa los endpoints existentes de notas de crédito, con la referencia al pedido.

**Núcleo compartido (tiendas y proveedores)**:

| Método | Endpoint | Permiso | Descripción |
|---|---|---|---|
| `GET` / `POST` / `PATCH` | `/api/precios/programados` | `productos:get` / `productos:set` | Programar, listar y cancelar cambios de precio (§3.10). |
| `GET` | `/api/cron/precios-programados` | `CRON_SECRET` | Aplica a las 00:00 (Argentina) los cambios cuya fecha llegó; idempotente. |
| `GET` / `POST` / `PATCH` | `/api/configuracion/fiscal/percepciones` | `configuracion:get` / `configuracion:set` | Regímenes de percepción del comercio (§3.11). |
| `POST` | `/api/configuracion/fiscal/percepciones/padron` | `configuracion:set` | Importar el padrón de una jurisdicción (archivo) y actualizar las alícuotas de los clientes por CUIT. |
| `GET` / `PUT` | `/api/clientes/[id]/percepciones` | `clientes:get` / `clientes:set` | Alícuotas de percepción de un cliente (manuales o del padrón). |

`POST /api/comprobantes` (venta) suma los tributos que correspondan; `/api/clientes` y `/api/productos` reciben los campos nuevos (`DiasPlazoPago`, impuestos internos).

### 10.2 Superadmin

| Método | Endpoint | Permiso | Descripción |
|---|---|---|---|
| `PATCH` | `/api/admin/tenants/[id]/verificacion` | Superadmin | Verificar o quitar la verificación de un proveedor. |
| `GET` | `/api/cron/reservas-b2b` | Header `Authorization` con `CRON_SECRET` | Avisa las reservas que vencen en 24 h y libera las vencidas (mismo esquema que `/api/cron/resumen-diario`). |

Con Vercel Hobby los crons corren una vez por día; `reservas-b2b` y `precios-programados` se agregan a `vercel.json` con ese límite (ver el ROADMAP sobre Vercel Pro).

### 10.3 Tienda — `/api/marketplace/*`

| Método | Endpoint | Permiso | Descripción |
|---|---|---|---|
| `GET` | `/api/marketplace/proveedores` | `MARKETPLACE_VER` | Directorio de proveedores verificados, con estado de seguimiento y vínculo. |
| `GET` | `/api/marketplace/proveedores/[id]` | `MARKETPLACE_VER` | Perfil del proveedor, promociones y comunicados recientes. |
| `POST` / `DELETE` | `/api/marketplace/proveedores/[id]/seguir` | `MARKETPLACE_PEDIR` | Seguir y dejar de seguir. |
| `PATCH` | `/api/marketplace/proveedores/[id]/preferencias` | `MARKETPLACE_PEDIR` | Silenciar proveedor o tipos de comunicado. |
| `POST` | `/api/marketplace/proveedores/[id]/vinculo` | `MARKETPLACE_PEDIR` | Solicitar ser cliente. |
| `GET` | `/api/marketplace/productos` | `MARKETPLACE_VER` | Catálogo visible para la tienda, con su precio y el stock disponible. |
| `GET` | `/api/marketplace/novedades` | `MARKETPLACE_VER` | Comunicados de los proveedores que sigue. |
| `POST` | `/api/marketplace/pedidos` | `MARKETPLACE_PEDIR` | Enviar pedido. Recalcula el total y valida MOQ, múltiplos, monto mínimo (`MONTO_MINIMO_NO_ALCANZADO`), condición de pago y crédito; reserva stock o deja el pedido `EN_REVISION`. |
| `GET` | `/api/marketplace/pedidos` | `MARKETPLACE_VER` | Mis pedidos, con factura y fecha estimada de entrega. |
| `PATCH` | `/api/marketplace/pedidos/[id]/cancelar` | `MARKETPLACE_PEDIR` | Cancelar mientras esté `EN_REVISION` o `PENDIENTE` (libera la reserva si la había). |
| `POST` | `/api/marketplace/pedidos/[id]/recibir` | `MARKETPLACE_PEDIR` | Confirmar recepción (con diferencias opcionales): compra, stock y cuenta corriente con el proveedor. |
| `GET` / `PUT` | `/api/marketplace/asociaciones` | `MARKETPLACE_PEDIR` | Ver y corregir la asociación entre artículos del proveedor y de la tienda, incluido el factor de conversión. |
| `GET` | `/api/marketplace/proveedores/buscar?cuit=` | `MARKETPLACE_VER` | Buscar un proveedor por CUIT para pedir el vínculo sin directorio (§4.1). |
| `GET` / `POST` | `/api/marketplace/invitaciones/[token]` | `MARKETPLACE_PEDIR` | Ver y aceptar la invitación de un proveedor (§4.1). |
| `GET` | `/api/marketplace/pedidos/fecha-entrega` | `MARKETPLACE_VER` | Fecha estimada de entrega para el carrito según zona y horario de corte (§3.2.2). |
| `GET` / `POST` | `/api/marketplace/devoluciones` | `MARKETPLACE_PEDIR` | Mis devoluciones y solicitar una nueva sobre un pedido recibido (§3.9). |
| `PATCH` | `/api/marketplace/devoluciones/[id]/cancelar` | `MARKETPLACE_PEDIR` | Cancelar una solicitud `PENDIENTE`. |

### 10.4 Módulo opcional de preventa
Todos los endpoints de `/api/calle/*` filtran por el usuario de la sesión: un preventista solo opera su cartera y un repartidor solo sus cargas.

| Método | Endpoint | Permiso | Descripción |
|---|---|---|---|
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/portal-proveedor/zonas` | `PREVENTA_ADMINISTRAR` | Zonas de venta. |
| `GET` / `PATCH` | `/api/portal-proveedor/cartera` | `PREVENTA_ADMINISTRAR` | Asignar preventista, zona, días de visita y ubicación a clientes. |
| `POST` | `/api/portal-proveedor/cartera/[clienteId]/invitar` | `PREVENTA_ADMINISTRAR` o `PREVENTA_OPERAR` | Invitación a PuntoX para un cliente sin cuenta. |
| `GET` | `/api/portal-proveedor/preventa/panel` | `PREVENTA_ADMINISTRAR` | Métricas por preventista y clientes no visitados. |
| `GET` | `/api/calle/ruta?fecha=` | `PREVENTA_OPERAR` | Clientes a visitar, con pedidos previos de la tienda. |
| `GET` | `/api/calle/clientes/[id]` | `PREVENTA_OPERAR` | Ficha: deuda, límite, último pedido, promociones vigentes. |
| `POST` | `/api/calle/visitas` | `PREVENTA_OPERAR` | Registrar visita y resultado. |
| `POST` | `/api/calle/pedidos` | `PREVENTA_OPERAR` | Tomar pedido (origen `PREVENTISTA`). Valida el monto mínimo del proveedor y reserva stock. |
| `POST` | `/api/calle/pedidos/[id]/venta` | `PREVENTA_OPERAR` + permiso de ventas | Generar la venta y emitir la factura de un pedido de su cartera. |
| `GET` | `/api/calle/cargas/actual` | `REPARTO_OPERAR` | Hoja de carga del día del repartidor. |
| `POST` | `/api/calle/entregas/[pedidoId]` | `REPARTO_OPERAR` | Registrar entrega total, parcial o no entrega. |
| `POST` | `/api/calle/cobros` | `PREVENTA_OPERAR` o `REPARTO_OPERAR` | Registrar cobro y emitir recibo (ingresa a la caja del usuario). |

La apertura, el cierre y la rendición de caja usan los endpoints de caja existentes.

**Autoventa** (§5.8):

| Método | Endpoint | Permiso | Descripción |
|---|---|---|---|
| `GET` / `POST` | `/api/portal-proveedor/camiones/cargas` | `AUTOVENTA_ADMINISTRAR` | Carga sugerida de un camión y envío de la carga (transferencia `CARGA_VEHICULO`). |
| `GET` / `PATCH` | `/api/portal-proveedor/camiones/cierres` | `AUTOVENTA_ADMINISTRAR` | Cierres con su conciliación; aceptar la rendición. |
| `GET` | `/api/calle/camion` | `AUTOVENTA_OPERAR` | Carga del día y stock actual del camión del vendedor. |
| `POST` | `/api/calle/camion/recibir` | `AUTOVENTA_OPERAR` | Confirmar la carga recibida, con diferencias. |
| `POST` | `/api/calle/ventas` | `AUTOVENTA_OPERAR` | Venta desde el camión con `crearVenta()` (cuenta corriente solo dentro del crédito y sin deuda vencida). |
| `POST` | `/api/calle/cambios` | `AUTOVENTA_OPERAR` | Cambio en el momento: nota de crédito por lo retirado y venta por lo entregado. |
| `POST` | `/api/calle/camion/cierre` | `AUTOVENTA_OPERAR` | Conteo de lo que vuelve, conciliación, descarga al depósito y bajas de lo no vendible. |

**Núcleo compartido**: `GET` / `POST` / `PATCH` `/api/sucursales/transferencias` (`sucursales:get` / `sucursales:set`): crear, enviar, recibir y anular transferencias de stock.

---

## 11. Decisiones

### 11.1 Resueltas

| # | Pregunta | Decisión |
|---|---|---|
| D1 | ¿Un comercio puede ser tienda y proveedor a la vez? | **No.** El tipo se elige al alta. El proveedor tiene las funciones de una tienda, incluida la venta al público. |
| D2 | ¿Qué plan usa el proveedor? | **Plan Proveedor** nuevo y único, con todo lo del Plan Pro de las tiendas más los módulos de proveedor. |
| D3 | ¿La toma de pedidos funciona sin señal? | **Primera fase online**; después, cola local y sincronización. La preventa se implementa al final y es opcional. |
| D4 | ¿Quién verifica a un proveedor? | **El superadmin.** Sin verificar, el proveedor opera pero no aparece en el directorio. |
| D5 | ¿La recepción en la tienda es obligatoria? | **Sí, la tienda confirma la entrega.** El stock del proveedor se descuenta al emitir la factura de venta, como en una tienda; la entrega es un dato más del pedido. |
| D6 | ¿Cuándo se emite la factura electrónica? | **Al realizar la venta**, como en una tienda. La entrega es posterior. |
| D7 | ¿Cuándo se compromete y cuándo se descuenta el stock? | **Esquema mixto**: los pedidos de clientes aprobados que cumplen sus condiciones reservan al enviarse; los que necesitan revisión reservan cuando el proveedor los acepta (§3.3). El stock real **se descuenta al emitir la factura**, no al entregar. |
| N1 | ¿La reserva de un pedido vence si nadie lo factura? | **Sí.** Vence a los días configurados por el proveedor (por defecto 3), con aviso 24 h antes. Al vencer se libera la reserva pero el pedido no se cancela. |
| D8 | ¿Se reutiliza el código de las tiendas o se arma una aplicación aparte para proveedores? | **Se reutiliza**, con las reglas de §2.5: núcleo sin ramas por tipo de comercio, módulos del proveedor en carpetas propias y extracción previa de `crearVenta()` y `crearCompra()` (Fase 0). El inventario de pantallas está en §2.6. |
| D9 | ¿Un proveedor puede comprarle a otro proveedor en el Marketplace? | **No.** Solo las tiendas compran a proveedores. Un proveedor registra lo que compra a sus propios proveedores con `/proveedores` y `/compras`, como hoy. |
| D10 | ¿Un pedido por debajo del monto mínimo puede enviarse (con recargo o con una excepción)? | **No.** Un pedido que no llega al mínimo del proveedor no se envía, sin recargo ni excepciones, cualquiera sea su origen. |
| D11 | ¿El monto mínimo puede variar por tienda o por zona? | **No.** Cada proveedor tiene un único monto mínimo, igual para todas las tiendas. |
| D12 | ¿Cómo se maneja que el proveedor venda por bulto y la tienda cuente unidades? | **Unidad de venta en la publicación** (`UnidadesPorBulto`) y **factor de conversión** en la asociación de artículos de la tienda, que se aplica al confirmar la recepción (§3.1, §3.6). |
| D13 | ¿Se controla solo el límite de crédito? | **No: también la deuda vencida.** Plazo de pago por cliente (núcleo) y motivo `DEUDA_VENCIDA` con tolerancia configurable por el proveedor (§3.8). |
| D14 | ¿Se cubren devoluciones después de la entrega? | **Sí.** Solicitud con motivo, aprobación del proveedor, retiro en el próximo reparto y resolución con nota de crédito o cambio (§3.9). |
| D15 | ¿Cómo se anuncian los aumentos? | **Cambios de precio con fecha de vigencia** (núcleo), aplicados por una tarea diaria, con comunicado `CAMBIO_PRECIO` opcional y aviso en el carrito (§3.10). |
| D16 | ¿La fecha de entrega depende del módulo de preventa? | **No.** Zonas de reparto y horario de corte son del núcleo; la preventa las reutiliza (§3.2.2). |
| D17 | ¿Percepciones e impuestos internos en el primer lanzamiento? | **Sí** (decisión del 02/12/2026). Son del núcleo: regímenes de percepción, alícuota por cliente (padrón o manual), impuestos internos por artículo y `Tributos` en la factura electrónica (§3.11). |
| D19 (ex N3) | ¿La venta al público del proveedor puede usar stock reservado? | **No.** El POS y cualquier venta directa venden solo el **disponible** (`Stock − CantidadReservada`), sin excepción por permiso ni por stock negativo. El stock reservado vuelve a estar a la venta cuando se libera: la tienda cancela el pedido, el proveedor lo rechaza, la reserva vence o se factura menos de lo reservado (§3.3). |
| D20 (ex N4) | ¿El módulo de preventa va incluido en el Plan Proveedor o es un adicional? | **Incluido** en el Plan Proveedor, sin costo adicional. El proveedor lo activa si lo usa (`PerfilProveedor.ModuloPreventaActivo`). |
| D21 | ¿Se incluye la autoventa (venta desde el camión)? | **Sí, en la etapa 4**, dentro del módulo de calle. El camión es una sucursal de tipo `VEHICULO` y el stock se mueve con transferencias (§5.8). |
| D22 | En la calle, ¿qué pasa si el cliente superó su crédito o tiene deuda vencida? | **Solo de contado.** No hay pedido en revisión ni autorización a distancia. |
| D23 | ¿Cómo se entrega el ticket en la calle? | **Las dos cosas**: impresora térmica Bluetooth y envío por WhatsApp. |
| D24 (ex N2) | ¿Cómo se corrigen las diferencias en la entrega (faltante, rotura, rechazo)? | **Nota de crédito por la diferencia**, desde el módulo existente: devuelve stock y ajusta la cuenta corriente. Cada renglón guarda el **código de motivo** para el reporte de devoluciones (§3.9). |
| D18 | ¿Cómo se lanza? | **Por etapas** (§13): primero la distribuidora con sus propios clientes (vínculo por invitación, sin directorio), después entrega y recepción, después el Marketplace abierto y al final el módulo de calle. |

### 11.2 Abiertas

No quedan decisiones abiertas. N2, N3 y N4 se resolvieron el 02/12/2026 (D24, D19 y D20).

---

## 12. Criterios de Aceptación (BDD / Gherkin)

```gherkin
Feature: Publicación de artículos
  Scenario: El proveedor publica un artículo solo para clientes
    Given que soy administrador del proveedor verificado "Distribuidora Norte"
    And tengo el artículo "Yerba 1kg" con stock en el depósito de pedidos
    When lo publico con visibilidad "SOLO_CLIENTES" y MOQ 10
    Then una tienda con vínculo APROBADO lo ve en el Marketplace con el precio de su lista
    And una tienda que solo sigue al proveedor no lo ve
    And ninguna tienda ve el precio de costo ni el stock por depósito

  Scenario: Proveedor sin verificar
    Given que "Distribuidora Nueva" todavía no fue verificada por el superadmin
    Then no aparece en el directorio del Marketplace
    And sus clientes aprobados sí ven sus publicaciones

Feature: Monto mínimo de compra
  Scenario: La tienda no llega al mínimo
    Given que "Distribuidora Norte" tiene un monto mínimo general de $100.000
    And el carrito de "Kiosco Central" con ese proveedor suma $76.500
    Then el carrito muestra "Te faltan $23.500 para llegar al mínimo de $100.000"
    And el botón "Enviar pedido" está deshabilitado

  Scenario: El backend rechaza un pedido por debajo del mínimo
    Given que el monto mínimo es $100.000
    When llega un pedido cuyo total recalculado con los precios vigentes es $95.000
    Then el backend lo rechaza con el código "MONTO_MINIMO_NO_ALCANZADO" y un faltante de $5.000
    And no se reserva stock

  Scenario: El mínimo es el mismo para todas las tiendas
    Given que "Distribuidora Norte" tiene un monto mínimo de $100.000
    When "Kiosco Central" y "Almacén Sur" envían pedidos de $120.000
    Then los dos pedidos se aceptan y guardan $100.000 como mínimo aplicado

  Scenario: Un pedido interno tampoco puede quedar por debajo del mínimo
    Given que "Distribuidora Norte" tiene un monto mínimo de $100.000
    When un empleado del proveedor intenta cargar un pedido INTERNO de $40.000
    Then el backend lo rechaza con el código "MONTO_MINIMO_NO_ALCANZADO"

  Scenario: El proveedor factura menos por falta de stock
    Given un pedido de $100.000 que cumplía el mínimo
    When el vendedor factura $85.000 porque faltó mercadería
    Then la venta se emite igual
    And el pedido no se rechaza por el monto mínimo

Feature: Reserva de stock
  Scenario: El pedido de un cliente aprobado compromete stock
    Given que "Yerba 1kg" tiene stock 100 y nada reservado
    And "Kiosco Central" es cliente aprobado con crédito disponible suficiente
    When "Kiosco Central" envía un pedido de 30
    Then el pedido queda PENDIENTE
    And el stock físico sigue en 100 y el reservado pasa a 30
    And las demás tiendas ven 70 disponibles

  Scenario: El pedido de una tienda sin vínculo queda en revisión
    Given que "Almacén Sur" no es cliente de "Distribuidora Norte"
    When envía un pedido de 30 "Yerba 1kg" del catálogo público
    Then el pedido queda EN_REVISION con motivo "SIN_VINCULO"
    And el reservado no cambia

  Scenario: Un pedido que supera el crédito queda en revisión
    Given que "Kiosco Central" tiene límite $500.000 y debe $480.000
    When envía un pedido de $50.000 en cuenta corriente
    Then el pedido queda EN_REVISION con motivo "SUPERA_CREDITO"
    And el reservado no cambia

  Scenario: El proveedor acepta un pedido en revisión
    Given un pedido EN_REVISION de 30 unidades con 70 disponibles
    When el proveedor lo acepta
    Then el pedido queda PENDIENTE y el reservado sube 30

  Scenario: La reserva vence
    Given que el proveedor configuró 3 días de vigencia de la reserva
    And un pedido PENDIENTE reservó 30 unidades hace 3 días y no se facturó
    When corre la tarea de vencimiento de reservas
    Then el reservado baja 30
    And el pedido sigue PENDIENTE marcado "Reserva vencida"
    And la tienda y el proveedor reciben una notificación
    When la tarea corre otra vez
    Then el reservado no vuelve a bajar

  Scenario: Dos tiendas piden el último stock a la vez
    Given que "Yerba 1kg" tiene 50 disponibles
    When "Kiosco Central" y "Almacén Sur" envían pedidos de 40 al mismo tiempo
    Then solo uno de los pedidos reserva las 40 unidades
    And el otro recibe un aviso con las 10 que quedan disponibles

  Scenario: La tienda cancela un pedido pendiente
    Given un pedido PENDIENTE que reserva 30 unidades
    When la tienda lo cancela
    Then el reservado baja 30 y el pedido queda CANCELADO

Feature: Venta del pedido
  Scenario: Generar la venta descuenta el stock real
    Given un pedido PENDIENTE de 30 "Yerba 1kg" con stock 100 y reservado 30
    When el vendedor genera la venta y emite la factura electrónica
    Then el stock físico pasa a 70 y el reservado a 0
    And el pedido queda FACTURADO con la factura asociada y una fecha estimada de entrega
    And la tienda recibe la notificación "Pedido facturado"

  Scenario: Venta con faltante
    Given un pedido PENDIENTE de 30 unidades
    When el vendedor factura solo 25 porque hay mercadería dañada
    Then se descuentan 25 del stock y se liberan las 5 restantes de la reserva
    And la tienda ve la diferencia en el detalle del pedido

Feature: Entregas
  Scenario: Armar la carga del vehículo
    Given tres pedidos FACTURADO con 10, 20 y 5 unidades de "Yerba 1kg"
    When armo una hoja de carga con los tres
    Then la hoja indica 35 unidades de "Yerba 1kg" para cargar
    And lista las tres paradas con dirección, teléfono y factura
    And los tres pedidos quedan EN_REPARTO

  Scenario: Entrega parcial
    Given un pedido EN_REPARTO facturado por 10 unidades en cuenta corriente
    When marco 8 entregadas y 2 rechazadas por "producto dañado"
    Then el pedido queda ENTREGADO_PARCIAL
    And se emite una nota de crédito por 2 unidades que devuelve el stock y ajusta la cuenta corriente

  Scenario: La tienda confirma la recepción
    Given un pedido ENTREGADO a una tienda con cuenta en PuntoX
    When la tienda confirma la recepción
    Then se crea una compra en su tenant asociada a su Proveedor vinculado
    And el stock de su sucursal de entrega sube por lo recibido
    And los artículos nuevos le piden asociarse o crearse antes de impactar el stock

  Scenario: El stock de la tienda no cambia sin su confirmación
    Given un pedido ENTREGADO que la tienda todavía no confirmó
    Then el stock de la tienda no cambió
    And a las 48 h recibe un recordatorio

Feature: Seguir a un proveedor
  Scenario: La tienda sigue a un proveedor y recibe una promoción
    Given que la tienda "Kiosco Central" sigue a "Distribuidora Norte"
    And no es cliente aprobado
    When el proveedor envía un comunicado PROMOCION a "Todos los seguidores"
    Then "Kiosco Central" recibe una notificación con el enlace a la promoción
    And seguir no le dio acceso al catálogo SOLO_CLIENTES

  Scenario: La tienda silencia un tipo de comunicado
    Given que "Kiosco Central" silenció CAMBIO_PRECIO de "Distribuidora Norte"
    When el proveedor envía un comunicado CAMBIO_PRECIO
    Then "Kiosco Central" no recibe la notificación
    And el comunicado no la cuenta como alcanzada

  Scenario: Límite diario de comunicados
    Given que el proveedor ya envió 3 comunicados manuales hoy
    When intenta enviar un cuarto
    Then el backend rechaza el envío y le ofrece programarlo para mañana

Feature: Preventa (módulo opcional)
  Scenario: El preventista toma un pedido a una tienda que no usa PuntoX
    Given que el módulo de preventa está activo
    And "Almacén Don Pepe" está en mi cartera sin cuenta en PuntoX
    When registro la visita con resultado CON_PEDIDO y cargo el pedido
    Then se crea un PedidoB2B PENDIENTE con origen PREVENTISTA que reserva stock
    And el pedido queda asociado al cliente del proveedor sin TiendaTenantId

  Scenario: El preventista no ve clientes de otra cartera
    Given que soy preventista de la zona "Centro"
    When consulto la ficha de un cliente asignado a otro preventista
    Then el backend retorna 403 Forbidden

  Scenario: Cobro en la calle y rendición
    Given que abrí mi caja de calle
    And la tienda "Almacén Don Pepe" debe $150.000
    When registro un cobro de $100.000 en efectivo
    Then la deuda de la tienda pasa a $50.000
    And mi caja suma $100.000 de entrada en efectivo
    When cierro la caja declarando $98.000
    Then queda un descuadre de $2.000 pendiente de control

  Scenario: Invitación a PuntoX
    Given que "Almacén Don Pepe" es cliente sin cuenta en PuntoX
    When se registra en PuntoX con el link de invitación del proveedor
    Then su vínculo comercial queda APROBADO y asociado al cliente existente
    And ve en "Mis pedidos" los pedidos que le tomó el preventista

  Scenario: Proveedor sin el módulo
    Given que el módulo de preventa no está activo
    Then el menú no muestra Preventa y los endpoints de /api/calle responden 403

Feature: Autoventa (módulo opcional)
  Scenario: Carga del camión
    Given que el depósito tiene 200 "Gaseosa 500 ml" y el camión "Camión 1" no tiene stock
    When la administración envía una carga de 60 al camión
    And el vendedor confirma que recibió 60
    Then el depósito queda con 140 y el camión con 60

  Scenario: Venta en la calle descuenta el stock del camión
    Given que "Camión 1" tiene 60 "Gaseosa 500 ml" y el vendedor abrió su caja de calle
    When le vende 12 a "Almacén Don Pepe" de contado con factura
    Then el camión queda con 48 y el depósito no cambia
    And la venta suma a la caja de calle del vendedor
    And el ticket se puede imprimir por Bluetooth o enviar por WhatsApp

  Scenario: No se vende más de lo que lleva el camión
    Given que "Camión 1" tiene 5 "Gaseosa 500 ml"
    When el vendedor intenta venderle 6 a un cliente
    Then el backend lo rechaza aunque el artículo permita stock negativo

  Scenario: Cliente con deuda vencida en la calle
    Given que "Almacén Don Pepe" tiene deuda vencida
    When el vendedor intenta venderle en cuenta corriente
    Then solo puede cobrarle de contado

  Scenario: Cierre con faltante
    Given que el camión recibió 60, vendió 48 y entregó 2 en cambios
    When el vendedor cuenta 9 al volver
    Then el cierre muestra un faltante de 1
    And las 9 vuelven al depósito con una transferencia de descarga
    And la administración acepta la rendición de la caja y del camión

Feature: Unidad de venta y conversión en la recepción
  Scenario: El proveedor vende por caja y la tienda recibe unidades
    Given que "Gaseosa 500 ml" está publicada como "Caja x 12" a $12.000 la caja
    And "Kiosco Central" pidió 3 cajas y el proveedor las facturó
    When la tienda confirma la recepción con el factor sugerido 12
    Then el stock de la tienda sube 36 unidades
    And el costo unitario de la tienda queda en $1.000
    And la próxima recepción de ese artículo usa el mismo factor sin preguntar

Feature: Fecha de entrega
  Scenario: Pedido antes del corte
    Given que la zona "Centro" tiene reparto martes y viernes y el corte es a las 18 h
    And hoy es jueves a las 11 h
    When "Kiosco Central" (en "Centro") arma un pedido
    Then el carrito muestra "Te llega el viernes"

  Scenario: Pedido después del corte
    Given la misma zona y hoy jueves a las 19 h
    Then el carrito muestra la entrega del martes siguiente

Feature: Deuda vencida
  Scenario: Cliente dentro del límite pero con facturas vencidas
    Given que "Kiosco Central" tiene límite $500.000, debe $85.000 y esa deuda venció hace 12 días
    And la tolerancia del proveedor es 7 días
    When envía un pedido de $50.000 en cuenta corriente
    Then el pedido queda EN_REVISION con motivo "DEUDA_VENCIDA"
    And el proveedor ve "Debe $85.000 vencidos hace 12 días"

Feature: Devoluciones y cambios
  Scenario: La tienda devuelve mercadería vencida
    Given un pedido recibido con 24 "Yogur 1 l"
    When la tienda solicita devolver 6 con motivo "VENCIDO" y resolución "NOTA_DE_CREDITO"
    And el proveedor la aprueba
    Then la devolución aparece como retiro en la próxima hoja de carga de la zona
    When el repartidor la marca retirada
    Then se emite una nota de crédito por 6 unidades sobre la factura de origen
    And la deuda de la tienda con el proveedor baja en ese importe
    And las 6 unidades se dan de baja como no vendibles en el depósito

  Scenario: No se puede devolver más de lo facturado
    Given que a "Kiosco Central" se le facturaron 24 "Yogur 1 l"
    When solicita devolver 30
    Then el backend rechaza la solicitud

Feature: Cambio de precio programado
  Scenario: El aumento se aplica en la fecha y respeta los pedidos anteriores
    Given que el proveedor programa "Yerba 1kg" a $4.500 vigente desde el lunes
    And el viernes "Kiosco Central" envía un pedido con la yerba a $4.000
    When el lunes a las 00:00 corre la tarea de precios programados
    Then el precio de lista de la yerba pasa a $4.500
    And el pedido del viernes conserva $4.000
    And si la tarea corre otra vez, no cambia nada

Feature: Percepciones e impuestos internos
  Scenario: Percepción de IIBB a un cliente del padrón
    Given que el proveedor es agente de percepción de IIBB de ARBA
    And "Kiosco Central" figura en el padrón con alícuota 3%
    When se factura una venta con neto gravado $100.000
    Then la factura suma una percepción de IIBB de $3.000
    And se informa a ARCA en Tributos e ImpTrib
    And la cuenta corriente del cliente se debita con el total, percepción incluida

  Scenario: La tienda registra la percepción sufrida
    Given que esa factura llega a "Kiosco Central" por el Marketplace
    When confirma la recepción
    Then su compra registra la percepción sufrida de $3.000
    And el costo de la mercadería no incluye la percepción

  Scenario: El monto mínimo no cuenta las percepciones
    Given un monto mínimo de $100.000
    When un carrito suma $99.000 más $3.000 de percepción estimada
    Then el botón "Enviar pedido" sigue deshabilitado

Feature: Vínculo por invitación
  Scenario: La tienda acepta la invitación de su proveedor
    Given que "Almacén Don Pepe" es cliente de "Distribuidora Norte" con 6 meses de historial
    And el proveedor le envía una invitación por WhatsApp
    When la tienda se registra en PuntoX con ese link y su CUIT coincide
    Then el vínculo queda APROBADO y asociado al cliente existente
    And ve el catálogo SOLO_CLIENTES con su lista de precios
    And la invitación no se puede volver a usar

Feature: Aislamiento entre tenants
  Scenario: Un proveedor no accede a datos de otro
    Given que estoy autenticado en "Distribuidora Norte"
    When intento consultar pedidos o clientes de "Distribuidora Sur"
    Then el backend retorna 403 Forbidden

  Scenario: Un proveedor no ve datos internos de la tienda
    Given que "Kiosco Central" es cliente aprobado de "Distribuidora Norte"
    When el proveedor consulta la tienda
    Then solo ve los datos del vínculo y sus propios pedidos, no el stock ni las ventas de la tienda
```

---

## 13. Plan de Implementación por Etapas

Se lanza **por etapas** (D18): cada etapa deja algo usable por distribuidoras reales y se prueba antes de pasar a la siguiente. Las fases de la versión anterior se reparten entre las etapas; cada tarea conserva su contenido.

| Etapa | Qué se puede hacer al terminarla |
|---|---|
| **0. Preparación** | Nada visible: el núcleo queda listo para el proveedor. |
| **1. La distribuidora con sus clientes** | El proveedor invita a sus clientes, publica para ellos, recibe pedidos que reservan stock y los factura en un clic, con percepciones y plazo de pago. |
| **2. Entrega y recepción** | Fecha de entrega por zona, hoja de carga, entregas, confirmación de la tienda (con conversión de bultos) y devoluciones. La tienda deja de cargar la compra a mano. |
| **3. Marketplace abierto** | Directorio de proveedores verificados, catálogo público, seguir, comunicados, promociones y precios programados. Suma tiendas nuevas. |
| **4. Módulo de calle** (opcional) | Preventa, autoventa desde el camión, reparto desde el teléfono, caja de calle y trabajo sin señal. |

### Etapa 0 — Preparación

- [x] **Factura A a monotributistas y condición IVA del receptor con los códigos de ARCA** (RG 5003 y RG 5616), en el núcleo (02/12/2026). Falta probarlo en homologación (ROADMAP).
- [ ] **Fase 0: Código compartido (sin cambios visibles)**
  - [ ] Extraer la orquestación del `POST` de `src/app/api/comprobantes/route.ts` a `crearVenta()` en `src/lib/ventas/`, con sucursal explícita y gancho `alConfirmar`. La ruta queda como una capa fina.
  - [ ] Extraer la orquestación del `POST` de `src/app/api/compras/route.ts` a `crearCompra()` en `src/lib/compras/`.
  - [ ] Verificar que los tests existentes de ambas rutas siguen pasando sin cambios.
  - [ ] Módulo central de módulos por tipo de comercio y su uso en el menú, la protección de rutas y el backend (§2.5).

### Etapa 1 — La distribuidora con sus clientes

- [ ] **Tenant proveedor** (ex Fase 1)
  - [ ] Enum `TipoTenant` y campo `Tenant.Tipo`; elección del tipo al alta y desde el superadmin.
  - [ ] Plan Proveedor en `PlanSaaS`.
  - [ ] `PerfilProveedor`, pantalla `/portal-proveedor/perfil` y depósito de pedidos.
  - [ ] Menú con los módulos de proveedor y permisos nuevos (módulos de `PERMISSION_DEFINITIONS`, §7.1).
- [ ] **Percepciones e impuestos internos** (§3.11, núcleo compartido, D17)
  - [ ] `RegimenPercepcion`, `AlicuotaPercepcionCliente`, impuestos internos en `Articulo`, `TributoComprobante` y `Comprobante.ImporteTributos` (migración).
  - [ ] Configuración en `/configuracion/fiscal`, importación del padrón y alícuota en la ficha del cliente.
  - [ ] Cálculo en `crearVenta()`, `Tributos` e `ImpTrib` en la factura electrónica, ticket y detalle; réplica proporcional en notas de crédito y débito.
  - [ ] Percepciones sufridas en las compras; reporte de percepciones practicadas.
  - [ ] Validación de reglas con un contador y prueba en homologación de ARCA.
- [ ] **Plazo de pago y deuda vencida** (§3.8, núcleo compartido)
  - [ ] `Persona_Cliente.DiasPlazoPago` y `Comprobante.FechaVencimientoPago`; deuda vencida en la ficha del cliente, en cuentas corrientes y en el resumen diario.
- [ ] **Publicaciones para clientes** (ex Fase 2, sin directorio)
  - [ ] `PublicacionArticulo` (con `NombreUnidadVenta` y `UnidadesPorBulto`, §3.1) y schemas Zod en `src/lib/validations/marketplace.schema.ts`.
  - [ ] `ArticuloStock.CantidadReservada` y stock disponible en artículos, POS y Marketplace.
  - [ ] Pantalla de publicaciones con acciones masivas. Visibilidad `SOLO_CLIENTES` y `PAUSADA` (`PUBLICA` llega en la etapa 3).
  - [ ] `/compras/marketplace`: página del proveedor y catálogo **solo de los proveedores vinculados**, con las reglas de §8.3.
- [ ] **Vínculos por invitación** (ex Fase 3, parte de vínculos; §4.1)
  - [ ] `VinculoComercial` (con `CondicionesPago` y `Origen`), `InvitacionVinculo` y `Proveedor.ProveedorTenantId`.
  - [ ] Invitar desde la ficha del cliente (link por WhatsApp o email); aceptar en `/compras/marketplace/vincular/[token]` o al dar de alta el comercio.
  - [ ] Búsqueda de proveedor por CUIT y solicitud de vínculo; bandeja de solicitudes con aprobación asociando o creando el cliente.
- [ ] **Pedidos y venta** (ex Fase 4)
  - [ ] `PedidoB2B` y `DetallePedidoB2B` (con la unidad de venta en el snapshot).
  - [ ] Carrito por proveedor con MOQ, múltiplos y condición de pago.
  - [ ] Monto mínimo único del proveedor (sin percepciones): barra de avance y sugerencias en el carrito, validación en el backend con el total recalculado para todos los orígenes de pedido.
  - [ ] Esquema mixto: reserva atómica para clientes aprobados, `EN_REVISION` con motivo para el resto (incluido `DEUDA_VENCIDA`), aceptar y rechazar.
  - [ ] Vencimiento de reservas: configuración en el perfil, aviso 24 h antes, tarea `/api/cron/reservas-b2b` y "volver a reservar".
  - [ ] Bandeja de pedidos y pedidos `INTERNO`.
  - [ ] "Generar venta" con `crearVenta()`: factura electrónica o no (con la letra y los tributos que correspondan), descuento de stock y liberación de la reserva en la misma transacción.
- [ ] **Tests de la etapa**
  - [ ] Vitest: aislamiento entre tenants (incluidas las tablas de dos tenants), invitaciones (token de un uso, CUIT distinto), visibilidad `SOLO_CLIENTES`, reserva concurrente, pedidos en revisión (crédito y deuda vencida), vencimiento idempotente, venta desde pedido, precios por lista, percepciones (padrón, mínimo, sin padrón) y `Tributos` enviados a ARCA.
  - [ ] Tests del núcleo (ventas, stock, caja, cuentas corrientes) también con un tenant proveedor; acceso cruzado tienda ↔ portal del proveedor.
  - [ ] Playwright: invitación → pedido → venta con percepción.

### Etapa 2 — Entrega, recepción y devoluciones

- [ ] **Fecha de entrega** (§3.2.2)
  - [ ] `ZonaReparto`, horario de corte y días de preparación en `/portal-proveedor/reparto`.
  - [ ] Cálculo de la fecha estimada y aviso en el carrito antes de enviar.
- [ ] **Entregas y recepción** (ex Fase 5)
  - [ ] Pantalla de entregas filtrada por zona, hoja de carga con total por artículo y paradas, impresión.
  - [ ] Marcar entregado, parcial (con nota de crédito) y no entregado.
  - [ ] Confirmación de la tienda con diferencias, `AsociacionArticuloProveedor` con **factor de conversión**, compra (con percepciones sufridas), stock y cuenta corriente con el proveedor.
  - [ ] Recordatorio de recepciones sin confirmar.
- [ ] **Devoluciones y cambios** (§3.9)
  - [ ] `SolicitudDevolucion` y detalle; solicitud desde la tienda y desde el proveedor.
  - [ ] Bandeja del proveedor, retiro en la hoja de carga, resolución con nota de crédito o cambio, baja de lo no vendible.
  - [ ] Reporte de devoluciones por artículo, cliente, zona y motivo.
- [ ] **Tests de la etapa**
  - [ ] Vitest: fecha de entrega (corte, zona, fuera de zona), conversión de unidades y costo, entrega parcial, devolución con límite de lo facturado.
  - [ ] Playwright: ciclo completo publicación → pedido → venta → carga → entrega → recepción → devolución.

### Etapa 3 — Marketplace abierto

- [ ] **Directorio y verificación** (ex Fases 1 y 2)
  - [ ] Verificación desde la ficha del tenant en el superadmin.
  - [ ] Visibilidad `PUBLICA`; directorio de verificados con zonas de reparto como cobertura; catálogo general.
- [ ] **Seguir y comunicados** (ex Fase 3)
  - [ ] `SeguimientoProveedor`.
  - [ ] `ComunicadoProveedor` con audiencias, programación, límite diario y agrupación de automáticos.
  - [ ] Envío por lotes a `Notificacion`, "Novedades de proveedores" y preferencias de silencio.
  - [ ] `PromocionProveedor` y su aplicación en el carrito.
- [ ] **Precios con fecha de vigencia** (§3.10, núcleo compartido)
  - [ ] `CambioPrecioProgramado` y detalle; "programar" en `/productos/actualizar-precios` y `/productos/precios-programados`.
  - [ ] Tarea `/api/cron/precios-programados` (00:00 Argentina, idempotente), comunicado `CAMBIO_PRECIO` y aviso en el carrito.
- [ ] **Tests de la etapa**
  - [ ] Vitest: visibilidad pública y de proveedores sin verificar, audiencia y silencios de comunicados, promociones en el carrito, precios programados (aplicación, cancelación, pedidos anteriores).

### Etapa 4 — Módulo de calle (opcional)

- [ ] **Preventa online** (ex Fase 7)
  - [ ] Activación por proveedor, perfiles "Preventista" y "Repartidor".
  - [ ] `CarteraCliente`, `ZonaVenta` (con su `ZonaReparto`) y asignación de cartera.
  - [ ] Vista móvil `/calle`: ruta del día, ficha del cliente, visitas, pedidos, venta y **devoluciones** desde la calle.
  - [ ] Repartidor: hoja de carga, entregas y retiros desde el teléfono.
  - [ ] Caja de calle, cobros con recibo y rendición.
  - [ ] Invitación a PuntoX (mecanismo de §4.1), comunicado `VISITA` y panel de preventa.
  - [ ] Tests Vitest y Playwright del día de un preventista.
- [ ] **Autoventa** (§5.8, D21–D23)
  - [ ] Transferencias de stock entre sucursales (núcleo compartido): `TransferenciaStock`, `/sucursales/transferencias`.
  - [ ] `Sucursal.Tipo` (`VEHICULO`), fuera del límite del plan y del Marketplace; perfil "Autoventa" y asignación del vendedor al camión.
  - [ ] Carga sugerida, envío y confirmación de la carga.
  - [ ] Venta, cobro (cuenta corriente solo dentro del crédito y sin deuda vencida) y cambios desde `/calle`.
  - [ ] Ticket por impresora térmica Bluetooth (Web Bluetooth, ESC/POS) y por WhatsApp.
  - [ ] Cierre con conteo, conciliación, descarga, bajas de lo no vendible y rendición junto con la caja.
  - [ ] Tests Vitest (transferencias atómicas, stock del camión, contado obligatorio, conciliación) y Playwright del día de autoventa.
- [ ] **Preventa y autoventa sin conexión** (ex Fase 8)
  - [ ] Cola local de pedidos, ventas y visitas con sincronización y resolución de stock al sincronizar.
  - [ ] Facturación sin señal con **CAEA** de ARCA e informe de los comprobantes al reconectar.

### Posteriores

- [ ] Envío de la factura y la entrega por link de WhatsApp (§14).
- [ ] Pedido sugerido según stock mínimo.
- [ ] Comisiones de preventistas.
- [ ] Comunicados por email y WhatsApp.
- [ ] Varios depósitos de salida por pedido.
- [ ] Ideas de la investigación del rubro (§14.2).

---

## 14. Ideas a futuro

### 14.1 Enviar la factura y la entrega por WhatsApp (sin cuenta de Meta)
Al emitir la factura de un pedido, el proveedor tiene un botón **Enviar por WhatsApp** que abre WhatsApp (web o teléfono) con el mensaje listo para enviar. No hace falta WhatsApp Business API ni cuenta de Meta: es un link `https://wa.me/<número>?text=<mensaje>`. El proyecto ya usa este patrón en `urlRenovacionWhatsapp` (`src/lib/suscripcion/vencimiento.ts`).

- **Destinatario**: el teléfono de la sucursal de entrega de la tienda (`Sucursal.Telefono`) si usa PuntoX, o el teléfono del cliente (`Persona.Telefono`) si no. Se normaliza a formato internacional (`549…`). Si no hay teléfono, el botón aparece deshabilitado con el motivo.
- **Mensaje sugerido**:
  ```
  Hola Kiosco Central, te enviamos la factura B 0003-00001234 por $185.400
  de tu pedido PED-2026-000123.
  Entrega estimada: jueves 03/12 en Av. San Martín 1234 (Sucursal Centro).
  Ver factura: https://puntox.app/f/9xK2mQ7…
  Distribuidora Norte
  ```
- **Link a la factura**: página pública de solo lectura con la factura y su PDF, accesible por un **token aleatorio no adivinable** (nunca el Id del comprobante). Vence (propuesta: 30 días), se puede revocar y no muestra otros datos del tenant. Modelo propuesto: `EnlaceComprobante` (`Token` único, `ComprobanteId`, `TenantId`, `FechaExpiracion`, `Revocado`, `Accesos`).
- Sirve igual para clientes que no usan PuntoX y, con el módulo de preventa, para que el preventista envíe la factura desde la calle.
- Si se repite el envío (por ejemplo, al cambiar la fecha de entrega), se reutiliza el mismo link.

### 14.2 Ideas de la investigación del rubro
Detalle en [portal-proveedores-investigacion.md](../negocio/portal-proveedores-investigacion.md) (§4).

| Idea | Resumen | Cuándo |
|---|---|---|
| **Autoventa** (G8) | Venta en la ruta desde el camión: el vehículo como depósito, **transferencia de stock** depósito ↔ vehículo y conciliación al cierre. | **Incorporada en §5.8** (D21–D23), etapa 4. |
| **Bonificaciones del rubro** (G9) | Unidades sin cargo ("13 × 12"), escalas por cantidad y descuento por pronto pago en `PromocionProveedor`. | Después de la etapa 3. |
| **Cobros en la calle** (G10) | Echeq, transferencia y QR con referencia; a futuro, QR de Mercado Pago vinculado a la hoja de carga. | Etapa 4. |
| **COT** (G11) | Registrar el Código de Operación de Traslado (ARBA / AGIP) en la hoja de carga; integración con ARBA después. | Después de la etapa 2. |
| **CAEA** (G12) | Facturar sin señal con código anticipado de ARCA e informar lo emitido después. | **Incorporada en la etapa 4** ("Preventa y autoventa sin conexión"). |
| **Catálogo por link** (G13) | Página pública del proveedor con carrito simple para tiendas sin cuenta; entra como pedido en revisión o solicitud de alta. | Después de la etapa 3. |
| **Comisión por venta** (G14) | Plan de entrada con comisión sobre los pedidos del Marketplace, como alternativa al abono fijo. | A evaluar con datos de las primeras etapas. |
