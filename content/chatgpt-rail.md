AiVIS Cite Ledger Citation Rail: The Visibility Compiler Architecture
This system treats a URL as a compilation target. It does not interpret intent; it verifies the evidence surface required by Large Language Models to successfully extract, trust, and cite an entity.

Phase 1: The Deterministic Trace (Evidence Capture)
We eliminate "phantom visibility" by verifying exactly what the machine sees.

Protocol: Deterministic fetch (No JS reliance) → Verification Output.

The Evidence Ledger: Every element extracted receives a unique BRAG_ID (e.g., ev_h1_1). If it lacks an ID, it is statistically invisible to the AI pipeline.

The Truth Constraint: If the logic cannot resolve the Entity from the HTML structure alone, the score is mathematically capped at 50%,no amount of keyword optimization can recover that loss.

Phase 2: The Logic Engine (Inference & Scoring)
Instead of averaging scores, we use Gatekeeper Logic.

Structural Integrity Gate: If essential tags (H1, Canonical, Entity Schema) are missing, the score is capped immediately. This ensures that fundamental "machine-readability" is a non-negotiable requirement.

The Noise-to-Signal Ratio: We calculate the Semantic Density of the page (Facts + Claims + Entities / Total Sentences). A low ratio marks a page as "diluted," signaling that it is high-risk for AI hallucinations and low-probability for extraction.

Phase 3: The Citation Probability Model
We replace "SEO Vibe" with Probability Modeling:

Citation Surface: A function of claim_density + named_entity_density + structural_clarity.

The LLM Prediction: We simulate query-intent against the page content. If the answer cannot be extracted as a direct [Definition/Sentence/List], the probability of citation is recorded as Low.

Phase 4: The Remediation Compiler (Executable Fixpacks)
We do not provide "tips"; we provide Actionable Fix-Paths.

Fixpack Schema: Every recommendation must contain:

Issue: The specific BRAG_ID causing the deficit.

Requirement: The exact technical correction (e.g., "Add JSON-LD Organization").

Delta Impact: The quantitative score boost tied to the fix.

Automation Pipeline: The Fixpack should be exportable as a .json configuration file, which the user can directly inject into their CMS or developer workflow.


