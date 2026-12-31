"use client";
import { useState, useEffect, useMemo, memo, useCallback } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  BadgePercent,
  Gauge,
  HandCoins,
  Heart,
  MapPinned,
  Megaphone,
  Newspaper,
  PackageCheck,
  Route,
  Smartphone,
  Tags,
  Truck,
  UserPlus,
  UserRoundCheck,
  Users,
} from "lucide-react";
import { SucursalSelector } from "@/components/sucursal";
import {
  SidebarBrand,
  SidebarFooter,
  SidebarFrame,
  SidebarNav,
  type SidebarMenuSection,
} from "@/components/shell/SidebarParts";
import { useUserStore } from "@/store/useUserStore";
import { useQuery } from "@tanstack/react-query";
import { useConfiguracion } from "@/hooks/useConfiguracion";
import { modulosActivos, RUTA_RENDICIONES, rutaPermitida, tipoComercioDe } from "@/lib/tenant/modulos";
import { useCantidadRendiciones } from "@/components/caja/useCantidadRendiciones";
import { PEDIDOS_RESUMEN_QUERY_KEY } from "@/components/portal-proveedor/pedidos/claves";
import {
  pedirSinConfirmar,
  SIN_CONFIRMAR_QUERY_KEY,
} from "@/components/marketplace/pedidos/claves";
import {
  NOVEDADES_SIN_LEER_QUERY_KEY,
  pedirNovedadesSinLeer,
} from "@/components/marketplace/claves-novedades";
import { RUTA_CALLE } from "@/lib/calle/acceso";
import { rutaSoloAdministrador } from "@/components/portal-proveedor/rutasSoloAdministrador";

type MenuSection = SidebarMenuSection;

interface SidebarProps {
  isCollapsed: boolean;
  onClose?: () => void;
}

const MARKETPLACE = "/compras/marketplace";

/** Subpantallas del Marketplace que no tienen ítem propio en el menú → el ítem del que dependen. */
const SUBPANTALLAS: [string, string][] = [
  [`${MARKETPLACE}/proveedores`, `${MARKETPLACE}/proveedores`],
  [`${MARKETPLACE}/vincular`, `${MARKETPLACE}/proveedores`],
  [`${MARKETPLACE}/pedidos`, `${MARKETPLACE}/pedidos`],
  [`${MARKETPLACE}/asociaciones`, `${MARKETPLACE}/pedidos`],
  [`${MARKETPLACE}/productos`, MARKETPLACE],
  [`${MARKETPLACE}/carrito`, MARKETPLACE],
];

const itemActivo = (pathname: string): string =>
  SUBPANTALLAS.find(([ruta]) => pathname === ruta || pathname.startsWith(`${ruta}/`))?.[1] ?? pathname;

const menuSections: MenuSection[] = [
  {
    title: "Principal",
    items: [
      {
        icon: (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={2}
            stroke="currentColor"
            className="w-5 h-5"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="m2.25 12 8.954-8.955c.44-.439 1.152-.439 1.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75M8.25 21h8.25"
            />
          </svg>
        ),
        label: "Dashboard",
        href: "/dashboard",
      },
    ],
  },
  {
    // Solo la ven los comercios proveedor (el filtro por tipo está en el menú filtrado)
    title: "Proveedor",
    items: [
      {
        icon: (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={2}
            stroke="currentColor"
            className="w-5 h-5"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M13.5 21v-7.5a.75.75 0 0 1 .75-.75h3a.75.75 0 0 1 .75.75V21m-4.5 0H2.36m11.14 0H18m0 0h3.64m-1.39 0V9.349M3.75 21V9.349m0 0a3.001 3.001 0 0 0 3.75-.615A2.993 2.993 0 0 0 9.75 9.75c.896 0 1.7-.393 2.25-1.016a2.993 2.993 0 0 0 2.25 1.016c.896 0 1.7-.393 2.25-1.015a3.001 3.001 0 0 0 3.75.614m-16.5 0a3.004 3.004 0 0 1-.621-4.72l1.189-1.19A1.5 1.5 0 0 1 5.378 3h13.243a1.5 1.5 0 0 1 1.06.44l1.19 1.189a3 3 0 0 1-.621 4.72M6.75 18h3.75a.75.75 0 0 0 .75-.75V13.5a.75.75 0 0 0-.75-.75H6.75a.75.75 0 0 0-.75.75v3.75c0 .414.336.75.75.75Z"
            />
          </svg>
        ),
        label: "Perfil comercial",
        href: "/portal-proveedor/perfil",
      },
      {
        // Con su propio permiso de página `vinculos:page` (SPEC-PROV-003, PD10)
        icon: (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={2}
            stroke="currentColor"
            className="w-5 h-5"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M13.19 8.688a4.5 4.5 0 0 1 1.242 7.244l-4.5 4.5a4.5 4.5 0 0 1-6.364-6.364l1.757-1.757m13.35-.622 1.757-1.757a4.5 4.5 0 0 0-6.364-6.364l-4.5 4.5a4.5 4.5 0 0 0 1.242 7.244"
            />
          </svg>
        ),
        label: "Tiendas vinculadas",
        href: "/portal-proveedor/vinculos",
      },
      {
        // Con su propio permiso de página `publicaciones:page` (SPEC-PROV-004, D11)
        icon: (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={2}
            stroke="currentColor"
            className="w-5 h-5"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="m21 7.5-9-5.25L3 7.5m18 0-9 5.25m9-5.25v9l-9 5.25M3 7.5l9 5.25M3 7.5v9l9 5.25m0-9v9"
            />
          </svg>
        ),
        label: "Publicaciones",
        href: "/portal-proveedor/publicaciones",
      },
      {
        // Mismo permiso que Publicaciones: `publicaciones:page` (SPEC-PROV-011, D8)
        icon: <Tags className="w-5 h-5" strokeWidth={2} />,
        label: "Categorías",
        href: "/portal-proveedor/categorias",
      },
      {
        // Con su propio permiso de página `pedidos_b2b:page` (SPEC-PROV-005, PD10)
        icon: (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={2}
            stroke="currentColor"
            className="w-5 h-5"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 0 0 2.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 0 0-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 0 0 .75-.75 2.25 2.25 0 0 0-.1-.664m-5.8 0A2.251 2.251 0 0 1 13.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25ZM6.75 12h.008v.008H6.75V12Zm0 3h.008v.008H6.75V15Zm0 3h.008v.008H6.75V18Z"
            />
          </svg>
        ),
        label: "Pedidos",
        href: "/portal-proveedor/pedidos",
      },
      {
        // Con su propio permiso de página `entregas:page` (SPEC-PROV-008, D14).
        // Va entre Pedidos y Reparto, como el flujo: pedido → entrega → reparto.
        icon: <PackageCheck className="w-5 h-5" strokeWidth={2} />,
        label: "Entregas",
        href: "/portal-proveedor/entregas",
      },
      {
        // Con su propio permiso de página `reparto:page` (SPEC-PROV-007, D10)
        icon: (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={2}
            stroke="currentColor"
            className="w-5 h-5"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M8.25 18.75a1.5 1.5 0 0 1-3 0m3 0a1.5 1.5 0 0 0-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 0 1-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 0 1-3 0m3 0a1.5 1.5 0 0 0-3 0m3 0h1.125c.621 0 1.129-.504 1.09-1.124a17.902 17.902 0 0 0-3.213-9.193 2.056 2.056 0 0 0-1.58-.86H14.25M16.5 18.75h-2.25m0-11.177v-.958c0-.568-.422-1.048-.987-1.106a48.554 48.554 0 0 0-10.026 0 1.106 1.106 0 0 0-.987 1.106v7.635m12-6.677v6.677m0 4.5v-4.5m0 0h-12"
            />
          </svg>
        ),
        label: "Reparto",
        href: "/portal-proveedor/reparto",
      },
      {
        // Con su propio permiso de página `comunicados:page` (seguir-comunicados, PD13)
        icon: <Megaphone className="w-5 h-5" strokeWidth={2} />,
        label: "Comunicados",
        href: "/portal-proveedor/comunicados",
      },
      {
        // Mismo permiso que Comunicados: `comunicados:page` (SPEC-PROV-013, PD14)
        icon: <BadgePercent className="w-5 h-5" strokeWidth={2} />,
        label: "Promociones",
        href: "/portal-proveedor/promociones",
      },
    ],
  },
  {
    // Módulo opcional (SPEC-CALLE-001): se ve solo con la preventa prendida
    title: "Preventa",
    items: [
      {
        icon: <Gauge className="w-5 h-5" strokeWidth={2} />,
        label: "Panel de preventa",
        href: "/portal-proveedor/preventa",
      },
      {
        icon: <Users className="w-5 h-5" strokeWidth={2} />,
        label: "Cartera",
        href: "/portal-proveedor/preventa/cartera",
      },
      {
        // Los que cargó un vendedor en la calle y falta revisar (SPEC-CALLE-004 D5)
        icon: <UserPlus className="w-5 h-5" strokeWidth={2} />,
        label: "Clientes nuevos",
        href: "/portal-proveedor/preventa/clientes-nuevos",
      },
      {
        icon: <Route className="w-5 h-5" strokeWidth={2} />,
        label: "Ruta del día",
        href: "/portal-proveedor/preventa/ruta",
      },
      {
        icon: <MapPinned className="w-5 h-5" strokeWidth={2} />,
        label: "Zonas de venta",
        href: "/portal-proveedor/preventa/zonas",
      },
      {
        icon: <UserRoundCheck className="w-5 h-5" strokeWidth={2} />,
        label: "Preventistas",
        href: "/portal-proveedor/preventa/preventistas",
      },
      {
        // La mercadería que llevan para entregar en el momento (SPEC-CALLE-002 D16)
        icon: <Truck className="w-5 h-5" strokeWidth={2} />,
        label: "Cargas",
        href: "/portal-proveedor/preventa/cargas",
      },
      {
        // La pantalla de teléfono del preventista (SPEC-CALLE-002)
        icon: <Smartphone className="w-5 h-5" strokeWidth={2} />,
        label: "Calle",
        href: "/calle",
      },
    ],
  },
  {
    title: "Ventas",
    items: [
      {
        icon: (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={2}
            stroke="currentColor"
            className="w-5 h-5"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M2.25 3h1.386c.51 0 .955.343 1.087.835l.383 1.437M7.5 14.25a3 3 0 0 0-3 3h15.75m-12.75-3h11.218c1.121-2.3 2.1-4.684 2.924-7.138a60.114 60.114 0 0 0-16.536-1.84M7.5 14.25 5.106 5.272M6 20.25a.75.75 0 1 1-1.5 0 .75.75 0 0 1 1.5 0Zm12.75 0a.75.75 0 1 1-1.5 0 .75.75 0 0 1 1.5 0Z"
            />
          </svg>
        ),
        label: "Ventas",
        href: "/ventas",
      },
      {
        icon: (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={2}
            stroke="currentColor"
            className="w-5 h-5"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M9 14.25h6M9 10.5h6M6 3.75h12v16.5l-3-1.5-3 1.5-3-1.5-3 1.5V3.75Z"
            />
          </svg>
        ),
        label: "Comprobantes",
        href: "/comprobantes",
      },
      {
        icon: (
          <svg
            className="w-5 h-5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z"
            />
          </svg>
        ),
        label: "Caja Actual",
        href: "/caja",
      },
      {
        icon: (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 20 20"
            fill="currentColor"
            className="w-5 h-5"
          >
            <path
              fillRule="evenodd"
              d="M2 3.5A1.5 1.5 0 0 1 3.5 2h9A1.5 1.5 0 0 1 14 3.5v11.75A2.75 2.75 0 0 0 16.75 18h-12A2.75 2.75 0 0 1 2 15.25V3.5Zm3.75 7a.75.75 0 0 0 0 1.5h4.5a.75.75 0 0 0 0-1.5h-4.5Zm0 3a.75.75 0 0 0 0 1.5h4.5a.75.75 0 0 0 0-1.5h-4.5ZM5 5.75A.75.75 0 0 1 5.75 5h4.5a.75.75 0 0 1 .75.75v2.5a.75.75 0 0 1-.75.75h-4.5A.75.75 0 0 1 5 8.25v-2.5Z"
              clipRule="evenodd"
            />
            <path d="M16.5 6.5h-1v8.75a1.25 1.25 0 1 0 2.5 0V8a1.5 1.5 0 0 0-1.5-1.5Z" />
          </svg>
        ),
        label: "Historial de Cajas",
        href: "/caja/historial",
      },
      {
        icon: (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={2}
            stroke="currentColor"
            className="w-5 h-5"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M9 12.75 11.25 15 15 9.75m-3-7.036A11.959 11.959 0 0 1 3.598 6 11.99 11.99 0 0 0 3 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285Z"
            />
          </svg>
        ),
        label: "Supervisión de caja",
        href: "/caja/supervision",
      },
      {
        icon: (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={2}
            stroke="currentColor"
            className="w-5 h-5"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"
            />
          </svg>
        ),
        label: "Cobros",
        href: "/caja/cobros",
      },
      {
        // La plata que traen los repartidores y los preventistas (SPEC-CALLE-003)
        icon: <HandCoins className="w-5 h-5" strokeWidth={2} />,
        label: "Rendiciones",
        href: RUTA_RENDICIONES,
      },
      {
        icon: (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={2}
            stroke="currentColor"
            className="w-5 h-5"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M2.25 18.75a60.07 60.07 0 0 1 15.797 2.101c.727.198 1.453-.342 1.453-1.096V18.75M3.75 4.5v.75A.75.75 0 0 1 3 6h-.75m0 0v-.375c0-.621.504-1.125 1.125-1.125H20.25M2.25 6v9m18-10.5v.75c0 .414.336.75.75.75h.75m-1.5-1.5h.375c.621 0 1.125.504 1.125 1.125v9.75c0 .621-.504 1.125-1.125 1.125h-.375m1.5-1.5H21a.75.75 0 0 0-.75.75v.75m0 0H3.75m0 0h-.375a1.125 1.125 0 0 1-1.125-1.125V15m1.5 1.5v-.75A.75.75 0 0 0 3 15h-.75M15 10.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm3 0h.008v.008H18V10.5Zm-12 0h.008v.008H6V10.5Z"
            />
          </svg>
        ),
        label: "Gastos",
        href: "/caja/gastos",
      },
    ],
  },
  {
    title: "Artículos",
    items: [
      {
        icon: (
          <svg
            className="w-5 h-5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"
            />
          </svg>
        ),
        label: "Productos",
        href: "/productos",
      },
      {
        icon: (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="w-5 h-5"
          >
            <polyline points="20 12 20 22 4 22 4 12"></polyline>
            <rect x="2" y="7" width="20" height="5"></rect>
            <line x1="12" y1="22" x2="12" y2="7"></line>
            <path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"></path>
            <path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"></path>
          </svg>
        ),
        label: "Combos",
        href: "/productos/promociones-combo",
      },
      {
        icon: (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 20 20"
            fill="currentColor"
            className="w-5 h-5"
          >
            <path
              fillRule="evenodd"
              d="M4.5 2A2.5 2.5 0 0 0 2 4.5v3.879a2.5 2.5 0 0 0 .732 1.767l7.5 7.5a2.5 2.5 0 0 0 3.536 0l3.878-3.878a2.5 2.5 0 0 0 0-3.536l-7.5-7.5A2.5 2.5 0 0 0 8.38 2H4.5ZM5 6a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z"
              clipRule="evenodd"
            />
          </svg>
        ),
        label: "Marcas",
        href: "/productos/marcas",
      },
      {
        icon: (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 20 20"
            fill="currentColor"
            className="w-5 h-5"
          >
            <path
              fillRule="evenodd"
              d="M15.988 3.012A2.25 2.25 0 0 1 18 5.25v6.5A2.25 2.25 0 0 1 15.75 14H13.5V7A2.5 2.5 0 0 0 11 4.5H8.128a2.252 2.252 0 0 1 1.884-1.488A2.25 2.25 0 0 1 12.25 1h1.5a2.25 2.25 0 0 1 2.238 2.012ZM11.5 3.25a.75.75 0 0 1 .75-.75h1.5a.75.75 0 0 1 .75.75v.25h-3v-.25Z"
              clipRule="evenodd"
            />
            <path
              fillRule="evenodd"
              d="M2 7a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V7Zm2 3.25a.75.75 0 0 1 .75-.75h4.5a.75.75 0 0 1 0 1.5h-4.5a.75.75 0 0 1-.75-.75Zm0 3.5a.75.75 0 0 1 .75-.75h4.5a.75.75 0 0 1 0 1.5h-4.5a.75.75 0 0 1-.75-.75Z"
              clipRule="evenodd"
            />
          </svg>
        ),
        label: "Rubros",
        href: "/productos/rubros",
      },
      {
        icon: (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 20 20"
            fill="currentColor"
            className="w-5 h-5"
          >
            <path
              fillRule="evenodd"
              d="M10 2a.75.75 0 0 1 .75.75v.258a33.186 33.186 0 0 1 6.668.83.75.75 0 0 1-.336 1.461 31.28 31.28 0 0 0-1.103-.232l1.702 7.545a.75.75 0 0 1-.387.832A4.981 4.981 0 0 1 15 14c-.825 0-1.606-.2-2.294-.556a.75.75 0 0 1-.387-.832l1.77-7.849a31.743 31.743 0 0 0-3.339-.254v11.505a20.01 20.01 0 0 1 3.78.501.75.75 0 1 1-.339 1.462A18.558 18.558 0 0 0 10 17.5c-1.442 0-2.845.165-4.191.477a.75.75 0 0 1-.338-1.462 20.01 20.01 0 0 1 3.779-.501V4.509c-1.129.026-2.243.112-3.34.254l1.771 7.85a.75.75 0 0 1-.387.83A4.98 4.98 0 0 1 5 14a4.98 4.98 0 0 1-2.294-.556.75.75 0 0 1-.387-.832L4.02 5.067c-.37.07-.738.148-1.103.232a.75.75 0 0 1-.336-1.462 32.845 32.845 0 0 1 6.668-.829V2.75A.75.75 0 0 1 10 2ZM5 7.543 3.92 12.33a3.499 3.499 0 0 0 2.16 0L5 7.543Zm10 0-1.08 4.787a3.498 3.498 0 0 0 2.16 0L15 7.543Z"
              clipRule="evenodd"
            />
          </svg>
        ),
        label: "Unidades de Medida",
        href: "/productos/unidades",
      },
      {
        icon: (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 20 20"
            fill="currentColor"
            className="w-5 h-5"
          >
            <path
              fillRule="evenodd"
              d="M10 2c-1.716 0-3.408.106-5.07.31C3.806 2.45 3 3.414 3 4.517V17.25a.75.75 0 0 0 1.065.681L5.5 17l1.435.931a.75.75 0 0 0 .826 0L9.5 17l1.435.931a.75.75 0 0 0 .826 0L13.5 17l1.435.931a.75.75 0 0 0 .826 0l1.435-.931a.75.75 0 0 0 1.065-.681V4.517c0-1.103-.806-2.068-1.93-2.207A41.403 41.403 0 0 0 10 2Zm0 5.5a.75.75 0 0 0-.75.75v1.5H7.75a.75.75 0 0 0 0 1.5h1.5v1.5a.75.75 0 0 0 1.5 0v-1.5h1.5a.75.75 0 0 0 0-1.5h-1.5V8.25A.75.75 0 0 0 10 7.5Z"
              clipRule="evenodd"
            />
          </svg>
        ),
        label: "Listas de Precios",
        href: "/productos/listas-precios",
      },
      {
        icon: (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="w-5 h-5"
          >
            <polyline points="23 6 13.5 15.5 8.5 10.5 1 18"></polyline>
            <polyline points="17 6 23 6 23 12"></polyline>
          </svg>
        ),
        label: "Actualizar Precios",
        href: "/productos/actualizar-precios",
      },
      {
        icon: (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="w-5 h-5"
          >
            <circle cx="12" cy="12" r="9"></circle>
            <polyline points="12 7 12 12 15.5 14"></polyline>
          </svg>
        ),
        label: "Cambios de precio",
        href: "/productos/cambios-precio",
      },
      {
        icon: (
          <svg
            className="w-5 h-5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z"
            />
          </svg>
        ),
        label: "Compras",
        href: "/compras",
      },
    ],
  },
  {
    title: "Marketplace",
    items: [
      {
        // Solo tiendas (SPEC-PROV-004): catálogo de los proveedores vinculados.
        // `/compras/marketplace` pide `marketplace:page`; rutaPermitida lo oculta a los proveedores
        icon: (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={2}
            stroke="currentColor"
            className="w-5 h-5"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M13.5 21v-7.5a.75.75 0 0 1 .75-.75h3a.75.75 0 0 1 .75.75V21m-4.5 0H2.36m11.14 0H18m0 0h3.64m-1.39 0V9.349M3.75 21V9.349m0 0a3.001 3.001 0 0 0 3.75-.615A2.993 2.993 0 0 0 9.75 9.75c.896 0 1.7-.393 2.25-1.016a2.993 2.993 0 0 0 2.25 1.016c.896 0 1.7-.393 2.25-1.015a3.001 3.001 0 0 0 3.75.614m-16.5 0a3.004 3.004 0 0 1-.621-4.72l1.189-1.19A1.5 1.5 0 0 1 5.378 3h13.243a1.5 1.5 0 0 1 1.06.44l1.19 1.189a3 3 0 0 1-.621 4.72"
            />
          </svg>
        ),
        label: "Explorar marketplace",
        href: "/compras/marketplace",
      },
      {
        // Solo tiendas (seguir-comunicados): comunicados de los proveedores que sigue
        icon: <Newspaper className="w-5 h-5" strokeWidth={2} />,
        label: "Novedades",
        href: "/compras/marketplace/novedades",
      },
      {
        // Solo tiendas (SPEC-PROV-013): pide `marketplace:page`
        icon: <BadgePercent className="w-5 h-5" strokeWidth={2} />,
        label: "Promociones",
        href: "/compras/marketplace/promociones",
      },
      {
        // Solo tiendas (SPEC-PROV-003, PD10): rutaPermitida lo oculta a los proveedores
        icon: (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={2}
            stroke="currentColor"
            className="w-5 h-5"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M8.25 18.75a1.5 1.5 0 0 1-3 0m3 0a1.5 1.5 0 0 0-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 0 1-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 0 1-3 0m3 0a1.5 1.5 0 0 0-3 0m3 0h1.125c.621 0 1.129-.504 1.09-1.124a17.902 17.902 0 0 0-3.213-9.193 2.056 2.056 0 0 0-1.58-.86H14.25M16.5 18.75h-2.25m0-11.177v-.958c0-.568-.422-1.048-.987-1.106a48.554 48.554 0 0 0-10.026 0 1.106 1.106 0 0 0-.987 1.106v7.635m12-6.677v6.677m0 4.5v-4.5m0 0h-12"
            />
          </svg>
        ),
        label: "Mis proveedores",
        href: "/compras/marketplace/proveedores",
      },
      {
        // Solo tiendas (seguir-comunicados): pide `marketplace:page`
        icon: <Heart className="w-5 h-5" strokeWidth={2} />,
        label: "Proveedores que sigo",
        href: "/compras/marketplace/seguidos",
      },
      {
        // Solo tiendas (SPEC-PROV-005): pedidos B2B enviados; pide `marketplace:page`
        icon: (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={2}
            stroke="currentColor"
            className="w-5 h-5"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 0 0 2.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 0 0-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 0 0 .75-.75 2.25 2.25 0 0 0-.1-.664m-5.8 0A2.251 2.251 0 0 1 13.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25ZM6.75 12h.008v.008H6.75V12Zm0 3h.008v.008H6.75V15Zm0 3h.008v.008H6.75V18Z"
            />
          </svg>
        ),
        label: "Mis pedidos",
        href: "/compras/marketplace/pedidos",
      },
    ],
  },
  {
    title: "Clientes",
    items: [
      {
        icon: (
          <svg
            className="w-5 h-5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z"
            />
          </svg>
        ),
        label: "Clientes",
        href: "/clientes",
      },
      {
        icon: (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 20 20"
            fill="currentColor"
            className="w-5 h-5"
          >
            <path
              fillRule="evenodd"
              d="M15.988 3.012A2.25 2.25 0 0 1 18 5.25v6.5A2.25 2.25 0 0 1 15.75 14H13.5V7A2.5 2.5 0 0 0 11 4.5H8.128a2.252 2.252 0 0 1 1.884-1.488A2.25 2.25 0 0 1 12.25 1h1.5a2.25 2.25 0 0 1 2.238 2.012ZM11.5 3.25a.75.75 0 0 1 .75-.75h1.5a.75.75 0 0 1 .75.75v.25h-3v-.25Z"
              clipRule="evenodd"
            />
            <path
              fillRule="evenodd"
              d="M2 7a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V7Zm2 3.25a.75.75 0 0 1 .75-.75h4.5a.75.75 0 0 1 0 1.5h-4.5a.75.75 0 0 1-.75-.75Zm0 3.5a.75.75 0 0 1 .75-.75h4.5a.75.75 0 0 1 0 1.5h-4.5a.75.75 0 0 1-.75-.75Z"
              clipRule="evenodd"
            />
          </svg>
        ),
        label: "Cuentas Corrientes",
        href: "/clientes/cuentas-corrientes",
      },
    ],
  },
  {
    title: "Proveedores",
    items: [
      {
        icon: (
          <svg
            className="w-5 h-5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4"
            />
          </svg>
        ),
        label: "Proveedores",
        href: "/proveedores",
      },
      {
        icon: (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 20 20"
            fill="currentColor"
            className="w-5 h-5"
          >
            <path
              fillRule="evenodd"
              d="M1 4.25A2.25 2.25 0 0 1 3.25 2h13.5A2.25 2.25 0 0 1 19 4.25v2.531a.75.75 0 0 1-.75.75H1.75a.75.75 0 0 1-.75-.75V4.25ZM2 8.5h16v7.25A2.25 2.25 0 0 1 15.75 18H3.25A2.25 2.25 0 0 1 1 15.75V8.5Z"
              clipRule="evenodd"
            />
          </svg>
        ),
        label: "Cuentas Corrientes",
        href: "/proveedores/cuentas-corrientes",
      },
    ],
  },
  {
    title: "Analíticas",
    items: [
      {
        icon: (
          <svg
            className="w-5 h-5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
            />
          </svg>
        ),
        label: "Analíticas",
        href: "/analiticas",
      },
    ],
  },
  {
    title: "Gestión",
    items: [
      {
        icon: (
          <svg
            className="w-5 h-5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z"
            />
          </svg>
        ),
        label: "Empleados",
        href: "/empleados",
      },
      {
        icon: (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 20 20"
            fill="currentColor"
            className="w-5 h-5"
          >
            <path
              fillRule="evenodd"
              d="M10 1a.75.75 0 0 1 .75.75v1.5a.75.75 0 0 1-1.5 0v-1.5A.75.75 0 0 1 10 1ZM5.05 3.05a.75.75 0 0 1 1.06 0l1.062 1.06A.75.75 0 1 1 6.11 5.173L5.05 4.11a.75.75 0 0 1 0-1.06Zm9.9 0a.75.75 0 0 1 0 1.06l-1.06 1.062a.75.75 0 0 1-1.062-1.061l1.061-1.06a.75.75 0 0 1 1.06 0ZM3 8a.75.75 0 0 1 .75-.75h1.5a.75.75 0 0 1 0 1.5h-1.5A.75.75 0 0 1 3 8Zm11 0a.75.75 0 0 1 .75-.75h1.5a.75.75 0 0 1 0 1.5h-1.5A.75.75 0 0 1 14 8Zm-6.828 2.828a.75.75 0 0 1 0 1.061L6.11 12.95a.75.75 0 0 1-1.06-1.06l1.06-1.06a.75.75 0 0 1 1.06 0Zm3.594-3.317a.75.75 0 0 0-1.37.364l-.492 6.861a.75.75 0 0 0 1.204.65l1.043-.799.985 3.678a.75.75 0 0 0 1.45-.388l-.978-3.646 1.292.204a.75.75 0 0 0 .74-1.16l-3.874-5.764Z"
              clipRule="evenodd"
            />
          </svg>
        ),
        label: "Roles",
        href: "/empleados/roles",
      },
      {
        icon: (
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 20 20"
            fill="currentColor"
            className="w-5 h-5"
          >
            <path
              fillRule="evenodd"
              d="M4.5 2A1.5 1.5 0 0 0 3 3.5v13A1.5 1.5 0 0 0 4.5 18h11a1.5 1.5 0 0 0 1.5-1.5V7.621a1.5 1.5 0 0 0-.44-1.06l-4.12-4.122A1.5 1.5 0 0 0 11.378 2H4.5Zm2.25 8.5a.75.75 0 0 0 0 1.5h6.5a.75.75 0 0 0 0-1.5h-6.5Zm0 3a.75.75 0 0 0 0 1.5h6.5a.75.75 0 0 0 0-1.5h-6.5Z"
              clipRule="evenodd"
            />
          </svg>
        ),
        label: "Auditoría",
        href: "/empleados/auditoria",
      },
    ],
  },
  {
    title: "Sistema",
    items: [
      {
        icon: (
          <svg
            className="w-5 h-5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"
            />
          </svg>
        ),
        label: "Sucursales",
        href: "/sucursales",
      },
      {
        // Transferencias de stock (SPEC-STOCK-001): pide `transferencias:page`, para cualquier comercio
        icon: (
          <svg
            className="w-5 h-5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4"
            />
          </svg>
        ),
        label: "Transferencias",
        href: "/sucursales/transferencias",
      },
      {
        icon: (
          <svg
            className="w-5 h-5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
            />
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
            />
          </svg>
        ),
        label: "Perfil del Negocio",
        href: "/configuracion",
      },
      {
        icon: (
          <svg
            className="w-5 h-5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z"
            />
          </svg>
        ),
        label: "Preferencias de Venta",
        href: "/configuracion/ventas",
      },
      {
        icon: (
          <svg
            className="w-5 h-5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
            />
          </svg>
        ),
        label: "Notificaciones",
        href: "/configuracion/notificaciones",
      },
      {
        icon: (
          <svg
            className="w-5 h-5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
            />
          </svg>
        ),
        label: "Seguridad y Acceso",
        href: "/configuracion/seguridad",
      },
      {
        icon: (
          <svg
            className="w-5 h-5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
            />
          </svg>
        ),
        label: "Facturación y Región",
        href: "/configuracion/fiscal",
      },
    ],
  },
];

/**
 * Rutas que además de su permiso de página se muestran con otro (CAJA-001 T14):
 * `caja_supervision:page` solo habilita la navegación al historial/cajas del
 * comercio; la consulta real la valida la API con `caja_supervision:get`.
 */
const PERMISO_ALTERNATIVO_RUTA: Record<string, string> = {
  "/caja/historial": "caja_supervision:page",
};

/**
 * Rutas que se ven SOLO con ese permiso de página (ADMINISTRADOR y SUPERADMIN
 * siempre), aunque el usuario tenga `caja:page`: la supervisión de caja (CAJA-002 T13)
 * no se concede con el permiso de la caja ordinaria.
 */
const PERMISO_EXCLUSIVO_RUTA: Record<string, string> = {
  "/caja/supervision": "caja_supervision:page",
};

function SidebarComponent({ isCollapsed, onClose }: SidebarProps) {
  const pathname = usePathname();
  const router = useRouter();

  // Use global store
  const { canAccessRoute, tenant, isSuperAdmin, isAdministrador, permissions } =
    useUserStore();

  // Leer configuración para saber si cobro diferido está habilitado
  const { configuracion } = useConfiguracion({ enableConfiguracion: true });
  const cobroDiferidoActivo = !!configuracion?.puestoCajaSeparado;

  // Poll cobros pendientes count para el badge — solo si cobro diferido está activo
  const { data: cobrosData } = useQuery({
    queryKey: ["cobros-pendientes", "count"],
    queryFn: async () => {
      const res = await fetch("/api/cobros?count=true", {
        credentials: "include",
      });
      if (!res.ok) return { count: 0 };
      return res.json() as Promise<{ count: number }>;
    },
    enabled: cobroDiferidoActivo,
    refetchInterval: cobroDiferidoActivo ? 5000 : false,
    refetchIntervalInBackground: false,
    staleTime: 4000,
  });
  const cobrosCount = cobrosData?.count ?? 0;

  // Solo una sección abierta a la vez (acordeón). Por defecto "Principal".
  const [openSection, setOpenSection] = useState<string | null>(null);

  const isOnboardingComplete = tenant?.OnboardingCompleto;
  // Qué pantallas ofrece el menú según el tipo de comercio (vacío = tienda)
  const tipoComercio = tipoComercioDe(tenant?.Tipo);
  const activos = useMemo(() => modulosActivos(tenant), [tenant]);

  // Número de pedidos en revisión junto a "Pedidos": solo un proveedor con acceso a la pantalla
  // (SPEC-PROV-005, PD8). Si la API no lo da (sin permiso de lectura), no se muestra nada.
  const verPedidosEnRevision =
    tipoComercio === "PROVEEDOR" && canAccessRoute("/portal-proveedor/pedidos");
  const { data: pedidosData } = useQuery({
    queryKey: PEDIDOS_RESUMEN_QUERY_KEY,
    queryFn: async () => {
      const res = await fetch("/api/portal-proveedor/pedidos/resumen", {
        credentials: "include",
      });
      if (!res.ok) return { enRevision: 0 };
      return res.json() as Promise<{ enRevision: number }>;
    },
    enabled: verPedidosEnRevision,
    refetchInterval: verPedidosEnRevision ? 30000 : false,
    refetchIntervalInBackground: false,
    staleTime: 10000,
  });
  const pedidosEnRevision = verPedidosEnRevision ? (pedidosData?.enRevision ?? 0) : 0;

  // Número de pedidos entregados sin confirmar junto a "Mis pedidos": solo una tienda con acceso a la
  // pantalla (SPEC-PROV-009, D12). Si la API no lo da, no se muestra nada.
  const verPedidosSinConfirmar =
    tipoComercio === "TIENDA" && canAccessRoute("/compras/marketplace/pedidos");
  const { data: sinConfirmarData } = useQuery({
    queryKey: SIN_CONFIRMAR_QUERY_KEY,
    queryFn: pedirSinConfirmar,
    enabled: verPedidosSinConfirmar,
    refetchInterval: verPedidosSinConfirmar ? 30000 : false,
    refetchIntervalInBackground: false,
    staleTime: 10000,
  });
  const pedidosSinConfirmar = verPedidosSinConfirmar ? (sinConfirmarData ?? 0) : 0;

  // Novedades sin leer: solo una tienda que puede verlas (SPEC-PROV-012, D11). Cada minuto alcanza:
  // al abrir una se refresca en el momento, y la campanita ya avisa de las nuevas.
  const verNovedades =
    tipoComercio === "TIENDA" &&
    canAccessRoute("/compras/marketplace/novedades") &&
    (isSuperAdmin || isAdministrador || !!permissions?.includes("marketplace:get"));
  const { data: novedadesData } = useQuery({
    queryKey: NOVEDADES_SIN_LEER_QUERY_KEY,
    queryFn: pedirNovedadesSinLeer,
    enabled: verNovedades,
    refetchInterval: verNovedades ? 60000 : false,
    refetchIntervalInBackground: false,
    staleTime: 10000,
  });
  const novedadesSinLeer = verNovedades ? (novedadesData ?? 0) : 0;

  // Rendiciones: con la preventa prendida, las que entregaron y falta recibir. Con el módulo apagado
  // el ítem aparece solo si quedó alguna sin recibir (SPEC-CALLE-003, D14).
  const conPreventa = activos.includes("PREVENTA");
  const sinRecibir =
    useCantidadRendiciones({
      estado: conPreventa ? "ENTREGADA" : "ENTREGADA,ABIERTA",
      enabled: tipoComercio === "PROVEEDOR" && canAccessRoute(RUTA_RENDICIONES),
      refrescar: conPreventa,
    }) ?? 0;

  const toggleSection = useCallback((title: string) => {
    setOpenSection((prev) => (prev === title ? null : title));
  }, []);

  // Auto-expandir la sección que contiene la ruta activa al navegar
  useEffect(() => {
    const activeSection = menuSectionsFiltradas.find((section) =>
      section.items.some((item) => item.href === itemActivo(pathname)),
    );
    if (activeSection && openSection !== activeSection.title) {
      setOpenSection(activeSection.title);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // Filtrar menuSections según permisos (SuperAdmin ve todo gracias a canAccessRoute)
  const menuSectionsFiltradas = useMemo(() => {
    return menuSections
      .map((section) => ({
        ...section,
        items: section.items
          .filter((item) => {
            // Las pantallas de otro tipo de comercio no se muestran (SPEC-PROV-002)
            if (!rutaPermitida(tipoComercio, item.href, activos)) return false;
            // `/calle` se puede abrir con el módulo apagado (explica qué pasa), pero no se ofrece
            if (item.href === RUTA_CALLE && !activos.includes("PREVENTA")) return false;
            if (item.href === RUTA_RENDICIONES && !conPreventa && sinRecibir === 0) return false;
            // Pantallas sin permiso propio que ve solo el administrador
            if (rutaSoloAdministrador(item.href)) {
              return isSuperAdmin || isAdministrador;
            }
            const exclusivo = PERMISO_EXCLUSIVO_RUTA[item.href];
            if (exclusivo !== undefined) {
              return (
                isSuperAdmin ||
                isAdministrador ||
                !!permissions?.includes(exclusivo)
              );
            }
            return (
              canAccessRoute(item.href) ||
              (PERMISO_ALTERNATIVO_RUTA[item.href] !== undefined &&
                !!permissions?.includes(PERMISO_ALTERNATIVO_RUTA[item.href]))
            );
          })
          .map((item) => {
            if (item.href === "/caja/cobros" && cobrosCount > 0) {
              return {
                ...item,
                badge: cobrosCount > 99 ? "99+" : String(cobrosCount),
              };
            }
            if (item.href === "/portal-proveedor/pedidos" && pedidosEnRevision > 0) {
              return {
                ...item,
                badge: pedidosEnRevision > 99 ? "99+" : String(pedidosEnRevision),
              };
            }
            if (item.href === "/compras/marketplace/pedidos" && pedidosSinConfirmar > 0) {
              return {
                ...item,
                badge: pedidosSinConfirmar > 99 ? "99+" : String(pedidosSinConfirmar),
              };
            }
            if (item.href === "/compras/marketplace/novedades" && novedadesSinLeer > 0) {
              return {
                ...item,
                badge: novedadesSinLeer > 99 ? "99+" : String(novedadesSinLeer),
              };
            }
            if (item.href === RUTA_RENDICIONES && sinRecibir > 0) {
              return { ...item, badge: sinRecibir > 99 ? "99+" : String(sinRecibir) };
            }
            return item;
          }),
      }))
      .filter((section) => section.items.length > 0);
  }, [
    canAccessRoute,
    permissions,
    cobrosCount,
    pedidosEnRevision,
    pedidosSinConfirmar,
    novedadesSinLeer,
    sinRecibir,
    conPreventa,
    isSuperAdmin,
    isAdministrador,
    tipoComercio,
    activos,
  ]);

  // Prefetch todas las rutas disponibles al montar el componente para navegación instantánea
  useEffect(() => {
    menuSectionsFiltradas.forEach((section) => {
      section.items.forEach((item) => {
        router.prefetch(item.href);
      });
    });
  }, [menuSectionsFiltradas, router]);

  return (
    <SidebarFrame isCollapsed={isCollapsed}>
      <SidebarBrand subtitle="Software de gestión" isCollapsed={isCollapsed} />

      {/* Selector de Sucursal */}
      <div className="group cursor-pointer space-y-2 px-3 py-4">
        <SucursalSelector hideIfSingle={false} isCollapsed={isCollapsed} />
      </div>

      <SidebarNav
        sections={menuSectionsFiltradas}
        isCollapsed={isCollapsed}
        openSection={openSection}
        onToggleSection={toggleSection}
        isActive={(href) => href === itemActivo(pathname)}
        disabled={!isOnboardingComplete}
        onNavigate={() => {
          if (window.innerWidth < 768 && onClose) onClose();
        }}
      />

      <SidebarFooter isCollapsed={isCollapsed} />
    </SidebarFrame>
  );
}

// Memoizar componente para evitar re-renders innecesarios
const Sidebar = memo(SidebarComponent);
export default Sidebar;
