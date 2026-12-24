"use client";

import { motion } from "framer-motion";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Tab, Tabs } from "@heroui/react";
import { PageHeader } from "@/components/dashboard/PageHeader";
import ExplorarProveedores from "@/components/marketplace/ExplorarProveedores";
import MisProveedores from "@/components/marketplace/MisProveedores";

const TAB_EXPLORAR = "explorar";
const TAB_MIS = "mis";

/**
 * "Mis proveedores" de una tienda (SPEC-PROV-003, §5.4) con la pestaña "Explorar proveedores"
 * (SPEC-PROV-011, A5): `?tab=explorar` abre el directorio.
 */
export default function MisProveedoresPage() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab = searchParams.get("tab") === TAB_EXPLORAR ? TAB_EXPLORAR : TAB_MIS;

  const cambiarTab = (clave: string | number) => {
    router.replace(clave === TAB_EXPLORAR ? `${pathname}?tab=${TAB_EXPLORAR}` : pathname);
  };

  return (
    <div className="flex flex-col items-stretch min-h-full relative space-y-4 sm:space-y-6">
      <PageHeader
        title="Mis"
        accentTitle="Proveedores"
        description="Los proveedores de PuntoX a los que les comprás, y los que podés explorar para pedirles ser cliente."
      />

      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.1, ease: "easeOut" }}
        className="flex-1 relative flex flex-col gap-4 px-4 sm:px-6"
      >
        <Tabs
          aria-label="Proveedores"
          selectedKey={tab}
          onSelectionChange={cambiarTab}
          variant="underlined"
          color="primary"
        >
          <Tab key={TAB_MIS} title="Mis proveedores">
            <MisProveedores />
          </Tab>
          <Tab key={TAB_EXPLORAR} title="Explorar proveedores">
            <ExplorarProveedores />
          </Tab>
        </Tabs>
      </motion.div>
    </div>
  );
}
