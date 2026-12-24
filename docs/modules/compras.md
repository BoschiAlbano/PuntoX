# Módulo: Compras

**Actualizado:** 22 de diciembre de 2026 (recepción del Marketplace y Nota de Crédito de proveedor, [SPEC-PROV-009](../../Specs/portal-proveedores/recepcion-tienda/spec.md))

Registro de la mercadería que entra: sube el stock de la sucursal, actualiza el costo de cada artículo, recalcula los precios de venta y registra el pago (caja o cuenta corriente del proveedor).

---

## 1. Flujo de una compra

```mermaid
sequenceDiagram
    actor U as Usuario
    participant UI as ComprasScreen
    participant API as POST /api/compras
    participant DB as Prisma ($transaction)

    U->>UI: Elige proveedor y carga artículos, cantidades y costos
    U->>UI: Ajusta los precios de venta sugeridos y las formas de pago
    UI->>API: { proveedorId, detalles, formasPago }
    API->>API: Verifica la caja abierta del usuario y que los pagos sumen el total
    API->>DB: Comprobante (tipo 8 COMPRA) + Comprobante_Compra + renglones
    API->>DB: Suma stock en ArticuloStock de la sucursal activa
    API->>DB: Actualiza PrecioCosto y recalcula PrecioLista
    API->>DB: FormaPago + totales de la caja por medio de pago
    API->>DB: Movimiento de SALIDA en la caja
    opt Pago a cuenta corriente
        API->>DB: Deuda en la cuenta corriente del proveedor
    end
    API-->>UI: Compra creada
    API--)API: Resuelve notificaciones de stock bajo (después de la transacción)
```

## 2. Reglas de negocio

1. **Caja abierta en la sucursal**: sin caja abierta por el usuario, responde "No tienes una caja abierta"; con la caja en otra sucursal, 400 "Tu caja está abierta en {sucursal}: cambiá a esa sucursal". La lógica vive en `crearCompra()` (`src/lib/compras/crearCompra.ts`, [SPEC-VENT-001](../../Specs/portal-proveedores/orquestacion-venta-compra/spec.md)); la ruta solo resuelve sesión y sucursal (header o predeterminada).
2. **Stock por sucursal**: lo comprado se suma en `ArticuloStock` de la sucursal activa (upsert si el artículo no tenía registro ahí).
3. **Costo**: `Articulo.PrecioCosto` se actualiza siempre con el costo de la compra.
4. **Precios de venta**: si la pantalla manda `preciosListaActualizados`, se guardan esos precios y porcentajes; si no, se recalculan con el porcentaje de ganancia que ya tenía cada lista (`costo × (1 + % / 100)`).
5. **Formas de pago**: la suma debe coincidir con el total. Efectivo, tarjeta, cheque y transferencia mueven los totales de la caja; cuenta corriente genera deuda con el proveedor. Medios habilitados, crédito o débito, repetir un medio y el detalle funcionan como en Ventas ([ventas.md §2](ventas.md#2-formas-de-pago)). El pago al proveedor desde su cuenta corriente también admite Tarjeta (SPEC-PAGO-001).
6. **Aviso de efectivo insuficiente** si el pago en efectivo supera lo que hay en la caja (deja confirmar).
7. **Mismo producto en dos renglones**: permitido (precio especial o "unificar renglones" desactivado).
8. **Método de pago al quitar un pago**: vuelve al del pago quitado (no salta a Tarjeta).
9. **Compra que entra sola desde el Marketplace** ([SPEC-PROV-009](../../Specs/portal-proveedores/recepcion-tienda/spec.md), [recepcion-tienda.md](recepcion-tienda.md)): al confirmar la recepción de un pedido, `crearCompra()` crea la compra con `pedidoB2BId` y la observación ("Factura A 0003-00004567 de Distribuidora Norte"). Cada renglón puede traer `cantidadStock` distinta de la cantidad: la compra es por lo facturado y el stock entra por lo recibido (0 no toca el stock; negativa, 400).
10. **Nota de Crédito de proveedor** (tipo 13, `crearNotaCreditoProveedor()` en `src/lib/compras/notaCreditoProveedor.ts`): la crea la recepción por la NC o devolución del proveedor. Numerada por comercio, con `CompraOrigenId` y `PedidoB2BId`; resta de la deuda con el proveedor y **no mueve stock, costos, listas ni caja**. Todavía no se carga a mano desde la pantalla de compras.

## 3. Datos (Prisma)

| Modelo | Qué guarda |
|---|---|
| `Comprobante` (`TipoComprobante = 8`) | Cabecera de la compra |
| `Comprobante_Compra` | Proveedor de la compra; desde SPEC-PROV-009, `PedidoB2BId`, `Observacion`, `CompraOrigenId` y `MueveStock` (los dos últimos, de la NC de proveedor) |
| `DetalleComprobante` | Renglones: artículo, cantidad, costo |
| `ArticuloStock` | Stock por `(ArticuloId, SucursalId)` |
| `PrecioLista` | Precio final y % de ganancia por lista |
| `Movimiento` | Salida de dinero de la caja |
| `Movimiento_CuentaCorrienteProveedor` | Deuda con el proveedor cuando se paga a cuenta corriente |

## 4. API

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/compras` | POST | `compras:set` | Registrar una compra |
| `/api/compras/productos` | GET | `compras:get` | Buscar artículos con su precio de costo |
| `/api/proveedores` | GET | `proveedores:get` | Elegir el proveedor |

No hay pantalla de listado de compras: cada compra queda en los movimientos de la caja y, si se pagó a cuenta corriente, en la cuenta del proveedor. Ahí se ven también la marca "Marketplace" (con link al pedido) y la Nota de Crédito de proveedor; la lista de compras está pendiente en el [ROADMAP](../ROADMAP.md).

## 5. Pantalla y componentes

- **Ruta**: `/compras` → `components/compras/ComprasScreen.tsx`.
- **Componentes**: `ProveedorSearch` / `ProveedorSearchModal`, `ProductSearchCompras`, `CompraGrid` (renglones editables), `CompraProductosPanel` / `CompraProductoCard`, `CompraFooter` (totales y pagos).
- **Estado**: `store/useCompraStore.ts` (Zustand); envío con `hooks/useRealizarCompra.ts`.

## 6. Tests

- **Unitarios**: `src/store/renglonesRepetidos.test.ts` (renglones repetidos en ventas y compras).
- **E2E**: Fase 9 — `e2e/journey/08-compras.spec.ts` (compra con proveedor que suma stock; no deja confirmar vacía).
