# 📲 Especificación Técnica (SDD): Cartel para instalar la app (PWA)

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-PWA-001` |
| **Versión** | `1.5.0` |
| **Estado** | 🟢 **IMPLEMENTADA** (05/12/2026) |
| **Fecha de actualización** | 2026-12-05 |
| **Módulos relacionados** | Autenticación (login), Dashboard, layout general |
| **Plan y tareas** | [plan.md](plan.md) · [task.md](task.md) |
| **Depende de** | — |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-04 | Borrador: relevamiento, decisiones D1 a D3 pedidas por el usuario, decisiones D4 a D9 propuestas y preguntas abiertas Q1 a Q5. |
| 1.1.0 | 2026-12-04 | Spec aprobada por el usuario: D4 a D9 confirmadas y Q1 a Q5 resueltas con la propuesta. En §9, la captura temprana del evento (R1) va en un script mínimo del layout raíz y el cartel la lee con un hook, sin store ni componente nuevo en los providers. |
| 1.2.0 | 2026-12-05 | Durante la tarea 4: en un celular de 375×667 el botón "Iniciar sesión" queda justo donde aparece el cartel. Decisión del usuario: **en el login, en celular, el cartel va arriba** (tapa el logo, no el formulario). En el dashboard y desde `md` sigue abajo (D6, R6). |
| 1.3.0 | 2026-12-05 | En el punto de control el usuario instaló la app (abre en login o dashboard) y notó rara la entrada del cartel en el login: aparecía junto con la animación de entrada de la página, con otra curva, y en la computadora bajaba desde arriba hacia la esquina inferior. R5: en `/signin` aparece **1 segundo** después de cargar, cuando terminó la entrada de la página. R7: entra siempre desde su borde (arriba en celular con `posicionMovil="arriba"`, abajo desde `md`), con la misma curva que las transiciones de página. |
| 1.4.0 | 2026-12-05 | Punto de control: instala en Android y en la computadora (Q3 cerrada, sin service worker). El usuario pide un aviso **menos invasivo**: **arriba en celular y en computadora** (esquina superior derecha desde `md`; en el dashboard, debajo del encabezado), **compacto**, que aparezca a los **3 segundos** también en el login y que entre con un **desplazamiento suave de arriba hacia abajo**. Se elimina la prop `posicionMovil` de v1.2.0 y el espacio extra al final del dashboard (D6, R5 a R7, §5.5). |
| 1.5.0 | 2026-12-05 | Implementada: las 5 tareas validadas y aprobadas por el usuario (instalación probada en Android y en la computadora; falta probar en iPhone). Suite 1786/1786; E2E `e2e/pwa` 5/5, fases 1 y 12 en verde (sin suite completa, por decisión del usuario). |

---

## 1. Objetivo

Que al entrar al **login** o al **dashboard** desde el navegador, el usuario vea un **cartel que le ofrece instalar PuntoX como app** (PWA), para abrirla desde el escritorio o la pantalla de inicio, sin la barra del navegador.

**Sin molestar:**
- Si **ya la tiene instalada**, el cartel no aparece.
- Si dice que **no la quiere instalar**, el cartel **no vuelve a aparecer** en ese navegador.

**Para quién:** el comercio que usa PuntoX en la computadora de la caja, en una tablet o en el celular.

**Éxito:** un usuario entra al login desde Chrome en Android, ve el cartel, toca "Instalar", acepta el diálogo del navegador y PuntoX queda en su pantalla de inicio. Al abrirla, entra directo al login o al dashboard (no a la landing). Otro usuario toca "No, gracias" y no lo vuelve a ver.

---

## 2. Estado actual del código

Relevado el 04/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | Ya hay un manifest con nombre, íconos de 192 y 512 px, `display: standalone`, colores y atajos ("Nueva Venta", "Productos"). El layout raíz lo enlaza. | `public/manifest.json`, `src/app/layout.tsx:46` |
| E2 | **`start_url` es `/`, que es la landing comercial.** La app instalada abriría la página de ventas de PuntoX, no el login ni el dashboard. | `public/manifest.json:5`, `src/app/page.tsx` |
| E3 | El manifest no tiene `id`. Sin `id`, el navegador identifica la app por su `start_url`: si se cambia `start_url`, la toma como otra app. | `public/manifest.json` |
| E4 | `orientation: "portrait-primary"` traba la app instalada en vertical. En una tablet apaisada en la caja no se podría girar. | `public/manifest.json:10` |
| E5 | No hay service worker. Chrome y Edge actuales ya no lo exigen para ofrecer la instalación. | — |
| E6 | No hay nada que escuche `beforeinstallprompt` ni `appinstalled`. Hoy Chrome en Android muestra, a veces, su propia barrita de "Agregar a la pantalla principal". | — |
| E7 | Hay un `SplashScreen` que detecta el modo app (`display-mode: standalone` o `navigator.standalone`), pero **no se usa en ninguna pantalla**. | `src/components/shared/SplashScreen.tsx` |
| E8 | Los metadatos para iPhone ya están: `appleWebApp.capable`, íconos y pantalla de inicio. | `src/app/layout.tsx:62-87` |
| E9 | El login es `/signin` (grupo `(auth)`, redirige a `/dashboard` si ya hay sesión) y el dashboard es `/dashboard` (grupo `(dashboard)`). El proxy deja pasar sin sesión los `.json` y `.png` de `public/`. | `src/app/(auth)/layout.tsx`, `src/proxy.ts:48-53` |

---

## 3. Alcance

**Incluye:**
- El **cartel de instalación** en `/signin` y en `/dashboard`.
- La **detección** de si la app ya está instalada o se está usando como app.
- **Recordar** en el navegador que el usuario no la quiere (o que ya la instaló), para no volver a mostrarlo.
- En **iPhone y iPad (Safari)**, donde el navegador no permite un botón "Instalar", el cartel explica cómo agregarla a la pantalla de inicio.
- **Ajustes al manifest** para que la app instalada funcione bien: `id`, `start_url` y orientación (D7, D8).

**No incluye:**
- Funcionar **sin conexión** (offline), caché de pantallas o datos, ni notificaciones push.
- El cartel en otras pantallas del panel (ventas, caja, etc.).
- Guardar la respuesta del usuario en la base de datos (se guarda en el navegador, ver D4).
- Usar el `SplashScreen` que no está conectado (E7). Ver Q4.
- Publicar la app en Google Play o en la App Store.

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | ¿Dónde aparece? | En **`/signin`** y en **`/dashboard`**, solo cuando se usa desde el navegador. | ✅ Pedida por el usuario (04/12/2026) |
| D2 | ¿Si ya la tiene instalada? | **No aparece.** Ver cómo se detecta en §5.2. | ✅ Pedida por el usuario (04/12/2026) |
| D3 | ¿Si dice que no? | **No se vuelve a mostrar** en ese navegador. | ✅ Pedida por el usuario (04/12/2026) |
| D4 | ¿Dónde se guarda la respuesta? | En el **`localStorage` del navegador**, no en la base. Instalar es algo del dispositivo, no del usuario: si dos empleados usan la misma computadora, la respuesta vale para los dos; y si alguien entra desde otro celular, se le ofrece ahí. | ✅ Confirmada (04/12/2026) |
| D5 | ¿Qué cuenta como "no"? | Cualquiera de estas: tocar **"No, gracias"**, cerrar el cartel con la **cruz**, o **cancelar el diálogo del navegador** después de tocar "Instalar". Las tres se guardan igual y el cartel no vuelve. Si el usuario **no toca nada** y sigue usando la pantalla, no es un "no": se le vuelve a ofrecer la próxima vez que entre al login o al dashboard. | ✅ Confirmada (04/12/2026) |
| D6 | ¿Cómo es el cartel? | Una **tarjeta compacta arriba**, en celular y en computadora (v1.4.0): de ancho completo en el celular y en la **esquina superior derecha** desde `md`. En el dashboard va **debajo del encabezado**, para no tapar el menú ni el usuario. **No es un modal**: no bloquea la pantalla ni roba el foco, y se puede seguir usando el login o el dashboard con el cartel visible. | ✅ Confirmada (04/12/2026; posición cambiada en v1.4.0) |
| D7 | `start_url` e `id` | `start_url: "/dashboard"`: con sesión abre el dashboard; sin sesión, el proxy lleva al login. Se agrega `id: "/"`. Como hoy nadie la instaló a propósito (no había cartel), cambiar el `start_url` no afecta a nadie en la práctica. | ✅ Confirmada (04/12/2026) |
| D8 | Orientación | Sacar `orientation` del manifest, así la app instalada gira con el dispositivo (celular vertical, tablet apaisada). | ✅ Confirmada (04/12/2026) |
| D9 | ¿Service worker? | **No**: Chrome y Edge ofrecen la instalación sin él (E5), y uno mal hecho puede dejar a los comercios con una versión vieja después de un deploy. Confirmado en el punto de control (05/12/2026): instala en Android y en la computadora sin service worker (Q3). | ✅ Confirmada (05/12/2026) |

---

## 5. Diseño técnico

### 5.1 Qué navegadores lo permiten

| Navegador | Cómo se instala | Qué hace PuntoX |
|---|---|---|
| Chrome, Edge, Samsung Internet, Opera (Android, Windows, macOS, Linux) | El navegador avisa con el evento `beforeinstallprompt` y la página puede abrir su diálogo de instalación. | Cartel con **"Instalar"** (abre el diálogo del navegador) y **"No, gracias"**. |
| Safari en iPhone y iPad | Solo a mano: botón Compartir › "Agregar a inicio". No hay evento ni botón posible. | Cartel con las **instrucciones** y "Entendido" / "No, gracias". |
| Safari en Mac | A mano: Archivo › "Agregar al Dock". | Sin cartel (ver Q2). |
| Firefox, navegadores dentro de otras apps (WhatsApp, Instagram), otros | No instalan, o lo hacen solo desde su menú sin avisar a la página. | Sin cartel. |

### 5.2 Cuándo aparece

El cartel aparece solo si se cumplen **todas**:

1. La pantalla es `/signin` o `/dashboard`.
2. **No** se está usando como app instalada: `display-mode` no es `standalone`, `fullscreen`, `minimal-ui` ni `window-controls-overlay`, y `navigator.standalone` no es `true` (iPhone).
3. En el navegador **no** quedó guardado "rechazada" ni "instalada" (D4, D5).
4. Una de dos:
   - el navegador avisó que se puede instalar (`beforeinstallprompt`), o
   - es Safari en iPhone o iPad.

**Cómo se sabe que ya está instalada:**
- **Abierta como app:** condición 2.
- **Chrome, Edge y similares, abierta en una pestaña:** el navegador **no** dispara `beforeinstallprompt` si la app ya está instalada, así que el cartel no aparece.
- **Recién instalada:** al llegar el evento `appinstalled` (o al aceptar el diálogo), se guarda "instalada" y el cartel se va.
- **iPhone:** Safari no tiene forma de saber si la app está en la pantalla de inicio (la app instalada ni siquiera comparte el almacenamiento con Safari). Por eso ahí el cartel ofrece "Entendido", que también lo cierra para siempre.

### 5.3 Reglas

1. **R1 — Escuchar desde el arranque:** `beforeinstallprompt` llega una sola vez por carga de página, a veces antes de que se monte el cartel. Se escucha desde el layout raíz y el evento se guarda para usarlo cuando el usuario llegue al login o al dashboard (por ejemplo, entra al login, inicia sesión y el cartel aparece en el dashboard).
2. **R2 — Sin la barrita del navegador:** al recibir `beforeinstallprompt` se llama a `preventDefault()` en **todas** las pantallas, aunque el cartel no se muestre. Así Chrome no ofrece la instalación por su cuenta, y si el usuario ya dijo que no, nadie insiste. El ícono de instalar de la barra de direcciones de Chrome en la computadora sigue estando: es del navegador y lo usa quien lo busca.
3. **R3 — Una sola respuesta guardada:** clave `puntox_pwa_instalacion` en `localStorage`, con `{ "estado": "rechazada" | "instalada", "fecha": "<ISO>" }`. Sin la clave, el cartel se puede mostrar. Si el `localStorage` no está disponible (modo privado estricto), el cartel funciona igual pero solo recuerda la respuesta mientras la pestaña esté abierta.
4. **R4 — "Instalar":** llama a `prompt()` del evento guardado y espera `userChoice`:
   - `accepted` → guarda "instalada" y oculta el cartel;
   - `dismissed` → guarda "rechazada" y oculta el cartel (D5).
   El evento se usa una sola vez; después se descarta.
5. **R5 — Momento:** aparece **3 segundos** después de cargar, tanto en `/signin` como en `/dashboard` (v1.4.0): para no ser invasivo, deja que el usuario vea la pantalla antes, y no se pisa con la entrada del login, el aviso de suscripción ni la carga de datos.
6. **R6 — No tapar lo importante:** el cartel va arriba (v1.4.0), así no tapa los campos ni el botón "Iniciar sesión" del login. En el login respeta el borde seguro superior (`safe-area-inset-top`); en el dashboard queda debajo del encabezado (`--shell-header-height`). Es compacto para tapar lo mínimo.
7. **R7 — Accesible y suave:** el cartel es una región con nombre ("Instalar PuntoX"), sus botones se alcanzan con el teclado y no se lleva el foco al aparecer. Respeta `prefers-reduced-motion`. Entra con un **desplazamiento suave de arriba hacia abajo** (v1.4.0), con la curva `cubic-bezier(0.16, 1, 0.3, 1)` de las transiciones de página.

### 5.4 Manifest (`public/manifest.json`)

| Campo | Hoy | Queda |
|---|---|---|
| `id` | — | `"/"` |
| `start_url` | `"/"` | `"/dashboard"` |
| `orientation` | `"portrait-primary"` | (se saca) |
| el resto | — | sin cambios |

### 5.5 Interfaz

Tarjeta compacta, arriba (D6), con el isotipo de PuntoX, colores de [DESIGN.md](../../DESIGN.md) (botón principal `#0066FF`) y textos en español rioplatense:

**Chrome, Edge y similares:**
> **Instalá PuntoX en este dispositivo**
> Abrilo como una app, desde el escritorio o la pantalla de inicio, sin la barra del navegador.
> [ **Instalar** ]  [ No, gracias ]  ✕

**Safari en iPhone y iPad:**
> **Agregá PuntoX a tu pantalla de inicio**
> Tocá el botón Compartir ⬆️ y después **"Agregar a inicio"**.
> [ **Entendido** ]  [ No, gracias ]  ✕

---

## 6. Criterios de aceptación

```gherkin
Feature: Cartel para instalar la app

  Scenario: Ofrecer la instalación en el login
    Given un navegador Chrome en el que PuntoX no está instalado
    And nunca respondió al cartel
    When entra a /signin
    Then ve el cartel "Instalá PuntoX en este dispositivo" con "Instalar" y "No, gracias"
    And puede completar el login con el cartel visible

  Scenario: Instalar
    Given el cartel visible
    When toca "Instalar" y acepta el diálogo del navegador
    Then el cartel se va
    And queda guardado "instalada" en el navegador

  Scenario: Cancelar el diálogo del navegador
    Given el cartel visible
    When toca "Instalar" y cancela el diálogo del navegador
    Then el cartel se va y no vuelve a aparecer en ese navegador

  Scenario: Decir que no
    Given el cartel visible en el dashboard
    When toca "No, gracias"
    Then el cartel se va
    And al volver a entrar al login o al dashboard no aparece

  Scenario: Cerrar con la cruz
    When cierra el cartel con la cruz
    Then no vuelve a aparecer en ese navegador

  Scenario: Ignorarlo
    Given el cartel visible en el login
    When inicia sesión sin tocar el cartel
    Then el cartel aparece en el dashboard a los 3 segundos

  Scenario: Ya la tiene instalada y la abre como app
    Given PuntoX abierto como app instalada
    When entra al login o al dashboard
    Then no ve el cartel

  Scenario: Ya la tiene instalada y entra desde una pestaña de Chrome
    Given PuntoX instalado en esa computadora
    When entra a /dashboard desde una pestaña de Chrome
    Then no ve el cartel, porque Chrome no avisa que se puede instalar

  Scenario: iPhone
    Given Safari en un iPhone, fuera de la app
    When entra a /signin
    Then ve "Agregá PuntoX a tu pantalla de inicio" con las instrucciones
    And al tocar "Entendido" o "No, gracias" no vuelve a aparecer

  Scenario: Firefox
    Given Firefox en la computadora
    When entra a /signin
    Then no ve el cartel

  Scenario: Otras pantallas
    When entra a /ventas o a /caja
    Then no ve el cartel ni la barrita de instalación de Chrome

  Scenario: La app instalada abre en el panel
    Given PuntoX instalado y con sesión iniciada
    When abre la app desde la pantalla de inicio
    Then entra a /dashboard, no a la landing
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Unitario (`src/lib/pwa/instalacion.test.ts`) | La decisión de mostrar (§5.2) como función pura: modo app, respuesta guardada, evento disponible, iPhone, Firefox, ruta. Lectura y escritura de la clave (R3), incluido `localStorage` no disponible. |
| Unitario (`plataforma.test.ts`) | Detección de Safari en iPhone y iPad (incluido el iPad que se presenta como Mac) frente a Chrome en iOS y navegadores dentro de apps. |
| Componente (`InstalarAppAviso.test.tsx`) | Con un `beforeinstallprompt` simulado: aparece, "Instalar" llama a `prompt()`, `accepted` y `dismissed` guardan lo que corresponde (R4), "No, gracias" y la cruz guardan "rechazada", la demora de 3 s del dashboard (R5), la variante de iPhone, y que no aparece en modo app. |
| Manifest (`manifest.test.ts`) | `id`, `start_url: "/dashboard"`, sin `orientation`, íconos de 192 y 512 px. |
| E2E | Fase 1 (login) y fase 12 (dashboard) siguen en verde con el cartel. Un caso nuevo que simula `beforeinstallprompt`, toca "No, gracias", recarga y comprueba que no vuelve. |
| Manual (punto de control) | Instalar de verdad en Chrome Android, Chrome o Edge en Windows y Safari en iPhone; comprobar que la app abre en `/dashboard` y que el cartel no vuelve. |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/pwa src/hooks/useInstalacionPwa src/components/pwa
npx tsc --noEmit
npx eslint src --quiet
npx playwright test e2e/auth/login-completo.spec.ts e2e/journey/11-analiticas.spec.ts --project=chromium --workers=1
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `src/lib/pwa/instalacion.ts` (nuevo) | Funciones puras: decidir si se muestra (§5.2), leer y guardar la respuesta (R3). |
| `src/lib/pwa/plataforma.ts` (nuevo) | Modo app y detección de Safari en iPhone y iPad. |
| `src/lib/pwa/capturaTemprana.ts` (nuevo) | El script mínimo, como texto: escucha `beforeinstallprompt` desde el arranque, llama a `preventDefault()` y guarda el evento en `window` (R1, R2). |
| `src/hooks/useInstalacionPwa.ts` (nuevo) | Lee el evento guardado, escucha `appinstalled` y expone instalar, rechazar y si se muestra el cartel. |
| `src/components/pwa/InstalarAppAviso.tsx` (nuevo) | El cartel (§5.5). |
| `src/app/(auth)/signin/page.tsx`, `src/app/(dashboard)/dashboard/page.tsx` | Montan el cartel. |
| `src/app/layout.tsx` | Inserta el script mínimo en el `<head>`, antes de que cargue React. |
| `public/manifest.json` | §5.4. |

---

## 10. Estilo de código

El de [AGENTS.md](../../AGENTS.md) y [DESIGN.md](../../DESIGN.md). La lógica de decisión va en funciones puras de `src/lib/pwa`, para testearla sin navegador. Todo el acceso a `window`, `navigator` y `localStorage` queda en componentes cliente, dentro de `useEffect`, para no romper el render del servidor.

---

## 11. Límites

- **Siempre:** respetar la respuesta guardada; no mostrar el cartel en modo app; correr `pnpm test`, `tsc` y ESLint.
- **Preguntar antes:** sumar un service worker (D9, Q3); sumar dependencias (por ejemplo, librerías de PWA); mostrar el cartel en otras pantallas; cambiar del manifest algo fuera de §5.4.
- **Nunca:** volver a mostrar el cartel después de un "no"; abrir el diálogo de instalación sin que el usuario toque "Instalar"; usar un modal que bloquee el login o el dashboard; guardar la respuesta en la base o mandarla a terceros.

---

## 12. Preguntas resueltas (04/12/2026)

El usuario aprobó las cinco propuestas.

| # | Pregunta | Resolución |
|---|---|---|
| Q1 | Después de un "no", ¿se vuelve a ofrecer alguna vez (por ejemplo, a los 90 días)? | **No, nunca** en ese navegador, como pediste. Quien cambie de idea puede instalarla desde el ícono del navegador. |
| Q2 | ¿Mostramos instrucciones también en Safari de Mac ("Archivo › Agregar al Dock")? | **No** por ahora: es poco común en las cajas y el texto confunde a quien no lo conoce. |
| Q3 | ¿Sumamos un service worker mínimo (sin caché) para que también ofrezcan instalar los navegadores que todavía lo piden? | **No.** Probado por el usuario el 05/12/2026: instala en Android y en la computadora sin service worker. |
| Q4 | Hay un `SplashScreen` para la app instalada que no está conectado (E7). ¿Lo conectamos en esta spec? | **No**: queda como mejora aparte, para no mezclar. |
| Q5 | ¿Sumamos una opción "Instalar app" en el menú del usuario, para quien dijo que no y después cambió de idea? | **No** en esta spec; se puede agregar después sin tocar lo de acá. |
