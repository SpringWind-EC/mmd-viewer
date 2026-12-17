import type { MotionPlan } from "../engine/MotionPlan";
import type { MotionProgram, MotionSequence } from "../engine/MotionProgram";

export type PlanData = MotionPlan | MotionProgram | MotionSequence;
export type Account = { id: string; email: string; nickname: string; createdAt: string };
export type SavedPlan = {
  id: string;
  title: string;
  plan: PlanData;
  createdAt: string;
  updatedAt: string;
};

async function api<T>(path: string, options?: RequestInit): Promise<T> {
  if (typeof options?.body === "string" && new TextEncoder().encode(options.body).byteLength > 300_000)
    throw new Error("Request exceeds 300,000 UTF-8 bytes. Shorten the plan or start a new sequence.");
  const response = await fetch(`/api${path}`, {
    credentials: "same-origin",
    ...options,
    headers: options?.body ? { "Content-Type": "application/json", ...options.headers } : options?.headers,
  }).catch(() => { throw new Error("Cannot reach the API server. Check the connection or use Manual JSON."); });
  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => {
    throw new Error("The API server is unavailable or returned an invalid response.");
  });
  if (!response.ok) throw new Error(body.error ?? `Request failed (${response.status})`);
  return body as T;
}

export const accountApi = {
  me: () => api<{ user: Account | null }>("/auth/me"),
  register: (email: string, password: string) => api<{ user: Account }>("/auth/register", {
    method: "POST", body: JSON.stringify({ email, password }),
  }),
  login: (email: string, password: string) => api<{ user: Account }>("/auth/login", {
    method: "POST", body: JSON.stringify({ email, password }),
  }),
  logout: () => api<{ ok: boolean }>("/auth/logout", { method: "POST" }),
  updateProfile: (nickname: string) => api<{ user: Account }>("/auth/profile", {
    method: "PATCH", body: JSON.stringify({ nickname }),
  }),
};

export const planApi = {
  list: () => api<{ plans: SavedPlan[] }>("/plans"),
  create: (title: string, plan: PlanData) => api<{ plan: SavedPlan }>("/plans", {
    method: "POST", body: JSON.stringify({ title, plan }),
  }),
  update: (id: string, title: string, plan: PlanData) => api<{ plan: SavedPlan }>(`/plans/${id}`, {
    method: "PUT", body: JSON.stringify({ title, plan }),
  }),
  delete: (id: string) => api<void>(`/plans/${id}`, { method: "DELETE" }),
};

export async function generateText(kind: "motion", prompt: string): Promise<string> {
  const response = await api<{ text: string }>(`/generate/${kind}`, {
    method: "POST", body: JSON.stringify({ prompt }),
  });
  return response.text;
}

export async function generatePlan(prompt: string, prior?: ReturnType<typeof import("../engine/PlanChain").planContext>) {
  return api<{ plan: MotionProgram | MotionSequence; intent: import("../../server/src/choreography").Intent }>("/generate/plan", {
    method: "POST", body: JSON.stringify({ prompt, format: "choreography", prior }),
  });
}
