import { apiRequest, downloadAuthenticatedFile } from "./api.js";
import { icons } from "./icons.js";

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export class AdminController {
  constructor(app) {
    this.app = app;
    this.roleFilter = "ALL";
    this.ticketFilter = "ALL";
    this.userSearch = "";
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
    if (tab === "exams") return this.renderExams(container);
    if (tab === "live") return this.renderLiveSessions(container);
    if (tab === "results") return this.renderResults(container);
    if (tab === "people") return this.renderPeople(container);
    if (tab === "tickets") return this.renderTickets(container);
    if (tab === "settings") return this.renderSettings(container);
    if (tab === "help") return this.renderHelp(container);
    return this.renderOverview(container);
  }

  async renderOverview(container) {
    const data = await apiRequest("/api/admin/overview");
    const next = data.upcomingExams[0];
    const active = data.activeSessions[0];
    const incident = data.incidents[0];

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Assessment operations</h1>
          <p class="page-subtitle">Plan exams, supervise live sessions, and release results from one workspace.</p>
        </div>
        <div class="date-chip">${icons.calendar(14)} <span>${escapeHtml(data.dateLabel)}</span></div>
      </div>

      <!-- 01 / PLAN -->
      <section class="navy-hero">
        <div>
          <div class="eyebrow">${icons.calendar(13)} <span>01 / PLAN</span></div>
          <h2 class="hero-title">Exam planning</h2>
          <p class="hero-sub">Schedule assessments, manage students & teachers (${data.counts.students} students · ${data.counts.teachers} teachers), and check readiness.</p>
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <button class="btn btn-white" data-nav-admin="exams">${icons.plus(14)} Manage exams</button>
            <button class="btn btn-outline" style="background:rgba(255,255,255,0.1);border-color:rgba(255,255,255,0.22);color:#fff;" data-nav-admin="people">
              ${icons.users(14)} Manage people
            </button>
            <button class="btn btn-outline" style="background:rgba(255,255,255,0.1);border-color:rgba(255,255,255,0.22);color:#fff;" data-nav-admin="tickets">
              ${icons.helpCircle(14)} Tickets (${data.counts.openTickets ?? 0} open)
            </button>
          </div>
        </div>
        <div class="navy-inset-card">
          <div class="eyebrow" style="margin-bottom:4px;">${icons.clock(13)} <span>NEXT START</span></div>
          ${
            next
              ? `
                <div class="navy-inset-title">${escapeHtml(next.title)}</div>
                <div class="navy-inset-meta">${escapeHtml(next.starts_label)} · ${next.candidates_count} candidates</div>
                <hr class="navy-inset-divider" />
                <div class="navy-inset-meta" style="display:flex;align-items:center;gap:6px;color:#e2e8f0;">
                  ${icons.check(13)} <span>Roster and exam settings confirmed</span>
                </div>
              `
              : `<div class="navy-inset-meta">No upcoming assessments scheduled.</div>`
          }
        </div>
      </section>

      <div class="grid-2-1">
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Upcoming exams</h3>
              <p class="card-sub">Next 7 days · Campus time (EDT)</p>
            </div>
            <button class="btn btn-outline btn-sm" data-nav-admin="exams">View calendar</button>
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
              ${data.upcomingExams
                .slice(0, 5)
                .map((ex) => {
                  const pill =
                    ex.status === "READY"
                      ? `<span class="pill pill-green"><span class="pill-dot"></span>Ready</span>`
                      : ex.status === "SCHEDULED"
                      ? `<span class="pill pill-blue"><span class="pill-dot"></span>Scheduled</span>`
                      : `<span class="pill pill-amber"><span class="pill-dot"></span>Needs setup</span>`;
                  return `
                    <tr class="clickable-row" data-nav-admin="exams">
                      <td>
                        <div class="row-primary">${escapeHtml(ex.title)}</div>
                        <div class="row-sub">${escapeHtml(ex.course_code)} · ${escapeHtml(ex.course_name)} · ${escapeHtml(ex.teacher_name)}</div>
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
              <h3 class="card-title">Readiness checklist</h3>
              <p class="card-sub">${data.readinessItems.length} item(s) needing setup</p>
            </div>
          </div>
          <div class="info-stack-row">
            <span class="soft-icon-box soft-icon-green">${icons.users(14)}</span>
            <div>
              <div class="row-primary" style="font-size:13px;">Active user directory</div>
              <div class="row-sub">${data.counts.students} students · ${data.counts.teachers} teachers · ${data.counts.courses} courses</div>
            </div>
          </div>
          <div class="info-stack-row">
            <span class="soft-icon-box ${data.readinessItems.length ? "soft-icon-amber" : "soft-icon-green"}">
              ${data.readinessItems.length ? icons.alertTriangle(14) : icons.check(14)}
            </span>
            <div>
              <div class="row-primary" style="font-size:13px;">Draft & setup queue</div>
              <div class="row-sub">${data.readinessItems.length ? escapeHtml(data.readinessItems[0].title) + " awaiting publish" : "All exams published and ready"}</div>
            </div>
          </div>
          <div style="margin-top:12px;">
            <button class="text-link-btn" data-nav-admin="people">Open user directory ${icons.arrowRight(13)}</button>
          </div>
        </div>
      </div>

      <!-- 02 / SUPERVISE -->
      <section class="phase-banner">
        <div>
          <div class="eyebrow">${icons.activity(13)} <span>02 / SUPERVISE</span></div>
          <h2 class="hero-title" style="color:var(--text-primary);">Live supervision</h2>
          <p class="hero-sub">Monitor active sessions across all departments, resolve strikes, and re-enable students.</p>
          <button class="btn btn-primary" data-nav-admin="live">Open live monitor ${icons.arrowRight(14)}</button>
        </div>
        <div class="light-inset-card">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
            <span style="font-size:10.5px;font-weight:700;letter-spacing:0.06em;color:var(--text-muted);">ATTENDANCE</span>
            <span class="pill pill-green"><span class="pill-dot"></span>${data.activeSessions.length} session(s) live</span>
          </div>
          <div style="font-size:21px;font-weight:700;">123 / 128 <span style="font-size:12.5px;font-weight:500;color:var(--text-muted);">checked in</span></div>
          <div class="progress-track"><div class="progress-fill" style="width:96%;"></div></div>
          <div class="row-sub">5 candidates have not checked in.</div>
        </div>
      </section>

      <div class="grid-2-1">
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Active sessions</h3>
              <p class="card-sub">Attendance reflects candidate check-in</p>
            </div>
            <button class="btn btn-outline btn-sm" data-nav-admin="live">All sessions</button>
          </div>
          <table class="data-table">
            <thead>
              <tr>
                <th>Assessment</th>
                <th>Lead</th>
                <th>Candidates</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              ${
                active
                  ? data.activeSessions
                      .map(
                        (s) => `
                      <tr class="clickable-row" data-nav-admin="live">
                        <td>
                          <div class="row-primary">${escapeHtml(s.title)}</div>
                          <div class="row-sub">${escapeHtml(s.course_code)} · ${escapeHtml(s.course_name)}</div>
                        </td>
                        <td>${escapeHtml(s.teacher_name)}</td>
                        <td>${s.candidates_count}</td>
                        <td><span class="pill pill-amber"><span class="pill-dot"></span>Attention</span></td>
                        <td style="text-align:right;color:var(--text-faint);">${icons.chevronRight(14)}</td>
                      </tr>
                    `
                      )
                      .join("")
                  : `<tr><td colspan="5" class="row-sub">No active sessions right now.</td></tr>`
              }
            </tbody>
          </table>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Attention queue</h3>
              <p class="card-sub">${data.incidents.length} unresolved incident(s)</p>
            </div>
          </div>
          ${
            incident
              ? `
                <div class="alert-box">
                  <span class="soft-icon-box soft-icon-amber">${icons.alertTriangle(14)}</span>
                  <div>
                    <div class="row-primary" style="font-size:13px;">${escapeHtml(incident.event_type)}</div>
                    <div class="row-sub">${escapeHtml(incident.student_name)} · ${escapeHtml(incident.details)}</div>
                  </div>
                </div>
                <button class="text-link-btn" data-nav-admin="live">Review incident ${icons.arrowRight(13)}</button>
              `
              : `<p class="row-sub">No unresolved incidents.</p>`
          }
        </div>
      </div>

      <!-- 03 / REVIEW -->
      <section class="phase-banner">
        <div>
          <div class="eyebrow">${icons.clipboard(13)} <span>03 / REVIEW</span></div>
          <h2 class="hero-title" style="color:var(--text-primary);">Results review</h2>
          <p class="hero-sub">Audit completed assessments, release approved results, and export Excel gradebooks.</p>
          <button class="btn btn-primary" data-nav-admin="results">Open review queue ${icons.arrowRight(14)}</button>
        </div>
        <div class="light-inset-card">
          <div style="font-size:10.5px;font-weight:700;letter-spacing:0.06em;color:var(--text-muted);margin-bottom:8px;">RELEASE QUEUE</div>
          <div class="receipt-row" style="padding:4px 0;">
            <span>Ready / Released</span>
            <strong>${data.releaseQueue.READY_TO_RELEASE}</strong>
          </div>
          <div class="receipt-row" style="padding:4px 0;">
            <span>Flagged for review</span>
            <strong>${data.releaseQueue.FLAGGED_FOR_REVIEW}</strong>
          </div>
          <div class="receipt-row" style="padding:4px 0;">
            <span>Grading in progress</span>
            <strong>${data.releaseQueue.GRADING_IN_PROGRESS}</strong>
          </div>
        </div>
      </section>

      <div class="grid-2-1">
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Completed assessments</h3>
              <p class="card-sub">Institution-wide release overview</p>
            </div>
            <button class="btn btn-outline btn-sm" id="btn-admin-export-ov">${icons.download(13)} Export list (.xlsx)</button>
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
              ${data.completedAssessments
                .map((c) => {
                  const st = c.status;
                  const pill =
                    st === "RELEASED"
                      ? `<span class="pill pill-green"><span class="pill-dot"></span>Released</span>`
                      : st === "FLAGGED_REVIEW"
                      ? `<span class="pill pill-red"><span class="pill-dot"></span>Hold for review</span>`
                      : st === "AWAITING_APPROVAL"
                      ? `<span class="pill pill-blue"><span class="pill-dot"></span>Ready to release</span>`
                      : `<span class="pill pill-gray"><span class="pill-dot"></span>Grading</span>`;
                  return `
                    <tr class="clickable-row" data-nav-admin="results">
                      <td>
                        <div class="row-primary">${escapeHtml(c.title)}</div>
                        <div class="row-sub">${escapeHtml(c.course_code)} · ${escapeHtml(c.course_name)}</div>
                      </td>
                      <td>${escapeHtml(c.completed_date)}</td>
                      <td>${c.submitted_rows} / ${c.total_candidates}</td>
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
              <h3 class="card-title">Release controls</h3>
              <p class="card-sub">Candidate-facing results</p>
            </div>
          </div>
          <div class="info-stack-row">
            <span class="soft-icon-box soft-icon-blue">${icons.shieldCheck(14)}</span>
            <div>
              <div class="row-primary" style="font-size:13px;">Approval required</div>
              <div class="row-sub">${data.settings.approval_required ? "Enabled for institutional assessments." : "Disabled (instant release)."}</div>
            </div>
          </div>
          <div class="info-stack-row">
            <span class="soft-icon-box soft-icon-amber">${icons.alertTriangle(14)}</span>
            <div>
              <div class="row-primary" style="font-size:13px;">Open flags block release</div>
              <div class="row-sub">${data.settings.open_flags_block_release ? "Unresolved strikes hold release." : "Manual review optional."}</div>
            </div>
          </div>
          <div style="margin-top:12px;">
            <button class="text-link-btn" data-nav-admin="settings">View release policy ${icons.arrowRight(13)}</button>
          </div>
        </div>
      </div>
    `;

    container.querySelectorAll("[data-nav-admin]").forEach((el) => {
      el.addEventListener("click", () => this.app.navigate("admin", el.dataset.navAdmin));
    });
    document.getElementById("btn-admin-export-ov")?.addEventListener("click", async () => {
      await downloadAuthenticatedFile("/api/admin/results/export", "westbridge_institution_results.xlsx");
      this.app.toast("Institution Excel file downloaded (.xlsx)", "success");
    });
  }

  async renderPeople(container) {
    const data = await apiRequest("/api/admin/users");
    const courses = data.courses || [];

    const renderList = () => {
      const term = this.userSearch.trim().toLowerCase();
      const filtered = data.users.filter((u) => {
        const matchRole = this.roleFilter === "ALL" || u.role === this.roleFilter;
        const matchText =
          !term ||
          u.name.toLowerCase().includes(term) ||
          u.email.toLowerCase().includes(term) ||
          u.department.toLowerCase().includes(term);
        return matchRole && matchText;
      });

      const stuCount = data.users.filter((u) => u.role === "STUDENT").length;
      const teaCount = data.users.filter((u) => u.role === "TEACHER").length;
      const admCount = data.users.filter((u) => u.role === "ADMIN").length;

      container.innerHTML = `
        <div class="page-header">
          <div>
            <h1 class="page-title">People & access control</h1>
            <p class="page-subtitle">Add, edit, or delete students, teachers, and administrators across Westbridge University.</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-outline" id="btn-add-teacher">${icons.plus(14)} Add teacher</button>
            <button class="btn btn-primary" id="btn-add-student">${icons.plus(14)} Add student</button>
          </div>
        </div>

        <div class="filter-row" style="justify-content:space-between;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <button class="chip-btn ${this.roleFilter === "ALL" ? "active" : ""}" data-role-chip="ALL">All (${data.users.length})</button>
            <button class="chip-btn ${this.roleFilter === "STUDENT" ? "active" : ""}" data-role-chip="STUDENT">Students (${stuCount})</button>
            <button class="chip-btn ${this.roleFilter === "TEACHER" ? "active" : ""}" data-role-chip="TEACHER">Teachers (${teaCount})</button>
            <button class="chip-btn ${this.roleFilter === "ADMIN" ? "active" : ""}" data-role-chip="ADMIN">Admins (${admCount})</button>
          </div>
          <input class="form-input" id="people-search" value="${escapeHtml(this.userSearch)}" placeholder="Filter by name, email, or department..." style="max-width:280px;" />
        </div>

        <div class="card">
          <table class="data-table">
            <thead>
              <tr>
                <th>User</th>
                <th>Role</th>
                <th>Department</th>
                <th>Courses / Assignment</th>
                <th style="text-align:right;">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${
                filtered.length === 0
                  ? `<tr><td colspan="5" class="row-sub">No matching users found.</td></tr>`
                  : filtered
                      .map((u) => {
                        const rolePill =
                          u.role === "ADMIN"
                            ? `<span class="pill pill-red">Admin</span>`
                            : u.role === "TEACHER"
                            ? `<span class="pill pill-blue">Teacher</span>`
                            : `<span class="pill pill-green">Student</span>`;
                        const isSelf = u.id === this.app.currentUser.id;
                        return `
                          <tr>
                            <td>
                              <div class="row-primary">${escapeHtml(u.name)} ${isSelf ? `<span class="pill pill-gray" style="margin-left:4px;">You</span>` : ""}</div>
                              <div class="row-sub">${escapeHtml(u.email)}</div>
                            </td>
                            <td>${rolePill}</td>
                            <td>${escapeHtml(u.department)}</td>
                            <td style="font-size:12px;color:var(--text-secondary);">
                              ${u.courses?.length ? escapeHtml(u.courses.join(", ")) : escapeHtml(u.subtitle)}
                            </td>
                            <td style="text-align:right;">
                              <div style="display:inline-flex;gap:6px;">
                                <button class="btn btn-outline btn-sm" data-edit-user="${escapeHtml(u.id)}">Edit</button>
                                ${
                                  isSelf
                                    ? ""
                                    : `<button class="btn btn-danger btn-sm" data-del-user="${escapeHtml(u.id)}" data-del-name="${escapeHtml(u.name)}">Delete</button>`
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
      `;

      container.querySelectorAll("[data-role-chip]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.roleFilter = btn.dataset.roleChip;
          renderList();
        });
      });

      const searchInp = document.getElementById("people-search");
      searchInp?.addEventListener("input", (e) => {
        this.userSearch = e.target.value;
        renderList();
        const nextInp = document.getElementById("people-search");
        if (nextInp) {
          nextInp.focus();
          nextInp.setSelectionRange(nextInp.value.length, nextInp.value.length);
        }
      });

      document.getElementById("btn-add-student")?.addEventListener("click", () => {
        this.openUserModal(null, "STUDENT", courses, () => this.renderPeople(container));
      });
      document.getElementById("btn-add-teacher")?.addEventListener("click", () => {
        this.openUserModal(null, "TEACHER", courses, () => this.renderPeople(container));
      });
      container.querySelectorAll("[data-edit-user]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const target = data.users.find((x) => x.id === btn.dataset.editUser);
          this.openUserModal(target, target.role, courses, () => this.renderPeople(container));
        });
      });
      container.querySelectorAll("[data-del-user]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.openDeleteConfirmModal(btn.dataset.delUser, btn.dataset.delName, () => this.renderPeople(container));
        });
      });
    };

    renderList();
  }

  openUserModal(existingUser, defaultRole, courses, onSaved) {
    const isEdit = Boolean(existingUser);
    const u = existingUser || {
      name: "",
      email: "",
      role: defaultRole || "STUDENT",
      department: "Computer Science & Engineering",
      subtitle: "",
      courses: courses.map((c) => c.code),
    };
    const customSubjectsList = [];

    this.app.showModal(`
      <div class="modal-header">
        <div>
          <h3 class="card-title" style="font-size:17px;">${isEdit ? `Edit ${escapeHtml(u.name)}` : `Add new ${u.role.toLowerCase()}`}</h3>
          <p class="card-sub">Accounts created here can sign in immediately on the SecureExam login page.</p>
        </div>
        <button class="btn btn-outline btn-sm" id="modal-close-btn">Close</button>
      </div>

      <div class="grid-2">
        <div class="form-group">
          <label class="form-label">Full name</label>
          <input class="form-input" id="usr-name" value="${escapeHtml(u.name)}" placeholder="e.g. Kiran Kumar" />
        </div>
        <div class="form-group">
          <label class="form-label">Role</label>
          ${
            u.role === "ADMIN"
              ? `<input class="form-input" value="Admin" disabled />
                 <input type="hidden" id="usr-role" value="ADMIN" />`
              : `<select class="form-select" id="usr-role">
                   <option value="STUDENT" ${u.role === "STUDENT" ? "selected" : ""}>Student</option>
                   <option value="TEACHER" ${u.role === "TEACHER" ? "selected" : ""}>Teacher</option>
                 </select>`
          }
        </div>
      </div>

      <div class="grid-2">
        <div class="form-group">
          <label class="form-label">University email</label>
          <input type="email" class="form-input" id="usr-email" value="${escapeHtml(u.email)}" placeholder="name@drait.edu" />
        </div>
        <div class="form-group">
          <label class="form-label">${isEdit ? "New password (leave blank to keep)" : "Initial password"}</label>
          <input type="password" class="form-input" id="usr-password" placeholder="${isEdit ? "Unchanged" : "Default: westbridge123"}" />
        </div>
      </div>

      <div class="grid-2">
        <div class="form-group">
          <label class="form-label">Department</label>
          <input class="form-input" id="usr-dept" value="${escapeHtml(u.department)}" placeholder="e.g. Computer Science & Engineering" />
        </div>
        <div class="form-group">
          <label class="form-label">Display subtitle (optional)</label>
          <input class="form-input" id="usr-sub" value="${escapeHtml(u.subtitle || "")}" placeholder="e.g. USN 1WB23CS070 · Sem 5" />
        </div>
      </div>

      <div class="form-group" id="usr-courses-wrap" style="display:${u.role === "STUDENT" ? "block" : "none"};">
        <label class="form-label">Enrolled subjects (engineering &amp; custom subjects)</label>
        <div style="display:flex;flex-wrap:wrap;gap:10px;padding:10px;border:1px solid var(--border-default);border-radius:8px;background:var(--bg-canvas);margin-bottom:8px;">
          ${courses
            .map(
              (c) => `
            <label style="display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:500;">
              <input type="checkbox" class="usr-course-cb" value="${escapeHtml(c.code)}" ${(u.courses || []).includes(c.code) ? "checked" : ""} />
              ${escapeHtml(c.code)} (${escapeHtml(c.name)})
            </label>
          `
            )
            .join("")}
        </div>
        <div style="display:flex;gap:8px;align-items:center;">
          <input class="form-input" id="usr-custom-subj" placeholder="Enter custom subject manually (e.g. Operating Systems, AI 401)" style="flex:1;" />
          <button type="button" class="btn btn-outline btn-sm" id="btn-add-custom-subj">${icons.plus(13)} Add subject</button>
        </div>
        <div id="usr-custom-subj-tags" style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;"></div>
      </div>

      <div id="usr-error" style="color:var(--red-700);font-size:12.5px;margin-bottom:10px;display:none;"></div>

      <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:12px;">
        <button class="btn btn-outline" id="modal-cancel-btn">Cancel</button>
        <button class="btn btn-primary" id="modal-save-user">${isEdit ? "Save changes" : "Create user"}</button>
      </div>
    `);

    const renderCustomTags = () => {
      const tagsEl = document.getElementById("usr-custom-subj-tags");
      if (!tagsEl) return;
      tagsEl.innerHTML = customSubjectsList
        .map(
          (subj, idx) => `
          <span class="pill pill-blue" style="gap:6px;">
            <span>${escapeHtml(subj)}</span>
            <button type="button" data-rm-custom="${idx}" style="border:none;background:transparent;color:inherit;cursor:pointer;font-weight:700;padding:0;" aria-label="Remove">&times;</button>
          </span>
        `
        )
        .join("");
      tagsEl.querySelectorAll("[data-rm-custom]").forEach((btn) => {
        btn.addEventListener("click", () => {
          customSubjectsList.splice(Number(btn.dataset.rmCustom), 1);
          renderCustomTags();
        });
      });
    };

    const addCustomFromInput = () => {
      const inp = document.getElementById("usr-custom-subj");
      if (!inp) return;
      const parts = inp.value
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      parts.forEach((p) => {
        if (!customSubjectsList.some((x) => x.toLowerCase() === p.toLowerCase())) {
          customSubjectsList.push(p);
        }
      });
      inp.value = "";
      renderCustomTags();
    };

    document.getElementById("btn-add-custom-subj")?.addEventListener("click", addCustomFromInput);
    document.getElementById("usr-custom-subj")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        addCustomFromInput();
      }
    });

    const roleSelect = document.getElementById("usr-role");
    const coursesWrap = document.getElementById("usr-courses-wrap");
    roleSelect?.addEventListener("change", () => {
      coursesWrap.style.display = roleSelect.value === "STUDENT" ? "block" : "none";
    });

    document.getElementById("modal-close-btn")?.addEventListener("click", () => this.app.closeModal());
    document.getElementById("modal-cancel-btn")?.addEventListener("click", () => this.app.closeModal());
    document.getElementById("modal-save-user")?.addEventListener("click", async () => {
      addCustomFromInput();
      const payload = {
        name: document.getElementById("usr-name").value.trim(),
        email: document.getElementById("usr-email").value.trim(),
        role: document.getElementById("usr-role").value,
        password: document.getElementById("usr-password").value,
        department: document.getElementById("usr-dept").value.trim() || "Computer Science & Engineering",
        subtitle: document.getElementById("usr-sub").value.trim(),
        courses: Array.from(document.querySelectorAll(".usr-course-cb:checked")).map((cb) => cb.value),
        customSubjects: customSubjectsList,
      };
      const errEl = document.getElementById("usr-error");
      try {
        if (isEdit) {
          await apiRequest(`/api/admin/users/${u.id}`, { method: "PUT", body: JSON.stringify(payload) });
          this.app.toast(`Updated ${payload.name}`, "success");
        } else {
          await apiRequest("/api/admin/users", { method: "POST", body: JSON.stringify(payload) });
          this.app.toast(`Added ${payload.role.toLowerCase()} ${payload.name}`, "success");
        }
        this.app.closeModal();
        onSaved();
      } catch (err) {
        errEl.textContent = err.message;
        errEl.style.display = "block";
      }
    });
  }

  openDeleteConfirmModal(userId, userName, onDeleted) {
    this.app.showModal(`
      <div class="modal-header">
        <div>
          <h3 class="card-title" style="font-size:17px;">Delete user account</h3>
          <p class="card-sub">This action removes the user and their enrollments/attempts from SecureExam.</p>
        </div>
        <button class="btn btn-outline btn-sm" id="modal-close-btn">Close</button>
      </div>
      <div class="alert-box" style="background:var(--red-50);border-color:var(--red-200);color:var(--red-700);">
        ${icons.alertTriangle(16)}
        <span>Are you sure you want to permanently delete <strong>${escapeHtml(userName)}</strong>?</span>
      </div>
      <div style="display:flex;justify-content:flex-end;gap:10px;margin-top:16px;">
        <button class="btn btn-outline" id="modal-cancel-btn">Cancel</button>
        <button class="btn btn-danger" id="modal-confirm-delete">Delete user</button>
      </div>
    `);
    document.getElementById("modal-close-btn")?.addEventListener("click", () => this.app.closeModal());
    document.getElementById("modal-cancel-btn")?.addEventListener("click", () => this.app.closeModal());
    document.getElementById("modal-confirm-delete")?.addEventListener("click", async () => {
      await apiRequest(`/api/admin/users/${userId}`, { method: "DELETE" });
      this.app.closeModal();
      this.app.toast(`Deleted ${userName}`, "success");
      onDeleted();
    });
  }

  async renderExams(container) {
    const data = await apiRequest("/api/admin/exams");
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Institution exams</h1>
          <p class="page-subtitle">Oversee all assessments across departments, publish drafts, or reassign leads.</p>
        </div>
      </div>

      <div class="card">
        <table class="data-table">
          <thead>
            <tr>
              <th>Assessment</th>
              <th>Lead teacher</th>
              <th>Schedule</th>
              <th>Questions</th>
              <th>Status</th>
              <th style="text-align:right;">Actions</th>
            </tr>
          </thead>
          <tbody>
            ${data.exams
              .map((ex) => {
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
                      <div class="row-sub">${escapeHtml(ex.course_code)} · ${escapeHtml(ex.course_name)}</div>
                    </td>
                    <td>${escapeHtml(ex.teacher_name)}</td>
                    <td>${escapeHtml(ex.starts_label)}</td>
                    <td>${ex.question_count}</td>
                    <td>${pill}</td>
                    <td style="text-align:right;">
                      <div style="display:inline-flex;gap:6px;">
                        <button class="btn btn-outline btn-sm" data-toggle-pub="${escapeHtml(ex.id)}" data-pub="${ex.published ? 1 : 0}">
                          ${ex.published ? "Set Draft" : "Publish"}
                        </button>
                        <button class="btn btn-danger btn-sm" data-del-exam="${escapeHtml(ex.id)}">Delete</button>
                      </div>
                    </td>
                  </tr>
                `;
              })
              .join("")}
          </tbody>
        </table>
      </div>
    `;

    container.querySelectorAll("[data-toggle-pub]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const currentlyPub = btn.dataset.pub === "1";
        await apiRequest(`/api/admin/exams/${btn.dataset.togglePub}`, {
          method: "PUT",
          body: JSON.stringify({ publish: !currentlyPub, status: !currentlyPub ? "READY" : "DRAFT" }),
        });
        this.app.toast(`Exam ${!currentlyPub ? "published" : "moved to draft"}`, "success");
        this.renderExams(container);
      });
    });

    container.querySelectorAll("[data-del-exam]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await apiRequest(`/api/admin/exams/${btn.dataset.delExam}`, { method: "DELETE" });
        this.app.toast("Exam deleted", "success");
        this.renderExams(container);
      });
    });
  }

  async renderLiveSessions(container) {
    const load = async () => {
      const data = await apiRequest("/api/admin/live");
      container.innerHTML = `
        <div class="page-header">
          <div>
            <h1 class="page-title">Live sessions & supervision</h1>
            <p class="page-subtitle">Monitor active exams, clear accidental strikes, or terminate compromised sessions.</p>
          </div>
          <span class="pill pill-green"><span class="pill-dot"></span>Auto-refreshing every 5s</span>
        </div>

        <div class="grid-2-1">
          <div class="card">
            <div class="card-header">
              <div>
                <h3 class="card-title">All monitored attempts</h3>
                <p class="card-sub">Highest strike counts shown first</p>
              </div>
              <button class="btn btn-outline btn-sm" id="btn-admin-refresh-live">Refresh</button>
            </div>
            <table class="data-table">
              <thead>
                <tr>
                  <th>Candidate</th>
                  <th>Exam</th>
                  <th>Strikes</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                ${
                  data.attempts.length === 0
                    ? `<tr><td colspan="5" class="row-sub">No active sessions right now.</td></tr>`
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
                          return `
                            <tr>
                              <td>
                                <div class="row-primary">${escapeHtml(a.student_name)}</div>
                                <div class="row-sub">${escapeHtml(a.student_email)}</div>
                              </td>
                              <td>${escapeHtml(a.exam_title)}</td>
                              <td>${strikePill}</td>
                              <td><span class="pill pill-blue">${escapeHtml(a.status)}</span></td>
                              <td>
                                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                                  ${
                                    strikes > 0 || a.status === "AUTO_SUBMITTED_STRIKES" || a.status === "TERMINATED" || a.status === "FLAGGED"
                                      ? `<button class="btn btn-primary btn-sm" data-adm-action="RE_ENABLE" data-att="${escapeHtml(a.id)}">Re-enable</button>`
                                      : ""
                                  }
                                  <button class="btn btn-outline btn-sm" data-adm-action="RESOLVE" data-att="${escapeHtml(a.id)}">Clear</button>
                                  ${
                                    !a.submitted_at
                                      ? `<button class="btn btn-danger btn-sm" data-adm-action="TERMINATE" data-att="${escapeHtml(a.id)}">End</button>`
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
                                      <button class="btn btn-primary btn-sm" data-adm-retake="APPROVE" data-rid="${escapeHtml(r.id)}">Approve Retake</button>
                                      <button class="btn btn-outline btn-sm" data-adm-retake="REJECT" data-rid="${escapeHtml(r.id)}">Decline</button>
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
                  <h3 class="card-title">Institution incident feed</h3>
                  <p class="card-sub">Recent anti-cheat events</p>
                </div>
              </div>
              <div style="max-height:320px;overflow-y:auto;">
                ${
                  data.events.length === 0
                    ? `<p class="row-sub">No events logged.</p>`
                    : data.events
                        .map(
                          (ev) => `
                        <div class="info-stack-row">
                          <span class="soft-icon-box ${ev.severity === "RED" ? "soft-icon-red" : "soft-icon-amber"}">${icons.alertTriangle(14)}</span>
                          <div>
                            <div class="row-primary" style="font-size:12.5px;">${escapeHtml(ev.student_name)} · ${escapeHtml(ev.event_type)}</div>
                            <div class="row-sub">${escapeHtml(ev.details)}</div>
                          </div>
                        </div>
                      `
                        )
                        .join("")
                }
              </div>
            </div>
          </div>
        </div>
      `;

      document.getElementById("btn-admin-refresh-live")?.addEventListener("click", load);
      container.querySelectorAll("[data-adm-retake]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          await apiRequest(`/api/admin/retakes/${btn.dataset.rid}/decision`, {
            method: "POST",
            body: JSON.stringify({ decision: btn.dataset.admRetake }),
          });
          this.app.toast(btn.dataset.admRetake === "APPROVE" ? "Retake approved" : "Retake declined", "success");
          this.app.refreshNotificationBadge(true);
          load();
        });
      });
      container.querySelectorAll("[data-adm-action]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          await apiRequest(`/api/admin/live/attempts/${btn.dataset.att}/action`, {
            method: "POST",
            body: JSON.stringify({ action: btn.dataset.admAction }),
          });
          this.app.toast(`Action ${btn.dataset.admAction} applied`, "success");
          load();
        });
      });
    };

    await load();
    this.livePoll = setInterval(load, 5000);
  }

  async renderResults(container) {
    const data = await apiRequest("/api/admin/results");
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Results review & release</h1>
          <p class="page-subtitle">Approve, hold, or release candidate results and export institution-wide Excel reports.</p>
        </div>
        <button class="btn btn-outline" id="btn-admin-export-xlsx">${icons.download(14)} Export Excel (.xlsx)</button>
      </div>

      <div class="card">
        <table class="data-table">
          <thead>
            <tr>
              <th>Student</th>
              <th>Assessment</th>
              <th>Marks</th>
              <th>Strikes</th>
              <th>Status</th>
              <th style="text-align:right;">Release control</th>
            </tr>
          </thead>
          <tbody>
            ${data.results
              .map((r) => {
                const pill =
                  r.status === "RELEASED"
                    ? `<span class="pill pill-green"><span class="pill-dot"></span>Released</span>`
                    : r.status === "FLAGGED_REVIEW"
                    ? `<span class="pill pill-red"><span class="pill-dot"></span>Hold for review</span>`
                    : `<span class="pill pill-blue"><span class="pill-dot"></span>${escapeHtml(r.status)}</span>`;
                return `
                  <tr>
                    <td>
                      <div class="row-primary">${escapeHtml(r.student_name)}</div>
                      <div class="row-sub">${escapeHtml(r.student_email)}</div>
                    </td>
                    <td>
                      <div class="row-primary">${escapeHtml(r.title)}</div>
                      <div class="row-sub">${escapeHtml(r.course_code)} · ${escapeHtml(r.submitted_label)}</div>
                    </td>
                    <td><strong>${r.score !== null ? `${r.score} / ${r.max_score}` : `— / ${r.max_score}`}</strong></td>
                    <td>${r.strike_count ?? 0} / ${r.max_strikes ?? 3}</td>
                    <td>${pill}</td>
                    <td style="text-align:right;">
                      <div style="display:inline-flex;gap:6px;">
                        <button class="btn btn-outline btn-sm" data-res-act="RELEASE" data-res="${escapeHtml(r.id)}">Release</button>
                        <button class="btn btn-outline btn-sm" data-res-act="HOLD" data-res="${escapeHtml(r.id)}">Hold</button>
                      </div>
                    </td>
                  </tr>
                `;
              })
              .join("")}
          </tbody>
        </table>
      </div>
    `;

    document.getElementById("btn-admin-export-xlsx")?.addEventListener("click", async () => {
      await downloadAuthenticatedFile("/api/admin/results/export", "westbridge_institution_results.xlsx");
      this.app.toast("Institution Excel file downloaded (.xlsx)", "success");
    });

    container.querySelectorAll("[data-res-act]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await apiRequest(`/api/admin/results/${btn.dataset.res}/action`, {
          method: "POST",
          body: JSON.stringify({ action: btn.dataset.resAct }),
        });
        this.app.toast(`Result status updated`, "success");
        this.renderResults(container);
      });
    });
  }

  async renderTickets(container) {
    const data = await apiRequest("/api/admin/tickets");
    const tickets = data.tickets || [];

    const renderList = () => {
      const filtered = tickets.filter((t) => {
        if (this.ticketFilter === "STUDENT") return t.reporter_role === "STUDENT";
        if (this.ticketFilter === "TEACHER") return t.reporter_role === "TEACHER";
        if (this.ticketFilter === "OPEN") return t.status !== "RESOLVED";
        return true;
      });

      container.innerHTML = `
        <div class="page-header">
          <div>
            <h1 class="page-title">Support tickets</h1>
            <p class="page-subtitle">Review and resolve problems raised by students and teachers.</p>
          </div>
        </div>

        <div class="filter-row">
          <button class="chip-btn ${this.ticketFilter === "ALL" ? "active" : ""}" data-tkt-chip="ALL">All (${tickets.length})</button>
          <button class="chip-btn ${this.ticketFilter === "OPEN" ? "active" : ""}" data-tkt-chip="OPEN">Open / In review (${tickets.filter((t) => t.status !== "RESOLVED").length})</button>
          <button class="chip-btn ${this.ticketFilter === "STUDENT" ? "active" : ""}" data-tkt-chip="STUDENT">From Students (${tickets.filter((t) => t.reporter_role === "STUDENT").length})</button>
          <button class="chip-btn ${this.ticketFilter === "TEACHER" ? "active" : ""}" data-tkt-chip="TEACHER">From Teachers (${tickets.filter((t) => t.reporter_role === "TEACHER").length})</button>
        </div>

        <div class="card">
          <table class="data-table">
            <thead>
              <tr>
                <th>Reporter</th>
                <th>Issue & description</th>
                <th>Priority</th>
                <th>Status</th>
                <th style="text-align:right;">Action</th>
              </tr>
            </thead>
            <tbody>
              ${
                filtered.length === 0
                  ? `<tr><td colspan="5" class="row-sub">No support tickets match this filter.</td></tr>`
                  : filtered
                      .map((t) => {
                        const rolePill =
                          t.reporter_role === "TEACHER"
                            ? `<span class="pill pill-blue">Teacher</span>`
                            : `<span class="pill pill-green">Student</span>`;
                        const stPill =
                          t.status === "RESOLVED"
                            ? `<span class="pill pill-green"><span class="pill-dot"></span>Resolved</span>`
                            : t.status === "IN_REVIEW"
                            ? `<span class="pill pill-blue"><span class="pill-dot"></span>In review</span>`
                            : `<span class="pill pill-amber"><span class="pill-dot"></span>Open</span>`;
                        const prioPill =
                          t.priority === "HIGH"
                            ? `<span class="pill pill-red">High</span>`
                            : t.priority === "MEDIUM"
                            ? `<span class="pill pill-amber">Medium</span>`
                            : `<span class="pill pill-gray">Low</span>`;
                        return `
                          <tr>
                            <td>
                              <div class="row-primary">${escapeHtml(t.reporter_name)} ${rolePill}</div>
                              <div class="row-sub">${escapeHtml(t.reporter_email)}</div>
                            </td>
                            <td style="max-width:380px;">
                              <div class="row-primary">${escapeHtml(t.subject)}</div>
                              <div class="row-sub">${escapeHtml(t.category)} · ${escapeHtml(t.description)}</div>
                              ${t.admin_reply ? `<div class="row-sub" style="color:var(--blue-700);margin-top:4px;"><strong>Reply:</strong> ${escapeHtml(t.admin_reply)}</div>` : ""}
                            </td>
                            <td>${prioPill}</td>
                            <td>${stPill}</td>
                            <td style="text-align:right;">
                              <button class="btn btn-outline btn-sm" data-reply-tkt="${escapeHtml(t.id)}">Respond</button>
                            </td>
                          </tr>
                        `;
                      })
                      .join("")
              }
            </tbody>
          </table>
        </div>
      `;

      container.querySelectorAll("[data-tkt-chip]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.ticketFilter = btn.dataset.tktChip;
          renderList();
        });
      });

      container.querySelectorAll("[data-reply-tkt]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const t = tickets.find((x) => x.id === btn.dataset.replyTkt);
          if (!t) return;
          this.app.showModal(`
            <div class="modal-header">
              <div>
                <h3 class="card-title" style="font-size:17px;">Respond to support ticket</h3>
                <p class="card-sub">${escapeHtml(t.reporter_name)} (${escapeHtml(t.reporter_role)}) · ${escapeHtml(t.category)}</p>
              </div>
              <button class="btn btn-outline btn-sm" id="modal-close-btn">Close</button>
            </div>
            <div class="card" style="background:var(--bg-canvas);padding:12px 14px;margin-bottom:14px;">
              <div class="row-primary" style="margin-bottom:4px;">${escapeHtml(t.subject)}</div>
              <div style="font-size:12.5px;color:var(--text-secondary);">${escapeHtml(t.description)}</div>
            </div>
            <div class="form-group">
              <label class="form-label">Ticket status</label>
              <select class="form-select" id="adm-tkt-status">
                <option value="OPEN" ${t.status === "OPEN" ? "selected" : ""}>Open</option>
                <option value="IN_REVIEW" ${t.status === "IN_REVIEW" ? "selected" : ""}>In review</option>
                <option value="RESOLVED" ${t.status === "RESOLVED" ? "selected" : ""}>Resolved</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Admin response</label>
              <textarea class="form-textarea" id="adm-tkt-reply" rows="3" placeholder="Write a response for the ${t.reporter_role.toLowerCase()}...">${escapeHtml(t.admin_reply || "")}</textarea>
            </div>
            <div style="display:flex;justify-content:flex-end;gap:10px;">
              <button class="btn btn-outline" id="modal-cancel-btn">Cancel</button>
              <button class="btn btn-primary" id="modal-save-ticket">Save response</button>
            </div>
          `);
          document.getElementById("modal-close-btn")?.addEventListener("click", () => this.app.closeModal());
          document.getElementById("modal-cancel-btn")?.addEventListener("click", () => this.app.closeModal());
          document.getElementById("modal-save-ticket")?.addEventListener("click", async () => {
            await apiRequest(`/api/admin/tickets/${t.id}/reply`, {
              method: "POST",
              body: JSON.stringify({
                status: document.getElementById("adm-tkt-status").value,
                adminReply: document.getElementById("adm-tkt-reply").value.trim(),
              }),
            });
            this.app.closeModal();
            this.app.toast("Ticket updated", "success");
            this.renderTickets(container);
          });
        });
      });
    };

    renderList();
  }

  async renderSettings(container) {
    const { settings } = await apiRequest("/api/admin/settings");
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Institution settings</h1>
          <p class="page-subtitle">Global assessment security, 3-strike thresholds, and result release policies.</p>
        </div>
      </div>

      <div class="card" style="max-width:680px;">
        <div class="grid-2">
          <div class="form-group">
            <label class="form-label">Institution name</label>
            <input class="form-input" id="set-inst" value="${escapeHtml(settings.institution_name || "Westbridge University")}" />
          </div>
          <div class="form-group">
            <label class="form-label">Default strike auto-submit limit</label>
            <input type="number" class="form-input" id="set-strikes" value="${settings.default_max_strikes || 3}" min="1" max="10" />
          </div>
        </div>
        <label class="toggle-row">
          <span>Require admin approval before releasing subjective grades</span>
          <input type="checkbox" id="set-approval" ${settings.approval_required ? "checked" : ""} />
        </label>
        <label class="toggle-row">
          <span>Hold result release when open integrity flags exist</span>
          <input type="checkbox" id="set-flags" ${settings.open_flags_block_release ? "checked" : ""} />
        </label>
        <label class="toggle-row">
          <span>Enforce fullscreen mode across all institution exams</span>
          <input type="checkbox" id="set-fs" ${settings.default_fullscreen_required ? "checked" : ""} />
        </label>
        <div style="margin-top:16px;">
          <button class="btn btn-primary" id="btn-save-inst-settings">Save settings</button>
        </div>
      </div>
    `;

    document.getElementById("btn-save-inst-settings")?.addEventListener("click", async () => {
      await apiRequest("/api/admin/settings", {
        method: "PUT",
        body: JSON.stringify({
          institution_name: document.getElementById("set-inst").value.trim(),
          default_max_strikes: Number(document.getElementById("set-strikes").value || 3),
          approval_required: document.getElementById("set-approval").checked,
          open_flags_block_release: document.getElementById("set-flags").checked,
          default_fullscreen_required: document.getElementById("set-fs").checked,
        }),
      });
      this.app.toast("Institution settings saved", "success");
    });
  }

  renderHelp(container) {
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Administration help center</h1>
          <p class="page-subtitle">Governance guide for user provisioning, live supervision, and result release.</p>
        </div>
      </div>
      <div class="card" style="max-width:760px;">
        <div class="info-stack-row">
          <span class="soft-icon-box soft-icon-blue">${icons.users(15)}</span>
          <div>
            <div class="row-primary">User provisioning & deletion</div>
            <div class="row-sub">Use Administration > People to add new students, teachers, or admins. Removing a teacher safely preserves and reassigns courses so exams remain intact.</div>
          </div>
        </div>
        <div class="info-stack-row">
          <span class="soft-icon-box soft-icon-amber">${icons.shieldCheck(15)}</span>
          <div>
            <div class="row-primary">False-positive strike recovery</div>
            <div class="row-sub">Both admins and teachers can click Re-enable on any student attempt with accidental strikes to reset their strike count to 0/3.</div>
          </div>
        </div>
      </div>
    `;
  }
}
