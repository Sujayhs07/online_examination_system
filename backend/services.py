import json
import secrets
import sqlite3
from datetime import datetime, timedelta, timezone

from database import utc_iso, utc_now


def format_edt_display(dt: datetime | None = None) -> str:
    edt = (dt or utc_now()) - timedelta(hours=4)
    return edt.strftime("%d %b %Y, %H:%M EDT")


def build_receipt_payload(conn: sqlite3.Connection, attempt: sqlite3.Row, exam: sqlite3.Row) -> dict:
    ans_count = conn.execute(
        "SELECT COUNT(*) AS c FROM attempt_answers WHERE attempt_id = ? AND selected_index IS NOT NULL",
        (attempt["id"],),
    ).fetchone()["c"]
    total_q = attempt["total_questions"] or conn.execute(
        "SELECT COUNT(*) AS c FROM questions WHERE exam_id = ?", (attempt["exam_id"],)
    ).fetchone()["c"]
    marks_scored = attempt["raw_score"] if attempt["raw_score"] is not None else 0.0
    total_marks = attempt["max_score"] if attempt["max_score"] is not None else float(total_q)

    return {
        "attemptId": attempt["id"],
        "examTitle": exam["title"],
        "courseCode": exam["course_code"],
        "receiptId": attempt["receipt_id"],
        "submittedAtLabel": format_edt_display(),
        "answersReceived": ans_count,
        "totalQuestions": total_q,
        "correctCount": attempt["correct_count"],
        "marksScored": int(marks_scored) if float(marks_scored).is_integer() else round(float(marks_scored), 2),
        "totalMarks": int(total_marks) if float(total_marks).is_integer() else round(float(total_marks), 2),
        "strikeCount": attempt["strike_count"],
        "maxStrikes": attempt["max_strikes"],
        "autoSubmitReason": attempt["auto_submit_reason"],
        "status": attempt["status"],
    }


def auto_finalize_if_expired(conn: sqlite3.Connection, attempt: sqlite3.Row) -> sqlite3.Row:
    if attempt["status"] not in ("IN_PROGRESS", "FLAGGED"):
        return attempt
    expires_dt = datetime.strptime(attempt["expires_at"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    if utc_now() <= expires_dt + timedelta(seconds=5):
        return attempt
    return finalize_attempt(conn, attempt["id"], forced_reason="TIMER_EXPIRED")


def finalize_attempt(conn: sqlite3.Connection, attempt_id: str, forced_reason: str | None = None) -> sqlite3.Row:
    attempt = conn.execute("SELECT * FROM exam_attempts WHERE id = ?", (attempt_id,)).fetchone()
    if attempt["submitted_at"]:
        return attempt

    exam = conn.execute("SELECT * FROM exams WHERE id = ?", (attempt["exam_id"],)).fetchone()
    questions = conn.execute("SELECT * FROM questions WHERE exam_id = ? ORDER BY position ASC", (exam["id"],)).fetchall()
    answers = conn.execute("SELECT * FROM attempt_answers WHERE attempt_id = ?", (attempt_id,)).fetchall()
    ans_map = {a["question_id"]: a["selected_index"] for a in answers}

    raw_score = 0.0
    max_score = 0.0
    correct_count = 0
    total_questions = len(questions)
    for q in questions:
        max_score += float(q["points"])
        if ans_map.get(q["id"]) is not None and ans_map.get(q["id"]) == q["correct_index"]:
            raw_score += float(q["points"])
            correct_count += 1

    policy = json.loads(exam["proctoring_policy"])
    threshold = int(policy.get("suspicionThreshold", 60))
    if forced_reason == "THREE_STRIKES":
        final_status = "AUTO_SUBMITTED_STRIKES"
    elif forced_reason == "TERMINATED":
        final_status = "TERMINATED"
    elif attempt["suspicion_score"] >= threshold:
        final_status = "FLAGGED"
    else:
        final_status = "SUBMITTED"

    now = utc_now()
    course_slug = exam["course_code"].replace(" ", "")
    receipt_id = f"{course_slug}-{now.strftime('%y%m%d')}-{secrets.token_hex(2).upper()}"

    conn.execute(
        """
        UPDATE exam_attempts
        SET submitted_at = ?, status = ?, auto_submit_reason = ?, raw_score = ?, max_score = ?,
            correct_count = ?, total_questions = ?, receipt_id = ?
        WHERE id = ?
        """,
        (utc_iso(now), final_status, forced_reason, raw_score, max_score, correct_count, total_questions, receipt_id, attempt_id),
    )

    feedback_note = (
        "Auto-evaluated upon submission."
        if not forced_reason
        else (
            "Auto-submitted after 3 anti-cheating strikes. Evaluated on saved answers."
            if forced_reason == "THREE_STRIKES"
            else f"Auto-submitted ({forced_reason}). Evaluated on saved answers."
        )
    )

    conn.execute("DELETE FROM student_results WHERE attempt_id = ?", (attempt_id,))
    conn.execute(
        """
        INSERT INTO student_results (
            id, student_id, exam_id, course_code, title, submitted_label,
            completed_date, score, max_score, status, feedback, attempt_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'RELEASED', ?, ?)
        """,
        (
            f"res_{attempt_id}",
            attempt["student_id"],
            exam["id"],
            exam["course_code"],
            exam["title"],
            format_edt_display(now),
            now.strftime("%d %b"),
            raw_score,
            max_score,
            feedback_note,
            attempt_id,
        ),
    )
    return conn.execute("SELECT * FROM exam_attempts WHERE id = ?", (attempt_id,)).fetchone()


def re_enable_attempt(conn: sqlite3.Connection, attempt_id: str, teacher_name: str) -> sqlite3.Row:
    """Clears accidental strikes, re-opens an auto-submitted/locked attempt, and restores safe remaining time."""
    att = conn.execute("SELECT * FROM exam_attempts WHERE id = ?", (attempt_id,)).fetchone()
    expires_dt = datetime.strptime(att["expires_at"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    now = utc_now()
    # Ensure student has at least 15 minutes remaining if the timer had expired while locked out
    new_expires = expires_dt if expires_dt > now + timedelta(minutes=10) else now + timedelta(minutes=15)

    conn.execute(
        """
        UPDATE exam_attempts
        SET submitted_at = NULL,
            status = 'IN_PROGRESS',
            auto_submit_reason = NULL,
            strike_count = 0,
            suspicion_score = 0,
            raw_score = NULL,
            correct_count = 0,
            receipt_id = NULL,
            expires_at = ?,
            pending_warning = ?
        WHERE id = ?
        """,
        (
            utc_iso(new_expires),
            f"{teacher_name} cleared your accidental strikes and re-enabled your exam. You may resume now.",
            attempt_id,
        ),
    )
    conn.execute("DELETE FROM student_results WHERE attempt_id = ?", (attempt_id,))
    conn.execute("UPDATE proctoring_events SET resolved = 1 WHERE attempt_id = ?", (attempt_id,))
    conn.execute(
        """
        INSERT INTO proctoring_events (id, attempt_id, event_type, severity, weight_applied, details, resolved, created_at)
        VALUES (?, ?, 'TEACHER_RE_ENABLED', 'INFO', 0, ?, 1, ?)
        """,
        (
            f"evt_{secrets.token_hex(6)}",
            attempt_id,
            f"{teacher_name} reset strikes to 0/3 and re-enabled the student to resume.",
            utc_iso(now),
        ),
    )
    return conn.execute("SELECT * FROM exam_attempts WHERE id = ?", (attempt_id,)).fetchone()


def _col_letter(idx: int) -> str:
    """Convert 1-based column index to Excel column letters (1 -> A, 27 -> AA)."""
    out = []
    while idx > 0:
        idx, rem = divmod(idx - 1, 26)
        out.append(chr(65 + rem))
    return "".join(reversed(out))


def build_xlsx_bytes(headers: list[str], rows: list[list], sheet_name: str = "Grades") -> bytes:
    """Build a valid OpenXML .xlsx workbook using Python's standard library only."""
    import io
    import zipfile
    from xml.sax.saxutils import escape

    all_rows = [headers] + rows
    col_widths = []
    for c_idx in range(len(headers)):
        max_len = max((len(str(r[c_idx])) if c_idx < len(r) and r[c_idx] is not None else 0) for r in all_rows)
        col_widths.append(min(max(max_len + 4, 14), 48))

    cols_xml = "".join(
        f'<col min="{i}" max="{i}" width="{w}" customWidth="1"/>' for i, w in enumerate(col_widths, start=1)
    )

    sheet_rows_xml = []
    for r_idx, row in enumerate(all_rows, start=1):
        cells_xml = []
        style_attr = ' s="1"' if r_idx == 1 else ""
        for c_idx, val in enumerate(row, start=1):
            ref = f"{_col_letter(c_idx)}{r_idx}"
            if r_idx > 1 and isinstance(val, (int, float)) and not isinstance(val, bool):
                cells_xml.append(f'<c r="{ref}" t="n"><v>{val}</v></c>')
            else:
                text = "" if val is None else str(val)
                cells_xml.append(f'<c r="{ref}"{style_attr} t="inlineStr"><is><t xml:space="preserve">{escape(text)}</t></is></c>')
        sheet_rows_xml.append(f'<row r="{r_idx}">{"".join(cells_xml)}</row>')

    sheet_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<sheetViews><sheetView workbookViewId="0">'
        '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>'
        "</sheetView></sheetViews>"
        f"<cols>{cols_xml}</cols>"
        f'<sheetData>{"".join(sheet_rows_xml)}</sheetData>'
        "</worksheet>"
    )

    content_types_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
        "</Types>"
    )

    rels_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
        "</Relationships>"
    )

    workbook_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        f'<sheets><sheet name="{escape(sheet_name)}" sheetId="1" r:id="rId1"/></sheets>'
        "</workbook>"
    )

    workbook_rels_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
        "</Relationships>"
    )

    styles_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<fonts count="2">'
        '<font><sz val="11"/><name val="Calibri"/></font>'
        '<font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>'
        "</fonts>"
        '<fills count="3">'
        '<fill><patternFill patternType="none"/></fill>'
        '<fill><patternFill patternType="gray125"/></fill>'
        '<fill><patternFill patternType="solid"><fgColor rgb="FFEFF6FF"/></patternFill></fill>'
        "</fills>"
        '<borders count="2">'
        "<border><left/><right/><top/><bottom/><diagonal/></border>"
        '<border><left/><right/><top/><bottom style="thin"><color rgb="FFCBD5E1"/></bottom><diagonal/></border>'
        "</borders>"
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
        '<cellXfs count="2">'
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
        '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>'
        "</cellXfs>"
        "</styleSheet>"
    )

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types_xml)
        zf.writestr("_rels/.rels", rels_xml)
        zf.writestr("xl/workbook.xml", workbook_xml)
        zf.writestr("xl/_rels/workbook.xml.rels", workbook_rels_xml)
        zf.writestr("xl/styles.xml", styles_xml)
        zf.writestr("xl/worksheets/sheet1.xml", sheet_xml)
    return buf.getvalue()
