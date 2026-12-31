"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { VISUAL_EDITOR_ENABLED } from "@/lib/features";
import { http, toErrorMessage } from "@/lib/utils/http";
import { ContextEditor } from "@/components/ContextValueEditor";
import ProposalFields from "@/components/ProposalFields";
import ClaudeHandover from "@/components/ClaudeHandover";
import { useEditableProposalName } from "@/components/useProposalName";
import ProposalNameField from "@/components/ProposalNameField";
import type { FormGroup } from "@/lib/engine/types";
import type { FormValues } from "@/lib/forms/claude-request";
import { EDITED_KEY, editedKeys } from "@/lib/forms/value-origin";
import { useUserSettings } from "@/components/useUserSettings";
import { PictureDialog, PicturePickerProvider, type PicturePlace } from "@/components/PicturePicker";
import { MOVES_KEY } from "@/lib/forms/picture-place";
import { SIZES_KEY } from "@/lib/forms/text-size";
import { pastedPicture } from "@/components/pastedPicture";
import { IMAGES_KEY, slideStructure } from "@/lib/forms/slide-pictures";
import LeaveDialog from "@/components/LeaveDialog";
import { useLeaveGuard } from "@/components/useLeaveGuard";
import { updateSlides } from "@/components/updateSlides";
import CopyForAi from "@/components/CopyForAi";
import { isSameValue, mergeChanges } from "@/lib/forms/merge-changes";
import SlideToolbar from "@/components/SlideToolbar";
import { useHistory } from "@/components/useHistory";
import { enableSlideMarkEditing, read, writeAt, type SlideEdit, type SlideMarkEditing, type SlidePicture, type SlideTypingState } from "@/components/slideMarkEditing";
import { useLocale } from "@/components/LocaleProvider";
import { enableSlideTextEditing, isEditingSlideText } from "@/components/slideTextEditing";

const PANEL_DEFAULT = 420;
const PANEL_MIN = 280;
/** Space always left for the preview. */
const PREVIEW_MIN = 320;
const PANEL_WIDTH_KEY = "proposalEditor.panelWidth";
/** The form of a single-file template, shown as it is. */
interface ProposalFormInfo {
  groups: FormGroup[];
  templateName: string;
  lang: string;
}
/** Typing an address by hand should not draw the slides at every letter. */
const REDRAW_DELAY_MS = 250;
/** How often to look for changes made elsewhere (an AI, another tab). */
const SYNC_MS = 4000;
/** Times a save starts again because the proposal was changed elsewhere. */
const SAVE_ATTEMPTS = 4;
const SAVE_CHECK_MS = 100;
const PASTE_HINT_MS = 6000;

type SaveStatus = "idle" | "pending" | "saving" | "saved" | "error";

function clampPanel(width: number): number {
  const max = Math.max(PANEL_MIN, window.innerWidth - PREVIEW_MIN);
  return Math.min(max, Math.max(PANEL_MIN, Math.round(width)));
}

export default function ProposalEditor({ proposalId }: { proposalId: string }) {
  const { t } = useLocale();
  const proposalName = useEditableProposalName(proposalId);
  // Autosave is a per-account preference (Settings → Preferences → Edit page).
  const { settings } = useUserSettings();
  const autosave = settings.formAutosaveEnabled;
  const autosaveRef = useRef(autosave);
  autosaveRef.current = autosave;
  const [context, setContext] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<SaveStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [previewKey, setPreviewKey] = useState(0);
  /** Saving recomputes the template's values (manifest `recomputeOnEdit`). */
  const [recompute, setRecompute] = useState(false);
  const [formKeys, setFormKeys] = useState<string[]>([]);
  const [form, setForm] = useState<ProposalFormInfo | null>(null);
  /** What the record the proposal was made from holds now (e.g. a CRM deal). */
  const [fromSource, setFromSource] = useState<FormValues | null>(null);
  // Autosave bookkeeping: the latest context, whether it changed since the
  // last save, and whether a save is running (saves never overlap).
  const sourceRef = useRef<FormValues | null>(null);
  sourceRef.current = fromSource;
  const latest = useRef<Record<string, unknown> | null>(null);
  const dirty = useRef(false);
  const inFlight = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const previewScroll = useRef(0);
  const stopSlideEditing = useRef<(() => void) | undefined>(undefined);
  /** Typing on the slides of a single-file template, with its toolbar. */
  const marks = useRef<SlideMarkEditing | null>(null);
  const [typing, setTyping] = useState<SlideTypingState | null>(null);
  const [picturePlace, setPicturePlace] = useState<PicturePlace | null>(null);
  /** Why nothing happened after pasting or dragging, or why the slides changed;
   *  goes away by itself. */
  const [pasteHint, setPasteHint] = useState<"edit.paste.choose" | "picture.paste.none" | "picture.stuck" | "edit.changedElsewhere" | null>(null);
  /** The slides drawn from values not saved yet; null: as saved. */
  const [draft, setDraft] = useState<string | null>(null);
  /** The structure of the values the slides on screen were drawn from. */
  const drawn = useRef<string | null>(null);
  const history = useHistory<Record<string, unknown>>();
  /** The values as last saved: going back to them leaves nothing to save. */
  const lastSaved = useRef<Record<string, unknown> | null>(null);
  /** When the values of `lastSaved` were saved. */
  const version = useRef<string | undefined>(undefined);
  const [panelWidth, setPanelWidth] = useState(PANEL_DEFAULT);
  const [resizing, setResizing] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  // Restore the width chosen last time (per browser).
  useEffect(() => {
    try {
      const stored = Number(localStorage.getItem(PANEL_WIDTH_KEY));
      if (stored) setPanelWidth(clampPanel(stored));
    } catch {
      // Storage unavailable: keep the default width.
    }
  }, []);

  function savePanelWidth(width: number) {
    setPanelWidth(width);
    try {
      localStorage.setItem(PANEL_WIDTH_KEY, String(width));
    } catch {
      // Storage unavailable: the width just isn't remembered.
    }
  }

  function startResize(e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    const left = panelRef.current?.getBoundingClientRect().left ?? 0;
    setResizing(true);
    const onMove = (ev: PointerEvent) => setPanelWidth(clampPanel(ev.clientX - left));
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      setResizing(false);
      savePanelWidth(clampPanel(ev.clientX - left));
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }

  function resizeWithKeys(e: React.KeyboardEvent<HTMLDivElement>) {
    const step = e.shiftKey ? 80 : 20;
    if (e.key === "ArrowLeft") savePanelWidth(clampPanel(panelWidth - step));
    else if (e.key === "ArrowRight") savePanelWidth(clampPanel(panelWidth + step));
    else return;
    e.preventDefault();
  }

  useEffect(() => {
    http
      .get<{
        context?: Record<string, unknown>;
        updatedAt?: string;
        templateId?: string;
        recompute?: boolean;
        formKeys?: string[];
        form?: ProposalFormInfo | null;
        error?: string;
      }>(
        `/api/proposals/${proposalId}/context`
      )
      .then(({ data }) => {
        if (data.context) {
          setContext(data.context);
          latest.current = data.context;
          lastSaved.current = data.context;
          version.current = data.updatedAt;
          setRecompute(data.recompute === true);
          setFormKeys(data.formKeys ?? []);
          setForm(data.form ?? null);
          drawn.current = data.form ? slideStructure(data.form.groups, data.context) : null;
          if (data.form && data.templateId) loadSource(data.templateId, data.form.lang, data.context, data.formKeys ?? []);
        } else setError(data.error ?? "Failed to load context");
      })
      .catch((err) => setError(toErrorMessage(err, "Failed to load context")))
      .finally(() => setLoading(false));
  }, [proposalId]);

  /** Reads the record again, to tell its values from the others. The values kept
   *  outside the form name the record: they are the prefill's own parameters. */
  function loadSource(templateId: string, lang: string, saved: Record<string, unknown>, keys: string[]) {
    const record = Object.fromEntries(
      Object.entries(saved).filter(([key, value]) => typeof value === "string" && !keys.includes(key))
    );
    if (Object.keys(record).length === 0) {
      setFromSource({});
      return;
    }
    http
      .get<FormValues>(`/api/templates/${encodeURIComponent(templateId)}/plugins/prefill`, { params: { ...record, lang } })
      .then(({ data }) => setFromSource(data))
      .catch(() => {
        // Unknown: the values just show no origin.
      });
  }

  /** Structure of some values, for the form on screen (null: not such a form). */
  const structureRef = useRef<(values: Record<string, unknown>) => string | null>(() => null);
  structureRef.current = (values) => (form ? slideStructure(form.groups, values) : null);

  /** Is the person in the middle of something on the slides? */
  const isBusyOnSlides = useCallback(
    () => isEditingSlideText(iframeRef.current?.contentDocument) || marks.current?.isDragging() === true,
    []
  );

  const attachRef = useRef<(change?: () => void) => void>(() => {});
  const showTimer = useRef<number | undefined>(undefined);

  /** Shows newly drawn slides. Only what differs changes on screen: the preview
   *  is loaded again, at the same place, only when that isn't possible. */
  const showSlides = useCallback(
    (html: string) => {
      window.clearTimeout(showTimer.current);
      if (isBusyOnSlides()) {
        showTimer.current = window.setTimeout(() => showSlides(html), SAVE_CHECK_MS);
        return;
      }
      try {
        const doc = iframeRef.current?.contentDocument;
        if (doc?.readyState === "complete") {
          let isShown = false;
          attachRef.current(() => (isShown = updateSlides(doc, html)));
          if (isShown) return;
        }
        previewScroll.current = iframeRef.current?.contentWindow?.scrollY ?? 0;
      } catch {
        previewScroll.current = 0;
      }
      setDraft(html);
      setPreviewKey((k) => k + 1);
    },
    [isBusyOnSlides]
  );
  useEffect(() => () => window.clearTimeout(showTimer.current), []);

  /** After a save: what only the engine can draw, such as a date written out. */
  const showSaved = useCallback(
    async (saved: Record<string, unknown>) => {
      try {
        const { data } = await http.get<string>(`/api/proposals/${proposalId}/editable`, { responseType: "text" });
        // Changed again meanwhile: those slides are already out of date.
        if (latest.current !== saved) return;
        drawn.current = structureRef.current(saved);
        showSlides(data);
      } catch {
        // The slides show what was typed; the rest comes with the next save.
      }
    },
    [proposalId, showSlides]
  );

  // A photo where there was none, a day more or less: only the engine can draw
  // those, so it does, without saving.
  useEffect(() => {
    if (!context || drawn.current === null || structureRef.current(context) === drawn.current) return;
    const stop = new AbortController();
    const wait = window.setTimeout(() => {
      http
        .post<{ html: string }>(`/api/proposals/${proposalId}/editable`, { context }, { signal: stop.signal })
        .then(({ data }) => {
          drawn.current = structureRef.current(context);
          showSlides(data.html);
        })
        .catch(() => {
          // Still on the slides after the next save.
        });
    }, REDRAW_DELAY_MS);
    return () => {
      window.clearTimeout(wait);
      stop.abort();
    };
  }, [context, proposalId, showSlides]);

  /** Takes in what was saved elsewhere, and keeps what was changed here. */
  const pullRef = useRef<(isSaving?: boolean) => Promise<void>>(async () => {});
  pullRef.current = async (isSaving = false) => {
    const before = version.current;
    const { data } = await http.get<{ context: Record<string, unknown>; updatedAt: string; form?: ProposalFormInfo | null }>(
      `/api/proposals/${proposalId}/context`
    );
    const [mine, base] = [latest.current, lastSaved.current];
    // Saved from here meanwhile: this answer may be older.
    if (!mine || !base || version.current !== before || (inFlight.current && !isSaving)) return;
    const merged = mergeChanges(base, mine, data.context);
    const isSaved = isSameValue(merged, data.context);
    const isNew = !isSameValue(merged, mine);
    const next = isNew ? merged : mine;
    version.current = data.updatedAt;
    lastSaved.current = isSaved ? next : data.context;
    if (data.form) setForm(data.form);
    if (isNew) {
      // One step to undo, like any other change.
      history.record(mine);
      setPasteHint("edit.changedElsewhere");
      replaceValues(next);
    }
    dirty.current = !isSaved;
    setStatus(isSaved ? "saved" : "pending");
    if (isNew && isSaved) void showSaved(next);
  };

  useEffect(() => {
    let isLooking = false;
    async function look() {
      if (isLooking || document.hidden || inFlight.current || !version.current) return;
      isLooking = true;
      try {
        const { data } = await http.get<{ proposal?: { updatedAt: string } }>(`/api/proposals/${proposalId}/meta`);
        if (data.proposal && data.proposal.updatedAt !== version.current && !inFlight.current) await pullRef.current();
      } catch {
        // Looked for again in a moment; a save checks it too.
      } finally {
        isLooking = false;
      }
    }
    const every = window.setInterval(() => void look(), SYNC_MS);
    const now = () => void look();
    window.addEventListener("focus", now);
    document.addEventListener("visibilitychange", now);
    return () => {
      window.clearInterval(every);
      window.removeEventListener("focus", now);
      document.removeEventListener("visibilitychange", now);
    };
  }, [proposalId]);

  /** Saves the latest context; runs again afterwards if it changed meanwhile.
   *  False when nothing was saved. */
  const save = useCallback(async (): Promise<boolean> => {
    if (!latest.current || inFlight.current) return false;
    inFlight.current = true;
    setStatus("saving");
    setError(null);
    try {
      let saving = latest.current;
      const put = async () => {
        saving = latest.current as Record<string, unknown>;
        dirty.current = false;
        const { data } = await http.put<{ success?: boolean; changed?: boolean; updatedAt?: string; error?: string }>(
          `/api/proposals/${proposalId}/context`,
          { context: saving, updatedAt: version.current },
          { validateStatus: () => true }
        );
        return data;
      };
      let data = await put();
      for (let attempt = 1; data.changed && attempt < SAVE_ATTEMPTS; attempt++) {
        await pullRef.current(true);
        data = await put();
      }
      if (!data.success) {
        dirty.current = true;
        setStatus("error");
        setError(data.error ?? "Save failed");
        return false;
      }
      lastSaved.current = saving;
      version.current = data.updatedAt;
      void showSaved(saving);
      setStatus(dirty.current ? "pending" : "saved");
    } catch (err) {
      dirty.current = true;
      setStatus("error");
      setError(toErrorMessage(err, "Save failed"));
      return false;
    } finally {
      inFlight.current = false;
    }
    // Changes typed during the save: autosave saves them too; otherwise they
    // wait for the Save button.
    if (dirty.current && autosaveRef.current) void save();
    return true;
  }, [proposalId, showSaved]);

  function updateKey(key: string, value: unknown) {
    updateValues({ [key]: value }, true, key);
  }

  /** Changes made on a slide of a single-file template: each path leads to a
   *  value, or to a text or size of the template changed for this proposal. */
  function updateOnSlide(...edits: SlideEdit[]) {
    const changes: Record<string, unknown> = {};
    for (const [[key, ...rest], value] of edits) {
      changes[key] = writeAt(key in changes ? changes[key] : latest.current?.[key], rest, value);
    }
    updateValues(changes, true);
  }

  function pasteOnSlide(data: DataTransfer | null, picture: SlidePicture | null) {
    const file = pastedPicture(data);
    if (picture && file) {
      setPasteHint(null);
      changePicture(picture, file);
    } else if (picture || file) setPasteHint(file ? "edit.paste.choose" : "picture.paste.none");
  }

  /** Opens the window for a picture clicked on a slide; with `file`, to put it
   *  there at once. */
  function changePicture({ path, shown }: SlidePicture, file?: File) {
    const values = latest.current ?? {};
    const current = read(values, path);
    if (path[0] === IMAGES_KEY) {
      setPicturePlace({
        file,
        src: shown,
        set: (url) => updateOnSlide([path, url]),
        restore: current === undefined ? undefined : () => updateOnSlide([path, undefined]),
      });
      return;
    }
    const own = read(sourceRef.current, path);
    const list = path.slice(0, -1);
    const items = read(values, list);
    /** The next picture there starts at the place and size of the design. */
    const ownPlace = [SIZES_KEY, MOVES_KEY].map((key): SlideEdit => [[key, path.map(encodeURIComponent).join("/")], undefined]);
    setPicturePlace({
      file,
      src: shown,
      set: (url) => updateOnSlide([path, url]),
      restore: typeof own === "string" && own && own !== current ? () => updateOnSlide([path, own]) : undefined,
      remove: !current
        ? undefined
        : Array.isArray(items)
          ? () => updateOnSlide([list, items.filter((_, index) => String(index) !== path[path.length - 1])], ...ownPlace)
          : () => updateOnSlide([path, ""], ...ownPlace),
    });
  }

  /** `byPerson` is false for texts pasted from Claude. Changes made in a row
   *  with the same `what` are undone together. */
  function updateValues(changes: Record<string, unknown>, byPerson: boolean, what?: string) {
    const current = latest.current;
    if (!current) return;
    const next: Record<string, unknown> = { ...current, ...changes };
    if (form) {
      const others = editedKeys(current).filter((key) => !(key in changes));
      next[EDITED_KEY] = byPerson ? [...others, ...Object.keys(changes).filter((key) => formKeys.includes(key))] : others;
    }
    history.record(current, what);
    replaceValues(next);
  }

  function replaceValues(next: Record<string, unknown>) {
    latest.current = next;
    setContext(next);
    window.clearTimeout(timer.current);
    dirty.current = next !== lastSaved.current || inFlight.current;
    setStatus(dirty.current ? "pending" : "saved");
    if (autosave && dirty.current) scheduleAutosave();
  }

  /** Undo and redo cover the form and the slides alike. */
  function travel(direction: "undo" | "redo") {
    marks.current?.commit();
    const target = latest.current && history.step(direction, latest.current);
    if (!target) return;
    replaceValues(target);
    marks.current?.refresh(true);
  }
  const travelRef = useRef(travel);
  travelRef.current = travel;

  // The slides show what is typed in the form.
  useEffect(() => marks.current?.refresh(), [context]);

  useEffect(() => {
    if (!pasteHint) return;
    const hide = window.setTimeout(() => setPasteHint(null), PASTE_HINT_MS);
    return () => window.clearTimeout(hide);
  }, [pasteHint]);

  // The slides hear it themselves unless the page around them has the focus. The
  // picture window has its own.
  useEffect(() => {
    if (picturePlace) return;
    function paste(event: ClipboardEvent) {
      if (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable]")) return;
      marks.current?.paste(event.clipboardData);
    }
    document.addEventListener("paste", paste);
    return () => document.removeEventListener("paste", paste);
  }, [picturePlace]);

  // Undo from the keyboard, in the form or anywhere on the page. Boxes that are
  // not one of the proposal's values keep the browser's own undo.
  useEffect(() => {
    if (!form) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.ctrlKey || event.metaKey ? event.key.toLowerCase() : "";
      if (key !== "z" && key !== "y") return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target?.closest("input, textarea") && !target.closest("[data-context-key]")) return;
      event.preventDefault();
      travelRef.current(key === "y" || event.shiftKey ? "redo" : "undo");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [form]);

  /** Autosave after the chosen delay, but never while text is being typed on a
   *  slide: saving reloads the preview, which would interrupt the typing. */
  function scheduleAutosave() {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      if (isBusyOnSlides()) scheduleAutosave();
      else void save();
    }, settings.formAutosaveIntervalMs);
  }

  function fieldRow(key: string): HTMLElement | null {
    return panelRef.current?.querySelector<HTMLElement>(`[data-context-key="${CSS.escape(key)}"]`) ?? null;
  }

  /** Scrolls the form to a field and highlights it (a value clicked on a slide). */
  function revealField(key: string) {
    const row = fieldRow(key);
    if (!row) return;
    if (row instanceof HTMLDetailsElement) row.open = true;
    row.scrollIntoView({ behavior: "smooth", block: "center" });
    row.querySelector<HTMLElement>("input, textarea, select")?.focus({ preventScroll: true });
    row.classList.add("ring-2", "ring-[var(--app-accent)]");
    window.setTimeout(() => row.classList.remove("ring-2", "ring-[var(--app-accent)]"), 1600);
  }

  // Ask before leaving while a change is not saved yet.
  const guard = useLeaveGuard(() => {
    marks.current?.commit();
    return dirty.current || inFlight.current;
  });
  useEffect(() => () => window.clearTimeout(timer.current), []);

  /** Saves until nothing is left; false when it failed. */
  async function saveEverything(): Promise<boolean> {
    window.clearTimeout(timer.current);
    while (dirty.current || inFlight.current) {
      if (inFlight.current) await new Promise((done) => window.setTimeout(done, SAVE_CHECK_MS));
      else if (!(await save())) return false;
    }
    return true;
  }

  /** Makes the preview's slide text editable. Needs both the preview and the
   *  form loaded, which can finish in either order, so both call it. `change`
   *  runs while nothing is attached. */
  function attachSlideEditing(change?: () => void) {
    const chosen = marks.current?.chosenPicture();
    stopSlideEditing.current?.();
    stopSlideEditing.current = undefined;
    marks.current = null;
    setTyping(null);
    change?.();
    try {
      const doc = iframeRef.current?.contentDocument;
      if (!doc || doc.readyState !== "complete" || !latest.current) return;
      const accent = getComputedStyle(document.documentElement).getPropertyValue("--app-accent").trim();
      if (form) {
        const editing = enableSlideMarkEditing(doc, {
          accent: accent || "currentColor",
          hints: { edit: t("edit.slideEdit"), reveal: t("edit.slideReveal"), picture: t("edit.slidePicture"), resize: t("picture.dragCorner") },
          values: () => latest.current ?? {},
          source: (path) => read(sourceRef.current, path),
          onEdit: updateOnSlide,
          onReveal: revealField,
          onPicture: (picture) => changePicture(picture),
          onPaste: pasteOnSlide,
          onStuck: () => setPasteHint("picture.stuck"),
          onUndo: () => travelRef.current("undo"),
          onRedo: () => travelRef.current("redo"),
          onTyping: setTyping,
        });
        marks.current = editing;
        stopSlideEditing.current = editing.stop;
        // What changed while the slides were loading.
        editing.refresh();
        if (chosen) editing.chooseAgain(chosen);
        return;
      }
      stopSlideEditing.current = enableSlideTextEditing(doc, latest.current, {
        accent: accent || "currentColor",
        onEdit: updateKey,
        onReveal: revealField,
        canReveal: (key) => fieldRow(key) !== null,
      });
    } catch {
      // Preview not readable: no text editing on the slides.
    }
  }

  attachRef.current = attachSlideEditing;

  /** On every preview load: keep the scroll position, make slide text editable. */
  function onPreviewLoad() {
    try {
      iframeRef.current?.contentWindow?.scrollTo(0, previewScroll.current);
    } catch {
      // Preview not readable: it just starts at the top.
    }
    attachSlideEditing();
  }

  // The form arrived after the preview: attach now that its fields are rendered.
  useEffect(() => {
    if (!loading) attachSlideEditing();
    // Runs once, when loading ends; later previews attach from onPreviewLoad.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  // Templates that recompute on save overwrite their computed values, so only
  // the form's own fields are shown. The hidden values (computed ones, ids a
  // plugin kept such as a CRM deal) are still sent with every save.
  const editable =
    context && recompute
      ? Object.fromEntries(Object.entries(context).filter(([key]) => formKeys.includes(key)))
      : context;

  const statusLabel: Record<SaveStatus, string> = {
    idle: autosave ? "Changes save automatically" : "",
    pending: autosave ? "Unsaved changes…" : "Unsaved changes",
    saving: "Saving…",
    saved: "All changes saved ✓",
    error: "Not saved",
  };

  return (
    <div className="flex h-screen flex-col">
      <header className="flex items-center justify-between border-b border-[var(--app-border)] bg-[var(--app-panel)] px-6 py-3">
        <div>
          <h1 className="text-sm font-semibold">Edit proposal</h1>
          <ProposalNameField proposal={proposalName} />
        </div>
        <div className="flex items-center gap-3">
          <CopyForAi
            proposalId={proposalId}
            name={proposalName.name}
            // The AI reads what is saved.
            onCopy={() => {
              marks.current?.commit();
              if (dirty.current) void save();
            }}
          />
          <Link
            href={`/proposal/${proposalId}`}
            className="rounded-lg border border-[var(--app-border)] px-3 py-1.5 text-xs"
          >
            Back to preview
          </Link>
          {VISUAL_EDITOR_ENABLED && (
            <Link
              href={`/proposal/${proposalId}/design`}
              className="rounded-lg border border-[var(--app-border)] px-3 py-1.5 text-xs"
            >
              Visual editor
            </Link>
          )}
          <span role="status" className="text-xs text-[var(--app-muted)]">
            {statusLabel[status]}
          </span>
          {(!autosave || status === "error") && (
            <button
              type="button"
              onClick={() => void save()}
              disabled={status === "saving" || !context}
              className="rounded-lg bg-[var(--app-accent)] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
            >
              {autosave ? "Retry" : "Save & refresh preview"}
            </button>
          )}
        </div>
      </header>

      {error && (
        <p className="border-b border-[var(--app-border)] bg-[var(--app-panel)] px-6 py-2 text-xs text-red-400">
          {error}
        </p>
      )}

      <div className={`flex flex-1 overflow-hidden ${resizing ? "cursor-col-resize select-none" : ""}`}>
        <div
          ref={panelRef}
          className="shrink-0 overflow-y-auto p-4"
          style={{ width: panelWidth }}
        >
          {loading && <p className="text-sm text-[var(--app-muted)]">Loading context…</p>}
          {context && form ? (
            <div className="space-y-8">
              <PicturePickerProvider value={setPicturePlace}>
                <ProposalFields groups={form.groups} values={context} fromSource={fromSource} onChange={updateKey} />
              </PicturePickerProvider>
              <ClaudeHandover
                templateName={form.templateName}
                language={form.lang}
                groups={form.groups}
                values={context}
                onAnswer={(answer) => updateValues(answer, false)}
              />
            </div>
          ) : (
            editable && <ContextEditor context={editable} onChange={updateKey} />
          )}
        </div>
        {/* Drag to resize the form; double-click resets; arrow keys when focused. */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize the form panel"
          aria-valuenow={panelWidth}
          tabIndex={0}
          title="Drag to resize · double-click to reset"
          onPointerDown={startResize}
          onDoubleClick={() => savePanelWidth(clampPanel(PANEL_DEFAULT))}
          onKeyDown={resizeWithKeys}
          className={`w-1.5 shrink-0 cursor-col-resize border-r border-[var(--app-border)] transition-colors hover:bg-[var(--app-accent)] focus-visible:bg-[var(--app-accent)] focus-visible:outline-none ${resizing ? "bg-[var(--app-accent)]" : "bg-[var(--app-panel)]"}`}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          {form && (
            <SlideToolbar
              typing={typing}
              canUndo={history.can.undo}
              canRedo={history.can.redo}
              onUndo={() => travel("undo")}
              onRedo={() => travel("redo")}
              onBold={() => marks.current?.toggleBold()}
              onChangePicture={() => marks.current?.changePicture()}
              onToggleWhole={() => marks.current?.toggleWhole()}
              onResize={(direction) => marks.current?.resize(direction)}
              onRestore={() => marks.current?.restore()}
            />
          )}
          <iframe
            ref={iframeRef}
            key={previewKey}
            onLoad={onPreviewLoad}
            title="Proposal preview"
            src={`/api/proposals/${proposalId}/editable`}
            srcDoc={draft ?? undefined}
            // While dragging, the iframe would swallow the pointer events.
            className={`w-full flex-1 border-0 bg-[#333] ${resizing ? "pointer-events-none" : ""}`}
          />
        </div>
      </div>
      {guard.isAsking && <LeaveDialog onSave={saveEverything} onLeave={guard.leave} onStay={guard.stay} />}
      {pasteHint && !picturePlace && (
        <p role="status" className="fixed bottom-6 right-6 z-40 rounded-lg border border-[var(--app-border)] bg-[var(--app-panel)] px-4 py-3 text-sm font-medium shadow-lg">
          {t(pasteHint)}
        </p>
      )}
      {picturePlace && <PictureDialog place={picturePlace} onClose={() => setPicturePlace(null)} />}
    </div>
  );
}
