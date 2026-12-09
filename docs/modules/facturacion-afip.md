# Módulo: Facturación electrónica (ARCA / ex AFIP)

**Actualizado:** 2 de diciembre de 2026

Autorización de Facturas, Notas de Crédito y Notas de Débito **A, B y C** en el Web Service de Facturación Electrónica (WSFEv1) de ARCA para obtener el **CAE**. Usa `@arcasdk/core`.

---

## 1. Cuándo se factura electrónicamente

Un comprobante va a ARCA si se cumplen **todas** estas condiciones (`isFacturacionElectronicaHabilitada` en `src/lib/services/facturacion.service.ts`):

1. Es un tipo fiscal: Factura A/B/C, Nota de Crédito o Nota de Débito (`TIPOS_COMPROBANTE_FISCAL = [1, 2, 3, 6, 10]`). Presupuestos y remitos nunca van.
2. El plan del comercio incluye ARCA (`planIncluyeAFIP`; hoy **todos** los planes lo incluyen).
3. El comercio tiene el interruptor encendido (`Configuracion.AfipHabilitado`) y cargó certificado y clave.
4. **Cuándo**: al emitir el comprobante; las facturas del modo "puesto de caja separado" se emiten sin cobrar y se autorizan **al cobrarlas** en Caja › Cobros (`POST /api/cobros/[id]`), con el punto de venta de la sucursal donde se emitieron.

Si ARCA rechaza o no responde, el comprobante **igual queda guardado** y se puede reprocesar.

**Resultado incierto** ([SPEC-COR-001](../../Specs/correcciones-auditoria/spec.md)): un error de red o timeout al pedir el CAE deja la factura **PENDIENTE** (el error queda en `Observaciones`), nunca RECHAZADA. Al reprocesar, si ARCA ya tiene ese número, se consulta el comprobante: si coinciden importe, tipo y número de documento se recupera el CAE; si es otro, se emite con número nuevo; si la consulta falla, la factura sigue PENDIENTE y no se reemite. Los reprocesos usan la sucursal del comprobante (o la del header en los viejos sin sucursal), y el lote no cambia fecha ni tipo de una factura PENDIENTE ni borra facturas de otros comprobantes.

## 2. Flujo

```mermaid
flowchart TD
    V[Venta / NC / ND] --> C[Comprobante local guardado<br/>en una transacción]
    C --> H{¿ARCA habilitada?}
    H -->|No| L[Queda solo local, sin CAE]
    H -->|Sí| F[facturacion.service<br/>autorizarComprobante]
    F --> A[arca.service<br/>autorizarVoucher · WSFEv1]
    A -->|Aprobado| OK[FacturaElectronica<br/>AUTORIZADO + CAE]
    A -->|Rechazo / error| R[FacturaElectronica<br/>RECHAZADO + observaciones]
    R --> P[Reproceso individual o en lote]
    P --> F
```

## 3. Tipos de comprobante

La letra sale de la condición de IVA del comercio y del cliente (`letraFacturaLocal` en `src/lib/constants/afip.ts`):

| Emisor | Receptor | Letra |
|---|---|---|
| Responsable Inscripto | Responsable Inscripto o **monotributista** (RG 5003/2021) | A |
| Responsable Inscripto | Consumidor final, exento, no alcanzado, del exterior… | B |
| Monotributista o exento | Cualquiera | C |

Las notas no tienen letra propia: usan la de la factura que corrigen (`getCbteTipoNotaCredito` / `getCbteTipoNotaDebito`).

### Condición IVA del receptor (RG 5616/2024)
Se informa en `CondicionIVAReceptorId` con los códigos de la tabla oficial de ARCA "Tipos de responsables" (`condicionIvaAfipDesdeDescripcion`): 1 Responsable Inscripto, 4 exento, 5 consumidor final, 6 monotributo, 13 monotributista social, 15 IVA no alcanzado ("No Responsable" se informa así), 16 monotributo promovido. Antes de pedir el CAE se valida que la letra corresponda a esa condición (`letraValidaParaReceptor`); si no, no se envía y el mensaje dice qué comprobante corresponde.

| Comprobante | Tipo local | A | B | C |
|---|---|---|---|---|
| Factura | 1 / 2 / 3 | 1 | 6 | 11 |
| Nota de Débito | 10 | 2 | 7 | 12 |
| Nota de Crédito | 6 | 3 | 8 | 13 |

Las notas se envían con la factura asociada (`CbtesAsoc`), en el mismo `FECAESolicitar`:

- `PtoVta` y `Nro` son los que **autorizó ARCA** (los de `FacturaElectronica`), no el número interno (`Comprobante.Numero`).
- `Cuit` es el CUIT del propio comercio (`arcaConfig.cuit`), no el del cliente. Falta confirmar en homologación que ARCA lo acepta (ver [ROADMAP](../ROADMAP.md)).
- Si el comercio usa ARCA y la factura asociada no tiene CAE, la nota **no se crea** (ARCA la rechazaría). Sin ARCA (por ejemplo, Plan Básico), las notas se crean igual, solo locales.

La investigación completa está en [archivo/nota-credito-afip.md](../archivo/nota-credito-afip.md).

## 4. Reglas

- **Punto de venta por sucursal**: `Sucursal.PuntoVentaAfip` (1–9998), configurable en Configuración › Fiscal (`/api/configuracion/fiscal/puntos-venta`).
- **Entorno**: `Configuracion.AfipEntornoProduccion` (falso = homologación). Si se usan certificados de homologación en producción, el error lo explica.
- **Certificados**: `.crt` y `.key` cifrados con AES-256-GCM (`crypto.service.ts`); se guarda el vencimiento (`AfipCertificadoVence`).
- **Comprobante A**: exige cliente Responsable Inscripto o monotributista con CUIT válido. La Factura A sin esos datos no se guarda (`POST /api/comprobantes`, ver [ventas.md](ventas.md)); una nota A cuyo cliente quedó sin CUIT no se envía y avisa.
- **Comprobante A a monotributista**: el ticket lleva la leyenda de la Ley 27.618. Se guarda en la foto de los datos de impresión (`leyendaFiscal` dentro de `datosImpresion`, `src/lib/comprobantes/datosImpresion.ts`), que devuelven la venta, el cobro y el detalle del comprobante.
- **Foto al autorizar** ([SPEC-COMP-001](../../Specs/datos-impresion-comprobante/spec.md)): cuando ARCA da el CAE (también si se recupera un CAE que ARCA había dado pero no llegó a guardarse), la foto se vuelve a tomar, así lo impreso coincide con lo autorizado aunque el comercio o el cliente hayan cambiado mientras estaba pendiente. Con CAE la foto ya no cambia. Si falla, el CAE se guarda igual y se registra el error.
- **Descuento global (A/B)**: neto e IVA se calculan con el descuento y cierran al centavo con el total (probado en homologación el 03/12/2026).
- **Ticket**: con CAE imprime el número que autorizó ARCA (no el interno) y el QR fiscal.
- **Día del comprobante en hora Argentina** ([SPEC-COMP-002](../../Specs/link-compartir-comprobante/spec.md), D9): `diaComprobante()` (`src/lib/comprobantes/fechaComprobante.ts`) es la única fuente del día para el `CbteFch` que se informa a ARCA, el QR del ticket y el del PDF. Antes el QR usaba el día en que se imprimía y el `CbteFch` el día en UTC (una factura de entre las 21 y las 24 salía con el día siguiente).
- **QR de ARCA** (RG 4291): `armarUrlQrArca()` en `src/lib/comprobantes/qrArca.ts`, con la fecha de emisión. El receptor va como "sin identificar" (campos opcionales para ARCA).
- **Factura A4 en PDF** (link para compartir): con CAE, el neto y el IVA por alícuota salen de `FacturaElectronicaIva`, lo mismo que se informó; sin CAE se calculan desde los renglones con la regla del ticket (`discriminacionIva.ts`). Una factura o nota que pasó por ARCA solo se comparte con CAE.
- **Corrección de un rechazado**: `PATCH /api/comprobantes` cambia fecha o tipo de una factura rechazada antes de reprocesarla. La fecha corregida se guarda al mediodía de Argentina, así cualquier conversión da el mismo día.
- **Límites**: 30 pedidos a ARCA por minuto por comercio; reproceso en lote 5 cada 5 minutos.
- **Dashboard**: tarjetas "Pendientes", "Rechazadas" (últimos 5 días, de la sucursal) y "Estado" de la configuración (`/api/dashboard/arca`).

## 5. Datos (Prisma)

- **`FacturaElectronica`** (1:1 con `Comprobante`): `CbteTipo`, `CbteNumero`, `PuntoVenta`, `Concepto`, `DocTipo` / `DocNro` del receptor, importes (`ImpTotal`, `ImpNeto`, `ImpIva`…), `CAE`, `CAEFchVto`, `Estado` (`PENDIENTE` / `AUTORIZADO` / `RECHAZADO`), `Resultado` (A/R/P), request y response guardados para auditoría, `Observaciones`, `Reprocesado`. Único por `(TenantId, PuntoVenta, CbteTipo, CbteNumero)`.
- **`FacturaElectronicaIva`**: bases e importes por alícuota.
- **`Configuracion`**: `AfipHabilitado`, `AfipEntornoProduccion`, `AfipCertificado`, `AfipClavePrivada`, `AfipCertificadoVence`.

## 6. API

| Ruta | Métodos | Acceso | Para qué |
|---|---|---|---|
| `/api/comprobantes` | POST · PATCH | `ventas:set` | Emitir (autoriza si corresponde) / corregir un rechazado |
| `/api/comprobantes/nota-credito` | POST | `ventas:set` | Emitir NC desde una factura |
| `/api/comprobantes/nota-debito` | POST | `ventas:set` | Emitir ND sobre una factura |
| `/api/facturacion/electronica/[id]/reprocesar` | POST | `ventas:set` | Reintentar un comprobante |
| `/api/facturacion/electronica/bulk-reprocesar` | POST | `ventas:set` | Reintentar en lote |
| `/api/configuracion/fiscal` | GET · PUT | `configuracion:get` / `configuracion:set` | Datos fiscales e interruptor |
| `/api/configuracion/fiscal/certificados` | POST · DELETE | `configuracion:set` | Certificado y clave |
| `/api/configuracion/fiscal/puntos-venta` | GET · PUT | `configuracion:get` / `configuracion:set` | Punto de venta por sucursal |
| `/api/configuracion/fiscal/arca/verificar` | GET | `configuracion:get` | Probar la conexión |

## 7. Tests

- **Unitarios**: `src/lib/services/{arca,facturacion}.service.test.ts`, `src/lib/constants/afip.test.ts`, `src/app/api/facturacion/electronica/**/route.test.ts`, `src/app/api/comprobantes/{nota-credito,nota-debito}/route.test.ts`, `src/app/api/cobros/[id]/route.test.ts` (autorización al cobrar), `src/lib/comprobantes/{notaCredito,datosImpresion,qrArca,fechaComprobante,representacion,discriminacionIva}.test.ts`, `src/components/ventas/ComprobanteSelector.test.tsx` (letra y condición IVA del receptor).
- **E2E**: el comercio E2E **no usa ARCA**; las fases 8 y 13 prueban NC y ND sin CAE. Las pruebas con ARCA se hacen a mano en homologación.

## 8. Documentación relacionada

- [archivo/nota-credito-afip.md](../archivo/nota-credito-afip.md) — spec original de las Notas de Crédito.
- [ventas.md](ventas.md) — emisión de comprobantes.
- [saas-planes.md](saas-planes.md) — ARCA por plan.
