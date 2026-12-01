import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import type { Plugin } from "vite";

const root = path.dirname(fileURLToPath(import.meta.url));
const librarySource = path.resolve(root, "../../src") + path.sep;
const examplesTsconfig = path.resolve(root, "../src/content/docs/examples/tsconfig.json");

/**
 * Turns the `paths` of the examples tsconfig into Vite aliases, so the examples
 * run against the same library source they are typechecked against, without a build.
 */
function aliasesFromTsconfig(configPath: string) {
  const { config, error } = ts.readConfigFile(configPath, ts.sys.readFile);
  if (error) {
    throw new Error(ts.flattenDiagnosticMessageText(error.messageText, "\n"));
  }

  const paths: Record<string, string[]> = config.compilerOptions?.paths ?? {};
  return Object.entries(paths).map(([name, [target]]) => ({
    find: new RegExp(`^${name}$`),
    replacement: path.resolve(path.dirname(configPath), target),
  }));
}

/**
 * Wraps an example script as `export default async function run(console) { ... }`,
 * so the Run button can execute it any number of times and capture its output.
 * Imports and exported declarations, such as the example's `inputs`, stay at the top level,
 * so the Run button can read them before running the example.
 */
function wrapExample(source: string, fileName: string): string {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const topLevel: string[] = [];
  const body: string[] = [];

  for (const statement of file.statements) {
    // getFullStart() keeps the comments above the statement with it
    const text = source.slice(statement.getFullStart(), statement.getEnd());
    const exported = ts.canHaveModifiers(statement) && ts.getModifiers(statement)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
    if (ts.isImportDeclaration(statement) || exported) {
      topLevel.push(text);
    } else {
      body.push(text);
    }
  }

  return `${topLevel.join("")}\nexport default async function run(console) {${body.join("")}\n}\n`;
}

/**
 * Lets pages load `*.example.ts?run` as a runnable function, with `pkijs`
 * resolved to this repository's source instead of a published version.
 */
export default function runnableExamples(): Plugin {
  return {
    name: "runnable-examples",
    enforce: "pre",
    config() {
      return {
        resolve: { alias: aliasesFromTsconfig(examplesTsconfig) },
        // The library source and its dependencies live outside the website root.
        server: { fs: { allow: [path.resolve(root, "../..")] } },
      };
    },
    transform(code, id) {
      const [file, query] = id.split("?");
      if (query === "run" && file.endsWith(".example.ts")) {
        return { code: wrapExample(code, file), map: null };
      }
      // src/index.ts registers the default crypto engine when it runs. The published build is
      // one module, but the source is many, and `"sideEffects": false` in the root package.json
      // would let the bundler drop that registration.
      if (file.startsWith(librarySource)) {
        return { moduleSideEffects: true };
      }
      return null;
    },
  };
}
