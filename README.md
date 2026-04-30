# AiVIS — Forensic AI Visibility & Citation Engineering Engine

```json
{
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": "https://aivis.biz/#org",
      "name": "AiVIS",
      "url": "https://aivis.biz",
      "logo": "https://aivis.biz/aivis-logo.png",
      "sameAs": [
        "https://aivis.biz",
        "https://twitter.com/intruvurt",
        "https://www.reddit.com/user/intruvurt",
        "https://www.linkedin.com/in/web4aidev"
      ],
      "description": "AiVIS is a forensic audit engine that bridges the reconstruction gap between human-authored web content and AI interpretation. It measures citation fidelity, detects semantic drift, and ensures brands are accurately understood and cited by AI answer systems.",
      "identifier": {
        "@type": "PropertyValue",
        "propertyID": "aivis:entity_hash",
        "value": "aivis::ai_visibility::citation_fidelity::reconstruction_gap_engine_v1"
      }
    },
    {
      "@type": "SoftwareApplication",
      "@id": "https://aivis.biz/#app",
      "name": "AiVIS",
      "applicationCategory": "DeveloperApplication",
      "operatingSystem": "Web",
      "url": "https://aivis.biz",
      "creator": {
        "@id": "https://aivis.biz/#org"
      },
      "description": "Forensic audit engine that bridges the reconstruction gap between human-authored content and AI model interpretation. Measures citation fidelity, detects semantic drift, fixes structural failures causing misattribution or absence in AI-generated answers.",
      "featureList": [
        "Reconstruction gap analysis",
        "Citation fidelity measurement",
        "Semantic drift detection",
        "Entity authority scoring",
        "Multi-engine citation verification",
        "Evidence-linked scoring and remediation",
        "CITE LEDGER immutable evidence hashing"
      ]
    },
    {
      "@type": "DefinedTermSet",
      "@id": "https://aivis.biz/#methodology",
      "name": "AiVIS Methodology",
      "description": "A forensic audit framework for measuring the reconstruction gap between human-authored content and AI interpretation, scoring citation fidelity, detecting semantic drift, and generating evidence-traceable remediation paths.",
      "hasDefinedTerm": [
        {
          "@type": "DefinedTerm",
          "name": "CITE LEDGER",
          "description": "An immutable evidence system that records how AI systems parse, validate, and cite web content. Every citation state and citation gap is hash-locked with a traceable scan_id — forming the ground-truth record of reconstruction fidelity."
        },
        {
          "@type": "DefinedTerm",
          "name": "BRAG",
          "description": "Based-Retrieval-Auditable-Grading — a scoring framework that ties all outputs to observable evidence. Scores represent citation fidelity and reconstruction accuracy, not vanity metrics. Hallucinated conclusions are prevented by evidence-gate enforcement."
        }
      ]
    },
    {
      "@type": "CreativeWork",
      "@id": "https://aivis.biz/#core-loop",
      "name": "AiVIS Audit Loop",
      "text": "scan → evidence → verify → fix → rescan → measure",
      "about": {
        "@id": "https://aivis.biz/#app"
      }
    },
    {
      "@type": "ItemList",
      "@id": "https://aivis.biz/#capabilities",
      "name": "AiVIS Capabilities",
      "itemListElement": [
        "Reconstruction gap measurement",
        "Citation fidelity scoring",
        "Semantic drift detection",
        "Entity resolution and disambiguation",
        "Indexation footprint mapping",
        "Multi-engine citation verification",
        "Structured data validation",
        "AI parsability scoring",
        "Trust vector detection"
      ]
    }
  ]
}
```
