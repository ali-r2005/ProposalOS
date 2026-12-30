import puppeteer, { type Browser } from "puppeteer-core";

/**
 * Headless Chrome, on this computer and on Vercel. @sparticuz/chromium unpacks
 * the system libraries Chrome needs only when it recognises the server's Node
 * version, and it knows none after 20: without this hint, a newer one ends in
 * "libnss3.so: cannot open shared object file". The libraries it then unpacks
 * (Amazon Linux 2023) are the right ones for every Node version from 20.
 * It reads the hint while it loads, hence the import() below.
 */
async function prepare() {
  if (process.env.VERCEL) process.env.AWS_LAMBDA_JS_RUNTIME ??= "nodejs20.x";
  const { default: chromium } = await import("@sparticuz/chromium");
  return { args: chromium.args, executablePath: await chromium.executablePath(), headless: chromium.headless };
}

/** Unpacked once per server process, also when two requests come together. */
let prepared: ReturnType<typeof prepare> | undefined;

export async function launchBrowser(): Promise<Browser> {
  prepared ??= prepare().catch((error) => {
    prepared = undefined;
    throw error;
  });
  return puppeteer.launch(await prepared);
}
