/**
 * Aviso de visita (SPEC-CALLE-002 D11, PD11): a la mañana, "Mañana pasa Juan" a los clientes con
 * PuntoX de la ruta de mañana. Un comunicado por preventista y uno solo por tienda y día: si la
 * tarea corre dos veces, o se cortó a la mitad, no repite nada.
 */
import prisma from "@/DB/prisma";
import type { Prisma } from "../../../prisma/generated/prisma";
import { clientesDeCartera } from "@/lib/preventa/cartera";
import { filtroPreventista, preventistasDelComercio } from "@/lib/preventa/preventistas";
import { tocaVisita } from "@/lib/preventa/ruta";
import { estadoSuscripcion, suscripcionBloqueada } from "@/lib/suscripcion/vencimiento";
import { fechaDbAString, rangoDiaArgentina, sumarDias } from "@/lib/utils/rangoFechas";
import { nombrePublicoProveedor } from "@/lib/vinculos/perfiles";
import { resolverAudiencia } from "./audiencia";
import { recortarTexto, type ResultadoAutomaticos } from "./automaticos";
import {
  bloquearComunicados,
  guardarDestinatarios,
  notificarPendientes,
  OPCIONES_TX,
} from "./envio";

const TITULO_MAXIMO = 80;

/** Proveedores con el módulo y el aviso prendidos, y la suscripción al día. */
async function proveedoresQueAvisan(ahora: Date): Promise<bigint[]> {
  const proveedores = await prisma.tenant.findMany({
    where: {
      Tipo: "PROVEEDOR",
      EstaActivo: true,
      EstaEliminado: false,
      PerfilProveedor: { ModuloPreventaActivo: true, AvisarVisita: true },
    },
    orderBy: { Id: "asc" },
    select: { Id: true, EstaActivo: true, FechaVencimiento: true },
  });
  return proveedores
    .filter((p) => !suscripcionBloqueada(estadoSuscripcion(p, ahora)))
    .map((p) => p.Id);
}

/** Cliente → preventista de los que se visitan ese día. */
async function rutaPorCliente(tenantId: bigint, fecha: string): Promise<Map<bigint, number>> {
  const cartera = await prisma.carteraCliente.findMany({
    where: {
      TenantId: tenantId,
      Preventista: filtroPreventista(tenantId),
      PersonaCliente: { Persona: clientesDeCartera(tenantId) },
    },
    select: {
      PersonaClienteId: true,
      PreventistaUsuarioId: true,
      DiasVisita: true,
      FrecuenciaSemanas: true,
      FechaReferencia: true,
    },
  });
  return new Map(
    cartera
      .filter((c) =>
        tocaVisita(
          {
            diasVisita: c.DiasVisita,
            frecuenciaSemanas: c.FrecuenciaSemanas,
            fechaReferencia: fechaDbAString(c.FechaReferencia),
          },
          fecha,
        ),
      )
      .map((c) => [c.PersonaClienteId, Number(c.PreventistaUsuarioId)]),
  );
}

/** Tiendas de la ruta que quieren el aviso y todavía no lo recibieron hoy, por preventista. */
async function tiendasPorAvisar(
  tx: Prisma.TransactionClient,
  tenantId: bigint,
  ruta: Map<bigint, number>,
  ahora: Date,
): Promise<Map<number, bigint[]>> {
  const audiencia = await resolverAudiencia(tx, {
    proveedorTenantId: tenantId,
    tipo: "VISITA",
    audiencia: "CLIENTES",
    refIds: [],
    ahora,
  });
  const porAvisar = new Map<number, bigint[]>();
  if (audiencia.length === 0) return porAvisar;

  const hoy = rangoDiaArgentina(ahora);
  const [vinculos, avisadas] = await Promise.all([
    tx.vinculoComercial.findMany({
      where: { ProveedorTenantId: tenantId, Estado: { in: ["APROBADO", "SUSPENDIDO"] } },
      orderBy: { TiendaTenantId: "asc" },
      select: { TiendaTenantId: true, PersonaClienteId: true },
    }),
    tx.comunicadoDestinatario.findMany({
      where: {
        Comunicado: {
          TenantId: tenantId,
          Tipo: "VISITA",
          FechaEnvio: { gte: hoy.desde, lt: hoy.hasta },
        },
      },
      select: { TiendaTenantId: true },
    }),
  ]);
  const quieren = new Set(audiencia.map((t) => t.tiendaTenantId));
  const yaAvisadas = new Set(avisadas.map((d) => d.TiendaTenantId));
  for (const { TiendaTenantId: tienda, PersonaClienteId: cliente } of vinculos) {
    const preventista = cliente === null ? undefined : ruta.get(cliente);
    if (preventista === undefined || !quieren.has(tienda) || yaAvisadas.has(tienda)) continue;
    porAvisar.set(preventista, [...(porAvisar.get(preventista) ?? []), tienda]);
  }
  return porAvisar;
}

/** Los avisos de un proveedor, en una transacción. Devuelve los comunicados creados. */
async function crearAvisos(tenantId: bigint, ahora: Date) {
  const manana = sumarDias(rangoDiaArgentina(ahora).fecha, 1);
  const ruta = await rutaPorCliente(tenantId, manana);
  if (ruta.size === 0) return [];
  const [preventistas, proveedor] = await Promise.all([
    preventistasDelComercio(prisma, tenantId),
    nombrePublicoProveedor(prisma, tenantId),
  ]);
  const nombreDe = new Map(preventistas.map((p) => [p.id, p.nombre]));

  return prisma.$transaction(async (tx) => {
    await bloquearComunicados(tx, tenantId);
    const creados: { id: bigint; tiendas: number }[] = [];
    for (const [preventista, tiendas] of await tiendasPorAvisar(tx, tenantId, ruta, ahora)) {
      const nombre = nombreDe.get(preventista) ?? "tu preventista";
      const deQuien = proveedor ? ` de ${proveedor.nombre}` : "";
      const { Id } = await tx.comunicadoProveedor.create({
        data: {
          TenantId: tenantId,
          Tipo: "VISITA",
          Titulo: recortarTexto(`Mañana pasa ${nombre}`, TITULO_MAXIMO),
          Mensaje: `Mañana pasa ${nombre}${deQuien}. Si querés, dejá tu pedido armado.`,
          Audiencia: "CLIENTES",
          Estado: "ENVIADO",
          FechaEnvio: ahora,
          // Los automáticos no usan el cupo del día
          Automatico: true,
        },
        select: { Id: true },
      });
      await guardarDestinatarios(tx, Id, tiendas);
      creados.push({ id: Id, tiendas: tiendas.length });
    }
    return creados;
  }, OPCIONES_TX);
}

export async function enviarAvisosDeVisita(p: {
  ahora: Date;
  hasta: Date;
}): Promise<ResultadoAutomaticos> {
  const resultado: ResultadoAutomaticos = { comunicados: 0, tiendas: 0, errores: 0 };
  for (const tenantId of await proveedoresQueAvisan(p.ahora)) {
    if (Date.now() >= p.hasta.getTime()) break;
    try {
      for (const { id, tiendas } of await crearAvisos(tenantId, p.ahora)) {
        resultado.comunicados++;
        resultado.tiendas += tiendas;
        // Ya está confirmado: lo que no se avise ahora lo completa el último paso de la tarea
        await notificarPendientes({ comunicadoId: id, hasta: p.hasta }).catch((error) =>
          console.error(`[comunicados] Avisos pendientes del comunicado ${id}:`, error),
        );
      }
    } catch (error) {
      resultado.errores++;
      console.error(`[comunicados] Avisos de visita del proveedor ${tenantId}:`, error);
    }
  }
  return resultado;
}
