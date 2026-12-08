ALTER TABLE "patients" ADD COLUMN "billing_title" text;--> statement-breakpoint
ALTER TABLE "patients" ADD COLUMN "billing_tax_no" text;--> statement-breakpoint
ALTER TABLE "patients" ADD COLUMN "kvkk_consent_by_id" uuid;--> statement-breakpoint
ALTER TABLE "patients" ADD COLUMN "kvkk_signature" text;--> statement-breakpoint
ALTER TABLE "patients" ADD CONSTRAINT "patients_kvkk_consent_by_id_users_id_fk" FOREIGN KEY ("kvkk_consent_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;