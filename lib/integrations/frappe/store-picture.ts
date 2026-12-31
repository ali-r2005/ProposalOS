import { http, toErrorMessage } from "@/lib/utils/http";
import { EngineError } from "@/lib/utils/error-handler";
import type { PictureFile } from "../types";
import { frappeAuthHeaders, frappeBaseUrl, frappeUrl } from "./client";

const TIMEOUT_MS = 40_000;

/**
 * Keeps a picture in the CRM's files and returns its address. The file is
 * public: clients open the slides without a CRM login.
 */
export async function storePictureInCrm({ name, type, bytes }: PictureFile): Promise<string> {
  const form = new FormData();
  form.append("file", new Blob([bytes], { type }), name);
  form.append("is_private", "0");
  let fileUrl: string | undefined;
  try {
    const { data } = await http.post<{ message?: { file_url?: string } }>(
      `${frappeBaseUrl()}/api/method/upload_file`,
      form,
      { headers: { ...frappeAuthHeaders(), "Content-Type": "multipart/form-data" }, timeout: TIMEOUT_MS }
    );
    fileUrl = data.message?.file_url;
  } catch (error) {
    console.error("The CRM did not take the picture:", toErrorMessage(error, "unknown error"));
    throw new EngineError("The CRM did not accept the picture. Try again in a moment.", 502);
  }
  if (!fileUrl || fileUrl.startsWith("/private/")) {
    throw new EngineError("The CRM saved the picture as private, so clients could not see it.", 502);
  }
  return frappeUrl(fileUrl);
}
