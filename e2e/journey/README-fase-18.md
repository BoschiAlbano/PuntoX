# FASE 18 — Módulo de preventa (SPEC-CALLE-001 a SPEC-CALLE-004)

## Objetivo

Recorrer con el proveedor E2E lo que promete la [spec](../../Specs/portal-proveedores/preventa-cartera/spec.md): prender el módulo, armar una zona, asignar clientes, ordenar la ruta, ver el panel y apagarlo sin perder nada. Después, el día del preventista en el teléfono ([spec](../../Specs/portal-proveedores/calle-preventista/spec.md)) y el del repartidor, que cobra y rinde en la caja ([spec](../../Specs/portal-proveedores/calle-reparto-caja/spec.md)).

**Estado:** 13/13 en dos corridas seguidas el 28/12/2026. Con los pasos 18.13 a 18.15, 16/16 en dos corridas seguidas el 29/12/2026. Con los pasos 18.16 a 18.19, 20/20 el 30/12/2026. Con los pasos 18.20 a 18.22, 23/23 en dos corridas el 30/12/2026: sola y dentro de la suite completa.

## Archivo

- `e2e/journey/18-preventa.spec.ts`

## Prerequisitos

- La fase 14: crea el proveedor E2E y su depósito de pedidos.
- Las migraciones `20261228210000_preventa_cartera`, `20261228230000_calle_preventista`, `20261229150000_cobros_a_rendir` `20261230120000_carga_preventista` y `20261230200000_autoventa` aplicadas y el servidor reiniciado después.
- La fase 14 pide que el proveedor E2E no tenga otras zonas de reparto: desactivar las cargadas a mano antes de correrla (desactivar desde la pantalla les quita las localidades).
- La caja del depósito cerrada, o abierta por `admin_prov_e2e`: la rendición la recibe quien abrió la caja.
- El artículo "E2E Pub Alfajor Triple" de la fase 14, con stock en el depósito.

## Tareas

- [x] **Preparación** Borra restos, crea tres clientes y deja al preventista sin sucursales.
- [x] **18.1** Apagado no se ve ni responde. Al prenderlo aparece el menú sin volver a iniciar sesión.
- [x] **18.2** El preventista sin acceso al depósito lo recibe con un clic.
- [x] **18.3** Crea la zona con su preventista y sus días.
- [x] **18.4** Asigna la zona a los tres clientes juntos.
- [x] **18.5** Un link de Google Maps carga la ubicación.
- [x] **18.6** Reordena la ruta de hoy y el panel la cuenta.
- [x] **18.7** Cambia los días de la zona y los pasa a los clientes. Apagar y prender conserva todo.
- [x] **18.8** El preventista inicia sesión en un teléfono de 360 px y cae en su ruta de hoy.
- [x] **18.9** Registra una visita sin pedido: avisa que está lejos y deja guardar.
- [x] **18.10** Toma un pedido fuera de ruta; el borrador sigue al recargar.
- [x] **18.11** La oficina ve el pedido y las visitas; un cliente ajeno le da 404.
- [x] **18.12** Con el módulo apagado, la calle lo explica y deja cerrar sesión.
- [x] **18.13** El repartidor ve su carga, marca "Salí", entrega el pedido y cobra en efectivo.
- [x] **18.14** Carga un gasto y rinde; la caja todavía no recibió nada.
- [x] **18.15** La cajera recibe la rendición con un faltante y la caja cuadra: su libro y sus totales coinciden.
- [x] **18.16** La oficina registra la mercadería que se lleva el preventista: sigue siendo del depósito, pero deja de estar disponible.
- [x] **18.17** El preventista toma un pedido, lo entrega de su carga y lo cobra. El remito se abre sin iniciar sesión y baja en PDF.
- [x] **18.18** La caja factura lo entregado sin poder cambiarlo, a cuenta corriente. Baja el stock y no lo disponible. El preventista ve la factura y marca los papeles.
- [x] **18.19** La oficina registra la vuelta con un faltante, el panel lo muestra y la cajera recibe lo cobrado.
- [x] **18.20** La oficina prende la venta desde el vehículo y le registra una carga a un vendedor.
- [x] **18.21** El vendedor carga un cliente nuevo, que solo compra al contado, y hace dos ventas cobradas.
- [x] **18.22** La oficina revisa al cliente, deshace una venta (queda cancelada) y factura la otra. Vuelta y rendición.

## Limpieza

En el `afterAll`, también si un test falla: borra los clientes y las zonas `E2E F18`, deshace lo entregado sin facturar y cierra la carga del preventista, anula lo facturado sin entregar, recibe la rendición que haya quedado, devuelve el stock, bloquea al preventista y deja el módulo como estaba. Cierra la caja del depósito solo si la abrió la fase. Si se mata el proceso, la corrida siguiente borra los restos, pero toma como original el estado del módulo que encuentre.

## ⚠️ Datos que deja la fase

- El cliente "Despensa Calle E2E", fuera de la cartera, con sus pedidos rechazados o entregados, y sus facturas pagadas.
- El concepto de gasto "Nafta E2E" y, por corrida, dos rendiciones recibidas, una carga cerrada y una baja de 2 unidades por "Faltante en calle". El stock vuelve al valor que tenía.
- El empleado `preventista_calle_e2e`, bloqueado, y los roles Preventista, Repartidor y "Vendedor E2E" del proveedor E2E.

## Sin cubrir acá

- Las calles del mapa y la búsqueda por dirección, que dependen de servicios externos: van en los tests unitarios y la revisión visual. La fase sí controla que se sirva el worker del mapa y que el mapa tenga alto.
- El GPS y la cámara reales: la ubicación se simula. Se prueban a mano en un teléfono.
- Los 2.000 clientes y las visitas cada 2 o 4 semanas: tests unitarios.

## Cómo ejecutar

```bash
npx playwright test e2e/journey/18-preventa.spec.ts --project=chromium --workers=1
```
