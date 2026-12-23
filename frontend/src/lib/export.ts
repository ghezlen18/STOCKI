/**
 * Client-side CSV export & Printable PDF Report helpers.
 */

export function exportToCsv(filename: string, headers: string[], rows: Array<Array<unknown>>): void {
  const escapeCell = (val: unknown): string => {
    const str = val === null || val === undefined ? "" : String(val);
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [
    headers.map(escapeCell).join(","),
    ...rows.map((r) => r.map(escapeCell).join(",")),
  ];
  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function printReport(title: string, headers: string[], rows: Array<Array<unknown>>): void {
  const esc = (s: unknown) =>
    String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${esc(title)} — STOCKI ERP</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #0f172a; padding: 28px; }
    .brand-bar { display: flex; align-items: center; justify-content: space-between; background: #1B56C6; color: #FFFFFF; padding: 14px 18px; border-radius: 12px; border-bottom: 4px solid #FFCA18; margin-bottom: 18px; }
    .brand-left { display: flex; align-items: center; gap: 12px; }
    .brand-name { font-size: 18px; font-weight: 800; letter-spacing: 0.06em; }
    .brand-tag { background: #FFCA18; color: #0F265C; font-size: 10px; font-weight: 800; padding: 3px 8px; border-radius: 999px; letter-spacing: 0.08em; }
    h1 { font-size: 20px; margin: 0 0 4px 0; color: #1B56C6; }
    .meta { font-size: 12px; color: #64748b; margin-bottom: 18px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
    th { background: #EAF1FF; color: #1B56C6; font-weight: 700; text-transform: uppercase; font-size: 11px; }
    tr:nth-child(even) { background: #f8fafc; }
    @media print { body { padding: 0; } .brand-bar { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
  </style>
</head>
<body>
  <div class="brand-bar">
    <div class="brand-left">
      <svg width="32" height="32" viewBox="0 0 128 128" fill="none" xmlns="http://www.w3.org/2000/svg">
        <rect width="128" height="128" rx="28" fill="#123F99"/>
        <path d="M18 34V22a4 4 0 0 1 4-4h12M110 34V22a4 4 0 0 0-4-4H94M18 94v12a4 4 0 0 0 4 4h12M110 94v12a4 4 0 0 1-4 4H94" stroke="#FFCA18" stroke-width="5" stroke-linecap="round" opacity="0.72"/>
        <circle cx="64" cy="56" r="30" stroke="#FFCA18" stroke-width="13.5"/>
        <path d="M88 70C84 88 70 99 50 102" stroke="#FFCA18" stroke-width="13.5" stroke-linecap="round"/>
        <polygon points="64,38 79,46.5 64,55 49,46.5" fill="#FFCA18"/>
        <polygon points="49,48.5 62.5,56.5 62.5,73 49,65" fill="#FFCA18"/>
        <polygon points="79,48.5 65.5,56.5 65.5,73 79,65" fill="#FFFFFF"/>
      </svg>
      <span class="brand-name">STOCKI · ستوكي</span>
    </div>
    <span class="brand-tag">SMART ERP</span>
  </div>
  <h1>${esc(title)}</h1>
  <div class="meta">STOCKI ERP — Generated ${new Date().toLocaleString()}</div>
  <table>
    <thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead>
    <tbody>
      ${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}
    </tbody>
  </table>
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`;

  const w = window.open("", "_blank", "width=1024,height=768");
  if (!w) return;
  w.document.open();
  w.document.write(html);
  w.document.close();
}
