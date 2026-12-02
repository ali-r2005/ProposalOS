import { http, toErrorMessage } from "@/lib/utils/http";
import type { ProposalViewEvent } from "../types";
import { frappeBaseUrl } from "./client";

interface ClickResponse {
  message?: { status?: string; message?: string };
}

/**
 * Credits a share-link view to the CRM deal: the deal the proposal was created
 * from (`context.deal`), else the deal signed into the link. Frappe's
 * `record_proposal_click` server script logs it and raises the deal's score.
 *
 * Runs on the server only. `token` is the shared CRM_API_TOKEN, so the Frappe
 * script can refuse calls that don't come from ProposalOS.
 */
export async function recordProposalView(event: ProposalViewEvent): Promise<void> {
  const deal = typeof event.context.deal === "string" && event.context.deal ? event.context.deal : event.linkRef;
  if (!deal) return;

  try {
    const { data } = await http.post<ClickResponse>(
      `${frappeBaseUrl()}/api/method/record_proposal_click`,
      {
        deal_id: deal,
        user_agent: event.userAgent ?? "",
        // Ignored until the Frappe script logs it; lets the click log show "v3".
        version: event.versionNumber ?? "",
        token: process.env.CRM_API_TOKEN ?? "",
      },
      { headers: { "Content-Type": "application/json" }, timeout: 10_000 }
    );
    // Frappe answers 200 even when the script failed; the status is in the body.
    if (data.message?.status !== "success") {
      console.error(`CRM view tracking refused for ${deal}:`, data.message?.message ?? "no status");
    }
  } catch (error) {
    console.error(`CRM view tracking failed for ${deal}:`, toErrorMessage(error, "unknown error"));
  }
}
