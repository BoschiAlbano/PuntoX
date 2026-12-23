# 🧾 Especificación funcional (SDD): Núcleo transversal de cajas — `TURNO_UNICO` y `COMPARTIDA`

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-CAJA-001` *(núcleo)* |
| **Versión** | `2.2.1` |
| **Estado** | 🟢 **IMPLEMENTADA en DEV** (10–11/12/2026), con la migración aplicada en la base de prueba y la E2E completa en verde. Aprobada por Albano el 10/12/2026 (2.2.0); unicidad de caja abierta con locks de Postgres (como SPEC-COR-001 D5). **`COMPARTIDA` (y `POR_USUARIO`, de SPEC-CAJA-002) siguen bloqueadas en producción hasta el gate fiscal SPEC-FISC-003**; T05C pasó a SPEC-PAGO-001 |
| **Fecha de actualización** | 2026-12-11 |
| **Clasificación** | Núcleo transversal del producto; disponible para todo tenant, sin condición por tipo de comercio ni habilitación del Portal de Proveedores |
| **Módulos relacionados** | Caja, configuración general del comercio y sucursal, Ventas/POS, cobros, cuenta corriente, pagos, gastos, compras, comprobantes, roles, permisos, notificaciones y reportes. Portal B2B y calle sólo consumen interfaces comunes donde corresponda |
| **Mapa** | Núcleo general de PuntoX. Se mantiene el enlace histórico en [Portal de Proveedores](../README.md), número 26, porque allí se originó y el índice del roadmap sigue las dependencias; eso no hace al Portal propietario ni requisito |
| **Reglas** | Es la dueña de `CAJA-8` y, con la spec 1, de `CAJA-3` |
| **Plan técnico** | [plan.md](plan.md) vigente · [plan-v1-obsoleto.md](plan-v1-obsoleto.md) antecedente histórico |
| **Tareas** | [task.md](task.md) — aprobadas el 10/12/2026 y ejecutadas (T01–T21); unicidad de caja abierta con locks de Postgres · [caracterizacion.md](caracterizacion.md) |
| **Depende de** | Contrato común de caja por sucursal y `buscarCajaAbierta()` de [SPEC-VENT-001](../orquestacion-venta-compra/spec.md), sin dependencia de `Tenant.Tipo`, B2B o módulos de proveedores |
| **Habilita** | Modalidades generales `TURNO_UNICO` y `COMPARTIDA`, supervisión y reportes para todo comercio PuntoX. Los módulos comerciales, incluido Portal B2B y calle, consumen la misma caja mediante interfaces comunes; sus reglas particulares siguen en sus specs |

**Nota de vigencia:** desde v2.0.1, los escenarios y requisitos normativos vigentes son §§1–13 y las decisiones preservadas en §13.7. Los apartados históricos de versiones previas se conservan como trazabilidad; no desplazan esos requisitos vigentes.

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-06 | Borrador. Sale de revisar el día completo de un proveedor con local: con el mostrador y el depósito en la misma sucursal, hoy una sola persona (la que abrió la caja) cobra el mostrador, factura todos los pedidos, recibe las rendiciones y resuelve los pendientes. El usuario pidió escribir esta spec. |
| 1.1.0 | 2026-12-06 | El usuario aprobó Q1 a Q4. **Decisión del usuario: la rendición de la calle se hace siempre al cajero de turno**, quien abrió la caja: con la opción prendida, recibir rendiciones, dar cambio y anular cobros a rendir no se comparten (D2, D10; spec 20, 1.5.0). Falta que apruebe el texto. |
| 1.1.1 | 2026-12-06 | **Spec aprobada por el usuario** (06/12/2026): aprobó el texto completo, con las decisiones y las propuestas de las versiones anteriores. Sin cambios de contenido. |
| 2.0.1 | 2026-12-09 | Consolidación integral posterior a PLAN-01: reglas actuales integradas en alcance, decisiones, modelo, rutas, interfaz, criterios, pruebas y límites; se elimina precedencia operativa de un anexo para evitar instrucciones contradictorias. Se aclara el ajuste visible “Separar venta y cobro”, independiente de la modalidad. No se declara aprobación conjunta de Albano. |
| 2.1.0 | 2026-12-09 | Aprobación funcional conjunta confirmada por el usuario con autorización de Albano. Se aprueba el carácter transversal, modalidades de etapa 1, reglas financieras, alcance y experiencia descritos. No implica aprobación del plan técnico ni autorización para implementar o migrar. |
| 2.1.1 | 2026-12-09 | Aclaraciones editoriales para distinguir historial de reglas vigentes y sustituir ejemplos de interruptor por selección de modalidad. No cambia comportamiento, alcance ni decisiones funcionales aprobadas. |
| 2.1.2 | 2026-12-10 | Aclara que, si se revoca el permiso, se deshabilita o pierde acceso a sucursal la persona responsable de una caja COMPARTIDA, se suspende toda escritura ordinaria de la sesión para todos los operadores; el cierre excepcional supervisado se mantiene. Refleja GO arquitectónico y revisión final pendiente; no cambia las decisiones aprobadas. |
| 2.1.3 | 2026-12-10 | CONSOLIDACION-FINAL-01: consolida reconciliación de preferencias legacy por fuente (T05/T05C), aislamiento/fecha/paginación/resumen diario y criterios de impresión/email, sin modificar reglas funcionales aprobadas. Se explicita decisión de unicidad pendiente conjunta como bloqueo de T03 y conexión con backlog CTA/Analytics/SEC-TARJETA-01. No implementada. |
| 2.2.0 | 2026-12-10 | **Decisiones de Albano al revisar:** (1) `CAJA-4` cambia: un usuario puede tener **una caja abierta en cada sucursal** a la vez (antes, una en todo el tenant). (2) `ADMINISTRADOR` y `SUPERADMIN` ven las cajas abiertas y tienen todas las capacidades de `caja_supervision` (consulta y cierre excepcional) sin asignación de rol; `SUPERADMIN` ya no queda excluido. (3) Se confirman `TURNO_UNICO` (predeterminada), `COMPARTIDA` y, en SPEC-CAJA-002, `POR_USUARIO`, y el resto de la spec tal como está. (4) Unicidad de caja abierta con locks de Postgres, como SPEC-COR-001 D5 (destraba T03). **Spec aprobada.** |
| 2.2.1 | 2026-12-10 | **Decisiones de Albano durante la implementación:** (1) los gastos y los pagos a proveedor con medio cuenta corriente se rechazan (un gasto no tiene acreedor; pagar deuda con deuda no es dinero). (2) La venta del puesto separado (venta diferida) exige `ventas:set` y acceso a la sucursal, no `caja:set`: quien vende no cobra. |
| 2.2.1 (implementada) | 2026-12-11 | **Implementación en DEV (10–11/12/2026), sin cambios de reglas.** T01–T21 hechas: modelo y migración `20261210120000_caja_nucleo_transversal` (aplicada en la base de prueba el 11/12/2026, con autorización de Albano), `caja_supervision`, modalidad por comercio y sucursal, resolver de sesión con locks de Postgres, writers financieros, clasificador y snapshot v1, cierre atómico con arqueo, UI e informes. Concurrencia real en PostgreSQL (`caja.concurrent.test.ts`, 32/32) y E2E completa (login + fases 1–13: 153 pasaron, 1 salteado). Decisión de Albano del 11/12/2026: en el contado del cierre el punto es separador de miles y la coma, decimal. **No levanta el gate productivo:** `COMPARTIDA` y `POR_USUARIO` siguen bloqueadas en producción hasta completar SPEC-FISC-003. Detalle por tarea en [task.md](task.md). |

---

## 1. Objetivo

Definir para todo PuntoX las modalidades generales de caja `TURNO_UNICO` y `COMPARTIDA`, sin depender del tipo de tenant ni del Portal de Proveedores. En `COMPARTIDA`, los empleados autorizados de una sucursal operan con la misma caja; en `TURNO_UNICO`, opera el responsable. Cada movimiento conserva quién lo hizo, y la sesión se cierra con un solo arqueo.

**Para quién:**
- Comercios con más de una persona cobrando a la vez: dos puestos en el mostrador, o una cajera y una administrativa que factura o cobra cuentas corrientes.
- Comercios de cualquier tipo en PuntoX; los proveedores con local también pueden usar la caja común.

**Éxito:**
1. Laura abre la caja de Casa Central a las 7:30. Sofía, también con `caja:set` y asignada a Casa Central, cobra ventas del mostrador en esa misma caja. Marta factura pedidos. La rendición de Juan la recibe Laura, la cajera de turno. Cada movimiento dice quién lo hizo.
2. Al mediodía Laura sale a almorzar y la caja sigue funcionando.
3. Sólo Laura, como responsable, cierra ordinariamente. Si pierde autorización, un supervisor autorizado puede cerrar excepcionalmente con motivo obligatorio y auditoría.
4. Un comercio general sin Portal de Proveedores configura y utiliza las mismas modalidades del núcleo.

La habilitación del Portal de Proveedores no es requisito para configurar o utilizar estas modalidades. B2B, preventa, reparto y autoventa no son dependencias del núcleo; cuando corresponda, integran sus operaciones mediante los contratos comunes de caja.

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
- Modalidad predeterminada del tenant y sobrescritura por sucursal, ambas en configuración general del comercio. `TURNO_UNICO` es predeterminada; `COMPARTIDA` está disponible a todo tenant.
- Consulta efectiva/origen heredado o propio, controles para volver a heredar y bloqueo por cajas abiertas; cambios de modalidad y aperturas serializados.
- Operación exclusiva/compartida, supervisión de lectura y cierres ordinarios/excepcionales con alcance tenant y sucursal.
- Autoría de movimientos/gastos, integridad financiera, arqueo, control de pendientes por sucursal y reportes financieros completos.
- Integración del núcleo en las pantallas generales actuales de configuración, sucursales, roles y Caja, sin depender de tipos o módulos comerciales.

**No incluye:**
- Varias cajas propias simultáneas por sucursal: corresponden a SPEC-CAJA-002; queda preparado el contrato extensible.
- Arqueos por usuario o un relevo de turno con conteo intermedio (Q2, Q3).
- Cambio de contratos o comportamiento comercial de `PuestoCajaSeparado`; sólo se actualiza su etiqueta visible a “Separar venta y cobro”.
- Las cobranzas de la calle: van a rendir (spec 20, `CAJA-1`).
- Caja por usuario, monitor multicaja y consolidados de sucursal/tenant (SPEC-CAJA-002).

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | Modalidad efectiva | `TURNO_UNICO` por defecto en el tenant y modalidad opcional por sucursal (propia o heredada). `CajaCompartida` no existe en Prisma y no se usa ni se migra. En UI se gestiona en Configuración › Ventas › Caja y pagos y Sucursales. Modalidad efectiva no cambia si hay cajas abiertas afectadas. | ✅ Rediseñada (PLAN-01) |
| D2 | Quién opera | `TURNO_UNICO`: responsable de apertura con acceso vigente y `caja:set`. `COMPARTIDA`: usuario con acceso a sucursal, `caja:set` y permiso funcional específico. Rendiciones, dar cambio y anular cobros a rendir permanecen con el cajero de turno conforme a su spec. | ✅ Aprobada con ajustes v2 |
| D3 | Resolución de caja | El helper común resuelve caja con `TenantId`, sucursal, `FechaCierre: null`, modo y capacidades del usuario. `TURNO_UNICO` sólo resuelve caja propia del responsable; `COMPARTIDA`, caja de sucursal si el usuario está autorizado. Una operación nunca usa otra sucursal. Cada consumidor conserva su permiso funcional; ninguna ruta replica el selector. |
| D4 | Quién hizo cada cosa (`CAJA-8`) | `Movimiento.UsuarioId` ya existe: guarda **el usuario que opera**, no el que abrió la caja. Se suma `Gasto.UsuarioId BigInt?` (vacío en los anteriores). Los comprobantes ya guardan su usuario. | ✅ Aprobada (06/12/2026) |
| D5 | Pantalla y resumen | Columna de operador en movimientos y gastos, y resumen por operador de entradas/salidas por cada medio en `COMPARTIDA`; suma todos los movimientos pertinentes (sin truncar en 50) y considera pagos mixtos. Reutilizar totales consistentes en pantalla, reporte imprimible y email. El arqueo sigue siendo uno por caja. |
| D6 | Apertura y cierre | Etapa 1: una caja por sucursal. Cierre ordinario sólo por responsable de apertura que conserve `caja:set`, estado habilitado y acceso; operador con permiso no cierra caja ajena. Supervisor autorizado puede cierre excepcional con motivo obligatorio, arqueo y auditoría. Diferencia exige motivo. Si la persona responsable pierde autorización, es deshabilitada o pierde acceso, se suspenden nuevas escrituras y el cierre ordinario para toda la sesión COMPARTIDA, incluso de otros operadores; sólo queda el cierre excepcional supervisado hasta que se restituya acceso. | ✅ Rediseñada (PLAN-01) |
| D7 | Aviso y capacidades | Informar responsable, modalidad y estado. En TURNO_UNICO un empleado no autorizado no recibe instrucción de cerrar caja ajena; explicar quién puede cerrar y si existe supervisión. En COMPARTIDA mostrar que puede operar sólo si reúne permisos. Consulta, operación, responsabilidad, cierre ordinario y excepcional son capacidades distintas. |
| D8 | Reportes | El reporte imprimible y el email de cierre (`NotificacionesCierreCaja`) suman el bloque "Por usuario" (D5). El historial de cajas muestra quién abrió y quién cerró, como hoy. | ✅ Aprobada (06/12/2026) |
| D9 | Varias sucursales | La caja es de la sucursal de la operación (`CAJA-3`). CAJA-4: máximo una caja propia abierta por usuario en cada sucursal; puede tener cajas abiertas en distintas sucursales (2.2.0). La configuración efectiva se determina por sucursal. |
| D10 | Núcleo e integraciones | Caja es transversal y no depende de `Tenant.Tipo` ni del Portal. Módulos comerciales usan los contratos comunes; reglas propias (incluidas rendiciones) siguen en sus specs y no se trasladan al núcleo. | ✅ Aprobada con alcance transversal |

---

## 5. Diseño técnico

La implementación usa los contratos comunes de caja; este documento especifica el comportamiento, no habilita una dependencia hacia Portal de Proveedores. El campo visible `PuestoCajaSeparado` conserva contrato y lógica existentes, pero la etiqueta y ayuda pasan a expresar “Separar venta y cobro”. Es independiente de la modalidad de sesión.

### 5.1 Modelo de datos

No existe `Configuracion.CajaCompartida`. El contrato aditivo definitivo —modalidad tenant/sucursal/sesión, autoría nullable de gasto, arqueo, clase/motivo del cierre y snapshot de reportes— está fijado en [PLAN-01](plan.md), con nombres, tipos, relaciones, defaults e índices. Aperturas anteriores resuelven `TURNO_UNICO`; no backfill de autoría ficticia ni modificación retrospectiva de saldos o arqueos cerrados.

```prisma
model Gasto {
  // ...campos actuales
  /// Quién registró el gasto (SPEC-CAJA-001 D4). Vacío en los anteriores.
  UsuarioId BigInt?
  Usuario   Usuario? @relation(fields: [UsuarioId], references: [Id], onUpdate: NoAction)

  @@index([UsuarioId])
}
```

La evolución de configuración es aditiva y no presupone `CajaCompartida`. Los registros existentes resuelven `TURNO_UNICO` como modalidad inicial. La modalidad efectiva de cada sesión se persiste para que cambios futuros no reinterpreten la sesión.

### 5.2 Rutas

| Ruta | Métodos | Permiso | Cambio |
|---|---|---|---|
| `/api/configuracion` (existente) | GET · PUT | permisos de configuración existentes | Leer/guardar modalidad predeterminada junto con preferencias Caja y pagos; no usar `/api/admin/configuracion/preferencias-venta`. |
| APIs de sucursal existentes | GET · POST/PUT | permisos actuales de sucursales | Resolver modo propio/heredado/efectivo con validación de modalidad y bloqueo por caja abierta. |
| `/api/caja` y `/api/cajas` (existentes) | GET · POST · PATCH | operación `caja:set`; lectura `caja:get`; supervisión separada | Estado/capacidades separadas; abrir con lock; GET supervisora acotada; cierre ordinario/excepcional, arqueo persistido y bloqueo de escrituras cerradas. |
| Consumidores financieros existentes | — | `caja:set` y permiso funcional propio | Reutilizan el único resolver de caja autorizada; checks transaccionales contra sesión abierta y `TenantId`/`SucursalId`. |
| `/api/gastos` (existente) | GET · POST · PUT · DELETE | `caja:get` / `caja:set` más alcance de autoría | Autoría nueva sólo en gastos nuevos; escrituras sólo con caja abierta; bloqueo de cambios ajenos y sesiones cerradas. |

Los cambios van a [docs/API.md](../../../docs/API.md).

### 5.3 Reglas

1. **R1 — Una caja por sucursal (`CAJA-1`):** aplica en TURNO_UNICO y COMPARTIDA en etapa 1.
2. **R2 — Nunca la caja de otra sucursal (`CAJA-3`):** la caja es la de la sucursal de la operación.
3. **R3 — Predeterminada TURNO_UNICO:** conserva propiedad exclusiva del responsable, salvo cierres/diferencias e integridad que cambian expresamente en esta spec.
4. **R4 — Cada movimiento con su usuario (`CAJA-8`):** el usuario que opera queda en el movimiento o en el gasto, no el que abrió la caja.
5. **R5 — Operación autorizada:** caja:set, acceso de sucursal y permiso funcional; supervisión no implica operación financiera.
6. **R6 — Un arqueo por caja:** el cierre cuenta el efectivo de toda la caja.
7. **R7 — Multi-tenant:** caja, configuración y usuarios salen del tenant de sesión; cada consulta/escritura valida sucursal autorizada.

### 5.4 Interfaz

- **Configuración › Ventas › Caja y pagos:** selector de modalidad predeterminada, alcance sobre sucursales heredadas, permisos, bloqueo y confirmación; el actual `PuestoCajaSeparado` se muestra como **“Separar venta y cobro”**, manteniendo campo y comportamiento.
- **Sucursales:** modo propio/heredado, modalidad efectiva y opción para volver a heredar; señalar sucursales que bloquean un cambio.
- **Caja actual:** "Abierta por Laura a las 7:30 · compartida", la columna "Usuario" y el resumen "Por usuario" (D5). El cierre, igual que hoy.
- **Roles y permisos:** consulta de supervisión separada del cierre excepcional y de la operación financiera. ADMINISTRADOR y SUPERADMIN supervisan por defecto (consulta y cierre excepcional); empleados comunes no reciben supervisión.
- **POS y pantallas que cobran:** conservan su flujo y permiso funcional; usan la caja resuelta por el helper común. Quien no tiene capacidad recibe mensaje según el caso (sin caja, sin permiso, otra sucursal o caja de otro responsable).
- **Gastos, Cobros e Historial:** separar consulta de mutación y mostrar quién registró/cerró. Caja cerrada es sólo lectura.
- **Reporte imprimible y email de cierre:** el bloque "Por usuario".

---

## 6. Criterios de aceptación

```gherkin
Feature: Caja compartida por los empleados de la sucursal

  Scenario: Dos personas cobran en la misma caja
    Given la modalidad efectiva es COMPARTIDA
    And Laura abrió la caja de Casa Central
    And Sofía tiene caja:set y está asignada a Casa Central
    When Sofía cobra una venta de $12.000 en efectivo
    Then la venta entra en la caja que abrió Laura
    And el movimiento queda a nombre de Sofía

  Scenario: Facturar un pedido con la caja de otra persona
    Given la modalidad efectiva es COMPARTIDA y Laura tiene la caja de Casa Central abierta
    And Marta tiene caja:set y ventas:set en Casa Central
    When Marta factura un pedido desde Caja › Cobros › Pedidos para facturar
    Then la factura entra en esa caja a nombre de Marta

  Scenario: Sin permiso de caja
    Given la modalidad efectiva es COMPARTIDA
    And Pedro tiene ventas:set pero no caja:set
    When Pedro intenta vender cobrando
    Then recibe "No tenés una caja abierta"
    And con puesto de caja separado puede vender en diferido, como hoy

  Scenario: Usuario de otra sucursal
    Given la modalidad efectiva es COMPARTIDA
    And Ana tiene caja:set pero solo trabaja en Depósito Sur
    Then Ana no puede usar la caja de Casa Central

  Scenario: Modalidad TURNO_UNICO
    Given la modalidad es TURNO_UNICO y Laura abrió la caja
    When Sofía intenta cobrar sin ser responsable
    Then la operación se rechaza aunque tenga caja:set
    And la pantalla indica que Laura debe cerrar o que un supervisor autorizado puede intervenir

  Scenario: Gasto con su usuario
    Given la modalidad efectiva es COMPARTIDA
    When Sofía registra un gasto de $3.000
    Then el gasto queda en la caja abierta a nombre de Sofía

  Scenario: Cierre con un solo arqueo
    Given en la caja cobraron Laura, Sofía y Marta
    When Laura cierra ordinariamente con $150.000 contados
    Then el arqueo compara los $150.000 con el efectivo esperado de toda la caja
    And si hay diferencia exige motivo
    And el reporte muestra lo que cobró cada una

  Scenario: Operador compartido no cierra caja ajena
    Given la modalidad COMPARTIDA y Laura abrió la caja
    And Marta tiene caja:set y acceso a la sucursal
    When Marta intenta cerrar ordinariamente
    Then la acción no se presenta y la API rechaza el cierre

  Scenario: Cierre excepcional supervisado
    Given Laura ya no conserva autorización para operar
    And un supervisor autorizado consulta la sesión
    When realiza el cierre excepcional con arqueo y motivo
    Then el cierre identifica supervisor y responsable
    And guarda esperado, contado, diferencia y motivo

  Scenario: Datos financieros completos sin límite de página
    Given hay más de 50 movimientos y pagos mixtos
    When se consulta el resumen por usuario
    Then pantalla, reporte impreso y email suman todos los movimientos pertinentes una sola vez

  Scenario: Una factura pendiente en otra sucursal no bloquea el cierre
    Given hay una factura pendiente de cobro en Depósito Sur
    When se cierra la caja de Casa Central
    Then el cierre no se bloquea por esa factura

  Scenario: Recibir una rendición: solo el cajero de turno
    Given la modalidad efectiva es COMPARTIDA y Laura tiene la caja abierta
    When Marta, con caja:set, intenta recibir la rendición de Juan
    Then la ruta responde 403 con "La rendición la recibe Laura, que tiene la caja abierta"
    And cuando Laura la recibe, los cobros entran en esa caja con Juan como usuario de cada cobro
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Caracterización | Guardar contratos preexistentes de aperturas, mensajes y rutas financieras; donde cambie intencionalmente (cierre ajeno, motivo y modalidad) fijar el nuevo comportamiento aprobado. |
| Unitario (`src/lib/caja/buscarCajaAbierta.test.ts`, se amplía) | TURNO_UNICO/COMPARTIDA; permisos separados; usuario otra sucursal; caja cerrada; multi-tenant; elección efectiva heredada/propia. |
| API (`caja/route.test.ts`, `gastos/route.test.ts`, patrón `marcas/route.test.ts`) | Supervisión/acceso, capacidades, cierre responsable y excepcional, arqueo/motivo, pendientes por sucursal, autoría, caja cerrada y datos agregados completos. |
| Componente | El selector de modalidad en Configuración, la columna "Usuario" y el resumen "Por usuario". |
| E2E | La fase 7 (archivo `06-caja.spec.ts`) suma dos usuarios cobrando en la misma caja y el cierre con el detalle por usuario. Toca caja, ventas y gastos: suite completa al cerrar (fases 7, 8 y 9 incluidas). |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/caja src/app/api/caja src/app/api/gastos src/app/api/comprobantes
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate        # columnas aditivas de modalidad, sesión, autoría y arqueo; sólo DEV autorizado
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración aditiva | Modalidad de tenant/sucursal/sesión, gasto autor, arqueo y cierre excepcional (§5.1). |
| `src/lib/caja/buscarCajaAbierta.ts` | Resolver central por modalidad y capacidades. |
| `src/app/api/caja/route.ts`, `/api/cajas` | Apertura, consulta supervisora, resumen completo, pendientes, arqueo y cierre. |
| `src/app/api/gastos/route.ts` | Autoría y reglas de escritura/consulta por caja y autor. |
| `src/app/api/configuracion/route.ts`, `src/hooks/useConfiguracion.ts`, `src/components/configuracion/ventas/ConfiguracionCaja.tsx` | Modalidad tenant y copy “Separar venta y cobro”. |
| `src/app/api/sucursales/route.ts`, `src/app/api/sucursales/[id]/route.ts`, `src/components/sucursales/SucursalForm.tsx` | Modo heredado/propio, modalidad efectiva y bloqueo de cambio. |
| `src/lib/constants/permissions.ts`, `src/app/api/roles/route.ts`, `src/components/empleados/RolForm.tsx` | Módulo de supervisión y permisos desglosados. |
| `src/components/caja/CajaActual.tsx`, `CajaHistorialDetalleScreen.tsx`, `Cajas.tsx` | Operación, supervisión, historial, arqueo y capacidades. |
| `src/components/caja/ReporteCajaImprimible.tsx`, `src/lib/caja/emailCierre.ts` | Mismos agregados completos por usuario/medio (D5, D8). |
| `src/hooks/useCaja.ts`, `src/hooks/useCajasQuery.ts` | Estado de sesión y capacidades separadas. |
| `docs/modules/caja.md`, `docs/API.md`, `docs/ROADMAP.md` | Documentación. |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md). La decisión de qué caja usar vive solo en `buscarCajaAbierta()`; ninguna ruta repite la regla. Textos simples: "Caja compartida", "Abierta por Laura a las 7:30", "Por usuario".

---

## 11. Límites

- **Siempre:** verificar contrato TURNO_UNICO, COMPARTIDA, aislamiento y capacidades; correr fases E2E afectadas tras aprobación/implementación.
- **Segunda etapa:** múltiples cajas por sucursal, `POR_USUARIO`, monitor multicaja y consolidados están en SPEC-CAJA-002.
- **Nunca:** usar caja de otra sucursal; tratar supervisión como permiso operativo; modificar financieramente sesión cerrada; atribuir históricos sin autor; duplicar movimientos.

---

## 12. Preguntas resueltas (06/12/2026)

**Aprobadas por el usuario el 06/12/2026**, con la propuesta.

| # | Pregunta | Decisión |
|---|---|---|
| Q1 (histórica, sustituida) | ¿La caja compartida viene prendida o apagada? | La respuesta histórica “apagada” se expresa ahora como modalidad predeterminada `TURNO_UNICO`; el administrador puede seleccionar `COMPARTIDA` en Configuración general. No existe un interruptor ni una dependencia de onboarding del Portal. La regla vigente está en §§1, 4 y 13. |
| Q2 | ¿Hace falta un arqueo por usuario? | **No**: el efectivo está en un solo cajón y se cuenta una vez. El resumen "Por usuario" sirve para controlar quién cobró qué. |
| Q3 | ¿Un relevo de turno sin cerrar la caja (contar a mitad del día)? | **No en esta spec**: para cortar el turno se cierra y se abre, como hoy. |
| Q4 | ¿Hace falta un permiso nuevo para usar la caja de otro? | La decisión histórica fue no crear permiso para operar `COMPARTIDA`: requiere `caja:set` más permiso funcional. El cierre por cualquier usuario con `caja:set` quedó reemplazado en v2 por cierre ordinario del responsable y cierre excepcional supervisor auditado. |

---

## 13. Requisitos funcionales y UX ampliados v2

Este apartado completa las decisiones, requisitos de integridad, aceptación, impacto y UX incluidos en §§1–12. Tiene el mismo valor normativo que las secciones anteriores; en caso de conflicto debe corregirse la redacción afectada antes de aprobar, no aplicar una regla de precedencia. El identificador es SPEC-CAJA-001, número de seguimiento 26.

### 13.1 Decisiones vigentes y cambios explícitos

| Código | Regla vigente |
|---|---|
| V1 — Modalidad | El valor predeterminado del tenant es `TURNO_UNICO`. Cada sucursal puede heredarlo o tener una modalidad propia. Las modalidades habilitadas en esta etapa son `TURNO_UNICO` y `COMPARTIDA`. La configuración y su UX se integran en Configuración → Ventas → Caja y pagos. No existe actualmente `Configuracion.CajaCompartida` en Prisma; no se migra ni se presupone ese campo. |
| V2 — Caja exclusiva | En `TURNO_UNICO`, únicamente el responsable de apertura opera con esa caja. Se mantiene una caja abierta por sucursal en la etapa 1. |
| V3 — Caja compartida | En `COMPARTIDA`, los usuarios con `caja:set`, acceso vigente a la sucursal y permiso funcional específico pueden operar la caja única abierta de esa sucursal. Las operaciones conservan el usuario actuante. |
| V4 — Supervisión | Desde esta etapa, supervisores autorizados consultan cajas abiertas, movimientos, gastos autorizados, historial cerrado, arqueos y diferencias, limitados al tenant y sucursales autorizados. La supervisión no concede permisos operativos financieros. El ADMINISTRADOR y el SUPERADMIN tienen supervisión predeterminada (consulta y cierre excepcional) sobre el comercio de la sesión (2.2.0). |
| V5 — Cierre ordinario | En `TURNO_UNICO` y `COMPARTIDA`, sólo el usuario responsable de apertura puede cerrar ordinariamente, si conserva `caja:set`, está habilitado y mantiene acceso a la sucursal. Un operador compartido no puede cerrar la caja ajena por poseer `caja:set`. |
| V6 — Cierre excepcional | Un supervisor autorizado puede cerrar excepcionalmente una caja ajena, con motivo obligatorio, arqueo y registro de supervisor, responsable, fecha, motivo, efectivo esperado, contado y diferencia. La revocación de permisos, deshabilitación o pérdida de acceso del responsable impide nuevas operaciones de todos los operadores de la sesión COMPARTIDA y cierre ordinario; la sesión queda disponible sólo para cierre excepcional supervisado hasta que se restituya el acceso. |
| V7 — Revocación | Revocar permisos de un operador de `COMPARTIDA` impide nuevas operaciones, pero no cierra la sesión automáticamente. |
| V8 — Diferencia | Toda diferencia de arqueo requiere motivo en ambas modalidades. En `TURNO_UNICO` es un cambio intencional frente a lo anterior. |
| V9 — Autoría e integridad | Se preserva la identidad original de quien creó cada movimiento o gasto. Los datos históricos sin autor permanecen sin autor; nunca se atribuyen retrospectivamente al usuario que consulta. Los gastos históricos sin autor no son propiedad del consultante. Movimientos financieros no se editan ni eliminan por `caja:set`. Un gasto propio sólo puede modificarse mientras la caja esté abierta, con permisos funcionales y sucursal vigentes y respetando reglas financieras existentes. Registros ajenos requieren mecanismo autorizado/auditable; correcciones supervisadas específicas quedan como evolución posterior si amplían sustancialmente el alcance. No se modifican directamente registros asociados a cajas cerradas. |
| V10 — Cierre irreversible y serializado | Persistir efectivo esperado, contado y diferencia. No reabrir sesiones cerradas ni permitir escrituras financieras posteriores al cierre. Las operaciones financieras y el cierre son transaccionalmente consistentes: una carrera se serializa y no deja escrituras parciales ni posteriores. |
| V11 — Pendientes de venta | Se consideran pendientes financieros de la sucursal, excluyendo venta a cuenta corriente y documentos que no representen dinero efectivamente ingresado. Si hay otra caja operativa abierta en la sucursal, permitir cierre autorizado informando pendientes. Si es la última caja operativa y quedan ventas pendientes, bloquear cierre ordinario. Supervisión puede exceptuar con motivo obligatorio. Los pendientes y sus estados comerciales/fiscales permanecen intactos: no cobrar, cancelar ni eliminar automáticamente. Reclamos atómicos preservan garantías contra doble cobro/facturación. En `TURNO_UNICO`, resuelve el usuario autorizado de la sesión; en `COMPARTIDA`, operadores autorizados. |
| V12 — Configuración efectiva y concurrencia | Cambiar modalidad efectiva, incluso al pasar entre configuración heredada y propia, se bloquea si hay cajas abiertas afectadas. Cambio y apertura se serializan. La UI indica sucursales que bloquean el cambio. |
| V13 — Resumen financiero | En `COMPARTIDA`, mostrar entradas y salidas por usuario y medio de pago, calculadas sobre todos los movimientos pertinentes (sin límite de 50), contemplando pagos mixtos. La misma base de datos y reglas de agregación se usan en Caja actual, reporte imprimible y correo de cierre. Evitar doble contabilización de movimientos, gastos o formas de pago. El arqueo es único por caja. |
| V14 — Métricas y fondos | Distinguir efectivo esperado de cajas abiertas, flujos financieros del período y arqueos históricos. El fondo inicial no es nuevo ingreso comercial. Una agregación o consulta no crea movimientos ni duplica contabilización. |
| V15 — Permisos y sucursales | Permisos operativos, de consulta y supervisión se distinguen. El módulo técnico aprobado en PLAN-01 es `caja_supervision` con `page/get/set`, etiqueta “Supervisión de caja”; `get` permite consulta y `set` sólo cierre excepcional autorizado. Toda lectura/escritura se limita al tenant de sesión y sucursales autorizadas. La gestión de modalidad corresponde al administrador autorizado del comercio, no depende de SUPERADMIN. No se otorga a empleados existentes por migración. |

**Decisiones anteriores preservadas:** D2 mantiene permisos funcionales y acceso de sucursal; la excepción de rendiciones de D2 y D10 sigue en manos del cajero de turno; D3 mantiene una resolución única de caja y sucursal de operación; D4 autoría; D5 resumen por usuario; D7 aviso; D8 reporte e historial; D9 caja de sucursal de operación; D10 integración del portal y particularidades de calle. D1 se reemplaza únicamente en su forma de configuración (booleano inexistente → modalidad efectiva tenant/sucursal), preservando `TURNO_UNICO` como comportamiento predeterminado. D6 se reemplaza sólo en titularidad del cierre: ya no puede cerrar cualquier usuario con `caja:set`; conserva arqueo único y control de pendientes por sucursal. Q1–Q4 se conservan salvo el cierre por cualquier usuario aprobado en Q4, que queda reemplazado por V5/V6.

### 13.2 Integración de experiencia y navegación

| Superficie actual | Experiencia funcional requerida |
|---|---|
| Configuración → Ventas → Caja y pagos (`ConfiguracionCaja.tsx`; `useConfiguracion.ts`; `/api/configuracion`) | Integrar modalidad predeterminada del tenant dentro de la sección actual, junto a preferencias de caja y pago existentes. Mostrar selección vigente, explicación breve de `TURNO_UNICO` y `COMPARTIDA`, alcance sobre sucursales heredadas y permisos requeridos. Visible para quien tenga consulta de configuración; modificable por administrador autorizado del tenant según permisos existentes. Mantener guardado actual, indicador/loading, error, cambios sin guardar y confirmación al cambiar modalidad efectiva. Si una caja abierta impide el cambio, explicar el bloqueo y listar sucursales; al error, preservar selección pendiente. No crear una pantalla duplicada. |
| Administración de sucursales (`/sucursales`, `SucursalForm.tsx`, APIs de sucursal) | Control para heredar, elegir modalidad propia o volver a heredar; mostrar valor efectivo y distintivo “Heredada”/“Propia”. Si hay cajas abiertas afectadas, deshabilitar el guardado e identificar sucursales bloqueantes. Mostrar modalidad efectiva en listado/detalle sólo si mejora identificación sin duplicar administración. Mantener acceso y permisos actuales de sucursales. |
| Caja actual (`CajaActual.tsx`) | Separar indicadores de caja abierta, capacidad de consulta, capacidad de operar, responsabilidad, cierre ordinario y cierre excepcional. Mostrar responsable, modalidad, estado y acción disponible. Usuario sin caja propia recibe guía para abrir; un usuario con caja abierta en otra sucursal puede abrir también la de esta (CAJA-4 por sucursal, 2.2.0). No mostrar botones no autorizados. |
| Historial/detalle/reporte (`CajaHistorialDetalleScreen.tsx`, reporte) | Historial de sesiones cerradas, responsable, operador que cerró (si excepcional, supervisor), arqueo esperado/contado/diferencia y motivo. Sólo lectura una vez cerrada. Acceso según `caja:get` o supervisión autorizada. |
| Supervisión en Caja | Incorporar una entrada utilizable y visible sólo con permiso supervisor: cajas abiertas del alcance y navegación a detalle, movimientos, gastos autorizados e historial. Reutilizar componentes de caja e historial; no crear un monitor multicaja completo en etapa 1. Incluir el flujo de cierre excepcional y su arqueo/motivo. |
| Roles y permisos (`RolesCRUD.tsx`, `RolForm.tsx`, permisos existentes) | Agrupar permisos con nombres/descripciones comprensibles: operación de caja (`caja:set` + permiso funcional); consulta; supervisión (`caja_supervision:get`); cierre excepcional (`caja_supervision:set`). El módulo `caja_supervision:page/get/set` quedó aprobado como decisión técnica en PLAN-01. No asignar el permiso supervisor a empleados comunes por migración. ADMINISTRADOR y SUPERADMIN tienen alcance supervisor predeterminado (2.2.0). |

**Estados de interfaz verificables:** carga inicial, guardado, error de carga/guardado, cambios sin guardar, modalidad actual, modo heredado/propio, cambio bloqueado por sesiones abiertas, confirmación de cambio efectivo, sucursal sin caja, caja abierta consultable pero no operable, operable sin cierre ordinario, cierre excepcional permitido y caja cerrada/inmutable. Errores de permisos deben explicar la acción que falta sin revelar datos de otra sucursal. Confirmaciones mantienen la navegación/patrones modales actuales. Responsive: controles apilables en móvil, tablas con alternativa legible de tarjetas/detalle y acciones accesibles por teclado/lector.

### 13.3 Criterios de aceptación funcionales y UX

```gherkin
Scenario: Configurar modalidad predeterminada del tenant
  Given un administrador autorizado está en Configuración > Ventas > Caja y pagos
  When consulta la modalidad
  Then ve TURNO_UNICO como valor predeterminado o la selección actual
  And entiende qué sucursales heredan el ajuste y qué cambia al elegir COMPARTIDA

Scenario: Usuario sin permiso no modifica modalidad
  Given un empleado sólo puede consultar configuración
  When abre Caja y pagos
  Then puede consultar la modalidad según su permiso
  And no ve ni puede ejecutar controles de modificación

Scenario: Sobrescribir y volver a heredar
  Given la sucursal hereda la modalidad del tenant
  When un administrador autorizado elige modalidad propia y guarda
  Then ve modalidad efectiva y estado Propia
  When elige volver a heredar
  Then ve el valor efectivo del tenant y estado Heredada

Scenario: Cambio bloqueado por cajas abiertas
  Given una modalidad efectiva afecta sucursales con cajas abiertas
  When el administrador intenta cambiarla
  Then el cambio se rechaza
  And se identifican las sucursales que bloquean
  And la pantalla conserva el cambio pendiente y muestra el error

Scenario: Confirmación y cambios sin guardar
  Given el administrador modificó preferencias de caja y pagos
  When intenta navegar fuera antes de guardar
  Then la interfaz informa que hay cambios pendientes
  When selecciona otra modalidad efectiva
  Then ve confirmación del alcance del cambio antes de guardar

Scenario: Operador compartido puede cobrar pero no cerrar
  Given la modalidad COMPARTIDA y caja abierta por Laura
  And Sofía tiene acceso a sucursal, caja:set y permiso de ventas
  When Sofía cobra
  Then la operación queda a su nombre
  And no se muestra acción de cierre ordinario para la caja de Laura

Scenario: Cierre excepcional
  Given un supervisor autorizado consulta una caja ajena
  When elige cierre excepcional
  Then debe informar arqueo y motivo
  And la interfaz y el historial identifican cierre excepcional y supervisor

Scenario: Supervisar historial
  Given un supervisor autorizado consulta sucursales asignadas
  When abre una sesión cerrada
  Then consulta detalle y arqueo histórico
  And no puede escribir ni reabrir la sesión

Scenario: Permisos nuevos en el formulario de roles
  Given un administrador autorizado edita un rol
  When revisa los permisos de caja
  Then distingue operación, consulta y supervisión con etiquetas y descripciones claras
  And un rol de empleado común no recibe supervisión por defecto

Scenario: Móvil y accesibilidad
  Given la administración de caja se abre en viewport móvil
  Then controles, errores, tablas y acciones siguen siendo utilizables
  And foco, etiquetas y estados son accesibles por teclado y lector

Scenario: Comercio general sin Portal de Proveedores
  Given un tenant de comercio general sin módulos del Portal de Proveedores
  When administra sucursales y configura TURNO_UNICO o COMPARTIDA
  Then puede abrir, operar, supervisar y cerrar cajas con las reglas de esta spec
  And no necesita habilitar Tenant.Tipo proveedor ni pedidos B2B

Scenario: Comercio proveedor usa el mismo núcleo
  Given un tenant proveedor tiene habilitado el Portal
  When el personal opera la caja desde PuntoX o una integración comercial autorizada
  Then se aplican los mismos permisos, sesiones, arqueos, cierres y reglas financieras
  And ninguna operación crea una caja paralela
```

### 13.4 Contabilidad, compatibilidad y límites

- Persistencia monetaria conserva precisión de dos decimales y registro histórico. Cada cierre nuevo persiste esperado/contado/diferencia para consultarlos sin recalcular un arqueo cerrado. Las sesiones cerradas históricas que no tengan esos campos conservan sus datos existentes; no se les reconstruye ni atribuye retroactivamente un arqueo.
- Fondos iniciales son saldo inicial de caja, no ventas/ingresos del período. Flujos del período incluyen entradas/salidas efectivas una sola vez. Totales por medio deben coincidir con movimientos y detalle de caja, incluidos gastos y pagos mixtos.
- Consultas de supervisión son de sólo lectura salvo el comando explícito de cierre excepcional. Ningún permiso supervisor se interpreta como `caja:set`, `ventas:set`, gastos ni compras.
- Compatibilidad inicial: no hay campo `CajaCompartida` en `prisma/schema.prisma`; las instalaciones existentes parten de `TURNO_UNICO` como modalidad efectiva salvo que una configuración nueva explícita indique otra cosa. No migrar desde un campo no existente.
- No habilitar `POR_USUARIO` en interfaz/API de etapa 1. No añadir Tesorería, transferencias internas, conteo ciego, contabilidad general ni mecanismo amplio de correcciones de terceros.
- Rendiciones y tareas de calle conservan su flujo aprobado: la caja abierta de la sucursal recibe la rendición sólo por el cajero de turno; sin caja abierta no se rinde, y las operaciones de calle siguen disponibles bajo sus reglas.

### 13.5 Matriz de impacto y coordinación

| Área | Impacto de especificación | Propietaria |
|---|---|---|
| Configuración tenant | Modalidad predeterminada en sección Caja y pagos; autorización por administrador del comercio | SPEC-CAJA-001 |
| Configuración sucursal | Modalidad propia/heredada/efectiva; bloqueo por sesiones | SPEC-CAJA-001 |
| API de configuración/sucursal | Leer y guardar modalidad con autorización y concurrencia | SPEC-CAJA-001 |
| Caja, historial y reportes | Cierre, arqueo, resumen íntegro, supervisión utilizable | SPEC-CAJA-001 |
| Roles y permisos | Permiso supervisor diferenciado y visible; asignación inicial segura | SPEC-CAJA-001 |
| SPEC-VENT-001 | Integración del helper de caja y operaciones ya especificada; revisar sólo contratos de modalidad y sesión al planificar | Convive, sin reescribir su alcance aprobado |
| SPEC-COR-001 | Sus garantías condicionales/caja abierta son base de consistencia; las reglas nuevas no se implementan aquí en su spec | Convive |
| SPEC-PROV-002 | Posibles solapamientos de Prisma, permisos, configuración y sucursales se coordinan antes de implementar; no cambiar su spec aprobada | Coordinación de implementación |
| Calle/rendiciones | Se preservan requisitos aprobados y responsabilidad del cajero de turno | SPEC-CALLE-003 |

**Criterio de integración:** conservar la arquitectura de `ConfiguracionCaja.tsx`, `useConfiguracion.ts`, `/api/configuracion`, administración de sucursales, formulario de roles y módulo Caja ya existentes. Las pantallas actuales y el sistema Kinetic Retail Ops son la autoridad visual: HeroUI/Tailwind, jerarquía/colores/tipografías, patrones de navegación, responsive y accesibilidad vigentes. No crear módulo duplicado ni rediseñar PuntoX en general.

**Carácter transversal:** modelos, servicios, endpoints, componentes, permisos, reportes y reglas financieras son núcleo común. La configuración y administración se muestran en pantallas generales del producto para cualquier comercio. No consultar `Tenant.Tipo` ni el flag de módulos del Portal para habilitar cajas. Los módulos especializados consumen contratos comunes y mantienen sus particularidades en sus specs, sin que la caja dependa de pedidos B2B, calle u otros procesos del Portal.

### 13.6 Cambios intencionales respecto de la operación actual

1. Se sustituye la propuesta previa de almacenar un booleano `Configuracion.CajaCompartida` (no existe en Prisma) por modalidad efectiva `TURNO_UNICO`/`COMPARTIDA` a nivel tenant y sucursal; `TURNO_UNICO` es predeterminada.
2. Un operador con `caja:set` ya no cierra ordinariamente la caja abierta por otra persona.
3. Toda diferencia de arqueo requiere motivo, también en `TURNO_UNICO`.
4. Responsable sin permisos/acceso o deshabilitado no opera ni cierra ordinariamente; la supervisión permite cierre excepcional auditable.
5. Supervisión de lectura se habilita desde etapa 1, con experiencia dentro de Caja y alcance limitado.
6. Se prohíben reapertura y escrituras financieras después del cierre; cierre y operaciones se serializan.
7. Los pendientes financieros de la última caja bloquean cierre ordinario; una excepción supervisada no modifica los pendientes.

### 13.7 Decisiones y requisitos preservados

Se conservan las doce decisiones principales y los ajustes posteriores de REDESIGN-03/-04/-05: supervisión desde la primera etapa; restricción uniforme del cierre ajeno; integridad de movimientos y gastos; pendientes por sucursal y excepción supervisada; ADMINISTRADOR y SUPERADMIN con supervisión predeterminada (2.2.0); facturación B2B y pendientes contra caja propia en `POR_USUARIO`; atomismo; motivo de diferencias; permisos revocados sin cierre automático; modalidad por tenant/sucursal y serialización; clasificación de movimientos financieros; rendiciones como decisión de specs de calle; ninguna activación de `POR_USUARIO` en etapa 1; caja propia por usuario en etapa 2; consolidado por sucursal y tenant en etapa 2; CAJA-4 por sucursal (2.2.0); resumen completo por usuario; arqueo persistido, cierre irreversible e inmutable; y no duplicar contabilización. Las diferencias intencionales constan en §13.6. No quedan decisiones resueltas como preguntas abiertas.
