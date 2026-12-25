import type { createApp } from "../src/app";
import { contractFor } from "../src/contracts";

/** Every request the tests make goes through here, so an answer nobody wrote down fails. */
async function keepsContract(url: string, method: string, res: Response): Promise<Response> {
  const { pathname } = new URL(url, "https://accounts.example");
  const contract = contractFor(method, pathname);
  if (!contract) return res;
  const schema = contract.answers[res.status];
  const what = `${method} ${pathname} answered ${res.status}`;
  if (!schema) throw new Error(`${what}, which src/contracts.ts does not list.`);
  const checked = schema.safeParse(await res.clone().json());
  if (!checked.success) {
    throw new Error(`${what} with something src/contracts.ts does not describe: ${checked.error}`);
  }
  return res;
}

type App = ReturnType<typeof createApp>;
export function withContracts(app: App): App {
  const request = app.request.bind(app);
  app.request = async (input, init, ...rest) => {
    const res = await request(input, init, ...rest);
    const asked = input instanceof Request ? input : null;
    const method = init?.method ?? asked?.method ?? "GET";
    return keepsContract(asked?.url ?? String(input), method, res);
  };
  return app;
}
