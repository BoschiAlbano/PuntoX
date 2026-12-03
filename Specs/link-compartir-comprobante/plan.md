# Plan — SPEC-COMP-002: Link para compartir el comprobante

Fase 2 de SDD. Spec: [spec.md](spec.md) · Tareas: [task.md](task.md)

| Metadato | Detalle |
|---|---|
| **Estado** | 🟢 Aprobado (03/12/2026) |
| **Fecha** | 2026-12-03 |

## 1. Componentes y orden

```mermaid
flowchart LR
    T1[1. QR con fecha de emisión] --> T5
    T2[2. Tabla EnlaceComprobante] --> T3[3. Módulo enlaces]
    T3 --> T6[6. API del link con sesión]
    T4[4. Representación del comprobante] --> T5[5. PDF A4]
    T5 --> T7[7. PDF público y límite por IP]
    T3 --> T7
    T7 --> T8[8. Página pública /c/código]
    T6 --> T9[9. Botón Compartir]
    T8 --> T9
    T9 --> T10[10. E2E y documentación]
```

1. **QR (tarea 1).** Sacar `buildAfipQrUrl` de `TicketImpresion` a `src/lib/comprobantes/qrArca.ts`, recibiendo la fecha de emisión (D9). No depende de nada y arregla un error que ya está en producción, así que va primero. El ticket pasa a usar la función nueva; el PDF la reutiliza después.
2. **Datos del link (tareas 2 y 3).** El modelo `EnlaceComprobante` con su migración, y `enlaces.ts` con las funciones para crear o reutilizar el link (D5), anularlo, buscar por código y contar aperturas (R1 a R3, R6). Son funciones de `src/lib` testeables sin HTTP.
3. **Representación (tarea 4).** `representacion.ts` junta todo lo que lleva el PDF en un objeto plano:
   - la foto (`datosImpresionDeComprobante`), los renglones, la condición de venta, el CAE y el número de ARCA;
   - los totales.

   El IVA por alícuota de una factura con CAE sale de **`FacturaElectronicaIva`**, que es exactamente lo que se informó a ARCA. Sin CAE, se calcula desde los renglones con la misma regla que el ticket. Así el PDF recibe datos ya resueltos y es solo dibujo.
4. **PDF (tarea 5).** Instalar `@react-pdf/renderer` y `qrcode`, y armar `FacturaA4.tsx` (§5.4 de la spec). **Arranca con una prueba mínima:** generar un PDF en una ruta de Next 16 y pasar `next build`. Si `@react-pdf/renderer` no funciona con React 19.1 o con Next 16, se frena y se consulta antes de seguir (ver riesgos).
5. **Rutas (tareas 6, 7 y 8).**
   - `/api/comprobantes/enlace`, con sesión.
   - El PDF público, con la regla nueva de límite por IP y `noindex`.
   - La página `/c/[token]`. Es un componente de servidor que lee directo de `enlaces.ts` y `representacion.ts`, sin pasar por la API. `/c/` se suma a `publicPaths`.
6. **Pantallas (tarea 9).** `whatsapp.ts` (R9) y el componente `CompartirComprobante`, integrado en el detalle del comprobante y en `VentaFooter`.
7. **Cierre (tarea 10).** Un E2E en la fase 8 (compartir, abrir sin sesión y descargar el PDF) y la documentación: CHANGELOG, ventas.md, API.md, SECURITY.md (ruta pública) y ROADMAP.

**Qué se puede hacer en paralelo:**
- Las tareas 1, 2 y 4 no dependen entre sí.
- La 6 solo necesita la 3.
- La 9 necesita la 6 y la 8.

Igual las hacemos de a una, con el ciclo implementador → tests → validación.

## 2. Riesgos

| Riesgo | Mitigación |
|---|---|
| `@react-pdf/renderer` no funciona con React 19.1, con Next 16 o en el build de Vercel. | Prueba mínima al comienzo de la tarea 5, con `next build`. Si hace falta, se agrega a `serverExternalPackages`, como ya está `sharp`. Si igual no funciona, se frena y se consulta: la alternativa (`pdfkit`) es otra dependencia y la tenés que aprobar. |
| Tildes y "ñ" en el PDF. | Las fuentes estándar del PDF (Helvetica) cubren el español. Se verifica en la prueba mínima con "Pérez Muñoz". |
| El PDF tarda o pesa demasiado para una función de Vercel. | Se mide en la tarea 7 con una factura de 30 renglones. Objetivo: menos de 2 segundos y menos de 200 KB. El logo se baja con un tiempo máximo y, si falla, el PDF sale sin logo. |
| Abuso de la ruta pública: alguien prueba códigos al azar o la usa para cargar el servidor. | El código tiene 128 bits, así que no se puede adivinar. Límite de 30 pedidos por minuto por IP (R5). Mismo 404 para un link inexistente que para uno anulado (R3). |
| El link expone el nombre y el documento del cliente. | Solo con el código; `noindex`; la página no muestra más que el comprobante. La política de referer actual (`origin-when-cross-origin`) no deja salir el código hacia otros sitios. Se documenta en SECURITY.md. |
| Los totales del PDF no coinciden con lo que se informó a ARCA. | Con CAE, el IVA sale de `FacturaElectronicaIva` y no se recalcula. Hay un test que compara una factura A con descuento global contra sus importes de ARCA. |
| La migración, y que el `next dev` quede con el Prisma viejo (pasó en SPEC-COMP-001). | El líder la aplica en la base de desarrollo con `prisma migrate deploy`. Es una tabla nueva, no toca datos. Después de aplicarla, te pido que reinicies `next dev` antes de probar o de correr los E2E. |
| El cambio del QR rompe los tests del ticket. | La tarea 1 los ajusta y suma el caso de "reimpresión en otro día". |
| Teléfonos de clientes cargados de cualquier forma ("15", con 0, con guiones). | R9 hace una normalización simple. Si el número queda raro, WhatsApp avisa y el comercio puede usar "Copiar link". Se documenta como limitación. |

## 3. Puntos de control

| Después de | Qué se verifica | Quién |
|---|---|---|
| Tarea 1 | Reimprimir un ticket con CAE de otro día y escanear el QR: ARCA lo valida. | Vos, en homologación |
| Tarea 5 | La prueba mínima pasa `next build`. Abrís un PDF de ejemplo y ves bien el diseño A4. | Líder, después vos |
| Tarea 8 | Abrir `/c/<código>` sin sesión (en ventana privada y desde el celular con ngrok) y descargar el PDF. | Vos |
| Tarea 10 | `pnpm test`, `tsc`, ESLint y E2E de las 14 fases en verde. | Líder |

## 4. Fuera de este plan

Email, IVA contenido (Ley 27.743), integración con el Portal de Proveedores y comprobantes de compra (ver §3 de la spec).
