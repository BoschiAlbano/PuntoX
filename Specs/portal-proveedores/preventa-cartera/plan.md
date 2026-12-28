# SPEC-CALLE-001 — Plan de implementación

> **Estado (28/12/2026):** ✅ **aprobado por Albano**, con las [tareas](task.md) y las cinco propuestas. Las decisiones y correcciones ya están en la [spec](spec.md) 1.3.0.
>
> Relevado sobre `master` en `c3164c0` (incluye SPEC-PREC-001).

**Objetivo:** que la administración del proveedor active la preventa, arme sus zonas de venta, le asigne a cada cliente un preventista con sus días de visita, y vea la ruta de cada día y un panel.

**Arquitectura:**

- **Reglas puras:** `src/lib/preventa/ruta.ts` (qué clientes tocan hoy y en qué orden) y `ubicacion.ts` (coordenadas de un link).
- **Módulo:** `src/lib/preventa/modulo.ts` (¿está activo?) y `perfiles.ts` (los dos perfiles predefinidos).
- **Datos:** `zonas.ts`, `cartera.ts`, `preventistas.ts` y `panel.ts`, en la misma carpeta. Las rutas solo validan y llaman.
- **Mapa** (si se aprueba PQ1): un componente, `src/components/mapa/`, que después reutilizan las specs 19 y 20.

**Fuera del alcance:** la pantalla del teléfono, las visitas y los pedidos del preventista (spec 19), el repartidor y los cobros (spec 20), las comisiones, y calcular solo el mejor recorrido por las calles.

**Forma de trabajo:** sin agentes, por decisión de Albano (28/12/2026). La sesión principal implementa, prueba y valida cada tarea.

## Decisiones de Albano (28/12/2026)

Aprobó las cinco propuestas.

| # | Pregunta | Propuesta |
|---|---|---|
| **PQ1** | **Acá aparece el primer uso del mapa.** La spec lo dejaba afuera porque suponía una API paga. MapLibre es gratis, pero solo dibuja: las calles salen de otro servicio. ¿Lo sumamos en esta spec? | **Sí, MapLibre con OpenFreeMap:** gratis, sin clave y con uso comercial permitido. Sirve para marcar dónde está un cliente y para ver la ruta del día. No tiene garantía de servicio, así que la dirección del servicio queda en una variable, para cambiarlo sin tocar las pantallas; si se cae, todo lo demás funciona igual. Va en una sola tarea (T10): si preferís esperar, se saca y no frena nada. |
| **PQ2** | Con muchos clientes, pegar un link por cada uno es lento. ¿Sumamos **"Buscar por dirección"**? | **Sí, cliente por cliente**, con el servicio de direcciones del Estado (Georef, `datos.gob.ar`), que no pide clave. Lo probé con "Alsina 150, Bahía Blanca" y devuelve el punto. Propone la ubicación y la persona la confirma. Al servicio va solo la dirección y la localidad, nunca el nombre del cliente. |
| **PQ3** | La spec le da al perfil Preventista la "consulta de artículos". Hoy ese permiso (`productos:get`) también **muestra el costo** y abre Productos. ¿Se lo damos? | **No.** El perfil nace solo con `calle_preventa`. En la spec 19 el preventista ve los artículos desde su propia pantalla, con el precio y sin el costo. |
| **PQ4** | ¿El dueño puede tener cartera? El administrador tiene todos los permisos, así que aparecería siempre en la lista de preventistas aunque no salga a la calle. | **Solo si además le ponés el perfil Preventista.** La lista muestra a quienes tienen el permiso por un perfil. |
| **PQ5** | Si la zona "Centro" pasa de lunes a martes, ¿cambian los días de sus clientes? La spec lo resuelve para el preventista, no para los días. | **No solos.** Al guardar, pregunta "¿Pasar también a los 80 clientes de la zona?", para el preventista y para los días. Los que tengan días distintos a los de la zona se informan antes y no se tocan, salvo que se elija incluirlos. |

## Correcciones a la spec

Faltantes que aparecieron al compararla con el código. No cambian lo que ya decidiste.

1. **Link corto de Google Maps:** el que comparte el teléfono (`maps.app.goo.gl/…`) no trae las coordenadas. El servidor lo abre para obtenerlas, y solo si es de Google.
2. **Orden de la ruta:** es un solo número por cliente, aunque se lo visite dos días. Al reordenar los lunes, se intercambian lugares solo entre los clientes de esa ruta. Si alguno también se visita los jueves, la pantalla avisa que ese orden vale para los dos días.
3. **Frecuencia:** las semanas se cuentan de lunes a domingo. Así, un cliente que se visita lunes y jueves cada 2 semanas cae los dos días en la misma semana. La fecha de referencia propuesta es la próxima visita.
4. **Preventista dado de baja:** un empleado se borra de verdad si no tiene movimientos. En ese caso el cliente queda "Sin preventista". Si está bloqueado o perdió el permiso, se conserva su nombre con el aviso "Ya no es preventista". El panel cuenta los dos casos.
5. **Perfiles con el mismo nombre:** si el comercio ya creó un rol "Preventista", el predefinido se llama "Preventista (PuntoX)". El rol del comercio no se toca.
6. **Editar un rol con el módulo apagado** no debe borrarle los permisos de calle que no se ven en pantalla. El servidor los conserva.
7. **"Invitar a PuntoX"** necesita `vinculos:set`, como hoy. Sin ese permiso, el botón no aparece. Sin CUIT, avisa que falta cargarlo.
8. **"Vendió a su cartera"** suma todo lo vendido a sus clientes de hoy, también lo del local, menos las devoluciones. No es lo que vendió el preventista: eso llega con la spec 19.
9. **"Dar acceso al depósito"** queda en la auditoría, solo sirve para el depósito de pedidos y para usuarios con permiso de calle. Puede tardar hasta 30 segundos en notarse.
10. **Clientes dados de baja** y el Consumidor Final no aparecen en la cartera ni en la ruta. Al reactivar un cliente, vuelve con su cartera.
11. **Panel:** las cargas, los faltantes, los "entregado sin facturar" y las rendiciones necesitan las specs 19 y 20. Se suman ahí, y no se muestran tarjetas vacías.
12. **Hasta la spec 19**, un empleado con el perfil Preventista entra y ve solo el inicio. La pantalla de activación lo aclara.
13. **Fase E2E:** la 14 ya existe; esta es la **18**, `e2e/journey/18-preventa.spec.ts`.

## Restricciones globales

- **R1:** con el módulo apagado, las rutas de preventa responden 403 aunque el usuario tenga el permiso o sea administrador.
- **R2:** prender y apagar no duplica perfiles, no pisa los cambios del comercio y no borra datos.
- **R4:** el comercio sale de la sesión. Clientes, zonas y usuarios que llegan en el pedido se validan contra ese comercio.
- **Tiendas:** no cambia nada para ellas, ni en el menú ni en los roles.
- **Migración:** solo de agregado, con autorización explícita y en la base de prueba. Nunca un reset.
- **Cierre:** un solo commit, cuando Albano lo pida, y la suite E2E completa.

## Punto de partida

| Tema | Hoy |
|---|---|
| Permisos | Se filtran por tipo de comercio, en un solo lugar. Falta el segundo filtro: módulo activo. |
| Datos en pantalla | `/api/auth/me` trae el comercio y su tipo. Hay que sumarle si la preventa está activa. |
| Pantallas | El menú, `ProtectRoute` y el editor de roles ya consultan `modulos.ts`. |
| Clientes | Saldo y vencido de varios clientes en dos consultas (`estadoDeClientes`). La cartera y el panel lo reutilizan. |
| Ventas | `ventas.ts` da el total del comercio, no por cliente. La NC no guarda el cliente: se llega por la factura que corrige. |
| Zonas de reparto | CRUD terminado, con días; sirve de modelo para las de venta. |
| Invitación | Terminada en la spec 6, con WhatsApp. |
| Selección masiva | `GenericCrud` conserva la lógica para seleccionar todos los resultados, pero ninguna pantalla la ofrecía (se perdió en `3aa39f9`). Se repone con "Seleccionar los N", solo donde se pasa `fetchAllIds`. |
| Mapas | No hay nada, ni una política de seguridad que bloquee servicios externos. |

## Decisiones de implementación

- **PD1 — Datos:** §5.1 de la spec, con relaciones reales: `CarteraCliente` se borra con el cliente; el preventista y las zonas pasan a vacío si se borran; las tablas nuevas se borran con el comercio. El nombre de la zona es único entre las activas, sin distinguir mayúsculas (se controla al guardar), para poder reutilizar el de una dada de baja.
- **PD2 — Migración `…_preventa_cartera`:** dos tablas, una columna en `PerfilProveedor` con valor falso y otra opcional en `Perfiles`. No toca datos.
- **PD3 — Módulo activo:** en el servidor, `exigirModuloPreventa(tenantId)` lee la base en cada pedido, sin caché, para que apagarlo rija en el momento. En pantalla, `modulos.ts` recibe `{ tipo, preventaActiva }` y decide menú, acceso y editor de roles.
- **PD4 — Permisos:** `preventa`, `calle_preventa` y `calle_reparto`, con los tres niveles y solo para proveedores. Los perfiles nacen con los tres niveles del suyo.
- **PD5 — Activar:** en la transacción que guarda el perfil comercial, bloqueando su fila: prende y crea los perfiles que falten. Dos clics a la vez no los duplican (`@@unique([TenantId, Clave])`). Si el comercio borró uno, al volver a prender se crea de nuevo.
- **PD6 — Quién es preventista:** `preventistasDelComercio()` es el único lector: usuarios sin baja ni bloqueo, con `calle_preventa:get` en alguno de sus perfiles. Lo usan los selectores, la validación (R3) y el panel.
- **PD7 — Cartera:** el listado sale de los clientes, tengan o no cartera ("Sin asignar"). La acción masiva acepta hasta 2.000 clientes, todo o nada, en pocas sentencias. Asignar una zona completa preventista y días con los de la zona, y se pueden cambiar antes de confirmar.
- **PD8 — Ruta:** `rutaDelDia(clientes, fecha)` es pura. `leerRuta()` trae los clientes. Reordenar manda la lista completa de esa ruta; si cambió mientras tanto, 409 y se recarga.
- **PD9 — Ubicación:** `coordenadasDeLink()` es pura y entiende los formatos comunes. Para un link corto, el servidor sigue hasta 3 redirecciones, solo por `https` y solo a direcciones de Google, con 5 segundos de límite.
- **PD10 — Panel:** una consulta por dato, para toda la cartera, y se agrupa por preventista. `ventasPorCliente()` se suma a `src/lib/analiticas/ventas.ts` con la misma regla de ventas netas. Período: hoy, semana o mes, en hora Argentina.
- **PD11 — Mapa (PQ1):** se carga solo en las pantallas que lo usan. `SelectorUbicacion` mueve un pin y `MapaRuta` muestra los puntos numerados. `NEXT_PUBLIC_MAPA_ESTILO_URL` permite cambiar de servicio. Si no carga, muestra "No se pudo cargar el mapa" y quedan el link y la lista. Conserva los créditos de OpenStreetMap, que son obligatorios. Los puntos se dibujan en el navegador: los clientes no viajan al servicio del mapa.
- **PD12 — Direcciones (PQ2):** `POST …/preventa/ubicacion` consulta Georef desde el servidor, con 5 segundos de límite, y devuelve hasta 5 opciones. Nunca guarda sola.
- **PD13 — Pantallas:** Panel, Zonas de venta, Cartera, Ruta y Preventistas, en el menú "Preventa". En celular, la cartera muestra cliente, preventista y días.

## Riesgos

| Riesgo | Cómo se cubre |
|---|---|
| Cambiar sin querer el menú o los roles de las tiendas | `modulos.ts` sin el dato nuevo responde como hoy; sus tests actuales pasan sin cambiar. |
| Un permiso de calle abre algo de más | Los perfiles nacen solo con su módulo (PQ3), y las rutas nuevas van a los tests de permisos y de tipo de comercio. |
| Panel lento con miles de clientes | Consultas agrupadas. Se mide con 2.000 clientes; esa prueba escribe datos en la base y se hace con autorización. |
| El servicio del mapa o de direcciones deja de funcionar | Son ayudas: nada depende de ellos para guardar. |
| Abrir un link pegado por el usuario desde el servidor | Solo direcciones de Google, verificadas en cada redirección (PD9), con tests de rechazo. |
| Georef no encuentra la calle o la ubica mal | Es una propuesta que la persona confirma. No verifiqué cuánto cubre fuera de las ciudades ni si limita la cantidad de consultas. |
| Chocar con el compañero (spec 13) | Coinciden `schema.prisma`, `permissions.ts` y `Sidebar.tsx`. Avisarle antes de migrar y traer `master` al empezar y al cerrar. |

## Puntos de control

1. **Después de T01:** migración revisada y, con autorización, aplicada.
2. **Después de T08:** toda la parte del servidor, validada antes de hacer pantallas.
3. **Al cierre:** E2E completa y revisión visual en computadora y celular.
