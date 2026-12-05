# 🧾 Ingresos Brutos en Argentina — guía para entenderlo y para PuntoX

> **Para quién:** el dueño del producto y el equipo que va a escribir y programar las specs de percepciones ([SPEC-FISC-001](../../Specs/portal-proveedores/percepciones-venta/spec.md) y SPEC-FISC-002). No es asesoramiento contable: es una base para entender el impuesto y para llevarle preguntas concretas al contador.

| Metadato | Detalle |
|---|---|
| **Fecha de la investigación** | 04/12/2026 |
| **Profundidad** | ARBA (Buenos Aires) leída en la norma vigente (DN B 1/2004, arts. 318–347). AGIP (CABA) y el resto, por fuentes secundarias: lo marcado **⚠️ a confirmar** no se pudo leer en la norma. |
| **Vigencia** | Los montos (umbrales, mínimos) y las alícuotas cambian **todos los años**. Cada dato lleva su norma y su fecha; antes de programar, se vuelve a verificar. |

---

## 1. Qué es, en una página

**Ingresos Brutos (IIBB)** es un impuesto **provincial**: lo cobra cada provincia y la Ciudad de Buenos Aires, cada una con su propio organismo, su **Código Fiscal** (las reglas) y su **ley impositiva o tarifaria** de cada año (las alícuotas).

- **Qué grava:** el ejercicio habitual de una actividad con fines de lucro (vender, prestar servicios, alquilar) dentro de la provincia.
- **Sobre qué se paga:** sobre los **ingresos brutos** del período, es decir, lo que se facturó, **no la ganancia**. Por eso pesa aunque el negocio pierda plata.
- **Cuánto:** una **alícuota según la actividad** (cada actividad tiene un código, el NAIIB en PBA) y la provincia. Para el comercio suele andar entre el 3 % y el 5 %, con reducciones para los que facturan poco y recargos para los que facturan mucho. ⚠️ Es un rango orientativo: la cifra exacta está en la ley impositiva de cada año (en PBA, la Ley 15.558 para 2026).
- **Qué no entra en la base del propio impuesto:** el IVA que factura un Responsable Inscripto y las percepciones que cobró por cuenta del fisco. No son ingresos del comercio.
- **Cómo se paga:** **anticipos mensuales** con su declaración jurada, más una declaración anual (según la provincia y el régimen).

### Quién lo cobra

| Jurisdicción | Organismo |
|---|---|
| Provincia de Buenos Aires | **ARBA** (Agencia de Recaudación de la Provincia de Buenos Aires) |
| Ciudad de Buenos Aires | **AGIP** (Administración Gubernamental de Ingresos Públicos) |
| Santa Fe | **API** (Administración Provincial de Impuestos) |
| Córdoba | **Rentas Córdoba** |
| Varias provincias a la vez | **COMARB** (Comisión Arbitral del Convenio Multilateral): coordina, no cobra |

---

## 2. Los tres regímenes de un contribuyente

Un comercio está en **uno** de estos tres, según dónde trabaja y cuánto factura:

| Régimen | Para quién | Cómo paga |
|---|---|---|
| **Régimen simplificado** | Pequeños contribuyentes, en general los **monotributistas** | Una **cuota fija** según la categoría. En varias provincias (por ejemplo PBA y CABA) es el **monotributo unificado**: el IIBB va en el mismo pago mensual del monotributo nacional, sin declaraciones juradas propias. |
| **Contribuyente local** | Quien trabaja en **una sola** jurisdicción y no está en el simplificado | Anticipo mensual con declaración jurada en el sistema de esa provincia (en CABA, e-SICOL). |
| **Convenio Multilateral (CM)** | Quien trabaja en **dos o más** jurisdicciones (por ejemplo, una distribuidora de PBA que entrega en CABA) | Una sola declaración mensual en **SIFERE WEB** (en el sitio de ARCA) que reparte la base entre provincias con un **coeficiente unificado**. |

### El coeficiente del Convenio Multilateral

Evita que dos provincias cobren sobre la misma venta. Se calcula una vez por año, con los datos del año anterior, y se declara en el formulario **CM05**:

- **50 %** según dónde se obtuvieron los **ingresos** (a qué provincia fue cada venta).
- **50 %** según dónde se hicieron los **gastos** (sueldos, alquileres, fletes…).
- Se expresa en diezmilésimos: por ejemplo, PBA 0,7250 y CABA 0,2750.

Cada mes, la base total se multiplica por el coeficiente de cada provincia y a eso se le aplica la alícuota de esa provincia.

---

## 3. Cómo cobran las provincias por adelantado: los regímenes de recaudación

Las provincias no esperan a que el contribuyente declare: obligan a otros a **cobrarle por adelantado**. Lo cobrado no es un impuesto extra: es un **pago a cuenta** que el contribuyente después **resta** de su anticipo. Si le cobraron de más, le queda **saldo a favor**, que es uno de los problemas más comunes del impuesto.

| Mecanismo | Quién cobra | Cuándo | Ejemplo |
|---|---|---|---|
| **Percepción** | El **vendedor** (agente de percepción) | Al **vender**: la suma en la factura, encima del precio | La distribuidora factura $121.000 + $1.210 de percepción de IIBB |
| **Retención** | El **comprador** (agente de retención) | Al **pagar**: descuenta una parte del pago | Una cadena le paga a su proveedor $121.000 − $1.210 retenidos |
| **SIRCREB** | Los **bancos** | Al **acreditar** dinero en una cuenta bancaria | Le acreditan una transferencia y el banco retiene un %. |
| **SIRTAC** | Las procesadoras de **tarjetas** | Al **liquidar** las ventas con tarjeta | La liquidación de Visa llega con una retención de IIBB |
| **SIRCUPA** | Las **billeteras virtuales** (cuentas de pago) | Al **acreditar** en la billetera | Mercado Pago retiene IIBB sobre los cobros |
| **SIRPEI** | La **Aduana** | Al **importar** | Percepción en el despacho de importación |

SIRCREB, SIRTAC, SIRCUPA y SIRPEI son sistemas de la **COMARB**: el porcentaje sale de un padrón por CUIT que arma cada provincia. **SIRCAR** es el sistema donde los agentes de Convenio Multilateral declaran lo que percibieron o retuvieron. SIFERE WEB **trae solas** las deducciones de SIRCREB, SIRCUPA, SIRPEI, SIRCAR y SIRTAC para que el contribuyente las reste.

> **Para una tienda que usa PuntoX:** aunque nunca sea agente, **sí sufre** percepciones (de sus proveedores grandes) y retenciones bancarias o de billeteras. Todo eso lo resta en su anticipo. Por eso la spec 5 (percepciones sufridas en las compras) le sirve a casi todos los comercios.

---

## 4. Agentes de percepción: quién tiene que percibir

No elige el comercio: lo **designa** la provincia (por nómina o por superar un monto de facturación). Quien queda alcanzado se inscribe como agente y, desde ese momento, está obligado a percibir. Si no percibe, responde él por el impuesto que no cobró.

### ARBA — montos para 2026

El art. 320 de la DN B 1/2004 fija los montos y la **RN 7/2026** los actualizó para 2026, tomando los ingresos de **2025**:

| Caso | Hasta 2025 (RN 9/2023) | **2026 (RN 7/2026)** |
|---|---|---|
| General | $500 millones | **$7.800 millones** |
| Combustibles | $750 millones | **$11.700 millones** |
| Actividades específicas (solo **percepción** en la venta de muebles, entre ellas las mayoristas con códigos 469090, 463199, 463111, 463112, 463180…) | $250 millones | **$3.900 millones** |
| Cadena cárnica | sin monto | sin monto |

- Inscripción hasta el último día hábil de **enero** y actuación desde **marzo** (art. 331).
- Según la prensa, quien quede por debajo queda excluido hasta el 28/02/2028. ⚠️ A confirmar en la norma.
- **No son agentes** quienes facturan todo a consumidores finales (art. 338 bis). Un almacén o un kiosco que vende al público no es agente.

> **Consecuencia importante:** con los montos de 2026, una distribuidora mayorista de PBA es agente de percepción solo si facturó más de **$3.900 millones** en 2025. Muchas distribuidoras chicas y medianas **no lo son**. Las que sí, no pueden operar sin percibir.

### AGIP — CABA

- El régimen general es la **Res. 939/AGIP/2013** y sus modificatorias (Res. 364/2016, Res. 352/2022, entre otras). ⚠️ No se pudo leer el texto vigente: los montos para ser agente quedan **a confirmar**.

---

## 5. Cómo se calcula una percepción (ARBA, norma vigente)

### 5.1 A quién se le percibe

- **Sí:** a los **compradores** (art. 321) que tienen establecimiento o actividad en PBA, cuando la operación se hace en la provincia.
- **No** (arts. 322, 339–341):
  - el Estado, los exentos y quienes presentan un **certificado de exclusión** total. Con un certificado de reducción **parcial**, se aplica la alícuota del certificado;
  - quien opera **íntegramente fuera** de PBA, o las operaciones hechas fuera de PBA;
  - quien está en **Convenio Multilateral con coeficiente de PBA menor a 0,1000**;
  - las actividades agropecuarias;
  - las compras de **bienes de uso**, si se deja constancia en la factura;
  - los **consumidores finales**: quien compra para uso privado. Se presume por la magnitud de la compra (art. 341).

### 5.2 Sobre qué base (art. 342)

La base es el **monto total de la factura**, IVA incluido. Hay dos alternativas para restar conceptos:

1. Restar las **otras percepciones** que lleva la misma factura.
2. Restar el **IVA**, solo si el comprador es **Responsable Inscripto**; ciertos **impuestos internos** (bebidas vendidas a fabricantes); y las otras percepciones.

⚠️ El vendedor (o su contador) elige la alternativa: es una configuración del comercio, no una regla fija.

### 5.3 Monto mínimo (art. 343)

No se percibe si la **base** es menor a **$3.500** (RN 18/2023). La venta directa no tiene mínimo.

### 5.4 Alícuota: el padrón por sujeto (art. 344)

ARBA publica todos los meses un **padrón** con la alícuota de cada CUIT. Lo publica al menos 7 días hábiles antes de que rija, y vale desde el día 1 del mes siguiente. El agente lo descarga con su CUIT y su CIT, o consulta en lote.

Las alícuotas van en **26 grupos**:

| Grupo | % | Grupo | % | Grupo | % | Grupo | % |
|---|---|---|---|---|---|---|---|
| A | 0 | H | 0,50 | O | 1,30 | V | 3,50 |
| B | 0,01 | I | 0,70 | P | 1,50 | W | 4 |
| C | 0,05 | J | 0,80 | Q | 1,60 | X | 5 |
| D | 0,10 | K | 0,90 | R | 1,75 | Y | 6 |
| E | 0,20 | L | 1 | S | 2 | Z | 8 |
| F | 0,30 | M | 1,10 | T | 2,50 | | |
| G | 0,40 | N | 1,20 | U | 3 | | |

Casos especiales:

| Situación | Alícuota |
|---|---|
| El comprador **no figura** en el padrón y la entrega es en PBA | **8 %** |
| No se pudo consultar el padrón (página caída) | 3 % |
| Venta directa | 3 % |

> El 8 % es **a propósito**: castiga al comprador que no está inscripto. Un cliente que no figura le cuesta caro al comercio (le sube el total 8 %). Por eso conviene que el sistema avise cuando un cliente con CUIT no está en el padrón.

### 5.5 Formato del padrón de ARBA

El archivo `PadronRGSPerMMAAAA.txt` viene dentro de `PadronRGSMMAAAA.zip`, con una línea por CUIT y los campos separados por `;`:

| Campo | Ejemplo / valores |
|---|---|
| Régimen | `P` percepción / `R` retención |
| Fecha de publicación | `DDMMAAAA` |
| Vigencia desde / hasta | `DDMMAAAA` |
| CUIT | 11 dígitos |
| Tipo de contribuyente | `C` Convenio Multilateral / `D` directo (local) |
| Marca de alta o baja | `S` / `N` |
| Marca de cambio de alícuota | `S` / `N` |
| Alícuota | `9,99` (coma decimal) |
| Grupo | 2 caracteres |

Tiene millones de líneas: por eso la spec 4 propone filtrarlo en el navegador y subir solo los CUIT de los clientes del comercio.

### 5.6 Cuándo se percibe y cuándo se paga al fisco

- **Momento (art. 326):** la percepción va en la factura, pero se considera percibida **al cobrar**. Si el cliente paga en partes, la percepción entera se imputa al **primer** cobro. Con la opción del art. 346, el agente puede ingresar por lo **devengado** (al facturar), sin esperar el cobro.
- **Ingreso (art. 327, RN 51/2020):** lo percibido en el mes se deposita en **un único pago el mes siguiente**, según el calendario de ARBA, con declaración jurada **aunque no haya habido operaciones**.
- **Notas de crédito:** en la declaración jurada del agente, la NC se informa con **importe negativo** (tipo de comprobante "C"), o sea que en ARBA la percepción de una venta anulada se revierte.

### 5.7 Para el que la sufre (arts. 328–330)

Para el comprador, la percepción es **impuesto ya pagado**: la resta en el anticipo del mes en que la sufrió (o del anterior). Si le sobra, el saldo a favor pasa a los meses siguientes. Si es de Convenio Multilateral, SIFERE la trae desde SIRCAR.

---

## 6. CABA (AGIP), lo que se sabe

| Tema | Dato | Fuente / estado |
|---|---|---|
| Alícuota | Sale del **Padrón de Regímenes Generales**, de 0 % a 6 % según el riesgo fiscal del sujeto | Res. 939/2013 mod. por Res. 364/2016 (fuente secundaria) |
| No figura en el padrón y no acredita inscripción | **6 %** si la operación es en CABA | Res. 352/AGIP/2022 ⚠️ a confirmar que siga vigente |
| Matriz de riesgo fiscal | Niveles 0 a 4; nivel 2 → 5 %, niveles 3 y 4 → 6 % | Artículo de 2022 ⚠️ |
| Régimen simplificado | **No** se le percibe | Artículo de 2022 ⚠️ |
| Monto mínimo | Las fuentes no coinciden ($500, $3.000, $200/$300) | ⚠️ **a confirmar** |
| Base (¿con o sin IVA?) | No encontrado | ⚠️ **a confirmar** |
| Notas de crédito | **No** se devuelve la percepción por NC de **bonificaciones o descuentos**, ni por una alícuota aplicada de más | Res. 296/AGIP/2019 |
| Declaración del agente | Aplicativo **e-ARCIBA** | Res. 745/2014 |
| Formato del padrón | Hay un "Diseño de registro del Padrón Unificado" de AGIP sin leer | ⚠️ a leer |

Otro dato de CABA: la Ley 6948/2026 sube de $364 millones a $391,128 millones el tope de facturación para las alícuotas reducidas del comercio. Es el impuesto propio del comercio, no la percepción.

---

## 7. Otras provincias (solo como referencia)

- **Santa Fe:** régimen simplificado (Ley 13.617). Alícuota del 2,5 % para comercio y hotelería con ingresos anuales de hasta $180 millones.
- **Resto:** cada provincia tiene su régimen de percepción, su padrón (o no) y sus montos. La spec 4 propone cargar las alícuotas **a mano** fuera de ARBA y AGIP, hasta que haga falta un padrón.

---

## 8. Cómo va una percepción en la factura electrónica (ARCA, WSFEv1)

ARCA no cobra el IIBB, pero la factura electrónica **tiene que mostrarlo**:

- **`Tributos`:** un renglón por tributo, con `Id` (tipo de tributo), `Desc`, `BaseImp`, `Alic` e `Importe`.
- **`ImpTrib`:** la suma de los tributos.
- **`ImpTotal`** = `ImpTotConc` + `ImpNeto` + `ImpOpEx` + `ImpIVA` + **`ImpTrib`**.

Los códigos de `Id` salen del método `FEParamGetTiposTributos`. Los habituales son 1 (impuestos nacionales), 2 (provinciales), 3 (municipales), 4 (impuestos internos), 6 (percepción de IVA), 7 (percepción de IIBB), 13 (percepción de IVA a no categorizado) y 99 (otros). ⚠️ Se confirman consultando el método en homologación.

**Hoy PuntoX manda siempre `ImpTrib = 0`** (`facturacion.service.ts`). Es lo que cambia la spec 4.

---

## 9. Un ejemplo completo

Una distribuidora de PBA, **agente** de percepción de ARBA, le vende a un almacén **Responsable Inscripto** que figura en el padrón en el grupo **L (1 %)**, con entrega en PBA:

| Concepto | Base = total (alternativa 1) | Base sin IVA (alternativa 2) |
|---|---|---|
| Neto gravado | $100.000 | $100.000 |
| IVA 21 % | $21.000 | $21.000 |
| Base de la percepción | $121.000 | $100.000 |
| Percepción IIBB ARBA 1 % | **$1.210** | **$1.000** |
| **Total de la factura** | **$122.210** | **$122.000** |

En ARCA, con la alternativa 1: `ImpNeto` 100.000 · `ImpIVA` 21.000 · `ImpTrib` 1.210 · `ImpTotal` 122.210 · `Tributos` = [{ `Id` 7, `Desc` "Percepción IIBB ARBA", `BaseImp` 121.000, `Alic` 1, `Importe` 1.210 }].

Variantes de la misma venta:

| Caso | Percepción |
|---|---|
| Comprador **no figura** en el padrón | 8 % × $121.000 = **$9.680** |
| Comprador **consumidor final** (compra para uso privado) | **No** se percibe |
| Comprador en **Convenio Multilateral** con coeficiente de PBA 0,05 | **No** se percibe |
| Venta de $2.900 de base | **No** se percibe (menos de $3.500) |

Para la distribuidora, los $1.210 **no son venta**: los deposita a ARBA el mes siguiente. Para el almacén, son **impuesto pagado**: los resta de su anticipo de IIBB.

---

## 10. Qué implica para PuntoX y la spec 4

### 10.1 Supuestos de la §12.2 de SPEC-FISC-001 frente a lo investigado

El usuario **aprobó** estas propuestas el 04/12/2026: están en SPEC-FISC-001 v1.1.0 (D1, D2, D5, D6, D9, D11, D12 y D13). Siguen necesitando la validación del contador antes del plan.

| # | Supuesto de la spec | Lo que dice la norma | Propuesta |
|---|---|---|---|
| **V1** Base | Neto sin IVA, después del descuento, sin impuesto interno | **Contradice.** ARBA: total de la factura, con la opción de restar el IVA (si el comprador es RI), ciertos impuestos internos y otras percepciones. AGIP: ⚠️ sin datos. | La base pasa a ser una **configuración del régimen**: "total" o "total menos IVA del comprador RI", y si resta otras percepciones. Siempre después del descuento (es el importe facturado). |
| **V2** A quién | Monotributistas del padrón sí; consumidor final y sin CUIT, nunca | **Confirma** lo del consumidor final (art. 341). **Contradice** en parte: un comprador con CUIT que no figura en el padrón paga el **8 %** en ARBA y el **6 %** en AGIP. | Usar la `ReglaSinPadron` que ya tiene el modelo, con 8 % (ARBA) y 6 % (AGIP) por defecto, y un aviso en la ficha del cliente con CUIT que no figura. |
| **V3** Impuestos internos | Sobre el neto del renglón, sin integrar la base del IVA | No investigado (es un impuesto nacional, otra norma). | Sigue para el contador. |
| **V4** Mínimo | Sobre la base, por comprobante | **Confirma** en ARBA: $3.500 sobre la base. AGIP: ⚠️ monto a confirmar. | Mínimo configurable por régimen; ARBA, $3.500. |
| **V5** Redondeo | A centavos, por tributo | No encontrado. | Se mantiene. |
| **V6** NC y ND | Proporción en las dos | **ARBA lo confirma** (la NC resta en la declaración). **AGIP lo contradice** en parte: no se devuelve en las NC por bonificación o descuento. | Indicador por régimen: "devuelve en NC por descuento" (ARBA sí, AGIP no). |
| **V7** Certificado | Manda el padrón; la exclusión con certificado tiene que ganarle | **Confirma** (art. 322): exclusión total = 0; reducción parcial = alícuota del certificado. | Exclusión por cliente con fecha de vigencia, que gana sobre el padrón. |
| **V8** Ley 27.743 | — | No investigado. | Sigue para el contador. |
| **V9** Códigos ARCA | Se toman de `FEParamGetTiposTributos` | Habituales: 7 IIBB, 6 IVA, 4 internos. | Se mantiene; se prueban en homologación. |

### 10.2 Temas que la spec 4 hoy no contempla

1. **Lugar de entrega.** ARBA percibe si la entrega es en PBA y AGIP si la operación es en CABA. El sistema tiene que saber dónde se entrega cada venta: la dirección del cliente, o la zona de reparto de la spec 10.
2. **Convenio Multilateral con coeficiente menor a 0,1000.** El padrón dice si el comprador es de Convenio (`C`), pero no su coeficiente. Lo acredita el cliente. Encaja como una exclusión por cliente (V7).
3. **Bienes de uso.** Se excluyen si la factura lo dice. Es poco común en una distribuidora; se puede dejar para después.
4. **Percibido o devengado.** En ARBA, la percepción se considera cobrada con el **primer cobro**, salvo que el agente haya optado por lo devengado. Lo usa el **reporte de percepciones practicadas** (spec 5), no el cálculo de la factura.
5. **Quién es agente de verdad.** Con los montos de 2026, muchas distribuidoras no son agentes en PBA. La funcionalidad tiene que poder **apagarse** (sin regímenes activos, la venta es igual que hoy). Ya lo prevé la spec: no hay percepción sin un régimen configurado.
6. **Los datos cambian por año.** Los mínimos, las alícuotas fijas (8 %, 6 %, 3 %) y los padrones se cargan como **configuración**, nunca escritos en el código.

### 10.3 Para llevarle al contador

1. ¿Qué alternativa de base del art. 342 usa (o usaría) el comercio en ARBA?
2. En AGIP: base (¿con o sin IVA?), monto mínimo vigente y alícuota para quien no figura en el padrón.
3. ¿El monotributista del régimen simplificado sufre percepción en ARBA? (En AGIP no.)
4. En la NC por devolución de mercadería, ¿se revierte la percepción en los dos fiscos? ¿Y en la NC por descuento en ARBA?
5. V3, V5 y V8 de la spec.

---

## 11. Glosario

| Término | Qué es |
|---|---|
| **Agente de percepción** | Vendedor obligado a cobrar el impuesto por adelantado en su factura |
| **Agente de retención** | Comprador obligado a descontar el impuesto del pago |
| **Anticipo** | Pago mensual a cuenta del impuesto del año |
| **CIT** | Clave de Identificación Tributaria de ARBA, para entrar a sus servicios |
| **CM05** | Declaración jurada anual del Convenio Multilateral, con el coeficiente |
| **Coeficiente unificado** | Proporción de la base que corresponde a cada provincia en el Convenio |
| **COMARB** | Comisión Arbitral del Convenio Multilateral |
| **Padrón** | Lista mensual de CUIT con su alícuota de percepción o retención |
| **NAIIB** | Nomenclador de actividades de IIBB de PBA |
| **Saldo a favor** | Lo percibido o retenido de más, que se resta en los meses siguientes |
| **SIFERE WEB** | Sistema de declaración mensual del Convenio Multilateral |
| **SIRCAR** | Sistema donde los agentes del Convenio declaran lo que percibieron o retuvieron |
| **SIRCREB / SIRTAC / SIRCUPA / SIRPEI** | Retenciones y percepciones en bancos, tarjetas, billeteras y Aduana |

---

## 12. Fuentes (consultadas el 04/12/2026)

**ARBA**

- DN B 1/2004 vigente, compilación de ARBA (arts. 318–347): https://web.arba.gov.ar/sites/default/files/2023-08/DN%20B%201-2004%20vigente.pdf
- Montos 2026 (RN 7/2026):
  - https://blog.aconpy.com/2026/01/30/arba-montos-para-ser-agentes-de-recaudacion-en-2026-rn-7-26/
  - https://www.ambito.com/economia/arba-actualizo-un-179-el-piso-actuar-como-agentes-recaudacion-y-reduce-la-cantidad-empresas-alcanzadas-n6240476
  - https://estudiobrady.com/arba-nuevos-montos-para-ser-agente-de-recaudacion-en-2026/
- Diseño del padrón por sujeto: https://www.arba.gov.ar/archivos/Publicaciones/regimen%20de%20rec%20x%20sujeto_nuevo%20dise%C3%B1o%20padr%C3%B3n.pdf
- Diseño de registro de la declaración del agente: https://www.arba.gov.ar/Archivos/Publicaciones/dise%C3%B1o_registro_ar_web.pdf
- Monotributo unificado: https://www.arba.gov.ar/archivos/Tramites/Instructivo%20Modificacion%20y%20Baja%20de%20Monotributo%20Unificado%20-%20Contribuyente.pdf

**AGIP (CABA)**

- Preguntas de la Res. 939/2013 (la página ya no responde): https://imagenes.agip.gob.ar/agentes/agentes-de-recaudacion/ib-agentes-recaudacion/informacion-general/datos/ag-preg-res-939
- Res. 352/AGIP/2022: https://boletinoficialpdf.buenosaires.gob.ar/util/imagen.php?idn=633050&idf=1
- Res. 296/AGIP/2019 (NC): https://www.jebsen.com.ar/resolucion-agip-296-2019/
- Diseño del Padrón Unificado (sin leer): https://www.agip.gob.ar/filemanager/source/Agentes/De%20Recaudacion/DISENOODEREGISTROPADRONUNIFICADO.pdf
- Percepción general en CABA (artículo de 2022): https://www.wetrex.agency/elearning/contable/que-es-la-percepcion-general-impuesto-a-los-iibb-de-caba/
- Ley 6948/2026: https://boletinoficial.buenosaires.gob.ar/normativaba/norma/855152

**Convenio Multilateral y otras**

- SIFERE WEB, pasos de la declaración jurada: https://www.ca.gob.ar/descargas/faqs/sifere/76_sifere_web_pasos_ddjj.pdf
- Ingresos Brutos en argentina.gob.ar: https://www.argentina.gob.ar/node/201085
- Santa Fe, régimen simplificado: https://www.santafe.gob.ar/noticias/noticia/285210/
- ARCA, manual del desarrollador WSFEv1 (Tributos, ImpTrib): https://arca.gob.ar/ws/WSFEV1/documentos/manual-desarrollador-COMPG-v3-4-2.pdf
