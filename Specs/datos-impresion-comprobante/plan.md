# Plan — SPEC-COMP-001: Foto de los datos del comprobante al emitir

Fase 2 de SDD. Spec: [spec.md](spec.md) · Tareas: [task.md](task.md)

| Metadato | Detalle |
|---|---|
| **Estado** | 🟢 Aprobado y ejecutado (03/12/2026): tareas 1 a 7 hechas |
| **Fecha** | 2026-12-03 |

## 1. Componentes y orden

```mermaid
flowchart LR
    A[1. Columna DatosImpresion] --> B[2. Módulo datosImpresion]
    B --> C[3. Foto al crear]
    B --> D[4. Foto al autorizar]
    B --> E[5. API devuelve datosImpresion]
    E --> F[6. Ticket y pantallas]
    C --> G[7. Limpieza y documentación]
    D --> G
    F --> G
```

1. **Base:** la columna y el módulo `datosImpresion.ts`, con una sola función que arma los datos (`armarDatosImpresion`). La usan los tres caminos: tomar la foto al crear, tomarla al autorizar y armar los datos actuales para los comprobantes viejos. Así no hay dos lógicas que puedan dar resultados distintos.
2. **Escritura** (tareas 3 y 4): las funciones `create*()` de `src/lib/services/comprobantes.ts` toman la foto al final, cuando ya existen las filas de cada tipo (`Comprobante_Factura`, `Comprobante_NotaCredito`, etc.), que es de donde sale el cliente. Hacerlo en `createBaseComprobante()` no sirve: esas filas todavía no existen. `autorizarComprobante()` la vuelve a tomar en sus dos caminos de éxito (el normal y el CAE recuperado).
3. **Lectura** (tarea 5): `datosImpresionDeComprobante()` devuelve la foto validada o, si no hay, los datos actuales, con su `origen`.
4. **Pantallas** (tarea 6): `TicketImpresion` usa `datosImpresion` si viene y, si no, la configuración (como hoy). Por eso se puede publicar por partes sin romper nada.
5. **Limpieza** (tarea 7): sacar `leyendaFiscal` suelto de las respuestas y actualizar la documentación.

Las tareas 3, 4 y 5 dependen solo de la 2 y se pueden hacer en cualquier orden; la 6 necesita la 5.

## 2. Riesgos

| Riesgo | Mitigación |
|---|---|
| La migración corre contra la base de Supabase. | SQL generado sin conectarse (`prisma migrate diff`) y revisado; se aplica con `prisma migrate deploy` (no resetea) **solo con el OK del usuario**. Es una columna que acepta null: no bloquea la tabla ni toca datos. |
| La venta suma 3 o 4 consultas dentro de la transacción. | Son lecturas por clave (configuración, sucursal, cliente, factura asociada). Se mide con el test E2E de la venta; si hiciera falta, se pasan los datos ya leídos por la ruta. |
| Tests existentes con Prisma mockeado se rompen por las consultas nuevas. | La tarea 3 actualiza esos mocks (`comprobantes.test.ts`, rutas de NC, ND y cuenta corriente). |
| Una foto mal formada rompe la impresión. | Validación con Zod al leer; si falla, se arma con los datos actuales y se registra el error. |
| Retomar la foto al autorizar falla después de tener el CAE. | R9: se registra y queda la foto de la emisión. |

## 3. Puntos de control

- Después de la tarea 2: tests del módulo en verde.
- Después de las tareas 3 y 4: `pnpm test` completo.
- Después de la tarea 6: `pnpm test`, `npx tsc --noEmit`, `npx eslint src --quiet` y prueba manual: vender, cambiar el cliente y los datos del comercio, reimprimir.
- Al final: E2E completo y una prueba en homologación de ARCA (Factura A, corregir el cliente, reimprimir).
