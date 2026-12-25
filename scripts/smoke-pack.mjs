#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const tempRoot = mkdtempSync(join(tmpdir(), "module-script-html-smoke-"));

function run(command, args, options) {
  return execFileSync(command, args, {
    encoding: "utf8",
    stdio: "inherit",
    ...options,
  });
}

function fail(message) {
  throw new Error(message);
}

try {
  const packageJsonPath = join(repoRoot, "package.json");
  const pkg = JSON.parse(readFileSync(packageJsonPath, "utf8"));

  if (typeof pkg.name !== "string" || !pkg.name) {
    fail("package.json is missing a name");
  }
  if (typeof pkg.version !== "string" || !pkg.version) {
    fail("package.json is missing a version");
  }
  if (!pkg.exports || typeof pkg.exports !== "object") {
    fail("package.json is missing exports");
  }

  const exportEntries = Object.entries(pkg.exports);
  if (exportEntries.length === 0) {
    fail("package.json exports is empty");
  }

  const packDir = join(tempRoot, "pack");
  const consumerDir = join(tempRoot, "consumer");
  mkdirSync(packDir, { recursive: true });
  mkdirSync(consumerDir, { recursive: true });

  console.log(`=== packing ${pkg.name}@${pkg.version} ===`);
  run(npmCmd, ["pack", "--pack-destination", packDir, "--silent"], {
    cwd: repoRoot,
    shell: process.platform === "win32",
  });

  const tarballName = readdirSync(packDir).find((file) => file.endsWith(".tgz"));
  if (!tarballName) {
    fail(`npm pack did not produce a .tgz in ${packDir}`);
  }
  const tarballPath = join(packDir, tarballName);
  console.log(`tarball: ${tarballPath}`);

  console.log("=== creating consumer project ===");
  writeFileSync(
    join(consumerDir, "package.json"),
    JSON.stringify({ name: "smoke-consumer", private: true, type: "module" }, null, 2) + "\n",
    "utf8",
  );

  console.log("=== installing tarball ===");
  run(npmCmd, ["install", "--no-audit", "--no-fund", "--silent", tarballPath], {
    cwd: consumerDir,
    shell: process.platform === "win32",
  });

  console.log("=== verifying published type declarations ===");
  const installedPkgRoot = join(consumerDir, "node_modules", ...pkg.name.split("/"));
  for (const [subpath, target] of exportEntries) {
    if (!target || typeof target !== "object") {
      fail(`export ${subpath} is not an object`);
    }
    const typesPath = target.types;
    if (typeof typesPath !== "string" || !typesPath) {
      fail(`export ${subpath} is missing a types entry`);
    }
    const resolvedTypes = join(installedPkgRoot, typesPath.replace(/^\.\//, ""));
    if (!existsSync(resolvedTypes)) {
      fail(`missing published type declaration for ${subpath}: ${resolvedTypes}`);
    }
    console.log(`  [ok] ${subpath} -> ${typesPath}`);
  }

  console.log("=== verifying ESM runtime imports ===");
  const verifyMjsPath = join(consumerDir, "verify.mjs");
  const verifyMjs = `import defaultInstall, {
  installModuleScriptHtml,
  isModuleScriptHtml,
  readDeployTransition,
} from "module-script-html";
import "module-script-html/install";

const checks = [
  ["default export", typeof defaultInstall === "function"],
  ["installModuleScriptHtml", typeof installModuleScriptHtml === "function"],
  ["isModuleScriptHtml", typeof isModuleScriptHtml === "function"],
  ["readDeployTransition", typeof readDeployTransition === "function"],
  ["isModuleScriptHtml(new Error(\\"x\\")) === false", isModuleScriptHtml(new Error("x")) === false],
  ["readDeployTransition() === null", readDeployTransition() === null],
];

const failed = checks.filter(([, ok]) => !ok).map(([name]) => name);
if (failed.length > 0) {
  console.error("Runtime verification failed:", failed.join(", "));
  process.exit(1);
}

console.log("runtime verification passed");
`;
  writeFileSync(verifyMjsPath, verifyMjs, "utf8");
  run(process.execPath, [verifyMjsPath], { cwd: consumerDir });

  console.log("=== verifying TypeScript types ===");
  const verifyTsPath = join(consumerDir, "verify-types.ts");
  const verifyTs = `import defaultInstall, {
  installModuleScriptHtml,
  isModuleScriptHtml,
  readDeployTransition,
} from "module-script-html";
import type { DeployTransition, InstallOptions } from "module-script-html";
import "module-script-html/install";

const installFn: typeof installModuleScriptHtml = defaultInstall;
const options: InstallOptions = { storageKey: "smoke" };
const cleanup: () => void = installFn(options);
const detected: boolean = isModuleScriptHtml(new Error("x"));
const transition: DeployTransition | null = readDeployTransition("smoke");
const sameTransition: DeployTransition | null = readDeployTransition();

void cleanup;
void detected;
void transition;
void sameTransition;
`;
  writeFileSync(verifyTsPath, verifyTs, "utf8");

  const tscJs = join(repoRoot, "node_modules", "typescript", "bin", "tsc");
  if (!existsSync(tscJs)) {
    fail(`local TypeScript compiler not found at ${tscJs}`);
  }

  run(process.execPath, [
    tscJs,
    "--noEmit",
    "--module",
    "nodenext",
    "--moduleResolution",
    "nodenext",
    "--target",
    "es2022",
    "--strict",
    verifyTsPath,
  ], { cwd: consumerDir });

  console.log("=== smoke pack passed ===");
} finally {
  rmSync(tempRoot, { recursive: true, force: true });
}
