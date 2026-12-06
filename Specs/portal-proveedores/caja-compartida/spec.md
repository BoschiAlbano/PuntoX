# 🧾 Especificación Técnica (SDD): Caja compartida por los empleados de la sucursal

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-CAJA-001` *(núcleo)* |
| **Versión** | `1.1.1` |
| **Estado** | ✅ **APROBADA** (fase 1 de SDD): el usuario aprobó el texto el 06/12/2026. El plan y las tareas se escriben al empezar a implementarla |
| **Fecha de actualización** | 2026-12-06 |
| **Módulos relacionados** | Caja, Ventas (POS), Cobros de ventas diferidas, Cuenta corriente de clientes, Pagos a proveedores, Gastos, Compras, NC y ND, Configuración, Notificaciones |
| **Mapa** | [Portal de Proveedores](../README.md): spec 26, etapa 1, después de la 1 y antes de la 9 · reglas `CAJA-1`, `CAJA-3` y `CAJA-8` de [flujo-y-reglas](../flujo-y-reglas.md) |
| **Reglas** | Es la dueña de `CAJA-8` y, con la spec 1, de `CAJA-3` |
| **Depende de** | [SPEC-VENT-001](../orquestacion-venta-compra/spec.md) (D8: `buscarCajaAbierta()`, el único lugar donde se busca la caja) |
| **Habilita** | Que varias personas usen la caja del depósito a la vez: el mostrador, la facturación de pedidos (spec 9), los pendientes de entregas (spec 11). Las rendiciones de la calle no: las recibe solo el cajero de turno (spec 20, D12). Cierra el ítem "Caja compartida" del [ROADMAP](../../../docs/ROADMAP.md) |

### Historial de cambios

| Versión | Fecha | Cambios |
| 1.1.1 | 2026-12-06 | **Spec aprobada por el usuario** (06/12/2026): aprobó el texto completo, con las decisiones y las propuestas de las versiones anteriores. Sin cambios de contenido. |
|---|---|---|
| 1.0.0 | 2026-12-06 | Borrador. Sale de revisar el día completo de un proveedor con local: con el mostrador y el depósito en la misma sucursal, hoy una sola persona (la que abrió la caja) cobra el mostrador, factura todos los pedidos, recibe las rendiciones y resuelve los pendientes. El usuario pidió escribir esta spec. |
| 1.1.0 | 2026-12-06 | El usuario aprobó Q1 a Q4. **Decisión del usuario: la rendición de la calle se hace siempre al cajero de turno**, quien abrió la caja: con la opción prendida, recibir rendiciones, dar cambio y anular cobros a rendir no se comparten (D2, D10; spec 20, 1.5.0). Falta que apruebe el texto. |

---

## 1. Objetivo

Que los empleados de una sucursal que pueden manejar la caja (`caja:set`) trabajen **todos con la caja abierta de la sucursal**, en lugar de que solo pueda cobrar quien la abrió. Cada movimiento guarda quién lo hizo, y la caja se cierra una vez, con un solo arqueo.

**Para quién:**
- Comercios con más de una persona cobrando a la vez: dos puestos en el mostrador, o una cajera y una administrativa que factura o cobra cuentas corrientes.
- El proveedor con local: la caja del depósito cobra el mostrador, factura los pedidos y recibe las rendiciones de la calle.

**Éxito:**
1. Laura abre la caja de Casa Central a las 7:30. Sofía, también con `caja:set` y asignada a Casa Central, cobra ventas del mostrador en esa misma caja. Marta factura pedidos. La rendición de Juan la recibe Laura, la cajera de turno. Cada movimiento dice quién lo hizo.
2. Al mediodía Laura sale a almorzar y la caja sigue funcionando.
3. A la noche Marta cierra la caja: cuenta el efectivo y el arqueo muestra lo esperado, lo contado, la diferencia y el detalle por usuario.
4. Un comercio que no prende la opción sigue exactamente como hoy.

---

## 2. Estado actual del código

Relevado el 06/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | **Una caja abierta por sucursal:** abrir se rechaza si hay otra abierta en la sucursal, de cualquier usuario ("Hay una caja abierta por {nombre}. Cerrá el turno anterior antes de abrir una nueva caja"). | `src/app/api/caja/route.ts:739-797` |
| E2 | **Solo quien abrió la caja la usa:** ventas, cobro de ventas diferidas, cobros de cuenta corriente, pagos a proveedores, gastos, compras, NC y ND buscan la caja por `UsuarioAperturaId`. Los demás reciben "No tenés una caja abierta". | `comprobantes/route.ts:312-318`, `cobros/[id]/route.ts:64-71`, `CtaCteCliente/route.ts:271-276`, `proveedores/cta-cte/route.ts:184`, `gastos/route.ts:151`, `compras/route.ts:115`, `comprobantes/nota-credito/route.ts:117`, `comprobantes/nota-debito/route.ts:107` |
| E3 | La spec 1 (D8) junta esas búsquedas en `buscarCajaAbierta()` y dice: "Cuando llegue la caja compartida del ROADMAP, solo cambia este helper". | [SPEC-VENT-001](../orquestacion-venta-compra/spec.md) D8 |
| E4 | Las búsquedas no usan el mismo filtro de "abierta": unas piden `UsuarioCierreId: null` y otras `FechaCierre: null`. | `comprobantes/route.ts:316`, `nota-credito/route.ts:117`, `caja/route.ts:745` |
| E5 | La pantalla de caja muestra la caja abierta de la sucursal a cualquiera, y a quien no la abrió le crea el aviso "La caja está abierta por {nombre}. Por favor, realizá el cierre antes de comenzar tu turno". | `caja/route.ts:256-380` (aviso en `:348-376`) |
| E6 | Cerrar toma la caja abierta de la sucursal, de cualquier usuario, y guarda quién la cerró. | `caja/route.ts:907-960` |
| E7 | **Antes de cerrar, cuenta las facturas pendientes de cobro de todo el comercio, sin filtrar por sucursal:** una factura pendiente en otra sucursal bloquea el cierre. | `caja/route.ts:925-945` |
| E8 | Cada `Movimiento` guarda `UsuarioId`. `Gasto` y `DetalleCaja` no guardan usuario. | `prisma/schema.prisma` (`Movimiento`, `Gasto`, `DetalleCaja`) |
| E9 | Con **puesto de caja separado**, quien no tiene caja factura en diferido y el cajero cobra en Caja › Cobros (`Configuracion.PuestoCajaSeparado`). | [docs/modules/caja.md](../../../docs/modules/caja.md) §1 |
| E10 | Abrir y cerrar la caja piden `caja:set`; vender pide `ventas:set` y tener la caja abierta. | `caja/route.ts:705-710` y `:870-875`, `comprobantes/route.ts:43` |

---

## 3. Alcance

**Incluye:**
- La opción **"Caja compartida"** por comercio (`Configuracion.CajaCompartida`), apagada por defecto.
- Con la opción prendida, `buscarCajaAbierta()` devuelve la caja abierta de la sucursal a cualquier usuario de esa sucursal con `caja:set`.
- Quién hizo cada movimiento y cada gasto, y el detalle **por usuario** en la caja, en el reporte imprimible y en el email de cierre.
- El aviso de "caja abierta por otro", según la opción.
- Dos arreglos que valen con la opción prendida o apagada: un solo filtro de caja abierta (E4) y el control de pendientes del cierre por sucursal (E7).

**No incluye:**
- Varias cajas abiertas en una sucursal (un cajón por puesto): sigue `CAJA-1`.
- Arqueos por usuario o un relevo de turno con conteo intermedio (Q2, Q3).
- Cambios en el puesto de caja separado y la venta diferida.
- Las cobranzas de la calle: van a rendir (spec 20, `CAJA-1`).
- Permisos nuevos (Q4).

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | Opción por comercio | `Configuracion.CajaCompartida Boolean @default(false)`, en Configuración › Ventas › Caja y pagos: **"Caja compartida: todos los usuarios de la sucursal con permiso de caja usan la caja abierta"**. Apagada, todo sigue como hoy: solo quien abrió la caja la usa. Se puede cambiar con la caja abierta y vale desde la próxima operación (Q1). | ✅ Aprobada (06/12/2026) |
| D2 | Quién la usa | Con la opción prendida, la caja abierta de la sucursal la usa cualquier usuario **que puede trabajar en esa sucursal** (`verifyUserBranchAccess`: asignado con `UsuarioSucursal`, o administrador) y tiene **`caja:set`**. Vale para todo lo que hoy exige tener la caja abierta: vender cobrando, cobrar ventas diferidas, cobros de cuenta corriente, pagos a proveedores, gastos, compras, NC y ND. Cada ruta sigue pidiendo su propio permiso (`ventas:set`, `compras:set`…). Quien no tiene `caja:set` sigue como hoy: vende en diferido si el comercio usa puesto de caja separado.<br>**Excepción (decisión del usuario, 06/12/2026):** recibir las rendiciones de la calle, dar cambio y anular cobros a rendir quedan para el **cajero de turno**, quien abrió la caja (spec 20, D12; `CAJA-7`). | ✅ Aprobada (06/12/2026) |
| D3 | `buscarCajaAbierta()` | El helper de la spec 1 (D8) decide según la opción. **Apagada:** la caja que el usuario abrió en esa sucursal (como hoy); si la tiene abierta en otra, "Tu caja está abierta en {sucursal}: cambiá a esa sucursal". **Prendida:** la caja abierta de la sucursal de la operación (`CAJA-3`), si el usuario cumple D2; sin `caja:set`, el mensaje de hoy de cada ruta. Un solo filtro de caja abierta, `FechaCierre: null` (E4). Ninguna ruta busca la caja por su cuenta. | ✅ Aprobada (06/12/2026) |
| D4 | Quién hizo cada cosa (`CAJA-8`) | `Movimiento.UsuarioId` ya existe: guarda **el usuario que opera**, no el que abrió la caja. Se suma `Gasto.UsuarioId BigInt?` (vacío en los anteriores). Los comprobantes ya guardan su usuario. | ✅ Aprobada (06/12/2026) |
| D5 | Pantalla de caja | Columna **"Usuario"** en los movimientos y en los gastos, y un resumen **"Por usuario"**: lo que entró y salió por cada medio de pago, por persona. Abajo, el arqueo de siempre. Con la opción apagada, el resumen tiene una sola persona y no se muestra. | ✅ Aprobada (06/12/2026) |
| D6 | Abrir y cerrar | **Abrir:** como hoy, una sola caja por sucursal (`CAJA-1`), con el aviso de quién la tiene abierta. **Cerrar:** cualquier usuario con `caja:set` que puede trabajar en la sucursal, como hoy (E6). El arqueo es **uno solo**: el efectivo contado contra el esperado de toda la caja. La diferencia es de la caja, no de un usuario (Q2). El control de pendientes antes de cerrar cuenta solo las facturas pendientes **de esa sucursal** (E7), con la opción prendida o apagada. | ✅ Aprobada (06/12/2026) |
| D7 | Aviso de caja abierta por otro | **Apagada:** como hoy, "La caja está abierta por Laura. Por favor, realizá el cierre antes de comenzar tu turno". **Prendida:** sin aviso; la pantalla dice "Caja abierta por Laura a las 7:30 · la usan todos los de la sucursal". | ✅ Aprobada (06/12/2026) |
| D8 | Reportes | El reporte imprimible y el email de cierre (`NotificacionesCierreCaja`) suman el bloque "Por usuario" (D5). El historial de cajas muestra quién abrió y quién cerró, como hoy. | ✅ Aprobada (06/12/2026) |
| D9 | Varias sucursales | La caja es siempre la de la sucursal de la operación (`CAJA-3`): con la opción prendida, un usuario que trabaja en dos sucursales usa la caja de la sucursal activa. `CAJA-4` (un usuario no abre dos cajas) sigue igual. | ✅ Aprobada (06/12/2026) |
| D10 | Núcleo y portal | No pregunta por el tipo de comercio (`SIS-4`). En el portal, facturar pedidos (spec 9), resolver los pendientes de entregas (spec 11) pasan a poder hacerlos todos los que tienen `caja:set` en el depósito, **sin cambiar esas specs**: ya piden "la caja abierta de la sucursal que el usuario puede usar" (`CAJA-3`). **Recibir rendiciones (spec 20) no**: las recibe solo el cajero de turno (decisión del usuario, 06/12/2026). | ✅ Aprobada (06/12/2026) |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
model Configuracion {
  // ...campos actuales
  /// Todos los usuarios de la sucursal con caja:set usan la caja abierta (SPEC-CAJA-001 D1)
  CajaCompartida Boolean @default(false)
}

model Gasto {
  // ...campos actuales
  /// Quién registró el gasto (SPEC-CAJA-001 D4). Vacío en los anteriores.
  UsuarioId BigInt?
  Usuario   Usuario? @relation(fields: [UsuarioId], references: [Id], onUpdate: NoAction)

  @@index([UsuarioId])
}
```

La migración no toca datos: `CajaCompartida` nace apagada en todos los comercios.

### 5.2 Rutas

| Ruta | Métodos | Permiso | Cambio |
|---|---|---|---|
| `/api/admin/configuracion/preferencias-venta` (existente) | GET · PUT | El de hoy | Suma `cajaCompartida`. |
| `/api/caja` (existente) | GET | `caja:get` | `?soloAbierta=true` devuelve `compartida` y `puedeUsarla`, y el aviso según D7; `?id=` suma el resumen por usuario (D5). |
| `/api/caja` (existente) | PATCH `accion=cerrar` | `caja:set` | El control de pendientes filtra por la sucursal (D6). |
| Ventas, cobros, cuenta corriente, pagos a proveedores, gastos, compras, NC y ND (existentes) | — | Los de hoy | Sin cambios propios: usan `buscarCajaAbierta()` desde la spec 1. Gastos guarda `UsuarioId`. |

Los cambios van a [docs/API.md](../../../docs/API.md).

### 5.3 Reglas

1. **R1 — Una caja por sucursal (`CAJA-1`):** la opción no abre una segunda caja; la comparte.
2. **R2 — Nunca la caja de otra sucursal (`CAJA-3`):** la caja es la de la sucursal de la operación.
3. **R3 — Apagada, igual que hoy:** con la opción apagada, cada ruta se comporta exactamente como antes (tests de caracterización).
4. **R4 — Cada movimiento con su usuario (`CAJA-8`):** el usuario que opera queda en el movimiento o en el gasto, no el que abrió la caja.
5. **R5 — `caja:set` para usarla:** sin ese permiso, nadie usa la caja que abrió otro.
6. **R6 — Un arqueo por caja:** el cierre cuenta el efectivo de toda la caja.
7. **R7 — Multi-tenant:** la caja, la configuración y los usuarios son del comercio de la sesión.

### 5.4 Interfaz

- **Configuración › Ventas › Caja y pagos:** el interruptor "Caja compartida", con la ayuda "Todos los usuarios de la sucursal con permiso de caja cobran, gastan y cierran con la caja abierta. Cada movimiento queda con su usuario".
- **Caja actual:** "Abierta por Laura a las 7:30 · compartida", la columna "Usuario" y el resumen "Por usuario" (D5). El cierre, igual que hoy.
- **POS y pantallas que cobran:** sin cambios. Quien no puede usar la caja ve el mensaje de hoy.
- **Reporte imprimible y email de cierre:** el bloque "Por usuario".

---

## 6. Criterios de aceptación

```gherkin
Feature: Caja compartida por los empleados de la sucursal

  Scenario: Dos personas cobran en la misma caja
    Given la caja compartida está prendida
    And Laura abrió la caja de Casa Central
    And Sofía tiene caja:set y está asignada a Casa Central
    When Sofía cobra una venta de $12.000 en efectivo
    Then la venta entra en la caja que abrió Laura
    And el movimiento queda a nombre de Sofía

  Scenario: Facturar un pedido con la caja de otra persona
    Given la caja compartida está prendida y Laura tiene la caja de Casa Central abierta
    And Marta tiene caja:set y ventas:set en Casa Central
    When Marta factura un pedido desde Caja › Cobros › Pedidos para facturar
    Then la factura entra en esa caja a nombre de Marta

  Scenario: Sin permiso de caja
    Given la caja compartida está prendida
    And Pedro tiene ventas:set pero no caja:set
    When Pedro intenta vender cobrando
    Then recibe "No tenés una caja abierta"
    And con puesto de caja separado puede vender en diferido, como hoy

  Scenario: Usuario de otra sucursal
    Given la caja compartida está prendida
    And Ana tiene caja:set pero solo trabaja en Depósito Sur
    Then Ana no puede usar la caja de Casa Central

  Scenario: Opción apagada
    Given la caja compartida está apagada y Laura abrió la caja
    When Sofía intenta cobrar
    Then recibe "No tenés una caja abierta", como hoy
    And la pantalla de caja le muestra el aviso de cerrar antes de su turno

  Scenario: Gasto con su usuario
    Given la caja compartida está prendida
    When Sofía registra un gasto de $3.000
    Then el gasto queda en la caja abierta a nombre de Sofía

  Scenario: Cierre con un solo arqueo
    Given en la caja cobraron Laura, Sofía y Marta
    When Marta cierra la caja con $150.000 contados
    Then el arqueo compara los $150.000 con el efectivo esperado de toda la caja
    And el reporte muestra lo que cobró cada una

  Scenario: Una factura pendiente en otra sucursal no bloquea el cierre
    Given hay una factura pendiente de cobro en Depósito Sur
    When se cierra la caja de Casa Central
    Then el cierre no se bloquea por esa factura

  Scenario: Recibir una rendición: solo el cajero de turno
    Given la caja compartida está prendida y Laura tiene la caja abierta
    When Marta, con caja:set, intenta recibir la rendición de Juan
    Then la ruta responde 403 con "La rendición la recibe Laura, que tiene la caja abierta"
    And cuando Laura la recibe, los cobros entran en esa caja con Juan como usuario de cada cobro
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Caracterización (antes de tocar) | Con la opción apagada, cada ruta que usa la caja responde igual que hoy: la abrió el usuario, la abrió otro, ninguna abierta, abierta en otra sucursal (R3). |
| Unitario (`src/lib/caja/buscarCajaAbierta.test.ts`, se amplía) | Opción apagada y prendida; con y sin `caja:set`; usuario de otra sucursal; caja cerrada con `FechaCierre`; multi-tenant. |
| API (`caja/route.test.ts`, `gastos/route.test.ts`, con el patrón de `marcas/route.test.ts`) | Aviso según la opción (D7), resumen por usuario (D5), pendientes por sucursal (D6), `Gasto.UsuarioId` (D4). |
| Componente | El interruptor en Configuración, la columna "Usuario" y el resumen "Por usuario". |
| E2E | La fase 7 (caja) suma dos usuarios cobrando en la misma caja y el cierre con el detalle por usuario. Toca la caja, las ventas y los gastos: suite completa al cerrar (fases 7, 8 y 9 incluidas). |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/caja src/app/api/caja src/app/api/gastos src/app/api/comprobantes
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate        # Configuracion.CajaCompartida y Gasto.UsuarioId (la aplica el líder)
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_caja_compartida` | §5.1. |
| `src/lib/caja/buscarCajaAbierta.ts` (de la spec 1) | D3. |
| `src/app/api/caja/route.ts` | Aviso (D7), resumen por usuario (D5) y pendientes por sucursal (D6). |
| `src/app/api/gastos/route.ts` | `UsuarioId` (D4). |
| `src/app/api/admin/configuracion/preferencias-venta/route.ts`, `src/components/configuracion/ventas/ConfiguracionCaja.tsx` | El interruptor (D1). |
| `src/components/caja/CajaActual.tsx`, `ReporteCajaImprimible.tsx`, `src/lib/caja/emailCierre.ts` | Columna, resumen y reportes (D5, D8). |
| `src/hooks/useCaja.ts` | `compartida` y `puedeUsarla`. |
| `docs/modules/caja.md`, `docs/API.md`, `docs/ROADMAP.md` | Documentación. |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md). La decisión de qué caja usar vive solo en `buscarCajaAbierta()`; ninguna ruta repite la regla. Textos simples: "Caja compartida", "Abierta por Laura a las 7:30", "Por usuario".

---

## 11. Límites

- **Siempre:** caracterizar las rutas con la opción apagada antes de tocar el helper; la suite completa de E2E al cerrar.
- **Preguntar antes:** varias cajas por sucursal; un arqueo por usuario; prender la opción por defecto.
- **Nunca:** usar la caja de otra sucursal; dejar que alguien sin `caja:set` use la caja de otro; cambiar el comportamiento con la opción apagada.

---

## 12. Preguntas resueltas (06/12/2026)

**Aprobadas por el usuario el 06/12/2026**, con la propuesta.

| # | Pregunta | Decisión |
|---|---|---|
| Q1 | ¿La caja compartida viene prendida o apagada? | **Apagada**: así no cambia nada en los comercios de hoy, que trabajan por turnos ("cerrá antes de tu turno"). La prende el administrador; el onboarding del Plan Proveedor puede sugerirla. |
| Q2 | ¿Hace falta un arqueo por usuario? | **No**: el efectivo está en un solo cajón y se cuenta una vez. El resumen "Por usuario" sirve para controlar quién cobró qué. |
| Q3 | ¿Un relevo de turno sin cerrar la caja (contar a mitad del día)? | **No en esta spec**: para cortar el turno se cierra y se abre, como hoy. |
| Q4 | ¿Hace falta un permiso nuevo para usar la caja de otro? | **No**: `caja:set` ya significa manejar la caja (abrirla y cerrarla). Si alguien no debe cobrar, no tiene `caja:set`. |
