"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { http, toErrorMessage } from "@/lib/utils/http";
import { PictureThumbs } from "@/components/PicturePicker";
import type { FormField, FormGroup } from "@/lib/engine/types";

type RecordValue = Record<string, unknown>;
type ScalarFormValue = string | number | string[];
type FormValue = ScalarFormValue | RecordValue[];
type Option = { label: string; value: string };
type OptionsMeta = { total: number; loading: boolean; error?: string };

const PAGE_SIZE = 20;

/** An emptied number field is blank, not zero. */
const numberOrBlank = (text: string): number | "" => (text === "" ? "" : Number(text));

/** The input for one form field outside the wizard (no provider options or
 *  file upload), such as on the Edit page. */
export function FormFieldInput({
  field,
  value,
  onChange,
}: {
  field: FormField;
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  if (field.type === "select" || field.type === "multi-select") {
    return (
      <FieldInput field={field} value={value as ScalarFormValue | undefined} onChange={onChange} options={field.options ?? []} />
    );
  }
  return <RecordFieldInput field={field} value={value} onChange={onChange} />;
}

function FieldInput({
  field,
  value,
  onChange,
  options,
  meta,
  onLoadMore,
  onFile,
  fileError,
}: {
  field: FormField;
  value: ScalarFormValue | undefined;
  onChange: (value: ScalarFormValue) => void;
  options: Option[];
  meta?: OptionsMeta;
  onLoadMore?: () => void;
  onFile?: (file: File | null) => void;
  fileError?: string;
}) {
  const base =
    "w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-panel)] text-[var(--app-text)] px-3 py-2 text-sm outline-none focus:border-[var(--app-accent)]";

  if (field.type === "file") {
    const fileName = typeof value === "string" ? value : "";
    return (
      <div className="space-y-1">
        <input
          type="file"
          accept={field.accept}
          className={`${base} file:mr-3 file:rounded file:border-0 file:bg-[var(--app-accent)] file:px-3 file:py-1 file:text-white`}
          onChange={(e) => onFile?.(e.target.files?.[0] ?? null)}
        />
        {fileName && !fileError && (
          <p className="text-xs text-[var(--app-muted)]">Loaded: {fileName}</p>
        )}
        {fileError && <p className="text-xs text-red-400">{fileError}</p>}
      </div>
    );
  }

  if (field.type === "textarea") {
    return (
      <textarea
        className={base}
        rows={3}
        placeholder={field.placeholder}
        value={(value as string) ?? ""}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }

  if (field.type === "select") {
    return (
      <select
        className={base}
        value={(value as string) ?? ""}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">— select —</option>
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    );
  }

  if (field.type === "multi-select") {
    const selected = Array.isArray(value) ? value : [];
    const atMax = typeof field.max === "number" && selected.length >= field.max;
    const toggle = (v: string) => {
      if (selected.includes(v)) onChange(selected.filter((s) => s !== v));
      else if (!atMax) onChange([...selected, v]);
    };
    const hasMore = meta ? meta.total > options.length : false;

    return (
      <div className="space-y-2">
        {typeof field.max === "number" && (
          <p className="text-xs text-[var(--app-muted)]">
            Selected {selected.length}/{field.max}
          </p>
        )}
        {options.map((opt) => {
          const checked = selected.includes(opt.value);
          const disabled = !checked && atMax;
          return (
            <label
              key={opt.value}
              className={`flex items-center gap-2 text-sm ${disabled ? "opacity-40" : ""}`}
            >
              <input
                type="checkbox"
                checked={checked}
                disabled={disabled}
                onChange={() => toggle(opt.value)}
              />
              {opt.label}
            </label>
          );
        })}
        {meta?.loading && <p className="text-xs text-[var(--app-muted)]">Loading options…</p>}
        {meta?.error && <p className="text-xs text-red-400">{meta.error}</p>}
        {!meta?.loading && !meta?.error && options.length === 0 && (
          <p className="text-xs text-[var(--app-muted)]">No options available.</p>
        )}
        {hasMore && !meta?.loading && (
          <button
            type="button"
            onClick={onLoadMore}
            className="text-xs font-medium text-[var(--app-accent)]"
          >
            Load more
          </button>
        )}
      </div>
    );
  }

  const inputType =
    field.type === "email" ? "email" : field.type === "url" ? "url" : field.type === "number" ? "number" : "text";

  return (
    <input
      type={inputType}
      className={base}
      placeholder={field.placeholder}
      value={(value as string) ?? ""}
      onChange={(e) => onChange(field.type === "number" ? numberOrBlank(e.target.value) : e.target.value)}
    />
  );
}

/** One sub-field inside a record-list row. Deliberately simpler than
 *  FieldInput — no provider options/file upload inside a row, just the
 *  scalar/array cases a catalogue record needs (text, number, textarea,
 *  a one-URL-per-line list for `images`, and one level of nested
 *  record-list so e.g. a divers package can hold its own list of items). */
function RecordFieldInput({
  field,
  value,
  onChange,
}: {
  field: FormField;
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  const base =
    "w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-panel)] text-[var(--app-text)] px-3 py-2 text-sm outline-none focus:border-[var(--app-accent)]";

  if (field.type === "record-list") {
    return (
      <RecordListInput
        field={field}
        value={Array.isArray(value) ? (value as RecordValue[]) : []}
        onChange={(rows) => onChange(rows)}
        nested
      />
    );
  }

  if (field.type === "textarea") {
    return (
      <textarea
        className={base}
        rows={Math.min(12, Math.max(3, Math.ceil(String(value ?? "").length / 45)))}
        placeholder={field.placeholder}
        value={(value as string) ?? ""}
        onChange={(e) => onChange(e.target.value)}
      />
    );
  }

  if (field.type === "image-list") {
    const urls = Array.isArray(value) ? (value as string[]) : [];
    return (
      <div>
        <PictureThumbs urls={urls} onChange={onChange} />
        <textarea
          className={base}
          rows={3}
          placeholder="One image URL per line"
          value={urls.join("\n")}
          onChange={(e) => onChange(e.target.value.split("\n").map((s) => s.trim()).filter(Boolean))}
        />
      </div>
    );
  }

  const inputType = field.type === "number" ? "number" : field.type === "url" ? "url" : "text";
  const input = (
    <input
      type={inputType}
      className={base}
      placeholder={field.placeholder}
      value={(value as string | number) ?? ""}
      onChange={(e) => onChange(field.type === "number" ? numberOrBlank(e.target.value) : e.target.value)}
    />
  );
  if (!field.picture) return input;
  return (
    <div>
      <PictureThumbs urls={value ? [String(value)] : []} max={1} onChange={([url]) => onChange(url ?? "")} />
      {input}
    </div>
  );
}

/** Blank value for a field when a new record-list row is added — empty
 *  array for the two array-shaped field types, empty string otherwise. */
function blankValueFor(field: FormField): unknown {
  return field.type === "image-list" || field.type === "record-list" ? [] : "";
}

/** Repeatable list of structured records (e.g. hotels resolved from a CRM
 *  deal) — add, edit, or remove rows, each shaped by `field.itemFields`.
 *  `nested` renders one level lighter (used when this list is itself a
 *  sub-field of an outer record-list row, e.g. a divers package's items). */
function RecordListInput({
  field,
  value,
  onChange,
  nested = false,
}: {
  field: FormField;
  value: RecordValue[];
  onChange: (rows: RecordValue[]) => void;
  nested?: boolean;
}) {
  const itemFields = field.itemFields ?? [];
  const itemLabel = field.itemLabel ?? field.label;

  function updateRow(index: number, key: string, v: unknown) {
    const next = value.slice();
    next[index] = { ...next[index], [key]: v };
    onChange(next);
  }

  function removeRow(index: number) {
    onChange(value.filter((_, i) => i !== index));
  }

  function addRow() {
    const blank: RecordValue = {};
    for (const f of itemFields) blank[f.key] = blankValueFor(f);
    onChange([...value, blank]);
  }

  return (
    <div className="space-y-4">
      {value.map((row, index) => (
        <div
          key={index}
          className={`rounded-lg border border-[var(--app-border)] p-4 ${nested ? "bg-[var(--app-bg)]" : ""}`}
        >
          <div className="mb-3 flex items-center justify-between">
            <span className="text-sm font-semibold">
              {itemLabel} {index + 1}
            </span>
            <button
              type="button"
              onClick={() => removeRow(index)}
              className="text-xs font-medium text-red-400"
            >
              Remove
            </button>
          </div>
          <div className="space-y-3">
            {itemFields.map((sub) => (
              <div key={sub.key}>
                <label className="mb-1 block text-xs font-medium text-[var(--app-muted)]">
                  {sub.label}
                </label>
                <RecordFieldInput
                  field={sub}
                  value={row[sub.key]}
                  onChange={(v) => updateRow(index, sub.key, v)}
                />
              </div>
            ))}
          </div>
        </div>
      ))}
      <button
        type="button"
        onClick={addRow}
        className="rounded-lg border border-[var(--app-border)] px-3 py-1.5 text-xs font-medium text-[var(--app-accent)]"
      >
        + Add {itemLabel}
      </button>
    </div>
  );
}

export default function ProposalForm({ templateId }: { templateId: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [groups, setGroups] = useState<FormGroup[]>([]);
  const [step, setStep] = useState(0);
  const [title, setTitle] = useState("");
  const [values, setValues] = useState<Record<string, FormValue>>({});
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Options fetched from providers for fields that declare `optionsFrom`.
  const [dynamicOptions, setDynamicOptions] = useState<Record<string, Option[]>>({});
  const [optionsMeta, setOptionsMeta] = useState<Record<string, OptionsMeta>>({});

  // Parsed JSON from `type: "file"` fields, keyed by field key. Each parsed
  // object is merged into the submitted context on generate.
  const [fileData, setFileData] = useState<Record<string, Record<string, unknown>>>({});
  const [fileErrors, setFileErrors] = useState<Record<string, string>>({});

  // Content languages the template renders (default first) and the chosen one.
  // `?lang=` in the URL is the source of truth so the choice survives a reload
  // and reaches the prefill plugins with the rest of the query string.
  const [languages, setLanguages] = useState<string[]>([]);
  const requestedLang = searchParams.get("lang");
  const lang = requestedLang && languages.includes(requestedLang) ? requestedLang : languages[0];

  // Values the last prefill produced, so a language switch can replace them
  // with the re-fetched (translated) ones without touching what the user typed.
  const prefilled = useRef<Record<string, FormValue>>({});

  const destination = String(values["destination"] ?? "");

  useEffect(() => {
    if (!templateId) {
      setError("No templateId provided.");
      setLoading(false);
      return;
    }
    http
      .get<{ forms?: FormGroup[]; languages?: string[]; error?: string }>(
        `/api/templates/${encodeURIComponent(templateId)}/forms`
      )
      .then(({ data }) => {
        if (Array.isArray(data.languages)) setLanguages(data.languages);
        if (Array.isArray(data.forms)) setGroups(data.forms);
        else setError(data.error ?? "Failed to load forms");
      })
      .catch((err) => setError(toErrorMessage(err, "Failed to load forms")))
      .finally(() => setLoading(false));
  }, [templateId]);

  // Template plugins (opt-in via manifest) can prefill values on mount, e.g.
  // from a CRM lookup. The page's own query string (e.g. ?deal=...) is
  // forwarded verbatim so a plugin can key its lookup off it. Silent on
  // failure — prefill is a convenience, never a blocker — and never
  // overwrites a value the user already typed. The chosen `lang` is always
  // sent so plugins can return translated data; switching language re-runs
  // the prefill and swaps in its values wherever the user hasn't edited them.
  useEffect(() => {
    if (!templateId || !lang) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set("lang", lang);
    http
      .get<Record<string, FormValue>>(
        `/api/templates/${encodeURIComponent(templateId)}/plugins/prefill?${params.toString()}`
      )
      .then(({ data }) => {
        if (!data || typeof data !== "object") return;
        const previous = prefilled.current;
        prefilled.current = data;
        setValues((prev) => {
          const next = { ...data, ...prev };
          for (const [key, value] of Object.entries(data)) {
            const untouched = key in previous && JSON.stringify(prev[key]) === JSON.stringify(previous[key]);
            if (untouched) next[key] = value;
          }
          return next;
        });
      })
      .catch(() => {});
  }, [templateId, searchParams, lang]);

  const changeLanguage = (next: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set("lang", next);
    router.replace(`?${params.toString()}`, { scroll: false });
  };

  const current = groups[step];
  const isLast = step === groups.length - 1;

  // Fetch a page of options for a provider-backed field.
  const loadOptions = useCallback(
    async (field: FormField, offset: number, append: boolean) => {
      const src = field.optionsFrom;
      if (!src) return;
      setOptionsMeta((m) => ({
        ...m,
        [field.key]: { total: m[field.key]?.total ?? 0, loading: true },
      }));
      try {
        const { data } = await http.get<Record<string, unknown>>(
          `/api/templates/${encodeURIComponent(templateId)}/options`,
          { params: { provider: src.provider, destination, lang, limit: PAGE_SIZE, offset } }
        );
        const rows = Array.isArray(data[src.collection]) ? (data[src.collection] as Record<string, unknown>[]) : [];
        const valueKey = src.valueKey ?? "id";
        const labelKey = src.labelKey ?? "name";
        const opts: Option[] = rows.map((r) => ({
          value: String(r[valueKey]),
          label: String(r[labelKey] ?? r[valueKey]),
        }));
        setDynamicOptions((prev) => ({
          ...prev,
          [field.key]: append ? [...(prev[field.key] ?? []), ...opts] : opts,
        }));
        setOptionsMeta((m) => ({
          ...m,
          [field.key]: { total: Number(data.total ?? rows.length), loading: false },
        }));
      } catch (err) {
        setOptionsMeta((m) => ({
          ...m,
          [field.key]: { total: 0, loading: false, error: toErrorMessage(err, "Failed to load options") },
        }));
      }
    },
    [templateId, destination, lang]
  );

  // When the active step (or the destination) changes, (re)load options for any
  // provider-backed field in that step, starting from the first page.
  useEffect(() => {
    if (!current) return;
    for (const field of current.fields) {
      if (field.optionsFrom) loadOptions(field, 0, false);
    }
  }, [step, destination, current, loadOptions]);

  const setValue = (key: string, value: FormValue) =>
    setValues((prev) => ({ ...prev, [key]: value }));

  // Read + parse an uploaded JSON file. On success we keep the parsed object
  // (merged into the context at submit) and store the filename as the field
  // value so required-validation and the wizard gate see the field as filled.
  const handleFile = useCallback(async (field: FormField, file: File | null) => {
    const clear = () => {
      setFileData((d) => {
        const next = { ...d };
        delete next[field.key];
        return next;
      });
      setValue(field.key, "");
    };
    if (!file) {
      clear();
      setFileErrors((e) => ({ ...e, [field.key]: "" }));
      return;
    }
    try {
      const parsed = JSON.parse(await file.text());
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("File must contain a JSON object of context values");
      }
      setFileData((d) => ({ ...d, [field.key]: parsed as Record<string, unknown> }));
      setValue(field.key, file.name);
      setFileErrors((e) => ({ ...e, [field.key]: "" }));
    } catch (err) {
      clear();
      setFileErrors((e) => ({ ...e, [field.key]: toErrorMessage(err, "Invalid JSON file") }));
    }
  }, []);

  // Fields in the current step that block navigation (required/min/max).
  const stepIssues = useMemo(() => {
    if (!current) return [] as string[];
    const keys: string[] = [];
    for (const f of current.fields) {
      const v = values[f.key];
      const empty = v === undefined || v === "" || (Array.isArray(v) && v.length === 0);
      const count = Array.isArray(v) ? v.length : 0;
      if (f.required && empty) keys.push(f.key);
      else if (typeof f.min === "number" && !empty && count < f.min) keys.push(f.key);
      if (typeof f.max === "number" && count > f.max) keys.push(f.key);
    }
    return keys;
  }, [current, values]);

  const stepBlocked = stepIssues.length > 0;

  const optionsFor = (field: FormField): Option[] =>
    field.optionsFrom ? dynamicOptions[field.key] ?? [] : field.options ?? [];

  async function handleGenerate() {
    setGenerating(true);
    setError(null);
    try {
      // Scalar field values plus the parsed JSON from every file field, merged
      // so the uploaded document's keys land directly in the context.
      const formInput: Record<string, unknown> = { ...values };
      for (const parsed of Object.values(fileData)) Object.assign(formInput, parsed);

      // Accept any status so we can read the server's error body on 4xx/5xx.
      const { data } = await http.post<{
        success?: boolean;
        proposalId?: string;
        error?: string;
        missing?: string[];
        invalid?: string[];
      }>(
        "/api/generate",
        { templateId, formInput, title, lang },
        { validateStatus: () => true }
      );
      if (!data.success) {
        const details = [...(data.missing ?? []), ...(data.invalid ?? [])];
        setError((data.error ?? "Generation failed") + (details.length ? `: ${details.join(", ")}` : ""));
        return;
      }
      router.push(`/proposal/${data.proposalId}`);
    } catch (err) {
      setError(toErrorMessage(err, "Generation failed"));
    } finally {
      setGenerating(false);
    }
  }

  if (loading) return <p className="text-[var(--app-muted)]">Loading form…</p>;
  if (error && groups.length === 0) return <p className="text-red-400">Error: {error}</p>;
  if (!current) return <p className="text-[var(--app-muted)]">This template has no forms.</p>;

  return (
    <div>
      <div className="mb-6">
        <label className="mb-1 block text-sm font-medium">Proposal name (optional)</label>
        <input
          type="text"
          className="w-full rounded-lg border border-[var(--app-border)] bg-[var(--app-panel)] text-[var(--app-text)] px-3 py-2 text-sm outline-none focus:border-[var(--app-accent)]"
          placeholder="e.g. Dupont family — summer trip"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <p className="mt-1 text-xs text-[var(--app-muted)]">
          Helps you tell this proposal apart later in the history list. Leave blank to auto-name it.
        </p>
      </div>

      {languages.length > 1 && lang && (
        <div className="mb-6">
          <label className="mb-1 block text-sm font-medium">Proposal language</label>
          <div className="flex flex-wrap gap-2">
            {languages.map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => changeLanguage(code)}
                aria-pressed={code === lang}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium uppercase transition ${
                  code === lang
                    ? "bg-[var(--app-accent)] text-white"
                    : "border border-[var(--app-border)] text-[var(--app-muted)] hover:text-[var(--app-text)]"
                }`}
              >
                {code}
              </button>
            ))}
          </div>
          <p className="mt-1 text-xs text-[var(--app-muted)]">
            The slides, the CRM data and the AI-written text use this language. It can&apos;t be changed after
            the proposal is generated.
          </p>
        </div>
      )}

      {/* Step indicator */}
      <div className="mb-6 flex items-center gap-2">
        {groups.map((g, i) => (
          <div key={g.id} className="flex items-center gap-2">
            <div
              className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold ${
                i === step
                  ? "bg-[var(--app-accent)] text-white"
                  : i < step
                    ? "bg-[color-mix(in_srgb,var(--app-accent)_40%,transparent)] text-white"
                    : "bg-[var(--app-border)] text-[var(--app-muted)]"
              }`}
            >
              {i + 1}
            </div>
            {i < groups.length - 1 && <div className="h-px w-6 bg-[var(--app-border)]" />}
          </div>
        ))}
      </div>

      <h2 className="text-2xl font-semibold">{current.title}</h2>
      {current.description && (
        <p className="mt-1 text-sm text-[var(--app-muted)]">{current.description}</p>
      )}

      <div className="mt-6 space-y-5">
        {current.fields.map((field) => (
          <div key={field.key}>
            <label className="mb-1 block text-sm font-medium">
              {field.label}
              {field.required && <span className="ml-1 text-red-400">*</span>}
            </label>
            {field.type === "record-list" ? (
              <RecordListInput
                field={field}
                value={(values[field.key] as RecordValue[]) ?? []}
                onChange={(rows) => setValue(field.key, rows)}
              />
            ) : (
              <FieldInput
                field={field}
                value={values[field.key] as ScalarFormValue | undefined}
                onChange={(v) => setValue(field.key, v)}
                options={optionsFor(field)}
                meta={field.optionsFrom ? optionsMeta[field.key] : undefined}
                onLoadMore={
                  field.optionsFrom
                    ? () => loadOptions(field, (dynamicOptions[field.key] ?? []).length, true)
                    : undefined
                }
                onFile={field.type === "file" ? (file) => handleFile(field, file) : undefined}
                fileError={fileErrors[field.key]}
              />
            )}
          </div>
        ))}
      </div>

      {error && <p className="mt-4 text-sm text-red-400">{error}</p>}

      <div className="mt-8 flex items-center justify-between">
        <button
          type="button"
          disabled={step === 0}
          onClick={() => setStep((s) => Math.max(0, s - 1))}
          className="rounded-lg border border-[var(--app-border)] px-4 py-2 text-sm disabled:opacity-40"
        >
          Back
        </button>

        {isLast ? (
          <button
            type="button"
            disabled={generating || stepBlocked}
            onClick={handleGenerate}
            className="rounded-lg bg-[var(--app-accent)] px-5 py-2 text-sm font-semibold text-white disabled:opacity-40"
          >
            {generating ? "Generating…" : "Generate proposal"}
          </button>
        ) : (
          <button
            type="button"
            disabled={stepBlocked}
            onClick={() => setStep((s) => s + 1)}
            className="rounded-lg bg-[var(--app-accent)] px-5 py-2 text-sm font-semibold text-white disabled:opacity-40"
          >
            Next
          </button>
        )}
      </div>
    </div>
  );
}
