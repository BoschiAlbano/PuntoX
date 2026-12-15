# FASE 14 — Portal de proveedores, etapa 1: vínculos comerciales (SPEC-PROV-003)

## Estado: ✅ Completada — 14/14 (15/12/2026, Chromium, un worker)

Dos corridas seguidas en verde (14 pasaron cada una, 3,7 y 3,8 min); la segunda prueba la idempotencia (cancela el vínculo que dejó la primera, reusa el cliente y el proveedor local). El comercio proveedor lo creó a mano Albano en `/admin/tenants/new` (el `SA_PASSWORD` de `.env.e2e` no era el del SuperAdmin); el `global-setup` lo detecta por login y no toca al SuperAdmin.

## Objetivo

Recorrer, con **dos comercios a la vez** (cada uno en su contexto de navegador), el ciclo de vida de un vínculo entre un proveedor y una tienda: invitación → página pública → aceptación → suspensión y reactivación → búsqueda por CUIT → cancelación → nueva solicitud → aprobación. La spec 9 (pedidos) va a sumar tests a esta misma fase.

## Archivos

- `e2e/journey/13-portal-proveedores.spec.ts` — la fase (en serie, un login por comercio).
- `e2e/fixtures/e2e-tenant.ts` — `E2E_PROVEEDOR` (nuevo) y `E2E_TENANT.cuit`.
- `e2e/fixtures/auth.ts` — `loginAsE2EProveedor` y el fixture `proveedorPage` (contexto propio, para usarlo junto a `e2ePage`).
- `e2e/fixtures/cuit.ts` — arma y compara CUIT (dígito verificador).
- `e2e/global-setup.ts` — ahora asegura **los dos** comercios: la tienda (`TIENDA`) y el proveedor (`PROVEEDOR`), los dos por `/admin/tenants/new`, idempotente.

## El segundo comercio de prueba

| Campo | Valor |
|---|---|
| Nombre | `Proveedor E2E PuntoX` (también su nombre de fantasía: así lo ve la tienda) |
| Tipo | `PROVEEDOR` (radio "Proveedor" de `/admin/tenants/new`; plan: "Plan Básico" si existe para el tipo, si no el primero) |
| Administrador | `admin_prov_e2e` · `admin.prov.e2e@puntox-test.com` |
| Contraseña | la misma de `admin_e2e` (`E2E_ADMIN_PASSWORD` de `.env.e2e`; no hay variable nueva) |
| Razón social / dirección | `Proveedor E2E S.R.L.` / `Av. Proveedor 456, Buenos Aires` |
| CUIT | `30-71500002-0` |

CUIT de la tienda E2E: `30-71500001-2` (la tienda nacía con el placeholder `00000000000`, que no vale). CUIT válido que no es de nadie, para la búsqueda sin resultado: `30-71500003-9`. Los tres tienen dígito verificador correcto (`e2e/fixtures/cuit.ts`) y no chocan con los de la Fase 6.

Si no se puede usar el SuperAdmin, el comercio se puede crear a mano en `/admin/tenants/new` con esos datos (tipo Proveedor, "Definir la contraseña ahora" con la contraseña del admin E2E).

## Preparación (tests sin número, idempotentes)

1. **El proveedor completa el onboarding** — un comercio nuevo cae en `/onboarding`; se avanza por los 6 pasos (el de proveedor suma "Perfil comercial") y se finaliza. Si ya lo completó, no hace nada.
2. **El proveedor tiene sus datos y su CUIT** — `/configuracion` (razón social, dirección, provincia → departamento → localidad) y `/configuracion/fiscal` (condición IVA y CUIT), solo si falta.
3. **La tienda tiene un CUIT válido** — `/configuracion/fiscal`; solo el CUIT (la condición IVA de la tienda no se toca porque define sus facturas).
4. **Sin vínculo vivo de una corrida anterior** — si la tienda tiene con el proveedor E2E un vínculo `PENDIENTE`, `APROBADO` o `SUSPENDIDO`, lo cancela desde "Mis proveedores" (uno `BLOQUEADO` lo reactiva antes el proveedor por la API). Así la fase se puede repetir.

## Tests

- [x] **14.1** Una tienda no ve "Tiendas vinculadas" en el menú y `/portal-proveedor/vinculos` la devuelve a `/dashboard` (su API: 403); un proveedor no ve "Mis proveedores", `/compras/marketplace/proveedores` lo devuelve a `/dashboard` y su API da 403.
- [x] **14.2** El proveedor crea (o reusa) el cliente **"Tienda E2E Vinculada"** con el CUIT de la tienda, abre su ficha y en la sección "PuntoX" elige "Invitar a PuntoX" → "Copiar link". Se verifica la respuesta (token de 22 caracteres base64url, link `/invitacion/{token}`, vence a 30 días), el portapapeles (permiso `clipboard-read`) y la pestaña Invitaciones ("Vigente", canal "Link").
- [x] **14.3** Sin sesión, `/invitacion/{token}` dice "Proveedor E2E PuntoX te invita a comprarle por PuntoX", ofrece "Ya uso PuntoX: entrar" (con `callbackUrl` al link de aceptación) y "Todavía no uso PuntoX" (o el texto de ayuda si no hay número comercial), y **no** muestra el nombre, el mail ni el CUIT del cliente invitado. La API pública solo devuelve `{ nombre, logo }` y la vigencia.
- [x] **14.4** Desde esa misma página, "Ya uso PuntoX: entrar" lleva al login y **vuelve** a `/compras/marketplace/vincular/{token}`; la tienda elige "Casa Central" y el proveedor local (crear en la primera corrida; después se sugiere el ya asociado) y acepta → "¡Listo! Ya estás vinculado con Proveedor E2E PuntoX." (CUIT coincidente → `APROBADO`). Se ve en "Mis proveedores" ("Vinculado"), en "Tiendas vinculadas" del proveedor ("Vinculada", con su cliente y la sucursal), en Invitaciones ("Usada") y en la ficha ("Tienda en PuntoX · Vinculada", sin botón de invitar).
- [x] **14.5** La invitación usada, abierta sin sesión, dice "La invitación venció. Pedile una nueva a tu proveedor." (igual que un token inventado); con sesión de tienda, "La invitación venció o ya se usó…"; un proveedor que abre el link ve "Esta función es solo para tiendas".
- [x] **14.6** El proveedor suspende con motivo "Deuda vencida" (sin motivo el botón está deshabilitado) → la tienda ve "Suspendido: Deuda vencida"; al reactivar vuelve a "Vinculado".
- [x] **14.7** La tienda busca por CUIT: el suyo y uno válido inexistente → "No encontramos un proveedor con ese CUIT."; el del proveedor E2E → su perfil público (solo las 6 claves de D10), "Tu vínculo con este proveedor: Vinculado" y sin "Solicitar ser cliente".
- [x] **14.8** La tienda cancela el vínculo (con motivo) → "Cancelado"; el proveedor ya no la ve en "Tiendas vinculadas", su cliente sigue y la ficha dice "Tienda en PuntoX · Cancelada. Podés invitarla de nuevo."
- [x] **14.9** La tienda vuelve a solicitar desde la búsqueda por CUIT (sucursal, mensaje, proveedor local) → "Solicitud enviada"; la misma fila queda "Pendiente".
- [x] **14.10** El proveedor la ve en "Solicitudes", abre "Aprobar", el cliente sugerido por CUIT viene elegido, aprueba → "Solicitud aprobada"; los dos ven el vínculo aprobado.

## Hallazgos de la corrida

- **Un comercio creado sin mail no puede guardar su Perfil** (`/configuracion`): la pantalla manda `email: ""` y `PUT /api/configuracion` responde 400 `email: Invalid email address` (`z.string().email().optional().nullable()` rechaza el vacío). Los comercios del `global-setup` nacen con mail; el proveedor creado a mano no. Propuesta: `z.preprocess` que convierta `""` en `null` en `payloadSchema` (`src/app/api/configuracion/route.ts`). La fase lo esquiva cargando el mail del proveedor. No se tocó `src/`.
- **El clic de Playwright en "Invitar a PuntoX" cierra el menú al instante** si el cursor no estaba encima y el foco sigue en "Nombre" (`autoFocus` de la ficha); con `hover()` previo funciona y con teclado también. Probablemente es un artefacto del clic sintético, pero conviene mirarlo a mano en el navegador.

## ⚠️ Datos que deja la fase

- **Proveedor E2E:** el cliente `Tienda E2E Vinculada` (mail `tienda.vinculada.e2e@test.com`, CUIT de la tienda) y el vínculo, que **termina `APROBADO`** (la corrida siguiente lo cancela al empezar). Queda además un historial de invitaciones.
- **Tienda E2E:** el CUIT `30-71500001-2` en su Configuración, el proveedor local `Proveedor E2E S.R.L.` (asociado al comercio en PuntoX; aparece en `/proveedores`) y el vínculo con el proveedor.
- La spec 9 (pedidos) puede apoyarse en ese vínculo aprobado y en su cliente.

## Detalles que conviene saber

- **Logins:** uno por comercio para toda la fase, más el de "Ya uso PuntoX: entrar" (14.4), que es el que prueba el `callbackUrl`. El límite de login es por IP y lo comparten las demás fases; hay un reintento si salta "Demasiados intentos".
- **HeroUI:** el switch tiene el input transparente (clic en `role=switch`); los desplegables dentro de un modal dejan las opciones `aria-hidden` y duplican las opciones en un `<select>` oculto, por eso `elegirOpcion` filtra `[role='option']` visibles.
- **Link de la invitación:** se lee de la respuesta del POST (`url`, `token`) y se contrasta con el portapapeles; el origen del link es el del pedido (`http://localhost:3000`).

## Cómo ejecutar

```bash
npx playwright test e2e/journey/13-portal-proveedores.spec.ts --project=chromium --workers=1
```

Antes: `pnpm dev` levantado y, la primera vez, rutas precompiladas (`/signin`, `/compras/marketplace/proveedores`, `/portal-proveedor/vinculos`, `/invitacion/x`, `/clientes/new`, `/configuracion`). El comercio proveedor tiene que existir (el `global-setup` lo crea con el SuperAdmin si `SA_PASSWORD` es válido; si no, crearlo a mano).

## Dependencias

- Fase 0 (los dos comercios) y Fase 2 (la tienda con su onboarding y su localidad; si falta, el vínculo igual se acepta, pero crear un proveedor local necesita los datos del proveedor, que la fase carga).
- No depende de otras fases ni deja datos que otras usen (salvo la spec 9).
