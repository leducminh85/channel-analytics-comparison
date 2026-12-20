"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FileSpreadsheet, ImageIcon, LinkIcon, Loader2, X } from "lucide-react";
import type { AddProgress } from "@/app/actions/channelSetupActions";

type Mode = "text" | "image" | "excel";

const MODES: { mode: Mode; label: string; icon: typeof LinkIcon }[] = [
  { mode: "text", label: "Link", icon: LinkIcon },
  { mode: "image", label: "Ảnh", icon: ImageIcon },
  { mode: "excel", label: "Excel", icon: FileSpreadsheet },
];

function extractYoutubeUrls(text: string) {
  const urlPattern =
    /(?:https?:\/\/)?(?:www\.|m\.)?youtube\.com\/(?:channel\/UC[a-zA-Z0-9_-]{22}|@[a-zA-Z0-9._-]+)/gi;

  const matches = text.match(urlPattern) || [];
  return matches
    .map((url) => url.replace(/[.,;:!?)]$/, ""))
    .filter(Boolean);
}

function getXmlText(node: Element) {
  return Array.from(node.getElementsByTagName("t"))
    .map((item) => item.textContent || "")
    .join("");
}

async function extractYoutubeUrlsFromSpreadsheet(file: File) {
  const fileName = file.name.toLowerCase();

  if (fileName.endsWith(".csv")) {
    return extractYoutubeUrls(await file.text());
  }

  if (!fileName.endsWith(".xlsx")) {
    throw new Error("Chỉ hỗ trợ file .xlsx hoặc .csv");
  }

  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const parser = new DOMParser();
  const values: string[] = [];

  const sharedStringsXml = await zip.file("xl/sharedStrings.xml")?.async("text");
  const sharedStrings = sharedStringsXml
    ? Array.from(
        parser.parseFromString(sharedStringsXml, "application/xml").getElementsByTagName("si")
      ).map(getXmlText)
    : [];

  const worksheetPaths = Object.keys(zip.files).filter((path) =>
    /^xl\/worksheets\/sheet\d+\.xml$/i.test(path)
  );

  for (const worksheetPath of worksheetPaths) {
    const worksheetXml = await zip.file(worksheetPath)?.async("text");
    if (!worksheetXml) continue;

    const worksheetFile = worksheetPath.split("/").pop() || "";
    const relationshipXml = await zip
      .file(`xl/worksheets/_rels/${worksheetFile}.rels`)
      ?.async("text");
    const relationships = new Map<string, string>();

    if (relationshipXml) {
      const relationshipDoc = parser.parseFromString(relationshipXml, "application/xml");
      Array.from(relationshipDoc.getElementsByTagName("Relationship")).forEach((item) => {
        const id = item.getAttribute("Id");
        const target = item.getAttribute("Target");
        if (id && target) relationships.set(id, target);
      });
    }

    const worksheetDoc = parser.parseFromString(worksheetXml, "application/xml");

    Array.from(worksheetDoc.getElementsByTagName("c")).forEach((cell) => {
      const type = cell.getAttribute("t");
      const rawValue = cell.getElementsByTagName("v")[0]?.textContent || "";
      let value = rawValue;

      if (type === "s") {
        value = sharedStrings[Number(rawValue)] || "";
      } else if (type === "inlineStr") {
        value = getXmlText(cell);
      }

      if (value) values.push(value);
    });

    Array.from(worksheetDoc.getElementsByTagName("hyperlink")).forEach((hyperlink) => {
      const relationshipId = hyperlink.getAttribute("r:id");
      const target = relationshipId ? relationships.get(relationshipId) : null;
      if (target) values.push(target);
    });
  }

  return extractYoutubeUrls(values.join("\n"));
}

/**
 * Links typed in, or read from a picture or a spreadsheet into the same box. Submitting hands them over and
 * closes; progress is shown by AddChannelProgress. `problems`: links of the last batch that were not added.
 */
export default function AddChannelModal({ problems, onSubmit, onClose }: {
  problems: AddProgress["problems"]; onSubmit: (links: string[]) => void; onClose: () => void;
}) {
  const titleId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<Mode>("text");
  const [text, setText] = useState(() => problems.filter(problem => problem.retry).map(problem => problem.url).join("\n"));
  const [reading, setReading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const links = [...new Set(extractYoutubeUrls(text))];

  const readFile = useCallback(async (file: File | null | undefined, kind: Mode) => {
    if (!file) return;
    setReading(true);
    setError("");
    try {
      const found = kind === "excel"
        ? await extractYoutubeUrlsFromSpreadsheet(file)
        : extractYoutubeUrls((await (await import("tesseract.js")).recognize(file, "eng")).data.text);
      if (!found.length) throw new Error("Không tìm thấy link kênh nào");
      setText(current => [...new Set([...extractYoutubeUrls(current), ...found])].join("\n"));
      setMode("text");
    } catch (err) {
      setError(err instanceof Error && err.message.length < 80 ? err.message : "Không đọc được file");
    } finally {
      setReading(false);
    }
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    // A picture can be pasted from any mode.
    const onPaste = (event: ClipboardEvent) => {
      const file = Array.from(event.clipboardData?.files ?? []).find(item => item.type.startsWith("image/"));
      if (!file) return;
      event.preventDefault();
      void readFile(file, "image");
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("paste", onPaste);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("paste", onPaste); };
  }, [onClose, readFile]);

  return createPortal(
    <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Clicking outside keeps links that were already typed. */}
      <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={text.trim() || reading ? undefined : onClose} />
      <form onSubmit={event => { event.preventDefault(); if (links.length && !reading) onSubmit(links); }}
        className="relative max-h-full w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-4 shadow-2xl sm:p-5">
        <div className="flex items-center gap-2">
          <h3 id={titleId} className="mr-auto whitespace-nowrap text-base font-bold text-[#20263A]">Thêm kênh</h3>
          <div className="flex rounded-xl bg-[#F1F4FF] p-0.5" role="group" aria-label="Cách nhập">
            {MODES.map(({ mode: value, label, icon: Icon }) => (
              <button key={value} type="button" aria-pressed={mode === value} disabled={reading} onClick={() => { setMode(value); setError(""); }}
                className={`flex items-center gap-1.5 rounded-[10px] px-2.5 py-2 text-xs font-semibold sm:py-1.5 ${mode === value ? "bg-white text-[#7357FF] shadow-xs" : "text-[#667085] hover:text-[#20263A]"}`}>
                <Icon className="hidden h-3.5 w-3.5 sm:block" />{label}
              </button>
            ))}
          </div>
          <button type="button" onClick={onClose} aria-label="Đóng" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600">
            <X className="h-4 w-4" />
          </button>
        </div>

        {mode === "text" ? (
          <textarea value={text} onChange={event => setText(event.target.value)} autoFocus aria-label="Link kênh"
            placeholder="Dán link kênh, mỗi dòng một link"
            className="mt-3 block h-32 w-full resize-y rounded-xl border border-[#E5EAF4] bg-white px-3 py-2.5 text-base text-[#20263A] outline-none placeholder:text-[#98A2B3] focus:border-[#B9A9FF] focus:ring-2 focus:ring-[#EEE9FF] sm:text-sm" />
        ) : (
          <button type="button" disabled={reading} onClick={() => fileRef.current?.click()}
            onDragOver={event => { event.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={event => { event.preventDefault(); setDragging(false); void readFile(event.dataTransfer.files[0], mode); }}
            className={`mt-3 flex h-32 w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed text-sm font-semibold text-[#475467] ${dragging ? "border-[#7357FF] bg-[#EEE9FF]" : "border-[#CBD5E1] bg-[#F7F9FF] hover:border-[#B9A9FF]"}`}>
            {reading ? <Loader2 className="h-6 w-6 animate-spin text-[#7357FF]" /> : mode === "image" ? <ImageIcon className="h-6 w-6 text-[#7357FF]" /> : <FileSpreadsheet className="h-6 w-6 text-[#7357FF]" />}
            {reading ? "Đang đọc…" : mode === "image" ? "Chọn hoặc dán ảnh" : "Chọn file .xlsx hoặc .csv"}
          </button>
        )}
        <input ref={fileRef} type="file" accept={mode === "excel" ? ".xlsx,.csv" : "image/*"} className="hidden"
          onChange={event => { void readFile(event.target.files?.[0], mode); event.target.value = ""; }} />

        {error && <p role="alert" className="mt-3 text-sm text-rose-600">{error}</p>}
        {problems.length > 0 && (
          <ul className="mt-3 max-h-40 space-y-1 overflow-y-auto rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
            {problems.map(problem => <li key={problem.url} className="break-words"><b className="font-semibold">{problem.label}</b>: {problem.message}</li>)}
          </ul>
        )}

        <div className="mt-3 flex justify-end">
          <button type="submit" disabled={!links.length || reading}
            className="h-11 w-full rounded-xl bg-[#7357FF] px-5 text-sm font-semibold text-white hover:bg-[#6042EC] disabled:opacity-50 sm:h-10 sm:w-auto">
            {links.length ? `Thêm ${links.length} kênh` : "Thêm kênh"}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
