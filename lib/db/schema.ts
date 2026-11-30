import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

/**
 * Engine-owned persistence for generated presentations — replaces the old
 * in-memory Map in proposal-store.ts. Static and known ahead of time, unlike
 * template-owned schemas (templates/[id]/db/schema.ts), which the engine
 * discovers at runtime and never hardcodes column names for.
 */
export const proposals = pgTable("proposals", {
  id: text("id").primaryKey(),
  templateId: text("template_id").notNull(),
  title: text("title"),
  /** Content language the proposal was generated in (one of the template's
   *  `languages`). Null = the template's default language. */
  lang: text("lang"),
  html: text("html").notNull(),
  context: jsonb("context").$type<Record<string, unknown>>().notNull(),
  /** Private presenter notes, keyed by slide (`<sectionId>#<occurrence>`, see
   *  lib/present/slides.ts). Never served with the proposal's HTML. */
  speakerNotes: jsonb("speaker_notes").$type<Record<string, string>>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * One row per visit of a public share link (/p/[id]): how long the proposal
 * was open and actively read, and how long each slide was on screen. Slides
 * are keyed `<sectionId>#<occurrence>` (see lib/present/slides.ts), so the
 * engine stays agnostic about what the slides are.
 */
export const proposalViews = pgTable(
  "proposal_views",
  {
    id: text("id").primaryKey(),
    proposalId: text("proposal_id")
      .notNull()
      .references(() => proposals.id, { onDelete: "cascade" }),
    /** Random id kept in the viewer's browser: tells repeat visits apart. */
    visitorId: text("visitor_id"),
    /** Opened by a signed-in ProposalOS user (e.g. checking the link). */
    internal: boolean("internal").notNull().default(false),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    /** Time the page was visible. */
    openMs: integer("open_ms").notNull().default(0),
    /** Visible time with recent scroll/mouse/keyboard/touch activity. */
    activeMs: integer("active_ms").notNull().default(0),
    slideCount: integer("slide_count").notNull().default(0),
    /** 0-based index of the furthest slide seen; -1 = none yet. */
    maxSlide: integer("max_slide").notNull().default(-1),
    /** Active time per slide, in ms: { "<sectionId>#<n>": ms }. */
    slides: jsonb("slides").$type<Record<string, number>>().notNull().default({}),
    device: text("device"),
    viewportWidth: integer("viewport_width"),
    userAgent: text("user_agent"),
  },
  (table) => ({
    proposalIdx: index("proposal_views_proposal_id_idx").on(table.proposalId, table.startedAt),
  })
);

/**
 * Authentication: admin users for template data management
 */
export const users = pgTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  displayName: text("display_name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  refreshToken: text("refresh_token").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Per-user UI preferences (autosave toggle, and whatever comes later).
 * Deliberately a single jsonb blob rather than a column per setting — the
 * engine stays agnostic about which keys exist, and adding a preference
 * needs no migration.
 */
export const userSettings = pgTable("user_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  settings: jsonb("settings").$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const userRoles = pgTable(
  "user_roles",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull(), // 'admin' | 'editor' | 'viewer'
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    userRoleUnique: uniqueIndex("user_roles_user_id_role_unique").on(
      table.userId,
      table.role
    ),
  })
);
