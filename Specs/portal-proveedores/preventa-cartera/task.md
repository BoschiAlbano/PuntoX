# Tareas — SPEC-CALLE-001: módulo de preventa, zonas y cartera

Spec: [spec.md](spec.md) v1.3.0 · Plan: [plan.md](plan.md)

**Estado:** ✅ aprobadas por Albano el 28/12/2026; implementada y cerrada ese día.
**Fases E2E afectadas:** 10 Empleados y roles (`09-empleados-roles.spec.ts`), 14 Portal de proveedores (`13-portal-proveedores.spec.ts`) y una nueva, la 18.
**Suite completa:** sí, al cierre: cambian el schema, los permisos y el menú.
**Migración:** una, `…_preventa_cartera`, solo de agregado. Se aplica con autorización explícita y después se reinicia `next dev`.

## Reglas de ejecución

- **Sin agentes** (decisión de Albano, 28/12/2026): la sesión principal implementa cada tarea, escribe sus tests y la valida contra la spec.
- Una tarea por vez, con `tsc` y ESLint al terminar cada una.
- Los tests existentes siguen pasando sin cambiar lo que esperan.
- Toda ruta nueva: `getAuthContext({ permission, tipoComercio: "PROVEEDOR" })`, `exigirModuloPreventa()`, Zod, `handleError` y su caso en `permisos-rutas.test.ts` y `tipo-comercio-rutas.test.ts`.
- Un solo commit al cerrar la spec, cuando Albano lo pida.

| ID | Tarea | Depende de | Estado |
|---|---|---|---|
| T01 | Spec al día, modelo de datos y migración | Aprobación | ✅ migración aplicada en la base de prueba |
| T02 | Permisos y módulo activo | T01 | ✅ |
| T03 | Activar el módulo y perfiles predefinidos | T02 | ✅ probada contra la base |
| T04 | Ruta del día y ubicación (reglas puras) | — | ✅ |
| T05 | Preventistas y acceso al depósito | T02 | ✅ probada contra la base |
| T06 | Zonas de venta | T05 | ✅ probada contra la base |
| T07 | Cartera y ruta (servidor) | T04, T06 | ✅ probada contra la base |
| T08 | Panel (servidor) | T07 | ✅ probada contra la base |
| T09 | Pantallas: activar, menú, zonas y preventistas | T03, T05, T06 | ✅ con tests y revisión visual |
| T10 | Mapa y búsqueda por dirección | T07 | ✅ con tests y revisión visual |
| T11 | Pantallas: cartera y ruta | T07, T10 | ✅ con tests y revisión visual |
| T12 | Pantalla del panel | T08 | ✅ con tests y revisión visual |
| T13 | E2E | T09, T11, T12 | ✅ suite completa: 314 en verde y 1 salteado |
| T14 | Documentación y cierre | T13 | ✅ |

---

### T01 — Spec al día, modelo de datos y migración

- **Archivos:** `spec.md` (1.3.0, con lo aprobado), `prisma/schema.prisma`, `prisma/migrations/…_preventa_cartera/migration.sql`.
- **Qué:** PD1, PD2, las respuestas a PQ1 a PQ5 y las correcciones del plan.
- **Aceptación:** solo agrega; borrar definitivamente un cliente o un empleado sigue funcionando con cartera cargada.
- **Verificación:** `npx prisma validate`, `npx prisma generate`, `npx tsc --noEmit`. Con autorización: aplicar y comprobar que no hay diferencias de esquema.

### T02 — Permisos y módulo activo

- **Archivos:** `src/lib/constants/permissions.ts`, `src/lib/tenant/modulos.ts`, `src/lib/preventa/modulo.ts`, `src/app/api/auth/me/route.ts`, `src/app/api/roles/route.ts` y sus tests.
- **Qué:** PD3, PD4, D2, R1 y corrección 6.
- **Aceptación:**
  - una tienda no ve ni puede guardar los permisos nuevos;
  - un proveedor los ve en el editor de roles solo con el módulo activo;
  - editar un rol con el módulo apagado conserva sus permisos de calle;
  - con el módulo apagado, 403 también para el administrador.
- **Verificación:** `npx vitest run src/lib/tenant src/lib/constants src/lib/preventa src/app/api/roles src/app/api/auth`.

### T03 — Activar el módulo y perfiles predefinidos

- **Archivos:** `src/lib/preventa/perfiles.ts`, `src/lib/proveedor/perfil.ts`, `src/lib/validations/perfilProveedor.schema.ts` y sus tests.
- **Qué:** PD5, D1, D3, R2, PQ3 y corrección 5.
- **Aceptación:**
  - al prender se crean "Preventista" y "Repartidor", cada uno solo con los permisos de su módulo;
  - apagar y volver a prender no duplica ni pisa los cambios del comercio;
  - si ya hay un rol "Preventista" propio, el predefinido lleva otro nombre;
  - solo el administrador; un error no deja el módulo a medio prender.
- **Verificación:** `npx vitest run src/lib/preventa src/lib/proveedor src/app/api/portal-proveedor/perfil`.

### T04 — Ruta del día y ubicación (reglas puras)

- **Archivos:** `src/lib/preventa/ruta.ts`, `src/lib/preventa/ubicacion.ts` y sus tests.
- **Qué:** D8, D9, R5, R6 y correcciones 1 a 3.
- **Aceptación:**
  - cada 2 semanas desde el 07/12: está el 07/12 y el 21/12, y no el 14/12; también al cambiar de mes y de año;
  - lunes y jueves cada 2 semanas: los dos días caen en la misma semana;
  - una fecha de referencia futura no adelanta visitas;
  - ordena por número y después por dirección; quien no tiene número va al final;
  - lee los formatos comunes de link; rechaza otros sitios y coordenadas imposibles;
  - un link corto que redirige fuera de Google se rechaza.
- **Verificación:** `npx vitest run src/lib/preventa`.

### T05 — Preventistas y acceso al depósito

- **Archivos:** `src/lib/preventa/preventistas.ts`, `src/app/api/portal-proveedor/preventa/preventistas/route.ts`, `src/lib/validations/preventa.schema.ts` y sus tests.
- **Qué:** PD6, D4, D13, PQ4, R3 y correcciones 4 y 9.
- **Aceptación:**
  - lista a quienes tienen el permiso por un perfil; no a bloqueados ni dados de baja;
  - muestra quién no tiene acceso al depósito actual;
  - "Dar acceso" suma el depósito sin cambiar la sucursal por defecto, salvo que no tenga ninguna; repetirlo no cambia nada; queda en la auditoría;
  - un usuario de otro comercio o sin permiso de calle, 400.
- **Verificación:** `npx vitest run src/lib/preventa src/app/api/portal-proveedor/preventa`.

### T06 — Zonas de venta

- **Archivos:** `src/lib/preventa/zonas.ts`, `src/app/api/portal-proveedor/preventa/zonas/route.ts` y sus tests.
- **Qué:** D5, D7, PQ5, R3 y R5.
- **Aceptación:**
  - alta, edición, baja y borrado definitivo; con clientes no se borra (409);
  - muestra los días de entrega de la zona de reparto;
  - cambiar el preventista o los días no toca a los clientes; la acción aparte sí, e informa cuántos tienen días propios;
  - nombre repetido entre activas, 409; zona de reparto de otro comercio, 400.
- **Verificación:** `npx vitest run src/lib/preventa src/app/api/portal-proveedor/preventa`.

### T07 — Cartera y ruta (servidor)

- **Archivos:** `src/lib/preventa/cartera.ts`, `src/app/api/portal-proveedor/preventa/{cartera,ruta}/route.ts` y sus tests.
- **Qué:** PD7, PD8, PD9, D6, D7, D10, R4 y correcciones 2, 4 y 10.
- **Aceptación:**
  - lista todos los clientes activos, con filtros por zona, preventista, sin asignar, localidad y día;
  - 80 clientes en una acción quedan con la zona, su preventista y sus días; un cliente ajeno rechaza todo;
  - quitar de la cartera no toca al cliente;
  - un preventista inválido, 400;
  - reordenar cambia solo a los clientes de esa ruta; si la ruta cambió, 409;
  - saldo y tienda en PuntoX salen de lo que ya existe, sin una consulta por cliente.
- **Verificación:** `npx vitest run src/lib/preventa src/app/api/portal-proveedor/preventa`.

### T08 — Panel (servidor)

- **Archivos:** `src/lib/preventa/panel.ts`, `src/lib/analiticas/ventas.ts`, `src/app/api/portal-proveedor/preventa/panel/route.ts` y sus tests.
- **Qué:** PD10, D11 y correcciones 4, 8 y 11.
- **Aceptación:**
  - por preventista: clientes, para visitar hoy, pedidos, vendido, deuda vencida con su monto y sin compras en 30 días;
  - vendido descuenta notas de crédito y devoluciones, y suma notas de débito;
  - la suma por cliente coincide con el total de `resumenVentas()` para los mismos datos;
  - avisa los clientes sin preventista o con uno que ya no lo es;
  - la cantidad de consultas no depende de la cantidad de clientes.
- **Verificación:** `npx vitest run src/lib/preventa src/lib/analiticas src/app/api/portal-proveedor/preventa`.

### T09 — Pantallas: activar, menú, zonas y preventistas

- **Archivos:** `src/components/portal-proveedor/{perfil,preventa}/`, `src/app/(dashboard)/portal-proveedor/preventa/{zonas,preventistas}/page.tsx`, `Sidebar.tsx`, `src/lib/permissions/routePermissions.ts`, `src/components/empleados/` (marca "Predefinido") y sus tests.
- **Qué:** §5.4, PD13 y corrección 12.
- **Aceptación:**
  - el interruptor explica lo que hace; al prenderlo, el menú aparece sin volver a iniciar sesión;
  - apagado, entrar por la dirección lleva al inicio;
  - guardar una zona con cambios pregunta si pasarlos a sus clientes;
  - sin `preventa:set`, solo lectura.
- **Verificación:** tests de componente y revisión visual en computadora y celular.

### T10 — Mapa y búsqueda por dirección

- **Archivos:** `src/components/mapa/` (nuevo), `src/lib/preventa/georef.ts`, `src/app/api/portal-proveedor/preventa/ubicacion/route.ts`, `package.json`, la guía de variables de entorno en `docs/` y sus tests.
- **Qué:** PD11 y PD12. Suma la dependencia `maplibre-gl`.
- **Aceptación:**
  - el mapa se descarga solo en las pantallas que lo usan;
  - mover el pin cambia las coordenadas; la ruta muestra los puntos en orden y dice cuántos clientes no tienen ubicación;
  - si el servicio no responde, se ve el aviso y se puede guardar igual;
  - a Georef llegan solo la dirección y la localidad;
  - los créditos del mapa están a la vista.
- **Verificación:** tests con los servicios simulados y revisión visual en computadora y celular.

### T11 — Pantallas: cartera y ruta

- **Archivos:** `src/components/portal-proveedor/preventa/{Cartera,Ruta}*`, `src/app/(dashboard)/portal-proveedor/preventa/{cartera,ruta}/page.tsx` y sus tests.
- **Qué:** D9, D10, PD13 y correcciones 2 y 7.
- **Aceptación:**
  - asignación masiva con los datos de la zona ya completos y editables;
  - pegar un link completa la ubicación; "Abrir en Google Maps" usa las coordenadas o la dirección;
  - "Invitar a PuntoX" solo sin tienda vinculada y con permiso;
  - subir y bajar en la ruta, también con el teclado, y aviso si el cliente se visita otro día;
  - un error no borra lo escrito.
- **Verificación:** tests de componente y revisión visual en computadora y celular.

### T12 — Pantalla del panel

- **Archivos:** `src/components/portal-proveedor/preventa/Panel*`, `src/app/(dashboard)/portal-proveedor/preventa/page.tsx` y sus tests.
- **Qué:** D11 y §5.4.
- **Aceptación:** tarjetas por preventista, cambio de período, y tablas de deuda vencida y sin compras; sin preventistas, explica los pasos para empezar.
- **Verificación:** tests de componente y revisión visual en computadora y celular.

### T13 — E2E

- **Archivos:** `e2e/journey/18-preventa.spec.ts` (nuevo) y su README.
- **Qué:** activar, dar acceso al depósito a un preventista, crear una zona, asignar clientes, ver y reordenar la ruta, ver el panel, apagar el módulo y comprobar que se oculta y que los datos siguen.
- **Aceptación:** se puede repetir el mismo día y deja el módulo como estaba. No depende de los servicios del mapa ni de direcciones.
- **Verificación:** con autorización, las fases afectadas y después la suite completa.

### T14 — Documentación y cierre

- **Archivos:** `docs/modules/preventa.md` (nuevo), `docs/{API,CHANGELOG,ROADMAP,ESTADO_ACTUAL,TESTING,README}.md`, `docs/modules/README.md`, el [mapa](../README.md), `spec.md`, `plan.md` y este archivo.
- **Aceptación:** cada escenario de la spec tiene su test, salvo el de cargas y faltantes, que es de la spec 19; `pnpm test`, `npx tsc --noEmit`, `npx eslint src --quiet` y la compilación de producción sin errores.

## Cierre (28/12/2026)

- **Unitarios:** 12688 pasaron, 239 salteados y 0 fallaron (673 archivos, con `--maxWorkers=4`).
- **E2E:** 315 tests en la suite completa (1,4 h): 314 en verde, 1 salteado (5.10) y 0 fallaron. La fase 18 es nueva (8 tests).
- **`tsc`, ESLint y compilación de producción:** sin errores.
- **Mapa en producción:** la fase 18 pasó 8/8 contra `next start`, con el mapa dibujado en la ficha y en la ruta
- **Sin medir:** 2.000 clientes.
