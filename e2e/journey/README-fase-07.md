# FASE 7 — Operación de Caja

## Objetivo

Verificar el ciclo completo de la caja: abrir con monto inicial, registrar gastos, revisar cobros del día y cerrar la caja. Verificar el historial de cajas.

## Archivos de test

- `e2e/journey/06-caja.spec.ts` _(nuevo, extiende el existente)_

## Fixture a usar

`e2ePage` (admin del tenant E2E). El bloque "Caja por usuario" (7.17 a 7.30) suma un
segundo usuario, el **cajero de prueba**, que entra en un contexto de navegador aparte.

## Tareas

### Apertura de caja

- [x] **7.1** Ir a `/caja` → verificar estado inicial (abierta o cerrada)
- [x] **7.2** Si la caja está cerrada: click "Abrir Caja" → modal se abre
- [x] **7.3** Ingresar monto inicial `$5000` → confirmar → caja queda abierta
- [x] **7.4** Verificar que tras abrir: botón "Cerrar Caja" visible y "Abrir Caja" desaparece
- [x] **7.5** Intentar abrir caja con monto inicial vacío → validación visible

### Gastos (`/caja/gastos`)

- [x] **7.6** Ir a tab "Gastos" o `/caja/gastos` → tabla visible
- [x] **7.7** Crear gasto: descripción `"Gasto Test E2E"`, monto `$200` → guardar
- [x] **7.8** Verificar que el gasto aparece en la lista con monto correcto
- [x] **7.9** Intentar crear gasto sin descripción → validación visible
- [x] **7.10** Intentar crear gasto con monto 0 o negativo → validación

### Cobros

- [x] **7.11** Ir a tab "Cobros" → contenido del día visible (puede estar vacío si no hay ventas aún)

### Cierre de caja

- [x] **7.12** Click "Cerrar Caja" → modal de cierre aparece
- [x] **7.13** Completar el cierre → confirmar → caja queda cerrada
- [x] **7.14** Verificar que tras cerrar: botón "Abrir Caja" vuelve a aparecer
- [x] **7.15** Intentar cerrar caja con monto vacío → validación

### Historial

- [x] **7.16** Ir a tab "Historial" o lista de cajas → al menos un registro visible

### Caja por usuario (SPEC-CAJA-002, Tarea 16) — al final de la fase

Comprueba, en el navegador y sobre el comercio E2E, los escenarios 3, 9, 10, 26 a 29 y 30 de la
spec [caja-por-usuario](../../Specs/portal-proveedores/caja-por-usuario/spec.md).

- [x] **7.17** Preparación: se cierra la caja de la fase, se guarda la modalidad original del comercio (se lee de Configuración › Ventas) y se suma stock al producto de la venta
- [x] **7.18** El cajero de prueba queda listo desde Empleados: rol, empleado (alta o, si ya existe, desbloqueo + contraseña nueva) y sucursal
- [x] **7.19** Configuración › Ventas › "Caja por usuario" → "Guardar caja" → "Confirmar cambio"; al recargar persiste y la sucursal la hereda (`modalidadCajaEfectiva`)
- [x] **7.20** El administrador abre su caja: chips "Caja por usuario" y "Es tu caja" _(esc. 3, primera caja)_
- [x] **7.21** El cajero, sin caja propia: "Tu caja está cerrada", "Abrir mi caja", nunca ve la del administrador; en `/ventas` no puede confirmar (ofrece "Abrir Caja"); la API no le entrega caja _(esc. 9)_
- [x] **7.22** El cajero abre su caja en la misma sucursal; el modal avisa que otras personas ya tienen la suya _(esc. 3)_
- [x] **7.23** Cada uno vende en efectivo en su caja (el administrador 1 unidad, el cajero 2) _(esc. 10)_
- [x] **7.24** Cada venta impacta sólo en su caja (movimientos y efectivo esperado); el cajero recibe 403 en el monitor, no lee la caja ajena y no puede hacerle un cierre excepcional
- [x] **7.24b** (SPEC-FISC-003 T12) Estado fiscal visible en la columna **FE** de Caja: la venta devuelve `fiscal.estadoVisible = "No aplica"`; la fila de cada venta muestra su chip (`data-testid="estado-fiscal-chip"`, `data-estado` = `No aplica`, igual que la respuesta); sin acciones Verificar/Recuperar/Autorizar para nadie, porque el comercio no emite con ARCA; la API de caja trae la factura sin FE
- [x] **7.25** El administrador ve las dos cajas "Activa" en `/caja/supervision` (pestaña *Cajas abiertas*) y el consolidado con los tres bloques A, B y C; el efectivo esperado suma cada caja una sola vez _(esc. 27 a 29)_
- [x] **7.26** El cajero cierra su caja (contando exacto) y la del administrador sigue abierta; el monitor ya no lo lista y el arqueo aparece en el bloque C _(esc. 30)_
- [x] **7.27** El administrador cierra su caja; no queda ninguna `POR_USUARIO` abierta
- [x] **7.28** Vuelta a la modalidad original del comercio (si ya era `POR_USUARIO`, a `TURNO_UNICO`)
- [x] **7.29** Limpieza: el cajero de prueba queda **bloqueado**
- [x] **7.30** La caja del administrador queda **abierta** para la Fase 8

`afterAll` deshace el bloque si se corta a mitad (cierre excepcional de las cajas `POR_USUARIO`
abiertas, vuelta de modalidad, bloqueo del cajero y caja abierta para la Fase 8).

> ⚠️ **El cajero de prueba es permanente**: usuario `cajero_e2e` con el rol "Rol Permanente Cajero E2E"
> (Ventas, Caja, Productos y Clientes) en Casa Central. Después de iniciar sesión o vender, la app no
> deja eliminarlo (409: "tiene ventas, movimientos de caja o registros de auditoría asociados"), por
> eso no se crea uno nuevo por corrida: en cada corrida se lo desbloquea y se le pone una contraseña
> generada (no queda en el repo), y al terminar se lo bloquea. No cuenta contra el plan (sin tope de usuarios en el comercio E2E).

## Datos de prueba

```
Monto inicial de caja: $5000
Gasto: "Gasto Test E2E" / $200
```

> ⚠️ Al terminar esta fase la caja debe quedar **ABIERTA** (en la modalidad original del comercio) porque la Fase 8 (Ventas) la necesita.
> El bloque "Caja por usuario" cierra esa caja para poder cambiar de modalidad, y el último test (7.30) la vuelve a abrir.

## Cómo ejecutar

```bash
pnpm test:e2e -- e2e/journey/06-caja.spec.ts --project=chromium
```

## Dependencias

- Fase 0 (tenant E2E)

## Estado

- **Implementación:** ✅ Completada (30/11/2026); bloque "Caja por usuario" (7.17 a 7.30) agregado el 11/12/2026 (SPEC-CAJA-002 T16)
- **Tests escritos:** 26 (11 de la fase original + 15 del bloque "Caja por usuario", con el 7.24b de SPEC-FISC-003; varias tareas van juntas)
- **Tests pasando:** 26 / 26 (Chromium, un worker, ~9,8 min, 14/12/2026, con SPEC-FISC-003 integrada). Después la Fase 8 pasa 7 / 7: la vuelta de modalidad deja la caja abierta.

Medios de pago (SPEC-PAGO-001, 23/12/2026): el **7.10b** carga un gasto con tarjeta de crédito en 3 cuotas, comprueba que pida crédito o débito y que editarlo conserve el detalle.

Comprobantes (SPEC-FISC-004, 24/12/2026): el **7.31** busca en `/comprobantes` la venta de una caja ya cerrada, abre su detalle y comprueba que el cajero sin permiso no entra al listado; el **7.32** sigue el enlace desde Caja Actual.

Notas: si "Ingreso manual de caja inicial" está desactivado, la apertura es
con $0 (7.3/7.5 se adaptan). En el cierre, el efectivo contado es obligatorio
(0 es válido): "Confirmar Cierre" queda deshabilitado con el campo vacío.

Notas del bloque "Caja por usuario":

- Con otra caja abierta en `POR_USUARIO`, quien no tiene la suya ve "Tu caja está cerrada" (no "La caja está cerrada"); los helpers de la fase aceptan las dos frases y los botones "Abrir Caja" / "Abrir mi caja".
- Al elegir la sucursal en el alta de un empleado, hay que cerrar la lista con un clic afuera: **Escape deshace la selección** (queda sin sucursal y al iniciar sesión ve "No tienes sucursales").
- Observaciones de SPEC-FISC-003 (T15): la primera corrida mostró que la columna **FE** de Caja y el detalle decían `No` (y ofrecían "Autorizar" al administrador) mientras la venta respondía `No aplica`. Se corrigió el 14/12/2026: sin FE y con el comercio sin ARCA (plan o configuración), Caja y `GET /api/comprobantes` muestran `No aplica` y no ofrecen "Autorizar".
- En el consolidado, la tabla "por sucursal" lista también las sucursales desactivadas de corridas anteriores de la Fase 11 (con ceros); no afecta a los totales.
