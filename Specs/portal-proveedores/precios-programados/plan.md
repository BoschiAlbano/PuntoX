# SPEC-PREC-001 — Plan de implementación

> **Estado (28/12/2026):** 🟢 **ejecutado y cerrado**; aprobado por Albano, con las [tareas](task.md) y las cinco propuestas. Las decisiones y correcciones ya están en la [spec](spec.md) 1.2.0.
>
> Relevado sobre `master` en `91daef9` (incluye SPEC-PROV-012 y SPEC-PROV-013).

**Objetivo:** que cualquier comercio pueda programar un cambio de precios para una fecha, que quede el historial de los cambios masivos y que las tiendas clientes vean antes lo que va a cambiar.

**Arquitectura:**

- **Cálculo:** `src/lib/precios/cambioPrecio.ts`, funciones puras. Lo usan la vista previa, "Aplicar ahora" y "Programar".
- **Aplicación:** `src/lib/precios/aplicar.ts`, por lotes. Lo usan la tarea diaria y "Aplicar ahora".
- **Alta, cancelación e historial:** `src/lib/precios/cambios.ts`.
- **Lado tienda:** `src/lib/marketplace/cambiosDePrecio.ts`, qué cambio le toca a cada cliente.

**Fuera del alcance:** programar por hora, deshacer un cambio aplicado y el historial de los precios que cambian las compras o la ficha del artículo.

## Decisiones de Albano (28/12/2026)

Aprobó las cinco propuestas.

| # | Pregunta | Propuesta |
|---|---|---|
| **PQ1** | Hoy "+8 % en las listas" sube el **porcentaje de ganancia**, no el precio: con costo $1.000 y ganancia 30 %, el precio pasa de $1.300 a $1.324, no a $1.404. Los ejemplos de la spec suponen que sube el precio. ¿Lo dejamos así? | **Sí, sin cambiar la regla.** Para subir todo un 8 % ya está "+8 % al costo", que recalcula las listas con su margen. Se corrigen los ejemplos de la spec. La alternativa es sumar la opción "Precio final": es más cómoda para el proveedor, pero agranda esta spec. |
| **PQ2** | Un artículo tiene +5 % programado para el lunes y se le programa +8 % para el jueves. ¿El segundo se suma al primero? | **No.** Los dos se calculan sobre el precio de hoy y gana el último: $1.000 termina en $1.080, no en $1.134. Es lo que ya dice la spec (D8). La vista previa lo aclara antes de confirmar. |
| **PQ3** | El proveedor avisó que los precios suben el lunes y después **cancela** el cambio. ¿Qué ven las tiendas? | **La novedad pasa a decir "Este cambio se canceló"** y el aviso desaparece del carrito. No sale otro comunicado, para no gastar el cupo del día. |
| **PQ4** | El cambio se aplica solo, a la madrugada. ¿Le avisamos al comercio? | **Sí, en la campanita:** "Se actualizaron los precios de 40 artículos. 3 habían cambiado y 1 se omitió". Sin esto, lo que hay que revisar queda escondido en la pantalla. |
| **PQ5** | ¿Hasta cuándo se puede programar? La spec no pone límite. | **Hasta 90 días**, igual que los comunicados y las promociones. |

## Correcciones a la spec

Son faltantes que aparecieron al compararla con el código. No cambian lo que ya decidiste.

1. **"Aplicar ahora" también avisa si hay algo programado.** Si hoy subís un precio y el lunes corre un cambio calculado la semana pasada, el lunes el precio puede **bajar**. La spec avisa solo al programar.
2. **El costo nunca llega a las tiendas.** El detalle guarda el costo y la regla puede decir "+8 % al costo". La novedad, el catálogo y el carrito muestran solo el precio de la lista del cliente.
3. **Permiso para avisar:** "Avisar a mis clientes" pide además `comunicados:set`. Si no, un empleado que solo carga precios podría mandar comunicados.
4. **A quién se avisa:** si el cambio es de una sola lista, la audiencia propuesta son los clientes de esa lista. Al resto no le cambia nada.
5. **Qué ve cada tienda en la novedad:** solo los artículos publicados que puede ver y que cambian en su lista. Quien no es cliente ve el aviso sin importes. El comunicado enlaza hasta 20 artículos publicados; sin ninguno publicado, no se puede avisar.
6. **El aviso llega a los clientes que siguen al proveedor**, como todos los comunicados. El formulario dice "Le llega a N tiendas".
7. **Cambio a medio aplicar:** no se puede cancelar. "Aplicar ahora" sobre uno programado le pone la fecha de hoy, así que, si se corta, la tarea diaria lo termina.
8. **Los lotes no parten un artículo:** su costo y sus listas cambian juntos.
9. **Borrar un producto:** el historial no lo impide. Al borrarlo definitivamente se van sus renglones y quedan los totales del cambio.
10. **Artículos dados de baja:** no se programan. En "Aplicar ahora" siguen permitidos, como hoy.
11. **Con una promoción vigente**, el aviso dice "El precio de lista sube el 07/12 a $10.800", porque la tienda está viendo el precio promocional.

## Restricciones globales

- **R1:** el precio nuevo se calcula en el servidor al programar y no se recalcula al aplicar.
- **R2:** un renglón aplicado no se vuelve a aplicar, aunque corran a la vez la tarea y "Aplicar ahora".
- **R5:** nada toca pedidos enviados, facturas ni presupuestos.
- **R6:** los tests actuales de `actualizar-masivo` pasan sin cambiar lo que esperan.
- **R7:** el comercio sale de la sesión; en la tarea, del propio cambio. Todo `UPDATE` filtra por `TenantId`.
- **Migración:** solo de agregado, con autorización explícita y en la base de prueba. Nunca un reset.
- **Cierre:** un solo commit, cuando Albano lo pida, y la suite E2E completa.

## Punto de partida

| Tema | Hoy |
|---|---|
| Cálculo | Está escrito dos veces: en la ruta y en `useActualizarPrecios.ts`. Solo comparten el redondeo. |
| Escritura | Un `UPDATE` por precio, en una transacción y sin orden fijo: puede cruzarse con una compra (pendiente en el ROADMAP). |
| Vista previa | En el navegador, sobre la grilla. Trae hasta 9.999 artículos. |
| Ficha del producto | Al guardar borra y vuelve a crear sus filas de `PrecioLista`: el Id de la fila no sirve como referencia. |
| Comunicados | `CAMBIO_PRECIO` ya existe como tipo manual y se puede silenciar. El envío "guardar y después mandar" está hecho en `promociones/aviso.ts`. |
| Suba de precio con el carrito abierto | Resuelta en la spec 16: si el total subió, el pedido no se envía y la tienda decide. |
| Permisos y menú | `/productos/...` ya exige `productos:page`. No hacen falta claves nuevas. |

## Decisiones de implementación

- **PD1 — Datos:** §5.1 de la spec, más `FechaInicioAplicacion` en `CambioPrecio` (corrección 7), `Tenant.UltimoNumeroCambioPrecio` para el número y `ComunicadoId` único con `SetNull`. El detalle referencia al artículo y a la lista con borrado en cascada (corrección 9), nunca a la fila de `PrecioLista`.
- **PD2 — Migración `…_cambios_precio`:** dos tablas, un enum y una columna con valor 0 en `Tenant`. No toca datos.
- **PD3 — Cálculo:** `calcularCambio({ articulos, regla })` devuelve los renglones y las advertencias con los mismos textos de hoy. La ruta y el hook dejan sus copias y usan esta. En el detalle se guardan solo los renglones que cambian algo.
- **PD4 — Aplicar ahora desde Actualizar precios:** todo o nada, como hoy: bloquea los artículos por Id, calcula, escribe los precios y guarda el historial en una transacción. Las escrituras van agrupadas en pocas sentencias en lugar de una por precio. La respuesta conserva sus campos y suma `cambioId`.
- **PD5 — Aplicar uno programado:** cada lote (unos 500 renglones, sin partir artículos) es una transacción:
  1. bloquea la fila del cambio y controla que siga `PROGRAMADO`;
  2. bloquea los artículos por Id ascendente, en el mismo orden y modo que las compras;
  3. compara el precio actual con el anterior y escribe el nuevo;
  4. marca cada renglón `APLICADO`, `HABIA_CAMBIADO` u `OMITIDO` (artículo dado de baja, lista inactiva o borrada, o sin precio en esa lista).

  Sin renglones pendientes, cuenta los resultados y pasa a `APLICADO`. Un choque con otra operación reintenta el lote.
- **PD6 — Tarea diaria:** `5 3 * * *` (00:05 Argentina), en orden de fecha y número, con un presupuesto de 45 segundos. Un cambio que falla no frena a los demás comercios, pero sí a los siguientes del mismo comercio, para respetar el orden. Como Vercel no reintenta, hay un **repaso a las 05:00**, `/api/cron/precios-programados?repaso=1` (`0 8 * * *`), que termina lo que haya quedado antes de abrir.
- **PD7 — Vista previa:** la grilla sigue calculando al instante, ahora con la función compartida. `POST …/vista-previa` responde lo que el navegador no sabe: cuántos artículos cambian, cuántos se omiten, cuáles ya tienen algo programado y a cuántas tiendas les llega el aviso.
- **PD8 — Alta programada:** valida la fecha (de mañana a 90 días, hora Argentina), calcula y guarda cambio, detalle y comunicado en una transacción. Si no cambia ningún precio, 422.
- **PD9 — Aviso:** título "Cambio de precios desde el lunes 07/12" y mensaje "Actualizamos los precios de 40 artículos". Sale después de guardar. Sin cupo, 429, no se guarda nada y el formulario conserva lo escrito. Si el envío falla, el cambio queda guardado y la pantalla dice cómo quedó el aviso. La parte común con promociones pasa a `src/lib/comunicados/`.
- **PD10 — Lado tienda:** `cambiosDeClientes()` trae en una consulta, para los artículos de la página, el próximo cambio programado en la lista del cliente que modifique su precio de hoy. El ítem del catálogo y el del carrito suman `cambioPrecio: { fecha, precio, sube }`; solo clientes.
- **PD11 — Novedad:** suma `cambioPrecio` con la fecha, el estado y la tabla paginada de antes y después, según la lista de la tienda y lo que puede ver.
- **PD12 — Pantallas:**
  - **Actualizar precios:** el modal suma "Aplicar ahora" o "Programar para", la descripción, los avisos de superposición y, para el proveedor, "Avisar a mis clientes".
  - **Cambios de precio:** `GenericTable` con filtro por estado, detalle paginado con filtro "Había cambiado" y "Omitidos", y las acciones Cancelar y Aplicar ahora. Si ya se avisó a las tiendas, la confirmación lo recuerda.

## Riesgos

| Riesgo | Cómo se cubre |
|---|---|
| Cambiar sin querer el resultado de la actualización de hoy | Primero un test que fija los resultados actuales; recién después se mueve el cálculo (T02). |
| Aplicar dos veces o cruzarse con una compra | Bloqueos de PD5 y prueba de concurrencia en PostgreSQL. |
| Cambio muy grande (9.999 artículos y varias listas) | Escrituras agrupadas, lotes, presupuesto de tiempo y repaso. Se mide en la T11. |
| Mostrarle a la tienda el costo u otra lista | Un solo lector (PD10) y tests de campos cerrados. |
| El historial ocupa lugar: una actualización de todo el catálogo guarda miles de filas | Se guardan solo los renglones que cambian. Se mide en la T11 y, si hace falta, la limpieza de lo viejo va al ROADMAP. |
| Límite de tareas programadas de Vercel: se pasa de 7 a 9 | Confirmarlo en el plan contratado antes del deploy. Si no entran, el repaso se suma a una tarea existente. |
| Chocar con el compañero (specs 13 y 18) | Se cruza poco: catálogo, carrito, `schema.prisma` y `vercel.json`. Avisarle y traer `master` al empezar y antes del cierre. |

**Para el ROADMAP, fuera de esta spec:** el ajuste por monto fijo no acepta más de $500, porque comparte el tope de 500 % de los porcentajes.

## Puntos de control

1. **Después de T01:** migración revisada y, con autorización, aplicada.
2. **Después de T05:** programar, aplicar, cancelar y la tarea diaria, validados antes de hacer pantallas.
3. **Al cierre:** concurrencia, E2E completa y revisión visual en computadora y celular.
