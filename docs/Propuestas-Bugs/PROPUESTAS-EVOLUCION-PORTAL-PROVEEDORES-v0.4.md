# PuntoX — Propuestas de evolución del Portal de Proveedores

**Versión:** 0.4 — Consolidación revisada, priorizada y trazable  
**Fecha:** 8 de diciembre de 2026  
**Estado:** ninguna propuesta aprobada para implementación  
**Investigaciones:** AUD-PROV-01 (Antigravity) y AUD-PROV-02A–F (Codex)  
**Revisión editorial:** comparación directa con v0.1 y v0.3, y contraste con los ocho informes originales.

## 1. Propósito y resumen ejecutivo

Este documento reúne dos perspectivas de investigación sobre el Portal de Proveedores. Busca preservar las decisiones acertadas del diseño existente, resolver inconsistencias antes de construir los flujos afectados y evaluar nuevas funcionalidades que aporten valor a proveedores y comercios. No sustituye las specs aprobadas ni pretende ampliar automáticamente el MVP.

El principal potencial de PuntoX es conectar la gestión comercial de ambas partes: el proveedor registra pedidos, ventas, entregas y cobros; la tienda puede recibir la mercadería y registrar su compra, conversión de unidades y movimientos correspondientes. La combinación de ERP y canal B2B es una hipótesis de diferenciación comercial prometedora, no una exclusividad de mercado demostrada.

**Propuesta de discusión:**

- Proteger primero la integridad de stock, caja, numeración e importes, sin interferir con el refactor en curso.
- Resolver contradicciones de estados, permisos y funcionamiento offline antes de desarrollar esos módulos.
- Priorizar mejoras de uso frecuente: repetir pedidos, condiciones comerciales por cliente, recepción con alertas, bonificaciones, reposición sugerida y cobranzas.
- Evaluar desde ahora las consecuencias del tipo de tenant exclusivo y el depósito único; no construir multi-depósito o roles duales sin demanda concreta.
- Incorporar analíticas operativas y automatizaciones sencillas antes de optimizadores, predicciones o un WMS completo.

### 1.1. Prioridades recomendadas — lectura rápida

**Criterio de priorización:** preservar el MVP y concentrar las primeras decisiones en integridad, facilidad de compra y continuidad operativa. La prioridad no equivale a aprobación ni a urgencia de programar todo hoy. Se asigna según riesgo de pérdida de datos o dinero, frecuencia de uso, valor comercial esperado, dependencias y costo de corregir el diseño más adelante. No hay mediciones de clientes ni estimaciones de esfuerzo validadas; por eso no se utilizan puntuaciones numéricas ficticias.

#### 🔴 P0 — Resolver o verificar antes del flujo afectado

| Referencia | Prioridad concreta | ¿Por qué? | Acción recomendada |
|---|---|---|---|
| TEC-01, TEC-08 | **Stock atómico y pruebas concurrentes** | Un mismo inventario alimentará mostrador, B2B y calle. Una venta por encima de la disponibilidad compromete pedidos y confianza. Ambos agentes identificaron la ventana de carrera; no fue reproducida. | Verificar protecciones SQL, corregir si corresponde y probar en PostgreSQL aislado antes de reservas B2B. |
| TEC-02, TEC-06 | **Caja por tenant y sucursal** | Puede imputarse una operación a otra caja o bloquear cierres por pendientes ajenos. Afecta dinero y continuidad operativa. | Completar las tareas ya previstas en la especificación; no abrir una implementación duplicada. |
| TEC-05 | **Numeración concurrente** | Una inicialización simultánea puede generar conflictos o contadores duplicados si las restricciones efectivas no protegen el caso NULL. | Verificar migraciones y garantizar una clave efectiva única y operación atómica antes de intensificar concurrencia. |
| TEC-03, TEC-07 | **Importes e idempotencia** | Un subtotal incorrecto o un reintento duplicado puede alterar facturas, stock y deuda. El alcance exacto de las protecciones actuales está pendiente. | Definir cálculo de servidor y contratos de reintento antes de facturar pedidos B2B o automatizar cobros. |
| DIS-01, DIS-12 | **Coherencia de la máquina de estados** | Los dos agentes confirmaron la contradicción entre D18 y SIS-5. Resolverla antes evita que módulos distintos apliquen reglas incompatibles. | Ajustar el contrato común antes de construir las transiciones afectadas; conservar la máquina única especificada. |
| DIS-02–05, DIS-13/14, OFF-01 | **Contratos de calle, rendición y offline** | Permisos, entrega, pago, stock y sincronización se cruzan; una regla ambigua puede bloquear operaciones o duplicar movimientos. Varios puntos aún tienen evidencia parcial. | Cerrar las reglas y verificar los vacíos antes de implementar cada flujo de calle; no bloquear por ello los módulos independientes del MVP. |
| DIS-09/10 | **Ejecuciones de precios y cupos promocionales** | Una doble aplicación o liberación incorrecta puede perjudicar precios y disponibilidad. Codex no confirmó el detalle. | Verificación focalizada antes de desarrollar precios programados y promociones limitadas; corregir solo si se acredita la brecha. |

#### 🟠 P1 — Decisiones de arquitectura que conviene discutir ahora (sin implementar necesariamente)

| Referencia | Decisión prioritaria | ¿Por qué? | Recomendación |
|---|---|---|---|
| DIS-07 | **Tenant tienda/proveedor** | Un subdistribuidor puede necesitar comprar y vender en la misma red. Cambiar una identidad inmutable después podría impactar permisos y navegación. | Acordar casos reales antes de consolidar SPEC-PROV-002; mantener tipo único si alcanza al segmento inicial. |
| DIS-08, FUN-23 | **Depósito único** | Afecta reserva, despacho y promesa de entrega. Si los clientes iniciales usan varias bases, el supuesto actual puede ser insuficiente. | Mantener un depósito en V1 salvo necesidad concreta; acordar cómo se extendería el contrato. |
| FUN-03/04 | **Bonificaciones y escalas** | Son mecanismos comerciales relevantes para consumo masivo y afectan stock físico, factura, costo y recepción. Diseñarlos tarde puede obligar a revisar contratos de pedidos y promociones. | Acordar semántica antes de promociones; validar demanda y tratamiento fiscal. No construir combos complejos todavía. |
| FUN-07, FIN-04 | **Condiciones por cliente y crédito comprometido** | Los acuerdos individuales y pedidos aún no facturados pueden afectar el crédito disponible y la decisión de aceptar una venta. | Revisar reglas existentes, precedencia y consumo/liberación de crédito antes de cerrar el contrato de pedidos. |
| AUD-DIS-17/19, INV-EXT, AUD-ANA-01 | **Unidades, cantidades, historial y métricas** | Los errores de conversión y la pérdida de datos históricos serían difíciles de reparar cuando se agreguen devoluciones, reposición o analíticas. | Comprobar cobertura de las specs; preservar cantidades, costos y eventos necesarios sin crear modelos paralelos. |
| FUN-18 | **Alcance fiscal** | Si el segmento objetivo necesita percepciones o impuestos no cubiertos, el lanzamiento con ese segmento queda condicionado. | Consultar al contador antes del piloto afectado. Es una condición de cumplimiento, no una obligación universal ni una nueva spec. |

#### 🟢 P1 — Mejoras funcionales que recomendaría construir primero cuando sus dependencias estén listas

El orden es orientativo por valor para el MVP y no reemplaza el orden SDD. En particular, las mejoras de calle dependen de etapas posteriores.

| Orden sugerido | Propuesta | ¿Por qué la priorizaría? | Cuándo |
|---|---|---|---|
| 1 | **FUN-01 — Repetir pedido** | Reduce una tarea recurrente de compra y aprovecha el carrito existente; menor alcance que una recomendación predictiva. | Con pedidos Marketplace, revalidando precios y disponibilidad. |
| 2 | **FUN-07 — Condiciones comerciales por cliente** | Permite acuerdos particulares sin cambiar la política de toda la cartera; facilita gestionar clientes con diferentes riesgos de cobro. | Después de acordar el contrato de condiciones y crédito. |
| 3 | **FUN-08/11 — Retiro ágil y alertas de recepción** | Elimina pasos innecesarios en mostrador y ayuda a evitar remarcaciones por diferencias no revisadas. Refuerza el circuito proveedor–tienda. | Con entregas y recepción; validar que no existan ya los mismos atajos. |
| 4 | **FUN-02 — Reposición sugerida** | Aprovecha stock y equivalencias para simplificar pedidos frecuentes; ofrece un motivo para volver al Marketplace. | Tras recepción y asociación de artículos; sugerencia editable, no compra automática. |
| 5 | **FUN-03/04 — Bonificaciones y escalas básicas** | Alto valor potencial para proveedores de consumo masivo, condicionado a que los clientes realmente utilicen esas mecánicas. | Con promociones, una vez aprobado el diseño y criterio fiscal. |
| 6 | **FUN-12 — Recordatorios de vencimiento** | Reduce seguimiento administrativo repetitivo y puede mejorar cobranza sin una integración bancaria completa. | Cuando saldo, vencimiento y estados de cobro sean confiables. |
| 7 | **FUN-31/32, AUD-ANA-02 — Cumplimiento, clientes inactivos y excepciones** | Ayuda al responsable a identificar problemas y actuar, en vez de mostrar únicamente estadísticas. | Con datos operativos suficientes y definiciones de métricas acordadas. |
| 8 | **AUD-INV-02, AUD-LOG-02 — Escaneo y seguimiento de entregas** | Puede reducir errores de preparación y consultas de clientes; no exige un WMS completo ni GPS continuo. | Piloto con volumen real, revisando capacidades ya previstas. |

**Candidatas P1 condicionadas:** FUN-09 (catálogo público) si la adquisición de clientes sin cuenta es estratégica; DIS-06 (suplencia de caja) y AUD-LOG-01 (custodia) antes de operar calle con cambios de turno/responsable; FUN-17 si se aceptan cheques y falta reversión por rechazo posterior; FIN-01/02/04 si se verifican brechas en los contratos financieros. Su posición depende del segmento y del flujo a habilitar.

#### ⚪ P2/P3 — No ampliar el MVP automáticamente

- **Pagos digitales y conciliación avanzada (FUN-13–16):** útiles, pero dependen de correlación, reintentos, conciliación, comisiones, pagos tardíos y reversión. Preparar el contrato cuando sea necesario; construir según volumen y demanda.
- **Comparador y combos (FUN-10/05):** requieren equivalencias comerciales, reglas de promociones y datos confiables. Primero validar adopción del Marketplace básico.
- **Lotes/FEFO, multi-depósito y logística avanzada (FUN-19/20/22–24):** alto impacto en operaciones y datos. Adelantar únicamente si son indispensables para clientes objetivo; evaluar el diseño sin implementar infraestructura especulativa.
- **Rentabilidad avanzada, predicciones y venta cruzada (FUN-28–30/33/34):** preservar datos y empezar por métricas transparentes. Evitar presentar rentabilidad neta o recomendaciones predictivas sin información suficiente.
- **Facturación en calle y COT (FUN-26/27):** mantener el alcance acordado cuando sea legal y operativo; reevaluar con asesoría según jurisdicción y actividad.

**Recomendación para la planificación:** aprobar primero qué segmento atender, qué correcciones necesita el núcleo y qué decisiones de arquitectura cerrar antes de las specs afectadas. Elegir luego entre tres y cinco mejoras P1 para el primer ciclo comercial, sin convertir el resto del inventario en compromisos. Todas quedan pendientes de consenso.

## 2. Referencia, alcance y límites

- Repositorio: [BoschiAlbano/PuntoX](https://github.com/BoschiAlbano/PuntoX).
- Base auditada: [`c7292b4`](https://github.com/BoschiAlbano/PuntoX/commit/c7292b40373ff52215a29b4fab0e54ea775a26ca). GitHub confirmó el 08/12/2026 que `master` sigue en ese commit (0 commits de diferencia).
- HEAD local informado: `c1044f10`, rama `Varela-features-v1`, un commit por delante de su rama remota; eliminación de `scratch.ts`. No se verificó el estado local directamente durante esta consolidación ni se accedió a cambios locales no publicados.
- El índice describe 26 specs numeradas: 25 aprobadas (dos fiscales pospuestas) y una descartada. Los informes usan conteos de «activas» no uniformes; para planificación prevalece el índice del repositorio, no esa cifra.
- `SPEC-VENT-001`: tareas 1–5 de 9 completadas según ambos informes; tareas 6–9 pendientes. Las demás capacidades del portal se encuentran principalmente en diseño.
- Antigravity informó 395 tests focalizados aprobados con mocks y TypeScript sin errores. Codex hizo revisión estática, sin repetir tests. No hubo pruebas reales concurrentes, E2E ni validación de PostgreSQL, Supabase o ARCA. La consolidación no ejecutó pruebas ni verificó cada línea de código independientemente.
- No hubo entrevistas a usuarios, mediciones de demanda, pruebas de competidores ni validación normativa independiente. Las referencias de mercado de Antigravity son orientativas. Las obligaciones fiscales requieren análisis por jurisdicción, operación y condición tributaria, no por tamaño de empresa.
- La base disponible es compartida con producción según el contexto de trabajo. No ejecutar migraciones, seeds o pruebas de escritura sobre ella. Antes de pruebas de integración se necesita un entorno aislado acordado.

### Convenciones de lectura

**A** = Antigravity; **C** = Codex. **Confirmado estático** significa evidencia documental o de código, no reproducción. **Parcial** = evidencia incompleta. **Planificado** = la corrección ya figura en el trabajo aprobado. **Pendiente de verificación** = no se afirma ausencia o falla. Las prioridades y alternativas de este documento son propuestas de consolidación, no decisiones aprobadas del proyecto.

Prioridades: **P0** integridad o contrato que debe resolverse antes del flujo afectado; **P1** alto valor para una primera versión utilizable; **P2** evolución posterior; **P3** condicionada por demanda o especialización. «Preparar diseño» no autoriza agregar tablas, campos ni abstracciones prematuramente.

### 2.1. Estado documentado por etapa y dependencias

Esta tabla conserva el mapa de avance del informe A1. No equivale a un relevamiento nuevo del checkout ni de la instalación en producción. El número es el de la spec en el índice; el orden efectivo lo define el README del portal.

| Etapa | Specs / capacidades | Estado en la referencia auditada |
|---|---|---|
| 0 — Núcleo | 1: `SPEC-VENT-001` orquestación de compras/ventas; 26: `SPEC-CAJA-001` caja compartida; 2: `SPEC-PROV-002` tenant proveedor | Spec 1 en curso (5/9); 26 y 2 aprobadas, sin implementación propia acreditada. |
| 1 — Comercio B2B | 3: plazo de pago y deuda vencida; 6: vínculos; 7: publicaciones; 8: pedidos/reserva; 9: pedidos/venta | Aprobadas; no se acreditan modelos y rutas propias implementadas todavía. |
| 2 — Entregas y recepción | 10: fecha y zonas de entrega; 25: devolución no fiscal; 11: entregas/hoja de carga; 12: recepción tienda; 13: devoluciones/cambios | Aprobadas; sin implementación propia acreditada. |
| 3 — Marketplace y fidelización | 14: directorio/verificación; 15: seguir/comunicados; 16: promociones; 17: precios programados | Aprobadas; sin implementación propia acreditada. |
| 4 — Calle | 18: preventa/cartera; 19: calle/preventista (por partes); 20: reparto/caja; 22: autoventa; 24: sin conexión | Aprobadas; sin implementación propia acreditada. |
| Transversal | 21: `SPEC-STOCK-001` transferencias | Aprobada; verificar dependencias reales de disponibilidad y carga antes de planificar. |
| Fiscal | 4 y 5: `SPEC-FISC-001/002` | Aprobadas en diseño, pospuestas hasta validación contable (`FISC-3`). |
| Excluida | 23: `SPEC-CALLE-005` impresión Bluetooth | Descartada para el alcance vigente; no reintroducir automáticamente. |

**Desglose de SPEC-VENT-001:** tareas 1–2, caracterización del comportamiento de compras y ventas; tareas 3–4, extracción de `crearCompra()`/`crearVenta()`, esquema de compra, errores y opción `descuentaStock`; tarea 5, sucursal explícita por `x-sucursal-id` o default validado. Pendientes en la referencia: tarea 6, `buscarCajaAbierta()`; tarea 7, apertura de caja (`CAJA-4`) y cuentas corrientes de cliente/proveedor; tarea 8, notas de crédito/débito, gastos y cobros diferidos; tarea 9, E2E y cierre documental. Las tareas pendientes no deben duplicarse como nuevas iniciativas.

**Fuente y estado de pruebas:** A1 reportó `npx vitest run src/lib/ventas src/lib/compras src/lib/errors src/app/api/comprobantes src/app/api/compras`: 10 archivos, 395 pruebas aprobadas, y `npx tsc --noEmit`: cero errores. Entre los grupos figuran 90 tests de `crearVenta`, 36 de `crearCompra`, 125 de la ruta de comprobantes y 67 de compras. Se comprobaron contratos de caracterización, sucursal explícita, filtros de tenant y rollback simulado del gancho; los mocks no reproducen contención real ni garantizan todas las restricciones de PostgreSQL. C5 no ejecutó pruebas; el presente documento tampoco.

### 2.2. Dictámenes originales y alcance de la recomendación

A1 emitió **GO condicionado para continuar el desarrollo** y **NO-GO para desplegar el estado intermedio auditado**: completar tareas 6–9 de orquestación, proteger stock antes de reservas/facturación B2B y aclarar inconsistencias de calle antes de sus planes. También citó bloqueantes de producción del ROADMAP (homologación ARCA, transparencia fiscal Ley 27.743, límites finales de planes SaaS y medidas posteriores al incidente del 26/11/2026). Estos últimos son referencias documentales del informe, no verificaciones normativas ni auditoría nueva de seguridad.

C5 confirmó la ventana de carrera en stock, la inicialización concurrente de contadores y los filtros de caja insuficientes, con las limitaciones descritas en TEC. No emitió un dictamen de despliegue independiente. La recomendación de consolidación es **continuar el diseño y desarrollo controlado**, evitando desplegar flujos incompletos o ejecutar pruebas de escritura contra la base compartida. No hay una autorización de salida a producción en este documento. El timeout de Prisma queda condicionado a mediciones; no se adopta automáticamente la sugerencia de ampliarlo a 30 segundos.

## 3. Fortalezas que conviene mantener

| Decisión actual | Valor |
|---|---|
| Extracción de `crearVenta` y `crearCompra` antes del portal | Reutiliza reglas comerciales y reduce duplicaciones. |
| Gancho transaccional `alConfirmar` | Permite efectos locales atómicos junto con comprobantes; no debe realizar llamadas externas lentas. |
| Máquina de estados común SIS-5 y eventos de pedido | Favorece coherencia y trazabilidad entre módulos. |
| Stock físico, reservado y en calle diferenciados | Evita disponibilidades ficticias si los movimientos se protegen de forma atómica. |
| Pedidos internos para clientes sin PuntoX | Permite adopción gradual sin obligar a toda la cartera a registrarse. |
| Precio acordado y conversión bulto/unidad | Reduce doble carga y discrepancias de recepción; preservar snapshots y factores. |
| Facturación centralizada en caja y operación móvil por etapas | Reduce complejidad inicial; su adecuación fiscal y operativa depende del caso de uso. |
| SDD incremental, caracterización y pruebas | Facilita coordinar cambios y mantener contratos; complementar mocks con pruebas de integración aisladas. |

### 3.1. Mapa funcional y enfoque comercial

**Actores:** administración del proveedor (publicaciones, revisión de pedidos, preparación, devoluciones y cargas); caja (facturación, cobros, rendiciones y correcciones); mostrador (POS); preventista, repartidor y autoventa (pedidos, entregas, cobros y mercadería en calle); tienda compradora (recepción, asociación de artículos y conciliación); superadministración (alta y verificación). La separación de funciones es una fortaleza, aunque permisos y depósitos deben completarse según DIS-02/03.

```text
Vínculo comercial / invitación
  → catálogo y listas de precios por cliente
  → carrito por proveedor, mínimos, múltiplos y reserva
  → pedido B2B y facturación en el núcleo comercial
  → carga / retiro / reparto, entrega total o parcial y cobro
  → rendición y resolución de diferencias
  → recepción en tienda, equivalencia bulto–unidad, costos y precios
  → devoluciones / cambios / conciliación de documentos y pagos
```

La arquitectura separa `src/lib/ventas/` y `src/lib/compras/` de Marketplace (SIS-4), permite extender operaciones locales mediante `alConfirmar(tx, comprobante)` y propone `TRANSICIONES`/`transicionarPedido()` con `PedidoB2BEvento` inmutable (SIS-5). El diseño contempla pedidos `INTERNO` para clientes que no usan PuntoX, links de comprobantes y operación de calle con `REMITO_ENTREGA` y facturación en caja. El futuro catálogo por link es una **extensión** de esa estrategia, no una capacidad ya implementada.

**Hipótesis de diferenciación a validar:** reducir doble carga de pedidos, compras y facturas, integrar el abastecimiento con el stock de la tienda, mantener un ecosistema abierto a distintos proveedores y permitir adopción progresiva sin exigir que toda la cartera use el ERP. Son ventajas plausibles del diseño, no afirmaciones de exclusividad ni resultados comerciales medidos.

## 4. Integridad técnica del núcleo (TEC)

Las rutas son relativas al repositorio auditado. Los números de línea pueden cambiar; revisar el commit antes de implementar.

| ID | A / C | Evidencia y riesgo | Propuesta y momento |
|---|---|---|---|
| TEC-01 | Confirmado / confirmado estático | `src/lib/ventas/crearVenta.ts:116–216,304`; `src/lib/services/comprobantes.ts:242–281`. Lectura de stock antes de transacción y decremento sin condición visible. Dos ventas podrían superar disponibilidad. No verificadas todas las restricciones SQL. | **P0**. Actualización condicional o bloqueo transaccional, incluyendo reservas, combos y stock en calle. Rechazo de negocio si no hay disponible. Antes de reservas B2B. |
| TEC-02 | Confirmado planificado / ya contemplado | `crearVenta.ts:278–285`, `src/lib/compras/crearCompra.ts:68–75`, `orquestacion-venta-compra/task.md:83–93`. Caja por usuario sin filtros explícitos de tenant y sucursal. Cruce de tenant no demostrado. | **P0**. Completar tareas 6–8 y probar aislamiento por sucursal/tenant; no duplicar el trabajo en curso. |
| TEC-03 | Confirmado / parcial | `crearVenta.ts:219–271`, `crearCompra.ts:97–110`, `src/lib/validations/compra.schema.ts`. Subtotales recibidos; C no verificó todo el recálculo. A también indica actualización de costos/listas desde el body (`crearCompra.ts:200–232`). | **P0 antes de B2B**. Validar aritmética y permisos del precio, redondeo e impuestos en servidor. Respetar precios manuales autorizados y snapshots acordados, no sustituirlos ciegamente por precios vigentes. |
| TEC-04 | Riesgo potencial / parcial | `crearVenta.ts:304–470`, `crearCompra.ts:113–343`. Compra usa 30 s; A señala timeout por defecto de 5 s en venta. La transacción incluye numeración, detalles, stock, caja, snapshot (`tomarFotoComprobante`) y el gancho; ARCA se ejecuta fuera de ella. | **P1 condicionada a medición**. Medir latencia, locks y consultas; limitar `alConfirmar` a efectos atómicos locales. No aumentar timeout automáticamente. |
| TEC-05 | Confirmado / confirmado estático | `src/lib/services/contadores.ts:38–66`, `prisma/schema.prisma:705`. findFirst/create/update; unicidad compuesta con `SucursalId` nullable. C agrega riesgo por semántica de NULL. Ambos servicios usan `sucursalId: null` para la numeración interna global por tenant según A; no es un error por sí mismo. Migraciones reales no verificadas. | **P0** antes de concurrencia intensiva. Comprobar índices SQL, clave efectiva no nullable o índices adecuados, inicialización/incremento atómicos y reintentos. Separar numeración interna y fiscal. |
| TEC-06 | Confirmado planificado / confirmado | `src/app/api/caja/route.ts:926–941`. Conteo de pendientes por tenant sin sucursal. | **P0 antes de caja multi-sucursal**. Alinear con SPEC-CAJA-001 D6 y probar pendientes de otra sucursal. |
| TEC-07 | Pruebas insuficientes / parcial | POST ventas/compras, estados de reproceso fiscal y specs de calle. No se acreditó clave idempotente común ni se reprodujo duplicación. | **P0 antes de reintentos automáticos**. Definir identidad de operación, unicidad, resultado persistido, conflicto de payload y tratamiento de reintentos en ventas, cobros y pedidos. |
| TEC-08 | Brecha / confirmado alcance insuficiente | `task.md:23–26,59–66`, tests de venta/compra/API con mocks. No se descartó que existan otras pruebas. | **P0 para validar TEC-01/05**. Integración real aislada con PostgreSQL, sin usar producción. |
| TEC-09 | Confirmado / parcial | `crearVenta.ts:278–301,317–320,442,468`, `src/lib/errors/respuestaTexto.ts`. Error común y rama aparentemente inalcanzable. | **P2**. Verificar mapper, uniformar errores de dominio y eliminar redundancia con pruebas de contratos. |
| TEC-10 | Riesgo futuro / parcial | SPEC-PROV-006 D10/D12, `crearVenta.ts:472–512`, `comprobantes/route.ts:377`. ARCA post-transacción, aviso pendiente vía cron; A advierte demora hasta la corrida de las 06:00 si el reproceso manual no dispara aviso. Garantía de entrega no verificada. | **P1 antes de avisos B2B**. Definir recuperación persistente/deduplicada, estado autorizado y consulta ante timeout. Evaluar outbox si se necesita entrega durable. |

### Pruebas de aceptación sugeridas (no ejecutadas)

- Dos ventas simultáneas por última unidad: solo una confirma cuando stock negativo está prohibido; verificar también combos y reservas.
- Primera inicialización concurrente de numeración con y sin sucursal: contador único por ámbito, sin comprobantes duplicados, respetando semántica fiscal.
- Venta/compra en sucursal B con caja abierta en A: rechazo o selección correcta según spec; cierre de A no bloqueado por pendientes de B cuando corresponda.
- Repetición de la misma operación de venta, compra o cobro: sin duplicar efectos; misma clave con otro contenido debe rechazarse.
- Fallo en `alConfirmar`: rollback de comprobante, stock, caja y cuenta corriente.
- ARCA autoriza pero falla aviso: reconciliar resultado fiscal y recuperar notificación sin duplicados.
- Payload con subtotales inconsistentes: rechazo o recálculo según contrato, preservando ediciones autorizadas.

### 4.1. Precisiones para la verificación técnica

- **Stock:** la futura comprobación debe proteger el disponible de la spec (stock físico menos reservas y mercadería en calle), no solamente el campo físico. Proteger también componentes de combos, cantidades repetidas y transiciones de reserva a descuento para no descontar dos veces. Una comprobación previa a la transacción no alcanza por sí sola. Antes de elegir una implementación, verificar restricciones SQL reales y toda la trayectoria de movimientos.
- **Caja:** las rutas ya resuelven sucursal según tarea 5 (`comprobantes/route.ts:71–73`, `compras/route.ts:37–39` según A1). Una venta en B con caja abierta en A es el escenario de regresión que debe cubrirse. No hay evidencia suficiente de cruce real entre tenants. Mantener autorización de sucursal y pertenencia del usuario además de filtros explícitos.
- **Importes:** la compra compara medios de pago contra el subtotal con tolerancia 0,01 según C5. Eso no acredita coherencia aritmética entre cantidad, costo, descuento y subtotal. Validar además propiedad de `ListaPrecioId` y autorización para modificar costos/precios, especialmente al convertir un pedido B2B. A1 señala que no encontró prueba de una lista de otro tenant: es una prueba pendiente, no una fuga confirmada.
- **Contadores:** comprobar tanto inicialización por sucursal como ámbito global con `NULL`, incluyendo migraciones y restricciones efectivas. Un contador interno global puede ser una decisión legítima. No confundir requisitos de secuencia interna con numeración fiscal; no imponer una regla de «sin saltos» sin definir la semántica correspondiente.
- **Efectos externos:** la llamada fiscal posterior al commit evita mantener bloqueos durante ARCA. El aviso de stock bajo también es asíncrono (`crearVenta.ts:472–487`). Un fallo después del commit puede requerir reconciliación; antes de diseñar outbox, revisar mecanismos actuales, distinguir estado local/fiscal y definir entrega deduplicada. No prometer exactamente una notificación sin soporte de transporte.
- **Pruebas adicionales a TEC-08:** casos `CAJA-3/4/5` y rutas afectadas de tareas 6–8; dos operaciones concurrentes sobre una caja que se cierra; autorización de la lista de precios; fallo intermedio de persistencia externa y reintento fiscal; verificación de restricciones y rollback real. Todas son propuestas para un entorno aislado, no pruebas realizadas.

## 5. Inconsistencias y decisiones de diseño (DIS)

Todas las rutas de spec siguientes son relativas a `Specs/portal-proveedores/`.

| ID | Estado A / C | Evidencia y propuesta | Momento |
|---|---|---|---|
| DIS-01 | Confirmado / confirmado | `calle-sin-conexion/spec.md` D18 frente a `flujo-y-reglas.md` SIS-5 T1–T18: falta transición FACTURADO → ENTREGADO para entrega offline fuera de reparto. Definir transición y efectos o enviar a revisión; evitar doble baja/cobro. A también señala T5/EN_REVISION frente a STOCK-8/9. | **P0** antes de máquina de estados y sync afectados |
| DIS-02 | Confirmado / parcial | `calle-reparto-caja/spec.md` rutas gastos/rendición; `autoventa/spec.md` D2/D6. A detecta que las rutas de gastos y rendición exigen `calle_reparto:set` o `calle_preventa:set` y omiten `calle_autoventa:set` (A1, líneas de spec 234–235); C no confirmó toda la matriz. Crear matriz de acciones por perfil y recurso. | **P0** antes de calle |
| DIS-03 | Confirmado / parcial | `preventa-cartera/spec.md` D13, CALLE-8 y asignación `UsuarioSucursal`; A detecta falta de UI/endpoint para repartidores y autoventa exclusiva: `/api/portal-proveedor/preventa/preventistas` solo lista usuarios con `calle_preventa`. Definir usuario–carga–depósito y cambios de asignación. | **P0** antes de calle |
| DIS-04 | Confirmado / parcial | `autoventa/spec.md` §3/Q3, `calle-sin-conexion/spec.md` dependencias y `OperacionCalle.Tipo`. A detecta que falta `SPEC-CALLE-004` en dependencias y que `AUTOVENTA` y `ALTA_RAPIDA` no figuran en `OperacionCalle.Tipo`; C no encontró evidencia de soporte y lo confirma parcialmente. Definir cola, identidad, conflictos, stock y cobro; independiente de facturación fiscal offline. | **P0** antes de prometer autoventa offline |
| DIS-05 | Confirmado / parcial | `autoventa/spec.md` §5.1/D7/R4 y CTA-4: CONTADO se mapea a CONTRA_ENTREGA, con semántica de deuda. Aclarar cuándo se exige, registra y vence el pago; no elegir enum sin validar negocio. | **P0** antes de autoventa |
| DIS-06 | Limitación / decisión explícita | CAJA-7; `calle-reparto-caja/spec.md` escenarios 329–337. Solo quien abrió caja recibe rendición incluso compartida. Evaluar permiso específico de suplencia, auditoría y separación de responsabilidades. | **P1** antes de piloto calle/caja compartida |
| DIS-07 | Limitación / confirmado deliberado | PROV-D1 y `tenant-proveedor/spec.md` D1: TipoTenant único e inmutable. Evaluar compra/venta dual de subdistribuidor sin fragmentar identidad. | **P1** discutir antes de consolidar modelo |
| DIS-08 | Limitación / parcial | `pedidos-b2b-reserva/spec.md` Q9 y STOCK-12: depósito único, cambio bloqueado con pedidos activos. Mantener MVP; evaluar futura asignación por zona/sucursal y snapshot de despacho. | **P1** diseño; implementación según demanda |
| DIS-09 | Potencial / no verificable | `precios-programados/spec.md` §5.2, A líneas 83–85: cron `/api/cron/precios-programados` vs PATCH `APLICAR_AHORA` sobre el mismo cambio `PROGRAMADO`; A advierte además ejecución síncrona con más de 3.000 artículos (sin medición). Verificar transición condicional, solapamientos, reintentos, lotes y límites serverless. | **P0** antes de precios programados |
| DIS-10 | Potencial / no verificable | `promociones-proveedor/spec.md` D4, T10/T17. A señala posible falta de devolución de `UnidadesUsadas` al anular (T17) y deshacer entrega de autoventa (T10). Verificar liberación de cupo en ambos casos; evitar doble liberación. | **P0** antes de cupos promocionales |
| DIS-11 | Potencial / parcial | `seguir-comunicados/spec.md` D4/D7/D14/R3. Destinatarios únicos y cron de recuperación ya contemplados. Pendiente definir audiencia al programar o al iniciar envío y conservarla durante la ejecución/reintentos; A sugiere revisar estados `ENVIANDO`/`EnvioCompleto` y `FechaUltimaInvitacion`. El límite de una invitación cada 30 días ya está previsto; verificar persistencia y carreras, no dar por faltante todo el mecanismo. | **P1** antes de envíos masivos |
| DIS-12 | Confirmado / parcial | README, `directorio-verificacion/spec.md` D9/D10, `transferencias-stock/spec.md`: A señala que spec 14 usa `ZonaReparto` de spec 10 y que spec 21 necesita `src/lib/stock/disponible.ts` (spec 8) y `CantidadEnCalle` (spec 19); C no confirmó referencias exactas. Revisar mapa y contratos compartidos. | **P1** antes de planificar specs afectadas |
| DIS-13 | Potencial / parcial | `calle-reparto-caja/spec.md` D15/Q8–Q9: transferencia no acreditada, recibos mixtos, reemisión y cheque. Preservar vínculo PedidoB2B/EsperaFactura, cheques y recibos originales; reversión trazable. A también advierte creación concurrente de primera `RendicionCalle` ABIERTA entre cambio en caja y cobro/gasto en calle, reasociación de `Cheque` al reemitir recibos mixtos y backfill de `OperacionCalle` entre specs 20 y 24. | **P0** antes de rendiciones reales |
| DIS-14 | Potencial / parcial | `calle-preventista/spec.md` D19/R9–R10/Q12. Verificar limpieza de CantidadEntregada y estado ABIERTA de carga dentro de transacción. Movimientos idempotentes y atómicos. | **P0** antes de cargas reales |
| DIS-15 | Confirmado / parcial | `calle-sin-conexion/spec.md` D3/D5 y tipo UBICACION. Distinguir consultar ubicación descargada, capturar localmente y sincronizar actualización; evitar sobrescritura reciente. | **P1** antes de captura offline |

### 5.1. Puntos que requieren una definición concreta antes de planificar

| Referencia | Pregunta que debe quedar resuelta | Alternativa a evaluar, no decisión aprobada |
|---|---|---|
| DIS-01 | ¿Qué sucede si una entrega registrada offline llega cuando el pedido ya está facturado, pero no salió a reparto? ¿Y si cae en EN_REVISION con mercadería físicamente entregada? | Agregar transición específica a SIS-5 con precondiciones y efectos, o dirigir a revisión; evitar que T5 vuelva a reservar lo ya entregado. |
| DIS-02/03 | ¿Quién puede rendir, recibir rendición, registrar gastos, ver depósitos y cambiar carga/vehículo? | Matriz rol–acción–recurso, vigencia de `UsuarioSucursal` y validación de pertenencia en endpoints. |
| DIS-04/15, OFF-01 | ¿Cuáles son los tipos de operación offline aceptados? ¿Cómo se conserva una ubicación capturada y qué fecha gobierna cobro/entrega? | Definir `AUTOVENTA`, `ALTA_RAPIDA`, `UBICACION`, dependencias, deduplicación, reenvío y conflictos; distinguir consulta de ubicación descargada de captura local. No implica facturación fiscal offline. |
| DIS-05 | ¿CONTADO expresa pago confirmado inmediato o una condición comercial que se representa como CONTRA_ENTREGA? | Conservar diferencia semántica y reglas CTA-4; evaluar `ANTICIPADO` u otro valor únicamente si negocio y contabilidad confirman que corresponde. |
| DIS-06 | Si el cajero inicial terminó su turno, ¿cómo recibe otro responsable una rendición de caja compartida? | Suplencia o permiso específico, motivo cuando aplique, identificación del receptor, caja y evento de auditoría; conservar control de responsabilidad original. |
| DIS-09/10 | ¿Cómo se serializa cron/acción manual? ¿Cuándo se reserva, consume y recupera un cupo promocional? | Transición condicional e idempotente, reglas de solapamiento y prueba de anulación/reversión. No afirmar falla definitiva hasta verificar ambas specs. |
| DIS-11 | ¿La audiencia se determina al programar o al enviar, y se mantiene durante los lotes? | Aprovechar destinatario único y cron ya previstos; definir instante de selección, persistencia y observabilidad, y aplicar el límite de invitaciones sin carreras. |
| DIS-13/14 | ¿Cómo se recibe un pago mixto rechazado parcialmente, se transfiere custodia y se deshace una entrega parcial? | Preservar recibo original, vínculo con pedido, cheque y `EsperaFactura`; revertir mediante movimientos y comprobantes trazables. Verificar estado abierto de carga y limpiar cantidades al revertir cuando proceda. |

## 6. Mejoras comerciales y funcionalidades (FUN-01–34)

Las fichas siguientes conservan los IDs originales. En cada fila se indica qué problema resuelve, dependencia/alcance, comparación y prioridad de discusión. No se presenta una estimación de esfuerzo como compromiso; B/M/A significan baja/media/alta complejidad relativa, sujetas a refinamiento SDD. Cuando no se verificó código, el estado se refiere a diseño documentado.

### 6.1 Ventas y Marketplace

| ID / propuesta | Cobertura y perspectivas | Beneficio, diseño y dependencias | Prioridad / esfuerzo |
|---|---|---|---|
| FUN-01 Repetir pedido | A alta; C parcial: existe en preventa (`SPEC-CALLE-002`, D8, según A3; verificar ruta exacta). | Reconstruir carrito editable con catálogo, precio, stock, presentación, mínimos y promociones actuales; no copiar cantidades/precios inválidos. | **P1** al implementar pedidos Marketplace / B–M |
| FUN-02 Reposición sugerida | Idea posterior; ambos favorables, C después de recepción. Usa `ArticuloStock.StockMinimo` y `AsociacionArticuloProveedor.Factor` según A3. | Stock mínimo, factor de conversión y pedidos abiertos; redondear a múltiplos, mostrar criterio, permitir edición. Luego demanda/lead time si hay datos. | **P1–P2** tras SPEC-PROV-009 / M |
| FUN-03 Bonificaciones 13×12, unidades sin cargo | Excluida de promociones v1, idea G9; A alta, C preparar diseño. | Separar cantidad facturable y física, reservas, impuestos, costo efectivo, devoluciones y parciales. Ejemplo 12×$10.000, 13 entregados: $9.230,77 por bulto antes de impuestos/gastos. Validar criterio fiscal. | **P1** diseñar antes de promociones / M–A |
| FUN-04 Escalas por volumen | A alta; C posterior. A3 describe `PromocionCantidad` por SKU sin fecha y promociones B2B por porcentaje/precio fijo con vigencia; la cobertura concreta requiere contrastar código y spec. No equivale a múltiples escalones B2B. | Umbrales, vigencia, acumulación, unidades de referencia, precio snapshot, cambios de cantidad. | **P1** diseñar junto a FUN-03; P2 implementación / M |
| FUN-05 Combos multi-SKU | A oportunidad; C posterior. | Surtidos y bonificación de otro SKU: composición, reservas, sustituciones, entrega parcial y distribución de costos. | **P2** después de promoción básica / A |
| FUN-06 Descuento pronto pago | A propone; C preparar diseño. | Diferenciar descuento al anticipar de descuento posterior por cumplir plazo, con efectos en factura, impuestos, NC y vencimientos. | **P1** diseño con contador; P2 ejecución / M–A |
| FUN-07 Condiciones por cliente | Restricción global explícita (`pedidos-b2b-reserva` Q1); ambos reconocen utilidad. | Precedencia proveedor/cliente, medios permitidos, crédito, plazo y revisión de excepciones; reutilizar listas y datos existentes. | **P1** revisar contrato antes de pedidos / M |
| FUN-08 Facturar y entregar en local | A alta; C parcial: calle tiene flujo compuesto, retiro local no necesariamente. | Atajo de mostrador para mercadería ya preparada y entrega confirmada; conservar transiciones y recuperación fiscal; no marcar entrega automática si no ocurrió. | **P1** junto a entregas / M |
| FUN-09 Catálogo público por enlace | G13 futuro; A alto valor, C posterior. | Canal para clientes sin cuenta (idea `/p/[slug]`, no ruta aprobada). Definir precio público vs negociado, privacidad, identidad/CUIT, spam, solicitud en revisión, disponibilidad y mínimos. No exponer datos de otros tenants. | **P1** discutir adquisición, P2 construir / M–A |
| FUN-10 Comparador de proveedores | No acreditado; A recomienda, C demanda primero. | Comparar costo equivalente por presentación, impuestos, promociones, mínimos, flete, plazos y zonas; solo proveedores/precios autorizados. | **P2** validar demanda / M–A |
| FUN-11 Alerta de costos en recepción | A alta; C media-alta. | Comparar pedido, factura y costo histórico antes de remarcación; mostrar diferencias y resolución sin alterar históricos ni bloquear injustificadamente. | **P1** al diseñar recepción / M |

### 6.2 Finanzas y cobranzas

| ID / propuesta | Cobertura y perspectivas | Beneficio, diseño y dependencias | Prioridad / esfuerzo |
|---|---|---|---|
| FUN-12 Recordatorios de vencimiento | A recomienda; C posterior al saldo confiable. | Avisos pre-vencimiento/vencido configurables, frecuencia, canal, preferencias, exclusión de pagos/disputas y deduplicación. | **P1** tras cuenta corriente / B–M |
| FUN-13 QR dinámico | Idea G10; A propone, C diseño. | Cobro identificado por operación, PSP, expiración, webhook, conciliación e idempotencia. No prometer acreditación inmediata ni eliminar toda discrepancia. | **P2** junto FUN-14/15 / A |
| FUN-14 Links de pago | A propone; C posterior. | Cobranza remota vinculada a cliente/documento; expiración, pagos duplicados/tardíos, reembolso. | **P2** mismo módulo PSP / M–A |
| FUN-15 Conciliación automática | A recomienda; C preparar diseño. | Referencia estable, comisiones, pagos parciales, diferencias. Comenzar por importación/sugerencias revisables; automatizar tras confianza. | **P1** diseño, P2 implementación / A |
| FUN-16 ECHEQ | A recomienda; C validar demanda. | Cartera, endoso, depósito, vencimiento, cobro y rechazo; distinguir registro interno de integración bancaria. | **P2** según uso / A |
| FUN-17 Cheques rechazados | A y C brecha posterior a rendición; verificar núcleo completo. | Reversión auditable, deuda restaurada y gastos según criterio contable; no borrar histórico. | **P1** antes de operar cheques si falta / M–A |
| FUN-18 Percepciones e impuestos internos | Specs FISC-001/002 existentes, pospuestas. Ambos recomiendan validación; C advierte que IVA de compras y notas de crédito de proveedor quedan fuera de la spec de percepciones de compra revisada; no demuestra ausencia en todo el producto. | Habilitar operaciones alcanzadas según jurisdicción/condición; revisar padrones, reportes y tratamiento fiscal con contador. No asumir que toda empresa mediana está alcanzada. | Condición fiscal del segmento, no nueva spec automática / A |

### 6.3 Inventario y logística

| ID / propuesta | Cobertura y perspectivas | Beneficio, diseño y dependencias | Prioridad / esfuerzo |
|---|---|---|---|
| FUN-19 Lotes | A ausente, C no encontró modelo; ambos según rubro. | Trazabilidad compra, traslado, preparación, venta y devolución; retiro por lote. Verificar esquema y necesidad real. | **P2–P3** preparar impacto / A |
| FUN-20 Vencimientos/FEFO | Ligado a lotes; ambos favorables por segmento. | Priorizar salida de lo primero en vencer, alertas y cuarentena; no es solo ordenar catálogo. | **P2–P3** junto FUN-19 / A |
| FUN-21 Picking por ubicación | A parcial por hoja de carga; C no acreditó picking detallado. | Ubicación física, orden de preparación, faltantes y escaneo. Verificar campos existentes antes de un WMS. | **P2** tras piloto de escaneo / M |
| FUN-22 Capacidad vehículo | Ambos identifican necesidad condicionada. | Peso y volumen por presentación, capacidad útil, división de carga y restricciones. Datos confiables antes de automatizar. | **P3** / M–A |
| FUN-23 Multi-depósito por zona | Excluido en v1; A futuro, C punto de extensión. | Asignar depósito, reservar por ubicación, prometer fecha/entrega y gestionar transferencias. Vinculado DIS-08. | **P1** discusión diseño; P3 ejecución según piloto / A |
| FUN-24 Optimización rutas | Orden manual existente según A; ambos posterior. | Ventanas, tiempos, capacidades, distancias y restricciones; medir rutas antes de optimizar. | **P3** / A |
| FUN-25 Cambio por otro SKU | A: `SPEC-PROV-010` D11 limita cambio 1:1 del mismo SKU; C no verificó sustitución completa. | Diferencia de precio, impuestos, aprobación, devolución original, stock y comprobantes. | **P2** / M–A |
| FUN-26 Facturación fiscal en calle | Excluida v1; ambos mantienen alcance. | Analizar necesidad de emisión en entrega, conectividad, contingencia y normativa vigente antes de CAEA u otra modalidad. | **P3** condicionado / A |
| FUN-27 COT | Idea G11; ambos condicionada. | Validar jurisdicción, operación, mercadería y transporte con asesor; no universalizar. | Según obligación aplicable / por estimar |

### 6.4 Analíticas e inteligencia comercial

| ID / propuesta | Cobertura y perspectivas | Beneficio, diseño y dependencias | Prioridad / esfuerzo |
|---|---|---|---|
| FUN-28 Rentabilidad por cliente | A alto valor; C parcial calculable. | Costo histórico, descuentos, NC y devoluciones; mostrar margen de contribución y gastos asignados, no rentabilidad neta sin costos completos. | **P1** definición, P2 implementación / M–A |
| FUN-29 Rentabilidad por ruta/zona | Ambos posterior. | Atribución de combustible/flete/viáticos por regla visible; indicar estimación y criterio. | **P2** / M–A |
| FUN-30 Rentabilidad por preventista | A propone; C empezar productividad. | Visitas, conversión y ventas originadas; atribución de costos y descuentos antes de margen neto. | **P2** / M |
| FUN-31 Fill Rate | Ambos favorable; C definir denominador y corte. | Distinguir pedido, aceptado, facturado, entregado y recibido; clasificar cancelación, faltante, rotura y sustitución. | **P1** preservar datos, definir e incorporar métrica tras disponer de eventos / M |
| FUN-32 Clientes inactivos | Ambos favorable. | Umbral configurable por cliente/segmento y estacionalidad; listado para seguimiento. | **P1–P2** tras historial suficiente / B–M |
| FUN-33 Caída de frecuencia | Ambos posterior. | Tendencias transparentes, ventana comparable, estacionalidad; unir con FUN-32. | **P2** / M |
| FUN-34 Venta cruzada | A propone; C preparar datos. | Reglas de asociación simples, precio/disponibilidad vigentes y validación comercial; IA no necesaria inicialmente. | **P2–P3** / M |

## 7. Aportes adicionales y agrupaciones (sin duplicar backlog)

| ID | Propuesta | Acción sugerida |
|---|---|---|
| AUD-DIS-16 | Máquina de estados compartida | Fusionar con DIS-01/12; ya prevista por SIS-5, corregir inconsistencias en vez de crear otra máquina. |
| AUD-DIS-17 | Unidad comercial explícita | Verificar cobertura de PROV-D12/G2 y factor existente en publicación, pedido, factura, recepción y devolución. No asumir que falta. |
| AUD-DIS-18 | Audiencia y vigencia de precio | Fusionar DIS-09/11; definir cuándo se fija audiencia y snapshot, y conservarlos durante reintentos. |
| AUD-DIS-19 | Conciliar cantidades y recepción | Complementar FUN-11/31 y TIENDA-2–5; verificar reglas existentes. Mantener cantidades originales y diferencias trazables. |
| FIN-01 | Excedentes, anticipos y saldos a favor | **P1 verificar** CTA-3 y núcleo: imputación de un pago a varias facturas, sobrepago, NC parcial, anticipo y cancelación. Política uniforme antes de PSP. |
| FIN-02 | Conciliación de dos libros | **P1 diseño/P2 ejecución**. Comparar documentos autorizados entre partes con saldos independientes; no sincronizar saldos ciegamente. Revisar TIENDA-5. |
| FIN-03 | Rechazo bancario posterior a rendición | Fusionar FUN-17, separado del cheque no entregado en rendición. |
| FIN-04 | Crédito comprometido por pedidos | **P1 verificar** si CTA-3/pedidos ya lo contemplan. Mostrar deuda facturada, compromisos a crédito y disponible sin duplicar pedido convertido en factura; liberar al cancelar. |
| FIN-05 | Estado de cuenta compartible | **P1–P2**. Verificar módulo actual; vista de documentos y saldo con acceso autorizado. |
| FIN-06 | Promesas de pago | **P2**. Seguimiento manual, responsable, fecha, estado; no contabilizar promesa como pago. |
| FIN-07 | Importación de extractos | Fusionar FUN-15; conciliación sugerida y revisión de duplicados antes de automatizar. |
| FIN-08 | Pago digital tardío | Fusionar FUN-13/14/15; definir cancelación, reembolso/saldo a favor y eventos idempotentes antes de PSP. |
| AUD-INV-01 | Inventario cíclico | **P1–P2** según volumen. Conteo por artículo/ubicación, diferencia, aprobación y ajuste auditable. Verificar módulo de ajustes existente. |
| AUD-INV-02 | Escaneo preparación/recepción | **P1–P2**. Validar SKU, presentación, cantidad y responsable; permitir excepción controlada. Pilotear antes de WMS. |
| AUD-LOG-01 | Custodia de carga | **P1 antes de cambios de responsable**. Conteo de salida/retorno y traspaso auditable entre responsables/vehículos; revisar carga existente. |
| AUD-LOG-02 | Seguimiento de entrega para tienda | **P1–P2**. Estado de despacho, intento fallido, motivo y nueva fecha. Verificar qué ya expone el portal. No requiere GPS en tiempo real. |
| AUD-ANA-01 | Diccionario de métricas | **P1 diseño**. Definir denominadores, ventanas, costos históricos y atribución; evitar indicadores engañosos. |
| AUD-ANA-02 | Tablero de excepciones | **P1–P2**. Bandeja accionable de diferencias, faltantes, rendiciones, pedidos/entregas fallidos y deuda; reutilizar vistas y permisos. |
| OFF-01 | Reloj del dispositivo offline | **P0 antes de sync**. D13 conserva hora servidor y limita fechas; aclarar hora de operación/recepción/procesamiento y cuál gobierna vencimiento, orden y auditoría. |
| INV-EXT | Trazabilidad de movimientos | **P1 diseño**. Actor, causa, origen/destino, fecha y documento/carga. Revisar historial actual antes de recomendar libro adicional; evitar saldos paralelos. |

Los IDs FIN-05–08, OFF-01 e INV-EXT son etiquetas de consolidación, no hallazgos numerados originalmente por los agentes. No contar estas agrupaciones como funcionalidades adicionales independientes.

### 7.1. Oportunidades complementarias que no conviene perder al agrupar

Estas cuestiones aparecieron en los informes de ambos agentes, aunque no todas recibieron un ID inicial independiente. Se conservan dentro de las propuestas existentes para evitar un backlog artificialmente duplicado.

| Referencia | Detalle recuperado | Tratamiento |
|---|---|---|
| FUN-05/06 | Bonificación de otro artículo; combos surtidos por marca o rubro; descuento por pagar al contado o dentro de X días | Parte del futuro contrato promocional y de condiciones de pago, no tres motores separados. |
| FUN-12, FIN-05/06 | Aviso a la tienda antes y después del vencimiento (no solo resumen de morosos al proveedor), estado de cuenta compartible y compromisos de pago | Centro de cobranzas como interfaz progresiva; verificar qué existe en cuenta corriente. |
| FUN-15–17 | Conciliación por medio, pagos bancarios diferidos, endoso y rechazo posterior al cierre de rendición | Mantener historia, comisiones y gastos; no editar recibos ya consolidados sin reversión. |
| FUN-21/22, AUD-INV-02 | Escaneo de SKU/presentación durante preparación y recepción; hoja de carga consolidada por bultos/peso/ubicación | Pilotear control simple antes de WMS; validar dónde se guardan las dimensiones por presentación. |
| FUN-28–34, AUD-ANA-01/02 | Rotación e inventario inmovilizado, mermas tipificadas, demanda no satisfecha, efectividad de promociones, frecuencia y cartera | Preservar datos históricos; no inferir venta perdida de stock bajo ni atribuir todas las ventas de un período a una promoción. |
| AUD-LOG-01/02, INV-EXT | Conteo de salida/vuelta, traspaso de custodia con responsable, motivos de intento fallido y reprogramación visibles al comprador | Integrar en carga/reparto actuales sin saldos paralelos ni GPS continuo obligatorio. |
| FUN-19/20 | Trazabilidad por lote hasta el cliente, retiro de un lote defectuoso y destino físico de mercadería devuelta (retorno, merma o cuarentena) | Diseño especializado según segmento; no agregar lote solo al maestro de artículos. |

## 8. Decisiones de producto pendientes de evaluación

| Decisión | Alternativas | Pregunta para decidir |
|---|---|---|
| Segmento inicial | Distribuidora pequeña, mayorista regional, consumo masivo, otros rubros | ¿A qué clientes reales queremos vender primero? ¿Qué requisitos son indispensables para ellos? |
| Tenant exclusivo (DIS-07) | Mantener tipo único; preparar capacidades coexistentes; permitir operación dual en una fase futura | ¿Tenemos subdistribuidores que necesitan comprar y vender B2B con una misma identidad? |
| Depósito único (DIS-08/FUN-23) | Mantener uno; prever asignación futura por zona/cliente; multi-depósito desde el inicio solo si indispensable | ¿Los primeros clientes operan más de un centro de despacho? |
| Caja compartida (DIS-06) | Exclusividad actual; suplencia autorizada; receptor con permiso dedicado | ¿Quién puede recibir dinero, bajo qué responsabilidad y controles de turno? |
| Promociones (FUN-03–06) | Mantener %/precio fijo; diseñar bonificación y escalas; combos posteriormente | ¿Qué promociones usan las distribuidoras objetivo? ¿Cómo se facturan, reciben y devuelven? |
| Condiciones comerciales (FUN-07/FIN-04) | Defaults globales; excepciones por cliente; política de crédito comprometido | ¿Cómo se autoriza una excepción y cómo se evita doble consumo de crédito? |
| Catálogo público (FUN-09) | Solo catálogo informativo; solicitud sin cuenta; carrito de invitado con revisión | ¿Qué precios se publican y cómo se convierte al cliente sin exponer acuerdos privados? |
| Cobranzas (FUN-12–17) | Gestión manual con alertas; conciliación asistida; PSP integrado | ¿Qué volumen y medios justifican automatización? |
| Lotes y vencimientos (FUN-19/20) | Posponer; módulo especializado; requisito temprano para rubro objetivo | ¿Hay clientes para quienes la trazabilidad es indispensable? |
| Fiscal (FUN-18/26/27) | Mantener exclusiones de V1 donde sea legal; incorporar según validación | ¿Qué obligaciones aplican al segmento y jurisdicción de lanzamiento? |

## 9. Propuesta de evolución por hitos

No sustituye el orden SDD aprobado. Los cambios de orden deberán acordarse.

| Hito | Propuestas candidatas | Condición de entrada |
|---|---|---|
| H0 — Núcleo seguro | TEC-01/02/05/06, verificar TEC-03/07/08; finalizar SPEC-VENT-001 | Coordinar con el equipo de desarrollo, revisar cambios vigentes y disponer de DB de pruebas aislada para integración. |
| H1 — Comercio B2B básico | FUN-01/07, FIN-04, decisiones tenant y depósito, integridad de importes/idempotencia | Núcleo y caja validados; resolver reglas comerciales. |
| H2 — Entrega y recepción | FUN-08/11, FIN-01/02, AUD-DIS-17/19, seguimiento y escaneo piloto | Pedidos y comprobantes consistentes. |
| H3 — Fidelización y abastecimiento | FUN-02/03/04/12, catálogo público según demanda, métricas básicas y tablero de excepciones | Recepción, condiciones comerciales y cuenta corriente confiables. |
| H4 — Calle y cobranzas | DIS-01–06/13–15, OFF-01, custodia; cheques rechazados si aplica; PSP posterior | Contratos de estados, permisos, stock, rendiciones y offline cerrados. |
| H5 — Expansión | Combos, lotes/FEFO, multi-depósito, rutas, ECHEQ, analíticas avanzadas, funciones fiscales según aplicación | Validación comercial, datos suficientes y obligaciones verificadas. |

Las percepciones e impuestos pospuestos no tienen un hito universal: si son obligatorios para el segmento piloto, deben resolverse antes de operar con ese segmento.

## 10. Trabajo independiente y coordinación

Mientras se completa la orquestación de ventas y compras, las auditorías sugieren como candidatos:

| Candidato | Alcance seguro de coordinación | Riesgo |
|---|---|---|
| Refinamiento SDD de calle/estados/permisos | Proponer cambios documentales, obtener aprobación antes de editar | Bajo en código, posible conflicto de documentación/decisiones |
| SPEC-PROV-002 tenant proveedor | Solo si se acuerda responsable y se decide DIS-07 | Prisma, auth y navegación son compartidos; no asumir independencia total |
| Motor puro de cuenta corriente | Verificar contrato CTA-3, desarrollar función y pruebas sin tocar rutas ni DB | Bajo si contratos están estabilizados; no duplicar trabajo existente |
| Cálculo puro de fechas de entrega | Verificar SPEC-PROV-007 y reglas de corte/feriados | Bajo si archivos nuevos y contrato aprobado |
| Diccionario de métricas y prototipos | Acordar definiciones y ejemplos con datos ficticios | Bajo; no prometer datos que todavía no se registran |

Metodología acordada: una herramienta desarrolla y otra audita según riesgo, con roles intercambiables. Mantener SDD y una rama de integración supervisada; no introducir worktrees ni orquestación adicional por obligación. No modificar specs aprobadas sin consenso. Antes de asignar un bloque, confirmar dependencias, archivos, responsable y cambios en curso.

## 11. Registro de decisiones

Completar una fila por propuesta o grupo. Estados sugeridos: **PENDIENTE / APROBADA PARA DISEÑO / APROBADA PARA IMPLEMENTACIÓN / REFORMULAR / POSPUESTA / DESCARTADA / YA RESUELTA**. Una aprobación de diseño no es autorización de implementación.

**Completado el 09/12/2026** después de contrastar el documento con el repositorio (`master` posterior a [SPEC-COR-001](../../Specs/correcciones-auditoria/spec.md)). La columna **Decisión** dice lo que ya se decidió; la columna **Recomendación**, lo que se propone y todavía hay que acordar. "Aprobada" significa que el cambio ya está escrito en la spec y el usuario aprobó su texto el 09/12/2026; se implementa cuando le toque a esa spec.

| Grupo / IDs | Decisión | Recomendación | Hito | Observaciones |
|---|---|---|---|---|
| TEC-01 Stock en ventas simultáneas | **YA RESUELTA (parcial)** | Lo que falta, con la spec 8 | H0–H1 | SPEC-COR-001 (tarea 10): la venta descuenta con una actualización condicional y rechaza si no alcanza, también por componente de combo. Falta proteger el **disponible** (stock − reservado − en la calle): es la R1 y la D2 de la [spec 8](../../Specs/portal-proveedores/pedidos-b2b-reserva/spec.md). |
| TEC-05 Numeración simultánea | **YA RESUELTA** | — | H0 | SPEC-COR-001 (tarea 9): lock transaccional por tenant y tipo antes de buscar el contador. |
| TEC-02, TEC-06 Caja por tenant y sucursal | **YA PLANIFICADA** | Terminar SPEC-VENT-001 (tareas 6–9) antes que cualquier spec nueva | H0 | Sin trabajo duplicado. El cierre de caja con una sucursal sin acceso sigue en el ROADMAP (2b). |
| TEC-08 Pruebas con base aislada | PENDIENTE | **Sí**, antes de las reservas B2B | H0 | Lo concurrente de SPEC-COR-001 se probó solo con la base simulada. Aclarar con el equipo qué base usa cada uno: el documento dice que la base es compartida con producción y la del `.env` local es de desarrollo. |
| TEC-03 Importes recalculados en el servidor | PENDIENTE | **Sí**, antes de facturar pedidos B2B | H1 | El pedido B2B ya lo exige (R2 de la spec 8); falta verificar venta y compra de hoy. |
| TEC-07 Idempotencia | PENDIENTE | Sí, antes de reintentos automáticos | H1 | La calle ya tiene `OperacionCalle` (spec 20, D17); faltan mostrador, compras y cobros. |
| TEC-04 Timeout de la transacción | PENDIENTE | **No** sin medir antes | — | Coincide con el documento. |
| TEC-09 Errores de dominio | PENDIENTE | Baja prioridad | H5 | Limpieza; no bloquea nada. |
| TEC-10 Aviso fiscal y recuperación | **YA RESUELTA (parcial)** | Lo que falta, con los avisos B2B | H1 | SPEC-COR-001 (tarea 1): resultado incierto de ARCA → PENDIENTE y recuperación del CAE antes de reemitir. Falta el aviso deduplicado de la spec 9. |
| DIS-01 Entrega sin señal de un pedido facturado | **APROBADA** (texto de la spec aprobado el 09/12/2026) | Implementar con su spec | H4 | Confirmada: faltaba la transición. [flujo-y-reglas](../../Specs/portal-proveedores/flujo-y-reglas.md) 1.4.0 suma **T19** y aclara T5 (no reservar lo ya entregado); [spec 24](../../Specs/portal-proveedores/calle-sin-conexion/spec.md) 1.3.0, Q11. |
| DIS-02 Permisos de autoventa en gastos y rendición | **APROBADA** (texto de la spec aprobado el 09/12/2026) | Implementar con su spec | H4 | Confirmada. [Spec 20](../../Specs/portal-proveedores/calle-reparto-caja/spec.md) 1.6.0: `calle_autoventa:set` en `/api/calle/gastos` y `/api/calle/rendicion` (D13, §5.2). |
| DIS-04 Autoventa sin señal | **APROBADA** (texto de la spec aprobado el 09/12/2026) | Implementar con su spec | H4 | Confirmada: la spec 22 (Q3) la dejó para la 24, que no la tenía. [Spec 24](../../Specs/portal-proveedores/calle-sin-conexion/spec.md) 1.3.0: D19, tipos `AUTOVENTA` y `ALTA_RAPIDA`, Q12 y Q13. |
| DIS-03, DIS-05, DIS-12–15, OFF-01 Contratos de calle | PENDIENTE | Una sola revisión de las specs de calle **antes de planificar la etapa 4**, no ahora | H4 | No verificados; no bloquean las etapas 0 a 3. |
| DIS-06 Suplencia de caja | PENDIENTE | Revisar antes de un piloto con caja compartida | H4 | Hoy es una decisión deliberada (`CAJA-7`). |
| DIS-07, DIS-08, FUN-23 Tenant y depósito | **YA RESUELTA** (decisión vigente) | Mantener tipo único y depósito único; reabrir solo con un cliente real | — | Decididos en las specs 2 y 8. |
| DIS-09–11 Precios programados, cupos y comunicados | PENDIENTE | Verificar al planificar las specs 15 a 17 | H3 | Sin segunda verificación concluyente. |
| FUN-01 Repetir pedido | **APROBADA** (texto de la spec aprobado el 09/12/2026) | Implementar con su spec | H1 | [Spec 8](../../Specs/portal-proveedores/pedidos-b2b-reserva/spec.md) 1.7.0: D21, Q10 y Q11. Sin ruta nueva. |
| FUN-02 Reposición sugerida | PENDIENTE | Después de la recepción (spec 12) | H3 | Usa `StockMinimo` y el factor de la asociación. |
| FUN-11 Alertas de costo en la recepción | **APROBADA** (texto de la spec aprobado el 09/12/2026) | Implementar con su spec | H2 | [Spec 12](../../Specs/portal-proveedores/recepcion-tienda/spec.md) 1.4.0: D17, R12, Q7 y Q8. Solo informa; no bloquea. |
| FUN-08 Facturar y entregar en el local | PENDIENTE | Verificar primero | H2 | Ya existe en parte: T16 `ENTREGAR_EN_LOCAL` y el retiro (spec 8, D17). |
| FUN-03, FUN-04 Bonificaciones y escalas | PENDIENTE | Diseñar con el contador; no construir todavía | H3 | Tocan factura, costo y recepción. |
| FUN-05, FUN-06 Combos y pronto pago | PENDIENTE | Posponer | H5 | — |
| FUN-07, FIN-04 Condiciones por cliente y crédito comprometido | PENDIENTE | Verificar lo que ya cubren las specs 3 y 8 | H1 | La spec 8 (D6) ya guarda en la ficha del cliente las condiciones que acepta; el documento lo daba por global. |
| FUN-09, FUN-10 Catálogo público y comparador | PENDIENTE | Posponer hasta validar el Marketplace básico | H5 | — |
| FUN-12 Recordatorios de vencimiento | PENDIENTE | **Sí**, cuando la cuenta corriente esté implementada | H3 | Barata; sin integración bancaria. |
| FUN-13–17, FIN-01–08 Finanzas | PENDIENTE | Posponer PSP, QR, links y ECHEQ. Verificar FIN-01 (saldo a favor) con la spec 3 | H4–H5 | FUN-17 solo si se aceptan cheques. |
| FUN-18, FUN-26, FUN-27 Fiscal | PENDIENTE | Consultar al contador antes del piloto | — | Las specs 4 y 5 siguen pospuestas. |
| FUN-19–22, FUN-25, AUD-INV-01/02 Inventario | PENDIENTE | Posponer; escaneo como piloto | H5 | — |
| FUN-24, AUD-LOG-01/02 Logística | PENDIENTE | Custodia antes de cambios de repartidor; rutas, posponer | H4–H5 | — |
| FUN-28–34, AUD-ANA-01/02 Analíticas | PENDIENTE | FUN-32 (clientes inactivos) y el diccionario de métricas primero | H3 | Conservar los datos desde el principio. |

**Resultado esperado de la evaluación:** segmento objetivo, correcciones aceptadas, funcionalidades priorizadas, decisiones pendientes de contador/usuarios, responsables y próxima spec a trabajar. Actualizar documentación y plan SDD solamente después del acuerdo.

## 12. Fuentes y trazabilidad

Informes entregados por los agentes (archivos de trabajo de la investigación; conservar junto al documento si se desea reproducir la comparación):

- A1: AUD-PROV-01 — Informe de Auditoría Integral (Texto pegado(2).txt).
- A2: AUD-PROV-01 — Auditoría Funcional, Arquitectura y Evolución (Texto pegado(3).txt).
- A3: AUD-PROV-01 — Informe Complementario (Texto pegado(4).txt).
- C1: AUD-PROV-02B — Diseño funcional parcial (Texto pegado(5).txt).
- C2: AUD-PROV-02B/C — Diseño y evolución comercial (Texto pegado(6).txt).
- C3: AUD-PROV-02D — Finanzas, crédito y cobranzas (Texto pegado(7).txt).
- C4: AUD-PROV-02E/F — Inventario, logística e inteligencia comercial (Texto pegado(8).txt).
- C5: AUD-PROV-02A — Validación técnica (Texto pegado(9).txt).

Documentación principal en el commit de referencia:

- [Índice Portal de Proveedores](https://github.com/BoschiAlbano/PuntoX/blob/c7292b40373ff52215a29b4fab0e54ea775a26ca/Specs/portal-proveedores/README.md)
- [Flujo y reglas](https://github.com/BoschiAlbano/PuntoX/blob/c7292b40373ff52215a29b4fab0e54ea775a26ca/Specs/portal-proveedores/flujo-y-reglas.md)
- [Tareas de orquestación](https://github.com/BoschiAlbano/PuntoX/blob/c7292b40373ff52215a29b4fab0e54ea775a26ca/Specs/portal-proveedores/orquestacion-venta-compra/task.md)
- `Specs/README.md`, `AGENTS.md`, `docs/negocio/portal-proveedores-investigacion.md`, `docs/negocio/portal-proveedores-ejemplos.md`, `docs/modules/analiticas.md`, `docs/ARCHITECTURE.md`, `docs/ROADMAP.md`, `docs/SECURITY.md`, `docs/TESTING.md`.

**Nota final:** se han evaluado los 59 puntos del inventario inicial (10 TEC, 15 DIS, 34 FUN), no confirmado 59 fallas. Se conservaron los aportes adicionales y sus solapamientos. En particular DIS-09/10 siguen sin segunda verificación concluyente; DIS-02/03/04/05/11/12/13/14/15 y varios FIN requieren precisión al planificar. Las estimaciones, prioridades y agrupaciones son propuestas editoriales para discusión. No se ha modificado el repositorio, ni las specs, ni servicios externos.

## 13. Anexo de escenarios de negocio y criterios de refinamiento

Los escenarios siguientes consolidan las simulaciones de A2/A3 y C2/C3/C4. Sirven como guía de revisión de specs y futuros criterios de aceptación, no como resultados de pruebas ejecutadas. «Previsto» se refiere a diseño; «verificar» significa que la evidencia no basta para cerrar la cobertura.

### 13.1. Ventas, pedidos y recepción (C2; A2/A3)

| Escenario | Cobertura / pregunta pendiente | Resultado esperado al refinar |
|---|---|---|
| Repetición semanal de compras | Repetición prevista en preventa, no acreditada en Marketplace tienda (FUN-01). | Carrito reconstruido editable; recalcular precios, disponibilidad, mínimo, múltiplos y promociones. Informar productos discontinuados. |
| Un artículo vendido por caja y recibido por unidad | Conversión prevista en PROV-D12/G2; verificar todos los efectos (AUD-DIS-17). | Preservar presentación, factor y unidades en reserva, factura, recepción, devoluciones y costo. |
| Acuerdos comerciales particulares | Listas y crédito previstos; medios de pago globales (FUN-07). | Precedencia entre política de proveedor y excepción autorizada por cliente. |
| Compra a distintos proveedores | Un carrito por proveedor previsto. | Mínimos, flete, fechas y comprobantes independientes; comparación opcional con costo equivalente autorizado. |
| Bonificación, promoción y descuento | % y precio especial previstos; bonificación avanzada excluida de V1 (FUN-03–06). | Cantidad física y facturable trazables, prioridad/acumulación, cálculo fiscal y costo efectivo. |
| Cancelación parcial antes de facturar | Cancelar/rechazar y liberar reserva previsto; detalle parcial por verificar. | Diferenciar liberación de reserva de devolución/NC posterior a facturación; conservar pedido original. |
| Diferencias de cantidad, presentación o costo al recibir | Recepción de dos pasos y asociación previstas (TIENDA-2–5); alertas por evaluar. | Diferencias visibles antes de remarcación, conciliación sin reescribir históricos. |
| Cliente sin cuenta | Pedido `INTERNO` previsto; catálogo público es idea G13. | Solicitud revisable con identidad/CUIT, precios públicos autorizados, límites y protección contra abuso. |
| Mayorista que compra y vende | Tipo único deliberado (DIS-07). | Decidir si el caso justifica capacidades duales; evitar duplicar identidad sin necesidad. |
| Proveedor con varios centros de despacho | Depósito único deliberado (DIS-08). | Si se amplía, asignar origen, reservar por depósito y prometer entrega por zona/stock. |

**Ejemplo para discutir FUN-03/04:** una promoción 13×12, con bulto a $10.000, factura comercial de $120.000 y 13 bultos físicos, da $9.230,77 de costo promedio por bulto antes de impuestos y gastos. Si se entregan 11 de 13, la regla debe decidir si se mantiene, recalcula o difiere el beneficio; si se cancela o devuelve mercadería, debe recuperar cupos y conservar el costo aplicable. Es un ejemplo conceptual, no una regla fiscal ni una fórmula general para productos diferentes.

### 13.2. Finanzas, crédito y cobranzas (C3; A2/A3)

| Escenario | Estado informado | Criterio a revisar |
|---|---|---|
| Transferencia que cubre varias facturas | Imputación a comprobantes prevista; C3 no confirmó la regla completa de imputación múltiple sin selección. | Revisar CTA-3 (imputación en cuatro pasos), selección y orden; corrección auditable. |
| Pago parcial | Previsto en cuenta corriente. | Saldo desde documentos/recibos vigentes; evitar contador editable divergente. |
| Pago superior a deuda | Excedente local de autoventa en R4; política general no confirmada. | FIN-01: saldo a favor, devolución o aplicación autorizada a otra deuda. |
| Límite de crédito con pedidos reservados | Revisión por deuda/crédito prevista; consumo de crédito pendiente de contrastar. | FIN-04: separar deuda facturada, deuda vencida y compromisos a crédito; liberar al cancelar y no duplicar al facturar. |
| Anticipo y entrega menor | CTA-4/T14 contempla anticipo y correcciones; reasignación completa no confirmada. | Determinar saldo, devolución o NC sin perder relación con pago original. |
| Preventista cobra antes de facturar | R9 prevé `EsperaFactura` y vínculo al pedido. | Mantener cobro en espera y no imputarlo a deuda ajena. |
| Repartidor cobra con varios medios | Rendición por medio prevista (R10). | Identificar efectivo, cheque y transferencia; controlar recepción de cada medio. |
| Transferencia no acreditada | D15/R10/Q9 propone anulación y reemisión de recibo mixto. | Confirmar criterio contable; preservar original, reemitir solo medios válidos, restituir deuda y vínculos. |
| Cheque rechazado después de rendido | No equivale a cheque no entregado en rendición. Cobertura general no confirmada. | FUN-17/FIN-03: reversión posterior, deuda, gastos y responsable según política aprobada. |
| NC sobre factura parcialmente pagada | Correcciones previstas; asignación frente a recibos/anticipo no confirmada. | Definir reducción de saldo, saldo a favor o reintegro según estado de cobro. |
| Saldos distintos entre proveedor y tienda | TIENDA-5 prevé diferencias y conciliación de pagos/NC; C3 no confirmó conciliación automática de libros. | FIN-02: comparar documentos y estados; conservar independencia contable y acceso entre tenants autorizado. |
| Condición de pago particular | Q1 deja fuera configuración por tienda. | FUN-07: regla por cliente y precedencia con crédito/vencimiento. |
| Pago digital acreditado tras cancelar o modificar pedido | No se encontró regla completa. | FIN-08: correlación idempotente, pago tardío, reversión, devolución o saldo a favor antes de PSP. |

**Ejemplo conceptual de crédito comprometido (FIN-04):** límite $500.000, deuda facturada $300.000 y pedidos a crédito aún no facturados por $150.000 ⇒ disponible $50.000, si esa es la política comercial aprobada. Los pedidos anticipados/contado y las reservas que no consumen crédito se tratarían según sus reglas; no descontar indiscriminadamente todos los pedidos del límite. Al pasar a factura, liberar el compromiso al mismo tiempo que nace la deuda correspondiente.

**Ejemplo de conciliación (FIN-02):** proveedor y tienda coinciden en $850.000 facturados y $50.000 de NC, pero reconocen $500.000 y $550.000 de pagos, respectivamente. Los saldos de $300.000 y $250.000 difieren $50.000. El sistema debería identificar el movimiento discrepante, no copiar automáticamente el saldo de una parte a la otra. Es un ejemplo ilustrativo.

### 13.3. Inventario, entrega y operación de calle (C4; A2/A3)

| Escenario | Cobertura / incertidumbre | Criterio a revisar |
|---|---|---|
| Preparación de 100 pedidos diarios | Hoja consolidada prevista; picking detallado/escaneo no acreditados. | Probar escaneo, faltantes y orden de preparación antes de construir WMS. |
| Vehículo con varios clientes | Carga, paradas y estados previstos. | Mantener secuencia operativa y trazabilidad de cada pedido. |
| Pedido que supera capacidad física | Parciales previstos; capacidad previa no acreditada. | FUN-22: peso/volumen y división de carga antes de salir, si segmento lo requiere. |
| Cliente ausente | No entregado previsto. | Motivo, retorno y fecha de reintento visibles al comprador. |
| Mercadería dañada | Entrega parcial y corrección comercial previstas. | Separar devolución, baja, cuarentena y destino físico de la NC. |
| Faltante durante picking o entrega | Parcial previsto; causa y fase diferenciadas por verificar. | Distinguir falta de stock, error de preparación, pérdida y rechazo del cliente. |
| Mercadería próxima a vencer | Lotes/FEFO no acreditados. | FUN-19/20: recepción con vencimiento y salida por vencimiento si aplica. |
| Retiro de lote defectuoso | Trazabilidad por lote no acreditada. | Relacionar compra, traslado, venta, cliente y devolución. |
| Preventista sin conexión | Paquete local, cola, idempotencia y sync previstos (D3–D12). | Resolver DIS-01/04/15 y fechas/orden del dispositivo antes de ampliar alcance. |
| Cambio de repartidor, vehículo o depósito | Carga ligada a usuario/sucursal; traspaso no confirmado. | AUD-LOG-01: conteo y transferencia auditable de custodia. |
| Distribuidora con varias bases | Depósito de despacho único. | FUN-23: asignación y reserva por zona/depósito solo si demanda lo justifica. |
| Cambio por otro SKU | Cambio/NC previstos; A indica límite 1:1 mismo SKU. | FUN-25: equivalencia, aprobación, diferencia de precio, stock e impuestos. |

### 13.4. Analíticas que merecen conservar datos desde el comienzo

El criterio común es no inventar indicadores con información incompleta. A3/C4 sugieren distinguir los datos disponibles o previstos de los que requieren nuevas reglas y eventos.

| Indicador | Datos y método | Qué no debe inferirse |
|---|---|---|
| Fill Rate | Cantidades originales, aceptadas, facturadas y entregadas; ventana de corte definida. Ejemplo 920 unidades entregadas de 1.000 solicitadas = 92%, si el denominador acordado es solicitado. | No toda diferencia de 80 unidades es venta perdida; puede ser cancelación, rotura, sustitución o reprogramación. |
| Productividad de preventista | Visitas, pedidos originados, conversión, cobranzas y entregas según atribución. | Actividad no equivale a rentabilidad neta. |
| Rentabilidad por cliente/ruta/zona | Costos históricos, NC, descuentos, bonificaciones, devoluciones, bajas y gastos logísticos; regla declarada para gastos compartidos (parada, peso, volumen, distancia o importe). | No llamar rentabilidad neta a margen bruto menos un prorrateo parcial. |
| Rotación / inmovilizado | Existencias, antigüedad, fecha de entrada, costo y valuación consistentes. | No medir rotación de forma fiable solo con stock actual. |
| Clientes inactivos y caída de frecuencia | Historial, frecuencia esperada por segmento, umbral configurable y estacionalidad. | No tratar todo cliente estacional como perdido. |
| Efectividad de promociones y venta cruzada | Vigencia, exposición, atribución, unidades bonificadas y margen; asociaciones de productos con disponibilidad/precio actual. | No atribuir todas las ventas durante una promoción al efecto de la promoción; IA no es requisito inicial. |

El tablero de excepciones (AUD-ANA-02) puede reunir pedidos pendientes, diferencias de recepción, entregas fallidas, rendiciones abiertas, deuda vencida y artículos bajo mínimo, enlazando cada situación a su módulo y a la acción permitida. El escaneo, las alertas de costos y el estado de entrega también pueden comenzar como mejoras acotadas. No hace falta implementar analítica predictiva o un WMS para validar su utilidad.

## 14. Anexo de antecedentes de mercado y alcance de la evidencia

A2/A3 mencionan Chess/Nextbyn, Pracsys, Flexxus y Dux como referencias de ERP/distribución; BEES, Juntos+, Centralo y REPO como referencias B2B y abastecimiento. Las búsquedas apuntaron a preventa/autoventa, gestión de lotes, promociones, reposición, cobranza digital y logística. Esas menciones explican el origen de las hipótesis FUN, **no constituyen una comparación exhaustiva ni prueban que una capacidad sea exclusiva de PuntoX**. Codex no contrastó de forma independiente las funciones de cada producto.

| Práctica investigada | Propuesta relacionada | Evidencia que falta antes de decidir |
|---|---|---|
| Canal de pedidos conectado al ERP y adopción progresiva | FUN-01/02/09/10, recepción ERP–ERP | Validar flujos reales con proveedores y tiendas y verificar qué ofrecen las alternativas. |
| Promociones por escala, bonificación y pronto pago | FUN-03–07 | Ejemplos de acuerdos comerciales, comprobantes y devoluciones de los rubros objetivo. |
| Inventario por lote, FEFO y picking | FUN-19–21, AUD-INV-02 | Necesidades de trazabilidad, volumen de depósito y requisitos por rubro. |
| Crédito, ECHEQ, QR y conciliación | FUN-12–17, FIN-01–08 | Volumen de operaciones, proveedores de pago, comisiones, tratamiento contable y frecuencia de excepciones. |
| Distribución, ruta y rentabilidad | FUN-22–24/28–31 | Datos de entrega, capacidad, costos y tiempos suficientes para justificar automatización. |

Referencias orientativas citadas por Antigravity (no verificadas nuevamente en esta revisión editorial): `lapyme.com.ar`, `pracsys.com.ar`, `erp-pilot.com`, `sistema-gestionpro.com.ar`, `smartstreamerp.com`, `priority-software.com`, `bees.com`, `mybees.com.ar`, `puntotrade.net`, `multisoft.com.ar`, `commercy.com.ar`, `wynges.com`, `zetta.ar`. Se conservan para poder profundizar en las hipótesis originales; los informes no aportan citas precisas suficientes para atribuir a cada sitio todas las funciones mencionadas. No se usan como sustento de obligaciones legales o de una ventaja competitiva exclusiva.

## 15. Control de integridad de esta revisión

### 15.1. Cobertura por fuente

| Fuente | Contenido preservado y ubicación |
|---|---|
| A1 — Auditoría técnica | Estado por etapa y tareas, fortalezas, 15 hallazgos originales redistribuidos en TEC/DIS, pruebas, limitaciones, dictámenes y candidatos de coordinación (§2–5, 10). |
| A2 — Evaluación funcional | Actores, flujos, escenarios, restricciones de segmento, propuestas comerciales y oportunidades independientes (§3, 6–10, 13–14). |
| A3 — Informe complementario | Condiciones, bonificaciones, pronto pago, cobranzas, reposición, catálogo, lotes, logística, rentabilidad y diferenciación (§6–8, 13–14). |
| C1 — Diseño parcial | DIS-01–15, suplencia de caja, recuperación de comunicados, reloj offline y verificaciones inconclusas (§5, 7). |
| C2 — Diseño y comercial | Cierre focalizado DIS, FUN-01–11, diez escenarios y AUD-DIS-16–19 (§5–7, 13.1). |
| C3 — Finanzas | FUN-12–18, trece escenarios, FIN-01–04 y oportunidades complementarias FIN-05–08 (§6.2, 7, 13.2). |
| C4 — Inventario, logística y analíticas | FUN-19–34, doce escenarios, seis aportes AUD-INV/LOG/ANA y requisitos de datos (§6.3–6.4, 7, 13.3–13.4). |
| C5 — Técnica | TEC-01–10, particularidad de contadores con NULL, evidencias, pruebas propuestas y límites (§4). |

### 15.2. Resultado de la comparación de versiones

- Se recuperó la versión inicial 0.1 y se comparó directamente con la 0.3, además de revisar los ocho informes originales. La 0.3 ya conservaba las tres matrices originales (10 TEC, 15 DIS y 34 FUN) y los aportes adicionales de la 0.1. Las modificaciones entre esas versiones eran principalmente priorización, formato y redacción institucional.
- Esta versión 0.4 conserva las 12 secciones anteriores, las 59 fichas principales y los aportes adicionales. Recupera el mapa de etapas y tareas, los dictámenes de la auditoría inicial, referencias concretas, escenarios y excepciones que habían quedado comprimidos en las versiones previas. Agrega anexos de escenarios, antecedentes y trazabilidad, sin convertirlos en tareas adicionales automáticamente.
- Se diferencian prioridades de **corregir/verificar**, **diseñar**, **implementar** y **posponer**. Las prioridades son recomendaciones editoriales, no conclusiones unánimes de los agentes ni aprobaciones del proyecto.
- No se copian logs de herramientas, rutas locales personales ni relaciones personales. Se mantienen referencias al repositorio, archivos, reglas y fuentes de investigación. El documento no incorpora una auditoría nueva del código, no afirma que los ocho informes hayan validado cada punto de forma definitiva y no modifica specs.

### 15.3. Pendientes explícitos que no deben confundirse con hallazgos cerrados

| Punto | Qué falta | Cuándo corresponde resolverlo |
|---|---|---|
| TEC-01/05/08 | Restricciones y migraciones SQL efectivas, aislamiento, reproducción concurrente y cobertura total de pruebas | Antes de validar el núcleo para reservas y concurrencia. |
| TEC-02/06 | Completar tareas previstas y confirmar código actualizado | Antes de caja multi-sucursal. |
| TEC-03/07/09/10 | Recálculo integral, idempotencia efectiva, mapper de errores y recuperación de aviso fiscal | En los contratos de venta/compra y facturación B2B afectados. |
| TEC-04 | Medición real de tiempo/locks dentro de transacción | Antes de cambiar timeout. |
| DIS-02/03/04/05 | Matriz completa de permisos, asignación, tipos offline y semántica de contado | Antes de planes/implementación de calle. |
| DIS-09/10 | Segunda opinión concluyente sobre cron/acción manual y liberación de cupos | Al refinar precios programados/promociones. |
| DIS-11/12/13/14/15 | Audiencia, dependencias exactas, recibos mixtos, cargas y ubicación | Antes de construir las specs relacionadas. |
| FIN-01/02/04, AUD-DIS-17/19 | Verificar reglas ya previstas de cuenta corriente, recepción, conversión y crédito comprometido | Antes de crear modelos o funcionalidades adicionales. |
| FUN-18/26/27 | Validación fiscal/contable y normativa aplicable | Antes de habilitar operaciones alcanzadas. |
| Resto de FUN y aportes nuevos | Valor comercial real, segmentos, cobertura y estimación de complejidad | Priorización y refinamiento SDD por demanda. |

**Criterio de cierre:** no repetir auditorías generales para intentar confirmar todos los pendientes ahora. Mantenerlos trazables y comprobarlos en el momento en que se diseña o implementa el flujo correspondiente. Los 59 puntos siguen siendo un inventario evaluado, no un conteo de fallas demostradas.
