# FASE 13 — Viaje Completo del Usuario (Integration E2E)

## Objetivo

Simular en un solo flujo continuo el día laboral completo de un comerciante usando PuntoX por primera vez. Este test valida la integración de todos los módulos de punta a punta.

## Archivos de test

- `e2e/journey/12-viaje-completo.spec.ts` _(nuevo)_

## Fixture a usar

`e2ePage` (admin del tenant E2E)

## Prerequisitos

> ⚠️ Esta fase asume que las Fases 3-6 ya se ejecutaron y los datos maestros existen.
> Si se corre en un entorno limpio, los pasos de setup están incluidos en el mismo test.

## Tareas — Los 8 pasos del día laboral

### PASO 1: Login y bienvenida

- [x] **13.1** Login con `admin_e2e` / `(ver .env.e2e)` → entra a `/dashboard` _(la app entra al dashboard, no a `/ventas`)_
- [x] **13.2** Sidebar visible con todos los módulos habilitados (secciones y links con ruta, no `#`)

### PASO 2: Configurar la tienda

- [x] **13.3** Ir a `/configuracion` → cambiar el **nombre de fantasía** y guardar _(se restaura siempre al final, con `try/finally`)_
- [x] **13.4** Confirmación de guardado visible ("Configuración guardada") y el valor nuevo persiste al volver a entrar
- [x] **13.4b** Con la razón social vacía y el nombre del comercio cambiado → 400 y no se guarda nada (el nombre del comercio sigue igual)

### PASO 3: Cargar catálogo (si no existe)

- [x] **13.5** Verificar que `"Marca E2E"` existe en `/productos/marcas` (o crearla)
- [x] **13.6** Verificar que `"Producto E2E"` existe en `/productos` (o crearlo con precio $1500) y que tiene stock (si no, suma 10)

### PASO 4: Cargar un cliente (si no existe)

- [x] **13.7** Verificar que `"Cliente Test E2E"` existe en `/clientes` (o crearlo)

### PASO 5: Abrir la caja

- [x] **13.8** Ir a `/caja` → verificar estado (si está cerrada, abrirla)
- [x] **13.9** Caja queda abierta con monto registrado

### PASO 6: Realizar una venta

- [x] **13.10** Ir a `/ventas` → buscar `"Producto E2E"` por nombre (tarjeta con precio y stock actual)
- [x] **13.11** Agregar al carrito con cantidad 2 ($3.000)
- [x] **13.12** Asignar cliente `"Cliente Test E2E"`
- [x] **13.13** Pago en efectivo _(adaptado: con $5000 no deja confirmar porque la venta exige el pago exacto; se quita y se cobran los $3000 justos)_
- [x] **13.14** Confirmar venta → éxito (POST `/api/comprobantes` 201, total 3000)

### Verificación de punta a punta (agregada)

- [x] El stock del producto bajó exactamente en 2 (respuesta de `/api/productos` antes y después)
- [x] `/comprobantes/[id]`: número, cliente, un solo renglón (2 × Producto E2E, $1.500, $3.000) y forma de pago EFECTIVO
- [x] La venta aparece en los movimientos de la caja abierta (API y tabla "Movimientos", +$3.000, Entrada)

### PASO 7: Cerrar la caja

- [x] **13.15** Ir a `/caja` → cerrar la caja contando el efectivo esperado ("cuadra perfecto")
- [x] **13.16** Verificar que la caja quedó cerrada (pantalla y API) → **se reabre enseguida** para las otras fases

### PASO 8: Ver resultados

- [x] **13.17** Ir a `/dashboard` → "Ventas del día" sube al menos $3000 y 1 transacción respecto de antes de la venta
- [x] **13.18** Ir a `/analiticas` → KPIs y gráficos (SVG de recharts) cargados
- [x] **13.19** Buscar el comprobante generado: no hay pantalla `/comprobantes` (solo el detalle `/comprobantes/[id]`), así que se busca en el historial de la caja cerrada (`/caja/historial/[id]`) y se abre desde ahí

### Cierre

- [x] **final** La caja queda abierta (test aparte, corre aunque falle algún paso anterior)

## Duración estimada

~5-8 minutos de ejecución (el test más largo de la suite).

## Cómo ejecutar

```bash
# Ejecutar solo esta fase
npx playwright test e2e/journey/12-viaje-completo.spec.ts --project=chromium --workers=1

# Ejecutar toda la suite journey en orden
pnpm test:e2e -- e2e/journey/ --project=chromium
```

## Dependencias

- Fase 0 (tenant E2E creado)
- Incluye verificaciones defensivas para que pueda correr standalone

## Estado

- **Implementación:** ✅ Completada (30/11/2026)
- **Tests escritos:** 18 (cubren las 19 tareas, más 3 verificaciones de punta a punta, el del pago quitado y el test final)
- **Tests pasando:** 18 / 18 (Chromium, 01/12/2026)

### Notas

- Un solo login para todo el día: los pasos comparten una pestaña (`beforeAll`), así no se gastan intentos de login (el límite por IP lo comparten las otras fases). El test final hace su propio login.
- 13.3 cambia el **nombre de fantasía** (no el nombre del tenant, que usan el global-setup y las otras fases) y lo restaura en un `finally`. Guardar el perfil exige provincia, departamento y localidad: como el comercio E2E no tenía localidad, la primera corrida le cargó la primera de la lista (Buenos Aires › 25 de Mayo); ese dato queda (la UI no permite volver a dejarlo vacío).
- 13.13: la venta exige el pago exacto (no calcula vuelto), así que el pago de $5000 se adapta: se prueba que no deja confirmar y se cobra el total justo.
- El cierre de caja (13.15) cuenta el efectivo esperado según la API, y la caja se reabre en el mismo test (`finally`) para que esté cerrada lo menos posible.
- Datos: el producto activo es "Producto E2E" (no "Producto Test E2E", como decía el README).

### Errores de la app encontrados

1. ✅ **Corregido (01/12/2026). Ventas: al quitar el único pago, el método quedaba en "Tarjeta"** y el siguiente "Agregar pago" se registraba como tarjeta aunque fuera efectivo. Ahora, al quitar un pago, el selector vuelve al método de ese pago (`VentaFooter.tsx` y `CompraFooter.tsx`). El test "al quitar el único pago, el método vuelve a Efectivo" ya no es `fixme`.
2. ✅ **Corregido (01/12/2026). Marcas duplicadas.** Alta, edición y reactivación rechazan un nombre que ya usa otra marca activa (sin distinguir mayúsculas, acentos ni espacios); si la que coincide está desactivada, sugiere reactivarla (`src/lib/catalogos/descripcionRepetida.ts`, compartido con rubros y unidades). Las dos "Marca E2E" que ya existían quedan como están. Detalle original: en el comercio E2E hay dos marcas activas "Marca E2E" (Id 127 y 138). `POST /api/marcas` (`src/app/api/marcas/route.ts`, ~línea 127) crea la marca sin verificar si ya existe otra activa con la misma descripción en el tenant. El spec no depende de esto (toma la primera).
3. ✅ **Corregido (01/12/2026). Guardado parcial del perfil del negocio.** El nombre y el dominio del comercio viajan en el mismo `PUT /api/configuracion` y se guardan en su transacción; el logo se sube solo si eso salió bien (y si falla avisa "Datos guardados, el logo no"). Dominio de otro comercio → 409 "Ese dominio ya lo usa otro comercio". Detalle original: `PerfilTab.handleSave` (`src/components/configuracion/PerfilTab.tsx`) guarda el tenant y la configuración en paralelo (`Promise.all`); si la configuración falla (por ejemplo, sin localidad: "localidadId: Debe seleccionar una localidad") el nombre del tenant igual queda guardado. Menor; el spec evita el caso completando la localidad.
