# FASE 10 — Empleados y Roles

## Objetivo

Gestionar roles con permisos, crear empleados/usuarios, asignarles roles y verificar el log de auditoría.

## Archivos de test

- `e2e/journey/09-empleados-roles.spec.ts` _(nuevo)_

## Fixture a usar

`e2ePage` (admin del tenant E2E)

## Tareas

### Roles (`/empleados` → tab "Roles")

- [x] **10.1** Ir a `/empleados` → tab "Roles" visible
- [x] **10.2** Lista de roles existentes carga correctamente
- [x] **10.3** Crear rol `"Rol Test E2E"` con permisos básicos (ver productos, ver clientes) → guardar
- [x] **10.4** Verificar que el rol `"Rol Test E2E"` aparece en la tabla
- [x] **10.5** Editar el rol → agregar permiso adicional → guardar → verificar
- [x] **10.6** Intentar crear rol sin nombre → validación visible
- [x] **10.17** (SPEC-FISC-003 T02) El formulario de rol ofrece los módulos **Comprobantes**, **Facturación** y **Supervisión fiscal**, cada uno con su ayuda y los niveles Página / Leer / Escribir; marcar la fila "Comprobantes" activa sus tres niveles sin tocar "Supervisión fiscal". No guarda el rol
- [x] **10.18** (SPEC-PROV-002 T08) El editor de roles de la tienda E2E ofrece exactamente sus 18 módulos (17 comunes, con "Transferencias de stock" de SPEC-STOCK-001, y "Marketplace") y ninguno de proveedor (sin checkbox "Proveedor" ni texto "Perfil comercial"). No guarda el rol

### Usuarios/Empleados (`/empleados` → tab "Usuarios")

- [x] **10.7** Tab "Usuarios" → lista visible con al menos el admin actual
- [x] **10.8** Click "Nuevo" → modal para crear empleado con campos: Nombre, Apellido, Username, Email, Contraseña, Rol
- [x] **10.9** Crear empleado `"Empleado Test E2E"` con username `"emp_test_e2e"` y rol `"Rol Test E2E"` → guardar
- [x] **10.10** Verificar que el empleado aparece en la lista
- [x] **10.11** Intentar crear empleado sin username → validación
- [x] **10.12** "Más opciones" → cambiar contraseña del empleado

### Auditoría (`/empleados` → tab "Auditoría")

- [x] **10.13** Tab "Auditoría" → tabla de eventos de auditoría carga
- [x] **10.14** Buscar eventos por usuario → al menos un registro visible

### Cleanup

- [x] **10.15** Eliminar empleado de prueba → confirmación
- [x] **10.16** Eliminar rol de prueba → confirmación

## Datos de prueba

```
Rol nombre:        "Rol Test E2E"
Empleado nombre:   "Empleado"
Empleado apellido: "Test E2E"
Username:          "emp_test_e2e"
Email:             "emp.test@e2e.com"
Password:          "Test1234!"
```

## Cómo ejecutar

```bash
pnpm test:e2e -- e2e/journey/09-empleados-roles.spec.ts --project=chromium
```

## Dependencias

- Fase 0 (tenant E2E)

## Estado

- **Implementación:** ✅ Completada (30/11/2026)
- **Tests escritos:** 13 (cubren las 16 tareas, más una limpieza, el 10.17 de SPEC-FISC-003 y el 10.18 de SPEC-PROV-002)
- **Tests pasando:** 13 / 13 (Chromium, 14/12/2026)

Notas: rol y empleado llevan un sufijo único por corrida y se eliminan al
final; el empleado se crea con contraseña (no invitación, para no enviar
emails) y la contraseña se genera en cada corrida. Al eliminarlo también se
borra su cuenta de acceso. Los roles y usuarios están en páginas aparte
(/empleados/roles, /empleados/auditoria), no en pestañas.
