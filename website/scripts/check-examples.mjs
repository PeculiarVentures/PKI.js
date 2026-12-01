// Runs every bundled example the way the Run button does, each in a fresh process like a fresh
// page, because modules loaded by one example can hide modules the bundler dropped from another.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const [, script, example] = process.argv;

if (example) {
  const lines = [];
  const mod = await import(pathToFileURL(example).href);
  await mod.default({ log: (...args) => lines.push(args.join(" ")) });
  console.log(`OK   ${path.basename(example)} (${lines.length} lines)`);
} else {
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist/_astro");
  const examples = fs.readdirSync(dir).filter((f) => /\.example\.[\w-]+\.js$/.test(f));
  if (examples.length === 0) throw new Error(`no bundled examples in ${dir}; run the build first`);

  let failed = 0;
  for (const file of examples) {
    try {
      process.stdout.write(execFileSync(process.execPath, [script, path.join(dir, file)], { encoding: "utf8", stdio: "pipe" }));
    } catch (error) {
      failed++;
      console.log(`FAIL ${file}\n${error.stderr}`);
    }
  }
  process.exit(failed ? 1 : 0);
}
