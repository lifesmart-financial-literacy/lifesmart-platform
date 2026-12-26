import { spawn } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const SCRIPT = fileURLToPath(new URL("../scripts/mcp-stdio.mjs", import.meta.url));

/** Runs the script with these lines typed in, and gives back all it printed. */
function run(lines: string[], env: Record<string, string>) {
  return new Promise<{ code: number | null; out: string; err: string }>((resolve) => {
    const child = spawn(process.execPath, [SCRIPT], { env: { ...process.env, ...env } });
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk) => (out += chunk));
    child.stderr.on("data", (chunk) => (err += chunk));
    child.on("close", (code) => resolve({ code, out, err }));
    child.stdin.on("error", () => {});
    child.stdin.end(lines.map((line) => `${line}\n`).join(""));
  });
}

it("passes messages on in order, with the token, and never prints it", async () => {
  const seen: { url?: string; auth?: string; body: string }[] = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      seen.push({ url: req.url, auth: req.headers.authorization, body });
      const { id, method } = JSON.parse(body) as { id?: number; method: string };
      if (id === undefined) return res.writeHead(202).end();
      if (method === "slow") {
        res.writeHead(429, { "retry-after": "7" });
        return res.end('{"error":"rate_limited","message":"Too many calls."}');
      }
      res.end(JSON.stringify({ jsonrpc: "2.0", id, result: {} }));
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  const result = await run(
    [
      '{"jsonrpc":"2.0","id":1,"method":"initialize"}',
      '{"jsonrpc":"2.0","method":"notifications/initialized"}',
      "",
      '{"jsonrpc":"2.0","id":2,"method":"slow"}',
      "not json",
      '{"jsonrpc":"2.0","id":3,"method":"tools/list"}',
    ],
    {
      LIFESMART_ACCOUNTS_TOKEN: "lsmcp_example",
      LIFESMART_ACCOUNTS_URL: `http://127.0.0.1:${port}`,
      LIFESMART_ACCOUNTS_TOOLS: "orgs",
    },
  );
  server.close();
  const answers = result.out
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as { id: number; error?: { message: string } });
  expect(answers.map((a) => a.id)).toEqual([1, 2, 3]);
  expect(answers[1]!.error!.message).toContain("7 seconds");
  expect(seen).toHaveLength(4);
  expect(seen[0]).toMatchObject({ url: "/api/mcp?tools=orgs", auth: "Bearer lsmcp_example" });
  expect(result.out + result.err).not.toContain("lsmcp_example");
});

it("says what is missing, and will not send a token in the clear", async () => {
  expect((await run([], { LIFESMART_ACCOUNTS_TOKEN: "" })).err).toContain("Set LIFESMART_ACC");
  const open = { LIFESMART_ACCOUNTS_TOKEN: "x", LIFESMART_ACCOUNTS_URL: "http://example.com" };
  expect(await run([], open)).toMatchObject({ code: 1, out: "" });
});
