import { NextRequest, NextResponse } from "next/server";
import prisma from "@/DB/prisma";
import { getAuthContext } from "@/lib/auth/getAuthUser";
import { GET_PERMISSIONS } from "@/lib/constants/comprobantes";
import { handleError } from "@/lib/errors/handler";
import { estadoDeClientes, hoyArgentina } from "@/lib/cuentaCorriente";

export async function GET(req: NextRequest) {
  try {
    const { tenantId } = await getAuthContext({
      req,
      permission: GET_PERMISSIONS.CLIENTES,
    });
    const tenantIdBigInt = BigInt(tenantId);

    const searchParams = req.nextUrl.searchParams;
    const busqueda = searchParams.get("q")?.trim() || "";

    const where: any = {
      TenantId: tenantIdBigInt,
      EstaEliminado: false,
      Persona_Cliente: { isNot: null },
    };

    // `?Id=`: un cliente puntual (el POS en modo pedido, SPEC-PROV-006)
    const idParam = searchParams.get("Id");
    if (idParam !== null) {
      if (!/^\d+$/.test(idParam)) return NextResponse.json([], { status: 200 });
      where.Id = BigInt(idParam);
    } else if (busqueda) {
      where.OR = [
        { Nombre: { contains: busqueda, mode: "insensitive" } },
        { Apellido: { contains: busqueda, mode: "insensitive" } },
        { Mail: { contains: busqueda, mode: "insensitive" } },
        { Dni: { contains: busqueda, mode: "insensitive" } },
      ];
    }

    // Limitamos a 50 resultados para ser eficientes en ventas
    const clientes = await prisma.persona.findMany({
      where,
      take: 50,
      select: {
        Id: true,
        Nombre: true,
        Apellido: true,
        Dni: true,
        Mail: true,
        Telefono: true,
        Direccion: true,
        Persona_Cliente: {
          select: {
            Id: true,
            ActivarCtaCte: true,
            TieneLimiteCompra: true,
            MontoMaximoCtaCte: true,
            ListaPrecioId: true,
            // La letra de la factura depende de la condición del cliente
            CondicionIvaId: true,
          },
        },
      },
      orderBy: {
        Apellido: "asc",
      },
    });

    // Saldo, vencido y días de atraso con el cálculo único (SPEC-CTA-001, R1).
    // Es de cualquier cliente identificado, tenga o no la cuenta corriente activa
    // (R14, E8): la marca solo decide si el POS le ofrece vender a plazo.
    const estados = await estadoDeClientes(
      prisma,
      tenantIdBigInt,
      clientes.map((c) => c.Id),
      hoyArgentina(),
    );

    const response = clientes.map((c) => {
      const estado = estados.get(c.Id.toString());
      const saldo = estado?.saldo ?? 0;
      const montoMaximo = c.Persona_Cliente?.MontoMaximoCtaCte
        ? Number(c.Persona_Cliente.MontoMaximoCtaCte)
        : 0;
      const tieneLimite = c.Persona_Cliente?.TieneLimiteCompra ?? false;

      return {
        id: Number(c.Id),
        nombre: c.Nombre,
        apellido: c.Apellido,
        nombreCompleto: `${c.Nombre} ${c.Apellido}`,
        dni: c.Dni,
        mail: c.Mail,
        // Para compartir el comprobante por WhatsApp (SPEC-COMP-002, R9)
        telefono: c.Telefono,
        direccion: c.Direccion,
        activarCtaCte: c.Persona_Cliente?.ActivarCtaCte ?? false,
        tieneLimiteCompra: tieneLimite,
        montoMaximoCtaCte: montoMaximo,
        ListaPrecioId: c.Persona_Cliente?.ListaPrecioId ? Number(c.Persona_Cliente.ListaPrecioId) : null,
        condicionIvaId: c.Persona_Cliente?.CondicionIvaId
          ? Number(c.Persona_Cliente.CondicionIvaId)
          : null,
        saldoActual: Number(saldo.toFixed(2)),
        // Deuda vencida y días del atraso más viejo (aviso informativo del POS, R6)
        vencido: Number((estado?.vencido ?? 0).toFixed(2)),
        diasAtraso: estado?.diasAtraso ?? 0,
        margenDisponible: tieneLimite
          ? Number((montoMaximo - saldo).toFixed(2))
          : null,
      };
    });

    return NextResponse.json(response, { status: 200 });
  } catch (error) {
    return handleError(error);
  }
}
