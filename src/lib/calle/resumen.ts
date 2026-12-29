/**
 * La plata de la calle por persona, para el panel (SPEC-CALLE-003 D13, R7): lo que cobró y gastó en
 * el período, las diferencias del mes y lo que todavía tiene sin rendir. La cantidad de consultas
 * no depende de cuántas personas haya.
 */
import prisma from "@/DB/prisma";
import { nombreDeUsuario, SELECT_NOMBRE_USUARIO } from "@/lib/preventa/preventistas";
import { contenidoDe, loEsperado, SELECT_CONTENIDO, type LineaCobro } from "./rendicion";

interface Rango {
  desde: Date;
  hasta: Date;
}

export async function plataEnLaCalle(p: { tenantId: bigint; rango: Rango; mes: Rango }) {
  const { tenantId } = p;
  const enElPeriodo = { gte: p.rango.desde, lt: p.rango.hasta };
  const [sinRecibir, pagos, gastos, diferencias, paradas] = await Promise.all([
    prisma.rendicionCalle.findMany({
      where: { TenantId: tenantId, Estado: { not: "RECIBIDA" } },
      select: { UsuarioId: true, FechaApertura: true, ...SELECT_CONTENIDO },
    }),
    prisma.formaPago.findMany({
      where: {
        TenantId: tenantId,
        EstaEliminado: false,
        Comprobante: {
          EstaEliminado: false,
          Fecha: enElPeriodo,
          Comprobante_CuentaCorriente: { RendicionCalleId: { not: null } },
        },
      },
      select: { Id: true, TipoPago: true, Monto: true, Comprobante: { select: { UsuarioId: true } } },
    }),
    prisma.gastoCalle.findMany({
      where: { TenantId: tenantId, Fecha: enElPeriodo },
      select: { Monto: true, Rendicion: { select: { UsuarioId: true } } },
    }),
    prisma.rendicionCalle.groupBy({
      by: ["UsuarioId"],
      where: {
        TenantId: tenantId,
        Estado: "RECIBIDA",
        FechaRecepcion: { gte: p.mes.desde, lt: p.mes.hasta },
      },
      _sum: { Diferencia: true },
    }),
    prisma.paradaReparto.groupBy({
      by: ["UsuarioResultadoId"],
      where: { TenantId: tenantId, MarcadaDesdeCalle: true, FechaResultado: enElPeriodo },
      _count: { _all: true },
    }),
  ]);

  interface Persona {
    lineas: LineaCobro[];
    gastos: { monto: number }[];
    diferencia: number;
    paradas: number;
    /** En centavos */
    sinRendir: number;
    desde: Date | null;
  }
  const personas = new Map<bigint, Persona>();
  const de = (id: bigint) => {
    let persona = personas.get(id);
    if (!persona) {
      persona = { lineas: [], gastos: [], diferencia: 0, paradas: 0, sinRendir: 0, desde: null };
      personas.set(id, persona);
    }
    return persona;
  };
  for (const f of pagos) {
    de(f.Comprobante!.UsuarioId).lineas.push({
      id: Number(f.Id),
      tipoPago: f.TipoPago,
      monto: Number(f.Monto),
    });
  }
  for (const g of gastos) de(g.Rendicion.UsuarioId).gastos.push({ monto: Number(g.Monto) });
  for (const d of diferencias) {
    const diferencia = Number(d._sum.Diferencia ?? 0);
    // Quien rindió justo y no tuvo nada en el período no suma una fila en cero
    if (diferencia !== 0) de(d.UsuarioId).diferencia = diferencia;
  }
  for (const g of paradas) {
    if (g.UsuarioResultadoId !== null) de(g.UsuarioResultadoId).paradas = g._count._all;
  }
  for (const r of sinRecibir) {
    const persona = de(r.UsuarioId);
    const { efectivo, cobrado } = loEsperado(contenidoDe(r));
    // Lo que tiene en la mano: las transferencias no las trae
    persona.sinRendir += Math.round((efectivo + cobrado.cheque) * 100);
    if (!persona.desde || r.FechaApertura < persona.desde) persona.desde = r.FechaApertura;
  }

  const usuarios = await prisma.usuario.findMany({
    where: { TenantId: tenantId, Id: { in: [...personas.keys()] } },
    select: SELECT_NOMBRE_USUARIO,
  });
  return usuarios
    .map((u) => {
      const persona = personas.get(u.Id)!;
      const { cobrado, gastado } = loEsperado({
        cambio: 0,
        cobros: [{ lineas: persona.lineas }],
        gastos: persona.gastos,
      });
      return {
        id: Number(u.Id),
        nombre: nombreDeUsuario(u),
        cobrado,
        gastado,
        diferenciaDelMes: persona.diferencia,
        paradas: persona.paradas,
        sinRendir: persona.sinRendir / 100,
        sinRendirDesde: persona.desde,
      };
    })
    .sort((a, b) => b.sinRendir - a.sinRendir || a.nombre.localeCompare(b.nombre, "es"));
}
