# ⚙️ Especificación Técnica (SDD): Políticas de autorización fiscal

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-FISC-005` *(núcleo)* |
| **Versión** | `1.3.0` |
| **Estado** | ✅ **APROBADA** por Albano el 10/12/2026; [plan](plan.md) y [tareas](task.md) aprobados, implementada y 🟢 cerrada el 24/12/2026; `V1..V4` siguen pendientes de validación contable (`V1..V3`: autorización automática; `V4`: ver §5.2) |
| **Fecha de actualización** | 2026-12-24 |
| **Clasificación** | Núcleo transversal de PuntoX; independiente de `Tenant.Tipo` y del Portal de Proveedores |
| **Módulos relacionados** | Configuración fiscal, Ventas/POS (`crearVenta()`), Venta diferida (`PuestoCajaSeparado`), Cobros (`cobros/[id]`), Cuenta Corriente, Notas de Crédito y Débito, Comprobantes |
| **Depende de** | [SPEC-FISC-003](../integridad-concurrencia-fiscal/spec.md) (coordinador, permisos `facturacion:*`, estados técnicos), [SPEC-FISC-004](../gestion-general-comprobantes/spec.md) (seguimiento no intrusivo en `/comprobantes`), [SPEC-VENT-001](../portal-proveedores/orquestacion-venta-compra/spec.md) |
| **Relación con Cajas** | **No bloquea** desarrollo ni implementación de [SPEC-CAJA-001](../portal-proveedores/caja-compartida/spec.md) ni [SPEC-CAJA-002](../portal-proveedores/caja-por-usuario/spec.md) |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-10 | Borrador inicial (`FISC-DESIGN-01`): política automática predeterminada, delegación controlada, control en UI, 6 fechas y validaciones `V1..V4`. |
| 1.1.0 | 2026-12-10 | Consolidación (`FISC-CIERRE-01` + complemento): incorpora `FIS-D13`, preferencia inicial conceptual (`Solicitar autorización al confirmar` vs `Autorizar posteriormente`) en modo delegado, simplificación de UX **sin motivo manual ni popups** en operación elegible (registro automático de decisión y fundamento), alineación con estado neutral `No`, diferenciación entre `FechaAutorizacionArca` y `FechaRegistroRecuperacionArca`, rechazo HTTP inequívoco (`403` / `422`) sin cambios comerciales parciales ante intentos inválidos de delegación, matriz común de permisos (`facturacion:set` sin requerir `facturacion_supervision:set`), y referencias normativas directas verificadas. |
| 1.2.0 | 2026-12-10 | CONSOLIDACION-FINAL-01: ratifica para el núcleo transversal las decisiones previamente aprobadas: `AUTOMATICA` predeterminada; `DELEGADA_CONTROLADA` sólo en operaciones elegibles y con permisos; configuración tenant/sucursal y preferencia inicial existente; trazabilidad automática sin motivo en casos rutinarios y motivo sólo para excepciones sensibles; fechas comercial y fiscal diferenciadas. `V1..V4` continúan pendientes; ventana técnica WSFEv1 no se presenta como autorización legal y la configuración no modifica obligaciones normativas. |
| 1.2.1 | 2026-12-10 | **Aprobada por Albano** (10/12/2026). Sin cambios de contenido. |
| 1.3.0 | 2026-12-24 | Decisiones del [plan](plan.md) aprobadas por Albano: solo NC y ND emitidas desde una factura con CAE son elegibles; `V4` es una regla de proceso, sin bloqueo en el código (PD2, resuelve la contradicción de §5.2); la configuración propia de una sucursal es completa, modalidad y preferencia juntas (PD3); postergar no crea factura electrónica: la nota queda sin registro de ARCA y se ve `No` (PD8); las NC del Portal siguen automáticas (PD12). |

---

## 1. Resumen ejecutivo

Actualmente en PuntoX la autorización ante ARCA es puramente binaria: si `AfipHabilitado = true` (`src/lib/services/facturacion.service.ts:169-194`), `crearVenta()` (`src/lib/ventas/crearVenta.ts:491-515`), `cobros/[id]` y notas de crédito/débito solicitan CAE inmediatamente tras confirmar la transacción, sin distinguir política de empresa/sucursal ni preferencia operativa cuando una operación admite autorización posterior.

Esta especificación habilita una **configuración flexible, simple y no intrusiva** manteniendo el registro comercial, financiero y de stock íntegros (`FIS-D13`):
1. Conserva **`AUTOMATICA`** como modalidad predeterminada para todo comercio nuevo o existente (`FIS-D04`).
2. Incorpora **`DELEGADA_CONTROLADA`** por tenant (heredable o configurable por sucursal), con una **preferencia inicial conceptual** para operaciones elegibles (`Solicitar autorización al confirmar` vs `Autorizar posteriormente`), sin prevalecer nunca sobre obligaciones fiscales inmediatas ni sobre falta de permisos.
3. Ofrece el control **`Solicitar autorización en ARCA`** en operaciones elegibles **sin exigir motivo manual, texto justificativo ni confirmaciones reiteradas**: el sistema registra automáticamente la política, regla de elegibilidad, operador, fecha y decisión.
4. Define contratos de seguridad **inequívocos** (`403` sin permiso, `422` si la operación no es elegible, cero cambios parciales antes del commit), separa `FechaAutorizacionArca` de `FechaRegistroRecuperacionArca`, y documenta referencias normativas verificadas junto con `V1..V4` pendientes de dictamen contable.

---

## 2. Problema actual y evidencia del código

| # | Situación actual verificada | Evidencia exacta en el código | Impacto |
|---|---|---|---|
| **P-F5-01** | **Sin política configurable de autorización**: `ConfiguracionFiscal` gestiona `AfipHabilitado`, entorno y PV por sucursal sin modalidad de oportunidad. | `src/app/api/configuracion/fiscal/route.ts`, `puntos-venta/route.ts`, `arca.service.ts:170-371` | Impide configurar flujos delegados en comercios o sucursales cuyas operaciones elegibles lo admiten. |
| **P-F5-02** | **Disparo automático rígido**: `crearVenta()`, `cobros/[id]`, NC y ND llaman `autorizarComprobante` incondicionalmente si AFIP está habilitado. | `src/lib/ventas/crearVenta.ts:252-303, 491-515`, `src/app/api/cobros/[id]/route.ts:430-493`, `nota-credito/route.ts`, `nota-debito/route.ts` | No existe switch `"Solicitar autorización en ARCA"` ni preferencia inicial validada en servidor. |
| **P-F5-03** | **Falta de trazabilidad entre fallas, postergación y correlatividad**: cuando falta CAE no consta política aplicada ni vencimiento técnico. | `prisma/schema.prisma`, `src/app/api/dashboard/arca/route.ts:17` | Riesgo de mezclar fallas técnicas pre-envío con decisiones operativas de autorización posterior. |
| **P-F5-04** | **Riesgo de confundir cobro financiero con hecho fiscal**: cobros de CtaCte vs cobros de venta diferida requieren reglas diferenciadas. | `src/app/api/cobros/[id]/route.ts:136-345`, `Specs/portal-proveedores/flujo-y-reglas.md §4.4` | Cobrar cuenta corriente ya facturada nunca pide nuevo CAE; cobrar diferido perfecciona la venta original. |

---

## 3. Objetivos

1. Conservar **`AUTOMATICA`** como comportamiento predeterminado, sin fricción ni cambios para comercios estándar (`FIS-D04`, `FIS-D13`).
2. Permitir configurar **`DELEGADA_CONTROLADA`** por tenant y sucursal, incluyendo una preferencia inicial para operaciones elegibles (`Solicitar autorización al confirmar` vs `Autorizar posteriormente`) sin imponer todavía un diseño físico específico de esquema.
3. Simplificar al máximo la operación diaria: en operaciones elegibles, mostrar **`Solicitar autorización en ARCA`**, permitir alternarlo a operadores con `facturacion:set` **sin exigir motivo manual**, revalidar en backend al confirmar y registrar decisión y fundamento automáticamente.
4. Garantizar controles obligatorios en backend con respuestas explícitas e integridad financiera/stock intacta ante cualquier rechazo de política o permiso.
5. Mantener ortogonalidad con plataformas/medios de pago (`PAGO-D01..D09`), `Tenant.Tipo` y Portal de Proveedores, documentando normativa oficial verificada y validaciones `V1..V4`.

---

## 4. Alcance y exclusiones

### Incluye
- Modalidades de política por tenant y sucursal (`AUTOMATICA` | `DELEGADA_CONTROLADA`) y preferencia inicial conceptual para operaciones elegibles.
- Evaluador backend `evaluarElegibilidadAutorizacion()` invocado tanto para renderizar UI como para revalidar en el commit del backend.
- Control **`Solicitar autorización en ARCA`** en operaciones elegibles sin formulario de motivo manual.
- Trazabilidad automática de decisión, política efectiva, regla aplicada, operador y fechas, más integración neutral en [SPEC-FISC-004](../gestion-general-comprobantes/spec.md).
- Separación explícita de fechas (incluida `FechaAutorizacionArca` vs `FechaRegistroRecuperacionArca`) y respuestas inequívocas `403`/`422`.

### Excluye
- **CAEA**, emisión fiscal offline, talonarios manuales o contingencia automática (`FIS-D07` — spec futura).
- Usar nuevos puntos de venta o deshabilitar ARCA como mecanismo para omitir obligaciones fiscales.
- Permitir diferir ventas inmediatas entregadas y cobradas a Consumidor Final (`RG 1415 Art. 13`).
- Excepciones condicionadas por medio de pago, plataforma manual (`PAGO-D*`), `Tenant.Tipo` o pertenencia al Portal de Proveedores.
- Tesorería, conciliación bancaria o reapertura de cajas cerradas (`SPEC-CAJA-001/002`).

---

## 5. Marco normativo verificado y matriz de elegibilidad fiscal

**Fecha de consulta oficial:** `2026-12-10` (sin ejecutar operaciones reales sobre ARCA ni usar credenciales productivas).

### 5.1 Referencias normativas verificadas

| Norma / Documento técnico | Artículo / Sección verificada | Versión / Vigencia / URL oficial verificable | Regla verificada e interpretación para PuntoX | Estado |
|---|---|---|---|---|
| **RG (AFIP/ARCA) N° 1415/2003** *(modif. RG 2098/2006 y concordantes)* | **Art. 13 — Oportunidad de emisión y entrega** (Cap. C) | Texto ordenado en Biblioteca Electrónica / InfoLeg (`https://biblioteca.afip.gob.ar` · `http://www.infoleg.gob.ar`) | En **compraventa de cosas muebles**, la obligación nace al verificarse entrega/puesta a disposición o percepción total/parcial del precio (**lo que fuere anterior**); en **servicios**, al concluir prestación o percibir precio (**lo anterior**); servicios continuos al fin del mes calendario; anticipos que congelan precio el día de percepción. **Plazos:** a Consumidor Final entrega en el mismo momento; a responsables (RI, exentos, etc.) dentro de **10 días corridos** desde emisión. **Conclusión:** la entrega o cobro presencial a Consumidor Final no admite postergación discrecional. | Confirmado |
| **RG (AFIP/ARCA) N° 4290/2018** | Generalización de comprobantes electrónicos y **Puntos de Venta / Domicilios** | `https://biblioteca.afip.gob.ar/rg/rg_4290_2018_afip` (vigente) | Generaliza comprobantes electrónicos/controladores fiscales; PVs de 5 dígitos vinculados unívocamente a domicilio comercial/fiscal declarado (`FIS-D02`). Prohibido usar PVs alternativos para eludir correlatividad. | Confirmado |
| **RG (AFIP/ARCA) N° 4291/2018** | **Art. 9** y Régimen de Factura Electrónica unificado | `https://biblioteca.afip.gob.ar/rg/rg_4291_2018_afip` (vigente) | Consignar `CbteFch` fija fecha de emisión al otorgarse CAE (o fecha de otorgamiento si se omite). Punto de venta electrónico exclusivo y distinto de otros medios o canales ("Comprobantes en línea" vs Web Services). | Confirmado |
| **RG (AFIP/ARCA) N° 4540/2019** | Emisión de **Notas de Crédito y Débito** (`CbtesAsoc`) | Biblioteca Electrónica / ARCA (`http://www.infoleg.gob.ar`) | Solo el emisor original emite NC/ND; obligatorio vincular comprobante(s) asociado(s) (`CbteAsoc`, rechazo técnico WSFEv1 `10197` si falta); plazo de emisión de **15 días corridos** desde el hecho motivante. Sustenta `COMP-3` (factura asociada con CAE previo). | Confirmado |
| **Manual para el Desarrollador WSFEv1** (ARCA) | **V. 4.8** — `FECAESolicitar`, `FECompUltimoAutorizado`, `FECompConsultar`, **`Error 10016`** | Endpoints verificados: [Producción WSDL](https://servicios1.afip.gov.ar/wsfev1/service.asmx?WSDL) · [Homologación WSDL](https://wswhomo.afip.gov.ar/wsfev1/service.asmx?WSDL) (Ayuda › WebService › Manuales en `arca.gob.ar`) | Ventana técnica `CbteFch` respecto del día `N`: **`Concepto 1` (Productos)** `[N - 5, N + 5]` (y sin exceder el mes de presentación según especificación WSFEv1); **`Concepto 2/3` (Servicios/Mixto)** `[N - 10, N + 10]`. Correlatividad numérica y cronológica ascendente (`CbteFch >= último autorizado` en la serie). **Regla clave:** las ventanas técnicas son topes de validación del Web Service, **no** constituyen una autorización normativa general para postergar facturación obligatoria. | Confirmado |

### 5.2 Matriz de elegibilidad por operación (`FIS-D04`, `FIS-D13`)

| Operación / Flujo | ¿Admite elegir en `"Solicitar autorización en ARCA"`? | Comportamiento y fundamento | Categoría |
|---|---|---|---|
| **Documento no fiscal** (`Presupuesto`, `Remito`, `Recibo` tipo 7) | No aplica | Estado visible `No aplica`. Nunca solicita CAE. | Norma confirmada |
| **Comprobante ya `Sí` (`AUTORIZADO`)** | No (bloqueado) | Jamás vuelve a solicitar autorización. | Técnico + Norma |
| **Cobro de Cuenta Corriente** (`POST /api/CtaCteCliente`) | No aplica | Emite `Recibo` financiero sobre comprobantes ya existentes; no genera obligación fiscal nueva. | Norma + Dominio |
| **Venta inmediata en mostrador a Consumidor Final** (con entrega o pago en el acto) | **NO — Automático obligatorio** | RG 1415 Art. 13 exige emisión y entrega en el mismo momento. No se muestra control editable; siempre autoriza automáticamente si ARCA está habilitado. | Norma confirmada |
| **Venta diferida (`PuestoCajaSeparado`) al registrar el pedido en mostrador** | **Diferida al cobro por diseño del flujo** | Antes del cobro/entrega no pide CAE todavía; el hito de autorización es el cobro en `cobros/[id]`. | Flujo vigente |
| **Cobro de Venta Diferida (`POST /api/cobros/[id]`)** | **Automático obligatorio salvo regla `V2` aprobada** | Al cobrar en efectivo/tarjeta/transferencia o a Consumidor Final nace/perfecciona obligación inmediata (`RG 1415 Art. 13`). Delegación posible solo si pasa a CtaCte sin entrega simultánea bajo dictamen `V2`. | Norma + Pendiente `V2` |
| **Venta inmediata a RI / Monotributista (CUIT) presencial** | **Automático obligatorio hasta validar `V1`** | Conserva autorización automática mientras el contador no apruebe lo contrario para entregas inmediatas a responsables (`V1`). | Pendiente `V1` |
| **Factura de pedido B2B previa a despacho físico (`SPEC-PROV-009`)** | **Automático obligatorio hasta validar `V3`** | Si aún no ocurrió entrega física ni cobro anticipado, `V3` evaluará si la oficina puede emitir comercialmente previo al despacho; si ya hubo entrega/cobro, es obligatorio automático. | Pendiente `V3` |
| **Nota de Crédito / Nota de Débito (`nota-credito`, `nota-debito`)** | **Elegible en `DELEGADA_CONTROLADA` (alcance final sujeto a `V4`)** | Requiere factura asociada con CAE (`RG 4540`, `COMP-3`). Permite elegir autorizar al confirmar o dejar en `No` dentro de límites de `V4` y ventana WSFEv1. | Operativo + Pendiente `V4` |
| **Proveedor vs Comercio común / Medio o Plataforma de Pago** | **Reglas idénticas** | No existen excepciones por `Tenant.Tipo`, Portal ni medio/plataforma (`PAGO-D*`). | Aprobado |

> **Regla de seguridad normativa:** mientras `V1..V4` permanezcan pendientes de validación contable profesional, **ninguno** de esos casos pendientes habilita postergación automática en producción. En `V1..V3` el backend mantiene la autorización automática. En `V4` (NC y ND) la función existe, pero `DELEGADA_CONTROLADA` **no se activa en un comercio real** hasta tener el dictamen: es una regla de proceso, sin bloqueo en el código (Albano, 24/12/2026). Nada de esto bloquea la entrega documental ni implementación de `SPEC-FISC-003` y `SPEC-FISC-004`.

---

## 6. Configuración de empresa y experiencia operativa (`FIS-D13`)

### 6.1 Parámetros conceptuales de configuración (`configuracion:get/set`)

1. **Modalidad efectiva (Tenant predeterminado + Herencia o Configuración propia por Sucursal)**:
   - **`AUTOMATICA`** *(predeterminada para todo comercio nuevo y existente)*: solicita autorización automáticamente cuando corresponda conforme al flujo comercial/fiscal; no muestra interruptor de delegación en operaciones.
   - **`DELEGADA_CONTROLADA`**: habilita el control **`Solicitar autorización en ARCA`** exclusivamente en operaciones que backend clasifique como elegibles y únicamente para operadores con permiso **`facturacion:set`** (quienes carezcan de `facturacion:set` siguen bajo autorización automática).
2. **Preferencia inicial para operaciones elegibles** *(solo aplica cuando la modalidad efectiva es `DELEGADA_CONTROLADA`)*:
   - **`Solicitar autorización al confirmar`** *(opción conservadora por defecto)*.
   - **`Autorizar posteriormente`**: fija como valor inicial `false` (desmarcado) el control **`Solicitar autorización en ARCA`** en operaciones elegibles, evitando que el operador deba desactivarlo manualmente en cada operación cuando la modalidad habitual de la sucursal es autorizar después.
   - **Restricciones:** esta preferencia conceptual (cuyo diseño físico queda para `plan.md`, sin asumir enum o campo adicional innecesario ahora) **jamás** prevalece sobre una obligación fiscal inmediata ni sobre la ausencia de permiso `facturacion:set`.

### 6.2 Flujo operativo simplificado y control **“Solicitar autorización en ARCA”**

En una operación elegible con modalidad efectiva `DELEGADA_CONTROLADA` y operador autorizado (`facturacion:set`):
1. La interfaz muestra el control **`Solicitar autorización en ARCA`** reutilizando componentes estándar (checkout POS / Cobros diferidos / NC-ND) con el valor inicial proveniente de la preferencia efectiva.
2. Si el operador desea cambiarlo (de `true` a `false` o viceversa), alterna el control **en un solo clic**:
   - **NO se exige** selección de motivo, texto justificativo, confirmaciones extra, formularios adicionales ni ventanas emergentes reiteradas.
3. Al confirmar la operación:
   - El backend **revalida** permiso + elegibilidad antes de persistir el comprobante.
   - Se registra normalmente la operación comercial, los pagos (`FormaPago`) y la actualización de stock correspondiente.
   - Si decidió autorizar al confirmar (`true`): dispara `SPEC-FISC-003` tras el commit comercial.
   - Si decidió autorizar posteriormente (`false`): guarda el comprobante en estado visible **`No`** (`NO_SOLICITADA`) y **registra automáticamente** (sin input manual):
     - Política efectiva aplicada (`DELEGADA_CONTROLADA`),
     - Regla de elegibilidad que habilitó la decisión,
     - Operador (`UsuarioId`),
     - Fecha y hora exacta,
     - Decisión (`SOLICITAR` | `DELEGAR`),
     - Hito o plazo fiscal de referencia cuando corresponda.
4. **Motivo manual reservado:** solo se exige justificación escrita del operador en acciones excepcionales sensibles definidas en `SPEC-FISC-003` (como resolución supervisada de inconsistencias `INCONSISTENTE` bajo `facturacion_supervision:set`).

```text
+-------------------------------------------------------------------+
| Confirmar emisión / ajuste                                        |
|-------------------------------------------------------------------|
| Total: $ 48.500,00  |  Stock y pagos se registran normalmente     |
|                                                                   |
| [ ] Solicitar autorización en ARCA                                |
|     (Valor inicial según preferencia de sucursal: posterior.      |
|      Si no se solicita ahora, quedará en "No" para autorizar      |
|      luego desde Ventas > Comprobantes.)                          |
|                                                                   |
|                              [ Cancelar ]   [ Confirmar registro ]|
+-------------------------------------------------------------------+
```

---

## 7. Seguimiento fiscal, fechas y experiencia no intrusiva

### 7.1 Distinción obligatoria de situaciones sin CAE

El sistema distingue explícitamente seis estados/causas para evitar mezclar problemas técnicos con decisiones de negocio:
1. **Operación previa al nacimiento de obligación** (ej. `PuestoCajaSeparado` antes de cobrar/entregar, o documento `No aplica`).
2. **Obligación/operación elegible dejada para autorizar posteriormente** dentro de `DELEGADA_CONTROLADA` (`NO_SOLICITADA`, visible como **`No`**).
3. **Falla técnica anterior al envío** (`ERROR_PREVALIDACION`, visible **`No`** con detalle técnico comprensible) — **nunca** se clasifica como delegación voluntaria.
4. **Resultado incierto tras envío potencial** (`RESULTADO_INCIERTO`, visible **`Por verificar`**).
5. **Rechazo definitivo confirmado por ARCA** (`RECHAZO_ARCA_CONFIRMADO`, visible **`Rechazada`**).
6. **Autorización confirmada** (`AUTORIZADO`, visible **`Sí`**).

> Deshabilitar la integración ARCA en configuración **no** elimina obligaciones tributarias ni convierte una operación fiscal en exenta. Asimismo, las ventanas técnicas de WSFEv1 (`N±5` / `N±10`) son límites de validación del Web Service y **nunca** fundamento legal para diferir facturación obligatoria.

### 7.2 Separación estricta de fechas (7 conceptos)

| Concepto temporal | Significado | Modificación / Restricción |
|---|---|---|
| **1. `FechaOperacion` (`Comprobante.Fecha`)** | Fecha/hora comercial del comprobante (hora Argentina). | No se auto-modifica para "ajustarse" a ventanas de ARCA. |
| **2. `FechaCobro`** | Fecha/hora de percepción en `Caja` / `FormaPago` / `Recibo`. | Inmutable; independiente de cuándo se obtenga CAE. |
| **3. `FechaEntrega`** *(cuando aplique)* | Fecha de entrega/despacho logístico. | Fija hito normativo cuando antecede al cobro (`RG 1415 Art. 13`). |
| **4. `FechaFiscal` (`CbteFch`, `YYYYMMDD` ART)** | Día informado a ARCA en `FECAESolicitar` (`diaComprobante()`). | Congelada al pasar a `SOLICITANDO`; valida `[N-5,N+5]`/`[N-10,N+10]` y `>= UltimaFechaCbte`. |
| **5. `FechaSolicitudArca`** | Timestamp del envío (o último intento) a WSFEv1. | Auditoría de solo lectura en `IntentoFacturaElectronica`. |
| **6. `FechaAutorizacionArca`** | Fecha/hora efectiva de autorización informada por ARCA al emitir/consultar CAE. | Solo lectura; nunca se inventa en históricos si no consta en evidencia (`FIS-D12`). |
| **7. `FechaRegistroRecuperacionArca`** | Fecha/hora en que PuntoX recuperó o consolidó la autorización vía `FECompConsultar`. | **Nunca se usa como `FechaAutorizacionArca` histórica cuando falte evidencia.** |

### 7.3 Experiencia no intrusiva y tratamiento de vencimientos

- El estado **`No`** en `/comprobantes` y contadores del Dashboard se presenta de forma **neutral** (sin advertencias rojas permanentes ni popups recurrentes durante el trabajo diario).
- Si un comprobante en `No` se acerca al fin de ventana técnica (`CbteFch`) o queda detrás de `UltimaFechaCbte` de su serie, se informa **contextualmente al intentar autorizar o en filtro/detalle** en `/comprobantes` (y nunca altera automáticamente `FechaOperacion` ni `CbteFch` de forma silenciosa para sortear `Error 10016`).

---

## 8. Contratos de seguridad e integridad inequívocos

| Escenario de request inválido al operar (`crearVenta`, `cobros/[id]`, `nota-credito`, `nota-debito`) | Respuesta HTTP y efecto obligatorio |
|---|---|
| Envía `solicitarArca: false` **sin permiso `facturacion:set`** | **`403 Forbidden`** explícito (*"No tenés permiso para elegir la oportunidad de autorización fiscal"*). **Cero cambios comerciales, de stock, pagos ni caja.** |
| Envía `solicitarArca: false` sobre una **operación no elegible / obligatoria inmediata** (o con política efectiva `AUTOMATICA`) | **`422 Unprocessable Entity`** *(o `400` de validación comercial equivalente, consistente con `createError.validation`)* indicando explícitamente que la operación requiere autorización fiscal inmediata. **Cero persistencia parcial en BD.** |
| Envía `solicitarArca: true` sobre comprobante que ya está en **`Sí` (`AUTORIZADO`)** | Rechazo idempotente/validación sin duplicar venta, cobro ni llamada a `FECAESolicitar`. |

---

## 9. Criterios de aceptación verificables

```gherkin
Feature: Políticas configurables y experiencia simplificada de autorización fiscal (SPEC-FISC-005)

  Scenario: Comercio en modalidad AUTOMATICA predeterminada
    Given un comercio nuevo o existente con política AUTOMATICA
    When un cajero confirma una venta Factura B en efectivo
    Then no aparece el control editable "Solicitar autorización en ARCA"
    And se solicita el CAE automáticamente tras confirmar la venta, stock y pagos

  Scenario: Configuración heredada y propia por sucursal con preferencia inicial
    Given el tenant tiene política DELEGADA_CONTROLADA y preferencia "Solicitar autorización al confirmar"
    And Sucursal Norte sobrescribe configuración propia con preferencia "Autorizar posteriormente"
    And Sucursal Sur hereda la configuración del tenant
    When un operador con facturacion:set inicia una operación elegible en Sucursal Norte
    Then el control "Solicitar autorización en ARCA" aparece desmarcado por defecto
    And en Sucursal Sur aparece marcado por defecto

  Scenario: Delegación habitual sin motivo manual y con trazabilidad automática
    Given la sucursal tiene DELEGADA_CONTROLADA y una operación es clasificada elegible por backend
    And el operador tiene facturacion:set
    When confirma la operación con "Solicitar autorización en ARCA" desmarcado
    Then el sistema no pide seleccionar motivo, texto justificativo ni confirmaciones adicionales
    And registra venta, pagos en FormaPago y stock normalmente
    And guarda el comprobante con estado visible "No" (NO_SOLICITADA) registrando automáticamente política, regla de elegibilidad, operador, fecha y decisión
    And el listado muestra "No" con estilo neutral sin advertencias intrusivas ni alertas rojas

  Scenario: Bloqueo inequívoco de solicitud sin elegibilidad o sin permiso
    Given un cajero tiene ventas:set pero NO facturacion:set (o la operación es venta de mostrador entregada a Consumidor Final)
    When intenta confirmar enviando solicitarArca = false en el payload
    Then el backend rechaza con 403 (sin permiso) o 422 (no elegible) antes de guardar nada
    And no deja ventas, pagos ni movimientos parciales en base de datos

  Scenario: Separación entre FechaAutorizacionArca y FechaRegistroRecuperacionArca
    Given una factura quedó en "Por verificar" el 2026-12-08 y ARCA la autorizó ese mismo día
    When un operador ejecuta Recuperar autorización el 2026-12-10
    Then FechaAutorizacionArca conserva la fecha informada por ARCA (y no se inventa si faltara)
    And FechaRegistroRecuperacionArca registra 2026-12-10
    And FechaOperacion y FechaCobro permanecen inalteradas

  Scenario: Cobro de cuenta corriente y medios de pago no alteran la política fiscal
    Given una Factura A en Cuenta Corriente ya autorizada ("Sí")
    When se cobra total o parcialmente mediante transferencia o plataforma manual
    Then no se solicita nueva autorización ARCA y los importes de FormaPago quedan íntegros

  Scenario: Casos pendientes V1..V4 mantienen autorización automática hasta dictamen contable
    Given una venta presencial a Responsable Inscripto con entrega inmediata (V1 pendiente)
    Then permanece sujeta a autorización automática obligatoria hasta habilitarse tras validación profesional
```

---

## 10. Estrategia de pruebas y validaciones profesionales pendientes

### Estrategia de pruebas
- **Unitario (`vitest`)**: `evaluarElegibilidadAutorizacion()` en todas las combinaciones `(política, preferencia, sucursal propia/heredada, permiso facturacion:set, receptor, tipo comprobante, entrega/cobro consumado)`; cálculo de fechas sin auto-reemplazo; distinción `FechaAutorizacionArca` vs `FechaRegistroRecuperacionArca`.
- **API (`vitest`)**: respuestas inequívocas `403`/`422` sin persistencia parcial en `POST /api/comprobantes`, `cobros/[id]`, `nota-credito`, `nota-debito`; trazabilidad automática sin motivo manual en operación elegible.
- **Componente**: renderizado no intrusivo de `"Solicitar autorización en ARCA"` con valor inicial derivado de configuración efectiva y sin modal de motivo al confirmar.

### Validaciones contables / impositivas pendientes (`V1..V4`, no bloquean entrega documental)

| Código | Cuestión sujeta a dictamen de contador matriculado | Efecto mientras siga pendiente |
|---|---|---|
| **V1** | Venta inmediata en mostrador con entrega de mercadería a **Responsable Inscripto / Monotributista (CUIT)** — alcance admisible para diferir envío dentro de ventana técnica tras entrega. | Se mantiene **Automático obligatorio**. |
| **V2** | **Cobro de Venta Diferida (`PuestoCajaSeparado`)** que pasa íntegramente a Cuenta Corriente sin pago ni entrega simultánea. | Se mantiene **Automático obligatorio** al confirmar cobro salvo confirmación expresa. |
| **V3** | **Pedidos B2B (`SPEC-PROV-009`)** emitidos comercialmente en oficina antes de carga/despacho físico y sin cobro anticipado. | Se mantiene **Automático obligatorio** salvo confirmación expresa. |
| **V4** | Plazo operativo máximo admisible dentro de los 15 días de `RG 4540` para **Notas de Crédito y Débito** en `No` antes de cierre mensual IVA. | Acota la ventana operativa máxima de NC/ND delegadas. |
