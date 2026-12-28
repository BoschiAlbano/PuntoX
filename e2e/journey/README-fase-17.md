# FASE 17 — Cambios de precio programados (SPEC-PREC-001)

## Objetivo

Recorrer con el proveedor y la tienda E2E, cada uno en su navegador, lo que la [spec](../../Specs/portal-proveedores/precios-programados/spec.md) promete: programar un aumento, avisar, que la tienda lo vea antes, aplicarlo sin tocar los pedidos enviados y cancelar otro.

**Estado:** ✅ 7/7 en cuatro corridas el 28/12/2026, una de ellas dentro de la suite completa.

## Archivo

- `e2e/journey/17-cambios-precio.spec.ts`

## Prerequisitos

- Las fases 0, 14 y 15 completas: la tienda es cliente aprobado y sigue al proveedor, y las "E2E Pub Galletitas Dulces" están publicadas a $9.600.
- La migración `20261228120000_cambios_precio` aplicada y el servidor reiniciado después de aplicarla.
- `SA_PASSWORD` válido en `.env.e2e`: si hoy no queda cupo de comunicados, el superadmin sube el límite del plan.

## Tareas

- [x] **Preparación** Limpia restos de una corrida cortada y anota los precios.
- [x] **17.1** El proveedor programa por pantalla +10 % al costo y avisa a sus clientes. Queda Programado y los precios de hoy no cambian.
- [x] **17.2** La tienda lo ve en Novedades con el precio de antes y el nuevo, sin costo ni regla. Después se retira el aviso.
- [x] **17.3** "Sube el…" en el catálogo y el carrito. Envía un pedido con el precio de hoy.
- [x] **17.4** El proveedor lo aplica: rigen los precios anunciados y el pedido conserva el suyo.
- [x] **17.5** Programa otro que baja y lo cancela: el aviso desaparece, el precio no cambia y ya no se puede aplicar.
- [x] **17.6** Los dos quedan en "Cambios de precio" con su detalle. La tienda no los ve.

## Capturas

En `test-results/fase-17/` (ignorada por git; la **borra la corrida siguiente** de Playwright), en computadora (1280 px) y celular (390 px): confirmación, listado con uno programado, novedad, catálogo, carrito, listado y detalle.

## Limpieza

Corre en el `afterAll`, también si un test falla. Cada paso es independiente: cancela lo programado, devuelve el costo y los precios y lo comprueba, retira el aviso, cancela los pedidos sin aceptar de la tienda E2E a este proveedor y devuelve el stock, el perfil y el límite del plan si los tocó.

Si se **mata** el proceso, correr primero esta fase sola: su preparación recupera los precios con el historial. No recupera el stock, "acepta contra entrega" ni el límite de comunicados del plan.

## ⚠️ Datos que deja la fase

- Un cambio aplicado y uno cancelado (`E2E F17 …`), un comunicado **retirado**, que cuenta para el cupo de ese día, y un pedido cancelado.

## Sin cubrir acá

- La tarea diaria: recorre todos los comercios de la base, así que la fase no la llama. La cubren los tests unitarios y los de concurrencia, igual que "Este cambio se canceló", las superposiciones, "Había cambiado" y los omitidos.

## Cómo ejecutar

```bash
npx playwright test e2e/journey/17-cambios-precio.spec.ts --project=chromium --workers=1
```
