import { convertFileSrc, invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open, save } from "@tauri-apps/plugin-dialog";
import type { Document, JobEvent, JobRequest } from "./types";

export const native = isTauri();
export const mediaUrl = (path?: string) =>
  !path
    ? ""
    : path.startsWith("data:") ||
        path.startsWith("blob:") ||
        (path.startsWith("/") && !native)
      ? path
      : native
        ? convertFileSrc(path)
        : path;
export async function pickFiles(kind: "audio" | "media"): Promise<string[]> {
  if (!native)
    throw new Error(
      "请在 Tauri 桌面窗口中导入本地文件。浏览器模式可使用演示工程体验编辑。",
    );
  const result = await open({
    multiple: true,
    directory: false,
    title: kind === "audio" ? "添加音乐" : "添加视频、图片或 GIF",
    filters: [
      {
        name: kind === "audio" ? "音乐文件" : "素材文件",
        extensions:
          kind === "audio"
            ? ["mp3", "wav", "flac", "m4a", "aac", "ogg", "opus", "aiff", "wma"]
            : [
                "mp4",
                "mov",
                "mkv",
                "webm",
                "avi",
                "gif",
                "png",
                "jpg",
                "jpeg",
                "webp",
                "bmp",
              ],
      },
    ],
  });
  return !result ? [] : typeof result === "string" ? [result] : result;
}
export async function chooseOutput(extension: string): Promise<string | null> {
  if (!native)
    throw new Error("视频渲染需要本地桌面引擎，请使用 npm run desktop 启动。");
  return save({
    title: "导出 MV",
    defaultPath: `我的 MV.${extension}`,
    filters: [{ name: "视频", extensions: [extension] }],
  });
}
export async function runJob(
  request: JobRequest,
  onEvent: (event: JobEvent) => void,
): Promise<unknown> {
  if (!native)
    throw new Error("此功能需要 Tauri 桌面引擎。浏览器仅用于界面演示。");
  return new Promise((resolve, reject) => {
    let jobId: string | undefined;
    let pending: JobEvent[] = [];
    let unlisten: (() => void) | undefined;
    const process = (event: JobEvent) => {
      if (!jobId) {
        pending.push(event);
        return;
      }
      if (event.id !== jobId) return;
      onEvent(event);
      if (event.stage === "complete") {
        unlisten?.();
        resolve(event.result);
      }
      if (event.stage === "error" || event.stage === "cancelled") {
        unlisten?.();
        reject(new Error(event.error ?? event.message));
      }
    };
    listen<JobEvent>("worker-event", (event) => process(event.payload))
      .then(async (stop) => {
        unlisten = stop;
        try {
          jobId = await invoke<string>("start_job", { request });
          onEvent({
            id: jobId,
            stage: "starting",
            message: "正在启动本地引擎…",
          });
          pending.forEach(process);
          pending = [];
        } catch (error) {
          stop();
          reject(error);
        }
      })
      .catch(reject);
  });
}
export const cancelJob = (id: string) => invoke("cancel_job", { id });
export const restoreDocumentAssets = (document: Document) =>
  native ? invoke("restore_document_assets", { document }) : Promise.resolve();
export const environment = () =>
  native
    ? invoke<{ available: boolean; error?: string; platform: string }>(
        "environment",
      )
    : Promise.resolve({
        available: false,
        platform: "browser",
        error: "浏览器演示模式",
      });
export async function saveDocument(
  document: Document,
  existing?: string,
): Promise<string | null> {
  if (!native) {
    const link = window.document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(document, null, 2)], {
        type: "application/json",
      }),
    );
    link.download = `${document.name}.frameflow.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    return link.download;
  }
  const path =
    existing ??
    (await save({
      title: "保存工程",
      defaultPath: `${document.name}.frameflow.json`,
      filters: [{ name: "FrameFlow 工程", extensions: ["json"] }],
    }));
  if (!path) return null;
  await invoke("save_document", { path, document });
  return path;
}
export async function openDocument(): Promise<
  (Document & { file_path?: string }) | null
> {
  if (!native) throw new Error("请在桌面应用中打开已保存的本地工程。");
  const path = await open({
    title: "打开工程",
    multiple: false,
    filters: [{ name: "FrameFlow 工程", extensions: ["json"] }],
  });
  if (!path || typeof path !== "string") return null;
  return invoke("load_document", { path });
}
