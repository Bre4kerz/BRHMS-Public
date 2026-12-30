// Extensión del tema de Tailwind; la carga app/tailwind.config.cjs.
// Usage: bg-surface, text-muted, border-input, rounded-lg, shadow-card.
//
// Colors read space-separated RGB channels from the CSS vars in tokens.css
// via rgb(var(--color-x) / <alpha-value>), so every color also takes Tailwind's
// opacity modifier (bg-surface/50, border-danger/35, etc.) — same mechanism
// the DS and TIK apps use for their glass surfaces.
const token = (name) => `rgb(var(--color-${name}) / <alpha-value>)`;

/** @type {Partial<import('tailwindcss').Config['theme']>} */
module.exports = {
  extend: {
    colors: {
      bg: token("bg"),
      surface: token("surface"),
      "surface-inverse": token("surface-inverse"),
      border: {
        DEFAULT: token("border"),
        input: token("border-input"),
      },
      text: {
        DEFAULT: token("text"),
        muted: token("text-muted"),
      },
      accent: {
        DEFAULT: token("accent"),
        on: token("on-accent"),
      },
      danger: token("danger"),
      success: token("success"),
      warning: token("warning"),
    },
    fontFamily: {
      sans: ["var(--font-sans)"],
      mono: ["var(--font-mono)"],
      digital: ["var(--font-digital)"],
    },
    fontSize: {
      xs: ["var(--text-xs-size)", { lineHeight: "var(--text-xs-line)" }],
      sm: ["var(--text-sm-size)", { lineHeight: "var(--text-sm-line)" }],
      base: ["var(--text-base-size)", { lineHeight: "var(--text-base-line)" }],
      lg: ["var(--text-lg-size)", { lineHeight: "var(--text-lg-line)" }],
      xl: ["var(--text-xl-size)", { lineHeight: "var(--text-xl-line)" }],
      display: ["var(--text-display-size)", { lineHeight: "var(--text-display-line)" }],
    },
    spacing: {
      0: "var(--space-0)", 1: "var(--space-1)", 2: "var(--space-2)",
      3: "var(--space-3)", 4: "var(--space-4)", 5: "var(--space-5)",
      6: "var(--space-6)", 7: "var(--space-7)", 8: "var(--space-8)",
    },
    borderRadius: {
      sm: "var(--radius-sm)",
      md: "var(--radius-md)",
      lg: "var(--radius-lg)",
      pill: "var(--radius-pill)",
    },
    boxShadow: {
      card: "var(--shadow-card)",
      pop: "var(--shadow-pop)",
    },
    transitionDuration: {
      fast: "var(--motion-fast)",
      base: "var(--motion-base)",
    },
    transitionTimingFunction: {
      brand: "var(--motion-ease)",
    },
  },
};
