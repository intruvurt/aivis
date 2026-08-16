import axios from "axios";
import { API_URL } from "../config.js";

const BASE = `${API_URL.replace(/\/+$/, "")}/api/aiaudit`;

export function runAiAudit({
  prompts,
  blueprint,
}: {
  prompts: unknown[];
  blueprint: unknown;
}) {
  if (!Array.isArray(prompts) || !blueprint)
    throw new Error("Prompts and build spec required");
  return axios.post(BASE + "/run", { prompts, blueprint }).then(r => r.data);
}

export function fetchAuditRun(auditId: string) {
  if (!auditId) throw new Error("auditId required");
  return axios.get(`${BASE}/result/${auditId}`).then(r => r.data);
}

export function fetchAvailableBuildSpecs() {
  return axios.get(BASE + "/buildspecs").then(r => r.data);
}
