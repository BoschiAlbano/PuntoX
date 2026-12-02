# Módulo: Clientes y cuenta corriente

**Actualizado:** 2 de diciembre de 2026

Clientes del comercio, sus datos fiscales y su cuenta corriente: ventas a crédito, pagos y límite de crédito.

---

## 1. Reglas de negocio

1. **Documento**: DNI (7 u 8 dígitos) o CUIT (11, con dígito verificador), opcional y guardado solo con números (`documentoSchema` en `src/lib/validations/documento.ts`, migración `20261130180000_documento_cuit`). Una **Factura A** exige un cliente con CUIT.
2. **Obligatorios**: nombre, apellido, dirección, email, localidad y condición de IVA.
3. **Ubicación** en cascada: provincia → departamento → localidad (`/api/provincias`, `/api/departamentos`, `/api/localidades`).
4. **Lista de precios por cliente** (`ListaPrecioId`, opcional).
5. **Cuenta corriente**: hay que activarla (`ActivarCtaCte`) para poder venderle a cuenta corriente. Con `TieneLimiteCompra` se fija `MontoMaximoCtaCte` (máximo 999.999.999.999). El límite **no bloquea** la venta: el resumen diario avisa qué clientes lo superan.
6. **Consumidor Final**: cliente por defecto del punto de venta; nunca puede comprar a cuenta corriente.
7. **Desactivar y reactivar**: `DELETE ?Id=` alterna `EstaEliminado`; `&permanente=true` borra de verdad solo si estaba desactivado y no tiene comprobantes (si no, 409).
8. **Edición**: `GET ?Id=` trae ese cliente con condición de IVA, ubicación y cuenta corriente (antes se ignoraba y se editaba otro).

## 2. Datos (Prisma)

| Modelo | Qué guarda |
|---|---|
| `Persona` | Nombre, apellido, documento (`Dni`: DNI o CUIT), dirección, teléfono, mail, localidad, `TenantId` |
| `Persona_Cliente` (1:1 con `Persona`) | Condición de IVA, `ActivarCtaCte`, `TieneLimiteCompra`, `MontoMaximoCtaCte`, `ListaPrecioId` |
| `Comprobante_CuentaCorriente` (tipo 7) | Pagos del cliente a su cuenta |
| `FormaPago_CtaCte` / `Movimiento_CuentaCorriente` | Ventas a cuenta corriente y movimientos de la cuenta |
| `CondicionIva` | Catálogo fiscal (Responsable Inscripto, Monotributista, Exento, Consumidor Final…) |

`CondicionIva` (condición fiscal de una persona) no es lo mismo que `Iva` (alícuotas de los productos).

## 3. API

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/clientes` | GET · POST · PATCH · DELETE | `clientes:get` / `clientes:set` | CRUD (`?q=`, `?Id=`, `?incluirInactivos=`, `DELETE ?Id=&permanente=`) |
| `/api/CtaCteCliente` | GET · POST | `clientes:get` / `clientes:set` | Movimientos y saldo de un cliente (`?clienteId=`); registrar un pago |
| `/api/ventas/clientes` | GET | `clientes:get` | Búsqueda rápida desde el punto de venta (máx. 50) |
| `/api/condiciones-iva` | GET | Pública | Condiciones de IVA |

El body usa los nombres de Prisma (`Nombre`, `Apellido`, `Dni`, `Mail`, `LocalidadId`, `CondicionIvaId`, …); ver `src/lib/validations/cliente.schema.ts`.

## 4. Pantallas y componentes

| Ruta | Componente |
|---|---|
| `/clientes` | `components/clientes/ClienteCRUD.tsx` (`GenericCrud`, exportación CSV/XLS, acciones masivas) |
| `/clientes/new` y `/clientes/[id]` | `ClienteForm.tsx` |
| `/clientes/cuentas-corrientes` | `CuentasCorrientesCRUD.tsx` |

Hook de cuenta corriente: `useCtaCte`.

## 5. Tests

- **Unitarios**: `src/app/api/{clientes,CtaCteCliente,ventas/clientes,condiciones-iva}/route.test.ts`, `src/components/clientes/{ClienteCRUD,ClienteForm}.test.tsx`, `src/lib/adapters/cliente.adapter.test.ts`, `src/lib/validations/documento.test.ts`, `src/test/validation/` (cliente y cuenta corriente), hook `useCtaCte`.
- **E2E**: Fase 5 — `e2e/journey/04-clientes.spec.ts` (alta, búsqueda, edición, validaciones de CUIT y email, desactivar).
