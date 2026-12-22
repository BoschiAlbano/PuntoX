# Módulo: Proveedores y cuenta corriente

**Actualizado:** 22 de diciembre de 2026 (Nota de Crédito de proveedor y pagos desde el Marketplace, [SPEC-PROV-009](../../Specs/portal-proveedores/recepcion-tienda/spec.md))

Directorio de proveedores del comercio y su cuenta corriente: lo que se les compró a crédito y lo que se les pagó. Las compras en sí están en [compras.md](compras.md).

> No confundir con el **Portal de Proveedores / Marketplace B2B** ([specs en Specs/portal-proveedores/](../../Specs/portal-proveedores/README.md)), donde el proveedor es otro comercio de PuntoX. Este módulo es el proveedor local de cada comercio. Cuando una tienda confirma la recepción de un pedido de un proveedor con PuntoX ([recepcion-tienda.md](recepcion-tienda.md)), la compra, la Nota de Crédito y los pagos quedan en la cuenta corriente de este proveedor local.

---

## 1. Reglas de negocio

1. **CUIT obligatorio y válido**: 11 dígitos con dígito verificador; se guarda solo con números (`cuitSchema` en `src/lib/validations/documento.ts`). La búsqueda acepta el CUIT con guiones. Los proveedores viejos con CUIT inválido siguen como están hasta que se editen: al guardar hay que corregirlo.
2. **Desactivar y reactivar**: `DELETE ?Id=` alterna `EstaEliminado`. Con `&permanente=true` borra de verdad, solo si ya estaba desactivado y no tiene compras ni movimientos (si los tiene, responde 409 con un mensaje claro, `ejecutarBorradoFisico`).
3. **Edición**: `GET ?Id=` trae ese proveedor (antes se ignoraba y la pantalla mostraba el primero de la lista).
4. **Cuenta corriente**: una compra pagada a cuenta corriente suma deuda; un pago la reduce. El saldo es lo que se le debe al proveedor. Desde [SPEC-PROV-009](../../Specs/portal-proveedores/recepcion-tienda/spec.md), la **Nota de Crédito de proveedor** (tipo 13) también la reduce: va al haber como "Nota de crédito" y `SaldoCtaCte` de la lista la resta. Las compras y NC que vienen de un pedido del Marketplace llevan la marca **"Marketplace"** con link al pedido, y el detalle muestra la observación de la compra ("Factura A 0003-00004567 de Distribuidora Norte"). El pago al proveedor vive en `registrarPagoProveedor()` (`src/lib/compras/registrarPagoProveedor.ts`), que usan la ruta y "Registrar pago" del Marketplace (con `PedidoB2BId` y `CobroProveedorId`).
5. **Proveedor en PuntoX** (SPEC-PROV-003): `Proveedor.ProveedorTenantId` asocia el proveedor de la tienda con su comercio en PuntoX (uno por tienda y comercio). Se completa al aceptar una invitación o al solicitar el vínculo: se reutiliza el ya asociado, se elige uno con el mismo CUIT (para no partir el historial de compras) o se crea con los datos del proveedor. Al cancelar el vínculo la asociación queda. Ver [vinculos-comerciales.md](vinculos-comerciales.md).

## 2. Datos (Prisma)

| Modelo | Qué guarda |
|---|---|
| `Proveedor` | Razón social, CUIT, dirección, teléfono, mail, localidad, condición de IVA |
| `Comprobante_CtaCteProveedor` | Pagos al proveedor (comprobante tipo 9) |
| `Movimiento_CuentaCorrienteProveedor` | Movimientos de la cuenta: compras a crédito y pagos |

## 3. API

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/proveedores` | GET · POST · PATCH · DELETE | `proveedores:get` / `proveedores:set` | CRUD (`?q=`, `?Id=`, `?incluirInactivos=`, `DELETE ?Id=&permanente=`) |
| `/api/proveedores/cta-cte` | GET · POST | `proveedores:get` / `proveedores:set` | Movimientos y saldo (con la NC de proveedor y `pedidoB2BId`); registrar un pago |

## 4. Pantallas y componentes

| Ruta | Componente |
|---|---|
| `/proveedores` | `components/proveedores/ProveedoresCrud.tsx` (`GenericCrud`, exportación CSV/XLS) |
| `/proveedores/new` y `/proveedores/[id]` | `FormularioProveedor.tsx` |
| `/proveedores/cuentas-corrientes` | `CuentasCorrientesProveedorCRUD.tsx` |

Hooks: `useProveedores`, `useCtaCteProveedor`.

## 5. Tests

- **Unitarios**: `src/app/api/proveedores/route.test.ts`, `src/lib/validations/documento.test.ts`.
- **E2E**: Fase 6 — `e2e/journey/05-proveedores.spec.ts` (alta con CUIT, búsqueda, edición, cuenta corriente, desactivar).
