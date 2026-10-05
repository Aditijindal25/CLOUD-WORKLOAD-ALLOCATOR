import { mkdir, copyFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryDirectory = path.resolve(scriptDirectory, "../../..");
const destination = path.resolve(scriptDirectory, "../public/data");
const files = ["aggregated.json", "paired-comparisons.json", "pareto.json"];

await mkdir(destination, { recursive: true });
await Promise.all(
  files.map((file) =>
    copyFile(path.resolve(repositoryDirectory, "results", file), path.resolve(destination, file)),
  ),
);
console.log(`Copied ${files.length} experiment result files to apps/dashboard/public/data.`);
