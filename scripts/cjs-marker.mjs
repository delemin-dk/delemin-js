// dist/cjs is CommonJS inside a "type": "module" package: mark the folder so Node loads it with require().
import { writeFileSync } from "node:fs";
writeFileSync(new URL("../dist/cjs/package.json", import.meta.url), '{ "type": "commonjs" }\n');
