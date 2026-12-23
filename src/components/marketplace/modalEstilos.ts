/** Estilos comunes de los modales de la tienda (mismos que el resto del proyecto). */
export const modalClassNames = {
  backdrop: "bg-slate-900/50 backdrop-blur-md z-[999]",
  wrapper: "z-[1000]",
  base: "font-sans bg-white rounded-[24px] shadow-2xl border border-slate-100 max-w-lg",
  header: "border-b border-slate-100 pb-4 pt-5 px-6",
  body: "py-5 px-6",
  footer: "border-t border-slate-100 py-4 px-6",
  closeButton: "hover:bg-slate-100 text-slate-400 mt-2 mr-2 rounded-xl",
} as const;
