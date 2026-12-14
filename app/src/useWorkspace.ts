import { useEffect, useState, type SetStateAction } from "react";
import type { Document } from "./types";
import { normalizeDocument } from "./timeline-editing";

export interface ProjectTab {
  id: string;
  doc: Document;
  filePath?: string;
  dirty: boolean;
  history: Document[];
  future: Document[];
}
export interface Workspace {
  activeId: string;
  tabs: ProjectTab[];
}
const STORAGE = "frameflow.workspace.v1";
export function createProjectTab(doc: Document, filePath?: string): ProjectTab {
  return {
    id: crypto.randomUUID(),
    doc: normalizeDocument(doc),
    filePath,
    dirty: !filePath,
    history: [],
    future: [],
  };
}
export function switchWorkspace(workspace: Workspace, id: string): Workspace {
  return workspace.tabs.some((t) => t.id === id)
    ? { ...workspace, activeId: id }
    : workspace;
}
function initialWorkspace(make: () => Document): Workspace {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE) ?? "null");
    if (saved?.tabs?.length) {
      const tabs = saved.tabs
        .filter(
          (t: ProjectTab) =>
            t.doc?.format === "frameflow" &&
            Array.isArray(t.doc.assets) &&
            Array.isArray(t.doc.project?.music),
        )
        .map((t: ProjectTab) => ({
          ...t,
          doc: normalizeDocument(t.doc),
          history: [],
          future: [],
        }));
      if (tabs.length)
        return {
          activeId: tabs.some((t: ProjectTab) => t.id === saved.activeId)
            ? saved.activeId
            : tabs[0].id,
          tabs,
        };
    }
  } catch {}
  const tab = createProjectTab(make());
  tab.dirty = false;
  return { activeId: tab.id, tabs: [tab] };
}
export function useWorkspace(make: () => Document) {
  const [workspace, setWorkspace] = useState<Workspace>(() =>
    initialWorkspace(make),
  );
  const [storageError, setStorageError] = useState(false);
  const active = workspace.tabs.find((t) => t.id === workspace.activeId)!;
  const setter =
    <K extends keyof ProjectTab>(key: K) =>
    (value: SetStateAction<ProjectTab[K]>) =>
      setWorkspace((state) => ({
        ...state,
        tabs: state.tabs.map((t) =>
          t.id === active.id
            ? {
                ...t,
                [key]:
                  typeof value === "function"
                    ? (value as (old: ProjectTab[K]) => ProjectTab[K])(t[key])
                    : value,
              }
            : t,
        ),
      }));
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(
          STORAGE,
          JSON.stringify({
            ...workspace,
            tabs: workspace.tabs.map(({ history, future, ...tab }) => tab),
          }),
        );
        setStorageError(false);
      } catch {
        setStorageError(true);
      }
    }, 600);
    return () => clearTimeout(timer);
  }, [workspace]);
  return {
    doc: active.doc,
    setDoc: setter("doc"),
    history: active.history,
    setHistory: setter("history"),
    future: active.future,
    setFuture: setter("future"),
    filePath: active.filePath,
    setFilePath: setter("filePath"),
    dirty: active.dirty,
    setDirty: setter("dirty"),
    tabs: workspace.tabs,
    activeId: active.id,
    storageError,
    anyDirty: workspace.tabs.some((t) => t.dirty),
    switchTab: (id: string) =>
      setWorkspace((state) => switchWorkspace(state, id)),
    openTab: (doc: Document, path?: string) => {
      const existing = path
        ? workspace.tabs.find((t) => t.filePath === path)
        : undefined;
      if (existing) {
        setWorkspace((state) => switchWorkspace(state, existing.id));
        return;
      }
      const tab = createProjectTab(doc, path);
      setWorkspace((state) => ({
        activeId: tab.id,
        tabs: [...state.tabs, tab],
      }));
    },
    closeTab: (id: string) =>
      setWorkspace((state) => {
        const tabs = state.tabs.filter((t) => t.id !== id);
        if (!tabs.length) {
          const tab = createProjectTab(make());
          tab.dirty = false;
          return { activeId: tab.id, tabs: [tab] };
        }
        return {
          tabs,
          activeId:
            state.activeId === id
              ? (tabs[Math.max(0, state.tabs.findIndex((t) => t.id === id) - 1)]
                  ?.id ?? tabs[0].id)
              : state.activeId,
        };
      }),
  };
}
