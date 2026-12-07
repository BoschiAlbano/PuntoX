# Plan — SPEC-VENT-001: Orquestación de ventas y compras fuera de las rutas

Fase 2 de SDD. Spec: [spec.md](spec.md) · Tareas: [task.md](task.md)

| Metadato | Detalle |
|---|---|
| **Estado** | ✅ Aprobado (07/12/2026) |
| **Fecha** | 2026-12-07 |
| **Aprobación** | 07/12/2026: el usuario aprobó el plan; pago a proveedores toma usuario y sucursal de `getAuthContext`; E2E completa al cerrar cada spec; la definición de caja abierta se verifica en la tarea 6 |
| **Rama** | `Boschi-portal-proveedores` |

## 0. Relevamiento del 07/12/2026

Se revisó el código antes de planificar. **Lo que dice la spec sigue valiendo**, con estos detalles que el plan tiene en cuenta:

| # | Qué se encontró | Dónde | Qué hace el plan |
|---|---|---|---|
| P1 | El `POST` de ventas va de la línea 39 a la 566. El `POST` de compras, de la 46 a la 428, y el schema está en las líneas 15 a 43. | `comprobantes/route.ts`, `compras/route.ts` | Se mueve tal cual (§10 de la spec). |
| P2 | El fetch global agrega `x-sucursal-id` con la sucursal elegida **a todas las llamadas** que no son públicas. | `sessionProvider.tsx:100-114` | R9 es seguro: en la práctica el header siempre viene. |
| P3 | `getAuthContext` devuelve `sucursalId = 0` cuando no viene el header. | `getAuthUser.ts:187` | Las rutas usan `ctx.sucursalId || EsDefault`, como la NC (`nota-credito/route.ts:51-53`). |
| P4 | Abrir caja y registrar un gasto toman la sucursal del **query** `?sucursalId=`, no del header. | `caja/route.ts:722-735`, `gastos/route.ts:131-144` | La spec no cambia de dónde sacan la sucursal: siguen con el query. Solo pasan a usar el helper. |
| P5 | El cobro de una venta diferida usa `ctx.sucursalId` y, si es 0, **no filtra por sucursal**. | `cobros/[id]/route.ts:65-73` | Pasa a `ctx.sucursalId || EsDefault` (R9) para poder llamar al helper. |
| P6 | Los mensajes de "sin caja" son distintos en cada ruta ("No tienes una caja abierta", "Caja cerrada", "No tenés una caja abierta en esta sucursal…"). | las 8 rutas | El helper no tiene mensaje de "sin caja": devuelve `null` y cada ruta sigue respondiendo el suyo (R1). |
| P7 | Las rutas de ventas y compras responden `{ error: "texto" }`; NC y ND ya lanzan `createError` y pasan por `handleError`. | — | Un helper chico traduce el `AppErrorClass` a `{ error: "texto" }` solo en ventas y compras (D5). NC y ND quedan como están. |
| P8 | Ningún E2E abre cajas del mismo usuario en dos sucursales, así que `CAJA-4` no rompe ninguna fase. | `e2e/journey/` | — |

## 1. Componentes y orden

```mermaid
flowchart LR
    T1[1. Caracterización compras] --> T3
    T2[2. Caracterización ventas] --> T4
    T3[3. crearCompra + schema] --> T5
    T4[4. crearVenta + descuentaStock] --> T5
    T5[5. Sucursal del header] --> T6[6. buscarCajaAbierta]
    T6 --> T7[7. Caja: abrir, cobro CC, pago proveedores]
    T6 --> T8[8. Caja: NC, ND, gastos, cobros]
    T7 --> T9[9. Cierre: E2E y documentación]
    T8 --> T9
```

Son los tres pasos separados que pide D7: **mover** (tareas 1 a 4), **sucursal** (tarea 5) y **caja** (tareas 6 a 8). Cada paso termina con la suite en verde antes de empezar el siguiente.

### Paso 1: tests de caracterización (tareas 1 y 2). Sin tocar código de producción

1. **Compras (tarea 1).** `src/app/api/compras/route.test.ts`, nuevo, contra la ruta **actual**. Mockea `getAuthContext` y Prisma y usa el `handleError` real, como `marcas/route.test.ts`. Cubre:
   - los rechazos: 401, Zod 400 con `details`, usuario inexistente 401, sin sucursal 400, proveedor de otro comercio 404, sin caja 400, artículo inexistente 404 y formas de pago que no suman 400;
   - la transacción, mirando con qué datos se llama cada `tx.*`: número, cabecera, `Comprobante_Compra`, renglón, `upsert` del stock en la sucursal, `PrecioCosto`, listas de precios (las que vienen en el body y el recálculo cuando no vienen), `FormaPago`, el campo `TotalSalidaXxx` de la caja, `DetalleCaja` (alta y descuento), movimiento de salida y cuenta corriente del proveedor;
   - después de la transacción, `resolveStockNotifications`, y el cuerpo exacto del 201.
2. **Ventas (tarea 2).** Se amplía `comprobantes/route.test.ts` con lo que le falta (E4):
   - qué creador se llama para cada tipo (A, B, C, presupuesto, remito, cuenta corriente) y con qué argumentos (sucursal, caja, `descuentaStock`, IVA 21 y 10,5, `esDiferido`);
   - sin caja 400, cuenta corriente sin caja 400 y formas de pago que no suman 400;
   - el modo diferido: no busca caja ni controla las formas de pago y no llama a ARCA;
   - Consumidor Final (`ensureConsumerFinal`), cliente de otro comercio y el aviso de stock bajo.

   Los tests que ya están no se tocan.

**Control:** las dos suites en verde contra el código de hoy. A partir de acá, **esos tests no se modifican** (D7). Si alguno tiene que cambiar, el líder frena y te consulta (§11 de la spec).

### Paso 2: mover el código (tareas 3 y 4)

3. **Compra (tarea 3).**
   - El schema pasa a `src/lib/validations/compra.schema.ts` (`createCompraSchema` y su tipo `CompraInput`).
   - `crearCompra({ tenantId, usuarioId, empleadoId, sucursalId, datos, alConfirmar? })` va en `src/lib/compras/crearCompra.ts`. Contiene todo desde "Verificar proveedor" hasta `resolveStockNotifications`. Devuelve el comprobante.
   - Los `return NextResponse.json({ error }, { status })` de las validaciones pasan a `throw createError.validation(...)` o `createError.notFound(...)`, con el mismo texto y el mismo código.
   - `alConfirmar(tx, comprobante)` corre al final del callback de `$transaction`, antes del `return`. La compra mantiene su `{ timeout: 30000 }`.
   - La ruta queda así: sesión, usuario y sucursal (todavía `EsDefault`), `safeParse`, `crearCompra()` y la respuesta 201.
4. **Venta (tarea 4).**
   - `crearVenta({ tenantId, usuarioId, empleadoId, sucursalId, datos, opciones?, alConfirmar? })` va en `src/lib/ventas/crearVenta.ts`. Contiene desde el rechazo de la Nota de Crédito hasta ARCA, y devuelve `{ comprobante, esDiferido, arcaResult }`.
   - La ruta arma la respuesta con eso, incluida la foto de impresión (D2).
   - Dentro del `switch`, cada `return createX(...)` pasa a `const comprobante = await createX(...)`, después corre `await alConfirmar?.(tx, comprobante)` y recién ahí el `return`.
   - **`opciones.descuentaStock`:** `const descuentaStock = opciones?.descuentaStock ?? comprobanteDescuentaStock(tipo, configuracion)`. Es una sola línea y alimenta las tres cosas que pide D3: el control de stock, el creador y el aviso de stock bajo.
   - Lo que hoy lanza `new Error("Cliente no encontrado")` sigue igual (E9, no se corrige).
5. **Errores (D5, dentro de las tareas 3 y 4).** `src/lib/errors/respuestaTexto.ts` con `respuestaDeErrorTexto(error)`:
   - si el error es un `AppErrorClass`, responde `NextResponse.json({ error: error.message }, { status: error.statusCode })`;
   - si no, lo pasa a `handleError(error)`.

   Lo usan solo las rutas de ventas y compras, en su `catch`.

**Control:** los tests de caracterización pasan **sin cambios**. Se suman `crearCompra.test.ts` y `crearVenta.test.ts`, con:
- la sucursal explícita;
- el gancho dentro de la transacción, que recibe el comprobante;
- un gancho que falla: no queda nada y no se llama a ARCA ni al aviso de stock;
- un gancho que no corre si falla una validación;
- `descuentaStock` true, false y sin la opción.

### Paso 3: la sucursal del header (tarea 5)

6. Las dos rutas toman `sucursalId` de `getAuthContext` y, si es 0, la `EsDefault` del usuario (R9). Mantienen sus mensajes de hoy cuando no hay ninguna: "Error, Sucursal no encontrada" (401) en ventas y "Sucursal no encontrada" (400) en compras. Los tests nuevos van en las dos suites:
   - con el header, usa esa sucursal;
   - sin el header, la `EsDefault`;
   - sin ninguna, el error de hoy.

   El 403 de una sucursal ajena ya lo da `getAuthContext`.

### Paso 4: la caja de la sucursal (tareas 6 a 8)

7. **Helper (tarea 6).** `src/lib/caja/buscarCajaAbierta.ts`:
   ```ts
   buscarCajaAbierta({ tenantId, usuarioId, sucursalId }): Promise<{ Id: bigint; SucursalId: bigint | null } | null>
   ```
   - Busca la caja abierta del usuario **en esa sucursal**: `TenantId`, `UsuarioAperturaId`, `SucursalId`, `FechaCierre: null` y `EstaEliminado: false`. Si la encuentra, la devuelve.
   - Si no, busca una abierta del usuario **en otra sucursal**. Si la hay, lanza `createError.validation("Tu caja está abierta en {Sucursal.Nombre}: cambiá a esa sucursal")`.
   - Si no hay ninguna, devuelve `null`, y cada ruta responde su mensaje de hoy (P6).
   - Hoy hay dos condiciones de "caja abierta": `UsuarioCierreId: null` en ventas, compras, NC, ND, cobro CC y pagos, y `FechaCierre: null` en gastos, cobros y abrir caja. Al cerrar la caja se graban los dos campos juntos. **El líder lo confirma en `caja/route.ts` (PUT de cierre) antes de la tarea 6**; si no fuera así, se consulta antes de unificar.
   - Se usa en `crearVenta()` y `crearCompra()` (en esta misma tarea).
8. **Rutas, primera tanda (tarea 7).**
   - **Abrir caja:** después del control por sucursal de hoy, rechaza si el usuario ya tiene otra caja abierta en cualquier sucursal: 400 con "Ya tenés una caja abierta en {sucursal}" (`CAJA-4`).
   - **Cobro de cuenta corriente** y **pago a proveedores:** pasan a la sucursal del header o `EsDefault` (`CAJA-5`) y al helper.
   - Pago a proveedores ya llama a `getAuthContext` con `proveedores:set`, pero busca el usuario por separado, con la sesión de Supabase (`getSupabaseServerClient`). **Pasa a tomar todo de `getAuthContext`** (decisión del usuario, 07/12/2026): el usuario (`usuarioId`) y la sucursal (`sucursalId`, o `EsDefault`). Deja de leer la sesión de Supabase.
9. **Rutas, segunda tanda (tarea 8).** NC, ND, gastos y cobro de diferida pasan al helper, cada una con su sucursal de hoy (NC y ND: header o `EsDefault`; gastos: query; cobros: header o `EsDefault`, P5). Si gastos no recibe `?sucursalId=`, responde su mensaje de hoy sin llamar al helper.

**Control:** en cada una de las 8 rutas, dos tests:
- con la caja abierta en otra sucursal, 400 con el mensaje y sin llamar a `$transaction`;
- con la caja en la sucursal de la operación, igual que hoy.

### Paso 5: cierre (tarea 9)

10. `pnpm test`, `npx tsc --noEmit` y `npx eslint src --quiet`.
11. **E2E:**
    - las fases 7 Caja, 8 Ventas y 9 Compras (`06-caja`, `07-ventas` y `08-compras`), como pide D7;
    - **la suite completa**: el usuario decidió (07/12/2026) correrla siempre al cerrar cada spec del portal, y además esta toca la caja por sucursal (multi-sucursal).

    Mientras corren, no se edita código.
12. **Documentación:**
    - CHANGELOG;
    - `docs/modules/` de ventas, compras y caja (las funciones del núcleo y la caja de la sucursal);
    - [docs/API.md](../../../docs/API.md): de dónde sale la sucursal en ventas, compras, cobro CC y pagos, y el nuevo 400 de caja en otra sucursal;
    - [ARCHITECTURE](../../../docs/ARCHITECTURE.md): `crearVenta()` y `crearCompra()` como núcleo;
    - ROADMAP: las dos rarezas de E9 quedan anotadas para después (Q1);
    - en el mapa del portal, la spec 1 pasa a 🟢 y el paso 1, a 🟢.
13. Commit cuando me lo pidas.

**Agentes:** cada tarea la implementa un `sdd-implementador` nuevo. En las tareas 1 y 2 no hay código de producción, así que las escribe directamente `sdd-tests`. Las tareas 3 y 4 tocan archivos distintos y se podrían hacer a la vez, pero las hacemos **de a una**, para validar cada movimiento contra su caracterización.

## 2. Riesgos

| Riesgo | Mitigación |
|---|---|
| Al mover 530 líneas cambia algo sin querer: un orden, un mensaje, un campo de la respuesta. | Caracterización primero, con el cuerpo exacto de las respuestas y los argumentos de cada creador. No se modifica ningún test de caracterización: si uno falla, el código está mal. |
| Los mocks de Prisma de los tests de la ruta dejan de aplicar cuando el código pasa a `src/lib`. | `crearVenta()` y `crearCompra()` importan el mismo `@/DB/prisma` que mockea el test, así que el mock sigue valiendo. El líder lo comprueba al validar la tarea 3, que es la primera. |
| El frontend lee `err.error` como texto (E5) y un error de negocio sale con la forma de `handleError`. | `respuestaDeErrorTexto()` en las dos rutas (P7). Hay tests con el cuerpo exacto de cada 400 y 404. |
| El gancho alarga la transacción de la venta, que usa el tiempo máximo por defecto de Prisma (5 s). | En esta spec el gancho no lo usa nadie: no cambia nada. Se anota en la spec 9, que es la primera que lo usa, para medirlo ahí. |
| Hay usuarios que hoy tienen dos cajas abiertas en sucursales distintas, porque `CAJA-4` no existía. | El helper devuelve primero la caja de la sucursal de la operación, así que esos usuarios siguen trabajando en cada una. Lo nuevo solo impide **abrir** otra. |
| La caja abierta se define distinto en cada ruta (`UsuarioCierreId` o `FechaCierre`). | El líder lo verifica al empezar la tarea 6 (aprobado por el usuario, 07/12/2026). |
| Pago a proveedores lee el usuario de la sesión de Supabase, aparte de `getAuthContext`. | Pasa a tomar el usuario y la sucursal de `getAuthContext` (aprobado por el usuario, 07/12/2026). El permiso no cambia (`proveedores:set`). |
| Los E2E corren contra `pnpm dev` y una recarga del servidor hace fallar tests que están bien. | No se edita código mientras corren. Sin migración, así que no hace falta reiniciar `next dev`. |

## 3. Puntos de control

| Después de | Qué se verifica | Quién |
|---|---|---|
| Tareas 1 y 2 | Caracterización en verde contra el código de hoy. | Líder |
| Tarea 4 | Toda la caracterización pasa **sin cambios** con el código movido. Probás una venta y una compra en `pnpm dev`. | Líder, después vos |
| Tarea 5 | Cambiás de sucursal con el selector, vendés y la venta queda en la elegida. | Vos |
| Tarea 8 | Con la caja abierta en una sucursal, vendés en la otra: aparece el cartel "Tu caja está abierta en…". Intentás abrir una segunda caja y no te deja. | Vos |
| Tarea 9 | `pnpm test`, `tsc`, ESLint y la suite E2E completa en verde. | Líder |

## 4. Fuera de este plan

Lo que la spec deja afuera:
- la caja compartida (spec 26, el paso siguiente: solo cambia el helper);
- el stock disponible descontando reservas (spec 8);
- los precios calculados en el servidor;
- corregir las rarezas de E9.
