# SPEC-PROV-012 — Plan de implementación

> **Estado (26/12/2026):** 🟢 **ejecutado**; aprobado por Albano, con las [tareas](task.md) y las cinco propuestas. Las decisiones y correcciones ya están en la [spec](spec.md) 1.3.0.
>
> Relevado sobre `master` en `b8639b4` (incluye SPEC-PROV-011 y SPEC-ART-001).

**Objetivo:** que una tienda siga a un proveedor sin ser su cliente, y que el proveedor avise a sus seguidores y clientes en un solo paso, sin spam.

**Arquitectura:**

- **Reglas y envío:** `src/lib/comunicados/` (audiencia, cupo del día, envío, automáticos y métricas).
- **Lado tienda:** `src/lib/marketplace/seguimiento.ts` y `novedades.ts`. Los artículos de una novedad salen siempre de `catalogo.ts`.
- **Tarea diaria:** `/api/cron/comunicados`, a las 8:00.

**Fuera del alcance:** promociones con vigencia (16), precios programados (17), aviso de visita (19), email y WhatsApp.

## Decisiones de Albano (26/12/2026)

Aprobó las cinco propuestas.

| # | Pregunta | Propuesta |
|---|---|---|
| **PQ1** | Una tienda tocó "Avisame cuando haya" y tiene silenciado al proveedor. ¿Le avisamos igual? La spec permite silenciar "Reposición", pero también dice que el aviso no necesita seguir al proveedor. | **Sí, le llega igual:** lo pidió para ese artículo. "Reposición" sale de la lista de tipos que se pueden silenciar. Para no recibirlo, quita el aviso del artículo. |
| **PQ2** | Un aviso por **zona de reparto**, ¿les llega solo a los clientes, o también a seguidores de esa zona que no son clientes? | **Solo a los clientes:** "No hay reparto el lunes" no le sirve a quien no recibe reparto. Para llegar a todos los de un lugar está la audiencia por **localidad**. |
| **PQ3** | Un comunicado está programado y ese día el proveedor tiene la suscripción vencida. ¿Qué pasa? | **No sale y vuelve a borrador**, con un aviso al proveedor. Así no sale tarde, cuando ya no tiene sentido. |
| **PQ4** | Al **retirar** un comunicado, ¿se borra también el aviso de la campanita de las tiendas? | **Sí.** Si no, el aviso queda y lleva a una novedad que ya no existe. Sigue contando para el límite del día. |
| **PQ5** | "Avisar a mis seguidores" con más de 20 productos en un día. La spec permite hasta 20 artículos por comunicado. | **Un solo comunicado** que dice el total ("sumó 45 productos"), muestra 20 y tiene "Ver todos los nuevos". Primero van los públicos, para que quien no es cliente vea alguno. |

## Correcciones a la spec

Son faltantes que aparecieron al compararla con el código. No cambian lo que ya decidiste.

1. **Invitar cada 30 días (D14):** el modelo no guardaba cuándo se invitó. Se agrega `SeguimientoProveedor.FechaSugerenciaCliente`. Si la tienda deja de seguir y vuelve, el plazo empieza de nuevo.
2. **Envío cortado (D7, R3):** faltaba saber a quién ya se le avisó. Se agrega `ComunicadoDestinatario.Notificado`. La lista de tiendas queda fija al enviar y la tarea diaria solo completa los avisos que faltan.
3. **Cupo del día (D8, R4):** cuentan los manuales enviados ese día y los programados para ese día. Sin esto se podrían programar 10 para el mismo lunes. Se programa desde mañana y hasta 90 días.
4. **Reposición:** es un comunicado automático que va solo a quienes lo pidieron. Necesita un valor más en `AudienciaComunicado`: `PIDIERON_AVISO`, que el proveedor no puede elegir a mano.
5. **Rutas que faltaban:** subir la imagen (`POST …/comunicados/imagen`), y `DELETE ?Id=` y `accion: EDITAR` para un borrador.
6. **Marcar leído:** hoy solo un administrador puede marcar un aviso de la campanita. Al abrir la novedad se marcan las dos cosas, también para un empleado con permiso de Marketplace. La lectura es **por tienda**: si la abre un empleado, queda leída para todos.
7. **Lista de precios (D4):** un cliente sin lista propia usa la lista por defecto del proveedor, igual que en el catálogo.
8. **Localidad de un cliente (D4):** la de su sucursal de entrega y, si no la tiene, la del cliente en el proveedor, como en el reparto. Así la zona es la misma que ve en el carrito.
9. **Pedidos de las métricas (D13):** no cuentan los cancelados ni los rechazados.
10. **E2E (§7):** habla de una tercera tienda que no existe. Se usa la tienda E2E de siempre.
11. **Hora de salida:** Vercel Hobby corre la tarea en algún momento entre las 8:00 y las 8:59. La pantalla dice "sale a la mañana, desde las 8:00".

## Restricciones globales

- **R1 y R2 se evalúan en un solo lugar:** `audiencia.ts`. La visibilidad usa la regla de `directorio.ts`; no se escribe otra.
- **R3:** ningún reintento duplica un destinatario ni un aviso.
- **R5:** los avisos de pedidos, entregas y recepción no se tocan.
- **R7:** el comercio sale de la sesión. Zonas, listas, localidades y artículos del body se validan contra el proveedor; un id ajeno responde 400.
- La tienda nunca ve quiénes más siguen al proveedor, ni la audiencia, ni las métricas. El proveedor ve de un seguidor solo nombre de fantasía y localidad.
- **Migración:** de agregado, con autorización explícita y solo en la base de prueba. Nunca un reset.
- **Cierre:** un solo commit, cuando Albano lo pida, y la suite E2E completa.

## Punto de partida

| Tema | Hoy |
|---|---|
| Aprobar un vínculo | Pasa en dos lugares: `PATCH /api/portal-proveedor/vinculos` (`APROBAR`) y `POST /api/marketplace/invitaciones/[token]` (mismo CUIT). |
| Visibilidad | `whereProveedoresDelDirectorio()` parte de **una tienda**. Para enviar se necesita lo inverso: un proveedor y muchas tiendas. |
| Campanita | `GET /api/notificaciones` no filtra por permiso. `UsuarioId` vacío es un aviso para todo el comercio. |
| Tareas diarias | 6 en `vercel.json`, en UTC. Las 8:00 de Argentina son las `0 11 * * *`. |
| Imágenes | `optimizeImageToWebp()` y buckets públicos `logos`, `articulos`, `articulos-cache` y `empleados`. Ninguno se creó por migración. |
| Planes | Los límites están en `Caracteristicas` (JSON). El de comunicados va en su columna, como dice la spec. Los 4 planes de la base sirven para los dos tipos de comercio. |
| Permisos | No existe el módulo `comunicados`. El proveedor tiene 63 claves y la tienda 51. |
| Catálogo de la tienda | El filtro de proveedor no se puede abrir por link. |

## Decisiones de implementación

- **PD1 — Datos:** §5.1 de la spec más las correcciones 1, 2 y 4. Relaciones: destinatarios → comunicado y avisos de reposición → publicación, en cascada; seguimiento → los dos comercios, en cascada, para no trabar el borrado de un comercio. `ArticuloIds` guarda ids de `Articulo` del proveedor, que es lo que tiene el detalle del pedido. Índice `[Notificado, ComunicadoId]`.
- **PD2 — Migración `…_comunicados`:** crea las tablas, el seguimiento de los vínculos `APROBADO` y `SUSPENDIDO`, y el bucket `comunicados` (público, 5 MB, imágenes). El bucket se crea solo si existe `storage.buckets`, para que la migración también corra en una base local sin Supabase.
- **PD3 — Seguir:** `asegurarSeguimiento(tx, …)` se llama dentro de la transacción de las dos aprobaciones y no pisa las preferencias de quien ya seguía. Reactivar un vínculo no vuelve a crear el seguimiento. Seguir a un proveedor no visible y sin vínculo responde 404.
- **PD4 — Audiencia:** `resolverAudiencia(db, { proveedor, tipo, audiencia, refIds })` devuelve las tiendas. Parte de los seguidores activos, saca a los silenciados, clasifica en cliente (`APROBADO` o `SUSPENDIDO`) o no cliente, y a los no clientes les exige que el proveedor sea visible y no los haya bloqueado. La usan la vista previa y el envío, así el número que se muestra es el que sale.
- **PD5 — Envío:**
  1. en una transacción con lock por proveedor (`comunicados:{tenantId}`): controla estado y cupo, resuelve la audiencia, guarda los destinatarios y pasa a `ENVIADO`;
  2. después, por lotes de 1.000 y cada lote en su transacción: toma los no notificados (`FOR UPDATE SKIP LOCKED`), crea los avisos y los marca.

  Con audiencia vacía, "Enviar ahora" responde 400 y no gasta cupo. Un programado sin destinatarios queda enviado con 0 alcanzados.
- **PD6 — Automáticos:** crear el comunicado y limpiar las marcas (`AvisarNuevoPendiente` o los `AvisoReposicion`) van en la misma transacción; si la tarea corre dos veces, no repite.
  - *Productos nuevos:* una publicación pausada espera a estar activa; quitarla borra la marca. A quien no es cliente solo le llega si hay alguno público.
  - *Reposición:* hay disponible cuando el catálogo de esa tienda deja de decir "Sin stock" (`estadoStock()`). Una tienda que ya no puede ver el artículo conserva su aviso pendiente.
- **PD7 — Tarea diaria:** orden: programados de hoy o atrasados, productos nuevos, reposición y envíos sin terminar. Cada proveedor va aislado: si uno falla, sigue el resto. Corta a los 50 segundos y lo que falte sale al día siguiente. Solo salen automáticos de proveedores con la suscripción al día.
- **PD8 — Novedades:** listado paginado en la base con filtros por proveedor y tipo, y la cantidad sin leer. El detalle trae los artículos con un filtro interno `articuloIds` en `armarCatalogoGeneral()`: precio, stock y visibilidad son los del momento. Si no puede ver algunos: "Pedí ser cliente para ver el resto".
- **PD9 — Campanita:** `EntidadTipo` `COMUNICADO_PROVEEDOR` se filtra en la lista **y** en el contador para quien no tiene `marketplace:get`. Los avisos sin `EntidadTipo` se siguen viendo. "Pedí ser cliente" va a los administradores de la tienda, como los avisos de vínculos.
- **PD10 — Invitar a ser cliente:** actualización condicional de `FechaSugerenciaCliente` (dos clics no mandan dos). 409 si ya es cliente, si tiene una solicitud pendiente o está bloqueada, y si el proveedor no aparece en el directorio, porque la tienda no podría abrir su página. El link es `/compras/marketplace/proveedores/{id}?solicitar=1`, que abre la solicitud.
- **PD11 — Métricas:** se calculan para la página que se está viendo, en consultas agrupadas; nunca una por comunicado.
- **PD12 — Imagen:** se comprime a WebP en el servidor. Máximo 4 MB, por el tope de Vercel. La ruta guardada tiene que ser de la carpeta del proveedor. Se borra al reemplazarla o al borrar el borrador.
- **PD13 — Permisos:** módulo `comunicados`, solo del proveedor, que pasa a 66 claves. La tienda sigue en 51.
- **PD14 — Pantallas:**
  - **Proveedor:** "Comunicados" en el menú, con pestañas Comunicados y Seguidores; "Nuevo comunicado" con vista previa, "Le llega a N tiendas" y "Te quedan 2 hoy"; casilla "Avisar a mis seguidores" al publicar.
  - **Tienda:** "Novedades" en el menú con la cantidad sin leer; "Proveedores que sigo"; botón Seguir en Explorar, en la página del proveedor y en el catálogo al filtrar por un proveedor; "Avisame cuando haya" en los artículos sin stock, seas cliente o no.
  - **Superadmin:** "Comunicados por día" en el plan (0 a 50; 0 = solo automáticos). No se muestra en un plan solo de tiendas.

## Riesgos

| Riesgo | Cómo se cubre |
|---|---|
| Un comunicado le llega a quien no corresponde | Un solo lugar decide (PD4); tests por cada combinación de vínculo, silencio y visibilidad. |
| Avisos repetidos | PD5 y PD6; prueba de concurrencia en PostgreSQL. |
| Dos envíos a la vez pasan el límite | Lock por proveedor; misma prueba. |
| Un artículo no público se filtra a quien no es cliente | Todo pasa por `catalogo.ts`; test de campos cerrados. |
| Chocar con el compañero (specs 13 y 18) | Archivos en común: `schema.prisma`, `permissions.ts`, `Sidebar.tsx` y `vercel.json`. Traer `master` antes de empezar y antes del cierre, y avisarle de la migración. |
| La E2E agota los 3 comunicados del día | La prueba sube el límite del plan y lo deja como estaba al terminar. |

## Puntos de control

1. **Después de T01:** migración revisada y, con autorización, aplicada.
2. **Después de T05:** seguir, audiencia y envío validados contra la spec antes de hacer pantallas.
3. **Después de T09:** tarea diaria corrida dos veces seguidas en local, sin repetir nada.
4. **Al cierre:** concurrencia, E2E completa y revisión visual en computadora y celular.
