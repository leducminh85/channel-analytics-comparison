"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clipboard,
  FileSpreadsheet,
  ImageIcon,
  LinkIcon,
  Loader2,
  Upload,
  UploadCloud,
} from "lucide-react";
import { importChannelsToGroup } from "@/app/actions/channelActions";

type ImportMode = "text" | "image" | "excel";

const CHANNEL_IMPORT_DELAY_MS = 3000;

const modeOptions: Array<{ mode: ImportMode; label: string; icon: typeof LinkIcon }> = [
  { mode: "text", label: "Đường dẫn", icon: LinkIcon },
  { mode: "image", label: "Ảnh", icon: ImageIcon },
  { mode: "excel", label: "Excel", icon: FileSpreadsheet },
];

function getErrorMessage(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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

export default function AddChannelForm({ groupId }: { groupId: string }) {
  const imageInputRef = useRef<HTMLInputElement>(null);
  const excelInputRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<ImportMode>("text");
  const [rawText, setRawText] = useState("");
  const [urls, setUrls] = useState<string[]>([]);
  const [excelFile, setExcelFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [progressMessage, setProgressMessage] = useState("");
  const [ocrProgress, setOcrProgress] = useState<number | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [notAdded, setNotAdded] = useState<string[]>([]);
  const [isParsingImage, setIsParsingImage] = useState(false);
  const [isDraggingImage, setIsDraggingImage] = useState(false);

  const detectedUrls = useMemo(() => extractYoutubeUrls(rawText), [rawText]);
  const activeUrls = urls.length > 0 ? urls : detectedUrls;
  const isBusy = isImporting || isParsingImage;
  const canImport =
    mode === "excel"
      ? Boolean(excelFile) && !isBusy
      : activeUrls.length > 0 && !isBusy;

  const resetFeedback = useCallback(() => {
    setError("");
    setNotice("");
    setNotAdded([]);
    setProgressMessage("");
  }, []);

  const setTextAndUrls = useCallback((text: string, nextUrls?: string[]) => {
    setRawText(text);
    setUrls(nextUrls || []);
    resetFeedback();
  }, [resetFeedback]);

  const resetInputsForMode = (nextMode: ImportMode) => {
    setMode(nextMode);
    setRawText("");
    setUrls([]);
    setExcelFile(null);
    resetFeedback();
  };

  const importUrlsSequentially = async (nextUrls: string[]) => {
    const uniqueUrls = Array.from(new Set(nextUrls.map((url) => url.trim()).filter(Boolean)));
    if (uniqueUrls.length === 0) throw new Error("Không tìm thấy đường dẫn kênh YouTube để thêm");

    let added = 0;
    let skipped = 0;
    let failed = 0;
    const problems: string[] = [];
    const failedUrls: string[] = [];

    for (const [index, url] of uniqueUrls.entries()) {
      setProgressMessage(`Đang thêm kênh ${index + 1}/${uniqueUrls.length}: ${url.replace(/^https?:\/\/(www\.)?/, "")}`);
      if (index > 0) {
        await delay(CHANNEL_IMPORT_DELAY_MS);
      }

      try {
        const result = await importChannelsToGroup([url], groupId);
        const item = result.items[0];

        if (item?.status === "added") {
          added += 1;
        } else if (item?.status === "skipped") {
          skipped += 1;
          problems.push(`${url}: ${item.message || "Bỏ qua"}`);
        } else {
          failed += 1;
          failedUrls.push(url);
          problems.push(`${url}: ${item?.message || "Không thể thêm kênh"}`);
        }
      } catch (error: unknown) {
        failed += 1;
        failedUrls.push(url);
        problems.push(`${url}: ${getErrorMessage(error, "Không thể thêm kênh")}`);
      }
    }

    if (added) setNotice(`Đã thêm ${added} kênh`);
    setNotAdded(problems);
    setProgressMessage("");

    return { added, skipped, failed, failedUrls };
  };

  const handleImport = async () => {
    resetFeedback();
    setIsImporting(true);

    try {
      if (mode === "excel") {
        if (!excelFile) return;

        setProgressMessage(`Đang đọc file: ${excelFile.name}`);
        const excelUrls = await extractYoutubeUrlsFromSpreadsheet(excelFile);
        if (excelUrls.length === 0) throw new Error("Không tìm thấy đường dẫn kênh YouTube trong file");

        await importUrlsSequentially(excelUrls);
        setExcelFile(null);
        if (excelInputRef.current) excelInputRef.current.value = "";
        return;
      }

      if (!activeUrls.length) return;

      const result = await importUrlsSequentially(activeUrls);
      // Only the links that failed stay in the box, ready to fix or try again.
      setRawText(result.failedUrls.join("\n"));
      setUrls([]);
    } catch (error: unknown) {
      setError(getErrorMessage(error, "Không thể thêm danh sách kênh"));
    } finally {
      setIsImporting(false);
    }
  };

  const handleImageFile = useCallback(async (file: File | null) => {
    if (!file) return;
    setMode("image");
    setIsParsingImage(true);
    setOcrProgress(0);
    resetFeedback();

    try {
      const { recognize } = await import("tesseract.js");
      const response = await recognize(file, "eng", {
        logger: (message) => {
          if (message.status === "recognizing text" && typeof message.progress === "number") {
            setOcrProgress(Math.round(message.progress * 100));
          }
        },
      });
      const text = response.data.text;
      const nextUrls = extractYoutubeUrls(text);
      setTextAndUrls(nextUrls.join("\n"), nextUrls);
      if (nextUrls.length === 0) {
        setError("Không tìm thấy đường dẫn kênh YouTube trong ảnh");
      }
    } catch (error: unknown) {
      setError(getErrorMessage(error, "Không thể đọc đường dẫn từ ảnh"));
    } finally {
      setIsParsingImage(false);
      setOcrProgress(null);
    }
  }, [resetFeedback, setTextAndUrls]);

  const handleImageDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDraggingImage(false);
    const file = Array.from(event.dataTransfer.files).find((item) => item.type.startsWith("image/"));
    handleImageFile(file || null);
  };

  useEffect(() => {
    if (mode !== "image") return;

    const handlePaste = (event: ClipboardEvent) => {
      const file = Array.from(event.clipboardData?.files || []).find((item) =>
        item.type.startsWith("image/")
      );
      if (file) {
        event.preventDefault();
        handleImageFile(file);
      }
    };

    document.addEventListener("paste", handlePaste);
    return () => document.removeEventListener("paste", handlePaste);
  }, [mode, handleImageFile]);

  return (
    <div className="rounded-2xl border border-[#E5EAF4] bg-white p-5 shadow-xs">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-[#20263A]">Thêm kênh YouTube</h3>
          <p className="mt-0.5 text-xs text-[#667085]">
            Thêm nhiều kênh từ đường dẫn, ảnh chụp hoặc file Excel.
          </p>
        </div>
        <div className="grid grid-cols-3 rounded-xl bg-[#F1F4FF] p-1">
          {modeOptions.map((option) => {
            const Icon = option.icon;
            const active = mode === option.mode;

            return (
              <button
                key={option.mode}
                type="button"
                onClick={() => resetInputsForMode(option.mode)}
                className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active ? "bg-white text-[#7357FF] shadow-xs" : "text-[#667085] hover:text-[#20263A]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      {mode === "text" && (
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-[#667085]">
            Danh sách đường dẫn kênh
          </label>
          <div className="relative">
            <LinkIcon className="absolute left-3.5 top-3.5 h-4 w-4 text-[#8A94A6]" />
            <textarea
              value={rawText}
              onChange={(event) => setTextAndUrls(event.target.value)}
              placeholder="Dán nhiều đường dẫn, mỗi dòng một kênh hoặc cả đoạn văn có chứa đường dẫn YouTube"
              className="min-h-32 w-full resize-y rounded-xl border border-[#E5EAF4] bg-white py-3 pl-10 pr-4 text-base sm:text-xs text-[#20263A] placeholder:text-[#98A2B3] transition-colors focus:border-[#7357FF] focus:outline-none focus:ring-2 focus:ring-[#7357FF]/10"
              disabled={isBusy}
            />
          </div>
        </div>
      )}

      {mode === "image" && (
        <div
          onDragOver={(event) => {
            event.preventDefault();
            setIsDraggingImage(true);
          }}
          onDragLeave={() => setIsDraggingImage(false)}
          onDrop={handleImageDrop}
          className={`rounded-2xl border border-dashed p-5 transition-colors ${
            isDraggingImage ? "border-[#7357FF] bg-[#EEE9FF]" : "border-[#CBD5E1] bg-[#F7F9FF]"
          }`}
        >
          <button
            type="button"
            onClick={() => imageInputRef.current?.click()}
            disabled={isBusy}
            className="flex w-full flex-col items-center justify-center rounded-xl bg-white px-4 py-8 text-center transition-colors hover:bg-[#F7F9FF] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isParsingImage ? (
              <Loader2 className="mb-3 h-8 w-8 animate-spin text-[#7357FF]" />
            ) : (
              <UploadCloud className="mb-3 h-8 w-8 text-[#7357FF]" />
            )}
            <span className="text-sm font-bold text-[#20263A]">
              {isParsingImage
                ? `Đang đọc ảnh${ocrProgress !== null ? ` (${ocrProgress}%)` : ""}`
                : "Chọn, kéo-thả hoặc dán ảnh chứa đường dẫn"}
            </span>
            <span className="mt-1 flex items-center gap-1 text-xs text-[#667085]">
              <Clipboard className="h-3.5 w-3.5" />
              Copy ảnh rồi nhấn Cmd/Ctrl+V khi đang ở tab này
            </span>
          </button>
          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            disabled={isBusy}
            onChange={(event) => handleImageFile(event.target.files?.[0] || null)}
          />
        </div>
      )}

      {mode === "excel" && (
        <div className="rounded-2xl border border-dashed border-[#CBD5E1] bg-[#F7F9FF] p-5">
          <button
            type="button"
            onClick={() => excelInputRef.current?.click()}
            disabled={isBusy}
            className="flex w-full flex-col items-center justify-center rounded-xl bg-white px-4 py-8 text-center transition-colors hover:bg-[#F7F9FF] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isImporting ? (
              <Loader2 className="mb-3 h-8 w-8 animate-spin text-[#7357FF]" />
            ) : (
              <FileSpreadsheet className="mb-3 h-8 w-8 text-[#7357FF]" />
            )}
            <span className="text-sm font-bold text-[#20263A]">
              {excelFile ? excelFile.name : "Chọn file Excel chứa đường dẫn kênh"}
            </span>
            <span className="mt-1 text-xs text-[#667085]">
              Hỗ trợ .xlsx và .csv; hệ thống sẽ tìm đường dẫn trong các ô
            </span>
          </button>
          <input
            ref={excelInputRef}
            type="file"
            accept=".xlsx,.csv"
            className="hidden"
            disabled={isBusy}
            onChange={(event) => {
              setExcelFile(event.target.files?.[0] || null);
              resetFeedback();
            }}
          />
        </div>
      )}

      {mode === "image" && rawText && (
        <div className="mt-4 rounded-xl border border-[#E5EAF4] bg-[#F7F9FF] p-3">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-bold text-[#667085]">Đường dẫn tìm được</p>
            <span className="rounded-full bg-white px-2 py-0.5 text-[12px] font-bold text-[#667085] border border-[#E5EAF4]">
              {activeUrls.length} đường dẫn
            </span>
          </div>
          <textarea
            value={activeUrls.join("\n")}
            onChange={(event) => setTextAndUrls(event.target.value)}
            className="min-h-24 w-full resize-y rounded-xl border border-[#E5EAF4] bg-white px-3 py-2 text-xs text-[#20263A] focus:border-[#7357FF] focus:outline-none focus:ring-2 focus:ring-[#7357FF]/10"
          />
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={!canImport}
          onClick={handleImport}
          className="flex items-center gap-2 rounded-xl bg-[#7357FF] px-5 py-2.5 text-xs font-semibold text-white shadow-xs shadow-[#7357FF]/20 transition-all hover:bg-[#6042EC] disabled:cursor-not-allowed disabled:opacity-40"
        >
          {isBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
          Thêm kênh
        </button>
        <span className="text-xs text-[#667085]">
          {mode === "excel" ? (excelFile ? "Sẵn sàng thêm kênh từ file đã chọn" : "Chưa chọn file") : `Tìm thấy ${activeUrls.length} đường dẫn YouTube`}
        </span>
      </div>

      {progressMessage && (
        <div className="mt-3 flex items-center gap-2 rounded-xl bg-[#EEE9FF] px-4 py-2 text-xs font-medium text-[#7357FF]">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          <span className="min-w-0 truncate">{progressMessage}</span>
        </div>
      )}

      {error && (
        <div className="mt-3 flex items-center gap-2 rounded-xl bg-rose-50 px-4 py-2 text-xs font-medium text-rose-600">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          {error}
        </div>
      )}

      {notice && (
        <div className="mt-3 flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-2 text-xs font-medium text-emerald-700">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 break-words">{notice}</span>
        </div>
      )}

      {notAdded.length > 0 && (
        <div role="alert" className="mt-3 rounded-xl bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          <p className="flex items-center gap-2 font-semibold"><AlertCircle className="h-3.5 w-3.5 shrink-0" />{notAdded.length} đường dẫn không được thêm</p>
          <ul className="mt-1.5 max-h-40 space-y-1 overflow-y-auto pl-5.5">
            {notAdded.map(problem => <li key={problem} className="break-words">{problem}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}
