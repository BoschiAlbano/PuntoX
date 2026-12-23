/**
 * Página pública de la invitación de un proveedor: /invitacion/[token]
 * (SPEC-PROV-003, D5, D15, R5, R9).
 *
 * Componente de servidor, sin sesión y sin el menú de PuntoX, igual que
 * `/c/[token]`. Muestra solo el nombre y el logo del proveedor y, si la
 * invitación vale, las dos salidas: entrar (vuelve a aceptarla después del
 * login) o pedir el alta por WhatsApp. Un link que no existe, venció, se usó o
 * se revocó muestra siempre lo mismo. El límite por IP es el de la API pública.
 */
import { cache } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import type { NextRequest } from "next/server";
import prisma from "@/DB/prisma";
import {
  LIMITES_PUBLICO,
  consumirLimite,
  ipDelCliente,
} from "@/lib/rateLimit";
import { esValida } from "@/lib/vinculos/invitacion";
import { nombrePublicoProveedor } from "@/lib/vinculos/perfiles";
import { urlInvitacion } from "@/lib/vinculos/urlInvitacion";
import {
  InvitacionPublica,
  type DatosInvitacionPublica,
} from "@/components/marketplace/InvitacionPublica";
import {
  urlLoginParaInvitacion,
  urlWhatsappTiendaNueva,
} from "@/components/marketplace/whatsappInvitacion";

// La página lee headers y la base: nunca se cachea ni se genera de antemano
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Props = { params: Promise<{ token: string }> };

/** Los tokens miden 22 caracteres: uno mucho más largo no puede existir. */
const LARGO_MAXIMO_TOKEN = 64;

/** Origen del pedido (para el link que va en el mensaje); `undefined` si no se sabe. */
function origenDe(h: Headers): string | undefined {
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (!host) return undefined;
  const proto = h.get("x-forwarded-proto") ?? "https";
  return `${proto}://${host}`;
}

/**
 * Límite por IP y lectura de la invitación. Con `cache` corre una sola vez por
 * pedido aunque la usen `generateMetadata` y la página: consume un solo cupo.
 */
const cargar = cache(async (token: string): Promise<DatosInvitacionPublica> => {
  const h = await headers();
  // `ipDelCliente` solo lee los headers: se reutiliza la misma regla que la API pública
  const ip = ipDelCliente({ headers: h } as unknown as NextRequest);
  const limite = await consumirLimite(LIMITES_PUBLICO.invitacion, ip);
  if (!limite.ok) return { estado: "limitado" };

  if (!token || token.length > LARGO_MAXIMO_TOKEN) return { estado: "vencida" };

  const invitacion = await prisma.invitacionVinculo.findUnique({
    where: { Token: token },
    select: { ProveedorTenantId: true, UsadaEn: true, Revocada: true, VenceEn: true },
  });
  if (!invitacion || !esValida(invitacion, new Date())) return { estado: "vencida" };

  // Solo nombre y logo (R9); si ya no es un proveedor activo, no se distingue
  const proveedor = await nombrePublicoProveedor(prisma, invitacion.ProveedorTenantId);
  if (!proveedor) return { estado: "vencida" };

  return {
    estado: "vigente",
    nombre: proveedor.nombre,
    logo: proveedor.logo,
    urlEntrar: urlLoginParaInvitacion(token),
    urlWhatsapp: urlWhatsappTiendaNueva({
      nombreProveedor: proveedor.nombre,
      urlInvitacion: urlInvitacion(token, origenDe(h)),
    }),
  };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token } = await params;
  const datos = await cargar(token);
  const robots = { index: false, follow: false };
  const titulo =
    datos.estado === "vigente"
      ? `${datos.nombre} te invita — Punto X`
      : "Invitación — Punto X";
  return { title: { absolute: titulo }, robots };
}

export default async function PaginaInvitacion({ params }: Props) {
  const { token } = await params;
  const datos = await cargar(token);
  return <InvitacionPublica datos={datos} />;
}
