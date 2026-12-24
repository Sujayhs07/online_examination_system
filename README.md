# SecureExam · Westbridge University (Student, Teacher & Admin Panels)

A structured, full-stack Online Examination System built with a **strict anti-cheating engine**, **role-based Student, Teacher, and Admin panels**, **3-strike auto-submission**, **teacher/admin strike-reset / re-enable controls**, **user & course management**, **support tickets for Students and Teachers**, **Excel (`.xlsx`) grade exports**, and **instant server-side marks evaluation**.

---

## 1. Project Structure

```text
ONLINE EXAM/
├── .gitignore                # Excludes __pycache__, *.pyc, and runtime SQLite DB files
├── requirements.txt          # Python environment requirements (standard library only)
├── README.md                 # Project guide, definitions, comparisons, and startup instructions
├── backend/                  # Python 3 HTTP + REST API & anti-cheating server
│   ├── app.py                # Main server entrypoint (serves frontend & /api/*)
│   ├── auth.py               # Password hashing, bearer token auth, role guards
│   ├── config.py             # Paths, violation weights, strike-eligible rules
│   ├── database.py           # SQLite initialization, migrations, demo seed data
│   ├── routes.py             # Student, Teacher, Admin & Support Ticket API endpoints
│   └── services.py           # Server evaluation, timers, 3-strike, re-enable & .xlsx export
├── database/                 # Relational database layer
│   ├── schema.sql            # SQLite DDL (users, exams, questions, attempts, tickets, results)
│   └── exam_system.db        # Auto-generated runtime SQLite database (WAL mode, gitignored)
└── frontend/                 # Modular HTML5 / CSS3 / ES6 Modules client
    ├── index.html            # SPA entry shell
    ├── css/styles.css        # SecureExam design system (Login, Student, Teacher, Admin, Exam)
    └── js/
        ├── admin.js          # Admin operations dashboard, People CRUD, Tickets inbox & release
        ├── anticheat.js      # Fullscreen lock, tab/focus, clipboard, DevTools, monitor checks
        ├── api.js            # Authenticated fetch wrapper & file download helpers
        ├── app.js            # Login portal, role-based shell & navigation router
        ├── icons.js          # Inline SVG icons
        ├── student.js        # Student dashboard, instructions, exam runner, strike monitor, tickets
        └── teacher.js        # Teacher dashboard, course/question builder, live monitor, grading, tickets
```

---

## 2. Core Definitions

- **Zero-Trust Assessment Delivery**: The student browser never receives `correct_index` (the teacher's answer key) before or during an exam. All answer evaluation happens strictly on the backend after submission.
- **Server-Authoritative Timer**: Exam deadlines (`expires_at`) are computed and enforced on the server, not in client-side JavaScript. Expired attempts are auto-finalized on the next heartbeat or request.
- **Mandatory Fullscreen Mode**: Immediately upon clicking **Start exam in fullscreen**, the browser enters fullscreen mode. Exiting fullscreen hides the exam questions behind a lock overlay and logs a violation strike.
- **Three-Strike Auto-Submission (`3 / 3` Strikes)**: Strict anti-cheating violations (exiting fullscreen, switching tabs/apps, copy/cut/paste, right-click, `PrintScreen`, DevTools shortcuts, docked DevTools detection, extended multi-monitor setups, or duplicate sessions) increment a persistent `strike_count`. On the **3rd strike**, the server immediately locks and auto-submits the student's saved answers.
- **Teacher / Admin Re-Enable Override**: Because accidental triggers (e.g., an OS popup or accidental `Esc` press) can happen by mistake, teachers and admins can click **Re-enable student** in the **Live exam monitor** or **Grading** panel to reset `strike_count` to `0 / 3`, clear false-positive flags, restore safe remaining time, and allow the student to resume where they left off.
- **Support Ticket System**: Both **Students** and **Teachers** can raise categorized, prioritized support tickets directly to the **Admin** from their **Help center** (e.g., accidental strike appeals, roster additions, technical issues). Admins view, filter, reply to, and resolve tickets in **Administration > Tickets**.
- **Weighted Suspicion Score**: Every proctoring event carries a severity weight (e.g., `+15` clipboard attempt, `+20` tab switch, `+25` fullscreen exit, `+30` DevTools) to prioritize candidates needing instructor attention.
- **Single Active Session Lock**: Each `exam_attempt` binds to one `active_session_token`. Opening the exam in a second tab or browser invalidates the first session (`409 SESSION_CONFLICT`) and records a `DUPLICATE_SESSION` strike.
- **Dynamic Watermarking**: The exam canvas embeds a subtle repeating watermark containing the student's email and attempt ID to deter screenshot leaks.
- **Instant Post-Submit Marks Evaluation**: When a teacher creates or edits questions with solutions in the Teacher panel, those solutions stay hidden during the exam. Immediately upon submission (manual, timer expiry, or 3-strike auto-submit), the server grades the attempt and shows **only the evaluated marks out of the total questions/marks entered by the teacher**.

---

## 3. Difference Between Existing Models and Our Model

| Feature / Dimension | Existing / Traditional Online Exam Models | Our SecureExam Model |
| :--- | :--- | :--- |
| **Role & Entry Architecture** | Often exposes all quizzes via generic links or mixes admin/student views with weak role checks. | **Login-first portal** with separate **Student**, **Teacher**, and **Admin** role sessions (`Authorization: Bearer` tokens) and strict server-side role enforcement (`403 Forbidden` on cross-role API calls). |
| **User & Course Governance** | Static hardcoded users or requires manual database edits to onboard students/teachers. | **Full Admin People & Teacher Course Management**: Admins add/edit/delete students, teachers, and admins; teachers add custom courses and build question banks dynamically. |
| **Answer Key Security** | Basic client-side JS quizzes sometimes bundle correct answers in frontend JSON/HTML, making answers inspectable via DevTools. | **Zero-trust DTOs**: `correct_index` never leaves the database during an active exam; grading runs exclusively on the backend. |
| **Timer Integrity** | Client-side countdowns can be paused or edited in browser DevTools. | **Server-authoritative `expires_at`** verified on every heartbeat, answer save, and submission. |
| **Fullscreen & Violation Handling** | Either zero enforcement or rigid automated zero-marks penalties with no recovery. | **Immediate fullscreen on start + 3-Strike Policy with Live Student Visibility**: Students see `Strikes: X / 3` and what happens at 3 strikes, with auto-submit at `3 / 3`. |
| **False-Positive / Mistake Recovery** | Once auto-submitted by an automated rule, students are often permanently locked out without manual intervention. | **Teacher & Admin Re-Enable Override + Support Tickets**: Students and teachers can raise tickets to Admin, and teachers/admins can reset accidental strikes to `0 / 3` so students resume seamlessly. |
| **Post-Submit Evaluation & Exports** | Either delays MCQ scores indefinitely, exposes solutions early, or exports plain CSV only. | **Instant Marks-Only Evaluation + Native Excel (`.xlsx`) Export**: Shows `marksScored / totalMarks` immediately (solutions remain hidden) and exports formatted `.xlsx` gradebooks. |
| **Infrastructure & Setup** | Heavy cloud/Node/Docker dependencies or expensive third-party SaaS proctoring fees. | **Clean 3-tier folder architecture (`frontend/`, `backend/`, `database/`)** running on standard Python 3 + SQLite with zero external package installs. |

---

## 4. How to Start the Website

### Prerequisites
- **Python 3.10+** installed (verified with Python 3.12)
- Any modern desktop browser (Chrome, Edge, Firefox)

### Step-by-Step Startup
1. **Clone the repository** (after pushing to GitHub):
   ```bash
   git clone <your-github-repo-url>
   cd "ONLINE EXAM"
   ```
2. **Optional — verify / install requirements**:
   ```bash
   pip install -r requirements.txt
   ```
   *(All runtime dependencies are built into Python's standard library, so no third-party downloads are needed.)*
3. **Start the backend & frontend server**:
   ```bash
   python backend/app.py
   ```
   To run on a custom port (default is `8080`):
   - **Windows PowerShell**: `$env:PORT="9000"; python backend/app.py`
   - **macOS / Linux**: `PORT=9000 python backend/app.py`
4. **Open the website in your browser**:
   Go to **`http://127.0.0.1:8080`**

> On first startup, `backend/database.py` automatically creates `database/exam_system.db` from `database/schema.sql` and seeds demo users, courses, exams, and sample tickets.

### Demo Login Accounts
On the login screen, you can either click the **Instant Demo Login** buttons or sign in with credentials:
- **Student Panel (`Alex Morgan`)**: `alex.morgan@westbridge.edu` / `student123`
- **Teacher Panel (`Dr. Maya Chen`)**: `maya.chen@westbridge.edu` / `teacher123`
- **Admin Panel (`Assessment Admin`)**: `admin@westbridge.edu` / `admin123`

---

## 5. Key API Endpoints

- **Auth**: `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/session`
- **Student**:
  - `GET /api/student/overview`, `GET /api/student/exams`, `GET /api/student/results`
  - `GET /api/student/exams/{id}/instructions`
  - `POST /api/student/exams/{id}/start`
  - `POST /api/student/attempts/{id}/heartbeat | answer | flag | event | submit`
  - `GET/POST /api/student/tickets`
- **Teacher**:
  - `GET /api/teacher/overview`, `GET /api/teacher/classes`, `POST /api/teacher/classes`
  - `GET/POST /api/teacher/exams`, `GET/PUT /api/teacher/exams/{id}`
  - `GET /api/teacher/live`, `POST /api/teacher/live/attempts/{id}/action` (`WARN`, `RESOLVE`, `RE_ENABLE`, `TERMINATE`)
  - `GET /api/teacher/grading`, `POST /api/teacher/grading/{id}/grade`, `GET /api/teacher/grading/export` (`.xlsx`)
  - `GET/POST /api/teacher/tickets`
- **Admin**:
  - `GET /api/admin/overview`, `GET/PUT /api/admin/settings`
  - `GET/POST /api/admin/users`, `PUT/DELETE /api/admin/users/{id}`
  - `GET/POST /api/admin/exams`, `PUT/DELETE /api/admin/exams/{id}`
  - `GET /api/admin/live`, `POST /api/admin/live/attempts/{id}/action`
  - `GET /api/admin/results`, `POST /api/admin/results/{id}/action`, `GET /api/admin/results/export` (`.xlsx`)
  - `GET /api/admin/tickets`, `POST /api/admin/tickets/{id}/reply`
