"""Enhanced document parsing for uploaded files.

Uses PyMuPDF for PDFs and python-docx for DOCX files,
providing better extraction quality than the Node-side parsers.
"""

from __future__ import annotations

import base64
import io
import re
import hashlib
from typing import Any


class DocumentParser:
    """Parse uploaded documents and extract structured content."""
    # maximum allowed decoded upload size (25 MB)
    MAX_FILE_SIZE = 25 * 1024 * 1024  # 25MB

    SUPPORTED_MIME_TYPES = {
        "application/pdf",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "text/html",
        "text/markdown",
        "text/plain",
    }

    def parse(
        self,
        filename: str,
        content_base64: str,
        mime_type: str,
    ) -> dict[str, Any]:
        """Parse a document and return extracted content."""
        # Validate base64 input and guard size before heavy work
        try:
            raw = base64.b64decode(content_base64, validate=True)
        except Exception as e:
            raise ValueError("Invalid base64 content") from e

        if len(raw) > self.MAX_FILE_SIZE:
            raise ValueError("File exceeds maximum upload size")

        if mime_type == "application/pdf":
            return self._parse_pdf(raw, filename)
        elif mime_type == "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
            return self._parse_docx(raw, filename)
        elif mime_type in ("text/html", "text/htm"):
            return self._parse_html(raw.decode("utf-8", errors="replace"), filename)
        elif mime_type == "text/markdown":
            return self._parse_markdown(raw.decode("utf-8", errors="replace"), filename)
        elif mime_type == "text/plain":
            text = raw.decode("utf-8", errors="replace")
            return {
                "filename": filename,
                "mime_type": mime_type,
                "text": text,
                "word_count": len(text.split()),
                "headings": [],
                "pages": 1,
                "title": filename,
            }
        else:
            return {
                "filename": filename,
                "mime_type": mime_type,
                "error": f"Unsupported mime type: {mime_type}",
                "text": "",
                "headings": [],
            }

    def _parse_pdf(self, raw: bytes, filename: str) -> dict[str, Any]:
        """Extract text and structure from PDF using PyMuPDF."""
        import fitz  # PyMuPDF
        from math import inf

        doc = fitz.open(stream=raw, filetype="pdf")
        pages_text: list[str] = []
        headings: list[str] = []
        blocks_all: list[dict[str, Any]] = []
        total_images = 0
        ocr_performed = False

        for pageno, page in enumerate(doc, start=1):
            # Prefer block-level extraction to preserve layout
            page_dict = page.get_text("dict", flags=fitz.TEXTFLAGS_TEXT)
            page_blocks = []
            page_text_parts: list[str] = []

            for block in page_dict.get("blocks", []):
                # block types: 0=text, 1=image, etc.
                btype = block.get("type", 0)
                if btype == 0:  # text block
                    text_lines: list[str] = []
                    # Each block contains lines -> spans
                    for line in block.get("lines", []):
                        for span in line.get("spans", []):
                            span_text = span.get("text", "").strip()
                            if not span_text:
                                continue
                            text_lines.append(span_text)

                            # Improved heading heuristic: size >=14, short span, and optionally bold
                            size = span.get("size", 0)
                            font = span.get("font", "") or ""
                            is_bold = "bold" in font.lower()
                            if (
                                size >= 14
                                and len(span_text.split()) <= 12
                                and span_text not in headings
                            ):
                                # Boost confidence in headings when bold
                                headings.append(span_text)

                    block_text = " ".join(text_lines).strip()
                    if block_text:
                        page_blocks.append({"type": "text", "text": block_text})
                        page_text_parts.append(block_text)
                else:
                    # image or other block
                    page_blocks.append({"type": "image", "bbox": block.get("bbox")})

            pages_text.append("\n\n".join(page_text_parts))
            blocks_all.append({"page": pageno, "blocks": page_blocks})

            total_images += len(page.get_images(full=True))

        full_text = "\n\n".join(pages_text)

        # Metadata
        metadata = {k: v for k, v in doc.metadata.items()} if hasattr(doc, "metadata") else {}

        # OCR fallback for image-only PDFs
        if len(full_text.strip()) < 100:
            ocr_text = self._run_pdf_ocr(doc)
            if ocr_text:
                full_text = (full_text + "\n\n" + ocr_text).strip()
                ocr_performed = True

        doc.close()

        content_hash = hashlib.sha256(full_text.encode("utf-8")).hexdigest()

        pages = len(pages_text)

        # basic quality signals
        word_count = len(full_text.split())
        text_density = min(1.0, word_count / max(1, pages * 300))
        has_headings = len(headings) > 0

        extraction_quality = {
            "text_density": round(text_density, 3),
            "has_headings": has_headings,
            "has_images": total_images > 0,
            "ocr_performed": ocr_performed,
            # crude confidence heuristic
            "confidence": round(0.45 + 0.5 * text_density + (0.05 if has_headings else 0.0), 3),
        }

        return {
            "document": {"filename": filename, "mime_type": "application/pdf", "hash": content_hash},
            "content": {
                "text": full_text,
                "headings": headings[:50],
                "blocks": blocks_all,
                "pages": pages,
            },
            "signals": {
                "word_count": word_count,
                "image_count": total_images,
                "extraction_quality": extraction_quality,
            },
            "metadata": {
                "pdf_metadata": metadata,
                "title": headings[0] if headings else metadata.get("title") or filename,
            },
        }

    def _parse_docx(self, raw: bytes, filename: str) -> dict[str, Any]:
        """Extract text and structure from DOCX using python-docx."""
        from docx import Document

        doc = Document(io.BytesIO(raw))

        paragraphs: list[str] = []
        headings: list[str] = []
        tables: list[str] = []

        for para in doc.paragraphs:
            text = para.text.strip()
            if not text:
                continue
            paragraphs.append(text)
            # Heading styles
            if para.style and para.style.name and para.style.name.startswith("Heading"):
                headings.append(text)

        # Extract tables (very common for evidence)
        for table in doc.tables:
            for row in table.rows:
                cells = [cell.text.strip() for cell in row.cells]
                # join with pipe to preserve cell boundaries
                tables.append(" | ".join(cells))

        # append tables to full text for indexing

        full_text = "\n".join(paragraphs)
        if tables:
            full_text = full_text + "\n\n" + "\n".join(tables)

        # Count images (shapes/inline shapes)
        image_count = 0
        for rel in doc.part.rels.values():
            if "image" in rel.reltype:
                image_count += 1

        content_hash = hashlib.sha256(full_text.encode("utf-8")).hexdigest()

        word_count = len(full_text.split())

        extraction_quality = {
            "text_density": round(min(1.0, word_count / max(1, (len(paragraphs) // 30 + 1) * 300)), 3),
            "has_headings": len(headings) > 0,
            "has_tables": len(tables) > 0,
            "has_images": image_count > 0,
            "confidence": 0.8,
        }

        return {
            "document": {"filename": filename, "mime_type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "hash": content_hash},
            "content": {
                "text": full_text,
                "headings": headings[:50],
                "tables": tables,
                "pages": max(1, len(paragraphs) // 30),  # Rough estimate
            },
            "signals": {
                "word_count": word_count,
                "image_count": image_count,
                "extraction_quality": extraction_quality,
            },
            "metadata": {"title": headings[0] if headings else filename},
        }

    def _parse_html(self, html: str, filename: str) -> dict[str, Any]:
        """Extract text and structure from HTML."""
        from bs4 import BeautifulSoup

        soup = BeautifulSoup(html, "lxml")

        # Remove non-visible elements and common boilerplate (nav/footer/etc)
        for tag in soup(["script", "style", "noscript"]):
            tag.decompose()

        for tag in soup(["nav", "footer", "header", "aside", "form", "menu"]):
            tag.decompose()

        # Extract title
        title_tag = soup.find("title")
        title = title_tag.get_text(strip=True) if title_tag else filename

        # Extract headings
        headings = []
        for level in range(1, 7):
            for h in soup.find_all(f"h{level}"):
                text = h.get_text(strip=True)
                if text:
                    headings.append(text)

        full_text = soup.get_text(separator=" ", strip=True)
        full_text = re.sub(r"\s+", " ", full_text)

        content_hash = hashlib.sha256(full_text.encode("utf-8")).hexdigest()

        word_count = len(full_text.split())

        extraction_quality = {
            "text_density": round(min(1.0, word_count / 800), 3),
            "has_headings": len(headings) > 0,
            "confidence": 0.85,
        }

        return {
            "document": {"filename": filename, "mime_type": "text/html", "hash": content_hash},
            "content": {"text": full_text, "headings": headings[:50], "pages": 1},
            "signals": {"word_count": word_count, "extraction_quality": extraction_quality},
            "metadata": {"title": title},
        }

    def _parse_markdown(self, md: str, filename: str) -> dict[str, Any]:
        """Extract text and structure from Markdown."""
        headings = re.findall(r"^#{1,6}\s+(.+)$", md, re.MULTILINE)

        # Strip markdown syntax for plain text
        text = re.sub(r"#{1,6}\s+", "", md)
        text = re.sub(r"\*\*(.+?)\*\*", r"\1", text)
        text = re.sub(r"\*(.+?)\*", r"\1", text)
        text = re.sub(r"`(.+?)`", r"\1", text)
        text = re.sub(r"\[(.+?)\]\(.+?\)", r"\1", text)
        text = re.sub(r"!\[.*?\]\(.+?\)", "", text)

        content_hash = hashlib.sha256(text.encode("utf-8")).hexdigest()
        word_count = len(text.split())

        extraction_quality = {"text_density": round(min(1.0, word_count / 800), 3), "has_headings": len(headings) > 0, "confidence": 0.9}

        return {
            "document": {"filename": filename, "mime_type": "text/markdown", "hash": content_hash},
            "content": {"text": text, "headings": headings[:50], "pages": 1},
            "signals": {"word_count": word_count, "extraction_quality": extraction_quality},
            "metadata": {"title": headings[0] if headings else filename},
        }

    def _run_pdf_ocr(self, doc) -> str:
        """Attempt OCR on PDF pages when text extraction is sparse.

        This uses PyMuPDF to render pages and pytesseract (if available).
        Returns concatenated OCR text or empty string if OCR not possible.
        """
        try:
            import pytesseract
            from PIL import Image
        except Exception:
            return ""

        ocr_text_parts: list[str] = []
        for page in doc:
            try:
                pix = page.get_pixmap(dpi=150)
                img_bytes = pix.tobytes("png")
                img = Image.open(io.BytesIO(img_bytes))
                text = pytesseract.image_to_string(img)
                if text and text.strip():
                    ocr_text_parts.append(text.strip())
            except Exception:
                continue

        return "\n\n".join(ocr_text_parts)
