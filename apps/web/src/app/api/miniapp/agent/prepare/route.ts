import { AgentPrepareRequest, AgentPrepareResponse } from "../../../../../lib/miniapp/contract";
import { agentPrepare } from "../../../../../lib/miniapp/server/agent-pay";
import { getDeps } from "../../../../../lib/miniapp/server/deps";
import { readJson, respond } from "../../../../../lib/miniapp/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// A firm Textile request can block for up to ~70 s.
export const maxDuration = 90;

/** The bot's firm quote for a payout through ArbolitoPayGuard (taker = the guard). Moves nothing. */
export function POST(req: Request) {
  return respond("agent prepare", AgentPrepareResponse, async () => agentPrepare(getDeps(), await readJson(req, AgentPrepareRequest)));
}
