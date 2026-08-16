import axios from "axios";
import { API_URL } from "../config.js";
import { useAuthStore } from "../stores/authStore.js";

/**
 * Base URL strategy:
 * - If VITE_API_URL is set, use it (recommended for prod)
 * - Otherwise default to "/api" so dev proxy can handle it (Vite/React proxy)
 *
 * Examples:
 *   VITE_API_URL="http://localhost:8787/api"
 *   VITE_API_URL="https://api.aivis.biz"
 */
const API_BASE = `${API_URL.replace(/\/+$/, "")}/api`;

const http = axios.create({
  baseURL: API_BASE,
  withCredentials: true, // keep if you use cookies/sessions; safe to leave on
  timeout: 60_000,
});

// Attach auth token from authStore (sessionStorage-backed) to every request
http.interceptors.request.use((config) => {
  const token = useAuthStore.getState().token || sessionStorage.getItem("token");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

function normalizeError(err: unknown) {
  // Consistent error shape for UI
  const e = err as {
    response?: { data?: { error?: string; message?: string }; status?: number };
    message?: string;
  };
  const message =
    e?.response?.data?.error ||
    e?.response?.data?.message ||
    e?.message ||
    "Request failed";
  const status = e?.response?.status;
  return { message, status, raw: err };
}

export const auditService = {
  /**
   * Creates a new audit record for a URL.
   * Expected backend: POST /audits  { url }
   * Returns: audit object with _id
   */
  async createAudit(url: string) {
    try {
      const res = await http.post("/audits", { url });
      return res.data;
    } catch (err) {
      throw normalizeError(err);
    }
  },

  /**
   * Triggers analysis for an existing audit.
   * Expected backend: POST /audits/:id/analyze
   * Returns: analyzed audit object
   */
  async analyzeWebsite(auditId: string) {
    if (!auditId) throw { message: "Missing audit id" };
    try {
      const res = await http.post(`/audits/${auditId}/analyze`);
      return res.data;
    } catch (err) {
      throw normalizeError(err);
    }
  },

  /**
   * Optional helpers (use if your UI needs them)
   */
  async getAudit(auditId: string) {
    if (!auditId) throw { message: "Missing audit id" };
    try {
      const res = await http.get(`/audits/${auditId}`);
      return res.data;
    } catch (err) {
      throw normalizeError(err);
    }
  },

  async listAudits() {
    try {
      const res = await http.get("/audits");
      return res.data;
    } catch (err) {
      throw normalizeError(err);
    }
  },

  async getAuditById(auditId: string) {
    return this.getAudit(auditId);
  },

  async getAudits() {
    return this.listAudits();
  },

  /**
   * Fetch cite ledger entries for an audit (Alignment+ only)
   */
  async getCiteLedgerForAudit(auditId: string) {
    if (!auditId) throw { message: "Missing audit id" };
    try {
      const res = await http.get(`/cite-ledger/run/${auditId}`);
      return res.data;
    } catch (err) {
      throw normalizeError(err);
    }
  },
};