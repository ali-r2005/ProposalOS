"use client";

import { useEffect, useState } from "react";
import { useLocale } from "@/components/LocaleProvider";
import type { PicturePage, StoredPicture } from "@/lib/integrations/types";
import { http } from "@/lib/utils/http";

const SEARCH_DELAY_MS = 300;

/** The pictures already uploaded, to use one again. */
export default function PictureLibrary({ disabled, onChoose }: { disabled: boolean; onChoose: (url: string) => void }) {
  const { t } = useLocale();
  const [search, setSearch] = useState("");
  const [start, setStart] = useState(0);
  const [pictures, setPictures] = useState<StoredPicture[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");

  useEffect(() => {
    const stop = new AbortController();
    setState("loading");
    const wait = window.setTimeout(
      () => {
        http
          .get<PicturePage>("/api/pictures", { params: { search: search.trim(), start }, signal: stop.signal })
          .then(({ data }) => {
            // The same file uploaded twice has one address.
            setPictures((shown) => {
              const all = start === 0 ? data.pictures : [...shown, ...data.pictures];
              return all.filter((picture, index) => all.findIndex(({ url }) => url === picture.url) === index);
            });
            setNext(data.next);
            setState("ready");
          })
          .catch(() => {
            if (!stop.signal.aborted) setState("failed");
          });
      },
      search ? SEARCH_DELAY_MS : 0
    );
    return () => {
      window.clearTimeout(wait);
      stop.abort();
    };
  }, [search, start]);

  const message = state === "failed" ? "picture.library.failed" : search.trim() ? "picture.library.none" : "picture.library.empty";
  return (
    <section className="mt-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="shrink-0 text-sm font-semibold">{t("picture.library")}</h3>
        <input
          type="search"
          value={search}
          placeholder={t("picture.library.search")}
          aria-label={t("picture.library.search")}
          onChange={(event) => {
            setSearch(event.target.value);
            setStart(0);
          }}
          className="w-44 rounded-lg border border-[var(--app-border)] bg-transparent px-3 py-1.5 text-sm outline-none focus:border-[var(--app-accent)]"
        />
      </div>
      <div className={`max-h-60 overflow-y-auto ${state === "loading" ? "opacity-50" : ""}`} aria-busy={state === "loading"}>
        <div className="grid grid-cols-4 gap-2">
          {pictures.map(({ url, label }) => (
            <button
              key={url}
              type="button"
              title={label}
              disabled={disabled}
              onClick={() => onChoose(url)}
              className="min-w-0 rounded-lg border border-[var(--app-border)] p-1 text-left hover:border-[var(--app-accent)] focus-visible:border-[var(--app-accent)] disabled:opacity-40"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt="" loading="lazy" className="h-16 w-full rounded bg-gray-400/40 object-contain" />
              <span className="mt-1 block truncate text-xs text-[var(--app-muted)]">{label}</span>
            </button>
          ))}
        </div>
        {state === "loading" && pictures.length === 0 && <p className="text-sm text-[var(--app-muted)]">{t("picture.library.loading")}</p>}
        {(state === "failed" || (state === "ready" && pictures.length === 0)) && <p className="text-sm text-[var(--app-muted)]">{t(message)}</p>}
        {state === "ready" && next !== null && (
          <button type="button" onClick={() => setStart(next)} className="mt-3 text-sm font-medium text-[var(--app-accent)]">
            {t("picture.library.more")}
          </button>
        )}
      </div>
    </section>
  );
}
