# Módulo: preventa (zonas, cartera y ruta)

Spec [SPEC-CALLE-001](../../Specs/portal-proveedores/preventa-cartera/spec.md) · [plan](../../Specs/portal-proveedores/preventa-cartera/plan.md) · [tareas](../../Specs/portal-proveedores/preventa-cartera/task.md)

> **Estado (28/12/2026):** implementado y cerrado. Migración `20261228210000_preventa_cartera` aplicada en la base de prueba el 28/12/2026.

Módulo opcional de los proveedores, incluido en el plan. Organiza a los clientes por zona, preventista y día de visita. La pantalla para trabajar en la calle es de la spec 19.

## 1. Reglas de negocio

- **Prender y apagar:** en Perfil comercial. Prenderlo suma el menú Preventa y crea los roles Preventista y Repartidor. Apagarlo oculta todo y no borra nada. Apagado, la API responde 403 también al administrador.
- **Roles predefinidos:** nacen solo con los permisos de su módulo y se editan como cualquiera. Si el comercio ya tiene un rol "Preventista", el nuevo se llama "Preventista (PuntoX)". Volver a prender no los duplica ni pisa los cambios.
- **Preventista** es un usuario activo, sin bloqueo, con `calle_preventa:get` en un rol de tipo empleado. Un administrador que sale a vender necesita también ese rol.
- **Acceso al depósito:** el preventista necesita la sucursal del depósito de pedidos. Se da con un clic y puede tardar hasta 30 segundos en notarse.
- **Zona de venta:** nombre, días de visita, preventista propuesto y, si se quiere, la zona de reparto. Una zona con clientes se desactiva, no se borra.
- **El preventista y los días se guardan en cada cliente.** Cambiar la zona no los toca: al guardar pregunta si pasarlos, y avisa cuántos clientes tienen días propios.
- **Frecuencia:** cada 1, 2 o 4 semanas, contadas por semana de lunes a domingo desde la fecha de referencia.
- **Orden de la ruta:** un solo lugar por cliente, que vale para todos sus días. Los clientes sin lugar van al final, por dirección. Al cambiar de preventista se pierde el lugar, salvo que pase la zona entera.
- **Quitar de la cartera** borra zona, preventista, días, ubicación, horario y observaciones de visita. El cliente, su cuenta y sus ventas no se tocan.
- **Panel:** lo vendido es neto (con notas de crédito y débito) y se asigna al preventista que el cliente tiene hoy.

## 2. Datos (Prisma)

- `ZonaVenta` y `CarteraCliente` (un registro por cliente; se borra con él).
- `PerfilProveedor.ModuloPreventaActivo` y `Perfiles.Clave`, que marca los roles predefinidos.

## 3. Permisos

`preventa` (administración), `calle_preventa` y `calle_reparto`, con los tres niveles de siempre. Solo existen para un proveedor con el módulo prendido. Rutas en [API.md](../API.md).

## 4. Pantallas

Menú **Preventa** (`/portal-proveedor/preventa`): Panel, Cartera, Ruta del día, Zonas de venta y Preventistas. En Cartera, "Seleccionar los N" marca todos los resultados de la búsqueda, hasta 2.000.

## 5. Mapa y direcciones

- **Mapa:** MapLibre (`src/components/mapa/`) con las calles de OpenFreeMap, gratis y sin clave ni garantía. Se descarga solo donde se usa. Los clientes no viajan al servicio: los puntos se dibujan en el navegador. Los créditos de OpenStreetMap son obligatorios.
- **Cambiar de servicio:** variable opcional `NEXT_PUBLIC_MAPA_ESTILO_URL`, con la dirección de un estilo de MapLibre. Se lee al compilar.
- **Buscar por dirección:** Georef (`apis.datos.gob.ar`), desde el servidor. Le llegan solo la dirección, la localidad y la provincia. Propone; la persona elige.
- **Dónde se abre:** sin ubicación cargada, en la localidad del proveedor (Configuración o, si no, la del depósito de pedidos). Si falta o Georef no responde, en Argentina.
- **Worker del mapa:** lo sirve PuntoX; `MapaInterno.tsx` le dice a MapLibre dónde está (`setWorkerUrl`). Sin eso el mapa no carga.
- **Pedidos a otros sitios:** `sessionProvider` agrega `x-sucursal-id` solo a los pedidos a PuntoX (`vaAlMismoOrigen()`). Antes iba a todos, y OpenFreeMap los rechazaba.
- **Si no responden**, la pantalla lo avisa y se puede guardar igual.

## 6. Código

- **Módulo activo:** `src/lib/preventa/modulo.ts` (`exigirModuloPreventa`, sin caché) y `modulosActivos()` de `src/lib/tenant/modulos.ts` para el menú y los roles.
- **Reglas puras:** `ruta.ts` (qué clientes tocan un día) y `ubicacion.ts` (leer un link), en `src/lib/preventa/`.
- **Quién es preventista:** `preventistasDelComercio()`, único lector.
- **Ventas por cliente:** `ventasPorCliente()` de `src/lib/analiticas/ventas.ts`.
- **Pantallas:** `src/components/portal-proveedor/preventa/`.

## 7. Pruebas

Unitarios junto al código y la fase E2E 18 (`e2e/journey/18-preventa.spec.ts`). Tiempos en la base de prueba desde una PC, con ~65 ms por consulta: cartera 1,35 s, ruta 1,2 s, panel 2,2 s. Sin medir con 2.000 clientes.
