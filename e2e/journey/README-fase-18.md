# FASE 18 — Módulo de preventa (SPEC-CALLE-001)

## Objetivo

Recorrer con el proveedor E2E lo que promete la [spec](../../Specs/portal-proveedores/preventa-cartera/spec.md): prender el módulo, armar una zona, asignar clientes, ordenar la ruta, ver el panel y apagarlo sin perder nada.

**Estado:** ✅ 8/8 en tres corridas el 28/12/2026.

## Archivo

- `e2e/journey/18-preventa.spec.ts`

## Prerequisitos

- La fase 14: crea el proveedor E2E y su depósito de pedidos.
- La migración `20261228210000_preventa_cartera` aplicada y el servidor reiniciado después.

## Tareas

- [x] **Preparación** Borra restos, crea tres clientes y deja al preventista sin sucursales.
- [x] **18.1** Apagado no se ve ni responde. Al prenderlo aparece el menú sin volver a iniciar sesión.
- [x] **18.2** El preventista sin acceso al depósito lo recibe con un clic.
- [x] **18.3** Crea la zona con su preventista y sus días.
- [x] **18.4** Asigna la zona a los tres clientes juntos.
- [x] **18.5** Un link de Google Maps carga la ubicación.
- [x] **18.6** Reordena la ruta de hoy y el panel la cuenta.
- [x] **18.7** Cambia los días de la zona y los pasa a los clientes. Apagar y prender conserva todo.

## Limpieza

En el `afterAll`, también si un test falla: borra los clientes y las zonas `E2E F18`, bloquea al preventista y deja el módulo como estaba. Si se mata el proceso, la corrida siguiente borra los restos, pero toma como original el estado del módulo que encuentre.

## ⚠️ Datos que deja la fase

- El empleado `preventista_f18_e2e`, bloqueado, y los roles Preventista y Repartidor del proveedor E2E.

## Sin cubrir acá

- Las calles del mapa y la búsqueda por dirección, que dependen de servicios externos: van en los tests unitarios y la revisión visual. La fase sí controla que se sirva el worker del mapa y que el mapa tenga alto.
- Los 2.000 clientes y las visitas cada 2 o 4 semanas: tests unitarios.

## Cómo ejecutar

```bash
npx playwright test e2e/journey/18-preventa.spec.ts --project=chromium --workers=1
```
