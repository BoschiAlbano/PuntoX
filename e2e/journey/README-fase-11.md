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

- [ ] **11.7** Abrir detalle de la sucursal → sección de usuarios asignados visible — **`test.fixme`: el detalle no se puede abrir (bug, ver abajo)**. Sí se verifica la columna USUARIOS de la tabla ("1 usuario": el creador queda asignado solo).
- [x] **11.8** Asignar un empleado a la sucursal → guardar. `emp_test_e2e` ya no existe (la Fase 10 lo borra): se crea un empleado temporal con la sucursal en el campo "Sucursal" del alta de empleados, se verifica "2 usuarios" en la sucursal y se elimina el empleado.

### Cambio de sucursal

- [x] **11.9** Selector de sucursal del sidebar → cambiar a `"Sucursal E2E Editada <marca>"` → la página se recarga con la nueva sucursal activa
- [x] **11.10** Volver a `"Casa Central"` como sucursal activa

### Cleanup

- [x] **11.11** Desactivar (no hay "Eliminar") la sucursal de prueba → desaparece de la lista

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
- **Tests escritos:** 10 (9 activos + 1 `test.fixme`), más una limpieza al principio
- **Tests pasando:** 9 / 9 activos (Chromium); 1 salteado (`fixme` de 11.7)

## Notas

- **Nombre único por corrida:** la sucursal no se puede eliminar desde la UI,
  solo desactivar, y un nombre desactivado queda tomado para siempre
  ("Ya existe una sucursal con ese nombre"). Por eso lleva `Date.now()`.
  Cada corrida deja una sucursal inactiva más en el comercio E2E.
- **Limpieza:** el primer test desactiva las sucursales de prueba que hayan
  quedado activas de corridas anteriores que fallaron a mitad de camino.
- **Cambio de sucursal:** afecta a los otros specs (ventas y caja usan la
  sucursal por defecto de `admin_e2e`), así que se hace en un solo test,
  desde `/sucursales`, y vuelve enseguida a "Casa Central". Si algo falla,
  un `finally` (y un `afterAll` de respaldo con login nuevo) vuelve a
  "Casa Central" con la misma llamada que hace el selector
  (`POST /api/sucursales/cambiar`).
- **Edición:** la columna ACCIONES está vacía, así que el modal "Editar
  Sucursal" se abre enfocando la fila y apretando Enter (el único camino que
  ofrece la tabla).

### Diferencias con lo que pedía el README original

| README | App actual |
|---|---|
| Botón "Nueva Sucursal" | Botón "Nuevo" (el modal se titula "Nueva Sucursal") |
| Editar desde la fila | No hay botón: Enter sobre la fila enfocada |
| "Eliminar" con confirmación | No existe: se desactiva con el switch "Estado de Operación" del modal de edición, sin confirmación |
| Detalle de la sucursal con usuarios | Existe ("Perfil de Sede" / "Equipo de Trabajo") pero no se puede abrir |
| Asignar usuario desde la sucursal | Se asigna desde el alta/edición del empleado (campo "Sucursal") |
| Selector "en el header" | Está en el sidebar; al cambiar recarga la página |

### Errores de la app encontrados

1. **No se puede abrir el detalle ni editar/eliminar con el mouse.** La tabla
   de `/sucursales` tiene una columna ACCIONES que siempre está vacía:
   `renderCell` en `src/app/(dashboard)/sucursales/page.tsx` no tiene
   `case "acciones"` (cae en `default: return null`) y no usa el tercer
   parámetro `actions` que le pasa GenericCrud. Además GenericCrud le pasa
   `onRowClick={undefined}` a GenericTable
   (`src/components/shared/GenericCrud.tsx`, ~línea 1140), así que el
   `renderRowPreview` ("Perfil de Sede", con "Equipo de Trabajo") nunca se
   muestra. Reproducir: entrar a `/sucursales` y hacer clic en cualquier
   fila o mirar la columna ACCIONES. Solo funciona Tab hasta la fila + Enter
   (abre la edición).
2. **Una sucursal desactivada desaparece para siempre.** `GET /api/sucursales`
   filtra `EstaActiva = true` por defecto (`soloActivas`) y la página no
   ofrece ver inactivas, así que no se puede reactivar desde la UI. Como
   sigue con `EstaEliminado = false`, su nombre queda tomado (el alta
   responde "Ya existe una sucursal con ese nombre" aunque no se vea en la
   lista) y sigue contando para el límite `maxSucursales` del plan
   (`src/lib/planes/features.ts`, `contar` de sucursales). Reproducir:
   editar una sucursal, apagar "Estado de Operación", guardar e intentar
   crear otra con el mismo nombre.
3. **Menor (no alcanzable desde la UI):** el índice único
   `@@unique([TenantId, Nombre])` de `Sucursal` (`prisma/schema.prisma`)
   incluye las eliminadas, pero la validación de duplicados del `POST` y del
   `PATCH` (`src/app/api/sucursales/route.ts` y `[id]/route.ts`) solo mira
   `EstaEliminado = false`: después de un `DELETE` por API, crear otra con
   el mismo nombre choca contra el índice en lugar de dar el mensaje
   amigable.
