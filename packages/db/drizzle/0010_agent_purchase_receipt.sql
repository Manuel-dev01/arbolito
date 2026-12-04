ALTER TABLE "agent_purchases" ADD COLUMN "receipt_id" uuid;--> statement-breakpoint
CREATE INDEX "agent_purchases_receipt_idx" ON "agent_purchases" USING btree ("receipt_id");