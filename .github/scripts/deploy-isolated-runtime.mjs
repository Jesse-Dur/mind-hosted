import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { installRuntimePackages, replaceSymlink, runtimeVersions, waitForBackend } from "./deploy-runtime.mjs";

const commitPattern = /^[a-f0-9]{40}$/;

export async function deployIsolatedRuntime({
  source = process.cwd(),
  commit,
  base = "/srv/mind",
  prepareOnly = false,
  run = (command, args, options = {}) => execFileSync(command, args, { stdio: "inherit", ...options }),
  healthy = waitForBackend,
} = {}) {
  if (!commitPattern.test(commit)) throw new Error("Expected a full deployment commit SHA");
  const releases = path.join(base, "releases");
  const release = path.join(releases, commit);
  const current = path.join(base, "current");
  const previous = path.join(base, "previous");
  const active = prepareOnly ? null : fs.readlinkSync(current);
  if (active && (!commitPattern.test(path.basename(active)) || path.dirname(active) !== releases)) {
    throw new Error("Current release must point to a commit under the managed release directory");
  }
  if (active) {
    run("git", ["-C", path.join(base, "repository"), "merge-base", "--is-ancestor", path.basename(active), commit]);
  }

  const ready = path.join(release, ".mind-release");
  if (!fs.existsSync(ready)) {
    const runtime = path.join(source, "runtime");
    const manifest = JSON.parse(fs.readFileSync(path.join(runtime, "package.json"), "utf8"));
    const bun = installRuntimePackages(runtime, runtimeVersions(manifest), run);
    run(bun, ["install", "--frozen-lockfile"], { cwd: source });
    fs.writeFileSync(path.join(source, ".mind-release"), commit);
    fs.renameSync(source, release);
  }
  if (fs.readFileSync(ready, "utf8") !== commit) throw new Error("The staged release marker does not match the commit");
  if (prepareOnly) return release;

  const restart = () => run("sudo", ["-n", "/usr/bin/systemctl", "restart", "mind-backend.service"]);
  replaceSymlink(current, release);
  try {
    restart();
    await healthy();
  } catch (error) {
    try {
      replaceSymlink(current, active);
      restart();
      await healthy();
    } catch (recoveryError) {
      throw new AggregateError([error, recoveryError], "Deployment and recovery both failed");
    }
    throw new Error("Deployment failed; previous application and runtime restored", { cause: error });
  }

  if (active !== release) replaceSymlink(previous, active);
  const retained = fs.existsSync(previous) ? fs.readlinkSync(previous) : null;
  for (const entry of fs.readdirSync(releases)) {
    if (!commitPattern.test(entry)) continue;
    const candidate = path.join(releases, entry);
    if (candidate !== release && candidate !== retained) fs.rmSync(candidate, { recursive: true, force: true });
  }
  return release;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  deployIsolatedRuntime({ commit: process.argv[2], prepareOnly: process.argv[3] === "--prepare-only" })
    .then((release) => console.log(`Application release ready at ${release}`))
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}
