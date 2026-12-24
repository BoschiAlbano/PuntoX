# 🗂️ Especificación Técnica (SDD): Gestión general de comprobantes

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-FISC-004` *(núcleo)* |
| **Versión** | `1.2.2` |
| **Estado** | ✅ **APROBADA** por Albano el 10/12/2026; [plan](plan.md) y [tareas](task.md) aprobados e implementada y 🟢 **cerrada** el 24/12/2026 |
| **Fecha de actualización** | 2026-12-24 |
| **Clasificación** | Núcleo transversal de PuntoX; disponible para todo tenant sin depender de `Tenant.Tipo` ni del Portal de Proveedores |
| **Módulos relacionados** | Comprobantes, Ventas/POS, Facturación Electrónica (ARCA), Caja, Dashboard, Notas de Crédito y Débito, Enlaces públicos, PDF/Impresión |
| **Depende de** | [SPEC-FISC-003](../integridad-concurrencia-fiscal/spec.md) (coordinador, *fencing*, recuperación, historial, lotes y permisos), [SPEC-COMP-001](../datos-impresion-comprobante/spec.md) (`DatosImpresion`), [SPEC-COMP-002](../link-compartir-comprobante/spec.md) (`EnlaceComprobante`, `FacturaA4`) |
| **Relación con Cajas** | **No bloquea** implementación ni desarrollo de [SPEC-CAJA-001](../portal-proveedores/caja-compartida/spec.md) ni [SPEC-CAJA-002](../portal-proveedores/caja-por-usuario/spec.md); conserva acciones contextuales en `CajaActual` (`FIS-D11`) |
| **Habilita** | Seguimiento unificado y no intrusivo para [SPEC-FISC-005](../politicas-autorizacion-fiscal/spec.md) |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-10 | Borrador inicial (`FISC-DESIGN-01`): `/comprobantes`, independencia comercial/financiera/fiscal, acciones masivas y rotulado no-CAE. |
| 1.1.0 | 2026-12-10 | Consolidación (`FISC-CIERRE-01` + complemento): unifica los **8 estados visibles** de la columna **Autorizada** (`Sí`, `No`, `Pendiente`, `Procesando`, `Rechazada`, `Por verificar`, `Inconsistente`, `No aplica`) con diseño neutral y no intrusivo; elimina `"Autorizado recuperado"` de la verificación de solo lectura; agrega vistas **Comprobantes** + **Actividad fiscal**, sección **Historial fiscal / Intentos de autorización** en el detalle y seguimiento conceptual de **Lotes**; conserva acciones contextuales en `CajaActual` (`FIS-D11`); distingue históricos y documentos sin CAE (`FIS-D12`); alinea permisos comunes (`FIS-D09`). |
| 1.2.0 | 2026-12-10 | CONSOLIDACION-FINAL-01: fija requisitos mínimos para el plan de ejecución durable de lotes: trigger fiable, trabajo acotado, reclamo idempotente, coordinación por serie, reclaim tras interrupción, progreso persistente, cancelación sólo de ítems aún no enviados y resultados mixtos; exige evaluar Cron existente y su frecuencia antes de proponer infraestructura. |
| 1.2.1 | 2026-12-10 | **Aprobada por Albano** (10/12/2026). Sin cambios de contenido. |
| 1.2.2 | 2026-12-24 | **Implementada y cerrada.** Las decisiones de detalle están en el [plan](plan.md) (PD1 a PD13). En la tabla, el número de ARCA, el usuario y la forma de pago van debajo del comprobante, la sucursal y el total, para que entre en una notebook. |

---

## 1. Resumen ejecutivo

Actualmente en PuntoX existe el detalle `/comprobantes/[id]` (`ComprobanteDetalleScreen`), pero **no existe una pantalla ni endpoint paginado general de comprobantes**. La gestión de facturas pendientes o rechazadas depende de `CajaActual.tsx`, acoplada a los últimos **50 movimientos** de una caja abierta (`GET /api/caja`), bloqueando acciones cuando `Estado === "PENDIENTE"`, y `/api/dashboard/arca` recorta a los últimos 5 días sin permiso explícito.

Esta especificación consolida **Ventas › Comprobantes** (`/comprobantes`), reutilizando `GenericTable`, `ComprobanteDetalleScreen`, `TicketImpresion`, `FacturaA4`, `CompartirComprobante` y modales existentes bajo una **experiencia simple, neutral y no intrusiva**:
1. Organiza la sección en dos vistas integradas y compactas: **Comprobantes** (listado general con filtros rápidos y multicriterio) y **Actividad fiscal** (historial de operaciones individuales y lotes).
2. Presenta la columna **Autorizada** con exactamente **8 estados claros** (`Sí`, `No`, `Pendiente`, `Procesando`, `Rechazada`, `Por verificar`, `Inconsistente`, `No aplica`), tratando el estado `No` de forma **neutral** sin alertas rojas permanentes ni carteles de reproche.
3. Separa de manera estricta **Verificar en ARCA** (solo consulta, nunca consolida CAE ocultamente) de **Recuperar autorización** (`comprobantes:set`), **Autorizar** (`comprobantes:set`) y **Resolver inconsistencia** (`facturacion_supervision:set`).
4. Conserva acciones rápidas autorizadas en `CajaActual` (`FIS-D11`), incorpora **Historial fiscal / Intentos de autorización** en el detalle (`/comprobantes/[id]`) y garantiza el respeto por los históricos y su condición fiscal real (`FIS-D12`).

---

## 2. Problema actual y evidencia del código

| # | Hallazgo verificado | Evidencia exacta en el código | Limitación operativa |
|---|---|---|---|
| **P-F4-01** | **Sin listado general paginado**: solo existe `/comprobantes/[id]` y `GET /api/comprobantes` exige `?id=`. | `src/app/(dashboard)/comprobantes/[id]/page.tsx`, `src/app/api/comprobantes/route.ts:131-133` | No permite auditar historial, buscar por filtros ni reimprimir desde un catálogo general. |
| **P-F4-02** | **Dependencia operativa exclusiva de `CajaActual`**: el límite visual de 50 movimientos en caja abierta impide gestionar historial o cajas cerradas. | `src/components/caja/CajaActual.tsx:255-420, 654-658`, `src/app/api/caja/route.ts:341` | Al cerrar la caja o superar 50 movimientos desaparecen comprobantes pendientes o rechazados. |
| **P-F4-03** | **Acciones genéricas y botón bloqueado en `PENDIENTE`**: `handleEmitirFaSingle` deriva al flujo bulk y `puedeEmitirFa` oculta acción cuando `Estado === "PENDIENTE"`. | `src/components/caja/CajaActual.tsx:311-314, 654-658` | No distingue verificación de solo lectura, recuperación ni solicitud nueva. |
| **P-F4-04** | **Dashboard recortado a 5 días y sin permiso**: `DIAS_ARCA = 5` y `getAuthContext({ req })` sin `permission`. | `src/app/api/dashboard/arca/route.ts:17, 31` | Oculta históricos accionables más allá de 5 días y carece de control granular. |
| **P-F4-05** | **Ticket térmico sin rótulo claro cuando falta CAE**: omite pie fiscal pero imprime cabecera de Factura sin leyenda no válida. | `src/components/ventas/TicketImpresion.tsx:226-345` vs `FacturaA4.tsx:157-167` | Riesgo de confundir ticket no autorizado con factura fiscal válida (`FIS-D06`). |
| **P-F4-06** | **Regla dispar en `evaluarCompartible`**: bloquea si existe `FacturaElectronica` sin CAE, pero permite compartir si `FacturaElectronica === null`. | `src/lib/comprobantes/compartible.ts:52-85` | Facturas fiscales aún no enviadas podrían compartirse por enlace sin distinción ni control. |

---

## 3. Objetivos

1. Proveer **Ventas › Comprobantes** (`/comprobantes`) con paginación real en servidor y filtros independientes comerciales, financieros y fiscales (`FIS-D03`).
2. Adoptar la columna **Autorizada** con los 8 estados visibles definidos en `SPEC-FISC-003 §8.1`, asegurando que `No` sea **neutral** y la interfaz resulte limpia y no intrusiva.
3. Separar verificación de solo lectura, autorización, recuperación, reprocesamiento masivo y resolución supervisada mediante los contratos de [SPEC-FISC-003](../integridad-concurrencia-fiscal/spec.md).
4. Integrar **Actividad fiscal** (seguimiento de lotes y acciones) y **Historial fiscal / Intentos de autorización** en el detalle de comprobante, resilientes ante cierre de navegador y red.
5. Conservar acciones rápidas contextuales en `CajaActual` (`FIS-D11`), ampliar contadores neutrales en Dashboard y distinguir correctamente documentos históricos y sin CAE (`FIS-D12`, `FIS-D06`).

---

## 4. Alcance y exclusiones

### Incluye
- Entrada **Ventas › Comprobantes** (`/comprobantes`) en `Sidebar.tsx` (`comprobantes:page`).
- Endpoint paginado `GET /api/comprobantes` + endpoint de consulta/gestión de lotes (`Actividad fiscal`) e historial de intentos en `GET /api/comprobantes?id=`.
- Subvistas integradas en `/comprobantes`: **Comprobantes** (con filtros rápidos de estado) y **Actividad fiscal** (lotes y operaciones recientes).
- Acciones contextuales individuales en listado, detalle (`/comprobantes/[id]`) y `CajaActual` (`FIS-D11`).
- Identificación no-CAE en `TicketImpresion.tsx`, `FacturaA4.tsx` y `evaluarCompartible()`, respetando históricos (`FIS-D12`) y enlaces previos.
- Ajuste del bloque fiscal en `/api/dashboard/arca` con contadores neutrales por estado y accesos directos filtrados (sin crear sistema de notificaciones complejo).

### Excluye
- Mezclar compras recibidas de proveedores (`/compras` conserva su módulo propio).
- Configurar políticas de empresa ni el control `"Solicitar autorización en ARCA"` en venta/cobro ([SPEC-FISC-005](../politicas-autorizacion-fiscal/spec.md)).
- Inventar notificaciones push/email recurrentes por cada comprobante en estado `No`.
- Implementar workers/crons especulativos (persistencia y estrategia de lotes quedan para `plan.md`).

---

## 5. Estados visibles, filosofía no intrusiva y acciones por estado

### 5.1 Columna **Autorizada** — 8 estados visibles

| Estado visible (listado) | Tono / Estilo visual | Subestado(s) técnico(s) (`SPEC-FISC-003`) | Significado para el usuario |
|---|---|---|---|
| **`Sí`** | Positivo (verde suave) | `AUTORIZADO` | Autorización confirmada por ARCA y CAE registrado. |
| **`No`** *(filtros/detalle: "No autorizada")* | **Neutral** *(gris/pizarra — nunca rojo)* | `NO_SOLICITADA`, `ERROR_PREVALIDACION`, `HISTORICO_SIN_EVIDENCIA` | No se ha solicitado autorización fiscal (o no superó prevalidación previa / histórico sin evidencia completa). |
| **`Pendiente`** | Espera (azul/neutro suave) | `PENDIENTE_PROCESAMIENTO` | Solicitud aceptada por PuntoX (p. ej. dentro de un lote confirmado) y en espera de procesamiento. |
| **`Procesando`** | Actividad en ejecución | `SOLICITANDO` | Solicitud fiscal ejecutándose actualmente contra ARCA. |
| **`Rechazada`** | Error confirmado (rojo) | `RECHAZO_ARCA_CONFIRMADO` | ARCA confirmó un rechazo definitivo (con motivo observable). |
| **`Por verificar`** | Comprobación (ámbar) | `RESULTADO_INCIERTO` | Existe resultado incierto potencialmente enviado; requiere verificación o recuperación segura. |
| **`Inconsistente`** | Intervención (alerta fuerte) | `INCONSISTENTE` | Divergencia comprobada entre PuntoX y ARCA; requiere supervisión (`facturacion_supervision:set`). |
| **`No aplica`** | Neutral | `NO_FISCAL`, `HISTORICO_OTRA_MODALIDAD` | Documento comercial que legítimamente no requiere CAE o histórico con otra modalidad acreditada (`FIS-D12`). |

**Reglas de experiencia no intrusiva:**
- **No** usar badge rojo ni icono de advertencia para `No` ("No autorizada").
- **No** mostrar carteles permanentes, popups recurrentes ni mensajes de reproche por comprobantes dejados en `No` conforme a política de la empresa.
- **Priorizar avisos contextuales accionables únicamente** cuando exista: rechazo de ARCA (`Rechazada`), falla técnica de prevalidación, resultado incierto (`Por verificar`), inconsistencia (`Inconsistente`), falta de configuración/correlatividad o falta de permisos.

### 5.2 Matriz común de acciones según estado

| Estado visible | Acción principal | Otras acciones disponibles (según permiso) | Prohibido |
|---|---|---|---|
| **`No`** | **Autorizar** (`comprobantes:set`, cuando sea elegible) | Ver detalle, imprimir (rotulado no válido), corregir receptor/fecha si prevalidación, excluir históricos sin evidencia de envío masivo | Usar etiqueta "Reintentar" si nunca salió |
| **`Pendiente`** | **Consultar estado** | Ver progreso del lote en **Actividad fiscal**, cancelar ítem *solo si aún no inició envío* | Enviar segunda solicitud paralela |
| **`Procesando`** | **Consultar progreso** | Ver intento activo en historial | Editar fecha/tipo, reenviar o cancelar envío externo |
| **`Sí`** | **Ver detalle, imprimir o compartir** | Descargar PDF A4, emitir NC/ND, verificar en ARCA (solo lectura `comprobantes:get`) | Re-autorizar, modificar importes/fechas |
| **`Rechazada`** | **Consultar error, corregir y reprocesar** | Ver mensaje ARCA, editar fecha/tipo dentro de límites (`PATCH`), reprocesar (`comprobantes:set`) | Ocultar motivo de rechazo |
| **`Por verificar`** | **Verificar en ARCA** (`comprobantes:get`) | **Recuperar autorización** (`comprobantes:set`, acción separada tras verificación confirmada) | Reemitir nuevo número automáticamente; usar `"Autorizado recuperado"` como resultado oculto de una consulta de lectura |
| **`Inconsistente`** | **Consultar evidencia y resolver en supervisión** | Auditar intentos, derivar a soporte (`facturacion_supervision:set`) | Forzar CAE manual, borrar evidencia o liberar serie |
| **`No aplica`** | Acciones comerciales del documento | Imprimir, descargar PDF con `"X"`, compartir enlace no fiscal, imprimir recibo | Solicitar CAE |

---

## 6. Navegación, vistas y wireframes textuales

### 6.1 Ubicación: **Ventas › Comprobantes** (`/comprobantes`)

Reutiliza `GenericTable`, `ComprobanteDetalleScreen`, `TicketImpresion`, `FacturaA4`, `CompartirComprobante` y modales existentes. Respeta el catálogo común de permisos (`SPEC-FISC-003 §7`, `FIS-D09`).

```text
+-------------------------------------------------------------------------------------------------+
| Ventas > Comprobantes                                    Vistas: [ Comprobantes | Actividad fiscal ] |
|-------------------------------------------------------------------------------------------------|
| Filtros rápidos: [Todos] [No autorizados (7)] [Pendientes (0)] [Procesando (0)]                 |
|                  [Rechazados (2)] [Por verificar (1)] [Inconsistencias (0)] [Autorizados]       |
|-------------------------------------------------------------------------------------------------|
| Buscar: [ N°, Cliente, CUIT, CAE... ]  Sucursal: [Todas v]  Tipo: [Todos v]  Pago: [Todos v]    |
| Usuario: [Todos v]  Caja: [Todas v]  Fechas: Comercial [.. ] | Cobro [.. ] | Fiscal [.. ]       |
|-------------------------------------------------------------------------------------------------|
| [x] | Comprobante   | Identif. Fiscal | Fecha      | Cliente      | Sucursal | Total   | Comer. | Pago    | Autorizada     | Acciones |
|-----|---------------|-----------------|------------|--------------|----------|---------|--------|---------|----------------|----------|
| [ ] | Factura B     | 0004-00000101   | 10/12 10:15| Perez Juan   | Central  | $12.500 | Vigente| Cobrado | [Sí]           | Ver/PDF  |
| [x] | Factura A     | PV 4 Int.#8812  | 10/12 10:18| Distrib. Sur | Central  | $84.000 | Vigente| Cta Cte | [Por verificar]| Verificar|
| [x] | Factura B     | Int.#8790       | 09/12 18:40| Cons. Final  | Central  | $4.200  | Vigente| Cobrado | [Rechazada]    | Reproc.  |
| [ ] | Factura B     | —               | 09/12 16:00| Gomez Luis   | Norte    | $9.800  | Vigente| Cobrado | [No]           | Autorizar|
| [ ] | Presupuesto   | —               | 09/12 15:00| Lopez Maria  | Norte    | $9.100  | Vigente| Pend.   | [No aplica]    | Imprimir |
+-------------------------------------------------------------------------------------------------+
| Mostrando 1-20 de 1.420 (cajas abiertas y cerradas)             < 1 2 3 ... 71 >                |
|-------------------------------------------------------------------------------------------------|
| Barra selección: [ Verificar seleccionados en ARCA ]  [ Solicitar / Reprocesar en lote ]        |
+-------------------------------------------------------------------------------------------------+
```

### 6.2 Vista integrada: **Actividad fiscal**

Dentro del mismo módulo (`/comprobantes`, conmutador compacto superior sin crear un módulo paralelo):
- Lista los últimos lotes ejecutados (`LoteAutorizacionFiscal`) y acciones recientes (verificaciones, recuperaciones, autorizaciones individuales, reprocesamientos), con su estado general, fecha de creación/fin, usuario iniciador y desglose exacto.
- Al abrir un lote muestra el progreso y desglose transparente por resultado:
  - Ejemplo normativo: *"100 comprobantes seleccionados: 72 autorizados, 5 rechazados, 3 por verificar, 4 omitidos, 16 pendientes de procesamiento."*
  - **Nunca** muestra un lote como "Exitoso" si contiene rechazados, por verificar, omitidos o pendientes sin informar el desglose parcial.
- Cada fila del lote enlaza al comprobante relacionado (`/comprobantes/[id]`) y permite lanzar desde allí las acciones que correspondan al nuevo estado (ej. *Verificar* sobre los 3 `Por verificar`, *Corregir/Reprocesar* sobre los 5 `Rechazada`).

### 6.3 **Historial fiscal / Intentos de autorización** en `/comprobantes/[id]`

Dentro de `ComprobanteDetalleScreen.tsx`, incorpora la sección colapsable/card **`Historial fiscal (Intentos de autorización)`** alimentada por `IntentoFacturaElectronica`:
- Muestra en orden cronológico descendente (sin sobrescribir registros previos): número de intento, fecha y hora, usuario o proceso responsable, tipo de acción (`Solicitud inicial`, `Nuevo intento`, `Verificación`, `Recuperación`, `Reprocesamiento`, `Resolución supervisada`), punto de venta, tipo y número fiscal solicitado, estado del intento, resultado, código ARCA, mensaje comprensible para el operador + detalle técnico para soporte, referencia al lote (si aplica) y evidencia de verificación/recuperación.
- Las consultas `Verificar en ARCA` quedan diferenciadas como consultas y **no** incrementan el contador de intentos de emisión. **Nunca** expone certificados, claves ni tokens WSAA.

---

## 7. Gestión masiva y resiliencia en ejecución (`LoteAutorizacionFiscal`)

1. **Separación de operaciones masivas**:
   - **Verificación masiva en ARCA (`comprobantes:get`)**: consulta `FECompConsultar` sobre ítems con `CbteNumero` (`Por verificar`, `Sí` o históricos verificables). Reporta por ítem: *"Confirmado vigente en ARCA"*, *"Autorizado detectado en ARCA (pendiente de consolidar — requiere acción Recuperar)"*, *"No consta en ARCA"* o *"Error temporal de consulta"*. **No persiste cambios silenciosos ni retorna `"Autorizado recuperado"`.**
   - **Autorización o Reprocesamiento masivo (`comprobantes:set`)**: solicita/reprocesa únicamente ítems elegibles según reglas de `SPEC-FISC-003` (excluyendo `Sí`, `No aplica`, `Pendiente`, `Procesando`, `Por verificar`, `Inconsistente`, `HISTORICO_SIN_EVIDENCIA` y comprobantes de sucursales sin permiso).
2. **Pre-resumen y selección**:
   - Soporta selección múltiple por página, selección de los visibles y selección sobre resultados filtrados (cuando la consulta devuelva universo acotado viable).
   - Antes de confirmar muestra explícitamente: `N` seleccionados, `E` elegibles y `X` excluidos con motivo por categoría.
3. **Resiliencia ante navegador, red y serverless (Next.js / Vercel / PostgreSQL)**:
   - Un lote persistido (`LoteAutorizacionFiscal`) no depende de que el navegador quede abierto: si el operador cierra la pestaña, recarga o pierde señal, los ítems ya aceptados mantienen su estado y progreso consultable al regresar a **Actividad fiscal**.
   - **Cancelación de lote**: únicamente cancela/retira ítems en estado `Pendiente` que todavía **no** iniciaron una solicitud externa; jamás cancela ni revierte solicitudes ya enviadas a ARCA (`Procesando` / `Por verificar`), las cuales continúan gobernadas por `SPEC-FISC-003`.
   - Se respeta la arquitectura real serverless: no se asume un hilo Node vivo indefinidamente tras cerrar el request; el diseño físico de ejecución por chunks/reanudación corresponde al `plan.md` futuro, sin infraestructura especulativa previa.
   - El `plan.md` futuro define límites de trabajo/tiempo por invocación, trigger verificable y recuperación de lotes atascados/abandonados; reclamo idempotente de cada ítem con coordinación por serie fiscal; persistencia de progreso y resultado por ítem antes/después de cada frontera externa; reanudación sin duplicar solicitudes ni perder evidencia; cancelación sólo de ítems todavía no enviados; y representación de resultados mixtos sin ocultar fallas parciales.
   - Evaluar el mecanismo Cron que ya exista en el repositorio, su frecuencia real, límites de plataforma, autenticación, duplicación de invocaciones y capacidad de recuperar ejecuciones perdidas. No asumir que una frecuencia dada es suficiente; proponer worker/cola nueva sólo si el análisis demuestra que las opciones existentes no satisfacen estos criterios.

---

## 8. Relación con Caja Actual (`FIS-D11`), Dashboard e Históricos (`FIS-D12`)

### 8.1 `CajaActual.tsx` (`FIS-D11`)
- Conserva acciones rápidas contextuales autorizadas en la sesión abierta actual: consultar estado (`Autorizada`), autorizar individualmente cuando corresponda (`comprobantes:set`), verificar un comprobante `Por verificar` (`comprobantes:get`), ver motivo de rechazo, ir a `/comprobantes/[id]` y abrir `/comprobantes?cajaId=...`.
- Reutiliza **exactamente los mismos servicios fiscales** de `SPEC-FISC-003` (cero lógica paralela).
- El límite visual de 50 movimientos recientes de `CajaActual` puede conservarse sin problema, dado que ni la gestión general ni los contadores globales dependen ya de él y ninguna acción fiscal modifica arqueos o cajas cerradas.

### 8.2 Dashboard (`/api/dashboard/arca`)
- Elimina el corte arbitrario de 5 días (`DIAS_ARCA = 5`), exige permiso explícito (`comprobantes:get` / `facturacion:get`) y respeta aislamiento por tenant y sucursales autorizadas.
- Muestra **contadores neutrales por estado** (especialmente `No` se presenta neutral, nunca como error rojo) y enlaces directos filtrados hacia `/comprobantes?estado=...`, destacando errores/divergencias accionables (`Rechazada`, `Por verificar`, `Inconsistente`), sin diseñar un sistema adicional complejo de notificaciones recurrentes.

### 8.3 Históricos y documentos sin CAE (`FIS-D12`, `FIS-D06`)
- **Distinción obligatoria**: nunca tratar toda ausencia de `FacturaElectronica` o `CAE` como sinónimo de `No (a enviar)`. Distinguir en ficha y listado entre `No aplica` (`NO_FISCAL` o `HISTORICO_OTRA_MODALIDAD`), `No` (`NO_SOLICITADA`, `ERROR_PREVALIDACION` o `HISTORICO_SIN_EVIDENCIA`), `Por verificar`, `Rechazada` e `Inconsistente`.
- **Preservación histórica**: los documentos históricos se conservan intactos con su condición real sin inventar CAE, CUIT ni fechas. Los `HISTORICO_SIN_EVIDENCIA` se excluyen por defecto de envíos masivos automáticos.
- **Representación documental (`TicketImpresion.tsx`, `FacturaA4.tsx`, `evaluarCompartible`)**:
  - Presupuestos, Remitos y Recibos (`No aplica`) mantienen su impresión y compartición pública rotulada **`"DOCUMENTO NO VÁLIDO COMO FACTURA"`** (letra `"X"` en PDF).
  - Facturas, NC y ND sin CAE (`No`, `Pendiente`, `Procesando`, `Rechazada`, `Por verificar`, `Inconsistente`, `HISTORICO_SIN_EVIDENCIA`) imprimen leyenda prominente **`"DOCUMENTO NO VÁLIDO COMO FACTURA"`** (y `"PENDIENTE DE AUTORIZACIÓN ARCA"` cuando corresponda en ticket/vista interna), **nunca** muestran QR/pie de Factura Electrónica autorizada ni se habilitan para **nuevos** enlaces públicos de factura fiscal (`evaluarCompartible` bloquea también `FacturaElectronica === null` cuando se trate de tipo fiscal sin CAE ni otra modalidad acreditada). Los enlaces públicos existentes previamente de comprobantes autorizados o comerciales legítimos permanecen intactos sin mutar documentos ya emitidos.

---

## 9. Criterios de aceptación verificables

```gherkin
Feature: Gestión general de comprobantes, lotes e historial (SPEC-FISC-004)

  Scenario: Listado paginado completo e independencia de cajas cerradas
    Given existen 120 comprobantes entre cajas cerradas y abiertas en Sucursal Central y Sucursal Norte
    And el usuario tiene comprobantes:page y comprobantes:get solo en Sucursal Central
    When abre Ventas > Comprobantes y consulta la página 3
    Then visualiza comprobantes de Sucursal Central de cajas abiertas y cerradas sin límite de 50 movimientos ni de 5 días

  Scenario: Presentación neutral de "No" sin advertencias intrusivas
    Given existen 5 facturas en estado "No" (NO_SOLICITADA) permitidas por política delegada
    When se muestran en Ventas > Comprobantes y en contadores del Dashboard
    Then aparecen con estilo neutral (sin badge rojo ni popups permanentes de advertencia)
    And permiten iniciar "Autorizar" cuando el usuario tiene comprobantes:set y son elegibles

  Scenario: Verificación masiva en ARCA es estrictamente de solo lectura
    Given 2 comprobantes están en "Por verificar" y uno ya obtuvo CAE externamente en ARCA
    When un usuario con comprobantes:get ejecuta "Verificar en ARCA"
    Then la verificación reporta "Autorizado detectado en ARCA (pendiente de consolidar)" sin escribir en BD ni devolver "Autorizado recuperado"
    And la consolidación ocurre únicamente al ejecutar la acción separada "Recuperar autorización" con comprobantes:set

  Scenario: Autorización masiva con resultados mixtos y seguimiento tras recarga
    Given el usuario confirma un lote de 10 comprobantes (8 elegibles, 2 excluidos: 1 Sí y 1 HISTORICO_SIN_EVIDENCIA)
    When cierra o recarga el navegador durante la ejecución y vuelve a Ventas > Comprobantes > Actividad fiscal
    Then el lote muestra el desglose exacto (ej. autorizados, rechazados, por verificar, omitidos y pendientes) sin perder estado ni duplicar ventas/cobros
    And cancelar el lote detiene solo los ítems aún en "Pendiente", nunca los ya enviados a ARCA

  Scenario: Historial fiscal íntegro sin contar verificaciones como intentos
    Given una factura sufrió 1 rechazo definitivo, 1 verificación de lectura y 1 reproceso autorizado
    When se abre /comprobantes/[id] en la sección "Historial fiscal"
    Then se muestran los 3 eventos cronológicos completos con usuario, PV, acción, código ARCA y mensaje, sin sobrescribir el rechazo previo
    And la verificación aparece diferenciada como consulta, no como intento de emisión

  Scenario: Identificación documental sin CAE y preservación histórica (FIS-D06, FIS-D12)
    Given una Factura B sin autorización acreditada (estado "No") y un Presupuesto ("No aplica")
    When se imprime el ticket térmico de la Factura B sin CAE
    Then muestra prominentemente "DOCUMENTO NO VÁLIDO COMO FACTURA" sin leyenda ni QR fiscal
    And no permite crear un nuevo enlace público compartible para esa Factura B sin CAE
    And el Presupuesto continúa compartiéndose e imprimiéndose con letra "X" y leyenda no válida como factura

  Scenario: Acciones contextuales conservadas en Caja Actual (FIS-D11)
    Given un cajero opera en CajaActual con comprobantes:get y comprobantes:set
    When ve un comprobante reciente de la caja abierta con estado "Por verificar" o "Rechazada"
    Then puede ejecutar Ver detalle, Verificar o Reprocesar usando los mismos servicios de SPEC-FISC-003 o abrir Comprobantes con el filtro de esa caja
```

---

## 10. Estrategia de pruebas y decisiones pendientes

- **Pruebas unitarias y API (`vitest`)**: paginación y filtros separados de `GET /api/comprobantes`; aislamiento tenant/sucursal; `evaluarCompartible` bloqueando nuevos links en comprobantes fiscales sin CAE mientras preserva comerciales legítimos y links vigentes; `Dashboard` sin corte de 5 días; permisos `comprobantes:page/get/set` en `permisos-rutas.test.ts`; tracking de lotes e historial.
- **Pruebas de componentes**: columna `Autorizada` con los 8 estados exactos y estilo neutral para `No`, vista `Actividad fiscal`, resumen mixto de lotes, sección `Historial fiscal` en `ComprobanteDetalleScreen`, `TicketImpresion` no-CAE y acciones rápidas en `CajaActual`.
- **Decisiones cerradas:**
  - `PD-F4-01` -> **Resuelta por `FIS-D11`** (conservar acciones rápidas autorizadas en `CajaActual` reutilizando servicios comunes y conservando su límite visual de 50 movimientos).
  - `PD-F4-02` -> **Resuelta por `FIS-D12`** (históricos preservan su condición real, se excluyen incompletos del envío masivo automático y no se inventan datos ni autorizaciones).
- **Pendiente para `plan.md` futuro:** estrategia física de procesamiento acotado/reanudable de `LoteAutorizacionFiscal`, evaluación documentada de Cron existente y recuperación/idempotencia según §7, compatible con límites reales de Next.js/Vercel. No bloquea el desarrollo de Caja; sí el uso de lotes de esta spec.
