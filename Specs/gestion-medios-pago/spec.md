# SPEC-PAGO-001 — Gestión de medios, plataformas y canales de pago

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-PAGO-001` *(núcleo transversal)* |
| **Versión** | `0.4.2` |
| **Estado** | ✅ **APROBADA** por Albano el 10/12/2026 (0.4.1); [plan](plan.md) y [tareas](task.md) aprobados el 23/12/2026; 🟢 implementada y cerrada (24/12/2026) |
| **Fecha** | 2026-12-10 |
| **Clasificación** | Núcleo general de PuntoX; disponible sin dependencia de `Tenant.Tipo` ni del Portal de Proveedores |
| **Ubicación** | `Specs/gestion-medios-pago/`; carpeta independiente del núcleo, conforme al nombre kebab-case del repositorio |
| **Índices** | ID verificado y registrado una sola vez en `Specs/README.md`; la spec vive en carpeta independiente del núcleo. También se enlaza desde el mapa de dependencias de Portal sin ser funcionalidad exclusiva del Portal. |
| **Relacionadas** | SPEC-CAJA-001 v2.1.3, SPEC-CAJA-002 v1.3.0, SPEC-CTA-001, SPEC-VENT-001, SPEC-COR-001, SPEC-FISC-003/004/005 y futuras especificaciones de Tesorería y Analíticas |

## Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 0.1.0 | 2026-12-10 | Primer borrador integral. Parte de PAGO-DESIGN-01, incorpora la simplificación y reutilización incremental de su aclaración, y contrasta únicamente los contratos de código pertinentes. No implementa ni registra cambios en otras specs o índices. |
| 0.2.0 | 2026-12-10 | Consolidación funcional (`PAGO-CIERRE-01`): aprueba y aplica PAGO-P01…P07, amplía la matriz de evolución y retiro, precisa indicadores y coordinación CAJA/FISC, asigna la corrección preventiva de datos sensibles, incorpora trazabilidad de hallazgos y criterios de aceptación ampliados. Lista para revisión cruzada; no implementada y sin plan/task. |
| 0.3.0 | 2026-12-10 | CONSOLIDACION-FINAL-01: formaliza subtipo crédito/débito obligatorio por cada nuevo pago con Tarjeta, `TarjetaId` opcional y pago funcional sin catálogo; asigna SEC-TARJETA-01 como P0 al backlog de Seguridad; especifica ownership concreto CTA/Analytics de hallazgos; alinea defaults y riesgos legacy con CAJA T05/T05C. Conserva PAGO-D01…D09 y PAGO-P01…P07. |
| 0.4.0 | 2026-12-10 | **Decisión de Albano:** `SUPERADMIN` tiene el mismo acceso que `ADMINISTRADOR`, igual que en caja (SPEC-CAJA-001 2.2.0). |
| 0.4.1 | 2026-12-10 | **Decisión de Albano al aprobar el plan de caja:** la normalización de preferencias de medio de pago (ex SPEC-CAJA-001 T05C) pasa a esta spec; su plan la incluye como tarea propia. Sin cambio de reglas. |
| 0.4.2 | 2026-12-23 | Se escriben el plan y las tareas, aprobados por Albano el mismo día. **Sin cambio de reglas ni de decisiones.** Lo que la spec describe como futuro en Caja, Cuenta Corriente e integridad fiscal ya está implementado: el contraste con el código actual está en el plan §2. |

## 1. Resumen ejecutivo

Esta especificación define una evolución incremental para registrar y clasificar pagos en PuntoX. Conserva los identificadores de `TIPO_PAGO`, `FormaPago` como identidad e importe de cada línea y las relaciones existentes. Permite configurar disponibilidad de medios por comercio, distinguir débito y crédito sobre el medio Tarjeta, asociar opcionalmente plataformas manuales y admitir varias líneas del mismo medio.

La operación habitual seguirá requiriendo sólo importe y medio; la plataforma podrá seleccionarse cuando corresponda. Los medios habilitados se configuran una vez por comercio y cada operación aplica sus propias reglas de elegibilidad. Se conservan únicamente los defaults existentes de venta y compra. La decisión aprobada sobre canales se conserva como capacidad conceptual, pero no crea ahora un catálogo ni obliga a mostrar un tercer campo. No se implementan integraciones externas, confirmación automática, acreditaciones ni Tesorería.

La regla financiera central es que medio, plataforma y canal describen una línea existente: no crean otro ingreso o egreso. Ventas, cobranzas, crédito, pagos, egresos, efectivo físico y rentabilidad siguen siendo medidas distintas.

## 2. Problema actual y evidencia

PuntoX ya almacena medios e importes por línea, detalles de tarjeta, cheques y configuración de medios predeterminados. Sin embargo, no dispone de configuración de medios habilitados por comercio ni de un catálogo semántico de plataformas. La interfaz activa impide repetir un mismo medio en un pago mixto, aunque PAGO-D05 ya aprobó varias líneas del mismo tipo. La persistencia de tarjeta exige aclarar su subtipo y seguridad.

La verificación de este borrador fue acotada a código y documentación relacionados con pagos; no consultó bases de datos. Se usó la matriz AUD-PAGO-01 ya incorporada en CAJA-PLAN-02 y en `Specs/portal-proveedores/caja-compartida/plan.md`. No se encontró un archivo autónomo de AUD-PAGO-01 entre los adjuntos actuales; no se repitió la auditoría general.

| Evidencia observada | Consecuencia para esta spec |
|---|---|
| `src/lib/constants/comprobantes.ts` define `TIPO_PAGO` con Efectivo=1, Tarjeta=2, Cheque=3, Cuenta Corriente=4 y Transferencia=5. | Mantener esos cinco identificadores y sus significados; no crear IDs canónicos nuevos para débito, crédito, plataforma o canal. |
| `FormaPago` tiene `Id`, `TenantId`, `TipoPago`, `Monto`, y referencias opcionales a comprobante o gasto. | Conservar `FormaPago.Id` como identidad de línea e importe; no crear un segundo ledger. |
| `FormaPago_Tarjeta` relaciona la línea con `Tarjeta` y contiene `NumeroTarjeta`, `CuponPago` y `CantidadCuotas`, actualmente no nulos en Prisma. `src/lib/services/comprobantes.ts` admite esos valores opcionalmente en el payload y persiste cadenas vacías o una cuota por defecto. | Reutilizar la relación; definir detalles opcionales sin mostrar valores sensibles. El diseño físico deberá reconciliar nullabilidad y compatibilidad histórica. |
| `Tarjeta` es un catálogo por tenant con `Descripcion` y baja lógica. `/api/tarjetas` sólo expone un GET filtrado por tenant y activos; no se halló una gestión completa por esa ruta. | Reutilizar el catálogo; determinar después si su descripción representa marca u otra etiqueta antes de asignarle una semántica más estrecha. |
| No se encontraron modelos `MedioPago`, `PlataformaPago` o `CanalPago` en `prisma/schema.prisma`. | No introducir un modelo paralelo de medios. Un catálogo manual de plataformas es la única estructura nueva justificada por este alcance; su persistencia se definirá en el plan técnico. |
| `ConfiguracionCaja.tsx` muestra preferencias de medios predeterminados de venta y compra, pero no una lista de medios habilitados. | Ampliar la configuración general existente para una disponibilidad única por tenant; no crear una sección administrativa paralela. |
| `VentaFooter`, `CompraFooter`, `CobrarModal` y `GastosView` son consumidores conectados. Sus selectores/filtros rechazan repetir un `tipoPago`. Los servicios crean un `FormaPago` por elemento recibido. | Aceptar líneas repetidas en la experiencia y validar cada línea sin colapsarlas en el cliente. |
| `PaymentModal.tsx` y su test existen, pero no se encontró un consumidor de producción. | Tratarlo como candidato a retiro; evaluar la extracción de su patrón visual sin reutilizar su lógica defectuosa como flujo activo. |
| `ConfiguracionCaja.tsx` y los footers usan Efectivo=1 como fallback operativo. `/api/configuracion` expone 0 como legado para preferencias, mientras `/api/admin/configuracion/preferencias-venta` documenta otra codificación (0=efectivo, 1=débito, 2=crédito, 3=QR). El alta de perfil crea defaults 0. | No interpretar ni migrar defaults hasta reconciliar contratos. La reconciliación es de esta spec desde 0.4.1 (ex SPEC-CAJA-001 T05C); CAJA-001 T05 sólo conserva el fallback vigente. |
| `calcularGananciaVentasCaja()` calcula ingreso comercial menos costos de documentos asociados a movimientos, incluyendo NC/ND conforme a su semántica. `GraficaPagos` está conectado a Analíticas. | Mantener margen/rentabilidad fuera de flujo de fondos y coordinar cambios de indicadores con Analíticas. |

## 3. Objetivos

- Configurar qué medios canónicos puede usar cada comercio, conservando pagos históricos.
- Mantener el registro habitual compacto y permitir detalles sólo cuando aporten información útil.
- Representar débito/crédito como atributo de una línea Tarjeta, no como nuevos tipos canónicos de pago.
- Permitir un catálogo manual de plataformas por tenant y una asociación opcional a cada línea.
- Aceptar múltiples líneas del mismo medio, cada una con identidad, importe y detalles propios.
- Preservar la identidad y el importe de `FormaPago.Id`, además de las reglas de Caja, Cuenta Corriente y Fiscalidad.
- Definir reportes sin doble conteo ni equivalencia falsa entre ventas, cobros, fondos y rentabilidad.
- Dejar una preparación conceptual para integraciones futuras sin diseñar infraestructura que no se usará ahora.

## 4. Alcance y exclusiones

### Incluye

- Disponibilidad de los cinco medios existentes por tenant, con reglas de elegibilidad por operación.
- Preferencias de medios predeterminados ya existentes, sujetas a reconciliar su codificación y contexto.
- Ampliación funcional de la información de tarjeta mediante el catálogo y relación existentes.
- Catálogo manual, opcional y aislado por tenant para plataformas de cobro.
- Pago simple, pago mixto y repetición del mismo medio en líneas distintas.
- Registro manual de una operación que el comercio verificó por un canal externo, sin convertirlo en confirmación automática.
- Reportes por medio y plataforma, conteo de líneas/operaciones claramente separado de los importes.
- Reglas de compatibilidad histórica, seguridad, permisos e integración con Caja.

### No incluye

- Cambiar los IDs 1–5 ni crear medios canónicos separados para débito, crédito, QR u otros canales.
- Convenios, integraciones oficiales, SDK, APIs externas, credenciales, webhooks, QR dinámicos, links generados, workers, colas o reintentos externos.
- Confirmar pagos automáticamente, declarar acreditación, liquidar plataformas o conciliar bancos.
- Rediseñar Caja, su arqueo o snapshots actuales; SPEC-CAJA-001 v2.1.3 es el contrato financiero.
- Escribir desde reportes o consolidados, o generar movimientos desde una clasificación.
- Rehacer integralmente Analíticas, Tesorería, Cuenta Corriente o Fiscalidad.
- Inspeccionar datos reales de tarjeta ni ejecutar remediación de registros existentes.

## 5. Decisiones aprobadas PAGO-D01…D09

| ID | Decisión que conserva esta spec | Aplicación |
|---|---|---|
| PAGO-D01 | Reutilizar Tarjeta y relaciones; distinguir débito/crédito; etiqueta configurable (marca cuando corresponda), cuotas y cupón/referencia opcionales; no almacenar PAN completo, CVV, PIN o credenciales. | Ampliación mínima de tarjeta condicionada por tipo; no exigir datos si no aplican. |
| PAGO-D02 | Habilitar/deshabilitar medios por comercio y preservar históricos. | Una disponibilidad general por tenant para nuevas operaciones; no borrar ni invalidar pagos pasados. Cada flujo conserva elegibilidad propia. |
| PAGO-D03 | Catálogo manual de plataformas por comercio y asociación opcional por línea; sin presumir convenios o integración. | Registro manual no valida pagos externos ni disponibilidad de fondos. |
| PAGO-D04 | Canales opcionales (p. ej. QR, terminal POS o enlace) cuando haya justificación. | Capacidad conceptual; no crea ahora catálogo independiente ni campo obligatorio. |
| PAGO-D05 | Permitir varias líneas del mismo medio; no aplicar unicidad por `(ComprobanteId, TipoPago)`. | Cada línea recibe su propio `FormaPago.Id` y conserva su importe y metadatos. |
| PAGO-D06 | Separar ventas, cobranzas, crédito, egresos, efectivo y rentabilidad. | Las definiciones de §14 evitan tratar ventas como dinero recibido. |
| PAGO-D07 | Preservar Banco, CuentaBancarias, Cheque y DepositoCheques hasta Tesorería. | No borrar ni rediseñar estos modelos por falta de uso aparente. |
| PAGO-D08 | Verificar Ganancia, DetalleCaja y acumuladores; corregir reportes sin inventar históricos. | Analítica comercial no se convierte en saldo de caja. |
| PAGO-D09 | Separar defectos de integridad de evolución de pagos y coordinar Caja, CTA, Fiscalidad y Analíticas. | Cada spec mantiene ownership de su corrección; esta spec sólo fija contratos de integración. |

## 6. Terminología

| Término | Significado en esta spec |
|---|---|
| **Medio de pago** | Instrumento clasificado por `TIPO_PAGO` que registra el efecto financiero de una línea. |
| **Línea de pago** | Registro individual `FormaPago`, identificado por `FormaPago.Id`, con tenant, medio e importe; puede tener detalles relacionados. |
| **Marca/tarjeta** | Opción del catálogo `Tarjeta`; no es plataforma. Su semántica actual debe verificarse antes de rotularla específicamente como marca. |
| **Tipo de tarjeta** | Crédito o débito para una línea cuyo medio canónico es Tarjeta. |
| **Plataforma** | Empresa o servicio manualmente clasificado para describir por dónde se procesó una línea. No implica convenio ni integración. |
| **Canal** | Contexto de origen como QR, terminal o enlace. No reemplaza ni duplica el medio. No se persiste de forma obligatoria en esta etapa. |
| **Destino financiero** | Cuenta, billetera u otro lugar donde se acreditan fondos; ámbito de Tesorería, no de Caja ni del catálogo de plataformas. |
| **Registro manual** | El comercio registra una línea según su verificación propia. No equivale a confirmación automatizada. |
| **Confirmación externa** | Resultado autenticado de una integración futura, fuera del alcance actual. |
| **Acreditación** | Disponibilidad efectiva de fondos en su destino; no se infiere del registro ni de la confirmación. |
| **Condición comercial** | Contado, crédito u obligación. Cuenta Corriente representa saldo por cobrar/pagar, no dinero recibido o egresado en ese momento. |

## 7. Reutilización y alcance conceptual de datos

La especificación describe contratos funcionales; no aprueba nombres finales de columnas, tablas, migraciones ni endpoints. El plan posterior seleccionará la representación física dentro de estos límites. Se usan las categorías **REUTILIZAR, CORREGIR, AMPLIAR, REFACTORIZAR, UNIFICAR, SUSTITUIR, RETIRAR, PRESERVAR POR COMPATIBILIDAD, RESERVAR PARA EVOLUCIÓN FUTURA** y **CREAR**. **CREAR** se justifica si no existe una estructura con responsabilidad equivalente, o si las estructuras existentes resultan inadecuadas y una solución nueva demuestra una mejora arquitectónica concreta frente a reutilizarlas o adaptarlas; el plan debe documentar esa comparación y la evidencia.

| Funcionalidad | Existencia y evidencia | Clasificación | Cambio mínimo propuesto | Compatibilidad y razón |
|---|---|---|---|---|
| Identidad e importe de pago | `FormaPago.Id`, `TenantId`, `TipoPago`, `Monto`; `FormaPago` se vincula a comprobante o gasto. | REUTILIZAR | Seguir usando el registro por línea como única fuente de identidad e importe. | Sin nueva tabla ledger ni renumeración. |
| Cinco medios canónicos | `TIPO_PAGO` 1–5 y labels existentes. | REUTILIZAR + PRESERVAR POR COMPATIBILIDAD | Mantener valores y validar elegibilidad por operación en backend. | Los pagos desconocidos históricos siguen identificables; no mapearlos a efectivo. |
| Configuración de disponibilidad | `ConfiguracionCaja` mantiene defaults, no una lista de disponibilidad. | AMPLIAR | Añadir una sola disponibilidad general de los cinco medios por tenant; cada flujo sigue evaluando su elegibilidad. | No crear listas por operación ni catálogo duplicado. Forma física y migración quedan al plan. |
| Defaults de venta/compra | `TipoFormaPagoPorDefectoVenta/Compra`, panel y APIs actuales; códigos divergentes indicados en §2. | CORREGIR + PRESERVAR POR COMPATIBILIDAD + SUSTITUIR CONTRATOS LEGACY | Conservar sólo las preferencias existentes de venta y compra. Reconciliar el contrato por origen, migrar consumidores al futuro contrato canónico y retirar contratos legacy sólo tras cumplir condiciones de §20. | No convertir valores 0–3 hasta identificar fuente; no añadir defaults para otros flujos. |
| Tarjetas y cuotas | `Tarjeta` y `FormaPago_Tarjeta`; relación ya asociada a cada línea. | REUTILIZAR + AMPLIAR + CORREGIR | Todo pago nuevo con `TIPO_PAGO.TARJETA=2` requiere subtipo explícito `CREDITO` o `DEBITO` por línea. `TarjetaId` es opcional: el pago se completa aunque el tenant no tenga etiqueta configurada; el subtipo persiste con `TarjetaId = null`. Cuotas opcionales sólo para crédito; débito no admite cuotas. Cupón/referencia segura opcional. | Reutilizar catálogo `Tarjeta` y ruta existente ampliada para consultar y gestionar alta/edición/activación/desactivación/baja lógica según semántica del modelo, junto con UI general de configuración. No crear catálogo de marcas ni forzar una opción. Históricos sin subtipo permanecen desconocidos. No almacenar datos sensibles. |
| Plataforma | No hay modelo con esa responsabilidad semántica en Prisma; banco, cuenta y tarjeta tienen responsabilidades distintas. | CREAR | Crear un catálogo manual por tenant y asociarlo opcionalmente a una línea `FormaPago`. | La ausencia de estructura equivalente justifica esta única entidad conceptual nueva. Sin integración, acreditación ni infraestructura externa. |
| Canal | No se identificó catálogo; D04 reserva el concepto para necesidad concreta futura. | RESERVAR PARA EVOLUCIÓN FUTURA | No crear catálogo, campo persistido ni selector ahora. | No bloquea usos actuales ni duplica dimensión medio/plataforma. |
| Banco, cuenta, cheque y depósito de cheques | Modelos tenant y relaciones existentes. | REUTILIZAR + PRESERVAR POR COMPATIBILIDAD | Mantener sus contratos actuales hasta que Tesorería defina cambios. | No convertirlos en plataformas o destinos genéricos ni retirarlos por falta de uso aparente. |
| `PaymentModal` | `src/components/ventas/PaymentModal.tsx` y su test existen; no se encontraron imports ni consumidores de producción. El componente contiene una presentación reutilizable de total/restante y filas agregables, pero sólo representa tipo/importe y no disponibilidad, subtipo, plataforma ni elegibilidad; su manejo de sobrepago es inconsistente y no se debe reutilizar como lógica vigente. | CANDIDATO A RETIRAR | Una futura tarea SDD decide si extrae el patrón visual de líneas; reemplaza el control de estado/validación con contratos comunes activos. Si no queda responsabilidad, retira componente y test coordinadamente. | No eliminar ahora. Condiciones: búsqueda final de referencias incluidos alias/barrels/dinámicos, build/typecheck y pruebas de importación tras decisión; retirar sólo con reemplazo o confirmación de ausencia de responsabilidad. |
| Flujos activos de venta, compra, cobro y gasto | `VentaFooter`, `CompraFooter`, `CobrarModal`, `GastosView` construyen y validan líneas; comparten concepto, no necesariamente el mismo ciclo comercial. | REUTILIZAR + CORREGIR + REFACTORIZAR/UNIFICAR CUANDO CONVENGA | Unificar validación pura, tipos o piezas pequeñas comunes si reduce divergencia; conservar UI y reglas específicas cuando tengan motivo. Admitir líneas repetidas y no descartar metadatos que un flujo declare soportar. | No crear un flujo paralelo por operación ni imponer un componente universal. Revisar cada writer/API en el plan. |
| Selectores que impiden repetir medio | Los flujos activos filtran opciones ya usadas aunque backend conserva cada línea por separado. | CORREGIR | Permitir selección repetida sin colapsar filas ni IDs. | Defecto de UX/contrato observado; no deduplicar por tipo ni importe. |
| `Movimiento`, `DetalleCaja`, acumuladores `Caja.TotalEntrada*`/`TotalSalida*` y `Caja.Ganancia` | La planificación CAJA define `FormaPago.Id` como ledger de detalle; `Movimiento` representa evento/signo, `DetalleCaja` y acumuladores son proyecciones; `Ganancia` es métrica comercial. | PRESERVAR POR COMPATIBILIDAD + RETIRAR FUTURAMENTE SEGÚN OWNER | No añadir escrituras redundantes por PAGO. El owner CAJA debe determinar si alguna proyección sigue siendo consumida durante transición y asignar eventual retiro en sus propias tareas. | Preservar datos existentes no significa perpetuar nuevas escrituras duplicadas. Ver matriz de §13; esta spec no edita CAJA ni autoriza retirar columnas. |
| Ganancia/indicadores | `calcularGananciaVentasCaja()` calcula margen sobre documentos asociados a movimientos; gráfica activa en Analíticas. | REUTILIZAR + CORREGIR/AMPLIAR POR ANALÍTICAS | Aplicar las definiciones separadas de §14 y asignar cada nueva vista a Analíticas/CTA/Caja según ownership. | No llamar “efectivo” a ganancia ni inventar histórico. |

**Estado de implementación:** las referencias de esta matriz describen código inspeccionado en revisiones previas. Los requisitos financieros, snapshots y modalidades de Caja citados en SPEC-CAJA-001/002 son contratos documentados y planificados, aún no implementados. Los cambios de esta SPEC-PAGO-001 v0.3.0 son requisitos documentales, no funciones implementadas. La disponibilidad general, plataforma manual, subtipo de tarjeta, corrección preventiva y retirada de componentes son cambios futuros; no se afirma que el sistema actual ya los soporte.

### Alternativas consideradas

1. **Reemplazar el subsistema por un nuevo ledger y catálogos de medios, tarjetas, plataformas y canales.** Descartada: duplicaría `FormaPago`, alteraría Caja y multiplicaría migración e integración sin necesidad demostrada.
2. **Guardar plataforma/canal como texto libre en cada línea.** Descartada para plataforma: no provee identidad estable ni catálogo por tenant y hace frágil el agrupamiento histórico. Puede ser nota manual en otros flujos sólo si ya existe un campo de comentario y nunca se usa como dimensión confiable. Para canales se posterga la persistencia.
3. **Mantener el ledger actual y añadir únicamente los datos mínimos que no existen.** Dirección funcional aprobada: conserva los IDs y `FormaPago`, reutiliza Tarjeta, crea un catálogo manual de plataformas por ausencia de una estructura equivalente y posterga el catálogo de canales. La representación física sigue reservada al plan.

## 8. Medios y disponibilidad por operación

Los valores canónicos permanecen: Efectivo=1, Tarjeta=2, Cheque=3, Cuenta Corriente=4, Transferencia=5. Cada comercio configura **una sola disponibilidad general** de estos medios para nuevas operaciones. No hay listas distintas por venta, compra, cobro, gasto o devolución; cada flujo aplica sus propias reglas de elegibilidad. La configuración no elimina pagos, no modifica líneas existentes ni fuerza a un comprobante histórico a usar el medio actual.

La API vuelve a validar cada línea al confirmar. El frontend puede ocultar opciones no disponibles, pero no es autoridad. Se aplica además la elegibilidad propia del flujo: por ejemplo, Cuenta Corriente necesita sujeto y condiciones de crédito; no representa un cobro inmediato. Las rutas de NC/ND sólo registran flujo monetario cuando exista devolución/cobro real y conforme al contrato de su operación.

Se conservan únicamente los defaults ya existentes de venta y compra y sus comportamientos vigentes cuando sean correctos. Si el default no está habilitado, no se preselecciona ni se sustituye en silencio: la configuración avisa que debe actualizarse y el operador elige un medio elegible. La operación puede continuar si hay alternativas válidas. Si no queda ningún medio elegible para ese flujo, el sistema rechaza la operación con un error contextual. La opción de devolución de una operación histórica puede referenciar un medio deshabilitado sólo si su flujo propietario permite ese reembolso; nunca crea un medio nuevo ni altera el histórico. La codificación histórica se reconcilia por origen antes de cualquier conversión.

Deshabilitar Efectivo no convierte el fondo inicial en otro medio ni altera el efectivo esperado de Caja. La disponibilidad gobierna nuevas líneas de pago; no reinterpreta fondos de apertura, arqueos o transacciones ya persistidas.

## 9. Registro simple y mixto

### Pago simple

```text
------------------------------------------------------+
| Registrar pago                                      |
| Importe        [ $85.000,00 ]                       |
| Medio          [ Transferencia                v ]   |
| Plataforma     [ Ninguna / Mercado Pago        v ]   |
|                                      [Confirmar]    |
------------------------------------------------------+
```

La plataforma es opcional. Si no corresponde o no se conoce, queda sin asociación. La pantalla no exige canal, cuenta destino, referencia externa ni datos de tarjeta para un pago simple.

### Pago mixto

```text
Total a cubrir: $150.000,00       Restante: $0,00
┌──────────────┬─────────────────┬───────────────┐
│ Medio        │ Plataforma      │ Importe       │
├──────────────┼─────────────────┼───────────────┤
│ Efectivo     │ —               │ $20.000,00    │
│ Transferencia│ Mercado Pago    │ $30.000,00    │
│ Transferencia│ Ninguna         │ $20.000,00    │
│ Tarjeta crédito│ Payway        │ $50.000,00    │
│ Tarjeta débito │ Ninguna       │ $30.000,00    │
└──────────────┴─────────────────┴───────────────┘
Comprobación: 20.000 + 30.000 + 20.000 + 50.000 + 30.000 = 150.000.
                             [Agregar línea] [Confirmar]
```

Cada fila es independiente y no se agrupa por tipo antes de guardar. Se puede agregar, editar o quitar una fila antes de confirmar. La validación final mantiene el balance y las reglas del flujo comercial; usa las utilidades monetarias y Decimal existentes, sin depender de floats para persistencia. No se cambian las reglas actuales de vuelto, saldo a favor o crédito sin aprobación propia de ese flujo.

### Detalles contextuales

- Tarjeta: crédito o débito explícito en pagos nuevos; usa la etiqueta libre del catálogo actual; cuotas sólo cuando aplique; cupón opcional. Históricos sin subtipo permanecen desconocidos.
- Plataforma: selector opcional con plataformas activas del tenant y alternativa “Sin plataforma”.
- Canal: no se muestra en el registro habitual. Un futuro caso concreto puede añadir una nota contextual opcional, sin convertirla en medio ni campo obligatorio.
- Cheque y Cuenta Corriente: se muestran los detalles que los flujos actuales exigen; esta spec no traslada sus catálogos a la pantalla de pagos generales.

## 10. Plataformas manuales

Se recomienda un catálogo independiente sólo porque no existe un modelo actual con semántica de plataforma. Pertenece al tenant; permite nombre, identificador interno estable opcional, descripción opcional, edición, activación y desactivación. Los nombres de Mercado Pago, Payway, Getnet, SIRO, Pago Fácil, Rapipago o cualquier nombre personalizado son ejemplos, no convenios ni lista preaprobada.

Una plataforma se asocia opcionalmente a una línea `FormaPago`. No se infiere por el nombre del medio ni por Banco, Tarjeta o cuenta destino. “Transferencia + Mercado Pago” puede registrarse sin un canal adicional “Transferencia directa”. Una red donde el pagador entrega efectivo a un tercero no se contabiliza como entrada de efectivo físico del comercio salvo que el efectivo haya ingresado realmente en esa caja.

Si una plataforma fue usada, no puede borrarse físicamente ni perder su identidad histórica. Desactivarla la oculta de nuevas selecciones, pero sigue visible en consultas históricas. Cambiar nombre no debe reescribir silenciosamente lo mostrado para pagos pasados: el diseño técnico preservará la etiqueta histórica o una referencia inmutable equivalente. Esto no crea una conciliación ni evidencia de validación externa.

El alta manual no verifica pagos, no consulta proveedores, no valida convenio y no confirma acreditación. Una referencia externa manual puede adjuntarse si existe una necesidad aprobada y no contiene credenciales ni datos sensibles; su identidad y unicidad no garantizan que el pago sea real.

## 11. Tarjetas y seguridad

El medio canónico sigue siendo Tarjeta. Crédito/débito es un atributo requerido de cada nuevo pago con tarjeta, no un segundo cobro. Reutilizar `Tarjeta`/`FormaPago_Tarjeta`; el dato pertenece semánticamente a la línea, mientras la representación física queda al plan. La etiqueta libre de `Tarjeta.Descripcion` no tiene que ser una marca.

Marca, cuotas y cupón/referencia son opcionales cuando correspondan. Cuotas sólo aplican a crédito. Una operación de débito no exige cuotas. Los pagos simples no requieren estos campos.

**Corrección preventiva prioritaria, independiente de la implementación completa de PAGO:** impedir nuevas capturas y persistencias de PAN completo, CVV, PIN, track data y otros datos sensibles innecesarios. La evidencia revisada muestra que `createBaseComprobante` y el servicio de creación aceptan `numeroTarjeta` opcional y lo persisten como texto en `FormaPago_Tarjeta.NumeroTarjeta`, mientras Prisma declara el campo requerido. Los consumidores/handlers, esquemas de entrada, respuestas, logs, impresiones, email y reportes requieren verificación dirigida durante esa corrección; la revisión documental no afirma que todos estén libres de exposición.

**SEC-TARJETA-01 — P0 de seguridad, independiente de PAGO:** owner: responsable SDD de Seguridad; registrar en el backlog vigente de correcciones/seguridad/roadmap, sin crear spec. Auditar entradas, schemas, writers, persistencia, serialización/respuestas, logs, tickets, emails e informes; impedir captura, almacenamiento y exposición nuevos de PAN completo, CVV, PIN, track data y credenciales; declarar campos permitidos y proteger cada writer; evaluar evolución/eliminación de `NumeroTarjeta` en una tarea futura coordinada. Depende del inventario de writers y de criterios de cierre/evidencia del owner de Seguridad; no depende de PAGO. No asumir PAN histórico ni requerir last4. No consultar ni modificar datos históricos, ni borrarlos, sin autorización separada. P0 sigue siendo riesgo de implementación hasta que haya evidencia verificable de cierre.

No se consultó la base de datos ni se asume que existan PAN completos en históricos. El responsable de Seguridad debe decidir si corresponde evaluación/remediación histórica separada, autorizada y segura, sin exponer valores reales ni copiarlos a reportes, tickets, logs o fixtures. No se implementa ninguna corrección en esta tarea.

## 12. Cobertura por operación financiera

| Operación | Contrato actual que se preserva | Aplicación de pagos | Dependencia y límite |
|---|---|---|---|
| Venta/POS | `VentaFooter` crea líneas y `crearVenta`/servicios persisten comprobante, líneas y movimientos dentro del contrato actual. | Pago simple/mixto; líneas del mismo medio admitidas conforme a PAGO-D05. Cuenta corriente sólo según elegibilidad del cliente; `crearVenta` valida `ActivarCtaCte`. | Owner CTA/VENT: asignar la validación a tarea concreta CTA-001/VENT-001 coordinada por el Líder SDD. SPEC-CAJA-001 integra operación confirmada; no duplicar importe al emitir comprobante. |
| Venta diferida/cobro | `PuestoCajaSeparado` deja la factura para cobro posterior; `/api/cobros/[id]` registra el cobro. | Los medios elegidos al cobrar se registran como nuevas líneas del evento de cobro; el servicio valida deuda previa antes de aceptar el pago, sin alterar venta anterior ni mezclar estado fiscal. | Owner CTA/VENT asigna control de deuda previa a tarea concreta CTA-001/VENT-001. SPEC-CAJA-001 integra sólo cobro confirmado; recuperación fiscal no vuelve a cobrar. |
| Cuenta Corriente de cliente | `FormaPago_CtaCte` referencia cliente y `Movimiento_CuentaCorriente` conserva su contrato de deuda/cobro. | Abrir deuda no es cobranza; cada cobranza efectiva se registra una sola vez. Rechazar `TipoPago=4` en el Recibo tipo 7 que paga deuda antes de cualquier escritura. | Owner CTA-001, coordinado por el Líder SDD con CAJA. No redefinir saldo, imputación o límites. |
| Compra | `CompraFooter` admite efectivo, tarjeta, transferencia, cheque y cuenta corriente según proveedor. | Sólo la porción realmente pagada es egreso; la deuda con proveedor se separa de la salida de dinero. | SPEC-VENT-001/SPEC-CTA-001/CAJA; no contabilizar el total de compra como pago si quedó a crédito. |
| Pago a proveedor / Cuenta Corriente | `FormaPago_CtaCte` y rutas de proveedor conservan identidad del acreedor y del pago. | El pago efectivo es salida única; reducir saldo de deuda no crea otra salida. | SPEC-CTA-001. |
| Gasto | `GastosView` registra filas de pago relacionadas a `Gasto`; `Gasto` y Caja mantienen sus contratos. | Cada pago real es una salida por medio y actor; no volver a sumar `FormaPago` junto con acumuladores/Movimiento. No aceptar Cuenta Corriente para gasto sin acreedor y contrato de deuda válido. | Owner CAJA T11/CTA-001 asigna validación y criterio en tarea concreta; no agregar crédito de gastos sin acreedor y contrato válido. |
| Nota de Crédito | La NC puede ajustar una venta o acompañar devolución monetaria. | Sólo una devolución efectivamente pagada produce una salida por su línea; NC aplicada a deuda sin reembolso no es egreso de Caja. | SPEC-COR-001, SPEC-CAJA-001 y SPEC-FISC-003/005; no cambiar elegibilidad fiscal. |
| Nota de Débito | La ND puede aumentar un saldo sin cobro inmediato o registrarse junto con cobro. | Sólo lo cobrado ahora produce entrada por sus líneas; aumentar deuda no es entrada de fondos. | Mismas dependencias; no usar `Comprobante.Total` como flujo por sí solo. |
| Devolución | Reutiliza la autorización y relación de la operación original según contrato existente. | El medio de reembolso puede estar hoy deshabilitado; el proceso debe permitir la referencia histórica válida sin reactivar ese medio para nuevas operaciones. | Requiere decisión del flujo propietario si cambia una regla comercial. |

En todos los casos el tenant, usuario, sucursal, caja y permisos vienen de la sesión/servicio autorizado. El cliente no elige otra pertenencia ni se confía en un ID de plataforma, tarjeta, cheque, cuenta o cliente sin validar su tenant.

## 13. Integridad financiera y Caja

`FormaPago.Id` identifica una línea, no el tipo de pago. Se permiten varias líneas con el mismo `TipoPago` e importe. Duplicación sólo se evita cuando una misma identidad de línea se incorpora más de una vez al mismo agregado, con clave tenant + `FormaPago.Id`; no deduplicar filas legítimas por monto, medio o comprobante.

Una plataforma o canal es dimensión descriptiva: nunca un evento, importe, ingreso, egreso, operación adicional ni forma de pago. Un pago manualmente confirmado después de registrarse no genera otra `FormaPago` por la misma operación. Una notificación externa futura deberá reconciliarse con una identidad de pago estable antes de cualquier efecto financiero; el mecanismo de idempotencia se diseñará en su spec de integración.

El agregado financiero no suma simultáneamente `FormaPago`, `Movimiento.Monto`, total del comprobante, `DetalleCaja` y acumuladores. Cada fuente conserva responsabilidad distinta según SPEC-CAJA-001. Cada forma se contabiliza una vez en los reportes que la incluyen. El snapshot de cierre v1 no se amplía en esta spec; los metadatos nuevos requerirán una versión futura explícita y lectores compatibles. No se reescriben snapshots ni arqueos ya cerrados.

El efectivo físico de Caja sigue siendo `MontoInicial + entradas físicas de Efectivo − salidas físicas de Efectivo`. Tarjeta, transferencia, cheque, plataforma, billetera o red no se consideran efectivo físico por su etiqueta. Cuenta Corriente no es movimiento de efectivo. El fondo inicial no es venta ni ingreso comercial. Si un tercero recibe efectivo y liquida luego al comercio, se registra según el efecto real al comercio y el flujo dueño; no se presume que entró al cajón.

Caja conserva sus propios invariantes: locks financieros, operaciones/cierre atómicos, efectivo esperado/contado/diferencia persistidos, terminalidad de caja cerrada, aislamiento tenant/sucursal y actor efectivo. Esta spec no agrega dimensiones a CAJA ni implementa writes de caja nuevos fuera del registro normal de la operación.

### Compatibilidad de acumuladores, detalle y snapshots

| Información | Responsabilidad/uso vigente según CAJA | Tratamiento en la transición | Eventual retiro y owner |
|---|---|---|---|
| `FormaPago.Id`, medio e importe | Identidad canónica de cada línea monetaria para clasificar entradas/salidas por medio, usuario y período. | Seguir escribiendo por la operación propietaria; agregar/deduplicar por `(TenantId, FormaPago.Id)` antes de agrupar. No deduplicar pagos legítimos iguales. | No se propone retirar ni duplicar este ledger. |
| `Movimiento` y su `Monto` | Evento, dirección, caja y actor del comprobante; el total no desglosa medios. | Mantener sólo conforme al writer/contrato de Caja; usar para contexto y reconciliación, nunca sumar junto con FormaPago como importe de pago. | CAJA decide si algún writer o lector heredado se retira, con consumidores y aceptación documentados en sus tareas. |
| `DetalleCaja` | Proyección histórica por medio, no fuente adicional al ledger. | Preservar histórico; las nuevas escrituras sólo se mantienen mientras CAJA las declare necesarias para consumidores vigentes/transición explícita. Reconciliar desfases, no corregirlos en silencio. | CAJA asigna y prueba retirada de lectores/escrituras cuando no haya consumidores. PAGO no autoriza borrar datos/columnas. |
| `Caja.TotalEntrada*` / `TotalSalida*` | Acumuladores heredados/proyecciones que no se suman al agregado canónico; pueden servir a pantallas/reportes legacy. | No tratarlos como fuente de verdad paralela ni extenderlos por dimensiones de plataforma/tarjeta. Mantener temporalmente sólo con uso identificado y reconciliación. | CAJA es owner de inventariar lectores y retirar escrituras/columnas de forma segura; datos históricos pueden conservarse sin seguir generándolos. |
| `Caja.Ganancia` | Métrica/margen comercial heredado, no efectivo ni movimiento de caja. | No usar en arqueo, consolidado de flujos ni importe pagado. Preservar su presentación histórica mientras exista consumidor con etiqueta correcta. | Analíticas/CAJA asignan cualquier sustitución o retiro; no recomputar históricos sin fuente confiable. |
| `ResumenFinancieroCierre v1` | Snapshot inmutable de cierre, lectura común para historial, impresión y email; excluye plataforma/canal y no duplica agregados. | Preservar cierres y lectores v1; no añadir metadatos en su esquema ni reescribir snapshots desde PAGO. Los pagos nuevos enriquecidos se mostrarán según el contrato de versión compatible que defina CAJA. | CAJA es owner de una futura versión explícita y lectores compatibles; sin migración retroactiva ni reconstrucción de arqueos. |

El camino de transición debe identificar para cada escritor y lector qué dato continúa generándose, cuál se mantiene sólo temporalmente y cuál existe sólo por compatibilidad histórica. La finalización del clasificador común y sus lectores precede a retirar una proyección; preservar históricos no justifica conservar nuevas escrituras redundantes indefinidamente. Estas reconciliaciones son requisitos de integración, no cambios a SPEC-CAJA-001/002 en esta tarea.

## 14. Indicadores y Analíticas

| Indicador | Definición funcional | Exclusiones |
|---|---|---|
| Ventas | Importe comercial de documentos de venta con los ajustes de NC/ND según `src/lib/analiticas/ventas.ts`; el total ya incorpora descuento. | No equivale a cobros ni a entradas de caja. |
| Cobranzas | Dinero efectivamente recibido en el período, incluso por deuda originada antes; por identidad de línea recibida. | Excluye crédito otorgado, ventas pendientes y estados fiscales. |
| Crédito otorgado en el período | Importe de obligaciones de cliente originadas como ventas a crédito durante el período, medido al originarse y separado de obligaciones con proveedores. | No disminuye cuando la deuda se cobra después; no sumar a cobros ni efectivo. |
| Crédito cobrado en el período | Importe efectivamente recibido durante el período sobre deuda de cliente de cualquier fecha de origen. | No volver a contar la venta ni modificar el indicador de crédito otorgado en el período de origen. |
| Saldo pendiente de clientes a una fecha | Obligación de clientes aún abierta en ese corte, conforme a SPEC-CTA-001. | No equivale al crédito de cliente originado durante un período ni a los cobros de ese período. |
| Obligación/saldo pendiente de proveedor | Compra a crédito y posición de deuda con proveedores abierta a esa fecha, conforme a SPEC-CTA-001. | No equivale a pagos/egresos ni al crédito otorgado a clientes. |
| Egresos | Salidas de dinero efectivas, incluyendo pagos y gastos según su fuente canónica, una sola vez. | Excluye obligación creada sin pago. |
| Efectivo físico | Saldo esperado de caja abierta y arqueos reales de cajas cerradas, informados en grupos diferentes. | No sumar tarjeta, transferencia, billetera ni fondos iniciales como venta. |
| Rentabilidad/margen | Resultado comercial basado en ventas y costos; `calcularGananciaVentasCaja()` es una métrica de documentos asociados a movimientos. | No representa saldo disponible ni flujo financiero neto. |
| Compras comerciales | Importe de compras registradas, con ajustes que correspondan al contrato comercial. | No equivale a pagos a proveedores ni a egresos del período. |
| Pagos a proveedores | Dinero efectivamente pagado durante el período, incluso sobre deuda previa. | No equivale al total comprado ni al saldo de deuda. |
| Crédito cobrado | Cobros efectivos del período sobre obligaciones originadas en cualquier período. | No reduce retroactivamente el indicador de crédito otorgado cuando éste fue originado. |
| Saldo pendiente a una fecha | Obligación por cobrar de clientes o por pagar a proveedores en ese corte, conforme a SPEC-CTA-001. | Es una posición actual; no es flujo ni medida histórica de crédito otorgado/cobrado. |

Puede agruparse por medio, tipo de tarjeta, marca, plataforma, canal futuro, usuario, sucursal, caja y fecha cuando haya datos suficientes. Cada línea puede participar en varias vistas de agrupación, pero al total general se incorpora una sola vez. El número de líneas, número de operaciones y monto son métricas separadas; no derivar participación monetaria del conteo de filas.

La venta a cuenta corriente en diciembre, su cobro en enero y el saldo total pendiente al cierre de enero son tres indicadores distintos: el cobro posterior no disminuye la venta ni el crédito originado en diciembre. Separar igualmente compras, obligaciones con proveedores, pagos a proveedores y egresos. Estas definiciones no cambian imputación, vencimientos ni reglas de saldo de SPEC-CTA-001.

La ampliación de consultas de Analíticas/Dashboard se limita a DTOs o vistas explícitamente asignadas; no rediseña el Dashboard. Una futura consulta por plataforma debe agrupar `FormaPago` una vez por identidad y respetar tenant y sucursales autorizadas.

## 15. Configuración y defaults

La configuración se integra en la pantalla general existente `Configuración > Preferencias de venta > Caja y pagos`, aprovechando `ConfiguracionCaja`, `VentasTab`, `useConfiguracion` y sus APIs. La disponibilidad general de medios se administra una sola vez por comercio; se conservan sólo los defaults ya existentes de venta y compra. No se crea shell, lista por operación o área administrativa paralela.

Contrato funcional aprobado:

- Una disponibilidad general habilita/deshabilita los cinco medios canónicos por tenant; cada operación aplica sus condiciones de negocio.
- Se conservan separados los defaults de venta y compra existentes. No se añaden preferencias persistidas a cobros, pagos de cuenta corriente, gastos ni devoluciones.
- Si un default está deshabilitado, el operador puede seguir con otro medio válido; no se preselecciona otro, no hay reemplazo silencioso y Configuración informa que la preferencia debe actualizarse.
- Si la operación no tiene ningún medio elegible, se rechaza con error contextual.

No se actualizan valores existentes a partir de su número sin conocer el contrato que los escribió. Antes de implementar configuración, reconciliar como mínimo:

1. Defaults y fallback de `/api/configuracion` + `ConfiguracionCaja` (IDs canónicos 1–5, 0 legado).
2. El contrato legacy de `/api/admin/configuracion/preferencias-venta` (`0=efectivo`, `1=débito`, `2=crédito`, `3=QR`), incompatible con `TIPO_PAGO`.
3. `TipoFormaPagoPorDefectoVenta/Compra` y el alta de perfil que crea 0.
4. Quién puede leer/modificar preferencias desde flujos generales y si la ruta SuperAdmin queda sólo como compatibilidad administrativa.

Esta reconciliación es de esta spec desde 0.4.1 (ex SPEC-CAJA-001 T05C, cuya descripción en el `task.md` de Caja sirve de insumo para el plan); CAJA-001 T05 sólo conserva el fallback vigente de `0`/`null` a efectivo, pero la codificación distinta del endpoint SuperAdmin debe revisarse antes de aplicarlo a cada origen. El contrato canónico futuro debe usar exclusivamente los IDs 1–5 de TIPO_PAGO; cada consumidor (ConfiguracionCaja, /api/configuracion, ruta admin, alta de perfil y fallbacks de venta/compra) debe declarar su fuente, mapear el valor en frontera una sola vez y migrar a ese contrato. La compatibilidad temporal sólo se mantiene por adaptadores acotados y verificables; no se diseña un segundo mecanismo permanente. Se retira cada contrato legacy cuando todos sus escritores/lectores hayan migrado, la configuración histórica se haya reconciliado por origen, no queden consumidores, y pruebas de regresión/migración acrediten lectura/escritura canónica. Los valores ambiguos requieren resolución con evidencia del origen, nunca conversión por número. Ninguna ruta/dato de Caja se modifica aquí ni se autoriza backfill en esta tarea.

## 16. Permisos, aislamiento y privacidad

- Reutilizar el catálogo modular actual. Propuesta: permisos existentes de configuración para disponibilidad/catálogos; permisos del flujo (`ventas`, `compras`, `cobros`, `gastos`, `caja`) para registrar y leer las operaciones que ya habilitan. Acordar permisos concretos con las specs dueñas; no añadir permisos nuevos sin necesidad funcional confirmada.
- Las consultas de detalle y reportes requieren los permisos actuales de comprobantes/caja y alcance de sucursal correspondiente. Administrar plataforma no da permiso para registrar pagos, ni viceversa.
- El tenant proviene de la sesión. Toda referencia `Tarjeta`, plataforma, cheque, cuenta, cliente o proveedor se valida contra su tenant antes de persistir; una pertenencia cruzada se rechaza sin escritura parcial.
- `SUPERADMIN` tiene el mismo acceso que `ADMINISTRADOR` (decisión de Albano, 10/12/2026). No inferir privilegios del `Tenant.Tipo` ni del Portal.
- No registrar secretos o credenciales externas en plataforma, referencia, ticket, email o snapshot.
- Mantener autorización fiscal separada de permiso de pago; una selección de medio/plataforma no altera la política ni el estado ARCA.

## 17. Compatibilidad histórica

- Pagos antiguos sin plataforma/canal/tipo de tarjeta conservan esos valores como “sin información registrada”, “no aplica” o “desconocido” según evidencia; no inventar metadatos ni backfill.
- Un medio que luego se deshabilite sigue visible para reportes, tickets y detalle histórico; la deshabilitación afecta sólo nuevas selecciones.
- `FormaPago.Id`, `TipoPago` e importe existentes permanecen. Un `TipoPago` desconocido histórico se presenta como desconocido y nunca como efectivo por defecto.
- Una tarjeta histórica sin subtipo mantiene subtipo desconocido/no registrado. No se deduce crédito/débito por el nombre del catálogo, número de cuotas o plataforma.
- Una plataforma desactivada sigue resolviendo en histórico con su identidad y etiqueta históricas. El borrado físico se impide si hay pagos relacionados.
- Referencias de comprobantes, gastos, cheques, Caja y Cuenta Corriente conservan nulabilidad e identidad actuales. No migrar Caja.Ganancia, DetalleCaja ni snapshots.
- Defaults históricos 0/1/2/3 se mantienen sin reinterpretación hasta resolver sus contratos por fuente, conforme a §15.
- Referencias de pago ausentes son distintas de “plataforma no aplica”; la UI debe diferenciarlas cuando los datos permiten conocerlo.

## 18. Compatibilidad con Fiscalidad, CTA, Caja y Tesorería

| Área | Contrato de integración | Límite de esta spec |
|---|---|---|
| [SPEC-CAJA-001 v2.1.3](../portal-proveedores/caja-compartida/spec.md) | Reusar `FormaPago.Id`, fuente de clasificación e invariantes de actor, tenant/sucursal, cierre, arqueo y snapshots. Los reportes no duplican importe. | No alterar su schema, T05/T05C, API ni snapshot v1. Compartir cambios en archivos sólo mediante ownership acordado y tras aprobación. |
| [SPEC-CAJA-002 v1.3.0](../portal-proveedores/caja-por-usuario/spec.md) | Mantener el clasificador común por `FormaPago.Id`, autoría y las tres modalidades `TURNO_UNICO`, `COMPARTIDA`, `POR_USUARIO`; PAGO sólo agrega atributos descriptivos a la misma línea. Consolidaciones por sucursal/tenant son de lectura y filtran sucursales autorizadas. Flujos por período incluyen sólo eventos del rango, no el snapshot completo de una sesión que cruza fechas. | No implementar modalidades, monitor ni consolidados aquí; comprobar compatibilidad en revisión cruzada y plan conjunto. |
| [SPEC-CTA-001](../portal-proveedores/plazo-pago-deuda-vencida/spec.md) | Cuenta Corriente crea obligación; `FormaPago_CtaCte` y saldo conservan contratos de deuda/imputación; cobro o pago efectivo se contabiliza una vez. | No redefinir crédito, vencimientos, límite, saldo o imputación. |
| [SPEC-VENT-001](../portal-proveedores/orquestacion-venta-compra/spec.md) / [SPEC-COR-001](../correcciones-auditoria/spec.md) | Mantener transacciones, llamadas fiscales externas posteriores al commit, identidad financiera y ajuste NC/ND. | No cambiar venta, compra, pago ni reglas de ARCA. |
| [SPEC-FISC-003 v1.2.0](../integridad-concurrencia-fiscal/spec.md) / [SPEC-FISC-004 v1.2.0](../gestion-general-comprobantes/spec.md) / [SPEC-FISC-005 v1.2.0](../politicas-autorizacion-fiscal/spec.md) | Medio/plataforma, pago registrado, confirmación, acreditación y autorización fiscal son conceptos/estados distintos. La autorización o recuperación fiscal posterior al cierre no crea pagos, stock, movimientos ni modifica snapshot, arqueo o caja cerrada. | Fiscalidad conserva su owner; el paquete está consolidado para aprobación humana, no implementado. No añadir permisos fiscales ni modificar unilateralmente esas specs. |
| Tesorería futura | Bancos, cuentas, cheques, billeteras, liquidaciones y conciliaciones son fondos/destinos. | No convertir los catálogos actuales en plataforma o ledger, ni implementar saldos bancarios aquí. |
| Analíticas | Consumo de agregados por identidad de pago y métricas definidas en §14. | La definición técnica de endpoints/dashboards se asigna a la spec dueña de Analíticas. |

Los borradores fiscales FISC-003/004/005 visibles en el worktree son trabajo local concurrente sin seguimiento. Esta especificación los leyó en modo lectura, preserva sus contratos y no altera ni asume aprobación final de esos archivos.

## 19. Matriz de trazabilidad AUD-PAGO-01

La revisión inicial AUD-PAGO-01 tuvo un alcance acotado al código y no incluyó contraste con la base de datos ni con el esquema completo de catálogo. REV-CRUZADA-01A realizó después el contraste completo de los hallazgos frente a la auditoría y la documentación disponible; REV-CRUZADA-01B aportó la revisión independiente fiscal/caja. La trazabilidad consolidada se conserva desde CAJA-PLAN-02 y `Specs/portal-proveedores/caja-compartida/plan.md`; esta tabla no repite esas investigaciones. “Documentado” o “asignado” no significa implementado ni técnicamente resuelto.

| Hallazgo | Evidencia / prioridad | Responsable | Acción / estado para PAGO-001 | Dependencia |
|---|---|---|---|---|
| Aislamiento tenant/sucursal | `FormaPago` tiene TenantId y operaciones se vinculan a caja/comprobante/gasto; no se verificó integralmente cada ruta en esta tarea. Riesgo alto. | Caja para autorización/caja; owner de cada writer para pertenencia; PAGO fija rechazo de referencias ajenas. | Pendiente revisión API y escenarios de pertenencia; no marcar resuelto técnicamente. | CAJA-001, CAJA-002, CTA-001, VENT-001. |
| Validación de medios y códigos por defecto | Tipos canónicos 1–5; preferencias y ruta administrativa usan codificaciones divergentes. Defecto/ambigüedad observados. | SPEC-PAGO-001 (ex CAJA-001 T05C) reconcilia; CAJA-001 T05 conserva el fallback. | Pendiente mapear writer/lector y resolver ambiguos con evidencia; no convertir automáticamente. | SPEC-PAGO-001 (ex CAJA-001 T05C). |
| Líneas repetidas y doble conteo | Writers crean por forma; selectores revisados impiden repetir el mismo medio. La matriz CAJA define deduplicación por identidad. | PAGO corrige UX/contrato; Caja mantiene clasificador `(TenantId, FormaPago.Id)`. | Pendiente implementar y validar writers/reportes; no confundir duplicación de join con dos líneas iguales legítimas. | CAJA-001, VENT-001. |
| Datos sensibles de tarjeta / SEC-TARJETA-01 | Servicio acepta `numeroTarjeta` opcional y persiste la cadena; Prisma declara el campo requerido. No se consultaron datos reales. | P0; owner responsable SDD Seguridad, backlog `docs/ROADMAP.md` §2. | Pendiente de implementar: revisar entradas, validadores, writers, respuestas, logs, PDF/email/reportes; establecer allowlist y evidencia de cierre. Sin afirmar presencia de PAN; no inspeccionar ni borrar histórico sin autorización separada. | Seguridad, independiente de PAGO. |
| Pérdida o variación de metadatos por flujo | Hay varios writers y los detalles soportados varían; no se auditó aquí el payload completo de cada operación. | Owner de cada flujo documenta campos admitidos; PAGO prohíbe descartar silenciosamente datos aceptados por ese contrato. | Matriz por writer/API (ventas inmediata/diferida, cobros, compra, CTA, proveedor, gasto, NC/ND, devoluciones y B2B) pendiente; rechazar campos no soportados. | Plan futuro + owners de flujo. |
| Cuenta Corriente | Hay hallazgos en `crearVenta`, cobro diferido, Recibo tipo 7 y gasto a crédito sin acreedor. | CTA-PAY-01/02 (CTA/VENT), CAJA-PAY-01 (CAJA T11/CTA) en `docs/ROADMAP.md`. | Pendiente: validar `ActivarCtaCte`, deuda previa, rechazar TipoPago 4 en Recibo 7 y no admitir gasto a crédito sin acreedor/contrato; CTA preserva saldo e imputación. | SPEC-CTA-001, SPEC-VENT-001, CAJA-001 T11. |
| Reportes, ganancia y acumuladores | Ganancia es métrica comercial; CAJA define FormaPago como detalle monetario y otras estructuras como contexto/proyección. | ANL-PAY-01 owner Analytics; CAJA posee clasificador, snapshots y eventual retiro de acumuladores. | Pendiente: Cuenta Corriente mal clasificada en cobranzas, deuda real cobrada, NC en períodos sin ventas, operaciones/líneas/importes, ganancia vs efectivo, filtros fecha/sucursal y desglose por medio; validar por consulta/DTO y `FormaPago.Id` sin doble conteo. | `docs/ROADMAP.md`; fase E2E Analytics sólo si cambia. |
| PaymentModal / consumidores | La revisión de código previa a REV-CRUZADA-01B encontró componente y test sin consumo de producción (incluidos imports, barrels y carga dinámica revisados). | Candidato a retirada; recuperar sólo el patrón visual simple de filas si el owner futuro lo considera útil, sin reutilizar su lógica inválida/incompleta (§7). | No repetir la auditoría general ni borrar ahora. Antes de retirar durante implementación, comprobar sólo si cambiaron referencias/consumidores desde esa revisión y aplicar criterios de transición, build y regresión del owner. | Tarea futura PAGO/VENT; owner de implementación asignado en el plan. |
| Catálogos y plataforma | Se reutilizan Tarjeta y relaciones; no existe modelo con responsabilidad semántica de plataforma. | PAGO reutiliza catálogos vigentes y justifica crear catálogo manual de plataforma. | Diseño físico en plan; no hay convenio/integración. | Aprobación funcional de PAGO-CIERRE-01. |
| Canales | No se identificó catálogo; PAGO-D04 los reserva para necesidad futura. | No crear catálogo, campo persistido ni selector en etapa inicial. | Fuera de alcance; requiere caso concreto y aprobación posterior. | Evolución futura. |

## 20. Decisiones funcionales aprobadas, coordinación y pendientes

Las siguientes siete decisiones están aprobadas por PAGO-CIERRE-01. Se conservan sus IDs para trazabilidad, pero no quedan como preguntas abiertas.

| ID | Decisión aprobada | Efecto funcional |
|---|---|---|
| PAGO-P01 | Una configuración general de medios habilitados por comercio; cada operación conserva sus reglas de elegibilidad. | No hay configuraciones por operación ni catálogos duplicados. |
| PAGO-P02 | Conservar únicamente preferencias existentes de venta y compra, mantener comportamientos correctos y reconciliar codificación histórica antes de cambios/conversiones. | No añadir defaults persistidos a otros flujos. |
| PAGO-P03 | Los nuevos pagos con tarjeta diferencian crédito/débito por línea; se conserva `TIPO_PAGO.TARJETA=2`. Datos complementarios siguen opcionales cuando correspondan. Históricos sin subtipo permanecen desconocidos; nunca inferirlo. | Diseñar transición compatible, con plan explícito para migrar consumidores y retirar escritores antiguos; no mantener indefinidamente contratos paralelos de escritura. |
| PAGO-P04 | Catálogo manual de plataformas por comercio, asociación opcional por FormaPago, alta/edición/activación/desactivación e identidad histórica preservada. | El plan elige mecanismo histórico; no crear infraestructura de integración. Mantener futura integración posible sin duplicar pagos manuales. |
| PAGO-P05 | Canales reservados a necesidad futura concreta. | No catálogo, campo persistido ni selector en esta implementación; medio, plataforma, canal, destino, confirmación y acreditación permanecen conceptos distintos. |
| PAGO-P06 | Default deshabilitado no se preselecciona ni se reemplaza silenciosamente. | Avisar en Configuración, permitir continuar con otro medio válido; si no existe ninguno elegible, rechazar con error contextual. |
| PAGO-P07 | Reutilizar `Tarjeta.Descripcion` como catálogo de etiquetas configurables. | No restringirlo a marcas ni crear catálogo de marcas; crédito/débito describe la operación. |

### Decisiones técnicas reservadas al plan

- Representación física de disponibilidad por tenant; índices/constraints y estrategia de migración/backfill.
- Forma física del catálogo/plataforma, FK opcional por pago, inmutabilidad de etiqueta histórica y tratamiento al editar/renombrar.
- Campo/enum de subtipo en línea de tarjeta, nullable histórico, validación condicional y transición de writers/lectores.
- Contratos y respuestas de error por flujo; política de compatibilidad temporal y retirada de escritores legacy.
- Matriz por writer de campos de tarjeta, plataforma, referencia y detalles de cheque/CTA; ningún campo admitido debe ignorarse silenciosamente.
- Retirada segura de `PaymentModal`: la revisión previa encontró cero consumidores productivos; sólo repetir búsqueda acotada antes de borrar si hubo cambios desde entonces. Preservar/extractar únicamente piezas visuales justificadas, reemplazar la lógica de estado, validar imports y ejecutar las comprobaciones que correspondan en la fase de implementación.
- Alcance concreto y prioridad de la corrección preventiva de seguridad, bajo owner SDD Seguridad.

### Reconciliaciones entre especificaciones

SPEC-PAGO-001 (desde 0.4.1, ex CAJA-001 T05C) es owner de mapear origen/writer/lector y adaptar preferencias al contrato canónico `TIPO_PAGO` 1–5; PAGO requiere no coerción ambigua y no backfill sin evidencia. No normalizar `null`/`0` por defecto salvo que el origen demuestre efectivo. Coordinar defaults históricos antes de migrar. CAJA-001/002 conservan clasificador, tres modalidades, efectivo esperado, arqueo y snapshot v1. CTA conserva deuda/imputación. Analytics conserva definiciones de vista y recibe backlog ANL-PAY-01. FISC-003/004/005 preservan independencia fiscal-financiera. Las reconciliaciones no editan unilateralmente contratos de otros owners.

### Seguridad y evolución futura

Bloquear nuevas capturas/persistencias sensibles es corrección preventiva prioritaria asignada conceptualmente a SDD Seguridad; la revisión histórica sólo procede como acción separada y autorizada. Tesorería, conciliación/acreditación, integraciones automáticas, canales persistidos y nuevas dimensiones de snapshot quedan fuera del alcance funcional presente.

## 21. Criterios de aceptación

```gherkin
Feature: Configuración segura y registro incremental de pagos

  Scenario: Se conservan los cinco medios canónicos
    Given un comercio configurado en PuntoX
    When consulta los medios disponibles
    Then reconoce Efectivo=1, Tarjeta=2, Cheque=3, Cuenta Corriente=4 y Transferencia=5
    And no se renumera ni se crea un ID de medio para débito, crédito, plataforma o canal

  Scenario: El pago simple no exige detalles opcionales
    Given Transferencia está habilitada en el contexto de una cobranza
    When se registra una línea de $85.000 sin plataforma ni referencia
    Then queda un único FormaPago con su identidad, medio e importe

  Scenario: Un medio deshabilitado no se usa en un pago nuevo
    Given Cheque está deshabilitado para el tenant
    When un cliente envía una línea nueva con TipoPago=3
    Then el backend rechaza la operación completa sin escrituras parciales

  Scenario: Los pagos anteriores sobreviven a la deshabilitación
    Given una línea histórica de Cheque y Cheque luego se deshabilita
    When se consulta el comprobante histórico
    Then la línea permanece visible y conserva su importe y tipo

  Scenario: El default inválido no se sustituye sin aviso
    Given el default configurado para el flujo está deshabilitado o tiene código ambiguo
    When se abre un nuevo pago
    Then Configuración informa que debe actualizarse y el sistema no lo preselecciona ni sustituye por otro
    And permite al operador elegir otro medio elegible si existe
    And rechaza con error contextual sólo cuando ese flujo no tiene ningún medio elegible

  Scenario: Disponibilidad general con elegibilidad específica
    Given un comercio habilitó una vez Transferencia y Cuenta Corriente en su configuración general
    When un flujo sin cliente intenta Cuenta Corriente y una cobranza registra Transferencia
    Then el flujo sin cliente rechaza Cuenta Corriente por su regla de elegibilidad
    And la cobranza admite Transferencia sin crear listas de medios por operación

  Scenario: Tarjeta de débito
    Given Tarjeta está habilitada y existe o no una etiqueta configurada en Tarjeta.Descripcion
    When se registra débito por $20.000
    Then la línea nueva conserva TipoPago=2 y subtipo débito
    And TarjetaId puede quedar null sin impedir el pago y el subtipo se conserva
    And si hay etiqueta, se trata como dato configurable, no necesariamente como marca
    And no exige cuotas ni guarda PAN completo, CVV o PIN

  Scenario: Pago con tarjeta sin catálogo configurado
    Given el tenant no tiene ningún registro Tarjeta activo
    When el operador registra una línea nueva de tarjeta con subtipo crédito o débito explícito
    Then el pago se acepta con TarjetaId nulo y el subtipo requerido persistido
    And no se obliga al comercio a crear una marca ni una etiqueta

  Scenario: Tarjeta de crédito con cuotas opcionales
    Given Tarjeta está habilitada
    When se registra crédito por $85.000 con tres cuotas opcionales y cupón/referencia segura opcional
    Then los detalles se asocian a esa FormaPago.Id
    And el importe financiero de la línea sigue siendo $85.000

  Scenario: Débito no acepta cuotas y crédito puede omitirlas
    Given el operador registra tarjeta de débito o crédito
    When confirma débito con cuotas o crédito sin especificar cuotas
    Then el débito con cuotas se rechaza antes de escribir y el crédito sin cuotas se acepta

  Scenario: Tarjeta histórica sin subtipo
    Given una línea histórica de Tarjeta no tiene subtipo
    When se consulta en detalle o reporte
    Then se presenta como desconocido o no registrado
    And no se infiere por etiqueta, plataforma, cupón ni cantidad de cuotas

  Scenario: Descripciones de tarjeta conservan su semántica libre
    Given el catálogo Tarjeta tiene etiquetas configurables que no son marcas
    When se selecciona una de ellas para una línea
    Then se conserva como etiqueta y no se crea ni exige otro catálogo de marcas

  Scenario: Plataforma manual
    Given la plataforma Mercado Pago existe y está activa en el tenant
    When se registra Transferencia por $30.000 y se selecciona Mercado Pago
    Then se conserva el mismo medio canónico y una sola línea por el importe
    And el sistema no afirma convenio, verificación externa ni acreditación

  Scenario: Pago directo sin plataforma
    Given Transferencia está habilitada
    When se registra Transferencia por $20.000 sin plataforma
    Then el pago se acepta y no requiere Canal

  Scenario: Se permiten varias líneas del mismo medio
    Given una venta por $150.000
    When se agregan dos líneas de Transferencia de $30.000 y $20.000
    Then se conservan como dos FormaPago.Id distintos
    And el pago mixto cuadra con el total según las reglas de venta

  Scenario: Se rechaza un pago mixto desbalanceado
    Given una operación que requiere cancelar exactamente su total
    When las líneas suman un importe no admitido por ese flujo
    Then se rechaza antes de confirmar y no se guardan movimientos parciales

  Scenario: Identificador perteneciente a otro tenant
    Given una línea envía una tarjeta o plataforma de otro comercio
    When el backend valida pertenencia
    Then rechaza la operación sin revelar datos ni escribir cambios

  Scenario: Crédito de cuenta corriente no es cobranza
    Given se genera una deuda de cliente mediante Cuenta Corriente
    When se muestran cobranzas y caja
    Then el crédito no aparece como dinero recibido ni como efectivo

  Scenario: Cobro real de deuda existente
    Given una deuda previa de cuenta corriente
    When el cliente paga efectivamente $40.000 por Transferencia
    Then se registra un cobro y una línea financiera una sola vez
    And no vuelve a contabilizar la venta original

  Scenario: Egreso de compra y saldo de proveedor separados
    Given una compra pagada parcialmente y el resto a cuenta corriente
    When se registra la compra
    Then sólo el importe pagado se reporta como egreso del período
    And el saldo del proveedor queda a cargo de SPEC-CTA-001

  Scenario: Gasto pagado en dos medios
    Given un gasto con $10.000 en efectivo y $5.000 en transferencia
    When se consulta composición financiera
    Then cada FormaPago cuenta una vez y el efectivo sólo cambia por $10.000

  Scenario: Nota de crédito sin devolución de dinero
    Given una NC que reduce una deuda pero no devuelve dinero
    When se consulta Caja
    Then no aparece una salida de efectivo por el total de la NC

  Scenario: Nota de crédito con devolución monetaria
    Given una NC con devolución efectiva de $12.000
    When se registra el reembolso mediante Efectivo
    Then se registra una salida monetaria de $12.000 una sola vez

  Scenario: Nota de débito sin cobro inmediato
    Given una ND agregada a una cuenta corriente
    When se consulta cobranza y caja
    Then el aumento de deuda no aparece como ingreso recibido

  Scenario: Medio recibido por red externa no implica efectivo de caja
    Given el cliente pagó efectivo a una red que liquida luego al comercio
    When se registra el pago manual con plataforma de esa red
    Then no aumenta el arqueo físico de Caja por esa sola clasificación

  Scenario: Agrupación sin doble contabilización
    Given una línea tiene medio y plataforma
    When se consulta el total por medio y por plataforma
    Then cada consulta agrupa el importe una vez por dimensión
    And no se suman además el movimiento, el comprobante ni los acumuladores

  Scenario: Plataforma desactivada con pagos existentes
    Given la plataforma se usó en líneas históricas y luego se desactiva
    When un usuario autorizado revisa un pago pasado
    Then ve la plataforma histórica y el importe original
    And no puede seleccionar la plataforma en una operación nueva

  Scenario: Renombrar plataforma conserva nombre histórico
    Given una plataforma ya asociada a pagos anteriores
    When su administrador cambia el nombre visible
    Then los pagos anteriores conservan su representación histórica
    And las líneas nuevas muestran el nuevo nombre sin reescritura retroactiva

  Scenario: Operación fiscal independiente del pago
    Given un pago comercial registrado y una autorización fiscal pendiente
    When se consulta la operación
    Then los estados financiero y fiscal siguen independientes
    And la recuperación fiscal no crea otro cobro ni altera Caja

  Scenario: Comercio sin Portal de Proveedores
    Given un tenant general que no habilitó Portal B2B
    When configura medios y registra pagos
    Then usa el mismo núcleo, catálogos y reglas tenant que cualquier comercio

  Scenario: Comercio proveedor usa las mismas líneas
    Given un tenant proveedor usa una operación del Portal
    When registra una línea de pago autorizada
    Then se usa el mismo FormaPago y se aplican las mismas reglas financieras

  Scenario: Configuración conserva sólo los defaults existentes
    Given un comercio con defaults actuales de venta y compra
    When administra la disponibilidad general de medios
    Then no aparecen preferencias persistidas nuevas para cobros, gastos o devoluciones
    And las reglas particulares de cada operación siguen aplicándose

  Scenario: Dos líneas del mismo medio e importe se preservan
    Given una venta por $40.000
    When agrega dos líneas de Transferencia de $20.000 cada una
    Then se guardan dos FormaPago.Id diferentes, ambas de $20.000
    And ninguna capa las combina o deduplica por medio, importe o comprobante

  Scenario: Metadato admitido se persiste o se rechaza explícitamente
    Given un flujo declara soportar subtipo, tarjeta, plataforma o referencia
    When el cliente envía ese metadato y confirma la operación
    Then el writer lo persiste ligado a la línea correcta
    And un dato no soportado se rechaza con error en vez de ignorarse silenciosamente

  Scenario: Referencia de otra sucursal o tenant no se acepta sin autorización
    Given una línea incluye plataforma, tarjeta u otra referencia fuera del tenant o alcance autorizado
    When la API valida la operación
    Then rechaza la transacción completa sin escritura parcial ni filtración de datos

  Scenario: Datos sensibles de tarjeta se rechazan
    Given un cliente intenta enviar PAN completo, CVV, PIN o credenciales
    When la solicitud llega a cualquier writer de pago
    Then el writer no los persiste ni devuelve en respuesta, logs o representación
    And aplica el contrato de error definido por la corrección de Seguridad

  Scenario: Crédito originado, cobrado y pendiente son medidas distintas
    Given se originan $500.000 de crédito en diciembre, se cobran $200.000 en enero y quedan $850.000 pendientes
    When se consultan indicadores por período y saldo actual
    Then diciembre mantiene $500.000 originados
    And enero muestra $200.000 cobrados y el saldo muestra $850.000 a la fecha
    And el cobro posterior no reduce el histórico de crédito originado

  Scenario: Sesión de Caja que atraviesa dos días
    Given una sesión comienza el primer día y cierra el día siguiente
    When se consultan flujos de un solo día y el arqueo de la sesión
    Then el período incluye sólo operaciones ocurridas dentro de ese rango horario
    And no presenta el snapshot completo de cierre como flujo diario

  Scenario: Las plataformas no cambian el efectivo físico
    Given hay líneas de Transferencia asociadas a plataformas distintas y una tarjeta
    When se calcula el efectivo esperado
    Then sólo cuentan entradas/salidas clasificadas como efectivo físico
    And la plataforma no convierte ni excluye efectivo por sí sola

  Scenario: Compatibilidad con las tres modalidades de Caja
    Given un comercio usa TURNO_UNICO, COMPARTIDA o POR_USUARIO
    When registra líneas de pago desde un flujo comercial autorizado
    Then cada modalidad consume el mismo núcleo y conserva actor, sucursal y FormaPago.Id
    And no se genera un sistema paralelo ni se restringe por Tenant.Tipo o Portal

  Scenario: Recuperación fiscal conserva caja y snapshot
    Given una operación con pago quedó fiscalmente pendiente al cerrar la caja
    When la factura se autoriza o recupera después
    Then no se altera FormaPago, arqueo, efectivo esperado, snapshot ni estado de la caja cerrada
    And no se crea un segundo evento financiero

  Scenario: Snapshot de cierre conserva su versión
    Given una sesión cerrada contiene un snapshot ResumenFinancieroCierre v1
    When PAGO añade plataforma o subtipo en operaciones nuevas
    Then lectores existentes preservan la interpretación del snapshot v1
    And Caja define explícitamente cualquier versión futura sin reescribir cierres anteriores

  Scenario: Migración y retirada de contratos legacy son verificables
    Given existe una codificación o writer legacy de preferencias
    When el plan propone migrarlo o retirarlo
    Then identifica su origen, escritores, lectores, adaptador temporal y condición de retiro
    And no aplica backfill ambiguo ni deja dos contratos permanentes de escritura

  Scenario: No se mantienen flujos de pago paralelos sin responsabilidad
    Given existen componentes de pago activos y PaymentModal sin consumidor identificado
    When se completa el plan de evolución
    Then se unifican sólo validaciones o piezas compartidas con beneficio verificable
    And PaymentModal queda asignado a reutilización o retiro seguro con sus tests
    And no se crea una segunda implementación de pagos por operación
```

## 22. Estrategia de pruebas (para el plan futuro)

La spec exige que el plan proponga pruebas, pero no ejecuta tests ahora. Incluirá:

- Unitarios de disponibilidad general por tenant, elegibilidad por operación, defaults válidos y decodificación de valores legacy por fuente.
- API de pertenencia tenant, permisos, validación de tipos, importe, referencias de tarjeta/plataforma y rollback completo.
- Contratos para dos líneas del mismo `TipoPago`, identidad independiente y suma de importes.
- Pruebas de regresión de venta, cobro diferido, Cuenta Corriente, compra, pago proveedor, gasto, NC y ND, en conjunto con los owners.
- Pruebas de no doble conteo entre FormaPago, Movimiento, Comprobante, DetalleCaja y acumuladores.
- Compatibilidad de pagos históricos sin plataforma/tipo de tarjeta y plataforma desactivada/renombrada.
- Seguridad de ausencia de PAN/CVV/PIN en nuevas escrituras, respuestas, logs, tickets y email, sin fixtures sensibles reales.
- Fiscales simuladas/contractuales sin llamar ARCA real; casos concurrentes o idempotentes de integraciones sólo cuando esa futura spec exista.
- Pruebas visuales de pago simple, mixto, errores, defaults y plataformas con campos opcionales; escritorio y móvil.

## 23. Riesgos y controles

| Riesgo | Control funcional |
|---|---|
| Interpretar 0/default según un endpoint distinto | Mapear cada valor a su origen y congelar el contrato por endpoint antes de escribir o migrar. |
| Deshabilitar medio y ocultar referencias históricas | Separar estado disponible para nuevos usos de visibilidad histórica; impedir borrado de opción referenciada. |
| Doble conteo por agrupar medio y plataforma | Clasificar cada identidad `FormaPago.Id` una vez y derivar cada reporte de una consulta/agregado con fuentes definidas. |
| Medio, plataforma o canal usado como equivalentes | Validar combinaciones semánticas y mostrar cada dimensión por separado. |
| Almacenar tarjeta sensible | No capturar PAN/CVV/PIN; preservar el histórico sin inspeccionar datos reales; revisión de seguridad separada. |
| Más campos ralentizan caja | Mantener flujo simple; mostrar detalles sólo cuando medio/contexto los necesita. |
| Cambios cruzados Caja/Fiscal/CTA | Ownership serial por archivo y aprobación de spec dueña antes de alterar contratos financieros. |
| Falsas afirmaciones de confirmación/acreditación | Etiquetar como registro manual; sólo integración futura puede aportar estado externo verificable. |
| Intento de Tesorería dentro del catálogo | Separar destino, saldos, liquidaciones y conciliación a una spec futura. |

## 24. Dependencias, coordinación y orden funcional recomendado

### Dependencias y archivos compartidos

| Owner | Archivos/contratos que probablemente se coordinen después | Límite |
|---|---|---|
| Núcleo de pagos | `prisma/schema.prisma`, nueva migración futura si se aprueba catálogo, `src/lib/constants/comprobantes.ts`, `src/lib/services/comprobantes.ts`, `src/app/api/tarjetas/route.ts`. | `TipoPago` y `FormaPago` permanecen únicos; sólo un responsable edita schema/migración a la vez. |
| Configuración general | `src/components/configuracion/ventas/ConfiguracionCaja.tsx`, `src/components/configuracion/VentasTab.tsx`, `src/hooks/useConfiguracion.ts`, `src/app/api/configuracion/route.ts`, rutas `admin/configuracion/*`. | Coordinar con SPEC-CAJA-001 T05/T05C; PAGO-P02 está aprobado pero sus valores ambiguos no se convierten sin resolver el contrato de origen. |
| Venta/Compra | `src/components/ventas/VentaFooter.tsx`, `src/components/compras/CompraFooter.tsx`, `src/lib/ventas/crearVenta.ts`, `src/lib/compras/crearCompra.ts`. | Permitir líneas repetidas sin alterar el monto comercial ni contratos de Caja. |
| Cobros/Gastos | `src/components/cobros/CobrarModal.tsx`, `src/components/cobros/CobrosScreen.tsx`, `src/components/gastos/GastosView.tsx`, APIs `cobros`, `gastos`, Cuenta Corriente y servicios CTA. | Mantener deuda distinta de flujo de dinero y acceso tenant/sucursal. |
| NC/ND y Fiscal | `src/app/api/comprobantes/nota-credito/route.ts`, `nota-debito/route.ts`, Fiscal-003/004/005. | No redefinir momento del dinero ni autorización fiscal. |
| Caja | `src/lib/caja/resumenFinanciero.ts`, `src/lib/caja/ganancias.ts`, `ReporteCajaImprimible`, `emailCierre`. | Mantener snapshots actuales; no contar dos veces las dimensiones. |
| Analíticas | `src/app/(dashboard)/analiticas/page.tsx`, dashboard, `GraficaPagos.tsx` y consultas/hooks. | Owner: backlog analítica general, sin crear SPEC integral. Corregir Cuenta Corriente incluida indebidamente en cobranzas, deuda real cobrada, NC en períodos sin ventas, conteo de operaciones vs líneas vs importes, ganancia vs efectivo, filtros de fecha/sucursal y reporte por medios. Evidencia de cierre: consultas identificadas, casos por período/sucursal y reconciliación por `FormaPago.Id` sin doble conteo. T17 de Caja corrige sólo el email de `Caja.Ganancia`; no rediseña Analytics. |

### Orden funcional (no es plan ni task.md)

1. Resolver en el plan los contratos históricos de configuración y migración (tarea propia, ex CAJA-001 T05C); las decisiones funcionales P01/P02/P06 están aprobadas.
2. Definir diseño físico compatible para disponibilidad, plataforma, historial de nombre y subtipo de tarjeta, incluyendo migración y transición de todos los writers/lectores.
3. Resolver SEC-TARJETA-01 P0 como hardening de Seguridad, independiente de implementar PAGO, y completar inventario por flujo de metadatos y consumidores.
4. Implementar de forma coordinada líneas repetidas y clasificador con los owners de Caja/ventas/CTA; preservar transacciones, snapshots y las tres modalidades.
5. Completar luego interfaces/reportes y retirar componentes o escritores legacy sólo bajo condiciones verificables. Integraciones externas y Tesorería permanecen fuera.

## 25. Decisiones técnicas y evidencia pendiente

No quedan decisiones funcionales PAGO-P01…P07 abiertas. Antes de comenzar la implementación, el plan debe resolver y documentar:

- Contrato canónico por fuente para preferencias 0/null/1–5, consumidores a migrar, adaptador transitorio y condiciones de retiro; valores ambiguos no se convierten sin evidencia.
- Esquema/migración de disponibilidad general por tenant, catálogo de plataformas, referencia opcional por pago, preservación de nombre histórico y subtipo tarjeta nullable para legados.
- Compatibilidad de nulabilidad Prisma y transición de todos los servicios/API/UI que leen o escriben tarjeta; sin rutas indefinidas que omitan el subtipo requerido para pagos nuevos.
- Campos admitidos por cada writer/operación y su persistencia real; rechazo de cualquier payload no soportado.
- Responsabilidad transitoria de `Movimiento`, `DetalleCaja`, acumuladores de Caja y snapshot v1; evidencia de consumidores y owner/condición para retirar escrituras redundantes.
- Mantener el hallazgo de `PaymentModal` sin consumidor de la revisión previa; en el plan SDD asignar owner y condición de retiro/extracción segura, comprobando referencias sólo ante cambios posteriores y sin repetir auditoría general.
- Alcance de la revisión preventiva de Seguridad (handlers, validación, almacenamiento, serialización, logs, impresiones y email) y eventual tratamiento histórico separado.
- Contratos temporales de API/errores y condiciones de regresión/migración; no introducir sistema paralelo ni coerción silenciosa.

La revisión inicial de AUD-PAGO-01 fue acotada; el contraste completo posterior se realizó en REV-CRUZADA-01A y la revisión independiente fiscal/caja en REV-CRUZADA-01B. Sus hallazgos se integraron sin repetir auditoría general y sus referencias se conservan en CAJA-PLAN-02, esta spec y `docs/ROADMAP.md`; documentar no implica implementación. Las decisiones D01…D09 y P01…P07 permanecen aprobadas.

## 26. Índices, dependencias y roadmap

Los índices y el roadmap quedan actualizados por CONSOLIDACION-FINAL-01. Tras la aprobación humana de esta spec, su owner documental podrá preparar plan/task; el registro presente no representa implementación:

- `SPEC-PAGO-001` consta una sola vez en el índice maestro y se enlaza desde el mapa de dependencias por su relación con Caja, CTA, Fiscalidad y Analíticas; se conserva su ubicación independiente del Portal.
- `docs/ROADMAP.md` registra el estado de aprobación, los owners CTA/Analytics y SEC-TARJETA-01; ninguna spec se marca implementada.
- Mantener la matriz de dependencias sin alterar gates ni crear ciclos: FISC-003 sí es gate productivo de modalidades de caja; FISC-004/005 no las bloquean.

## 27. Estado de preparación

La versión 0.3.0 queda consolidada para aprobación humana; no declara funcionalidades implementadas. PAGO-D01…D09 y PAGO-P01…P07 siguen preservadas. La matriz separa reutilización, correcciones, ampliaciones, creación justificada, compatibilidad y retiro futuro. No se crean `plan.md`, `task.md`, APIs, modelos, migraciones ni integraciones; la entidad conceptual de plataforma manual está definida por la spec aprobada funcionalmente, pero el diseño físico queda al futuro plan y no implica integración técnica. No se ejecutaron pruebas, consultas de base de datos ni accesos a producción. La implementación requiere aprobación documental, plan/tareas y gates de sus owners.
