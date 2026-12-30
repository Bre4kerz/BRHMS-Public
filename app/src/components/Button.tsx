import { ButtonHTMLAttributes, ReactNode } from "react";
import StarBorder from "./StarBorder";
import { useDocumentTheme } from "../lib/theme";

type Variant = "primary" | "secondary" | "danger" | "ghost";
type Size = "sm" | "md" | "lg";

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: ReactNode;
}

const variantClasses: Record<Variant, string> = {
  primary: "bg-accent text-accent-on border border-accent hover:bg-accent/90",
  secondary: "bg-surface/50 text-text border border-border-input/60 hover:bg-surface/80",
  danger: "bg-danger text-accent-on border border-danger hover:bg-danger/90",
  ghost: "bg-transparent text-text-muted border border-transparent hover:bg-surface/50 hover:text-text",
};

const sizeClasses: Record<Size, string> = {
  sm: "h-[32px] text-[13px] px-3 rounded-sm",
  md: "h-[36px] text-[13px] px-4 rounded-md",
  lg: "h-[40px] text-sm px-5 rounded-md",
};

export function Button({
  variant = "primary", size = "md", loading, icon, children, className = "", disabled, ...rest
}: Props) {
  const theme = useDocumentTheme();
  const classes = `inline-flex items-center justify-center gap-2 font-medium whitespace-nowrap transition-[color,background-color,border-color,transform] duration-fast ease-brand active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed ${variantClasses[variant]} ${sizeClasses[size]} ${className}`;
  const content = loading ? (
    <>
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />
      <span>{children}</span>
    </>
  ) : (
    <>
      {icon}
      {children}
    </>
  );

  // La luz del borde (igual que DS/Tik) solo en la acción principal; apagada si está deshabilitada.
  if (variant === "primary") {
    return (
      <StarBorder
        radius={6}
        thickness={1.5}
        {...rest}
        type={rest.type ?? "submit"}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        className={`${classes} disabled:[&>canvas]:hidden`}
        theme={theme}
        color={theme === "dark" ? "#ffffff" : "#6acdee"}
      >
        {content}
      </StarBorder>
    );
  }

  return (
    <button
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {content}
    </button>
  );
}
