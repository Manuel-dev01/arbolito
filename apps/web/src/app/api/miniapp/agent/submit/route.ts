import { AgentSubmitRequest, SubmitResponse } from "../../../../../lib/miniapp/contract";
import { agentSubmit } from "../../../../../lib/miniapp/server/agent-pay";
import { getDeps } from "../../../../../lib/miniapp/server/deps";
import { readJson, respond } from "../../../../../lib/miniapp/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Anchoring (when enabled) waits for its receipt.
export const maxDuration = 180;

/** Registers the receipt of a fill the agent made through ArbolitoPayGuard, from what the chain shows. */
export function POST(req: Request) {
  return respond("agent submit", SubmitResponse, async () => agentSubmit(getDeps(), await readJson(req, AgentSubmitRequest)));
}
