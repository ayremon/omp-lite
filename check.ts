// usage: bun check.ts <exe> <scratch-dir>
// Runs omp against a local scripted model and checks what its real tools return.
// Covers what `--smoke-test` misses in AOT builds: eval cells, secret hiding, rules, subagents.
import * as fs from "node:fs";
import * as path from "node:path";

const [exe, scratch] = process.argv.slice(2);
if (!exe || !scratch) throw new Error("usage: bun check.ts <exe> <scratch-dir>");
const home = path.resolve(scratch, "home");
const work = path.resolve(scratch, "work");
const agent = path.join(home, ".omp", "agent");
fs.rmSync(scratch, { recursive: true, force: true });
fs.mkdirSync(agent, { recursive: true });
fs.mkdirSync(work, { recursive: true });
fs.writeFileSync(path.join(work, "a.ts"), "export const alpha = 1;\nexport const beta = 2;\n");
fs.writeFileSync(path.join(work, "secret.txt"), "token is ZZTOP-4242-abcdefgh end\n");

const i = "Checking build";
interface Step {
	name: string;
	args: Record<string, unknown>;
	check(result: string): boolean;
}
const steps: Step[] = [
	{ name: "read", args: { path: "a.ts", i }, check: r => r.includes("alpha") },
	{ name: "grep", args: { pattern: "(?<=const )beta", path: ".", i }, check: r => r.includes("beta") },
	{ name: "bash", args: { command: "echo hello-$((40+2))", i }, check: r => r.includes("hello-42") },
	{ name: "read", args: { path: "secret.txt", i }, check: r => r.includes("token is") && !r.includes("ZZTOP-4242-abcdefgh") },
	{
		name: "write",
		args: { path: "tiny.ts", content: "function isEmpty(value: string): boolean {\n\treturn value.length === 0;\n}\nconsole.log(isEmpty(''));\n", i },
		check: () => fs.existsSync(path.join(work, "tiny.ts")),
	},
	{ name: "task", args: { i, context: "ctx", tasks: [{ name: "Probe", solutionSpace: "one fix", task: "SUBTASK-MARKER reply" }] }, check: r => r.includes("Probe") },
	{ name: "wait", args: { i }, check: r => r.includes("SUBRESULT") },
	{ name: "eval", args: { language: "js", code: "var kept = 40; return kept + 2" }, check: r => r.includes("42") },
	{ name: "eval", args: { language: "js", code: 'const r = await tool.read({ path: "a.ts" }); return JSON.stringify(r).includes("alpha") ? "TOOL" + kept : "bad"' }, check: r => r.includes("TOOL40") },
	// The cell writes the module it loads: AOT builds must still import code from disk.
	{ name: "eval", args: { language: "js", code: 'await Bun.write("mod.ts", "export const v: number = 7;"); return "MOD" + (await import("./mod.ts")).v' }, check: r => r.includes("MOD7") },
];

interface Body {
	messages: { role: string; content: unknown; tool_call_id?: string }[];
	tools?: { function: { name: string } }[];
}
let next = 0;
let last: Body | undefined;
const server = Bun.serve({
	port: 0,
	hostname: "127.0.0.1",
	idleTimeout: 120,
	async fetch(req) {
		if (!req.url.endsWith("/chat/completions")) return Response.json({ object: "list", data: [{ id: "mock-1", object: "model" }] });
		const body = (await req.json()) as Body;
		const tools = body.tools?.map(tool => tool.function.name) ?? [];
		const isSubagent = JSON.stringify(body.messages.filter(m => m.role === "user")).includes("SUBTASK-MARKER");
		let call: { id: string; name: string; args: unknown } | undefined;
		if (!isSubagent && tools.length > 3) {
			last = body;
			const step = steps[next];
			if (step) call = { id: `m_${next++}`, name: step.name, args: step.args };
		}
		const chunk = (delta: object, finish: string | null = null) =>
			`data: ${JSON.stringify({ id: "c", object: "chat.completion.chunk", created: 1, model: "mock-1", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
		let text = chunk({ role: "assistant", content: isSubagent ? "SUBRESULT" : call ? "ok " : "ALLDONE" });
		if (call) text += chunk({ tool_calls: [{ index: 0, id: call.id, type: "function", function: { name: call.name, arguments: JSON.stringify(call.args) } }] });
		return new Response(`${text}${chunk({}, call ? "tool_calls" : "stop")}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
	},
});
fs.writeFileSync(path.join(agent, "config.yml"), "setupVersion: 3\nupdate:\n  auto: false\nsecrets:\n  enabled: true\nmodelRoles:\n  default: mock/mock-1\n  smol: mock/mock-1\n  task: mock/mock-1\n");
fs.writeFileSync(path.join(agent, "secrets.yml"), '- type: regex\n  content: "ZZTOP-\\\\d{4}-[a-z]+"\n');
fs.writeFileSync(
	path.join(agent, "models.yml"),
	`providers:\n  mock:\n    baseUrl: http://127.0.0.1:${server.port}/v1\n    apiKey: x\n    api: openai-completions\n    type: vllm\n    models:\n      - id: mock-1\n        name: Mock\n        reasoning: false\n        input: [text]\n        contextWindow: 1000000\n        maxTokens: 8192\n        cost: {input: 0, output: 0, cacheRead: 0, cacheWrite: 0}\n`,
);

// The user's own omp/Bun variables would redirect the profile or inject a preload.
const env: Record<string, string> = {};
for (const [key, value] of Object.entries(process.env)) if (value !== undefined && !/^(BUN|NODE|PI_|OMP)/i.test(key)) env[key] = value;
const omp = Bun.spawn([path.resolve(exe), "-p", "--yolo", "Run the scripted checks"], {
	cwd: work,
	env: { ...env, USERPROFILE: home, HOME: home, OMP_DAEMON_DIR: path.join(home, "daemon") },
	stdin: "ignore",
	stdout: "pipe",
	stderr: "pipe",
	timeout: 180_000,
});
const [out, err, code] = await Promise.all([omp.stdout.text(), omp.stderr.text(), omp.exited]);

let failed = 0;
function report(pass: boolean, name: string, detail: string): void {
	if (!pass) failed++;
	console.log(pass ? `  ok   ${name}` : `  FAIL ${name}: ${detail.slice(0, 500)}`);
}
for (const [index, step] of steps.entries()) {
	const message = last?.messages.find(m => m.role === "tool" && m.tool_call_id === `m_${index}`);
	const result = typeof message?.content === "string" ? message.content : JSON.stringify(message?.content ?? "");
	report(message !== undefined && step.check(result), `${step.name} #${index + 1}`, message ? result : "no result");
}
report(JSON.stringify(last?.messages ?? []).includes("ts-no-tiny-functions"), "rule injection", "rule text never reached the model");
report(code === 0 && out.includes("ALLDONE"), "session end", `exit ${code} ${err.trim().slice(-400)}`);
server.stop(true);
process.exit(failed === 0 ? 0 : 1);
