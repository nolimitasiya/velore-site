"use client";

type CsvValue = string | number | null;

function escapeCell(value: CsvValue): string {
  let text = value === null ? "" : String(value);

  // Protect spreadsheet applications from formula injection.
  if (/^[\s]*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text)) {
    text = "'" + text;
  }

  return '"' + text.replaceAll('"', '""') + '"';
}

export default function DemoCsvDownload({
  filename,
  headers,
  rows,
}: {
  filename: string;
  headers: readonly string[];
  rows: readonly (readonly CsvValue[])[];
}) {
  function download() {
    const content = [
      headers.map(escapeCell).join(","),
      ...rows.map((row) => row.map(escapeCell).join(",")),
    ].join("\r\n");

    const blob = new Blob(
      ["\uFEFF", content],
      { type: "text/csv;charset=utf-8" },
    );

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = `DEMO-${filename}.csv`;

    document.body.appendChild(link);
    link.click();
    link.remove();

    window.setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);
  }

  return (
    <button
      type="button"
      onClick={download}
      className="rounded-xl border border-black/10 bg-white px-4 py-2 text-sm font-medium hover:bg-neutral-50"
    >
      Download simulated CSV
    </button>
  );
}
