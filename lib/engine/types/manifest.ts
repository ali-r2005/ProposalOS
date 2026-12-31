/** Template metadata read from `manifest.json`. */
export interface Canvas {
  width: number;
  height: number;
  aspectRatio?: string;
}

export interface TemplateSwitch {
  /** Context key the switch sets (not a form field). */
  key: string;
  /** Accessible name of the switch, e.g. "Deck". */
  label?: string;
  options: Array<{ label: string; value: string }>;
}

export interface TemplateManifest {
  id: string;
  name: string;
  version: string;
  author?: string;
  description?: string;
  /** Language the template's own content (form labels, components, prompts) is written
   *  in, e.g. "en" or "fr". Independent of the app UI language — a user can browse the
   *  admin in French while creating an English-content proposal. */
  lang: string;
  /** Every language the template can render, e.g. ["fr", "en"]. `lang` is the
   *  default and is always included even if missing here. Static slide text for
   *  each one lives in `i18n/<lang>.json` and reaches components as `{{t.…}}`.
   *  Omit for a single-language template. */
  languages?: string[];
  /** Names of files under plugins/ to run (without extension). Opt-in: templates
   *  that omit this run no plugin logic at all. */
  plugins?: string[];
  /** Shared source a single-file template is filled from. Set by the engine. */
  source?: string;
  /** Left out of the lists a new proposal is made from. Set by the engine. */
  hidden?: boolean;
  /** When true, editing a proposal (the Edit page, the connector's
   *  update_proposal) re-runs the template's sources so computed values follow
   *  the edited fields. For templates whose slides are computed from the form
   *  and have no AI text to lose; others keep hand edits to computed values. */
  recomputeOnEdit?: boolean;
  /** A switch on the proposal page (e.g. two decks built from the same
   *  answers): choosing an option saves `key` = its value in the proposal's
   *  context and rebuilds the slides, like an edit. A proposal without the
   *  value is on the first option. */
  switch?: TemplateSwitch;
  canvas: Canvas;
}
