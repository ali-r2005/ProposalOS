import { createHmac, timingSafeEqual } from "crypto";

/**
 * Stateless proposal share links: no DB row, no token to store or revoke
 * individually. The URL itself carries an expiry and an HMAC signature over
 * `${proposalId}:${expiresAt}`, so anyone with the exact link can view the
 * proposal until it expires, and nobody can forge or extend one without the
 * server's secret. Revoking early is only possible by rotating SHARE_LINK_SECRET,
 * which invalidates every outstanding link at once.
 */
const SHARE_LINK_SECRET = process.env.SHARE_LINK_SECRET || "dev-secret-change-in-production";

/**
 * A link to one version (`v=`) signs the version id too, so it can't be
 * changed to open another version. Links made before versions sign only the
 * proposal id and expiry, and keep showing the current proposal.
 */
function sign(proposalId: string, expiresAt: number, versionId?: string | null): string {
  const payload = versionId ? `${proposalId}:${expiresAt}:v:${versionId}` : `${proposalId}:${expiresAt}`;
  return createHmac("sha256", SHARE_LINK_SECRET).update(payload).digest("hex");
}

export function createShareSignature(proposalId: string, expiresAt: number, versionId?: string | null): string {
  return sign(proposalId, expiresAt, versionId);
}

/** The public link to a proposal (to one version of it when `versionId` is given). */
export function shareLinkUrl(origin: string, proposalId: string, expiresAt: number, versionId?: string | null): string {
  const query = new URLSearchParams({ expires: String(expiresAt) });
  if (versionId) query.set("v", versionId);
  query.set("sig", sign(proposalId, expiresAt, versionId));
  return `${origin}/p/${proposalId}?${query.toString()}`;
}

/** Verifies the signature and that the link hasn't expired. */
export function verifyShareSignature(
  proposalId: string,
  expiresAt: number,
  signature: string,
  versionId?: string | null
): boolean {
  if (!Number.isFinite(expiresAt) || Date.now() > expiresAt) return false;

  const expected = sign(proposalId, expiresAt, versionId);
  const expectedBuf = Buffer.from(expected, "hex");
  const actualBuf = Buffer.from(signature, "hex");
  if (expectedBuf.length !== actualBuf.length) return false;

  return timingSafeEqual(expectedBuf, actualBuf);
}

/**
 * Optional CRM reference carried by a share link (`ref` + `rsig`). It has its
 * own signature so the link's main `sig` (which the HTML route checks) is
 * unchanged, and nobody can swap in another reference to credit a different
 * record.
 */
export function createRefSignature(proposalId: string, ref: string): string {
  return createHmac("sha256", SHARE_LINK_SECRET).update(`ref:${proposalId}:${ref}`).digest("hex");
}

export function verifyRefSignature(proposalId: string, ref: string, signature: string): boolean {
  const expectedBuf = Buffer.from(createRefSignature(proposalId, ref), "hex");
  const actualBuf = Buffer.from(signature, "hex");
  return expectedBuf.length === actualBuf.length && timingSafeEqual(expectedBuf, actualBuf);
}

/** Query string of a public link, as the public page and its API calls pass it on. */
export interface ShareLinkParams {
  expires?: string | null;
  sig?: string | null;
  /** Version the link opens (absent on links made before versions). */
  v?: string | null;
  ref?: string | null;
  rsig?: string | null;
  /** Links minted before signed refs existed carried `dealId=` unsigned. */
  dealId?: string | null;
}

/**
 * Unsigned `dealId` from links minted before signed refs: accepted until every
 * such link has expired (they lasted at most 90 days), then ignored.
 */
const LEGACY_UNSIGNED_REF_UNTIL = Date.parse("2027-03-01T00:00:00Z");

/** The link's CRM reference, only when it can be trusted. */
export function trustedLinkRef(proposalId: string, params: ShareLinkParams): string | undefined {
  if (params.ref && params.rsig) {
    return verifyRefSignature(proposalId, params.ref, params.rsig) ? params.ref : undefined;
  }
  const legacy = params.dealId;
  if (legacy && legacy !== "undefined" && Date.now() < LEGACY_UNSIGNED_REF_UNTIL) return legacy;
  return undefined;
}

/** True when the link's `expires`/`sig` pair is valid. */
export function verifyShareParams(proposalId: string, params: ShareLinkParams): boolean {
  return Boolean(params.expires && params.sig && verifyShareSignature(proposalId, Number(params.expires), params.sig, params.v));
}

/** The share-link params of a request (the public page passes them on unchanged). */
export function shareParamsOf(request: Request): ShareLinkParams {
  const q = new URL(request.url).searchParams;
  return { expires: q.get("expires"), sig: q.get("sig"), v: q.get("v"), ref: q.get("ref"), rsig: q.get("rsig"), dealId: q.get("dealId") };
}
