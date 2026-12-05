# Avisos de vencimiento de la suscripción

**Estado:** 🟢 Implementado (avisos 26/11/2026; gracia y bloqueo 27/11/2026)
**Política:** avisos antes de vencer; al vencer, **7 días de gracia** usando el sistema normal con aviso; al **día 8, bloqueo total** (`src/lib/suscripcion/vencimiento.ts`, `DIAS_GRACIA = 7`).

## Estados de la suscripción

| Estado | Cuándo | Acceso |
|---|---|---|
| `activa` | Sin vencimiento o faltan más de 7 días | Normal |
| `por_vencer` | Vence dentro de 7 días (o hoy) | Normal, con banner |
| `en_gracia` | Venció hace 1 a 7 días | Normal, con banner rojo y botón de WhatsApp |
| `vencida` | Pasó la gracia | **Bloqueado**: la API responde 403 `SUSCRIPCION_BLOQUEADA`, el login lo rechaza y los conectados van a `/suscripcion-vencida` |
| `desactivada` | `Tenant.EstaActivo = false` ("Desactivar" en el panel del superadmin) | **Bloqueado** igual |

El superadmin nunca se bloquea. Al renovar, el acceso vuelve en menos de 30 s (cache de `getAuthContext`).

## Qué se avisa y cuándo

| Etapa | Cuándo (días calendario, hora Argentina) | Email | Notificación in-app | Banner |
|---|---|---|---|---|
| `7d` | faltan 2 a 7 días | ✅ | ✅ `WARNING` | ✅ |
| `1d` | vence mañana | ✅ | ✅ `WARNING` | ✅ |
| `vencido` | vence hoy o venció hace menos de 7 días (con la fecha de bloqueo) | ✅ | ✅ `ERROR` | ✅ |
| `ultimo_dia` | último día de gracia | ✅ | ✅ | ✅ |
| `bloqueado` | el día del bloqueo | ✅ | ✅ | — |

- Cada etapa se envía **una sola vez por fecha de vencimiento**. Si el cron se
  saltea un día, se envía la etapa vigente.
- Al **renovar** (SuperAdmin › Renovar, +30 días) cambia `FechaVencimiento` y
  arranca un ciclo nuevo de avisos. Al día o en gracia, se suma desde el
  vencimiento; si ya estaba bloqueado, desde hoy.
- Después del aviso de bloqueo no se envían más emails (evita avisos viejos).

## Destinatarios

- Usuarios del comercio con perfil **ADMINISTRADOR**, no eliminados ni
  bloqueados, con email real (se excluyen los internos `@puntox.com`).
- Si ninguno tiene email real: el email del comercio (`Configuracion.Email`).
- La notificación in-app se crea para cada administrador (`UsuarioId`).
- El banner del dashboard se muestra solo a administradores, desde 7 días
  antes; se puede ocultar hasta el día siguiente.

## Piezas

| Archivo | Rol |
|---|---|
| `src/lib/suscripcion/vencimiento.ts` | Días restantes (hora AR), etapa, textos, link de WhatsApp |
| `src/lib/suscripcion/avisos.ts` | Proceso diario: destinatarios, email, notificación, deduplicación |
| `src/lib/email/send.ts` / `layout.ts` | Envío vía API de Resend y layout HTML de los emails de la app |
| `src/app/api/cron/suscripciones/route.ts` | Endpoint del cron (protegido con `CRON_SECRET`) |
| `src/components/dashboard/SuscripcionBanner.tsx` | Banner en el dashboard |
| `vercel.json` | Cron diario `0 12 * * *` (09:00 Argentina) |

La deduplicación usa `Notificacion` con `EntidadTipo = "SUSCRIPCION_VENCIMIENTO"`
y `EntidadId = "<tenantId>:<YYYY-MM-DD vencimiento>:<etapa>"`.

## Variables de entorno (Vercel › Settings › Environment Variables)

| Variable | Obligatoria | Uso |
|---|---|---|
| `RESEND_API_KEY` | Sí (para emails) | API key de Resend con *Sending access* a `mail.puntox.com.ar`. Sin ella no se envían emails (las notificaciones in-app sí se crean). |
| `NEXT_PUBLIC_WHATSAPP_RENOVACION` | Recomendada | Número para el botón "Renovar por WhatsApp", con código de país y sin `+` (ej. `5493511234567`). Sin él, el email dice "Contactá a PuntoX" y el banner no muestra botón. Requiere redeploy al cambiarla. |
| `CRON_SECRET` | Sí (producción) | Vercel la envía como `Authorization: Bearer …` al ejecutar el cron. |
| `EMAIL_FROM` | No | Remitente. Default: `PuntoX <no-reply@mail.puntox.com.ar>`. |

## Probar manualmente

En local (sin `CRON_SECRET`, solo desde localhost):

```bash
curl http://localhost:3000/api/cron/suscripciones
```

Devuelve `{ revisados, avisos: [{ tenantId, etapa, destinatarios, email }] }`.

## Relacionado

- Los pagos se arreglan por fuera (sin pasarela) y el superadmin renueva desde
  `/admin/tenants/[id]`.
- `GET /api/admin/check-subscriptions` (aviso al SuperAdmin) es solo para
  superadmin desde el 27/11/2026.
