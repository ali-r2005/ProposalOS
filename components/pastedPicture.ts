/** What a browser calls any picture copied from a page. */
const NO_NAME = /^image\.\w+$/i;

/** The name the page gave the copied picture, to find it again later. */
function nameOnPage(html: string): string {
  const image = new DOMParser().parseFromString(html, "text/html").querySelector("img");
  const alt = image?.getAttribute("alt")?.trim();
  if (alt) return alt;
  const address = image?.getAttribute("src") ?? "";
  if (!/^https?:/.test(address)) return "";
  const file = address.split(/[?#]/)[0].split("/").pop() ?? "";
  try {
    return decodeURIComponent(file).replace(/\.\w+$/, "");
  } catch {
    return "";
  }
}

/** The picture that was copied (on a page, in an app, or a file), if any. */
export function pastedPicture(data: DataTransfer | null): File | null {
  const file = Array.from(data?.files ?? []).find(({ type }) => type.startsWith("image/"));
  if (!file) return null;
  const name = NO_NAME.test(file.name) ? nameOnPage(data?.getData("text/html") ?? "") : "";
  return name ? new File([file], `${name}.${file.name.split(".").pop()}`, { type: file.type }) : file;
}
