CREATE TABLE "proposal_views" (
	"id" text PRIMARY KEY NOT NULL,
	"proposal_id" text NOT NULL,
	"visitor_id" text,
	"internal" boolean DEFAULT false NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"open_ms" integer DEFAULT 0 NOT NULL,
	"active_ms" integer DEFAULT 0 NOT NULL,
	"slide_count" integer DEFAULT 0 NOT NULL,
	"max_slide" integer DEFAULT -1 NOT NULL,
	"slides" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"device" text,
	"viewport_width" integer,
	"user_agent" text
);
--> statement-breakpoint
ALTER TABLE "proposal_views" ADD CONSTRAINT "proposal_views_proposal_id_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."proposals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "proposal_views_proposal_id_idx" ON "proposal_views" USING btree ("proposal_id","started_at");