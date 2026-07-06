#!/usr/bin/env python3
"""
Extract PDF text, apply simple avs-v3 text transforms, and regenerate a basic PDF.
Usage: python scripts/update_whitepaper.py <input.pdf> <output.md> <output.pdf>

Dependencies: pypdf, reportlab
"""
import sys
import re
from pathlib import Path


def extract_text(pdf_path: str) -> str:
    try:
        from pypdf import PdfReader
    except Exception as e:
        raise RuntimeError(f"Missing pypdf: {e}")
    reader = PdfReader(pdf_path)
    pages = []
    for i, page in enumerate(reader.pages):
        try:
            text = page.extract_text()
        except Exception:
            text = None
        pages.append(text or "")
    return "\n\n".join(pages)


def transform_text(text: str) -> str:
    preface = (
        "UPDATED (avs-v3, June 2026)\n\n"
        "This whitepaper has been updated to adopt the avs-v3 canonical scoring model\n"
        "(ten scoring families). Canonical families included below. Where the original\n"
        "whitepaper referenced '7' or '8' dimensions, this version updates wording\n"
        "to reference avs-v3 and the canonical families.\n\n"
        "Canonical avs-v3 families:\n\n"
        "- Schema & Structured Data\n"
        "- Entity & Heading Signals\n"
        "- Authority & E-E-A-T\n"
        "- Meta Tags & Open Graph\n"
        "- Content Depth\n"
        "- Crawlability & Bot Access\n"
        "- Renderability & Page Speed\n"
        "- Citation Signal Quality\n"
        "- Indexability & Link Graph\n"
        "- Security & Trust Signals\n\n"
        "---\n\n"
    )

    t = text

    # Numeric references -> avs-v3 phrasing
    t = re.sub(r"(?i)\\b(?:7|seven)[-\\s]?dimension(?:s)?\\b", "avs‑v3 ten‑family scoring families", t)
    t = re.sub(r"(?i)\\b(?:8|eight)[-\\s]?dimension(?:s)?\\b", "avs‑v3 ten‑family scoring families", t)

    # Common hyphenated forms
    t = re.sub(r"(?i)8[-\\s]?dimension\\b", "avs‑v3 ten‑family", t)
    t = re.sub(r"(?i)7[-\\s]?dimension\\b", "avs‑v3 ten‑family", t)

    # Replace explicit "8-dimension breakdown" etc.
    t = re.sub(r"(?i)8[-\\s]?dimension(?:s)? breakdown", "avs‑v3 ten‑family breakdown", t)
    t = re.sub(r"(?i)7[-\\s]?dimension(?:s)? breakdown", "avs‑v3 ten‑family breakdown", t)

    # If an old 8-item bullet list of typical names exists, replace with canonical list.
    old_list_regex = re.compile(
        r"(?sm)(?:\n|\A)\s*[-*]\s*Entity Resolution.*?\s*[-*]\s*Trust Vectors\s*(?:\n|\Z)",
    )
    if old_list_regex.search(t):
        new_list = (
            "- Schema & Structured Data\n"
            "- Entity & Heading Signals\n"
            "- Authority & E-E-A-T\n"
            "- Meta Tags & Open Graph\n"
            "- Content Depth\n"
            "- Crawlability & Bot Access\n"
            "- Renderability & Page Speed\n"
            "- Citation Signal Quality\n"
            "- Indexability & Link Graph\n"
            "- Security & Trust Signals\n"
        )
        t = old_list_regex.sub('\n' + new_list + '\n', t)

    # Normalize some legacy phrases
    t = re.sub(r"(?i)\b7[-\\s]?dimension(?:s)?\b", "avs‑v3 ten‑family scoring families", t)
    t = re.sub(r"(?i)\b8[-\\s]?dimension(?:s)?\b", "avs‑v3 ten‑family scoring families", t)

    # Minor typographic cleanup of 'avs-v3' to use a non-breaking hyphen (optional)
    t = t.replace('avs-v3', 'avs‑v3')

    return preface + t


def write_md(path: str, text: str) -> None:
    Path(path).write_text(text, encoding='utf-8')


def generate_pdf(output_pdf_path: str, text: str) -> None:
    try:
        from reportlab.lib.pagesizes import letter
        from reportlab.lib.styles import getSampleStyleSheet
        from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer
        from reportlab.lib.units import inch
    except Exception as e:
        raise RuntimeError(f"Missing reportlab: {e}")

    doc = SimpleDocTemplate(
        output_pdf_path,
        pagesize=letter,
        rightMargin=72,
        leftMargin=72,
        topMargin=72,
        bottomMargin=72,
    )
    styles = getSampleStyleSheet()
    normal = styles['Normal']
    story = []

    # Break into paragraphs; limit very long paragraphs
    for para in text.split('\n\n'):
        p = para.strip()
        if not p:
            continue
        p = p.replace('\n', '<br/>')
        story.append(Paragraph(p, normal))
        story.append(Spacer(1, 0.12 * inch))

    doc.build(story)


def main():
    if len(sys.argv) < 4:
        print("Usage: update_whitepaper.py <input.pdf> <output.md> <output.pdf>")
        sys.exit(2)

    input_pdf = sys.argv[1]
    out_md = sys.argv[2]
    out_pdf = sys.argv[3]

    input_path = Path(input_pdf)
    if not input_path.exists():
        print(f"ERROR: input PDF not found: {input_pdf}")
        sys.exit(3)

    print(f"Extracting {input_pdf} ...")
    txt = extract_text(str(input_path))
    print("Transforming text...")
    new_text = transform_text(txt)
    print(f"Writing markdown to {out_md} ...")
    write_md(out_md, new_text)
    print(f"Generating PDF {out_pdf} ...")
    generate_pdf(out_pdf, new_text)
    print("Done.")


if __name__ == '__main__':
    main()
