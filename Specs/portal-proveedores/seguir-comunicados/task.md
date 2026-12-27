# Tareas — SPEC-PROV-012: seguir proveedores y comunicados

Spec: [spec.md](spec.md) v1.3.0 · Plan: [plan.md](plan.md)

**Estado:** ✅ Aprobadas por Albano el 26/12/2026; 🟢 implementadas y cerradas el mismo día.
**Fases E2E afectadas:** 14 Portal de proveedores (`13-portal-proveedores.spec.ts` y `14-directorio-verificacion.spec.ts`).
**Suite completa:** sí, al cierre: cambia el schema, los permisos y la campanita, que ven todos los comercios.
**Migración:** una, `…_comunicados`, solo de agregado. Se aplica con autorización explícita y después se reinicia `next dev`.

## Reglas de ejecución

- Una tarea por agente, con sus tests; el líder valida contra la spec y corre `tsc` y ESLint entre tareas.
- Dos agentes a la vez solo con archivos distintos.
- Los tests existentes siguen pasando sin cambiar lo que esperan, salvo los conteos de permisos del proveedor (63 → 66).
- Toda ruta nueva: `getAuthContext({ permission, tipoComercio })`, Zod, `handleError`, y su caso en `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts` (los integra el líder).
- Supabase Storage, siempre simulado en los tests.
- Un solo commit al cerrar la spec, cuando Albano lo pida.

| ID | Tarea | Depende de | Estado |
|---|---|---|---|
| T01 | Spec al día, modelo de datos y migración | Aprobación | ✅ (migración aplicada en la base de prueba el 26/12/2026) |
| T02 | Módulo `comunicados`: permisos y menú | — | ✅ |
| T03 | Audiencia y cupo del día | T01 | ✅ |
| T04 | Seguir, silenciar y seguimiento al aprobar | T01 | ✅ |
| T05 | Envío y campanita | T03 | ✅ |
| T06 | Rutas de comunicados y métricas | T02, T05 | ✅ |
| T07 | Seguidores e invitar a ser cliente | T02, T04 | ✅ |
| T08 | Novedades de la tienda | T05 | ✅ |
| T09 | Productos nuevos, reposición y tarea diaria | T05 | ✅ |
| T10 | Límite por plan en el superadmin | T01 | ✅ |
| T11 | Pantallas del proveedor | T06, T07, T09 | ✅ |
| T12 | Pantallas de la tienda | T04, T07, T08, T09 | ✅ |
| T13 | Concurrencia en PostgreSQL | T09 | ✅ |
| T14 | E2E | T10 a T13 | ✅ (fase 15: 11/11 dos veces; suite completa: 288 en verde, 1 salteado, 0 fallos) |
| T15 | Documentación y cierre | T14 | ✅ |

**En paralelo:** T01 y T02; T03, T04 y T10; T07, T08 y T09; T11 y T12.

---

### T01 — Spec al día, modelo de datos y migración

- **Archivos:** `spec.md` (1.3.0, con lo aprobado), `prisma/schema.prisma`, `prisma/migrations/…_comunicados/migration.sql`.
- **Qué:** PD1 y PD2.
- **Aceptación:** solo agrega; crea un seguimiento por cada vínculo `APROBADO` o `SUSPENDIDO` y ninguno por los demás; los planes quedan con 3 por día; corre también en una base sin `storage`.
- **Verificación:** `npx prisma validate`, `npx prisma generate`, `npx tsc --noEmit`. Con autorización: aplicar, contar seguimientos contra vínculos y comprobar que no hay diferencias de esquema.

### T02 — Módulo `comunicados`

- **Archivos:** `src/lib/constants/permissions.ts`, `src/lib/permissions/routePermissions.ts`, `src/components/dashboard/Sidebar.tsx` y sus tests, `src/lib/tenant/modulos.test.ts`.
- **Qué:** PD13; en el menú, "Comunicados" (proveedor) y "Novedades" (tienda).
- **Aceptación:** el proveedor tiene 66 claves y la tienda 51; cada uno ve solo su ítem; sin `comunicados:page` no se entra a la pantalla.
- **Verificación:** los tests de esos archivos y `RolForm.test.tsx`.

### T03 — Audiencia y cupo del día

- **Archivos:** `src/lib/comunicados/audiencia.ts`, `src/lib/comunicados/limite.ts` y sus tests.
- **Qué:** PD4, correcciones 3, 7 y 8, y PQ2.
- **Aceptación:**
  - un cliente que dejó de seguir no recibe;
  - silenciar todo o un tipo lo saca, y solo de ese proveedor;
  - sin visibilidad, solo reciben los clientes; una tienda bloqueada, nunca;
  - zonas y listas alcanzan solo a clientes; localidades, a todos los seguidores;
  - un cliente sin lista propia entra por la lista por defecto;
  - el cupo cambia a la medianoche de Argentina, no a la de UTC, y cuenta enviados, retirados y programados del día.
- **Verificación:** `npx vitest run src/lib/comunicados`.

### T04 — Seguir, silenciar y seguimiento al aprobar

- **Archivos:** `src/lib/marketplace/seguimiento.ts`, `src/lib/validations/comunicados.schema.ts`, rutas `marketplace/proveedores/[id]/{seguir,preferencias}` y `marketplace/seguidos`, y el agregado en `portal-proveedor/vinculos` y `marketplace/invitaciones/[token]`, con sus tests. `siguiendo` en las respuestas de explorar, de la página del proveedor y de Mis proveedores.
- **Qué:** PD3, D1, D2, D12 y PQ1.
- **Aceptación:**
  - seguir es inmediato y repetirlo no falla;
  - un proveedor no visible y sin vínculo da 404;
  - aprobar por cualquiera de los dos caminos crea el seguimiento, sin pisar preferencias;
  - reactivar no lo crea;
  - "Reposición" no se puede silenciar.
- **Verificación:** `npx vitest run src/lib/marketplace src/app/api/marketplace src/app/api/portal-proveedor/vinculos`.

### T05 — Envío y campanita

- **Archivos:** `src/lib/comunicados/envio.ts`, `src/lib/notificaciones/notificar.ts` (envío a muchos comercios), `src/app/api/notificaciones/route.ts` y sus tests.
- **Qué:** PD5 y PD9.
- **Aceptación:**
  - un envío cortado se completa sin repetir;
  - audiencia vacía: 400 y no gasta cupo;
  - sobre el límite: 429 con el texto de la spec;
  - uno retirado a mitad del envío no sigue avisando;
  - sin `marketplace:get` no se ve en la lista ni suma al contador, y los demás avisos siguen igual.
- **Verificación:** `npx vitest run src/lib/comunicados src/lib/notificaciones src/app/api/notificaciones`.

### T06 — Rutas de comunicados y métricas

- **Archivos:** `src/app/api/portal-proveedor/comunicados/{route,audiencia/route,imagen/route}.ts`, `src/lib/comunicados/metricas.ts`, `src/lib/validations/comunicados.schema.ts` y sus tests.
- **Qué:** D5, D6, D13, PD11, PD12, correcciones 5 y 9, y PQ4.
- **Aceptación:**
  - borrador → programado → enviado → retirado, y ninguna otra transición (409);
  - se edita y se borra solo un borrador; uno programado se edita o se cancela;
  - fecha desde mañana y hasta 90 días;
  - ids de otro comercio en artículos, zonas o listas: 400;
  - no se puede elegir a mano `REPOSICION`, `VISITA` ni `PIDIERON_AVISO`;
  - los pedidos de la métrica respetan 7 días, tiendas alcanzadas y artículos enlazados.
- **Verificación:** `npx vitest run src/app/api/portal-proveedor/comunicados src/lib/comunicados`.

### T07 — Seguidores e invitar a ser cliente

- **Archivos:** `src/app/api/portal-proveedor/seguidores/route.ts` y su test, función de invitar en `src/lib/comunicados/seguidores.ts`.
- **Qué:** D14 y PD10.
- **Aceptación:** la respuesta trae solo nombre de fantasía, localidad, si es cliente y cuándo se invitó, con un test que fija las claves; una invitación cada 30 días aunque se toque dos veces a la vez; 409 en los casos de PD10.
- **Verificación:** `npx vitest run src/app/api/portal-proveedor/seguidores src/lib/comunicados`.

### T08 — Novedades de la tienda

- **Archivos:** `src/lib/marketplace/novedades.ts`, `src/lib/marketplace/catalogo.ts` (filtro interno `articuloIds`), `src/app/api/marketplace/novedades/route.ts` y sus tests.
- **Qué:** D11, PD8 y corrección 6.
- **Aceptación:**
  - la tienda ve solo lo que recibió y no fue retirado;
  - abrir marca leída la novedad y su aviso, también sin ser administrador;
  - abrir un artículo suma un clic;
  - quien no es cliente ve solo los públicos y nunca un precio propio;
  - la respuesta no trae audiencia, métricas ni otras tiendas.
- **Verificación:** `npx vitest run src/lib/marketplace src/app/api/marketplace/novedades`.

### T09 — Productos nuevos, reposición y tarea diaria

- **Archivos:** `src/lib/comunicados/automaticos.ts`, `src/app/api/marketplace/avisos-reposicion/route.ts`, `src/app/api/cron/comunicados/route.ts`, `vercel.json`, `src/app/api/portal-proveedor/publicaciones/route.ts` (`avisarSeguidores`) y sus tests.
- **Qué:** D9, D10, PD6, PD7, PQ1, PQ3 y PQ5.
- **Aceptación:**
  - 15 publicaciones del día dan un solo comunicado; 45, uno solo con 20 artículos;
  - correr la tarea dos veces no repite nada;
  - volver a tener stock avisa solo a quien lo pidió y borra su aviso;
  - un programado con la suscripción vencida vuelve a borrador y avisa al proveedor;
  - un proveedor que falla no frena a los demás;
  - sin `CRON_SECRET` correcto, 401.
- **Verificación:** `npx vitest run src/lib/comunicados src/app/api/cron src/app/api/portal-proveedor/publicaciones src/app/api/marketplace/avisos-reposicion`.

### T10 — Límite por plan

- **Archivos:** `src/app/api/admin/planes/route.ts`, `src/lib/validations/planSaas.schema.ts`, `src/components/admin/PlanForm.tsx` y sus tests.
- **Qué:** D8 y PD14 (superadmin).
- **Aceptación:** entero de 0 a 50, 3 por defecto; no se muestra en un plan solo de tiendas; editar otro dato del plan no lo cambia.
- **Verificación:** `npx vitest run src/app/api/admin/planes src/components/admin/PlanForm.test.tsx`.

### T11 — Pantallas del proveedor

- **Archivos:** `src/app/(dashboard)/portal-proveedor/comunicados/page.tsx`, `src/components/portal-proveedor/comunicados/`, `PublicarArticulosModal.tsx` y sus tests.
- **Qué:** §5.4 (Proveedor) y PD14.
- **Aceptación:** muestra a cuántas tiendas llega y el cupo antes de enviar; pide confirmar el envío, porque no se puede editar después; la casilla de avisar arranca apagada; un error no borra lo escrito.
- **Verificación:** tests de componente y revisión visual en computadora y celular.

### T12 — Pantallas de la tienda

- **Archivos:** `src/app/(dashboard)/compras/marketplace/{novedades,seguidos}/page.tsx`, `src/components/marketplace/` (`BotonSeguir`, `Novedades`, `ProveedoresSeguidos` y el agregado en `ExplorarProveedores`, `PaginaProveedor`, `CatalogoGeneral`, `TarjetaCatalogo` y `TarjetaProductoPublico`) y sus tests. La tarjeta de Seguir va primero; si la tarea queda grande, se divide en dos.
- **Qué:** §5.4 (Tienda) y PD14.
- **Aceptación:** Seguir y silenciar se ven al instante; "Avisame cuando haya" solo sin stock y se puede quitar; sin `marketplace:set` no aparecen los botones; el link de la invitación abre la solicitud; el menú muestra las novedades sin leer.
- **Verificación:** tests de componente y revisión visual en computadora y celular.

### T13 — Concurrencia en PostgreSQL

- **Archivos:** `src/lib/comunicados/comunicados.concurrent.test.ts` (se activa con `COMUNICADOS_DB_TESTS=1`).
- **Aceptación:** con lugar para uno, dos envíos a la vez dejan pasar uno; dos tareas diarias a la vez no repiten avisos; dos invitaciones a la vez mandan una. Usa comercios propios y limpia lo que crea.
- **Verificación:** con autorización, contra la base de prueba.

### T14 — E2E

- **Archivos:** `e2e/journey/15-seguir-comunicados.spec.ts` (nuevo, después de la 14) y su README.
- **Qué:** la tienda deja de seguir y vuelve a seguir al proveedor; el proveedor envía un aviso y ve a cuántos llega; la tienda lo encuentra en la campanita y en Novedades, y lo abre; el proveedor ve 1 leído; la tienda silencia "Avisos" y el siguiente no le llega; el proveedor retira y desaparece.
- **Aceptación:** se puede repetir el mismo día: sube el límite del plan y lo deja como estaba.
- **Verificación:** con autorización, la fase 14 entera y después la suite completa (también los 15 tests sin sesión).

### T15 — Documentación y cierre

- **Archivos:** `docs/modules/comunicados.md` (nuevo), `docs/{API,CHANGELOG,ROADMAP,ESTADO_ACTUAL,TESTING,README}.md`, `docs/modules/{README,directorio-verificacion,saas}.md`, `Specs/README.md`, el [mapa](../README.md), `spec.md`, `plan.md` y este archivo.
- **Qué:** en el ROADMAP queda pendiente la hora exacta de envío y la reposición inmediata, para cuando el plan de Vercel lo permita.
- **Aceptación:** cada escenario de la spec tiene su test; `pnpm test`, `npx tsc --noEmit`, `npx eslint src --quiet` y la compilación de producción sin errores.
