/**
 * Comunicados automáticos (SPEC-PROV-012: D9, D10, PD6, PQ1, PQ5): productos nuevos y reposición.
 *
 * Crear el comunicado y limpiar lo que lo originó (la marca de la publicación o el pedido de
 * aviso) van en la misma transacción, bajo el lock del proveedor: correrlos dos veces, o dos a
 * la vez, no repite nada.
 */
import prisma from "@/DB/prisma";
import type { Prisma } from "../../../prisma/generated/prisma";
import { armarCatalogoGeneral } from "@/lib/marketplace/catalogo";
import { disponibleEnDeposito } from "@/lib/marketplace/stock";
import { estadoSuscripcion, suscripcionBloqueada } from "@/lib/suscripcion/vencimiento";
import { resolverAudiencia } from "./audiencia";
import { bloquearComunicados, guardarDestinatarios, notificarPendientes } from "./envio";

/** Artículos que enlaza un comunicado (D9). */
export const MAXIMO_ARTICULOS = 20;
const TITULO_MAXIMO = 80;
/** Productos que se nombran en el mensaje y largo de cada nombre. */
const NOMBRES_EN_MENSAJE = 5;
const NOMBRE_MAXIMO = 60;
/** Tiendas que consultan su catálogo a la vez en la reposición. */
const TIENDAS_A_LA_VEZ = 5;

const OPCIONES_TX = { timeout: 30_000, maxWait: 10_000 } as const;

export interface ResultadoAutomaticos {
  comunicados: number;
  tiendas: number;
  errores: number;
}

/** Artículo que el catálogo puede mostrar; los demás no se anuncian. */
const ARTICULO_ACTIVO = {
  EstaEliminado: false,
  TipoVenta: "UNIDAD",
  EsCombo: false,
} satisfies Prisma.ArticuloWhereInput;

const PUBLICACION_ACTIVA = {
  EstaEliminado: false,
  Visibilidad: { not: "PAUSADA" },
  Articulo: ARTICULO_ACTIVO,
} satisfies Prisma.PublicacionArticuloWhereInput;

const PUBLICACION_MARCADA = {
  ...PUBLICACION_ACTIVA,
  AvisarNuevoPendiente: true,
} satisfies Prisma.PublicacionArticuloWhereInput;

const seAcaboElTiempo = (hasta: Date) => Date.now() >= hasta.getTime();

/** Recorta con "…" sin dejar un emoji partido ni un espacio suelto. */
export function recortarTexto(texto: string, max: number): string {
  const limpio = texto.trim();
  if (limpio.length <= max) return limpio;
  const corte = limpio.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, "");
  return `${corte.trimEnd()}…`;
}

/** "Yerba 1 kg, Azúcar y 13 más." a partir de los primeros nombres y el total. */
function mensajeProductosNuevos(nombres: string[], total: number): string {
  const primeros = nombres.slice(0, NOMBRES_EN_MENSAJE).map((n) => recortarTexto(n, NOMBRE_MAXIMO));
  const resto = total - primeros.length;
  if (resto > 0) return `Ya podés ver ${primeros.join(", ")} y ${resto} más.`;
  const ultimo = primeros.pop();
  return `Ya podés ver ${primeros.length > 0 ? `${primeros.join(", ")} y ${ultimo}` : ultimo}.`;
}

/** Proveedores no eliminados con la suscripción al día y alguna publicación que cumpla `alguna`. */
async function proveedoresAlDia(alguna: Prisma.PublicacionArticuloWhereInput, ahora: Date) {
  const proveedores = await prisma.tenant.findMany({
    where: { Tipo: "PROVEEDOR", EstaActivo: true, EstaEliminado: false, Publicaciones: { some: alguna } },
    orderBy: { Id: "asc" },
    select: {
      Id: true,
      EstaActivo: true,
      FechaVencimiento: true,
      PerfilProveedor: { select: { DepositoPedidosId: true } },
    },
  });
  return proveedores.filter((p) => !suscripcionBloqueada(estadoSuscripcion(p, ahora)));
}

/** Avisa lo ya confirmado. Si falla no lanza: los pendientes los completa el último paso de la tarea. */
async function avisar(comunicadoId: bigint, hasta: Date): Promise<void> {
  try {
    await notificarPendientes({ comunicadoId, hasta });
  } catch (error) {
    console.error(`[comunicados] Avisos pendientes del comunicado ${comunicadoId}:`, error);
  }
}

// ─── Productos nuevos (D9, PQ5) ──────────────────────────────────────────────

/** Un comunicado por proveedor con todo lo marcado. Las pausadas conservan la marca. */
export async function enviarProductosNuevos(p: {
  ahora: Date;
  hasta: Date;
}): Promise<ResultadoAutomaticos> {
  const resultado: ResultadoAutomaticos = { comunicados: 0, tiendas: 0, errores: 0 };
  for (const proveedor of await proveedoresAlDia(PUBLICACION_MARCADA, p.ahora)) {
    if (seAcaboElTiempo(p.hasta)) break;
    try {
      const creado = await crearProductosNuevos(proveedor.Id, p.ahora);
      if (!creado) continue;
      resultado.comunicados++;
      resultado.tiendas += creado.tiendas;
      await avisar(creado.comunicadoId, p.hasta);
    } catch (error) {
      resultado.errores++;
      console.error(`[comunicados] Productos nuevos del proveedor ${proveedor.Id}:`, error);
    }
  }
  return resultado;
}

function crearProductosNuevos(
  proveedorTenantId: bigint,
  ahora: Date
): Promise<{ comunicadoId: bigint; tiendas: number } | null> {
  return prisma.$transaction(async (tx) => {
    await bloquearComunicados(tx, proveedorTenantId);

    const marcadas = await tx.publicacionArticulo.findMany({
      where: { ...PUBLICACION_MARCADA, TenantId: proveedorTenantId },
      orderBy: { Id: "asc" },
      select: {
        Id: true,
        ArticuloId: true,
        Visibilidad: true,
        Articulo: { select: { Descripcion: true } },
      },
    });
    if (marcadas.length === 0) return null; // otra corrida ya las mandó

    const publicas = marcadas.filter((m) => m.Visibilidad === "PUBLICA");
    const audiencia = await resolverAudiencia(tx, {
      proveedorTenantId,
      tipo: "NUEVO_PRODUCTO",
      audiencia: "SEGUIDORES",
      refIds: [],
      ahora,
    });
    const destinatarios = publicas.length > 0 ? audiencia : audiencia.filter((t) => t.esCliente);

    await tx.publicacionArticulo.updateMany({
      where: { TenantId: proveedorTenantId, Id: { in: marcadas.map((m) => m.Id) } },
      data: { AvisarNuevoPendiente: false },
    });
    if (destinatarios.length === 0) return null;

    const ordenadas = [...publicas, ...marcadas.filter((m) => m.Visibilidad !== "PUBLICA")];
    // El mensaje es el mismo para todos: si llega a un no cliente, solo nombra lo público (R2)
    const nombrables = destinatarios.every((t) => t.esCliente) ? ordenadas : publicas;
    const total = marcadas.length;

    const { Id } = await tx.comunicadoProveedor.create({
      data: {
        TenantId: proveedorTenantId,
        Tipo: "NUEVO_PRODUCTO",
        Titulo: `Sumamos ${total} ${total === 1 ? "producto" : "productos"}`,
        Mensaje: mensajeProductosNuevos(
          nombrables.map((m) => m.Articulo.Descripcion),
          total
        ),
        ArticuloIds: ordenadas.slice(0, MAXIMO_ARTICULOS).map((m) => m.ArticuloId),
        Audiencia: "SEGUIDORES",
        Estado: "ENVIADO",
        FechaEnvio: ahora,
        Automatico: true,
      },
      select: { Id: true },
    });
    await guardarDestinatarios(
      tx,
      Id,
      destinatarios.map((t) => t.tiendaTenantId)
    );
    return { comunicadoId: Id, tiendas: destinatarios.length };
  }, OPCIONES_TX);
}

// ─── Reposición (D10, PQ1) ───────────────────────────────────────────────────

/** Un comunicado por publicación que volvió a tener stock, solo a quienes pidieron el aviso. */
export async function enviarReposiciones(p: {
  ahora: Date;
  hasta: Date;
}): Promise<ResultadoAutomaticos> {
  const { ahora, hasta } = p;
  const resultado: ResultadoAutomaticos = { comunicados: 0, tiendas: 0, errores: 0 };
  const conAvisos = { ...PUBLICACION_ACTIVA, AvisosReposicion: { some: {} } };

  for (const proveedor of await proveedoresAlDia(conAvisos, ahora)) {
    if (seAcaboElTiempo(hasta)) break;
    const deposito = proveedor.PerfilProveedor?.DepositoPedidosId;
    if (deposito === undefined) continue;
    try {
      const publicaciones = await publicacionesConStock(proveedor.Id, deposito);
      const { tiendasPorPublicacion, errores } = await tiendasQueLoVen({
        proveedorTenantId: proveedor.Id,
        publicaciones,
        ahora,
        hasta,
      });
      resultado.errores += errores;

      for (const publicacion of publicaciones) {
        const tiendas = tiendasPorPublicacion.get(publicacion.Id);
        if (!tiendas) continue;
        if (seAcaboElTiempo(hasta)) break;
        const creado = await crearReposicion(proveedor.Id, publicacion, tiendas, ahora);
        if (!creado) continue;
        resultado.comunicados++;
        resultado.tiendas += creado.tiendas;
        await avisar(creado.comunicadoId, hasta);
      }
    } catch (error) {
      resultado.errores++;
      console.error(`[comunicados] Reposición del proveedor ${proveedor.Id}:`, error);
    }
  }
  return resultado;
}

interface PublicacionRepuesta {
  Id: bigint;
  ArticuloId: bigint;
  descripcion: string;
}

/**
 * Publicaciones con avisos y algo disponible en el depósito. Es solo un descarte en bloque: si
 * hay stock para cada tienda lo decide después su catálogo.
 */
async function publicacionesConStock(
  proveedorTenantId: bigint,
  depositoId: bigint
): Promise<PublicacionRepuesta[]> {
  const publicaciones = await prisma.publicacionArticulo.findMany({
    where: { ...PUBLICACION_ACTIVA, TenantId: proveedorTenantId, AvisosReposicion: { some: {} } },
    orderBy: { Id: "asc" },
    select: {
      Id: true,
      ArticuloId: true,
      Articulo: { select: { Descripcion: true, DescuentaStock: true } },
    },
  });
  if (publicaciones.length === 0) return [];
  const stocks = await prisma.articuloStock.findMany({
    where: {
      TenantId: proveedorTenantId,
      SucursalId: depositoId,
      ArticuloId: { in: publicaciones.map((x) => x.ArticuloId) },
    },
    select: { ArticuloId: true, Stock: true, CantidadReservada: true, CantidadEnCalle: true },
  });
  const porArticulo = new Map(stocks.map((s) => [s.ArticuloId, s]));
  return publicaciones
    .filter((x) => !x.Articulo.DescuentaStock || disponibleEnDeposito(porArticulo.get(x.ArticuloId)) > 0)
    .map((x) => ({ Id: x.Id, ArticuloId: x.ArticuloId, descripcion: x.Articulo.Descripcion }));
}

/**
 * Para cada publicación, las tiendas que pidieron el aviso y cuyo catálogo ya no dice "Sin
 * stock". Una consulta de catálogo por tienda, con todos sus artículos juntos.
 */
async function tiendasQueLoVen(p: {
  proveedorTenantId: bigint;
  publicaciones: PublicacionRepuesta[];
  ahora: Date;
  hasta: Date;
}): Promise<{ tiendasPorPublicacion: Map<bigint, bigint[]>; errores: number }> {
  const tiendasPorPublicacion = new Map<bigint, bigint[]>();
  let errores = 0;
  if (p.publicaciones.length === 0) return { tiendasPorPublicacion, errores };

  const articuloDe = new Map(p.publicaciones.map((x) => [x.Id, x.ArticuloId]));
  const avisos = await prisma.avisoReposicion.findMany({
    where: {
      PublicacionId: { in: [...articuloDe.keys()] },
      TiendaTenant: { Tipo: "TIENDA", EstaActivo: true, EstaEliminado: false },
    },
    orderBy: { Id: "asc" },
    select: { TiendaTenantId: true, PublicacionId: true },
  });
  const pedidas = new Map<bigint, bigint[]>();
  for (const a of avisos) {
    pedidas.set(a.TiendaTenantId, [...(pedidas.get(a.TiendaTenantId) ?? []), a.PublicacionId]);
  }

  const tiendas = [...pedidas];
  for (let i = 0; i < tiendas.length && !seAcaboElTiempo(p.hasta); i += TIENDAS_A_LA_VEZ) {
    await Promise.all(
      tiendas.slice(i, i + TIENDAS_A_LA_VEZ).map(async ([tienda, publicacionIds]) => {
        try {
          const { data } = await armarCatalogoGeneral(prisma, {
            tiendaTenantId: tienda,
            filtros: {
              proveedorId: Number(p.proveedorTenantId),
              articuloIds: publicacionIds.map((id) => articuloDe.get(id)!),
            },
            limit: publicacionIds.length,
            ahora: p.ahora,
          });
          for (const item of data) {
            if (item.stock.tipo === "SIN_STOCK") continue;
            const id = BigInt(item.publicacionId);
            tiendasPorPublicacion.set(id, [...(tiendasPorPublicacion.get(id) ?? []), tienda]);
          }
        } catch (error) {
          errores++;
          console.error(`[comunicados] Catálogo de la tienda ${tienda} para reposición:`, error);
        }
      })
    );
  }
  return { tiendasPorPublicacion, errores };
}

function crearReposicion(
  proveedorTenantId: bigint,
  publicacion: PublicacionRepuesta,
  tiendas: bigint[],
  ahora: Date
): Promise<{ comunicadoId: bigint; tiendas: number } | null> {
  return prisma.$transaction(async (tx) => {
    await bloquearComunicados(tx, proveedorTenantId);
    // Se releen: otra corrida los pudo mandar, o la tienda pudo quitar el suyo
    const avisos = await tx.avisoReposicion.findMany({
      where: { PublicacionId: publicacion.Id, TiendaTenantId: { in: tiendas } },
      select: { Id: true, TiendaTenantId: true },
    });
    if (avisos.length === 0) return null;

    const { Id } = await tx.comunicadoProveedor.create({
      data: {
        TenantId: proveedorTenantId,
        Tipo: "REPOSICION",
        Titulo: recortarTexto(`Volvió a haber ${publicacion.descripcion.trim()}`, TITULO_MAXIMO),
        Mensaje: `Ya hay stock de ${publicacion.descripcion.trim()}. Nos pediste que te avisemos.`,
        ArticuloIds: [publicacion.ArticuloId],
        Audiencia: "PIDIERON_AVISO",
        Estado: "ENVIADO",
        FechaEnvio: ahora,
        Automatico: true,
      },
      select: { Id: true },
    });
    await guardarDestinatarios(
      tx,
      Id,
      avisos.map((a) => a.TiendaTenantId)
    );
    await tx.avisoReposicion.deleteMany({ where: { Id: { in: avisos.map((a) => a.Id) } } });
    return { comunicadoId: Id, tiendas: avisos.length };
  }, OPCIONES_TX);
}
