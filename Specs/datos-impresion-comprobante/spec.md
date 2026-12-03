# 🧾 Especificación Técnica (SDD): Foto de los datos del comprobante al emitir

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-COMP-001` |
| **Versión** | `1.3.0` |
| **Estado** | 🟢 **IMPLEMENTADA** (03/12/2026) — falta la prueba manual en homologación de ARCA |
| **Fecha de actualización** | 2026-12-03 |
| **Módulos relacionados** | Ventas, Facturación Electrónica (ARCA), Notas de Crédito y Débito, Caja › Cobros, Comprobantes |
| **Plan y tareas** | [plan.md](plan.md) · [task.md](task.md) |
| **Habilita** | Link para compartir el comprobante y factura A4 en PDF (próxima spec; [portal-proveedores-marketplace.md](../../docs/features/portal-proveedores-marketplace.md) §14.1) |

### Historial de cambios

| Versión | Fecha | Cambios |
|---|---|---|
| 1.0.0 | 2026-12-03 | Primera versión: problema, alcance, decisiones propuestas, modelo, reglas, criterios de aceptación y preguntas abiertas. |
| 1.1.0 | 2026-12-03 | Spec aprobada: Q1, Q2 y Q3 confirmadas. Regla R9 (si falla la foto al autorizar, no se pierde el CAE). Las notas de crédito y débito se imprimen desde el detalle, así que sus rutas solo guardan la foto. Plan y tareas. |
| 1.1.1 | 2026-12-03 | La spec pasa a `Specs/datos-impresion-comprobante/`: el plan va a `plan.md` y las tareas a `task.md`. |
| 1.2.0 | 2026-12-03 | Durante la implementación: `datosImpresionDeComprobanteONulo()` (nunca lanza) para las respuestas de la API; el bloque de cliente del detalle en pantalla también usa `datosImpresion.receptor`, para que pantalla y ticket coincidan. |
| 1.3.0 | 2026-12-03 | Implementada (tareas 1 a 7). `leyendaFiscal.ts` y su test se borraron: la leyenda sale solo de `datosImpresion`, así que con `datosImpresion: null` el ticket se imprime sin leyenda (§5.5). |

---

## 1. Objetivo

Que un comprobante se vea **siempre igual** a como se emitió: al imprimirlo en la venta, al reimprimirlo desde el detalle, al cobrarlo en Caja y, más adelante, al compartirlo por link o descargarlo en PDF.

Para eso, al emitir se guarda una **foto** (en inglés, *snapshot*) de los datos que se imprimen y que hoy se leen "en vivo": los del comercio, los del cliente, la leyenda fiscal y el pie. Los renglones, importes y datos de ARCA (CAE, número, punto de venta) ya se guardan y no cambian.

**Para quién:** el comercio (reimprime y comparte comprobantes), su cliente (recibe un comprobante que coincide con lo que se informó a ARCA) y, en el portal de proveedores, la tienda que recibe la factura del proveedor.

**Éxito:** si después de emitir se cambia el cliente o los datos del comercio, la reimpresión sigue mostrando los datos originales; los comprobantes viejos (sin foto) se siguen imprimiendo como hoy.

---

## 2. Estado actual del código

**Se guarda al emitir y no cambia:**
- Renglones con código, descripción, cantidad, precio, alícuota y subtotal (`DetalleComprobante`).
- Totales y descuento (`Comprobante`).
- Datos de ARCA: tipo, punto de venta, número, documento del receptor (`DocTipo`, `DocNro`), importes, CAE y su vencimiento (`FacturaElectronica`).

**Se lee "en vivo" al imprimir (problemas encontrados):**

| # | Problema | Dónde |
|---|---|---|
| P1 | Nombre, dirección, CUIT y teléfono del **comercio** salen de la configuración actual. Si cambia la razón social o el domicilio, los comprobantes viejos se reimprimen con los datos nuevos. | `TicketImpresion.tsx` (usa `useConfiguracion`) |
| P2 | Nombre y documento del **cliente** salen de su ficha actual. Si se corrige el nombre o el CUIT, la reimpresión ya no coincide con lo informado a ARCA. | `GET /api/comprobantes?id=` (relación `Persona_Cliente`) |
| P3 | La **leyenda de la Ley 27.618** se calcula con la condición IVA **actual** del cliente: si un monotributista pasa a Responsable Inscripto, sus Facturas A viejas se reimprimen sin la leyenda. | `src/lib/comprobantes/leyendaFiscal.ts` |
| P4 | El **pie** de la reimpresión es fijo ("Gracias por su compra!"); en la venta y en el cobro sale el configurado (`ObservacionEnPieFactura`). | `ComprobanteDetalleScreen.tsx` |
| P5 | **Presupuestos y remitos** reimpresos salen como "Consumidor Final" aunque tengan cliente: el detalle no lee `Comprobante_Presupuesto` ni `Comprobante_Remito`. | `GET /api/comprobantes?id=` |
| P6 | El **CUIT del emisor del QR** de ARCA sale de la configuración actual. | `ComprobanteDetalleScreen.tsx`, `CobrarModal.tsx` |

**Dónde se arma el ticket hoy:** tres pantallas le pasan los datos a `TicketImpresion`:
- `VentaFooter.tsx` al vender;
- `CobrarModal.tsx` al cobrar una factura del puesto de caja separado;
- `ComprobanteDetalleScreen.tsx` al reimprimir.

**Dónde se crean los comprobantes de venta:**
- `createBaseComprobante()` en `src/lib/services/comprobantes.ts`, usado por facturas A/B/C, presupuesto, remito, NC, ND y cuenta corriente;
- `registrarPagoCuentaCorriente()`, en el mismo archivo.

**Dónde se autorizan en ARCA:** `autorizarComprobante()` en `src/lib/services/facturacion.service.ts`. Pasan por ahí la venta, la NC, la ND, el cobro del puesto de caja separado y los reprocesos.

---

## 3. Alcance

**Dentro:**
- Guardar la foto en todos los comprobantes de venta nuevos: facturas A/B/C, presupuestos, remitos, notas de crédito y de débito, y comprobantes de cuenta corriente.
- Devolver los datos de impresión en un formato único desde la API (con foto o, si no tiene, armados con los datos actuales).
- Que las tres pantallas que imprimen usen ese formato.
- Corregir P1 a P6 para los comprobantes nuevos, y P4 y P5 también para los viejos.

**Fuera:**
- Link para compartir y factura A4 en PDF (próxima spec, que usa esta foto).
- Cambiar el diseño o los datos que imprime el ticket (ver pregunta abierta Q2).
- Rellenar la foto de los comprobantes viejos (decisión D3).
- Comprobantes de compra: los emite el proveedor; en el portal, la tienda recibirá la foto del comprobante del proveedor.

---

## 4. Decisiones propuestas

| # | Pregunta | Propuesta |
|---|---|---|
| D1 | ¿Dónde se guarda? | Columna nueva **`Comprobante.DatosImpresion`** (JSON en Postgres, opcional) con número de **versión**. Se lee siempre junto con el comprobante y no se consulta por sus campos, así que no hace falta una tabla aparte. |
| D2 | ¿Cuándo se toma? | **Al guardar el comprobante**, en la misma transacción. Y **se vuelve a tomar cuando ARCA lo autoriza**: si la factura quedó pendiente y se corrigió el cliente antes de reprocesarla (como el CUIT en la prueba del 03/12/2026), la foto queda igual a lo que se informó a ARCA. **Con CAE, no cambia nunca más.** |
| D3 | ¿Qué pasa con los comprobantes viejos? | **No se rellenan**: rellenarlos con los datos actuales sería inventar una foto que no existe. Se siguen imprimiendo con los datos actuales, como hoy. |
| D4 | ¿Cómo la usan las pantallas? | La API devuelve siempre **`datosImpresion` con la misma forma**, venga de la foto o de los datos actuales, con `origen: "EMISION" \| "ACTUAL"`. Las pantallas (y el futuro link) no saben de dónde salió. |
| D5 | ¿Qué datos entran? | Los de la tabla de §5.2: comercio, sucursal, cliente, leyenda y pie. Se guardan también los datos que el ticket hoy no imprime (condición IVA del comercio, Ingresos Brutos, inicio de actividades, domicilio del cliente), porque la factura A4 los necesita. |
| D6 | ¿Y el logo? | **No entra**: el ticket no lo imprime. Si la factura A4 lo usa, se decide en esa spec. |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
model Comprobante {
  // ...campos actuales...
  /// Foto de los datos que se imprimen, tomada al emitir y al autorizar en ARCA
  /// (SPEC-COMP-001). Null en los comprobantes anteriores.
  DatosImpresion Json?
}
```

Migración: una columna `jsonb` que acepta null, sin valor por defecto y sin rellenar datos.

### 5.2 Contenido de la foto (versión 1)

```ts
/** Datos que se imprimen en un comprobante de venta (SPEC-COMP-001, v1). */
export interface DatosImpresion {
  version: 1;
  /** Cuándo se tomó (ISO). */
  tomadaEn: string;
  emisor: {
    razonSocial: string;
    nombreFantasia: string | null;
    cuit: string;
    /** Descripción, por ejemplo "IVA Responsable Inscripto". */
    condicionIva: string | null;
    ingresosBrutos: string | null;
    /** Fecha ISO (AAAA-MM-DD). */
    inicioActividades: string | null;
    domicilio: string;
    telefono: string | null;
  };
  sucursal: {
    nombre: string;
    direccion: string | null;
    domicilioFiscal: string | null;
  } | null;
  /** null = Consumidor Final sin identificar. */
  receptor: {
    nombre: string;
    apellido: string;
    /** Solo números. */
    documento: string | null;
    tipoDocumento: "CUIT" | "DNI" | null;
    condicionIva: string | null;
    domicilio: string | null;
  } | null;
  /** Leyenda obligatoria (por ejemplo, Factura A a monotributista). */
  leyendaFiscal: string | null;
  /** Pie configurado al emitir (`ObservacionEnPieFactura`). */
  pie: string | null;
}

/** Lo que devuelve la API para imprimir. */
export type DatosImpresionRespuesta = DatosImpresion & {
  origen: "EMISION" | "ACTUAL";
};
```

Al leer la foto se valida con Zod (`datosImpresionSchema`). Si no es válida o es de una versión desconocida, se arma con los datos actuales y se registra el error, sin cortar la impresión.

### 5.3 Reglas

1. **R1 — Al guardar:** cada comprobante de venta nuevo guarda su foto en la misma transacción en que se crea. Si no se puede armar, la venta falla entera; no queda un comprobante sin foto.
2. **R2 — Al autorizar:** cuando ARCA autoriza un comprobante, la foto se vuelve a tomar con los mismos datos que se informaron (receptor, condición IVA y leyenda).
3. **R3 — Con CAE es definitiva:** una vez autorizado, ningún proceso modifica `DatosImpresion`.
4. **R4 — Notas de crédito y débito:** el receptor y la leyenda salen de la factura que corrigen, igual que hoy.
5. **R5 — Consumidor Final** sin identificar: `receptor = null`. Si tiene DNI cargado, va con su nombre y documento.
6. **R6 — Sin foto (comprobantes viejos):** se arma con los datos actuales, con `origen: "ACTUAL"`. Incluye el cliente de presupuestos y remitos (P5) y el pie configurado (P4).
7. **R7 — Multi-tenant:** la foto se arma solo con datos del comercio de la sesión, nunca del body.
8. **R8 — QR de ARCA:** el CUIT del QR sale de `emisor.cuit` de la foto.
9. **R9 — La autorización manda:** si ARCA autorizó pero falla volver a tomar la foto, se registra el error y queda la foto de la emisión. Nunca se pierde ni se revierte un CAE por la foto.

### 5.4 API (sin rutas nuevas)

| Ruta | Cambio |
|---|---|
| `POST /api/comprobantes` | Guarda la foto (R1); la respuesta suma `datosImpresion`. |
| `GET /api/comprobantes?id=` | Devuelve `datosImpresion` (foto o datos actuales, R6). |
| `POST /api/comprobantes/nota-credito` y `/nota-debito` | Guardan la foto (R1, R4) a través de `createNotaCredito()` / `createNotaDebito()`. La respuesta no cambia: la nota se imprime desde el detalle (`GET`). |
| `POST /api/cobros/[id]` | Devuelve `datosImpresion` de la factura cobrada. |
| Reprocesos de ARCA (individual y en lote) | Vuelven a tomar la foto al autorizar (R2), dentro de `autorizarComprobante()`. |

`leyendaFiscal` siguió en las respuestas mientras las pantallas migraban y se quitó en la tarea 7: queda solo dentro de `datosImpresion`.

### 5.5 Interfaz

- `TicketImpresion` toma comercio, cliente, leyenda, pie y CUIT del QR de `datosVenta.datosImpresion`. Si no viene (por ejemplo, durante la migración), usa la configuración actual, como hoy.
- Las tres pantallas le pasan `datosImpresion` tal como lo devuelve la API. Si la API devuelve `datosImpresion: null` (falló al armarlo), el ticket usa la configuración actual, sin leyenda fiscal (la leyenda sale de la misma lectura que falló).
- El bloque de cliente del **detalle en pantalla** (`ComprobanteDetalleScreen`) muestra `datosImpresion.receptor` cuando viene, para que coincida con el ticket (por ejemplo, el cliente de un presupuesto).
- **Cambios visibles:** ninguno en el diseño. En la reimpresión sale el pie configurado (P4) y el cliente de presupuestos y remitos (P5).

---

## 6. Criterios de aceptación

```gherkin
Feature: Foto de los datos del comprobante

  Scenario: Cambiar el cliente después de facturar
    Given una Factura A autorizada a "Kiosco Monotributista" con CUIT 20-12345678-6
    When se cambia el nombre del cliente a "Kiosco Nuevo" y su condición a Responsable Inscripto
    And se reimprime la factura desde el detalle
    Then el ticket muestra "Kiosco Monotributista", el CUIT 20-12345678-6 y la leyenda de la Ley 27.618

  Scenario: Cambiar los datos del comercio
    Given una Factura B emitida con la razón social "Almacén Don Pepe" y la dirección "Calle 1"
    When el comercio cambia su razón social y su dirección en Configuración
    And se reimprime la factura
    Then el ticket muestra "Almacén Don Pepe" y "Calle 1"

  Scenario: Corregir el cliente antes de reprocesar en ARCA
    Given una Factura A que quedó sin CAE
    When se corrige el CUIT del cliente y se reprocesa desde Caja
    Then la foto queda con el CUIT corregido, el mismo que recibió ARCA

  Scenario: Con CAE la foto no cambia
    Given una factura con CAE
    When se ejecuta cualquier reproceso o se vuelve a consultar
    Then DatosImpresion no se modifica

  Scenario: Comprobante anterior a esta versión
    Given un comprobante sin DatosImpresion
    When se reimprime
    Then se imprime con los datos actuales del comercio y del cliente
    And datosImpresion.origen es "ACTUAL"

  Scenario: Presupuesto con cliente
    Given un presupuesto emitido a "Juan Pérez"
    When se reimprime
    Then el ticket muestra "Juan Pérez" y no "Consumidor Final"

  Scenario: Pie de la reimpresión
    Given el pie configurado "¡Gracias por elegirnos!"
    When se reimprime cualquier comprobante
    Then el ticket muestra "¡Gracias por elegirnos!"

  Scenario: Nota de crédito A a monotributista
    Given una Factura A a un monotributista
    When se emite una nota de crédito sobre esa factura
    Then su foto tiene el receptor de la factura y la leyenda de la Ley 27.618
```

---

## 7. Estrategia de tests

Vitest, con los tests al lado del código. Para los tests de API, la referencia es `src/app/api/marcas/route.test.ts` (con `getAuthContext` y Prisma mockeados, y el `handleError` real).

| Nivel | Qué se prueba |
|---|---|
| Unitario (`datosImpresion.test.ts`) | Arma la foto para cada tipo, con Consumidor Final, con cliente con DNI y con CUIT. Leyenda de NC/ND desde la factura. Fallback con datos actuales. Valida con Zod y no corta la impresión si la foto está rota. |
| API (`comprobantes/route.test.ts`, `nota-credito`, `nota-debito`, `cobros/[id]`) | La foto se guarda en la transacción y se devuelve. El GET devuelve la foto o los datos actuales, con su `origen`. |
| Servicio (`facturacion.service.test.ts`) | Al autorizar se vuelve a tomar la foto. Con CAE no se toca. |
| Componente (`TicketImpresion.test.tsx`) | Imprime comercio, cliente, leyenda y pie de `datosImpresion`. Sin `datosImpresion`, usa la configuración. |
| E2E | Las 14 fases tienen que seguir en verde. Opcional: en la fase de reimpresión, verificar el pie configurado. |

**Prueba manual en homologación:** emitir una Factura A, cambiar el cliente y la razón social, reimprimir y comparar.

---

## 8. Comandos

```bash
pnpm prisma:migrate          # crea la migración de DatosImpresion (pide nombre)
pnpm test                    # Vitest completo
npx tsc --noEmit             # tipos
npx eslint src --quiet       # lint
pnpm dev                     # probar a mano
pnpm test:e2e                # las 14 fases E2E (comercio de prueba)
```

---

## 9. Estructura

| Archivo | Cambio |
|---|---|
| `prisma/schema.prisma` + migración | Columna `Comprobante.DatosImpresion`. |
| `src/lib/comprobantes/datosImpresion.ts` (nuevo) | Tipo, esquema Zod, `tomarFotoComprobante(tx, comprobanteId, tenantId)` y `datosImpresionDeComprobante(comprobanteId, tenantId)` (foto o datos actuales). Reemplaza a `leyendaFiscal.ts`, que pasa a ser una parte de este módulo. |
| `src/lib/services/comprobantes.ts` | Toma la foto al crear (R1). |
| `src/lib/services/facturacion.service.ts` | Vuelve a tomarla al autorizar (R2, R3). |
| `src/app/api/comprobantes/route.ts`, `nota-credito`, `nota-debito`, `cobros/[id]` | Devuelven `datosImpresion`. |
| `TicketImpresion.tsx`, `VentaFooter.tsx`, `CobrarModal.tsx`, `ComprobanteDetalleScreen.tsx` | Imprimen con `datosImpresion`. |
| `docs/modules/ventas.md`, `docs/modules/facturacion-afip.md`, `docs/API.md`, `docs/CHANGELOG.md` | Documentación al terminar. |

---

## 10. Estilo de código

Igual que el resto de `src/lib/comprobantes/`: funciones chicas con JSDoc en español, el comercio siempre como parámetro (nunca del body) y errores con `createError.*`.

```ts
/**
 * Toma la foto de los datos que se imprimen (SPEC-COMP-001). Se llama dentro
 * de la transacción que crea el comprobante y al autorizarlo en ARCA.
 */
export async function tomarFotoComprobante(
  tx: TransactionClient,
  comprobanteId: bigint,
  tenantId: bigint,
): Promise<DatosImpresion> {
  const datos = await armarDatosImpresion(tx, comprobanteId, tenantId);
  await tx.comprobante.update({
    where: { Id: comprobanteId, TenantId: tenantId },
    data: { DatosImpresion: datos as unknown as Prisma.InputJsonValue },
  });
  return datos;
}
```

---

## 11. Límites

- **Siempre:**
  - Tomar la foto en la misma transacción que crea el comprobante.
  - Filtrar por `TenantId`.
  - Validar la foto con Zod al leerla.
  - Correr `pnpm test`, `npx tsc --noEmit` y `npx eslint src --quiet` antes de dar algo por terminado.
  - Actualizar el CHANGELOG y los documentos del módulo.
- **Preguntar antes:**
  - Agregar campos a la foto fuera de la tabla de §5.2.
  - Cambiar lo que imprime el ticket.
  - Rellenar comprobantes viejos.
  - Agregar dependencias.
- **Nunca:**
  - Modificar la foto de un comprobante con CAE.
  - Tomar datos del comercio o del cliente del body de la petición.
  - Editar `prisma/generated/`.
  - Commitear sin que el usuario lo pida.

---

## 12. Preguntas resueltas (03/12/2026)

| # | Pregunta | Decisión |
|---|---|---|
| Q1 | ¿Volver a tomar la foto al autorizar en ARCA (y no solo al emitir)? | **Sí** (D2). La reimpresión coincide con lo informado cuando se corrige el cliente antes de reprocesar. |
| Q2 | El ticket no imprime la condición IVA del comercio, Ingresos Brutos ni inicio de actividades. ¿Se suman? | **Fuera de esta spec.** La foto los guarda (D5); sumarlos al ticket se ve con el contador junto con el IVA contenido ([ROADMAP](../../docs/ROADMAP.md)). |
| Q3 | ¿Los comprobantes de cuenta corriente también llevan foto? | **Sí**: pasan por el mismo código. |

No quedan preguntas abiertas.
