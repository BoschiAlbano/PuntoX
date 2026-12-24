# FASE 9 — Compras (Ingreso de Stock)

## Objetivo

Registrar una compra a un proveedor e ingreso de stock. Verificar que el stock de los productos se actualiza correctamente tras confirmar la compra.

## Archivos de test

- `e2e/journey/08-compras.spec.ts` _(nuevo)_

## Fixture a usar

`e2ePage` (admin del tenant E2E)

## Tareas

### Pantalla de compras (`/compras`)

- [x] **9.1** Ir a `/compras` → pantalla carga correctamente
- [x] **9.2** Interfaz de nueva compra visible (formulario o botón "Nueva Compra")

### Flujo de compra

- [x] **9.3** Iniciar nueva compra → seleccionar `"Proveedor Test E2E"` de la lista
- [x] **9.4** Agregar `"Producto Test E2E"` con cantidad `10` y costo unitario `$500`
- [x] **9.5** Verificar que el subtotal/total se calcula correctamente (`10 × $500 = $5000`)
- [x] **9.6** Confirmar la compra → mensaje de éxito visible

### Validaciones

- [x] **9.7** Intentar confirmar compra sin proveedor seleccionado → validación visible
- [x] **9.8** Intentar agregar producto con cantidad 0 → validación visible

## Datos de prueba

```
Proveedor:  "Proveedor Test E2E" (creado en Fase 6)
Producto:   "Producto Test E2E" (creado en Fase 4)
Cantidad:   10 unidades
Costo:      $500 por unidad
Total:      $5000
```

## Cómo ejecutar

```bash
pnpm test:e2e -- e2e/journey/08-compras.spec.ts --project=chromium
```

## Dependencias

- Fase 4 (producto "Producto Test E2E" existe)
- Fase 6 (proveedor "Proveedor Test E2E" existe)

## Estado

- **Implementación:** ✅ Completada (30/11/2026)
- **Tests escritos:** 2 (cubren las 8 tareas)
- **Tests pasando:** 2 / 2 (Chromium)

Medios de pago (SPEC-PAGO-001, 23/12/2026): el **9.9** compra con tarjeta de crédito y transferencia, cierra la caja, comprueba los importes por medio y la vuelve a abrir para las fases que siguen.

Notas: cobertura liviana a propósito (va a cambiar con el Portal de
Proveedores). Usa "Producto E2E Dos" (costo $500) y verifica que el stock
suba. 9.8: la cantidad 0 no se aplica.
