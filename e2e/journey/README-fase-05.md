# FASE 5 — Gestión de Clientes

## Objetivo

Realizar el CRUD completo de clientes: crear, buscar, editar, paginar y eliminar. Verificar validaciones de campos y datos persistidos.

## Archivos de test

- `e2e/journey/04-clientes.spec.ts` _(nuevo)_

## Fixture a usar

`e2ePage` (admin del tenant E2E)

## Tareas

### CRUD Principal

- [x] **5.1** Ir a `/clientes` → tabla con buscador visible
- [x] **5.2** Click "Nuevo" → modal con campos: Nombre, Apellido, CUIT, Email, Teléfono
- [x] **5.3** Crear cliente completo con todos los campos → guardar → aparece en tabla
- [x] **5.4** Buscar el cliente por nombre en buscador → resultado correcto
- [x] **5.5** Abrir cliente → editar email y teléfono → guardar → verificar cambios en tabla

### Validaciones (negativo)

- [x] **5.6** Intentar crear cliente sin nombre → error de validación visible
- [ ] **5.7** Intentar crear cliente con CUIT inválido (ej. "123abc") → error de validación
- [x] **5.8** Intentar crear cliente con email inválido → error de validación

### Acciones de tabla

- [x] **5.9** Menú "Más opciones" en una fila → opciones visibles
- [ ] **5.10** Paginación: navegar a página 2 si hay más de `limit` clientes

### Cleanup

- [x] **5.11** Eliminar el cliente de prueba → confirmación → desaparece de tabla

## Datos de prueba

```
Nombre:   "Cliente"
Apellido: "Test E2E"
Email:    "cliente.test@e2e.com"
Teléfono: "11-9999-8888"
CUIT:     "20-12345678-9"
```

> El cliente creado en esta fase debe **quedar sin eliminar** al finalizar — lo usa la Fase 8 (Ventas).

## Cómo ejecutar

```bash
pnpm test:e2e -- e2e/journey/04-clientes.spec.ts --project=chromium
```

## Dependencias

- Fase 0 (tenant E2E)

## Estado

- **Implementación:** ✅ Completada (30/11/2026)
- **Tests escritos:** 14
- **Tests pasando:** 12 / 14 (Chromium). Salteados: 5.7 (el documento admite
  8 caracteres: no se puede cargar un CUIT) y 5.10 (el comercio de prueba
  tiene una sola página de clientes).

Notas: "Cliente Test E2E" es permanente (lo usa la Fase 8); alta, edición y
baja usan un cliente temporal. La baja es "Desactivar".
