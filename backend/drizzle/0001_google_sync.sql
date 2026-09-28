CREATE TYPE "public"."google_source_kind" AS ENUM('gsc_site', 'ga4_property');--> statement-breakpoint
CREATE TABLE "ga4_landing_daily" (
	"organization_id" uuid NOT NULL,
	"source_id" uuid NOT NULL,
	"date" date NOT NULL,
	"host" text NOT NULL,
	"path" text NOT NULL,
	"channel_group" text NOT NULL,
	"traffic_source" text NOT NULL,
	"medium" text NOT NULL,
	"sessions" integer NOT NULL,
	"engaged_sessions" integer NOT NULL,
	"total_users" integer NOT NULL,
	"new_users" integer NOT NULL,
	"key_events" double precision NOT NULL,
	CONSTRAINT "ga4_landing_daily_pk" PRIMARY KEY("source_id","date","host","path","channel_group","traffic_source","medium")
);
--> statement-breakpoint
CREATE TABLE "google_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"kind" "google_source_kind" NOT NULL,
	"external_id" text NOT NULL,
	"name" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"synced_through" date,
	"backfilled_at" timestamp with time zone,
	"last_sync_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "google_sources_connection_id_kind_external_id_unique" UNIQUE("connection_id","kind","external_id")
);
--> statement-breakpoint
CREATE TABLE "gsc_page_daily" (
	"organization_id" uuid NOT NULL,
	"source_id" uuid NOT NULL,
	"date" date NOT NULL,
	"host" text NOT NULL,
	"path" text NOT NULL,
	"clicks" integer NOT NULL,
	"impressions" integer NOT NULL,
	"position" double precision NOT NULL,
	CONSTRAINT "gsc_page_daily_pk" PRIMARY KEY("source_id","date","host","path")
);
--> statement-breakpoint
CREATE TABLE "gsc_query_daily" (
	"organization_id" uuid NOT NULL,
	"source_id" uuid NOT NULL,
	"date" date NOT NULL,
	"host" text NOT NULL,
	"path" text NOT NULL,
	"query" text NOT NULL,
	"clicks" integer NOT NULL,
	"impressions" integer NOT NULL,
	"position" double precision NOT NULL,
	CONSTRAINT "gsc_query_daily_pk" PRIMARY KEY("source_id","date","host","path","query")
);
--> statement-breakpoint
ALTER TABLE "sync_runs" ADD COLUMN "source_id" uuid;--> statement-breakpoint
ALTER TABLE "sync_runs" ADD COLUMN "range_start" date;--> statement-breakpoint
ALTER TABLE "sync_runs" ADD COLUMN "range_end" date;--> statement-breakpoint
ALTER TABLE "ga4_landing_daily" ADD CONSTRAINT "ga4_landing_daily_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ga4_landing_daily" ADD CONSTRAINT "ga4_landing_daily_source_id_google_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."google_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "google_sources" ADD CONSTRAINT "google_sources_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "google_sources" ADD CONSTRAINT "google_sources_connection_id_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gsc_page_daily" ADD CONSTRAINT "gsc_page_daily_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gsc_page_daily" ADD CONSTRAINT "gsc_page_daily_source_id_google_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."google_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gsc_query_daily" ADD CONSTRAINT "gsc_query_daily_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gsc_query_daily" ADD CONSTRAINT "gsc_query_daily_source_id_google_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."google_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ga4_landing_daily_org_page_idx" ON "ga4_landing_daily" USING btree ("organization_id","host","path","date");--> statement-breakpoint
CREATE INDEX "gsc_page_daily_org_page_idx" ON "gsc_page_daily" USING btree ("organization_id","host","path","date");--> statement-breakpoint
CREATE INDEX "gsc_query_daily_org_date_idx" ON "gsc_query_daily" USING btree ("organization_id","date");--> statement-breakpoint
ALTER TABLE "sync_runs" ADD CONSTRAINT "sync_runs_source_id_google_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."google_sources"("id") ON DELETE cascade ON UPDATE no action;