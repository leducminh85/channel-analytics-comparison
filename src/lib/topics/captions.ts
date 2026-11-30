import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

// Caption download mirrors deep-searching (nextjs-app/scripts/video-analysis-db-worker.py):
// for each cookie file ask yt-dlp for the caption tracks (manual first, then automatic),
// download the json3 track with the same cookies, retry up to 3 times with a short backoff.

export const CAPTION_WORD_LIMIT = Number(process.env.TOPIC_CAPTION_WORDS) || 2000;
const LANGUAGE_PRIORITY = (process.env.TOPIC_CAPTION_LANGS || "en,vi").split(",").map(lang => lang.trim().toLowerCase()).filter(Boolean);
const FETCH_ATTEMPTS = Math.max(1, Number(process.env.TOPIC_CAPTION_FETCH_ATTEMPTS) || 3);
const YTDLP_TIMEOUT_MS = 90000;
const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export type CaptionResult =
  | { status: "OK"; text: string; language: string; kind: "manual" | "auto" }
  | { status: "NONE" | "UNAVAILABLE"; reason: string }
  | { status: "BLOCKED"; reason: string };

type Track = { ext?: string; url?: string };
type TrackGroups = Record<string, Track[] | undefined>;

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

function ytdlpCommand(): [string, string[]] {
  const configured = process.env.YTDLP_BIN?.trim();
  if (configured) {
    const [bin, ...rest] = configured.split(/\s+/);
    return [bin, rest];
  }
  // pip installs on Windows often leave yt-dlp.exe off PATH; the module form always works.
  return process.platform === "win32" ? ["python", ["-m", "yt_dlp"]] : ["yt-dlp", []];
}

function runYtdlp(args: string[]) {
  const [bin, prefix] = ytdlpCommand();
  return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
    const child = spawn(bin, [...prefix, ...args], { windowsHide: true, env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
    const out: Buffer[] = [];
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), YTDLP_TIMEOUT_MS);
    child.stdout.on("data", chunk => out.push(chunk));
    child.stderr.on("data", chunk => { if (stderr.length < 8000) stderr += chunk.toString(); });
    child.on("error", error => { clearTimeout(timer); reject(new Error(`Không chạy được yt-dlp (${bin}): ${error.message}`)); });
    child.on("close", code => { clearTimeout(timer); resolve({ code, stdout: Buffer.concat(out).toString("utf8"), stderr }); });
  });
}

/** Same rule as deep-searching's is_valid_netscape_cookie_file: header line + 7 tab-separated fields per cookie. */
export function isValidNetscapeCookies(content: string) {
  const lines = content.replace(/^﻿/, "").split(/\r?\n/);
  const first = lines.find(line => line.trim())?.trim();
  if (first !== "# Netscape HTTP Cookie File" && first !== "# HTTP Cookie File") return false;
  let cookies = 0;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || (trimmed.startsWith("#") && !trimmed.startsWith("#HttpOnly_"))) continue;
    const fields = line.split("\t");
    if (fields.length !== 7) return false;
    const [domain, sub, cookiePath, secure, expires] = fields;
    if (!domain || !cookiePath || !["TRUE", "FALSE"].includes(sub) || !["TRUE", "FALSE"].includes(secure) || (expires && !/^\d+$/.test(expires))) return false;
    cookies++;
  }
  return cookies > 0;
}

let warnedCookies = false;
export function findCookieFiles() {
  const configured = [process.env.YTDLP_COOKIES_FILE, process.env.YTDLP_COOKIES_FILE_2].filter((file): file is string => Boolean(file));
  const candidates = configured.length ? configured : ["data/cookies.txt", "data/cookies2.txt"].map(file => path.resolve(process.cwd(), file));
  const valid = [...new Set(candidates)].filter(file => {
    try {
      if (isValidNetscapeCookies(fs.readFileSync(file, "utf8"))) return true;
      console.warn(`[Topics] Ignoring invalid Netscape cookie file: ${path.basename(file)}`);
    } catch { /* missing file */ }
    return false;
  });
  if (!valid.length && !warnedCookies) {
    warnedCookies = true;
    console.warn("[Topics] No cookies.txt found (data/cookies.txt). YouTube may block caption access.");
  }
  return valid;
}

/** Cookie header for youtube.com from a Netscape file, so the caption download uses the same session as yt-dlp. */
export function youtubeCookieHeader(content: string) {
  const now = Date.now() / 1000;
  return content.split(/\r?\n/).flatMap(line => {
    const fields = line.replace(/^#HttpOnly_/, "").split("\t");
    if (fields.length !== 7 || line.startsWith("# ")) return [];
    const [domain, , , , expires, name, value] = fields;
    const expired = Number(expires) > 0 && Number(expires) < now;
    return /(^|\.)youtube\.com$/i.test(domain.replace(/^\./, "")) && !expired && name ? [`${name}=${value}`] : [];
  }).join("; ");
}

const matches = (lang: string, wanted: string) => lang.toLowerCase() === wanted || lang.toLowerCase().startsWith(`${wanted}-`);

function json3Url(tracks: Track[] | undefined) {
  return tracks?.find(track => track.ext === "json3" && track.url)?.url ?? tracks?.find(track => track.ext === "json" && track.url)?.url;
}

export function chooseCaptionTrack(subtitles: TrackGroups = {}, automatic: TrackGroups = {}) {
  const pick = (groups: TrackGroups, kind: "manual" | "auto", languages: string[]) => {
    for (const lang of languages) {
      if (lang === "live_chat") continue;
      const url = json3Url(groups[lang]);
      if (url) return { lang, url, kind };
    }
    return null;
  };
  const manual = Object.keys(subtitles);
  const auto = Object.keys(automatic);
  // Automatic captions list machine translations for every language; "-orig" is the spoken one.
  const preferredAuto = LANGUAGE_PRIORITY.flatMap(wanted => [
    ...auto.filter(lang => matches(lang, wanted) && lang.endsWith("-orig")),
    ...auto.filter(lang => matches(lang, wanted) && !lang.endsWith("-orig")),
  ]);
  return pick(subtitles, "manual", LANGUAGE_PRIORITY.flatMap(wanted => manual.filter(lang => matches(lang, wanted))))
    ?? pick(automatic, "auto", preferredAuto)
    ?? pick(subtitles, "manual", manual)
    ?? pick(automatic, "auto", auto.filter(lang => lang.endsWith("-orig")));
}

export function json3ToText(payload: unknown) {
  const events = (payload as { events?: { segs?: { utf8?: string }[] }[] })?.events ?? [];
  return events.flatMap(event => event.segs ?? []).map(seg => seg.utf8 ?? "").join("")
    .replace(/\[\s*_+\s*\]/g, " ").replace(/\s+/g, " ").trim();
}

export function firstWords(text: string, limit = CAPTION_WORD_LIMIT) {
  const words = text.split(/\s+/).filter(Boolean);
  return words.slice(0, limit).join(" ");
}

const BLOCKED = /HTTP Error 429|Too Many Requests|confirm you.?re not a bot|Sign in to confirm/i;
const UNAVAILABLE = /Private video|Video unavailable|has been removed|members-only|This video is not available|confirm your age/i;

export async function fetchCaption(videoId: string): Promise<CaptionResult> {
  const cookieFiles = findCookieFiles();
  const sessions: (string | null)[] = cookieFiles.length ? cookieFiles : [null];
  let lastError = "";
  let gotInfo = false;

  for (let attempt = 1; attempt <= FETCH_ATTEMPTS; attempt++) {
    for (const cookieFile of sessions) {
      const args = ["-J", "--skip-download", "--no-warnings", "--no-playlist", "--ignore-no-formats-error"];
      // YouTube extraction needs a JS runtime; Node is always present where this code runs.
      const jsRuntime = process.env.YTDLP_JS_RUNTIME ?? "node";
      if (jsRuntime) args.push("--js-runtimes", jsRuntime);
      if (cookieFile) args.push("--cookies", cookieFile);
      args.push(`https://www.youtube.com/watch?v=${videoId}`);

      const { code, stdout, stderr } = await runYtdlp(args);
      if (BLOCKED.test(stderr)) return { status: "BLOCKED", reason: "YouTube tạm chặn (429 / yêu cầu xác minh bot)." };
      if (code !== 0 || !stdout.trim()) {
        if (UNAVAILABLE.test(stderr)) return { status: "UNAVAILABLE", reason: "Video riêng tư, bị xoá hoặc giới hạn." };
        lastError = stderr.split("\n").filter(Boolean).pop()?.slice(0, 200) || `yt-dlp exit ${code}`;
        continue;
      }
      gotInfo = true;
      const info = JSON.parse(stdout) as { subtitles?: TrackGroups; automatic_captions?: TrackGroups };
      const track = chooseCaptionTrack(info.subtitles, info.automatic_captions);
      if (!track) continue;

      const cookie = cookieFile ? youtubeCookieHeader(fs.readFileSync(cookieFile, "utf8")) : "";
      const response = await fetch(track.url, {
        signal: AbortSignal.timeout(30000),
        headers: { "User-Agent": USER_AGENT, ...(cookie ? { Cookie: cookie } : {}) },
      }).catch(error => { lastError = (error as Error).message; return null; });
      if (response?.status === 429) return { status: "BLOCKED", reason: "YouTube tạm chặn tải phụ đề (429)." };
      if (!response?.ok) { if (response) lastError = `Tải phụ đề lỗi HTTP ${response.status}.`; continue; }
      const text = firstWords(json3ToText(await response.json().catch(() => null)));
      if (text.split(" ").length >= 20) return { status: "OK", text, language: track.lang.replace(/-orig$/, ""), kind: track.kind };
    }
    if (attempt < FETCH_ATTEMPTS) await pause(Math.min(2 * attempt, 5) * 1000);
  }
  // Only a hard failure when yt-dlp never managed to read the video at all.
  if (!gotInfo && lastError) throw new Error(`yt-dlp lỗi: ${lastError}`);
  return { status: "NONE", reason: "Video không có phụ đề." };
}
