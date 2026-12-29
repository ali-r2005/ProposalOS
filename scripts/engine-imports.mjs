// Lets plain Node load the engine's TypeScript: resolves the `@/` alias and
// imports written without an extension, the way Next.js does. Import it before
// any dynamic import() of a file under lib/.
import { existsSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

registerHooks({
  resolve(specifier, context, next) {
    const fromLib = context.parentURL?.startsWith(pathToFileURL(path.join(ROOT, "lib")).href);
    const base = specifier.startsWith("@/")
      ? path.join(ROOT, specifier.slice(2))
      : fromLib && specifier.startsWith(".")
        ? path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier)
        : null;
    if (!base) return next(specifier, context);
    const file = [base, `${base}.ts`, path.join(base, "index.ts")].find((f) => existsSync(f) && statSync(f).isFile());
    return next(file ? pathToFileURL(file).href : specifier, context);
  },
});
