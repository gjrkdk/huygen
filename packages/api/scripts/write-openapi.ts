import { writeFile } from "node:fs/promises";
import { openApiDocument, openApiPath } from "../src/openapi";

await writeFile(openApiPath, `${JSON.stringify(openApiDocument(), null, 2)}\n`);
console.log(`Wrote ${openApiPath}`);
