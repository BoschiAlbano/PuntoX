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

### Venta a cuenta corriente con plazo ([SPEC-CTA-001](../../Specs/portal-proveedores/plazo-pago-deuda-vencida/spec.md), T09)

Grupo serial aparte, al final de `07-ventas.spec.ts`, con "Cliente CtaCte E2E" (Fase 5, 5.12: cuenta corriente activa y plazo de 15 días) y "Producto E2E" ($1500).

- [x] **8.21** Desde el POS: producto, cliente "Cliente CtaCte E2E", método "Cta. Corriente" por $1500 → "Confirmar venta" responde 201 con el estado fiscal "No aplica"
- [x] **8.22** En `/clientes/cuentas-corrientes`: la venta muestra en "Vence" la fecha de hoy + 15 días en hora Argentina (`dd/mm/aaaa`, calculada con `Intl` en `America/Argentina/Buenos_Aires`) y Estado "Pendiente" (sin "Vencida"); la API devuelve el mismo vencimiento (`AAAA-MM-DD`), `PENDIENTE`, pendiente $1500 y la factura en `facturasPendientes`
- [x] **8.23** "Nuevo Pago" por $1500 con "Aplicar a la factura" = esa factura (por su número) → el POST manda `facturaImputadaId`, la factura queda "Pagada", sale de `facturasPendientes` y el saldo baja $1500 (se compara contra el saldo de antes de la corrida, no contra un monto absoluto)

El aviso del POS "Tiene $X vencidos hace N días" no tiene test E2E: necesita deuda vencida real y la venta de esta fase vence en 15 días (lo cubren los tests de componente de `VentaFooter`).

### Cantidad y peso en el POS ([SPEC-VENT-002](../../Specs/cantidad-peso-balanza/spec.md), T07)

Desde esta spec el POS no agrega el artículo al encontrarlo: queda **en espera** con el foco en "Cantidad / Peso" y entra con Enter. Todas las ventas de la fase confirman la cantidad (helper `confirmarEnEspera`); el clic en una tarjeta del panel también deja el artículo en espera. Las etiquetas de balanza entran directo.

Dos grupos en `07-ventas.spec.ts`, con "Producto E2E Peso" (venta por peso, $8000 el kilo, código de barras `7790001110005`; lo crea el primer test si no existe y le suma 10 de stock):

- [x] **8.30** "Producto E2E" con la cantidad escrita `3` → total $4500; el POS manda `cantidad: 3` y queda guardada así
- [x] **8.31** "Producto E2E Peso": el campo arranca vacío y enfocado, con Enter sin peso avisa "Escribí el peso." y no agrega; `0,355` → total $2840, `cantidad: 0.355` guardada con 3 decimales y el stock baja 355 g exactos (SPEC-STOCK-002)
- [x] **8.32** Etiqueta de balanza con peso (250 g) → entra directo, sin artículo en espera, total $2000, `cantidad: 0.25` y el stock baja 250 g exactos

- [x] **8.33** Balanza **simulada** (Etapa B): se prende en Configuración › Ventas, se conecta y pasa la prueba de peso; en la venta, el campo muestra `0,355` y Enter lo carga sin escribir → $2840
- [x] **8.34** Con ese peso todavía apoyado dice "Vaciá la balanza"; se corta el cable, dice "Balanza sin conexión" y el segundo artículo se carga a mano (`0,25`) → total $4840 y el stock baja 605 g exactos

8.33 y 8.34 son un solo test y necesitan `next dev`: la balanza simulada no existe en producción. La configuración queda en el navegador del test y se va con él.

Para el 8.32 el test activa la báscula del comercio (prefijo `20`, etiqueta por peso) con `PUT /api/configuracion` y un `afterEach` restaura los tres valores originales, aunque el test falle (quedan anotados en el reporte como `bascula-original`).

## Medios de pago (SPEC-PAGO-001)

- **8.35** venta mixta: dos transferencias (una con "Plataforma E2E") y débito; la caja suma por medio.
- **8.36** crédito en tres cuotas.
- **8.37** Cheque deshabilitado desde Configuración › Ventas no se ofrece, y al habilitarlo vuelve. Un `afterEach` deja los medios como estaban, aunque el test falle.
- La plataforma de prueba queda **desactivada** al terminar: tiene pagos, así que no se puede borrar.

## Datos de prueba

- Producto: `"Producto Test E2E"` a $1500 (creado en Fase 4)
- Cliente: `"Cliente Test E2E"` (creado en Fase 5)
- Cliente a cuenta corriente: `"Cliente CtaCte E2E"` (creado en Fase 5, 5.12, con plazo de 15 días)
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
- ⚠️ Fase 5, test 5.12 (cliente "Cliente CtaCte E2E" con cuenta corriente y plazo de 15 días): sin él, 8.21 a 8.23 fallan. "Cliente Test E2E" no tiene cuenta corriente
- Fase 7 (caja abierta)

## Estado

- **Implementación:** ✅ Completada (30/11/2026)
- **Tests escritos:** 10 (cubren las 16 tareas, el compartir del comprobante, más Nota de Débito y Nota de Crédito, las dos desde la factura, y 8.21 a 8.23 de SPEC-CTA-001)
- **Tests pasando:** 10 / 10 (Chromium, 14/12/2026, con SPEC-FISC-003 y SPEC-CTA-001 integradas). 8.21 a 8.23 corren después de 5.12 y con la caja abierta. En la suite completa del cierre de SPEC-CTA-001 falló por tiempo de carga el "Corrige a" de la ND (más de 5 s, ninguna pantalla de esta spec) y, repetida la fase completa junto con la 7, pasó 36 / 36.
- 🐞 **Bug real encontrado por 8.22 y 8.23:** el selector "Aplicar a la factura" mostraba la fecha de la factura en UTC (una venta de las 22 h figuraba al día siguiente). Corregido con `formatDiaComprobante` (hora Argentina) y su test.

Comprobantes (SPEC-FISC-004, 24/12/2026): 8.15 comprueba la leyenda del ticket sin CAE y el **8.38** encuentra la factura en `/comprobantes` por cliente y forma de pago.

Notas: usa "Producto E2E" ($1500) y crea "Producto E2E Dos" ($500); suma 10
de stock a cada uno. La venta exige pago exacto: 8.13 verifica que un pago
mayor al total no deja confirmar. No depende de la Fase 5 salvo porque
"Cliente Test E2E" ya tiene que existir.
