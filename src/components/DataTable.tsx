import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Search } from 'lucide-react';

interface DataTableProps {
  columns: string[];
  rows: Record<string, unknown>[];
  pageSize?: number;
  searchable?: boolean;
}

export function DataTable({ columns, rows, pageSize = 12, searchable = true }: DataTableProps) {
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [filterText, setFilterText] = useState('');

  const filtered = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((row) =>
      columns.some((col) => {
        const val = row[col];
        return val !== null && val !== undefined && String(val).toLowerCase().includes(q);
      })
    );
  }, [rows, columns, filterText]);

  const sorted = useMemo(() => {
    if (!sortCol) return filtered;
    return [...filtered].sort((a, b) => {
      const va = a[sortCol];
      const vb = b[sortCol];
      if (va === vb) return 0;
      if (va === null || va === undefined) return 1;
      if (vb === null || vb === undefined) return -1;
      if (typeof va === 'number' && typeof vb === 'number') {
        return sortDir === 'asc' ? va - vb : vb - va;
      }
      const sa = String(va).toLowerCase();
      const sb = String(vb).toLowerCase();
      return sortDir === 'asc' ? sa.localeCompare(sb) : sb.localeCompare(sa);
    });
  }, [filtered, sortCol, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageRows = sorted.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const handleSort = (col: string) => {
    if (sortCol === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortCol(col);
      setSortDir('asc');
    }
    setPage(1);
  };

  if (columns.length === 0) {
    return (
      <div className="rounded-lg border border-slate-200 p-6 text-center text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
        No columns returned.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {searchable && rows.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => {
                setFilterText(e.target.value);
                setPage(1);
              }}
              placeholder="Filter rows..."
              className="w-full rounded-lg border border-[#d2d6de] bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#3c8dbc] focus:outline-none dark:border-slate-700 dark:bg-[#0f1419] dark:text-slate-100"
            />
          </div>
          <div className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
            {sorted.length.toLocaleString()} rows
          </div>
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border border-[#d2d6de] dark:border-slate-800">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-[#9ec1d8] bg-[#b8d4e8] dark:border-slate-700 dark:bg-[#1e3547]">
              {columns.map((col) => {
                const isSorted = sortCol === col;
                return (
                  <th key={col} className="px-3 py-2.5 font-semibold text-[#1c2833] dark:text-slate-100">
                    <button
                      type="button"
                      onClick={() => handleSort(col)}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap hover:text-[#246288] dark:hover:text-[#7cc0e8]"
                    >
                      <span>{col}</span>
                      {isSorted ? (
                        sortDir === 'asc' ? (
                          <ArrowUp className="h-3 w-3 text-[#2c6f99] dark:text-[#7cc0e8]" />
                        ) : (
                          <ArrowDown className="h-3 w-3 text-[#2c6f99] dark:text-[#7cc0e8]" />
                        )
                      ) : (
                        <ArrowUpDown className="h-3 w-3 opacity-45" />
                      )}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/70">
            {pageRows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-3 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  No matching records found.
                </td>
              </tr>
            ) : (
              pageRows.map((row, rIdx) => (
                <tr
                  key={rIdx}
                  className={`${
                    rIdx % 2 === 0
                      ? 'bg-white dark:bg-[#161e26]'
                      : 'bg-[#f4f7fa] dark:bg-[#1a242e]'
                  } transition-colors hover:bg-[#e8f2f9] dark:hover:bg-[#213140]`}
                >
                  {columns.map((col) => {
                    const val = row[col];
                    const isNum = typeof val === 'number';
                    return (
                      <td
                        key={col}
                        className={`max-w-[260px] truncate px-3 py-2.5 text-slate-700 dark:text-slate-300 ${
                          isNum ? 'font-mono tabular-nums' : ''
                        }`}
                        title={val !== null && val !== undefined ? String(val) : 'NULL'}
                      >
                        {val === null || val === undefined ? (
                          <span className="text-slate-400 italic">NULL</span>
                        ) : (
                          String(val)
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span className="tabular-nums">
            Page {currentPage} of {totalPages}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              Prev
            </button>
            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-800 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
