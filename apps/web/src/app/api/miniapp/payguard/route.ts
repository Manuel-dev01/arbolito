import { PayGuardStatus } from "../../../../lib/miniapp/contract";
import { payGuardStatus } from "../../../../lib/miniapp/server/agent-pay";
import { getDeps } from "../../../../lib/miniapp/server/deps";
import { badRequest } from "../../../../lib/miniapp/server/errors";
import { respond } from "../../../../lib/miniapp/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The wallet's "pay for me" limits, read from ArbolitoPayGuard. */
export function GET(req: Request) {
  return respond("payguard status", PayGuardStatus, async () => {
    const account = new URL(req.url).searchParams.get("account") ?? "";
    if (!/^0x[0-9a-fA-F]{40}$/.test(account)) throw badRequest("account must be a 0x address.");
    return payGuardStatus(getDeps(), account as `0x${string}`);
  });
}
