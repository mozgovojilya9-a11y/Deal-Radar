"use client";

import type { FastMover } from "@/lib/deals";
import { modelName } from "@/lib/card";
import { euro, pct } from "./ui";

/** Models that find a buyer fastest: worth hunting for, whatever the catalogue holds right now. */
export function FastMovers({ rows, limit, onCategory }: { rows: FastMover[]; limit?: number; onCategory: (key: string) => void }) {
  const shown = limit ? rows.slice(0, limit) : rows;
  const max = Math.max(...shown.map((row) => row.share), 0.01);
  return (
    <ol className="movers">
      {shown.map((row) => (
        <li key={row.category_key + row.name}>
          <button type="button" onClick={() => onCategory(row.category_key)}>
            <span className="mover-name"><b>{modelName(row.name)}</b><small>{row.category_label} · обычно просят {euro(row.price)}</small></span>
            <span className="mover-share"><b>{pct(row.share)}</b><small>{row.days != null ? "за ~" + row.days + " дн" : row.reserved + " из " + row.listed}</small></span>
            <i aria-hidden="true"><em style={{ width: (row.share / max) * 100 + "%" }} /></i>
          </button>
        </li>
      ))}
    </ol>
  );
}
