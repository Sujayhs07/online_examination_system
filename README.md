# SecureExam · Westbridge University

**A Full-Stack, Anti-Cheating Online Examination Platform with Student, Teacher, and Admin Panels**

SecureExam is a zero-dependency Python 3 + SQLite + Modular ES6 web application designed to reduce online examination cheating through **layered defense**, **mandatory fullscreen lockdown**, **3-strike auto-submission**, **teacher/admin false-positive recovery**, **support ticket escalation**, and **instant server-side marks evaluation**.

---

## Table of Contents

1. [System Architecture](#1-system-architecture)
2. [Database Schema (ER Diagram)](#2-database-schema-er-diagram)
3. [Exam & 3-Strike Execution Flow](#3-exam--3-strike-execution-flow)
4. [Structured Project Directory](#4-structured-project-directory)
5. [Core Definitions](#5-core-definitions)
6. [Difference Between Existing Models and Our SecureExam Model](#6-difference-between-existing-models-and-our-secureexam-model)
7. [Panel Capabilities (Student, Teacher, Admin)](#7-panel-capabilities-student-teacher-admin)
8. [Anti-Cheating Rules & Strike Weights](#8-anti-cheating-rules--strike-weights)
9. [How to Start the Website](#9-how-to-start-the-website)
10. [REST API Reference](#10-rest-api-reference)
11. [Applications of This Project](#11-applications-of-this-project)
12. [Future Features That Can Be Added Next](#12-future-features-that-can-be-added-next)

---

## 1. System Architecture

SecureExam uses a clean **3-tier architecture**: a modular vanilla ES6 frontend (`frontend/`), a multi-threaded Python REST & static server (`backend/`), and an ACID-compliant SQLite database in WAL mode (`database/`).

```mermaid
flowchart TB
    subgraph Client["Frontend Layer (Browser · ES6 Modules)"]
        Login["Login Portal (Student / Teacher / Admin + Demo Login)"]
        StudentUI["Student Panel (Overview, Exams, Results, Support Tickets)"]
        Runner["Locked Exam Runner (Fullscreen, Watermark, Navigator, Strike Monitor)"]
        AntiCheat["Anti-Cheat Engine (Visibility, Blur, Clipboard, DevTools, Multi-Display)"]
        TeacherUI["Teacher Panel (Courses, Question & Solution Editor, Live Monitor, Grading, .xlsx)"]
        AdminUI["Admin Panel (People CRUD, Exams, Live Supervision, Results Release, Tickets, Settings)"]
    end

    subgraph Server["Backend Layer (Python 3 ThreadingHTTPServer)"]
        Router["HTTP & Static Asset Handler (backend/app.py)"]
        Auth["Auth & Role Guard (backend/auth.py · Bearer Tokens + SHA-256)"]
        API["REST API Controllers (backend/routes.py)"]
        Services["Core Services (backend/services.py · Scoring, Timers, Re-Enable, OpenXML .xlsx)"]
    end

    subgraph Storage["Database Layer (SQLite WAL)"]
        DB[("database/exam_system.db")]
        Schema["database/schema.sql"]
    end

    Login --> Router
    StudentUI --> Router
    Runner --> AntiCheat
    AntiCheat -->|"Strike & Telemetry Events"| Router
    TeacherUI --> Router
    AdminUI --> Router

    Router --> Auth
    Auth --> API
    API --> Services
    Services --> DB
    Schema -.->|"Initializes"| DB
```

---

## 2. Database Schema (ER Diagram)

```mermaid
erDiagram
    USERS ||--o{ AUTH_SESSIONS : authenticates
    USERS ||--o{ COURSES : teaches
    USERS ||--o{ ENROLLMENTS : enrolls_in
    COURSES ||--o{ ENROLLMENTS : has
    COURSES ||--o{ EXAMS : contains
    EXAMS ||--o{ QUESTIONS : defines
    EXAMS ||--o{ EXAM_ATTEMPTS : tracks
    USERS ||--o{ EXAM_ATTEMPTS : takes
    EXAM_ATTEMPTS ||--o{ ATTEMPT_ANSWERS : stores
    QUESTIONS ||--o{ ATTEMPT_ANSWERS : answered_by
    EXAM_ATTEMPTS ||--o{ PROCTORING_EVENTS : logs
    USERS ||--o{ STUDENT_RESULTS : receives
    USERS ||--o{ SUPPORT_TICKETS : raises

    USERS {
        text id PK
        text name
        text email UK
        text password_hash
        text role "STUDENT | TEACHER | ADMIN"
        text department
    }
    EXAMS {
        text id PK
        text course_code FK
        text teacher_id FK
        text title
        int duration_minutes
        text status
        int published
        text proctoring_policy
    }
    QUESTIONS {
        text id PK
        text exam_id FK
        int position
        text prompt
        text options_json
        int correct_index "Server-only hidden solution"
        int points
    }
    EXAM_ATTEMPTS {
        text id PK
        text exam_id FK
        text student_id FK
        text active_session_token "Single-session lock"
        text expires_at "Server-authoritative deadline"
        text status "IN_PROGRESS | FLAGGED | SUBMITTED | AUTO_SUBMITTED_STRIKES"
        int strike_count
        int max_strikes
        int suspicion_score
        real raw_score
        real max_score
    }
    SUPPORT_TICKETS {
        text id PK
        text created_by FK
        text reporter_role "STUDENT | TEACHER"
        text category
        text subject
        text priority "LOW | MEDIUM | HIGH"
        text status "OPEN | IN_REVIEW | RESOLVED"
        text admin_reply
    }
```

---

## 3. Exam & 3-Strike Execution Flow

```mermaid
sequenceDiagram
    actor Student
    participant Client as Exam Runner & Anti-Cheat
    participant Server as Python Backend + SQLite
    actor Teacher as Teacher / Admin

    Student->>Client: Click "Start exam in fullscreen"
    Client->>Client: Request Browser Fullscreen synchronously
    Client->>Server: POST /api/student/exams/{id}/start
    Server-->>Client: Attempt Token + Questions (NO correct_index)

    loop Active Exam
        Student->>Client: Select answer / Flag question
        Client->>Server: Autosave answer + Heartbeat
        Server-->>Client: Saved ack + Authoritative remainingSeconds
    end

    alt Anti-Cheating Violation (Fullscreen Exit / Tab Switch / Clipboard / DevTools)
        Client->>Server: POST /api/student/attempts/{id}/event
        Server->>Server: Increment strike_count & suspicion_score
        alt strike_count < 3
            Server-->>Client: Strike warning (X / 3)
        else strike_count == 3
            Server->>Server: Auto-finalize & evaluate against hidden solutions
            Server-->>Client: autoSubmitted=true + Receipt & Marks (X / Y)
        end
    end

    opt Accidental Strikes (By Mistake)
        Student->>Teacher: Raise support ticket or contact instructor
        Teacher->>Server: POST /api/teacher/live/attempts/{id}/action (RE_ENABLE)
        Server->>Server: Reset strikes to 0/3, restore time & resume state
        Server-->>Student: Student resumes from My exams with saved answers intact
    end
```

---

## 4. Structured Project Directory

```text
ONLINE EXAM/
├── .gitignore                # Excludes __pycache__, *.pyc, .venv, and runtime *.db files
├── requirements.txt          # Python environment requirements (standard library only)
├── README.md                 # Complete architecture, definitions, and startup guide
├── backend/                  # Server-side application package
│   ├── app.py                # HTTP server entrypoint (GET/POST/PUT/DELETE + static files)
│   ├── auth.py               # SHA-256 password hashing, Bearer token auth, role extraction
│   ├── config.py             # Paths, violation weights, and strike-eligible event set
│   ├── database.py           # SQLite WAL setup, schema migrations, and demo data seeding
│   ├── routes.py             # Student, Teacher, Admin, and Support Ticket REST handlers
│   └── services.py           # Server evaluation, auto-submit, re-enable, OpenXML .xlsx builder
├── database/                 # Persistence layer
│   ├── schema.sql            # Relational SQLite DDL for all 11 tables
│   └── exam_system.db        # Auto-created at runtime on first startup (gitignored)
└── frontend/                 # Modular client application (HTML5 / CSS3 / ES6 Modules)
    ├── index.html            # Application root HTML shell
    ├── css/
    │   └── styles.css        # Design tokens, layouts, cards, tables, modals, strike meters
    └── js/
        ├── admin.js          # Admin panel (Overview, People CRUD, Exams, Live, Results, Tickets, Settings)
        ├── anticheat.js      # Fullscreen lock, tab/blur, clipboard, DevTools & monitor checks
        ├── api.js            # Authenticated fetch wrapper & authenticated .xlsx download helper
        ├── app.js            # Login portal, role-based router, sidebar shell, search & modals
        ├── icons.js          # Crisp inline SVG icon library
        ├── student.js        # Student panel (Overview, Exams, Instructions, Runner, Results, Tickets)
        └── teacher.js        # Teacher panel (Overview, Courses, Exam/Solution Editor, Live, Grading, Tickets)
```

---

## 5. Core Definitions

| Term | Definition |
| :--- | :--- |
| **Zero-Trust Assessment Delivery** | The student browser never receives `correct_index` (the teacher's solution) before or during an exam. Evaluation runs exclusively on the server after submission. |
| **Server-Authoritative Timer** | Deadlines (`expires_at`) are calculated and enforced on the backend. Expired attempts are auto-submitted even if the browser is throttled or closed. |
| **Mandatory Fullscreen Mode** | Entering an exam triggers browser fullscreen immediately. Exiting fullscreen hides all question content behind a lock modal and increments the strike counter. |
| **Three-Strike Auto-Submission** | Violations (fullscreen exit, tab switch, window blur, clipboard/shortcut block, DevTools detection, multi-monitor, duplicate session) increment `strike_count`. On Strike `3 / 3`, the server auto-submits the attempt immediately. |
| **Teacher / Admin Re-Enable Override** | If a student receives strikes accidentally (e.g., an OS notification or accidental `Esc`), a teacher or admin can click **Re-enable student** to reset `strike_count` to `0 / 3`, preserve saved answers, restore safe remaining time, and allow resumption. |
| **Support Ticket System** | Both **Students** and **Teachers** can submit categorized, prioritized tickets to the **Admin** from their Help Center, and track Admin replies and resolution status (`OPEN`, `IN_REVIEW`, `RESOLVED`). |
| **Weighted Suspicion Score** | Cumulative severity score computed on the backend from logged proctoring events to surface high-risk sessions in the live monitor. |
| **Single Active Session Lock** | Binds each active attempt to a single `active_session_token`; opening the exam in a second tab invalidates the earlier session (`409 SESSION_CONFLICT`). |
| **Dynamic Watermarking** | Renders a subtle repeating diagonal overlay containing the student's email and attempt ID across the active exam canvas to deter screen photography or screenshots. |
| **Instant Marks-Only Evaluation** | Right after submission, the server scores the student's answers against the teacher's stored solutions and displays `marksScored / totalMarks` without exposing individual answer keys. |

---

## 6. Difference Between Existing Models and Our SecureExam Model

Most existing online examination systems fall into two extremes: **basic web quiz tools** (easy to cheat on) or **rigid third-party proctoring tools** (expensive, opaque, and unforgiving on accidental mistakes). SecureExam bridges this gap with balanced, server-enforced integrity and human-in-the-loop recovery.

### Key Architectural & Functional Differences

| Dimension | Existing Basic Quiz Models (Forms / Simple LMS) | Heavy Commercial Proctoring SaaS | Our SecureExam Model |
| :--- | :--- | :--- | :--- |
| **Authentication & Roles** | Shared exam links or weak client-side role switches. | Complex enterprise SSO setup with separate portals. | **Login-first portal** with dedicated **Student**, **Teacher**, and **Admin** roles, Bearer token sessions, and server-side `403` role guards. |
| **User & Course Control** | Manual CSV/DB imports; teachers often cannot create courses independently. | Admin-only provisioning locked behind rigid workflows. | **Admin People CRUD** (add/edit/delete students, teachers, admins) + **Teacher Dynamic Course Creation** (`+ Add course`). |
| **Answer Key Security** | Some client-side quiz apps bundle answers in frontend JS/JSON, readable in DevTools. | Server-side storage, often tied to proprietary vendor lock-in. | **Zero-trust DTOs**: `correct_index` never leaves SQLite before/during an exam; grading executes strictly on the backend. |
| **Timer Integrity** | Client-side JavaScript timers can be paused or tampered with via DevTools. | Server-synced timers in paid tiers only. | **Server-authoritative `expires_at`** verified on every heartbeat, answer save, and submission, with automatic expiration handling. |
| **Anti-Cheating Enforcement** | No fullscreen lock, no tab-switch tracking, copy/paste allowed. | Heavy background binaries or invasive continuous video recording. | **Mandatory fullscreen on start + Strict browser lockdown** (tab/blur, clipboard, PrintScreen, DevTools, multi-monitor, single-session lock, watermark). |
| **Violation Transparency** | Silent logging (students don't know what triggered a flag) or zero tracking. | Black-box AI risk scores shown only after exam termination. | **Live `Strikes: X / 3` Monitor** inside the exam runner explaining the 3-strike auto-submit rule in real time. |
| **False-Positive Recovery** | Not applicable, or students are permanently locked out if auto-submitted. | Automated lockouts requiring slow external support tickets. | **Teacher & Admin Re-Enable Override + Built-In Support Tickets**: Teachers/Admins reset accidental strikes to `0 / 3` so students resume immediately with saved answers intact. |
| **Post-Submit Evaluation** | Either delays MCQ scores indefinitely or exposes full solution keys (enabling peer leaks). | Delayed score release pending vendor review. | **Instant Marks-Only Evaluation**: Immediately displays `marksScored / totalMarks` out of the teacher's entered questions while keeping solutions hidden. |
| **Gradebook Exports** | Plain `.csv` text files requiring manual Excel formatting. | Proprietary report formats or CSV. | **Native OpenXML `.xlsx` Excel Export** with frozen styled headers and auto-sized columns, generated in pure Python. |
| **Setup & Cost** | Simple but insecure. | Expensive per-student licensing, Docker/cloud GPU clusters. | **Zero-dependency Python 3 + SQLite**; runs locally in one command (`python backend/app.py`) with `requirements.txt`. |

### Summary of Improvements Over Existing Models
1. **Fairness + Strictness Combined**: Instead of failing a student for one accidental notification click, SecureExam uses a transparent **3-strike threshold** with a **Teacher/Admin Re-Enable** button for mistakes.
2. **Built-in Escalation Loop**: Students and teachers don't need external email chains—they raise **Support Tickets** directly inside the app for the Admin to review and resolve.
3. **Zero-Leak Evaluation**: Teachers enter solutions once in the Exam Editor; students get **immediate marks** after submission without ever seeing the raw answer key before or during the test.

---

## 7. Panel Capabilities (Student, Teacher, Admin)

| Panel | Main Features |
| :--- | :--- |
| **Student Panel** | • **Overview & My Exams**: Next exam hero card, upcoming schedule, status pills.<br>• **Pre-Exam Instructions & Readiness Check**: Fullscreen, connection, and single-monitor diagnostics.<br>• **Locked Exam Runner**: Immediate fullscreen, live `Strikes: X / 3` monitor, 5×4 question navigator, flagging, autosave, review modal.<br>• **Instant Marks & Receipt**: Shows `marksScored / totalMarks` right after submission + downloadable `.txt` receipt.<br>• **Help Center & Tickets**: Raise support tickets to Admin and view replies. |
| **Teacher Panel** | • **Overview (`01 / PREPARE`, `02 / MONITOR`, `03 / GRADE`)**: Course filter chips, schedule, drafts, live session KPI, grading queue.<br>• **My Classes**: Add custom courses (`+ Add course`) and inspect enrolled rosters.<br>• **Exam & Solution Editor**: Create/edit exams, add/remove questions, set hidden solutions, configure strict anti-cheat rules & strike limit.<br>• **Live Exam Monitor**: Watch candidate progress & strikes in real time; **Re-enable student**, Warn, Clear, or End.<br>• **Grading & Export**: Review integrity events, adjust/release grades, export **`.xlsx`** Excel workbook.<br>• **Faculty Help Center**: Raise support tickets to Admin. |
| **Admin Panel** | • **Assessment Operations (`01 / PLAN`, `02 / SUPERVISE`, `03 / REVIEW`)**: Institution-wide oversight.<br>• **People Management**: Add, edit, and delete **Students**, **Teachers**, and **Admins**; assign student course enrollments.<br>• **Institution Exams & Live Supervision**: Publish/unpublish/delete exams, re-enable students, resolve or terminate sessions.<br>• **Results Release & Excel Export**: Release or hold results and download institution-wide **`.xlsx`** reports.<br>• **Support Tickets Inbox**: Filter and respond to tickets from Students and Teachers (`OPEN` / `IN_REVIEW` / `RESOLVED`).<br>• **Institution Settings**: Configure global strike limits, approval rules, and fullscreen defaults. |

---

## 8. Anti-Cheating Rules & Strike Weights

| Event Code | Trigger | Strike Eligible | Suspicion Weight |
| :--- | :--- | :---: | :---: |
| `FULLSCREEN_EXIT` | Student exits mandatory fullscreen mode | Yes (+1 strike) | `+25` |
| `TAB_SWITCH` | Browser tab hidden via `visibilitychange` | Yes (+1 strike) | `+20` |
| `WINDOW_BLUR` | Exam window loses OS focus (`window.blur`) | Yes (+1 strike) | `+15` |
| `CLIPBOARD_ATTEMPT` | `copy`, `cut`, `paste`, right-click, `PrintScreen`, or restricted shortcuts (`Ctrl+C/V/X/A/P/S/F`) | Yes (+1 strike) | `+15` |
| `DEVTOOLS_SHORTCUT` | `F12`, `Ctrl+Shift+I/J/C/K`, or `Ctrl+U` | Yes (+1 strike) | `+30` |
| `DEVTOOLS_OPEN` | Docked DevTools viewport gap (`> 220px`) while fullscreen | Yes (+1 strike) | `+30` |
| `MULTI_MONITOR` | Extended multi-display detected (`window.screen.isExtended`) | Yes (+1 strike) | `+25` |
| `DUPLICATE_SESSION` | Attempt opened simultaneously in another browser/tab | Yes (+1 strike) | `+35` |

> *Note: Client-side strike emissions use a 1.8-second cooldown window so a single physical action (such as `Alt+Tab` firing both `blur` and `visibilitychange`) is counted as **1 strike**, not 2.*

---

## 9. How to Start the Website

### Prerequisites
- **Python 3.10+** (tested on Python 3.12)
- Modern web browser (Chrome, Edge, or Firefox)

### Startup Steps
1. **Clone the repository**:
   ```bash
   git clone https://github.com/Sujayhs07/online_examination_system.git
   cd online_examination_system
   ```
2. **Verify requirements (optional)**:
   ```bash
   pip install -r requirements.txt
   ```
   *(All dependencies are in Python's standard library; no third-party packages are required.)*
3. **Start the server**:
   ```bash
   python backend/app.py
   ```
   *(Optional custom port: `$env:PORT="9000"; python backend/app.py` in PowerShell, or `PORT=9000 python backend/app.py` on macOS/Linux.)*
4. **Open in browser**:
   Visit **`http://127.0.0.1:8080`**

### Demo Login Accounts
| Role | Name | Email | Password |
| :--- | :--- | :--- | :--- |
| **Student** | Alex Morgan | `alex.morgan@westbridge.edu` | `student123` |
| **Teacher** | Dr. Maya Chen | `maya.chen@westbridge.edu` | `teacher123` |
| **Admin** | Assessment Admin | `admin@westbridge.edu` | `admin123` |

*(You can also use the one-click **Instant Demo Login** buttons on the sign-in page.)*

---

## 10. REST API Reference

- **Health & Auth**:
  - `GET /api/health` · `GET /api/session`
  - `POST /api/auth/login` · `POST /api/auth/logout`
- **Student (`/api/student/*`)**:
  - `GET /api/student/overview` · `GET /api/student/exams` · `GET /api/student/results`
  - `GET /api/student/exams/{id}/instructions` · `POST /api/student/exams/{id}/start`
  - `POST /api/student/attempts/{id}/heartbeat | answer | flag | event | submit`
  - `GET /api/student/attempts/{id}/receipt`
  - `GET /api/student/tickets` · `POST /api/student/tickets`
- **Teacher (`/api/teacher/*`)**:
  - `GET /api/teacher/overview?course=ALL|{code}`
  - `GET /api/teacher/classes` · `POST /api/teacher/classes`
  - `GET /api/teacher/exams` · `GET /api/teacher/exams/{id}` · `POST /api/teacher/exams` · `PUT /api/teacher/exams/{id}`
  - `GET /api/teacher/live` · `POST /api/teacher/live/attempts/{id}/action` (`WARN`, `RESOLVE`, `RE_ENABLE`, `TERMINATE`)
  - `GET /api/teacher/grading` · `POST /api/teacher/grading/{id}/grade` · `GET /api/teacher/grading/export` (`.xlsx`)
  - `GET /api/teacher/preferences` · `PUT /api/teacher/preferences`
  - `GET /api/teacher/tickets` · `POST /api/teacher/tickets`
- **Admin (`/api/admin/*`)**:
  - `GET /api/admin/overview` · `GET /api/admin/settings` · `PUT /api/admin/settings`
  - `GET /api/admin/users` · `POST /api/admin/users` · `PUT /api/admin/users/{id}` · `DELETE /api/admin/users/{id}`
  - `GET /api/admin/exams` · `POST /api/admin/exams` · `PUT /api/admin/exams/{id}` · `DELETE /api/admin/exams/{id}`
  - `GET /api/admin/live` · `POST /api/admin/live/attempts/{id}/action`
  - `GET /api/admin/results` · `POST /api/admin/results/{id}/action` · `GET /api/admin/results/export` (`.xlsx`)
  - `GET /api/admin/tickets` · `POST /api/admin/tickets/{id}/reply`

---

## 11. Applications of This Project

SecureExam can be deployed across a wide range of academic and professional assessment scenarios:

- **Universities, Colleges & Schools**: Conducting midterms, finals, lab quizzes, and course-level continuous assessments with teacher grading queues and institutional oversight.
- **Competitive Entrance & Scholarship Exams**: Running standardized timed MCQ tests where hidden answer keys, randomized question/option ordering, and 3-strike lockdown prevent answer-sharing.
- **Corporate Training & Certification Programs**: Evaluating employee compliance, safety training, and technical certifications with downloadable Excel (`.xlsx`) scorecards and audit trails.
- **Coaching Institutes & Bootcamps**: Hosting weekly practice tests and mock exams with instant post-submission score evaluation so learners get immediate feedback without exposing the answer bank.
- **Remote / Hybrid Hiring Screenings**: Screening candidates with strict tab-switch, clipboard, and DevTools restrictions prior to live technical interviews.

---

## 12. Future Features That Can Be Added Next

To scale SecureExam into an enterprise-grade proctoring suite, the following features can be added next:

1. **Edge AI Webcam Proctoring (MediaPipe WASM)**: Run client-side face presence, multi-face detection, head-pose/gaze-away estimation, and phone detection in a browser Web Worker without streaming heavy video to GPU servers.
2. **Live WebRTC Proctor Grid (LiveKit / Mediasoup SFU)**: Allow teachers and proctors to view live webcam/screen feeds sorted by highest suspicion score and send instant chat or audio warnings.
3. **Safe Exam Browser (SEB) Integration**: Enforce OS-level kiosk lockdown for high-stakes exams by validating `X-SafeExamBrowser-ConfigKeyHash` headers on backend requests.
4. **Coding Assessment Sandbox & Plagiarism Detection**: Add programming questions executed safely inside isolated containers (e.g., Judge0) alongside AST/Winnowing code similarity and essay TF-IDF plagiarism checks.
5. **Question Bank Pools & Parameterized Questions**: Draw random subsets per student from larger tagged topic banks and generate seed-based numeric values per attempt.
6. **Subjective / File-Upload Grading Rubrics**: Support long-form essays, diagram uploads, and rubric-based manual scoring workflows before Admin release.
7. **Accessibility & Accommodations**: Per-student time multipliers (`1.5x`, `2.0x`) on the server timer and screen-reader exemptions managed from the Admin People panel.
8. **PostgreSQL + Redis Migration**: Swap SQLite for PostgreSQL + Redis session locks/queues when scaling to thousands of concurrent test-takers.
