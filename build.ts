#!/usr/bin/env bun
// Builds omp-lite for this computer, tests it, and writes it to dist/.
// usage: bun build.ts [omp version]   (default: the latest release)
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { $ } from "bun";

const { platform, arch } = process;
const exeSuffix = platform === "win32" ? ".exe" : "";
const asset = `omp-lite-${platform === "win32" ? "windows" : platform}-${arch}${exeSuffix}`;
const root = import.meta.dir;
// The real path: on Windows, TEMP can be a short 8.3 path.
const work = path.join(fs.realpathSync.native(os.tmpdir()), "omp-lite-build");
const src = path.join(work, "src");
const built = path.join(work, `omp-lite${exeSuffix}`);

let version = process.argv[2];
if (!version) {
	const latest = await fetch("https://github.com/can1357/oh-my-pi/releases/latest", { redirect: "manual" });
	version = latest.headers.get("location")?.match(/\/v([^/]+)$/)?.[1];
}
if (!version || !/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Unrecognized omp version: ${version}`);
const patches = [...new Bun.Glob("omp-lite-*.patch").scanSync({ cwd: root, absolute: true })];
if (patches.length !== 1) throw new Error(`Expected one omp-lite-*.patch file, found ${patches.length}`);

// An omp shell injects a Bun preload that compiled executables reject.
delete process.env.BUN_OPTIONS;
// omp's build scripts start "bun" by name.
process.env.PATH = `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH}`;

console.log(`== Downloading omp ${version}`);
fs.rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 1000 });
fs.mkdirSync(work, { recursive: true });
await $`git -c core.longpaths=true -c core.autocrlf=false -c advice.detachedHead=false clone --quiet --depth 1 -b v${version} https://github.com/can1357/oh-my-pi.git ${src}`;
await $`git apply ${patches[0]}`.cwd(src);
const addon = `pi-natives-${platform}-${arch}`;
const tarball = await fetch(`https://registry.npmjs.org/@oh-my-pi/${addon}/-/${addon}-${version}.tgz`);
if (!tarball.ok) throw new Error(`The native addon of omp ${version} answered ${tarball.status}`);
await Bun.write(path.join(work, "native.tgz"), tarball);
await $`tar -xzf native.tgz`.cwd(work);
const addonFile = `pi_natives.${platform}-${arch}.node`;
fs.copyFileSync(path.join(work, "package", addonFile), path.join(src, "packages", "natives", "native", addonFile));

console.log(`== Compiling with Bun ${Bun.version}`);
await $`bun install --frozen-lockfile`.cwd(src).quiet();
await $`bun run gen:stats`.cwd(src).quiet();
await $`bun scripts/build-lowmem.ts ${built}`.cwd(path.join(src, "packages", "coding-agent"));

if (platform === "darwin") {
	// Ad hoc, as there is no Apple certificate, with the entitlements of omp's own release.
	await $`codesign --force --sign - --entitlements ${path.join(src, "scripts", "macos-entitlements.plist")} ${built}`;
	await $`codesign --verify --strict ${built}`;
}

console.log("== Testing");
const home = path.join(work, "home");
fs.mkdirSync(home);
const profile = { ...process.env, USERPROFILE: home, HOME: home };
const reported = (await $`${built} --version`.env(profile).text()).trim();
if (reported !== `omp/${version}`) throw new Error(`The executable reports "${reported}" instead of omp/${version}`);
await $`${built} --smoke-test`.env(profile);
if (platform === "win32") {
	// Task Manager shows this as the process name; without it the executable appears as Bun.
	const name = (await $`powershell -NoProfile -Command ${`(Get-Item '${built}').VersionInfo.FileDescription`}`.text()).trim();
	if (name !== "omp-lite") throw new Error(`The executable is named "${name}" instead of omp-lite`);
}
await $`bun ${path.join(root, "check.ts")} ${built} ${path.join(work, "check")}`;
await $`bun ${path.join(root, "check-update.ts")} ${built} ${path.join(work, "check-update")}`;
await $`bun ${path.join(root, "check-restart.ts")} ${built} ${path.join(work, "check-restart")}`;

fs.mkdirSync(path.join(root, "dist"), { recursive: true });
fs.copyFileSync(built, path.join(root, "dist", asset));
console.log(`== Done: dist/${asset}`);
