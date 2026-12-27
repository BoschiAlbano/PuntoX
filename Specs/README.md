# 📐 Specs — desarrollo guiado por especificaciones (SDD)

Cada funcionalidad nueva de PuntoX arranca con una spec escrita y aprobada **antes** de escribir código. Hay una carpeta por spec:

```
Specs/
└── <nombre-de-la-spec>/
    ├── spec.md   ← qué y por qué: objetivo, alcance, decisiones, modelo, reglas, criterios de aceptación, tests, límites
    ├── plan.md   ← cómo: componentes, orden, riesgos y puntos de control
    └── task.md   ← tareas chicas con aceptación, verificación y archivos
```

| Spec | Identificador | Estado |
|---|---|---|
| [datos-impresion-comprobante](datos-impresion-comprobante/spec.md) | `SPEC-COMP-001` | 🟢 Implementada (03/12/2026) |
| [link-compartir-comprobante](link-compartir-comprobante/spec.md) | `SPEC-COMP-002` | 🟢 Implementada (03/12/2026) |
| [instalar-app-pwa](instalar-app-pwa/spec.md) | `SPEC-PWA-001` | 🟢 Implementada (05/12/2026) |
| [correcciones-auditoria](correcciones-auditoria/spec.md) | `SPEC-COR-001` | 🟢 Implementada (09/12/2026) |
| Núcleo transversal de cajas: [SPEC-CAJA-001 v2.2.1](portal-proveedores/caja-compartida/spec.md) (26, núcleo de caja) · [SPEC-CAJA-002](portal-proveedores/caja-por-usuario/spec.md) (27, Caja por Usuario) | `SPEC-CAJA-001`, `SPEC-CAJA-002` | ✅ Specs aprobadas por Albano el 10/12/2026 (CAJA-4 por sucursal; ADMINISTRADOR y SUPERADMIN supervisan; unicidad con locks de Postgres). 🟢 **CAJA-001 implementada en DEV (10–11/12/2026)**: migración aplicada en la base de prueba, concurrencia PostgreSQL y E2E completa en verde. 🟢 **CAJA-002 implementada en DEV (11/12/2026)**: `POR_USUARIO`, locks D1, monitor y consolidados de supervisión, filtros del historial; sin migración, concurrencia PostgreSQL 58 escenarios y E2E (fase 7 pasó a 25 tests). **Gate FISC-003 cumplido (14/12/2026): `COMPARTIDA` y `POR_USUARIO` pueden usarse con clientes** (regla de proceso, sin flags en el código); antes conviene medir la latencia real a la base. `TURNO_UNICO` es la modalidad predeterminada |
| [Gestión de medios y plataformas de pago](gestion-medios-pago/spec.md) | `SPEC-PAGO-001` | ✅ Aprobada (10/12/2026); [plan](gestion-medios-pago/plan.md) y [tareas](gestion-medios-pago/task.md) aprobados (23/12/2026); 🟢 implementada y cerrada (24/12/2026). Núcleo transversal, independiente del Portal |
| [Integridad y concurrencia fiscal](integridad-concurrencia-fiscal/spec.md) | `SPEC-FISC-003` | ✅ Aprobada (10/12/2026), plan y tareas aprobados (11/12/2026). 🟢 **Implementada y ✅ cerrada (11–14/12/2026)**: coordinador `SerieFiscal` con lease, fencing y reserva durable, 8 estados visibles, Verificar/Recuperar/Resolver, lotes con `after()` y cron diario, permisos `comprobantes`/`facturacion`/`facturacion_supervision`; migración `20261211120000_fisc003_serie_fiscal` aplicada solo en la base de prueba; concurrencia PostgreSQL 40/40; E2E completa en verde (183 pasaron, 1 salteado). **Gate productivo cumplido** para `COMPARTIDA` y `POR_USUARIO` (regla de proceso, sin flags). Ver [CHANGELOG](../docs/CHANGELOG.md) y [facturacion-afip.md](../docs/modules/facturacion-afip.md) |
| [Gestión general de comprobantes](gestion-general-comprobantes/spec.md) | `SPEC-FISC-004` | ✅ Aprobada (10/12/2026); [plan](gestion-general-comprobantes/plan.md) y [tareas](gestion-general-comprobantes/task.md) aprobados, implementada y 🟢 cerrada el 24/12/2026. Independiente de los gates de caja |
| [Políticas de autorización fiscal](politicas-autorizacion-fiscal/spec.md) | `SPEC-FISC-005` | ✅ Aprobada (10/12/2026); `V1..V4` siguen pendientes de validación contable; [plan](politicas-autorizacion-fiscal/plan.md) y [tareas](politicas-autorizacion-fiscal/task.md) aprobados, implementada y 🟢 cerrada el 24/12/2026; no activar la postergación en un comercio real hasta `V4`. No bloquea caja |
| [Cantidad o peso en el POS y balanza](cantidad-peso-balanza/spec.md) | `SPEC-VENT-002` | 🟢 Etapa A (campo Cantidad / Peso) implementada y ✅ cerrada el 22/12/2026, con [plan](cantidad-peso-balanza/plan.md) y [tareas](cantidad-peso-balanza/task.md) ejecutados. 🟡 Etapa B (balanza por Web Serial): [plan](cantidad-peso-balanza/plan-etapa-b.md) y [tareas](cantidad-peso-balanza/task-etapa-b.md) ejecutados el 23/12/2026; **implementada, pendiente de prueba con una balanza real**. Independiente del Portal |
| [Stock con 3 decimales](stock-tres-decimales/spec.md) | `SPEC-STOCK-002` | ✅ Implementada y cerrada el 23/12/2026, con [plan](stock-tres-decimales/plan.md) y [tareas](stock-tres-decimales/task.md) ejecutados. Va antes de las specs 13, 19 y 21 del Portal |
| [Base común de artículos](base-comun-articulos/spec.md) | `SPEC-ART-001` | ✅ Aprobada (24/12/2026); [plan](base-comun-articulos/plan.md) y [tareas](base-comun-articulos/task.md) de la etapa 1 aprobados, implementada y 🟢 cerrada el 26/12/2026; la etapa 2 (carga masiva) queda por decidir. Buscar y copiar artículos que ya cargó otro comercio. Depende de la spec 14 del Portal (categorías comunes) |
| [portal-proveedores/](portal-proveedores/README.md) (specs comerciales por etapas, 1 descartada, su [flujo y reglas](portal-proveedores/flujo-y-reglas.md) y mapa de dependencias; las cajas 26/27 pasaron al núcleo transversal) | `SPEC-VENT-001`, `SPEC-PROV-002`… | ✅ Specs aprobadas por el usuario el 06/12/2026 (las 4 y 5, de percepciones, pospuestas: `FISC-3`). 🟢 La spec 1 (`SPEC-VENT-001`, núcleo de ventas y compras) implementada el 09/12/2026. 🟢 **La spec 2 (`SPEC-PROV-002`, el proveedor como tipo de comercio, [spec v1.1.7](portal-proveedores/tenant-proveedor/spec.md)) implementada y ✅ cerrada el 14/12/2026**: `Tenant.Tipo` y Plan Proveedor, `modulos.ts` y `tipoComercio` en `getAuthContext`, perfil comercial en `/portal-proveedor/perfil`; migración `20261214120000_tenant_proveedor` aplicada solo en la base de prueba; E2E completa en verde (187 pasaron, 1 salteado); commit `f9d7dce` en master. Ver [CHANGELOG](../docs/CHANGELOG.md) y [portal-proveedor.md](../docs/modules/portal-proveedor.md). 🟢 **La spec 3 (`SPEC-CTA-001`, plazo de pago y deuda vencida, núcleo, [spec v1.3.3](portal-proveedores/plazo-pago-deuda-vencida/spec.md)) implementada y ✅ cerrada el 14/12/2026**: `src/lib/cuentaCorriente/` (saldo único en cuentas corrientes, listado, POS y resumen diario), `DiasPlazoPago` y `FechaVencimientoPago`, cobro aplicado a una factura, aviso de deuda vencida en el POS y 400 en `crearVenta()` si el cliente no tiene la cuenta corriente activa; migración `20261214130000_plazo_pago` aplicada solo en la base de prueba; unitarios 5497 verdes; E2E: fases 5 y 8 en verde y suite completa con 2 esperas por tiempo de carga (repetidas en verde); commit `1d1660c` en master. Ver [CHANGELOG](../docs/CHANGELOG.md) y [clientes.md](../docs/modules/clientes.md). El resto, sin código |

Una funcionalidad grande puede agrupar sus specs en una carpeta con un `README.md` que hace de mapa (orden, dependencias y estado de cada una), como [portal-proveedores/](portal-proveedores/README.md).

Las specs anteriores a esta carpeta ya no están en `docs/features/`: lo que hace hoy cada módulo está en [docs/modules/](../docs/modules/README.md) y lo que ya no refleja el código, en [docs/archivo/](../docs/archivo/README.md). Ahí está también el [borrador del Portal de Proveedores](../docs/archivo/portal-proveedores-marketplace.md), origen de sus specs.

---

## Fases

Cada fase se revisa y aprueba antes de pasar a la siguiente:

1. **Especificar** (`spec.md`): supuestos, problema, alcance, decisiones y preguntas abiertas. El usuario la aprueba.
2. **Planificar** (`plan.md`): componentes, dependencias, orden, riesgos y puntos de control. El usuario lo aprueba.
3. **Tareas** (`task.md`): cada tarea toca a lo sumo unos 5 archivos y tiene aceptación, verificación y archivos.
4. **Implementar**: una tarea por vez, con el equipo de agentes.

La spec es un documento vivo: si una decisión cambia, primero se actualiza la spec (con su historial) y después el código.

---

## Equipo de agentes

| Rol | Claude | Codex | Hace |
|---|---|---|---|
| **Líder** (orquestador) | Sesión principal, con el modelo que tenga elegido el usuario (hoy Opus 5.6) | Sesión principal (razonamiento High) | Escribe spec, plan y tareas con el usuario; reparte el trabajo; **valida** cada resultado contra la spec; aplica migraciones solo en DEV autorizado; marca las tareas; hace commits solo si el usuario lo pide. |
| **Implementador** | Opus 5.6, esfuerzo bajo, [.claude/agents/sdd-implementador.md](../.claude/agents/sdd-implementador.md) | Razonamiento Medium, [.codex/agents/sdd-implementador.toml](../.codex/agents/sdd-implementador.toml) | Escribe el código de producción de **una** tarea. |
| **Tests** | Opus 5.6, esfuerzo bajo, [.claude/agents/sdd-tests.md](../.claude/agents/sdd-tests.md) | Razonamiento Medium, [.codex/agents/sdd-tests.toml](../.codex/agents/sdd-tests.toml) | Escribe los tests de la tarea a partir de los criterios de aceptación y corre la suite. No modifica producción ni debilita pruebas. |
| **Documentación** | Opus 5.6, esfuerzo bajo, [.claude/agents/sdd-documentacion.md](../.claude/agents/sdd-documentacion.md) | Razonamiento Low, [.codex/agents/sdd-documentacion.toml](../.codex/agents/sdd-documentacion.toml) | Lee documentación y código (y fuentes externas) y responde con referencias. Solo lectura. |

En Claude, el modelo y el esfuerzo de cada agente se fijan en el encabezado de su archivo (`model` y `effort`), por decisión de Albano del 26/12/2026; las tareas de specs anteriores nombran los modelos que se usaban entonces.

En Codex no se fija un nombre de modelo en los perfiles: heredan un modelo disponible de la sesión principal y solo establecen el razonamiento del rol. Para una tarea técnica, fiscal, financiera o de seguridad, el líder puede solicitar una ejecución con mayor razonamiento si el modelo y el cliente instalados lo admiten.

### Ciclo de cada tarea

```mermaid
flowchart LR
    L1[Líder: elige la tarea] --> I[Implementador: código]
    I --> T[Tests: tests de la aceptación]
    T --> L2{Líder: valida contra la spec}
    L2 -- cumple --> M[Marca la tarea en task.md]
    L2 -- no cumple --> I
```

1. El líder pasa la tarea al implementador, con la spec y el plan. Si hace falta relevar algo antes, se lo pide al agente de documentación.
2. El implementador escribe el código, corre la verificación de la tarea e informa.
3. El agente de tests escribe los tests a partir de la aceptación y corre la suite completa.
4. El líder revisa el diff y los resultados contra la spec: aceptación, reglas, límites, multi-tenant y convenciones de `AGENTS.md`. Si no cumple, vuelve al implementador con lo que falta.
5. Con la tarea validada, el líder la marca en `task.md` y avisa al usuario.
6. **Cierre de agentes:** con la tarea validada, el líder cierra los agentes que trabajaron en ella. Un agente atiende **una sola tarea**: se le pueden pedir correcciones de esa tarea, pero la tarea siguiente la toma un agente nuevo, que arranca con el contexto limpio.

### Paralelización en Codex

La configuración de proyecto limita Codex a tres subagentes simultáneos; Claude conserva su propia política. Para cada spec, Codex usa una de estas modalidades de coordinación:

| Modalidad | Límite operativo | Cuándo usarla |
|---|---:|---|
| **Económica** | 1 subagente | Tarea pequeña, corrección simple o cuota limitada. |
| **Equilibrada (predeterminada)** | 2 subagentes | Implementación y pruebas encadenadas; hasta dos implementaciones solo si son independientes. |
| **Rápida** | 3 subagentes | Hay tres trabajos realmente independientes y archivos/recursos separados. |

Son límites de coordinación que indica el líder en cada delegación, no perfiles nativos distintos. El líder asigna por agente los archivos, criterios, dependencias, restricciones y verificaciones; revisa conflictos antes de iniciar. Tras recibir la entrega de una tarea, inicia sus pruebas focalizadas y puede iniciar otra tarea independiente en paralelo. Mantiene la validación y aprobación de la primera tarea, y no habilita trabajo dependiente hasta validar los contratos necesarios. Nunca dos agentes editan los mismos archivos ni se ejecutan suites de integración/E2E contra un entorno compartido durante cambios incompatibles.

Codex debe preferir contexto acotado, búsquedas dirigidas e informes concisos. No solicita historial completo si no hace falta, evita releer material ya establecido y no delega a otros subagentes desde un subagente salvo instrucción explícita del líder. Puede reutilizar el agente de una tarea para corregir esa misma tarea; para otra tarea usa contexto nuevo. Ejecuta pruebas focalizadas por tarea y reserva las suites generales para los puntos de control del proyecto, sin omitir verificaciones obligatorias. Al cierre de la spec, informa tareas completadas, agentes y pico de concurrencia, tiempo y pruebas observados, correcciones requeridas y tokens/cuota solo si el cliente entrega una medida fiable.

### Auditoría independiente opcional

En un punto de control del plan, una decisión crítica o el cierre de la spec, el usuario puede pedir una auditoría independiente con Antigravity. Sus hallazgos se devuelven al usuario, quien decide si los comparte con el líder de Claude o Codex; ningún equipo asume que puede invocar Antigravity directamente. La auditoría no crea un ciclo paralelo ni reemplaza la validación del líder.

### Agentes en curso

- Al empezar y al terminar cada tarea, el líder revisa la lista de agentes (`ListAgents`) y cierra (`TaskStop`) los que quedaron colgados o ya no tienen trabajo. Un agente que terminó su informe no consume recursos, pero no se reutiliza para otra tarea.
- Pueden trabajar dos agentes a la vez **solo si tocan archivos distintos** (por ejemplo, los tests de una tarea mientras se implementa la siguiente). Nunca dos sobre los mismos archivos, ni una instalación de dependencias mientras otro corre la suite.
- Las otras sesiones de Claude abiertas por el usuario (por ejemplo, en otra ventana de VS Code) no son agentes del equipo: el líder no las cierra ni les manda trabajo.

Al terminar todas las tareas: `pnpm test`, `npx tsc --noEmit`, `npx eslint src --quiet`, las fases E2E afectadas y después la suite E2E completa (ver abajo), documentación ([CHANGELOG](../docs/CHANGELOG.md), módulo, [API](../docs/API.md)) y la spec pasa a 🟢 Implementada.

### E2E: fases afectadas o suite completa

La suite completa (setup 0 más las fases 1–13, 14 en total, un worker) tarda unos 30 minutos. Desde el 07/12/2026, por decisión de Albano, se corre **al cerrar cada spec**.

- **Al cerrar una spec:** primero las fases que figuran en **Fases E2E afectadas** de su `task.md` y después la suite completa. Si una fase usa datos de otra (marcados con ⚠️ en su `README-fase-XX.md` de [e2e/journey/](../e2e/journey/README.md)), se corren las dos, en orden.
  ```bash
  npx playwright test e2e/journey/06-caja.spec.ts e2e/journey/07-ventas.spec.ts --project=chromium --workers=1
  ```
- **Suite completa** ([docs/TESTING.md](../docs/TESTING.md)):
  - al cerrar cada spec, después de las fases afectadas;
  - antes de un push o deploy a producción.
- Mientras corren los E2E contra `pnpm dev`, no se edita código: cada recarga del servidor puede hacer fallar un test que está bien. Se puede seguir con la `spec.md` o el `plan.md` de la próxima spec.

| Fase | Archivo | Cubre |
|---|---|---|
| 0 | `global-setup.ts` | Setup SuperAdmin |
| 1 | `e2e/auth/login-completo.spec.ts` | Autenticación |
| 2 | `01-onboarding.spec.ts` | Configuración de la tienda |
| 3 | `02-maestros.spec.ts` | Datos maestros |
| 4 | `03-productos.spec.ts` | Productos y stock |
| 5 | `04-clientes.spec.ts` | Clientes |
| 6 | `05-proveedores.spec.ts` | Proveedores |
| 7 | `06-caja.spec.ts` | Caja |
| 8 | `07-ventas.spec.ts` | Ventas, NC y ND |
| 9 | `08-compras.spec.ts` | Compras |
| 10 | `09-empleados-roles.spec.ts` | Empleados y roles |
| 11 | `10-sucursales.spec.ts` | Sucursales |
| 12 | `11-analiticas.spec.ts` | Dashboard y analíticas |
| 13 | `12-viaje-completo.spec.ts` | Viaje completo |

---

## Cómo crear una spec nueva

1. Carpeta `Specs/<nombre-en-kebab-case>/` con `spec.md`, `plan.md` y `task.md`.
2. Identificador `SPEC-<AREA>-<NNN>` y tabla de metadatos (versión, estado, fecha) con historial de cambios.
3. Registrarla en la tabla de arriba y en [docs/README.md](../docs/README.md).
4. En `task.md`, debajo del título, el campo de fases E2E (lo completa el líder al escribir las tareas y lo revisa al cerrar la spec):
   ```markdown
   **Fases E2E afectadas:** 7 Caja (`06-caja.spec.ts`), 8 Ventas (`07-ventas.spec.ts`)
   **Suite completa:** no — no toca schema, auth, permisos, multi-sucursal ni ventas netas
   ```
   Si la respuesta de **Suite completa** es sí, se dice por qué (por ejemplo: "sí — agrega una columna a `Comprobante`").
