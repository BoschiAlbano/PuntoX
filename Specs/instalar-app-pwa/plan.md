# Plan — SPEC-PWA-001: Cartel para instalar la app (PWA)

Fase 2 de SDD. Spec: [spec.md](spec.md) · Tareas: [task.md](task.md)

| Metadato | Detalle |
|---|---|
| **Estado** | 🟢 Aprobado (04/12/2026) — ejecutado (05/12/2026) |
| **Fecha** | 2026-12-04 |

## 1. Componentes y orden

```mermaid
flowchart LR
    T1[1. Manifest] --> T4
    T2[2. Lógica pura] --> T3[3. Captura temprana y hook]
    T3 --> T4[4. El cartel en login y dashboard]
    T4 --> T5[5. E2E y documentación]
```

1. **Manifest (tarea 1).** `id`, `start_url: "/dashboard"` y sin `orientation` (§5.4). No depende de nada y se puede probar solo: con el manifest nuevo, Chrome en la computadora ya ofrece instalar desde el ícono de la barra de direcciones, y la app abre en el panel.
2. **Lógica pura (tarea 2).** Dos módulos de `src/lib/pwa`, sin React:
   - `plataforma.ts`: si se está usando como app (los cuatro `display-mode` y `navigator.standalone`) y si es Safari en iPhone o iPad. Recibe `window` y `navigator` como parámetros, para testearlo sin navegador.
   - `instalacion.ts`: leer y guardar la respuesta (R3), y `debeMostrarCartel({ ruta, modoApp, respuesta, hayEvento, esIosSafari })` (§5.2).
3. **Captura temprana y hook (tarea 3).** El punto delicado es R1: `beforeinstallprompt` llega una sola vez por carga y puede llegar antes de que React monte el cartel.
   - `capturaTemprana.ts` exporta un **script mínimo como texto** (unas 10 líneas, sin dependencias): escucha `beforeinstallprompt`, llama a `preventDefault()` (R2), guarda el evento en `window.__puntoxPwaEvento` y avisa con un evento propio `puntox:pwa-disponible`.
   - `layout.tsx` lo inserta en el `<head>` con `next/script` y `strategy="beforeInteractive"`, así corre antes que React en todas las pantallas. Por eso R2 se cumple también en `/ventas` o `/caja`, sin montar nada en los providers.
   - `useInstalacionPwa()` lee el evento guardado, escucha `puntox:pwa-disponible` y `appinstalled`, y devuelve `{ visible, variante: "instalar" | "ios", instalar(), rechazar() }`. `instalar()` hace R4 y `rechazar()` guarda "rechazada" (D5).
4. **El cartel (tarea 4).** `InstalarAppAviso` (§5.5), con sus dos variantes, la demora de 3 segundos en el dashboard (R5), el borde seguro y la accesibilidad (R6, R7). Se monta en `/signin`, que es un componente de servidor (el cartel es un componente cliente aparte), y en `/dashboard`.
5. **Cierre (tarea 5).** Un E2E nuevo en `e2e/pwa/` que no necesita sesión, la documentación y las fases E2E.

Las tareas 1 y 2 no dependen entre sí. Igual se hacen de a una, con el ciclo implementador → tests → validación.

## 2. Riesgos

| Riesgo | Mitigación |
|---|---|
| El evento llega antes de que cargue React y se pierde (R1). | Script en el `<head>` con `beforeInteractive` (tarea 3). Se verifica en el HTML de `/signin` que el script esté antes de los bundles de la app. Si `next/script` no lo inserta así en Next 16, se usa un `<script>` común dentro del `<head>` del layout raíz. No hay CSP que bloquee scripts en línea (relevado: ni `next.config` ni el proxy la definen). |
| El cartel tapa el botón "Ingresar" o un botón del dashboard, y fallan los E2E existentes (Chromium en Playwright puede disparar el evento real en `localhost`). | El cartel no es un modal (D6) y respeta R6. En la tarea 4 se corren `e2e/auth/` y la fase 1. Si se superpone con algo, se corrige el lugar o el tamaño del cartel, **no** se lo esconde en los E2E. |
| Los toasts de HeroUI también salen abajo a la derecha. | Los toasts tienen `z-index` 99999 y quedan arriba del cartel; en el dashboard son raros en los primeros segundos. Se revisa en el punto de control visual. |
| Un navegador que nos importe (Samsung Internet, Chrome viejo) no ofrece instalar sin service worker (D9). | Prueba en dispositivos reales después de la tarea 4. Si falla, se frena y se consulta (Q3): sumar un service worker es otra decisión. |
| Detectar Safari de iPhone por el user agent no es exacto: el iPad se presenta como Mac, y Chrome, Firefox y los navegadores dentro de apps en iOS también dicen "Safari". | iPad: `MacIntel` con pantalla táctil (`maxTouchPoints > 1`). Se excluyen `CriOS`, `FxiOS`, `EdgiOS` y los navegadores dentro de apps conocidos (`FBAN`, `FBAV`, `Instagram`, `WhatsApp`). Si se equivoca, el peor caso es un cartel de instrucciones que se cierra para siempre con un toque. |
| `localStorage` no disponible (modo privado estricto) o con un valor roto. | `instalacion.ts` envuelve el acceso en `try/catch`. Si el valor no se puede leer, se toma como "sin respuesta"; si no se puede guardar, la respuesta vale mientras la pestaña esté abierta (R3). |
| Cambiar `start_url` hace que el navegador tome la app como otra. | Se agrega `id: "/"` en la misma tarea (D7). Hoy nadie la instaló a propósito. |
| Probar en el celular pide HTTPS (en `localhost` solo funciona en la misma computadora). | Para el punto de control se usa un deploy de prueba de Vercel o un túnel (ngrok) que abras vos. |

## 3. Puntos de control

| Después de | Qué se verifica | Quién |
|---|---|---|
| Tarea 1 | En Chrome de la computadora, sobre `localhost`: la pestaña Application › Manifest no muestra errores, se instala desde el ícono de la barra y la app abre en `/dashboard`. | Líder, después vos |
| Tarea 4 | Revisión visual del cartel en la computadora y en tamaño celular, en el login y en el dashboard (las dos variantes). | Vos |
| Tarea 4 | Instalación real en Chrome Android, Chrome o Edge en Windows y Safari en iPhone: aparece, instala, abre en `/dashboard`, y después de un "No, gracias" no vuelve. Con esto se cierra Q3. | Vos |
| Tarea 5 | `pnpm test`, `tsc`, ESLint, el E2E nuevo y las fases afectadas en verde. La suite E2E completa no se corre en esta spec (decisión del usuario, 04/12/2026). | Líder |

## 4. Fuera de este plan

Modo sin conexión, service worker, notificaciones, `SplashScreen`, la opción "Instalar app" en el menú y el cartel en otras pantallas (ver §3 y §12 de la spec).
