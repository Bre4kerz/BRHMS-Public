import { useMemo, useState } from "react";
import { CaretLeft, CaretRight, CaretUpDown } from "@phosphor-icons/react";
import { Button } from "./Button";

export interface Column<T> {
  key: string;
  header: string;
  render: (row: T) => React.ReactNode;
  sortValue?: (row: T) => string | number;
  /** Valor para CSV/Excel cuando render devuelve JSX (si no, se usa sortValue o el texto de render). */
  exportValue?: (row: T) => string | number | null;
}

interface Props<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  emptyMessage?: string;
  onNew?: () => void;
  newLabel?: string;
  csvFilename?: string;
}

function cellValue<T>(c: Column<T>, row: T): string | number | null {
  if (c.exportValue) return c.exportValue(row);
  const r = c.render(row);
  if (typeof r === "string" || typeof r === "number") return r;
  return c.sortValue ? c.sortValue(row) : null;
}

function toCsvValue(v: unknown) {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function DataTable<T>({
  columns, rows, rowKey, emptyMessage = "Ningún dato disponible en esta tabla",
  onNew, newLabel = "Nuevo", csvFilename = "listado",
}: Props<T>) {
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<1 | -1>(1);
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(0);

  const filtered = useMemo(() => {
    if (!query.trim()) return rows;
    const q = query.toLowerCase();
    return rows.filter((row) =>
      columns.some((c) => String(c.render(row) ?? "").toLowerCase().includes(q)),
    );
  }, [rows, query, columns]);

  const sorted = useMemo(() => {
    if (!sortKey) return filtered;
    const col = columns.find((c) => c.key === sortKey);
    if (!col?.sortValue) return filtered;
    return [...filtered].sort((a, b) => {
      const av = col.sortValue!(a);
      const bv = col.sortValue!(b);
      return av < bv ? -1 * sortDir : av > bv ? 1 * sortDir : 0;
    });
  }, [filtered, sortKey, sortDir, columns]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const pageRows = sorted.slice(page * pageSize, page * pageSize + pageSize);

  function exportCsv() {
    const header = columns.map((c) => toCsvValue(c.header)).join(",");
    const body = sorted.map((row) => columns.map((c) => toCsvValue(cellValue(c, row))).join(",")).join("\n");
    const blob = new Blob([header + "\n" + body], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${csvFilename}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function exportXlsx() {
    // Import dinámico: la librería solo se descarga cuando alguien exporta.
    const { default: writeExcelFile } = await import("write-excel-file/browser");
    const data = [
      columns.map((c) => ({ value: c.header, fontWeight: "bold" as const })),
      ...sorted.map((row) => columns.map((c) => {
        const v = cellValue(c, row);
        return typeof v === "number" ? { value: v } : { value: v ?? "" };
      })),
    ];
    await writeExcelFile(data, { stickyRowsCount: 1 }, { worker: false }).toFile(`${csvFilename}.xlsx`);
  }

  return (
    <div className="bg-surface rounded-lg shadow-card p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex flex-wrap gap-2">
          {onNew ? <Button size="sm" onClick={onNew}>{newLabel}</Button> : null}
          <Button size="sm" variant="secondary" onClick={exportCsv}>CSV</Button>
          <Button size="sm" variant="secondary" onClick={() => window.print()}>Imprimir</Button>
          <Button size="sm" variant="secondary" onClick={exportXlsx}>Excel</Button>
          <Button size="sm" variant="ghost" disabled title="Todavía no disponible">PDF</Button>
        </div>
        <label className="flex items-center gap-2 text-sm text-text-muted">
          Buscar
          <input
            type="search"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setPage(0); }}
            className="rounded-md border border-border-input/70 bg-bg/55 px-2 py-1 text-text text-sm focus-visible:border-accent"
          />
        </label>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-text-muted">
              {columns.map((c) => (
                <th key={c.key} scope="col" className="py-2 pr-4 font-medium">
                  {c.sortValue ? (
                    <button
                      className="inline-flex items-center gap-1 hover:text-text"
                      onClick={() => {
                        if (sortKey === c.key) setSortDir((d) => (d === 1 ? -1 : 1));
                        else { setSortKey(c.key); setSortDir(1); }
                      }}
                    >
                      {c.header} <CaretUpDown size={12} aria-hidden="true" />
                    </button>
                  ) : c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pageRows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="py-6 text-center text-text-muted">
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              pageRows.map((row) => (
                <tr key={rowKey(row)} className="border-b border-border last:border-0">
                  {columns.map((c) => (
                    <td key={c.key} className="py-3 pr-4">{c.render(row)}</td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 mt-4 text-sm text-text-muted">
        <label className="flex items-center gap-2">
          Mostrar
          <select
            value={pageSize}
            onChange={(e) => { setPageSize(Number(e.target.value)); setPage(0); }}
            className="rounded-md border border-border-input/70 bg-bg/55 px-2 py-1 text-text"
          >
            {[10, 25, 50].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <p>
          Mostrando {sorted.length === 0 ? 0 : page * pageSize + 1}–{Math.min(sorted.length, (page + 1) * pageSize)} de {sorted.length} registros
        </p>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" disabled={page === 0} onClick={() => setPage((p) => p - 1)} aria-label="Página anterior">
            <CaretLeft size={14} />
          </Button>
          <Button size="sm" variant="secondary" disabled={page >= totalPages - 1} onClick={() => setPage((p) => p + 1)} aria-label="Página siguiente">
            <CaretRight size={14} />
          </Button>
        </div>
      </div>
    </div>
  );
}
