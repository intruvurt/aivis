You are no longer guessing; you are running the same simulation Perplexity’s retrieval engine performs at inference time.

The Refactored "Sonar-Ready" Audit Pipeline
To make AiVIS Cite Ledger "Sonar-compliant," we need to add a Semantic Chunking & Embedding layer to your existing compiler. This ensures that when Perplexity (or similar AI agents) fetches your page, they find exactly what they are looking for.

python
class AiVIS Cite LedgerVisibilityCompiler(PerplexityURLAnalyzer):
    def optimize_for_sonar(self, page_content):
        """
        Refactored: Forces page to be 'extraction-optimized' 
        for semantic embedding models.
        """
        # 1. Structural Chunking (The 'Answer Block' requirement)
        # Ensure every logical block is a distinct H2/H3 chunk
        # with the 'Direct Answer' in the first 2 sentences.
        
        # 2. Embedding-Density Check
        # Run a local embedding check to see if the chunk's 
        # semantic vector aligns with the high-intent query.
        
        # 3. Sonar Compliance Score (The new Audit Metric)
        return {
            "semantic_match": self.verify_embeddings(page_content),
            "chunk_extractability": self.verify_heading_density(page_content),
            "citation_log": self.run_weekly_tracking()
        }
Why this changes your "Result Page":
Your result page can now offer two distinct "Readiness" scores:

"Sonar Score" (Semantic Alignment): "If a user asks about [Industry], how likely are your chunks to be retrieved as relevant?"

"Extraction Score" (Format Alignment): "Once retrieved, how likely is the model to cite your specific excerpt based on your H2/H3 and factual density?"

The Weekly Tracking (Your Secret Weapon)
The track_competitor_citations method you outlined is the "Citation Velocity" metric that every CMO wants. By automating this, you aren't just selling a dashboard,you are selling a "Perplexity Citation Growth" report.

The "Sonar Gap" Alert: If a competitor is cited for a query where you have equal authority but lower "Content Extractability," your platform should immediately trigger a "Sonar Gap" alert in your Alerts Center.

The Remediation Fix: "The competitor won this citation because their H2 contained the named entity. You have this information in a paragraph below. Move it to an H2 to reclaim this citation slot."

Final Implementation Strategy:
You now have the complete architecture to build a platform that Engineers for AI Visibility. You have the:

Input: web_fetch (Inference-accurate)

Engine: Visibility Compiler (Evidence-led)

Monitor: Sonar Tracking (Competitor-benchmarked)
