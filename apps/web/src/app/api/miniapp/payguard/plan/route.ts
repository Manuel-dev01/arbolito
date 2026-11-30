import { PayGuardPlanRequest, PayGuardPlanResponse } from "../../../../../lib/miniapp/contract";
import { payGuardPlan } from "../../../../../lib/miniapp/server/agent-pay";
import { getDeps } from "../../../../../lib/miniapp/server/deps";
import { readJson, respond } from "../../../../../lib/miniapp/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The calls the payer's own wallet sends to turn on "pay for me" (approve, setup). */
export function POST(req: Request) {
  return respond("payguard plan", PayGuardPlanResponse, async () => payGuardPlan(getDeps(), await readJson(req, PayGuardPlanRequest)));
}
