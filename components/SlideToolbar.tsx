"use client";

import { useLocale } from "@/components/LocaleProvider";
import { PICTURE_SIZES, TEXT_SIZES } from "@/lib/forms/text-size";
import type { SlideTypingState } from "@/components/slideMarkEditing";

const ICON = {
  undo: "M9 14 4 9l5-5 M4 9h10a6 6 0 0 1 0 12h-3",
  redo: "m15 14 5-5-5-5 M20 9H10a6 6 0 0 0 0 12h3",
  smaller: "M5 12h14",
  bigger: "M12 5v14 M5 12h14",
  restore: "M4 4v6h6 M4.5 14a8 8 0 1 0 1.2-6.5L4 10 M12 8v4l3 2",
  whole: "M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5 M8 10h8v4H8z",
  picture: "M4 5h16v14H4z M4 16l5-5 4 4 3-3 4 4 M15 9h.01",
  bold: "M7 4h6a4 4 0 0 1 0 8H7z M7 12h7a4 4 0 0 1 0 8H7z",
};

function ToolButton(props: {
  icon: keyof typeof ICON;
  /** Without one, the button is its icon only, named by its title. */
  label?: string;
  title: string;
  disabled: boolean;
  pressed?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      title={props.title}
      aria-label={props.label ? undefined : props.title}
      // Not `disabled`: a click on it would then leave the text being typed on.
      aria-disabled={props.disabled}
      aria-pressed={props.pressed}
      onClick={props.disabled ? undefined : props.onClick}
      className={`flex shrink-0 items-center gap-2 rounded-lg ${props.label ? "px-3" : "px-2"} whitespace-nowrap py-1.5 text-sm font-medium transition ${
        props.disabled ? "cursor-default opacity-35" : ""
      } ${
        props.pressed ? "bg-[var(--app-accent)] text-white" : props.disabled ? "" : "hover:bg-[var(--app-border)]"
      }`}
    >
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth={props.icon === "bold" ? 3 : 2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={ICON[props.icon]} />
      </svg>
      {props.label}
    </button>
  );
}

/** The few tools for the slides: undo and redo, then for the text being typed on
 *  or the picture chosen: bold or change, size, and the original. */
export default function SlideToolbar(props: {
  typing: SlideTypingState | null;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onBold: () => void;
  onChangePicture: () => void;
  onToggleWhole: () => void;
  onResize: (direction: 1 | -1) => void;
  onRestore: () => void;
}) {
  const { t } = useLocale();
  const bold = props.typing?.bold;
  const size = props.typing?.size;
  const isPicture = props.typing?.isPicture === true;
  const limits = isPicture ? PICTURE_SIZES : TEXT_SIZES;
  const whole = props.typing?.whole ?? null;
  const separator = <span className="mx-1 h-5 w-px shrink-0 bg-[var(--app-border)]" />;
  const hint = !props.typing ? "edit.hint.click" : isPicture ? "edit.hint.picture" : bold === "fixed" ? "edit.hint.fixed" : "edit.hint.select";
  return (
    <div
      role="toolbar"
      aria-label={t("edit.toolbar")}
      // The text being typed on must keep its selection.
      onMouseDown={(event) => event.preventDefault()}
      className="flex items-center gap-1 border-b border-[var(--app-border)] bg-[var(--app-panel)] px-3 py-1.5"
    >
      <ToolButton icon="undo" label={t("edit.undo")} title={`${t("edit.undo")} (Ctrl+Z)`} disabled={!props.canUndo} onClick={props.onUndo} />
      <ToolButton icon="redo" label={t("edit.redo")} title={`${t("edit.redo")} (Ctrl+Y)`} disabled={!props.canRedo} onClick={props.onRedo} />
      {separator}
      {isPicture ? (
        <ToolButton icon="picture" label={t("picture.title")} title={t("picture.title")} disabled={false} onClick={props.onChangePicture} />
      ) : (
        <ToolButton icon="bold" label={t("edit.bold")} title={`${t("edit.bold")} (Ctrl+B)`} disabled={!bold || bold === "fixed"} pressed={bold === "on"} onClick={props.onBold} />
      )}
      {separator}
      <ToolButton icon="smaller" title={t(isPicture ? "picture.smaller" : "edit.smaller")} disabled={!size || size <= limits.min} onClick={() => props.onResize(-1)} />
      <span className={`whitespace-nowrap text-center text-sm font-medium tabular-nums ${size ? "" : "opacity-35"}`}>
        {t("edit.size")} {Math.round((size ?? 1) * 100)}%
      </span>
      <ToolButton icon="bigger" title={t(isPicture ? "picture.bigger" : "edit.bigger")} disabled={!size || size >= limits.max} onClick={() => props.onResize(1)} />
      {whole !== null && (
        <ToolButton
          icon="whole"
          label={t("picture.whole")}
          title={t("picture.wholeHint")}
          disabled={whole === 1}
          pressed={whole < 1 && size !== undefined && size <= whole}
          onClick={props.onToggleWhole}
        />
      )}
      {separator}
      <ToolButton icon="restore" label={t(isPicture ? "picture.restore" : "edit.restore")} title={t(isPicture ? "picture.restoreHint" : "edit.restoreHint")} disabled={!props.typing?.canRestore} onClick={props.onRestore} />
      <span className="ml-3 min-w-0 truncate text-sm text-[var(--app-muted)]">{t(hint)}</span>
    </div>
  );
}
