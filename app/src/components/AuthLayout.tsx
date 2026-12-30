import type { ReactNode } from "react";
import BorderGlow from "./BorderGlow";
import LiquidGlass from "./glass/LiquidGlass";
import { Logo } from "./Logo";
import { useDocumentTheme } from "../lib/theme";

// El brillo sigue al cursor por el borde de la tarjeta; mismos colores que DS/TIK.
const GLOW_COLORS = ["rgb(106 205 238)", "rgb(29 120 150)", "rgb(20 150 200)"];

/**
 * Marco de las pantallas sin sesión (entrar, recuperar contraseña): panel de
 * marca a la izquierda y tarjeta de vidrio con el borde de luz a la derecha,
 * igual que DS. El fondo de cables lo pone GlassBackdrop (main.tsx).
 */
export function AuthLayout({ title, description, children }: {
  title: string;
  description: ReactNode;
  children: ReactNode;
}) {
  const theme = useDocumentTheme();

  return (
    <div className="grid min-h-[100dvh] text-text lg:grid-cols-[minmax(0,1fr)_minmax(420px,520px)]">
      <section className="relative hidden flex-col justify-center gap-7 p-10 pb-48 lg:flex xl:pl-24">
        <Logo className="w-full max-w-[380px]" />
        <div className="max-w-md">
          <h1 className="text-[28px] font-semibold leading-tight text-text">Portal RH</h1>
          <p className="mt-2 text-[15px] leading-relaxed text-text-muted">
            Permisos, vacaciones, asistencia y tus formatos firmados en un solo lugar
          </p>
        </div>
        <p className="absolute bottom-10 text-xs text-text-muted">Developed by Federico Arredondo, 2026</p>
      </section>

      <main className="flex items-center justify-center overflow-x-clip px-4 py-10 sm:px-10">
        <LiquidGlass className="w-full max-w-sm" bezel={20} refraction={14} blur={20}>
          <BorderGlow
            className="w-full"
            backgroundColor="transparent"
            borderRadius={10}
            glowColor="195 80 67"
            glowRadius={36}
            glowIntensity={1.1}
            edgeSensitivity={28}
            coneSpread={25}
            colors={GLOW_COLORS}
            surface={theme}
            animated
          >
            <div className="p-6 sm:p-8">
              <Logo className="mb-8 h-9 w-auto object-contain lg:hidden" />
              <h2 className="text-xl font-medium text-text max-lg:hidden">{title}</h2>
              <h1 className="text-xl font-medium text-text lg:hidden">{title}</h1>
              <p className="mt-1 text-sm text-text-muted">{description}</p>

              {children}

              <p className="mt-10 text-center text-xs text-text-muted lg:hidden">Developed by Federico Arredondo, 2026</p>
            </div>
          </BorderGlow>
        </LiquidGlass>
      </main>
    </div>
  );
}
