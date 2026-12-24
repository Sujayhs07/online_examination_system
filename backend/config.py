import os
import threading

BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(BACKEND_DIR)
FRONTEND_DIR = os.path.join(ROOT_DIR, "frontend")
DATABASE_DIR = os.path.join(ROOT_DIR, "database")
DB_PATH = os.environ.get("SECUREEXAM_DB_PATH", os.path.join(DATABASE_DIR, "exam_system.db"))
SCHEMA_PATH = os.path.join(DATABASE_DIR, "schema.sql")

DB_LOCK = threading.Lock()

VIOLATION_WEIGHTS = {
    "TAB_SWITCH": 20,
    "WINDOW_BLUR": 15,
    "FULLSCREEN_EXIT": 25,
    "CLIPBOARD_ATTEMPT": 15,
    "DEVTOOLS_SHORTCUT": 30,
    "DEVTOOLS_OPEN": 30,
    "MULTI_MONITOR": 25,
    "DUPLICATE_SESSION": 35,
    "WEBCAM_ABSENT": 15,
    "NO_FACE": 15,
    "MULTI_FACE": 30,
    "CONNECTION_INTERRUPTED": 5,
    "THREE_STRIKES_AUTO_SUBMIT": 0,
    "TEACHER_RE_ENABLED": 0,
}

STRIKE_ELIGIBLE_EVENTS = {
    "TAB_SWITCH",
    "WINDOW_BLUR",
    "FULLSCREEN_EXIT",
    "CLIPBOARD_ATTEMPT",
    "DEVTOOLS_SHORTCUT",
    "DEVTOOLS_OPEN",
    "MULTI_MONITOR",
    "DUPLICATE_SESSION",
}
