// usage: bun check-restart.ts <exe> <scratch-dir>   (Windows only)
// Opens a real session and checks its parent process: memory, garbage collector settings, /restart, and exit.
import * as fs from "node:fs";
import * as path from "node:path";

const [source, scratch] = process.argv.slice(2);
if (!source || !scratch) throw new Error("usage: bun check-restart.ts <exe> <scratch-dir>");
const MAX_PARENT_MB = 10;
const home = path.resolve(scratch, "home");
// A copy, so that no other omp-lite process is counted.
const exe = path.resolve(scratch, "omp-lite.exe");
fs.rmSync(scratch, { recursive: true, force: true });
fs.mkdirSync(path.join(home, ".omp", "agent"), { recursive: true });
fs.writeFileSync(path.join(home, ".omp", "agent", "config.yml"), "setupVersion: 3\nupdate:\n  auto: false\nstartup:\n  checkUpdate: false\n");
fs.copyFileSync(source, exe);

const env: Record<string, string> = {};
for (const [key, value] of Object.entries(process.env)) if (value !== undefined && !/^(BUN|NODE|PI_|OMP)/i.test(key)) env[key] = value;
Object.assign(env, { USERPROFILE: home, HOME: home, OMP_DAEMON_DIR: path.join(home, "daemon"), TERM: "xterm-256color" });

/** The session process started by `parent`, and the parent's private memory. */
function inspect(parent: number): { session: number | undefined; parentMB: number; committedMB: number } {
	const script = `$s = Get-CimInstance Win32_Process -Filter "ParentProcessId=${parent}" | Where-Object CommandLine -match '__omp_supervised'; $m = Get-CimInstance Win32_PerfFormattedData_PerfProc_Process -Filter "IDProcess=${parent}"; "$($s.ProcessId),$($m.WorkingSetPrivate / 1MB),$($m.PrivateBytes / 1MB)"`;
	const [session, parentMB, committedMB] = Bun.spawnSync(["powershell", "-NoProfile", "-Command", script], { env }).stdout.toString().trim().split(",").map(Number);
	return { session: session || undefined, parentMB: parentMB ?? Number.NaN, committedMB: committedMB ?? Number.NaN };
}
let failed = 0;
function report(pass: boolean, name: string, detail: string): void {
	if (!pass) failed++;
	console.log(`  ${pass ? "ok  " : "FAIL"} ${name}: ${detail}`);
}
function open(extra: Record<string, string> = {}) {
	const state = { screen: "" };
	const terminal = new Bun.Terminal({ cols: 120, rows: 40, data(_terminal, data) { state.screen += Buffer.from(data).toString(); } });
	return { state, terminal, proc: Bun.spawn([exe], { cwd: home, env: { ...env, ...extra }, terminal }) };
}
async function type(terminal: Bun.Terminal, command: string): Promise<void> {
	terminal.write(command);
	await Bun.sleep(1000);
	terminal.write("\r");
}

const { proc, terminal, state } = open();
await Bun.sleep(12_000);
let now = inspect(proc.pid);
report(now.session !== undefined, "session starts under a parent", `session ${now.session}`);
for (const round of [1, 2]) {
	const before = now.session;
	await type(terminal, "/restart");
	for (let i = 0; i < 20 && (now.session === before || now.session === undefined); i++) {
		await Bun.sleep(1000);
		now = inspect(proc.pid);
	}
	report(now.session !== undefined && now.session !== before && proc.exitCode === null, `/restart #${round}`, `session ${before} -> ${now.session}`);
	await Bun.sleep(8000);
}
now = inspect(proc.pid);
report(now.parentMB < MAX_PARENT_MB, "parent stays small", `${now.parentMB.toFixed(1)} MB private, ${now.committedMB.toFixed(0)} MB committed`);
await type(terminal, "/quit");
const code = await Promise.race([proc.exited, Bun.sleep(20_000)]);
report(code === 0, "/quit", `exit code ${code}`);
if (code !== 0) console.log(Bun.stripANSI(state.screen).slice(-600));
proc.kill();
terminal.close();

// JavaScriptCore prints its changed options at startup: only the session may have them.
const dump = open({ BUN_JSC_dumpOptions: "1" });
await Bun.sleep(10_000);
const settings = Bun.stripANSI(dump.state.screen).match(/smallHeapGrowthFactor=1\.1/g)?.length ?? 0;
report(settings === 1, "garbage collector settings", `found in ${settings} process(es)`);
dump.proc.kill();
await dump.proc.exited;
dump.terminal.close();

Bun.spawnSync(["powershell", "-NoProfile", "-Command", `Get-Process omp-lite -ErrorAction SilentlyContinue | Where-Object Path -eq '${exe}' | Stop-Process -Force`], { env });
process.exit(failed === 0 ? 0 : 1);
