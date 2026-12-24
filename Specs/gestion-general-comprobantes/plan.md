# Plan técnico — SPEC-FISC-004: gestión general de comprobantes

Spec: [spec.md](spec.md) v1.2.1 · Tareas: [task.md](task.md)

**Estado:** ✅ Aprobado por Albano el 24/12/2026, con PD1 a PD13. 🟢 Implementado y cerrado el mismo día; migración aplicada en la base de prueba con su autorización.

## 1. Objetivo

Una pantalla **Ventas › Comprobantes** con todos los comprobantes de venta, de cajas abiertas y cerradas, su estado en ARCA y las acciones que correspondan. Se suma la vista **Actividad fiscal**, con los lotes y las acciones recientes.

- **Con migración**, solo de agregado (§5).
- **Sin permisos nuevos:** usa los de FISC-003 (`comprobantes:*`, `facturacion:get`).
- **No se toca:** el coordinador de series, la emisión, la recuperación, la resolución supervisada, los importes, la caja ni el arqueo.

## 2. Qué cambió desde que se escribió la spec

La spec es del 10/12 y FISC-003 se cerró el 14/12. Contraste con el código del 24/12:

| Tema de la spec | Hoy | Falta |
|---|---|---|
| Columna de 8 estados | `estadoVisibleDe()` y `EstadoFiscalChip` | Filtrar y contar por estado en la base; ajustar los tonos de `Pendiente` y `Por verificar` a §5.1 |
| Lotes que siguen sin el navegador | `lotes.ts`: tramos con `after()`, continuación firmada, retoma al consultar y cron diario | Listarlos, pre-resumen y verificación masiva |
| Historial fiscal en el detalle | `HistorialFiscal` | Muestra "Usuario #12": falta el nombre |
| Acciones en Caja Actual (`FIS-D11`) | Autorizar, Verificar, Recuperar y emitir en lote | El acceso a Comprobantes filtrado por esa caja |
| Dashboard | Ya pide permiso y cuenta por estado | Sigue limitado a 5 días y no distingue una solicitud abandonada |
| Leyenda sin CAE | Está en el PDF A4 | Falta en el ticket |
| Compartir sin CAE | Bloquea solo si hay registro de ARCA | Bloquear también la factura en `No` (PD7) |
| Corregir fecha o tipo | Exige registro de ARCA | Permitirlo en una factura que nunca se envió |
| Listado general | No existe | Todo |

## 3. Decisiones técnicas

| ID | Decisión | Por qué |
|---|---|---|
| **PD1** | `GET /api/comprobantes` sin `id` devuelve el listado paginado y pide `comprobantes:get`. Con `id`, el detalle acepta `ventas:get` **o** `comprobantes:get`. | Quien ve el listado tiene que poder abrir una fila. No se le quita acceso a nadie. |
| **PD2** | El listado trae los tipos de venta: facturas, presupuestos, remitos, NC, ND, recibos de cuenta corriente y devoluciones. Nunca compras. | Alcance de la spec §4. |
| **PD3** | Se ven las sucursales a las que el usuario tiene acceso, releídas de la base. Los comprobantes sin sucursal, solo ADMINISTRADOR y SUPERADMIN. | Es la regla actual del detalle. |
| **PD4** | El estado se filtra y se cuenta en la base con una única expresión, en un archivo propio. Un test recorre todas las combinaciones y exige el mismo resultado que `estadoVisibleDe()`. | Filtrar después de paginar daría totales falsos. El test evita que las dos versiones se separen. |
| **PD5** | Una solicitud en curso cuyo turno venció se ve `Por verificar`, también en el Dashboard. | Pendiente que dejó FISC-003. |
| **PD6** | Columna Pago: `Cobrado`, `Cuenta corriente`, `Pendiente de cobro` o `—`. No dice cuánto se pagó de una factura a cuenta corriente. | Ese cálculo recorre todos los movimientos del cliente: haría lento el listado. |
| **PD7** | **Compartir:** depende del estado visible. En `No`, `Pendiente`, `Procesando`, `Rechazada`, `Por verificar` e `Inconsistente` no se crean links nuevos. En `Sí` y `No aplica`, sí. Los links existentes siguen funcionando. | Un comercio **sin ARCA** ve `No aplica` y comparte como hoy. **Cambia tu decisión del 03/12** (SPEC-COMP-002, R4) para las facturas emitidas antes de activar ARCA: hoy se comparten y pasarían a estar bloqueadas. |
| **PD8** | **Ticket:** toda factura, NC o ND sin CAE imprime "DOCUMENTO NO VÁLIDO COMO FACTURA", también en un comercio sin ARCA. Si el comercio usa ARCA, suma "PENDIENTE DE AUTORIZACIÓN ARCA". | El PDF A4 ya la muestra en los mismos casos. |
| **PD9** | Verificación masiva: un lote `VERIFICACION_MASIVA` sobre el mismo motor, con `comprobantes:get`. Guarda el resultado por ítem y nunca cambia el estado de la factura. | Reutiliza la reanudación y el progreso. El tipo ya existe en la base. |
| **PD10** | Pre-resumen: el mismo cálculo que crea el lote, sin guardar nada. Al confirmar se vuelve a calcular. | Lo que se muestra y lo que se hace salen de la misma regla. |
| **PD11** | "Seleccionar todos los del filtro", hasta 500, el tope actual de un lote. Con más, se pide achicar el filtro. | No parte la selección en varios lotes sin avisar. |
| **PD12** | Una factura en `No` con fecha fuera del plazo de ARCA se separa en el pre-resumen y solo entra al lote si se elige una fecha nueva. | Al activar ARCA, las facturas anteriores aparecen en `No`: no se deben enviar por descuido (`FIS-D12`). |
| **PD13** | **Sin cron ni cola nuevos.** | Ver §4. |

## 4. Ejecución de los lotes: evaluación que pide la spec §7

| Criterio | Cómo se cumple hoy |
|---|---|
| Trabajo acotado | Tramos de 35 s dentro de funciones de 60 s |
| Reclamo sin duplicar | Un solo procesador por lote y `autorizarComprobante` como única vía |
| Retoma tras un corte | Al terminar el tramo se llama al siguiente; si falla, lo retoma quien consulta el lote o el cron |
| Cancelación | Solo ítems que todavía no salieron |
| Frecuencia del cron | Una vez por día (04:30 UTC): sola no alcanza, es la red de seguridad |

**Conclusión:** alcanza. El listado de Actividad fiscal también retoma lotes frenados al abrirse, así que la espera hasta el cron queda para el caso en que nadie entra. La verificación masiva respeta un límite propio de lotes por comercio.

## 5. Migración `…_gestion_comprobantes`

1. Índice `Comprobante (TenantId, SucursalId, Fecha, Id)`: hoy no hay ninguno por fecha y el listado ordena por ella.
2. Valor `VERIFICADO` en `EstadoItemLoteFiscal` y columna opcional `LoteAutorizacionFiscalItem.ResultadoVerificacion`.
3. Columna opcional `EventoIntentoFiscal.LoteId` (agregada el 24/12/2026, al implementar T4): marca las consultas de una verificación masiva. Sin ella, un lote de 500 taparía la actividad individual.

No modifica filas y es compatible con el código anterior. Se aplica **solo con autorización**, después de confirmar que tu compañero no tenga otra en curso.

## 6. Rutas

| Ruta | Método | Permiso | Qué |
|---|---|---|---|
| `/api/comprobantes` | GET sin `id` | `comprobantes:get` | Listado: `q` (número, cliente, CUIT, CAE), `estado`, `tipo`, `pago`, `sucursalId`, `usuarioId`, `cajaId` y rangos de fecha comercial, de cobro y fiscal |
| `/api/comprobantes/resumen` | GET | `comprobantes:get` | Contadores por estado con los mismos filtros |
| `/api/facturacion/lotes` | GET | `comprobantes:get` | Lotes paginados |
| `/api/facturacion/lotes/previa` | POST | según la acción | Pre-resumen (PD10) |
| `/api/facturacion/lotes/verificar` | POST | `comprobantes:get` | Crea la verificación masiva |
| `/api/facturacion/actividad` | GET | `comprobantes:get` | Autorizaciones, verificaciones y recuperaciones individuales recientes |

`bulk-reprocesar` se conserva: lo usa Caja Actual.

## 7. Pantalla

- `/comprobantes`, con `GenericTable`. Los filtros quedan en la dirección: se puede volver atrás o llegar desde el Dashboard (`?estado=`) y desde la caja (`?cajaId=`).
- `No` va siempre en gris, sin avisos. Solo se destacan `Rechazada`, `Por verificar` e `Inconsistente`.
- En un comercio sin ARCA no se muestran los filtros fiscales, las acciones de ARCA ni Actividad fiscal.
- Un lote con rechazos, omitidos o pendientes nunca se anuncia como exitoso: siempre muestra el desglose.

## 8. Orden y pruebas

Consultas puras y migración → rutas → documentos sin CAE → pantallas → E2E → cierre.

- Cada escenario de la spec §9 queda en un test, con ARCA simulado.
- **Límite de la E2E:** el comercio de prueba no usa ARCA. Ahí se prueban el listado, los filtros, los permisos y el ticket. Los lotes y los estados fiscales se prueban con tests de API, de componente y de concurrencia en PostgreSQL. La prueba contra ARCA real sigue pendiente en el [ROADMAP](../../docs/ROADMAP.md).
- Suite E2E completa al cerrar.

## 9. Riesgos

| Riesgo | Control |
|---|---|
| Listado lento con mucho historial | Índice de §5, página y contadores en consultas separadas, medición en la base de prueba |
| El filtro y el chip dicen cosas distintas | Test de PD4 |
| Un usuario ve otra sucursal por un filtro o un contador | El alcance se aplica en todas las consultas; tests con dos sucursales y dos comercios |
| La verificación masiva cambia una factura | Test que compara la factura antes y después |

## 10. Cruce con las specs del compañero (13, 14 y 18)

- **13 Devoluciones:** usa NC y devoluciones, pero no los archivos centrales de este plan. Posible cruce chico en `ComprobanteDetalleScreen`.
- **14 y 18:** solo `prisma/schema.prisma` y `Sidebar.tsx`, en otras partes.
- **Migraciones de a una**, como hasta ahora.

## 11. Puntos de control

1. Aprobación de este plan y de las tareas, con PD7 y PD8 en particular: cambian algo que hoy se ve.
2. Autorización de la migración (T2).
3. Autorización del commit, al cerrar.
