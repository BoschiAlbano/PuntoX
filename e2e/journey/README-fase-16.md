# FASE 16 — Promociones del proveedor (SPEC-PROV-013)

## Objetivo

Recorrer con la tienda y el proveedor E2E, cada uno en su navegador, lo que la [spec](../../Specs/portal-proveedores/promociones-proveedor/spec.md) promete: crear la promoción, avisar a los seguidores, encontrarla, pedir más que el tope, facturar con los precios del pedido, recibir y ver los resultados.

**Estado:** ⬜ escrita, todavía sin correr.

## Archivos

- `e2e/journey/16-promociones.spec.ts`
- `e2e/fixtures/recepcion-tienda.ts`: lee y limpia por Prisma la compra que carga la recepción.

## Prerequisitos

- Las fases 0, 14 y 15 completas: la tienda E2E es cliente **aprobado** del proveedor E2E, las "E2E Pub Galletitas Dulces" están publicadas a $9.600 y existe "E2E Rec Galletitas unidad" en la tienda.
- La migración `20261227120000_promociones_proveedor` aplicada y el servidor reiniciado después de aplicarla.
- `SA_PASSWORD` válido en `.env.e2e`: si hoy no queda cupo de comunicados, el superadmin sube el límite del plan.
- La suscripción del comercio E2E al día (vence el 30/12/2027).

## Tareas

- [ ] **Preparación** Limpia restos de una corrida cortada y anota precio, stock y perfil.
- [ ] **16.1** El proveedor crea por pantalla la promoción del 20 % (10 por pedido, 100 en total) y ve el aviso de superposición con otra del 10 %, que después borra. Marca "Avisar a mis seguidores" y el aviso sale al guardar.
- [ ] **16.1b** La tienda la encuentra en Novedades: precio tachado, precio con promoción, "-20 %" y vigencia. Enseguida se retira el aviso: desaparece de Novedades y de la campanita, y la promoción sigue vigente.
- [ ] **16.2** La tienda la ve en el catálogo (tachado, "-20 %", vigencia y máximo), con el filtro "En promoción", en el inicio y en Promociones.
- [ ] **16.3** Pide 12: el carrito muestra 10 con promoción y 2 sin ella, y "Ahorrás $19.200". Envía, y el pedido guarda los dos renglones.
- [ ] **16.4** Cancela ese pedido: el tope vuelve a 0. Borrar la promoción da el error "ya tiene pedidos".
- [ ] **16.5** El precio sube a $10.000 con el carrito abierto: 409, aviso, ningún pedido creado y las mismas cantidades con el total nuevo. Después se envía.
- [ ] **16.6** El proveedor pausa la promoción y factura desde el POS: 10 a $8.000 y 2 a $10.000.
- [ ] **16.7** La tienda recibe las 12 por $100.000, sin aviso de precio distinto.
- [ ] **16.8** Resultados: 10 unidades, 1 pedido, $20.000 de descuento y 10 de 100 del tope.
- [ ] **16.9** Un empleado sin `comunicados:set` solo mira, y la tienda no entra a la pantalla del proveedor.

## Capturas

En `test-results/fase-16/` (ignorada por git; la **borra la corrida siguiente** de Playwright), cada una en computadora (1280 px) y celular (390 px): formulario, listado, catálogo, inicio, Promociones, carrito, detalle del pedido, POS, recepción y novedad. En todas se controla que no haya desborde horizontal.

## Limpieza

Corre en el `afterAll`, también si un test falla. Cada paso es independiente y, si alguno falla, la corrida lo informa: aviso a los seguidores (por la app, solo los títulos `E2E F16`), límite del plan, promociones, pedidos abiertos, compra y artículo de la tienda, entrega y deuda, precio, stock, perfil, empleado y cajas.

Si se **mata** el proceso, el `afterAll` no corre. La preparación de la corrida siguiente recupera todo menos el stock y el perfil del proveedor, el límite de comunicados del plan (`/admin/planes`), las cajas abiertas y el empleado sin bloquear.

## ⚠️ Datos que deja la fase

- Una promoción `E2E F16 …` por corrida, **pausada** y con ese día como último: con pedidos no se puede borrar.
- Un comunicado **retirado** por corrida: uno enviado no se puede borrar. No lo ve ninguna tienda, pero cuenta para el cupo de ese día. El límite se sube solo si hace falta, hasta 50 por día, que se comparten con la fase 15.
- Dos pedidos: uno cancelado y uno entregado y cobrado, con su factura no fiscal, su recibo y los movimientos en la caja del proveedor. El entregado queda recibido, sin la compra.
- El empleado permanente `lector_promos_e2e` del proveedor y su rol "Rol Permanente Lector Promos E2E", bloqueado. Ocupa un lugar del límite de usuarios del plan.

## Sin cubrir acá

- Lo cubren los tests unitarios o de concurrencia: precio especial, audiencias, mejor de dos promociones, promoción por cantidad, tope total agotado, monto mínimo, aviso programado para otro día y tienda que no es cliente.

## Cómo ejecutar

```bash
npx playwright test e2e/journey/16-promociones.spec.ts --project=chromium --workers=1
```
