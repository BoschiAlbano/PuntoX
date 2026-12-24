# Sistema de Notificaciones

Este documento detalla el funcionamiento del sistema de notificaciones en tiempo real para PuntoX, diseñado para alertar a los usuarios y administradores sobre eventos críticos del negocio (como quiebre de stock, límites de crédito, descuadres de caja, etc).

## 1. Arquitectura Técnica

El sistema está construido bajo una arquitectura de "Server State Management" apoyándose fuertemente en las capacidades asíncronas de la DB y del cliente:

- **Base de Datos:** Prisma ORM (`model Notificacion`).
- **Backend:** Next.js Route Handlers (`/api/notificaciones`) - GET (listar), PATCH (marcar leído) y POST (crear evento).
- **Frontend State:** TanStack Query (`useQuery`, `useMutation`).
- **Componente Visual:** `NotificacionesDropdown` que envuelve un popover de HeroUI anclado en `DashboardHeader`.

## 2. Flujo de Emisión de Eventos (Backend)

La responsabilidad de emitir alertas recae 100% sobre el Backend para garantizar seguridad y consistencia.
Cuando ocurre un evento crítico, debes hacer una petición unificada o crear el registro en Prisma.

### Prevenir Spam (Deduplicación)
Para evitar que una alerta que ocurra repetidas veces (como un producto quedándose repetidas veces sin stock durante un cobro) inunde la bandeja del administrador, el modelo soporta las propiedades `EntidadTipo` y `EntidadId`.

**Ejemplo de creación en Backend:**
```typescript
import prisma from "@/DB/prisma";

// En medio del controlador de ventas, al detectar bajo stock:
async function manejarBajoStock(articuloId) {
  // Primero verificamos si YA hay una notificación ACTIVA (no leída) por esto
  const existente = await prisma.notificacion.findFirst({
    where: { 
      TenantId: tenantId, 
      EntidadTipo: "ARTICULO_STOCK", 
      EntidadId: articuloId.toString(), 
      Leida: false 
    }
  });

  if (!existente) {
    // Solo si no existe una alerta pendiente creamos una nueva
    await prisma.notificacion.create({
      data: {
         TenantId: tenantId,
         // Si omitimos UsuarioId, se asume que esta alerta es GLOBAL para el tenant (o al menos los administradores)
         Tipo: "WARNING",
         Titulo: "Stock Crítico Mínimo",
         Mensaje: \`El artículo \${articulo.Descripcion} ha alcanzado su límite mínimo\`,
         EntidadTipo: "ARTICULO_STOCK",
         EntidadId: articuloId.toString(),
         AccionUrl: \`/productos?q=\${articulo.Codigo}\`
      }
    });
  }
}
```

## 3. Flujo de Auto-Resolución (Limpieza Inversa)

El sistema soporta la "Auto-Resolución" para apagar el globo rojo de las notificaciones sin que el usuario tenga que marcarlas manualmente, mejorando drásticamente el UX.

Por ejemplo, si un usuario ingresa mercadería (aumentando el stock por encima del límite), el backend puede "apagar" silenciosamente las notificaciones pendientes:

```typescript
// En el endpoint de agregar stock:
await prisma.notificacion.updateMany({
  where: {
    TenantId: tenantId,
    EntidadTipo: "ARTICULO_STOCK",
    EntidadId: articuloId.toString(),
    Leida: false
  },
  data: { Leida: true }
});
```

## 4. Consumo en Frontend

El archivo principal que orquesta el sistema es el Hook personalizado `useNotificaciones.ts`.
* Configuración actual: **polling cada 30 segundos (`refetchInterval: 30_000`)**, pausado con la pestaña en segundo plano.

Si un usuario marca una alerta como leída, `React Query` invalida automática y localmente la caché utilizando `onSuccess: () => queryClient.invalidateQueries(["notificaciones"])`, actualizando el listado instantáneamente para dar la mejor percepción de velocidad.

## 5. Extensibilidad Futura

Para el futuro, este modelo se puede extender agregando:
- **Websockets (Socket.io) / Server-Sent Events (SSE):** Si en el futuro se necesita que las notificaciones salten en menos de 1 segundo (ej: "Han abierto tu turno de caja en otra PC"), el polling podría reemplazarse por una suscripción constante a Supabase Realtime o Pusher.
- **Canales de envío:** Agregar campos booleanos `SendEmail`, `SendWhatsApp` configurables por el usuario.

## 6. Qué se notifica hoy (actualizado 02/12/2026)

### In-app (`Notificacion`)

| Evento | Para quién | Dónde se genera | `EntidadTipo` |
|---|---|---|---|
| Stock bajo (en o por debajo del mínimo); se resuelve sola al reponer | Comercio | `triggerStockBajoNotifications` / `resolveStockNotifications` (`src/lib/services/notificaciones.ts`) | `ARTICULO_STOCK` |
| Caja abierta sin cerrar (al intentar abrir otra en la sucursal) | Comercio | `POST /api/caja` | `CAJA` |
| Límite del plan alcanzado (sucursales, usuarios o artículos); no se repite mientras esté sin leer | Administradores | `notificarSiAlcanzoLimite` (`src/lib/planes/features.ts`) | `PLAN_LIMITE` |
| Transferencia de stock en camino, recibida con diferencias o anulada ([SPEC-STOCK-001](../../Specs/portal-proveedores/transferencias-stock/spec.md)) | En camino y anulada: usuarios del destino con `transferencias:set` y administradores. Con diferencias: quien envió. Nunca quien hizo la acción | `avisarTransferencia` (`src/lib/stock/transferenciasAvisos.ts`) | `TRANSFERENCIA_STOCK` |
| Vencimiento de la suscripción (7 días, 1 día, vencido, último día de gracia, bloqueo) | Administradores | `src/lib/suscripcion/avisos.ts` | `SUSCRIPCION_VENCIMIENTO` |
| Resumen diario (ventas del día anterior, stock bajo, clientes sobre su límite de crédito, clientes con deuda vencida (esta sección va solo en el email, no en la notificación in-app), cajas con diferencia) | Administradores | `src/lib/resumen/diario.ts` | resumen diario |
| Seguridad: dispositivo nuevo, cuenta bloqueada por intentos, contraseña cambiada por un admin, 2FA activado/desactivado | Usuario afectado y/o administradores | `src/lib/notificaciones/seguridad.ts` | — |
| Reset de tienda hecho por el superadmin | Administradores | `src/lib/tenant/reset.ts` | — |

### Emails (Resend, `src/lib/email/`)

| Email | Cuándo | Interruptor |
|---|---|---|
| Resumen diario | 07:00 (Argentina), solo si hubo ventas el día anterior | `Configuracion.NotificacionesResumenDiario` |
| Cierre de caja (arqueo, ventas por medio de pago, salidas, ganancia) | Al cerrar una caja, en segundo plano | `Configuracion.NotificacionesCierreCaja` |
| Vencimiento de la suscripción | Mismas etapas que la notificación | Siempre |

Los emails de cuenta (recuperar contraseña, invitaciones) los envía Supabase Auth: ver [email-templates/](../email-templates/README.md).
