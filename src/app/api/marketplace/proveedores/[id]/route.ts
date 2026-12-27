/**
 * GET /api/marketplace/proveedores/[id] — página de un proveedor para la tienda
 * (SPEC-PROV-004 §5.2, D7, D17, R1, R2; SPEC-PROV-011 R1, D11, F2, F4).
 *
 * `[id]` es el comercio del proveedor. Se ve en dos casos:
 *  - la tienda es su cliente (vínculo `APROBADO` o `SUSPENDIDO`): `relacion: "CLIENTE"`;
 *  - el proveedor cumple R1 (verificado, eligió aparecer, suscripción al día, no bloqueó a la
 *    tienda): `relacion: "NO_CLIENTE"`, para poder pedir ser cliente.
 * En cualquier otro caso responde 404, igual que uno inexistente: no revela que existe.
 *
 * `repartoEnTuZona` (SPEC-PROV-007, D14, R7): "Reparte en tu zona: martes y viernes · Corte 18 h",
 * "Tu localidad está fuera de sus zonas de reparto" o `null` (el proveedor no tiene zonas). Para un
 * cliente se calcula con la sucursal de entrega del vínculo (D3); para quien no lo es, sin pasar por
 * `fechaParaPedido`, con la localidad de la sucursal activa o del comercio (D10). La tienda no ve las
 * zonas ni la configuración: solo ese texto.
 *
 * `condiciones` (D11) sale de `condicionesDelProveedor`: lista cerrada, sin depósito de pedidos,
 * listas de precios ni campos internos.
 */
import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/permissions";
import { handleError } from "@/lib/errors/handler";
import { createError } from "@/lib/errors/types";
import { proveedoresVisibles } from "@/lib/marketplace/catalogo";
import { condicionesDelProveedor, whereProveedoresDelDirectorio } from "@/lib/marketplace/directorio";
import {
  leerProveedorDeRuta,
  MENSAJE_PROVEEDOR_NO_ENCONTRADO as MENSAJE_NO_ENCONTRADO,
  seguimientosDe,
} from "@/lib/marketplace/seguimiento";
import { leerZonaDeLaTienda } from "@/lib/marketplace/zonaTienda";
import { fechaParaPedido } from "@/lib/reparto/contexto";
import { textoZonaTienda } from "@/lib/reparto/fechaEntrega";
import { perfilPublicoProveedor } from "@/lib/vinculos/perfiles";

type Params = { params: Promise<{ id: string }> };

const TEXTO_FUERA_DE_ZONA = "Tu localidad está fuera de sus zonas de reparto";

export async function GET(req: NextRequest, { params }: Params) {
  try {
    const { tenantId, sucursalId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.MARKETPLACE,
      tipoComercio: "TIENDA",
    });

    const { id } = await params;
    const proveedorTenantId = leerProveedorDeRuta(id);

    // R2: la tienda es cliente (vínculo visible)...
    const visibles = await proveedoresVisibles(prisma, tenantId);
    const cliente = visibles.find((p) => p.proveedorTenantId === proveedorTenantId);

    // ...o R1: el proveedor está en el directorio (sin caché, R5; excluye a quien bloqueó a la tienda)
    let noCliente: Awaited<ReturnType<typeof perfilPublicoProveedor>> = null;
    if (!cliente) {
      const enDirectorio = await prisma.tenant.findFirst({
        where: {
          AND: [{ Id: BigInt(proveedorTenantId) }, whereProveedoresDelDirectorio({ tiendaTenantId: tenantId })],
        },
        select: { Id: true },
      });
      if (!enDirectorio) throw createError.notFound(MENSAJE_NO_ENCONTRADO);
      noCliente = await perfilPublicoProveedor(prisma, proveedorTenantId);
      if (!noCliente) throw createError.notFound(MENSAJE_NO_ENCONTRADO);
    }

    const vinculo = await prisma.vinculoComercial.findFirst({
      where: { ProveedorTenantId: BigInt(proveedorTenantId), TiendaTenantId: BigInt(tenantId) },
      select: { PersonaClienteId: true, SucursalEntregaId: true, Estado: true },
    });

    // D10 y F4: zona de la tienda (sucursal activa o comercio) para las condiciones
    const [zonaTienda, perfilCondiciones, zonas, seguimientos] = await Promise.all([
      leerZonaDeLaTienda(prisma, { tenantId, sucursalId }),
      prisma.perfilProveedor.findUnique({
        where: { TenantId: BigInt(proveedorTenantId) },
        select: {
          MontoMinimoPedido: true,
          AceptaContraEntrega: true,
          AceptaAnticipado: true,
          DiasEntregaFueraZona: true,
          PreciosPublicos: true,
          EstadoVerificacion: true,
        },
      }),
      prisma.zonaReparto.findMany({
        where: { TenantId: BigInt(proveedorTenantId), EstaEliminado: false },
        select: { Id: true, Nombre: true, DiasReparto: true, Localidades: { select: { LocalidadId: true } } },
      }),
      seguimientosDe(prisma, tenantId, [proveedorTenantId]),
    ]);
    const condiciones = perfilCondiciones
      ? condicionesDelProveedor({
          perfil: {
            montoMinimoPedido: perfilCondiciones.MontoMinimoPedido,
            aceptaContraEntrega: perfilCondiciones.AceptaContraEntrega,
            aceptaAnticipado: perfilCondiciones.AceptaAnticipado,
            diasEntregaFueraZona: perfilCondiciones.DiasEntregaFueraZona,
            preciosPublicos: perfilCondiciones.PreciosPublicos,
          },
          zonas: zonas.map((z) => ({
            id: Number(z.Id),
            nombre: z.Nombre,
            diasReparto: z.DiasReparto,
            localidadIds: z.Localidades.map((l) => Number(l.LocalidadId)),
          })),
          zonaTienda,
        })
      : null;

    const seguimiento = seguimientos.get(proveedorTenantId) ?? null;
    const verificado = perfilCondiciones?.EstadoVerificacion === "VERIFICADO";

    if (cliente) {
      // D14: la localidad sale del vínculo de la tienda de la sesión con este proveedor (D3)
      const repartoEnTuZona =
        vinculo?.PersonaClienteId === null || vinculo?.PersonaClienteId === undefined
          ? null
          : textoZonaTienda(
              await fechaParaPedido(prisma, {
                proveedorTenantId,
                sucursalEntregaId: vinculo.SucursalEntregaId,
                personaClienteId: vinculo.PersonaClienteId,
                formaEntrega: "REPARTO",
              }),
            );

      return NextResponse.json({
        id: cliente.proveedorTenantId,
        nombre: cliente.nombre,
        perfil: cliente.perfil
          ? {
              logo: cliente.perfil.logo,
              razonSocial: cliente.perfil.razonSocial,
              nombreFantasia: cliente.perfil.nombreFantasia,
              localidad: cliente.perfil.localidad,
              descripcion: cliente.perfil.descripcion,
            }
          : null,
        estadoVinculo: cliente.estadoVinculo,
        motivoEstado: cliente.motivoEstado,
        disponible: cliente.disponible,
        repartoEnTuZona,
        relacion: "CLIENTE",
        verificado,
        seguimiento,
        condiciones,
      });
    }

    // Quien no es cliente: sin pasar por `fechaParaPedido` (exige un cliente)
    const repartoEnTuZona =
      condiciones?.repartoEnTuZona === true
        ? `Reparte en tu zona: ${condiciones.diasReparto}`
        : condiciones?.repartoEnTuZona === false && zonas.length > 0
          ? TEXTO_FUERA_DE_ZONA
          : null;

    const perfil = noCliente!;
    return NextResponse.json({
      id: perfil.tenantId,
      nombre: perfil.nombreFantasia ?? perfil.razonSocial,
      perfil: {
        logo: perfil.logo,
        razonSocial: perfil.razonSocial,
        nombreFantasia: perfil.nombreFantasia,
        localidad: perfil.localidad,
        descripcion: perfil.descripcion,
      },
      estadoVinculo: vinculo?.Estado ?? null,
      motivoEstado: null,
      disponible: false,
      repartoEnTuZona,
      relacion: "NO_CLIENTE",
      verificado,
      seguimiento,
      condiciones,
    });
  } catch (error) {
    return handleError(error);
  }
}
