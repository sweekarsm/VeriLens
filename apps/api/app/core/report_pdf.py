"""Layer 3 / Reporting: Formatted Forensic Audit PDF generator using ReportLab."""

from __future__ import annotations

import io
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import Image as RLImage
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from app.schemas.forensic import ForensicReport, VerdictTier

_TIER_HEX: dict[VerdictTier, str] = {
    VerdictTier.VERIFIED_AUTHENTIC: "#10B981",
    VerdictTier.LIKELY_REAL: "#14B8A6",
    VerdictTier.INCONCLUSIVE: "#F59E0B",
    VerdictTier.LIKELY_MANIPULATED: "#F97316",
    VerdictTier.HIGH_CONFIDENCE_FAKE: "#EF4444",
}


def _safe_image_flowable(path: Path, width: float, height: float) -> RLImage | None:
    if not path.exists() or not path.is_file():
        return None
    try:
        return RLImage(str(path), width=width, height=height, kind="proportional")
    except Exception:
        return None


def render_forensic_pdf(report: ForensicReport, *, artifacts_dir: Path | None = None) -> bytes:
    """Render a structured forensic audit PDF with embedded thumbnails, heatmaps, and provenance table."""
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=letter,
        leftMargin=0.6 * inch,
        rightMargin=0.6 * inch,
        topMargin=0.55 * inch,
        bottomMargin=0.55 * inch,
        title=f"VeriLens Forensic Audit Report - {report.job_id}",
    )

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "VLTitle",
        parent=styles["Heading1"],
        fontSize=18,
        leading=22,
        textColor=colors.HexColor("#09090B"),
        spaceAfter=4,
    )
    sub_style = ParagraphStyle(
        "VLSub",
        parent=styles["Normal"],
        fontSize=9,
        textColor=colors.HexColor("#52525B"),
        spaceAfter=12,
    )
    section_style = ParagraphStyle(
        "VLSection",
        parent=styles["Heading2"],
        fontSize=11,
        leading=14,
        textColor=colors.HexColor("#18181B"),
        spaceBefore=10,
        spaceAfter=6,
    )
    body_style = ParagraphStyle(
        "VLBody",
        parent=styles["Normal"],
        fontSize=9,
        leading=13,
        textColor=colors.HexColor("#27272A"),
    )

    story = []
    story.append(Paragraph("VeriLens Forensic Audit Report", title_style))
    created_str = report.created_at.isoformat() if report.created_at else "N/A"
    story.append(
        Paragraph(
            f"Case ID: <b>{report.job_id}</b> &nbsp;|&nbsp; File: <b>{report.filename}</b> &nbsp;|&nbsp; "
            f"Modality: <b>{report.media_type.upper()}</b> &nbsp;|&nbsp; Profile: <b>{report.compute_profile.value}</b><br/>"
            f"SHA-256: <font name='Courier'>{report.sha256}</font><br/>"
            f"Generated: {created_str} &nbsp;|&nbsp; Processing Time: {report.processing_time_ms} ms",
            sub_style,
        )
    )

    # Verdict Summary Card
    tier_color = colors.HexColor(_TIER_HEX.get(report.verdict.tier, "#F59E0B"))
    verdict_rows = [
        [
            Paragraph(f"<b>VERDICT: {report.verdict.tier.value}</b>", ParagraphStyle("V", fontSize=11, textColor=colors.white)),
            Paragraph(
                f"<b>Fake Probability: {report.verdict.fake_probability * 100:.1f}% ± "
                f"{report.verdict.uncertainty_margin * 100:.1f}%</b>",
                ParagraphStyle("V2", fontSize=10, textColor=colors.white),
            ),
        ],
        [
            f"Reliability Index: {report.verdict.reliability_score * 100:.0f}%",
            f"Attribution: {report.verdict.suspected_type.value} ({report.verdict.fusion_method})",
        ],
    ]
    verdict_tbl = Table(verdict_rows, colWidths=[3.55 * inch, 3.75 * inch])
    verdict_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), tier_color),
                ("BACKGROUND", (0, 1), (-1, 1), colors.HexColor("#F4F4F5")),
                ("TEXTCOLOR", (0, 1), (-1, 1), colors.HexColor("#18181B")),
                ("FONTNAME", (0, 1), (-1, 1), "Helvetica"),
                ("FONTSIZE", (0, 1), (-1, 1), 9),
                ("BOX", (0, 0), (-1, -1), 0.75, colors.HexColor("#D4D4D8")),
                ("PADDING", (0, 0), (-1, -1), 8),
            ]
        )
    )
    story.append(verdict_tbl)
    story.append(Spacer(1, 8))

    # Visual Evidence Strip (Thumbnail, Heatmap, ELA)
    if artifacts_dir is not None:
        job_art_dir = artifacts_dir / report.job_id
        img_cells = []
        cap_cells = []
        for fname, label in (
            ("thumbnail.png", "Input Preview"),
            ("heatmap.png", "Manipulation Heatmap"),
            ("ela.png", "Error Level Analysis"),
        ):
            flow = _safe_image_flowable(job_art_dir / fname, 2.2 * inch, 1.55 * inch)
            if flow is not None:
                img_cells.append(flow)
                cap_cells.append(Paragraph(f"<font size='8' color='#52525B'>{label}</font>", body_style))

        if img_cells:
            story.append(Paragraph("Visual Forensic Artifacts", section_style))
            col_w = (7.3 * inch) / len(img_cells)
            vis_tbl = Table([img_cells, cap_cells], colWidths=[col_w] * len(img_cells))
            vis_tbl.setStyle(
                TableStyle(
                    [
                        ("ALIGN", (0, 0), (-1, -1), "CENTER"),
                        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                        ("BOX", (0, 0), (-1, -1), 0.5, colors.HexColor("#E4E4E7")),
                        ("PADDING", (0, 0), (-1, -1), 6),
                    ]
                )
            )
            story.append(vis_tbl)

    # Executive Explanation Bullets
    story.append(Paragraph("Executive Forensic Reasoning", section_style))
    for bullet in report.verdict.explanation_bullets:
        story.append(Paragraph(f"&bull; {bullet}", body_style))
        story.append(Spacer(1, 2))

    # Model Ensemble Breakdown Table
    story.append(Paragraph("Detector Ensemble Breakdown", section_style))
    model_rows = [["Slot", "Model ID", "Raw", "Calibrated", "Weight", "Latency", "Status"]]
    for m in report.model_results:
        model_rows.append(
            [
                m.slot,
                m.model_id,
                f"{m.raw_score * 100:.1f}%" if m.raw_score is not None else "—",
                f"{m.calibrated_score * 100:.1f}%" if m.calibrated_score is not None else "—",
                f"{m.dynamic_weight:.2f}",
                f"{m.latency_ms}ms",
                m.status.upper(),
            ]
        )
    model_tbl = Table(
        model_rows,
        colWidths=[0.65 * inch, 1.85 * inch, 0.8 * inch, 0.9 * inch, 0.8 * inch, 0.8 * inch, 1.5 * inch],
    )
    model_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#18181B")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("FONTSIZE", (0, 0), (-1, -1), 8),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#D4D4D8")),
                ("PADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    story.append(model_tbl)

    # Layer 0 Provenance & Quality Table
    story.append(Paragraph("Layer 0 · Provenance & Input Quality Profile", section_style))
    prov_rows = [
        ["C2PA Status", report.provenance.c2pa_status.value, "Resolution", f"{report.quality_profile.resolution[0]}x{report.quality_profile.resolution[1]}"],
        ["C2PA Signer", report.provenance.c2pa_signer or "None", "Blur / Sharpness", f"{report.quality_profile.blur_score:.2f} (Lap {report.quality_profile.laplacian_variance})"],
        ["Container / Codec", report.provenance.container_codec or "N/A", "Compression", f"{report.quality_profile.compression_severity.value} (blk {report.quality_profile.jpeg_blockiness:.2f})"],
        ["Perceptual Hash", report.provenance.phash or "N/A", "Low-Res / Graphic", f"LowRes={report.quality_profile.is_low_resolution}, Graphic={report.quality_profile.is_screenshot_or_graphic}"],
    ]
    prov_tbl = Table(prov_rows, colWidths=[1.35 * inch, 2.3 * inch, 1.35 * inch, 2.3 * inch])
    prov_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#F4F4F5")),
                ("BACKGROUND", (2, 0), (2, -1), colors.HexColor("#F4F4F5")),
                ("FONTSIZE", (0, 0), (-1, -1), 8),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#D4D4D8")),
                ("PADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    story.append(prov_tbl)

    # Video Telemetry Section if applicable
    if report.video_telemetry is not None:
        vt = report.video_telemetry
        story.append(Paragraph("Layer 2 · Spatio-Temporal Video Telemetry", section_style))
        story.append(
            Paragraph(
                f"Duration: {vt.duration_sec:.2f}s &nbsp;|&nbsp; FPS: {vt.fps:.1f} &nbsp;|&nbsp; "
                f"Sampled Frames: {vt.sampled_frames} &nbsp;|&nbsp; Temporal Coherence: {vt.temporal_consistency_score * 100:.0f}% &nbsp;|&nbsp; "
                f"Face Tracks: {len(vt.face_tracks)}",
                body_style,
            )
        )

    doc.build(story)
    return buf.getvalue()
