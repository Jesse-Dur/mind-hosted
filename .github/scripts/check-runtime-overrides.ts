import { execFileSync } from "node:child_process"
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

type Packages = Record<string, [string, ...unknown[]]>

export function checkOverride(name: string, pin: string, packages: Packages) {
  if (!/^\d+\.\d+\.\d+$/.test(pin)) throw new Error(`Use an exact stable version for the ${name} override`)
  const prefix = `${name}@`
  const upstream = Object.values(packages)
    .map(([resolution]) => resolution)
    .filter(resolution => resolution.startsWith(prefix))
    .map(resolution => resolution.slice(prefix.length))

  const newer = upstream.find(version => Bun.semver.order(version, pin) > 0)
  if (newer) throw new Error(`The ${name}@${pin} override would downgrade ${name}@${newer}`)
  if (upstream.every(version => Bun.semver.order(version, pin) === 0)) {
    throw new Error(`Remove the unnecessary ${name}@${pin} override and regenerate runtime/bun.lock`)
  }
}

if (import.meta.main) {
  const runtime = path.resolve(import.meta.dir, "../../runtime")
  const manifest = JSON.parse(readFileSync(path.join(runtime, "package.json"), "utf8"))
  const overrides: Record<string, string> = manifest.overrides ?? {}
  for (const [name, pin] of Object.entries(overrides)) {
    // Let Bun resolve this one dependency normally, preserving the other locked versions.
    const cwd = mkdtempSync(path.join(tmpdir(), "mind-overrides-"))
    try {
      const remaining = { ...overrides }
      delete remaining[name]
      writeFileSync(path.join(cwd, "package.json"), JSON.stringify({ ...manifest, overrides: remaining }))
      copyFileSync(path.join(runtime, "bun.lock"), path.join(cwd, "bun.lock"))
      execFileSync(process.execPath, ["install", "--lockfile-only", "--ignore-scripts"], { cwd, stdio: "inherit" })
      const lock = Bun.JSONC.parse(readFileSync(path.join(cwd, "bun.lock"), "utf8")) as { packages: Packages }
      checkOverride(name, pin, lock.packages)
    } finally {
      rmSync(cwd, { recursive: true, force: true })
    }
  }
}
