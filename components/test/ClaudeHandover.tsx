"use client";

import { useState } from "react";
import { useLocale } from "@/components/LocaleProvider";
import type { FormField, FormGroup } from "@/lib/engine/types";
import { claudeRequest, missingFields, readClaudeAnswer, type FormValues } from "@/lib/forms/claude-request";

const names = (fields: FormField[]) => fields.map((field) => field.label).join(", ");

/** Copy a ready-made request into Claude, paste its answer back. */
export default function ClaudeHandover({
  templateName,
  language,
  groups,
  values,
  onAnswer,
}: {
  templateName: string;
  language: string;
  groups: FormGroup[];
  values: FormValues;
  onAnswer: (values: FormValues) => void;
}) {
  const { t } = useLocale();
  const [copied, setCopied] = useState(false);
  const [answer, setAnswer] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const { write, ask } = missingFields(groups, values);
  const complete = write.length === 0 && ask.length === 0;
  const request = claudeRequest({ templateName, language, groups, values });

  async function copy() {
    try {
      await navigator.clipboard.writeText(request);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt(t("test.claude.copy"), request);
    }
  }

  function use() {
    const read = readClaudeAnswer(answer, groups);
    if (!read || Object.keys(read).length === 0) {
      setMessage({ ok: false, text: t("test.claude.unreadable") });
      return;
    }
    onAnswer(read);
    setAnswer("");
    const added = groups.flatMap((group) => group.fields).filter((field) => field.key in read);
    setMessage({ ok: true, text: t("test.claude.used", { fields: names(added) }) });
  }

  return (
    <section className="rounded-xl border border-[var(--app-border)] p-4">
      <h2 className="text-lg font-semibold">{t("test.claude.title")}</h2>
      {complete && !message && <p className="mt-2 text-sm text-[var(--app-muted)]">{t("test.claude.nothing")}</p>}
      {!complete && (
        <>
          <ul className="mt-2 space-y-1 text-sm text-[var(--app-muted)]">
            {write.length > 0 && <li>{t("test.claude.writes", { fields: names(write) })}</li>}
            {ask.length > 0 && <li>{t("test.claude.asks", { fields: names(ask) })}</li>}
          </ul>
          <p className="mt-4 text-sm font-medium">{t("test.claude.step1")}</p>
          <button
            type="button"
            onClick={copy}
            className="mt-2 rounded-lg bg-[var(--app-accent)] px-4 py-2 text-sm font-semibold text-white"
          >
            {copied ? t("test.claude.copied") : t("test.claude.copy")}
          </button>
          <label className="mt-4 block text-sm font-medium">
            {t("test.claude.step2")}
            <textarea
              rows={5}
              value={answer}
              onChange={(event) => setAnswer(event.target.value)}
              className="mt-2 w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-panel)] px-3 py-2 text-sm font-normal focus:border-[var(--app-accent)] focus:outline-none"
            />
          </label>
          <button
            type="button"
            onClick={use}
            disabled={!answer.trim()}
            className="mt-2 rounded-lg border border-[var(--app-accent)] px-4 py-2 text-sm font-semibold text-[var(--app-accent)] disabled:opacity-40"
          >
            {t("test.claude.use")}
          </button>
        </>
      )}
      {message && (
        <p role="status" className={`mt-3 text-sm ${message.ok ? "text-green-600" : "text-red-600"}`}>
          {message.text}
        </p>
      )}
    </section>
  );
}
