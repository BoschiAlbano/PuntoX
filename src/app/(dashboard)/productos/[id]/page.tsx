"use client";

import { useMemo, useState } from "react";
import { useRouter, useParams } from "next/navigation";
import { Button, addToast } from "@heroui/react";
import { ArrowLeft } from "lucide-react";
import ProductoForm from "@/components/productos/ProductoForm";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Producto } from "@/lib/validations/producto.schema";
import { avisarSiFaltoLaFoto } from "@/lib/productos/avisarFoto";
import { handleError } from "@/lib/auth/errorHandler";
import ConfirmarStockBajoModal, {
  leerStockBajoComprometido,
  type StockBajoComprometido,
} from "@/components/productos/ConfirmarStockBajoModal";

type DatosEdicion = Partial<Producto> & { confirmarBajoComprometido?: boolean };

export default function EditarProductoPage() {
  const router = useRouter();
  const params = useParams();
  const id = params?.id as string;
  const queryClient = useQueryClient();
  // Siempre el mismo objeto: uno nuevo en cada render reinicia el formulario y borra la foto elegida
  const initialData = useMemo(() => ({ Id: Number(id) }) as Producto, [id]);
  // D15: el guardado que el servidor frenó por dejar el stock debajo de lo reservado
  const [pendiente, setPendiente] = useState<{
    data: DatosEdicion;
    aviso: StockBajoComprometido;
  } | null>(null);

  const editMutation = useMutation({
    mutationFn: async (data: DatosEdicion) => {
      const payload = { ...data, Id: Number(id) };
      const res = await fetch("/api/productos", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw err;
      }
      return res.json();
    },
    onSuccess: (respuesta) => {
      avisarSiFaltoLaFoto(respuesta);
      setPendiente(null);
      addToast({
        title: "Éxito",
        description: "Producto actualizado correctamente",
        color: "success",
        timeout: 3000,
      });
      queryClient.invalidateQueries({ queryKey: ["productos-generic"] });
      queryClient.invalidateQueries({ queryKey: ["producto-detail", Number(id)] });
      queryClient.invalidateQueries({ queryKey: ["global-search-products"] });
      router.back();
    },
    onError: (error: any, variables) => {
      const aviso = leerStockBajoComprometido(error);
      if (aviso) {
        setPendiente({ data: variables, aviso });
        return;
      }
      setPendiente(null);
      handleError(error, "Error al actualizar producto");
    },
  });

  if (!id) return null;

  return (
    <main className="min-h-full sm:p-6 space-y-4 flex flex-col">
      <div className="flex items-center">
        <Button
          variant="light"
          startContent={<ArrowLeft className="w-4 h-4" />}
          onPress={() => router.back()}
          className="text-slate-600 px-0 hover:bg-transparent hover:text-slate-900 ml-4 sm:ml-0"
        >
          Volver a productos
        </Button>
      </div>

      <div className="flex-1 w-full">
        <ProductoForm
          initialData={initialData}
          onSubmit={(data) => editMutation.mutate(data)}
          isSaving={editMutation.isPending}
          onCancel={() => router.back()}
        />
      </div>

      <ConfirmarStockBajoModal
        isOpen={pendiente !== null}
        aviso={pendiente?.aviso ?? null}
        isLoading={editMutation.isPending}
        onClose={() => setPendiente(null)}
        onConfirm={() =>
          pendiente &&
          editMutation.mutate({ ...pendiente.data, confirmarBajoComprometido: true })
        }
      />
    </main>
  );
}
