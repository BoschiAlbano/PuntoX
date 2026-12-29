# FASE 18 — Módulo de preventa (SPEC-CALLE-001 y SPEC-CALLE-002)

## Objetivo

Recorrer con el proveedor E2E lo que promete la [spec](../../Specs/portal-proveedores/preventa-cartera/spec.md): prender el módulo, armar una zona, asignar clientes, ordenar la ruta, ver el panel y apagarlo sin perder nada. Después, el día del preventista en el teléfono ([spec](../../Specs/portal-proveedores/calle-preventista/spec.md)).

**Estado:** ✅ 13/13 en dos corridas seguidas el 28/12/2026.

## Archivo

- `e2e/journey/18-preventa.spec.ts`

## Prerequisitos

- La fase 14: crea el proveedor E2E y su depósito de pedidos.
- Las migraciones `20261228210000_preventa_cartera` y `20261228230000_calle_preventista` aplicadas y el servidor reiniciado después.
- La fase 14 pide que el proveedor E2E no tenga otras zonas de reparto: desactivar las cargadas a mano antes de correrla (desactivar desde la pantalla les quita las localidades).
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

## Limpieza

En el `afterAll`, también si un test falla: borra los clientes y las zonas `E2E F18`, bloquea al preventista y deja el módulo como estaba. Si se mata el proceso, la corrida siguiente borra los restos, pero toma como original el estado del módulo que encuentre.

## ⚠️ Datos que deja la fase

- El cliente "Despensa Calle E2E", fuera de la cartera, con sus pedidos rechazados.
- El empleado `preventista_calle_e2e`, bloqueado, y los roles Preventista y Repartidor del proveedor E2E.

## Sin cubrir acá

- Las calles del mapa y la búsqueda por dirección, que dependen de servicios externos: van en los tests unitarios y la revisión visual. La fase sí controla que se sirva el worker del mapa y que el mapa tenga alto.
- El GPS y la cámara reales: la ubicación se simula. Se prueban a mano en un teléfono.
- Los 2.000 clientes y las visitas cada 2 o 4 semanas: tests unitarios.

## Cómo ejecutar

```bash
npx playwright test e2e/journey/18-preventa.spec.ts --project=chromium --workers=1
```
