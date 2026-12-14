# FASE 8 — Flujo de Venta Completa

## Objetivo

Realizar una venta completa desde la búsqueda del producto hasta la confirmación y generación del comprobante. Probar carrito, descuentos, métodos de pago y validaciones.

## Archivos de test

- `e2e/journey/07-ventas.spec.ts` _(nuevo, extiende el existente)_

## Fixture a usar

`e2ePage` (admin del tenant E2E)

## Tareas

### Acceso e interfaz

- [x] **8.1** Ir a `/ventas` → barra de búsqueda/escáner visible
- [x] **8.2** Botón "Confirmar Venta" visible (o equivalente)
- [x] **8.3** Sección de totales visible (subtotal, total)

### Carrito — Agregar productos

- [x] **8.4** Buscar `"Producto Test E2E"` → aparece en sugerencias
- [x] **8.5** Seleccionar el producto → aparece en el carrito con precio $1500
- [x] **8.6** Aumentar cantidad a 2 → subtotal se actualiza a $3000
- [x] **8.7** Agregar un segundo producto diferente → carrito muestra 2 ítems
- [x] **8.8** Eliminar el segundo producto → carrito vuelve a 1 ítem

### Carrito — Cliente y descuentos

- [x] **8.9** Asignar cliente `"Cliente Test E2E"` a la venta
- [x] **8.10** Aplicar descuento del 10% → total se recalcula correctamente
- [x] **8.11** Quitar el descuento → total vuelve al valor original

### Pago y confirmación

- [x] **8.12** Seleccionar método de pago "Efectivo" → campo de monto aparece
- [x] **8.13** Ingresar monto `$5000` (mayor al total para probar vuelto)
- [x] **8.14** Confirmar venta → modal de éxito o redirección a comprobante
- [x] **8.15** Verificar que se genera un comprobante (número, monto, cliente visible)
- [x] **8.14b** (SPEC-FISC-003 T11/T12) La venta, la Nota de Crédito y la Nota de Débito responden con `fiscal.estadoVisible = "No aplica"` (el comercio E2E no usa ARCA), sin `arcaStatus`, con el toast de éxito de siempre y sin ningún aviso de ARCA (rechazada, por verificar, sin autorizar, etc.)

### Validaciones

- [x] **8.16** Intentar confirmar venta con carrito vacío → validación visible

### Compartir el comprobante ([SPEC-COMP-002](../../Specs/link-compartir-comprobante/spec.md))

- [x] **8.17** En el detalle de la factura, "Compartir" › "Copiar link" → aviso "Link copiado" y un código de 22 caracteres
- [x] **8.18** Abrir `/c/<código>` en un navegador sin sesión → resumen con el cliente y el total
- [x] **8.19** "Descargar PDF" → descarga un `.pdf`; la ruta del PDF responde `application/pdf` con `noindex`
- [x] **8.20** Un código inventado → 404 "Este link no está disponible"

## Datos de prueba

- Producto: `"Producto Test E2E"` a $1500 (creado en Fase 4)
- Cliente: `"Cliente Test E2E"` (creado en Fase 5)
- Pago efectivo: $5000

## Prerrequisitos críticos

> ⚠️ La **caja debe estar abierta** antes de ejecutar esta fase.
> Si la Fase 7 cerró la caja, reabrirla con monto inicial antes de correr estos tests.

## Cómo ejecutar

```bash
pnpm test:e2e -- e2e/journey/07-ventas.spec.ts --project=chromium
```

## Dependencias

- Fase 0 (tenant E2E)
- Fase 3 (maestros) → Fase 4 (producto "Producto Test E2E" existe)
- Fase 5 (cliente "Cliente Test E2E" existe)
- Fase 7 (caja abierta)

## Estado

- **Implementación:** ✅ Completada (30/11/2026)
- **Tests escritos:** 7 (cubren las 16 tareas, el compartir del comprobante, más Nota de Débito y Nota de Crédito, las dos desde la factura)
- **Tests pasando:** 7 / 7 (Chromium, 14/12/2026, con SPEC-FISC-003 integrada)

Notas: usa "Producto E2E" ($1500) y crea "Producto E2E Dos" ($500); suma 10
de stock a cada uno. La venta exige pago exacto: 8.13 verifica que un pago
mayor al total no deja confirmar. No depende de la Fase 5 salvo porque
"Cliente Test E2E" ya tiene que existir.
