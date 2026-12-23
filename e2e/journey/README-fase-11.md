# FASE 11 — Sucursales

## Objetivo

Gestionar sucursales del tenant: crear, editar, buscar y eliminar. Verificar la asignación de usuarios a sucursales y el cambio de sucursal activa.

## Archivos de test

- `e2e/journey/10-sucursales.spec.ts` _(nuevo)_

## Fixture a usar

`e2ePage` (admin del tenant E2E)

## Tareas

### CRUD Sucursales (`/sucursales`)

- [x] **11.1** Ir a `/sucursales` → tabla con "Casa Central" visible (sucursal creada en setup)
- [x] **11.2** Click "Nuevo" (no "Nueva Sucursal") → modal "Nueva Sucursal" con campos: Nombre, Dirección, Teléfono
- [x] **11.3** Crear sucursal `"Sucursal Test E2E <marca>"` con dirección → guardar → aparece en tabla
- [x] **11.4** Buscar la sucursal en el buscador → resultado correcto
- [x] **11.5** Editar la sucursal → cambiar nombre a `"Sucursal E2E Editada <marca>"` → guardar → verificar
- [x] **11.6** Intentar crear sucursal sin nombre → validación visible ("El nombre es requerido", no se manda el POST)

### Asignación de usuarios

- [x] **11.7** Abrir detalle de la sucursal (botón "Ver") → sección "Equipo de Trabajo" visible. También se verifica la columna USUARIOS de la tabla ("1 usuario": el creador queda asignado solo).
- [x] **11.8** Asignar un empleado a la sucursal → guardar. `emp_test_e2e` ya no existe (la Fase 10 lo borra): se crea un empleado temporal con la sucursal en el campo "Sucursal" del alta de empleados, se verifica "2 usuarios" en la sucursal y se elimina el empleado.

### Cambio de sucursal

- [x] **11.9** Selector de sucursal del sidebar → cambiar a `"Sucursal E2E Editada <marca>"` → la página se recarga con la nueva sucursal activa
- [x] **11.10** Volver a `"Casa Central"` como sucursal activa

### Transferencia de stock (SPEC-STOCK-001)

- [x] **11.13** Desde Casa Central, enviar 3 unidades de "Producto E2E Dos" a la sucursal de prueba → no deja desactivar el destino → cambiar de sucursal, recibir 2 ("Con diferencias") y volver → el stock de las dos queda como corresponde. Corre antes de 11.11 y al final repone el stock de Casa Central. Necesita la Fase 8 (crea el artículo)

### Cleanup

- [x] **11.11** Desactivar (botón de la columna Acciones; no hay "Eliminar") la sucursal de prueba → desaparece de la lista
- [x] **11.12** "Mostrar inactivos" → la sucursal aparece, se reactiva y se vuelve a desactivar

## Datos de prueba

```
Nombre:    "Sucursal Test E2E <marca>"   (marca = Date.now(), única por corrida)
Editado:   "Sucursal E2E Editada <marca>"
Dirección: "Av. San Martín 500, Buenos Aires"
Teléfono:  "011-3333-4444"
Empleado:  "emp_suc_e2e_<marca>" (contraseña generada en cada corrida)
```

## Cómo ejecutar

```bash
npx playwright test e2e/journey/10-sucursales.spec.ts --project=chromium --workers=1
```

## Dependencias

- Fase 0 (tenant E2E con "Casa Central"). Ya no depende de la Fase 10: el empleado lo crea este spec.

## Estado

- **Implementación:** ✅ Completada (30/11/2026)
- **Tests escritos:** 11, más una limpieza al principio (el 11.13, de SPEC-STOCK-001, se sumó el 23/12/2026)
- **Tests pasando:** 12 / 12 (Chromium, 23/12/2026)

## Notas

- **Nombre único por corrida:** la sucursal no se puede eliminar desde la UI,
  solo desactivar, y un nombre desactivado queda tomado para siempre
  (avisa que hay una inactiva con ese nombre). Por eso lleva `Date.now()`.
  Cada corrida deja una sucursal inactiva más en el comercio E2E (no
  ocupa lugar del plan).
- **Limpieza:** el primer test desactiva las sucursales de prueba que hayan
  quedado activas de corridas anteriores que fallaron a mitad de camino.
- **Cambio de sucursal:** afecta a los otros specs (ventas y caja usan la
  sucursal por defecto de `admin_e2e`), así que se hace en un solo test,
  desde `/sucursales`, y vuelve enseguida a "Casa Central". Si algo falla,
  un `finally` (y un `afterAll` de respaldo con login nuevo) vuelve a
  "Casa Central" con la misma llamada que hace el selector
  (`POST /api/sucursales/cambiar`).
- **Edición:** con el botón "Editar <nombre>" de la columna ACCIONES.

### Diferencias con lo que pedía el README original

| README | App actual |
|---|---|
| Botón "Nueva Sucursal" | Botón "Nuevo" (el modal se titula "Nueva Sucursal") |
| Editar desde la fila | Botón "Editar" en ACCIONES |
| "Eliminar" con confirmación | No existe: se desactiva (botón en ACCIONES o switch "Estado de Operación" del modal), sin confirmación, y se reactiva desde "Mostrar inactivos" |
| Detalle de la sucursal con usuarios | Botón "Ver": "Perfil de Sede" / "Equipo de Trabajo" |
| Asignar usuario desde la sucursal | Se asigna desde el alta/edición del empleado (campo "Sucursal") |
| Selector "en el header" | Está en el sidebar; al cambiar recarga la página |

### Errores de la app encontrados (corregidos el 01/12/2026)

1. ~~**No se puede abrir el detalle ni editar/eliminar con el mouse.**~~ La
   columna ACCIONES estaba vacía. Ahora tiene "Ver" (abre el "Perfil de
   Sede" con "Equipo de Trabajo"), "Editar" y "Activar/Desactivar"
   (`src/app/(dashboard)/sucursales/page.tsx`).
2. ~~**Una sucursal desactivada desaparece para siempre.**~~ "Mostrar
   inactivos" (menú "Más opciones") la muestra y se reactiva con el mismo
   botón. Una sucursal inactiva ya no cuenta para el límite del plan
   (`src/lib/planes/features.ts`, `/api/auth/me`); reactivarla sí vuelve a
   controlar el límite. No se puede desactivar la principal ni una sucursal
   con la caja abierta.
3. ~~**Nombre duplicado contra inactivas o eliminadas.**~~ La validación del
   alta y la edición busca entre todas las sucursales del comercio, sin
   distinguir mayúsculas, y explica si el nombre es de una inactiva
   ("reactivala desde Mostrar inactivos") o de una eliminada
   (`src/lib/sucursal/nombreDuplicado.ts`).
