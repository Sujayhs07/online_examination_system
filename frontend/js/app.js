import { AdminController } from "./admin.js";
import { apiRequest, loginDemo, loginWithCredentials, logoutSession } from "./api.js";
import { icons } from "./icons.js";
import { StudentController } from "./student.js";
import { TeacherController } from "./teacher.js";

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

class SecureExamApp {
  constructor() {
    this.root = document.getElementById("app");
    this.toastRoot = document.getElementById("toast-root");
    this.modalRoot = document.getElementById("modal-root");
    this.currentUser = null;
    this.panel = "student";
    this.tab = "overview";
    this.loginRole = "STUDENT";
    this.studentCtrl = new StudentController(this);
    this.teacherCtrl = new TeacherController(this);
    this.adminCtrl = new AdminController(this);
  }

  roleToPanel(role) {
    if (role === "ADMIN") return "admin";
    if (role === "TEACHER") return "teacher";
    return "student";
  }

  async init() {
    const session = await apiRequest("/api/session");
    this.currentUser = session.user;

    document.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && this.currentUser) {
        if (this.panel === "teacher") {
          e.preventDefault();
          this.openTeacherSearchModal();
        } else if (this.panel === "admin") {
          e.preventDefault();
          this.navigate("admin", "people");
        }
      }
    });

    if (!this.currentUser) {
      this.renderLogin();
      return;
    }

    this.panel = this.roleToPanel(this.currentUser.role);
    this.tab = "overview";
    await this.renderShellAndTab();
  }

  renderLogin(errorMsg = "") {
    const isTeacher = this.loginRole === "TEACHER";
    const isAdmin = this.loginRole === "ADMIN";
    const defaultEmail = isAdmin
      ? "admin@westbridge.edu"
      : isTeacher
      ? "maya.chen@westbridge.edu"
      : "alex.morgan@westbridge.edu";
    const defaultPw = isAdmin ? "admin123" : isTeacher ? "teacher123" : "student123";

    this.root.innerHTML = `
      <div class="login-shell">
        <header class="exam-topbar">
          <div class="exam-topbar-left">
            <div style="display:flex;align-items:center;gap:9px;">
              <span class="brand-badge">${icons.shieldCheck(16)}</span>
              <span class="brand-name">SecureExam</span>
            </div>
            <div class="exam-topbar-divider"></div>
            <span class="exam-topbar-sub">Westbridge University · Assessment Portal</span>
          </div>
          <span class="pill pill-blue">Protected Examination Environment</span>
        </header>

        <main class="login-main">
          <div class="login-grid">
            <section class="login-brand-panel">
              <div>
                <div class="eyebrow" style="color:#93a8ce;">WESTBRIDGE UNIVERSITY</div>
                <h1 style="margin:6px 0 10px;font-size:26px;font-weight:700;letter-spacing:-0.025em;">
                  Role-based exam integrity for students & faculty
                </h1>
                <p style="margin:0 0 22px;color:#cbd5e1;font-size:13.5px;line-height:1.6;">
                  Sign in as a student to take monitored assessments, or as a teacher to author question banks, set solutions securely, and supervise live sessions.
                </p>

                <div class="navy-inset-card" style="margin-bottom:12px;">
                  <div class="eyebrow" style="color:#93a8ce;margin-bottom:4px;">STRICT ANTI-CHEATING RULES</div>
                  <div class="navy-inset-meta" style="color:#e2e8f0;line-height:1.6;">
                    • Mandatory fullscreen mode upon exam start<br />
                    • 3-strike policy with automatic server submission<br />
                    • Hidden teacher solutions until submission, followed by instant score evaluation
                  </div>
                </div>
              </div>

              <div style="font-size:12px;color:#93a8ce;">
                SecureExam / Academic Integrity Suite
              </div>
            </section>

            <section class="login-card">
              <div style="margin-bottom:16px;">
                <h2 style="margin:0 0 4px;font-size:20px;font-weight:700;">Sign in to SecureExam</h2>
                <p class="card-sub">Choose your portal and sign in with your university or demo account.</p>
              </div>

              <div class="role-tabs" role="tablist">
                <button class="role-tab ${this.loginRole === "STUDENT" ? "active" : ""}" data-login-role="STUDENT" type="button">
                  Student
                </button>
                <button class="role-tab ${isTeacher ? "active" : ""}" data-login-role="TEACHER" type="button">
                  Teacher
                </button>
                <button class="role-tab ${isAdmin ? "active" : ""}" data-login-role="ADMIN" type="button">
                  Admin
                </button>
              </div>

              ${
                errorMsg
                  ? `<div class="alert-box" style="background:var(--red-50);border-color:var(--red-200);color:var(--red-700);font-size:12.5px;margin-bottom:14px;">
                      ${icons.alertTriangle(15)} <span>${escapeHtml(errorMsg)}</span>
                    </div>`
                  : ""
              }

              <form id="login-form">
                <div class="form-group">
                  <label class="form-label">University Email</label>
                  <input class="form-input" id="login-email" type="email" value="${escapeHtml(defaultEmail)}" required />
                </div>
                <div class="form-group">
                  <label class="form-label">Password</label>
                  <input class="form-input" id="login-password" type="password" value="${escapeHtml(defaultPw)}" required />
                  <div class="row-sub" style="margin-top:4px;">Demo credentials pre-filled (${escapeHtml(defaultEmail)} / ${escapeHtml(defaultPw)})</div>
                </div>
                <button class="btn btn-primary" style="width:100%;" type="submit" id="btn-login-submit">
                  Sign in to ${isAdmin ? "Admin panel" : isTeacher ? "Teacher panel" : "Student panel"}
                </button>
              </form>

              <div class="demo-divider">Or instant demo login</div>

              <div style="display:grid;gap:8px;">
                <button class="btn btn-outline" id="btn-demo-student" type="button" style="justify-content:space-between;">
                  <span>${icons.users(14)} &nbsp;Demo Student (Alex Morgan)</span>
                  <span class="pill pill-blue">Student view</span>
                </button>
                <button class="btn btn-outline" id="btn-demo-teacher" type="button" style="justify-content:space-between;">
                  <span>${icons.shieldCheck(14)} &nbsp;Demo Teacher (Dr. Maya Chen)</span>
                  <span class="pill pill-green">Teacher panel</span>
                </button>
                <button class="btn btn-outline" id="btn-demo-admin" type="button" style="justify-content:space-between;">
                  <span>${icons.settings(14)} &nbsp;Demo Admin (Assessment Admin)</span>
                  <span class="pill pill-red">Admin panel</span>
                </button>
              </div>
            </section>
          </div>
        </main>

        <footer class="exam-footer">
          <span>SecureExam &nbsp;/&nbsp; Westbridge University</span>
          <span>All times shown in EDT</span>
        </footer>
      </div>
    `;

    this.root.querySelectorAll("[data-login-role]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.loginRole = btn.dataset.loginRole;
        this.renderLogin();
      });
    });

    document.getElementById("login-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = document.getElementById("login-email").value.trim();
      const password = document.getElementById("login-password").value;
      try {
        const user = await loginWithCredentials({ email, password, role: this.loginRole });
        await this.onAuthenticated(user);
      } catch (err) {
        this.renderLogin(err.message);
      }
    });

    document.getElementById("btn-demo-student")?.addEventListener("click", async () => {
      const user = await loginDemo("stu_alex");
      await this.onAuthenticated(user);
    });

    document.getElementById("btn-demo-teacher")?.addEventListener("click", async () => {
      const user = await loginDemo("tea_maya");
      await this.onAuthenticated(user);
    });

    document.getElementById("btn-demo-admin")?.addEventListener("click", async () => {
      const user = await loginDemo("adm_ops");
      await this.onAuthenticated(user);
    });
  }

  async onAuthenticated(user) {
    this.currentUser = user;
    this.panel = this.roleToPanel(user.role);
    this.tab = "overview";
    await this.renderShellAndTab();
    const label = user.role === "ADMIN" ? "Admin panel" : user.role === "TEACHER" ? "Teacher panel" : "Student panel";
    this.toast(`Signed in as ${user.name} (${label})`, "success");
  }

  async signOut() {
    this.studentCtrl.cleanupActiveExam();
    this.teacherCtrl.cleanup();
    this.adminCtrl.cleanup();
    await logoutSession();
    this.currentUser = null;
    this.renderLogin();
    this.toast("Signed out", "info");
  }

  async navigate(panel, tab) {
    if (!this.currentUser) {
      this.renderLogin();
      return;
    }
    this.panel = this.roleToPanel(this.currentUser.role);
    this.tab = tab;
    await this.renderShellAndTab();
  }

  async renderShellAndTab() {
    const isAdmin = this.panel === "admin";
    const isTeacher = this.panel === "teacher";
    const navGroups = isAdmin
      ? [
          {
            label: "WORKSPACE",
            items: [
              { id: "overview", label: "Overview", icon: icons.grid(15) },
              { id: "exams", label: "Exams", icon: icons.calendar(15) },
              { id: "live", label: "Live sessions", icon: icons.activity(15) },
              { id: "results", label: "Results", icon: icons.clipboard(15) },
            ],
          },
          {
            label: "ADMINISTRATION",
            items: [
              { id: "people", label: "People", icon: icons.users(15) },
              { id: "tickets", label: "Tickets", icon: icons.helpCircle(15) },
              { id: "settings", label: "Settings", icon: icons.settings(15) },
              { id: "help", label: "Help center", icon: icons.helpCircle(15) },
            ],
          },
        ]
      : isTeacher
      ? [
          {
            label: "TEACHING",
            items: [
              { id: "overview", label: "Overview", icon: icons.grid(15) },
              { id: "classes", label: "My classes", icon: icons.users(15) },
              { id: "exams", label: "My exams", icon: icons.calendar(15) },
              { id: "live", label: "Live exams", icon: icons.activity(15) },
              { id: "grading", label: "Grading", icon: icons.clipboard(15) },
            ],
          },
          {
            label: "SUPPORT",
            items: [
              { id: "preferences", label: "Preferences", icon: icons.settings(15) },
              { id: "help", label: "Help center", icon: icons.helpCircle(15) },
            ],
          },
        ]
      : [
          {
            label: "STUDENT",
            items: [
              { id: "overview", label: "Overview", icon: icons.grid(15) },
              { id: "exams", label: "My exams", icon: icons.calendar(15) },
              { id: "results", label: "My results", icon: icons.clipboard(15) },
              { id: "help", label: "Help center", icon: icons.helpCircle(15) },
            ],
          },
        ];

    const tabLabelMap = {
      overview: "Overview",
      exams: isAdmin ? "Exams" : "My exams",
      results: isAdmin ? "Results" : "My results",
      help: "Help center",
      classes: "My classes",
      live: isAdmin ? "Live sessions" : "Live exams",
      grading: "Grading",
      preferences: "Preferences",
      people: "People",
      tickets: "Tickets",
      settings: "Settings",
    };

    this.root.innerHTML = `
      <div class="app-shell">
        <aside class="sidebar">
          <div>
            <div class="brand-row" id="brand-home">
              <span class="brand-badge">${icons.shieldCheck(16)}</span>
              <span class="brand-name">SecureExam</span>
            </div>

            <div class="workspace-switcher">
              <div class="workspace-btn" style="cursor:default;">
                <span class="workspace-btn-left">
                  <span class="soft-icon-box soft-icon-blue">${icons.building(14)}</span>
                  <span>
                    <div class="workspace-title">Westbridge University</div>
                    <div class="workspace-sub">${isAdmin ? "Institution workspace" : isTeacher ? "Teaching workspace" : "Student workspace"}</div>
                  </span>
                </span>
              </div>
            </div>

            ${navGroups
              .map(
                (grp) => `
              <div class="nav-group">
                <div class="nav-group-label">${grp.label}</div>
                ${grp.items
                  .map(
                    (it) => `
                  <button class="nav-item ${this.tab === it.id ? "active" : ""}" data-tab="${it.id}">
                    ${it.icon}
                    <span>${it.label}</span>
                  </button>
                `
                  )
                  .join("")}
              </div>
            `
              )
              .join("")}
          </div>

          <div>
            <div class="sidebar-profile" style="justify-content:space-between;">
              <div style="display:flex;align-items:center;gap:9px;min-width:0;">
                <span class="soft-icon-box soft-icon-blue">${isAdmin || isTeacher ? icons.shieldCheck(15) : icons.users(15)}</span>
                <div style="min-width:0;">
                  <div class="sidebar-profile-name" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(this.currentUser.name)}</div>
                  <div class="sidebar-profile-role">${escapeHtml(this.currentUser.subtitle)}</div>
                </div>
              </div>
            </div>
            <button class="btn btn-outline btn-sm" id="btn-signout" style="width:100%;margin-top:8px;">
              Sign out
            </button>
          </div>
        </aside>

        <div class="main-area">
          <header class="topbar">
            <div class="breadcrumb">
              <span>${isAdmin ? "Workspace" : isTeacher ? "Teaching" : "Student"}</span>
              <span>${icons.chevronRight(13)}</span>
              <strong>${tabLabelMap[this.tab] || "Overview"}</strong>
            </div>

            <div class="topbar-actions">
              ${
                isAdmin
                  ? `
                    <button class="search-trigger" id="btn-admin-search">
                      <span style="display:inline-flex;align-items:center;gap:7px;">${icons.search(14)} Search workspace</span>
                      <span class="kbd-badge">⌘ K</span>
                    </button>
                    <button class="icon-btn" id="btn-admin-bell" title="Attention queue">
                      ${icons.bell(15)}
                      <span class="notif-dot"></span>
                    </button>
                  `
                  : isTeacher
                  ? `
                    <button class="search-trigger" id="btn-teacher-search">
                      <span style="display:inline-flex;align-items:center;gap:7px;">${icons.search(14)} Search my courses</span>
                      <span class="kbd-badge">⌘ K</span>
                    </button>
                    <button class="icon-btn" id="btn-teacher-bell" title="Proctor notifications">
                      ${icons.bell(15)}
                      <span class="notif-dot"></span>
                    </button>
                  `
                  : `
                    <button class="btn btn-outline btn-sm" id="btn-global-help">
                      ${icons.helpCircle(14)} Get help
                    </button>
                  `
              }
            </div>
          </header>

          <main class="content-container" id="panel-content"></main>

          <footer class="app-footer">
            <span>SecureExam &nbsp;/&nbsp; Westbridge University</span>
            <span style="display:inline-flex;align-items:center;gap:6px;">${icons.clock(13)} All times shown in EDT</span>
          </footer>
        </div>
      </div>
    `;

    document.getElementById("brand-home")?.addEventListener("click", () => this.navigate(this.panel, "overview"));
    document.getElementById("btn-signout")?.addEventListener("click", () => this.signOut());
    this.root.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.addEventListener("click", () => this.navigate(this.panel, btn.dataset.tab));
    });

    document.getElementById("btn-global-help")?.addEventListener("click", () => this.openHelpModal());
    document.getElementById("btn-teacher-search")?.addEventListener("click", () => this.openTeacherSearchModal());
    document.getElementById("btn-teacher-bell")?.addEventListener("click", () => this.navigate("teacher", "live"));
    document.getElementById("btn-admin-search")?.addEventListener("click", () => this.navigate("admin", "people"));
    document.getElementById("btn-admin-bell")?.addEventListener("click", () => this.navigate("admin", "live"));

    const content = document.getElementById("panel-content");
    if (isAdmin) {
      await this.adminCtrl.renderTab(this.tab, content);
    } else if (isTeacher) {
      await this.teacherCtrl.renderTab(this.tab, content);
    } else {
      await this.studentCtrl.renderTab(this.tab, content);
    }
  }

  renderExamShell({ examTitle, examSub, rightBadge, bodyHtml }) {
    this.root.innerHTML = `
      <div class="exam-shell">
        <header class="exam-topbar">
          <div class="exam-topbar-left">
            <div style="display:flex;align-items:center;gap:9px;">
              <span class="brand-badge">${icons.shieldCheck(16)}</span>
              <span class="brand-name">SecureExam</span>
            </div>
            <div class="exam-topbar-divider"></div>
            <div>
              <div class="exam-topbar-title">${escapeHtml(examTitle)}</div>
              <div class="exam-topbar-sub">${escapeHtml(examSub)}</div>
            </div>
          </div>
          <div class="topbar-actions">
            ${rightBadge}
            <button class="btn btn-outline btn-sm" id="btn-exam-help">${icons.helpCircle(14)} Get help</button>
          </div>
        </header>

        ${bodyHtml}

        <footer class="exam-footer">
          <span>SecureExam &nbsp;/&nbsp; Westbridge University</span>
          <span>All times shown in EDT</span>
        </footer>
      </div>
    `;

    document.getElementById("btn-exam-help")?.addEventListener("click", () => this.openHelpModal());
  }

  openHelpModal() {
    this.showModal(`
      <div class="modal-header">
        <div>
          <h3 class="card-title" style="font-size:17px;">Exam support & strict integrity rules</h3>
          <p class="card-sub">Westbridge University · SecureExam Help Desk</p>
        </div>
        <button class="btn btn-outline btn-sm" id="modal-close-btn">Close</button>
      </div>
      <div class="info-stack-row">
        <span class="soft-icon-box soft-icon-blue">${icons.shieldCheck(15)}</span>
        <div>
          <div class="row-primary">Mandatory fullscreen & autosave</div>
          <div class="row-sub">Fullscreen mode activates when your exam begins. Every answer saves to the server automatically.</div>
        </div>
      </div>
      <div class="info-stack-row">
        <span class="soft-icon-box soft-icon-red">${icons.alertTriangle(15)}</span>
        <div>
          <div class="row-primary">Three-strike auto-submission</div>
          <div class="row-sub">Exiting fullscreen, switching tabs/apps, using copy/paste/DevTools, or opening duplicate sessions counts as a strike. At 3 strikes, your exam auto-submits immediately.</div>
        </div>
      </div>
    `);
    document.getElementById("modal-close-btn")?.addEventListener("click", () => this.closeModal());
  }

  async openTeacherSearchModal() {
    const { exams } = await apiRequest("/api/teacher/exams");
    this.showModal(`
      <div class="modal-header">
        <h3 class="card-title" style="font-size:16px;">Search my courses & exams</h3>
        <button class="btn btn-outline btn-sm" id="modal-close-btn">Esc</button>
      </div>
      <input class="form-input" id="quick-search-input" placeholder="Type course code or exam title (e.g. BIO 201, Midterm)..." autofocus />
      <div id="quick-search-results" style="margin-top:12px;"></div>
    `);

    const renderList = (q) => {
      const term = q.trim().toLowerCase();
      const matched = exams.filter(
        (ex) => !term || ex.title.toLowerCase().includes(term) || ex.course_code.toLowerCase().includes(term)
      );
      document.getElementById("quick-search-results").innerHTML = matched
        .map(
          (ex) => `
          <div class="list-item-row clickable-row" data-jump-exam="${escapeHtml(ex.id)}">
            <div>
              <div class="row-primary">${escapeHtml(ex.title)}</div>
              <div class="row-sub">${escapeHtml(ex.course_code)} · ${escapeHtml(ex.starts_label)}</div>
            </div>
            <span class="pill pill-blue">${escapeHtml(ex.status)}</span>
          </div>
        `
        )
        .join("");
      document.querySelectorAll("[data-jump-exam]").forEach((el) => {
        el.addEventListener("click", () => {
          this.closeModal();
          this.navigate("teacher", "exams");
        });
      });
    };

    renderList("");
    document.getElementById("quick-search-input")?.addEventListener("input", (e) => renderList(e.target.value));
    document.getElementById("modal-close-btn")?.addEventListener("click", () => this.closeModal());
  }

  showModal(html) {
    this.modalRoot.innerHTML = `<div class="modal-backdrop"><div class="modal-panel">${html}</div></div>`;
  }

  closeModal() {
    this.modalRoot.innerHTML = "";
  }

  toast(message, tone = "info") {
    const el = document.createElement("div");
    el.className = `toast ${tone}`;
    el.textContent = message;
    this.toastRoot.appendChild(el);
    setTimeout(() => el.remove(), 4200);
  }
}

const app = new SecureExamApp();
app.init();
