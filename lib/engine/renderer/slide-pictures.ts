import puppeteer from "puppeteer-core";
import chromium from "@sparticuz/chromium";

/** Half size: enough to judge a layout, light enough to send several. */
const SCALE = 0.5;
const LOAD_TIMEOUT_MS = 30_000;

/**
 * JPEG pictures of the slides in a presentation document, base64, in order.
 * `origin` is this app's address, which the document's images are relative to.
 */
export async function slidePictures(html: string, origin: string, indexes: number[]): Promise<Array<{ index: number; jpeg: string }>> {
  const browser = await puppeteer.launch({
    args: chromium.args,
    executablePath: await chromium.executablePath(),
    headless: chromium.headless,
  });
  try {
    const page = await browser.newPage();
    // Wide enough for the slides to show at their true size (see theme-loader.ts).
    await page.setViewport({ width: 1960, height: 1080, deviceScaleFactor: SCALE });
    await page.setContent(html.replace('<base href="/', `<base href="${origin}/`), { timeout: LOAD_TIMEOUT_MS });
    // Fonts, styles and photos. A slow one shouldn't cost the whole preview.
    await page.waitForNetworkIdle({ idleTime: 700, timeout: LOAD_TIMEOUT_MS }).catch(() => undefined);
    const slides = await page.$$(".slide-wrapper");
    const pictures: Array<{ index: number; jpeg: string }> = [];
    for (const index of indexes) {
      const slide = slides[index];
      if (!slide) continue;
      pictures.push({ index, jpeg: await slide.screenshot({ type: "jpeg", quality: 75, encoding: "base64" }) });
    }
    return pictures;
  } finally {
    await browser.close();
  }
}
