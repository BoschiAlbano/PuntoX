/** Estilos comunes de los modales de publicaciones (mismos que el resto del proyecto). */
export function modalClassNames(ancho: "max-w-md" | "max-w-2xl" | "max-w-4xl" = "max-w-2xl") {
  return {
    backdrop: "bg-slate-900/50 backdrop-blur-md z-[999]",
    wrapper: "z-[1000]",
    base: `font-sans bg-white rounded-[24px] shadow-2xl border border-slate-100 ${ancho}`,
    header: "border-b border-slate-100 pb-4 pt-5 px-6",
    body: "py-5 px-6",
    footer: "border-t border-slate-100 py-4 px-6",
    closeButton: "hover:bg-slate-100 text-slate-400 mt-2 mr-2 rounded-xl",
  };
}

/** Estilos de los inputs, como en el resto de los formularios. */
export const inputClassNames = {
  inputWrapper:
    "bg-white border border-[#e5e7eb] shadow-none hover:border-[#e0e0e0] focus-within:!border-[#67afc3]",
};
