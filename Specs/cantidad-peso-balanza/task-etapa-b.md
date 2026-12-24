# Tareas — SPEC-VENT-002, Etapa B: lectura de la balanza y peso en vivo

Spec: [spec.md](spec.md) v1.3.1 · Plan: [plan-etapa-b.md](plan-etapa-b.md)

**Estado:** 🟡 TB1 a TB7 terminadas el 23/12/2026; falta TB8, que necesita un equipo. Plan, tareas y decisiones D9 a D14 y D16 aprobados por Albano el 23/12/2026.
**Fases E2E afectadas:** 8 Ventas (`07-ventas.spec.ts`)
**Suite completa:** sí, al cierre: cambia el campo de peso de todas las ventas.
**Migración:** ninguna.

## Reglas de ejecución

- Una tarea por vez, con sus tests, validada contra la spec antes de seguir.
- Los tests de la Etapa A y los de etiquetas **no se modifican**: prueban que sin balanza todo sigue igual (B6). Única excepción: el texto de R15, si alguno lo comprueba.
- Un solo commit al cerrar la etapa, cuando Albano lo pida.

| ID | Tarea | Depende de | Estado |
|---|---|---|---|
| TB1 | Lectores y perfiles | — | ✅ |
| TB2 | Preferencias y vigencia de la prueba | TB1 | ✅ |
| TB3 | Conexión y balanza simulada | TB1 | ✅ |
| TB4 | Configuración: "Balanza de esta computadora" | TB2, TB3 | ✅ |
| TB5 | Peso en vivo en el POS | TB2, TB3 | ✅ |
| TB6 | E2E | TB4, TB5 | ✅ |
| TB7 | Documentación y cierre | TB6 | ✅ |
| TB8 | Prueba con una balanza real (B7) | TB7 y un equipo | ⏸️ Espera una Cuora Max |

---

### TB1 — Lectores y perfiles

- **Archivos:** `src/lib/balanza/perfiles.ts`, `src/lib/balanza/lectores.ts` y sus tests (nuevos).
- **Qué:** los seis perfiles de la spec §7.3; estabilidad por repetición durante 500 ms cuando el mensaje no la informa (PD9, PD10, PD12).
- **Aceptación** (B8):
  - `02 30 30 30 2C 30 37 35 03 2F` (Systel A, manual) da 75 g; `000205` en el mismo protocolo da 205 g;
  - `14 01 30 30 30 33 35 32 65 30 30 30 30 30 30 74` (Cuora real) da 352 g, estable;
  - los mismos mensajes, partidos en cualquier punto o con basura antes, dan lo mismo;
  - cortado, con XOR mal, sobrecarga o texto que no es un número: no da peso; negativo: balanza vacía, sin peso;
  - el pedido de la Cuora para las direcciones 0 a 3 lleva la verificación correcta; un pedido propio de más de 2 bytes se rechaza.
- **Verificación:** `npx vitest run src/lib/balanza`

### TB2 — Preferencias y vigencia de la prueba

- **Archivos:** `src/lib/balanza/preferencias.ts` y su test (nuevos).
- **Qué:** guardar, leer y borrar la configuración de esta computadora (PD15).
- **Aceptación:** B5: cambiar cualquier dato, o el puerto, anula la prueba; datos dañados o `localStorage` bloqueado equivalen a "sin configurar", sin errores; cerrar sesión no la borra.
- **Verificación:** `npx vitest run src/lib/balanza/preferencias`

### TB3 — Conexión y balanza simulada

- **Archivos:** `src/lib/balanza/conexion.ts`, `src/lib/balanza/simulador.ts`, `src/types/web-serial.d.ts`, `src/hooks/useBalanza.ts` y sus tests (nuevos).
- **Qué:** PD11, PD16, PD17 y PD19; "Detectar" con los perfiles en orden.
- **Aceptación:** B4 y B9 en la conexión; B12, con el registro de todo lo que se envió; una respuesta tardía no se toma como la del pedido siguiente; cerrar y volver a abrir enseguida no falla; sin Web Serial informa "no disponible"; la simulada no se puede activar con `NODE_ENV=production`.
- **Verificación:** `npx vitest run src/lib/balanza src/hooks/useBalanza`

### TB4 — Configuración: "Balanza de esta computadora"

- **Archivos:** `src/components/configuracion/ventas/BalanzaComputadora.tsx`, `PruebaDePeso.tsx` y sus tests (nuevos); `src/app/(dashboard)/configuracion/ventas/page.tsx`.
- **Qué:** conectar, elegir perfil o detectar, cambiar sus datos, ver y copiar los mensajes, prueba de peso (§7.4), habilitar y quitar (PD18).
- **Aceptación:** B5; el perfil Cuora dice "sin confirmar"; la prueba exige 0 y dos pesos distintos y mayores a cero, y muestra la diferencia si no coincide; sin Web Serial explica qué navegador usar; no aparece en el alta inicial; se ve bien en escritorio y celular.
- **Verificación:** `npx vitest run src/components/configuracion`

### TB5 — Peso en vivo en el POS

- **Archivos:** `useArticuloEnEspera.ts`, `CantidadInput.tsx`, `VentasScreen.tsx` y `VentaGrid.tsx` de `src/components/ventas/`, y tests nuevos (`*.balanza.test.tsx`).
- **Qué:** R12 a R16 y R18 a R20 (PD13, PD14).
- **Aceptación:** B1 a B4, B6, B10 y B11; el total previo sigue al peso; un `UNIDAD` no cambia con la balanza; un control de stock que falla no cuenta como peso ya usado (R18); los tests de la Etapa A pasan sin cambios.
- **Verificación:** `pnpm test`, `npx tsc --noEmit`, `npx eslint src --quiet`, y prueba a mano con la balanza simulada.

### TB6 — E2E

- **Archivos:** `e2e/journey/07-ventas.spec.ts` y el README de la fase 8.
- **Qué:** con la balanza simulada: configurarla y pasar la prueba; vender 0,355 kg y controlar importe y stock; perder la conexión y terminar con el peso escrito.
- **Aceptación:** la fase 8 en verde y después la suite completa; 8.30 a 8.32 sin cambios; la configuración de prueba se borra al terminar.
- **Verificación:** `npx playwright test e2e/journey/07-ventas.spec.ts --project=chromium --workers=1`

### TB7 — Documentación y cierre

- **Archivos:** `docs/modules/ventas.md`, `docs/modules/configuracion.md`, `docs/CHANGELOG.md`, `docs/ROADMAP.md`, `docs/ESTADO_ACTUAL.md`, `Specs/README.md`, `docs/README.md` y la spec.
- **Qué:** cómo se configura una balanza, cómo se agrega o corrige un perfil y los pasos de §7.6.
- **Aceptación:** todos dicen "implementada, pendiente de prueba con una balanza real"; el ítem del ROADMAP queda abierto solo con B7.

### TB8 — Prueba con una balanza real

- **Qué:** los seis puntos de la spec §7.6 con una Systel Cuora Max, en Chrome y en Edge.
- **Aceptación:** B7. Si hay que corregir el perfil, el mensaje real se suma a los tests de TB1. Recién ahí se cierra la Etapa B y se quita "sin confirmar".
