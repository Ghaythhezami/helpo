// Marks dist-esm as ES modules (the package itself stays CommonJS for the API and Jest).
import { writeFileSync } from "node:fs";
writeFileSync(new URL("./dist-esm/package.json", import.meta.url), JSON.stringify({ type: "module", sideEffects: false }) + "\n");
