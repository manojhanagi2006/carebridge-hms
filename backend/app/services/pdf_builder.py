from pathlib import Path
from reportlab.lib.pagesizes import LETTER
from reportlab.pdfgen import canvas


def create_sample_clinical_pdf(output_path: Path, title: str, lines: list[str]) -> int:
    """Generate a clean readable PDF with embedded text for demo seed documents."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    c = canvas.Canvas(str(output_path), pagesize=LETTER)
    width, height = LETTER

    c.setFont("Helvetica-Bold", 14)
    c.drawString(54, height - 56, title)
    c.setFont("Helvetica", 9)
    c.drawString(54, height - 74, "CareBridge HMS Academic Prototype — Fictional Sample Clinical Document")
    c.line(54, height - 82, width - 54, height - 82)

    y = height - 108
    c.setFont("Helvetica", 10.5)
    for line in lines:
        if y < 60:
            c.showPage()
            c.setFont("Helvetica", 10.5)
            y = height - 56
        c.drawString(54, y, line[:105])
        y -= 16

    c.save()
    return output_path.stat().st_size
