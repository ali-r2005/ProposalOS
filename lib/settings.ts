/**
 * User-preference keys and their defaults.
 *
 * The API route (app/api/admin/settings/route.ts) treats the settings object
 * as opaque; this module is where a feature declares the key it owns and what
 * it falls back to when the user has never set it.
 */
export interface UserSettings {
  /** Autosave in the visual editor (see components/ProposalDesignEditor.tsx). */
  autosaveEnabled: boolean;
  /** Idle delay before an autosave fires, in milliseconds. */
  autosaveIntervalMs: number;
  /** Autosave in the Edit page's form (see components/ProposalEditor.tsx). */
  formAutosaveEnabled: boolean;
  /** Idle delay before the form autosaves, in milliseconds. */
  formAutosaveIntervalMs: number;
}

export const DEFAULT_USER_SETTINGS: UserSettings = {
  // Off by default: autosave overwrites the stored proposal without asking,
  // so it's opt-in rather than something that surprises an existing user.
  autosaveEnabled: false,
  autosaveIntervalMs: 5000,
  // Off by default for the same reason: saving the form rebuilds the slides,
  // which discards edits made in the visual editor.
  formAutosaveEnabled: false,
  formAutosaveIntervalMs: 1000,
};

/**
 * Selectable autosave delays. Single source of truth for both the dropdown and
 * the server-side check, so the two can't drift apart. `labelKey` points at an
 * i18n message rather than literal text — the settings page is translated.
 */
export const AUTOSAVE_INTERVALS = [
  { value: 5000, labelKey: "settings.editor.interval.5s" },
  { value: 10000, labelKey: "settings.editor.interval.10s" },
  { value: 30000, labelKey: "settings.editor.interval.30s" },
  { value: 60000, labelKey: "settings.editor.interval.60s" },
] as const;

export function isValidAutosaveInterval(value: unknown): value is number {
  return AUTOSAVE_INTERVALS.some((option) => option.value === value);
}

/** Selectable delays for the Edit page's form autosave (shorter: it saves typed text). */
export const FORM_AUTOSAVE_INTERVALS = [
  { value: 1000, labelKey: "settings.form.interval.1s" },
  { value: 2000, labelKey: "settings.form.interval.2s" },
  { value: 5000, labelKey: "settings.form.interval.5s" },
  { value: 10000, labelKey: "settings.form.interval.10s" },
] as const;

export function isValidFormAutosaveInterval(value: unknown): value is number {
  return FORM_AUTOSAVE_INTERVALS.some((option) => option.value === value);
}

/** Fill in any key the stored blob is missing, so callers get a total object. */
export function withSettingDefaults(stored: Record<string, unknown> | null | undefined): UserSettings {
  const merged = { ...DEFAULT_USER_SETTINGS, ...(stored ?? {}) } as UserSettings;
  // A value written by an older build (or a removed option) would otherwise
  // leave the <select> with nothing matching — fall back to the default.
  if (!isValidAutosaveInterval(merged.autosaveIntervalMs)) {
    merged.autosaveIntervalMs = DEFAULT_USER_SETTINGS.autosaveIntervalMs;
  }
  if (!isValidFormAutosaveInterval(merged.formAutosaveIntervalMs)) {
    merged.formAutosaveIntervalMs = DEFAULT_USER_SETTINGS.formAutosaveIntervalMs;
  }
  return merged;
}
