/** Fecha local AAAA-MM-DD. No usar toISOString(): da la fecha UTC, que en México ya es mañana desde las 6 p. m. */
export function toISO(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export const today = () => toISO(new Date());
