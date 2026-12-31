/**
 * La oficina y la plata de la calle (SPEC-CALLE-003 D10, D12, D15, D16, PQ2, PQ3, PD7, PD8): dar
 * cambio, anular un cobro y recibir la rendición. Todo lo hace el cajero de turno.
 *
 * Orden de bloqueos: caja → rendición → numeración de recibos. Las escrituras de recibir van en
 * bloque: la cantidad de consultas no depende de cuántos cobros haya.
 */
import type { EstadoRendicion, Prisma } from "../../../prisma/generated/prisma";
import prisma from "@/DB/prisma";
import {
  consultarSesionCaja,
  exigirCajaParaEscritura,
  nombreResponsable,
  type SesionCaja,
} from "@/lib/caja/sesionCaja";
import { SET_PERMISSIONS, TIPO_COMPROBANTE_VENTA, TIPO_PAGO } from "@/lib/constants/comprobantes";
import { configurarTimeoutLocks } from "@/lib/db/lock";
import { createError } from "@/lib/errors/types";
import { notificarAdministradores, notificarUsuarios } from "@/lib/notificaciones/notificar";
import { formatearPesos } from "@/lib/pedidos/numero";
import { MENSAJE_PREVENTA_APAGADA } from "@/lib/preventa/modulo";
import {
  filtroPreventista,
  filtroRepartidor, filtroVendedor,
  nombreDeUsuario,
  SELECT_NOMBRE_USUARIO,
} from "@/lib/preventa/preventistas";
import {
  emitirReciboARendir,
  ingresarRecibosEnCaja,
  sumarFlujosACaja,
  type FlujoCaja,
} from "@/lib/services/comprobantes";
import { bloquearContador, getNextNumeroComprobante } from "@/lib/services/contadores";
import type { RecibirRendicionInput } from "@/lib/validations/rendicion.schema";
import { empleadoDe } from "./cargas";
import { linksDeFotos } from "./foto";
import {
  bloquearRendicionAbierta,
  contenidoDe,
  hayCajaAbierta,
  leerContenido,
  loEsperado,
  SELECT_CONTENIDO,
} from "./rendicion";

type Tx = Prisma.TransactionClient;

export interface Cajero {
  tenantId: bigint;
  usuarioId: bigint;
}

const OPCIONES_TX = { timeout: 30_000, maxWait: 10_000 } as const;
const RECIBO = TIPO_COMPROBANTE_VENTA.CUENTA_CORRIENTE_CLIENTE;
const centavos = (n: number) => Math.round(n * 100);

/* ------------------------------ El cajero de turno ------------------------------ */

/** Quien abrió la caja: con la caja compartida, los demás venden pero no reciben (`CAJA-7`). */
const esCajeroDeTurno = (s: SesionCaja) => s.capacidades.operar && s.esResponsable;

/** Bloquea la caja abierta del cajero en el depósito. 409 sin caja, 403 si la abrió otro. */
async function cajaDelCajero(
  tx: Tx,
  cajero: Cajero,
  sucursalId: bigint,
  textos: { sinCaja: string; deOtro: (nombre: string) => string },
): Promise<bigint> {
  if (!(await hayCajaAbierta(tx, cajero.tenantId, sucursalId))) {
    throw createError.conflict(textos.sinCaja, { motivo: "SIN_CAJA" });
  }
  const sesion = await exigirCajaParaEscritura(
    tx,
    { ...cajero, sucursalId },
    { permisoDominio: SET_PERMISSIONS.CAJA },
  );
  if (!esCajeroDeTurno(sesion)) {
    throw createError.forbidden(textos.deOtro(nombreResponsable(sesion.caja) ?? "otra persona"), {
      motivo: "NO_ES_RESPONSABLE",
    });
  }
  return sesion.caja.Id;
}

/** La rendición, bloqueada hasta el final: un cobro, un gasto o un "Rendir" a la vez la esperan. */
async function bloquearRendicion(tx: Tx, tenantId: bigint, id: bigint) {
  await tx.$queryRaw`
    SELECT "Id" FROM "RendicionCalle" WHERE "Id" = ${id} AND "TenantId" = ${tenantId} FOR UPDATE`;
  const rendicion = await tx.rendicionCalle.findFirst({
    where: { Id: id, TenantId: tenantId },
    select: { Id: true, Numero: true, Estado: true, UsuarioId: true, SucursalId: true },
  });
  if (!rendicion) throw createError.notFound("Rendición no encontrada");
  return rendicion;
}

/* ------------------------------ Avisos (después de confirmar) ------------------------------ */

/** Avisa a quien cobró y a la tienda, si usa PuntoX, que esa deuda volvió. Nunca falla. */
async function avisarDeudaDevuelta(
  tenantId: bigint,
  personaId: bigint,
  cobros: { id: bigint; numero: number; clienteId: number; cliente: string; monto: number }[],
  porque: string,
): Promise<void> {
  if (cobros.length === 0) return;
  try {
    await notificarUsuarios(tenantId, [personaId], {
      tipo: "WARNING",
      titulo: "Se anuló un cobro tuyo",
      mensaje: `${cobros.map((c) => `${formatearPesos(c.monto)} de ${c.cliente}`).join(", ")}. ${porque}`,
      entidadTipo: "COBRO_CALLE",
      entidadId: String(cobros[0].id),
    });
    const vinculos = await prisma.vinculoComercial.findMany({
      where: {
        ProveedorTenantId: tenantId,
        PersonaClienteId: { in: cobros.map((c) => BigInt(c.clienteId)) },
        Estado: { in: ["APROBADO", "SUSPENDIDO"] },
      },
      select: {
        TiendaTenantId: true,
        PersonaClienteId: true,
        ProveedorTenant: { select: { Nombre: true } },
      },
    });
    for (const v of vinculos) {
      for (const c of cobros.filter((c) => BigInt(c.clienteId) === v.PersonaClienteId)) {
        await notificarAdministradores(v.TiendaTenantId, {
          tipo: "WARNING",
          titulo: "Tu proveedor anuló un recibo",
          mensaje: `${v.ProveedorTenant.Nombre} anuló el recibo N.º ${c.numero} por ${formatearPesos(c.monto)}: esa deuda vuelve a estar pendiente. ${porque}`,
          entidadTipo: "COBRO_CALLE",
          entidadId: String(c.id),
        });
      }
    }
  } catch (error) {
    console.error("[rendiciones] No se pudo avisar la anulación de un cobro:", error);
  }
}

/* ------------------------------ Anular un cobro (D16) ------------------------------ */

/** Da de baja recibos sin caja: la deuda vuelve sola y dejan de esperar una factura. */
async function anularRecibos(tx: Tx, cajero: Cajero, ids: bigint[], motivo: string): Promise<void> {
  const { count } = await tx.comprobante.updateMany({
    where: { Id: { in: ids }, TenantId: cajero.tenantId, EstaEliminado: false },
    data: { EstaEliminado: true },
  });
  if (count !== ids.length) throw createError.conflict("El cobro ya estaba anulado");
  await tx.comprobante_CuentaCorriente.updateMany({
    where: { Id: { in: ids } },
    data: {
      EsperaFactura: false,
      MotivoAnulacion: motivo,
      FechaAnulacion: new Date(),
      UsuarioAnulacionId: cajero.usuarioId,
    },
  });
}

/** Anula un cobro cargado por error, antes de recibir su rendición. */
export async function anularCobroARendir(cajero: Cajero, id: number, motivo: string) {
  const recibo = await prisma.comprobante_CuentaCorriente.findFirst({
    where: {
      Id: BigInt(id),
      RendicionCalleId: { not: null },
      Comprobante: { TenantId: cajero.tenantId },
    },
    select: {
      Id: true,
      ClienteId: true,
      Persona_Cliente: { select: { Persona: { select: { Nombre: true, Apellido: true } } } },
      Comprobante: { select: { Numero: true, Total: true } },
      RendicionCalle: { select: { Id: true, SucursalId: true, UsuarioId: true } },
    },
  });
  if (!recibo?.RendicionCalle) throw createError.notFound("Cobro no encontrado");
  const { Id: rendicionId, SucursalId, UsuarioId } = recibo.RendicionCalle;

  await prisma.$transaction(async (tx) => {
    await configurarTimeoutLocks(tx);
    await cajaDelCajero(tx, cajero, SucursalId, {
      sinCaja: "Abrí la caja para anular un cobro",
      deOtro: (nombre) => `Los cobros los anula ${nombre}, que tiene la caja abierta`,
    });
    const rendicion = await bloquearRendicion(tx, cajero.tenantId, rendicionId);
    if (rendicion.Estado === "RECIBIDA") throw createError.validation("La rendición ya se recibió");
    await anularRecibos(tx, cajero, [recibo.Id], motivo);
  }, OPCIONES_TX);

  const { Persona } = recibo.Persona_Cliente;
  await avisarDeudaDevuelta(
    cajero.tenantId,
    UsuarioId,
    [
      {
        id: recibo.Id,
        numero: recibo.Comprobante.Numero,
        clienteId: Number(recibo.ClienteId),
        cliente: `${Persona.Nombre} ${Persona.Apellido}`.trim(),
        monto: Number(recibo.Comprobante.Total),
      },
    ],
    `Motivo: ${motivo}`,
  );
  return { id, anulado: true };
}

/* ------------------------------ Cambio (D10) ------------------------------ */

/** A quién se le puede dar cambio: preventistas, repartidores y vendedores del comercio. */
const filtroDeLaCalle = (tenantId: bigint) =>
  ({
    OR: [filtroPreventista(tenantId), filtroRepartidor(tenantId), filtroVendedor(tenantId)],
  }) satisfies Prisma.UsuarioWhereInput;

export async function personasDeLaCalle(tenantId: bigint) {
  const perfil = await prisma.perfilProveedor.findUnique({
    where: { TenantId: tenantId },
    select: { ModuloPreventaActivo: true },
  });
  if (!perfil?.ModuloPreventaActivo) return [];
  const usuarios = await prisma.usuario.findMany({
    where: filtroDeLaCalle(tenantId),
    select: SELECT_NOMBRE_USUARIO,
  });
  return usuarios
    .map((u) => ({ id: Number(u.Id), nombre: nombreDeUsuario(u) }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

/** Sale de la caja y suma a lo que la persona tiene que devolver. */
export async function darCambio(cajero: Cajero, p: { usuarioId: number; monto: number }) {
  const perfil = await prisma.perfilProveedor.findUnique({
    where: { TenantId: cajero.tenantId },
    select: {
      ModuloPreventaActivo: true,
      DepositoPedidosId: true,
      DepositoPedidos: { select: { Nombre: true } },
    },
  });
  if (!perfil?.ModuloPreventaActivo) throw createError.forbidden(MENSAJE_PREVENTA_APAGADA);
  const persona = await prisma.usuario.findFirst({
    where: { AND: [{ Id: BigInt(p.usuarioId) }, filtroDeLaCalle(cajero.tenantId)] },
    select: SELECT_NOMBRE_USUARIO,
  });
  if (!persona) throw createError.validation("Elegí un repartidor, un preventista o un vendedor activo");

  return prisma.$transaction(async (tx) => {
    await configurarTimeoutLocks(tx);
    const sucursalId = perfil.DepositoPedidosId;
    const cajaId = await cajaDelCajero(tx, cajero, sucursalId, {
      sinCaja: `Abrí la caja de ${perfil.DepositoPedidos.Nombre} para dar cambio`,
      deOtro: (nombre) => `El cambio lo da ${nombre}, que tiene la caja abierta`,
    });
    const rendicion = (await bloquearRendicionAbierta(tx, {
      tenantId: cajero.tenantId,
      usuarioId: persona.Id,
      abrir: { sucursalId },
    }))!;
    // El depósito de pedidos cambió con plata en la calle: esa rendición entra en la otra caja
    if (rendicion.sucursalId !== sucursalId) {
      throw createError.conflict(
        `${nombreDeUsuario(persona)} tiene una rendición abierta en otra sucursal: recibila antes de darle cambio`,
      );
    }
    await tx.rendicionCalle.update({
      where: { Id: rendicion.id },
      data: { CambioRecibido: { increment: p.monto } },
    });
    await tx.movimientoRendicion.create({
      data: {
        TenantId: cajero.tenantId,
        RendicionId: rendicion.id,
        CajaId: cajaId,
        Tipo: "CAMBIO",
        TipoPago: TIPO_PAGO.EFECTIVO,
        Monto: p.monto,
        UsuarioCajaId: cajero.usuarioId,
      },
    });
    await sumarFlujosACaja(tx, {
      cajaId,
      tenantId: cajero.tenantId,
      sucursalId,
      flujos: [{ tipoPago: TIPO_PAGO.EFECTIVO, monto: p.monto, esSalida: true }],
    });
    return { rendicion: rendicion.numero, persona: nombreDeUsuario(persona), monto: p.monto };
  }, OPCIONES_TX);
}

/* ------------------------------ Recibir (D12, D15) ------------------------------ */

const MENSAJE_CAMBIO = "La rendición cambió mientras la mirabas: revisala de nuevo";
const MOTIVO_NO_ACREDITADA = "La transferencia no se acreditó";

type Contenido = ReturnType<typeof contenidoDe>;
type Cobro = Contenido["cobros"][number];
type Leido = Awaited<ReturnType<typeof leerContenido>>;

/** Lo que hay que confirmar uno por uno: cada cheque y cada transferencia. */
const mediosPorConfirmar = (cobros: Cobro[]) =>
  cobros.flatMap((c) =>
    c.lineas
      .filter((l) => l.tipoPago !== TIPO_PAGO.EFECTIVO)
      .map((l) => ({ ...l, reciboId: c.id })),
  );

/**
 * Las transferencias que no llegaron (PD8): anula esos recibos y, si tenían otros medios, emite
 * otros con ellos y la misma aplicación. Devuelve los cobros que entran en la caja.
 */
async function sacarNoAcreditadas(
  tx: Tx,
  cajero: Cajero,
  p: { rendicion: { Id: bigint; SucursalId: bigint; UsuarioId: bigint }; contenido: Contenido; leido: Leido; acreditada: (lineaId: number) => boolean },
): Promise<{ entran: Cobro[]; anulados: Cobro[] }> {
  const llego = (l: { id: number; tipoPago: number }) =>
    l.tipoPago !== TIPO_PAGO.TRANSFERENCIA || p.acreditada(l.id);
  const anulados = p.contenido.cobros.filter((c) => !c.lineas.every(llego));
  const entran = p.contenido.cobros.filter((c) => c.lineas.every(llego));
  if (anulados.length === 0) return { entran, anulados };

  await bloquearContador(tx, cajero.tenantId, RECIBO);
  await anularRecibos(tx, cajero, anulados.map((c) => BigInt(c.id)), MOTIVO_NO_ACREDITADA);
  const empleadoId = await empleadoDe(tx, {
    tenantId: cajero.tenantId,
    usuarioId: p.rendicion.UsuarioId,
  });
  for (const cobro of anulados) {
    const lineas = cobro.lineas.filter(llego);
    if (lineas.length === 0) continue;
    const original = p.leido.Cobros.find((c) => Number(c.Id) === cobro.id)!;
    const monto = lineas.reduce((s, l) => s + centavos(l.monto), 0) / 100;
    const numero = await getNextNumeroComprobante(cajero.tenantId, RECIBO, p.rendicion.SucursalId, tx);
    const nuevo = await emitirReciboARendir(tx, {
      tenantId: cajero.tenantId,
      usuarioId: p.rendicion.UsuarioId,
      empleadoId,
      sucursalId: p.rendicion.SucursalId,
      clienteId: original.ClienteId,
      rendicionId: p.rendicion.Id,
      monto,
      formasPago: lineas.map(({ tipoPago, monto }) => ({ tipoPago, monto })),
      numero,
      pedidoId: original.PedidoB2BId ?? undefined,
      facturaImputadaId: original.FacturaImputadaId ?? undefined,
      esperaFactura: original.EsperaFactura || undefined,
    });
    await tx.paradaReparto.updateMany({
      where: { CobroId: original.Id, TenantId: cajero.tenantId },
      data: { CobroId: nuevo.Id },
    });
    entran.push({ ...cobro, id: Number(nuevo.Id), numero, monto, lineas });
  }
  return { entran, anulados };
}

/** Los gastos de la calle pasan a ser gastos de la caja, a nombre de quien los hizo. */
async function ingresarGastos(
  tx: Tx,
  p: { tenantId: bigint; cajaId: bigint; rendicion: { Numero: number; SucursalId: bigint; UsuarioId: bigint }; gastos: Leido["Gastos"] },
): Promise<void> {
  if (p.gastos.length === 0) return;
  const Fecha = new Date();
  const creados = await tx.gasto.createManyAndReturn({
    data: p.gastos.map((g) => ({
      TenantId: p.tenantId,
      SucursalId: p.rendicion.SucursalId,
      CajaId: p.cajaId,
      UsuarioId: p.rendicion.UsuarioId,
      ConceptoGastoId: g.ConceptoId,
      Fecha,
      Descripcion: `${g.Descripcion ?? g.Concepto.Descripcion} (rendición N.º ${p.rendicion.Numero})`,
      Monto: g.Monto,
      EstaEliminado: false,
    })),
    select: { Id: true, Monto: true },
  });
  // Un INSERT de varias filas numera en el orden en que se mandan, y `gastos` viene por Id
  const ids = creados.map((g) => g.Id).sort((a, b) => (a < b ? -1 : 1));
  await tx.formaPago.createMany({
    data: p.gastos.map((g, i) => ({
      GastoId: ids[i],
      TenantId: p.tenantId,
      TipoPago: TIPO_PAGO.EFECTIVO,
      Monto: g.Monto,
      EstaEliminado: false,
    })),
  });
  const vinculados = await tx.$executeRaw`
    UPDATE "GastoCalle" g SET "GastoId" = v.gasto
    FROM unnest(${p.gastos.map((g) => g.Id)}::bigint[], ${ids}::bigint[]) AS v(calle, gasto)
    WHERE g."Id" = v.calle AND g."GastoId" IS NULL`;
  if (vinculados !== p.gastos.length) {
    throw createError.conflict("Un gasto de la rendición ya había entrado en una caja");
  }
}

/** Recibe la rendición en la caja del cajero: entra todo junto, una sola vez (R3). */
export async function recibirRendicion(cajero: Cajero, input: RecibirRendicionInput) {
  const { tenantId, usuarioId } = cajero;
  const donde = await prisma.rendicionCalle.findFirst({
    where: { Id: BigInt(input.id), TenantId: tenantId },
    select: { Id: true, SucursalId: true },
  });
  if (!donde) throw createError.notFound("Rendición no encontrada");

  const hecho = await prisma.$transaction(async (tx) => {
    await configurarTimeoutLocks(tx);
    const cajaId = await cajaDelCajero(tx, cajero, donde.SucursalId, {
      sinCaja: "Abrí la caja para recibir la rendición",
      deOtro: (nombre) => `La rendición la recibe ${nombre}, que tiene la caja abierta`,
    });
    const rendicion = await bloquearRendicion(tx, tenantId, donde.Id);
    if (rendicion.Estado === "RECIBIDA") throw createError.conflict("La rendición ya se recibió");
    if (rendicion.Estado === "ABIERTA" && !input.motivoSinRendir) {
      throw createError.validation("Todavía no la rindió: escribí por qué la recibís igual");
    }
    const leido = await leerContenido(tx, rendicion.Id);
    const contenido = contenidoDe(leido);
    const esperado = loEsperado(contenido);

    // Confirma exactamente lo que vio: si en el medio cobró o se anuló algo, lo revisa de nuevo
    const confirmados = new Map(input.medios.map((m) => [m.formaPagoId, m.confirmado]));
    const medios = mediosPorConfirmar(contenido.cobros);
    if (
      centavos(esperado.efectivo) !== centavos(input.efectivoEsperado) ||
      confirmados.size !== medios.length ||
      !medios.every((m) => confirmados.has(m.id))
    ) {
      throw createError.conflict(MENSAJE_CAMBIO, { motivo: "RENDICION_CAMBIO" });
    }

    const { entran, anulados } = await sacarNoAcreditadas(tx, cajero, {
      rendicion,
      contenido,
      leido,
      acreditada: (id) => confirmados.get(id) === true,
    });
    await ingresarRecibosEnCaja(tx, {
      tenantId,
      sucursalId: rendicion.SucursalId,
      cajaId,
      usuarioId: rendicion.UsuarioId,
      recibos: entran.map((c) => ({
        id: BigInt(c.id),
        numero: c.numero,
        clienteId: BigInt(c.clienteId),
        monto: c.monto,
      })),
    });
    await ingresarGastos(tx, { tenantId, cajaId, rendicion, gastos: leido.Gastos });

    // El cambio vuelve, y lo que falta o sobra queda a nombre de la persona (R8)
    const diferencia = (centavos(input.efectivoRecibido) - centavos(esperado.efectivo)) / 100;
    const chequesQueFaltan = medios.filter(
      (m) => m.tipoPago === TIPO_PAGO.CHEQUE && !confirmados.get(m.id),
    );
    const movimientos = [
      { Tipo: "DEVOLUCION_CAMBIO" as const, TipoPago: TIPO_PAGO.EFECTIVO, Monto: contenido.cambio },
      {
        Tipo: diferencia < 0 ? ("FALTANTE" as const) : ("SOBRANTE" as const),
        TipoPago: TIPO_PAGO.EFECTIVO,
        Monto: Math.abs(diferencia),
      },
      ...chequesQueFaltan.map((c) => ({
        Tipo: "FALTANTE" as const,
        TipoPago: TIPO_PAGO.CHEQUE,
        Monto: c.monto,
      })),
    ].filter((m) => m.Monto > 0);
    if (movimientos.length > 0) {
      await tx.movimientoRendicion.createMany({
        data: movimientos.map((m) => ({
          ...m,
          TenantId: tenantId,
          RendicionId: rendicion.Id,
          CajaId: cajaId,
          UsuarioCajaId: usuarioId,
        })),
      });
    }

    const flujos: FlujoCaja[] = [
      ...entran.flatMap((c) => c.lineas.map((l) => ({ ...l, esSalida: false }))),
      ...contenido.gastos.map((g) => ({
        tipoPago: TIPO_PAGO.EFECTIVO,
        monto: g.monto,
        esSalida: true,
      })),
      ...movimientos.map((m) => ({
        tipoPago: m.TipoPago,
        monto: m.Monto,
        esSalida: m.Tipo === "FALTANTE",
      })),
    ];
    await sumarFlujosACaja(tx, { cajaId, tenantId, sucursalId: rendicion.SucursalId, flujos });

    if (medios.length > 0) {
      await tx.rendicionCalleMedio.createMany({
        data: medios.map((m) => ({
          RendicionId: rendicion.Id,
          ComprobanteId: BigInt(m.reciboId),
          FormaPagoId: BigInt(m.id),
          TipoPago: m.tipoPago,
          Monto: m.monto,
          Confirmado: confirmados.get(m.id)!,
        })),
      });
    }

    const cheques = chequesQueFaltan.reduce((s, c) => s + centavos(c.monto), 0);
    const total = (centavos(diferencia) - cheques) / 100;
    const { count } = await tx.rendicionCalle.updateMany({
      where: { Id: rendicion.Id, TenantId: tenantId, Estado: { not: "RECIBIDA" } },
      data: {
        Estado: "RECIBIDA",
        EfectivoEsperado: esperado.efectivo,
        EfectivoRecibido: input.efectivoRecibido,
        Diferencia: total,
        Observacion: input.observacion ?? null,
        MotivoSinRendir: rendicion.Estado === "ABIERTA" ? input.motivoSinRendir : null,
        FechaRecepcion: new Date(),
        UsuarioRecepcionId: usuarioId,
        CajaId: cajaId,
      },
    });
    if (count === 0) throw createError.conflict("La rendición ya se recibió");
    return { rendicion, esperado, diferencia: total, anulados };
  }, OPCIONES_TX);

  await avisarDeudaDevuelta(
    tenantId,
    hecho.rendicion.UsuarioId,
    // Lo que volvió a la deuda es la transferencia, no los otros medios del recibo
    hecho.anulados.map((c) => ({
      ...c,
      id: BigInt(c.id),
      monto:
        c.lineas
          .filter((l) => input.medios.some((m) => m.formaPagoId === l.id && !m.confirmado))
          .filter((l) => l.tipoPago === TIPO_PAGO.TRANSFERENCIA)
          .reduce((s, l) => s + centavos(l.monto), 0) / 100,
    })),
    `${MOTIVO_NO_ACREDITADA}.`,
  );
  return {
    numero: hecho.rendicion.Numero,
    efectivoEsperado: hecho.esperado.efectivo,
    efectivoRecibido: input.efectivoRecibido,
    diferencia: hecho.diferencia,
    noAcreditadas: hecho.anulados.length,
  };
}

/* ------------------------------ Listado ------------------------------ */

export const contarRendiciones = (tenantId: bigint, sucursalId: bigint, estados: EstadoRendicion[]) =>
  prisma.rendicionCalle.count({
    where: { TenantId: tenantId, SucursalId: sucursalId, Estado: { in: estados } },
  });

/** Las rendiciones de la sucursal, y si esta persona es quien las recibe. */
export async function listarRendiciones(
  cajero: Cajero,
  p: { sucursalId: bigint; estados: EstadoRendicion[]; page: number; limit: number },
) {
  const where = {
    TenantId: cajero.tenantId,
    SucursalId: p.sucursalId,
    Estado: { in: p.estados },
  } satisfies Prisma.RendicionCalleWhereInput;
  const [filas, total, sesion, hayAbierta] = await Promise.all([
    prisma.rendicionCalle.findMany({
      where,
      orderBy: { Id: "desc" },
      skip: (p.page - 1) * p.limit,
      take: p.limit,
      select: {
        Id: true,
        Numero: true,
        Estado: true,
        FechaApertura: true,
        FechaEntrega: true,
        FechaRecepcion: true,
        EfectivoDeclarado: true,
        EfectivoRecibido: true,
        Diferencia: true,
        Observacion: true,
        MotivoSinRendir: true,
        Usuario: { select: SELECT_NOMBRE_USUARIO },
        UsuarioRecepcion: { select: SELECT_NOMBRE_USUARIO },
        ...SELECT_CONTENIDO,
      },
    }),
    prisma.rendicionCalle.count({ where }),
    consultarSesionCaja(prisma, { ...cajero, sucursalId: p.sucursalId }),
    hayCajaAbierta(prisma, cajero.tenantId, p.sucursalId),
  ]);
  const tickets = await linksDeFotos(
    cajero.tenantId,
    filas.flatMap((r) => r.Gastos.flatMap((g) => g.FotoPath ?? [])),
    "entregas",
  );
  const importe = (v: unknown) => (v === null ? null : Number(v));
  return {
    data: filas.map((r) => {
      const contenido = contenidoDe(r);
      return {
        id: Number(r.Id),
        numero: r.Numero,
        estado: r.Estado,
        persona: nombreDeUsuario(r.Usuario),
        desde: r.FechaApertura,
        fechaEntrega: r.FechaEntrega,
        fechaRecepcion: r.FechaRecepcion,
        recibio: r.UsuarioRecepcion ? nombreDeUsuario(r.UsuarioRecepcion) : null,
        efectivoDeclarado: importe(r.EfectivoDeclarado),
        efectivoRecibido: importe(r.EfectivoRecibido),
        diferencia: importe(r.Diferencia),
        observacion: r.Observacion,
        motivoSinRendir: r.MotivoSinRendir,
        ...contenido,
        gastos: contenido.gastos.map((g, i) => ({
          ...g,
          /** Link del ticket: vence a los minutos */
          ticket: tickets.get(r.Gastos[i].FotoPath ?? "") ?? null,
        })),
        esperado: loEsperado(contenido),
      };
    }),
    pagination: { total, page: p.page, limit: p.limit, totalPages: Math.ceil(total / p.limit) },
    caja: {
      abierta: hayAbierta,
      puedeRecibir: esCajeroDeTurno(sesion),
      /** Quién las recibe, si no es esta persona */
      responsable: sesion.esResponsable ? null : nombreResponsable(sesion.caja),
    },
  };
}

export type ListaRendiciones = Awaited<ReturnType<typeof listarRendiciones>>;
export type FilaRendicion = ListaRendiciones["data"][number];
