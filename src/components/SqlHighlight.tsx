import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

const SQL_KEYWORDS = new Set([
  'SELECT',
  'FROM',
  'WHERE',
  'JOIN',
  'INNER',
  'LEFT',
  'RIGHT',
  'ON',
  'GROUP',
  'BY',
  'HAVING',
  'ORDER',
  'ASC',
  'DESC',
  'LIMIT',
  'OFFSET',
  'AS',
  'AND',
  'OR',
  'NOT',
  'IN',
  'IS',
  'NULL',
  'CASE',
  'WHEN',
  'THEN',
  'ELSE',
  'END',
  'WITH',
  'DISTINCT',
  'UNION',
  'ALL',
  'COUNT',
  'AVG',
  'SUM',
  'MIN',
  'MAX',
  'ROUND',
  'COALESCE',
  'NULLIF',
  'CAST',
]);

export function SqlHighlight({ sql, title = 'Generated SQL' }: { sql: string; title?: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(sql);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const tokens = sql.split(/(\s+|[(),.;=<>!]+|'[^']*'|"[^"]*")/g);

  return (
    <div className="overflow-hidden rounded-lg border border-[#d2d6de] bg-[#1a2226] text-slate-100 dark:border-slate-800">
      <div className="flex items-center justify-between border-b border-[#2c3b41] px-3 py-2 text-xs">
        <span className="font-medium text-slate-300">{title}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 rounded px-2 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
        >
          {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
          {copied ? 'Copied' : 'Copy SQL'}
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 font-mono text-xs leading-relaxed">
        <code>
          {tokens.map((tok, i) => {
            if (!tok) return null;
            if (tok.startsWith("'") && tok.endsWith("'")) {
              return (
                <span key={i} className="text-emerald-400">
                  {tok}
                </span>
              );
            }
            if (SQL_KEYWORDS.has(tok.toUpperCase())) {
              return (
                <span key={i} className="font-semibold text-[#6cb6e3]">
                  {tok}
                </span>
              );
            }
            if (/^\d+(\.\d+)?$/.test(tok)) {
              return (
                <span key={i} className="text-amber-300">
                  {tok}
                </span>
              );
            }
            return <span key={i}>{tok}</span>;
          })}
        </code>
      </pre>
    </div>
  );
}
