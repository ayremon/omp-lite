// usage: bun check-install.ts <exe> <scratch-dir>
// Runs install.ps1 or install.sh against a fake release. Only for GitHub's machines: on Windows it changes the user's PATH.
import * as fs from "node:fs";
import * as path from "node:path";

const [source, scratch] = process.argv.slice(2);
if (!source || !scratch) throw new Error("usage: bun check-install.ts <exe> <scratch-dir>");
if (!process.env.GITHUB_ACTIONS) throw new Error("This test changes the user's PATH: run it only on GitHub Actions.");
const windows = process.platform === "win32";
const asset = `ol-${windows ? "windows" : process.platform}-${process.arch}${windows ? ".exe" : ""}`;
const script = windows ? "install.ps1" : "install.sh";
// The space checks the quoting of paths.
const home = path.resolve(scratch, "home folder");
const dir = windows ? path.join(home, "ol") : path.join(home, ".local", "bin");
const installed = path.join(dir, windows ? "ol.exe" : "ol");
fs.rmSync(scratch, { recursive: true, force: true });
fs.mkdirSync(home, { recursive: true });

const version = "1.2.3";
const size = fs.statSync(source).size;
const sha256 = new Bun.CryptoHasher("sha256").update(await Bun.file(source).bytes()).digest("hex");
let offered = sha256;
const server = Bun.serve({
	port: 0,
	hostname: "127.0.0.1",
	idleTimeout: 120,
	fetch(req) {
		// GitHub serves every release file with this type.
		const headers = { "content-type": "application/octet-stream" };
		const { pathname } = new URL(req.url);
		if (pathname === `/latest/download/${script}`) return new Response(Bun.file(path.join(import.meta.dir, script)), { headers });
		if (pathname === "/latest/download/manifest.json") return new Response(JSON.stringify({ version, files: { "ol-other": { size: 1, sha256: "1".repeat(64) }, [asset]: { size, sha256: offered } } }, null, 2), { headers });
		if (pathname === `/download/v${version}/${asset}`) return new Response(Bun.file(source), { headers });
		return new Response("not found", { status: 404 });
	},
});
const releases = `http://127.0.0.1:${server.port}`;

const env: Record<string, string> = {};
for (const [key, value] of Object.entries(process.env)) if (value !== undefined && !/^(BUN|NODE|PI_|OMP|PSModulePath$)/i.test(key)) env[key] = value;
Object.assign(env, { USERPROFILE: home, HOME: home, LOCALAPPDATA: home, SHELL: "/bin/bash", OMP_DAEMON_DIR: path.join(home, "daemon"), OL_RELEASES_URL: releases });

let failed = 0;
function report(pass: boolean, name: string, detail: string): void {
	if (!pass) failed++;
	console.log(pass ? `  ok   ${name}` : `  FAIL ${name}: ${detail}`);
}
async function run(...cmd: string[]): Promise<{ code: number; output: string }> {
	const proc = Bun.spawn(cmd, { env, cwd: home, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 120_000 });
	const [out, err, code] = await Promise.all([proc.stdout.text(), proc.stderr.text(), proc.exited]);
	return { code, output: (out + err).trim() };
}
/** Installs the way the README says. */
function install() {
	return windows
		? run("powershell", "-NoProfile", "-Command", `irm ${releases}/latest/download/install.ps1 | iex; ol --version`)
		: run("sh", "-c", `curl -fsSL ${releases}/latest/download/install.sh | sh`);
}
const intact = () => fs.existsSync(installed) && fs.statSync(installed).size === size;
const leftovers = () => fs.readdirSync(dir).filter(file => file !== path.basename(installed)).join(", ");

const first = await install();
report(first.code === 0 && intact() && leftovers() === "", "install", `exit code ${first.code}, left ${leftovers()}\n${first.output}`);
if (windows) report(/omp\/\d/.test(first.output), "ol works in the same terminal", first.output);
// A new terminal: nothing but the settings that the installer saved can provide the path.
const fresh = windows
	? await run("powershell", "-NoProfile", "-Command", "$env:Path = [Environment]::GetEnvironmentVariable('Path', 'User'); ol --version")
	: await run("bash", "-c", `. "$HOME/${process.platform === "darwin" ? ".bash_profile" : ".bashrc"}"; ol --version`);
report(fresh.code === 0 && /omp\/\d/.test(fresh.output), "ol works in a new terminal", fresh.output);

fs.mkdirSync(path.join(home, ".omp", "agent"), { recursive: true });
fs.writeFileSync(path.join(home, ".omp", "agent", "config.yml"), "setupVersion: 3\nupdate:\n  auto: false\nstartup:\n  checkUpdate: false\n");
const terminal = new Bun.Terminal({ cols: 120, rows: 40, data() {} });
const session = Bun.spawn([installed], { env: { ...env, TERM: "xterm-256color" }, cwd: home, terminal });
await Bun.sleep(8000);
const again = await install();
report(again.code === 0 && intact() && session.exitCode === null, "reinstall while ol is running", `exit code ${again.code}, session ${session.exitCode}\n${again.output}`);
session.kill();
await session.exited;
terminal.close();

offered = "0".repeat(64);
const before = fs.statSync(installed, { bigint: true }).ino;
const damaged = await install();
report(damaged.output.includes("checksum is wrong") && intact() && fs.statSync(installed, { bigint: true }).ino === before && !leftovers().includes("new"), "refuse a damaged download", `left ${leftovers()}\n${damaged.output}`);

offered = sha256;
env.OL_RELEASES_URL = "http://127.0.0.1:1";
const offline = windows
	? await run("powershell", "-NoProfile", "-Command", `irm ${releases}/latest/download/install.ps1 | iex; "after: $LASTEXITCODE"`)
	: await run("sh", "-c", `curl -fsSL ${releases}/latest/download/install.sh | sh; echo "after: $?"`);
report(offline.output.includes("Could not reach GitHub") && offline.output.includes("after: 1") && intact(), "explain a missing connection", offline.output);

if (!windows) {
	const lines = fs.readFileSync(path.join(home, process.platform === "darwin" ? ".bash_profile" : ".bashrc"), "utf8").match(/^export PATH=/gm)?.length;
	report(lines === 1, "PATH is added once", `${lines} lines`);
}
server.stop(true);
process.exit(failed === 0 ? 0 : 1);
