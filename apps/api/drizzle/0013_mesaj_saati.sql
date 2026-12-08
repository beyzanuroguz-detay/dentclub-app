ALTER TABLE "outbound_messages" ADD COLUMN "slot_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "outbound_messages" ADD COLUMN "send_after" timestamp with time zone;--> statement-breakpoint
-- Daha önce giden randevu bağlantıları bugünkü saati duyurmuştu (taşıma bu sürümle geldi).
UPDATE "outbound_messages" o SET "slot_at" = a."starts_at" FROM "appointments" a WHERE o."appointment_id" = a."id" AND o."token" IS NOT NULL;
