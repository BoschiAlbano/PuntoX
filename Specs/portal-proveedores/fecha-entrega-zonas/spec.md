# 🚚 Especificación Técnica (SDD): Zonas de reparto, horario de corte y fecha estimada de entrega

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-PROV-007` |
| **Versión** | `1.3.3` |
| **Estado** | ✅ **Implementada y cerrada el 17/12/2026**. Texto aprobado por el usuario el 06/12/2026; [plan](plan.md) aprobado el 16/12/2026; [tareas](task.md) ejecutadas el 16 y 17/12/2026. Módulo: [reparto.md](../../../docs/modules/reparto.md) |
| **Fecha de actualización** | 2026-12-17 |
| **Módulos relacionados** | Portal del proveedor (reparto), Marketplace (carrito y pedidos), Sucursales, Permisos |
| **Mapa** | [Portal de Proveedores](../README.md) — spec 10, etapa 2 |
| **Borrador de origen** | [portal-proveedores-marketplace.md](../../../docs/archivo/portal-proveedores-marketplace.md) §3.2.2, §2.6.3 (`/portal-proveedor/reparto`), §8.2 (`ZonaReparto`; `PerfilProveedor`: `HorarioCorte`, `DiasPreparacion`, `TiempoEntregaEstimadoDias`), §10.1 y §10.3, escenarios "Fecha de entrega" · `PROV-D16` |
| **Depende de** | [SPEC-PROV-005](../pedidos-b2b-reserva/spec.md) (carrito y pedido), [SPEC-PROV-006](../pedidos-b2b-venta/spec.md) (facturación del pedido) |
| **Habilita** | Entregas y hoja de carga por zona (spec 11), cobertura en el directorio (spec 14), zonas de venta de la preventa (spec 18) |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-04 | Borrador: relevamiento, decisiones D1 a D10 propuestas y preguntas Q1 a Q5. |
| 1.1.0 | 2026-12-04 | **Aprobada por el usuario**: D1 a D10 y Q1 a Q5 tal como se propusieron. |
| 1.2.0 | 2026-12-06 | Cambio propuesto a pedido del usuario ([flujo-y-reglas](../flujo-y-reglas.md) 1.1.0); falta que apruebe el texto. **Fecha para retirar** (nueva D11): un pedido para retirar en el local (spec 8, D17) no usa zona ni días de reparto; está listo desde el día base más los días de preparación, salteando las fechas sin reparto. R8, interfaz, escenarios, tests y Q6 y Q7. |
| 1.3.0 | 2026-12-06 | **Decisión del usuario (06/12/2026): el aviso de facturado dice siempre el día de entrega** (spec 9, D10), no solo cuando se corrió (D8). Si al armar la carga la fecha es otra, el pedido toma la de la carga y la tienda recibe el aviso (spec 11, D14). Cada cambio de fecha queda en el historial del pedido (spec 8, D19). Falta que el usuario apruebe el texto. |
| 1.3.1 | 2026-12-06 | **Spec aprobada por el usuario** (06/12/2026): aprobó el texto completo, con las decisiones y las propuestas de las versiones anteriores. Sin cambios de contenido. |
| 1.3.2 | 2026-12-16 | **Plan aprobado** (16/12/2026). Correcciones del relevamiento sobre `8d88946`: relaciones que faltaban en §5.1 (zonas, localidades, `PedidoB2B.ZonaRepartoId` y `Sucursal.LocalidadId`, `Restrict`); el aviso de facturado de la spec 9 pasa a decir el día ("Llega el martes 15/12", "Listo para retirar en Casa Central desde el martes 15/12"; sin fecha, "Te avisamos el día de entrega"); la fecha aproximada fuera de zona se guarda sin zona. Decisiones de Albano D12 a D15 (PQ1 a PQ4 del plan). |
| 1.3.3 | 2026-12-17 | **Implementada y cerrada.** Lo que se sumó en la implementación, sin cambiar las decisiones: el **nombre de una zona es único entre las zonas activas** del comercio (409 "Ya hay una zona con ese nombre", también al reactivar); **una zona desactivada no se edita** (409 "La zona está desactivada: reactivala antes de editarla"; al reactivarla vuelve sin localidades); la **configuración exige el perfil comercial** (sin perfil el GET da los valores por defecto y el PUT responde 409 "Completá primero tu perfil comercial"); el **texto del aviso de facturado de un retiro con la fecha corrida**: "Cambió la fecha: listo para retirar en Casa Central desde el …" (redacción a confirmar; ver el [ROADMAP](../../../docs/ROADMAP.md), "Retoques de SPEC-PROV-007"). También: con zona pero sin día de reparto en 60 días el carrito dice "Consultá con el proveedor la fecha de entrega", y las fechas sin reparto pasadas no se devuelven ni se reemplazan al guardar. |

---

## 1. Objetivo

En el rubro se reparte **por zona en días fijos** ("martes y viernes en Centro") y con un **horario de corte** ("lo que entra hasta las 18 h sale al día siguiente"). Esta spec permite que el proveedor lo configure una vez y que la tienda vea, **antes de enviar el pedido**, cuándo le llega: "Si pedís antes de las 18 h, te llega el viernes 11/12".

Es del **núcleo del proveedor**, no de la preventa (`PROV-D16`): la usan el carrito, los pedidos internos, las entregas (spec 11) y, más adelante, la preventa (spec 18).

**Para quién:**
- El **proveedor**, que deja de contestar "¿cuándo me llega?" por teléfono y agrupa las entregas por zona.
- La **tienda**, que planifica su compra sabiendo el día de entrega.

**Éxito:** "Distribuidora Norte" crea la zona "Centro" (Quilmes y Bernal, martes y viernes), con corte a las 18 h y 1 día de preparación. El jueves a las 11 h, el carrito de "Kiosco Central" (Quilmes) dice "Te llega el viernes 11/12". El mismo jueves a las 19 h dice "Te llega el martes 15/12". El pedido guarda la fecha y la zona.

---

## 2. Estado actual del código

Relevado el 04/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | Las localidades son un catálogo (`Localidad → Departamento → Provincia`). El cliente tiene `Persona.LocalidadId` obligatorio. | `prisma/schema.prisma` |
| E2 | **La sucursal no tiene localidad**: solo `Direccion` en texto. La sucursal de entrega de un vínculo (spec 6) es una sucursal de la tienda. | `prisma/schema.prisma` (`Sucursal`) |
| E3 | Las fechas se cuentan en hora Argentina con `src/lib/utils/rangoFechas.ts` (`fechaArgentina()`); el servidor corre en UTC. | `src/lib/utils/rangoFechas.ts` |
| E4 | No hay feriados ni calendario en el código. | — |
| E5 | Con la spec 8: el carrito se valida en `POST /api/marketplace/carrito/validar` y el pedido guarda su sucursal de entrega y su cliente. Con la spec 9: el pedido se factura desde el POS en modo pedido. | specs 8 y 9 |
| E6 | Con la spec 2: el nombre de módulo `reparto` para esta spec. | [SPEC-PROV-002](../tenant-proveedor/spec.md) §5.5 |

---

## 3. Alcance

**Incluye:**
- `ZonaReparto`: nombre, localidades y días de reparto.
- En el perfil de reparto: horario de corte, días de preparación, días estimados fuera de zona y **fechas sin reparto** (feriados, vacaciones).
- El **cálculo de la fecha estimada**, en una función pura.
- La fecha y la zona en el **carrito**, en el **pedido** (marketplace e interno) y su **recálculo al facturar**.
- `Sucursal.LocalidadId` (opcional), para saber dónde se entrega (Q1).
- La **fecha para retirar** de un pedido que se retira en el local (D11, 1.2.0).
- La pantalla `/portal-proveedor/reparto` y el módulo de permisos `reparto`.

**No incluye:**
- El armado de cargas y la pantalla de entregas (spec 11): esta spec les deja la zona y la fecha en cada pedido.
- La cobertura en el directorio (spec 14).
- Las zonas de venta de la preventa (spec 18).
- Rutas, distancias o mapas.
- Un calendario oficial de feriados cargado por PuntoX (Q2).

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | Zonas | `ZonaReparto` por proveedor: nombre, **días de reparto** (al menos uno, de lunes a domingo) y localidades. **Una localidad está en una sola zona** del proveedor (único por comercio y localidad). Baja lógica. | ✅ Aprobada |
| D2 | Configuración | En `PerfilProveedor`: **horario de corte** (hora Argentina, `HH:mm`; vacío = sin corte), **días de preparación** (corridos, por defecto 1), **días estimados fuera de zona** (vacío = no se estima) y una lista de **fechas sin reparto** (`FechaSinReparto`: fecha y motivo). | ✅ Aprobada |
| D3 | Dónde se entrega | La localidad de entrega es la de la **sucursal de entrega** de la tienda si la tiene cargada (`Sucursal.LocalidadId`, nuevo y opcional); si no, la del **cliente en el proveedor** (`Persona.LocalidadId`, que siempre existe). En un pedido interno de un cliente sin PuntoX, la del cliente (Q1). | ✅ Aprobada |
| D4 | Cálculo | `calcularFechaEntrega({ ahora, localidadId, zonas, perfil, fechasSinReparto })`, pura, en `src/lib/reparto/fechaEntrega.ts`: (1) **día base**: hoy (hora Argentina) si `ahora` es antes del corte o no hay corte; si no, mañana; (2) se suman los días de preparación; (3) la **fecha estimada** es el primer día de reparto de la zona a partir del día base que **no** sea una fecha sin reparto, buscando hasta 60 días. Devuelve la fecha, la zona y el horario de corte. | ✅ Aprobada |
| D5 | Fuera de zona | Si la localidad no está en ninguna zona: con días estimados fuera de zona, fecha = día base + esos días, con la leyenda "Fuera de las zonas de reparto: fecha aproximada"; sin ese dato, no hay fecha y se ve "Fuera de las zonas de reparto: consultá con el proveedor". **El pedido se puede enviar igual** (Q3). | ✅ Aprobada |
| D6 | Sin zonas | Un proveedor sin zonas no muestra fecha en ningún lado: todo queda como en las specs 8 y 9. La función es opcional. | ✅ Aprobada |
| D7 | En el carrito | `carrito/validar` (spec 8) suma la fecha estimada y el texto: "Si pedís antes de las 18 h, te llega el viernes 11/12"; pasado el corte, "Te llega el martes 15/12". La página del proveedor muestra "Reparte en tu zona: martes y viernes". | ✅ Aprobada |
| D8 | En el pedido | Al **enviar** (o guardar el interno) se calcula en el servidor y se guardan `FechaEntregaEstimada` y `ZonaRepartoId`. Al **facturar** (spec 9) se recalcula con la hora de la factura: si da **más tarde**, se actualiza; si da antes, queda la guardada (Q4). **Desde 1.3.0 (decisión del usuario, 06/12/2026), el aviso de "facturado" incluye siempre la fecha** (spec 9, D10); si se corrió, dice "Cambió la fecha de entrega: ahora llega el jueves 17/12". Al armar la carga, si su fecha es otra, la fecha del pedido pasa a ser la de la carga (spec 11, D14). Cada cambio queda en el historial (`FECHA_ENTREGA`, spec 8, D19). | ✅ Aprobada |
| D9 | Pantallas | **`/portal-proveedor/reparto`**: zonas con `GenericCrud` (nombre, días, localidades con buscador; una localidad que ya está en otra zona se marca y no se deja elegir) y la configuración de D2, con una **vista previa** ("Un pedido de Quilmes que entra hoy a las 19 h llega el martes 15/12"). La bandeja de pedidos y "Mis pedidos" suman la fecha estimada y la zona. **Sucursales** suma el campo "Localidad" (opcional). | ✅ Aprobada |
| D10 | Permisos | Módulo `reparto` (proveedor): `:page`, `:get`, `:set`. La fecha en el carrito usa `marketplace:get`. | ✅ Aprobada |
| D11 | Fecha para retirar (1.2.0) | Si el pedido es para **retirar en el local** (spec 8, D17), `calcularFechaEntrega()` recibe `formaEntrega: RETIRO` y no mira zonas ni días de reparto: la fecha es el **día base** (D4, con el corte) **más los días de preparación**, corrida al siguiente día que no sea una fecha sin reparto, que vale como día sin atención. No guarda zona (`ZonaRepartoId` vacío) y funciona aunque el proveedor no tenga zonas (excepción a D6) o la tienda esté fuera de ellas (D5 no aplica). Textos: en el carrito, "Listo para retirar en Casa Central desde el martes 15/12"; en Mis pedidos y en la bandeja, "Para retirar desde el martes 15/12". Se guarda en `FechaEntregaEstimada` y se recalcula al facturar como en D8, solo para adelante. Si el proveedor cambia la forma de entrega (spec 8, D17), se recalcula en ese momento. | ✅ Aprobada (06/12/2026) |
| D12 | Al aceptar (1.3.2) | Un pedido que estuvo en revisión **recalcula la fecha al aceptarlo**, solo para adelante (R5), con el hecho `FECHA_ENTREGA` en el historial y sin notificación aparte. | ✅ Aprobada (16/12/2026) |
| D13 | Sin zonas y con días fuera de zona (1.3.2) | Se respeta D6: sin zonas no hay fecha de reparto aunque haya días fuera de zona. La configuración avisa "Cargá al menos una zona para que tus clientes vean la fecha". El retiro tiene fecha siempre (D11). | ✅ Aprobada (16/12/2026) |
| D14 | Página del proveedor (1.3.2) | La localidad sale de la sucursal de entrega del vínculo o, si no la tiene, del cliente (D3). Texto: "Reparte en tu zona: martes y viernes · Corte 18 h"; fuera de zona, "Tu localidad está fuera de sus zonas de reparto"; sin zonas, nada. | ✅ Aprobada (16/12/2026) |
| D15 | E2E (1.3.2) | La fase 14 suma un paso: zona con la localidad de la tienda E2E, texto del carrito, fecha y zona guardadas en el pedido y texto del retiro; al final borra la zona y restaura la configuración, así el resto de la fase sigue sin zonas. | ✅ Aprobada (16/12/2026) |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
/// Zona de reparto del proveedor (SPEC-PROV-007 D1)
model ZonaReparto {
  Id            BigInt  @id @default(autoincrement())
  TenantId      BigInt
  Nombre        String  @db.VarChar(100)
  /// Días de reparto: 1 = lunes … 7 = domingo
  DiasReparto   Int[]
  EstaEliminado Boolean @default(false)

  Localidades ZonaRepartoLocalidad[]

  @@index([TenantId])
}

model ZonaRepartoLocalidad {
  Id          BigInt @id @default(autoincrement())
  TenantId    BigInt
  ZonaId      BigInt
  LocalidadId BigInt

  @@unique([TenantId, LocalidadId]) // una localidad en una sola zona del proveedor
  @@index([ZonaId])
}

/// Día sin reparto del proveedor: feriado, vacaciones (D2)
model FechaSinReparto {
  Id       BigInt   @id @default(autoincrement())
  TenantId BigInt
  Fecha    DateTime @db.Date
  Motivo   String?  @db.VarChar(100)

  @@unique([TenantId, Fecha])
}

model PerfilProveedor {
  // ...campos de las specs 2, 8 y 9
  /// "HH:mm" en hora Argentina; vacío = sin corte
  HorarioCorte          String? @db.VarChar(5)
  DiasPreparacion       Int     @default(1)
  /// Vacío = fuera de zona no se estima
  DiasEntregaFueraZona  Int?
}

model PedidoB2B {
  // ...campos de las specs 8 y 9
  FechaEntregaEstimada DateTime? @db.Date
  ZonaRepartoId        BigInt?

  @@index([ProveedorTenantId, ZonaRepartoId, FechaEntregaEstimada])
}

model Sucursal {
  // ...campos actuales
  /// Localidad de la sucursal (opcional; SPEC-PROV-007 D3)
  LocalidadId BigInt?
}
```

Al borrar lógicamente una zona se borran sus localidades, para que queden libres. Los pedidos guardan la zona que tenían. La migración no toca datos.

### 5.2 Rutas

| Ruta | Métodos | Permiso | Tipo | Para qué |
|---|---|---|---|---|
| `/api/portal-proveedor/reparto/zonas` | GET · POST · PATCH · DELETE | `reparto:get` / `reparto:set` | Proveedor | Zonas con sus localidades. `DELETE ?Id=` alterna la baja lógica. Rechaza (409) una localidad que ya está en otra zona, diciendo cuál. |
| `/api/portal-proveedor/reparto/configuracion` | GET · PUT | `reparto:get` / `reparto:set` | Proveedor | Corte, preparación, días fuera de zona y fechas sin reparto. |
| `/api/portal-proveedor/reparto/vista-previa` | GET | `reparto:get` | Proveedor | `?localidadId=&momento=`: la fecha que daría (D9). |
| `/api/marketplace/carrito/validar` (spec 8) | — | `marketplace:get` | Tienda | Suma la fecha estimada, la zona y el texto (D7). |
| `/api/marketplace/pedidos` y `/api/portal-proveedor/pedidos` (spec 8) | — | — | — | Guardan y devuelven fecha y zona (D8). |
| `/api/sucursales` (existente) | — | `sucursales:set` | Ambos | Recibe y devuelve `LocalidadId`. |

Las rutas nuevas van a [docs/API.md](../../../docs/API.md), a `permisos-rutas.test.ts` y a `tipo-comercio-rutas.test.ts`.

### 5.3 Reglas

1. **R1 — Un solo cálculo:** carrito, pedido, facturación y vista previa usan `calcularFechaEntrega()`.
2. **R2 — Hora Argentina:** "hoy", el corte y los días de reparto se evalúan en hora Argentina (`rangoFechas.ts`), aunque el servidor corra en UTC. El corte es estricto: a las 18:00 en punto ya es después del corte.
3. **R3 — El servidor decide:** la fecha del pedido se calcula en el servidor al enviarlo; nunca se toma del body.
4. **R4 — Una localidad, una zona:** por comercio, garantizado por la base.
5. **R5 — La fecha solo se corre para adelante:** al facturar se actualiza solo si es posterior (D8).
6. **R6 — Sin zonas, nada cambia:** D6.
7. **R7 — Multi-tenant:** zonas, configuración y fechas sin reparto son del comercio de la sesión; la tienda solo ve el resultado del cálculo y los días de reparto de su zona.
8. **R8 — Retiro sin zona (1.2.0):** un pedido para retirar nunca usa zona ni días de reparto, y su fecha sale de la misma función (R1).

### 5.4 Interfaz

- **Proveedor, menú Proveedor → "Reparto"**: dos pestañas. **Zonas**: tabla (nombre, días como chips, cantidad de localidades) y modal (nombre, días, localidades con buscador). **Configuración**: horario de corte, días de preparación, días fuera de zona, fechas sin reparto (calendario o lista con motivo) y la vista previa.
- **Bandeja de pedidos**: columnas "Entrega estimada" y "Zona", y filtro por zona.
- **Carrito**: debajo del total de cada proveedor, "Si pedís antes de las 18 h, te llega el viernes 11/12" (o el texto de fuera de zona).
- **Página del proveedor (tienda)**: "Reparte en tu zona: martes y viernes · Corte 18 h".
- **Mis pedidos**: "Entrega estimada: viernes 11/12".
- **Retiro en el local (1.2.0, D11):** en el carrito, "Listo para retirar en Casa Central desde el martes 15/12"; en Mis pedidos y en la bandeja, "Para retirar desde el martes 15/12".
- **Sucursales**: campo "Localidad" en el formulario, con el aviso "Tus proveedores la usan para calcular cuándo te entregan".

---

## 6. Criterios de aceptación

```gherkin
Feature: Fecha de entrega

  Scenario: Pedido antes del corte
    Given la zona "Centro" reparte martes y viernes, el corte es a las 18 h y la preparación 1 día
    And hoy es jueves 10/12 a las 11 h
    When "Kiosco Central" (Quilmes, en "Centro") arma un pedido
    Then el carrito muestra "Si pedís antes de las 18 h, te llega el viernes 11/12"

  Scenario: Pedido después del corte
    Given la misma zona y hoy jueves 10/12 a las 19 h
    Then el carrito muestra "Te llega el martes 15/12"

  Scenario: Corte en punto
    Given hoy jueves a las 18:00
    Then se calcula como después del corte

  Scenario: Fecha sin reparto
    Given el viernes 11/12 está cargado como fecha sin reparto
    And hoy jueves a las 11 h
    Then el carrito muestra el martes 15/12

  Scenario: Fuera de zona con días estimados
    Given Lanús no está en ninguna zona y los días fuera de zona son 5
    Then el carrito muestra la fecha aproximada con "Fuera de las zonas de reparto: fecha aproximada"
    And el pedido se puede enviar

  Scenario: Fuera de zona sin días estimados
    Given Lanús no está en ninguna zona y no hay días fuera de zona
    Then el carrito muestra "Fuera de las zonas de reparto: consultá con el proveedor"
    And el pedido se puede enviar

  Scenario: Sucursal de entrega con localidad
    Given la tienda cargó Bernal como localidad de su sucursal "Depósito" y el cliente está en Quilmes
    When elige "Depósito" como sucursal de entrega
    Then la fecha se calcula con la zona de Bernal

  Scenario: Sucursal sin localidad
    Given la sucursal de entrega no tiene localidad
    Then se usa la localidad del cliente en el proveedor

  Scenario: El pedido guarda la fecha
    When envía el pedido
    Then el pedido guarda la fecha estimada y la zona calculadas en el servidor

  Scenario: Al facturar después
    Given un pedido con entrega estimada el viernes 11/12
    When se factura el viernes 11/12 a las 19 h
    Then la fecha pasa al martes 15/12 y el aviso de facturado la incluye

  Scenario: Una localidad en dos zonas
    Given Quilmes está en "Centro"
    When el proveedor intenta agregarla a "Sur"
    Then se rechaza con "Quilmes ya está en la zona Centro"

  Scenario: Proveedor sin zonas
    Given un proveedor sin zonas
    Then ni el carrito ni los pedidos muestran fecha de entrega

  Scenario: Hora Argentina
    Given el servidor corre en UTC y en Argentina son las 22 h del jueves
    Then se calcula como jueves después del corte, no como viernes

  Scenario: Fecha para retirar (1.2.0)
    Given el corte es a las 18 h y la preparación es de 1 día
    When una tienda pide el lunes 14/12 a las 10 h para retirar en el local
    Then ve "Listo para retirar en Casa Central desde el martes 15/12"
    And el pedido no guarda zona

  Scenario: Retiro con una fecha sin reparto (1.2.0)
    Given el martes 15/12 está cargado como fecha sin reparto
    When una tienda pide el lunes 14/12 a las 10 h para retirar
    Then la fecha para retirar es el miércoles 16/12

  Scenario: Retiro sin zonas (1.2.0)
    Given un proveedor sin zonas que ofrece retiro en el local
    Then el pedido para retirar muestra su fecha igual
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Unitario (`src/lib/reparto/fechaEntrega.test.ts`) | D4 y D5 completos: antes, en y después del corte; sin corte; preparación 0, 1 y 3; fechas sin reparto seguidas; cruce de semana, mes y año; fuera de zona con y sin días; hora Argentina frente a UTC (R2). |
| Unitario (1.2.0) | D11: retiro antes y después del corte, con fechas sin reparto seguidas, sin zonas y fuera de zona; recálculo al cambiar la forma de entrega. |
| API (`portal-proveedor/reparto/**`) | Zonas (localidad repetida, baja que libera localidades), configuración, vista previa; permisos, tipo de comercio y multi-tenant. Se suman a `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts`. |
| API (`marketplace/carrito/validar`, `marketplace/pedidos`, `portal-proveedor/pedidos`, `comprobantes` con pedido) | Fecha y zona en el carrito y en el pedido; recálculo solo hacia adelante al facturar (R5); sin zonas, igual que antes (R6). |
| API (`sucursales`) | `LocalidadId` opcional. |
| Componente | Pantalla de reparto con vista previa, texto del carrito, columnas de la bandeja, campo de la sucursal. |
| E2E | La fase 14 suma el paso: con una zona cargada, el carrito muestra la fecha y el pedido la guarda. Toca el schema y sucursales: suite completa al cerrar. |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/reparto src/app/api/portal-proveedor src/app/api/marketplace src/app/api/sucursales
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate        # zonas, fechas sin reparto, perfil, pedido y Sucursal.LocalidadId (la aplica el líder)
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_zonas_reparto` | §5.1. |
| `src/lib/reparto/fechaEntrega.ts` (nuevo) | `calcularFechaEntrega()` (D4, D5) y la localidad de entrega (D3). |
| `src/lib/validations/reparto.schema.ts` (nuevo) | Zod. |
| `src/app/api/portal-proveedor/reparto/**` (nuevos) | §5.2. |
| `src/lib/pedidos/crearPedido.ts`, `src/lib/pedidos/facturarPedido.ts`, `src/lib/pedidos/carrito.ts` | D7 y D8. |
| `src/app/(dashboard)/portal-proveedor/reparto` (nuevo), carrito, bandeja, "Mis pedidos", página del proveedor | Interfaz. |
| Formulario y API de sucursales | `LocalidadId`. |
| `src/lib/constants/permissions.ts`, `src/lib/tenant/modulos.ts`, `Sidebar.tsx` | Módulo `reparto`. |
| `docs/API.md`, `docs/modules/sucursales.md`, documento del portal | Documentación. |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md). Las fechas se manejan como días en hora Argentina, nunca sumando horas a un `Date` en UTC. Textos en lenguaje simple ("Te llega el viernes 11/12", "Reparte en tu zona: martes y viernes").

---

## 11. Límites

- **Siempre:** el cálculo solo en `calcularFechaEntrega()` (R1) con tests de hora Argentina; probar que sin zonas nada cambia (R6); la suite completa de E2E al cerrar.
- **Preguntar antes:** cargar feriados nacionales automáticamente; impedir pedidos fuera de zona; cambiar la fecha de un pedido hacia atrás.
- **Nunca:** calcular "hoy" con la hora del servidor; tomar la fecha del body; dejar una localidad en dos zonas del mismo proveedor.

---

## 12. Preguntas

### 12.1 Decididas con el usuario (04/12/2026)

| # | Pregunta | Decisión |
|---|---|---|
| Q1 | La sucursal de la tienda **no tiene localidad** (E2). ¿De dónde sale el lugar de entrega? | Se suma **`Sucursal.LocalidadId` opcional**. Si la sucursal de entrega la tiene, manda esa; si no, la localidad del cliente en el proveedor, que siempre existe (D3). Así una tienda con dos locales en localidades distintas recibe la fecha correcta, y las que no la cargan siguen funcionando. |
| Q2 | ¿Cómo se manejan los **feriados**? | El proveedor carga sus **fechas sin reparto** (feriados, vacaciones, inventario) en su configuración. No cargamos un calendario oficial: cada distribuidora decide si reparte un feriado, y el calendario cambia por decreto. |
| Q3 | Si la tienda está **fuera de las zonas**, ¿puede pedir? | **Sí**: la zona solo estima la fecha. El proveedor puede cargar unos días aproximados para fuera de zona; si no, la tienda ve "consultá con el proveedor". Si un proveedor quiere no recibir pedidos de fuera de zona, se suma después. |
| Q4 | Al facturar, ¿la fecha se recalcula? | **Sí, pero solo para adelante**: si se factura tarde y la fecha se corre, se actualiza y la tienda se entera en el aviso de facturado; nunca se adelanta, para no prometer algo que el reparto no hace. |
| Q5 | ¿Los días de preparación son corridos o hábiles? | **Corridos**: el día de entrega ya lo deciden los días de reparto y las fechas sin reparto. Es más simple de entender ("1 día de preparación: lo de hoy sale mañana"). |

### 12.2 Preguntas de la 1.2.0 (06/12/2026)

**Aprobadas por el usuario el 06/12/2026**, con la propuesta.

| # | Pregunta | Decisión |
|---|---|---|
| Q6 | ¿Las fechas sin reparto también cierran el retiro? | **Sí**: son días sin entregas ni retiros (feriado, inventario). Si hace falta distinguirlos, se suma después un tipo de fecha. |
| Q7 | ¿Se muestra un horario de atención para retirar? | **No en esta spec**: se muestra la dirección de la sucursal; el horario lo puede escribir el proveedor en la descripción de su perfil. |
