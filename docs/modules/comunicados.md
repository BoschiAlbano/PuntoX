# Módulo: seguir proveedores y comunicados

Spec [SPEC-PROV-012](../../Specs/portal-proveedores/seguir-comunicados/spec.md) · [plan](../../Specs/portal-proveedores/seguir-comunicados/plan.md) · [tareas](../../Specs/portal-proveedores/seguir-comunicados/task.md)

> **Estado (26/12/2026):** implementado. Migración `20261226230000_comunicados` aplicada en la base de prueba el 26/12/2026.

## 1. Reglas de negocio

- **Seguir no es ser cliente.** Seguir es inmediato, sin aprobación, y solo sirve para recibir novedades. Se puede seguir a un proveedor que aparece en el directorio o del que ya se es cliente.
- **El cliente empieza siguiendo.** Al aprobarse el vínculo o aceptarse la invitación se crea el seguimiento, sin pisar preferencias. Reactivar un vínculo no lo vuelve a crear.
- **De una promoción:** el comunicado `PROMOCION` lo crea y lo maneja la promoción ([promociones.md](promociones.md)); llega solo a clientes que siguen al proveedor y cuenta para el cupo.
- **De un cambio de precio:** al programarlo se puede avisar; el `CAMBIO_PRECIO` sale enseguida y cuenta para el cupo ([cambios-precio.md](cambios-precio.md)).
- **De una visita:** con "Avisar a los clientes la víspera de la visita" prendido, la tarea diaria manda un `VISITA` a las tiendas de la ruta de mañana. Uno por tienda y día, no cuenta para el cupo y se puede silenciar ([preventa.md](preventa.md)).
- **Silenciar:** todo el proveedor o por tipo (productos nuevos, promociones, cambios de precio, avisos). La reposición no se silencia, porque la pidió la tienda.
- **Audiencias:** todos los seguidores, solo clientes, por localidad, por zona de reparto o por lista de precios. Zonas y listas alcanzan solo a clientes; un cliente sin lista propia cuenta en la lista por defecto. Nunca le llega a quien no sigue, silenció o está bloqueado, y sin aparecer en el directorio llega solo a los clientes.
- **Estados:** borrador → programado → enviado → retirado. Se edita un borrador o un programado; se borra solo un borrador; uno enviado solo se retira, y eso también lo saca de la campanita.
- **Programar:** desde mañana y hasta 90 días. Sale a la mañana, desde las 8:00. Con la suscripción vencida vuelve a borrador y se avisa al proveedor.
- **Cupo diario:** lo fija el plan (`LimiteComunicadosDiarios`, 3 por defecto, de 0 a 50; 0 = solo automáticos). Cuenta los enviados, los retirados y los programados de ese día, en hora Argentina. Los automáticos no cuentan.
- **Productos nuevos:** con "Avisar a mis seguidores" al publicar, la tarea diaria junta todo en un solo comunicado, con hasta 20 artículos enlazados. Quitar la publicación la saca del aviso; pausarla lo posterga.
- **"Avisame cuando haya":** en artículos sin stock, sea cliente o no. Al reponerse, la tarea avisa una vez y borra el pedido.
- **Quien no es cliente** ve solo los artículos públicos del comunicado, con los precios que ya ve en el catálogo.
- **Invitar a ser cliente:** desde Seguidores, una vez cada 30 días por tienda. No se puede si ya es cliente, tiene una solicitud pendiente, está bloqueada o el proveedor no aparece en el directorio.
- **Métricas:** alcanzados, leídos, clics y pedidos en 7 días (de tiendas alcanzadas, con algún artículo enlazado, sin cancelados ni rechazados). Se calculan al mostrarlas.

## 2. Datos (Prisma)

- `SeguimientoProveedor`: quién sigue a quién, silencios y última invitación a ser cliente.
- `ComunicadoProveedor`: contenido, audiencia, estado y fechas.
- `ComunicadoDestinatario`: a qué tiendas llegó, si ya se avisó, lectura y clics.
- `AvisoReposicion`: pedidos de "Avisame cuando haya".
- `PublicacionArticulo.AvisarNuevoPendiente` y `PlanSaaS.LimiteComunicadosDiarios`.
- Carpeta pública `comunicados` en Supabase Storage, con una subcarpeta por proveedor.

## 3. API

Ver [API.md](../API.md): `/api/portal-proveedor/{comunicados,seguidores}`, `/api/marketplace/{seguidos,novedades,avisos-reposicion}`, `/api/marketplace/proveedores/[id]/{seguir,preferencias}` y `/api/cron/comunicados`.

Permisos: el proveedor usa el módulo `comunicados`; la tienda, `marketplace`.

## 4. Pantallas

| Quién | Pantalla |
|---|---|
| Proveedor | Comunicados (`/portal-proveedor/comunicados`) con las pestañas Comunicados y Seguidores; casilla "Avisar a mis seguidores" al publicar |
| Tienda | Novedades, con la cantidad sin leer en el menú; Proveedores que sigo; botón Seguir en Explorar, en la ficha del proveedor y en el catálogo filtrado por proveedor; "Avisame cuando haya" |
| SuperAdmin | "Comunicados por día" en el plan |

## 5. Envío y tarea diaria

- Enviar guarda el estado y los destinatarios en una transacción y después crea los avisos de a 1000. Si se corta, la tarea diaria completa lo que falta sin repetir.
- Los cambios de un mismo proveedor van de a uno (bloqueo en PostgreSQL), así dos envíos a la vez no pasan el cupo.
- `GET /api/cron/comunicados` corre todos los días a las 8:00 de Argentina: programados, productos nuevos, reposición y envíos sin terminar. Repetirla no duplica nada. Con el plan actual de Vercel puede arrancar hasta las 8:59.
- La campanita muestra estos avisos solo a quien tiene `marketplace:get`.

## 6. Código

- Dominio: `src/lib/comunicados/` (`audiencia`, `limite`, `envio`, `comunicados`, `metricas`, `imagen`, `seguidores`, `automaticos`, `tareaDiaria`) y `src/lib/marketplace/{seguimiento,novedades}.ts`.
- Pantallas: `src/components/portal-proveedor/comunicados/` y `src/components/marketplace/`.

## 7. Tests

- Unitarios junto al código.
- Concurrencia real: `src/lib/comunicados/comunicados.concurrent.test.ts`, con `COMUNICADOS_DB_TESTS=1`.
- E2E: `e2e/journey/15-seguir-comunicados.spec.ts`.

## 8. Limitaciones

- No hay hora exacta de envío ni reposición en el momento: dependen de una tarea más frecuente (plan de Vercel).
- Los selectores de zonas, listas y artículos usan los permisos de esos módulos: un rol que solo tenga `comunicados` no los ve cargados.
- Una imagen subida y nunca guardada en un borrador queda en la carpeta; no hay limpieza.
- Productos por peso y combos no se anuncian, porque el catálogo no los muestra.
