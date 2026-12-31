"use client";

import { useLocale } from "@/components/LocaleProvider";
import type { SlideTypingState } from "@/components/slideMarkEditing";

const ICON = {
  undo: "M9 14 4 9l5-5 M4 9h10a6 6 0 0 1 0 12h-3",
  redo: "m15 14 5-5-5-5 M20 9H10a6 6 0 0 0 0 12h3",
  bold: "M7 4h6a4 4 0 0 1 0 8H7z M7 12h7a4 4 0 0 1 0 8H7z",
};

function ToolButton(props: {
  icon: keyof typeof ICON;
  label: string;
  title: string;
  disabled: boolean;
  pressed?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={props.title}
      disabled={props.disabled}
      aria-pressed={props.pressed}
      // The text being typed on must keep its selection.
      onMouseDown={(event) => event.preventDefault()}
      onClick={props.onClick}
      className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium transition disabled:opacity-35 ${
        props.pressed ? "bg-[var(--app-accent)] text-white" : "enabled:hover:bg-[var(--app-border)]"
      }`}
    >
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth={props.icon === "bold" ? 3 : 2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={ICON[props.icon]} />
      </svg>
      {props.label}
    </button>
  );
}

/** The few tools for the texts of the slides: undo, redo, bold. */
export default function SlideToolbar(props: {
  typing: SlideTypingState | null;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onBold: () => void;
}) {
  const { t } = useLocale();
  const bold = props.typing?.bold;
  const hint = !props.typing ? "edit.hint.click" : bold === "fixed" ? "edit.hint.fixed" : "edit.hint.select";
  return (
    <div role="toolbar" aria-label={t("edit.toolbar")} className="flex items-center gap-1 border-b border-[var(--app-border)] bg-[var(--app-panel)] px-3 py-1.5">
      <ToolButton icon="undo" label={t("edit.undo")} title={`${t("edit.undo")} (Ctrl+Z)`} disabled={!props.canUndo} onClick={props.onUndo} />
      <ToolButton icon="redo" label={t("edit.redo")} title={`${t("edit.redo")} (Ctrl+Y)`} disabled={!props.canRedo} onClick={props.onRedo} />
      <span className="mx-1 h-5 w-px bg-[var(--app-border)]" />
      <ToolButton icon="bold" label={t("edit.bold")} title={`${t("edit.bold")} (Ctrl+B)`} disabled={!bold || bold === "fixed"} pressed={bold === "on"} onClick={props.onBold} />
      <span className="ml-3 min-w-0 truncate text-sm text-[var(--app-muted)]">{t(hint)}</span>
    </div>
  );
}
