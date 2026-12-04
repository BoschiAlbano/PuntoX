# Tareas — SPEC-COMP-002: Link para compartir el comprobante

Fase 3 de SDD. Spec: [spec.md](spec.md) · Plan: [plan.md](plan.md)

Cada tarea la implementa el agente **implementador**, la cubre el agente de **tests** y la valida el **líder** antes de marcarla (ver [Specs/README.md](../README.md)).

- [x] **Tarea 1: Día del comprobante en hora Argentina, para ARCA y el QR (D9, R8, E5, E11)** — ✅ validada (03/12/2026): `fechaComprobante.ts` y `qrArca.ts`; `CbteFch` y QR de la misma fuente; PATCH al mediodía de Argentina. Suite 1247/1247. Falta el control manual en homologación
  - Aceptación:
    - `armarUrlQrArca()` en `src/lib/comprobantes/qrArca.ts` es una función pura que recibe la **fecha de emisión** del comprobante. Esa fecha va en formato `AAAA-MM-DD`, en hora Argentina (`rangoFechas.ts`).
    - El resto de los campos queda como hoy (RG 4291).
    - `TicketImpresion` deja de tener su propia `buildAfipQrUrl` y usa la función nueva con la fecha del comprobante.
    - Una reimpresión en otro día lleva la fecha de emisión.
    - **Agregado en v1.2.0 (E11):** `diaComprobante(fecha)` (hora Argentina, `AAAA-MM-DD`) es la única fuente del día. La usan `armarUrlQrArca()` y el `CbteFch` de `facturacion.service.ts`, en lugar de `toISOString()` en UTC. El `PATCH` de `/api/comprobantes` guarda la fecha corregida (`AAAA-MM-DD`) al mediodía de Argentina (15:00 UTC).
  - Verificación: `npx vitest run src/lib/comprobantes src/components/ventas`, `tsc`, ESLint. Punto de control: el usuario escanea el QR de una reimpresión hecha otro día, en homologación.
  - Archivos: `qrArca.ts` (nuevo), `qrArca.test.ts` (nuevo), `TicketImpresion.tsx`, `TicketImpresion.test.tsx`, `facturacion.service.ts` y su test, `api/comprobantes/route.ts` (PATCH) y su test.

- [x] **Tarea 2: Tabla `EnlaceComprobante`** — ✅ validada y aplicada en la base de desarrollo (03/12/2026): migración `20261203180000_enlace_comprobante`
  - Aceptación:
    - El modelo de §5.1, con sus relaciones hacia `Tenant` y `Comprobante`.
    - La migración `AAAAMMDDHHMMSS_enlace_comprobante`, con el SQL generado sin conectarse (`prisma migrate diff`).
    - El líder la aplica en la base de desarrollo.
  - Verificación: `npx prisma validate`, `npx prisma generate`, `tsc`.
  - Archivos: `prisma/schema.prisma`, `prisma/migrations/…_enlace_comprobante/migration.sql`.

- [x] **Tarea 3: Módulo `enlaces` (D5, R1 a R3, R6)** — ✅ validada (03/12/2026): `enlaces.ts` (transacción con `FOR UPDATE` para no duplicar links) y `compartible.ts` (R4 v1.3.0, pura, para el botón). Suite 1415/1415
  - Aceptación: `src/lib/comprobantes/enlaces.ts` con estas funciones:
    - `obtenerEnlaceVigente(comprobanteId, tenantId)`;
    - `crearOReutilizarEnlace(comprobanteId, tenantId, usuarioId)`: valida que el comprobante sea del comercio y que se pueda compartir según R4, y devuelve el vigente si ya hay uno;
    - `anularEnlace(comprobanteId, tenantId, usuarioId)`;
    - `buscarEnlacePorToken(token)`: devuelve `null` si el link no existe, está anulado o el comprobante está dado de baja;
    - `registrarAcceso(enlaceId)`: nunca lanza.

    El código se arma con `crypto.randomBytes(16)` en base64url.
  - Verificación: `npx vitest run src/lib/comprobantes/enlaces.test.ts`.
  - Archivos: `enlaces.ts` (nuevo), `enlaces.test.ts` (nuevo).

- [x] **Tarea 4: Representación del comprobante (D7)** — ✅ validada (03/12/2026): `representacion.ts` y `discriminacionIva.ts` (regla de IVA de la Factura A extraída del ticket, ahora con tests); Factura A con CAE usa `FacturaElectronicaIva`. Suite 1326/1326
  - Aceptación:
    - `armarRepresentacion(comprobanteId, tenantId)` en `src/lib/comprobantes/representacion.ts` devuelve un objeto plano. Trae el tipo, la letra y el código de ARCA; el número (el de ARCA si hay CAE) y el punto de venta; la fecha; la foto (`datosImpresionDeComprobante`); los renglones; la condición de venta ("Contado" o "Cuenta corriente"); los totales; el CAE y su vencimiento; la URL del QR (tarea 1); y la leyenda de "no válido como factura" cuando corresponde (R4).
    - **Factura A con CAE:** el neto y el IVA por alícuota salen de `FacturaElectronicaIva`.
    - **Factura A sin CAE:** se calculan desde los renglones, con la misma regla que el ticket.
    - El logo sale de `Configuracion.Foto` si `ShowFoto` está activo.
  - Verificación: `npx vitest run src/lib/comprobantes/representacion.test.ts`. Incluye una Factura A con descuento global comparada contra sus importes de ARCA.
  - Archivos: `representacion.ts` (nuevo), `representacion.test.ts` (nuevo).

- [x] **Tarea 5: PDF A4 (§5.4)** — ✅ validada (03/12/2026): `@react-pdf/renderer` 4.9.2 y `qrcode` 1.5.4, `pnpm build` OK; diseño aprobado por el usuario (con la "X"); logo solo del Storage de Supabase (R10); 92 tests del PDF, incluido el contenido (corregido el orden "Nombre Apellido" del cliente). Suite 1554/1554
  - Aceptación:
    - Se instalan `@react-pdf/renderer` y `qrcode`.
    - **Prueba mínima primero:** un PDF con "Pérez Muñoz" generado desde una ruta de Next que pasa `next build`. Si falla, se frena y se consulta al usuario.
    - `src/lib/comprobantes/pdf/FacturaA4.tsx` dibuja la representación como pide §5.4: letra en recuadro con su código, emisor, receptor, condición de venta, renglones, totales de A y de B, CAE, QR, leyendas, pie y el lugar reservado para el IVA contenido.
    - `generarPdfComprobante(representacion)` devuelve un `Buffer`.
    - Si el logo no responde dentro de un tiempo máximo, el PDF sale sin logo.
  - Verificación: `npx vitest run src/lib/comprobantes/pdf`, `pnpm build`. Punto de control: el líder genera PDFs de ejemplo (A con CAE, B, presupuesto) y el usuario revisa el diseño.
  - Archivos: `package.json`, `pnpm-lock.yaml`, `FacturaA4.tsx` (nuevo), `generarPdf.ts` (nuevo), `FacturaA4.test.tsx` (nuevo), `next.config.ts` si hace falta.

- [x] **Tarea 6: API del link con sesión** — ✅ validada (03/12/2026): GET/POST/DELETE con permisos fijados en `permisos-rutas.test.ts`; 25 tests de la ruta (la lógica ya está cubierta en `enlaces.test.ts`). Suite 1463/1463
  - Aceptación: `/api/comprobantes/enlace` responde a tres métodos:
    - `GET ?comprobanteId=` con `ventas:get`;
    - `POST { comprobanteId }`, validado con Zod y con `ventas:set`: devuelve `{ token, ruta }`;
    - `DELETE ?comprobanteId=` con `ventas:set`.

    El comercio sale de la sesión; un comprobante de otro comercio responde 404. Se suma a `permisos-rutas.test.ts` y a `docs/API.md`.
  - Verificación: `npx vitest run src/app/api/comprobantes/enlace src/app/api/permisos-rutas.test.ts`.
  - Archivos: `route.ts` (nuevo), `route.test.ts` (nuevo), `src/lib/validations/enlace.schema.ts` (nuevo), `permisos-rutas.test.ts`.

- [x] **Tarea 7: PDF público y límite por IP (R3, R5)** — ✅ validada (03/12/2026): ruta sin sesión probada contra `next dev` (200, 404 igual para inexistente y anulado); PDF de 30 renglones en ~140 ms y 16 KB; regla `LIMITES_PUBLICO.comprobante`. Con la base remota la ruta tarda ~2 s (consultas en serie de `armarRepresentacion`)
  - Aceptación: `GET /api/publico/comprobantes/[token]/pdf` no usa `getAuthContext`.
    - Responde 200 con `application/pdf`, `Content-Disposition: attachment` con el nombre del comprobante y `X-Robots-Tag: noindex`.
    - Responde 404 si el link no existe o está anulado, sin distinguir entre los dos casos.
    - Aplica la regla nueva de `rateLimit.ts`: 30 pedidos por minuto por IP; si se pasa, 429.

    Se mide el tiempo y el tamaño con 30 renglones.
  - Verificación: `npx vitest run src/app/api/publico src/lib/rateLimit.test.ts`.
  - Archivos: `route.ts` (nuevo), `route.test.ts` (nuevo), `src/lib/rateLimit.ts`.

- [x] **Tarea 8: Página pública `/c/[token]` (D6, R6)** — ✅ validada y aprobada por el usuario (03/12/2026): página de servidor sin sesión, `noindex`, cuenta aperturas (no los prefetch), mismo límite por IP que el PDF; `/c/` público en el proxy sin abrir `/clientes` ni `/caja` (8 tests del proxy). Suite 1582/1582. Notas: las vistas previas de WhatsApp cuentan como apertura; con el límite excedido la página responde 200 (Next no permite 429 en una página)
  - Aceptación:
    - Es un componente de servidor sin el menú de PuntoX y con `robots: noindex`.
    - Muestra el logo y el nombre del comercio, el tipo y número, la fecha, el cliente, el total, el estado de ARCA y el botón "Descargar PDF", que apunta a la ruta de la tarea 7.
    - Si el link no está disponible, muestra el mensaje de R3 con estado 404.
    - Cada apertura suma un acceso, y aplica el mismo límite por IP.
    - `/c/` se suma a `publicPaths` de `src/proxy.ts`.
    - Está pensada primero para celular, con la paleta de DESIGN.md.
  - Verificación: tests del componente y de `proxy`; `tsc`; ESLint. Punto de control: el usuario la abre sin sesión, en una ventana privada y desde el celular con ngrok.
  - Archivos: `src/app/c/[token]/page.tsx` (nuevo), `not-found.tsx` (nuevo), su test, `src/proxy.ts`.

- [x] **Tarea 9: Botón "Compartir" (D4, R9)** — ✅ validada (03/12/2026): `whatsapp.ts` y `CompartirComprobante.tsx` (permiso `ventas:set` leído de `permissions`, porque `hasPermission` solo entiende rutas); en el detalle junto a "Reimprimir" y en la barra de última venta (v1.5.0). El buscador de clientes de la venta ahora trae el teléfono (`/api/ventas/clientes` y `ClienteSearch`). 47 tests nuevos. Suite 1643/1643
  - Aceptación:
    - `src/lib/utils/whatsapp.ts` normaliza el teléfono y arma el mensaje (R9).
    - `CompartirComprobante` tiene tres opciones:
      - **WhatsApp:** abre `wa.me`;
      - **Copiar link:** muestra un toast;
      - **Anular link:** pide confirmación y solo aparece si ya hay un link.

      El link se arma con `window.location.origin` + `ruta`. El botón solo se muestra si el comprobante se puede compartir (R4) y el usuario tiene `ventas:set`.
    - Se integra en `ComprobanteDetalleScreen`, junto a "Reimprimir".
    - **Cambiado en v1.5.0:** en `VentaFooter` va en una barra de última venta, con "Reimprimir" y "Compartir" (§5.5). La barra no aparece en modo diferido y se va al cargar el primer artículo de la venta siguiente o con la cruz.
  - Verificación: `npx vitest run src/lib/utils/whatsapp.test.ts src/components`, `tsc`, ESLint.
  - Archivos: `whatsapp.ts` (nuevo), su test, `CompartirComprobante.tsx` (nuevo), su test, `ComprobanteDetalleScreen.tsx`, `VentaFooter.tsx`.

- [x] **Tarea 10: E2E y documentación** — ✅ validada (03/12/2026): E2E de compartir en la fase 8 (copiar link, abrir sin sesión, descargar el PDF, código inventado → 404); 14 fases en verde (153 pasaron, 1 salteado, 33,6 min); documentación al día
  - Aceptación:
    - **E2E:** un test en la fase 8 (`07-ventas.spec.ts`) que comparte la factura, abre el link en un contexto sin sesión y descarga el PDF.
    - **Documentación:**
      - CHANGELOG;
      - ventas.md y facturacion-afip.md (el QR);
      - API.md con las tres rutas;
      - SECURITY.md con la ruta pública y el límite;
      - ARCHITECTURE.md (migración);
      - ESTADO_ACTUAL;
      - ROADMAP: tachar el ítem.
    - Esta spec en estado implementado.
  - Verificación: `pnpm test`, `npx tsc --noEmit`, `npx eslint src --quiet`, E2E de las 14 fases (con `next dev` reiniciado después de la migración).
  - Archivos: `e2e/journey/07-ventas.spec.ts` y la documentación.
