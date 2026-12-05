import type {
  AppDetailResponse,
  FocusResponse,
  MeResponse,
  OverviewResponse,
  Sources,
} from "../../worker/types";

export type { AppDetailResponse, FocusResponse, MeResponse, OverviewResponse, Sources };

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
  ) {
    super(code);
  }
}

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(path, {
    credentials: "same-origin",
    signal,
    headers: { accept: "application/json" },
  });
  if (!res.ok) {
    let code = "server_error";
    try {
      code = ((await res.json()) as { error?: string }).error ?? code;
    } catch {
      /* not JSON */
    }
    throw new ApiError(res.status, code);
  }
  return (await res.json()) as T;
}

export const api = {
  me: (signal?: AbortSignal) => get<MeResponse>("/api/me", signal),
  overview: (range: number, refresh = false, signal?: AbortSignal) =>
    get<OverviewResponse>(
      `/api/data/overview?range=${range}${refresh ? "&refresh=1" : ""}`,
      signal,
    ),
  app: (id: string, range: number, refresh = false, signal?: AbortSignal) =>
    get<AppDetailResponse>(
      `/api/data/apps/${encodeURIComponent(id)}?range=${range}${refresh ? "&refresh=1" : ""}`,
      signal,
    ),
  focus: (id: string, range: number, kind: "page" | "event", key: string, signal?: AbortSignal) =>
    get<FocusResponse>(
      `/api/data/apps/${encodeURIComponent(id)}/focus?range=${range}&kind=${kind}&key=${encodeURIComponent(key)}`,
      signal,
    ),
};
