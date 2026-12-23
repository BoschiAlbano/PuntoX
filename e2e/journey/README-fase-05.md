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
- [x] **5.7** Intentar crear cliente con CUIT inválido (ej. "123abc") → error de validación
- [x] **5.8** Intentar crear cliente con email inválido → error de validación

### Acciones de tabla

- [x] **5.9** Menú "Más opciones" en una fila → opciones visibles
- [ ] **5.10** Paginación: navegar a página 2 si hay más de `limit` clientes

### Cleanup

- [x] **5.11** Eliminar el cliente de prueba → confirmación → desaparece de tabla

### Plazo de pago y cuenta corriente ([SPEC-CTA-001](../../Specs/portal-proveedores/plazo-pago-deuda-vencida/spec.md), T09)

- [x] **5.12** Cliente permanente "Cliente CtaCte E2E" (se crea si no existe, con la cuenta corriente activa): cargar "Plazo de pago (días)" = 15, "Actualizar" → al reabrir la ficha la cuenta corriente sigue activa y el plazo es 15
- [x] **5.13** En `/clientes/new`: sin cuenta corriente el campo de plazo está deshabilitado y vacío; con ella se habilita; 366 muestra "El plazo va de 0 a 365 días" y no deja guardar; 0 (contado) es válido; apagar la cuenta corriente deshabilita y vacía el campo. Solo interfaz: nada se guarda
- [x] **5.14** `/clientes/cuentas-corrientes`, elegido "Cliente CtaCte E2E": tarjetas "Saldo", "Vencido" y "Días de atraso" (con la forma y el resumen de la API, sin montos absolutos) y columnas "Vence" y "Estado"

## Datos de prueba

```
Nombre:   "Cliente"
Apellido: "Test E2E"
Email:    "cliente.test@e2e.com"
Teléfono: "11-9999-8888"
CUIT:     "20-12345678-9"
```

> El cliente creado en esta fase debe **quedar sin eliminar** al finalizar — lo usa la Fase 8 (Ventas).
>
> ⚠️ **Dependencia con la Fase 8:** "Cliente CtaCte E2E" (nombre "Cliente CtaCte", apellido "E2E", `cliente.ctacte.e2e@test.com`, cuenta corriente activa y plazo de 15 días) lo crea y deja configurado 5.12; la venta a cuenta corriente de la Fase 8 (8.21 a 8.23) lo necesita. "Cliente Test E2E" **no** tiene cuenta corriente: se dejó así a propósito para no cambiar las ventas que ya usan ese cliente. 5.12 es idempotente: si el cliente ya existe, solo vuelve a guardar el plazo.

## Cómo ejecutar

```bash
pnpm test:e2e -- e2e/journey/04-clientes.spec.ts --project=chromium
```

## Dependencias

- Fase 0 (tenant E2E)

## Estado

- **Implementación:** ✅ Completada (30/11/2026)
- **Tests escritos:** 17 (14 + 5.12, 5.13 y 5.14 de SPEC-CTA-001)
- **Tests pasando:** 16 / 17 (Chromium, 14/12/2026): los 13 de antes más 5.12,
  5.13 y 5.14 de SPEC-CTA-001. Salteado: 5.10 (el comercio de prueba tiene una
  sola página de clientes). Corridos con la fase 8 (26 pasaron en total) y en la
  suite completa del cierre de SPEC-CTA-001, que pasó esta fase sin fallas.

Notas: "Cliente Test E2E" es permanente (lo usa la Fase 8); alta, edición y
baja usan un cliente temporal. La baja es "Desactivar".
