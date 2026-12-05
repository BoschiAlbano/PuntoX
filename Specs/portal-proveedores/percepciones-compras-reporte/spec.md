# 🧾 Especificación Técnica (SDD): Percepciones sufridas en las compras y reportes de percepciones

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-FISC-002` |
| **Versión** | `1.1.0` |
| **Estado** | ✅ **APROBADA** (fase 1 de SDD) — el contador valida V1 a V4 (§12.2) antes del plan |
| **Fecha de actualización** | 2026-12-04 |
| **Módulos relacionados** | Compras, Proveedores (cuenta corriente), Caja, Comprobantes, Reportes, Permisos |
| **Mapa** | [Portal de Proveedores](../README.md) — spec 5, etapa 1 (núcleo compartido) |
| **Borrador de origen** | [portal-proveedores-marketplace.md](../../../docs/archivo/portal-proveedores-marketplace.md) §3.6 ("Percepciones sufridas"), §3.11 ("En la compra de la tienda" y "Reporte"), escenario "La tienda registra la percepción sufrida" · `PROV-D17` |
| **Marco fiscal** | [Ingresos Brutos en Argentina](../../../docs/negocio/ingresos-brutos.md) §3, §5.6 y §5.7 |
| **Depende de** | [SPEC-VENT-001](../orquestacion-venta-compra/spec.md) (`crearCompra()`), [SPEC-FISC-001](../percepciones-venta/spec.md) (`TributoComprobante`, `ImporteTributos`, regímenes) |
| **Habilita** | Recepción de la tienda con las percepciones de la factura del proveedor (spec 12) |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-04 | Borrador: relevamiento de compras, decisiones D1 a D10 propuestas, preguntas Q1 a Q6 y validaciones del contador V1 a V4. |
| 1.1.0 | 2026-12-04 | **Aprobada por el usuario**: D1 a D10 y Q1 a Q6 tal como se propusieron. El cambio D5 ya está en [SPEC-FISC-001](../percepciones-venta/spec.md) 1.2.0. |

---

## 1. Objetivo

Que cualquier comercio, tienda o proveedor, pueda:

1. **Registrar en la compra las percepciones que le cobró su proveedor** (Ingresos Brutos o IVA), para restarlas en su declaración jurada. Para el que compra, la percepción es **impuesto ya pagado**: no es costo de la mercadería, pero sí plata que le pagó al proveedor (art. 328 a 330 de ARBA; guía §5.7).
2. **Ver y exportar las percepciones que sufrió** en el mes, por provincia y tipo: lo que su contador resta del anticipo.
3. Si es **agente de percepción**, **ver y exportar las percepciones que practicó** en el mes, por régimen: lo que tiene que depositar y declarar (guía §5.6).

Es del **núcleo**: lo usa cualquier comercio, sin preguntar por el tipo. La tienda gana el punto 1 y 2 aunque nunca sea agente, porque **sí** sufre las percepciones de sus proveedores grandes.

**Para quién:**
- La **tienda** que compra a una distribuidora agente de percepción.
- El **proveedor agente**, que tiene que declarar lo que percibió.
- El **contador** del comercio, que recibe los dos reportes.

**Éxito:**
- "Kiosco Central" carga la compra de la Factura A 0003-00012345 de "Distribuidora Norte", con $3.630 de percepción de IIBB de Buenos Aires. El costo de los artículos no cambia, la compra totaliza $124.630 y la deuda con el proveedor también. A fin de mes, el reporte de percepciones sufridas muestra $3.630 de Buenos Aires y lo exporta para su contador.
- "Distribuidora Norte" abre el reporte de percepciones practicadas de noviembre y ve el total de ARBA a depositar, con el detalle por comprobante (las NC en negativo), y lo exporta.

---

## 2. Estado actual del código

Relevado el 04/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | Una compra es un `Comprobante` tipo 8 más un `Comprobante_Compra` con el proveedor. **Total = suma de los renglones**, sin descuento ni IVA discriminado (`Iva21` e `Iva105` en 0). | `api/compras/route.ts:150-215` (pasa a `crearCompra()` con la spec 1) |
| E2 | `Comprobante_Compra` tiene **`PrecepcionTemp`, `PrecepcionPyP`, `PrecepcionIva` y `PrecepcionIB`** (con el error de tipeo "Precepcion") e `Iva27`: obligatorios, sin valor por defecto, y **siempre se guardan en 0**. Nadie los lee. | `prisma/schema.prisma` (`Comprobante_Compra`), `api/compras/route.ts:200-212` |
| E3 | La compra **no guarda los datos de la factura del proveedor** (letra, punto de venta, número, fecha). `Comprobante.Numero` es el número interno del contador de compras, y la fecha es la del momento de la carga (`CompraFooter.tsx:214`). | `api/compras/route.ts:173-195` |
| E4 | Las formas de pago tienen que sumar el total. La parte en cuenta corriente genera deuda con el proveedor; el resto sale de la caja abierta. | `api/compras/route.ts:156-166, 290-400` |
| E5 | **No hay listado de compras**: cada compra se ve en los movimientos de la caja y, si fue a cuenta corriente, en la cuenta del proveedor. | `docs/modules/compras.md` §4 |
| E6 | No hay ningún reporte fiscal ni sección de reportes. Las exportaciones usan `exportToCsv()` y `exportToXls()`. | `src/lib/utils/exportCsv.ts` |
| E7 | `Proveedor` tiene CUIT, condición IVA y localidad (obligatoria, de ahí sale la provincia). | `prisma/schema.prisma` (`Proveedor`) |
| E8 | Con la spec 4: `TributoComprobante` (con `Sufrido`), `Comprobante.ImporteTributos`, `RegimenPercepcion` y `Configuracion.EsAgentePercepcion`. `TributoComprobante.CodigoTributoArca` y `BaseImponible` son obligatorios y no tiene provincia. | [SPEC-FISC-001](../percepciones-venta/spec.md) §5.1 |

---

## 3. Alcance

**Incluye:**
- En la **compra**: los datos de la **factura del proveedor** y las **percepciones sufridas** (IIBB por provincia e IVA), que suman al total y a lo que se paga, sin tocar el costo.
- Aviso de **factura duplicada** del mismo proveedor.
- **Reporte de percepciones sufridas** por mes, provincia y tipo, con exportación.
- **Reporte de percepciones practicadas** por mes y régimen, con las NC en negativo y exportación.
- Un permiso nuevo para los reportes fiscales.
- La baja de los cuatro campos viejos `Precepcion*` de `Comprobante_Compra`.

**No incluye:**
- El **IVA de las compras** (crédito fiscal, libro IVA compras): la compra sigue sin discriminar IVA (E1). Queda en el ROADMAP.
- **Retenciones** sufridas o practicadas, y las de bancos, tarjetas y billeteras (SIRCREB, SIRTAC, SIRCUPA).
- Archivos para importar en **ARBA** o **e-ARCIBA** (Q3): posteriores.
- Las presentaciones y los pagos ante los fiscos.
- Un listado general de compras (E5).
- La carga automática desde la factura del proveedor en PuntoX: la hace la recepción (spec 12) con `crearCompra()` y estos mismos datos.
- Notas de crédito del proveedor: hoy las compras no las tienen.

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | Factura del proveedor | `Comprobante_Compra` suma `LetraFacturaProveedor` (`A`, `B`, `C` o `M`), `PuntoVentaProveedor`, `NumeroFacturaProveedor` y `FechaFacturaProveedor`. En la pantalla de compras, un bloque **"Factura del proveedor"**, opcional; **obligatorio si la compra lleva percepciones** (Q1). | ✅ Aprobada |
| D2 | Duplicados | Una compra con la misma factura (proveedor, letra, punto de venta y número) que otra no eliminada **se rechaza** con 409: "Esa factura de {proveedor} ya está cargada (compra N.º {numero})" (Q6). | ✅ Aprobada |
| D3 | Percepciones sufridas | En la compra, **"Agregar percepción"**: tipo (`PERCEPCION_IIBB` o `PERCEPCION_IVA`), **provincia** (obligatoria en IIBB; se sugiere la del proveedor, E7) e **importe**; base y alícuota opcionales, como figuran en la factura. Se guardan como `TributoComprobante` con `Sufrido = true`. No hace falta ser agente ni tener regímenes. | ✅ Aprobada |
| D4 | Total y costo | `Comprobante.ImporteTributos` = suma de las percepciones sufridas. **Total de la compra = renglones + percepciones.** Las formas de pago cubren ese total, así que la percepción entra en lo que sale de la caja o en la deuda con el proveedor. **El costo de cada artículo y los precios de venta no cambian** (se calculan con los renglones, como hoy). | ✅ Aprobada |
| D5 | `TributoComprobante` (cambio a SPEC-FISC-001) | Se suma `ProvinciaId BigInt?` (la provincia de una percepción sufrida de IIBB), y `CodigoTributoArca` y `BaseImponible` pasan a **opcionales**, porque una percepción sufrida no se informa a ARCA y la factura no siempre muestra la base. Las practicadas los siguen guardando siempre (regla de la spec 4). Ya está en la spec 4 (1.2.0). | ✅ Aprobada |
| D6 | Campos viejos | `PrecepcionTemp`, `PrecepcionPyP`, `PrecepcionIva` y `PrecepcionIB` se **borran** en la migración de esta spec, después de verificar que están en 0 en todas las filas (Q5). `Iva27` queda: es parte del IVA de las compras, fuera de alcance. | ✅ Aprobada |
| D7 | Reporte de sufridas | Por **mes** de la fecha de la factura del proveedor (V2), y por provincia y tipo. Totales arriba ("Buenos Aires IIBB: $3.630 · IVA: $0") y detalle: fecha, proveedor, CUIT, factura (letra, punto de venta y número), tipo, provincia, base, alícuota e importe. Filtros: mes, tipo, provincia y sucursal (todas por defecto). Solo compras no eliminadas. | ✅ Aprobada |
| D8 | Reporte de practicadas | Por **mes** de la fecha del comprobante (devengado, Q4 y V1) y por régimen. Totales por régimen ("ARBA: $412.300 a depositar") y detalle: fecha, comprobante (tipo, punto de venta y número), cliente, CUIT, base, alícuota, importe y **estado del cobro** (cobrado, parcial o pendiente, con la imputación de la spec 3). Las **NC restan** (importe y base en negativo) y las ND suman. **Solo comprobantes autorizados por ARCA** (con CAE); los pendientes se cuentan aparte con un aviso (V3). Filtros: mes, régimen y sucursal. Se ve si el comercio es agente o si tiene percepciones practicadas en el mes. | ✅ Aprobada |
| D9 | Dónde y con qué permiso | Pantalla nueva **`/reportes/percepciones`** con dos pestañas, "Sufridas" y "Practicadas". Módulo de permisos nuevo **`reportes_fiscales`** (`reportes_fiscales:page` y `reportes_fiscales:get`), para tiendas y proveedores. El Administrador lo tiene; los demás roles, si se lo asignan (Q2). | ✅ Aprobada |
| D10 | Exportación | Los dos reportes exportan **CSV y XLS** con `exportToCsv()` y `exportToXls()`: el detalle completo del mes filtrado, con una fila de totales por provincia o régimen. Los archivos con el formato de ARBA y de e-ARCIBA quedan para después (Q3). | ✅ Aprobada |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
enum LetraComprobante {
  A
  B
  C
  M
}

model Comprobante_Compra {
  // ...campos actuales, sin PrecepcionTemp, PrecepcionPyP, PrecepcionIva ni PrecepcionIB (D6)
  LetraFacturaProveedor  LetraComprobante?
  PuntoVentaProveedor    Int?
  NumeroFacturaProveedor BigInt?
  FechaFacturaProveedor  DateTime?         @db.Date

  @@index([ProveedorId, LetraFacturaProveedor, PuntoVentaProveedor, NumeroFacturaProveedor])
}

/// Cambios a SPEC-FISC-001 (D5)
model TributoComprobante {
  // ...campos de la spec 4
  ProvinciaId       BigInt?   // provincia de la percepción sufrida de IIBB
  CodigoTributoArca Int?      // obligatorio en las practicadas
  BaseImponible     Decimal?  @db.Decimal(18, 2) // obligatorio en las practicadas
}
```

Las compras anteriores quedan con la factura del proveedor vacía. La unicidad de D2 se controla en `crearCompra()` (no como índice único, porque los campos son opcionales y una compra eliminada puede volver a cargarse).

### 5.2 Rutas

| Ruta | Métodos | Permiso | Para qué |
|---|---|---|---|
| `POST /api/compras` (existente) | — | `compras:set` | Recibe `facturaProveedor?: { letra, puntoVenta, numero, fecha }` y `percepciones?: [{ tipo, provinciaId?, importe, baseImponible?, alicuota? }]`. Valida D1 a D4. |
| `/api/reportes/percepciones/sufridas` | GET | `reportes_fiscales:get` | `?mes=AAAA-MM&tipo=&provinciaId=&sucursalId=`: totales y detalle (D7). Paginado como el resto (`page`, `limit`); `?todo=true` para exportar. |
| `/api/reportes/percepciones/practicadas` | GET | `reportes_fiscales:get` | `?mes=AAAA-MM&regimenId=&sucursalId=`: totales, detalle y pendientes de ARCA (D8). Igual paginado. |

Las rutas nuevas van a [docs/API.md](../../../docs/API.md) y a `permisos-rutas.test.ts`.

### 5.3 Reglas

1. **R1 — La percepción no es costo:** el costo unitario y los precios de venta salen solo de los renglones (D4).
2. **R2 — El total la incluye:** total = renglones + percepciones; las formas de pago lo cubren y la deuda con el proveedor lo refleja.
3. **R3 — Datos de la factura con percepciones:** sin letra, punto de venta, número y fecha de la factura del proveedor, una compra con percepciones se rechaza (400).
4. **R4 — Provincia en IIBB:** una percepción de IIBB sin provincia se rechaza; una de IVA no lleva provincia.
5. **R5 — Importes positivos:** importe mayor a 0; base y alícuota, si vienen, no negativas.
6. **R6 — Sin duplicados:** D2.
7. **R7 — Multi-tenant:** los reportes leen solo comprobantes del `tenantId` de la sesión; la sucursal es un filtro dentro del comercio, validado con `pertenencia.ts`.
8. **R8 — Mes en hora Argentina:** el mes de los reportes se arma con `src/lib/utils/rangoFechas.ts`.
9. **R9 — Practicadas autorizadas:** el reporte de practicadas no suma comprobantes sin CAE (D8).
10. **R10 — Lo emitido manda:** los reportes leen los `TributoComprobante` guardados, nunca recalculan con los regímenes de hoy.
11. **R11 — Una compra sin percepciones no cambia:** sin factura del proveedor ni percepciones, la compra se registra igual que hoy.

### 5.4 Interfaz

- **Compras (`CompraFooter`):** arriba de los pagos, dos bloques plegados:
  - **"Factura del proveedor"**: letra, punto de venta, número y fecha (por defecto, hoy);
  - **"Percepciones"**: "Agregar percepción" (tipo, provincia, importe y, abriendo "Más datos", base y alícuota), con la lista de las cargadas y su suma.
  Los totales muestran "Subtotal", una línea por percepción y "Total". Si se cargó una percepción y falta la factura, el bloque se abre y marca los campos.
- **`/reportes/percepciones`:** selector de mes (el anterior por defecto, que es el que se declara) y filtros; pestañas "Sufridas" y "Practicadas" con los totales en tarjetas, la tabla de detalle y "Exportar" (CSV o XLS). En "Practicadas", si hay comprobantes sin CAE en el mes: "3 comprobantes con percepciones esperan la autorización de ARCA y no se suman".
- **Menú:** "Reportes fiscales" con el permiso `reportes_fiscales:page`.

---

## 6. Criterios de aceptación

```gherkin
Feature: Percepciones sufridas y reportes

  Scenario: Compra con percepción sufrida
    Given "Kiosco Central" carga una compra de $121.000 en renglones a "Distribuidora Norte"
    And la Factura A 0003-00012345 del 15/11/2026
    And una percepción de IIBB de Buenos Aires de $3.630
    When confirma la compra con $124.630 a cuenta corriente
    Then la compra totaliza $124.630
    And queda un TributoComprobante sufrido de $3.630 de Buenos Aires
    And la deuda con el proveedor aumenta $124.630
    And el costo y los precios de venta de los artículos son los mismos que sin la percepción

  Scenario: Percepción sin datos de la factura
    When se carga una percepción sin el número de la factura del proveedor
    Then la compra se rechaza con "Cargá los datos de la factura del proveedor para registrar percepciones"

  Scenario: Percepción de IIBB sin provincia
    When se carga una percepción de IIBB sin provincia
    Then la compra se rechaza con "Elegí la provincia de la percepción de Ingresos Brutos"

  Scenario: Las formas de pago cubren la percepción
    When las formas de pago suman $121.000 y la compra totaliza $124.630
    Then la compra se rechaza con el mensaje de formas de pago de hoy

  Scenario: Factura duplicada
    Given la Factura A 0003-00012345 de "Distribuidora Norte" ya está cargada en la compra N.º 87
    When se carga otra compra con la misma factura
    Then se rechaza con "Esa factura de Distribuidora Norte ya está cargada (compra N.º 87)"

  Scenario: Compra sin percepciones
    When se carga una compra sin factura del proveedor ni percepciones
    Then se registra igual que hoy

  Scenario: Reporte de sufridas
    Given en noviembre hay percepciones sufridas de Buenos Aires por $3.630 y $1.200, y de CABA por $800
    When el administrador abre "Sufridas" de noviembre
    Then ve Buenos Aires IIBB $4.830 y CABA IIBB $800
    And exporta el detalle a XLS con una fila de totales por provincia

  Scenario: Reporte de practicadas con NC
    Given "Distribuidora Norte" es agente de ARBA
    And en noviembre emitió facturas con $10.000 de percepción y una NC que devolvió $907,50
    When abre "Practicadas" de noviembre
    Then ve ARBA $9.092,50
    And la NC figura con importe negativo

  Scenario: Comprobante sin CAE
    Given una factura de noviembre con percepción todavía sin autorizar por ARCA
    Then no suma en "Practicadas" y aparece el aviso de comprobantes pendientes

  Scenario: Estado del cobro
    Given una factura con percepción a cuenta corriente, cobrada a medias
    Then en "Practicadas" figura como "Parcial"

  Scenario: Permiso
    Given un rol sin reportes_fiscales:page
    Then no ve "Reportes fiscales" en el menú y las rutas responden 403

  Scenario: Multi-tenant
    Given otro comercio con percepciones en noviembre
    Then no aparecen en los reportes de "Kiosco Central"
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Unitario (`crearCompra.test.ts`, se amplía) | D1 a D4 y R1 a R6, R11: total con percepciones, costo sin percepciones, factura obligatoria con percepciones, provincia en IIBB, duplicados (y una compra eliminada no cuenta). |
| Unitario (`src/lib/fiscal/reportes.test.ts`) | Agrupado por provincia, tipo y régimen; NC en negativo; exclusión sin CAE; mes en hora Argentina; estado del cobro. |
| API (`compras/route.test.ts`, se amplía; `reportes/percepciones/**/route.test.ts`, nuevos) | Validaciones y mensajes, permisos, multi-tenant, sucursal de otro comercio, paginado y `todo=true`. Se suman a `permisos-rutas.test.ts`. |
| Permisos (`permissions.test.ts`) | El módulo `reportes_fiscales` existe para los dos tipos de comercio. |
| Componente | Bloques de factura y percepciones en `CompraFooter`; pantalla de reportes con pestañas, totales, aviso y exportación. |
| E2E | Fase 9 Compras (`08-compras.spec.ts`): compra con percepción y reporte de sufridas. Toca el schema y las compras: corresponde la suite completa al cerrar. |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/compras src/lib/fiscal src/app/api/compras src/app/api/reportes src/lib/constants
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate        # factura del proveedor, TributoComprobante y baja de Precepcion* (la aplica el líder)
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_percepciones_compras` | §5.1 y D6 (con la verificación de que los campos viejos están en 0). |
| `src/lib/compras/crearCompra.ts`, `src/lib/validations/compra.schema.ts` | D1 a D4. |
| `src/lib/fiscal/reportes.ts` (nuevo) | Armado de los dos reportes, puro sobre las filas leídas. |
| `src/app/api/reportes/percepciones/sufridas/route.ts`, `.../practicadas/route.ts` (nuevos) | §5.2. |
| `src/lib/constants/permissions.ts`, `src/lib/permissions/routePermissions.ts`, `Sidebar.tsx` | Módulo `reportes_fiscales` y su entrada de menú (D9). |
| `src/components/compras/CompraFooter.tsx`, `src/store/useCompraStore.ts`, `src/hooks/useRealizarCompra.ts` | Interfaz de la compra. |
| `src/app/(dashboard)/reportes/percepciones/page.tsx` y sus componentes (nuevos) | Pantalla de reportes. |
| `docs/modules/compras.md`, `docs/API.md`, `docs/modules/permisos.md` | Documentación. |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md). Importes `Decimal(18, 2)` convertidos con `Number()` antes de sumar. Los reportes usan las utilidades de exportación existentes y la tabla del panel. Los textos fiscales de la pantalla en lenguaje simple ("Percepciones que te cobraron", "Percepciones que cobraste").

---

## 11. Límites

- **Siempre:** las respuestas del contador (V1 a V4) en la spec antes del plan; tests de que una compra sin percepciones no cambia (R11); verificar que los campos viejos están en 0 antes de borrarlos; la suite completa de E2E al cerrar.
- **Preguntar antes:** sumar el IVA de las compras, retenciones o archivos de ARBA y e-ARCIBA; cualquier cambio a la spec 4 más allá de D5.
- **Nunca:** sumar la percepción al costo del artículo; recalcular percepciones emitidas con los regímenes de hoy; mostrar datos de otro comercio en los reportes.

---

## 12. Preguntas

### 12.1 Decididas con el usuario (04/12/2026)

| # | Pregunta | Decisión |
|---|---|---|
| Q1 | ¿Los datos de la factura del proveedor son obligatorios en toda compra? | **Opcionales**, salvo que la compra lleve percepciones (D1, R3). Así la compra rápida de hoy no cambia, y la percepción siempre queda atada a su factura, que es lo que pide el contador. |
| Q2 | ¿Dónde van los reportes y quién los ve? | En **`/reportes/percepciones`**, con un módulo de permisos nuevo, **`reportes_fiscales`**, que tiene el Administrador (D9). Es información para el dueño y el contador, no para el cajero. "Reportes" queda como lugar para futuros reportes fiscales. |
| Q3 | ¿Exportar con el formato de ARBA y de e-ARCIBA? | **Por ahora CSV y XLS** (D10). El formato de ARBA está publicado pero hay que probarlo en su sistema, y el de AGIP no lo pudimos leer. Van al ROADMAP como mejora: le ahorra tipeo al contador del agente. |
| Q4 | ¿Las practicadas van por fecha de la factura o por fecha de cobro? | **Por fecha de la factura** (devengado), con una columna del **estado del cobro** para que el contador ajuste si declara por lo percibido (D8). En ARBA la regla es al cobrar, salvo que el agente opte por lo devengado (guía §5.6); lo confirma el contador (V1). |
| Q5 | ¿Qué se hace con los cuatro campos viejos `Precepcion*` de la compra? | **Se borran** (D6): siempre se guardaron en 0, nadie los lee y llevan a confusión con el modelo nuevo. |
| Q6 | ¿Una factura del proveedor cargada dos veces se rechaza o solo se avisa? | **Se rechaza** (D2): cargarla dos veces duplica stock, deuda y percepción. Si fue un error, se elimina la primera compra y se vuelve a cargar. |

### 12.2 Para validar con el contador (antes del plan)

| # | Qué hay que confirmar | Supuesto de esta spec |
|---|---|---|
| V1 | Las percepciones practicadas: ¿se declaran por lo devengado (fecha de factura) o por lo percibido (cobro)? ¿Cómo se trata la NC en la declaración? | Fecha de la factura, con el estado del cobro a la vista; la NC resta en el mes de la NC. |
| V2 | Las sufridas: ¿se computan en el mes de la fecha de la factura del proveedor? | Sí (art. 329 de ARBA: el anticipo del mes en que se sufrió, o del anterior). |
| V3 | ¿Un comprobante sin CAE puede tener una percepción a declarar? | No: no suma hasta que ARCA lo autoriza. |
| V4 | ¿Qué columnas necesita en cada reporte para su trabajo? | Las de D7 y D8. |
