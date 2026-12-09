# Plan — SPEC-COR-001: Correcciones de la auditoría correctiva

Fase 2 de SDD. Spec: [spec.md](spec.md) · Tareas: [task.md](task.md)

---

## 1. Componentes y orden

Primero lo que protege la identidad fiscal y el aislamiento entre comercios; después dinero y caja; al final stock, precios y lo menor. Las tareas que tocan el mismo archivo van en secuencia, nunca en paralelo.

| Paso | Tareas | Archivos principales | Por qué en este orden |
|---|---|---|---|
| 1. Fiscal | 1, 2 | `arca.service.ts`, `facturacion.service.ts`, rutas de reproceso | Impacto fiscal: lo más grave de la auditoría. |
| 2. Pertenencia y acceso | 3, 4, 5 | `pertenencia.ts`, `services/comprobantes.ts`, rutas de pagos y notificaciones, `getAuthUser.ts` | Aislamiento multi-tenant. La tarea 3 crea el helper que usan la 4 y la 9. |
| 3. Dinero y caja | 6, 7, 8, 9 | `cobros`, `caja`, `gastos`, `contadores.ts`, `CtaCteCliente` | Escrituras condicionales y lock (D5, D9). |
| 4. Stock | 10, 11 | `services/comprobantes.ts`, `productos/route.ts`, formularios | La 10 toca `comprobantes.ts` después de la 3. |
| 5. Precios, NC y Storage | 12, 13 | `actualizar-masivo`, `notaCredito.ts`, `empleados/route.ts` | Correcciones localizadas. |
| 6. Cierre | 14 | documentación | Suite completa y E2E. |

### Puntos técnicos

- **Helper de pertenencia (tarea 3):** `assertReferenciasFinancieras(tenantId, { clienteId?, proveedorId?, tarjetaIds?, chequeIds?, usuarioId? }, db?)` en `src/lib/tenant/pertenencia.ts`, con la misma forma que `assertReferenciasDelTenant` (cuenta con `Id in` y `TenantId`). Acepta un cliente de transacción opcional para usarlo dentro de `createBaseComprobante` y `registrarPagoCuentaCorriente`. El cliente se valida por `Persona.TenantId` (como `cobros/[id]`).
- **Lock (D5, R4):** función `bloquearClave(tx, clave)` en `src/lib/db/lock.ts`: `tx.$executeRaw\`SELECT pg_advisory_xact_lock(hashtextextended(${clave}, 0))\``. Si `getNextNumeroComprobante` se llama sin `tx`, abre su propia `$transaction` para que el lock tenga sentido.
- **Clave del contador:** `contador:{tenantId}:{tipo}` sin sucursal, porque la búsqueda de hoy sin sucursal encuentra el contador de **cualquier** sucursal (rareza que esta spec no cambia: cambiarla duplicaría numeración).
- **Caja (CAJ-01):** la búsqueda de caja abierta y el `create` de `POST /api/caja` pasan a una `$transaction` con el lock `caja:{tenantId}:{sucursalId|0}`. La notificación de "caja ya abierta" y la auditoría quedan fuera de la transacción, como hoy.
- **Escrituras condicionales (D9):** `updateMany` con la condición como **primera** escritura de la transacción; con `count === 0` se lanza `createError.conflict(...)` (ya existe, 409) y la transacción se revierte.
- **SEC-12:** `getAuthUser()` no devuelve permisos; la action usa `getAuthContext({ permission: SET_PERMISSIONS.CONFIGURACION })` en un `try/catch` y responde `{ success: false, error: "Permiso denegado" }`.
- **Stock (D10):** `createBaseComprobante` agrega `Descripcion` y `PermiteStockNegativo` (del artículo y del componente del combo) al `select` de artículos.
- **FIS-01b:** `getVoucherInfo` distingue "no existe" (`null` del SDK) de "no se pudo consultar" (lanza). Hay que revisar los otros llamadores de `getVoucherInfo` para que un `throw` no los rompa.

## 2. Riesgos

| Riesgo | Mitigación |
|---|---|
| Choque con SPEC-VENT-001 tareas 6–8 en las mismas rutas | Esta spec no toca la búsqueda de caja (§10 de la spec). Se avisa al cerrar. |
| `$queryRaw` no deserializa `void` | `$executeRaw` (R4). El test verifica el SQL. |
| Cambiar la sucursal del reproceso cambia el PDV de comprobantes viejos | D8 usa la sucursal del comprobante: es la que se usó al emitir. Los viejos sin sucursal usan el header, no un usuario cualquiera. |
| D6 muestra "pendiente" donde antes se veía un rechazo con mensaje | El mensaje del error queda en `Observaciones` y en la respuesta. |
| Tests de caracterización de SPEC-VENT-001 que fijan el `where` o el orden de llamadas de `crearVenta`/`createBaseComprobante` | Cambios esperados solo donde esta spec cambia el comportamiento (D10, D3, R1); el implementador los nombra en su informe y el líder los revisa. |
| Mocks no prueban concurrencia real | Límite aceptado (§11 de la spec). |

## 3. Puntos de control

- Después de la tarea 2: el líder revisa el flujo fiscal completo (A1 a A5) antes de seguir.
- Después de la tarea 13: `pnpm test`, `tsc`, ESLint.
- Cierre (tarea 14): fases E2E afectadas y después la suite completa, sin editar código mientras corren.

## 4. Fuera de este plan

Lo listado en el §3 de la spec como "No entra".
