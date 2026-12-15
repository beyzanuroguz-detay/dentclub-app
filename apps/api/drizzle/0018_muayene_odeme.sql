CREATE TABLE "payment_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payment_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"amount_kurus" integer NOT NULL,
	"created_by_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_alloc_amount_pos" CHECK ("payment_allocations"."amount_kurus" > 0)
);
--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "examination_id" uuid;--> statement-breakpoint
ALTER TABLE "treatment_plans" ADD COLUMN "examination_id" uuid;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_plan_id_treatment_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."treatment_plans"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payment_alloc_payment_idx" ON "payment_allocations" USING btree ("payment_id");--> statement-breakpoint
CREATE INDEX "payment_alloc_plan_idx" ON "payment_allocations" USING btree ("plan_id");--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_examination_id_examinations_id_fk" FOREIGN KEY ("examination_id") REFERENCES "public"."examinations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "treatment_plans" ADD CONSTRAINT "treatment_plans_examination_id_examinations_id_fk" FOREIGN KEY ("examination_id") REFERENCES "public"."examinations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payments_exam_idx" ON "payments" USING btree ("examination_id");--> statement-breakpoint
CREATE INDEX "treatment_plans_exam_idx" ON "treatment_plans" USING btree ("examination_id");--> statement-breakpoint
-- DENT-64 mevcut kayıtlar: plan, kök sürümün açıldığı andaki son muayeneye (yoksa hastanın ilk muayenesine) bağlanır.
UPDATE "treatment_plans" tp SET "examination_id" = coalesce(
  (SELECT e."id" FROM "examinations" e WHERE e."patient_id" = tp."patient_id" AND e."created_at" <= r."created_at" ORDER BY e."created_at" DESC LIMIT 1),
  (SELECT e."id" FROM "examinations" e WHERE e."patient_id" = tp."patient_id" ORDER BY e."created_at" ASC LIMIT 1))
FROM "treatment_plans" r WHERE r."id" = tp."root_id";--> statement-breakpoint
UPDATE "payments" p SET "examination_id" = tp."examination_id" FROM "treatment_plans" tp WHERE tp."id" = p."plan_id";--> statement-breakpoint
-- Plansız ödeme: ödeme gününe kadar açılmış son muayene; yoksa muayeneye bağlanmaz (eski genel ödeme).
UPDATE "payments" p SET "examination_id" = (
  SELECT e."id" FROM "examinations" e WHERE e."patient_id" = p."patient_id" AND e."created_at" < (p."paid_at" + 1) ORDER BY e."created_at" DESC LIMIT 1)
WHERE p."plan_id" IS NULL;--> statement-breakpoint
-- DENT-65: plana bağlı eski ödemeler aynı tutarla dağıtım satırına aktarılır (ödeme kaydı değişmez, yeni tahsilat oluşmaz).
INSERT INTO "payment_allocations" ("payment_id", "plan_id", "amount_kurus", "created_by_id", "created_at")
SELECT p."id", p."plan_id", p."amount_kurus", p."created_by_id", p."created_at" FROM "payments" p WHERE p."plan_id" IS NOT NULL;
