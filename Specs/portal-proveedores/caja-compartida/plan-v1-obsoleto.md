# Plan histórico obsoleto — SPEC-CAJA-001 v1.1.1

> **Obsoleto para implementación (09/12/2026):** se conserva como antecedente del alcance aprobado en 2026-12-06. El rediseño funcional v2 amplía y cambia decisiones de configuración, permisos, supervisión, cierre, integridad y experiencia. No ejecutar este plan; elaborar un nuevo plan sólo después de aprobar SPEC-CAJA-001 v2.

Fase 2 de SDD. Spec: [spec.md](spec.md) · Tareas: se crearán después de aprobar este plan.

| Metadato | Detalle |
|---|---|
| **Estado** | Para aprobación |
| **Fecha** | 2026-12-09 |
| **Spec** | `SPEC-CAJA-001` v1.1.1, aprobada el 06/12/2026 |
| **Rama relevada** | `Varela-features-v1` |
| **HEAD relevado** | `9e47fe696b151ca80083345c467a2240f4a80595` |
| **Cambios al relevar** | `AGENTS.md`, `Specs/README.md` y `.codex/` aparecen modificados o nuevos por la incorporación del equipo Codex. Se preservan; no forman parte de este plan. |

## 0. Relevamiento del 09/12/2026

| # | Hallazgo en el código actual | Consecuencia para el plan |
|---|---|---|
| R1 | SPEC-VENT-001 ya extrajo `buscarCajaAbierta()` en `src/lib/caja/buscarCajaAbierta.ts`; hoy filtra por tenant, usuario de apertura, cierre y sucursal de operación. Las rutas consumidoras ya delegan la búsqueda. | La regla compartida se implementa en este helper; no se vuelven a editar las rutas de ventas, compras, cobros, cuenta corriente, pagos, NC y ND para duplicar la búsqueda. |
| R2 | `src/app/api/caja/route.ts` conserva apertura/cierre con transacción y escritura condicional `updateMany({ Id, FechaCierre: null })`. `src/app/api/caja/route.test.ts` ya verifica esta condición. | Los cambios de aviso, resumen y filtro de pendientes preservan lock/transacción, condición de cierre y respuesta de conflicto. |
| R3 | SPEC-COR-001 introdujo protecciones de concurrencia e integridad en dinero/caja. La caja tiene su propia coordinación de apertura y cierre. | Antes de alterar la búsqueda de la caja o cualquier escritura asociada, inspeccionar el estado actual de los locks transaccionales y mantener el orden de escrituras y los predicados condicionales existentes. No cambiar el protocolo de concurrencia de CAJ-01/D5/D9. |
| R4 | `Movimiento` ya tiene `UsuarioId`; `Gasto` no. `src/app/api/gastos/route.ts` registra el gasto en la caja resuelta por helper. | Añadir `Gasto.UsuarioId` nullable, asignar el usuario autenticado al crear el gasto y devolver el nombre relacionado en consultas de Caja; no reescribir movimientos existentes. |
| R5 | `ConfiguracionCaja.tsx` ya contiene preferencias de caja y puesto separado. `/api/admin/configuracion/preferencias-venta` usa Zod, GET/PUT y selecciona/actualiza campos explícitos. | Agregar `CajaCompartida` a schema, selects, serialización, update y control visual, conservando fallback apagado si la configuración leída aún no incluye el campo. |
| R6 | `/api/caja` tiene consultas de caja actual (`soloAbierta`), detalle por id, cierre y control de comprobantes pendientes; este último `count` debe acotarse a sucursal. | Agrupar el resumen de usuario con las consultas de detalle requeridas; filtrar pendientes con el `SucursalId` de la caja que se está cerrando, además del tenant y filtros vigentes. |
| R7 | `CajaActual.tsx` compone `CajaResumenCompartido`; usa `ReporteCajaImprimible`. `emailCierre.ts` lee la caja y la configuración de notificación. | El backend entrega datos por usuario para la caja actual/cerrada; pantalla, reporte e email presentan los mismos totales sin recalcular el arqueo global. |
| R8 | `src/app/api/caja/route.test.ts`, `src/app/api/gastos/route.test.ts`, `buscarCajaAbierta.test.ts`, `useCaja.test.tsx`, componentes de caja y `emailCierre.test.ts` ya cubren partes relevantes. | Extender las suites existentes y añadir caracterización antes de cambiar el helper. Mantener cada test como contrato del estado previo cuando `CajaCompartida=false`. |
| R9 | El helper actual compara `UsuarioCierreId: null` y `FechaCierre: null`; el cierre condicional actual opera sobre `FechaCierre: null`. | Unificar el criterio de caja abierta en `FechaCierre: null` según la decisión aprobada, con tests para ambos campos y regresión de cierre; no alterar el update condicional de cierre. |
| R10 | La spec 2, Tenant proveedor, modifica `prisma/schema.prisma` y su migración, pero no define `CajaCompartida`, `Gasto.UsuarioId` ni reglas CAJA. | Si se implementa en paralelo, no compartir edición del schema ni generación/aplicación de migraciones. Coordinar con el usuario y serializar integración de ambas migraciones sobre DEV. La spec 2 no requiere cambios de producto por este plan. |

La rama relevada es distinta de la rama que registró el plan de SPEC-VENT-001 (`Boschi-portal-proveedores`). El working tree también contiene cambios ajenos a Caja. Antes de implementación, el líder debe confirmar la rama/base de trabajo autorizada y revisar si la rama contiene realmente SPEC-VENT-001 y SPEC-COR-001 integradas. No se infiere que el HEAD actual las incluya solo por existir sus documentos.

### Requisitos DEV pendientes

Antes de ejecutar la migración, el líder debe confirmar un entorno DEV autorizado, su URL/base identificada como no productiva, respaldo o mecanismo de recuperación, y que la configuración de conexión apunta a ese DEV. Revisar estado de migraciones y `prisma migrate status`; verificar acceso con el procedimiento local aprobado. No usar secretos de producción, no ejecutar seeds ni E2E en esta etapa de planificación. Si no se puede acreditar que la conexión es DEV, detener la aplicación de migración y pedir al usuario que habilite/identifique el entorno.

## 1. Componentes y orden

```mermaid
flowchart TD
    T1[1. Caracterización: caja compartida apagada] --> T2[2. Modelo y migración aditiva]
    T2 --> T3[3. Preferencia y helper central]
    T3 --> T4[4. Gastos y atribución de usuario]
    T3 --> T5[5. API de caja: resumen, aviso y cierre]
    T4 --> T5
    T5 --> T6[6. Pantalla, reporte y email]
    T6 --> T7[7. Verificación y documentación]
```

Las tareas 4 y 5 pueden tocar archivos distintos, pero se ejecutan en secuencia para evitar cambios concurrentes sobre el flujo financiero. Ningún agente edita los mismos archivos que otro al mismo tiempo.

### Paso 1: contratos actuales

1. Crear/ajustar tests de caracterización para `buscarCajaAbierta()` y las rutas consumidoras, fijando el comportamiento con opción apagada: caja del usuario en la sucursal activa, sin caja, caja de otro usuario en esa sucursal, usuario con caja en otra sucursal, mensajes actuales y operación diferida con puesto separado. Cubrir todas las rutas listadas en §2 de la spec mediante pruebas del helper y la cobertura de integración disponible; no replicar ocho suites idénticas si el contrato común se prueba directamente.
2. Capturar el estado base de `/api/caja` (aviso al usuario que no abrió), cierre con pendientes, respuesta de cierre en carrera y reporte/email existentes. No cambiar código productivo durante esta fase.

**Control 1:** el líder revisa que los tests describan el estado actual y que las protecciones de SPEC-COR-001 continúen cubiertas antes de tocar el helper.

### Paso 2: Prisma y migración aditiva

3. En `prisma/schema.prisma`, agregar `Configuracion.CajaCompartida Boolean @default(false)` y `Gasto.UsuarioId BigInt?` con relación opcional a `Usuario` e índice. Agregar la relación inversa en `Usuario`. La migración agrega la columna con default falso y la columna nullable/index/FK; no actualiza datos existentes ni cambia registros históricos.
4. Generar y revisar el SQL de migración sin conectarse a la base. Confirmar nombre, default, nulabilidad, índice, FK y ausencia de operaciones destructivas. No editar `prisma/generated/` a mano; regeneración con el flujo Prisma del proyecto cuando proceda.

**Control 2:** revisar schema y SQL generado contra §5.1 de la spec. La migración solo se aplica después de autorización explícita del líder y de comprobar DEV según los requisitos del relevamiento.

### Paso 3: configuración y decisión centralizada

5. Actualizar `src/app/api/admin/configuracion/preferencias-venta/route.ts`: schema Zod, selección GET, respuesta, actualización PUT y lectura posterior para `cajaCompartida`. Mantener compatibilidad con configuraciones viejas y default falso.
6. Actualizar `src/components/configuracion/ventas/ConfiguracionCaja.tsx` para el switch y texto aprobados. Extender los tests de ruta y componente; una respuesta antigua o valor ausente debe equivaler a `false`.
7. Cambiar solo `src/lib/caja/buscarCajaAbierta.ts` para recibir el contexto necesario (`tenantId`, `usuarioId`, `sucursalId` y autorización `caja:set` validada en la ruta/contexto) y decidir según la preferencia: apagada mantiene búsqueda por quien abrió; encendida encuentra la caja de la sucursal activa con `FechaCierre: null`, tenant y sucursal correctos. Nunca elegir caja de otra sucursal ni relajar permiso. Unificar el filtro de abierta con `FechaCierre: null` conforme D3.
8. Actualizar `buscarCajaAbierta.test.ts` para modos prendido/apagado, permiso, sucursal distinta, tenant, caja cerrada y caso donde los indicadores de cierre discrepan. Mantener el contrato `null` y el error de caja en otra sucursal del helper donde aplique sin filtrar datos de otro tenant.

**Control 3:** verificar con caracterización que `CajaCompartida=false` conserva los resultados/mensajes previos; comprobar que solo usuarios con `caja:set` y acceso validado a la sucursal pueden usar la caja compartida. Las rutas continúan solicitando su permiso funcional propio.

### Paso 4: gastos y usuario que opera

9. En `src/app/api/gastos/route.ts`, al crear un gasto guardar `UsuarioId` desde la sesión autenticada; incluir usuario en las consultas necesarias de gasto/caja. No tomar el usuario desde el body. Ampliar `gastos/route.test.ts` para gasto anterior con usuario nulo, nuevo gasto por usuario autenticado y segregación tenant/caja.

**Control 4:** verificar que el gasto reduce la caja correcta una sola vez y que la atribución se hace al usuario que opera, preservando las transacciones, locks y escrituras condicionales actuales.

### Paso 5: API de caja, resumen y cierre

10. En `src/app/api/caja/route.ts`, ampliar la respuesta `?soloAbierta=true` con `compartida` y `puedeUsarla`, y ajustar el aviso: modo apagado conserva el texto actual para otro usuario; modo compartido muestra quién abrió y que la usan los usuarios de la sucursal. Mantener validación de permiso y pertenencia a tenant/sucursal.
11. En la respuesta de detalle `?id=`, agregar usuario relacionado en movimientos y gastos y el resumen “Por usuario”: entradas y salidas por medio de pago agrupadas por operador, limitado a datos del tenant/caja. El resumen no reemplaza los totales de la caja ni el arqueo único.
12. En el cierre, filtrar el conteo de comprobantes pendientes por `SucursalId` de la caja que se cierra además del tenant y los criterios actuales. Conservar lock, transacción, `updateMany` con `FechaCierre: null`, respuesta de conflicto y control contra doble cierre de SPEC-COR-001.
13. Ampliar `src/app/api/caja/route.test.ts` para modo, aviso, resumen por usuario/medio, valores legacy nulos, pendientes de esta sucursal vs. otra, multi-tenant y cierre concurrente. Añadir la ruta a `src/app/api/permisos-rutas.test.ts` solo si la revisión detecta que cambió la superficie/permiso requerido; la spec no agrega permisos nuevos.

**Control 5:** revisar serialización de BigInt/Decimal y límites por tenant/sucursal; probar un cierre exitoso y una colisión de cierre mediante pruebas existentes, sin acceder a producción.

### Paso 6: interfaz y reportes

14. Extender tipos y consulta de `src/hooks/useCaja.ts` con `compartida`, `puedeUsarla` y agregados por usuario; ampliar `useCaja.test.tsx`.
15. En `src/components/caja/CajaActual.tsx` y `CajaResumenCompartido.tsx`, mostrar estado compartido, usuario en los movimientos y sección “Por usuario” solo cuando CajaCompartida está activa. Con modo apagado no introducir resumen nuevo ni cambiar la presentación vigente.
16. En `src/components/caja/ReporteCajaImprimible.tsx` y `src/lib/caja/emailCierre.ts`, incorporar el mismo resumen/atribución para cierres; con datos históricos sin usuario mostrar un rótulo neutro y no fallar. Extender tests de componentes y email.

**Control 6:** comparar pantalla, impresión y correo con una misma caja de varios usuarios; confirmar que totales por usuario suman los agregados de caja sin alterar diferencias ni arqueo total.

### Paso 7: cierre y documentación

17. Actualizar `docs/modules/caja.md`, `docs/API.md`, `docs/ROADMAP.md` y `docs/CHANGELOG.md`; actualizar el mapa del portal según convención cuando la spec se cierre (no durante la ejecución de este plan). No editar spec.md desde tareas de implementación.
18. Ejecutar pruebas focalizadas de helper, API, configuración, gastos, hook, componentes y email; luego `pnpm test`, `npx tsc --noEmit`, `npx eslint src --quiet`.
19. Aplicar únicamente las fases E2E aprobadas para el cierre de spec, sobre DEV de pruebas. La spec exige suite completa al cerrar; incluir fases 7 Caja, 8 Ventas y 9 Compras dentro de la suite completa. No correr E2E durante esta fase de planificación.

**Control 7:** el líder revisa el diff completo, cobertura de criterios de §6, migración aplicada en DEV autorizado, validaciones y documentación. El usuario puede solicitar auditoría independiente de Antigravity en este punto; la coordinación y traslado de hallazgos queda a cargo del usuario.

## 2. Archivos afectados previstos

| Componente | Archivos |
|---|---|
| Datos | `prisma/schema.prisma`, migración nueva `prisma/migrations/<timestamp>_caja_compartida/migration.sql` |
| Helper/reglas | `src/lib/caja/buscarCajaAbierta.ts`, `src/lib/caja/buscarCajaAbierta.test.ts` |
| Preferencia | `src/app/api/admin/configuracion/preferencias-venta/route.ts` y su test existente o nuevo; `src/components/configuracion/ventas/ConfiguracionCaja.tsx` y su test |
| Caja/gastos | `src/app/api/caja/route.ts`, `src/app/api/caja/route.test.ts`, `src/app/api/gastos/route.ts`, `src/app/api/gastos/route.test.ts`, `src/app/api/permisos-rutas.test.ts` si aplica |
| Frontend y reporte | `src/hooks/useCaja.ts`, `src/hooks/useCaja.test.tsx`, `src/components/caja/CajaActual.tsx`, `src/components/caja/CajaResumenCompartido.tsx`, `src/components/caja/ReporteCajaImprimible.tsx`, tests de componentes |
| Email | `src/lib/caja/emailCierre.ts`, `src/lib/caja/emailCierre.test.ts` |
| Documentación/cierre | `docs/modules/caja.md`, `docs/API.md`, `docs/ROADMAP.md`, `docs/CHANGELOG.md`, `e2e/journey/06-caja.spec.ts` y fixtures auxiliares si los criterios lo requieren |

El helper alcanzará las rutas consumidoras ya delegadas por SPEC-VENT-001: ventas, cobros de ventas diferidas, cuenta corriente de clientes, pagos a proveedores, gastos, compras, nota de crédito y nota de débito. Solo tocar sus archivos si el relevamiento de implementación demuestra que el contrato real difiere del aprobado; cualquier expansión debe volver a aprobación antes de modificar alcance.

## 3. Riesgos y mitigación

| Riesgo | Mitigación |
|---|---|
| Romper caja exclusiva con la opción apagada. | Caracterización previa, default DB/UI false, pruebas de compatibilidad sobre los flujos del helper y aviso existente. |
| Usuario de otro tenant/sucursal utiliza caja compartida. | Toda búsqueda filtra tenant de sesión y sucursal activa; respetar `verifyUserBranchAccess`/validación de contexto y `caja:set`; tests cruzados tenant/sucursal. |
| Cambios pisan protecciones de concurrencia de SPEC-COR-001. | Revisar lock/transacción vigentes antes de tocar; no mover el lock ni eliminar `updateMany` condicional; pruebas de carrera de cierre y apertura existentes. |
| Desacuerdo entre `FechaCierre` y `UsuarioCierreId`. | La spec establece `FechaCierre: null` como criterio común; comprobar estados discrepantes en test y conservar ambos campos al cerrar. |
| Diferencias entre resumen, arqueo, reporte y correo. | Reusar una forma agregada común o una única transformación testeada; sumar entradas/salidas por método y usuario y compararlas contra totales globales. |
| Gastos y movimientos históricos sin usuario. | `Gasto.UsuarioId` nullable; representar legado como “Sin usuario registrado”; no backfill ni atribución retrospectiva. |
| Cambiar caja abierta afecta rutas compartidas por el portal. | Contratos caracterizados en todas las familias de rutas; verificar escenarios de pedidos de specs 9/11 y excepción de rendiciones CAJA-7. |
| Migración se solapa con SPEC-PROV-002 en Prisma/DEV. | No ejecutar en paralelo sobre schema/migración; integrar cambios en secuencia y aplicar cada migración solo sobre DEV identificado y autorizado. |
| Estado de rama o ambiente no coincide con documentación. | Antes de implementación, confirmar base de rama con el usuario y verificar estado real de migraciones y entorno. El plan no presume condiciones DEV listas. |

## 4. Puntos de control y aprobaciones

| Punto | Revisión del líder |
|---|---|
| Antes de T1 | Confirmar base/branch autorizada, estado limpio esperado aparte de cambios preexistentes y que las specs 1 y COR-001 estén integradas en la base elegida. |
| Tras T1 | Caracterización reproduce el comportamiento actual apagado y fija las garantías de concurrencia/integridad. |
| Tras T2 | Schema y SQL son aditivos, seguros para datos existentes y default false; DEV verificado antes de aplicar. |
| Tras T3 | Helper es la única autoridad de selección; sucursal, permiso y tenant están comprobados; modo apagado conserva contrato. |
| Tras T5 | Resumen y cierre correctos; pendientes de otra sucursal no bloquean; no se pierde el guard de concurrencia. |
| Tras T6 | UI, reporte y email reflejan la misma atribución por usuario; modo apagado es compatible. |
| Cierre | Suite, TypeScript, ESLint, suite E2E completa y documentación aprobadas; revisión independiente opcional mediante Antigravity coordinada por el usuario. |

## 5. Fuera de este plan

Se mantienen los límites de §3 y §11 de la spec: varias cajas por sucursal, arqueo por usuario, cambios al puesto de caja separado, cambios a rendiciones excepto exigir cajero de turno, nuevos permisos, activación por defecto y trabajo en Caja Compartida deshabilitada con comportamiento distinto al actual. No se implementan specs 2, 9, 11 o 20 ni funcionalidades de ellas; solo se preservan sus contratos vigentes.
