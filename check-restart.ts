// usage: bun check-restart.ts <exe> <scratch-dir>
// Opens a real session and checks its garbage collector settings, /restart, and exit.
// On Windows it also checks the memory of the parent process.
import * as fs from "node:fs";
import * as path from "node:path";

const [source, scratch] = process.argv.slice(2);
if (!source || !scratch) throw new Error("usage: bun check-restart.ts <exe> <scratch-dir>");
const MAX_PARENT_MB = 10;
const windows = process.platform === "win32";
const home = path.resolve(scratch, "home");
// A copy, so that no other omp-lite process is stopped at the end.
const exe = path.resolve(scratch, `omp-lite${windows ? ".exe" : ""}`);
fs.rmSync(scratch, { recursive: true, force: true });
fs.mkdirSync(path.join(home, ".omp", "agent"), { recursive: true });
fs.writeFileSync(path.join(home, ".omp", "agent", "config.yml"), "setupVersion: 3\nupdate:\n  auto: false\nstartup:\n  checkUpdate: false\n");
fs.copyFileSync(source, exe);

const env: Record<string, string> = {};
for (const [key, value] of Object.entries(process.env)) if (value !== undefined && !/^(BUN|NODE|PI_|OMP)/i.test(key)) env[key] = value;
Object.assign(env, {
	USERPROFILE: home,
	HOME: home,
	OMP_DAEMON_DIR: path.join(home, "daemon"),
	TERM: "xterm-256color",
	// JavaScriptCore prints its changed options whenever a process starts.
	BUN_JSC_dumpOptions: "1",
});

let failed = 0;
function report(pass: boolean, name: string, detail: string): void {
	if (!pass) failed++;
	console.log(`  ${pass ? "ok  " : "FAIL"} ${name}: ${detail}`);
}
let screen = "";
const terminal = new Bun.Terminal({ cols: 120, rows: 40, data(_terminal, data) { screen += Buffer.from(data).toString(); } });
const proc = Bun.spawn([exe], { cwd: home, env, terminal });
async function type(command: string): Promise<void> {
	terminal.write(command);
	await Bun.sleep(1000);
	terminal.write("\r");
}
/** How many processes have started with the settings. Only sessions may have them. */
function tunedStarts(): number {
	return Bun.stripANSI(screen).match(/smallHeapGrowthFactor=1\.1/g)?.length ?? 0;
}
async function waitForStart(count: number): Promise<boolean> {
	for (let i = 0; i < 60 && tunedStarts() < count; i++) await Bun.sleep(500);
	// Time to load, and for an unexpected extra start to show up.
	await Bun.sleep(10_000);
	return tunedStarts() === count && proc.exitCode === null;
}

report(await waitForStart(1), "session starts with the garbage collector settings", `${tunedStarts()} start(s)`);
for (const round of [1, 2]) {
	await type("/restart");
	report(await waitForStart(1 + round), `/restart #${round}`, `${tunedStarts()} start(s)`);
}

// Bun programs of another version exit when they do not know one of the settings.
await type("!echo inherited=$(env | grep -c BUN_JSC_small)");
await Bun.sleep(5000);
const inherited = Bun.stripANSI(screen).match(/inherited=(\d+)/)?.[1];
report(inherited === "0", "commands do not inherit the settings", `found ${inherited}`);

if (windows) {
	const script = `$m = Get-CimInstance Win32_PerfFormattedData_PerfProc_Process -Filter "IDProcess=${proc.pid}"; "$($m.WorkingSetPrivate / 1MB),$($m.PrivateBytes / 1MB)"`;
	const [parentMB = Number.NaN, committedMB = Number.NaN] = Bun.spawnSync(["powershell", "-NoProfile", "-Command", script], { env }).stdout.toString().trim().split(",").map(Number);
	report(parentMB < MAX_PARENT_MB, "parent stays small", `${parentMB.toFixed(1)} MB private, ${committedMB.toFixed(0)} MB committed`);
}

await type("/quit");
const code = await Promise.race([proc.exited, Bun.sleep(20_000)]);
report(code === 0, "/quit", `exit code ${code}`);
if (failed > 0) console.log(Bun.stripANSI(screen).slice(-3000));
proc.kill();
terminal.close();

// The background daemon outlives the session.
if (windows) Bun.spawnSync(["powershell", "-NoProfile", "-Command", `Get-Process omp-lite -ErrorAction SilentlyContinue | Where-Object Path -eq '${exe}' | Stop-Process -Force`], { env });
else Bun.spawnSync(["pkill", "-KILL", "-f", exe]);
process.exit(failed === 0 ? 0 : 1);
