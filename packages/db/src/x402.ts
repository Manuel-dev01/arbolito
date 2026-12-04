import { and, asc, desc, eq, gte, isNotNull, isNull, notExists } from "drizzle-orm";
import type { Db } from "./client";
import { agentPurchases, receipts, x402Sales } from "./schema";

export type X402SaleRow = typeof x402Sales.$inferSelect;
export type AgentPurchaseRow = typeof agentPurchases.$inferSelect;

/** Records a settled sale; a replayed settlement (same tx) is ignored. */
export async function insertX402Sale(db: Db, row: typeof x402Sales.$inferInsert): Promise<void> {
  await db.insert(x402Sales).values(row).onConflictDoNothing({ target: x402Sales.txHash });
}

export async function recentX402Sales(db: Db, limit = 100): Promise<X402SaleRow[]> {
  return db.select().from(x402Sales).orderBy(desc(x402Sales.at)).limit(limit);
}

export async function insertAgentPurchase(db: Db, row: typeof agentPurchases.$inferInsert): Promise<string> {
  const [r] = await db.insert(agentPurchases).values(row).returning({ id: agentPurchases.id });
  return r!.id;
}

export async function recentAgentPurchases(db: Db, limit = 100): Promise<AgentPurchaseRow[]> {
  return db.select().from(agentPurchases).orderBy(desc(agentPurchases.at)).limit(limit);
}

/** The outside check bought for a receipt (the latest attempt), or null. */
export async function receiptCheck(db: Db, receiptId: string): Promise<AgentPurchaseRow | null> {
  const [r] = await db.select().from(agentPurchases).where(eq(agentPurchases.receiptId, receiptId)).orderBy(desc(agentPurchases.at)).limit(1);
  return r ?? null;
}

export interface UncheckedReceipt {
  id: string;
  bundle: unknown;
  createdAt: Date;
}

/** Current receipts created since `since` with no outside check attempted yet, oldest first. */
export async function receiptsWithoutCheck(db: Db, since: Date, limit: number): Promise<UncheckedReceipt[]> {
  return db
    .select({ id: receipts.id, bundle: receipts.bundle, createdAt: receipts.createdAt })
    .from(receipts)
    .where(
      and(
        gte(receipts.createdAt, since),
        isNull(receipts.supersededBy),
        notExists(db.select({ one: agentPurchases.id }).from(agentPurchases).where(eq(agentPurchases.receiptId, receipts.id))),
      ),
    )
    .orderBy(asc(receipts.createdAt))
    .limit(limit);
}

/** Outside checks attempted since `since` (for the daily limit). */
export async function receiptChecksSince(db: Db, since: Date): Promise<number> {
  const rows = await db.select({ id: agentPurchases.id }).from(agentPurchases).where(and(gte(agentPurchases.at, since), isNotNull(agentPurchases.receiptId)));
  return rows.length;
}
