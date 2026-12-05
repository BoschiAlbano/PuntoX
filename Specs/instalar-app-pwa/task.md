# Tareas — SPEC-PWA-001: Cartel para instalar la app (PWA)

Fase 3 de SDD. Spec: [spec.md](spec.md) · Plan: [plan.md](plan.md)

**Fases E2E afectadas:** 1 Autenticación (`e2e/auth/login-completo.spec.ts`), 12 Dashboard y analíticas (`11-analiticas.spec.ts`), más el test nuevo `e2e/pwa/cartel-instalar.spec.ts`
**Suite completa:** no, por decisión del usuario (04/12/2026), aunque agrega un script al layout raíz (`src/app/layout.tsx`). Se corren las fases afectadas y el test nuevo

Cada tarea la implementa el agente **implementador**, la cubre el agente de **tests** y la valida el **líder** antes de marcarla (ver [Specs/README.md](../README.md)).

- [x] **Tarea 1: Manifest (§5.4, D7, D8)** — ✅ validada (04/12/2026): `id`, `start_url: "/dashboard"`, sin `orientation`; 11 tests. Suite 1654/1654. Control del usuario (05/12/2026): instalada, abre en el login o en el dashboard si hay sesión
  - Aceptación:
    - `public/manifest.json` tiene `"id": "/"` y `"start_url": "/dashboard"`, y ya no tiene `orientation`. El resto queda igual.
    - Un test lee el manifest y comprueba esos tres campos, que hay íconos de 192 y 512 px, y que `display` es `standalone`.
  - Verificación: `npx vitest run src/lib/pwa/manifest.test.ts`. Punto de control: en Chrome de la computadora, Application › Manifest sin errores; instalar desde la barra de direcciones abre en `/dashboard` (sin sesión, en `/signin`).
  - Archivos: `public/manifest.json`, `src/lib/pwa/manifest.test.ts` (nuevo).

- [x] **Tarea 2: Lógica pura (§5.2, R3)** — ✅ validada (04/12/2026): `plataforma.ts` e `instalacion.ts`, funciones puras; 65 tests. Nota: el navegador interno de WhatsApp en iPhone puede presentarse igual que Safari y mostrar el cartel de instrucciones (riesgo aceptado en el plan: se cierra para siempre con un toque)
  - Aceptación:
    - `src/lib/pwa/plataforma.ts`, con funciones que reciben `window` y `navigator` como parámetros:
      - `esModoApp(win)`: `true` si algún `display-mode` es `standalone`, `fullscreen`, `minimal-ui` o `window-controls-overlay`, o si `navigator.standalone === true`;
      - `esIosSafari(nav)`: `true` en Safari de iPhone, iPod y iPad (incluido el iPad que se presenta como `MacIntel` con `maxTouchPoints > 1`); `false` con `CriOS`, `FxiOS`, `EdgiOS` y navegadores dentro de apps (`FBAN`, `FBAV`, `Instagram`, `WhatsApp`), y en cualquier otro sistema.
    - `src/lib/pwa/instalacion.ts`:
      - `CLAVE_INSTALACION = "puntox_pwa_instalacion"`;
      - `leerRespuesta(storage)`: devuelve `{ estado, fecha }` o `null`; con un valor roto o un `storage` que lanza, `null`;
      - `guardarRespuesta(storage, estado)`: guarda `{ estado, fecha: <ISO> }` y nunca lanza;
      - `debeMostrarCartel({ ruta, modoApp, respuesta, hayEvento, esIosSafari })`: aplica las cuatro condiciones de §5.2 y devuelve `"instalar"`, `"ios"` o `null`. Rutas válidas: `/signin` y `/dashboard` (exactas).
  - Verificación: `npx vitest run src/lib/pwa`, `tsc`, ESLint.
  - Archivos: `plataforma.ts` (nuevo), `plataforma.test.ts` (nuevo), `instalacion.ts` (nuevo), `instalacion.test.ts` (nuevo).

- [x] **Tarea 3: Captura temprana y hook (R1, R2, R4, D5)** — ✅ validada (04/12/2026): `capturaTemprana.ts` y `useInstalacionPwa.ts`; 38 tests nuevos, suite 1758/1758. `next/script` con `beforeInteractive` en Next 16.2 deja el script en el `<body>` y lo corre en la hidratación, así que va como `<script>` común en el `<head>` del layout raíz (alternativa prevista en el plan); comprobado en el HTML de `/signin`. `next build` compila; `pnpm build` completo falló en `prisma generate` por un archivo bloqueado (EPERM, probablemente por el `next dev` abierto), ajeno a esta tarea
  - Aceptación:
    - `src/lib/pwa/capturaTemprana.ts` exporta `SCRIPT_CAPTURA_PWA`, un texto de JavaScript sin dependencias que:
      - escucha `beforeinstallprompt`, llama a `preventDefault()`, guarda el evento en `window.__puntoxPwaEvento` y dispara `puntox:pwa-disponible`;
      - escucha `appinstalled`, borra el evento guardado y dispara `puntox:pwa-instalada`.
    - `src/app/layout.tsx` lo inserta con `next/script` (`id="puntox-pwa-captura"`, `strategy="beforeInteractive"`). En el HTML de `/signin` (`curl` contra `next dev`) el script aparece antes de los bundles de la app. Si no, se usa un `<script>` común en el `<head>` (ver riesgos del plan).
    - `src/hooks/useInstalacionPwa.ts` (`useInstalacionPwa(ruta)`):
      - arma el estado con las funciones de la tarea 2, leyendo `window.__puntoxPwaEvento` al montar y escuchando `puntox:pwa-disponible` y `puntox:pwa-instalada`;
      - devuelve `{ variante: "instalar" | "ios" | null, instalar(), rechazar() }`;
      - `instalar()`: llama a `prompt()` una sola vez y, según `userChoice`, guarda "instalada" (`accepted`) o "rechazada" (`dismissed`); después descarta el evento;
      - `rechazar()`: guarda "rechazada";
      - con `puntox:pwa-instalada`, guarda "instalada";
      - en los tres casos, `variante` pasa a `null`.
    - Todo el acceso a `window`, `navigator` y `localStorage` está dentro de `useEffect` o de los manejadores (no rompe el render del servidor).
  - Verificación: `npx vitest run src/lib/pwa src/hooks/useInstalacionPwa.test.ts` (el test del script lo evalúa en jsdom y dispara un `beforeinstallprompt` simulado); `pnpm build`; `tsc`; ESLint.
  - Archivos: `capturaTemprana.ts` (nuevo), `capturaTemprana.test.ts` (nuevo), `src/app/layout.tsx`, `useInstalacionPwa.ts` (nuevo), `useInstalacionPwa.test.ts` (nuevo).

- [x] **Tarea 4: El cartel en login y dashboard (§5.5, D6, R5 a R7)** — ✅ validada (05/12/2026): `InstalarAppAviso.tsx` con `posicionMovil` (v1.2.0: arriba en el login en celular); 29 tests, suite 1787/1787. `e2e/auth/login-completo.spec.ts` 10/10; los 4 de `login-dashboard` y `login-ventas` fallan por las credenciales del usuario legacy (`e2euser`, "usuario o contraseña incorrectos"), sin el cartel en pantalla. Control del usuario (05/12/2026): la instalación funciona. **Corrección v1.3.0:** la entrada del cartel en el login se veía rara; ahora aparece a 1 s (al terminar la entrada de la página), entra desde su borde (abajo desde `md`) con la curva de las transiciones de página, e isotipo `eager`. 29/29 y fase 1 10/10
  - Aceptación:
    - `src/components/pwa/InstalarAppAviso.tsx` (componente cliente) usa `useInstalacionPwa` y recibe `demoraMs` (0 por defecto):
      - variante `"instalar"`: "Instalá PuntoX en este dispositivo", el texto de §5.5, **"Instalar"**, **"No, gracias"** y la cruz;
      - variante `"ios"`: "Agregá PuntoX a tu pantalla de inicio", las instrucciones, **"Entendido"**, **"No, gracias"** y la cruz; las tres opciones llaman a `rechazar()`;
      - tarjeta abajo, de ancho completo en el celular y en la esquina inferior derecha desde `md`, con margen `safe-area-inset-bottom`; no es un modal ni usa backdrop;
      - región con `aria-label="Instalar PuntoX"`, botones alcanzables con teclado, no toma el foco al aparecer, y la animación de entrada se apaga con `prefers-reduced-motion`;
      - isotipo de PuntoX y colores de DESIGN.md (botón principal `#0066FF`).
    - Se monta en `src/app/(auth)/signin/page.tsx` sin demora y en `src/app/(dashboard)/dashboard/page.tsx` con `demoraMs={3000}`.
    - En el celular, con el cartel visible, los campos y el botón "Iniciar sesión" del login quedan a la vista y se pueden tocar (R6). **Cambiado en v1.2.0:** prop `posicionMovil: "abajo" | "arriba"` (por defecto `"abajo"`); el login usa `"arriba"` (debajo de `md`, arriba con `safe-area-inset-top`, sin espaciador); desde `md` siempre abajo a la derecha.
    - **Cambiado en v1.4.0** (pedido del usuario: menos invasivo): arriba en celular y en computadora (esquina superior derecha desde `md`), en el dashboard debajo del encabezado (prop `bajoEncabezado`), tarjeta compacta, 3 s en el login y en el dashboard, entrada suave de arriba hacia abajo. Se sacan `posicionMovil` y el espaciador. ✅ Validado (05/12/2026): 28 tests del cartel, 143 de PWA en total, suite 1786/1786; E2E `e2e/pwa` 5/5 y fase 1 10/10; docs al día.
  - Verificación: `npx vitest run src/components/pwa`, `tsc`, ESLint; `npx playwright test e2e/auth --project=chromium --workers=1` sigue en verde. Puntos de control: revisión visual del usuario (computadora y celular, las dos variantes) e instalación real en Chrome Android, Chrome o Edge en Windows y Safari en iPhone (cierra Q3).
  - Archivos: `InstalarAppAviso.tsx` (nuevo), `InstalarAppAviso.test.tsx` (nuevo), `src/app/(auth)/signin/page.tsx`, `src/app/(dashboard)/dashboard/page.tsx`.

- [x] **Tarea 5: E2E y documentación** — ✅ validada (05/12/2026): `e2e/pwa/cartel-instalar.spec.ts` 4/4; fases 1 y 12 24/24 (sin suite completa, por decisión del usuario); CHANGELOG, ESTADO_ACTUAL, autenticacion.md y SEO-GUIA al día. Para cerrar la spec: la prueba en Android e iPhone (Q3) y registrar la spec en `docs/README.md` cuando el otro agente lo libere
  - Aceptación:
    - **E2E** `e2e/pwa/cartel-instalar.spec.ts`, sin sesión, en `/signin`:
      - se simula `beforeinstallprompt` con `prompt()` y `userChoice` falsos; aparece el cartel;
      - "No, gracias" lo cierra; al recargar y volver a simular el evento, no aparece;
      - en un contexto nuevo, "Instalar" con `userChoice` `accepted` lo cierra y deja guardado "instalada".
    - **Documentación:**
      - CHANGELOG;
      - ESTADO_ACTUAL;
      - `docs/modules/autenticacion.md` (el cartel en el login) y la fila PWA de `docs/SEO-GUIA.md` (manifest y cartel);
      - registrar la spec en `docs/README.md` (coordinando con el otro agente, que lo está editando);
      - esta spec y la tabla de [Specs/README.md](../README.md) en estado implementado.
    - No hay ítem en el ROADMAP para tachar: se suma directo al CHANGELOG.
  - Verificación: `pnpm test`, `npx tsc --noEmit`, `npx eslint src --quiet`, el E2E nuevo, `e2e/auth/` y las fases afectadas (1 y 12). Sin la suite completa.
  - Archivos: `e2e/pwa/cartel-instalar.spec.ts` (nuevo) y la documentación.
