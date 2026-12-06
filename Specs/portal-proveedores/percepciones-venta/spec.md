# 🧾 Especificación Técnica (SDD): Percepciones e impuestos internos en la venta

| Metadato | Detalle |
|---|---|
| **Identificador** | `SPEC-FISC-001` |
| **Versión** | `1.2.2` |
| **Estado** | ✅ **APROBADA** (fase 1 de SDD): el usuario aprobó el texto el 06/12/2026. El plan y las tareas se escriben al empezar a implementarla |
| **Fecha de actualización** | 2026-12-06 |
| **Módulos relacionados** | Configuración fiscal, Artículos, Clientes, Ventas (POS), Facturación Electrónica (ARCA), Notas de Crédito y de Débito, Comprobantes (ticket y PDF), Analíticas |
| **Mapa** | [Portal de Proveedores](../README.md) — spec 4, etapa 1 (núcleo compartido) |
| **Reglas** | [flujo-y-reglas](../flujo-y-reglas.md): es la dueña de `FISC-1`; `FISC-3` dice qué pasa mientras el contador no valida; la calle usa el cálculo (`CALLE-3`) |
| **Borrador de origen** | [portal-proveedores-marketplace.md](../../../docs/archivo/portal-proveedores-marketplace.md) §3.4 (paso 5), §3.11, §8.1, §8.2, §10.1 (núcleo) · [investigación](../../../docs/negocio/portal-proveedores-investigacion.md) G7 · `PROV-D17` |
| **Marco fiscal** | [Ingresos Brutos en Argentina](../../../docs/negocio/ingresos-brutos.md) (investigación del 04/12/2026: DN B 1/2004 de ARBA, resoluciones de AGIP, WSFEv1) |
| **Depende de** | [SPEC-VENT-001](../orquestacion-venta-compra/spec.md) (`crearVenta()` calcula los tributos) |
| **Habilita** | Percepciones sufridas y reportes ([SPEC-FISC-002](../percepciones-compras-reporte/spec.md)), "Generar venta" con tributos (spec 9), el monto a cobrar de un pedido en la calle (specs 19 y 20) |

### Historial de cambios

| Versión | Fecha | Cambios |
| 1.2.2 | 2026-12-06 | **Spec aprobada por el usuario** (06/12/2026): aprobó el texto completo, con las decisiones y las propuestas de las versiones anteriores. Sin cambios de contenido. |
|---|---|---|
| 1.0.0 | 2026-12-04 | Borrador: relevamiento del código, decisiones D1 a D10 propuestas, preguntas abiertas Q1 a Q6 y validaciones del contador V1 a V9. |
| 1.1.0 | 2026-12-04 | **Aprobada por el usuario**, con los ajustes de la [investigación de Ingresos Brutos](../../../docs/negocio/ingresos-brutos.md): la base es el total de la factura, con la opción de restar el IVA al comprador RI y las otras percepciones (D1, antes V1); el cliente con CUIT que no figura en el padrón paga la alícuota del régimen (8 % ARBA, 6 % AGIP sugeridos) (D6); el certificado de exclusión le gana al padrón (D2, antes V7); la NC por descuento devuelve o no la percepción según el régimen (D9). Nuevas: la percepción es **opcional**, con la opción "Soy agente de percepción" apagada por defecto (D11); el régimen aplica según la provincia de entrega (D12); los montos y alícuotas son configuración y no constantes del código (D13). Q1 a Q6 aprobadas. V1 a V9 reescritas según lo investigado y V10 nueva (AGIP). |
| 1.2.0 | 2026-12-04 | Por [SPEC-FISC-002](../percepciones-compras-reporte/spec.md) D5, aprobada por el usuario: `TributoComprobante` suma `ProvinciaId` (provincia de una percepción sufrida) y `CodigoTributoArca` y `BaseImponible` pasan a opcionales. Las practicadas los guardan siempre (R13). |
| 1.2.1 | 2026-12-05 | Cambio propuesto por la revisión del flujo completo ([flujo-y-reglas](../flujo-y-reglas.md)), sin cambiar decisiones; falta que el usuario apruebe el texto. La devolución no fiscal (spec 25) no lleva tributos, como el presupuesto y el remito (`FISC-1`). Mientras el contador no valide, las specs 9 y 12 se implementan sin percepciones y las suman después (`FISC-3`). La calle usa `calcularTributos()` para estimar las percepciones del monto a cobrar de un pedido (`CALLE-3`, nueva R14). |

---

## 1. Objetivo

Que un comercio que es **agente de percepción** (de Ingresos Brutos o de IVA) o que vende **artículos con impuestos internos** (bebidas alcohólicas, cigarrillos) pueda facturar desde PuntoX con esos **tributos** en la factura, informados a ARCA.

Va en el primer lanzamiento (`PROV-D17`): la distribuidora que es agente está **obligada** a percibir y sin esto no puede facturar desde PuntoX. Es del **núcleo**: lo usa cualquier comercio, tienda o proveedor, sin preguntar por el tipo.

**Es opcional (D11).** El comercio no elige ser agente: lo designa la provincia según lo que factura (en PBA, para 2026, los mayoristas que facturaron más de $3.900 millones en 2025, RN 7/2026). Muchas distribuidoras no lo son. Por eso la percepción se **prende** con "Soy agente de percepción", apagada por defecto. Apagada, la venta es exactamente la de hoy.

**El IVA no es opcional.** Lo define la condición del comercio frente al IVA, que ya está en la configuración (E10): el Responsable Inscripto discrimina IVA y el monotributista emite Factura C sin IVA. Esta spec no lo cambia.

**Para quién:**
- El **comercio agente de percepción**, que carga sus regímenes, importa el padrón y factura con la percepción calculada.
- El **comercio que vende artículos con impuestos internos**.
- Su **cliente**, que recibe la factura con los tributos discriminados.

**Éxito:** "Distribuidora Norte" es agente de percepción de IIBB de ARBA. Prende "Soy agente de percepción", da de alta el régimen de ARBA e importa el padrón del mes. "Kiosco Central", de Quilmes, queda con 3 %. Al facturarle, el POS muestra la percepción antes de cobrar, la factura la suma al total, ARCA la autoriza con `Tributos` e `ImpTrib`, el ticket y el PDF la muestran, y la cuenta corriente se debita con el total.

> **Antes del plan:** el contador valida V1 a V10 (§12.2) y se prueba en homologación de ARCA un comprobante con tributos. Lo que el contador cambie entra a esta spec como una versión nueva, antes de escribir el plan.
>
> **Mientras tanto (`FISC-3`):** el portal no espera a esta spec. "Generar venta" (spec 9) y la recepción (spec 12) se implementan **sin percepciones** y las suman cuando esta spec se implemente: `crearVenta()` ya es el único lugar donde se calcularán, así que no hay que tocar los flujos del portal.

---

## 2. Estado actual del código

Relevado el 04/12/2026:

| # | Qué hay hoy | Dónde |
|---|---|---|
| E1 | Los precios de venta **incluyen IVA**. El comprobante guarda `SubTotal`, `Descuento`, `Total`, `Iva21` e `Iva105`. El total es la suma de los renglones menos el descuento. | `api/comprobantes/route.ts:249-280`, `src/lib/services/comprobantes.ts` |
| E2 | Para ARCA, el IVA se **calcula desde el total**: se reparte el total entre las alícuotas según los renglones y se separa el neto. Por eso `ImpNeto + ImpIVA = ImpTotal`. | `facturacion.service.ts:626-697` |
| E3 | **`ImpTrib` se manda siempre en 0** y no hay arreglo `Tributos`. `FacturaElectronica.ImpTrib` también se guarda en 0. | `facturacion.service.ts:514, 709` |
| E4 | No hay ningún modelo de tributos, regímenes ni padrones. `Articulo` tiene su alícuota de IVA y nada más. `Configuracion.IngresosBrutos` es solo el **número** de inscripción del comercio. | `prisma/schema.prisma:674` |
| E5 | La Nota de Crédito se calcula desde los renglones de la factura (precios, descuento e IVA de la factura) en una función pura: **toda NC es por renglones** (devolución), no hay NC por un descuento suelto. La de Débito es un concepto con su alícuota. | `src/lib/comprobantes/notaCredito.ts`, `services/comprobantes.ts:707-780` |
| E6 | El POS calcula el total en el navegador y el backend rechaza si las formas de pago no suman el total. | `VentaFooter.tsx`, `api/comprobantes/route.ts:293-306` |
| E7 | El ticket y el PDF arman los totales desde la base (en la A, neto e IVA por alícuota). | `src/lib/comprobantes/representacion.ts:242-262`, `TicketImpresion.tsx` |
| E8 | Las ventas netas suman el `Total` de los comprobantes (ventas + Notas de Débito − Notas de Crédito). | `src/lib/analiticas/ventas.ts` |
| E9 | Pendiente con el contador: el IVA contenido en el ticket a consumidor final (Ley 27.743), que también pide informar "otros impuestos nacionales indirectos". | `docs/ROADMAP.md:13` |
| E10 | La condición del comercio frente al IVA está en `Configuracion.CondicionIvaId` y decide si discrimina IVA o emite Factura C. | `prisma/schema.prisma:657`, `src/lib/comprobantes/reglasVenta.ts` |
| E11 | **Todo cliente tiene localidad**: `Persona.LocalidadId` es obligatorio, y la localidad lleva a la provincia (`Localidad → Departamento → Provincia`). El comercio tiene `Configuracion.LocalidadId` (opcional). La sucursal solo tiene una dirección en texto. | `prisma/schema.prisma:730-760, 1038` |

---

## 3. Alcance

**Incluye:**
- La opción **"Soy agente de percepción"** del comercio, apagada por defecto (D11).
- **Regímenes de percepción** del comercio en `/configuracion/fiscal` (IIBB e IVA), con su provincia, su base, su mínimo y su regla para quien no figura en el padrón.
- **Alícuota por cliente**: importada del **padrón** (ARBA y AGIP), cargada a mano o fijada por un **certificado** de exclusión o reducción, con vigencia.
- **Impuestos internos por artículo** (porcentaje o monto fijo por unidad).
- El **cálculo** de los tributos en `crearVenta()` y un **adelanto** para que el POS muestre el total antes de cobrar.
- `TributoComprobante` y `Comprobante.ImporteTributos`.
- **ARCA**: `Tributos` e `ImpTrib`, con el IVA calculado sin los tributos.
- **Notas de Crédito y de Débito** con sus tributos.
- Los tributos en el **ticket**, el **PDF A4** y el **detalle** del comprobante.
- Las **ventas netas** sin las percepciones.

**No incluye:**
- Las percepciones **sufridas** en las compras y el reporte de percepciones practicadas, con lo percibido y lo devengado (spec 5).
- Retenciones (las que se practican al pagar).
- Las presentaciones y los pagos ante ARBA, AGIP o ARCA.
- El Ingresos Brutos **propio** del comercio (lo que paga sobre sus ventas): no va en la factura.
- Apagar el IVA: depende de la condición del comercio (E10).
- La consulta del padrón por web service.
- Otras jurisdicciones con padrón: se cargan a mano.
- La exclusión por **bienes de uso** (art. 340 de ARBA) y la resta de impuestos internos en la base (art. 342, bebidas vendidas a fabricantes): posteriores.
- El IVA contenido de la Ley 27.743 (ya está en el ROADMAP; ver V8).
- Tributos en presupuestos, remitos y devoluciones no fiscales (spec 25): solo en facturas y sus notas (D6, `FISC-1`).

---

## 4. Decisiones

| # | Tema | Decisión | Estado |
|---|---|---|---|
| D1 | Regímenes | `RegimenPercepcion` por comercio: tipo (`PERCEPCION_IIBB` o `PERCEPCION_IVA`), jurisdicción (ARBA, AGIP u otra), **provincia** donde aplica (D12; vacía en la percepción de IVA, que es nacional), código de tributo de ARCA, **base** (`TOTAL` o `TOTAL_SIN_IVA_RI`: el total de la factura, o el total sin el IVA cuando el comprador es Responsable Inscripto), si **resta las otras percepciones** de la misma factura, monto mínimo **sobre la base**, regla para quien no figura en el padrón, si **devuelve la percepción en una NC por descuento** (D9) y activo. Se cargan en `/configuracion/fiscal` con `configuracion:set`. | ✅ Aprobada |
| D2 | Alícuota del cliente | `AlicuotaPercepcionCliente` por régimen y cliente, con origen (`PADRON`, `MANUAL` o `CERTIFICADO`) y vigencia desde/hasta. Orden: **el certificado** (exclusión = 0 o reducción con la alícuota del certificado) le gana a todo; después **el padrón** vigente; después **la manual**, solo si el cliente no figura en el padrón; si no hay ninguna, la **regla del régimen** (D6). La manual y el certificado se cargan en la ficha del cliente con `clientes:set`. | ✅ Aprobada |
| D3 | Padrón | Se importa el archivo que publica la jurisdicción (ARBA y AGIP). El archivo tiene millones de líneas: **el navegador lo lee y filtra** las líneas de los CUIT de los clientes del comercio, y sube solo esas en tandas. El servidor las asocia por CUIT y reemplaza las alícuotas del padrón para esa vigencia. Informa cuántos clientes encontró y cuáles **con CUIT no figuran**. | ✅ Aprobada |
| D4 | Impuestos internos | `Articulo.ImpuestoInternoTipo` (`PORCENTAJE` o `MONTO_FIJO` por unidad) e `ImpuestoInternoValor`, en la ficha del artículo con `productos:set`. El precio de venta **incluye** el impuesto interno, como incluye el IVA, y la factura lo **discrimina** (V3). Cada renglón guarda su impuesto interno (`DetalleComprobante.ImporteImpuestoInterno`) para que la Nota de Crédito lo devuelva exacto. Aplica solo a los artículos que lo tienen cargado, sea o no agente el comercio. | ✅ Aprobada |
| D5 | Cálculo | Una función pura, `calcularTributos()`, en `src/lib/fiscal/`. Recibe los renglones, el descuento, el tipo de comprobante, el cliente (condición IVA, provincia de entrega y alícuotas vigentes a la fecha) y los regímenes activos, y devuelve los tributos con base, alícuota e importe. La usan `crearVenta()`, el adelanto del POS (D7) y las notas (D9). **Base de cada régimen:** el total de la factura (renglones − descuento, con IVA e impuesto interno incluidos); si el régimen es `TOTAL_SIN_IVA_RI` y el cliente es RI, menos el IVA; si resta otras percepciones, menos las de los regímenes que **no** restan (se calculan primero; dos regímenes que restan no se restan entre sí). | ✅ Aprobada |
| D6 | Totales y a quién | Solo en **facturas A, B y C** y sus Notas de Crédito y de Débito. `Comprobante.ImporteTributos` = percepciones + impuestos internos. `Total` = renglones − descuento + **percepciones** (el impuesto interno ya está en el precio, D4). **Nunca** se percibe al **Consumidor Final** (art. 341 de ARBA) ni a un cliente **sin CUIT**. Un cliente **con CUIT que no figura en el padrón** paga según la regla del régimen: `ALICUOTA_DEFECTO` (8 % sugerido para ARBA, 6 % para AGIP) o `SIN_PERCEPCION`. | ✅ Aprobada |
| D7 | Adelanto en el POS | `POST /api/comprobantes/tributos` devuelve los tributos que llevaría la venta (renglones, descuento, tipo y cliente), con `ventas:set`. El POS lo pide al elegir el cliente, el tipo de comprobante o al cambiar el carrito, y muestra cada tributo y el total antes de cobrar. **Solo si el comercio es agente o algún artículo del carrito tiene impuesto interno.** **El backend recalcula siempre al guardar** y rechaza si las formas de pago no suman el total (la regla de hoy, E6). | ✅ Aprobada |
| D8 | ARCA | Se arma `Tributos` (código, descripción, base, alícuota, importe) y `ImpTrib` con su suma. El IVA se calcula sobre `Total − ImporteTributos` (E2), así `ImpNeto + ImpIVA + ImpTrib = ImpTotal`. En la C, `ImpNeto = Total − ImpTrib`. `FacturaElectronica.ImpTrib` guarda la suma. | ✅ Aprobada |
| D9 | Notas | La **Nota de Crédito por renglones** (la única que existe hoy, E5) devuelve el impuesto interno de los renglones que acredita y las percepciones **en proporción** a la base que acredita, en todos los regímenes. Una futura **NC por descuento o bonificación** (specs 11 y 13) devuelve la percepción solo en los regímenes con `DevuelvePorDescuento` (ARBA sí; AGIP no, Res. 296/2019). La **Nota de Débito** lleva percepciones sobre su importe con las mismas reglas que una factura y no lleva impuesto interno (no tiene artículos). Ambas informan sus tributos a ARCA. | ✅ Aprobada |
| D10 | Lo que se ve | **Ticket, PDF y detalle:** cada tributo en su línea, entre el IVA y el total ("Percepción IIBB ARBA 3 %: $3.630", "Impuestos internos: $1.200"). **Ventas netas:** sin las percepciones, que son plata del fisco; el impuesto interno queda, porque es parte del precio, como el IVA. | ✅ Aprobada |
| D11 | Opcional | `Configuracion.EsAgentePercepcion` (falso por defecto), en `/configuracion/fiscal` con `configuracion:set`. **Apagado:** no se calcula ninguna percepción, el POS no la muestra, la ficha del cliente no muestra la sección de percepciones y la sección de regímenes queda oculta; los regímenes y alícuotas cargados **se conservan** para cuando se vuelva a prender. Para **prenderlo** el comercio tiene que tener su localidad cargada (D12). Los impuestos internos no dependen de esta opción (D4). | ✅ Aprobada |
| D12 | Provincia de entrega | Un régimen de IIBB percibe solo si la operación es en su provincia (ARBA: entrega en PBA; AGIP: operación en CABA). La percepción de IVA no tiene provincia y aplica en todo el país. La provincia de la operación es la de la **localidad del cliente** (siempre existe, E11). Cuando la spec 10 sume la zona de reparto, la entrega puede tomar la provincia de la zona. | ✅ Aprobada |
| D13 | Datos que cambian por año | Los mínimos, las alícuotas para quien no figura en el padrón y los códigos de ARCA se guardan **en el régimen**, nunca como constantes del cálculo. Al dar de alta un régimen de ARBA o AGIP, el formulario **sugiere** los valores de [la guía](../../../docs/negocio/ingresos-brutos.md) (ARBA: base total, resta otras percepciones, mínimo $3.500, 8 % sin padrón, devuelve por descuento; AGIP: 6 % sin padrón, no devuelve por descuento), editables. Las sugerencias viven en un solo archivo con la norma y la fecha de cada valor. | ✅ Aprobada |

---

## 5. Diseño técnico

### 5.1 Modelo de datos

```prisma
enum TipoTributo {
  PERCEPCION_IIBB
  PERCEPCION_IVA
  IMPUESTO_INTERNO
  OTRO
}

enum BasePercepcion {
  TOTAL            // total de la factura, IVA incluido
  TOTAL_SIN_IVA_RI // total menos el IVA cuando el comprador es Responsable Inscripto
}

enum ReglaSinPadron {
  SIN_PERCEPCION
  ALICUOTA_DEFECTO
}

enum OrigenAlicuota {
  PADRON
  MANUAL
  CERTIFICADO // exclusión (0) o reducción; le gana al padrón (D2)
}

enum TipoImpuestoInterno {
  PORCENTAJE
  MONTO_FIJO
}

model Configuracion {
  // ...campos actuales
  /// El comercio es agente de percepción (SPEC-FISC-001 D11)
  EsAgentePercepcion Boolean @default(false)
}

/// Régimen en el que el comercio es agente de percepción (SPEC-FISC-001 D1)
model RegimenPercepcion {
  Id                     BigInt         @id @default(autoincrement())
  TenantId               BigInt
  Tipo                   TipoTributo    // PERCEPCION_IIBB | PERCEPCION_IVA
  Jurisdiccion           String         @db.VarChar(20)  // "ARBA", "AGIP", …
  ProvinciaId            BigInt?        // donde aplica (D12); vacío = todo el país (percepción de IVA)
  Descripcion            String         @db.VarChar(100) // "Percepción IIBB ARBA"
  CodigoTributoArca      Int            // tabla de tributos de ARCA (V9)
  Base                   BasePercepcion @default(TOTAL)
  RestaOtrasPercepciones Boolean        @default(false)
  MontoMinimo            Decimal        @default(0) @db.Decimal(18, 2) // sobre la base
  ReglaSinPadron         ReglaSinPadron @default(SIN_PERCEPCION)
  AlicuotaDefecto        Decimal?       @db.Decimal(7, 4)
  DevuelvePorDescuento   Boolean        @default(true)   // D9
  Activo                 Boolean        @default(true)
  EstaEliminado          Boolean        @default(false)
}

/// Alícuota de un cliente en un régimen (SPEC-FISC-001 D2)
model AlicuotaPercepcionCliente {
  Id               BigInt         @id @default(autoincrement())
  TenantId         BigInt
  RegimenId        BigInt
  PersonaClienteId BigInt
  Alicuota         Decimal        @db.Decimal(7, 4)  // 3.0000 = 3 %
  Origen           OrigenAlicuota
  VigenteDesde     DateTime       @db.Date
  VigenteHasta     DateTime?      @db.Date
  FechaCarga       DateTime       @default(now())

  @@index([TenantId, RegimenId, PersonaClienteId])
}

/// Tributo de un comprobante (SPEC-FISC-001; Sufrido lo usa SPEC-FISC-002)
model TributoComprobante {
  Id                BigInt      @id @default(autoincrement())
  TenantId          BigInt
  ComprobanteId     BigInt
  RegimenId         BigInt?
  Tipo              TipoTributo
  ProvinciaId       BigInt?     // provincia de una percepción sufrida de IIBB (SPEC-FISC-002)
  CodigoTributoArca Int?        // siempre en las practicadas (R13)
  Descripcion       String      @db.VarChar(100)
  BaseImponible     Decimal?    @db.Decimal(18, 2) // siempre en las practicadas (R13)
  Alicuota          Decimal?    @db.Decimal(7, 4)
  Importe           Decimal     @db.Decimal(18, 2)
  Sufrido           Boolean     @default(false)

  @@index([TenantId, ComprobanteId])
}

model Articulo {
  // ...campos actuales
  ImpuestoInternoTipo  TipoImpuestoInterno?
  ImpuestoInternoValor Decimal?             @db.Decimal(18, 4)
}

model DetalleComprobante {
  // ...campos actuales
  /// Impuesto interno incluido en el renglón (D4)
  ImporteImpuestoInterno Decimal @default(0) @db.Decimal(18, 2)
}

model Comprobante {
  // ...campos actuales
  /// Percepciones + impuestos internos (D6)
  ImporteTributos Decimal @default(0) @db.Decimal(18, 2)
}
```

Las relaciones con `Tenant`, `Comprobante`, `Persona_Cliente`, `Provincia` y `RegimenPercepcion` van como en el resto del esquema. La migración no toca datos: `EsAgentePercepcion` nace en falso y, sin regímenes ni impuestos internos, todo sigue igual.

### 5.2 Rutas

| Ruta | Métodos | Permiso | Para qué |
|---|---|---|---|
| `/api/configuracion/fiscal` (existente) | — | `configuracion:set` | Recibe y devuelve `EsAgentePercepcion` (D11). Rechaza prenderlo sin la localidad del comercio. |
| `/api/configuracion/fiscal/percepciones` | GET · POST · PATCH · DELETE | `configuracion:get` / `configuracion:set` | Regímenes del comercio (D1). `DELETE ?Id=` alterna la baja lógica. `GET ?sugerencia=ARBA` devuelve los valores sugeridos (D13). |
| `/api/configuracion/fiscal/percepciones/padron` | GET · POST | `configuracion:get` / `configuracion:set` | `GET ?regimenId=`: los CUIT de los clientes del comercio, para filtrar el archivo en el navegador, y la última importación. `POST { regimenId, vigenteDesde, vigenteHasta, filas: [{ cuit, alicuota }] }` en tandas: guarda las alícuotas del padrón (D3). |
| `/api/clientes/[id]/percepciones` | GET · PUT | `clientes:get` / `clientes:set` | Alícuotas del cliente por régimen: las del padrón (solo lectura), las manuales y los certificados. |
| `/api/comprobantes/tributos` | POST | `ventas:set` | El adelanto del POS (D7). No guarda nada. |
| `/api/productos` (existente) | — | `productos:set` | Recibe y devuelve el impuesto interno (D4). |
| `POST /api/comprobantes` (existente) | — | `ventas:set` | Calcula y guarda los tributos (D5, D6). Sin cambios de contrato: el total que se valida incluye las percepciones. |

Si `/api/configuracion/fiscal` no existe como ruta propia, el plan define dónde se guarda `EsAgentePercepcion` dentro de la configuración actual. Las rutas nuevas van a [docs/API.md](../../../docs/API.md) y a `permisos-rutas.test.ts`.

### 5.3 Reglas

1. **R1 — Un solo cálculo:** los tributos de una venta, del adelanto del POS y de las notas salen de `calcularTributos()`.
2. **R2 — El servidor decide:** el backend nunca toma tributos ni totales del body; los recalcula.
3. **R3 — Alícuota vigente a la fecha del comprobante:** certificado vigente; si no, padrón vigente; si no, manual vigente; si no, la regla del régimen (D2).
4. **R4 — A quién no:** nunca al Consumidor Final ni a un cliente sin CUIT, aunque el régimen tenga alícuota por defecto (D6).
5. **R5 — Monto mínimo:** si la base del régimen no llega a su mínimo, ese régimen no percibe.
6. **R6 — ARCA cuadra:** `ImpNeto + ImpIVA + ImpTrib + ImpOpEx + ImpTotConc = ImpTotal`, con cada importe redondeado a centavos (V5).
7. **R7 — Multi-tenant:** regímenes, alícuotas, padrón y tributos se leen y se guardan con el `tenantId` de la sesión. El padrón solo asocia CUIT de clientes del comercio.
8. **R8 — La venta sin tributos no cambia:** un comercio que no es agente y no tiene impuestos internos factura exactamente igual que hoy, con `ImpTrib = 0`.
9. **R9 — Lo emitido no cambia:** importar un padrón nuevo, cambiar un régimen o apagar la opción de agente no toca los comprobantes ya emitidos. Una NC usa los tributos guardados en su factura, no los regímenes de hoy.
10. **R10 — Agente apagado:** con `EsAgentePercepcion` en falso, `calcularTributos()` no devuelve percepciones, aunque haya regímenes activos (D11).
11. **R11 — Provincia:** un régimen con provincia solo percibe si la operación es en ella (D12).
12. **R12 — Sin números fiscales en el cálculo:** mínimos, alícuotas y códigos salen del régimen o de la alícuota del cliente; el código del cálculo no tiene montos ni porcentajes fijos (D13).
13. **R13 — Tributo practicado completo:** todo `TributoComprobante` con `Sufrido = false` guarda `CodigoTributoArca`, `BaseImponible` y su régimen (o el tipo `IMPUESTO_INTERNO`). Los opcionales son solo para las percepciones sufridas de la spec 5.
14. **R14 — Estimación para la calle (1.2.1, `CALLE-3`):** el monto a cobrar de un pedido que se entrega antes de facturarse (spec 19) incluye las percepciones que devuelve `calcularTributos()` con los datos del pedido y la fecha del día. Es una **estimación**: lo que vale es la factura que emite la caja, y si da distinto, la diferencia queda en la cuenta corriente del cliente. Mientras rija `FISC-3`, la estimación es cero.

### 5.4 Interfaz

- **`/configuracion/fiscal`:** interruptor **"Soy agente de percepción"**, con una línea de ayuda ("Prendelo solo si ARBA, AGIP u otra provincia te designó agente") y un link a la guía. Prendido, aparece la sección **"Percepciones"** con la lista de regímenes (alta y edición en modal, con los valores sugeridos al elegir ARBA o AGIP) y, por régimen, **"Importar padrón"**: elegir el archivo, la vigencia y ver el avance ("Leyendo… 2.300.000 líneas · 148 clientes encontrados · 12 con CUIT no figuran") y el resultado. Muestra la vigencia del último padrón importado y avisa si ya venció.
- **Ficha del artículo:** "Impuesto interno": tipo (porcentaje o monto fijo por unidad) y valor.
- **Ficha del cliente** (solo si el comercio es agente): sección "Percepciones" con la alícuota de cada régimen, su origen y su vigencia; carga manual y certificados. Si el cliente tiene CUIT y no figura en el padrón vigente, un aviso: "No figura en el padrón de ARBA: se le percibe el 8 %".
- **POS:** debajo del subtotal, una línea por tributo y el total con tributos, actualizados con el adelanto (D7).
- **Ticket, PDF A4 y detalle:** los tributos entre el IVA y el total (D10).

---

## 6. Criterios de aceptación

```gherkin
Feature: Percepciones e impuestos internos en la venta

  Scenario: Un comercio que no es agente factura igual
    Given un comercio con "Soy agente de percepción" apagado y sin impuestos internos
    When factura
    Then el comprobante y lo que recibe ARCA son iguales a los de hoy
    And el POS no muestra tributos

  Scenario: Apagar la opción conserva lo cargado
    Given un comercio agente con el régimen de ARBA y su padrón importado
    When apaga "Soy agente de percepción" y factura a "Kiosco Central"
    Then la factura no lleva percepción
    And al volver a prenderla, el régimen y las alícuotas siguen ahí

  Scenario: Prender la opción sin localidad
    Given un comercio sin localidad cargada
    When intenta prender "Soy agente de percepción"
    Then se rechaza con "Cargá la localidad del comercio antes de activar las percepciones"

  Scenario: Percepción de IIBB sobre el total
    Given el comercio es agente de IIBB de ARBA con base TOTAL
    And "Kiosco Central", de Quilmes, figura en el padrón vigente con 3 %
    When se le factura una Factura A de $100.000 de neto y $21.000 de IVA
    Then la factura suma una percepción de IIBB de $3.630 sobre $121.000
    And ARCA recibe Tributos con esa percepción e ImpTrib = 3630
    And la cuenta corriente del cliente se debita con $124.630

  Scenario: Base sin IVA para el comprador RI
    Given el régimen de ARBA con base TOTAL_SIN_IVA_RI
    And "Kiosco Central" es Responsable Inscripto con 3 %
    When se le factura $100.000 de neto y $21.000 de IVA
    Then la percepción es $3.000 sobre $100.000

  Scenario: Cliente con CUIT que no figura en el padrón
    Given el régimen de ARBA con alícuota por defecto 8 %
    And "Almacén Sur", de La Plata, tiene CUIT y no figura en el padrón vigente
    When se le factura $121.000
    Then la percepción es $9.680
    And su ficha muestra "No figura en el padrón de ARBA: se le percibe el 8 %"

  Scenario: Entrega en otra provincia
    Given el comercio es agente de ARBA
    And "Kiosco Rosario" tiene su localidad en Santa Fe y figura en el padrón con 3 %
    When se le factura
    Then la factura no lleva percepción de ARBA

  Scenario: El POS muestra la percepción antes de cobrar
    Given un cliente con 3 % en el padrón
    When el cajero lo elige y arma la venta
    Then ve "Percepción IIBB ARBA 3 %" y el total con la percepción antes de cobrar

  Scenario: El backend recalcula
    When el POS manda formas de pago que no suman el total con la percepción
    Then la venta se rechaza con el mensaje de formas de pago de hoy

  Scenario: Consumidor Final
    Given un régimen con alícuota por defecto para clientes fuera del padrón
    When se factura al Consumidor Final
    Then la factura no lleva percepción

  Scenario: Debajo del monto mínimo
    Given el régimen de ARBA con monto mínimo de $3.500
    When la base es $2.900
    Then ese régimen no percibe

  Scenario: Certificado de exclusión
    Given "Kiosco Central" en el padrón con 3 % y un certificado de exclusión vigente
    When se le factura
    Then la factura no lleva percepción de ese régimen

  Scenario: Certificado de reducción
    Given "Kiosco Central" en el padrón con 3 % y un certificado vigente con 1 %
    Then se le percibe el 1 %

  Scenario: Dos regímenes, uno resta al otro
    Given ARBA resta otras percepciones y la percepción de IVA no
    When una factura lleva las dos
    Then la de IVA se calcula primero y la base de ARBA es el total menos la percepción de IVA

  Scenario: Impuesto interno
    Given un artículo con impuesto interno del 20 % y precio de venta $1.200
    When se factura una unidad
    Then el renglón guarda su impuesto interno
    And la factura lo discrimina como tributo y el total sigue siendo $1.200

  Scenario: ARCA cuadra
    Given una Factura A con IVA 21 %, impuesto interno y percepción
    Then ImpNeto + ImpIVA + ImpTrib = ImpTotal
    And el IVA se calcula sin los tributos

  Scenario: Nota de Crédito parcial
    Given una factura con percepción de $3.630 sobre $121.000 de base
    When se acreditan renglones por $30.250 de base
    Then la Nota de Crédito devuelve $907,50 de percepción
    And devuelve el impuesto interno de los renglones que acredita

  Scenario: Importar el padrón
    Given 200 clientes, 160 con CUIT, 148 de ellos en el archivo de ARBA del mes
    When el administrador importa el archivo
    Then el navegador sube solo esas 148 filas
    And quedan 148 alícuotas con origen PADRON y la vigencia del archivo
    And informa que 12 clientes con CUIT no figuran

  Scenario: Ventas netas sin percepciones
    Given una factura de $124.630 con $3.630 de percepción
    Then las ventas netas suman $121.000
```

---

## 7. Estrategia de tests

| Nivel | Qué cubre |
|---|---|
| Unitario (`tributos.test.ts`) | `calcularTributos()`: agente apagado (R10); padrón, manual, certificado y regla sin padrón (R3); R4, R5 y R11; base `TOTAL` y `TOTAL_SIN_IVA_RI` con cliente RI y no RI; resta de otras percepciones con dos regímenes; impuesto interno porcentaje y monto fijo; descuento; redondeo; Factura A, B y C. |
| Unitario (`padron.test.ts`) | Lectura del formato de ARBA (campos separados por `;`, coma decimal) y de AGIP con líneas reales de ejemplo, filtro por CUIT, líneas mal formadas. |
| Unitario (`facturacion.service.test.ts`, se amplía) | `Tributos`, `ImpTrib` e IVA sin tributos (D8, R6), también en la C; sin tributos, igual que hoy (R8). |
| Unitario (`notaCredito.test.ts`, se amplía) | D9: proporción de percepciones e impuesto interno por renglón, con los tributos guardados de la factura (R9). |
| Unitario (`crearVenta.test.ts`, se amplía) | Guarda los tributos y el total; recalcula (R2). |
| API | Opción de agente (y rechazo sin localidad), regímenes y sugerencias, padrón (tandas, CUIT de otro comercio ignorado), alícuotas del cliente, adelanto del POS; permisos y multi-tenant. Se suman a `permisos-rutas.test.ts`. |
| Analíticas (`ventas.test.ts`, se amplía) | Ventas netas sin percepciones (D10). |
| Componente | Interruptor de agente, sección de percepciones, importación con avance, ficha del artículo y del cliente (con el aviso de fuera de padrón), tributos en el POS, el ticket y el PDF. |
| Homologación | Una Factura A y una B con percepción e impuesto interno, y una Nota de Crédito parcial, autorizadas en homologación de ARCA. |
| E2E | Fase 8 Ventas. Toca el schema, la venta y las ventas netas: corresponde la suite completa al cerrar. |

---

## 8. Comandos

```
pnpm test
npx vitest run src/lib/fiscal src/lib/services src/lib/comprobantes src/lib/ventas src/lib/analiticas src/app/api/configuracion src/app/api/comprobantes
npx tsc --noEmit
npx eslint src --quiet
pnpm prisma:migrate        # agente, regímenes, alícuotas, tributos e impuesto interno (la aplica el líder)
```

---

## 9. Estructura

| Archivo | Qué |
|---|---|
| `prisma/schema.prisma` + migración `…_percepciones` | §5.1. |
| `src/lib/fiscal/tributos.ts` (nuevo) | `calcularTributos()` (D5). |
| `src/lib/fiscal/padron.ts` (nuevo) | Lectura de los formatos de ARBA y AGIP; la usa el navegador. |
| `src/lib/fiscal/alicuotas.ts` (nuevo) | Alícuota vigente por cliente y régimen (R3). |
| `src/lib/fiscal/sugerencias.ts` (nuevo) | Valores sugeridos de ARBA y AGIP con su norma y fecha (D13). |
| `src/lib/validations/percepciones.schema.ts` (nuevo) | Zod de regímenes, padrón y alícuotas. |
| `src/app/api/configuracion/fiscal/percepciones/**`, `api/clientes/[id]/percepciones`, `api/comprobantes/tributos` (nuevos) | §5.2. |
| `src/lib/ventas/crearVenta.ts`, `src/lib/services/comprobantes.ts` | Guardan tributos, `ImporteTributos` e impuesto interno por renglón. |
| `src/lib/services/facturacion.service.ts` | D8. |
| `src/lib/comprobantes/notaCredito.ts`, `api/comprobantes/nota-credito`, `api/comprobantes/nota-debito` | D9. |
| `src/lib/comprobantes/representacion.ts`, `TicketImpresion.tsx`, `src/lib/comprobantes/pdf/FacturaA4.tsx`, `ComprobanteDetalleScreen.tsx` | D10. |
| `src/lib/analiticas/ventas.ts` | Ventas netas sin percepciones. |
| `configuracion/fiscal/page.tsx`, ficha del artículo, `ClienteForm.tsx`, `VentaFooter.tsx` | Interfaz. |
| `docs/negocio/ingresos-brutos.md` | Se actualiza si el contador corrige un dato. |

---

## 10. Estilo de código

El de [AGENTS.md](../../../AGENTS.md). Importes `Decimal(18, 2)` y alícuotas `Decimal(7, 4)`, convertidos con `Number()` antes de calcular; redondeo a centavos con la misma función que usa la facturación. `calcularTributos()` y la lectura del padrón son funciones puras, sin base. Fechas de vigencia en hora Argentina.

---

## 11. Límites

- **Siempre:** las respuestas del contador (V1 a V10) en la spec antes del plan; la prueba en homologación antes de cerrar; tests de que un comercio que no es agente factura igual (R8, R10); la suite completa de E2E al cerrar.
- **Preguntar antes:** cualquier regla fiscal que no esté en la spec o en las respuestas del contador; una jurisdicción nueva con padrón; mandar a ARCA un tributo con un código que no se probó en homologación.
- **Nunca:** tomar tributos o totales del body; percibir al Consumidor Final o sin CUIT; percibir con la opción de agente apagada; escribir montos o alícuotas fiscales en el código del cálculo; subir el padrón completo al servidor; modificar comprobantes emitidos.

---

## 12. Preguntas

### 12.1 Decididas con el usuario (04/12/2026)

| # | Pregunta | Decisión |
|---|---|---|
| Q1 | ¿El precio de venta de un artículo con impuesto interno lo incluye, o el impuesto se suma aparte? | **Lo incluye**, como el IVA: el precio de lista es el final y la factura lo discrimina (D4). Así el POS, las listas de precios y la góndola no cambian. El contador confirma cómo se calcula (V3). |
| Q2 | ¿Qué padrones se importan en el primer lanzamiento? | **ARBA (Buenos Aires) y AGIP (CABA)**. Para otras jurisdicciones, las alícuotas se cargan a mano hasta que haga falta su padrón. |
| Q3 | El padrón de ARBA tiene millones de líneas y Vercel acepta como mucho 4,5 MB por pedido. ¿Cómo se importa? | **Se filtra en el navegador** y se suben solo las líneas de los clientes del comercio, en tandas (D3). El archivo completo nunca sale de la computadora del usuario. |
| Q4 | ¿Las ventas netas incluyen los tributos? | **Las percepciones no**: son plata del fisco. **El impuesto interno sí**, porque está dentro del precio, como el IVA (D10). |
| Q5 | ¿Entra la percepción de **IVA** o solo la de IIBB? | **Entra**, con el mismo mecanismo, con **alícuota manual** (sin padrón). |
| Q6 | ¿Cómo sabe el POS la percepción antes de cobrar? | **Con el adelanto** `POST /api/comprobantes/tributos` (D7), que usa el mismo cálculo que la venta. |
| Q7 | ¿El comercio puede elegir no trabajar con percepciones? | **Sí**: "Soy agente de percepción", apagada por defecto (D11). El IVA no se apaga: lo define la condición del comercio (E10). |

### 12.2 Para validar con el contador (antes del plan)

Lo que dice la norma está en la §10 de [la guía de Ingresos Brutos](../../../docs/negocio/ingresos-brutos.md).

| # | Qué hay que confirmar | Lo que toma esta spec |
|---|---|---|
| V1 | Base en ARBA: ¿qué alternativa del art. 342 usa el comercio (total, o total sin el IVA del comprador RI)? ¿Resta las otras percepciones? Base en AGIP. | Configurable por régimen (D1, D5). Sugerido en ARBA: total y resta otras percepciones. AGIP: a confirmar (V10). |
| V2 | ¿El monotributista del régimen simplificado sufre percepción de ARBA? | Se percibe según el padrón: si ARBA lo publica con alícuota, se le aplica. |
| V3 | Impuestos internos: base de cálculo (precio neto de venta; tasa nominal o efectiva), si integran la base del IVA y cómo se discriminan en la factura. | Se calcula sobre el neto del renglón, no integra la base del IVA y se informa como tributo. |
| V4 | Monto mínimo vigente de cada régimen. | Sobre la base, por comprobante. ARBA: $3.500 (RN 18/2023). |
| V5 | Redondeo de cada tributo. | A centavos, por tributo. |
| V6 | NC por devolución de mercadería: ¿se devuelve la percepción en ARBA y en AGIP? ¿La Nota de Débito por recargo financiero lleva percepción? | La NC por renglones devuelve en proporción en los dos; la ND percibe como una factura (D9). |
| V7 | Certificados de exclusión y de reducción: ¿cómo los presenta el cliente y qué vigencia tienen? | Ganan sobre el padrón, con la vigencia que se cargue (D2). |
| V8 | Ley 27.743: ¿el ticket a consumidor final tiene que informar el impuesto interno como "otros impuestos nacionales indirectos"? | Se resuelve junto con el punto del IVA contenido que ya está en el ROADMAP. |
| V9 | Códigos de la tabla de tributos de ARCA (percepción de IIBB, de IVA, impuestos internos). | Habituales 7, 6 y 4; se toman de `FEParamGetTiposTributos` y se prueban en homologación. |
| V10 | AGIP: monto mínimo vigente, base (¿con o sin IVA?), alícuota vigente para quien no figura en el padrón y formato del padrón. | Sugerido 6 % sin padrón (Res. 352/2022) y sin devolución en NC por descuento (Res. 296/2019); el resto, configurable. |
