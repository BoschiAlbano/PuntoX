# 🔗 Especificación Técnica (SDD): Link para compartir el comprobante

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-COMP-002` |
| **Versión** | `1.7.0` |
| **Estado** | 🟢 **IMPLEMENTADA** (03/12/2026) |
| **Fecha de actualización** | 2026-12-24 |
| **Módulos relacionados** | Ventas, Comprobantes, Facturación Electrónica (ARCA), Caja › Cobros |
| **Plan y tareas** | [plan.md](plan.md) · [task.md](task.md) |
| **Depende de** | [SPEC-COMP-001](../datos-impresion-comprobante/spec.md) (foto de los datos de impresión) |
| **Habilita** | Envío de la factura del proveedor en el Portal de Proveedores ([portal-proveedores-marketplace.md](../../docs/archivo/portal-proveedores-marketplace.md) §14.1) |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-03 | Borrador: relevamiento, decisiones D1 a D4 confirmadas con el usuario, decisiones D5 a D10 propuestas y preguntas abiertas Q1 a Q5. |
| 1.1.0 | 2026-12-03 | Spec aprobada por el usuario: D5 a D10 confirmadas y Q1 a Q5 resueltas con la propuesta. R4 queda definida; `qrcode` se suma a las dependencias aprobadas. |
| 1.2.0 | 2026-12-03 | Durante la tarea 1 apareció E11: a ARCA se le informa el día en UTC. Decisión del usuario: arreglar la raíz en esta spec. D9 pasa a ser una sola función de "día del comprobante" en hora Argentina, usada al informar a ARCA y en el QR; al corregir la fecha de una factura rechazada se guarda al mediodía de Argentina. |
| 1.3.0 | 2026-12-03 | Durante la tarea 3, decisión del usuario sobre R4: una factura o nota **sin registro de ARCA** (por ejemplo, emitida antes de activar la facturación electrónica) se trata como las de un comercio sin ARCA: se comparte con "Comprobante no válido como factura". Con registro de ARCA pendiente o rechazado, no se comparte hasta tener CAE. |
| 1.4.0 | 2026-12-03 | Punto de control de la tarea 5: el usuario aprobó el diseño del PDF, la "X" en el recuadro de presupuestos y remitos, y R10 (el logo solo se descarga del Storage de Supabase del proyecto). |
| 1.5.0 | 2026-12-03 | Durante la tarea 9: `VentaFooter` no tiene botón "Imprimir" (el ticket se imprime solo y la pantalla se limpia). Decisión del usuario: al terminar la venta aparece una **barra de última venta** con "Reimprimir" y "Compartir", que se va al cargar el primer artículo de la venta siguiente (§5.5). |
| 1.6.0 | 2026-12-03 | Implementada: las 10 tareas validadas, suite 1643/1643 y las 14 fases E2E en verde. |
| 1.7.0 | 2026-12-24 | R4 cambia por [SPEC-FISC-004](../gestion-general-comprobantes/plan.md) PD7, aprobada por Albano el 24/12/2026 (reemplaza la decisión de la 1.3.0): si el comercio usa ARCA, una factura o nota **sin CAE** no admite links nuevos aunque no tenga registro de ARCA. Un comercio sin ARCA comparte como antes y los links existentes siguen andando. |

---

## 1. Objetivo

Que el comercio le pueda **mandar a su cliente un link** a un comprobante, por WhatsApp o copiándolo, y que el cliente lo abra **sin cuenta en PuntoX** y descargue la **factura en PDF tamaño A4**.

El comprobante se arma **al vuelo** cada vez que se abre: no se guarda ningún archivo. Sale igual a como se emitió porque usa la foto de los datos de impresión ([SPEC-COMP-001](../datos-impresion-comprobante/spec.md)).

**Para quién:**
- El **comercio**, que hoy solo puede imprimir el ticket térmico.
- Su **cliente**, que recibe la factura en el celular y la puede guardar o reenviar a su contador.
- Más adelante, la **tienda** que recibe la factura del proveedor en el portal.

**Éxito:** desde el detalle de una factura con CAE, el comercio toca "Compartir › WhatsApp". El cliente recibe el link, lo abre en el celular sin iniciar sesión, ve el resumen del comprobante y descarga un PDF A4 con todos los datos fiscales y un QR de ARCA que verifica bien.

---

## 2. Estado actual del código

Relevado el 03/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | No hay ninguna página pública de comprobantes. Las páginas piden sesión, salvo una lista fija (`publicPaths`). Todo `/api` pasa el proxy y cada ruta llama a `getAuthContext`. | `src/proxy.ts:21-47` |
| E2 | El único formato impreso es el ticket térmico de 220 px. Se imprime con el diálogo del navegador (`react-to-print`). No hay ninguna librería de PDF. | `TicketImpresion.tsx`, `package.json` |
| E3 | La foto `Comprobante.DatosImpresion` tiene el comercio (con condición IVA, Ingresos Brutos e inicio de actividades), la sucursal, el cliente, la leyenda fiscal y el pie. Los renglones, los pagos, los totales y el CAE ya están en la base. | `src/lib/comprobantes/datosImpresion.ts` |
| E4 | El logo es una URL pública de Supabase Storage guardada en `Configuracion.Foto`. No está en la foto (SPEC-COMP-001 D6). | `api/configuracion/branding/route.ts:106-150` |
| E5 | **Error en el QR de ARCA:** usa como fecha el día en que se imprime, no la de emisión. Una reimpresión en otro día lleva un QR con una fecha que no coincide con la factura. | `TicketImpresion.tsx:135` |
| E6 | El QR siempre manda el receptor como "sin identificar" (`tipoDocRec: 99`, `nroDocRec: 0`), aunque la factura tenga CUIT. ARCA marca esos campos como opcionales. | `TicketImpresion.tsx:143-144` |
| E7 | Ya existe un límite de pedidos por IP guardado en Postgres (`consumirLimite`, `aplicarLimites`). No tiene una regla para páginas públicas. | `src/lib/rateLimit.ts` |
| E8 | No se envían comprobantes por email ni por WhatsApp. Ya existe un link `wa.me` para renovar la suscripción. | `src/lib/suscripcion/vencimiento.ts` |
| E9 | El cliente (`Persona`) tiene `Telefono` y `Mail` opcionales. | `prisma/schema.prisma:1017-1018` |
| E10 | No hay una variable con el dominio de la app. El link se arma con el dominio desde el que se está usando PuntoX. | — |
| E11 | **La fecha que se informa a ARCA (`CbteFch`) es el día en UTC:** una factura emitida entre las 21:00 y las 24:00 de Argentina se informa con el día siguiente. Además, al corregir la fecha de una factura rechazada se guarda a las 00:00 UTC, que en Argentina son las 21:00 del día anterior. (Encontrado en la tarea 1.) | `facturacion.service.ts:620-624`, `api/comprobantes/route.ts:784-792` |

---

## 3. Alcance

**Incluye:**
- La tabla `EnlaceComprobante`, para crear, consultar y anular el link de un comprobante.
- La página pública `/c/<código>`: un resumen del comprobante con el botón **"Descargar PDF"**.
- El **PDF A4** generado en el servidor, con los datos fiscales y el QR de ARCA.
- El botón **"Compartir"** con dos opciones, **WhatsApp** y **Copiar link**, en el detalle del comprobante y al terminar la venta.
- La **corrección de la fecha** (E5 y E11): una sola función de "día del comprobante" en hora Argentina para ARCA, el ticket y el PDF, y guardar al mediodía de Argentina la fecha corregida de una factura rechazada.
- Un límite de pedidos por IP para la página y el PDF, y el conteo de aperturas.

**No incluye:**
- **Email**: queda para más adelante.
- **IVA contenido (Ley 27.743)**: sigue pendiente con el contador. El PDF le deja el lugar reservado (ver §5.4).
- La integración con el Portal de Proveedores, que usará estas mismas piezas.
- Los comprobantes de compra y las cuentas corrientes de proveedores.
- El ticket térmico dentro del link.
- Vencimiento del link.
- Personalizar el diseño del PDF por comercio.

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | ¿Quién lo abre? | **Público, con un código aleatorio** de 22 caracteres que no se puede adivinar; nunca el número ni el Id del comprobante. No pide iniciar sesión. Los buscadores no lo indexan. | ✅ Confirmada (03/12/2026) |
| D2 | ¿Vence? | **No vence.** El comercio lo puede **anular**; si después lo vuelve a compartir, se crea uno con otro código. | ✅ Confirmada (03/12/2026) |
| D3 | PDF | **PDF real generado en el servidor** con `@react-pdf/renderer` (JavaScript puro, sin navegador, funciona en Vercel). | ✅ Confirmada (03/12/2026) |
| D4 | Canales | **WhatsApp** (link `wa.me` con el teléfono del cliente, si lo tiene) y **Copiar link**. | ✅ Confirmada (03/12/2026) |
| D5 | ¿Un link o varios? | **Uno vigente por comprobante:** compartir de nuevo devuelve el mismo. | ✅ Confirmada (03/12/2026) |
| D6 | ¿Qué muestra la página? | Un **resumen liviano**: logo y nombre del comercio, tipo y número, fecha, cliente, total y estado de ARCA, más el botón "Descargar PDF". La factura completa se dibuja **una sola vez, en el PDF**, para no mantener dos diseños. | ✅ Confirmada (03/12/2026) |
| D7 | ¿De dónde salen los datos? | **Comercio, cliente, leyenda y pie:** de la foto (`datosImpresion`), y de los datos actuales si el comprobante no tiene foto. **Renglones, pagos, totales y CAE:** de la base. **Logo:** el actual, igual que en el ticket. | ✅ Confirmada (03/12/2026) |
| D8 | URL | `https://<dominio>/c/<código>`, armada con el dominio desde el que se está usando PuntoX. Corta, para que entre bien en el mensaje de WhatsApp. | ✅ Confirmada (03/12/2026) |
| D9 | QR y fecha de ARCA | Una sola función `diaComprobante(fecha)` que da el día del comprobante en **hora Argentina** (`AAAA-MM-DD`). La usan el `CbteFch` que se informa a ARCA, el QR del ticket y el del PDF, así siempre coinciden (corrige E5 y E11). Al corregir la fecha de una factura rechazada (`PATCH`), se guarda al mediodía de Argentina, para que cualquier conversión dé el mismo día. El receptor del QR sigue como está (E6), porque ARCA lo marca como opcional. | ✅ Confirmada (03/12/2026) |
| D10 | Permisos | Crear y anular el link: **`ventas:set`**. Ver si tiene uno: `ventas:get`. | ✅ Confirmada (03/12/2026) |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
/// Link público para compartir un comprobante (SPEC-COMP-002).
model EnlaceComprobante {
  Id                 BigInt      @id @default(autoincrement())
  TenantId           BigInt
  ComprobanteId      BigInt
  /// 16 bytes aleatorios en base64url (22 caracteres). Nunca el Id.
  Token              String      @unique @db.VarChar(32)
  UsuarioId          BigInt      /// quién lo creó
  FechaCreacion      DateTime    @default(now())
  /// Anulado: el link deja de funcionar.
  EstaEliminado      Boolean     @default(false)
  FechaAnulacion     DateTime?
  UsuarioAnulacionId BigInt?
  Accesos            Int         @default(0)
  UltimoAcceso       DateTime?
  Tenant             Tenant      @relation(fields: [TenantId], references: [Id])
  Comprobante        Comprobante @relation(fields: [ComprobanteId], references: [Id])

  @@index([TenantId, ComprobanteId])
}
```

No se guarda la IP de quien abre el link.

### 5.2 Rutas

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/comprobantes/enlace` | GET · POST · DELETE | `ventas:get` / `ventas:set` | `GET ?comprobanteId=`: el link vigente o `null`. `POST { comprobanteId }`: devuelve el vigente o crea uno (D5). `DELETE ?comprobanteId=`: lo anula. |
| `/c/[token]` (página) | — | Pública | Resumen y botón "Descargar PDF" (D6). |
| `/api/publico/comprobantes/[token]/pdf` | GET | Pública, con límite por IP | El PDF A4 (`application/pdf`, descarga con un nombre como `Factura-B-0001-00000123.pdf`). |

- La página y el PDF **no usan `getAuthContext`**: el comercio sale del link.
- `/c/` se suma a `publicPaths` en `src/proxy.ts`.
- Las respuestas llevan `X-Robots-Tag: noindex` y la página, `robots: noindex`.

### 5.3 Reglas

1. **R1 — Multi-tenant:** el comercio sale del link (`Token` → `TenantId`) y todas las lecturas filtran por ese `TenantId`. Al crearlo, el comprobante tiene que ser del comercio de la sesión (`TenantId` y sucursal).
2. **R2 — Código:** `crypto.randomBytes(16)` en base64url. Nunca se arma con el Id ni con el número.
3. **R3 — Link que no anda:** si el link está anulado, el comprobante no existe o está dado de baja, la página responde **404** con "Este link no está disponible". No dice si alguna vez existió.
4. **R4 — Qué se puede compartir (Q1, Q2):** facturas A, B y C, Notas de Crédito y de Débito, presupuestos y remitos. Si la factura o nota **pasó por ARCA** (tiene registro de facturación electrónica), se comparte **solo con CAE**: pendiente o rechazada, no. Si **no pasó por ARCA**, depende del comercio: si no usa ARCA, se comparte con la leyenda "Comprobante no válido como factura"; si la usa, no se crean links nuevos hasta tener CAE (1.7.0). Un link que ya existía sigue andando y se puede anular. Los presupuestos y remitos llevan "Documento no válido como factura". El link sigue andando aunque la suscripción del comercio venza o se bloquee (Q3).
5. **R5 — Límite por IP:** 30 pedidos por minuto por IP entre la página y el PDF, con una regla nueva en `rateLimit.ts`. Pasado el límite, 429.
6. **R6 — Aperturas:** cada apertura de la página suma 1 a `Accesos` y actualiza `UltimoAcceso`. Si esa escritura falla, la página se muestra igual.
7. **R7 — Datos:** los de D7. El link siempre muestra lo emitido, salvo el logo.
8. **R8 — Fecha del comprobante:** el día en hora Argentina (D9), el mismo en el `CbteFch` de ARCA, en el QR del ticket y en el del PDF.
9. **R9 — WhatsApp:** si el cliente tiene teléfono, se pasa a solo dígitos y, si no empieza con 54, se le antepone 549. Se abre `https://wa.me/<teléfono>?text=<mensaje>`. Sin teléfono, se abre `https://wa.me/?text=<mensaje>` y el comercio elige el contacto. Mensaje: *"Hola {nombre}, te compartimos tu {Factura B 0001-00000123} de {comercio}: {link}"*. Con el Consumidor Final queda *"Hola, te compartimos…"*.
10. **R10 — Logo del PDF:** el servidor solo descarga el logo si la URL es `https` del Storage de Supabase del proyecto (el mismo host de `NEXT_PUBLIC_SUPABASE_URL`, bucket `logos`), con un máximo de 2 MB y 3 segundos; si no, el PDF sale sin logo. Evita que una URL cargada en la configuración haga que el servidor pida recursos a otros sitios.

### 5.4 Contenido del PDF A4

Lo que pide la RG 1415 (Anexo II) para la factura impresa, y la RG 4291 para el QR:

- **Encabezado:**
  - la letra en un recuadro en el centro, con el código del comprobante (por ejemplo, "Cód. 006");
  - el tipo ("FACTURA", "NOTA DE CRÉDITO", …), el punto de venta y el número (el que autorizó ARCA, si hay CAE) y la fecha de emisión.
- **Emisor (de la foto):** razón social, nombre de fantasía, domicilio, condición IVA, CUIT, Ingresos Brutos e inicio de actividades.
- **Receptor (de la foto):** nombre, documento (CUIT o DNI), condición IVA y domicilio. Si es Consumidor Final sin documento: "Consumidor Final".
- **Condición de venta:** "Contado", o "Cuenta corriente" si se pagó con cuenta corriente.
- **Renglones:** código, descripción, cantidad, precio unitario y subtotal. En la Factura A también la alícuota de IVA, con los precios sin IVA.
- **Totales:**
  - todos: subtotal, descuento y total;
  - en la A, además, el neto gravado y el IVA 21 % y 10,5 %.
- **ARCA:** CAE, vencimiento del CAE y el QR.
- **Leyendas:** la de la Ley 27.618 si corresponde, y el pie configurado.
- **Lugar reservado** abajo a la izquierda para el IVA contenido (Ley 27.743), vacío hasta que lo confirme el contador.
- **Presupuestos y remitos:** una "X" en el recuadro de la letra, sin código, y la leyenda "Documento no válido como factura".

### 5.5 Interfaz

- **Detalle del comprobante** (`ComprobanteDetalleScreen`): botón **"Compartir"** con un menú de tres opciones:
  - **WhatsApp**;
  - **Copiar link**, que muestra el aviso "Link copiado";
  - **Anular link**, que pide confirmación y solo aparece si ya hay uno.
- **Al terminar la venta** (`VentaFooter`): una **barra de última venta** con el tipo y número del comprobante, **"Reimprimir"** (el ticket que se acaba de imprimir) y el mismo botón **"Compartir"**, más una cruz para cerrarla.
  - Aparece después de registrar la venta, salvo en modo diferido (la venta queda pendiente de cobro en Caja).
  - Se va al cargar el primer artículo de la venta siguiente, o con la cruz.
  - "Compartir" sigue R4 con lo que devolvió la venta: si ARCA la rechazó, no aparece.
- **Página pública:** sin el menú de PuntoX, pensada para celular primero, con la paleta de [DESIGN.md](../../DESIGN.md) y una línea "Hecho con PuntoX" al pie.

---

## 6. Criterios de aceptación

```gherkin
Feature: Link para compartir el comprobante

  Scenario: Compartir por WhatsApp una factura con CAE
    Given una Factura B con CAE a un cliente con teléfono "11 5555-1234"
    When el comercio toca "Compartir" › "WhatsApp" en el detalle
    Then se abre wa.me/5491155551234 con el mensaje y el link /c/<código>
    And el código tiene 22 caracteres y no contiene el Id ni el número

  Scenario: El cliente abre el link sin cuenta
    Given un link vigente
    When alguien sin sesión abre /c/<código>
    Then ve el comercio, "Factura B 0001-00000123", la fecha, el total y el botón "Descargar PDF"
    And Accesos suma 1

  Scenario: Descargar el PDF A4
    When toca "Descargar PDF"
    Then descarga un PDF A4 con letra, número de ARCA, emisor, receptor, renglones, totales, CAE y QR
    And el QR lleva la fecha de emisión de la factura, no la del día

  Scenario: El PDF muestra lo emitido
    Given una factura emitida al cliente "María González"
    And después el cliente pasa a llamarse "María Pérez"
    When se descarga el PDF desde el link
    Then dice "María González"

  Scenario: Compartir dos veces
    Given una factura que ya tiene un link vigente
    When el comercio vuelve a tocar "Copiar link"
    Then copia el mismo link

  Scenario: Anular el link
    Given un link vigente
    When el comercio lo anula desde el detalle
    Then /c/<código> responde "Este link no está disponible"
    And si vuelve a compartir, se crea un link con otro código

  Scenario: Link de otro comercio o inventado
    When alguien abre /c/<código-inexistente>
    Then responde "Este link no está disponible", igual que uno anulado

  Scenario: Demasiados pedidos
    When una IP pide más de 30 veces en un minuto
    Then recibe 429

  Scenario: Factura emitida a la noche
    Given una factura emitida el 03/12/2026 a las 22:30 de Argentina
    Then a ARCA se le informa CbteFch 20261203
    And el QR lleva la fecha 2026-12-03

  Scenario: Corregir la fecha de una factura rechazada
    When se corrige la fecha a "2026-12-01"
    Then se guarda 2026-12-01 a las 12:00 de Argentina
    And a ARCA se le informa CbteFch 20261201

  Scenario: Reimpresión del ticket en otro día
    Given una factura con CAE del 01/12/2026
    When se reimprime el ticket el 03/12/2026
    Then el QR lleva la fecha 2026-12-01
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Unitario (`enlaces.test.ts`) | Código aleatorio (largo y alfabeto), reutilización del link vigente, anulación y creación de uno nuevo, R3. |
| Unitario (`qrArca.test.ts`) | La URL del QR con la fecha de emisión y los campos de la RG 4291. |
| Unitario (`whatsapp.test.ts`) | Normalización del teléfono y armado del mensaje (R9). |
| API (`comprobantes/enlace/route.test.ts`) | Permisos, multi-tenant (comprobante de otro comercio → 404), GET/POST/DELETE. Se suma a `permisos-rutas.test.ts`. |
| API (`publico/comprobantes/[token]/pdf/route.test.ts`) | 200 con `application/pdf`, 404 si está anulado o no existe, 429, `noindex`, sin `getAuthContext`. |
| PDF (`FacturaA4.test.tsx`) | Con `@react-pdf/renderer`, el documento contiene letra, número, emisor y receptor de la foto, totales de A y de B, CAE, leyenda y la línea de presupuesto. |
| Componente | Botón "Compartir" en el detalle y en la venta; la página pública con el resumen. |
| E2E | Fase 8: compartir una venta, abrir el link sin sesión y descargar el PDF. |

---

## 8. Comandos

```
pnpm test                                   # Vitest completo
npx vitest run src/lib/comprobantes          # módulos de esta spec
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate                          # migración de EnlaceComprobante (la aplica el líder)
npx playwright test e2e/journey/07-ventas.spec.ts --project=chromium --workers=1
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_enlace_comprobante` | Modelo `EnlaceComprobante`. |
| `src/lib/comprobantes/enlaces.ts` (nuevo) | Crear, obtener y anular el link; buscar por código (R1 a R3, R6). |
| `src/lib/comprobantes/qrArca.ts` (nuevo) | `armarUrlQrArca()`, que sale de `TicketImpresion` con la fecha de emisión (D9). |
| `src/lib/comprobantes/representacion.ts` (nuevo) | Datos del comprobante listos para el PDF: foto, renglones, totales e IVA por alícuota, CAE y condición de venta. |
| `src/lib/comprobantes/pdf/FacturaA4.tsx` (nuevo) | El documento de `@react-pdf/renderer`. |
| `src/lib/utils/whatsapp.ts` (nuevo) | Teléfono y mensaje (R9). |
| `src/app/api/comprobantes/enlace/route.ts` (nuevo) | GET, POST y DELETE con sesión. |
| `src/app/api/publico/comprobantes/[token]/pdf/route.ts` (nuevo) | El PDF, público. |
| `src/app/c/[token]/page.tsx` (nuevo) | La página pública. |
| `src/components/comprobantes/CompartirComprobante.tsx` (nuevo) | Botón y menú "Compartir". |
| `src/proxy.ts`, `src/lib/rateLimit.ts`, `TicketImpresion.tsx`, `ComprobanteDetalleScreen.tsx`, `VentaFooter.tsx` | Cambios puntuales. |

---

## 10. Estilo de código

El de [AGENTS.md](../../AGENTS.md): `getAuthContext` y `handleError` en las rutas con sesión; Zod en los bodies; ids `BigInt`; importes con `Number()`; fechas en hora Argentina (`src/lib/utils/rangoFechas.ts`). Los módulos de `src/lib/comprobantes` son funciones puras siempre que se pueda, para testearlas sin base.

---

## 11. Límites

- **Siempre:** filtrar por el `TenantId` del link; tests de multi-tenant; `noindex`; correr `pnpm test`, `tsc` y ESLint.
- **Preguntar antes:** cualquier dependencia que no sea `@react-pdf/renderer` o `qrcode` (Q4); cambios en `src/proxy.ts` fuera de sumar `/c/`; cambios en el contenido fiscal del PDF que no estén en §5.4.
- **Nunca:** usar el Id o el número en el código del link; mostrar en la página datos que no estén en el comprobante; guardar la IP; armar el PDF con datos del body.

---

## 12. Preguntas resueltas (03/12/2026)

El usuario aprobó las cinco propuestas.

| # | Pregunta | Resolución |
|---|---|---|
| Q1 | ¿Qué comprobantes se pueden compartir? | Facturas A, B y C, Notas de Crédito y de Débito, presupuestos y remitos. Si el comercio usa ARCA, las facturas y notas **solo con CAE**: una pendiente o rechazada todavía no es un comprobante válido para el cliente. |
| Q2 | Comercio que no usa ARCA: ¿se comparten sus facturas, que no tienen CAE? | Sí, con la leyenda "Comprobante no válido como factura", como los presupuestos. |
| Q3 | Si la suscripción del comercio vence o se bloquea, ¿el link sigue andando? | Sí: el comprobante ya es del cliente. Se puede revisar si hiciera falta. |
| Q4 | Para dibujar el QR dentro del PDF hace falta generarlo como imagen en el servidor. ¿Sumamos la dependencia `qrcode` (chica y muy usada)? | Sí. La otra opción es dibujarlo a mano con la librería interna de `qrcode.react`, que no está pensada para usarse así. |
| Q5 | ¿"ORIGINAL" en el PDF y el IVA contenido (Ley 27.743)? | Quedan para el contador, junto con el punto que ya está en el [ROADMAP](../../docs/ROADMAP.md). El PDF deja el lugar reservado. |
