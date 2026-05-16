import asyncio
import hashlib
import hmac
import json
import os
import time
from datetime import datetime, timezone
from enum import Enum
from typing import Any, Dict, List, Optional

import requests
from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

app = FastAPI(title="AiVIS Cite Ledger Python Intel + Agent Crew")

SUPABASE_URL = os.getenv("SUPABASE_URL", "").strip()
SUPABASE_SERVICE_ROLE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
OPEN_ROUTER_API_KEY = os.getenv("OPEN_ROUTER_API_KEY", "").strip()
OPENROUTER_MODEL = os.getenv("OPENROUTER_MODEL", "openai/gpt-4o-mini")
REDDIT_CLIENT_ID = os.getenv("REDDIT_CLIENT_ID", "").strip()
REDDIT_CLIENT_SECRET = os.getenv("REDDIT_CLIENT_SECRET", "").strip()
REDDIT_USER_AGENT = os.getenv("REDDIT_USER_AGENT", "aivis-agent-crew/1.0")


class TonePreset(str, Enum):
    forensic_technical = "forensic_technical"
    authoritative_consultative = "authoritative_consultative"
    custom = "custom"


class DiscoveryRunIn(BaseModel):
    workflow_id: str
    keywords: List[str] = Field(min_length=1)
    subreddits: List[str] = Field(default_factory=lambda: ["SEO", "marketing", "MachineLearning"])
    min_comments: int = 5
    min_age_hours: int = 24
    limit_per_keyword: int = 25


class DraftRunIn(BaseModel):
    workflow_id: str
    thread_id: str
    tone_preset: TonePreset = TonePreset.forensic_technical
    custom_voice_rules: Optional[Dict[str, Any]] = None
    site_pointer_url: Optional[str] = None


class ReviewActionIn(BaseModel):
    workflow_id: str
    draft_id: str
    action: str = Field(pattern="^(approve|reject|edit)$")
    edited_markdown: Optional[str] = None


class CitationAuditIn(BaseModel):
    workflow_id: str
    post_id: str
    queries: List[str] = Field(min_length=1)
    model_provider: str = "openrouter"


# ---- infra helpers ----
def _supabase_headers() -> Dict[str, str]:
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise HTTPException(status_code=500, detail="Supabase environment not configured")
    return {"apikey": SUPABASE_SERVICE_ROLE_KEY, "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}", "Content-Type": "application/json", "Prefer": "return=representation"}


def _sb_select(table: str, query: str) -> List[Dict[str, Any]]:
    res = requests.get(f"{SUPABASE_URL}/rest/v1/{table}?{query}", headers=_supabase_headers(), timeout=25)
    res.raise_for_status()
    return res.json()


def _sb_insert(table: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    res = requests.post(f"{SUPABASE_URL}/rest/v1/{table}", headers=_supabase_headers(), data=json.dumps(payload), timeout=25)
    res.raise_for_status()
    rows = res.json()
    return rows[0] if rows else {}


def _sb_patch(table: str, matcher: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    headers = _supabase_headers()
    headers["Prefer"] = "return=representation"
    res = requests.patch(f"{SUPABASE_URL}/rest/v1/{table}?{matcher}", headers=headers, data=json.dumps(payload), timeout=25)
    res.raise_for_status()
    rows = res.json()
    return rows[0] if rows else {}


def _check_secret(header_secret: Optional[str]) -> None:
    expected = os.getenv("AGENT_CREW_INTERNAL_SECRET", "")
    if expected and header_secret != expected:
        raise HTTPException(status_code=401, detail="Invalid agent secret")


def _event(workflow_id: str, event_type: str, payload: Dict[str, Any]) -> None:
    _sb_insert("agent_event_log", {"workflow_id": workflow_id, "event_type": event_type, "payload": payload})


def _reddit_token() -> str:
    r = requests.post("https://www.reddit.com/api/v1/access_token", auth=(REDDIT_CLIENT_ID, REDDIT_CLIENT_SECRET), data={"grant_type": "client_credentials"}, headers={"User-Agent": REDDIT_USER_AGENT}, timeout=20)
    r.raise_for_status()
    return r.json()["access_token"]


def _reddit_search(keyword: str, subreddit: str, limit: int, bearer: str) -> List[Dict[str, Any]]:
    r = requests.get(f"https://oauth.reddit.com/r/{subreddit}/search", params={"q": keyword, "sort": "new", "restrict_sr": 1, "limit": limit, "t": "week"}, headers={"Authorization": f"Bearer {bearer}", "User-Agent": REDDIT_USER_AGENT}, timeout=20)
    if r.status_code == 429:
        raise HTTPException(status_code=429, detail="Reddit rate limited. Circuit breaker engaged")
    r.raise_for_status()
    return [i.get("data", {}) for i in r.json().get("data", {}).get("children", [])]


def _high_intent(post: Dict[str, Any], min_comments: int, min_age_hours: int) -> bool:
    comments = int(post.get("num_comments") or 0)
    created = datetime.fromtimestamp(float(post.get("created_utc") or 0), tz=timezone.utc)
    age_hours = (datetime.now(timezone.utc) - created).total_seconds() / 3600
    return comments >= min_comments and age_hours >= min_age_hours


def _prompt_for_tone(tone: TonePreset, custom_rules: Optional[Dict[str, Any]]) -> str:
    if tone == TonePreset.authoritative_consultative:
        return "Strategic, precise, expert-level, no hype."
    if tone == TonePreset.custom:
        return f"Use custom brand voice rules: {json.dumps(custom_rules or {})}. Never violate banned words."
    return "Forensically cold, technical, cite evidence only, no marketing fluff."


def _draft(query: str, evidence: List[Dict[str, Any]], tone: TonePreset, custom_rules: Optional[Dict[str, Any]], site_pointer_url: Optional[str]) -> str:
    sys = "You are an expert AEO engineer. Use only evidence. If unavailable, say insufficient evidence. Include one code/schema snippet."
    user = {"query": query, "tone": _prompt_for_tone(tone, custom_rules), "evidence": evidence, "site_pointer_url": site_pointer_url}
    payload = {"model": OPENROUTER_MODEL, "messages": [{"role": "system", "content": sys}, {"role": "user", "content": json.dumps(user)}], "temperature": 0.1}
    r = requests.post("https://openrouter.ai/api/v1/chat/completions", headers={"Authorization": f"Bearer {OPEN_ROUTER_API_KEY}", "Content-Type": "application/json"}, data=json.dumps(payload), timeout=45)
    r.raise_for_status()
    return r.json()["choices"][0]["message"]["content"]


def _hash(payload: Dict[str, Any]) -> str:
    key = os.getenv("AGENT_CREW_HASH_KEY", "aivis-default-key")
    return hmac.new(key.encode(), json.dumps(payload, sort_keys=True).encode(), hashlib.sha256).hexdigest()


class GrowthAgentOrchestrator:
    async def run_growth_loop(self, discovery: DiscoveryRunIn) -> Dict[str, Any]:
        inserted = run_discovery(discovery, None, internal_call=True)["inserted_count"]
        return {"workflow_id": discovery.workflow_id, "discovery_inserted": inserted, "state": "review_queue_pending"}


orchestrator = GrowthAgentOrchestrator()


@app.get("/agent-crew/capabilities")
def capabilities():
    return {
        "pricing": {"monthly_usd": {"min": 1000, "max": 4000}, "annual_discount_percent": 10},
        "basic_signal": ["weekly alerts", "manual fixes", "limited evidence exports"],
        "growth_tier": ["4-agent mission control", "real-time drift monitoring", "HITL review inbox", "cross-domain entity swarm", "api+webhook+datalake"],
        "agents": ["scout", "architect", "publisher", "auditor"],
        "tone_presets": [t.value for t in TonePreset],
    }


@app.post("/agent-crew/discovery/run")
def run_discovery(payload: DiscoveryRunIn, x_agent_secret: Optional[str] = Header(default=None), internal_call: bool = False):
    if not internal_call:
        _check_secret(x_agent_secret)
    bearer = _reddit_token()
    inserted = []
    for keyword in payload.keywords:
        for sub in payload.subreddits:
            for post in _reddit_search(keyword, sub, payload.limit_per_keyword, bearer):
                if not _high_intent(post, payload.min_comments, payload.min_age_hours):
                    continue
                row = {"workflow_id": payload.workflow_id, "source_provider": "reddit", "source_thread_id": post.get("id"), "title": post.get("title") or "", "url": f"https://reddit.com{post.get('permalink', '')}", "author_handle": post.get("author"), "comment_count": int(post.get("num_comments") or 0), "thread_created_at": datetime.fromtimestamp(float(post.get("created_utc") or time.time()), tz=timezone.utc).isoformat(), "intent_score": min(100, int(post.get("num_comments") or 0) * 2), "status": "queued", "raw_payload": post}
                try:
                    inserted.append(_sb_insert("discovery_threads", row))
                except Exception:
                    continue
    _event(payload.workflow_id, "scout.discovery.completed", {"inserted": len(inserted)})
    return {"success": True, "inserted_count": len(inserted), "threads": inserted[:20]}


@app.post("/agent-crew/drafts/generate")
def run_drafting(payload: DraftRunIn, x_agent_secret: Optional[str] = Header(default=None)):
    _check_secret(x_agent_secret)
    rows = _sb_select("discovery_threads", f"id=eq.{payload.thread_id}&workflow_id=eq.{payload.workflow_id}&select=*")
    if not rows:
        raise HTTPException(status_code=404, detail="Thread not found")
    thread = rows[0]
    evidence = _sb_select("citation_ledger", "select=query,model,cited_domain,citation_url,confidence,scan_id&order=created_at.desc&limit=25")
    md = _draft(thread.get("title", ""), evidence, payload.tone_preset, payload.custom_voice_rules, payload.site_pointer_url)
    draft = _sb_insert("evidence_drafts", {"workflow_id": payload.workflow_id, "discovery_thread_id": payload.thread_id, "draft_markdown": md, "evidence_json": evidence, "forensic_mode": payload.tone_preset == TonePreset.forensic_technical, "review_state": "pending"})
    _event(payload.workflow_id, "architect.draft.generated", {"draft_id": draft.get("id"), "evidence_hash": _hash({"thread": thread, "evidence": evidence, "draft": md})})
    return {"success": True, "draft": draft}


@app.post("/agent-crew/review/action")
def review_action(payload: ReviewActionIn, x_agent_secret: Optional[str] = Header(default=None)):
    _check_secret(x_agent_secret)
    patch = {"review_state": "approved" if payload.action == "approve" else "rejected"}
    if payload.action == "edit" and payload.edited_markdown:
        patch = {"review_state": "approved", "draft_markdown": payload.edited_markdown}
    updated = _sb_patch("evidence_drafts", f"id=eq.{payload.draft_id}&workflow_id=eq.{payload.workflow_id}", patch)
    _event(payload.workflow_id, "hitl.review.action", {"draft_id": payload.draft_id, "action": payload.action})
    return {"success": True, "draft": updated}


@app.post("/agent-crew/auditor/citation-check")
def auditor_check(payload: CitationAuditIn, x_agent_secret: Optional[str] = Header(default=None)):
    _check_secret(x_agent_secret)
    checks = []
    for q in payload.queries:
        cited = False
        hit_url = None
        conf = 0
        for e in _sb_select("citation_ledger", f"select=query,citation_url&query=ilike.*{q}*&limit=1"):
            cited = True
            hit_url = e.get("citation_url")
            conf = 0.8
        row = {"workflow_id": payload.workflow_id, "post_id": payload.post_id, "model_provider": payload.model_provider, "query": q, "cited": cited, "citation_url": hit_url, "confidence": conf, "evidence_hash": _hash({"query": q, "cited": cited, "citation_url": hit_url}), "check_payload": {"source": "citation_ledger_proxy"}}
        checks.append(_sb_insert("citation_hit_checks", row))
    _event(payload.workflow_id, "auditor.citation.check.completed", {"post_id": payload.post_id, "count": len(checks)})
    return {"success": True, "checks": checks}


@app.post("/agent-crew/orchestrator/run")
async def orchestrator_run(payload: DiscoveryRunIn, x_agent_secret: Optional[str] = Header(default=None)):
    _check_secret(x_agent_secret)
    return await orchestrator.run_growth_loop(payload)

