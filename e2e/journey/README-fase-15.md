# FASE 15 — Seguir proveedores y comunicados (SPEC-PROV-012)

## Objetivo

Recorrer con la tienda y el proveedor E2E, cada uno en su navegador, lo que la [spec](../../Specs/portal-proveedores/seguir-comunicados/spec.md) promete: seguir, enviar un aviso, leerlo desde la campanita, ver las métricas, silenciar, programar y retirar.

## Archivo de test

- `e2e/journey/15-seguir-comunicados.spec.ts`

## Prerequisitos

- Las fases 0 y 14 completas (`13-portal-proveedores.spec.ts` y `14-directorio-verificacion.spec.ts`): la tienda E2E es cliente **aprobado** del proveedor E2E y las "E2E Pub Galletitas Dulces" están publicadas y con stock.
- La migración `20261226230000_comunicados` aplicada y el servidor reiniciado después de aplicarla.
- `SA_PASSWORD` válido en `.env.e2e`: el superadmin sube el límite de comunicados del plan.

## Tareas

- [x] **15.1** El superadmin sube, por la API, el límite de comunicados por día del plan del proveedor (lo usado hoy más 5, con tope de 50). El resto del plan no cambia.
- [x] **15.2** Desde la página del proveedor, la tienda deja de seguirlo y lo vuelve a seguir. El vínculo sigue aprobado.
- [x] **15.3** El proveedor crea un "Aviso" con las galletitas enlazadas, ve "Le llega a N tiendas", confirma y lo envía: alcanza a esas N.
- [x] **15.4** La tienda lo ve "Sin leer" en Novedades y lo abre desde la campanita: el contador baja en uno sin recargar y el aviso queda leído. "Ver" en el artículo suma un clic y abre el catálogo.
- [x] **15.5** El proveedor ve "1 leído · 1 clic" en ese comunicado.
- [x] **15.6** La tienda apaga "Avisos" en "Elegir qué recibir": el siguiente llega a una tienda menos, y a ella no le aparece en Novedades ni en la campanita. Después lo prende y vuelve a contar en la audiencia.
- [x] **15.7** El proveedor programa uno para mañana, lo cancela (vuelve a borrador) y lo borra.
- [x] **15.8** Con las galletitas en stock 0 (por la API), la tienda toca "Avisame cuando haya" y después lo quita. El stock vuelve a su valor.
- [x] **15.9** En celular (390 x 844), el proveedor abre "Nuevo comunicado" desde el menú ≡: ahí no hay botón.
- [x] **15.10** En celular, la tienda ve Novedades y el detalle sin desborde horizontal.
- [x] **15.11** El proveedor retira el primero: desaparece de Novedades y de la campanita, y el link viejo dice "Esta novedad ya no está disponible."

## Limpieza

Corre en el `afterAll`, también si un test falla. Cada paso es independiente y, si alguno falla, la corrida lo informa:

- retira los comunicados enviados y borra los borradores y programados cuyo título empieza con `E2E F15`, incluidos los de corridas cortadas. Importa porque otros comercios también siguen a este proveedor;
- quita el aviso de reposición y devuelve el stock, si el 15.8 quedó a mitad;
- deja a la tienda siguiendo al proveedor, sin nada silenciado, y controla que el vínculo siga `APROBADO`;
- devuelve el límite del plan y controla que el plan quede igual que al empezar.

Si se **mata** el proceso, el `afterAll` no corre: revisar a mano el límite de comunicados del plan del proveedor (`/admin/planes`), porque la corrida siguiente toma como original el que encuentre.

## ⚠️ Datos que deja la fase

- Dos comunicados **retirados** por corrida: un comunicado enviado no se puede borrar. Siguen contando para el cupo de ese día, por eso el 15.1 sube el límite según lo usado. Con el tope de 50 por día alcanza para unas 24 corridas diarias.

## Sin cubrir acá

- El envío del programado, el agrupado de productos nuevos y el aviso de reposición salen de la tarea diaria (`/api/cron/comunicados`): los cubren los tests unitarios.

## Cómo ejecutar

```bash
npx playwright test e2e/journey/15-seguir-comunicados.spec.ts --project=chromium --workers=1
```

Hace un inicio de sesión por rol, más los dos del `global-setup`.
