// usage: bun check-update.ts <exe> <scratch-dir>
// Runs `omp-lite update` against fake releases. It must replace only itself, never the official omp on PATH.
import * as fs from "node:fs";
import * as path from "node:path";

const [source, scratch] = process.argv.slice(2);
if (!source || !scratch) throw new Error("usage: bun check-update.ts <exe> <scratch-dir>");
const suffix = process.platform === "win32" ? ".exe" : "";
const asset = `omp-lite-${process.platform === "win32" ? "windows" : process.platform}-${process.arch}${suffix}`;
const bin = path.resolve(scratch, "bin");
const home = path.resolve(scratch, "home");
const official = path.join(bin, `omp${suffix}`);
const lite = path.join(bin, `omp-lite${suffix}`);
fs.rmSync(scratch, { recursive: true, force: true });
fs.mkdirSync(bin, { recursive: true });
fs.mkdirSync(path.join(home, ".omp", "agent"), { recursive: true });
fs.writeFileSync(path.join(home, ".omp", "agent", "config.yml"), "setupVersion: 3\nupdate:\n  auto: false\n");
fs.copyFileSync(source, lite);
fs.writeFileSync(official, "official omp", { mode: 0o755 });

const env: Record<string, string> = {};
for (const [key, value] of Object.entries(process.env)) if (value !== undefined && !/^(BUN|NODE|PI_|OMP)/i.test(key)) env[key] = value;
const pathKey = Object.keys(env).find(key => key.toUpperCase() === "PATH") ?? "PATH";
env[pathKey] = `${bin}${path.delimiter}${env[pathKey]}`;
Object.assign(env, { USERPROFILE: home, HOME: home, OMP_DAEMON_DIR: path.join(home, "daemon") });

const size = fs.statSync(source).size;
const sha256 = new Bun.CryptoHasher("sha256").update(await Bun.file(source).bytes()).digest("hex");
const current = Bun.spawnSync([lite, "--version"], { env }).stdout.toString().trim().replace("omp/", "");
const offer = { version: current, sha256 };
let downloads = 0;
const server = Bun.serve({
	port: 0,
	hostname: "127.0.0.1",
	idleTimeout: 120,
	fetch(req) {
		const { pathname } = new URL(req.url);
		if (pathname === "/latest/download/manifest.json") {
			return Response.json({ version: offer.version, files: { [asset]: { size, sha256: offer.sha256 } } });
		}
		if (pathname !== `/download/v${offer.version}/${asset}`) return new Response("not found", { status: 404 });
		downloads++;
		return new Response(Bun.file(source));
	},
});
env.OMP_LITE_RELEASES_URL = `http://127.0.0.1:${server.port}`;

let failed = 0;
/** Runs `omp-lite update` and checks its output, its exit code, and that both executables are as expected. */
async function update(name: string, args: string[], expected: { text: string; ok: boolean; downloads: number }): Promise<void> {
	downloads = 0;
	const before = fs.statSync(lite, { bigint: true }).ino;
	const proc = Bun.spawn([lite, "update", ...args], { env, cwd: home, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 120_000 });
	const [out, err, code] = await Promise.all([proc.stdout.text(), proc.stderr.text(), proc.exited]);
	const output = Bun.stripANSI(out + err);
	const installed = expected.ok && expected.downloads > 0;
	const problems = [
		!output.includes(expected.text) && `output lacks "${expected.text}"`,
		(code === 0) !== expected.ok && `exit code ${code}`,
		downloads !== expected.downloads && `${downloads} downloads`,
		fs.readFileSync(official, "latin1") !== "official omp" && "THE OFFICIAL OMP WAS REPLACED",
		fs.statSync(lite).size !== size && "omp-lite is damaged",
		(fs.statSync(lite, { bigint: true }).ino !== before) !== installed && `omp-lite was ${installed ? "not " : ""}replaced`,
		fs.readdirSync(bin).some(file => file.endsWith(".new")) && "a partial download was left behind",
	].filter(Boolean);
	if (problems.length > 0) failed++;
	console.log(problems.length === 0 ? `  ok   ${name}` : `  FAIL ${name}: ${problems.join(", ")}\n${output.slice(-800)}`);
}

await update("already up to date", [], { text: "Already up to date", ok: true, downloads: 0 });
await update("install", ["--force"], { text: `Updated to ${current}`, ok: true, downloads: 1 });
await update("no canary channel", ["--check", "--canary"], { text: "no canary channel", ok: false, downloads: 0 });
offer.version = "99.0.0";
await update("new version found", ["--check"], { text: "New version available: 99.0.0", ok: true, downloads: 0 });
await update("roll back a wrong build", [], { text: "restored previous", ok: false, downloads: 1 });
offer.sha256 = "0".repeat(64);
await update("refuse a corrupt download", [], { text: "digest mismatch", ok: false, downloads: 1 });

// Sharing this folder would make each build report the other one's updates as its own.
const separate = fs.existsSync(path.join(home, ".omp", "update-lite")) && !fs.existsSync(path.join(home, ".omp", "update"));
if (!separate) failed++;
console.log(separate ? "  ok   separate update state" : "  FAIL separate update state: omp's update folder was used");

let screen = "";
const terminal = new Bun.Terminal({ cols: 120, rows: 40, data(_terminal, data) { screen += Buffer.from(data).toString(); } });
const session = Bun.spawn([lite], { env: { ...env, TERM: "xterm-256color" }, cwd: home, terminal });
const deadline = Date.now() + 60_000;
while (!Bun.stripANSI(screen).includes("omp-lite update") && Date.now() < deadline) await Bun.sleep(250);
const noticed = Bun.stripANSI(screen).includes("omp-lite update");
if (!noticed) failed++;
console.log(noticed ? "  ok   startup notice" : `  FAIL startup notice: ${Bun.stripANSI(screen).slice(-800)}`);
session.kill();
await session.exited;
terminal.close();
server.stop(true);
process.exit(failed === 0 ? 0 : 1);
