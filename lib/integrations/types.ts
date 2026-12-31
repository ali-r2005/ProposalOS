/**
 * An Integration connects ProposalOS to another app (a CRM, an ERP…).
 * Each one lives in `lib/integrations/<id>/`: its own client that template
 * plugins import, plus this description used by the settings page.
 */
export interface IntegrationStatus {
  id: string;
  name: string;
  /** The site the integration talks to (never contains secrets). */
  url?: string;
  /** False when required env vars are missing: no request was attempted. */
  configured: boolean;
  /** True when the remote app answered and accepted the credentials. */
  ok: boolean;
  latencyMs?: number;
  /** Who the credentials authenticate as, when the app reports it. */
  account?: string;
  error?: string;
  /** Names (not values) of the env vars that are missing. */
  missingEnv?: string[];
}

export interface Integration extends ProposalViewHooks, TemplateHooks, PictureHooks {
  id: string;
  name: string;
  description: string;
  /** Env var names the integration needs. */
  env: string[];
  /** Pings the remote app with the configured credentials. Never throws. */
  check(): Promise<IntegrationStatus>;
}

/** A public share link was opened by someone outside the team. */
export interface ProposalViewEvent {
  proposalId: string;
  /** The proposal's saved context (an integration reads its own keys). */
  context: Record<string, unknown>;
  /** CRM reference carried by the link itself, already verified. */
  linkRef?: string;
  userAgent: string | null;
  /** Version number the link opened (absent for links made before versions). */
  versionNumber?: number;
}

export interface ProposalViewHooks {
  /** Optional: report the view to the remote app. Must not throw. */
  onProposalView?(event: ProposalViewEvent): Promise<void>;
}

/** A template was saved from the app (new, or a new version). */
export interface TemplateSavedEvent {
  templateId: string;
  name: string;
}

export interface TemplateHooks {
  /** Optional: make the template known to the remote app. Throws when it failed. */
  onTemplateSaved?(event: TemplateSavedEvent): Promise<void>;
}

/** A picture for the slides, checked and ready to be kept. */
export interface PictureFile {
  name: string;
  type: string;
  bytes: Uint8Array<ArrayBuffer>;
}

export interface StoredPicture {
  url: string;
  label: string;
}

export interface PictureQuery {
  /** Part of the name; empty for all. */
  search: string;
  start: number;
}

export interface PicturePage {
  pictures: StoredPicture[];
  /** Where the next page starts, null after the last. */
  next: number | null;
}

export interface PictureHooks {
  /** Optional: keep the picture and return a public address. Throws when it failed. */
  storePicture?(file: PictureFile): Promise<string>;
  /** Optional: the pictures it keeps, newest first. Throws when it failed. */
  listPictures?(query: PictureQuery): Promise<PicturePage>;
}
