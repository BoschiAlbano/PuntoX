/**
 * Tarea diaria de comunicados (SPEC-PROV-012: D6, D7, D9, D10, PD7, PQ3; SPEC-CALLE-002: D11).
 *
 * Orden: programados de hoy o atrasados, productos nuevos, reposición, visitas de mañana y envíos
 * sin terminar.
 * Un proveedor que falla no frena a los demás y correrla dos veces no repite nada.
 */
import prisma from "@/DB/prisma";
import { AppErrorClass } from "@/lib/errors/types";
import { notificarAdministradores } from "@/lib/notificaciones/notificar";
import { estadoSuscripcion, suscripcionBloqueada } from "@/lib/suscripcion/vencimiento";
import { fechaArgentina, fechaStringADb } from "@/lib/utils/rangoFechas";
import { enviarProductosNuevos, enviarReposiciones, type ResultadoAutomaticos } from "./automaticos";
import { enviarComunicado, notificarPendientes } from "./envio";
import { enviarAvisosDeVisita } from "./visitas";

/** No empieza nada nuevo pasado este tiempo; la función de Vercel corta a los 60 s. */
export const MS_TAREA = 50_000;

export interface ResultadoTareaDiaria {
  programadosEnviados: number;
  /** Programados que volvieron a borrador por la suscripción vencida. */
  devueltosABorrador: number;
  productosNuevos: number;
  reposiciones: number;
  /** Avisos "Mañana pasa Juan": uno por preventista. */
  avisosDeVisita: number;
  /** Envíos sin terminar que quedaron completos. */
  enviosCompletados: number;
  errores: number;
  /** Se acabó el tiempo: lo que falte sale en la próxima corrida. */
  cortada: boolean;
}

export async function correrTareaDiaria(ahora: Date = new Date()): Promise<ResultadoTareaDiaria> {
  const hasta = new Date(Date.now() + MS_TAREA);
  let errores = 0;

  /** Corre una parte; si falla entera, las siguientes corren igual. */
  const parte = async <T extends { errores: number }>(
    nombre: string,
    vacio: T,
    fn: () => Promise<T>
  ): Promise<T> => {
    if (Date.now() >= hasta.getTime()) return vacio;
    try {
      const r = await fn();
      errores += r.errores;
      return r;
    } catch (error) {
      errores++;
      console.error(`[comunicados] Falló la parte "${nombre}" de la tarea diaria:`, error);
      return vacio;
    }
  };

  const sinAutomaticos: ResultadoAutomaticos = { comunicados: 0, tiendas: 0, errores: 0 };
  const programados = await parte("programados", { enviados: 0, devueltos: 0, errores: 0 }, () =>
    enviarProgramados(ahora, hasta)
  );
  const nuevos = await parte("productos nuevos", sinAutomaticos, () =>
    enviarProductosNuevos({ ahora, hasta })
  );
  const reposiciones = await parte("reposición", sinAutomaticos, () =>
    enviarReposiciones({ ahora, hasta })
  );
  const visitas = await parte("visitas", sinAutomaticos, () => enviarAvisosDeVisita({ ahora, hasta }));
  const pendientes = await parte("envíos sin terminar", { completados: 0, errores: 0 }, () =>
    completarEnvios(hasta)
  );

  return {
    programadosEnviados: programados.enviados,
    devueltosABorrador: programados.devueltos,
    productosNuevos: nuevos.comunicados,
    reposiciones: reposiciones.comunicados,
    avisosDeVisita: visitas.comunicados,
    enviosCompletados: pendientes.completados,
    errores,
    cortada: Date.now() >= hasta.getTime(),
  };
}

/** Programados de hoy (Argentina) o atrasados. Con la suscripción bloqueada vuelven a borrador (PQ3). */
async function enviarProgramados(ahora: Date, hasta: Date) {
  const r = { enviados: 0, devueltos: 0, errores: 0 };
  const hoy = fechaStringADb(fechaArgentina(ahora));
  const programados = await prisma.comunicadoProveedor.findMany({
    where: { Estado: "PROGRAMADO", FechaProgramada: { lte: hoy } },
    orderBy: [{ FechaProgramada: "asc" }, { Id: "asc" }],
    select: {
      Id: true,
      TenantId: true,
      Titulo: true,
      Tenant: { select: { EstaActivo: true, EstaEliminado: true, FechaVencimiento: true } },
    },
  });

  for (const c of programados) {
    if (Date.now() >= hasta.getTime()) break;
    try {
      if (c.Tenant.EstaEliminado || suscripcionBloqueada(estadoSuscripcion(c.Tenant, ahora))) {
        const { count } = await prisma.comunicadoProveedor.updateMany({
          where: {
            Id: c.Id,
            TenantId: c.TenantId,
            Estado: "PROGRAMADO",
            FechaProgramada: { lte: hoy },
          },
          data: { Estado: "BORRADOR", FechaProgramada: null },
        });
        if (count === 0) continue; // lo cambiaron mientras tanto, o ya lo devolvió otra corrida
        r.devueltos++;
        await notificarAdministradores(c.TenantId, {
          tipo: "WARNING",
          titulo: "Un comunicado programado no salió",
          mensaje: `"${c.Titulo}" volvió a borrador porque tu suscripción no está al día. Renovala y volvé a enviarlo.`,
          accionUrl: "/portal-proveedor/comunicados",
        });
        continue;
      }
      await enviarComunicado({
        proveedorTenantId: c.TenantId,
        comunicadoId: c.Id,
        ahora,
        desdeTarea: true,
        hasta,
      });
      r.enviados++;
    } catch (error) {
      // 404 o 409: lo borraron, cancelaron o ya salió por otro lado. No es una falla
      if (error instanceof AppErrorClass && [404, 409].includes(error.statusCode)) continue;
      r.errores++;
      console.error(`[comunicados] Programado ${c.Id} del proveedor ${c.TenantId}:`, error);
    }
  }
  return r;
}

/** Completa los avisos de los enviados que quedaron a medias (R3). */
async function completarEnvios(hasta: Date) {
  const r = { completados: 0, errores: 0 };
  const incompletos = await prisma.comunicadoProveedor.findMany({
    where: { Estado: "ENVIADO", Destinatarios: { some: { Notificado: false } } },
    orderBy: [{ FechaEnvio: "asc" }, { Id: "asc" }],
    select: { Id: true },
  });
  for (const { Id } of incompletos) {
    if (Date.now() >= hasta.getTime()) break;
    try {
      const { pendientes } = await notificarPendientes({ comunicadoId: Id, hasta });
      if (pendientes === 0) r.completados++;
    } catch (error) {
      r.errores++;
      console.error(`[comunicados] No se completó el envío ${Id}:`, error);
    }
  }
  return r;
}
