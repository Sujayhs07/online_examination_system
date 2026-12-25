-- SecureExam · Westbridge University
-- SQLite Relational Database Schema

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL CHECK(role IN ('STUDENT', 'TEACHER', 'ADMIN')),
    subtitle TEXT NOT NULL,
    department TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_sessions (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS courses (
    code TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    department TEXT NOT NULL,
    teacher_id TEXT NOT NULL REFERENCES users(id),
    enrolled_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS enrollments (
    course_code TEXT NOT NULL REFERENCES courses(code) ON DELETE CASCADE,
    student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (course_code, student_id)
);

CREATE TABLE IF NOT EXISTS exams (
    id TEXT PRIMARY KEY,
    course_code TEXT NOT NULL REFERENCES courses(code),
    teacher_id TEXT NOT NULL REFERENCES users(id),
    title TEXT NOT NULL,
    exam_type TEXT NOT NULL DEFAULT 'Multiple choice',
    duration_minutes INTEGER NOT NULL,
    starts_label TEXT NOT NULL,
    window_label TEXT NOT NULL,
    candidates_count INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL,
    published INTEGER NOT NULL DEFAULT 0,
    target_question_count INTEGER NOT NULL DEFAULT 20,
    proctoring_policy TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS questions (
    id TEXT PRIMARY KEY,
    exam_id TEXT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    question_type TEXT NOT NULL DEFAULT 'SINGLE_ANSWER',
    prompt TEXT NOT NULL,
    options_json TEXT NOT NULL,
    correct_index INTEGER NOT NULL,
    points INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS exam_attempts (
    id TEXT PRIMARY KEY,
    exam_id TEXT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    active_session_token TEXT NOT NULL,
    started_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    submitted_at TEXT,
    status TEXT NOT NULL DEFAULT 'IN_PROGRESS',
    suspicion_score INTEGER NOT NULL DEFAULT 0,
    strike_count INTEGER NOT NULL DEFAULT 0,
    max_strikes INTEGER NOT NULL DEFAULT 3,
    auto_submit_reason TEXT,
    raw_score REAL,
    max_score REAL,
    correct_count INTEGER NOT NULL DEFAULT 0,
    total_questions INTEGER NOT NULL DEFAULT 0,
    receipt_id TEXT,
    teacher_feedback TEXT,
    question_order_json TEXT NOT NULL,
    option_maps_json TEXT NOT NULL,
    pending_warning TEXT
);

CREATE TABLE IF NOT EXISTS attempt_answers (
    attempt_id TEXT NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
    question_id TEXT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    selected_index INTEGER,
    is_flagged INTEGER NOT NULL DEFAULT 0,
    time_spent_seconds INTEGER NOT NULL DEFAULT 0,
    change_count INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (attempt_id, question_id)
);

CREATE TABLE IF NOT EXISTS proctoring_events (
    id TEXT PRIMARY KEY,
    attempt_id TEXT NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
    event_type TEXT NOT NULL,
    severity TEXT NOT NULL,
    weight_applied INTEGER NOT NULL DEFAULT 0,
    details TEXT NOT NULL,
    resolved INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS student_results (
    id TEXT PRIMARY KEY,
    student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    exam_id TEXT,
    course_code TEXT NOT NULL,
    title TEXT NOT NULL,
    submitted_label TEXT NOT NULL,
    completed_date TEXT NOT NULL,
    score REAL,
    max_score REAL NOT NULL,
    status TEXT NOT NULL,
    feedback TEXT NOT NULL DEFAULT '',
    attempt_id TEXT
);

CREATE TABLE IF NOT EXISTS teacher_preferences (
    teacher_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    default_duration INTEGER NOT NULL DEFAULT 45,
    fullscreen_required INTEGER NOT NULL DEFAULT 1,
    tab_switch_limit INTEGER NOT NULL DEFAULT 3,
    suspicion_threshold INTEGER NOT NULL DEFAULT 60,
    shuffle_options_default INTEGER NOT NULL DEFAULT 0,
    watermark_enabled INTEGER NOT NULL DEFAULT 1,
    auto_release_mcq INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS institution_settings (
    id TEXT PRIMARY KEY,
    institution_name TEXT NOT NULL DEFAULT 'Westbridge University',
    approval_required INTEGER NOT NULL DEFAULT 1,
    open_flags_block_release INTEGER NOT NULL DEFAULT 1,
    default_max_strikes INTEGER NOT NULL DEFAULT 3,
    default_fullscreen_required INTEGER NOT NULL DEFAULT 1
);


CREATE TABLE IF NOT EXISTS support_tickets (
    id TEXT PRIMARY KEY,
    created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reporter_role TEXT NOT NULL CHECK(reporter_role IN ('STUDENT', 'TEACHER')),
    category TEXT NOT NULL,
    subject TEXT NOT NULL,
    description TEXT NOT NULL,
    priority TEXT NOT NULL DEFAULT 'MEDIUM',
    status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN', 'IN_REVIEW', 'RESOLVED')),
    admin_reply TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_password_otps (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL,
    otp_hash TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    used INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS retake_requests (
    id TEXT PRIMARY KEY,
    exam_id TEXT NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    attempt_id TEXT,
    target_role TEXT NOT NULL DEFAULT 'BOTH' CHECK(target_role IN ('TEACHER', 'ADMIN', 'BOTH')),
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING', 'APPROVED', 'REJECTED')),
    reviewed_by TEXT,
    review_note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
