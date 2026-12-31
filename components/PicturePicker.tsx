"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import PictureLibrary from "@/components/PictureLibrary";
import { pastedPicture } from "@/components/pastedPicture";
import { shrinkPicture } from "@/components/shrinkPicture";
import { useLocale } from "@/components/LocaleProvider";
import { http, toErrorMessage } from "@/lib/utils/http";

/** A place for a picture, on a slide or in the form. */
export interface PicturePlace {
  /** The picture there now, if any. */
  src: string;
  set: (url: string) => void;
  /** Take the picture away, where the design works without one. */
  remove?: () => void;
  /** Back to the picture of the template or of the record. */
  restore?: () => void;
  /** A picture already given for this place: it is sent at once. */
  file?: File;
}

const PickerContext = createContext<((place: PicturePlace) => void) | null>(null);
export const PicturePickerProvider = PickerContext.Provider;

/** Opens the picture window; null on pages that have none. */
export const usePicturePicker = () => useContext(PickerContext);

/** The window to change one picture. */
export function PictureDialog({ place, onClose }: { place: PicturePlace; onClose: () => void }) {
  const { t } = useLocale();
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isGivenSent = useRef(false);

  useEffect(() => box.current?.focus(), []);

  function finish(change?: () => void) {
    change?.();
    onClose();
  }

  async function upload(file: File | undefined) {
    if (!file || busy) return;
    setBusy(true);
    setError(null);
    try {
      const picture = await shrinkPicture(file);
      if (!picture) {
        setError(t("picture.unreadable"));
        return;
      }
      const form = new FormData();
      form.append("file", picture, file.name);
      const { data } = await http.post<{ url: string }>("/api/pictures", form, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      finish(() => place.set(data.url));
    } catch (err) {
      setError(toErrorMessage(err, t("picture.failed")));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!place.file || isGivenSent.current) return;
    isGivenSent.current = true;
    void upload(place.file);
  });

  useEffect(() => {
    function paste(event: ClipboardEvent) {
      const file = pastedPicture(event.clipboardData);
      if (file) {
        event.preventDefault();
        void upload(file);
      } else if (!(event.target instanceof HTMLInputElement) && !busy) setError(t("picture.paste.none"));
    }
    document.addEventListener("paste", paste);
    return () => document.removeEventListener("paste", paste);
  });

  const secondary = "rounded-lg border border-[var(--app-border)] px-3 py-2 text-sm font-medium hover:border-[var(--app-accent)] disabled:opacity-40";
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6"
      onClick={(event) => event.target === event.currentTarget && !busy && onClose()}
      onKeyDown={(event) => event.key === "Escape" && !busy && onClose()}
    >
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={t("picture.title")}
        tabIndex={-1}
        className="max-h-full w-full max-w-lg overflow-y-auto rounded-2xl border border-[var(--app-border)] bg-[var(--app-panel)] p-6 outline-none"
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold">{t("picture.title")}</h2>
          <button type="button" onClick={onClose} disabled={busy} aria-label={t("picture.close")} className="px-2 text-lg leading-none text-[var(--app-muted)] hover:text-[var(--app-text)]">
            ×
          </button>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => input.current?.click()}
          onDragOver={(event) => {
            event.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(event) => {
            event.preventDefault();
            setOver(false);
            void upload(event.dataTransfer.files[0]);
          }}
          className={`flex w-full flex-col items-center gap-3 rounded-xl border-2 border-dashed p-5 text-sm transition ${over ? "border-[var(--app-accent)]" : "border-[var(--app-border)] hover:border-[var(--app-accent)]"}`}
        >
          {place.src && (
            // Grey shows a white logo as well as a dark one.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={place.src} alt="" className={`max-h-32 max-w-full rounded bg-gray-400/40 object-contain ${busy ? "opacity-40" : ""}`} />
          )}
          <span className="rounded-lg bg-[var(--app-accent)] px-4 py-2 font-semibold text-white">{busy ? t("picture.sending") : t("picture.upload")}</span>
          <span className="text-[var(--app-muted)]">{t("picture.drop")}</span>
        </button>
        <input
          ref={input}
          type="file"
          accept="image/*"
          hidden
          onChange={(event) => {
            void upload(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
        {error && <p role="alert" className="mt-3 text-sm text-red-400">{error}</p>}
        {(place.restore || place.remove) && (
          <div className="mt-4 flex gap-2">
            {place.restore && (
              <button type="button" disabled={busy} onClick={() => finish(place.restore)} className={secondary}>
                {t("picture.restore")}
              </button>
            )}
            {place.remove && (
              <button type="button" disabled={busy} onClick={() => finish(place.remove)} className={secondary}>
                {t("picture.remove")}
              </button>
            )}
          </div>
        )}
        <PictureLibrary disabled={busy} onChoose={(url) => finish(() => place.set(url))} />
        <p className="mt-4 text-xs text-[var(--app-muted)]">{t("picture.public")}</p>
      </div>
    </div>
  );
}

/** The pictures of a form field, to click and change. */
export function PictureThumbs({ urls, max, onChange }: { urls: string[]; max?: number; onChange: (urls: string[]) => void }) {
  const { t } = useLocale();
  const pick = usePicturePicker();
  if (!pick) return null;
  const tile = "h-16 w-24 shrink-0 overflow-hidden rounded-lg border border-[var(--app-border)] hover:border-[var(--app-accent)]";
  return (
    <div className="mb-2 flex flex-wrap gap-2">
      {urls.map((url, index) => (
        <button
          key={`${index}-${url}`}
          type="button"
          title={t("picture.title")}
          className={tile}
          onClick={() =>
            pick({
              src: url,
              set: (next) => onChange(urls.map((old, i) => (i === index ? next : old))),
              remove: () => onChange(urls.filter((_, i) => i !== index)),
            })
          }
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt="" className="h-full w-full bg-gray-400/40 object-contain" />
        </button>
      ))}
      {(max === undefined || urls.length < max) && (
        <button type="button" onClick={() => pick({ src: "", set: (url) => onChange([...urls, url]) })} className={`${tile} text-xs font-medium text-[var(--app-accent)]`}>
          + {t("picture.add")}
        </button>
      )}
    </div>
  );
}
