CREATE TABLE "cash_closings" (
	"day" date PRIMARY KEY NOT NULL,
	"totals" jsonb NOT NULL,
	"expected_cash_kurus" integer NOT NULL,
	"counted_kurus" integer NOT NULL,
	"note" text,
	"closed_by_id" uuid NOT NULL,
	"closed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "earning_locks" (
	"month" text PRIMARY KEY NOT NULL,
	"rows" jsonb NOT NULL,
	"unassigned_kurus" integer DEFAULT 0 NOT NULL,
	"locked_by_id" uuid NOT NULL,
	"locked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cash_closings" ADD CONSTRAINT "cash_closings_closed_by_id_users_id_fk" FOREIGN KEY ("closed_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "earning_locks" ADD CONSTRAINT "earning_locks_locked_by_id_users_id_fk" FOREIGN KEY ("locked_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;