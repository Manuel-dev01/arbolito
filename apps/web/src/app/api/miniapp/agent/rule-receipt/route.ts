import { AgentRuleReceiptRequest, SubmitResponse } from "../../../../../lib/miniapp/contract";
import { agentRuleReceipt } from "../../../../../lib/miniapp/server/rule-receipt";
import { getDeps } from "../../../../../lib/miniapp/server/deps";
import { readJson, respond } from "../../../../../lib/miniapp/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Anchoring (when enabled) waits for its receipt.
export const maxDuration = 180;

/** Registers the receipt of a rule the agent ran through ArbolitoGuard, from what the chain shows. */
export function POST(req: Request) {
  return respond("agent rule receipt", SubmitResponse, async () => agentRuleReceipt(getDeps(), await readJson(req, AgentRuleReceiptRequest)));
}
