"use client";

import { useEffect, useMemo, useState } from "react";
import { http, toErrorMessage } from "@/lib/utils/http";
import { useLocale } from "@/components/LocaleProvider";
import type { FormField, FormGroup, TemplateSummary } from "@/lib/engine/types";
import { isEmptyValue, type FormValues } from "@/lib/forms/claude-request";
import ClaudeHandover from "@/components/ClaudeHandover";

interface RecordList {
  param: string;
  label: string;
  records: Array<{ id: string; label: string }>;
}

type Origin = "source" | "claude" | "person" | "nobody";

const inputClass =
  "w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-panel)] px-3 py-1.5 text-sm text-[var(--app-text)] focus:border-[var(--app-accent)] focus:outline-none";

const BADGE: Record<Origin, string> = {
  source: "bg-green-500/10 text-green-600",
  claude: "bg-[var(--app-accent)] text-white",
  person: "border border-[var(--app-border)] text-[var(--app-muted)]",
  nobody: "bg-amber-500/10 text-amber-600",
};

/** How long to wait after the last keystroke before making the slides again. */
const TYPING_PAUSE_MS = 500;

/** Fields a person can fill in one line here (lists come from the CRM or Claude). */
const LINE_TYPES = new Set(["text", "number", "email", "url", "textarea"]);

/**
 * Pick a record and see the template's slides at once: values come from
 * the template's source, then from Claude, then from what a person types.
 * Knows nothing about any template or CRM; it only shows the form's fields.
 */
export default function TryTemplate({ templateId }: { templateId: string }) {
  const { t } = useLocale();
  const [template, setTemplate] = useState<TemplateSummary | null>(null);
  const [language, setLanguage] = useState("");
  const [list, setList] = useState<RecordList | null>(null);
  const [recordId, setRecordId] = useState("");
  const [groups, setGroups] = useState<FormGroup[]>([]);

  const [fromSource, setFromSource] = useState<FormValues | null>(null);
  const [fromClaude, setFromClaude] = useState<FormValues>({});
  const [typed, setTyped] = useState<FormValues>({});

  const [preview, setPreview] = useState<{ html: string; slides: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    http
      .get<TemplateSummary[]>("/api/templates")
      .then(({ data }) => {
        const found = data.find((candidate) => candidate.id === templateId);
        if (!found?.source) {
          setError(t("try.notPossible"));
          return;
        }
        setTemplate(found);
        setLanguage(found.lang);
      })
      .catch((err) => setError(toErrorMessage(err, t("try.loadFailed"))));
    // Once, on arrival: a change of interface language must not reset the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!template) return;
    let current = true;
    const base = `/api/templates/${encodeURIComponent(templateId)}`;
    Promise.all([http.get<{ forms: FormGroup[] }>(`${base}/forms`), http.get<RecordList>(`${base}/records`)])
      .then(([forms, records]) => {
        if (!current) return;
        setGroups(forms.data.forms);
        setList(records.data);
      })
      .catch((err) => current && setError(toErrorMessage(err, t("try.loadFailed"))));
    return () => {
      current = false;
    };
  }, [template, templateId, t]);

  // The record's values, again when the language changes (they can be translated).
  useEffect(() => {
    if (!recordId || !list) return;
    let current = true;
    setError(null);
    http
      .get<FormValues>(`/api/templates/${encodeURIComponent(templateId)}/plugins/prefill`, {
        params: { [list.param]: recordId, lang: language },
      })
      .then(({ data }) => current && setFromSource(data))
      .catch((err) => current && setError(toErrorMessage(err, t("try.loadFailed"))));
    return () => {
      current = false;
    };
  }, [templateId, recordId, list, language, t]);

  const values = useMemo(
    () => (fromSource ? { ...fromSource, ...fromClaude, ...typed } : null),
    [fromSource, fromClaude, typed]
  );

  useEffect(() => {
    if (!values) return;
    let current = true;
    const timer = setTimeout(() => {
      http
        .post<{ html: string; slides: number }>(`/api/templates/${encodeURIComponent(templateId)}/preview`, {
          values,
          lang: language,
        })
        .then(({ data }) => {
          if (!current) return;
          setPreview(data);
          setError(null);
        })
        .catch((err) => current && setError(toErrorMessage(err, t("try.previewFailed"))));
    }, TYPING_PAUSE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [values, templateId, language, t]);

  /** Forget everything about the record on screen. */
  function clearRecord() {
    setFromSource(null);
    setFromClaude({});
    setTyped({});
    setPreview(null);
    setError(null);
  }

  function type(key: string, text: string) {
    setTyped(({ [key]: _previous, ...rest }) => (text ? { ...rest, [key]: text } : rest));
  }

  function originOf(key: string): Origin {
    if (!isEmptyValue(typed[key])) return "person";
    if (!isEmptyValue(fromClaude[key])) return "claude";
    return isEmptyValue(fromSource?.[key]) ? "nobody" : "source";
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-bold tracking-tight">
          {t("try.title")}
          {template && ` : ${template.name}`}
        </h1>
        <p className="mt-1 text-sm text-[var(--app-muted)]">{t("try.hint")}</p>
      </header>
      <div className="grid gap-4 md:grid-cols-[1fr_auto]">
        <label className="text-sm">
          <span className="mb-1 block font-medium">{list?.label ?? t("try.loading")}</span>
          <select
            className={inputClass}
            value={recordId}
            disabled={!list}
            onChange={(event) => {
              clearRecord();
              setRecordId(event.target.value);
            }}
          >
            <option value="" disabled>
              {t("try.pick")}
            </option>
            {(list?.records ?? []).map((record) => (
              <option key={record.id} value={record.id}>
                {record.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          <span className="mb-1 block font-medium">{t("try.language")}</span>
          <select className={inputClass} value={language} onChange={(event) => setLanguage(event.target.value)}>
            {(template?.languages ?? []).map((code) => (
              <option key={code} value={code}>
                {code.toUpperCase()}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      {!recordId && !error && <p className="text-[var(--app-muted)]">{t("try.start")}</p>}
      {recordId && !values && !error && <p className="text-[var(--app-muted)]">{t("try.loading")}</p>}

      {values && (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="space-y-6">
            <section>
              <h2 className="mb-3 text-lg font-semibold">{t("try.contents")}</h2>
              <ul className="divide-y divide-[var(--app-border)] rounded-xl border border-[var(--app-border)]">
                {groups
                  .flatMap((group) => group.fields)
                  .map((field) => (
                    <FieldRow
                      key={field.key}
                      field={field}
                      value={values[field.key]}
                      typedText={String(typed[field.key] ?? "")}
                      origin={originOf(field.key)}
                      onType={(text) => type(field.key, text)}
                    />
                  ))}
              </ul>
            </section>
            <ClaudeHandover
              key={`${templateId}/${recordId}`}
              templateName={template?.name ?? templateId}
              language={language}
              groups={groups}
              values={values}
              onAnswer={(answer) => setFromClaude((previous) => ({ ...previous, ...answer }))}
            />
          </div>
          <section className="lg:sticky lg:top-6">
            <h2 className="mb-3 text-lg font-semibold">
              {preview ? t("try.slides", { count: preview.slides }) : t("try.loading")}
            </h2>
            {preview && (
              <iframe
                title={t("try.title")}
                srcDoc={preview.html}
                sandbox="allow-scripts"
                className="h-[80vh] w-full rounded-xl border border-[var(--app-border)]"
              />
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function FieldRow({
  field,
  value,
  typedText,
  origin,
  onType,
}: {
  field: FormField;
  value: unknown;
  typedText: string;
  origin: Origin;
  onType: (text: string) => void;
}) {
  const { t } = useLocale();
  const editable = (origin === "nobody" || origin === "person") && LINE_TYPES.has(field.type);
  return (
    <li className="px-4 py-2.5 text-sm">
      <div className="flex items-start justify-between gap-3">
        <span className="font-medium">{field.label}</span>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${BADGE[origin]}`}>
          {t(`try.from.${origin}`)}
        </span>
      </div>
      {editable ? (
        <input
          aria-label={field.label}
          className={`${inputClass} mt-1.5`}
          value={typedText}
          placeholder={field.type === "url" ? t("try.pictureLink") : t("try.typeHere")}
          onChange={(event) => onType(event.target.value)}
        />
      ) : (
        !isEmptyValue(value) && (
          <p className="mt-0.5 line-clamp-3 whitespace-pre-line break-words text-[var(--app-muted)]">
            {Array.isArray(value) ? t("try.items", { count: value.length }) : String(value)}
          </p>
        )
      )}
    </li>
  );
}
