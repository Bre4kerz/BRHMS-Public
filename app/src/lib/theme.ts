// Tema claro/oscuro, persistido en localStorage. La clase "light" en
// <html> es la que de verdad cambia los colores (ver design/tokens.css);
// el script inline de index.html la aplica antes del primer paint para
// que no haya parpadeo oscuro→claro al recargar con el tema claro activo.
import { useEffect, useState } from "react";

const STORAGE_KEY = "brhms-theme";

export type Theme = "dark" | "light";

export function getTheme(): Theme {
  return localStorage.getItem(STORAGE_KEY) === "light" ? "light" : "dark";
}

export function setTheme(theme: Theme): void {
  document.documentElement.classList.toggle("light", theme === "light");
  localStorage.setItem(STORAGE_KEY, theme);
}

/** El tema aplicado en <html>, al día cuando cambia el botón del encabezado. */
export function useDocumentTheme(): Theme {
  const read = (): Theme => (document.documentElement.matches(".light, [data-boring]") ? "light" : "dark");
  const [theme, set] = useState(read);
  useEffect(() => {
    const observer = new MutationObserver(() => set(read()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-boring"] });
    return () => observer.disconnect();
  }, []);
  return theme;
}
