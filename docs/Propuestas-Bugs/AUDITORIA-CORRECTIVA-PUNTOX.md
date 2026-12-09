# PUNTO X — Auditoría correctiva y plan de remediación

**Versión:** 1.0 — propuesta de trabajo, pendiente de aprobación  
**Fecha de consolidación:** 8 de diciembre de 2026  
**Repositorio:** [BoschiAlbano/PuntoX](https://github.com/BoschiAlbano/PuntoX)  
**Base auditada:** HEAD local `c1044f10`; referencia remota informada `c7292b4`. Las referencias son las de los informes, no una comprobación nueva del remoto.  
**Documento complementario:** `PROPUESTAS-EVOLUCION-PORTAL-PROVEEDORES-v0.4.md` (evolución comercial). Este documento no lo sustituye.

> **Estado:** investigación de solo lectura. No se modificó código, specs, configuraciones, datos ni ramas; no se ejecutaron pruebas ni se consultaron servicios operativos. Las referencias de línea corresponden al código auditado, y deben actualizarse antes de intervenir. No se da por demostrada una incidencia en producción, una explotación ni una pérdida económica.

## 1. Resumen ejecutivo y decisiones prioritarias

El núcleo comercial es reutilizable, pero presenta debilidades en recuperación fiscal, autorización, consistencia de inventario y operaciones financieras. La revisión inicial de Antigravity fue amplia; Codex realizó una validación general y tres cierres focalizados. No todos los subhallazgos recibieron una segunda verificación completa. No se recomienda una nueva auditoría general: cada tarea debe cerrar su evidencia pendiente como parte de su preparación.

### Prioridad inmediata

| Orden | Bloque | Por qué importa | Acción recomendada |
|---|---|---|---|
| 1 | ARCA: resultado desconocido y reprocesamiento | Se puede perder la capacidad de recuperar una autorización ya concedida. Impacto fiscal potencial grave. | Corregir la clasificación del error de transporte; preservar identidad fiscal y consultar antes de reemitir. Validar reprocesos. |
| 2 | Aislamiento multi-tenant y permisos | Operaciones financieras pueden referenciar entidades ajenas; permisos retirados pueden seguir autorizando escrituras. | Validar pertenencia de cada referencia y establecer revocación efectiva; pruebas negativas. |
| 3 | Entorno de pruebas independiente | La base compartida con producción no es apta para verificar carreras, constraints y rollback. | Preparar una base PostgreSQL de prueba aislada antes de ejecutar pruebas de integración o migraciones. |
| 4 | Stock y numeración | Ventanas de concurrencia y edición absoluta pueden comprometer existencias y comprobantes. | Proteger invariantes con escrituras atómicas y constraints verificadas; probar con concurrencia real. |
| 5 | Caja, cobros y crédito | Riesgo de cobros duplicados, caja cerrada y deuda superior al límite autorizado. | Coordinar con SPEC-VENT-001/CAJA-001/CTA-001 y ampliar criterios de aceptación. |
| 6 | Actualización masiva de precios | Un producto con precio positivo puede pasar a cero cuando el costo es cero. | Definir significado del costo cero, preservar precio salvo decisión explícita; probar redondeo y contrato UI. |

Si el sistema ya realiza facturación fiscal real, comunicar el defecto de recuperación de CAE y revisar el uso de reprocesos ante resultados inciertos con el responsable operativo. No inferir que ya existen comprobantes duplicados ni intentar reparar registros fiscales sin conciliación autorizada.

### Cómo interpretar el inventario

- **C:** defecto o comportamiento confirmado por inspección de código. No equivale a reproducción en producción.
- **P:** confirmación parcial; existe evidencia relevante, pero faltan condiciones, recorrido o contrato.
- **R:** riesgo de concurrencia u otro riesgo que requiere prueba o verificación de constraints.
- **NV:** no verificado independientemente; no significa refutado ni inexistente.
- **PLAN:** solución ya prevista, no necesariamente implementada.
- **SPEC/GAP/DEC:** contradicción, escenario inconcluso o decisión de producto; no defecto de código necesariamente.

Prioridades propuestas: **P0** protección de dinero, stock, datos y fiscalidad; **P1** corrección importante o bloqueante antes del flujo afectado; **P2** mejora correctiva posterior. La prioridad de investigar un riesgo puede ser P0 aun si la evidencia todavía es parcial. No se aprueba automáticamente ninguna implementación.

## 2. Referencias, alcance y coordinación

Los cinco informes correctivos se conservan al final como anexos, con sus conclusiones originales y sus limitaciones. Las tablas de este documento son la interpretación consolidada; prevalecen sobre las propuestas de implementación no contrastadas de los anexos.

- A: AUD-COR-01, Antigravity.
- B: AUD-COR-02, Codex (validación general).
- C: AUD-COR-02A, Codex (seguridad).
- D: AUD-COR-02B, Codex (precios, NC, compras y productos).
- E: AUD-COR-02C, Codex (caja, cobros y gastos).

El informe A anuncia COR-BUG-19 en el resumen, pero desarrolla únicamente COR-BUG-01 a COR-BUG-15. No existen cuatro hallazgos adicionales documentados con esos identificadores. Se conservan los 15 grupos y se distinguen sus subhallazgos, sin inventar BUG-16 a BUG-19. D reutiliza COR-BUG-15a–e para problemas que originalmente también aparecían en BUG-06: la matriz aclara el vínculo para evitar duplicación.

SPEC-VENT-001: tareas 1–5 completadas según los informes; 6–9 pendientes en la referencia auditada. No duplicar el helper de caja ni migraciones de rutas. SPEC-CAJA-001 y SPEC-CTA-001 ya prevén parte de la solución. Los recuentos de specs activas de A no se toman como verificados: consultar el índice vigente antes de modificarlo.

## 3. Inventario técnico consolidado

### 3.1 Fiscalidad

| ID de trabajo (origen) | Estado | Prioridad | Evidencia y acción mínima |
|---|---|---|---|
| FIS-01 (BUG-01) | C | P0 | `arca.service.ts:310–338`; `facturacion.service.ts:350–426,520–560`. El adaptador transforma excepciones en rechazo y evita el camino de recuperación de PENDIENTE. Separar rechazo definitivo de resultado desconocido; conservar comprobante, punto de venta, tipo y número; consultar y comparar identidad/contenido antes de reemitir. |
| FIS-02 (BUG-02) | P/R | P0 | `bulk-reprocesar/route.ts:160–180`; `facturacion.service.ts:323–530`. Borrado previo confirmado por lectura; pérdida de CAE por carrera no reproducida. Centralizar ciclo de vida; no eliminar registros inciertos; serializar emisión fiscal y recuperación de forma durable. |
| FIS-03 (BUG-02) | NV | P0 verificar | A cita punto de venta legacy en reproceso masivo y selección de usuario arbitrario en individual (`reprocesar/route.ts:89–100`). Verificar resolución desde comprobante/sucursal y permisos; no cambiar numeración fiscal histórica. |
| FIS-04 (DEC-03 / TEC-10) | P | P1 | SPEC-PROV-006 D10/D12. Aviso posterior a autorización manual podría demorarse hasta cron. Definir entrega recuperable y deduplicada; verificar comportamiento real antes de introducir outbox. |

**Aceptación FIS:** con SDK simulado, probar rechazo definitivo, fallo antes de enviar, fallo tras autorización simulada, reintento, resultado de consulta inconcluso, solicitudes concurrentes, reproceso individual/masivo y puntos de venta distintos. Una venta no debe autorizar un segundo comprobante por incertidumbre de transporte. Si consulta no permite establecer resultado, conservar estado incierto y derivar revisión. No mantener innecesariamente locks o transacciones de DB durante llamadas externas. No usar ARCA operativo para pruebas.

### 3.2 Seguridad y autorización

| ID (origen) | Estado | Prioridad | Evidencia y corrección |
|---|---|---|---|
| SEC-01 (BUG-11) | C en código | P0 | `proveedores/cta-cte/route.ts:145–198,234–240,319–324`: proveedorId sin validación de pertenencia visible. Resolver por tenant antes de escritura; FK simple no garantiza aislamiento. |
| SEC-02 (BUG-11) | P | P0 | `CtaCteCliente/route.ts:297,371`: clienteId. Completar recorrido y validar pertenencia. |
| SEC-03 (BUG-11) | C en servicio | P0 | `comprobantes.ts:298–309`: `formaPago.clienteId` sustituye cliente principal. Exigir identidad o excepción comercial explícitamente autorizada y tenant-aware. |
| SEC-04 (BUG-11) | P | P0 | `comprobantes.ts:298–322,867–895,984–997`: tarjetaId/chequeId. Verificar validaciones indirectas y constraints; validar propiedad y estado. |
| SEC-05 (BUG-11) | C en código | P0 | `notificaciones/route.ts:153–200`: UsuarioId aceptado sin pertenencia visible. Resolver usuario del mismo tenant; null solo para notificación global autorizada, no convertir ID inválido silenciosamente en global. |
| SEC-06 (BUG-12) | C | P0 | `getAuthUser.ts:213–239`: permiso presente en JWT no se contrasta con DB, mientras permiso ausente sí activa fallback. Definir política de revocación efectiva para operaciones sensibles. |
| SEC-07 (BUG-12) | C/P | P1 | `getAuthUser.ts:36–60,320–354,436–520`; `roles/route.ts:537–540`: caché 30/60 s, actualización de metadatos asíncrona. Revisar invalidación de roles, bloqueo y eliminación en todas las instancias; no asumir que invalidación local revoca JWT. |
| SEC-08 (BUG-12) | P | P1 | `checkActiveSession` opcional, relación con sessionId y cambio de clave pendientes de recorrido completo. Definir sesión y logout efectivos; no afirmar revocación global garantizada. |
| SEC-09 (BUG-13) | P | P1 | `empleados/cambiar-password/route.ts:27,50–56`: permiso administrativo antes de rama isSelf. Permitir autocambio con controles de identidad y proteger cambio de terceros. |
| SEC-10 (BUG-13) | C/P | P0 | `empleados/route.ts:916–970,1014–1043,1218–1240`: guard no cubre `rolId:null` pero escritura elimina roles; múltiples perfiles pendientes. Proteger roles privilegiados según tipo y autoridad. |
| SEC-11 (BUG-13) | P | P1 | `roles/route.ts:554–632`: protección por etiqueta/ID; bloquea roles asignados. Proteger tipos de sistema, no nombres; no afirmar escalación general. |
| SEC-12 (BUG-13) | NV | P1 verificar | `actions-preferencias-venta.ts:71–81`: verificar autorización efectiva de escritura, no solo autenticación. |
| SEC-13 (BUG-14) | P | P1 | `getAuthUser.ts:360–426`: filtro de sucursal activa incompleto; `verifyUserBranch.ts` más estricto. Unificar helper y exigir estado activo/no eliminado salvo recorridos históricos explícitos. |
| SEC-14 (BUG-14) | NV/P | P1 | `sucursales/route.ts` y `[id]/route.ts`: comparar DELETE alternativo y guard de caja abierta; revisar cambio de principal, límites concurrentes y acceso admin. |
| SEC-15 (BUG-14 / PLAN-01) | P/PLAN | P1 | `caja/route.ts:61–74,724–737,889–902`: sucursal omitida/null y autorización. Coordinar helper con VENT-001; no suponer que permiso caja habilita sucursal ajena/inactiva. |
| SEC-16 (RISK-05) | NV/DEC | P1 revisar | Dashboard con sesión sin permiso específico según A/ROADMAP. Definir acceso a datos financieros por rol; distinguir decisión intencional de exposición indebida. |

**Aceptación SEC:** pruebas negativas con dos tenants sintéticos, IDs válidos ajenos e inexistentes, cliente principal vs forma de pago, usuarios ajenos en notificaciones, rechazo sin modificación de comprobantes/caja/stock, revocación con JWT anterior, bloqueo con caché poblada, cambio de rol y error de sincronización, roles múltiples y nulos, contraseña propia/terceros, sucursal inactiva/eliminada/ajena y ambos DELETE. Verificar migraciones y restricciones reales antes de afirmar explotabilidad. No probar con cuentas ni datos reales de otros comercios.

### 3.3 Inventario y numeración

| ID (origen) | Estado | Prioridad | Evidencia y acción |
|---|---|---|---|
| INV-01 (BUG-03 / TEC-01) | R, ventana estática confirmada | P0 | `crearVenta.ts:116–216,304`; `comprobantes.ts:240–281`. Validación previa, decremento posterior. Proteger cantidad disponible mediante escritura condicional o bloqueo consistente en transacción; respetar PermiteStockNegativo y semántica de reservas/carga. No descontar doble componentes. |
| INV-02 (BUG-06 / D:15a) | C en código; carrera condicionada | P0 | `productos/route.ts:760–790`: stock absoluto desde formulario puede sobrescribir venta reciente. Separar edición de ficha y ajuste explícito, con control de versión o delta apropiado y auditoría. |
| NUM-01 (BUG-15 / TEC-05) | P/R | P0 | `contadores.ts:38–66`; schema:701–707. Inicialización findFirst/create susceptible a carrera. Unique tradicional con NULL no basta; confirmar SQL histórico, ámbito de numeración interna y reglas legacy. Diseñar incremento seguro, no cambiar numeración ARCA. |

**Aceptación:** dos ventas sobre últimas unidades, combos, stock negativo permitido/prohibido, edición de ficha durante venta, ajuste real durante venta, reversión, reservas futuras y stock en calle; dos inicializaciones concurrentes de contador con sucursal y sin sucursal, conflicto recuperable, rollback. No prometer secuencias sin saltos salvo contrato explícito.

### 3.4 Precios, notas de crédito, compras y Storage

| ID (origen) | Estado | Prioridad | Evidencia y acción |
|---|---|---|---|
| PRE-01 (BUG-05) | C | P1 | `actualizar-masivo/route.ts:55–62`: ceil_99(1299.10) devuelve 1299; si el criterio es redondear hacia arriba al siguiente terminado en 99, corresponde 1399. Cubrir fronteras. |
| PRE-02 (BUG-05) | C, impacto condicionado | P0 | `:222–223`: costo cero y precio anterior positivo producen precio cero. Definir costo desconocido/gratuito; no sobrescribir precio válido por defecto. |
| PRE-03 (BUG-05) | P | P1 | `:206–232`: incremento porcentual/fijo se aplica al margen. Contrastar UI/schema/spec antes de cambiar fórmula. |
| PRE-04 (BUG-05) | P | P1 | `:187–199`: precio redondeado conserva porcentaje previo. Definir margen objetivo vs efectivo. |
| PRE-05 (BUG-05) | R | P1 | `:105–141,253–260`: lectura previa y escrituras por ID; edición concurrente/listas reemplazadas. Controlar actualización obsoleta y pertenencia. |
| NC-01 (BUG-04) | P | P1 | `notaCredito.ts:40–126`; `notaCredito.db.ts:18–67`: acreditado agrupado por SKU y distribuido por línea. Verificar origen, consultas y tope global; no dar por confirmada sobreacreditación. |
| NC-02 (BUG-04) | NV/R | P1 | Descuento prorrateado, múltiples NC, devolución previa, solicitudes concurrentes y factura cobrada. Verificar límite acumulado por cantidad/importe y efecto financiero; control dentro de transacción. |
| NC-03 (BUG-06) | NV | P1 verificar | IVA distinto de 21/10,5 en venta/ND y reportes. Seguir persistencia de alícuotas, totales y contrato fiscal; no inferir infracción normativa. |
| COM-01 (BUG-06 / PLAN-04) | P/PLAN | P1 | `crearCompra.ts:62–65,200–232`: flags leídos pero descartados, costo actualizado y listas según payload/fallback. Confirmar contrato UI y política por compra; respetar configuración aprobada y validar valores. |
| COM-02 (GAP-05) | GAP | P1 diseño | Reversión/NC de compras manuales: A no encontró flujo; B/D no cerraron verificación. SPEC-PROV-009 contempla recepción Marketplace, no asumir cubre compra manual. Definir reversión con trazabilidad, no recalcular costos históricos indiscriminadamente. |
| PRO-01 (BUG-06 / D:15b) | P/NV | P2 | `productos/route.ts:285–290,595–610`: mapeo de PromocionesCantidad y reemplazo completo. Verificar PrecioFinal vs DescuentoPorcentaje, schema y undefined vs []. |
| STO-01 (BUG-06 / D:15c) | NV | P2 | `productos/route.ts:686–692`: verificar borrado de imagen antigua previo al commit. |
| STO-02 (BUG-15 / D:15d) | C | P2 | `empleados/route.ts:1587–1610`: borrado Storage antes de borrado DB. Mover efecto posterior a commit; reintento/limpieza segura. |
| ADM-01 (BUG-15 / D:15e) | P | P2 | `admin/tenants/route.ts:547–554`: orden de FKs y tablas omitidas por verificar. Si todo ocurre en transacción, fallo revierte DB, no prueba borrado parcial. Inventariar relaciones antes de tocar proceso destructivo. |

Ejemplo de PRE-03: costo $1.000, margen sobre costo 30%, precio $1.300. Aumento de precio 10% = $1.430; aumento relativo de margen 10% = $1.330; aumento de diez puntos porcentuales = $1.400. El contrato visible determina cuál es correcto.

**Aceptación:** redondeos 1299/1299.10/1299.99/1300, costo cero con precio positivo, ajustes fijo/porcentaje según UI, margen y precio tras redondeo, edición simultánea, matriz de flags de compra, NC con SKU repetido a distinto precio, NC sucesivas con descuentos y tope acumulado, concurrencia y rollback, error DB/Storage simulado. No ejecutar borrado de tenant para comprobar la hipótesis en producción.

### 3.5 Caja, cobros, gastos y cuenta corriente

| ID (origen) | Estado | Prioridad | Evidencia y acción |
|---|---|---|---|
| COB-01 (BUG-07) | R | P0 | `cobros/[id]/route.ts:85–118,196+`: lectura de PENDIENTE previa y ausencia visible de actualización condicional. Una sola transición debe poder confirmar el cobro; formas de pago/movimientos atómicos. |
| COB-02 (BUG-07) | P | P1 | `:151–168,198–217,334–350`: cambio cliente/tipo y concurrencia. Cliente nuevo sí se valida por tenant según E; verificar Factura A, CC, snapshot y requisitos de receptor; no afirmar ausencia general de validación. |
| COB-03 (BUG-07) | C | P1 | `cobros/route.ts`: clienteId mapeado desde factura.Id, no ClienteId. Corregir y probar IDs distintos. |
| CAJ-01 (BUG-08) | R | P0 | `caja/route.ts:740–827`: apertura check/create separadas. Definir clave de caja abierta según sucursal/usuario y modo compartido; luego proteger unicidad. |
| CAJ-02 (BUG-08) | R | P0 | `:909–960`: cierre concurrente y escrituras en vuelo. Cierre y escritura deben respetar misma invariante de caja abierta; efectos externos deduplicados. |
| CAJ-03 (BUG-08) | P/R | P1 | DetalleCaja: schema:788–801, `comprobantes.ts:423–453,960–980`, `crearCompra.ts:276–299`. Verificar cardinalidad y duplicación; no imponer índice antes de resolver filas legacy y semántica. |
| CAJ-04 (PLAN-02 / TEC-06) | C/PLAN | P0 | `caja/route.ts:928–938`: pendientes sin sucursal. SPEC-CAJA-001 D6 ya prevé resolución. |
| CAJ-05 (PLAN-01 / TEC-02) | C/PLAN | P0 | Búsqueda caja por usuario sin tenant/sucursal en ventas/compras; helper y migración pendientes VENT-001 tareas 6–8. |
| CAJ-06 (BUG-08) | NV | P2 | `Persona_Empleado` relación 1:1 vs acceso [0]; resumenDia sin sucursal y fecha UTC señalados por A. Verificar tipo, UI, filtros y día comercial Argentina. |
| GAS-01 (BUG-09) | P/NV | P1 verificar | POST/PUT/DELETE de gastos: A dice nunca actualiza DetalleCaja; E observa agrupación de escrituras y menciona detalle, pero no siguió todos los callbacks. Contrastar cada mutación y medio. No afirmar desincronización total. |
| GAS-02 (BUG-09) | R | P0 verificar | Doble DELETE/PUT, rollback y condición de caja abierta. Un error posterior dentro de la misma transacción debería revertir decrementos; verificar si ambas operaciones pueden finalizar y si hay borrado lógico/condicional. |
| GAS-03 (BUG-09) | P/NV/PLAN | P1 | Permisos de sucursal, tipoPago fuera de 1..5 y caja null. Verificar schemas y helper; agregar criterios de aceptación a tarea 8. |
| CTA-01 (BUG-10 / PLAN-03) | PLAN | P0 | `clientes/route.ts:128–162`, `resumen/diario.ts:203–212`: agregaciones divergentes y NC que suman según A. SPEC-CTA-001 E3/D3 centraliza saldo; no parchear cada reporte por separado. |
| CTA-02 (BUG-10/07) | C en cobros | P0 | `cobros/[id]/route.ts:173–194`: compara tramo con MontoMaximoCtaCte, no crédito disponible. Considerar deuda previa y suma de tramos; validar política de crédito y concurrencia. |
| CTA-03 (BUG-10) | P | P1 | ActivarCtaCte y Consumidor Final: cobros sí comprueba activación, no uniforme en todos los flujos. Impedir nueva deuda no autorizada sin ocultar saldo histórico. |
| CTA-04 (BUG-10) | NV/GAP | P1 | Pago parcial y excedente: endpoint de cobro diferido exige total, otros flujos no cerrados. Definir imputación, saldo a favor, devolución o rechazo; no confundir política con bug. |
| CTA-05 (BUG-10) | NV/P | P1 | FormaPago eliminada/anulada y CUENTA_CORRIENTE usada para cancelar deuda. Verificar filtros y tipos en ambos libros; evitar ciclo que no amortiza. |
| CTA-06 (BUG-10 / PLAN-01) | P/PLAN | P1 | Movimiento.SucursalId null en flujos legacy según A; cobro diferido usa sucursal de caja según E. Coordinar tarea 7. |
| CTA-07 (BUG-10) | NV | P1 verificar | Reversión de pagos y vínculo con recibos. Definir compensación auditable según estado. |

Ejemplo CTA-02: deuda $90.000, límite $100.000, nueva deuda $20.000. El límite restante es $10.000 antes de otros compromisos; aceptar $20.000 sin excepción autorizada supera el límite. La política de crédito comprometido por reservas es adicional y debe acordarse, no asumirse implementada.

**Aceptación:** dos cobros de la misma factura, respuesta perdida/reintento, caja que cierra durante venta/compra/gasto, doble apertura/cierre según modo compartido, pendientes de sucursal B sin bloquear A, error SQL tras mutación y rollback íntegro, edición de gasto con cambio de importe y medio, dos DELETE de gasto, tipos inválidos, conciliación de totales/DetalleCaja/movimientos, límite acumulado con varios tramos, NC sobre deuda pagada parcialmente, cuenta deshabilitada con saldo previo, pagos excedentes y reversión.

### 3.6 Riesgos transversales y otros defectos

| Origen | Estado | Prioridad | Tratamiento |
|---|---|---|---|
| RISK-01 / TEC-04 / BUG-06 | R | P1 | Timeout venta vs compra 30 s. Medir operaciones dentro de alConfirmar y reducir duración; no aumentar por defecto. |
| RISK-02 / TEC-07 | R/P | P0 | Idempotencia en ventas, compras, cobros y cuentas corrientes. Definir clave por operación, payload compatible, resultado persistido y deduplicación de efectos. No afirmar que toda ruta duplica reintento. |
| RISK-03 / TEC-09 / PLAN-04 | P/PLAN | P2 | IDs BigInt inválidos, Error genérico, ramas inalcanzables y formato de error frontend. Validación de entrada y contrato de errores; tareas E9/ROADMAP existentes. |
| RISK-04 | NV | P2 | ExactCodeMatch antes de paginación y detalles eliminados. Verificar resultados en páginas sucesivas y semántica de baja lógica. |
| RISK-05 | NV/DEC | P1 | Ver SEC-16. |
| RISK-06 | NV/R | P1 | ensureConsumerFinal inicialización concurrente, localidad dummy y ganancia con REMITO/movimientos eliminados. Verificar unicidad, existencia de datos de referencia y definición de margen. |
| DEC-02 / TEC-03 | P | P0 antes B2B | Importes del cliente: distinguir precio editable autorizado de aritmética incorrecta. Recalcular/verificar total en servidor según contrato y snapshot de pedido, no sustituir precio acordado por precio vigente sin regla. |

## 4. Inconsistencias de specs y escenarios inconclusos

Resolver antes de implementar el flujo afectado, no necesariamente antes de cualquier desarrollo del núcleo. Mantener la tabla común de estados como fuente de verdad.

| Origen | Estado | Prioridad | Decisión o corrección necesaria |
|---|---|---|---|
| COR-SPEC-01 / DIS-01 | SPEC confirmado | P1 bloqueante offline | D18 calle-sin-conexion vs SIS-5/T1–T18: entrega ya facturada sin reparto. Agregar transición contextual o revisión; aclarar reserva de carga en T5, STOCK-8/9. |
| COR-SPEC-02 / DIS-02/03 | P | P1 | CALLE-8/D13 preventa-cartera y permisos gastos/rendición: asignación de depósito a repartidor/autoventa y permisos mínimos. No conceder permisos sin política explícita. |
| COR-SPEC-03 / DIS-04/15 | P | P1 antes offline | Dependencia SPEC-CALLE-004, AUTOVENTA y ALTA_RAPIDA en cola; aclarar UBICACION, sincronización y duplicados de alta. |
| COR-SPEC-04 / DIS-05/10 | P/DEC | P1 | CONTADO vs CONTRA_ENTREGA: aclarar momento de deuda/cobro, no remapear automáticamente a ANTICIPADO. Cupos promocionales: definir reserva/consumo/liberación en T10/T17. |
| COR-SPEC-05 / DIS-12 | NV en segunda revisión | P2 | Verificar dependencias directorio→ZonaReparto y transferencias→disponibilidad/CantidadEnCalle en README y contratos. |
| COR-GAP-01 | GAP/P | P1 antes B2B | Producto dado de baja con pedido pendiente o entrega ya realizada. `crearVenta.ts:124–157` filtra activos. Elegir bloqueo de baja mientras haya compromisos o excepción limitada a pedido previo autorizado; no habilitar nuevas ventas de artículos inactivos. |
| COR-GAP-02 / DIS-14 | GAP/P | P1 antes calle | DESHACER_ENTREGA con cobro EsperaFactura; reserva expirada y dinero sin imputar; limpiar cantidades entregadas y definir alerta/reasignación o devolución autorizada. |
| COR-GAP-03 / DIS-13 | GAP/P | P1 antes rendiciones | Corrección de rendición RECIBIDA, transferencia acreditada tarde, cheque aparecido luego, recibo mixto reemitido; preservar PedidoB2BId, EsperaFactura, cheque y trazabilidad original. |
| COR-GAP-04 | GAP/P | P1 antes offline | Usuario bloqueado con operaciones locales, faltante insuficiente para corregir baja, persistencia de FotoPath y reintentos. Recuperar por operador autorizado sin reactivar usuario bloqueado ni descartar eventos; conflicto visible. |
| COR-GAP-05 | GAP | P1 | Ver COM-02, reversión de compra manual. |
| COR-GAP-06a / DIS-11 | GAP/P | P2 antes comunicados | Cron ya contempla recuperación de lotes según auditoría previa. Verificar snapshot de audiencia, progreso durable, deduplicación y cooldown; ENVIANDO/EnvioCompleto es alternativa, no requisito impuesto. |
| COR-GAP-06b / DIS-09 | R/NV | P1 antes precios programados | APLICAR_AHORA vs cron: transición condicional y precedencia; medir ejecución masiva antes de afirmar timeout por 3.000 filas. |
| COR-GAP-06c / DIS-13 | R | P1 antes rendición | Primera RendicionCalle ABIERTA simultánea. Definir ámbito de unicidad y constraint/claim atómico. |
| COR-DEC-01 / DIS-06 | DEC | P1 | CAJA-7: solo UsuarioAperturaId recibe rendición. Evaluar suplencia autorizada y auditada; no cambiar unilateralmente control financiero. |
| COR-DEC-02 | P/DEC | P0 antes B2B | Ver sección 3.6. |
| COR-DEC-03 | P/DEC | P1 | Ver FIS-04. |

### 4.1 Inventario físico desactualizado: criterio de diseño pendiente

No confundir **stock técnicamente consistente** con **stock físicamente exacto**. El proveedor puede tener mercadería sin registrar, faltantes, ventas externas o compras sin cargar. La revisión B no confirmó los seis escenarios de disponibilidad; no se puede afirmar que el flujo actual los resuelva todos ni que necesite un nuevo modo.

| Escenario | Comportamiento que debe decidirse |
|---|---|
| Físico menor que registrado | Ajuste auditado; identificar compromisos que dejan de poder cumplirse. |
| Físico mayor que registrado / stock cero | Registrar entrada o ajuste válido; definir si se admite solicitud previa sin prometer disponibilidad. |
| Proveedor sin control permanente | Evaluar si EN_REVISION y aceptación parcial son suficientes o se requiere disponibilidad sujeta a confirmación. |
| Pedido superior al disponible | No confirmar ni reservar inexistencias automáticamente; permitir rechazo, propuesta parcial o revisión según política. |
| Ajuste por debajo de reservas activas | Definir bloqueo, resolución de reservas afectadas o revisión con prioridad y comunicación. No liberar compromisos en silencio. |
| Cambio de stock durante confirmación | Volver a validar en transacción; diferenciar solicitud comercial de reserva firme. |

La propuesta de disponibilidad configurable surgió después del documento de evolución v0.4; es una decisión funcional por comprobar, no error confirmado ni requisito aprobado. No introducir automáticamente tres modos ni permitir stock negativo indiscriminadamente.

## 5. Plan de implementación propuesto y criterios de salida

| Paquete | Orden sugerido | Alcance / dependencia | Condición para aprobar |
|---|---|---|---|
| COR-ENV | Previo a integración | Base de pruebas aislada, datos sintéticos, credenciales de prueba, sin servicios reales | Verificar destino de conexión y separación de producción; pruebas destructivas solo en entorno autorizado. |
| COR-FIS | Primero | FIS-01/02/03; FIS-04 cuando corresponda | Contrato fiscal revisado, SDK simulado y pruebas de recuperación, no reemisión ante incertidumbre. |
| COR-SEC | Primero, por tareas coordinadas | SEC-01–16; rutas financieras compartidas con VENT | Tests negativos por tenant/sucursal y revocación; revisar roles y compatibilidad. |
| COR-INV-NUM | Antes de reservas B2B | INV-01/02, NUM-01; posible migration | Integración real PostgreSQL aislada, constraints y datos legacy revisados. |
| COR-PRE | Corrección localizada | PRE-01/02 y contrato PRE-03/04/05 | Casos numéricos y UI coherentes; no tocar masivamente precios históricos. |
| COR-CAJ-CTA | Coordinar VENT tareas 6–9, CAJA y CTA | COB/CAJ/GAS/CTA; idempotencia transversal | Una sola transición por operación, caja y saldos coherentes, pruebas de rollback y concurrencia. |
| COR-NC-COM | Antes de recepción/devoluciones B2B | NC/COM/PRO, validar políticas | Límites de NC, políticas de costo, reversión y pruebas fiscales simuladas. |
| COR-SPECS | Antes de planificar cada etapa | Sección 4, sin código | Reglas aceptadas, contratos y escenarios actualizados, dependencias coherentes. |
| COR-MANT | Posterior según impacto | Storage, errores, paginación, métricas, borrado tenant | Pruebas de regresión y compensación; acciones destructivas solo autorizadas. |

Este orden es orientativo. Fiscalidad y seguridad pueden empezar por diseño/pruebas unitarias sin esperar PostgreSQL aislado, pero las pruebas de concurrencia y migraciones requieren ese entorno. No iniciar desarrollo en paralelo sobre los mismos archivos: `comprobantes.ts`, `crearVenta.ts`, `crearCompra.ts`, caja y rutas de cuenta corriente son compartidos. Incluso tareas de dominios distintos pueden colisionar. Confirmar cambios remotos y locales con el equipo antes de asignar cada paquete.

### Reglas de ejecución SDD

1. Revisar el commit actualizado, reproducir o demostrar el defecto con prueba mínima donde sea posible y decidir si ya está cubierto.
2. Preparar spec correctiva o ampliar aceptación de tarea existente; aprobar alcance antes de implementar.
3. Definir invariante, comportamiento esperado, casos negativos, regresión y rollback; si requiere migración, inventariar datos legacy en entorno autorizado y diseñar estrategia no destructiva.
4. Un agente implementa; otro audita los cambios y las pruebas. No mezclar refactor, mejoras comerciales y hotfix.
5. Cerrar con evidencia de tests, diff y revisión independiente. Commit/deploy solo con aprobación explícita según flujo del proyecto.

## 6. Correcciones ya previstas y trazabilidad de la primera auditoría

| Origen | Tarea existente | Alcance adicional que no se debe asumir resuelto |
|---|---|---|
| COR-PLAN-01 | VENT-001 tareas 6–8: helper caja/tenant/sucursal, migración rutas, CAJA-4/5 | Estado abierto al escribir, pertenencia de IDs secundarios, concurrencia e idempotencia. |
| COR-PLAN-02 | CAJA-001 D6: pendientes por sucursal | Concurrencia de cierre/apertura y movimientos en vuelo. |
| COR-PLAN-03 | CTA-001 E3/D3: saldo unificado, NC/vencimiento | Crédito acumulado, excepciones, pagos excedentes/reversión. |
| COR-PLAN-04 | VENT-001 E9 y cierre tarea 9/ROADMAP | Contrato de flags de compra, errores de dominio y ramas redundantes. |

| Hallazgo original de evolución | Referencias correctivas |
|---|---|
| TEC-01 | INV-01 / BUG-03 |
| TEC-02 | CAJ-05 / PLAN-01 |
| TEC-03 | DEC-02 / COM-01 |
| TEC-04 | RISK-01 |
| TEC-05 | NUM-01 |
| TEC-06 | CAJ-04 |
| TEC-07 | RISK-02 / COB-01 / FIS-02 |
| TEC-08 | TEST-01 y entorno COR-ENV |
| TEC-09 | RISK-03 / PLAN-04 |
| TEC-10 | FIS-04 / DEC-03 |

Las observaciones DIS previas conservan su contexto en v0.4. Los vínculos relevantes se indican en sección 4. Las 34 oportunidades FUN no se reabren ni se contabilizan como defectos.

## 7. Matriz de pruebas y criterios de cierre global

| ID de origen | Brecha observada | Validación requerida |
|---|---|---|
| COR-TEST-01 | Mocks de Prisma no prueban aislamiento/locks/unique reales. No se certificó inexistencia de otras suites. | PostgreSQL aislado con conexiones simultáneas y barreras controladas: stock, contador, cobros, apertura/cierre y gastos. Comprobar estado final y rollback. |
| COR-TEST-02 | A reporta falta de suite proveedor CTA y cobertura mínima de bulk-reprocesar. | Verificar catálogo actual de tests y cubrir permisos, caja, idempotencia y ciclo fiscal completo con SDK simulado. |
| COR-TEST-03 | Tests de facturacion mockean autorizarVoucher; pueden omitir transformación del error. | Integrar servicio ARCA y facturación con mock en frontera SDK; rechazo vs incertidumbre, recuperación y reintento. |
| COR-TEST-04 | Helpers de pertenencia/cache tienen tests, pero recorridos negativos financieros no acreditados. | Dos tenants y roles sintéticos, revocación, cache, branch activa, referencias inválidas. Confirmar que no haya efectos tras rechazo. |
| COR-TEST-05 | Bordes de precios y NC multilínea insuficientemente cubiertos según A/D. | Matriz de cálculos, flags, SKU repetido, acumulación, límites y concurrencia. |

**Cierre de paquete:** prueba de regresión del hallazgo, pruebas negativas, compatibilidad de operaciones existentes, efectos externos simulados, evidencia de ausencia de escrituras parciales y auditoría de diff. Para riesgos no reproducidos, registrar razonamiento/constraint que los refuta o prueba que justifica la corrección. No cerrar como resuelto únicamente por pasar tests mockeados.

## 8. Registro de decisiones

Todos los paquetes permanecen pendientes de aprobación. Registrar decisión, responsable, referencia de tarea/spec, commit y evidencia de cierre. No se asignan responsables ni plazos sin coordinación.

| Paquete | Estado | Decisión / evidencia |
|---|---|---|
| COR-ENV | Pendiente | — |
| COR-FIS | Parcial (09/12/2026) | FIS-01/02/03 corregidos en [SPEC-COR-001](../../Specs/correcciones-auditoria/spec.md); serialización entre emisiones simultáneas y FIS-04 pendientes |
| COR-SEC | Parcial (09/12/2026) | SEC-01/02/03/04/05/12/13/15 corregidos en [SPEC-COR-001](../../Specs/correcciones-auditoria/spec.md); SEC-06/07/08/16 pendientes de decisión; SEC-09/10 acotados (ver §3 de la spec) |
| COR-INV-NUM | Corregido (09/12/2026) | INV-01/02 y NUM-01 en [SPEC-COR-001](../../Specs/correcciones-auditoria/spec.md) (lock transaccional, sin migración); probado por forma, sin base aislada |
| COR-PRE | Parcial (09/12/2026) | PRE-01/02/03 en [SPEC-COR-001](../../Specs/correcciones-auditoria/spec.md) (el ajuste sobre listas sigue sobre el % de ganancia, decisión del usuario); PRE-04/05 sin tocar |
| COR-CAJ-CTA | Parcial (09/12/2026) | COB-01/03, CAJ-01/02, GAS-01/02 en [SPEC-COR-001](../../Specs/correcciones-auditoria/spec.md); CAJ-04/05 y CTA-* con SPEC-CAJA-001, SPEC-VENT-001 y SPEC-CTA-001 |
| COR-NC-COM | Parcial (09/12/2026) | NC-01 en [SPEC-COR-001](../../Specs/correcciones-auditoria/spec.md); NC-02 ya cubierto (`FOR UPDATE`); NC-03, COM-*, PRO-01 sin verificar |
| COR-SPECS | Pendiente | — |
| COR-MANT | Parcial (09/12/2026) | STO-01/02 en [SPEC-COR-001](../../Specs/correcciones-auditoria/spec.md); ADM-01, RISK-* sin verificar |

## 9. Control de integridad y limitaciones

Se conservan los 15 grupos COR-BUG, 5 COR-SPEC, 6 COR-GAP, 6 COR-RISK, 3 COR-DEC, 5 COR-TEST y 4 COR-PLAN del informe A, y las cinco fuentes correctivas completas en anexos. Esto representa **44 identificadores originales**, no 44 bugs ni 44 implementaciones. Los subidentificadores de trabajo permiten asignar correcciones sin perder el origen.

Los anexos conservan las opiniones de cada agente, incluso aquellas que el contraste posterior matizó. Se retiraron únicamente trazas de herramientas previas al informe, rutas locales identificables (convertidas a rutas relativas) y una referencia personal al desarrollo en curso. Las prioridades y agrupaciones de la consolidación son recomendaciones, no acuerdos aprobados. No se verificó nuevamente el repositorio ni se inspeccionó la base productiva en esta consolidación. Antes de ejecutar cada tarea hay que comprobar vigencia, constraints históricos y contrato de interfaz donde corresponda.

---

# Anexos — informes fuente

Los siguientes informes se incluyen para preservar evidencia, contexto, escenarios y limitaciones. Sus clasificaciones originales no sustituyen el dictamen consolidado. En particular, expresiones como “rotas en producción”, “doble facturación” o “cero pruebas” en el informe inicial deben leerse como afirmaciones del agente original, no hechos operativos comprobados. Las conclusiones posteriores limitan esas afirmaciones.


---

## Anexo A — Informe original

## AUD-COR-01 — Auditoría Correctiva e Integridad Funcional de PuntoX

---

### 1. Resumen ejecutivo

La auditoría correctiva profunda sobre el núcleo existente de PuntoX y las especificaciones del Portal de Proveedores confirmó **fallas críticas de integridad transaccional, fiscal, financiera y de autorización** que no habían sido visibles en las pruebas unitarias porque la suite depende casi íntegramente de mocks en memoria.

Los hallazgos más urgentes se concentran en cuatro frentes:
1. **Facturación electrónica ARCA (`COR-BUG-01`, `COR-BUG-02`)**: la recuperación ante falsos negativos (cortes de red/timeout luego de que ARCA otorga CAE) está rota en producción porque `autorizarVoucher` captura todas las excepciones y devuelve `RECHAZADO` en vez de propagarlas, dejando muerto el flujo de recuperación sobre `PENDIENTE` y provocando doble facturación fiscal al reintentar. Además, el reproceso individual/lote carece de bloqueo y elimina registros `PENDIENTE` en vuelo.
2. **Integridad de dinero, caja y stock (`COR-BUG-03` a `COR-BUG-10`)**: existen condiciones de carrera TOCTOU en `crearVenta` (stock negativo), `POST /api/cobros/[id]` (doble cobro), `POST/PATCH /api/caja` (doble apertura o pagos entrando a una caja ya cerrada), `DELETE/PUT /api/gastos` (descuento doble de salidas de caja y desincronización total de `DetalleCaja`), sobre-acreditación en Notas de Crédito con renglones repetidos y desajustes en `actualizar-masivo` (`ceil_99` redondea hacia abajo y los ajustes sobre listas modifican `%` de ganancia en lugar del precio final).
3. **Aislamiento multi-tenant, permisos y sucursales (`COR-BUG-11` a `COR-BUG-19`)**: IDORs por falta de validación de `TenantId` en `clienteId`, `proveedorId`, `tarjetaId`, `chequeId` y `UsuarioId` en cobros/pagos/notificaciones; chequeo asimétrico de permisos en `getAuthContext` (permisos revocados siguen activos en el JWT); ausencia total de invalidación de cachés de usuario/sucursal al bloquear o cambiar roles; y rutas de caja/reproceso que operan sin `SucursalId` o sobre sucursales inactivas.
4. **Inconsistencias de specs y escenarios inconclusos del Portal (`COR-SPEC-01` a `COR-SPEC-05`, `COR-GAP-01` a `COR-GAP-06`)**: falta de transición `FACTURADO -> ENTREGADO` en `SIS-5` para sincronización offline, exclusión de `calle_autoventa` y `calle_reparto` en permisos/depósito (`CALLE-8`), omisión de autoventa offline en `SPEC-CALLE-006`, y vacío al facturar un pedido `PENDIENTE`/`EntregadoEnCalle` si su artículo fue dado de baja posteriormente.

---

### 2. Estado del código y las especificaciones

- **Rama y commit local (`HEAD`)**: `Varela-features-v1` en `c1044f1` (`fix(security): remove unsafe fiscal cleanup script`, 1 commit adelante de `origin/Varela-features-v1`).
- **Último commit en `origin/master`**: `c7292b4` (`feat(compras): extrae orquestacion de compras y ventas`).
- **Specs (`origin/Boschi-specs-portal-proveedores` `5bf7cdb`)**: 24 specs activas aprobadas, 2 pospuestas (`SPEC-FISC-001/002`), 1 descartada (`SPEC-CALLE-005`).
- **Implementación en código**:
  - **Completado**: `SPEC-VENT-001` Tareas 1–5 (caracterización, `crearCompra()`, `crearVenta()`, `respuestaDeErrorTexto()`, `x-sucursal-id` en ventas y compras).
  - **Pendiente (`[ ]`)**: `SPEC-VENT-001` Tareas 6–9 (`buscarCajaAbierta()`, `CAJA-4`, `CAJA-5`, migración de NC/ND/gastos/cobros/CtaCte, cierre E2E y docs); y todas las specs de Etapas 0–4 (`SPEC-CAJA-001`, `SPEC-PROV-002` en adelante).
- **Desfase documental vigente**: [Specs/README.md](Specs/README.md#L18), [ESTADO_ACTUAL.md](docs/ESTADO_ACTUAL.md#L57) y [ROADMAP.md](docs/ROADMAP.md#L34) siguen indicando `"sin código"` para el portal (previsto actualizarse en Tarea 9 de `SPEC-VENT-001`).

---

### 3. Errores confirmados (`BUG`)

#### Bloque ARCA y Facturación Electrónica

##### `COR-BUG-01` — Recuperación de CAE (falso negativo) rota por captura de excepciones en `autorizarVoucher`
- **Clasificación**: `BUG` · **Severidad**: **Crítica**
- **Evidencia**: [arca.service.ts:310-338](src/lib/services/arca.service.ts#L310-L338) (`autorizarVoucher`) y [facturacion.service.ts:359-411, 534-560](src/lib/services/facturacion.service.ts#L359-L560) (`autorizarComprobante`).
- **Escenario**: Timeout o caída de red contra ARCA luego de que ARCA otorgó el CAE al `CbteNumero` enviado.
- **Comportamiento actual**: `autorizarVoucher` captura el error en `catch` y retorna `{ Resultado: "R", CAE: "" }`. El `try/catch` de `autorizarComprobante` (L534–542) es código muerto: L545–560 sobrescriben `Estado = "RECHAZADO"`. Al reintentar, L359–362 exigen `Estado === "PENDIENTE"`, saltean `getVoucherInfo`, borran la fila (L415–426) y emiten un **nuevo** `CbteNumero` en ARCA.
- **Comportamiento esperado**: Errores de red/timeout/transporte deben dejar `FacturaElectronica.Estado = "PENDIENTE"` para habilitar la consulta en `getVoucherInfo` (validando también `CbteFch` y `DocNro`, no solo `ImpTotal`).
- **Impacto**: Doble facturación fiscal ante ARCA para una misma venta y posible pérdida del CAE emitido.
- **Dependencias**: Ninguna (núcleo).
- **Corrección recomendada**: Distinguir errores de transporte/timeout en `autorizarVoucher` (relanzar o devolver flag explícito `transporteError: true`) para preservar `PENDIENTE` sin borrar la fila ni cambiar número; fortalecer la verificación de recuperación en `getVoucherInfo` con `CbteFch` y `DocNro`.
- **Pruebas necesarias**: Test unitario en `facturacion.service.test.ts` simulando rechazo de red en `createVoucher` verificando que queda `PENDIENTE` y el reintento recupera el CAE sin incrementar `CbteNumero`.
- **Momento**: **Inmediato (antes de producción y antes de `SPEC-PROV-006`)**.

##### `COR-BUG-02` — Condición de carrera en `autorizarComprobante` y destrucción de registros en `bulk-reprocesar`
- **Clasificación**: `BUG` · **Severidad**: **Crítica**
- **Evidencia**: [facturacion.service.ts:323-530](src/lib/services/facturacion.service.ts#L323-L530), [bulk-reprocesar/route.ts:169-216, 302-373](src/app/api/facturacion/electronica/bulk-reprocesar/route.ts#L169-L216), [reprocesar/route.ts:89-100](src/app/api/facturacion/electronica/%5Bid%5D/reprocesar/route.ts#L89-L100).
- **Escenario**: Dos ventas/reprocesos concurrentes en el mismo `(TenantId, PuntoVenta, CbteTipo)`, o doble clic sobre el mismo comprobante.
- **Comportamiento actual**: Sin bloqueo por `(TenantId, PuntoVenta, CbteTipo)`, ambos toman el mismo `ultimoNumero + 1`; el segundo ejecuta `feConflicto` (L430–446) y borra el registro `PENDIENTE` del primero mientras espera a ARCA, provocando `P2025` al guardar el CAE. Además, `bulk-reprocesar` borra incondicionalmente `FacturaElectronica` antes de autorizar (L169–176) y usa `Configuracion.PuntoVenta` legacy en vez de `Sucursal.PuntoVentaAfip`; y `[id]/reprocesar` busca un `Usuario` arbitrario del tenant (L89–94) en lugar de `comprobante.SucursalId`.
- **Comportamiento esperado**: Serializar autorización por `(TenantId, PuntoVenta, CbteTipo)` (p. ej. lock transaccional/advisory), delegar completamente a `autorizarComprobante` sin pre-borrar `PENDIENTE`, y usar `comprobante.SucursalId`.
- **Impacto**: Pérdida de CAE en vuelo, colisiones `P2002`/`P2025` y autorización en punto de venta equivocado.
- **Corrección y pruebas**: Usar lock por `(TenantId, PuntoVenta, CbteTipo)` o sobre el comprobante, corregir `[id]/reprocesar` a `comprobante.SucursalId` y limpiar lógica duplicada de `bulk-reprocesar` agregando tests de flujo completo.
- **Momento**: **Inmediato**.

---

#### Bloque Stock, Precios, Ventas, Compras y NC/ND

##### `COR-BUG-03` — Condición de carrera TOCTOU en descuento de stock de `crearVenta()`
- **Clasificación**: `BUG` · **Severidad**: **Crítica**
- **Evidencia**: [crearVenta.ts:119-216](src/lib/ventas/crearVenta.ts#L119-L216) y [comprobantes.ts:240-281](src/lib/services/comprobantes.ts#L240-L281).
- **Escenario**: Dos ventas simultáneas por las últimas unidades en mostrador o POS + Pedido B2B.
- **Comportamiento actual**: Se lee y valida `ArticuloStock.Stock` antes de `$transaction` y dentro se ejecuta `upsert` con `{ decrement }` incondicional.
- **Comportamiento esperado**: Validación y descuento atómico dentro de `$transaction` (`FOR UPDATE` sobre `ArticuloStock` o actualización condicional `WHERE Stock - Reservado - EnCalle >= req` cuando `!PermiteStockNegativo`).
- **Impacto**: Stock negativo sin permiso y sobreventa del stock reservado para pedidos B2B (`STOCK-1`).
- **Corrección y pruebas**: Bloqueo `FOR UPDATE` ordenado por `ArticuloId` (evita deadlocks) dentro de `crearVenta()` `$transaction`; test de integración real contra Postgres con dos promesas concurrentes.
- **Momento**: **Antes de `SPEC-PROV-005` (Paso 7)**.

##### `COR-BUG-04` — Sobre-acreditación en Nota de Crédito cuando la factura tiene múltiples renglones del mismo artículo
- **Clasificación**: `BUG` · **Severidad**: **Alta**
- **Evidencia**: [notaCredito.ts:48-126](src/lib/comprobantes/notaCredito.ts#L48-L126), [notaCredito.db.ts:18-67](src/lib/comprobantes/notaCredito.db.ts#L18-L67), [crearVenta.ts:154](src/lib/ventas/crearVenta.ts#L154).
- **Escenario**: Factura con el mismo `ArticuloId` en dos renglones (p. ej. a distinto precio) donde se emite una NC parcial y luego otra. Además, el redondeo independiente de `descuento` por cada NC permite que la suma de NCs supere el `Total` de la factura.
- **Comportamiento actual**: `acreditadoDe` agrupa lo acreditado por `ArticuloId` en vez de `DetalleComprobante.Id`, y `disponiblesPorLinea` descuenta secuencialmente desde la primera línea, pudiendo acreditar de más el renglón más caro o superar `Factura.Total` por centavos acumulados.
- **Comportamiento esperado**: Asociar/rastrear acreditación por `DetalleComprobanteId` (o validar suma acumulada ≤ saldo restante de la factura) y topear el descuento/total acumulado contra `Factura.Total - Sum(NCs previas)`.
- **Impacto**: Pérdida financiera directa y emisión de NCs fiscales mayores a la factura.
- **Corrección y pruebas**: Incorporar referencia/tope por línea y tope global contra total neto restante de factura; tests unitarios en `notaCredito.test.ts` con factura multi-línea mismo artículo y múltiples NCs parciales con descuento.
- **Momento**: **Antes de `SPEC-COMP-003` (Paso 10)**.

##### `COR-BUG-05` — Errores de cálculo y redondeo en `PATCH /api/precios/actualizar-masivo`
- **Clasificación**: `BUG` · **Severidad**: **Alta**
- **Evidencia**: [actualizar-masivo/route.ts:55-62, 174-234](src/app/api/precios/actualizar-masivo/route.ts#L55-L234) y [actualizar-precios.schema.ts:32](src/lib/validations/actualizar-precios.schema.ts#L32).
- **Escenario**: Actualización masiva de precios sobre listas (fijo o porcentual) o con redondeo `ceil_99`.
- **Comportamiento actual**:
  1. `ceil_99` (L57–61): para precios en `(X99, X99.99]` (ej. `1299.10`), calcula `base = 12` y retorna `1299` (**redondea hacia abajo**).
  2. Para `todas_las_listas` / `lista_especifica` (L205–234): aplica el ajuste sobre `PorcentajeGanancia` en vez de `PrecioFinal` y recalcula `PrecioFinal = PrecioCosto * (1 + nuevoPorc / 100)`. Así, un aumento fijo de `+$50` suma `+50%` al margen, un `+10%` aumenta el margen de `30%` a `33%` en vez de subir el precio `10%`, y si `PrecioCosto === 0` **lleva todos los precios de venta a `$0`**.
  3. Cuando `objetivo === "costo"` con redondeo (L191–199), redondea `PrecioFinal` sin recalcular `PorcentajeGanancia` resultante.
  4. Además, lee precios fuera de `$transaction`, colisionando con `PATCH /api/productos:580-592` que borra y recrea filas `PrecioLista` cambiando sus `Id`.
- **Comportamiento esperado**: `ceil_99` debe subir a `1399` cuando `precio > base * 100 + 99`; los ajustes sobre listas deben operar sobre `PrecioFinal` (y recalcular margen si `PrecioCosto > 0`); la lectura y actualización deben correr en `$transaction`.
- **Impacto**: Pérdida económica grave por precios en `$0` o subvaluados al actualizar masivamente.
- **Momento**: **Inmediato (y obligatorio antes de `SPEC-PREC-001` que extrae `cambioPrecio.ts`)**.

##### `COR-BUG-06` — `crearCompra()` ignora `Configuracion` (`ActualizaCostoDesdeCompra` / `ModificaPrecioVentaDesdeCompra`) y timeout de `crearVenta()`
- **Clasificación**: `BUG` · **Severidad**: **Media**
- **Evidencia**: [crearCompra.ts:62-65, 200-232](src/lib/compras/crearCompra.ts#L62-L232) (`void configuracion`), [crearVenta.ts:240-246, 304](src/lib/ventas/crearVenta.ts#L240-L304), [comprobantes.ts:765-772](src/lib/services/comprobantes.ts#L765-L772).
- **Comportamiento actual**:
  - `crearCompra` sobrescribe siempre `PrecioCosto` y `PrecioLista` ignorando las banderas de `Configuracion`.
  - `crearVenta` y `createNotaDebito` descartan alícuotas de IVA distintas de `21` y `10.5` (como `27%`, permitida por `notaDebito.schema.ts:5` y enviada a ARCA) dejando `Iva21 = 0, Iva105 = 0` en el comprobante local y en `analiticas/ventas.ts:82`.
  - `PATCH /api/productos:788` sobrescribe `Stock` con un valor absoluto desde el formulario (pisando ventas concurrentes) y `:686-692` elimina la foto vieja de Supabase Storage *antes* de subir la nueva o confirmar la transacción.
  - `GET /api/productos:288` mapea `PromocionesCantidad` usando `p.PrecioFinal` (`undefined`/`NaN`) en vez de `p.DescuentoPorcentaje`.
- **Corrección recomendada**: Respetar banderas de `Configuracion` en `crearCompra` (verificando impacto en caracterización/E2E), mover eliminación de imagen en Storage post-commit, usar ajuste incremental o `confirmarBajoComprometido` en `PATCH /api/productos` y corregir mapeo de `DescuentoPorcentaje`.
- **Momento**: Corregir `productos` y `actualizar-masivo` antes de Etapa 1; revisar `Configuracion` en `crearCompra` antes de `SPEC-PROV-009`.

---

#### Bloque Caja, Cobros y Cuenta Corriente

##### `COR-BUG-07` — Doble cobro / doble confirmación concurrente en `POST /api/cobros/[id]`
- **Clasificación**: `BUG` · **Severidad**: **Crítica**
- **Evidencia**: [cobros/[id]/route.ts:85-130, 209-370](src/app/api/cobros/%5Bid%5D/route.ts#L85-L370).
- **Escenario**: Dos cajeros o un doble toque cobran simultáneamente la misma factura diferida (`PENDIENTE`).
- **Comportamiento actual**: Lee `Estado === PENDIENTE` antes de `$transaction` y actualiza `tx.comprobante_Factura.update({ where: { Id: comprobanteId } })` sin filtrar `Estado: PENDIENTE` ni bloquear con `FOR UPDATE`. Además, cuando `nuevoClienteId` o `nuevoTipo` cambian (L211–230, L334–350), no valida `errorClienteFacturaA`, permite cambiar a `CUENTA_CORRIENTE_CLIENTE` sin crear `Comprobante_CuentaCorriente`, y no vuelve a tomar `tomarFotoComprobante` si no corre ARCA; y `GET /api/cobros/route.ts:110` devuelve `clienteId: Number(factura.Id)` (ID del comprobante, no `factura.ClienteId`).
- **Comportamiento esperado**: Actualización condicional `updateMany` con `Estado: PENDIENTE` (`count === 1`) o `FOR UPDATE` al inicio de `$transaction`, revalidación de tipo/receptor y foto actualizada.
- **Impacto**: Doble ingreso en caja, doble `FormaPago` y doble autorización ARCA.
- **Momento**: **Inmediato**.

##### `COR-BUG-08` — Condiciones de carrera en `POST/PATCH /api/caja`, cierre sin bloqueo ante pagos en vuelo, y `DetalleCaja` duplicado
- **Clasificación**: `BUG` · **Severidad**: **Crítica**
- **Evidencia**: [caja/route.ts:740-848, 909-981](src/app/api/caja/route.ts#L740-L981), [comprobantes.ts:423-453, 960-980](src/lib/services/comprobantes.ts#L423-L453), [crearCompra.ts:276-299](src/lib/compras/crearCompra.ts#L276-L299).
- **Escenario**: Apertura simultánea de dos cajas en una sucursal; cierre de caja mientras una venta/compra/gasto se está confirmando; dos pagos simultáneos creando `DetalleCaja` para un mismo `TipoPago`.
- **Comportamiento actual**:
  - `POST /api/caja` y `PATCH /api/caja?accion=cerrar` no usan transacción ni bloqueo: permiten abrir 2 cajas en la misma sucursal, cerrar dos veces (enviando email duplicado) y permiten que transacciones en vuelo que leyeron `Caja` fuera de `$transaction` inserten movimientos en una caja ya cerrada.
  - `DetalleCaja` no tiene `@@unique([CajaId, TipoPago, TenantId])` ([schema.prisma:788-801](prisma/schema.prisma#L788-L801)), por lo que `findFirst` + `create` concurrente crea filas duplicadas.
  - Además, en `caja/route.ts:178, 387, 553, 1001`, `Persona_Empleado?.[0]` siempre es `undefined` (es relación 1:1 en `schema.prisma:1231`), y `GET ?resumenDia=true` (L457–470) ignora `SucursalId` y usa medianoche del servidor UTC en vez de hora Argentina.
- **Comportamiento esperado**: Índice único parcial en DB / transacción serializable o `FOR UPDATE` sobre `Caja` en apertura, cierre y operaciones que la modifican (verificando `FechaCierre IS NULL` dentro de `$transaction`), y `upsert` con constraint único en `DetalleCaja`.
- **Momento**: **Durante `SPEC-VENT-001` Tareas 6–8 / `SPEC-CAJA-001` (Paso 2)**.

##### `COR-BUG-09` — Corrupción de caja y desincronización de `DetalleCaja` en `/api/gastos` (`POST`/`PUT`/`DELETE`)
- **Clasificación**: `BUG` · **Severidad**: **Alta**
- **Evidencia**: [gastos/route.ts:15-21, 130-155, 187-238, 282-351, 384-508](src/app/api/gastos/route.ts#L130-L508).
- **Comportamiento actual**:
  1. `DELETE` y `PUT` leen `gasto.FormaPago` y `Caja.FechaCierre` *fuera* de `$transaction`; dos `DELETE` concurrentes decrementan `TotalSalida*` dos veces (llegando incluso a totales negativos).
  2. `POST`, `PUT` y `DELETE` de gastos **nunca actualizan `DetalleCaja`**, desincronizándola de `Caja.TotalSalida*`.
  3. Si se omite `?sucursalId=`, `POST /api/gastos` busca `Caja` con `SucursalId: null` sin validar `verifyUserBranchAccess`; `DELETE` y `PUT` tampoco validan acceso del usuario a la sucursal del gasto.
  4. `createGastoSchema` acepta cualquier `tipoPago` numérico fuera de `1..5`, guardando el gasto sin sumar en `Caja`.
- **Momento**: **Tarea 8 de `SPEC-VENT-001` / `SPEC-CAJA-001`**.

##### `COR-BUG-10` — Inconsistencia de saldo en Cuenta Corriente, límite de crédito incompleto y sobrepagos
- **Clasificación**: `BUG` · **Severidad**: **Alta**
- **Evidencia**: [clientes/route.ts:128-162](src/app/api/clientes/route.ts#L128-L162), [diario.ts:203-212](src/lib/resumen/diario.ts#L203-L212), [cobros/[id]/route.ts:194-204](src/app/api/cobros/%5Bid%5D/route.ts#L194-L204), [crearVenta.ts](src/lib/ventas/crearVenta.ts), [CtaCteCliente/route.ts:63-66, 297](src/app/api/CtaCteCliente/route.ts#L63-L297), [proveedores/cta-cte/route.ts:60-64, 198](src/app/api/proveedores/cta-cte/route.ts#L60-L198).
- **Comportamiento actual**:
  - `clientes/route.ts` y `resumen/diario.ts` suman NC a `CUENTA_CORRIENTE` como **deuda** en vez de restar *(ya documentado en `SPEC-CTA-001` E3b/E3c, pendiente de implementación)*.
  - `cobros/[id]` compara el límite solo contra el monto de esa factura ignorando la deuda previa; `crearVenta` nunca valida `ActivarCtaCte` (permitiendo incluso `TIPO_PAGO.CUENTA_CORRIENTE` en `Consumidor Final`).
  - `POST /api/CtaCteCliente` y `POST /api/proveedores/cta-cte` no rechazan `TIPO_PAGO.CUENTA_CORRIENTE` dentro de `formasPago` ni validan `EstaEliminado: false` en `FormaPago` al consultar saldos.
  - `createBaseComprobante`, `registrarPagoCuentaCorriente` y `proveedores/cta-cte` crean `Movimiento` con `SucursalId: null`.
- **Momento**: **Inmediato para validación de `Consumidor Final` / `TIPO_PAGO.CUENTA_CORRIENTE` / `Movimiento.SucursalId`; cálculo único en `SPEC-CTA-001`**.

---

#### Bloque Multi-Tenancy, Autenticación, Permisos, Sucursales y Numeración

##### `COR-BUG-11` — IDORs multi-tenant en IDs del body de cobros, pagos a proveedores y notificaciones
- **Clasificación**: `BUG` · **Severidad**: **Crítica**
- **Evidencia**:
  - [proveedores/cta-cte/route.ts:198, 234-240, 319-324](src/app/api/proveedores/cta-cte/route.ts#L198-L324): `proveedorId` nunca se valida contra `TenantId`.
  - [CtaCteCliente/route.ts:297, 364-375](src/app/api/CtaCteCliente/route.ts#L297-L375) y [comprobantes.ts:877-894, 984-997](src/lib/services/comprobantes.ts#L877-L997): `clienteId`, `tarjetaId` y `chequeId` nunca se validan contra `TenantId`.
  - [comprobantes.ts:298-322](src/lib/services/comprobantes.ts#L298-L322): `formaPago.tarjetaId`, `formaPago.chequeId` y `formaPago.clienteId` (que sobreescribe al `clienteId` validado!) nunca se validan contra `TenantId`.
  - [notificaciones/route.ts:153, 191](src/app/api/notificaciones/route.ts#L153-L191): `UsuarioId` no se valida contra `TenantId`.
- **Comportamiento esperado**: Validar pertenencia de todos los IDs referenciados con `TenantId` (`pertenencia.ts` / queries explícitas antes de escribir).
- **Momento**: **Inmediato (seguridad multi-tenant)**.

##### `COR-BUG-12` — Permisos revocados siguen vigentes en JWT y cachés de usuario/bloqueo sin invalidación
- **Clasificación**: `BUG` · **Severidad**: **Alta**
- **Evidencia**: [getAuthUser.ts:36-60, 130, 148-151, 213-241, 278-279, 320-354, 436-520](src/lib/auth/getAuthUser.ts#L130-L520), [roles/route.ts:538](src/app/api/roles/route.ts#L538), [empleados/route.ts:1337, 1429](src/app/api/empleados/route.ts#L1337-L1429).
- **Comportamiento actual**:
  1. `getAuthContext` solo consulta DB si `!permissions.includes(permission)`. Si se **quita** un permiso a un rol o empleado, el JWT viejo conserva el permiso hasta expirar.
  2. `invalidateUserCache` e `invalidateBranchCache` no se llaman nunca en producción: un usuario bloqueado o eliminado conserva acceso hasta 30s/60s.
  3. `checkActiveSession` es `false` por defecto, `checkSessionAlive` no compara el `sessionId` del JWT actual sino `LIMIT 1` de cualquier fila en `SesionActiva`, y bloquear/cambiar clave nunca llama a `supabase.auth.admin.signOut`.
- **Momento**: **Inmediato antes de producción** (y relevante antes de habilitar usuarios de calle en Etapa 4).

##### `COR-BUG-13` — Escalación / pérdida de roles, bloqueo de cambio de clave propio y Server Action sin permiso
- **Clasificación**: `BUG` · **Severidad**: **Alta**
- **Evidencia**:
  - [cambiar-password/route.ts:27, 50-56](src/app/api/empleados/cambiar-password/route.ts#L27-L56): exige `empleados:set` antes de comprobar `isSelf`, impidiendo que empleados cambien su propia clave.
  - [empleados/route.ts:916-970, 1014-1043, 1218-1240](src/app/api/empleados/route.ts#L916-L1240): enviar `rolId: null` saltea la protección y borra roles de Admins/SuperAdmins no dueños; además `PerfilUsuario` omite `Perfiles.Tipo` en el select previo (solo chequea índice `0`).
  - [roles/route.ts:554-628](src/app/api/roles/route.ts#L554-L628): `DELETE /api/roles` permite a un empleado con `empleados:set` eliminar roles tipo `ADMINISTRADOR`/`SUPERADMIN` si su descripción no es literalmente `"administrador"`/`"admin"`/`"superadmin"`.
  - [actions-preferencias-venta.ts:71-81](src/app/(dashboard)/configuracion/actions-preferencias-venta.ts#L71-L81): Server Action usa `getAuthUser()` sin chequeo de `configuracion:set`.
- **Momento**: **Inmediato**.

##### `COR-BUG-14` — Acceso a sucursales eliminadas/inactivas, bypass en `DELETE /api/sucursales`, inconsistencia de admins en `cambiar` y mutaciones no transaccionales
- **Clasificación**: `BUG` · **Severidad**: **Media-Alta**
- **Evidencia**:
  - [getAuthUser.ts:372-378, 420-426](src/lib/auth/getAuthUser.ts#L372-L426): `getCachedBranchAccess` no filtra `Sucursal: { EstaEliminado: false, EstaActiva: true }`, y `getCachedBranchInTenant` no filtra `EstaActiva: true`.
  - [sucursales/route.ts:133-176, 202-258](src/app/api/sucursales/route.ts#L133-L258) y [sucursales/[id]/route.ts:164-215](src/app/api/sucursales/%5Bid%5D/route.ts#L164-L215): `DELETE ?Id=` saltea el guard de caja abierta; `POST`/`PATCH` modifican `EsPrincipal` fuera de `$transaction` (pudiendo dejar 0 sucursales principales) y sufren TOCTOU en `assertDentroDeLimite`.
  - [verifyUserBranch.ts:47-57](src/lib/sucursal/verifyUserBranch.ts#L47-L57): `POST /api/sucursales/cambiar` bloquea a Administradores sin fila en `UsuarioSucursal`, contradiciendo `getAuthContext`.
  - [caja/route.ts:61-74, 724-737, 889-902](src/app/api/caja/route.ts#L724-L737): `POST /api/caja` sin `?sucursalId=` abre caja con `SucursalId: null` sin validar `verifyUserBranchAccess`.
- **Momento**: **Antes de `SPEC-CAJA-001` y `SPEC-PROV-005` (`STOCK-12`)**.

##### `COR-BUG-15` — Carrera de inicialización en `contadores.ts`, bug en `DELETE /api/empleados` (Storage) y `DELETE /api/admin/tenants`
- **Clasificación**: `BUG` · **Severidad**: **Media**
- **Evidencia**:
  - [contadores.ts:38-64](src/lib/services/contadores.ts#L38-L64) + [contadores/route.ts:74-100](src/app/api/contadores/route.ts#L74-L100): como los llamadores pasan `sucursalId = null` y en Postgres `NULL != NULL` en `@@unique([TenantId, SucursalId, TipoComprobante])`, dos primeras emisiones concurrentes crean dos filas `Contador` y emiten números duplicados.
  - [empleados/route.ts:1587-1610](src/app/api/empleados/route.ts#L1587-L1610): borra la foto del empleado en Storage *antes* de `ejecutarBorradoFisico` (si falla por FK 409, la foto desaparece igual).
  - [admin/tenants/route.ts:547-554](src/app/api/admin/tenants/route.ts#L547-L554): orden de borrado FK roto (`articulo` antes que `precioLista`) y omisión de tablas nuevas (`ArticuloStock`, `EnlaceComprobante`, `SesionActiva`, etc.).

---

### 4. Inconsistencias de specs (`SPEC`)

| ID | Severidad | Evidencia y contradicción | Corrección recomendada |
|---|---|---|---|
| **`COR-SPEC-01`** | **Crítica** | [calle-sin-conexion/spec.md:123](Specs/portal-proveedores/calle-sin-conexion/spec.md#L123) (D18) permite aplicar offline `Entregado en el momento` aunque el pedido ya esté `FACTURADO`, pasando a `ENTREGADO`. [flujo-y-reglas.md:107-126](Specs/portal-proveedores/flujo-y-reglas.md#L107-L126) (`SIS-5`, T1–T18) **no tiene** transición `FACTURADO -> ENTREGADO` fuera de `ENTREGAR_EN_LOCAL` (`T16`) o `EN_REPARTO` (`T13`). Asimismo, si cae en `EN_REVISION` (D18), `T5` dice `"Reserva lo disponible"`, violando `STOCK-8`/`STOCK-9` (su reserva viene de la carga). | Agregar transición específica de sincronización de calle en §4.1 y aclarar `T5` para pedidos marcados `EntregadoEnCalle`. |
| **`COR-SPEC-02`** | **Alta** | [preventa-cartera/spec.md:100,165](Specs/portal-proveedores/preventa-cartera/spec.md#L100-L165) (`CALLE-8` / D13) solo asigna depósito (`UsuarioSucursal`) a usuarios con `calle_preventa`, omitiendo cómo reciben acceso los `calle_reparto` y `calle_autoventa`. Además [calle-reparto-caja/spec.md:234-235](Specs/portal-proveedores/calle-reparto-caja/spec.md#L234-L235) exige `calle_reparto:set` o `calle_preventa:set` en `/api/calle/gastos` y `/api/calle/rendicion`, bloqueando a usuarios con solo `calle_autoventa:set` ([autoventa/spec.md:85](Specs/portal-proveedores/autoventa/spec.md#L85)). | Unificar pantalla/endpoint de acceso al depósito para todo rol de calle (`CALLE-8`) e incluir `calle_autoventa:set` en `/api/calle/gastos` y `/api/calle/rendicion`. |
| **`COR-SPEC-03`** | **Alta** | [Specs/portal-proveedores/README.md:103](Specs/portal-proveedores/README.md#L103) y [autoventa/spec.md:74,303](Specs/portal-proveedores/autoventa/spec.md#L74) difieren autoventa y alta rápida sin conexión a la spec 24, pero [calle-sin-conexion/spec.md:13,79-87,144](Specs/portal-proveedores/calle-sin-conexion/spec.md#L13-L144) no declara dependencia de `SPEC-CALLE-004` ni incluye `AUTOVENTA`/`ALTA_RAPIDA`. Además, `D5` (L110) dice que no se guarda ubicación offline mientras `§5.1` (L144) incluye `UBICACION` en `OperacionCalle.Tipo`. | Incorporar `SPEC-CALLE-004`, `AUTOVENTA` y `ALTA_RAPIDA` en `SPEC-CALLE-006` y resolver la contradicción de `UBICACION`. |
| **`COR-SPEC-04`** | **Media** | [autoventa/spec.md:128](Specs/portal-proveedores/autoventa/spec.md#L128) (§5.1) mapea ventas al `CONTADO` de autoventa a `CondicionPagoPedido = CONTRA_ENTREGA`, contradiciendo `CTA-4` ([flujo-y-reglas.md:220](Specs/portal-proveedores/flujo-y-reglas.md#L220)), donde `CONTRA_ENTREGA` es crédito sin vencimiento hasta entrega y `ANTICIPADO` corresponde a pago cubierto al facturar. Además `D10` (L93) no devuelve `UnidadesUsadas` de `SPEC-PROV-013` al deshacer/cancelar una autoventa. | Mapear `CONTADO` en autoventa a `ANTICIPADO` (o valor propio) y agregar devolución de `UnidadesUsadas` en `T10`/`T17`. |
| **`COR-SPEC-05`** | **Media** | [Specs/portal-proveedores/README.md:50,105](Specs/portal-proveedores/README.md#L50-L105) omite la dependencia de spec 14 respecto a spec 10 (`ZonaReparto`) y declara que spec 21 (`transferencias-stock`) no tiene dependencias (`—`), cuando depende de `src/lib/stock/disponible.ts` (spec 8) y `CantidadEnCalle` (spec 19). | Actualizar tabla de dependencias en `README.md`. |

---

### 5. Escenarios funcionales inconclusos (`GAP`)

*(Referenciando la matriz de 20 escenarios del Bloque 4)*

1. **`COR-GAP-01` — Artículo dado de baja mientras existe un pedido `PENDIENTE` o `EntregadoEnCalle` sin facturar** *(Escenario 7)*
   - **Evidencia**: [crearVenta.ts:124, 155](src/lib/ventas/crearVenta.ts#L124-L157) filtra estrictamente `EstaEliminado: false` y lanza 404. Si un proveedor desactiva un artículo luego de tomado un pedido o entregado en la calle (`EntregadoEnCalle`), `facturarPedido()` falla al intentar emitir la factura en `crearVenta()`.
   - **Corrección recomendada**: En `crearVenta()`, permitir opcionalmente artículos soft-deleted cuando provienen de una reserva/entrega previa (`opciones.permitirArticulosInactivos` solo para `pedidoB2BId`) o bloquear la baja lógica de `Articulo` mientras tenga `CantidadReservada > 0` o `CantidadEnCalle > 0` (`STOCK-12` ampliada).

2. **`COR-GAP-02` — Reserva vencida luego de `DESHACER_ENTREGA` con `CobroARendir` (`EsperaFactura = true`)** *(Escenarios 9 y 13)*
   - **Evidencia**: [calle-preventista/spec.md:121](Specs/portal-proveedores/calle-preventista/spec.md#L121) (`D19`): al deshacer entrega, el pedido vuelve a `PENDIENTE` sin `EntregadoEnCalle`, pero el cobro sigue con `EsperaFactura = true`. Si vence la reserva (`SPEC-PROV-006` D12) o pasan semanas sin facturar, el dinero sigue sin imputar a ninguna factura ni hay regla explícita que avise en Caja › Cobros. Además `D19` deja `CantidadEntregada` sin limpiar explícitamente tras parciales antes de re-reservar.
   - **Corrección recomendada**: Limpiar `CantidadEntregada = null` en `DESHACER_ENTREGA` y alertar en `Caja › Cobros` todo pedido `PENDIENTE` con cobros en espera aunque haya perdido `EntregadoEnCalle`.

3. **`COR-GAP-03` — Reversión de `RendicionCalle` `RECIBIDA` por error humano o acreditación tardía** *(Escenario 20)*
   - **Evidencia**: [calle-reparto-caja/spec.md:114-116](Specs/portal-proveedores/calle-reparto-caja/spec.md#L114-L116) (`D15`/`D16`): no contempla qué ocurre si una rendición se marcó `RECIBIDA` con una transferencia marcada por error `"No acreditada"` (que ya anuló el recibo), si se marca un cheque `"No entregado"` y aparece al día siguiente, ni el re-vinculado de `Cheque` y conservación de `PedidoB2BId`/`EsperaFactura` al reemitir un recibo mixto tras `D15`.

4. **`COR-GAP-04` — Sincronización offline (`SPEC-CALLE-006`) de usuario bloqueado y ajuste `corregirBaja()` negativo** *(Escenarios 14, 16 y 19)*
   - **Evidencia**: [calle-sin-conexion/spec.md:123](Specs/portal-proveedores/calle-sin-conexion/spec.md#L123): si un preventista entrega offline más unidades que el `Faltante` registrado al cerrar la carga, `corregirBaja()` topa en 0 en silencio en vez de mandar el conflicto a `"Para revisar"`. Si el usuario fue bloqueado antes de volver a tener señal, sus cobros/entregas quedan atrapados en IndexedDB/localStorage del dispositivo. Además, `D7` (L112) no persiste `FotoPath` tras el paso 1 ante reintentos.

5. **`COR-GAP-05` — Ausencia de modelo/flujo para anulaciones o NC de Compras en el núcleo** *(Escenarios 8 y 20)*
   - **Evidencia**: [compras/route.ts](src/app/api/compras/route.ts) y [crearCompra.ts](src/lib/compras/crearCompra.ts): hoy no existe reversión/anulación/NC de compras en el núcleo (`SPEC-PROV-009` crea la primera `NOTA_CREDITO_PROVEEDOR`, pero solo para recepción Marketplace; sigue pendiente para compras manuales).

6. **`COR-GAP-06` — Carreras internas en specs de Etapa 3 y 4 antes de `plan.md`**
   - **Evidencia**:
     - `SPEC-PROV-012` (`seguir-comunicados` D7, D14): `ComunicadoProveedor` no tiene estado `ENVIANDO`/`EnvioCompleto` para reanudar lotes diarios, y `SeguimientoProveedor` carece de `FechaUltimaInvitacion` para el cooldown de 30 días.
     - `SPEC-PREC-001` (`precios-programados` D4–D6): carrera entre `APLICAR_AHORA` y el cron diario sobre el mismo cambio `PROGRAMADO`, y riesgo de timeout en Vercel si `APLICAR_AHORA` procesa >3.000 filas síncronamente.
     - `SPEC-CALLE-003` (`calle-reparto-caja` D4): carrera al crear simultáneamente la primera `RendicionCalle` `ABIERTA` entre `Cambio` (desde Caja) y `Cobro`/`Gasto` (desde `/calle`) sin constraint único parcial (`WHERE Estado = 'ABIERTA'`).

---

### 6. Riesgos pendientes de verificación (`RISK`) y decisiones deliberadas (`DECISION`)

#### Riesgos (`RISK`)
- **`COR-RISK-01` — Timeout de 5s en `$transaction` de `crearVenta()` al sumar `alConfirmar`** ([crearVenta.ts:304](src/lib/ventas/crearVenta.ts#L304)): `crearCompra` usa `{ timeout: 30000 }`, pero `crearVenta` mantiene los 5.000 ms por defecto. Al ejecutar `facturarPedido()` + `resolverCobrosEnEspera()` + `PedidoB2BEvento` + `tomarFotoComprobante` bajo latencia a Supabase, puede fallar por timeout.
- **`COR-RISK-02` — Ausencia de claves de idempotencia en rutas de escritura del núcleo** *(Escenario 18)*: un reintento HTTP tras timeout de red en `POST /api/comprobantes`, `POST /api/compras`, `POST /api/cobros/[id]`, `POST /api/CtaCteCliente` o `POST /api/proveedores/cta-cte` duplica la operación financiera y de stock.
- **`COR-RISK-03` — Manejo inconsistente de errores y `BigInt(id)` no validados**: `BigInt(id)` sin validar `/^\d+$/` en parámetros dinámicos/query lanza `SyntaxError` -> `500` (`caja/route.ts:80`, `cobros/[id]/route.ts:57`, `CtaCteCliente/route.ts:43`, `proveedores/cta-cte/route.ts:42`, `gastos/route.ts:49`, `sucursales/[id]/route.ts:45`). Además, `handleError` devuelve `{ error: { code, message } }` mientras los hooks del frontend leen `error.error` como texto (`useCaja.ts`, `useCtaCte.ts`).
- **`COR-RISK-04` — Paginación rota por prepending de `exactCodeMatch` y lectura sin filtro `EstaEliminado: false`**: en `GET /api/productos:110-147`, `ventas/productos/route.ts` y `compras/productos/route.ts`, anteponer coincidencias exactas sin ajustar `skip`/`take` duplica o saltea filas en páginas >1; `GET /api/comprobantes:146` incluye `DetalleComprobante` sin `EstaEliminado: false`.
- **`COR-RISK-05` — Exposición de métricas financieras en `/api/dashboard/*` sin permiso específico**: las rutas de `/api/dashboard/*` solo exigen sesión (decisión documentada en [ROADMAP.md:69](docs/ROADMAP.md#L69)), exponiendo ventas/gastos diarios a empleados sin `analiticas:get` (ej. futuros usuarios de calle si acceden por URL).
- **`COR-RISK-06` — Duplicación de `Consumidor Final` y cálculo de ganancia con `REMITO`**: `ensureConsumerFinal` (`comprobantes.ts:77-149`) puede duplicar filas en concurrencia inicial y depende de `LOCALIDAD_DUMMY_ID = 2014010` hardcodeado; `calcularGananciaVentasCaja` (`ganancias.ts:7-44`) incluye `REMITO` y omite `Movimiento.EstaEliminado = false`.

#### Decisiones deliberadas a revisar (`DECISION`)
- **`COR-DEC-01` — `CAJA-7` restringiendo rendiciones al `UsuarioAperturaId` incluso con `CajaCompartida = true`**: si el cajero de la mañana sale/termina turno antes de que regresen preventistas/repartidores, bloquea la rendición sin cerrar caja.
- **`COR-DEC-02` — Precios/subtotales confiados al cliente en `crearVenta()` y `crearCompra()`**: aceptable como deuda heredada en POS (`SPEC-VENT-001` §3), pero peligroso si `facturarPedido()` (`SPEC-PROV-006`) no valida/recalcula precios y cantidades en servidor contra `PedidoB2B` (especialmente en `EntregadoEnCalle`).
- **`COR-DEC-03` — Aviso `AvisoFacturaPendiente` diferido únicamente al cron de las 6:00 AM** (`SPEC-PROV-006` D10/D12): si una factura rechazada por ARCA se reprocesa y autoriza manualmente a media mañana, la tienda no recibe notificación ni link hasta el día siguiente salvo que el reproceso dispare el aviso.

---

### 7. Pruebas faltantes (`TEST`)

| ID | Brecha de cobertura detectada | Falsa seguridad actual | Pruebas necesarias |
|---|---|---|---|
| **`COR-TEST-01`** | **Cero pruebas de integración real contra PostgreSQL / concurrencia** | `crearVenta.test.ts`, `crearCompra.test.ts`, `cobros/[id]/route.test.ts`, `caja/route.test.ts` y `gastos/route.test.ts` mockean `prisma.$transaction` en memoria: las suites en verde **no detectan** carreras TOCTOU de stock, doble cobro, doble apertura de caja, doble `DetalleCaja` ni colisiones `P2002` en `Contador` con `SucursalId: null`. | Suite de integración opcional contra Postgres de prueba (con `Promise.all`) para stock concurrente, `cobros/[id]`, apertura/cierre de caja y `getNextNumeroComprobante`. |
| **`COR-TEST-02`** | **Sin suite para `POST /api/proveedores/cta-cte` ni flujo real de `bulk-reprocesar`** | `src/app/api/proveedores/cta-cte/` no tiene `route.test.ts`; [bulk-reprocesar/route.test.ts:1-6](src/app/api/facturacion/electronica/bulk-reprocesar/route.test.ts#L1-L6) tiene **1 solo test** (plan 403) dejando sin cobertura el loop entero de ARCA y borrado de `FacturaElectronica`. | Crear `proveedores/cta-cte/route.test.ts` (cubriendo IDOR y caja) y ampliar `bulk-reprocesar/route.test.ts`. |
| **`COR-TEST-03`** | **Sin tests de recuperación ante error de red en `autorizarVoucher` ni concurrencia ARCA** | `facturacion.service.test.ts` mockea `autorizarVoucher` devolviendo valores sintéticos; nunca prueba que `autorizarVoucher` real capture o propague excepciones de `@arcasdk/core`. | Tests integrando `autorizarVoucher` (con mock solo del SDK `@arcasdk/core`) + `autorizarComprobante` ante rechazo de red/timeout. |
| **`COR-TEST-04`** | **Sin tests de validación de `TenantId` en sub-entidades (`tarjetaId`, `chequeId`, `clienteId`, `proveedorId`) ni revocación de permisos en `getAuthUser.test.ts`** | Los tests de rutas solo cubren 403 de permiso genérico y no envían IDs ajenos en `formasPago`, ni prueban un JWT con permiso revocado en DB o caché expirada/no invalidada. | Tests negativos cross-tenant en `comprobantes`, `CtaCteCliente`, `proveedores/cta-cte` y tests de revocación en `getAuthUser.test.ts`. |
| **`COR-TEST-05`** | **Sin tests de bordes en `actualizar-masivo` ni NC multi-línea mismo artículo** | Faltan casos para `ceil_99` en `.01–.99` de centena (`1299.10`), `objetivo: todas_las_listas` con `PrecioCosto: 0` / `incremento_fijo`, y facturas con 2 líneas del mismo `ArticuloId`. | Ampliar `notaCredito.test.ts` y crear suite de `actualizar-masivo/route.test.ts`. |

---

### 8. Correcciones ya planificadas (`PLANNED`)

Los siguientes problemas confirmados en código **ya tienen resolución aprobada y asignada** en las tareas/specs vigentes (no deben duplicarse fuera de su flujo):

| ID | Problema preexistente en código | Dónde está planificado resolverlo |
|---|---|---|
| **`COR-PLAN-01`** | Búsqueda de `Caja` sin `SucursalId` ni `TenantId`, inconsistencia `FechaCierre` vs `UsuarioCierreId`, `EsDefault` en `CtaCteCliente` y `proveedores/cta-cte`, usuario leído de Supabase en `proveedores/cta-cte`, control `CAJA-4` al abrir caja | `SPEC-VENT-001` — **Tareas 6, 7 y 8** ([task.md:83-112](Specs/portal-proveedores/orquestacion-venta-compra/task.md#L83-L112)), pendientes `[ ]`. |
| **`COR-PLAN-02`** | `PATCH /api/caja?accion=cerrar` cuenta facturas `PENDIENTE` de todas las sucursales sin filtrar por `SucursalId` (`caja/route.ts:926-941`) | `SPEC-CAJA-001` — **D6** ([caja-compartida/spec.md:87,124](Specs/portal-proveedores/caja-compartida/spec.md#L87-L124)), Paso 2. |
| **`COR-PLAN-03`** | Cálculo divergente de saldo Cta. Cte. en `clientes/route.ts` y `resumen/diario.ts` (donde las NC a Cta. Cte. suman deuda en vez de restar) | `SPEC-CTA-001` — **E3, D3** ([plazo-pago-deuda-vencida/spec.md:51-55,99](Specs/portal-proveedores/plazo-pago-deuda-vencida/spec.md#L51-L99)), Paso 4. |
| **`COR-PLAN-04`** | Rarezas `E9` de `crearVenta()` (`new Error("Cliente no encontrado")` -> 500; check muerto de caja CtaCte en `crearVenta.ts:293-301`) y `Configuracion` sin usar en `crearCompra()` | Anotadas en `SPEC-VENT-001` (`task.md:22,57`) para pasar al ROADMAP al cerrar la Tarea 9. |

---

### 9. Plan correctivo priorizado

Orden diseñado para proteger **integridad de dinero, stock y datos fiscales**, evitar choques con las Tareas 6–9 de `SPEC-VENT-001` actualmente en curso, y validar cada bloque de forma aislada:

#### Fase 1 — Cierre seguro del núcleo en curso *(sin interferir con Tareas 6–8 de `SPEC-VENT-001`)*
1. **Bloque ARCA (`COR-BUG-01`, `COR-BUG-02`, `COR-TEST-03`)** — *Archivos aislados (`arca.service.ts`, `facturacion.service.ts`, `reprocesar`, `bulk-reprocesar`)*:
   - Propagar errores de transporte en `autorizarVoucher` para preservar `PENDIENTE` y habilitar recuperación real de CAE.
   - Agregar bloqueo por `(TenantId, PuntoVenta, CbteTipo)`, corregir `SucursalId` en `[id]/reprocesar` y eliminar pre-borrado destructivo en `bulk-reprocesar`.
2. **Bloque Seguridad / IDORs / Auth (`COR-BUG-11`, `COR-BUG-12`, `COR-BUG-13`)** — *Sin conflicto con `buscarCajaAbierta()`*:
   - Validar pertenencia a `TenantId` de `proveedorId`, `clienteId`, `tarjetaId`, `chequeId` y `UsuarioId` en `proveedores/cta-cte`, `CtaCteCliente`, `comprobantes.ts` y `notificaciones`.
   - Corregir chequeo asimétrico de permisos e invalidación de caché en `getAuthUser.ts`, `cambiar-password` (permitir `isSelf` sin `empleados:set`), `empleados/route.ts` (`rolId: null` y `Perfiles.Tipo`), `DELETE /api/roles` y `actions-preferencias-venta.ts`.
3. **Bloque Precios y NC (`COR-BUG-05`, `COR-BUG-04`, `COR-TEST-05`)** — *Archivos aislados (`actualizar-masivo`, `notaCredito`)*:
   - Corregir `ceil_99` y la fórmula de `actualizar-masivo` sobre listas antes de extraer `cambioPrecio.ts` (`SPEC-PREC-001`).
   - Corregir acreditación por línea y tope acumulado en `notaCredito.ts` antes de `SPEC-COMP-003`.

#### Fase 2 — Integridad de Caja, Stock y Sucursales *(coordinado tras cierre de `SPEC-VENT-001` Tareas 6–9)*
4. **Bloque Caja y Gastos (`COR-BUG-07`, `COR-BUG-08`, `COR-BUG-09`, `COR-BUG-14`, `COR-BUG-15`, `COR-TEST-01`)**:
   - Completar primero Tareas 6–9 de `SPEC-VENT-001` (`COR-PLAN-01`).
   - Blindar apertura/cierre de caja y `POST /api/cobros/[id]` con lock/actualización condicional dentro de `$transaction`; proteger `PUT/DELETE /api/gastos` con `$transaction` y sincronizar `DetalleCaja`; agregar `@@unique` en `DetalleCaja` y corregir `contadores.ts` (`upsert`/lock atómico sin `NULL` duplicados) y `Sucursal` (`EstaActiva: true`, `DELETE` con caja abierta, transacción en `EsPrincipal`).
5. **Bloque Stock y Ventas (`COR-BUG-03`, `COR-RISK-01`, `COR-BUG-06`, `COR-BUG-10`)**:
   - Mover validación de stock dentro de `$transaction` con `FOR UPDATE` en `crearVenta()`; ampliar timeout de `$transaction` en `crearVenta` antes de `SPEC-PROV-006`; validar `Consumidor Final` / `TIPO_PAGO.CUENTA_CORRIENTE` y `Movimiento.SucursalId`; mover borrado de fotos de Storage en `productos` y `empleados` a post-commit.

#### Fase 3 — Ajustes documentales SDD *(antes de planificar Etapas 1–4; ejecutable en paralelo en cualquier momento)*
6. **Bloque Specs (`COR-SPEC-01` a `COR-SPEC-05`, `COR-GAP-01` a `COR-GAP-06`, `COR-DEC-01` a `COR-DEC-03`)**:
   - Actualizar `flujo-y-reglas.md` (`SIS-5` para sync offline, revisar `CAJA-7` en caja compartida), `SPEC-CALLE-001/003/004/006`, `SPEC-CALLE-002` (limpiar `CantidadEntregada` en `D19` y alerta de `EsperaFactura` si expira reserva), `SPEC-PROV-012` y `SPEC-PREC-001` (`ENVIANDO` / locks de cron), y definir comportamiento en `crearVenta()` ante artículos desactivados de un pedido pendiente/entregado (`COR-GAP-01`).

---

### 10. Limitaciones de la investigación

- **Auditoría estrictamente de solo lectura**: no se ejecutaron pruebas, migraciones ni consultas contra PostgreSQL/Supabase ni contra ARCA.
- **Condiciones de carrera y restricciones SQL**: inferidas mediante inspección estática de código, esquema Prisma (`prisma/schema.prisma`) y análisis de aislamiento `READ COMMITTED` de PostgreSQL; no se ejecutaron pruebas de estrés concurrente reales.
- **No se modificaron archivos**: todos los hallazgos quedan documentados para su validación y priorización antes de intervenir el código o las especificaciones.

---

## Anexo B — Informe original

## AUD-COR-02 — Validación independiente de la auditoría correctiva

### Resumen ejecutivo

La auditoría adjunta identifica riesgos reales, pero algunas conclusiones exceden la evidencia estática: no se ha demostrado que hayan ocurrido en producción, y varias requieren reproducción con PostgreSQL o el SDK fiscal.

La lectura independiente confirma especialmente:

- **COR-BUG-01:** el manejo actual de excepciones de ARCA puede convertir un error de transporte en rechazo fiscal, lo que impide la recuperación de CAE prevista para estados pendientes.
- **COR-BUG-03:** la validación de stock precede a la transacción y el descuento observado es incondicional; existe una ventana de carrera, aunque no fue reproducida.
- **COR-BUG-11 del informe adjunto:** los IDs referenciados en algunos flujos financieros requieren revisar pertenencia al tenant; la evidencia incluida amerita correcciones de seguridad, pero no verifiqué cada IDOR por separado.
- **COR-SPEC-01:** persiste la inconsistencia entre D18 y SIS-5/T1–T18 ya observada en el bloque anterior.

También confirmé problemas que ya tienen corrección planificada: las búsquedas de caja sin sucursal/tenant, el cierre de caja sin filtro de sucursal y algunos errores de dominio de venta.

**Referencia:** `HEAD c1044f10` y `origin/master c7292b4`, mismos identificados anteriormente. La auditoría fue de lectura; no ejecuté pruebas ni accedí a PostgreSQL, ARCA o servicios del proyecto.

### Hallazgos técnicos

| ID | Clasificación independiente | Conclusión |
|---|---|---|
| **COR-BUG-01 — Recuperación de CAE** | **CONFIRMADO POR CÓDIGO** | `arca.service.ts:310–338` captura cualquier excepción de autorización y devuelve resultado `RECHAZADO`. `facturacion.service.ts:520–560` tiene un `catch` que promete conservar `PENDIENTE`, pero ese camino no recibe esas excepciones si el servicio las transforma en resultado normal. Más adelante, `facturacion.service.ts:350–426` recupera CAE únicamente para registros `PENDIENTE` y elimina registros previos no autorizados antes de preparar otro número. Esto confirma el defecto de recuperación por error de transporte. **No confirma** que ARCA ya haya otorgado un CAE antes del error ni que haya ocurrido doble facturación real. Prioridad inmediata: distinguir rechazo fiscal definitivo de resultado de transporte desconocido; consultar el comprobante existente antes de volver a emitir. |
| **COR-BUG-02 — Reprocesamiento ARCA concurrente** | **PARCIALMENTE CONFIRMADO** | `bulk-reprocesar/route.ts:160–180` borra el registro electrónico antes de llamar a `autorizarComprobante`; además, `facturacion.service.ts:350–426` también gestiona y elimina registros previos. Hay lógica duplicada que puede interferir con un reproceso concurrente. No comprobé todas las condiciones de carrera ni que necesariamente cause pérdida de CAE. Evitar pre-borrar y centralizar el ciclo de vida en el servicio; serializar por punto de venta/tipo/comprobante según la garantía requerida. |
| **COR-BUG-03 — Descuento concurrente de stock** | **RIESGO PENDIENTE DE PRUEBA** | `crearVenta.ts:116–216` lee y valida stock antes de `$transaction`; `comprobantes.ts:240–281` realiza decrementos dentro de la transacción. La ventana TOCTOU está presente en el flujo inspeccionado. Falta validar restricciones SQL, aislamiento y reproducción; no afirmar que el negativo haya ocurrido. Resolver con actualización condicional/atómica sobre el disponible dentro de transacción, preservando `PermiteStockNegativo`. |
| **COR-BUG-04 — Nota de crédito y renglones repetidos** | **PARCIALMENTE CONFIRMADO** | `notaCredito.ts:40–126` descuenta crédito por artículo y reparte lo acreditado entre líneas; esto puede perder la asociación de precio/costo cuando un mismo SKU aparece en líneas distintas. La misma función rechaza líneas duplicadas dentro de una solicitud (`vistos`), pero eso no prueba que haya un tope global incorrecto entre NC previas. Hace falta verificar la consulta que arma `acreditado` y el control acumulado de `Factura.Total` antes de confirmar sobreacreditación fiscal. Prioridad alta antes de depender de NC parciales en el Portal. |
| **COR-BUG-05 — Actualización masiva de precios** | **NO VERIFICABLE en esta validación** | No inspeccioné la ruta de cálculo ni el schema de actualización masiva en esta pasada. Las alegaciones sobre `ceil_99`, margen y costo cero no deben tratarse como confirmadas a partir de este informe. |
| **COR-BUG-06 — Configuración de compra / timeout venta** | **PARCIALMENTE CONFIRMADO** | En el contexto de lectura anterior, `crearCompra.ts` obtiene configuración y no la usa (`void configuracion`), mientras compra configura timeout de 30 s. No confirmé aquí el comportamiento de los flags citados. El timeout de venta es un riesgo condicionado por la duración de `alConfirmar`, no evidencia de fallo observado. Medir y acotar operaciones antes de cambiar timeout. |
| **COR-BUG-07 — Doble cobro** | **RIESGO PENDIENTE DE PRUEBA** | El informe adjunto describe una carrera en `POST /api/cobros/[id]`; no leí aquí el tramo completo de escritura/estado ni sus constraints. Solicita pruebas concurrentes reales y revisión de actualización condicional antes de etiquetarlo como bug demostrado. |
| **COR-BUG-08 — Apertura/cierre concurrente de caja** | **RIESGO PENDIENTE DE PRUEBA** | No inspeccioné en profundidad las escrituras concurrentes y restricciones de caja. El defecto de filtro de sucursal en cierre sí queda confirmado por la revisión anterior, pero es un problema distinto de doble apertura/cierre. |
| **COR-BUG-09 — Gastos / `DetalleCaja`** | **NO VERIFICABLE** | No inspeccioné las rutas PUT/DELETE de gastos ni el orden de sus mutaciones. La pregunta de si un DELETE fallido provoca rollback requiere comprobar que decremento y borrado estén en la misma transacción. No asumir doble descuento sin ese recorrido. |
| **COR-BUG-10 — Cuenta corriente/crédito** | **PARCIALMENTE CONFIRMADO** | El informe contiene varios problemas distintos (NC que suman, límite y sobrepagos). Algunos cálculos divergentes están anotados como pendientes en `SPEC-CTA-001`, pero no verifiqué aquí todas las consultas. Separar corrección de saldo histórico de política de crédito; no agruparlos como un único bug. |
| **COR-BUG-11 — IDORs multi-tenant** | **PARCIALMENTE CONFIRMADO; prioridad de seguridad alta** | La auditoría adjunta cita rutas y campos concretos (`proveedorId`, `clienteId`, `tarjetaId`, `chequeId`, `UsuarioId`). No recorrí cada operación desde autenticación hasta escritura en esta ejecución. Son candidatos serios, pero la clasificación individual requiere verificar filtros de tenant, relaciones y restricciones; no dar por reproducidos los IDOR. Priorizar revisión de IDs que puedan causar movimientos entre comercios. |
| **COR-BUG-12 — Revocación/permisos y caché** | **NO VERIFICABLE** | El informe adjunto afirma que permisos JWT revocados continúan activos y que ciertas cachés no se invalidan. No reconstruí los TTL ni las rutas de mutación. Una ventana de caché temporal no equivale automáticamente a “sin invalidación total”; verificar duración, rutas de lectura y comportamiento esperado de revocación. |
| **COR-BUG-13 — Roles/Server Action** | **NO VERIFICABLE** | Las rutas citadas necesitan revisión completa de autorización y validación de roles. No puedo afirmar escalación sin recorrer las condiciones y probar perfiles/roles involucrados. |
| **COR-BUG-14 — Sucursales activas/inactivas** | **NO VERIFICABLE** | No verifiqué cacheo de sucursales ni guards de DELETE/cambio de sucursal en esta pasada. La ausencia de filtro en una consulta concreta debe contrastarse con validación previa y permisos de administrador. |
| **COR-BUG-15 — Contadores y borrados** | **PARCIALMENTE CONFIRMADO** | `contadores.ts:38–66` implementa `findFirst` → `create` si no existe → `update increment`. El schema declara `@@unique([TenantId, SucursalId, TipoComprobante])`, pero `SucursalId` nullable (`schema.prisma:701–707`). En PostgreSQL, una restricción única compuesta tradicional permite múltiples filas cuando una parte es `NULL`; por ello el caso sin sucursal no queda protegido por esa unicidad, y el patrón de inicialización tiene riesgo concurrente. Las alegaciones de Storage y borrado de tenants no se verificaron. |

### Specs, tareas planificadas y escenarios

- **COR-SPEC-01 — D18 frente a SIS-5:** **YA CONTEMPLADO como inconsistencia confirmada.** `calle-sin-conexion/spec.md`, D18 permite que una entrega sincronizada de un pedido ya facturado lo pase a `ENTREGADO`; `flujo-y-reglas.md`, T1–T18/SIS-5 no enumera esa transición. Resolver en la tabla común de estados antes de implementar el caso.
- **COR-SPEC-02 — Roles de calle:** **PARCIALMENTE CONFIRMADO.** El material citado señala que `calle_autoventa:set` no aparece en reglas de gastos/rendición que admiten repartidor o preventista. Hace falta contrastar los permisos de autoventa, caja y asignación de sucursal juntos; no asumir que compartir operación implica conceder permisos automáticamente.
- **COR-SPEC-03 — Offline de autoventa/alta rápida:** **PARCIALMENTE CONFIRMADO.** La spec offline documenta preventa/reparto, mientras autoventa es una spec independiente. No encontré evidencia de que la cola soporte `AUTOVENTA` y `ALTA_RAPIDA`; además, la aparente diferencia sobre `UBICACION` necesita leer modelo y reglas completas antes de considerarla contradicción.
- **COR-SPEC-04 — `CONTADO` y `CONTRA_ENTREGA`:** requiere aclaración semántica ya identificada en el bloque financiero. El mapeo en autoventa no debe cambiarse a `ANTICIPADO` sin confirmar el modelo de deuda y el momento de entrega.
- **COR-SPEC-05 — Dependencias del README:** **NO VERIFICABLE** en esta pasada. Una dependencia no listada en un índice no prueba por sí sola que la arquitectura no la contemple.
- **COR-GAP-01 a 06:** son escenarios que requieren decisión o verificación específica, no todos defectos confirmados. Lo más urgente es pedido entregado en calle con artículo luego desactivado, reserva/cobro en espera tras deshacer o expirar, reversión de rendición recibida y anulaciones de compra.
- **Inventario físico desactualizado:** no exige automáticamente un segundo modo de inventario. El modelo documentado permite ajuste/transferencia y reserva, pero hay que definir qué sucede al ajustar stock por debajo de reservas activas: impedir ajuste, liberar reservas o marcar pedidos para resolución. No pude confirmar la regla existente para esos seis casos.

### Correcciones ya planificadas y solapamientos

1. **`SPEC-VENT-001`, tareas 6–8:** helper de caja con tenant/sucursal y ajuste de cobros, pagos, NC/ND y gastos. Tarea 9 cierre/documentación.
2. **`SPEC-CAJA-001`, D6:** aislamiento de pendientes al cerrar caja por sucursal.
3. **`SPEC-CTA-001`, E3/D3:** consolidación del saldo de cuenta corriente.

Estas tareas se superponen con hallazgos de caja/sucursal del informe. No conviene duplicar cambios en paralelo. Stock, ARCA, permisos multi-tenant, notas de crédito y precios masivos aparecen como trabajo correctivo adicional, pero esta revisión no verificó completamente todos esos puntos.

### Correcciones y pruebas prioritarias

1. **ARCA:** separar rechazo fiscal de resultado de transporte desconocido; conservar punto de venta/número/registro pendiente y consultar antes de reemitir. Probar error después de que el stub del SDK simula CAE otorgado.
2. **Seguridad financiera:** comprobar pertenencia por tenant de todas las entidades referidas en payloads; pruebas negativas cruzadas para cliente, proveedor, cheque, tarjeta y usuario.
3. **Stock y contadores:** pruebas de integración PostgreSQL con dos operaciones simultáneas sobre la última unidad y dos primeras emisiones con `SucursalId = NULL`.
4. **Caja/cobros/gastos:** revisar escrituras condicionales y transacciones; pruebas de doble envío y rollback al fallar DELETE. No añadir locks o índices antes de establecer la invariante exacta.
5. **NC y precios:** verificar cálculo acumulado por línea/documento y casos de precio/costo cero antes de corregir.
6. **Specs:** reconciliar D18 con SIS-5 y documentar tratamiento de reservas activas al ajustar stock.

### Calidad del informe adjunto

El informe AUD-COR-01 es útil como inventario de riesgos, pero su resumen usa expresiones como “rotas en producción” y “doble facturación fiscal” sin reproducción o evidencia operativa. Deben reformularse como riesgos derivados del flujo estático. Agrupa hallazgos heterogéneos bajo varios IDs —por ejemplo, COR-BUG-06 y COR-BUG-15— y declara COR-BUG-19 en el resumen aunque desarrolla COR-BUG-01 a COR-BUG-15. Esa inconsistencia de numeración debe corregirse en el inventario antes de asignar tareas.

**Limitaciones:** esta verificación no recorrió línea por línea los 15 bugs ni todos los COR-SPEC/GAP/RISK/DEC. Los clasificados como “no verificables” no se refutan: indican precisamente qué evidencia falta. No se ejecutaron pruebas, consultas SQL ni accesos a servicios externos.

---

## Anexo C — Informe original

## AUD-COR-02A — Seguridad y aislamiento multi-tenant

### Resumen

La inspección confirma dos problemas de aislamiento en los flujos revisados: `proveedorId` se escribe en un pago sin consulta de pertenencia al tenant, y `UsuarioId` de notificaciones se acepta desde el payload y se guarda con el tenant autenticado. En ambos casos, las relaciones Prisma descritas no bastan para garantizar que la entidad referenciada pertenezca a ese mismo tenant.

También confirmé una asimetría importante en autorización: los permisos presentes en el JWT se aceptan sin compararlos con los permisos actuales de la base de datos. Los cambios de rol actualizan permisos en Supabase de forma asíncrona, y los caches locales conservan datos por hasta 30–60 segundos. La revisión cubre estos recorridos estáticamente; no prueba explotación ni comportamiento distribuido en producción.

### Hallazgos

#### Aislamiento multi-tenant

| Subhallazgo | Estado | Evidencia, precondición e impacto |
|---|---|---|
| `proveedorId` en pago a proveedor | **CONFIRMADO POR CÓDIGO** | `proveedores/cta-cte/route.ts:145–198` obtiene usuario/tenant autenticado y valida el payload, pero no busca el proveedor dentro del tenant. Después, `:234–240` crea `comprobante_CtaCteProveedor` con el `proveedorId` recibido; `:319–324` lo usa también para el movimiento de cuenta corriente. La transacción hereda el tenant del contexto, pero no valida que la FK de proveedor pertenezca a ese tenant. Un usuario con permiso puede referenciar un proveedor ajeno si conoce un ID válido y las FK admiten la asociación. Validar proveedor por tenant antes de escribir y probar el ID ajeno. **Prioridad alta.** |
| `clienteId` en cobro de cuenta corriente | **PARCIALMENTE CONFIRMADO** | `CtaCteCliente/route.ts:297` extrae `clienteId` validado sintácticamente; `:371` lo pasa a `registrarPagoCuentaCorriente()`. En los fragmentos revisados no aparece una consulta de pertenencia antes del registro. El helper de pertenencia `src/lib/tenant/pertenencia.ts` valida marcas, rubros, unidades, listas y artículos, pero no clientes/proveedores/tarjetas/cheques. No revisé el inicio completo de la ruta ni todas las verificaciones indirectas. Confirmar con recorrido completo y añadir validación explícita si no existe en el tramo previo. |
| `formaPago.clienteId` | **CONFIRMADO POR CÓDIGO en el servicio** | En `comprobantes.ts:298–309`, la forma de pago `CUENTA_CORRIENTE` persiste `formaPago.clienteId || clienteId` sin validar que ese cliente pertenezca al tenant ni que coincida con el cliente de la venta. La consulta de cliente principal previa no protege este campo, pues el payload permite sustituirlo. Validar igualdad con el cliente comprobante o pertenencia autorizada, según el caso de negocio. **Prioridad alta antes de cobros B2B.** |
| `tarjetaId` | **PARCIALMENTE CONFIRMADO** | `comprobantes.ts:298–306` crea `formaPago_Tarjeta` con el ID del payload; `:867–884` repite el patrón para recibos de cuenta corriente. No se observa comprobación tenant-aware en estos bloques. La FK puede impedir IDs inexistentes, pero una FK simple no prueba aislamiento por tenant. Validar pertenencia y estado de la tarjeta antes de asociar. |
| `chequeId` | **PARCIALMENTE CONFIRMADO** | `comprobantes.ts:298–309` y `:867–895` asocian el cheque por ID sin filtro visible de tenant. Una FK simple solo acredita existencia. Falta verificar si rutas previas o constraints compuestas lo protegen. Validar cheque y tenant al escribir. |
| `UsuarioId` de notificación | **CONFIRMADO POR CÓDIGO** | `notificaciones/route.ts:153–191` acepta `UsuarioId` del JSON. La deduplicación busca dentro del tenant (`:165–176`), pero la creación persiste el `UsuarioId` recibido junto con el tenant actual (`:188–200`), sin comprobar que el usuario pertenezca al tenant. Potencial notificación dirigida a usuario de otro comercio. Resolver usuario por `Id + TenantId` antes de crear; mantener `null` para notificación global. **Prioridad alta.** |
| Protección de esquema | **PARCIALMENTE CONFIRMADO** | Las relaciones Prisma proporcionan integridad referencial de existencia; no vi evidencia de FK compuestas que unan `TenantId` con la entidad referenciada en estos caminos. Las migraciones SQL completas no se inspeccionaron en esta ejecución; por eso no descarto constraints adicionales. |

#### Permisos, cachés y sesiones

| Subhallazgo | Estado | Evidencia, precondición e impacto |
|---|---|---|
| Revocación de permiso conservado en JWT | **CONFIRMADO POR CÓDIGO** | `getAuthUser.ts:213–239`: si el JWT contiene el permiso requerido, el código no consulta permisos actuales en DB. El fallback solo ocurre cuando el permiso falta en JWT. Por tanto, retirar un permiso puede dejarlo válido hasta que cambie/expire el token o se invalide su caché. |
| Agregar permiso | **CONFIRMADO POR CÓDIGO** | Si el JWT viejo no contiene el permiso, el fallback calcula permisos desde DB y permite continuar. `roles/route.ts:537–540` también inicia actualización de usuarios del rol sin esperarla (`.catch()`); la actualización no es sincrónica con la respuesta. |
| Modificar rol | **PARCIALMENTE CONFIRMADO** | `roles/route.ts:537–540` lanza `actualizarPermisosUsuariosDelRol()` en segundo plano. `updateUserPermissions.ts` actualiza metadatos del usuario; la velocidad de propagación y el refresh del JWT dependen de Supabase. No verifiqué invalidación distribuida de JWT/caché. |
| Bloqueo/eliminación de usuario | **PARCIALMENTE CONFIRMADO** | `getAuthUser.ts:320–354` obtiene `EstaBloqueado` y relaciones de perfil desde cache DB con TTL de 30 s. El chequeo posterior compara `dbUsuario.EstaBloqueado` (`:158`). No encontré en los fragmentos de mutación evidencia de una invalidación garantizada de todas las instancias; el efecto local puede tardar hasta el TTL. La eliminación también queda afectada por cache. |
| Caché JWT y usuario | **CONFIRMADO POR CÓDIGO, alcance limitado** | Las constantes indican JWT cache 60 s y DB cache 30 s (`getAuthUser.ts:36–60`). `invalidateUserCache()` existe (`:486–508`), pero el rastreo focalizado no confirmó que todas las rutas relevantes la invoquen. Además, mapas en memoria por instancia no constituyen invalidación distribuida. |
| Sesión activa y cambio de contraseña | **PARCIALMENTE CONFIRMADO** | `checkActiveSession` es opcional y falso por defecto (`getAuthUser.ts:130–151`); `checkSessionAlive()` cachea el resultado por TTL DB (`:436–484`). La ruta de cambio de contraseña actualiza credenciales, pero no confirmé revocación efectiva de todos los JWT emitidos. No declarar logout forzado garantizado sin revisar el flujo de sesión completo. |
| Sucursal activa/eliminada | **CONFIRMADO PARCIALMENTE** | `getCachedBranchInTenant()` filtra `EstaEliminado: false`, pero no `EstaActiva: true` (`getAuthUser.ts:399–426`). La asignación de usuario a sucursal (`:360–378`) tampoco muestra filtro de estado de sucursal en el conteo. Esto permite que una sucursal inactiva aún pase autorización si la asignación sigue vigente; una eliminada podría pasar la ruta de asignación según sus filtros. |

### Roles privilegiados y rutas

| Subhallazgo | Estado | Conclusión |
|---|---|---|
| Cambio de contraseña propio | **PARCIALMENTE CONFIRMADO** | La lógica `isSelf` permite cambiar la propia clave (`cambiar-password/route.ts:50–56`), pero `getAuthContext` se invoca antes con `permission: empleados:set` (`:27`). Así, un usuario sin ese permiso puede ser rechazado antes de alcanzar la excepción de auto-cambio. Administradores pueden pasar por privilegio. Corregir el orden/autorización: autenticar, validar objetivo propio o permiso para terceros y limitar el cambio de otros a roles autorizados. |
| Editar usuario privilegiado | **PARCIALMENTE CONFIRMADO** | `empleados/route.ts:916–970` detecta rol administrador/superadmin; sin embargo, la verificación depende de roles cargados y el fallback consulta solo un perfil previo. No confirmé cada combinación de múltiples roles ni si la consulta garantiza tenant. Requiere pruebas de administrador, superadministrador y empleado con varios roles. |
| `rolId: null` | **CONFIRMADO como bypass potencial de protección** | Las prohibiciones de degradar rol se condicionan a `data.rolId !== undefined && data.rolId !== null` (`empleados/route.ts:1014–1043`), mientras que la escritura elimina asociaciones previas y no crea una nueva si el valor es nulo (`:1218–1240`). Un request que elimina el rol puede eludir las validaciones que solo inspeccionan un nuevo rol no nulo. Verificar el impacto exacto en perfil objetivo y limitar quién puede quitar rol administrativo. |
| Eliminación de rol administrativo | **PARCIALMENTE CONFIRMADO** | `roles/route.ts:554–607` exige tenant y bloquea roles con usuarios asignados. Luego protege por ID negativo o descripción exacta (`:619–632`), no por `Perfiles.Tipo`; un rol privilegiado renombrado podría no coincidir con esas cadenas. No obstante, la ruta bloquea roles asignados, por lo que el ataque descrito requiere rol sin asignaciones o datos de rol inconsistentes. Proteger por tipo/sistema, no por etiqueta. |
| Server Action de preferencias de venta | **NO VERIFICABLE como defecto** | El informe cita uso de `getAuthUser()` sin `configuracion:set`; no revisé el archivo completo en esta ejecución para determinar si existe otra comprobación antes de escribir. La autenticación sola no acredita autorización de escritura. Confirmar la acción y sus llamadas antes de clasificar. |

### Sucursales y autorización

- `verifyUserBranch.ts` filtra sucursal por tenant, `EstaEliminado: false` y `EstaActiva: true`; es una protección más estricta que los caches de `getAuthUser.ts`.
- `sucursales/[id]/route.ts` contiene comprobaciones de cajas activas antes de desactivar/eliminar; la ruta alternativa `DELETE /api/sucursales?Id=` debe compararse con ella. En esta lectura no inspeccioné completamente todos los guards para confirmar bypass.
- La lista de sucursales filtra inactivas/eliminadas en lecturas (`sucursales/route.ts:61–105`), pero eso no basta para validar encabezados enviados directamente a APIs.
- El acceso administrativo se calcula por tipo de perfil; aun así, la rama de administrador usa `getCachedBranchInTenant()` y hereda la falta del filtro `EstaActiva`.
- La revisión del permiso de caja debe mantenerse separada del aislamiento de sucursal: poder usar `caja:set` no debe autorizar una sucursal inactiva.

**Corrección recomendada:** unificar la comprobación de sucursal en helper tenant-aware que exija activa y no eliminada, invalidar cache al cambiar estado/asignaciones y llamar ese helper desde toda ruta que acepte sucursal. Comparar ambos endpoints DELETE y garantizar que comparten guard de caja abierta.

### Superposición con SPEC-VENT-001

- **Tareas 6–8** cubren búsqueda de caja por tenant/sucursal, resolución de sucursal y migración de rutas de caja/cobros/pagos/NC/ND/gastos. Evitar implementar helpers paralelos.
- `proveedores/cta-cte/route.ts` aparece expresamente en tarea 7 para sustituir la sesión Supabase ad hoc por contexto autenticado y helper de caja. Esa tarea **no basta por sí sola** para validar `proveedorId` del payload; añadir ese requisito en su aceptación.
- Los IDOR de `clienteId`, tarjeta/cheque y `UsuarioId` de notificaciones no quedan resueltos por las tareas 6–8 salvo que se agreguen explícitamente.
- Revocación de permisos, roles privilegiados, invalidación de sesiones/cachés y estado activo de sucursales parecen correcciones adicionales, no parte del helper de caja.

### Pruebas existentes y brechas

Encontré suites para pertenencia general (`src/lib/tenant/pertenencia.test.ts`), invalidación de cache (`src/lib/auth/getAuthUser.test.ts`) y cálculo de permisos (`updateUserPermissions.test.ts`). Esos tests cubren helpers, pero no prueban los recorridos financieros o de autorización aquí auditados. No ejecuté ninguna suite.

Casos negativos recomendados:

1. Pago proveedor con `proveedorId` de tenant distinto: debe rechazar sin comprobante, movimiento ni caja modificada.
2. Cobro con `clienteId` ajeno y `formaPago.clienteId` diferente del cliente validado.
3. Venta con `tarjetaId`/`chequeId` ajeno: rollback total.
4. Crear notificación con `UsuarioId` de otro tenant: rechazar o convertir en global solo si explícitamente autorizado.
5. Revocar permiso y llamar con JWT previo con permiso: comprobar comportamiento/ventana definida.
6. Bloquear/eliminar usuario con cache poblada; comprobar denegación tras la invalidación prevista.
7. Cambio de rol que agrega y revoca permisos, incluido error en actualización Supabase.
8. Cambiar contraseña propia sin `empleados:set`; cambio de contraseña de tercero sin permiso.
9. Editar usuario privilegiado con `rolId: null`, rol empleado y múltiples perfiles.
10. Eliminar rol de tipo administrativo con nombre alterado, asignado y no asignado.
11. Header de sucursal inactiva, eliminada, ajena y asignada a usuario; cubrir administrador y empleado.
12. Comparar `DELETE /api/sucursales?Id=` con `DELETE /api/sucursales/[id]` con caja abierta.

### Prioridad

1. **Alta inmediata:** referencias cross-tenant en pagos, formas de pago y notificaciones; recalcular autorización ante revocación para permisos sensibles.
2. **Alta:** corregir `rolId: null` y proteger roles por tipo; permitir cambio de contraseña propio sin permiso administrativo para empleados.
3. **Media-alta:** invalidar/actualizar caches de bloqueo, rol y sucursal; decidir ventana máxima de revocación y documentarla.
4. **Media:** unificar validación de sucursal activa y guard de eliminación entre rutas.

**Limitaciones:** revisión estática de los archivos señalados y helpers encontrados. No inspeccioné todas las migraciones SQL, no confirmé constraints compuestas ocultas fuera del esquema revisado y no ejecuté pruebas. En los casos clasificados como parciales/no verificables, falta el recorrido completo o una prueba negativa antes de afirmar vulnerabilidad explotable.

---

## Anexo D — Informe original

## AUD-COR-02B — Integridad de precios, NC, compras y productos

**Alcance:** revisión estática de los archivos indicados. No ejecuté pruebas ni accedí a servicios operativos. Donde no pude seguir el flujo completo hasta la interfaz, migraciones o consulta acumulada, lo indico como limitación y no como defecto confirmado.

### 1. Actualización masiva de precios — COR-BUG-05

La ruta define la semántica de los ajustes: para `objetivo: costo`, ajusta el costo y recalcula precios conservando margen; para `todas_las_listas` o `lista_especifica`, ajusta el porcentaje de ganancia y calcula de nuevo el precio. Por lo tanto, **no es correcto afirmar que los ajustes sobre listas necesariamente deban operar sobre `PrecioFinal`**: eso depende de lo que la interfaz promete.

| Subhallazgo | Estado | Evidencia y resultado |
|---|---|---|
| `ceil_99` en valores intermedios | **CONFIRMADO POR CÓDIGO** | `actualizar-masivo/route.ts:55–62`: para `1299.10`, `base = 12`, el valor ya no termina en `.99` y devuelve `(12+1)*100-1 = 1299`. Es menor que el precio original. Resultado esperado de “siguiente precio terminado en 99” sería `$1399`. Corregir la función y cubrir valores exactos y fronterizos. |
| Porcentaje sobre listas | **PARCIALMENTE CONFIRMADO** | `:206–232` aplica `incremento_porcentaje` sobre `PorcentajeGanancia`, no sobre `PrecioFinal`. Si el costo es `$100` y el margen 30%, el precio es `$130`; +10% resulta en margen 33% y precio `$133`, no `$143`. Si el control de UI dice “aumentar precio 10%”, sería error; si dice ajustar margen 10%, es deliberado. Falta contrastar etiqueta/instrucción de la interfaz. |
| Importe fijo sobre listas | **PARCIALMENTE CONFIRMADO** | Misma sección: +$50 sobre margen 30 produce margen 80 y precio `$180` con costo `$100`, en vez de precio `$180` por coincidencia numérica en este ejemplo; con costo `$200`, margen 30% (precio `$260`) pasa a margen 80% (precio `$360`), no `$310`. La semántica documentada del schema describe importe fijo sobre una base, pero la ruta usa el margen como base. Debe alinearse UI, schema y función. |
| Costo cero | **CONFIRMADO POR CÓDIGO, impacto depende del estado del dato** | En objetivos de listas, el nuevo precio es `precioCosto * (1 + margen/100)` (`:222–223`). Si costo es cero, cualquier precio recalculado pasa a `$0`, aunque `PrecioFinal` anterior fuera positivo. El sistema debe decidir si costo cero significa gratuito/desconocido y evitar sobrescribir precios en ese caso sin confirmación. |
| Coherencia `PrecioFinal`/margen | **PARCIALMENTE CONFIRMADO** | Objetivo listas recalcula precio desde costo y margen (`:222–232`). Objetivo costo redondea precio, pero conserva el mismo porcentaje (`:187–199`); al aplicar redondeo como `ceil_99`, el margen efectivo ya no necesariamente coincide con el porcentaje persistido. Definir si el margen representa objetivo o margen real calculado. |
| Concurrencia con edición de producto/listas | **RIESGO PENDIENTE DE PRUEBA** | La ruta lee productos/listas antes de la transacción (`:105–141`), calcula en memoria y luego actualiza por IDs dentro de una transacción (`:253–260`). Una edición concurrente puede ser sobrescrita con valores calculados sobre una lectura anterior. El control de tenant está en la lectura de artículos, pero las escrituras de `PrecioLista` son por ID solamente. Usar actualización condicional/versionado o recalcular dentro de una transacción tenant-aware, tras definir la invariante. |
| Costo y compra | **PARCIALMENTE CONFIRMADO** | `crearCompra.ts:200–232` actualiza siempre costo y, si vienen precios de lista en el body, los persiste; si no, recalcula desde márgenes actuales. No se ve uso de `ActualizaCostoDesdeCompra` ni `ModificaPrecioVentaDesdeCompra` en ese tramo. La bandera ignorada es un problema solo si la interfaz/configuración promete respetarla; hace falta verificar defaults y contrato de compra. |

**Prioridad:** alta para `ceil_99` y el riesgo de costo cero; media-alta para semántica de incremento y actualización concurrente. El componente y hook de la interfaz no fueron inspeccionados, así que no cierro si el lenguaje visible ya define “margen” o “precio”.

### 2. Notas de crédito — COR-BUG-04

`notaCredito.ts:40–126` agrupa importes/cantidades ya acreditadas por `articuloId` y distribuye el acumulado entre renglones en orden. Rechaza que el mismo `detalleId` se repita en una solicitud (`:75–78`) y comprueba que la cantidad pedida no supere la disponibilidad calculada (`:79–88`).

- **Dos líneas del mismo artículo a precios distintos:** **PARCIALMENTE CONFIRMADO.** El algoritmo puede asignar acreditaciones anteriores a la primera línea coincidente aunque la NC original correspondiera a otra línea; eso puede alterar la disponibilidad económica por línea. Para afirmar sobreacreditación total hay que validar cómo `notaCredito.db.ts` obtiene `acreditado` y qué límites adicionales aplica.
- **Varias NC parciales y descuento general:** **NO VERIFICABLE** en los fragmentos revisados. La función prorratea descuento de factura por subtotal de cada NC (`:104–109`), pero no vi un tope global acumulado contra total neto previamente acreditado. No concluir que supera la factura sin revisar el DB/service completo.
- **Factura parcialmente cobrada:** no determina por sí sola el máximo de NC; falta revisar imputación de NC y cobros posteriores. Puede generar saldo a favor/devolución, pero no se confirmó la política aquí.
- **Concurrencia de NC:** **RIESGO PENDIENTE DE PRUEBA.** El cálculo de disponibilidad no basta si dos NC concurrentes leen el mismo saldo; falta comprobar si lectura y creación se serializan en la misma transacción o hay restricción para impedir exceso.
- **Devolución de mercadería ya acreditada:** no confirmado si hay vínculo que impida acreditar dos veces o si una devolución revierte la NC.
- **IVA distinto de 21%/10,5%:** no verifiqué persistencia/reportes en esta pasada. Requiere seguir alícuota de detalle y tributos en la ruta/service; queda **NO VERIFICABLE**, no confirmado como defecto.

**Corrección mínima:** conservar `DetalleComprobanteId` de origen y calcular cantidades/importes pendientes por línea, además de un tope global contra el saldo acreditable de la factura. Aplicar control concurrente en el mismo límite transaccional. Prioridad alta antes de usar NC parciales como corrección habitual del Marketplace.

### 3. Compras y configuración — COR-BUG-06

**PARCIALMENTE CONFIRMADO.** En `crearCompra.ts:62–65` se lee configuración y se descarta con `void configuracion`. En `:200–232`, el costo se actualiza siempre y la lista se actualiza desde el payload si `preciosListaActualizados` tiene elementos; solo en ausencia de datos usa el margen almacenado.

Esto permite que el resultado dependa de lo que envíe la interfaz, no de las banderas de configuración citadas. Aun así, sin el formulario y schema completos no puedo determinar si la elección es una excepción intencional por compra o si contradice controles visibles.

- Compra que no debería actualizar costo: actualmente el servicio lo actualiza en el tramo inspeccionado.
- Compra que actualiza costo y mantiene precio: si no envía precios, fallback recalcula el precio; por tanto, no mantiene necesariamente precio absoluto.
- Compra que actualiza ambos: acepta precios/márgenes enviados y los escribe.
- Presentaciones parciales: no vi factor de conversión aplicado en este servicio; es dependencia de recepción de proveedor y unidades de compra.
- Anulación/reversión de compra: no verificada en el alcance leído; modificar costo y precio histórico hace que revertir sea delicado.

**Corrección:** definir una única política por compra/configuración y no aceptar márgenes/precios del cliente sin validación o recálculo en servidor. No reescribir costos históricos al anular; generar movimientos/reversión explícitos. Prioridad media-alta.

### 4. Productos, stock, Storage y eliminaciones

| ID | Estado | Evidencia y evaluación |
|---|---|---|
| **COR-BUG-15a — Stock absoluto desde formulario** | **CONFIRMADO POR CÓDIGO** | `productos/route.ts:760–790` hace upsert con `Stock: validarProducto.Stock` absoluto. Si el formulario envía un valor leído antes de una venta, puede restaurar stock viejo y anular el decremento ocurrido entre lectura y escritura. Precondición: edición con campo Stock presente. Mantener edición como ajuste explícito con movimiento/auditoría o usar delta; no mezclar con edición de descripción. |
| **COR-BUG-15b — PromocionesCantidad** | **PARCIALMENTE CONFIRMADO** | GET mapea promociones (`productos/route.ts:285–290`); PATCH elimina y recrea cuando el campo está presente (`:595–610`). No confirmé el mapper del formulario/schema ni si se pierden campos como ID, tenant o vigencia. Es reemplazo completo deliberado si el contrato es lista completa; verificar casos `undefined` vs `[]` para distinguir “sin cambios” de “borrar todas”. |
| **COR-BUG-15c — Borrado de imagen de producto antes del commit** | **NO VERIFICABLE en esta pasada** | El informe cita orden en ruta de productos, pero no inspeccioné el tramo preciso de Storage para actualización/borrado. Debe verificarse si la imagen antigua se borra antes de que la transacción confirme; solo entonces se confirma pérdida si falla DB. |
| **COR-BUG-15d — Foto de empleado** | **CONFIRMADO POR CÓDIGO** | `empleados/route.ts:1587–1610` borra foto de Storage antes de `ejecutarBorradoFisico()` y transacción. Si la transacción falla por FK y devuelve error, la foto ya se perdió. Mover borrado después del commit; conservar la URL si falla la DB. |
| **COR-BUG-15e — Orden al borrar tenant** | **PARCIALMENTE CONFIRMADO** | `admin/tenants/route.ts:547–552` borra `articulo` antes de `precioLista`, lo que parece orden inverso respecto de la relación PrecioLista→Articulo. La transacción asegura rollback completo si una FK falla, no elimina parcialmente la base; pero el proceso de borrado puede fallar siempre ante datos relacionados. No confirmé el conjunto de modelos/migraciones ni omisiones reclamadas. Completar inventario de FKs desde schema/migraciones antes de modificar orden. |

### Pruebas necesarias y coordinación

No ejecuté tests. Las suites citadas para NC requieren casos de mismo SKU en líneas a precios distintos, NC sucesivas, descuento, concurrencia y tope global. Para precios masivos: `ceil_99` en límites como 1299.00/1299.10/1299.99/1300; costo cero; importe fijo/porcentual contra las etiquetas reales de UI; y edición concurrente de producto. Para compras: matriz de flags, compra sin actualización de costo, costo sí/precio no, actualización de ambos y valores de lista manipulados.

**Superposición con SPEC-VENT-001:** `crearCompra.ts` comparte el servicio en evolución y su tarea 5 ya define tests de costo/precio enviados y fallback; coordinar cualquier cambio ahí. Las tareas 6–8 son caja y no cubren precios ni eliminaciones. No encontré en lo revisado una tarea aprobada que resuelva `ceil_99`, stock absoluto desde formulario, borrado de Storage previo al commit o orden de borrado de tenant.

### Limitaciones

No inspeccioné el frontend ni `SPEC-PREC-001` completo; tampoco recorrí todos los modelos/migraciones SQL ni las rutas NC/ND completas. Por eso la semántica comercial de ajustes masivos, tratamiento de IVA no estándar, constraints de NC y borrado de imagen de producto quedan pendientes de verificación. No es evidencia de ausencia de funcionalidad.

---

## Anexo E — Informe original

## AUD-COR-02C — Integridad financiera, caja, cobros y gastos

**Referencia revisada:** `HEAD c1044f10`. Análisis estático; no ejecuté pruebas ni accedí a servicios o bases de datos.

### Resumen

Se confirma que el cobro de facturas pendientes hace la lectura del estado antes de la transacción y no vuelve a condicionarla al escribir. Dos solicitudes concurrentes podrían crear dos recibos/movimientos y actualizar la misma factura. Es un **riesgo por código**, no un incidente reproducido.

También se confirma que el POST de apertura de caja consulta si existe una caja abierta y luego crea otra sin transacción o restricción visible que haga atómica esa decisión. En gastos, POST agrupa escrituras en transacción, pero PUT/DELETE necesitan evaluación específica antes de afirmar corrupción o doble descuento: si las mutaciones asociadas están dentro de la misma transacción, un error SQL posterior debería revertirlas.

En cuenta corriente, las rutas actuales presentan límites y signos que no coinciden plenamente con las reglas aprobadas en `SPEC-CTA-001`. La propia spec señala como pendiente unificar saldo, vencimientos e imputaciones; no asumir que las reglas nuevas ya están implementadas.

### COR-BUG-07 — Integridad de cobros

| Subhallazgo | Estado | Evidencia y conclusión |
|---|---|---|
| Doble confirmación de factura pendiente | **RIESGO PENDIENTE DE PRUEBA** | `cobros/[id]/route.ts:85–118` lee factura y verifica `Estado === PENDIENTE` antes de `$transaction` (`:196+`). No encontré en el fragmento una transición condicional de estado dentro de la transacción que permita a una sola solicitud ganar. Ambas pueden pasar la lectura y escribir formas de pago/movimientos. Se necesita actualizar estado con condición `PENDIENTE` y comprobar filas afectadas, o mecanismo equivalente. |
| Duplicación de pagos/movimientos | **RIESGO PENDIENTE DE PRUEBA** | En el callback se crean filas `FormaPago` y `Movimiento` y se actualizan totales de caja. No vi clave idempotente ni unicidad que vincule un único cobro al comprobante pendiente. Una transacción garantiza atomicidad de cada solicitud, no exclusión entre solicitudes. |
| Cambio de cliente | **PARCIALMENTE CONFIRMADO** | Se valida que `nuevoClienteId` pertenezca al tenant (`:151–168`) y solo se cambia desde Consumidor Final (`:198–208`). El cambio de cliente y la validación de crédito ocurren fuera de la transacción; falta una condición sobre el valor actual al actualizar, por lo que dos solicitudes concurrentes podrían competir. |
| Cambio de tipo de comprobante | **PARCIALMENTE CONFIRMADO** | El schema limita tipos permitidos; luego `:211–217` cambia el tipo dentro de la transacción. No vi restricción de estado/tipo en la escritura para impedir que una solicitud concurrente trabaje con un comprobante que ya cambió. |
| Límite de cuenta corriente | **CONFIRMADO POR CÓDIGO como validación incompleta** | `:173–194` compara cada componente de pago `CUENTA_CORRIENTE` con `MontoMaximoCtaCte` directamente, no con crédito disponible menos deuda previa. Si la deuda acumulada es $90.000, el límite $100.000 y el nuevo tramo es $20.000, lo puede aceptar aunque exceda el disponible en $10.000. La spec CTA describe la necesidad de considerar saldo y deuda vencida. |
| Mapeo `clienteId` en GET de cobros | **CONFIRMADO POR CÓDIGO** | `cobros/route.ts` mapea `clienteId` desde `factura.Id`, identificador de la relación factura, no desde `factura.ClienteId`. Puede exponer un ID incorrecto al frontend cuando esos IDs no coinciden. Cambiar al campo cliente y agregar test de regresión. |
| Reintento HTTP tras respuesta incierta | **RIESGO PENDIENTE DE PRUEBA** | No hay idempotencia visible en este endpoint. Si el servidor confirma y la respuesta se pierde, reintentar puede duplicar el cobro si la factura aún se observa pendiente. |

**Prioridad alta:** cobro duplicado y validación de crédito. La validación de tenant del nuevo cliente está presente; no confundir ese control con la falta de concurrencia.

### COR-BUG-08 — Integridad de caja

| Subhallazgo | Estado | Evidencia y conclusión |
|---|---|---|
| Apertura concurrente | **RIESGO PENDIENTE DE PRUEBA** | `caja/route.ts:740–827` busca caja abierta por tenant/sucursal y luego crea una caja en operación separada. Sin restricción única parcial visible ni creación atómica, dos aperturas simultáneas pueden pasar el guard. |
| Cierre concurrente | **RIESGO PENDIENTE DE PRUEBA** | `:909–960` lee caja abierta, cuenta pendientes y luego actualiza. No vi update condicional `FechaCierre: null`; dos cierres podrían pasar la lectura. Verificar el efecto práctico con transacciones concurrentes. |
| Escrituras mientras se cierra | **RIESGO PENDIENTE DE PRUEBA** | Cobros y operaciones financieras deben confirmar que la caja sigue abierta al mutar. Una lectura previa no evita una carrera con cierre concurrente. Falta demostrar si una escritura puede entrar después del cierre según cada endpoint. |
| Pendientes de otra sucursal bloquean cierre | **CONFIRMADO POR CÓDIGO; YA PLANIFICADO** | El conteo de facturas pendientes en `caja/route.ts:928–938` filtra `TenantId`, tipo y estado, pero no `SucursalId`. La tarea de caja compartida `SPEC-CAJA-001` contempla filtrar el cierre por sucursal. |
| Totales frente a detalle | **PARCIALMENTE CONFIRMADO** | Las rutas actualizan acumuladores de `Caja` y filas `DetalleCaja`; la lectura no prueba una constraint única por caja/medio que impida duplicación bajo concurrencia. La divergencia debe comprobarse junto con las carreras de actualización. |
| Caja de otra sucursal | **YA CONTEMPLADO en trabajo pendiente** | `SPEC-VENT-001`, tarea 6, prevé helper con `tenantId`, `usuarioId` y `sucursalId`; tareas 7–8 extienden el helper a cobros/pagos/NC/ND/gastos. La búsqueda por sucursal de cobros ya aparece en la ruta revisada, pero no todas las rutas del núcleo necesariamente están migradas. |
| Persona_Empleado en respuesta | **NO VERIFICABLE como defecto** | El endpoint incluye la relación de empleado para mostrar apertura/cierre. No identifiqué en esta pasada una inconsistencia funcional concreta de mapeo; requeriría contrastar el tipo de relación y el frontend que consume la respuesta. |

**Invariante recomendada:** una caja abierta por sucursal; todo movimiento financiero se escribe solo si esa caja sigue abierta y dentro de la misma unidad transaccional. Implementarla requiere coordinar Tareas 6–9 y decidir cómo representar cajas sin sucursal heredadas.

### COR-BUG-09 — Gastos

- **POST — PARCIALMENTE CONFIRMADO:** el tramo revisado agrupa creación de gasto, movimiento de caja, detalle y actualización de totales dentro de `$transaction`. Esto protege frente a rollback de una escritura posterior dentro de la misma transacción. Antes de aprobar, falta confirmar que todas esas mutaciones comparten el mismo `tx`.
- **PUT — NO VERIFICABLE:** no tengo evidencia suficiente del callback completo para afirmar cómo revierte diferencias de importe/medio, o si ajusta fila `DetalleCaja` correctamente.
- **DELETE — PARCIALMENTE CONFIRMADO:** para la hipótesis de doble descuento, el fallo de un `DELETE` posterior **no** implicaría por sí solo doble descuento si decrementos y eliminación están en la misma transacción: el rollback revertiría el conjunto. El informe inicial sobredimensiona esa causalidad sin demostrar límites transaccionales distintos.
- **Dos DELETE simultáneos — RIESGO PENDIENTE DE PRUEBA:** ambos podrían leer gasto activo y descontar caja antes de que una eliminación condicional falle, pero si todas las escrituras pertenecen a la misma transacción y una operación afecta cero filas/lanza error, el rollback debería impedir el doble efecto. Falta verificar si el delete usa estado condicional y si se comprueban filas afectadas.
- **Caja abierta al escribir — NO VERIFICABLE:** tarea 8 de SPEC-VENT-001 exige el helper de caja para gastos y sucursal. Falta confirmar que el cambio no deje una ventana entre lectura de caja y escritura.
- **Permisos/sucursal — PARCIALMENTE CONFIRMADO:** el permiso de caja se exige; el alcance por sucursal depende de `sucursalId` y helper, parte del trabajo pendiente de tareas 6–8.

No declarar “desincronización total de DetalleCaja” sin comparar el callback completo, especialmente las ramas al cambiar medio de pago y al borrar.

### COR-BUG-10 — Cuenta corriente

| Caso | Estado y evidencia |
|---|---|
| Signo de NC y saldo | **YA CONTEMPLADO, implementación pendiente:** `SPEC-CTA-001` identifica el saldo unificado como deuda menos pagos y plantea imputación de NC/devoluciones al origen. `clientes/route.ts` y resumen diario implementan agregaciones propias; la spec reconoce divergencias y pide consolidarlas. |
| Límite de crédito acumulado | **PARCIALMENTE CONFIRMADO:** cobros valida el tramo contra el límite nominal, no el saldo disponible. El control debe considerar deuda previa y reglas de crédito antes de aceptar un nuevo saldo a plazo. |
| `ActivarCtaCte` y Consumidor Final | **PARCIALMENTE CONFIRMADO:** cobros verifica `ActivarCtaCte` cuando se usa `CUENTA_CORRIENTE`, pero no es una validación uniforme del alta de deuda en todos los caminos. `SPEC-CTA-001` distingue autorización para comprar a plazo de la existencia de saldo, y excluye al Consumidor Final genérico de cuenta corriente. Aplicar esa regla centralmente en `crearVenta`/servicios, no inferir que cualquier saldo requiere cuenta habilitada. |
| Pago parcial | **Parcial:** los cobros de factura requieren que las formas de pago sumen el total (`cobros/[id]/route.ts`), por lo que ese endpoint no acepta pago parcial. Puede existir pago parcial por cuenta corriente en otra ruta; no confirmé aquí el flujo completo. |
| Pago superior a deuda | **NO VERIFICABLE como regla general:** falta política de saldo a favor/imputación excedente aplicada uniformemente. |
| Medios eliminados/anulados | **NO VERIFICABLE:** se requiere revisar todos los filtros de `FormaPago.EstaEliminado` y comprobante activo en cada cálculo. |
| Usar `CUENTA_CORRIENTE` para pagar deuda | **PARCIALMENTE CONFIRMADO:** los specs y códigos distinguen saldo de crédito; el endpoint de cobro permite tipos 1–5 y crea movimiento. Validar que el medio CC no genere un ciclo de deuda que no amortice saldo. |
| `Movimiento.SucursalId` | **PARCIALMENTE CONFIRMADO:** cobro diferido asigna sucursal de la caja si existe (`cobros/[id]/route.ts`, creación de movimiento). Flujos antiguos de CC fueron señalados en revisión previa; la tarea 7 define su migración. |
| Anulación/reversión | **NO VERIFICABLE:** no inspeccioné todos los endpoints de reversión ni su vínculo con recibos originales. |

### Escenarios y pruebas necesarias

1. **Dos cajeros cobran la misma factura:** posible carrera. Prueba concurrente; exigir una sola transición y un solo conjunto de movimientos.
2. **Venta y cierre simultáneos:** riesgo pendiente. La venta debe fallar o quedar asignada antes del cierre según regla explícita, nunca registrarse en caja ya cerrada.
3. **Dos aperturas simultáneas:** riesgo pendiente; una sola apertura por sucursal.
4. **Dos DELETE del mismo gasto:** no afirmar doble descuento sin probar. Verificar actualización condicional y rollback de caja/detalle.
5. **Editar importe/medio:** comparar estado inicial/final de gasto, movimientos, total de caja y `DetalleCaja` dentro de una transacción.
6. **NC sobre deuda parcialmente pagada:** contrastar el saldo resultante y aplicación al comprobante origen con CTA-3.
7. **Límite acumulado:** deuda previa + nuevo plazo no debe exceder crédito disponible según política aprobada.
8. **Pago superior a deuda:** confirmar si excedente queda a favor, se rechaza o se devuelve; probar cada decisión.
9. **CC deshabilitada:** impedir nueva venta a plazo, sin ocultar saldo histórico ya existente.
10. **Otra sucursal:** movimientos y cobros no pueden contabilizarse en una caja distinta; tareas 6–8 cubren el helper.
11. **Fallo después de mutar caja:** provocar error dentro de transacción y comprobar rollback íntegro.
12. **Reintento HTTP:** misma clave de operación debe producir un resultado, no dos recibos/movimientos.

### Coordinación y orden sugerido

- **SPEC-VENT-001 Tareas 6–8:** helper de caja en ventas, compras, cobros, pagos, NC/ND y gastos. Ampliar aceptación para que la caja siga abierta al momento de escribir y que el movimiento lleve sucursal correcta.
- **SPEC-VENT-001 Tarea 9 / SPEC-CAJA-001:** filtro de pendientes al cerrar por sucursal.
- **SPEC-CTA-001:** unificar saldo, signo de NC, imputación, vencimiento y deuda vencida. No replicar arreglos aislados en `/api/clientes` y resumen diario.
- **Independiente:** idempotencia/actualización condicional de cobro; concurrencia de apertura/cierre; corrección del `clienteId` en GET; política de pagos parciales/excedentes.
- **Migraciones:** no recomendar índices únicos hasta definir si puede haber caja abierta sin sucursal y cómo migrar/aislar esas filas. La revisión estática no validó constraints SQL históricas.

### Limitaciones

No inspeccioné en esta respuesta cada línea de PUT/DELETE de gastos ni todos los cálculos de cuenta corriente; esos subhallazgos quedan parciales o no verificables. Las carreras son inferencias del orden de lectura/escritura, no fallas reproducidas. Los tests existentes son principalmente pruebas de ruta con mocks; no ejecuté ninguna prueba ni confirmé comportamiento real de PostgreSQL bajo concurrencia.
