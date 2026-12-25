import csv
import hashlib
import io
import json
import os
import random
import secrets
import smtplib
import sqlite3
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler

from auth import authenticate_user, get_current_user, hash_password, sanitize_user
from config import STRIKE_ELIGIBLE_EVENTS, VIOLATION_WEIGHTS
from database import utc_iso, utc_now
from services import auto_finalize_if_expired, build_receipt_payload, build_xlsx_bytes, finalize_attempt, re_enable_attempt


def _apply_student_subjects(conn: sqlite3.Connection, student_id: str, courses_list: list, custom_subjects: list, department: str) -> None:
    """Enroll student in selected courses and auto-create any manually entered custom subjects."""
    for c_code in courses_list or []:
        code = str(c_code).strip().upper()
        if code:
            conn.execute("INSERT OR IGNORE INTO enrollments (course_code, student_id) VALUES (?, ?)", (code, student_id))

    if not custom_subjects:
        return

    teacher_row = conn.execute("SELECT id FROM users WHERE role = 'TEACHER' ORDER BY rowid ASC LIMIT 1").fetchone()
    default_teacher = teacher_row["id"] if teacher_row else "tea_poornima"

    for raw in custom_subjects:
        if isinstance(raw, dict):
            raw_code = str(raw.get("code", "")).strip()
            raw_name = str(raw.get("name", "")).strip()
        else:
            raw_name = str(raw).strip()
            raw_code = ""

        if not raw_name and not raw_code:
            continue

        code = (raw_code or raw_name).upper()
        name = raw_name or raw_code

        existing_course = conn.execute("SELECT code FROM courses WHERE upper(code) = ?", (code,)).fetchone()
        if not existing_course:
            conn.execute(
                "INSERT INTO courses (code, name, department, teacher_id, enrolled_count) VALUES (?, ?, ?, ?, 1)",
                (code, name, department or "Computer Science & Engineering", default_teacher),
            )
        else:
            code = existing_course["code"]
            conn.execute(
                "UPDATE courses SET enrolled_count = enrolled_count + 1 WHERE code = ?",
                (code,),
            )

        conn.execute("INSERT OR IGNORE INTO enrollments (course_code, student_id) VALUES (?, ?)", (code, student_id))


def json_response(handler: SimpleHTTPRequestHandler, status: int, payload: dict | list) -> None:
    body = json.dumps(payload).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Content-Length", str(len(body)))
    handler.send_header("Cache-Control", "no-store")
    handler.end_headers()
    handler.wfile.write(body)


def handle_get(handler: SimpleHTTPRequestHandler, conn: sqlite3.Connection, path: str, query: dict) -> None:
    if path == "/api/health":
        return json_response(handler, HTTPStatus.OK, {"status": "ok", "utc": utc_iso()})

    user = get_current_user(handler, conn)
    if path == "/api/session":
        demo_users = [
            sanitize_user(r)
            for r in conn.execute(
                "SELECT id, name, email, role, subtitle, department FROM users ORDER BY CASE role WHEN 'STUDENT' THEN 1 WHEN 'TEACHER' THEN 2 ELSE 3 END, rowid ASC"
            ).fetchall()
        ]
        return json_response(handler, HTTPStatus.OK, {"user": sanitize_user(user), "demoUsers": demo_users})

    if not user:
        return json_response(handler, HTTPStatus.UNAUTHORIZED, {"error": "Authentication required"})

    # ---------------- STUDENT ROUTES ----------------
    if path == "/api/student/overview":
        exams = conn.execute(
            """
            SELECT e.*, c.name AS course_name, u.name AS teacher_name,
                   (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id) AS question_count
            FROM exams e
            JOIN courses c ON c.code = e.course_code
            JOIN users u ON u.id = e.teacher_id
            JOIN enrollments en ON en.course_code = e.course_code AND en.student_id = ?
            WHERE e.published = 1 AND e.id != 'exam_chem110_midterm'
            ORDER BY CASE e.status WHEN 'READY' THEN 1 WHEN 'SCHEDULED' THEN 2 ELSE 3 END, e.starts_label
            """,
            (user["id"],),
        ).fetchall()

        upcoming = []
        for ex in exams:
            att = conn.execute(
                "SELECT id, status, submitted_at, receipt_id, raw_score, max_score, strike_count, max_strikes FROM exam_attempts WHERE exam_id = ? AND student_id = ? ORDER BY started_at DESC LIMIT 1",
                (ex["id"], user["id"]),
            ).fetchone()
            item = dict(ex)
            item["proctoring_policy"] = json.loads(ex["proctoring_policy"])
            item["attempt"] = dict(att) if att else None
            upcoming.append(item)

        recent = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM student_results WHERE student_id = ? ORDER BY rowid DESC LIMIT 5",
                (user["id"],),
            ).fetchall()
        ]
        return json_response(
            handler,
            HTTPStatus.OK,
            {
                "student": sanitize_user(user),
                "dateLabel": "Wed, 16 Sep 2026",
                "nextExam": upcoming[0] if upcoming else None,
                "upcomingExams": upcoming,
                "recentActivity": recent,
            },
        )

    if path == "/api/student/exams":
        rows = conn.execute(
            """
            SELECT e.*, c.name AS course_name, u.name AS teacher_name,
                   (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id) AS question_count
            FROM exams e
            JOIN courses c ON c.code = e.course_code
            JOIN users u ON u.id = e.teacher_id
            JOIN enrollments en ON en.course_code = e.course_code AND en.student_id = ?
            WHERE e.published = 1 AND e.id != 'exam_chem110_midterm'
            ORDER BY CASE e.status WHEN 'READY' THEN 1 WHEN 'SCHEDULED' THEN 2 ELSE 3 END
            """,
            (user["id"],),
        ).fetchall()
        result = []
        for ex in rows:
            att = conn.execute(
                "SELECT id, status, started_at, submitted_at, receipt_id, suspicion_score, strike_count, max_strikes, raw_score, max_score, pending_warning FROM exam_attempts WHERE exam_id = ? AND student_id = ? ORDER BY started_at DESC LIMIT 1",
                (ex["id"], user["id"]),
            ).fetchone()
            rr = conn.execute(
                "SELECT * FROM retake_requests WHERE exam_id = ? AND student_id = ? ORDER BY created_at DESC LIMIT 1",
                (ex["id"], user["id"]),
            ).fetchone()
            item = dict(ex)
            item["proctoring_policy"] = json.loads(ex["proctoring_policy"])
            item["attempt"] = dict(att) if att else None
            item["retakeRequest"] = dict(rr) if rr else None
            result.append(item)
        return json_response(handler, HTTPStatus.OK, {"exams": result})

    if path == "/api/student/results":
        rows = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM student_results WHERE student_id = ? ORDER BY rowid DESC",
                (user["id"],),
            ).fetchall()
        ]
        for r in rows:
            if r["status"] != "RELEASED":
                r["score"] = None
        return json_response(handler, HTTPStatus.OK, {"results": rows})

    if path.startswith("/api/student/exams/") and path.endswith("/instructions"):
        exam_id = path.split("/")[4]
        ex = conn.execute(
            """
            SELECT e.*, c.name AS course_name, u.name AS teacher_name,
                   (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id) AS question_count
            FROM exams e
            JOIN courses c ON c.code = e.course_code
            JOIN users u ON u.id = e.teacher_id
            WHERE e.id = ? AND e.published = 1
            """,
            (exam_id,),
        ).fetchone()
        if not ex:
            return json_response(handler, HTTPStatus.NOT_FOUND, {"error": "Exam not found"})
        att = conn.execute(
            "SELECT id, status, started_at, expires_at, submitted_at, receipt_id, raw_score, max_score, strike_count, max_strikes, pending_warning FROM exam_attempts WHERE exam_id = ? AND student_id = ? ORDER BY started_at DESC LIMIT 1",
            (exam_id, user["id"]),
        ).fetchone()
        rr = conn.execute(
            "SELECT * FROM retake_requests WHERE exam_id = ? AND student_id = ? ORDER BY created_at DESC LIMIT 1",
            (exam_id, user["id"]),
        ).fetchone()
        item = dict(ex)
        item["proctoring_policy"] = json.loads(ex["proctoring_policy"])
        item["attempt"] = dict(att) if att else None
        item["retakeRequest"] = dict(rr) if rr else None
        return json_response(handler, HTTPStatus.OK, {"exam": item})

    if path.startswith("/api/student/attempts/") and path.endswith("/receipt"):
        attempt_id = path.split("/")[4]
        att = conn.execute(
            "SELECT * FROM exam_attempts WHERE id = ? AND student_id = ?",
            (attempt_id, user["id"]),
        ).fetchone()
        if not att:
            return json_response(handler, HTTPStatus.NOT_FOUND, {"error": "Receipt not found"})
        ex = conn.execute("SELECT * FROM exams WHERE id = ?", (att["exam_id"],)).fetchone()
        return json_response(handler, HTTPStatus.OK, {"receipt": build_receipt_payload(conn, att, ex)})

    if path == "/api/student/tickets":
        rows = [
            dict(r)
            for r in conn.execute(
                "SELECT * FROM support_tickets WHERE created_by = ? ORDER BY created_at DESC",
                (user["id"],),
            ).fetchall()
        ]
        return json_response(handler, HTTPStatus.OK, {"tickets": rows})

    # ---------------- TEACHER ROUTES ----------------
    if path.startswith("/api/teacher/"):
        if user["role"] != "TEACHER":
            return json_response(handler, HTTPStatus.FORBIDDEN, {"error": "Teacher access required"})

        if path == "/api/teacher/overview":
            course_filter = query.get("course", ["ALL"])[0]
            where_course = ""
            params: list = [user["id"]]
            if course_filter and course_filter != "ALL":
                where_course = " AND e.course_code = ?"
                params.append(course_filter)

            schedule = [
                dict(r)
                for r in conn.execute(
                    f"""
                    SELECT e.*, c.name AS course_name,
                           (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id) AS question_count
                    FROM exams e
                    JOIN courses c ON c.code = e.course_code
                    WHERE e.teacher_id = ? AND e.id != 'exam_chem110_midterm' AND e.id != 'exam_stat202_quiz2' {where_course}
                    ORDER BY CASE e.status WHEN 'READY' THEN 1 WHEN 'SCHEDULED' THEN 2 ELSE 3 END
                    """,
                    params,
                ).fetchall()
            ]

            draft = conn.execute(
                """
                SELECT e.*, (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id) AS question_count
                FROM exams e
                WHERE e.teacher_id = ? AND e.status = 'DRAFT'
                ORDER BY rowid DESC LIMIT 1
                """,
                (user["id"],),
            ).fetchone()

            live_sessions = [
                dict(r)
                for r in conn.execute(
                    f"""
                    SELECT e.*, c.name AS course_name
                    FROM exams e
                    JOIN courses c ON c.code = e.course_code
                    WHERE e.teacher_id = ? AND (e.status = 'LIVE_ATTENTION' OR EXISTS (
                        SELECT 1 FROM exam_attempts a WHERE a.exam_id = e.id AND a.status IN ('IN_PROGRESS', 'FLAGGED', 'AUTO_SUBMITTED_STRIKES')
                    )) {where_course}
                    """,
                    params,
                ).fetchall()
            ]

            incidents = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT pe.*, u.name AS student_name, u.subtitle AS student_subtitle, e.title AS exam_title, e.course_code
                    FROM proctoring_events pe
                    JOIN exam_attempts a ON a.id = pe.attempt_id
                    JOIN exams e ON e.id = a.exam_id
                    JOIN users u ON u.id = a.student_id
                    WHERE pe.resolved = 0
                    ORDER BY pe.created_at DESC LIMIT 8
                    """
                ).fetchall()
            ]

            submissions = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT sr.course_code, sr.title, sr.completed_date,
                           c.name AS course_name,
                           MAX(sr.status) AS status,
                           COUNT(*) AS submitted_rows,
                           c.enrolled_count AS total_candidates
                    FROM student_results sr
                    JOIN courses c ON c.code = sr.course_code
                    GROUP BY sr.title, sr.course_code, sr.completed_date, c.name, c.enrolled_count
                    ORDER BY MAX(sr.rowid) DESC
                    """
                ).fetchall()
            ]
            if course_filter and course_filter != "ALL":
                submissions = [s for s in submissions if s["course_code"] == course_filter]

            counts = {"NEEDS_GRADING": 0, "AWAITING_APPROVAL": 0, "RELEASED": 0}
            for s in submissions:
                st = s["status"]
                if st in ("NEEDS_GRADING", "FLAGGED_REVIEW"):
                    counts["NEEDS_GRADING"] += 1
                elif st == "AWAITING_APPROVAL":
                    counts["AWAITING_APPROVAL"] += 1
                elif st == "RELEASED":
                    counts["RELEASED"] += 1

            teacher_courses = [
                r["code"]
                for r in conn.execute("SELECT code FROM courses WHERE teacher_id = ? ORDER BY rowid ASC", (user["id"],)).fetchall()
            ]

            return json_response(
                handler,
                HTTPStatus.OK,
                {
                    "teacher": sanitize_user(user),
                    "dateLabel": "Wed, 16 Sep 2026",
                    "courses": teacher_courses,
                    "schedule": schedule,
                    "draft": dict(draft) if draft else None,
                    "liveSessions": live_sessions,
                    "incidents": incidents,
                    "submissions": submissions,
                    "gradingQueue": counts,
                },
            )

        if path == "/api/teacher/classes":
            courses = [dict(c) for c in conn.execute("SELECT * FROM courses WHERE teacher_id = ?", (user["id"],)).fetchall()]
            for c in courses:
                c["students"] = [
                    dict(s)
                    for s in conn.execute(
                        """
                        SELECT u.id, u.name, u.email, u.department
                        FROM enrollments en
                        JOIN users u ON u.id = en.student_id
                        WHERE en.course_code = ?
                        """,
                        (c["code"],),
                    ).fetchall()
                ]
            return json_response(handler, HTTPStatus.OK, {"classes": courses})

        if path == "/api/teacher/exams":
            rows = conn.execute(
                """
                SELECT e.*, c.name AS course_name,
                       (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id) AS question_count
                FROM exams e
                JOIN courses c ON c.code = e.course_code
                WHERE e.teacher_id = ?
                ORDER BY e.rowid ASC
                """,
                (user["id"],),
            ).fetchall()
            exams_out = []
            for r in rows:
                item = dict(r)
                item["proctoring_policy"] = json.loads(r["proctoring_policy"])
                exams_out.append(item)
            return json_response(handler, HTTPStatus.OK, {"exams": exams_out})

        if path.startswith("/api/teacher/exams/"):
            exam_id = path.split("/")[4]
            ex = conn.execute("SELECT * FROM exams WHERE id = ? AND teacher_id = ?", (exam_id, user["id"])).fetchone()
            if not ex:
                return json_response(handler, HTTPStatus.NOT_FOUND, {"error": "Exam not found"})
            qs = [dict(q) for q in conn.execute("SELECT * FROM questions WHERE exam_id = ? ORDER BY position ASC", (exam_id,)).fetchall()]
            for q in qs:
                q["options"] = json.loads(q["options_json"])
            item = dict(ex)
            item["proctoring_policy"] = json.loads(ex["proctoring_policy"])
            item["questions"] = qs
            return json_response(handler, HTTPStatus.OK, {"exam": item})

        if path == "/api/teacher/live":
            attempts = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT a.*, e.title AS exam_title, e.course_code, u.name AS student_name, u.email AS student_email,
                           (SELECT COUNT(*) FROM attempt_answers aa WHERE aa.attempt_id = a.id AND aa.selected_index IS NOT NULL) AS answered_count,
                           (SELECT COUNT(*) FROM questions q WHERE q.exam_id = a.exam_id) AS total_questions
                    FROM exam_attempts a
                    JOIN exams e ON e.id = a.exam_id
                    JOIN users u ON u.id = a.student_id
                    ORDER BY a.strike_count DESC, a.suspicion_score DESC, a.started_at DESC
                    """
                ).fetchall()
            ]
            events = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT pe.*, u.name AS student_name, e.title AS exam_title, e.course_code
                    FROM proctoring_events pe
                    JOIN exam_attempts a ON a.id = pe.attempt_id
                    JOIN exams e ON e.id = a.exam_id
                    JOIN users u ON u.id = a.student_id
                    ORDER BY pe.created_at DESC LIMIT 40
                    """
                ).fetchall()
            ]
            retake_requests = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT rr.*, u.name AS student_name, u.email AS student_email, e.title AS exam_title, e.course_code
                    FROM retake_requests rr
                    JOIN users u ON u.id = rr.student_id
                    JOIN exams e ON e.id = rr.exam_id
                    WHERE e.teacher_id = ? AND rr.target_role IN ('TEACHER', 'BOTH')
                    ORDER BY CASE rr.status WHEN 'PENDING' THEN 1 ELSE 2 END, rr.created_at DESC LIMIT 30
                    """,
                    (user["id"],),
                ).fetchall()
            ]
            return json_response(handler, HTTPStatus.OK, {"attempts": attempts, "events": events, "retakeRequests": retake_requests})

        if path == "/api/teacher/notifications":
            retakes = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT rr.*, u.name AS student_name, u.email AS student_email, e.title AS exam_title, e.course_code
                    FROM retake_requests rr
                    JOIN users u ON u.id = rr.student_id
                    JOIN exams e ON e.id = rr.exam_id
                    WHERE e.teacher_id = ? AND rr.status = 'PENDING' AND rr.target_role IN ('TEACHER', 'BOTH')
                    ORDER BY rr.created_at DESC
                    """,
                    (user["id"],),
                ).fetchall()
            ]
            events = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT pe.*, u.name AS student_name, e.title AS exam_title, e.course_code
                    FROM proctoring_events pe
                    JOIN exam_attempts a ON a.id = pe.attempt_id
                    JOIN exams e ON e.id = a.exam_id
                    JOIN users u ON u.id = a.student_id
                    WHERE pe.resolved = 0
                    ORDER BY pe.created_at DESC LIMIT 10
                    """
                ).fetchall()
            ]
            return json_response(
                handler,
                HTTPStatus.OK,
                {"retakeRequests": retakes, "events": events, "unreadCount": len(retakes) + len(events)},
            )

        if path == "/api/teacher/grading/export":
            rows = conn.execute(
                """
                SELECT sr.course_code, sr.title, u.name AS student_name, u.email,
                       sr.submitted_label, sr.score, sr.max_score, sr.status, sr.feedback,
                       COALESCE(a.strike_count, 0) AS strike_count,
                       COALESCE(a.max_strikes, 3) AS max_strikes
                FROM student_results sr
                JOIN users u ON u.id = sr.student_id
                LEFT JOIN exam_attempts a ON a.id = sr.attempt_id
                ORDER BY sr.course_code, sr.title
                """
            ).fetchall()
            headers = ["Course", "Assessment", "Student", "Email", "Submitted", "Score", "Max Score", "Strikes", "Status", "Feedback"]
            excel_rows = [
                [
                    r["course_code"],
                    r["title"],
                    r["student_name"],
                    r["email"],
                    r["submitted_label"],
                    r["score"] if r["score"] is not None else "",
                    r["max_score"],
                    f"{r['strike_count']} / {r['max_strikes']}",
                    r["status"],
                    r["feedback"],
                ]
                for r in rows
            ]
            data = build_xlsx_bytes(headers, excel_rows, sheet_name="Grades")
            handler.send_response(HTTPStatus.OK)
            handler.send_header("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
            handler.send_header("Content-Disposition", 'attachment; filename="westbridge_grades_export.xlsx"')
            handler.send_header("Content-Length", str(len(data)))
            handler.end_headers()
            handler.wfile.write(data)
            return

        if path == "/api/teacher/grading":
            rows = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT sr.*, u.name AS student_name, u.email AS student_email,
                           a.suspicion_score, a.strike_count, a.max_strikes, a.receipt_id, a.status AS attempt_status
                    FROM student_results sr
                    JOIN users u ON u.id = sr.student_id
                    LEFT JOIN exam_attempts a ON a.id = sr.attempt_id
                    ORDER BY sr.rowid DESC
                    """
                ).fetchall()
            ]
            for row in rows:
                if row["attempt_id"]:
                    row["events"] = [
                        dict(ev)
                        for ev in conn.execute(
                            "SELECT * FROM proctoring_events WHERE attempt_id = ? ORDER BY created_at DESC",
                            (row["attempt_id"],),
                        ).fetchall()
                    ]
                else:
                    row["events"] = []
            return json_response(handler, HTTPStatus.OK, {"submissions": rows})

        if path == "/api/teacher/preferences":
            pref = conn.execute("SELECT * FROM teacher_preferences WHERE teacher_id = ?", (user["id"],)).fetchone()
            return json_response(handler, HTTPStatus.OK, {"preferences": dict(pref) if pref else {}})

        if path == "/api/teacher/tickets":
            rows = [
                dict(r)
                for r in conn.execute(
                    "SELECT * FROM support_tickets WHERE created_by = ? ORDER BY created_at DESC",
                    (user["id"],),
                ).fetchall()
            ]
            return json_response(handler, HTTPStatus.OK, {"tickets": rows})

    # ---------------- ADMIN ROUTES ----------------
    if path.startswith("/api/admin/"):
        if user["role"] != "ADMIN":
            return json_response(handler, HTTPStatus.FORBIDDEN, {"error": "Admin access required"})

        if path == "/api/admin/overview":
            upcoming_exams = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT e.*, c.name AS course_name, u.name AS teacher_name,
                           (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id) AS question_count
                    FROM exams e
                    JOIN courses c ON c.code = e.course_code
                    JOIN users u ON u.id = e.teacher_id
                    WHERE e.id != 'exam_chem110_midterm'
                    ORDER BY CASE e.status WHEN 'READY' THEN 1 WHEN 'SCHEDULED' THEN 2 ELSE 3 END
                    """
                ).fetchall()
            ]
            readiness_items = [e for e in upcoming_exams if not e["published"] or e["status"] == "DRAFT"]

            active_sessions = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT e.*, c.name AS course_name, u.name AS teacher_name
                    FROM exams e
                    JOIN courses c ON c.code = e.course_code
                    JOIN users u ON u.id = e.teacher_id
                    WHERE e.status = 'LIVE_ATTENTION' OR EXISTS (
                        SELECT 1 FROM exam_attempts a WHERE a.exam_id = e.id AND a.status IN ('IN_PROGRESS', 'FLAGGED', 'AUTO_SUBMITTED_STRIKES')
                    )
                    """
                ).fetchall()
            ]

            incidents = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT pe.*, u.name AS student_name, u.subtitle AS student_subtitle, e.title AS exam_title, e.course_code
                    FROM proctoring_events pe
                    JOIN exam_attempts a ON a.id = pe.attempt_id
                    JOIN exams e ON e.id = a.exam_id
                    JOIN users u ON u.id = a.student_id
                    WHERE pe.resolved = 0
                    ORDER BY pe.created_at DESC LIMIT 10
                    """
                ).fetchall()
            ]

            completed_rows = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT sr.course_code, sr.title, sr.completed_date,
                           c.name AS course_name,
                           MAX(sr.status) AS status,
                           COUNT(*) AS submitted_rows,
                           c.enrolled_count AS total_candidates
                    FROM student_results sr
                    JOIN courses c ON c.code = sr.course_code
                    GROUP BY sr.title, sr.course_code, sr.completed_date, c.name, c.enrolled_count
                    ORDER BY MAX(sr.rowid) DESC
                    """
                ).fetchall()
            ]

            release_queue = {"READY_TO_RELEASE": 0, "FLAGGED_FOR_REVIEW": 0, "GRADING_IN_PROGRESS": 0}
            for row in completed_rows:
                st = row["status"]
                if st in ("AWAITING_APPROVAL", "RELEASED"):
                    release_queue["READY_TO_RELEASE"] += 1
                elif st == "FLAGGED_REVIEW":
                    release_queue["FLAGGED_FOR_REVIEW"] += 1
                else:
                    release_queue["GRADING_IN_PROGRESS"] += 1

            user_counts = {
                "students": conn.execute("SELECT COUNT(*) AS c FROM users WHERE role = 'STUDENT'").fetchone()["c"],
                "teachers": conn.execute("SELECT COUNT(*) AS c FROM users WHERE role = 'TEACHER'").fetchone()["c"],
                "admins": conn.execute("SELECT COUNT(*) AS c FROM users WHERE role = 'ADMIN'").fetchone()["c"],
                "courses": conn.execute("SELECT COUNT(*) AS c FROM courses").fetchone()["c"],
                "openTickets": conn.execute("SELECT COUNT(*) AS c FROM support_tickets WHERE status != 'RESOLVED'").fetchone()["c"],
            }
            settings = conn.execute("SELECT * FROM institution_settings WHERE id = 'default'").fetchone()

            return json_response(
                handler,
                HTTPStatus.OK,
                {
                    "admin": sanitize_user(user),
                    "dateLabel": "Wed, 16 Sep 2026",
                    "upcomingExams": upcoming_exams,
                    "readinessItems": readiness_items,
                    "activeSessions": active_sessions,
                    "incidents": incidents,
                    "completedAssessments": completed_rows,
                    "releaseQueue": release_queue,
                    "counts": user_counts,
                    "settings": dict(settings) if settings else {},
                },
            )

        if path == "/api/admin/users":
            users_rows = [
                sanitize_user(r)
                for r in conn.execute(
                    "SELECT id, name, email, role, subtitle, department FROM users ORDER BY CASE role WHEN 'ADMIN' THEN 1 WHEN 'TEACHER' THEN 2 ELSE 3 END, name ASC"
                ).fetchall()
            ]
            for u in users_rows:
                if u["role"] == "STUDENT":
                    u["courses"] = [
                        r["course_code"]
                        for r in conn.execute("SELECT course_code FROM enrollments WHERE student_id = ?", (u["id"],)).fetchall()
                    ]
                elif u["role"] == "TEACHER":
                    u["courses"] = [
                        r["code"]
                        for r in conn.execute("SELECT code FROM courses WHERE teacher_id = ?", (u["id"],)).fetchall()
                    ]
                else:
                    u["courses"] = []

            courses = [dict(c) for c in conn.execute("SELECT code, name, department, teacher_id, enrolled_count FROM courses ORDER BY rowid ASC").fetchall()]
            return json_response(handler, HTTPStatus.OK, {"users": users_rows, "courses": courses})

        if path == "/api/admin/exams":
            rows = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT e.*, c.name AS course_name, u.name AS teacher_name,
                           (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id) AS question_count
                    FROM exams e
                    JOIN courses c ON c.code = e.course_code
                    JOIN users u ON u.id = e.teacher_id
                    ORDER BY e.rowid ASC
                    """
                ).fetchall()
            ]
            for r in rows:
                r["proctoring_policy"] = json.loads(r["proctoring_policy"])
            teachers = [sanitize_user(t) for t in conn.execute("SELECT id, name, email, role, subtitle, department FROM users WHERE role = 'TEACHER'").fetchall()]
            courses = [dict(c) for c in conn.execute("SELECT code, name FROM courses ORDER BY rowid ASC").fetchall()]
            return json_response(handler, HTTPStatus.OK, {"exams": rows, "teachers": teachers, "courses": courses})

        if path == "/api/admin/live":
            attempts = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT a.*, e.title AS exam_title, e.course_code, u.name AS student_name, u.email AS student_email,
                           (SELECT COUNT(*) FROM attempt_answers aa WHERE aa.attempt_id = a.id AND aa.selected_index IS NOT NULL) AS answered_count,
                           (SELECT COUNT(*) FROM questions q WHERE q.exam_id = a.exam_id) AS total_questions
                    FROM exam_attempts a
                    JOIN exams e ON e.id = a.exam_id
                    JOIN users u ON u.id = a.student_id
                    ORDER BY a.strike_count DESC, a.suspicion_score DESC, a.started_at DESC
                    """
                ).fetchall()
            ]
            events = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT pe.*, u.name AS student_name, e.title AS exam_title, e.course_code
                    FROM proctoring_events pe
                    JOIN exam_attempts a ON a.id = pe.attempt_id
                    JOIN exams e ON e.id = a.exam_id
                    JOIN users u ON u.id = a.student_id
                    ORDER BY pe.created_at DESC LIMIT 50
                    """
                ).fetchall()
            ]
            retake_requests = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT rr.*, u.name AS student_name, u.email AS student_email, e.title AS exam_title, e.course_code
                    FROM retake_requests rr
                    JOIN users u ON u.id = rr.student_id
                    JOIN exams e ON e.id = rr.exam_id
                    WHERE rr.target_role IN ('ADMIN', 'BOTH')
                    ORDER BY CASE rr.status WHEN 'PENDING' THEN 1 ELSE 2 END, rr.created_at DESC LIMIT 40
                    """
                ).fetchall()
            ]
            return json_response(handler, HTTPStatus.OK, {"attempts": attempts, "events": events, "retakeRequests": retake_requests})

        if path == "/api/admin/notifications":
            retakes = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT rr.*, u.name AS student_name, u.email AS student_email, e.title AS exam_title, e.course_code
                    FROM retake_requests rr
                    JOIN users u ON u.id = rr.student_id
                    JOIN exams e ON e.id = rr.exam_id
                    WHERE rr.status = 'PENDING' AND rr.target_role IN ('ADMIN', 'BOTH')
                    ORDER BY rr.created_at DESC
                    """
                ).fetchall()
            ]
            events = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT pe.*, u.name AS student_name, e.title AS exam_title, e.course_code
                    FROM proctoring_events pe
                    JOIN exam_attempts a ON a.id = pe.attempt_id
                    JOIN exams e ON e.id = a.exam_id
                    JOIN users u ON u.id = a.student_id
                    WHERE pe.resolved = 0
                    ORDER BY pe.created_at DESC LIMIT 10
                    """
                ).fetchall()
            ]
            open_tickets = conn.execute("SELECT COUNT(*) AS c FROM support_tickets WHERE status != 'RESOLVED'").fetchone()["c"]
            return json_response(
                handler,
                HTTPStatus.OK,
                {
                    "retakeRequests": retakes,
                    "events": events,
                    "openTicketsCount": open_tickets,
                    "unreadCount": len(retakes) + len(events) + open_tickets,
                },
            )

        if path == "/api/admin/results/export":
            rows = conn.execute(
                """
                SELECT sr.course_code, sr.title, u.name AS student_name, u.email,
                       sr.submitted_label, sr.score, sr.max_score, sr.status, sr.feedback,
                       COALESCE(a.strike_count, 0) AS strike_count,
                       COALESCE(a.max_strikes, 3) AS max_strikes
                FROM student_results sr
                JOIN users u ON u.id = sr.student_id
                LEFT JOIN exam_attempts a ON a.id = sr.attempt_id
                ORDER BY sr.course_code, sr.title
                """
            ).fetchall()
            headers = ["Course", "Assessment", "Student", "Email", "Submitted", "Score", "Max Score", "Strikes", "Status", "Feedback"]
            excel_rows = [
                [
                    r["course_code"],
                    r["title"],
                    r["student_name"],
                    r["email"],
                    r["submitted_label"],
                    r["score"] if r["score"] is not None else "",
                    r["max_score"],
                    f"{r['strike_count']} / {r['max_strikes']}",
                    r["status"],
                    r["feedback"],
                ]
                for r in rows
            ]
            data = build_xlsx_bytes(headers, excel_rows, sheet_name="Institution Results")
            handler.send_response(HTTPStatus.OK)
            handler.send_header("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
            handler.send_header("Content-Disposition", 'attachment; filename="westbridge_institution_results.xlsx"')
            handler.send_header("Content-Length", str(len(data)))
            handler.end_headers()
            handler.wfile.write(data)
            return

        if path == "/api/admin/results":
            rows = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT sr.*, u.name AS student_name, u.email AS student_email,
                           a.suspicion_score, a.strike_count, a.max_strikes, a.status AS attempt_status
                    FROM student_results sr
                    JOIN users u ON u.id = sr.student_id
                    LEFT JOIN exam_attempts a ON a.id = sr.attempt_id
                    ORDER BY sr.rowid DESC
                    """
                ).fetchall()
            ]
            return json_response(handler, HTTPStatus.OK, {"results": rows})

        if path == "/api/admin/settings":
            settings = conn.execute("SELECT * FROM institution_settings WHERE id = 'default'").fetchone()
            return json_response(handler, HTTPStatus.OK, {"settings": dict(settings) if settings else {}})

        if path == "/api/admin/tickets":
            rows = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT t.*, u.name AS reporter_name, u.email AS reporter_email, u.department AS reporter_department
                    FROM support_tickets t
                    JOIN users u ON u.id = t.created_by
                    ORDER BY CASE t.status WHEN 'OPEN' THEN 1 WHEN 'IN_REVIEW' THEN 2 ELSE 3 END, t.created_at DESC
                    """
                ).fetchall()
            ]
            return json_response(handler, HTTPStatus.OK, {"tickets": rows})

    return json_response(handler, HTTPStatus.NOT_FOUND, {"error": "Endpoint not found"})


def handle_mutation(handler: SimpleHTTPRequestHandler, conn: sqlite3.Connection, method: str, path: str, body: dict) -> None:
    if path == "/api/auth/login" and method == "POST":
        code, payload = authenticate_user(conn, body)
        return json_response(handler, code, payload)

    if path == "/api/auth/admin-forgot-otp" and method == "POST":
        email = str(body.get("email", "")).strip().lower()
        if not email:
            return json_response(handler, HTTPStatus.BAD_REQUEST, {"error": "Admin email is required"})
        admin_user = conn.execute(
            "SELECT id, name, email, role FROM users WHERE lower(email) = ? AND role = 'ADMIN'",
            (email,),
        ).fetchone()
        if not admin_user:
            return json_response(handler, HTTPStatus.NOT_FOUND, {"error": "No Admin account found with that email"})

        otp_code = f"{100000 + secrets.randbelow(900000)}"
        otp_hash = hashlib.sha256(f"secureexam_otp::{email}::{otp_code}".encode("utf-8")).hexdigest()
        now = utc_now()
        expires = now + timedelta(minutes=10)

        conn.execute("UPDATE admin_password_otps SET used = 1 WHERE lower(email) = ? AND used = 0", (email,))
        conn.execute(
            "INSERT INTO admin_password_otps (id, email, otp_hash, expires_at, attempts, used, created_at) VALUES (?, ?, ?, ?, 0, 0, ?)",
            (f"otp_{secrets.token_hex(6)}", email, otp_hash, utc_iso(expires), utc_iso(now)),
        )
        conn.commit()

        smtp_host = os.environ.get("SMTP_HOST", "").strip()
        smtp_user = os.environ.get("SMTP_USER", "").strip()
        smtp_pass = os.environ.get("SMTP_PASS", "").strip()
        delivery_mode = "DEMO_MAILBOX"
        if smtp_host and smtp_user and smtp_pass:
            try:
                smtp_port = int(os.environ.get("SMTP_PORT", "587"))
                msg = EmailMessage()
                msg["Subject"] = "SecureExam Admin Password Recovery OTP"
                msg["From"] = smtp_user
                msg["To"] = admin_user["email"]
                msg.set_content(f"Your SecureExam Admin password reset OTP is: {otp_code}\nThis code expires in 10 minutes.")
                with smtplib.SMTP(smtp_host, smtp_port, timeout=8) as server:
                    server.starttls()
                    server.login(smtp_user, smtp_pass)
                    server.send_message(msg)
                delivery_mode = "SMTP"
            except Exception:
                delivery_mode = "DEMO_MAILBOX"

        print(f"[SecureExam OTP] Admin recovery OTP for {admin_user['email']}: {otp_code}", flush=True)
        payload = {
            "sent": True,
            "email": admin_user["email"],
            "expiresInMinutes": 10,
            "deliveryMode": delivery_mode,
            "message": f"6-digit OTP sent to {admin_user['email']}. Valid for 10 minutes.",
        }
        if delivery_mode == "DEMO_MAILBOX":
            payload["demoOtp"] = otp_code
        return json_response(handler, HTTPStatus.OK, payload)

    if path == "/api/auth/admin-reset-password" and method == "POST":
        email = str(body.get("email", "")).strip().lower()
        otp_code = str(body.get("otp", "")).strip()
        new_password = str(body.get("newPassword", ""))

        if not email or not otp_code or not new_password:
            return json_response(handler, HTTPStatus.BAD_REQUEST, {"error": "Email, OTP, and new password are required"})
        if len(new_password) < 6:
            return json_response(handler, HTTPStatus.BAD_REQUEST, {"error": "New password must be at least 6 characters"})

        admin_user = conn.execute(
            "SELECT id, email FROM users WHERE lower(email) = ? AND role = 'ADMIN'",
            (email,),
        ).fetchone()
        if not admin_user:
            return json_response(handler, HTTPStatus.NOT_FOUND, {"error": "Admin account not found"})

        otp_row = conn.execute(
            "SELECT * FROM admin_password_otps WHERE lower(email) = ? AND used = 0 ORDER BY created_at DESC LIMIT 1",
            (email,),
        ).fetchone()
        if not otp_row:
            return json_response(handler, HTTPStatus.BAD_REQUEST, {"error": "No active OTP found. Request a new OTP."})

        expires_dt = datetime.strptime(otp_row["expires_at"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
        if utc_now() > expires_dt:
            conn.execute("UPDATE admin_password_otps SET used = 1 WHERE id = ?", (otp_row["id"],))
            conn.commit()
            return json_response(handler, HTTPStatus.BAD_REQUEST, {"error": "OTP expired. Please request a new OTP."})

        if int(otp_row["attempts"]) >= 5:
            conn.execute("UPDATE admin_password_otps SET used = 1 WHERE id = ?", (otp_row["id"],))
            conn.commit()
            return json_response(handler, HTTPStatus.TOO_MANY_REQUESTS, {"error": "Too many failed OTP attempts. Request a new OTP."})

        expected_hash = hashlib.sha256(f"secureexam_otp::{email}::{otp_code}".encode("utf-8")).hexdigest()
        if not secrets.compare_digest(expected_hash, otp_row["otp_hash"]):
            conn.execute("UPDATE admin_password_otps SET attempts = attempts + 1 WHERE id = ?", (otp_row["id"],))
            conn.commit()
            return json_response(handler, HTTPStatus.UNAUTHORIZED, {"error": "Invalid OTP code. Please check and try again."})

        conn.execute("UPDATE admin_password_otps SET used = 1 WHERE id = ?", (otp_row["id"],))
        conn.execute("UPDATE users SET password_hash = ? WHERE id = ?", (hash_password(new_password), admin_user["id"]))
        conn.execute("DELETE FROM auth_sessions WHERE user_id = ?", (admin_user["id"],))
        conn.commit()
        return json_response(handler, HTTPStatus.OK, {"reset": True, "message": "Admin password updated successfully."})

    if path == "/api/auth/logout" and method == "POST":
        auth = handler.headers.get("Authorization", "")
        if auth.startswith("Bearer "):
            conn.execute("DELETE FROM auth_sessions WHERE token = ?", (auth[7:].strip(),))
            conn.commit()
        return json_response(handler, HTTPStatus.OK, {"loggedOut": True})

    user = get_current_user(handler, conn)
    if not user:
        return json_response(handler, HTTPStatus.UNAUTHORIZED, {"error": "Authentication required"})

    # ---------------- STUDENT MUTATIONS ----------------
    if path.startswith("/api/student/exams/") and path.endswith("/start") and method == "POST":
        exam_id = path.split("/")[4]
        ex = conn.execute("SELECT * FROM exams WHERE id = ? AND published = 1", (exam_id,)).fetchone()
        if not ex:
            return json_response(handler, HTTPStatus.NOT_FOUND, {"error": "Exam not found"})

        policy = json.loads(ex["proctoring_policy"])
        max_strikes = int(policy.get("maxStrikes", 3))
        force_new_session = bool(body.get("takeoverSession", True))

        existing = conn.execute(
            "SELECT * FROM exam_attempts WHERE exam_id = ? AND student_id = ? ORDER BY started_at DESC LIMIT 1",
            (exam_id, user["id"]),
        ).fetchone()

        if existing and existing["submitted_at"]:
            approved_retake = conn.execute(
                "SELECT id, updated_at FROM retake_requests WHERE exam_id = ? AND student_id = ? AND status = 'APPROVED' ORDER BY updated_at DESC LIMIT 1",
                (exam_id, user["id"]),
            ).fetchone()
            if approved_retake and (not existing["started_at"] or existing["started_at"] < approved_retake["updated_at"]):
                conn.execute("DELETE FROM student_results WHERE attempt_id = ?", (existing["id"],))
                conn.execute("DELETE FROM exam_attempts WHERE id = ?", (existing["id"],))
                existing = None
            else:
                return json_response(
                    handler,
                    HTTPStatus.FORBIDDEN,
                    {"error": "Retake permission required. Request approval from your Teacher or Admin.", "attempt": dict(existing)},
                )

        raw_questions = conn.execute("SELECT * FROM questions WHERE exam_id = ? ORDER BY position ASC", (exam_id,)).fetchall()
        if not raw_questions:
            return json_response(handler, HTTPStatus.BAD_REQUEST, {"error": "This exam has no questions configured yet."})

        if existing:
            existing = auto_finalize_if_expired(conn, existing)
            if existing["submitted_at"]:
                conn.commit()
                return json_response(handler, HTTPStatus.CONFLICT, {"error": "Exam timer expired", "attempt": dict(existing)})
            new_session_token = secrets.token_hex(12)
            if force_new_session and body.get("fromNewTab"):
                conn.execute(
                    """
                    INSERT INTO proctoring_events (id, attempt_id, event_type, severity, weight_applied, details, created_at)
                    VALUES (?, ?, 'DUPLICATE_SESSION', 'RED', ?, 'Second browser session requested takeover', ?)
                    """,
                    (f"evt_{secrets.token_hex(6)}", existing["id"], VIOLATION_WEIGHTS["DUPLICATE_SESSION"], utc_iso()),
                )
                conn.execute(
                    "UPDATE exam_attempts SET active_session_token = ?, suspicion_score = suspicion_score + ?, strike_count = strike_count + 1 WHERE id = ?",
                    (new_session_token, VIOLATION_WEIGHTS["DUPLICATE_SESSION"], existing["id"]),
                )
            else:
                conn.execute(
                    "UPDATE exam_attempts SET active_session_token = ? WHERE id = ?",
                    (new_session_token, existing["id"]),
                )
            attempt = conn.execute("SELECT * FROM exam_attempts WHERE id = ?", (existing["id"],)).fetchone()
        else:
            attempt_id = f"att_{secrets.token_hex(6)}"
            session_token = secrets.token_hex(12)
            now = utc_now()
            expires = now + timedelta(minutes=int(ex["duration_minutes"]))
            q_ids = [q["id"] for q in raw_questions]
            if policy.get("shuffleQuestions"):
                random.shuffle(q_ids)

            opt_maps = {}
            for q in raw_questions:
                opts = json.loads(q["options_json"])
                indices = list(range(len(opts)))
                if policy.get("shuffleOptions"):
                    random.shuffle(indices)
                opt_maps[q["id"]] = indices

            conn.execute(
                """
                INSERT INTO exam_attempts (
                    id, exam_id, student_id, active_session_token, started_at, expires_at,
                    status, suspicion_score, strike_count, max_strikes, max_score, total_questions,
                    question_order_json, option_maps_json
                ) VALUES (?, ?, ?, ?, ?, ?, 'IN_PROGRESS', 0, 0, ?, ?, ?, ?, ?)
                """,
                (
                    attempt_id,
                    exam_id,
                    user["id"],
                    session_token,
                    utc_iso(now),
                    utc_iso(expires),
                    max_strikes,
                    sum(q["points"] for q in raw_questions),
                    len(raw_questions),
                    json.dumps(q_ids),
                    json.dumps(opt_maps),
                ),
            )
            attempt = conn.execute("SELECT * FROM exam_attempts WHERE id = ?", (attempt_id,)).fetchone()

        conn.commit()

        q_by_id = {q["id"]: q for q in raw_questions}
        order = json.loads(attempt["question_order_json"])
        opt_maps = json.loads(attempt["option_maps_json"])
        saved_rows = conn.execute("SELECT * FROM attempt_answers WHERE attempt_id = ?", (attempt["id"],)).fetchall()
        saved_map = {r["question_id"]: dict(r) for r in saved_rows}

        student_questions = []
        for display_idx, qid in enumerate(order, start=1):
            q = q_by_id.get(qid)
            if not q:
                continue
            orig_opts = json.loads(q["options_json"])
            perm = opt_maps.get(qid, list(range(len(orig_opts))))
            mapped_opts = [{"optionKey": orig_idx, "text": orig_opts[orig_idx]} for orig_idx in perm]
            sv = saved_map.get(qid, {})
            student_questions.append(
                {
                    "id": q["id"],
                    "number": display_idx,
                    "question_type": q["question_type"],
                    "prompt": q["prompt"],
                    "points": q["points"],
                    "options": mapped_opts,
                    "selectedIndex": sv.get("selected_index"),
                    "isFlagged": bool(sv.get("is_flagged", 0)),
                }
            )

        expires_dt = datetime.strptime(attempt["expires_at"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
        remaining_sec = max(0, int((expires_dt - utc_now()).total_seconds()))

        return json_response(
            handler,
            HTTPStatus.OK,
            {
                "attempt": {
                    "id": attempt["id"],
                    "examId": attempt["exam_id"],
                    "sessionToken": attempt["active_session_token"],
                    "startedAt": attempt["started_at"],
                    "expiresAt": attempt["expires_at"],
                    "remainingSeconds": remaining_sec,
                    "status": attempt["status"],
                    "suspicionScore": attempt["suspicion_score"],
                    "strikeCount": attempt["strike_count"],
                    "maxStrikes": attempt["max_strikes"],
                    "pendingWarning": attempt["pending_warning"],
                },
                "exam": {
                    "id": ex["id"],
                    "title": ex["title"],
                    "courseCode": ex["course_code"],
                    "durationMinutes": ex["duration_minutes"],
                    "policy": policy,
                },
                "questions": student_questions,
            },
        )

    if path.startswith("/api/student/exams/") and path.endswith("/request-retake") and method == "POST":
        exam_id = path.split("/")[4]
        ex = conn.execute("SELECT * FROM exams WHERE id = ? AND published = 1", (exam_id,)).fetchone()
        if not ex:
            return json_response(handler, HTTPStatus.NOT_FOUND, {"error": "Exam not found"})
        att = conn.execute(
            "SELECT * FROM exam_attempts WHERE exam_id = ? AND student_id = ? AND submitted_at IS NOT NULL ORDER BY started_at DESC LIMIT 1",
            (exam_id, user["id"]),
        ).fetchone()
        if not att:
            return json_response(handler, HTTPStatus.BAD_REQUEST, {"error": "No submitted attempt found to request a retake for."})

        pending = conn.execute(
            "SELECT id FROM retake_requests WHERE exam_id = ? AND student_id = ? AND status = 'PENDING'",
            (exam_id, user["id"]),
        ).fetchone()
        if pending:
            return json_response(handler, HTTPStatus.CONFLICT, {"error": "You already have a pending retake request for this exam."})

        reason = str(body.get("reason", "")).strip()
        if not reason:
            return json_response(handler, HTTPStatus.BAD_REQUEST, {"error": "Please provide a reason for requesting a retake."})
        target_role = str(body.get("targetRole", "BOTH")).upper()
        if target_role not in ("TEACHER", "ADMIN", "BOTH"):
            target_role = "BOTH"

        rid = f"ret_{secrets.token_hex(5)}"
        now_str = utc_iso()
        conn.execute(
            """
            INSERT INTO retake_requests (id, exam_id, student_id, attempt_id, target_role, reason, status, reviewed_by, review_note, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, 'PENDING', '', '', ?, ?)
            """,
            (rid, exam_id, user["id"], att["id"], target_role, reason, now_str, now_str),
        )
        conn.commit()
        created = dict(conn.execute("SELECT * FROM retake_requests WHERE id = ?", (rid,)).fetchone())
        return json_response(handler, HTTPStatus.CREATED, {"retakeRequest": created})

    if path.startswith("/api/student/attempts/"):
        parts = path.split("/")
        attempt_id = parts[4]
        action = parts[5] if len(parts) > 5 else ""

        att = conn.execute("SELECT * FROM exam_attempts WHERE id = ? AND student_id = ?", (attempt_id, user["id"])).fetchone()
        if not att:
            return json_response(handler, HTTPStatus.NOT_FOUND, {"error": "Attempt not found"})

        session_token = body.get("sessionToken") or handler.headers.get("X-Attempt-Session", "")
        if session_token and att["active_session_token"] != session_token:
            return json_response(
                handler,
                HTTPStatus.CONFLICT,
                {"error": "SESSION_CONFLICT", "message": "This exam was opened in another browser tab or device."},
            )

        att = auto_finalize_if_expired(conn, att)
        if att["submitted_at"] and action != "receipt":
            conn.commit()
            ex = conn.execute("SELECT * FROM exams WHERE id = ?", (att["exam_id"],)).fetchone()
            return json_response(handler, HTTPStatus.OK, {"autoSubmitted": True, "status": att["status"], "receipt": build_receipt_payload(conn, att, ex)})

        if action == "heartbeat" and method == "POST":
            expires_dt = datetime.strptime(att["expires_at"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
            remaining = max(0, int((expires_dt - utc_now()).total_seconds()))
            warning = att["pending_warning"]
            if warning:
                conn.execute("UPDATE exam_attempts SET pending_warning = NULL WHERE id = ?", (attempt_id,))
                conn.commit()
            return json_response(
                handler,
                HTTPStatus.OK,
                {
                    "remainingSeconds": remaining,
                    "status": att["status"],
                    "suspicionScore": att["suspicion_score"],
                    "strikeCount": att["strike_count"],
                    "maxStrikes": att["max_strikes"],
                    "warning": warning,
                },
            )

        if action == "answer" and method == "POST":
            qid = body.get("questionId")
            selected_index = body.get("selectedIndex")
            time_delta = int(body.get("timeDelta", 0))
            existing_ans = conn.execute(
                "SELECT * FROM attempt_answers WHERE attempt_id = ? AND question_id = ?",
                (attempt_id, qid),
            ).fetchone()
            now_str = utc_iso()
            if existing_ans:
                changed = 1 if existing_ans["selected_index"] != selected_index else 0
                conn.execute(
                    "UPDATE attempt_answers SET selected_index = ?, time_spent_seconds = time_spent_seconds + ?, change_count = change_count + ?, updated_at = ? WHERE attempt_id = ? AND question_id = ?",
                    (selected_index, time_delta, changed, now_str, attempt_id, qid),
                )
            else:
                conn.execute(
                    "INSERT INTO attempt_answers (attempt_id, question_id, selected_index, is_flagged, time_spent_seconds, change_count, updated_at) VALUES (?, ?, ?, 0, ?, 1, ?)",
                    (attempt_id, qid, selected_index, time_delta, now_str),
                )
            conn.commit()
            return json_response(handler, HTTPStatus.OK, {"savedAt": now_str})

        if action == "flag" and method == "POST":
            qid = body.get("questionId")
            flagged = 1 if body.get("flagged") else 0
            existing_ans = conn.execute(
                "SELECT * FROM attempt_answers WHERE attempt_id = ? AND question_id = ?",
                (attempt_id, qid),
            ).fetchone()
            now_str = utc_iso()
            if existing_ans:
                conn.execute(
                    "UPDATE attempt_answers SET is_flagged = ?, updated_at = ? WHERE attempt_id = ? AND question_id = ?",
                    (flagged, now_str, attempt_id, qid),
                )
            else:
                conn.execute(
                    "INSERT INTO attempt_answers (attempt_id, question_id, selected_index, is_flagged, time_spent_seconds, change_count, updated_at) VALUES (?, ?, NULL, ?, 0, 0, ?)",
                    (attempt_id, qid, flagged, now_str),
                )
            conn.commit()
            return json_response(handler, HTTPStatus.OK, {"flagged": bool(flagged)})

        if action == "event" and method == "POST":
            ev_type = body.get("eventType", "WINDOW_BLUR")
            details = str(body.get("details", "Integrity rule triggered"))[:300]
            weight = VIOLATION_WEIGHTS.get(ev_type, 10)
            is_strike = ev_type in STRIKE_ELIGIBLE_EVENTS and bool(body.get("countsAsStrike", True))

            new_strikes = int(att["strike_count"]) + (1 if is_strike else 0)
            max_strikes = int(att["max_strikes"] or 3)
            severity = "RED" if (is_strike and new_strikes >= max_strikes) or weight >= 25 else ("AMBER" if weight >= 12 else "INFO")

            conn.execute(
                "INSERT INTO proctoring_events (id, attempt_id, event_type, severity, weight_applied, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                (
                    f"evt_{secrets.token_hex(6)}",
                    attempt_id,
                    ev_type,
                    severity,
                    weight,
                    f"{details} (Strike {new_strikes}/{max_strikes})" if is_strike else details,
                    utc_iso(),
                ),
            )

            new_score = int(att["suspicion_score"]) + weight
            ex = conn.execute("SELECT * FROM exams WHERE id = ?", (att["exam_id"],)).fetchone()
            threshold = int(json.loads(ex["proctoring_policy"]).get("suspicionThreshold", 60))
            new_status = "FLAGGED" if new_score >= threshold or new_strikes > 0 else att["status"]
            conn.execute(
                "UPDATE exam_attempts SET suspicion_score = ?, strike_count = ?, status = ? WHERE id = ?",
                (new_score, new_strikes, new_status, attempt_id),
            )

            auto_submitted = False
            receipt = None
            if new_strikes >= max_strikes:
                conn.execute(
                    "INSERT INTO proctoring_events (id, attempt_id, event_type, severity, weight_applied, details, created_at) VALUES (?, ?, 'THREE_STRIKES_AUTO_SUBMIT', 'RED', 0, 'Reached 3/3 integrity strikes; exam automatically submitted.', ?)",
                    (f"evt_{secrets.token_hex(6)}", attempt_id, utc_iso()),
                )
                finalized = finalize_attempt(conn, attempt_id, forced_reason="THREE_STRIKES")
                auto_submitted = True
                receipt = build_receipt_payload(conn, finalized, ex)

            conn.commit()
            return json_response(
                handler,
                HTTPStatus.OK,
                {
                    "suspicionScore": new_score,
                    "strikeCount": new_strikes,
                    "maxStrikes": max_strikes,
                    "status": receipt["status"] if receipt else new_status,
                    "weightApplied": weight,
                    "autoSubmitted": auto_submitted,
                    "receipt": receipt,
                },
            )

        if action == "submit" and method == "POST":
            forced = "TIMER_EXPIRED" if body.get("auto") else None
            finalized = finalize_attempt(conn, attempt_id, forced_reason=forced)
            conn.commit()
            ex = conn.execute("SELECT * FROM exams WHERE id = ?", (finalized["exam_id"],)).fetchone()
            return json_response(handler, HTTPStatus.OK, {"submitted": True, "receipt": build_receipt_payload(conn, finalized, ex)})

    if path == "/api/student/tickets" and method == "POST":
        subject = str(body.get("subject", "")).strip()
        description = str(body.get("description", "")).strip()
        category = str(body.get("category", "General / Exam Issue")).strip() or "General / Exam Issue"
        priority = str(body.get("priority", "MEDIUM")).upper()
        if priority not in ("LOW", "MEDIUM", "HIGH"):
            priority = "MEDIUM"
        if not subject or not description:
            return json_response(handler, HTTPStatus.BAD_REQUEST, {"error": "Subject and description are required"})
        tid = f"tkt_{secrets.token_hex(4)}"
        now_str = utc_iso()
        conn.execute(
            """
            INSERT INTO support_tickets (
                id, created_by, reporter_role, category, subject, description,
                priority, status, admin_reply, created_at, updated_at
            ) VALUES (?, ?, 'STUDENT', ?, ?, ?, ?, 'OPEN', '', ?, ?)
            """,
            (tid, user["id"], category, subject, description, priority, now_str, now_str),
        )
        conn.commit()
        created = dict(conn.execute("SELECT * FROM support_tickets WHERE id = ?", (tid,)).fetchone())
        return json_response(handler, HTTPStatus.CREATED, {"ticket": created})

    # ---------------- TEACHER MUTATIONS ----------------
    if path.startswith("/api/teacher/"):
        if user["role"] != "TEACHER":
            return json_response(handler, HTTPStatus.FORBIDDEN, {"error": "Teacher access required"})

        if path in ("/api/teacher/classes", "/api/teacher/courses") and method == "POST":
            code = str(body.get("code", "")).strip().upper()
            name = str(body.get("name", "")).strip()
            department = str(body.get("department", "Sciences")).strip() or "Sciences"
            enrolled_count = max(1, int(body.get("enrolledCount", 60) or 60))
            enroll_demo = bool(body.get("enrollDemoStudent", True))

            if not code or not name:
                return json_response(handler, HTTPStatus.BAD_REQUEST, {"error": "Course code and course name are required"})

            exists = conn.execute("SELECT code FROM courses WHERE upper(code) = ?", (code,)).fetchone()
            if exists:
                return json_response(handler, HTTPStatus.CONFLICT, {"error": f"Course {code} already exists"})

            conn.execute(
                "INSERT INTO courses (code, name, department, teacher_id, enrolled_count) VALUES (?, ?, ?, ?, ?)",
                (code, name, department, user["id"], enrolled_count),
            )
            if enroll_demo:
                stu_rows = conn.execute("SELECT id FROM users WHERE role = 'STUDENT'").fetchall()
                for s_row in stu_rows:
                    conn.execute(
                        "INSERT OR IGNORE INTO enrollments (course_code, student_id) VALUES (?, ?)",
                        (code, s_row["id"]),
                    )
            conn.commit()
            return json_response(
                handler,
                HTTPStatus.CREATED,
                {"course": {"code": code, "name": name, "department": department, "enrolled_count": enrolled_count}},
            )

        if path == "/api/teacher/exams" and method == "POST":
            exam_id = f"exam_{secrets.token_hex(4)}"
            course_code = body.get("courseCode", "BIO 201")
            title = body.get("title", "Untitled assessment")
            duration = int(body.get("durationMinutes", 30))
            starts_label = body.get("startsLabel", "Today, 15:00")
            window_label = body.get("windowLabel", "Open now")
            publish = 1 if body.get("publish") else 0
            status = "READY" if publish else "DRAFT"
            policy_obj = body.get("policy", {})
            if "maxStrikes" not in policy_obj:
                policy_obj["maxStrikes"] = 3
            policy = json.dumps(policy_obj)
            questions = body.get("questions", [])
            course_row = conn.execute("SELECT enrolled_count FROM courses WHERE code = ?", (course_code,)).fetchone()
            cand_count = course_row["enrolled_count"] if course_row else 60

            conn.execute(
                """
                INSERT INTO exams (
                    id, course_code, teacher_id, title, exam_type, duration_minutes,
                    starts_label, window_label, candidates_count, status, published,
                    target_question_count, proctoring_policy
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (exam_id, course_code, user["id"], title, f"{len(questions)} multiple choice", duration, starts_label, window_label, cand_count, status, publish, max(len(questions), 1), policy),
            )
            for idx, q in enumerate(questions, start=1):
                conn.execute(
                    "INSERT INTO questions (id, exam_id, position, question_type, prompt, options_json, correct_index, points) VALUES (?, ?, ?, 'SINGLE_ANSWER', ?, ?, ?, ?)",
                    (f"q_{secrets.token_hex(4)}", exam_id, idx, q.get("prompt", ""), json.dumps(q.get("options", ["Option A", "Option B", "Option C", "Option D"])), int(q.get("correctIndex", 0)), int(q.get("points", 1))),
                )
            conn.commit()
            return json_response(handler, HTTPStatus.CREATED, {"examId": exam_id, "status": status})

        if path.startswith("/api/teacher/exams/") and method == "PUT":
            exam_id = path.split("/")[4]
            ex = conn.execute("SELECT * FROM exams WHERE id = ? AND teacher_id = ?", (exam_id, user["id"])).fetchone()
            if not ex:
                return json_response(handler, HTTPStatus.NOT_FOUND, {"error": "Exam not found"})

            title = body.get("title", ex["title"])
            course_code = body.get("courseCode", ex["course_code"])
            duration = int(body.get("durationMinutes", ex["duration_minutes"]))
            starts_label = body.get("startsLabel", ex["starts_label"])
            window_label = body.get("windowLabel", ex["window_label"])
            publish = 1 if body.get("publish", bool(ex["published"])) else 0
            status = body.get("status", "READY" if publish else "DRAFT")
            policy_obj = body.get("policy", json.loads(ex["proctoring_policy"]))
            if "maxStrikes" not in policy_obj:
                policy_obj["maxStrikes"] = 3
            policy = json.dumps(policy_obj)

            conn.execute(
                "UPDATE exams SET title = ?, course_code = ?, duration_minutes = ?, starts_label = ?, window_label = ?, published = ?, status = ?, proctoring_policy = ? WHERE id = ?",
                (title, course_code, duration, starts_label, window_label, publish, status, policy, exam_id),
            )

            if "questions" in body:
                conn.execute("DELETE FROM questions WHERE exam_id = ?", (exam_id,))
                qs = body["questions"]
                for idx, q in enumerate(qs, start=1):
                    conn.execute(
                        "INSERT INTO questions (id, exam_id, position, question_type, prompt, options_json, correct_index, points) VALUES (?, ?, ?, 'SINGLE_ANSWER', ?, ?, ?, ?)",
                        (q.get("id") or f"q_{secrets.token_hex(4)}", exam_id, idx, q.get("prompt", ""), json.dumps(q.get("options", [])), int(q.get("correctIndex", 0)), int(q.get("points", 1))),
                    )
                conn.execute("UPDATE exams SET exam_type = ?, target_question_count = ? WHERE id = ?", (f"{len(qs)} multiple choice", max(len(qs), 1), exam_id))

            conn.commit()
            return json_response(handler, HTTPStatus.OK, {"updated": True, "status": status})

        if path.startswith("/api/teacher/live/attempts/") and path.endswith("/action") and method == "POST":
            attempt_id = path.split("/")[5]
            action_type = body.get("action")
            att = conn.execute("SELECT * FROM exam_attempts WHERE id = ?", (attempt_id,)).fetchone()
            if not att:
                return json_response(handler, HTTPStatus.NOT_FOUND, {"error": "Attempt not found"})

            if action_type == "WARN":
                msg = body.get("message", "Proctor notice: please keep your focus on the exam window.")
                conn.execute("UPDATE exam_attempts SET pending_warning = ? WHERE id = ?", (msg, attempt_id))
            elif action_type == "RESOLVE":
                conn.execute("UPDATE proctoring_events SET resolved = 1 WHERE attempt_id = ?", (attempt_id,))
                conn.execute("UPDATE exam_attempts SET strike_count = 0, suspicion_score = 0 WHERE id = ?", (attempt_id,))
                if att["status"] == "FLAGGED" and not att["submitted_at"]:
                    conn.execute("UPDATE exam_attempts SET status = 'IN_PROGRESS' WHERE id = ?", (attempt_id,))
            elif action_type == "RE_ENABLE":
                re_enable_attempt(conn, attempt_id, user["name"])
            elif action_type == "TERMINATE":
                finalize_attempt(conn, attempt_id, forced_reason="TERMINATED")
                conn.execute("UPDATE proctoring_events SET resolved = 1 WHERE attempt_id = ?", (attempt_id,))

            conn.commit()
            return json_response(handler, HTTPStatus.OK, {"ok": True, "action": action_type})

        if path.startswith("/api/teacher/grading/") and path.endswith("/grade") and method == "POST":
            res_id = path.split("/")[4]
            score = body.get("score")
            feedback = body.get("feedback", "")
            status = body.get("status", "RELEASED")
            conn.execute("UPDATE student_results SET score = ?, feedback = ?, status = ? WHERE id = ?", (score, feedback, status, res_id))
            conn.commit()
            return json_response(handler, HTTPStatus.OK, {"ok": True})

        if path == "/api/teacher/preferences" and method == "PUT":
            conn.execute(
                """
                UPDATE teacher_preferences
                SET default_duration = ?, fullscreen_required = ?, tab_switch_limit = ?,
                    suspicion_threshold = ?, shuffle_options_default = ?, watermark_enabled = ?,
                    auto_release_mcq = ?
                WHERE teacher_id = ?
                """,
                (
                    int(body.get("default_duration", 45)),
                    1 if body.get("fullscreen_required", True) else 0,
                    int(body.get("tab_switch_limit", 3)),
                    int(body.get("suspicion_threshold", 60)),
                    1 if body.get("shuffle_options_default", False) else 0,
                    1 if body.get("watermark_enabled", True) else 0,
                    1 if body.get("auto_release_mcq", True) else 0,
                    user["id"],
                ),
            )
            conn.commit()
            return json_response(handler, HTTPStatus.OK, {"saved": True})

        if path.startswith("/api/teacher/retakes/") and path.endswith("/decision") and method == "POST":
            rid = path.split("/")[4]
            rr = conn.execute(
                """
                SELECT rr.*, e.teacher_id
                FROM retake_requests rr
                JOIN exams e ON e.id = rr.exam_id
                WHERE rr.id = ?
                """,
                (rid,),
            ).fetchone()
            if not rr or rr["teacher_id"] != user["id"]:
                return json_response(handler, HTTPStatus.NOT_FOUND, {"error": "Retake request not found"})
            decision = str(body.get("decision", "")).upper()
            if decision not in ("APPROVE", "REJECT"):
                return json_response(handler, HTTPStatus.BAD_REQUEST, {"error": "Invalid decision"})
            note = str(body.get("note", "")).strip()
            new_status = "APPROVED" if decision == "APPROVE" else "REJECTED"
            now_str = utc_iso()
            conn.execute(
                "UPDATE retake_requests SET status = ?, reviewed_by = ?, review_note = ?, updated_at = ? WHERE id = ?",
                (new_status, user["name"], note, now_str, rid),
            )
            if new_status == "APPROVED":
                conn.execute("DELETE FROM student_results WHERE exam_id = ? AND student_id = ?", (rr["exam_id"], rr["student_id"]))
                conn.execute("DELETE FROM exam_attempts WHERE exam_id = ? AND student_id = ?", (rr["exam_id"], rr["student_id"]))
            conn.commit()
            return json_response(handler, HTTPStatus.OK, {"status": new_status, "requestId": rid})

        if path == "/api/teacher/tickets" and method == "POST":
            subject = str(body.get("subject", "")).strip()
            description = str(body.get("description", "")).strip()
            category = str(body.get("category", "Course / Exam Support")).strip() or "Course / Exam Support"
            priority = str(body.get("priority", "MEDIUM")).upper()
            if priority not in ("LOW", "MEDIUM", "HIGH"):
                priority = "MEDIUM"
            if not subject or not description:
                return json_response(handler, HTTPStatus.BAD_REQUEST, {"error": "Subject and description are required"})
            tid = f"tkt_{secrets.token_hex(4)}"
            now_str = utc_iso()
            conn.execute(
                """
                INSERT INTO support_tickets (
                    id, created_by, reporter_role, category, subject, description,
                    priority, status, admin_reply, created_at, updated_at
                ) VALUES (?, ?, 'TEACHER', ?, ?, ?, ?, 'OPEN', '', ?, ?)
                """,
                (tid, user["id"], category, subject, description, priority, now_str, now_str),
            )
            conn.commit()
            created = dict(conn.execute("SELECT * FROM support_tickets WHERE id = ?", (tid,)).fetchone())
            return json_response(handler, HTTPStatus.CREATED, {"ticket": created})

    # ---------------- ADMIN MUTATIONS ----------------
    if path.startswith("/api/admin/"):
        if user["role"] != "ADMIN":
            return json_response(handler, HTTPStatus.FORBIDDEN, {"error": "Admin access required"})

        if path == "/api/admin/users" and method == "POST":
            name = str(body.get("name", "")).strip()
            email = str(body.get("email", "")).strip().lower()
            password = str(body.get("password", "")).strip() or "westbridge123"
            role = str(body.get("role", "STUDENT")).upper()
            department = str(body.get("department", "Sciences")).strip() or "Sciences"
            subtitle = str(body.get("subtitle", "")).strip()
            courses_list = body.get("courses", [])
            custom_subjects = body.get("customSubjects", [])

            if not name or not email:
                return json_response(handler, HTTPStatus.BAD_REQUEST, {"error": "Name and email are required"})
            if role not in ("STUDENT", "TEACHER"):
                return json_response(handler, HTTPStatus.FORBIDDEN, {"error": "Only Student or Teacher accounts can be created here"})
            if conn.execute("SELECT id FROM users WHERE lower(email) = ?", (email,)).fetchone():
                return json_response(handler, HTTPStatus.CONFLICT, {"error": f"Email {email} is already registered"})

            prefix = "stu" if role == "STUDENT" else ("tea" if role == "TEACHER" else "adm")
            new_id = f"{prefix}_{secrets.token_hex(4)}"
            if not subtitle:
                subtitle = "Student" if role == "STUDENT" else (f"Teacher · {department}" if role == "TEACHER" else "Academic Operations")

            conn.execute(
                "INSERT INTO users (id, name, email, password_hash, role, subtitle, department) VALUES (?, ?, ?, ?, ?, ?, ?)",
                (new_id, name, email, hash_password(password), role, subtitle, department),
            )

            if role == "TEACHER":
                conn.execute(
                    "INSERT OR IGNORE INTO teacher_preferences (teacher_id) VALUES (?)",
                    (new_id,),
                )
            elif role == "STUDENT":
                _apply_student_subjects(conn, new_id, courses_list, custom_subjects, department)

            conn.commit()
            created = sanitize_user(conn.execute("SELECT * FROM users WHERE id = ?", (new_id,)).fetchone())
            return json_response(handler, HTTPStatus.CREATED, {"user": created})

        if path.startswith("/api/admin/users/") and method == "PUT":
            target_id = path.split("/")[4]
            target = conn.execute("SELECT * FROM users WHERE id = ?", (target_id,)).fetchone()
            if not target:
                return json_response(handler, HTTPStatus.NOT_FOUND, {"error": "User not found"})

            name = str(body.get("name", target["name"])).strip() or target["name"]
            email = str(body.get("email", target["email"])).strip().lower() or target["email"]
            role = str(body.get("role", target["role"])).upper()
            if target["role"] != "ADMIN" and role == "ADMIN":
                return json_response(handler, HTTPStatus.FORBIDDEN, {"error": "Cannot promote users to Admin"})
            if target["role"] == "ADMIN":
                role = "ADMIN"
            department = str(body.get("department", target["department"])).strip() or target["department"]
            subtitle = str(body.get("subtitle", target["subtitle"])).strip() or target["subtitle"]
            new_password = str(body.get("password", "")).strip()

            dup = conn.execute("SELECT id FROM users WHERE lower(email) = ? AND id != ?", (email, target_id)).fetchone()
            if dup:
                return json_response(handler, HTTPStatus.CONFLICT, {"error": "Email already used by another user"})

            if new_password:
                conn.execute(
                    "UPDATE users SET name = ?, email = ?, role = ?, department = ?, subtitle = ?, password_hash = ? WHERE id = ?",
                    (name, email, role, department, subtitle, hash_password(new_password), target_id),
                )
            else:
                conn.execute(
                    "UPDATE users SET name = ?, email = ?, role = ?, department = ?, subtitle = ? WHERE id = ?",
                    (name, email, role, department, subtitle, target_id),
                )

            if role == "STUDENT" and ("courses" in body or "customSubjects" in body):
                conn.execute("DELETE FROM enrollments WHERE student_id = ?", (target_id,))
                _apply_student_subjects(conn, target_id, body.get("courses", []), body.get("customSubjects", []), department)
            elif role == "TEACHER":
                conn.execute("INSERT OR IGNORE INTO teacher_preferences (teacher_id) VALUES (?)", (target_id,))

            conn.commit()
            return json_response(handler, HTTPStatus.OK, {"user": sanitize_user(conn.execute("SELECT * FROM users WHERE id = ?", (target_id,)).fetchone())})

        if path.startswith("/api/admin/users/") and method == "DELETE":
            target_id = path.split("/")[4]
            if target_id == user["id"]:
                return json_response(handler, HTTPStatus.BAD_REQUEST, {"error": "Cannot delete your own active admin account"})
            target = conn.execute("SELECT * FROM users WHERE id = ?", (target_id,)).fetchone()
            if not target:
                return json_response(handler, HTTPStatus.NOT_FOUND, {"error": "User not found"})

            # Reassign any courses/exams owned by a deleted teacher so FK integrity stays intact
            if target["role"] == "TEACHER":
                fallback = conn.execute("SELECT id FROM users WHERE role = 'TEACHER' AND id != ? LIMIT 1", (target_id,)).fetchone()
                new_owner = fallback["id"] if fallback else user["id"]
                conn.execute("UPDATE courses SET teacher_id = ? WHERE teacher_id = ?", (new_owner, target_id))
                conn.execute("UPDATE exams SET teacher_id = ? WHERE teacher_id = ?", (new_owner, target_id))

            conn.execute("DELETE FROM users WHERE id = ?", (target_id,))
            conn.commit()
            return json_response(handler, HTTPStatus.OK, {"deleted": True, "userId": target_id})

        if path == "/api/admin/exams" and method == "POST":
            exam_id = f"exam_{secrets.token_hex(4)}"
            course_code = body.get("courseCode", "BIO 201")
            teacher_id = body.get("teacherId", user["id"])
            title = body.get("title", "New Institutional Assessment")
            duration = int(body.get("durationMinutes", 45))
            starts_label = body.get("startsLabel", "Today, 15:00")
            window_label = body.get("windowLabel", "Open now")
            publish = 1 if body.get("publish", True) else 0
            status = "READY" if publish else "DRAFT"
            policy = json.dumps(
                body.get(
                    "policy",
                    {
                        "fullscreenRequired": True,
                        "tabSwitchDetection": True,
                        "blockClipboard": True,
                        "blockDevtools": True,
                        "multiMonitorCheck": True,
                        "watermarkEnabled": True,
                        "maxStrikes": 3,
                        "suspicionThreshold": 60,
                    },
                )
            )
            questions = body.get("questions", [{"prompt": "Sample institution question", "options": ["A", "B", "C", "D"], "correctIndex": 0, "points": 1}])
            course_row = conn.execute("SELECT enrolled_count FROM courses WHERE code = ?", (course_code,)).fetchone()
            cand_count = course_row["enrolled_count"] if course_row else 60
            conn.execute(
                """
                INSERT INTO exams (
                    id, course_code, teacher_id, title, exam_type, duration_minutes,
                    starts_label, window_label, candidates_count, status, published,
                    target_question_count, proctoring_policy
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (exam_id, course_code, teacher_id, title, f"{len(questions)} multiple choice", duration, starts_label, window_label, cand_count, status, publish, max(len(questions), 1), policy),
            )
            for idx, q in enumerate(questions, start=1):
                conn.execute(
                    "INSERT INTO questions (id, exam_id, position, question_type, prompt, options_json, correct_index, points) VALUES (?, ?, ?, 'SINGLE_ANSWER', ?, ?, ?, ?)",
                    (f"q_{secrets.token_hex(4)}", exam_id, idx, q.get("prompt", ""), json.dumps(q.get("options", ["A", "B", "C", "D"])), int(q.get("correctIndex", 0)), int(q.get("points", 1))),
                )
            conn.commit()
            return json_response(handler, HTTPStatus.CREATED, {"examId": exam_id})

        if path.startswith("/api/admin/exams/") and method == "PUT":
            exam_id = path.split("/")[4]
            ex = conn.execute("SELECT * FROM exams WHERE id = ?", (exam_id,)).fetchone()
            if not ex:
                return json_response(handler, HTTPStatus.NOT_FOUND, {"error": "Exam not found"})
            publish = 1 if body.get("publish", bool(ex["published"])) else 0
            status = body.get("status", "READY" if publish else "DRAFT")
            teacher_id = body.get("teacherId", ex["teacher_id"])
            starts_label = body.get("startsLabel", ex["starts_label"])
            conn.execute(
                "UPDATE exams SET published = ?, status = ?, teacher_id = ?, starts_label = ? WHERE id = ?",
                (publish, status, teacher_id, starts_label, exam_id),
            )
            conn.commit()
            return json_response(handler, HTTPStatus.OK, {"updated": True, "status": status})

        if path.startswith("/api/admin/exams/") and method == "DELETE":
            exam_id = path.split("/")[4]
            conn.execute("DELETE FROM exams WHERE id = ?", (exam_id,))
            conn.commit()
            return json_response(handler, HTTPStatus.OK, {"deleted": True})

        if path.startswith("/api/admin/live/attempts/") and path.endswith("/action") and method == "POST":
            attempt_id = path.split("/")[5]
            action_type = body.get("action")
            att = conn.execute("SELECT * FROM exam_attempts WHERE id = ?", (attempt_id,)).fetchone()
            if not att:
                return json_response(handler, HTTPStatus.NOT_FOUND, {"error": "Attempt not found"})
            if action_type == "WARN":
                conn.execute("UPDATE exam_attempts SET pending_warning = ? WHERE id = ?", (body.get("message", "Admin proctor warning: stay on exam window."), attempt_id))
            elif action_type == "RESOLVE":
                conn.execute("UPDATE proctoring_events SET resolved = 1 WHERE attempt_id = ?", (attempt_id,))
                conn.execute("UPDATE exam_attempts SET strike_count = 0, suspicion_score = 0 WHERE id = ?", (attempt_id,))
                if att["status"] == "FLAGGED" and not att["submitted_at"]:
                    conn.execute("UPDATE exam_attempts SET status = 'IN_PROGRESS' WHERE id = ?", (attempt_id,))
            elif action_type == "RE_ENABLE":
                re_enable_attempt(conn, attempt_id, user["name"])
            elif action_type == "TERMINATE":
                finalize_attempt(conn, attempt_id, forced_reason="TERMINATED")
                conn.execute("UPDATE proctoring_events SET resolved = 1 WHERE attempt_id = ?", (attempt_id,))
            conn.commit()
            return json_response(handler, HTTPStatus.OK, {"ok": True, "action": action_type})

        if path.startswith("/api/admin/results/") and path.endswith("/action") and method == "POST":
            res_id = path.split("/")[4]
            action_type = body.get("action", "RELEASE")
            new_status = "RELEASED" if action_type == "RELEASE" else ("FLAGGED_REVIEW" if action_type == "HOLD" else "AWAITING_APPROVAL")
            conn.execute("UPDATE student_results SET status = ? WHERE id = ?", (new_status, res_id))
            conn.commit()
            return json_response(handler, HTTPStatus.OK, {"ok": True, "status": new_status})

        if path == "/api/admin/settings" and method == "PUT":
            conn.execute(
                """
                UPDATE institution_settings
                SET institution_name = ?, approval_required = ?, open_flags_block_release = ?,
                    default_max_strikes = ?, default_fullscreen_required = ?
                WHERE id = 'default'
                """,
                (
                    str(body.get("institution_name", "Westbridge University")).strip() or "Westbridge University",
                    1 if body.get("approval_required", True) else 0,
                    1 if body.get("open_flags_block_release", True) else 0,
                    max(1, int(body.get("default_max_strikes", 3))),
                    1 if body.get("default_fullscreen_required", True) else 0,
                ),
            )
            conn.commit()
            return json_response(handler, HTTPStatus.OK, {"saved": True})

        if path.startswith("/api/admin/retakes/") and path.endswith("/decision") and method == "POST":
            rid = path.split("/")[4]
            rr = conn.execute("SELECT * FROM retake_requests WHERE id = ?", (rid,)).fetchone()
            if not rr:
                return json_response(handler, HTTPStatus.NOT_FOUND, {"error": "Retake request not found"})
            decision = str(body.get("decision", "")).upper()
            if decision not in ("APPROVE", "REJECT"):
                return json_response(handler, HTTPStatus.BAD_REQUEST, {"error": "Invalid decision"})
            note = str(body.get("note", "")).strip()
            new_status = "APPROVED" if decision == "APPROVE" else "REJECTED"
            now_str = utc_iso()
            conn.execute(
                "UPDATE retake_requests SET status = ?, reviewed_by = ?, review_note = ?, updated_at = ? WHERE id = ?",
                (new_status, user["name"], note, now_str, rid),
            )
            if new_status == "APPROVED":
                conn.execute("DELETE FROM student_results WHERE exam_id = ? AND student_id = ?", (rr["exam_id"], rr["student_id"]))
                conn.execute("DELETE FROM exam_attempts WHERE exam_id = ? AND student_id = ?", (rr["exam_id"], rr["student_id"]))
            conn.commit()
            return json_response(handler, HTTPStatus.OK, {"status": new_status, "requestId": rid})

        if path.startswith("/api/admin/tickets/") and path.endswith("/reply") and method == "POST":
            tid = path.split("/")[4]
            tkt = conn.execute("SELECT * FROM support_tickets WHERE id = ?", (tid,)).fetchone()
            if not tkt:
                return json_response(handler, HTTPStatus.NOT_FOUND, {"error": "Ticket not found"})
            status = str(body.get("status", "IN_REVIEW")).upper()
            if status not in ("OPEN", "IN_REVIEW", "RESOLVED"):
                status = "IN_REVIEW"
            reply = str(body.get("adminReply", "")).strip()
            conn.execute(
                "UPDATE support_tickets SET status = ?, admin_reply = ?, updated_at = ? WHERE id = ?",
                (status, reply, utc_iso(), tid),
            )
            conn.commit()
            updated = dict(conn.execute("SELECT * FROM support_tickets WHERE id = ?", (tid,)).fetchone())
            return json_response(handler, HTTPStatus.OK, {"ticket": updated})

    return json_response(handler, HTTPStatus.NOT_FOUND, {"error": "Endpoint not found"})
