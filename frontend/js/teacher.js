import { apiRequest, downloadAuthenticatedFile } from "./api.js";
import { icons } from "./icons.js";

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export class TeacherController {
  constructor(app) {
    this.app = app;
    this.courseFilter = "ALL";
    this.livePoll = null;
  }

  cleanup() {
    if (this.livePoll) {
      clearInterval(this.livePoll);
      this.livePoll = null;
    }
  }

  async renderTab(tab, container) {
    this.cleanup();
    if (tab === "overview") return this.renderOverview(container);
    if (tab === "classes") return this.renderClasses(container);
    if (tab === "exams") return this.renderMyExams(container);
    if (tab === "live") return this.renderLiveExams(container);
    if (tab === "grading") return this.renderGrading(container);
    if (tab === "preferences") return this.renderPreferences(container);
    if (tab === "help") return this.renderHelp(container);
    return this.renderOverview(container);
  }

  async renderOverview(container) {
    const data = await apiRequest(`/api/teacher/overview?course=${encodeURIComponent(this.courseFilter)}`);
    const nextExam = data.schedule.find((e) => e.status === "READY") || data.schedule[0];
    const draft = data.draft;
    const activeSession = data.liveSessions[0];
    const incident = data.incidents[0];

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Teacher overview</h1>
          <p class="page-subtitle">Manage assessments, live exams, and grading for your classes.</p>
        </div>
        <div class="date-chip">${icons.calendar(14)} <span>${escapeHtml(data.dateLabel)}</span></div>
      </div>

      <div class="filter-row">
        <span class="filter-label">Courses</span>
        <button class="chip-btn ${this.courseFilter === "ALL" ? "active" : ""}" data-course-chip="ALL">All my courses</button>
        ${data.courses
          .map(
            (c) =>
              `<button class="chip-btn ${this.courseFilter === c ? "active" : ""}" data-course-chip="${escapeHtml(c)}">${escapeHtml(c)}</button>`
          )
          .join("")}
        <button class="chip-btn" id="btn-overview-add-course" style="border-style:dashed;color:var(--blue-600);border-color:#bfdbfe;">
          ${icons.plus(12)} Add course
        </button>
      </div>

      <!-- 01 / PREPARE -->
      <section class="navy-hero">
        <div>
          <div class="eyebrow">${icons.calendar(13)} <span>01 / PREPARE</span></div>
          <h2 class="hero-title">My exams</h2>
          <p class="hero-sub">Build assessments, add questions, and schedule exams for your classes.</p>
          <button class="btn btn-white" id="btn-hero-create-exam">${icons.plus(14)} Create exam</button>
        </div>
        <div class="navy-inset-card">
          <div class="eyebrow" style="margin-bottom:4px;">${icons.clock(13)} <span>NEXT EXAM</span></div>
          ${
            nextExam
              ? `
                <div class="navy-inset-title">${escapeHtml(nextExam.title)}</div>
                <div class="navy-inset-meta">${escapeHtml(nextExam.starts_label)} · ${nextExam.candidates_count} candidates</div>
                <hr class="navy-inset-divider" />
                <div class="navy-inset-meta" style="display:flex;align-items:center;gap:6px;color:#e2e8f0;">
                  ${icons.check(13)} <span>${nextExam.published ? "Published · visible to enrolled students" : "Draft · hidden from students"}</span>
                </div>
              `
              : `<div class="navy-inset-meta">No scheduled exams for this filter.</div>`
          }
        </div>
      </section>

      <div class="grid-2-1">
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Class exam schedule</h3>
              <p class="card-sub">Scheduled exams and drafts for your courses</p>
            </div>
            <button class="btn btn-outline btn-sm" data-nav-teacher="exams">${icons.calendar(13)} View calendar</button>
          </div>
          <table class="data-table">
            <thead>
              <tr>
                <th>Assessment</th>
                <th>Starts</th>
                <th>Candidates</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              ${data.schedule
                .map((ex) => {
                  const pill =
                    ex.status === "READY"
                      ? `<span class="pill pill-green"><span class="pill-dot"></span>Ready</span>`
                      : ex.status === "SCHEDULED"
                      ? `<span class="pill pill-blue"><span class="pill-dot"></span>Scheduled</span>`
                      : `<span class="pill pill-gray"><span class="pill-dot"></span>Draft</span>`;
                  return `
                    <tr class="clickable-row" data-edit-exam="${escapeHtml(ex.id)}">
                      <td>
                        <div class="row-primary">${escapeHtml(ex.title)}</div>
                        <div class="row-sub">${escapeHtml(ex.course_code)} · ${escapeHtml(ex.course_name)}</div>
                      </td>
                      <td>${escapeHtml(ex.starts_label)}</td>
                      <td>${ex.candidates_count}</td>
                      <td>${pill}</td>
                      <td style="text-align:right;color:var(--text-faint);">${icons.chevronRight(14)}</td>
                    </tr>
                  `;
                })
                .join("")}
            </tbody>
          </table>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Draft to finish</h3>
              <p class="card-sub">${draft ? escapeHtml(draft.title) : "All drafts published"}</p>
            </div>
          </div>
          ${
            draft
              ? `
                <div class="info-stack-row">
                  <span class="soft-icon-box soft-icon-amber">${icons.users(14)}</span>
                  <div>
                    <div class="row-primary" style="font-size:13px;">Finish the question set</div>
                    <div class="row-sub">${draft.question_count} of ${draft.target_question_count} questions added</div>
                  </div>
                </div>
                <div class="info-stack-row">
                  <span class="soft-icon-box soft-icon-amber">${icons.calendar(14)}</span>
                  <div>
                    <div class="row-primary" style="font-size:13px;">Set exam availability</div>
                    <div class="row-sub">${draft.starts_label === "Not scheduled" ? "No start or end time selected" : escapeHtml(draft.starts_label)}</div>
                  </div>
                </div>
                <div style="margin-top:12px;">
                  <button class="text-link-btn" data-edit-exam="${escapeHtml(draft.id)}">Continue editing ${icons.arrowRight(13)}</button>
                </div>
              `
              : `<p class="row-sub">No incomplete drafts remaining.</p>`
          }
        </div>
      </div>

      <!-- 02 / MONITOR -->
      <section class="phase-banner">
        <div>
          <div class="eyebrow">${icons.activity(13)} <span>02 / MONITOR</span></div>
          <h2 class="hero-title" style="color:var(--text-primary);">Live exam</h2>
          <p class="hero-sub">See who has checked in and follow issues reported to the proctor.</p>
          <button class="btn btn-primary" data-nav-teacher="live">Open session ${icons.arrowRight(14)}</button>
        </div>
        <div class="light-inset-card">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
            <span style="font-size:10.5px;font-weight:700;letter-spacing:0.06em;color:var(--text-muted);">CHEM 110 ATTENDANCE</span>
            <span class="pill pill-green"><span class="pill-dot"></span>${data.liveSessions.length} session live</span>
          </div>
          <div style="font-size:21px;font-weight:700;">69 / 72 <span style="font-size:12.5px;font-weight:500;color:var(--text-muted);">checked in</span></div>
          <div class="progress-track"><div class="progress-fill" style="width:96%;"></div></div>
          <div class="row-sub">3 candidates have not checked in.</div>
        </div>
      </section>

      <div class="grid-2-1">
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">My active session</h3>
              <p class="card-sub">Current exam for your assigned courses</p>
            </div>
            <button class="btn btn-outline btn-sm" data-nav-teacher="live">Session history</button>
          </div>
          <table class="data-table">
            <thead>
              <tr>
                <th>Assessment</th>
                <th>Ends</th>
                <th>Checked in</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              ${
                activeSession
                  ? `
                    <tr class="clickable-row" data-nav-teacher="live">
                      <td>
                        <div class="row-primary">${escapeHtml(activeSession.title)}</div>
                        <div class="row-sub">${escapeHtml(activeSession.course_code)} · ${escapeHtml(activeSession.course_name)}</div>
                      </td>
                      <td>11:00</td>
                      <td>69 / ${activeSession.candidates_count}</td>
                      <td><span class="pill pill-amber"><span class="pill-dot"></span>Attention</span></td>
                      <td style="text-align:right;color:var(--text-faint);">${icons.chevronRight(14)}</td>
                    </tr>
                  `
                  : `<tr><td colspan="5" class="row-sub">No active sessions for this course.</td></tr>`
              }
            </tbody>
          </table>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Proctor update</h3>
              <p class="card-sub">${data.incidents.length} incident${data.incidents.length === 1 ? "" : "s"} under review</p>
            </div>
          </div>
          ${
            incident
              ? `
                <div class="alert-box">
                  <span class="soft-icon-box soft-icon-amber">${icons.alertTriangle(14)}</span>
                  <div>
                    <div class="row-primary" style="font-size:13px;">${escapeHtml(incident.event_type.replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase()))}</div>
                    <div class="row-sub">${escapeHtml(incident.details)}</div>
                  </div>
                </div>
                <button class="text-link-btn" data-nav-teacher="live">View incident ${icons.arrowRight(13)}</button>
              `
              : `<p class="row-sub">No unresolved proctoring alerts.</p>`
          }
        </div>
      </div>

      <!-- 03 / GRADE -->
      <section class="phase-banner">
        <div>
          <div class="eyebrow">${icons.clipboard(13)} <span>03 / GRADE</span></div>
          <h2 class="hero-title" style="color:var(--text-primary);">Grading & feedback</h2>
          <p class="hero-sub">Score submissions, leave feedback, and send finished grades for approval.</p>
          <button class="btn btn-primary" data-nav-teacher="grading">Open grading queue ${icons.arrowRight(14)}</button>
        </div>
        <div class="light-inset-card">
          <div style="font-size:10.5px;font-weight:700;letter-spacing:0.06em;color:var(--text-muted);margin-bottom:8px;">GRADING QUEUE</div>
          <div class="receipt-row" style="padding:4px 0;">
            <span style="display:inline-flex;align-items:center;gap:7px;color:var(--text-primary);">${icons.clock(13)} Needs grading</span>
            <strong>${data.gradingQueue.NEEDS_GRADING}</strong>
          </div>
          <div class="receipt-row" style="padding:4px 0;">
            <span style="display:inline-flex;align-items:center;gap:7px;color:var(--text-primary);">${icons.alertTriangle(13)} Awaiting approval</span>
            <strong>${data.gradingQueue.AWAITING_APPROVAL}</strong>
          </div>
          <div class="receipt-row" style="padding:4px 0;">
            <span style="display:inline-flex;align-items:center;gap:7px;color:var(--text-primary);">${icons.check(13)} Released</span>
            <strong>${data.gradingQueue.RELEASED}</strong>
          </div>
        </div>
      </section>

      <div class="grid-2-1">
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Submissions by exam</h3>
              <p class="card-sub">Grades stay private until an admin releases them</p>
            </div>
            <button class="btn btn-outline btn-sm" id="btn-export-grades-overview">${icons.download(13)} Export grades (.xlsx)</button>
          </div>
          <table class="data-table">
            <thead>
              <tr>
                <th>Assessment</th>
                <th>Completed</th>
                <th>Submissions</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              ${data.submissions
                .map((s) => {
                  const st = s.status;
                  const pill =
                    st === "RELEASED"
                      ? `<span class="pill pill-green"><span class="pill-dot"></span>Released</span>`
                      : st === "AWAITING_APPROVAL"
                      ? `<span class="pill pill-blue"><span class="pill-dot"></span>Awaiting approval</span>`
                      : `<span class="pill pill-amber"><span class="pill-dot"></span>Needs grading</span>`;
                  return `
                    <tr class="clickable-row" data-nav-teacher="grading">
                      <td>
                        <div class="row-primary">${escapeHtml(s.title)}</div>
                        <div class="row-sub">${escapeHtml(s.course_code)} · ${escapeHtml(s.course_name)}</div>
                      </td>
                      <td>${escapeHtml(s.completed_date)}</td>
                      <td>${s.course_code === "BIO 201" && s.title.includes("Lab") ? "116 / 120" : `${s.total_candidates} / ${s.total_candidates}`}</td>
                      <td>${pill}</td>
                      <td style="text-align:right;color:var(--text-faint);">${icons.chevronRight(14)}</td>
                    </tr>
                  `;
                })
                .join("")}
            </tbody>
          </table>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Grade release</h3>
              <p class="card-sub">Teacher and admin responsibilities</p>
            </div>
          </div>
          <div class="info-stack-row">
            <span class="soft-icon-box soft-icon-blue">${icons.shieldCheck(14)}</span>
            <div>
              <div class="row-primary" style="font-size:13px;">Submit grades for approval</div>
              <div class="row-sub">Admins release approved grades to students.</div>
            </div>
          </div>
          <div class="info-stack-row">
            <span class="soft-icon-box soft-icon-amber">${icons.alertTriangle(14)}</span>
            <div>
              <div class="row-primary" style="font-size:13px;">Feedback stays private</div>
              <div class="row-sub">Students see feedback when grades are released.</div>
            </div>
          </div>
          <div style="margin-top:12px;">
            <button class="text-link-btn" data-nav-teacher="help">View grading policy ${icons.arrowRight(13)}</button>
          </div>
        </div>
      </div>
    `;

    container.querySelectorAll("[data-course-chip]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.courseFilter = btn.dataset.courseChip;
        this.renderOverview(container);
      });
    });

    container.querySelectorAll("[data-nav-teacher]").forEach((el) => {
      el.addEventListener("click", () => this.app.navigate("teacher", el.dataset.navTeacher));
    });

    container.querySelectorAll("[data-edit-exam]").forEach((el) => {
      el.addEventListener("click", () => this.openExamEditorModal(el.dataset.editExam, () => this.renderOverview(container)));
    });

    document.getElementById("btn-hero-create-exam")?.addEventListener("click", () => {
      this.openExamEditorModal(null, () => this.renderOverview(container));
    });

    document.getElementById("btn-overview-add-course")?.addEventListener("click", () => {
      this.openAddCourseModal(() => this.renderOverview(container));
    });

    document.getElementById("btn-export-grades-overview")?.addEventListener("click", async () => {
      await downloadAuthenticatedFile("/api/teacher/grading/export", "westbridge_grades_export.xlsx");
      this.app.toast("Excel file downloaded (.xlsx)", "success");
    });
  }

  openAddCourseModal(onCreated) {
    this.app.showModal(`
      <div class="modal-header">
        <div>
          <h3 class="card-title" style="font-size:17px;">Add a new course</h3>
          <p class="card-sub">Create a course for your teaching workspace and assign assessments to it.</p>
        </div>
        <button class="btn btn-outline btn-sm" id="modal-close-btn">Close</button>
      </div>

      <div class="grid-2">
        <div class="form-group">
          <label class="form-label">Course code</label>
          <input class="form-input" id="cr-code" placeholder="e.g. CS 101" required />
        </div>
        <div class="form-group">
          <label class="form-label">Course name</label>
          <input class="form-input" id="cr-name" placeholder="e.g. Intro to Algorithms" required />
        </div>
      </div>

      <div class="grid-2">
        <div class="form-group">
          <label class="form-label">Department</label>
          <input class="form-input" id="cr-dept" value="Sciences" placeholder="e.g. Computer Science" />
        </div>
        <div class="form-group">
          <label class="form-label">Enrolled candidates</label>
          <input type="number" class="form-input" id="cr-count" value="60" min="1" max="5000" />
        </div>
      </div>

      <label class="toggle-row" style="margin-bottom:14px;">
        <span style="font-size:12.5px;">Enroll demo students (Kamal Raj, Tarun H B, Sohan H D, Deekshith B S, Vikas, Vijay)</span>
        <input type="checkbox" id="cr-enroll-demo" checked />
      </label>

      <div id="cr-error" style="color:var(--red-700);font-size:12.5px;margin-bottom:10px;display:none;"></div>

      <div style="display:flex;justify-content:flex-end;gap:10px;">
        <button class="btn btn-outline" id="modal-cancel-btn">Cancel</button>
        <button class="btn btn-primary" id="modal-save-course">Create course</button>
      </div>
    `);

    document.getElementById("modal-close-btn")?.addEventListener("click", () => this.app.closeModal());
    document.getElementById("modal-cancel-btn")?.addEventListener("click", () => this.app.closeModal());
    document.getElementById("modal-save-course")?.addEventListener("click", async () => {
      const code = document.getElementById("cr-code").value.trim().toUpperCase();
      const name = document.getElementById("cr-name").value.trim();
      const department = document.getElementById("cr-dept").value.trim() || "Sciences";
      const enrolledCount = Number(document.getElementById("cr-count").value || 60);
      const enrollDemoStudent = document.getElementById("cr-enroll-demo").checked;
      const errEl = document.getElementById("cr-error");

      if (!code || !name) {
        errEl.textContent = "Please enter both a course code and course name.";
        errEl.style.display = "block";
        return;
      }

      try {
        await apiRequest("/api/teacher/classes", {
          method: "POST",
          body: JSON.stringify({ code, name, department, enrolledCount, enrollDemoStudent }),
        });
        this.app.closeModal();
        this.app.toast(`Course ${code} added`, "success");
        onCreated();
      } catch (err) {
        errEl.textContent = err.message;
        errEl.style.display = "block";
      }
    });
  }

  async renderClasses(container) {
    const data = await apiRequest("/api/teacher/classes");
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">My classes</h1>
          <p class="page-subtitle">Course enrollments and candidate rosters assigned to ${escapeHtml(this.app.currentUser?.name || "Prof. Poornima")}.</p>
        </div>
        <button class="btn btn-primary" id="btn-add-course">${icons.plus(14)} Add course</button>
      </div>

      <div class="grid-2">
        ${data.classes
          .map(
            (c) => `
          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">${escapeHtml(c.code)} · ${escapeHtml(c.name)}</h3>
                <p class="card-sub">${c.enrolled_count} enrolled students</p>
              </div>
              <span class="pill pill-blue">${escapeHtml(c.department)}</span>
            </div>
            <table class="data-table">
              <thead><tr><th>Student</th><th>Email</th></tr></thead>
              <tbody>
                ${c.students
                  .map(
                    (s) => `
                  <tr>
                    <td><strong>${escapeHtml(s.name)}</strong></td>
                    <td style="color:var(--text-muted);">${escapeHtml(s.email)}</td>
                  </tr>
                `
                  )
                  .join("")}
              </tbody>
            </table>
          </div>
        `
          )
          .join("")}
      </div>
    `;

    document.getElementById("btn-add-course")?.addEventListener("click", () => {
      this.openAddCourseModal(() => this.renderClasses(container));
    });
  }

  async renderMyExams(container) {
    const data = await apiRequest("/api/teacher/exams");
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">My exams</h1>
          <p class="page-subtitle">Create assessments, manage question pools, and configure anti-cheating policies.</p>
        </div>
        <button class="btn btn-primary" id="btn-new-exam">${icons.plus(14)} Create exam</button>
      </div>

      <div class="card">
        <table class="data-table">
          <thead>
            <tr>
              <th>Assessment</th>
              <th>Duration</th>
              <th>Questions</th>
              <th>Anti-Cheat Policy</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${data.exams
              .map((ex) => {
                const pol = ex.proctoring_policy || {};
                const checks = [
                  pol.fullscreenRequired !== false ? "Fullscreen" : null,
                  pol.tabSwitchDetection !== false ? "Tab lock" : null,
                  pol.shuffleQuestions ? "Shuffled Qs" : null,
                  pol.watermarkEnabled !== false ? "Watermark" : null,
                ]
                  .filter(Boolean)
                  .join(" · ");
                const pill =
                  ex.status === "READY"
                    ? `<span class="pill pill-green"><span class="pill-dot"></span>Ready</span>`
                    : ex.status === "LIVE_ATTENTION"
                    ? `<span class="pill pill-amber"><span class="pill-dot"></span>Live</span>`
                    : ex.status === "SCHEDULED"
                    ? `<span class="pill pill-blue"><span class="pill-dot"></span>Scheduled</span>`
                    : `<span class="pill pill-gray"><span class="pill-dot"></span>Draft</span>`;
                return `
                  <tr>
                    <td>
                      <div class="row-primary">${escapeHtml(ex.title)}</div>
                      <div class="row-sub">${escapeHtml(ex.course_code)} · ${escapeHtml(ex.starts_label)}</div>
                    </td>
                    <td>${ex.duration_minutes} min</td>
                    <td>${ex.question_count} / ${ex.target_question_count}</td>
                    <td style="font-size:12px;color:var(--text-secondary);">${escapeHtml(checks || "Standard")}</td>
                    <td>${pill}</td>
                    <td style="text-align:right;">
                      <button class="btn btn-outline btn-sm" data-edit-exam="${escapeHtml(ex.id)}">Edit & policy</button>
                    </td>
                  </tr>
                `;
              })
              .join("")}
          </tbody>
        </table>
      </div>
    `;

    document.getElementById("btn-new-exam")?.addEventListener("click", () => {
      this.openExamEditorModal(null, () => this.renderMyExams(container));
    });
    container.querySelectorAll("[data-edit-exam]").forEach((btn) => {
      btn.addEventListener("click", () => this.openExamEditorModal(btn.dataset.editExam, () => this.renderMyExams(container)));
    });
  }

  async openExamEditorModal(examId, onSaved) {
    const classesRes = await apiRequest("/api/teacher/classes");
    const availableCourses = classesRes.classes || [];
    const defaultCourseCode = availableCourses[0]?.code || "BIO 201";

    let exam = {
      title: "",
      course_code: defaultCourseCode,
      duration_minutes: 30,
      starts_label: "Thu, 15:00",
      window_label: "15:00–16:00 EDT",
      published: 1,
      proctoring_policy: {
        fullscreenRequired: true,
        tabSwitchDetection: true,
        blockClipboard: true,
        blockDevtools: true,
        watermarkEnabled: true,
        shuffleQuestions: true,
        shuffleOptions: true,
        suspicionThreshold: 60,
      },
      questions: [
        {
          prompt: "Sample question: Which cellular organelle generates the majority of cellular ATP?",
          options: ["Golgi apparatus", "Mitochondrion", "Lysosome", "Peroxisome"],
          correctIndex: 1,
        },
      ],
    };

    if (examId) {
      const res = await apiRequest(`/api/teacher/exams/${examId}`);
      exam = res.exam;
    }

    const pol = exam.proctoring_policy || {};
    const editableQuestions = (exam.questions || []).map((q) => ({
      id: q.id || null,
      prompt: q.prompt || "",
      options: Array.isArray(q.options) && q.options.length >= 2 ? [...q.options] : ["Option A", "Option B", "Option C", "Option D"],
      correctIndex: Number(q.correct_index ?? q.correctIndex ?? 0),
      points: Number(q.points ?? 1),
    }));

    this.app.showModal(`
      <div class="modal-header">
        <div>
          <h3 class="card-title" style="font-size:17px;">${examId ? "Edit assessment, solutions & anti-cheat policy" : "Create new assessment"}</h3>
          <p class="card-sub">Solutions entered here stay hidden from students and auto-evaluate marks right after submission.</p>
        </div>
        <button class="btn btn-outline btn-sm" id="modal-close-btn">Close</button>
      </div>

      <div class="grid-2">
        <div class="form-group">
          <label class="form-label">Assessment title</label>
          <input class="form-input" id="ex-title" value="${escapeHtml(exam.title)}" placeholder="e.g. Biology 201 · Quiz 3" />
        </div>
        <div class="form-group">
          <label class="form-label">Course</label>
          <select class="form-select" id="ex-course">
            ${availableCourses
              .map(
                (c) =>
                  `<option value="${escapeHtml(c.code)}" ${exam.course_code === c.code ? "selected" : ""}>${escapeHtml(c.code)} · ${escapeHtml(c.name)}</option>`
              )
              .join("")}
          </select>
        </div>
      </div>

      <div class="grid-2">
        <div class="form-group">
          <label class="form-label">Duration (minutes)</label>
          <input type="number" class="form-input" id="ex-duration" value="${exam.duration_minutes}" min="5" max="240" />
        </div>
        <div class="form-group">
          <label class="form-label">Auto-submit strike limit</label>
          <input type="number" class="form-input" id="pol-strikes" value="${Number(pol.maxStrikes || 3)}" min="1" max="10" />
        </div>
      </div>

      <div class="form-group">
        <label class="form-label">Start schedule label</label>
        <input class="form-input" id="ex-starts" value="${escapeHtml(exam.starts_label)}" />
      </div>

      <div class="card" style="background:var(--bg-canvas);margin-bottom:14px;padding:14px 16px;">
        <div style="font-size:12.5px;font-weight:700;margin-bottom:8px;">Strict Anti-Cheating Controls</div>
        <label class="toggle-row">
          <span style="font-size:12.5px;">Force fullscreen on start (hide questions if exited)</span>
          <input type="checkbox" id="pol-fs" ${pol.fullscreenRequired !== false ? "checked" : ""} />
        </label>
        <label class="toggle-row">
          <span style="font-size:12.5px;">Log tab switches & window focus loss as strikes</span>
          <input type="checkbox" id="pol-tab" ${pol.tabSwitchDetection !== false ? "checked" : ""} />
        </label>
        <label class="toggle-row">
          <span style="font-size:12.5px;">Block copy/paste, right-click, PrintScreen & DevTools</span>
          <input type="checkbox" id="pol-clip" ${pol.blockClipboard !== false ? "checked" : ""} />
        </label>
        <label class="toggle-row">
          <span style="font-size:12.5px;">Randomize question & option order per student</span>
          <input type="checkbox" id="pol-shuffle" ${pol.shuffleQuestions ? "checked" : ""} />
        </label>
        <label class="toggle-row">
          <span style="font-size:12.5px;">Embed dynamic student ID & attempt watermark</span>
          <input type="checkbox" id="pol-wm" ${pol.watermarkEnabled !== false ? "checked" : ""} />
        </label>
      </div>

      <div class="form-group">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
          <label class="form-label" style="margin:0;">Questions & Hidden Teacher Solutions (<span id="q-count-label">${editableQuestions.length}</span>)</label>
          <button type="button" class="btn btn-outline btn-sm" id="btn-add-question">${icons.plus(13)} Add question</button>
        </div>
        <div id="builder-q-list" style="max-height:260px;overflow-y:auto;padding-right:4px;"></div>
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:16px;">
        <label style="display:flex;align-items:center;gap:8px;font-size:12.5px;font-weight:600;">
          <input type="checkbox" id="ex-publish" ${exam.published ? "checked" : ""} />
          Publish to students immediately
        </label>
        <div style="display:flex;gap:8px;">
          <button class="btn btn-outline" id="modal-cancel-btn">Cancel</button>
          <button class="btn btn-primary" id="modal-save-exam">Save exam & solutions</button>
        </div>
      </div>
    `);

    const renderQuestionsEditor = () => {
      const listEl = document.getElementById("builder-q-list");
      const countEl = document.getElementById("q-count-label");
      if (countEl) countEl.textContent = String(editableQuestions.length);
      if (!listEl) return;

      listEl.innerHTML = editableQuestions
        .map(
          (q, qi) => `
          <div class="q-editor-card">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
              <strong style="font-size:12.5px;">Question ${qi + 1}</strong>
              ${
                editableQuestions.length > 1
                  ? `<button type="button" class="btn btn-outline btn-sm" data-del-q="${qi}" style="padding:3px 8px;font-size:11px;">Remove</button>`
                  : ""
              }
            </div>
            <input class="form-input" data-q-prompt="${qi}" value="${escapeHtml(q.prompt)}" placeholder="Enter question text..." style="margin-bottom:8px;" />
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
              ${q.options
                .map(
                  (opt, oi) => `
                <label style="display:flex;align-items:center;gap:6px;font-size:12px;">
                  <input type="radio" name="sol_${qi}" value="${oi}" data-q-sol="${qi}" ${q.correctIndex === oi ? "checked" : ""} title="Mark as correct solution" />
                  <input class="form-input" data-q-opt="${qi}:${oi}" value="${escapeHtml(opt)}" style="padding:6px 8px;font-size:12px;" />
                </label>
              `
                )
                .join("")}
            </div>
            <div class="row-sub" style="margin-top:5px;">Select the radio button next to the correct solution (used for post-submit auto-grading).</div>
          </div>
        `
        )
        .join("");

      listEl.querySelectorAll("[data-q-prompt]").forEach((inp) => {
        inp.addEventListener("input", () => {
          editableQuestions[Number(inp.dataset.qPrompt)].prompt = inp.value;
        });
      });
      listEl.querySelectorAll("[data-q-opt]").forEach((inp) => {
        inp.addEventListener("input", () => {
          const [qi, oi] = inp.dataset.qOpt.split(":").map(Number);
          editableQuestions[qi].options[oi] = inp.value;
        });
      });
      listEl.querySelectorAll("[data-q-sol]").forEach((rad) => {
        rad.addEventListener("change", () => {
          editableQuestions[Number(rad.dataset.qSol)].correctIndex = Number(rad.value);
        });
      });
      listEl.querySelectorAll("[data-del-q]").forEach((btn) => {
        btn.addEventListener("click", () => {
          editableQuestions.splice(Number(btn.dataset.delQ), 1);
          renderQuestionsEditor();
        });
      });
    };

    renderQuestionsEditor();

    document.getElementById("btn-add-question")?.addEventListener("click", () => {
      editableQuestions.push({
        id: null,
        prompt: "",
        options: ["Option A", "Option B", "Option C", "Option D"],
        correctIndex: 0,
        points: 1,
      });
      renderQuestionsEditor();
    });

    document.getElementById("modal-close-btn")?.addEventListener("click", () => this.app.closeModal());
    document.getElementById("modal-cancel-btn")?.addEventListener("click", () => this.app.closeModal());
    document.getElementById("modal-save-exam")?.addEventListener("click", async () => {
      const cleanedQuestions = editableQuestions.map((q, idx) => ({
        id: q.id,
        prompt: q.prompt.trim() || `Question ${idx + 1}`,
        options: q.options.map((o, oi) => o.trim() || `Option ${oi + 1}`),
        correctIndex: Number(q.correctIndex || 0),
        points: Number(q.points || 1),
      }));

      const payload = {
        title: document.getElementById("ex-title").value.trim() || "New Assessment",
        courseCode: document.getElementById("ex-course").value,
        durationMinutes: Number(document.getElementById("ex-duration").value || 30),
        startsLabel: document.getElementById("ex-starts").value.trim() || "Today, 15:00",
        publish: document.getElementById("ex-publish").checked,
        questions: cleanedQuestions,
        policy: {
          fullscreenRequired: document.getElementById("pol-fs").checked,
          tabSwitchDetection: document.getElementById("pol-tab").checked,
          blockClipboard: document.getElementById("pol-clip").checked,
          blockDevtools: document.getElementById("pol-clip").checked,
          shuffleQuestions: document.getElementById("pol-shuffle").checked,
          shuffleOptions: document.getElementById("pol-shuffle").checked,
          watermarkEnabled: document.getElementById("pol-wm").checked,
          multiMonitorCheck: true,
          maxStrikes: Math.max(1, Number(document.getElementById("pol-strikes").value || 3)),
          suspicionThreshold: 60,
        },
      };

      if (examId) {
        await apiRequest(`/api/teacher/exams/${examId}`, { method: "PUT", body: JSON.stringify(payload) });
      } else {
        await apiRequest("/api/teacher/exams", { method: "POST", body: JSON.stringify(payload) });
      }

      this.app.closeModal();
      this.app.toast("Assessment & solutions saved", "success");
      onSaved();
    });
  }

  async renderLiveExams(container) {
    const load = async () => {
      const data = await apiRequest("/api/teacher/live");
      container.innerHTML = `
        <div class="page-header">
          <div>
            <h1 class="page-title">Live exam monitor</h1>
            <p class="page-subtitle">Real-time student session status, 3-strike tracking, and proctor actions.</p>
          </div>
          <span class="pill pill-green"><span class="pill-dot"></span>Auto-refreshing every 5s</span>
        </div>

        <div class="grid-2-1">
          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">Active & recent candidate sessions</h3>
                <p class="card-sub">Sorted by highest strikes and suspicion score</p>
              </div>
              <button class="btn btn-outline btn-sm" id="btn-refresh-live">Refresh</button>
            </div>
            <table class="data-table">
              <thead>
                <tr>
                  <th>Candidate</th>
                  <th>Exam</th>
                  <th>Progress</th>
                  <th>Strikes</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                ${
                  data.attempts.length === 0
                    ? `<tr><td colspan="6" class="row-sub">No active sessions right now.</td></tr>`
                    : data.attempts
                        .map((a) => {
                          const strikes = a.strike_count ?? 0;
                          const maxStrikes = a.max_strikes ?? 3;
                          const strikePill =
                            strikes >= maxStrikes
                              ? `<span class="pill pill-red">${strikes} / ${maxStrikes}</span>`
                              : strikes >= 1
                              ? `<span class="pill pill-amber">${strikes} / ${maxStrikes}</span>`
                              : `<span class="pill pill-green">${strikes} / ${maxStrikes}</span>`;
                          const stPill =
                            a.status === "AUTO_SUBMITTED_STRIKES"
                              ? `<span class="pill pill-red"><span class="pill-dot"></span>3-Strike Auto-Submit</span>`
                              : a.status === "FLAGGED"
                              ? `<span class="pill pill-amber"><span class="pill-dot"></span>Attention</span>`
                              : a.status === "SUBMITTED"
                              ? `<span class="pill pill-green"><span class="pill-dot"></span>Submitted</span>`
                              : `<span class="pill pill-blue"><span class="pill-dot"></span>Active</span>`;
                          return `
                            <tr>
                              <td>
                                <div class="row-primary">${escapeHtml(a.student_name)}</div>
                                <div class="row-sub">${escapeHtml(a.student_email)}</div>
                              </td>
                              <td>${escapeHtml(a.exam_title)}</td>
                              <td>${a.answered_count} / ${a.total_questions}</td>
                              <td>${strikePill}</td>
                              <td>${stPill}</td>
                              <td>
                                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                                  ${
                                    strikes > 0 || a.status === "AUTO_SUBMITTED_STRIKES" || a.status === "TERMINATED" || a.status === "FLAGGED"
                                      ? `<button class="btn btn-primary btn-sm" data-live-action="RE_ENABLE" data-att="${escapeHtml(a.id)}" title="Clear accidental strikes and let student resume">Re-enable student</button>`
                                      : ""
                                  }
                                  <button class="btn btn-outline btn-sm" data-live-action="WARN" data-att="${escapeHtml(a.id)}">Warn</button>
                                  <button class="btn btn-outline btn-sm" data-live-action="RESOLVE" data-att="${escapeHtml(a.id)}">Clear</button>
                                  ${
                                    !a.submitted_at
                                      ? `<button class="btn btn-danger btn-sm" data-live-action="TERMINATE" data-att="${escapeHtml(a.id)}">End</button>`
                                      : ""
                                  }
                                </div>
                              </td>
                            </tr>
                          `;
                        })
                        .join("")
                }
              </tbody>
            </table>
          </div>

          <div style="display:flex;flex-direction:column;gap:16px;">
            <div class="card">
              <div class="card-header">
                <div>
                  <h3 class="card-title">Retake permission requests</h3>
                  <p class="card-sub">${(data.retakeRequests || []).filter((r) => r.status === "PENDING").length} pending approval</p>
                </div>
              </div>
              <div style="max-height:240px;overflow-y:auto;">
                ${
                  (data.retakeRequests || []).length === 0
                    ? `<p class="row-sub">No retake requests yet.</p>`
                    : (data.retakeRequests || [])
                        .map((r) => {
                          const pill =
                            r.status === "APPROVED"
                              ? `<span class="pill pill-green">Approved</span>`
                              : r.status === "REJECTED"
                              ? `<span class="pill pill-red">Declined</span>`
                              : `<span class="pill pill-amber">Pending</span>`;
                          return `
                            <div class="info-stack-row" style="flex-direction:column;gap:6px;">
                              <div style="display:flex;align-items:center;justify-content:space-between;width:100%;gap:8px;">
                                <strong style="font-size:12.5px;">${escapeHtml(r.student_name)} · ${escapeHtml(r.course_code)}</strong>
                                ${pill}
                              </div>
                              <div class="row-sub">${escapeHtml(r.exam_title)}</div>
                              <div style="font-size:12px;color:var(--text-secondary);">"${escapeHtml(r.reason)}"</div>
                              ${
                                r.status === "PENDING"
                                  ? `<div style="display:flex;gap:6px;">
                                      <button class="btn btn-primary btn-sm" data-tea-retake="APPROVE" data-rid="${escapeHtml(r.id)}">Approve Retake</button>
                                      <button class="btn btn-outline btn-sm" data-tea-retake="REJECT" data-rid="${escapeHtml(r.id)}">Decline</button>
                                    </div>`
                                  : ""
                              }
                            </div>
                          `;
                        })
                        .join("")
                }
              </div>
            </div>

            <div class="card">
              <div class="card-header">
                <div>
                  <h3 class="card-title">Proctoring event feed</h3>
                  <p class="card-sub">Latest anti-cheat telemetry</p>
                </div>
              </div>
              <div style="max-height:320px;overflow-y:auto;">
                ${
                  data.events.length === 0
                    ? `<p class="row-sub">No events logged yet.</p>`
                    : data.events
                        .map((ev) => {
                          const iconTone = ev.severity === "RED" ? "soft-icon-red" : "soft-icon-amber";
                          return `
                            <div class="info-stack-row">
                              <span class="soft-icon-box ${iconTone}">${icons.alertTriangle(14)}</span>
                              <div>
                                <div class="row-primary" style="font-size:12.5px;">${escapeHtml(ev.student_name)} · ${escapeHtml(ev.event_type)} (+${ev.weight_applied})</div>
                                <div class="row-sub">${escapeHtml(ev.details)}</div>
                              </div>
                            </div>
                          `;
                        })
                        .join("")
                }
              </div>
            </div>
          </div>
        </div>
      `;

      document.getElementById("btn-refresh-live")?.addEventListener("click", load);
      container.querySelectorAll("[data-tea-retake]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          await apiRequest(`/api/teacher/retakes/${btn.dataset.rid}/decision`, {
            method: "POST",
            body: JSON.stringify({ decision: btn.dataset.teaRetake }),
          });
          this.app.toast(btn.dataset.teaRetake === "APPROVE" ? "Retake approved" : "Retake declined", "success");
          this.app.refreshNotificationBadge(false);
          load();
        });
      });
      container.querySelectorAll("[data-live-action]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          await apiRequest(`/api/teacher/live/attempts/${btn.dataset.att}/action`, {
            method: "POST",
            body: JSON.stringify({ action: btn.dataset.liveAction }),
          });
          this.app.toast(`Action ${btn.dataset.liveAction} applied`, "success");
          load();
        });
      });
    };

    await load();
    this.livePoll = setInterval(load, 5000);
  }

  async renderGrading(container) {
    const data = await apiRequest("/api/teacher/grading");
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Grading & feedback</h1>
          <p class="page-subtitle">Review submissions, inspect integrity logs, and release grades to students.</p>
        </div>
        <button class="btn btn-outline" id="btn-export-grades-xlsx">${icons.download(14)} Export Excel (.xlsx)</button>
      </div>

      <div class="card">
        <table class="data-table">
          <thead>
            <tr>
              <th>Student</th>
              <th>Assessment</th>
              <th>Score</th>
              <th>Integrity</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${data.submissions
              .map((sub) => {
                const st = sub.status;
                const pill =
                  st === "RELEASED"
                    ? `<span class="pill pill-green"><span class="pill-dot"></span>Released</span>`
                    : st === "AWAITING_APPROVAL"
                    ? `<span class="pill pill-blue"><span class="pill-dot"></span>Awaiting approval</span>`
                    : `<span class="pill pill-amber"><span class="pill-dot"></span>Needs grading</span>`;
                const susp = sub.suspicion_score ?? 0;
                return `
                  <tr>
                    <td>
                      <div class="row-primary">${escapeHtml(sub.student_name)}</div>
                      <div class="row-sub">${escapeHtml(sub.student_email)}</div>
                    </td>
                    <td>
                      <div class="row-primary">${escapeHtml(sub.title)}</div>
                      <div class="row-sub">${escapeHtml(sub.course_code)} · ${escapeHtml(sub.submitted_label)}</div>
                    </td>
                    <td><strong>${sub.score !== null ? `${sub.score} / ${sub.max_score}` : `— / ${sub.max_score}`}</strong></td>
                    <td><span class="pill ${susp >= 50 ? "pill-red" : susp >= 20 ? "pill-amber" : "pill-green"}">${susp} pts</span></td>
                    <td>${pill}</td>
                    <td style="text-align:right;">
                      <button class="btn btn-outline btn-sm" data-grade-id="${escapeHtml(sub.id)}">Review & grade</button>
                    </td>
                  </tr>
                `;
              })
              .join("")}
          </tbody>
        </table>
      </div>
    `;

    document.getElementById("btn-export-grades-xlsx")?.addEventListener("click", async () => {
      await downloadAuthenticatedFile("/api/teacher/grading/export", "westbridge_grades_export.xlsx");
      this.app.toast("Excel file downloaded (.xlsx)", "success");
    });

    container.querySelectorAll("[data-grade-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sub = data.submissions.find((s) => s.id === btn.dataset.gradeId);
        if (!sub) return;
        this.app.showModal(`
          <div class="modal-header">
            <div>
              <h3 class="card-title" style="font-size:17px;">${escapeHtml(sub.title)}</h3>
              <p class="card-sub">${escapeHtml(sub.student_name)} · Suspicion score: ${sub.suspicion_score ?? 0} pts</p>
            </div>
            <button class="btn btn-outline btn-sm" id="modal-close-btn">Close</button>
          </div>

          ${
            sub.events?.length
              ? `
                <div style="margin-bottom:14px;">
                  <div class="form-label">Integrity events (${sub.events.length})</div>
                  <div style="max-height:130px;overflow-y:auto;border:1px solid var(--border-default);border-radius:8px;padding:8px 12px;">
                    ${sub.events
                      .map((ev) => `<div class="row-sub" style="padding:3px 0;"><strong>${escapeHtml(ev.event_type)}</strong>: ${escapeHtml(ev.details)}</div>`)
                      .join("")}
                  </div>
                </div>
              `
              : ""
          }

          <div class="grid-2">
            <div class="form-group">
              <label class="form-label">Score (out of ${sub.max_score})</label>
              <input type="number" step="0.5" class="form-input" id="gr-score" value="${sub.score ?? sub.max_score}" max="${sub.max_score}" min="0" />
            </div>
            <div class="form-group">
              <label class="form-label">Status</label>
              <select class="form-select" id="gr-status">
                <option value="RELEASED" ${sub.status === "RELEASED" ? "selected" : ""}>Released (visible to student)</option>
                <option value="AWAITING_APPROVAL" ${sub.status === "AWAITING_APPROVAL" ? "selected" : ""}>Awaiting approval</option>
                <option value="NEEDS_GRADING" ${sub.status === "NEEDS_GRADING" ? "selected" : ""}>Needs grading</option>
              </select>
            </div>
          </div>

          <div class="form-group">
            <label class="form-label">Feedback</label>
            <textarea class="form-textarea" id="gr-feedback" rows="3">${escapeHtml(sub.feedback || "")}</textarea>
          </div>

          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;">
            <div>
              ${
                sub.attempt_id
                  ? `<button class="btn btn-outline" id="modal-reenable-student" title="Clear accidental strikes and allow student to resume">Re-enable student (reset strikes)</button>`
                  : ""
              }
            </div>
            <div style="display:flex;gap:10px;">
              <button class="btn btn-outline" id="modal-cancel-btn">Cancel</button>
              <button class="btn btn-primary" id="modal-save-grade">Save grade</button>
            </div>
          </div>
        `);

        document.getElementById("modal-close-btn")?.addEventListener("click", () => this.app.closeModal());
        document.getElementById("modal-cancel-btn")?.addEventListener("click", () => this.app.closeModal());
        document.getElementById("modal-reenable-student")?.addEventListener("click", async () => {
          await apiRequest(`/api/teacher/live/attempts/${sub.attempt_id}/action`, {
            method: "POST",
            body: JSON.stringify({ action: "RE_ENABLE" }),
          });
          this.app.closeModal();
          this.app.toast("Student re-enabled with 0/3 strikes and can resume the exam.", "success");
          this.renderGrading(container);
        });
        document.getElementById("modal-save-grade")?.addEventListener("click", async () => {
          await apiRequest(`/api/teacher/grading/${sub.id}/grade`, {
            method: "POST",
            body: JSON.stringify({
              score: Number(document.getElementById("gr-score").value),
              status: document.getElementById("gr-status").value,
              feedback: document.getElementById("gr-feedback").value,
            }),
          });
          this.app.closeModal();
          this.app.toast("Grade updated", "success");
          this.renderGrading(container);
        });
      });
    });
  }

  async renderPreferences(container) {
    const { preferences } = await apiRequest("/api/teacher/preferences");
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Preferences</h1>
          <p class="page-subtitle">Default exam security and grading policies for new assessments.</p>
        </div>
      </div>

      <div class="card" style="max-width:680px;">
        <div class="grid-2">
          <div class="form-group">
            <label class="form-label">Default exam duration (minutes)</label>
            <input type="number" class="form-input" id="pref-dur" value="${preferences.default_duration || 45}" />
          </div>
          <div class="form-group">
            <label class="form-label">Auto-flag suspicion threshold (points)</label>
            <input type="number" class="form-input" id="pref-thresh" value="${preferences.suspicion_threshold || 60}" />
          </div>
        </div>
        <label class="toggle-row">
          <span>Require fullscreen mode by default</span>
          <input type="checkbox" id="pref-fs" ${preferences.fullscreen_required ? "checked" : ""} />
        </label>
        <label class="toggle-row">
          <span>Enable dynamic student watermark</span>
          <input type="checkbox" id="pref-wm" ${preferences.watermark_enabled ? "checked" : ""} />
        </label>
        <label class="toggle-row">
          <span>Shuffle MCQ option order by default</span>
          <input type="checkbox" id="pref-shuf" ${preferences.shuffle_options_default ? "checked" : ""} />
        </label>
        <div style="margin-top:16px;">
          <button class="btn btn-primary" id="btn-save-prefs">Save preferences</button>
        </div>
      </div>
    `;

    document.getElementById("btn-save-prefs")?.addEventListener("click", async () => {
      await apiRequest("/api/teacher/preferences", {
        method: "PUT",
        body: JSON.stringify({
          default_duration: Number(document.getElementById("pref-dur").value),
          suspicion_threshold: Number(document.getElementById("pref-thresh").value),
          fullscreen_required: document.getElementById("pref-fs").checked,
          watermark_enabled: document.getElementById("pref-wm").checked,
          shuffle_options_default: document.getElementById("pref-shuf").checked,
        }),
      });
      this.app.toast("Preferences saved", "success");
    });
  }

  async renderHelp(container) {
    const data = await apiRequest("/api/teacher/tickets");
    const tickets = data.tickets || [];

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Faculty help center & admin tickets</h1>
          <p class="page-subtitle">Raise issues to Institutional Admin and review integrity guidelines.</p>
        </div>
      </div>

      <div class="grid-2" style="margin-bottom:16px;">
        <div class="card">
          <h3 class="card-title">Raise a ticket to Admin</h3>
          <p class="card-sub" style="margin-bottom:14px;">Request roster updates, student account fixes, or platform support</p>
          <form id="tea-ticket-form">
            <div class="grid-2">
              <div class="form-group">
                <label class="form-label">Category</label>
                <select class="form-select" id="tea-tkt-cat">
                  <option value="Roster / Exam Setup">Roster / Exam Setup</option>
                  <option value="Student / Account Issue">Student / Account Issue</option>
                  <option value="Proctoring / Technical Bug">Proctoring / Technical Bug</option>
                  <option value="Grade Release Request">Grade Release Request</option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Priority</label>
                <select class="form-select" id="tea-tkt-prio">
                  <option value="HIGH">High</option>
                  <option value="MEDIUM" selected>Medium</option>
                  <option value="LOW">Low</option>
                </select>
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Subject</label>
              <input class="form-input" id="tea-tkt-subj" placeholder="e.g. Enroll late transfer students to CHEM 110" required />
            </div>
            <div class="form-group">
              <label class="form-label">Problem description</label>
              <textarea class="form-textarea" id="tea-tkt-desc" rows="3" placeholder="Provide details for the Academic Operations Admin..." required></textarea>
            </div>
            <button type="submit" class="btn btn-primary">Submit ticket to Admin</button>
          </form>
        </div>

        <div class="card">
          <h3 class="card-title">My submitted tickets (${tickets.length})</h3>
          <p class="card-sub" style="margin-bottom:14px;">Responses from Westbridge University Admin</p>
          <div style="max-height:320px;overflow-y:auto;">
            ${
              tickets.length === 0
                ? `<p class="row-sub">No tickets submitted yet.</p>`
                : tickets
                    .map((t) => {
                      const pill =
                        t.status === "RESOLVED"
                          ? `<span class="pill pill-green">Resolved</span>`
                          : t.status === "IN_REVIEW"
                          ? `<span class="pill pill-blue">In review</span>`
                          : `<span class="pill pill-amber">Open</span>`;
                      return `
                        <div class="info-stack-row" style="flex-direction:column;gap:6px;">
                          <div style="display:flex;align-items:center;justify-content:space-between;width:100%;gap:8px;">
                            <strong style="font-size:13px;">${escapeHtml(t.subject)}</strong>
                            ${pill}
                          </div>
                          <div class="row-sub">${escapeHtml(t.category)} · Priority: ${escapeHtml(t.priority)}</div>
                          <div style="font-size:12.5px;color:var(--text-secondary);">${escapeHtml(t.description)}</div>
                          ${
                            t.admin_reply
                              ? `<div style="background:var(--bg-ice);border:1px solid var(--border-ice);border-radius:8px;padding:8px 10px;font-size:12px;color:var(--text-primary);">
                                  <strong>Admin reply:</strong> ${escapeHtml(t.admin_reply)}
                                </div>`
                              : ""
                          }
                        </div>
                      `;
                    })
                    .join("")
            }
          </div>
        </div>
      </div>

      <div class="card" style="max-width:760px;">
        <div class="info-stack-row">
          <span class="soft-icon-box soft-icon-blue">${icons.shieldCheck(15)}</span>
          <div>
            <div class="row-primary">Zero-trust answer delivery</div>
            <div class="row-sub">Correct answer indices are never transmitted to student browsers; grading occurs strictly on the server upon submission or timer expiration.</div>
          </div>
        </div>
        <div class="info-stack-row">
          <span class="soft-icon-box soft-icon-amber">${icons.alertTriangle(15)}</span>
          <div>
            <div class="row-primary">Weighted suspicion scoring & strike recovery</div>
            <div class="row-sub">If a student receives strikes by mistake, use Re-enable student in Live exams or Grading to reset their strikes to 0/3.</div>
          </div>
        </div>
      </div>
    `;

    document.getElementById("tea-ticket-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      await apiRequest("/api/teacher/tickets", {
        method: "POST",
        body: JSON.stringify({
          category: document.getElementById("tea-tkt-cat").value,
          priority: document.getElementById("tea-tkt-prio").value,
          subject: document.getElementById("tea-tkt-subj").value.trim(),
          description: document.getElementById("tea-tkt-desc").value.trim(),
        }),
      });
      this.app.toast("Ticket submitted to Admin", "success");
      this.renderHelp(container);
    });
  }
}
