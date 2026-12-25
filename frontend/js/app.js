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
    this.demoUsers = [];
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
    this.demoUsers = session.demoUsers || [];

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
    const fallbackStudents = [
      { id: "stu_kamal", name: "Kamal Raj", email: "kamal.raj@drait.edu" },
      { id: "stu_tarun", name: "Tarun H B", email: "tarun.hb@drait.edu" },
      { id: "stu_sohan", name: "Sohan H D", email: "sohan.hd@drait.edu" },
      { id: "stu_deekshith", name: "Deekshith B S", email: "deekshith.bs@drait.edu" },
      { id: "stu_vikas", name: "Vikas", email: "vikas@drait.edu" },
      { id: "stu_vijay", name: "Vijay", email: "vijay@drait.edu" },
    ];
    const rawDemoStudents = this.demoUsers.filter((u) => u.role === "STUDENT");
    const demoStudents = rawDemoStudents.length >= 6 ? rawDemoStudents : fallbackStudents;
    const selectedStudentId = this.selectedDemoStudentId || demoStudents[0]?.id || "stu_kamal";
    const selectedStudent = demoStudents.find((s) => s.id === selectedStudentId) || fallbackStudents[0];
    const demoTeacher = this.demoUsers.find((u) => u.role === "TEACHER") || {
      id: "tea_poornima",
      name: "Prof. Poornima",
      email: "poornima@drait.edu",
    };
    const demoAdmin = this.demoUsers.find((u) => u.role === "ADMIN") || {
      id: "adm_ops",
      name: "Assessment Admin",
      email: "admin@drait.edu",
    };

    const defaultEmail = isAdmin
      ? demoAdmin.email
      : isTeacher
      ? demoTeacher.email
      : selectedStudent.email;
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
            <span class="exam-topbar-sub">Westbridge University · Institutional Online Examination System</span>
          </div>
          <span class="pill pill-blue">Institutional Examination Portal</span>
        </header>

        <main class="login-main">
          <div class="login-grid">
            <section class="login-brand-panel">
              <div>
                <div class="eyebrow" style="color:#93a8ce;">WESTBRIDGE UNIVERSITY · INSTITUTIONAL ONLINE EXAMINATION SYSTEM</div>
                <h1 style="margin:6px 0 10px;font-size:26px;font-weight:700;letter-spacing:-0.025em;">
                  Institutional exam integrity for students & faculty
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
              <div class="proctor-bot-perch" id="login-proctor-bot" aria-hidden="true">
                <svg viewBox="0 0 140 62" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <!-- Floating Zzz while sleeping -->
                  <g class="bot-zzz-group">
                    <text class="bot-z1" x="98" y="18" fill="#64748b" font-size="11" font-weight="700" font-family="Inter, sans-serif">z</text>
                    <text class="bot-z2" x="108" y="11" fill="#475569" font-size="13" font-weight="700" font-family="Inter, sans-serif">Z</text>
                    <text class="bot-z3" x="120" y="5" fill="#94a3b8" font-size="9" font-weight="700" font-family="Inter, sans-serif">z</text>
                  </g>

                  <!-- Bot lying along the top edge of the login card -->
                  <g class="bot-body-group">
                    <!-- Antenna -->
                    <line x1="70" y1="9" x2="70" y2="17" stroke="#64748b" stroke-width="2.4" stroke-linecap="round"/>
                    <circle class="bot-antenna-tip" cx="70" cy="7" r="3.4"/>
                    <!-- Resting horizontal body/shoulders behind head -->
                    <rect x="26" y="42" width="88" height="16" rx="8" fill="#1e293b" stroke="#334155" stroke-width="1.2"/>
                    <!-- Ears -->
                    <rect x="37" y="27" width="5" height="12" rx="2.5" fill="#94a3b8"/>
                    <rect x="98" y="27" width="5" height="12" rx="2.5" fill="#94a3b8"/>
                    <!-- Head -->
                    <rect x="42" y="16" width="56" height="34" rx="12" fill="#132347" stroke="#1e3a8a" stroke-width="1.5"/>
                    <!-- Visor -->
                    <rect x="48" y="22" width="44" height="19" rx="6.5" fill="#0f172a"/>
                    <!-- Closed Sleeping Eyes -->
                    <g class="bot-eye-closed">
                      <path d="M55 32.5C57 35.5 61.5 35.5 63.5 32.5" stroke="#93c5fd" stroke-width="2.2" stroke-linecap="round"/>
                      <path d="M76.5 32.5C78.5 35.5 83 35.5 85 32.5" stroke="#93c5fd" stroke-width="2.2" stroke-linecap="round"/>
                    </g>
                    <!-- Wide-Open Awake Eyes -->
                    <g class="bot-eye-open">
                      <circle cx="59.5" cy="31.5" r="4.8" fill="#eff6ff"/>
                      <circle class="bot-pupil" cx="59.5" cy="31.5" r="2.3" fill="#2563eb"/>
                      <circle cx="60.6" cy="30.2" r="0.9" fill="#ffffff"/>
                      <circle cx="80.5" cy="31.5" r="4.8" fill="#eff6ff"/>
                      <circle class="bot-pupil" cx="80.5" cy="31.5" r="2.3" fill="#2563eb"/>
                      <circle cx="81.6" cy="30.2" r="0.9" fill="#ffffff"/>
                    </g>
                    <!-- Mouths (sleepy o / awake smile) -->
                    <ellipse class="bot-mouth-sleep" cx="70" cy="44.5" rx="2.8" ry="1.8" fill="#64748b"/>
                    <path class="bot-mouth-awake" d="M64.5 43.5C66.5 46 73.5 46 75.5 43.5" stroke="#93c5fd" stroke-width="2" stroke-linecap="round"/>
                  </g>

                  <!-- Paws resting directly on the top border of the card -->
                  <rect x="28" y="48" width="16" height="9" rx="4.5" fill="#132347" stroke="#1e3a8a" stroke-width="1.4"/>
                  <rect x="96" y="48" width="16" height="9" rx="4.5" fill="#132347" stroke="#1e3a8a" stroke-width="1.4"/>
                </svg>
              </div>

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
                  <label class="form-label" for="login-password">Password</label>
                  <div class="password-field-wrap">
                    <input class="form-input" id="login-password" type="password" value="${escapeHtml(defaultPw)}" required />
                    <button
                      type="button"
                      class="password-toggle-btn"
                      id="btn-toggle-password"
                      aria-label="Show password"
                      aria-pressed="false"
                      title="Show password"
                    >
                      ${icons.eye(16)}
                    </button>
                  </div>
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:4px;">
                    <div class="row-sub">Demo credentials pre-filled (${escapeHtml(defaultEmail)} / ${escapeHtml(defaultPw)})</div>
                    ${
                      isAdmin
                        ? `<button type="button" class="text-link-btn" id="btn-admin-forgot-pw" style="font-size:11.5px;white-space:nowrap;">Forgot password (Email OTP)?</button>`
                        : ""
                    }
                  </div>
                </div>
                <button class="btn btn-primary" style="width:100%;" type="submit" id="btn-login-submit">
                  Sign in to ${isAdmin ? "Admin panel" : isTeacher ? "Teacher panel" : "Student panel"}
                </button>
              </form>

              <div class="demo-divider">Or instant demo login</div>

              <div style="display:grid;gap:8px;">
                <div style="display:flex;gap:8px;align-items:center;">
                  <select class="form-select" id="demo-student-select" style="flex:1;" aria-label="Select demo student">
                    ${(demoStudents.length ? demoStudents : [selectedStudent])
                      .map(
                        (s) =>
                          `<option value="${escapeHtml(s.id)}" ${s.id === selectedStudent.id ? "selected" : ""}>${escapeHtml(s.name)}</option>`
                      )
                      .join("")}
                  </select>
                  <button class="btn btn-outline" id="btn-demo-student" type="button" style="justify-content:space-between;white-space:nowrap;">
                    <span>${icons.users(14)} &nbsp;Demo Student</span>
                    <span class="pill pill-blue">Student view</span>
                  </button>
                </div>
                <button class="btn btn-outline" id="btn-demo-teacher" type="button" style="justify-content:space-between;">
                  <span>${icons.shieldCheck(14)} &nbsp;Demo Teacher (${escapeHtml(demoTeacher.name)})</span>
                  <span class="pill pill-green">Teacher panel</span>
                </button>
                <button class="btn btn-outline" id="btn-demo-admin" type="button" style="justify-content:space-between;">
                  <span>${icons.settings(14)} &nbsp;Demo Admin (${escapeHtml(demoAdmin.name)})</span>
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

    document.getElementById("btn-toggle-password")?.addEventListener("click", () => {
      const pwInput = document.getElementById("login-password");
      const toggleBtn = document.getElementById("btn-toggle-password");
      const botEl = document.getElementById("login-proctor-bot");
      if (!pwInput || !toggleBtn) return;

      const showing = pwInput.type === "text";
      pwInput.type = showing ? "password" : "text";
      const nowVisible = pwInput.type === "text";

      toggleBtn.innerHTML = nowVisible ? icons.eyeOff(16) : icons.eye(16);
      toggleBtn.setAttribute("aria-label", nowVisible ? "Hide password" : "Show password");
      toggleBtn.setAttribute("aria-pressed", nowVisible ? "true" : "false");
      toggleBtn.title = nowVisible ? "Hide password" : "Show password";

      if (botEl) botEl.classList.toggle("eyes-open", nowVisible);
      pwInput.focus();
    });

    document.getElementById("btn-admin-forgot-pw")?.addEventListener("click", () => {
      const currentEmail = document.getElementById("login-email")?.value.trim() || demoAdmin.email;
      this.openAdminOtpRecoveryModal(currentEmail);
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

    document.getElementById("demo-student-select")?.addEventListener("change", (e) => {
      this.selectedDemoStudentId = e.target.value;
      const chosen = demoStudents.find((u) => u.id === this.selectedDemoStudentId);
      if (chosen && this.loginRole === "STUDENT") {
        const emailInput = document.getElementById("login-email");
        if (emailInput) emailInput.value = chosen.email;
      }
    });

    document.getElementById("btn-demo-student")?.addEventListener("click", async () => {
      const targetId = document.getElementById("demo-student-select")?.value || selectedStudent.id;
      const user = await loginDemo(targetId);
      await this.onAuthenticated(user);
    });

    document.getElementById("btn-demo-teacher")?.addEventListener("click", async () => {
      const user = await loginDemo(demoTeacher.id);
      await this.onAuthenticated(user);
    });

    document.getElementById("btn-demo-admin")?.addEventListener("click", async () => {
      const user = await loginDemo(demoAdmin.id);
      await this.onAuthenticated(user);
    });
  }

  openAdminOtpRecoveryModal(prefillEmail = "admin@drait.edu") {
    let stage = 1;
    let targetEmail = prefillEmail || "admin@drait.edu";
    let demoOtpHint = "";
    let statusMsg = "";

    const renderOtpModal = (errMsg = "") => {
      this.showModal(`
        <div class="modal-header">
          <div>
            <h3 class="card-title" style="font-size:17px;">Admin Password Recovery</h3>
            <p class="card-sub">Verify ownership via 6-digit Email OTP to reset the administrator password.</p>
          </div>
          <button class="btn btn-outline btn-sm" id="modal-close-btn">Close</button>
        </div>

        ${
          errMsg
            ? `<div class="alert-box" style="background:var(--red-50);border-color:var(--red-200);color:var(--red-700);font-size:12.5px;margin-bottom:12px;">
                ${icons.alertTriangle(15)} <span>${escapeHtml(errMsg)}</span>
              </div>`
            : ""
        }

        ${
          statusMsg
            ? `<div class="alert-box" style="background:var(--green-50);border-color:var(--green-200);color:var(--green-700);font-size:12.5px;margin-bottom:12px;">
                ${icons.check(15)} <span>${escapeHtml(statusMsg)}</span>
              </div>`
            : ""
        }

        ${
          demoOtpHint
            ? `<div class="alert-box" style="background:var(--blue-50);border-color:var(--blue-100);color:var(--blue-700);font-size:12.5px;margin-bottom:14px;">
                ${icons.shieldCheck(15)} <span><strong>Demo Mailbox OTP:</strong> Use code <strong style="letter-spacing:0.1em;">${escapeHtml(demoOtpHint)}</strong> (valid 10 min)</span>
              </div>`
            : ""
        }

        ${
          stage === 1
            ? `
              <div class="form-group">
                <label class="form-label" for="otp-admin-email">Admin University Email</label>
                <input type="email" class="form-input" id="otp-admin-email" value="${escapeHtml(targetEmail)}" placeholder="admin@drait.edu" required />
              </div>
              <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px;">
                <button type="button" class="btn btn-outline" id="modal-cancel-btn">Cancel</button>
                <button type="button" class="btn btn-primary" id="btn-send-admin-otp">Send Email OTP</button>
              </div>
            `
            : `
              <div class="form-group">
                <label class="form-label" for="otp-code-input">6-Digit Email OTP</label>
                <input type="text" maxlength="6" class="form-input" id="otp-code-input" placeholder="Enter 6-digit OTP" autocomplete="one-time-code" required />
              </div>
              <div class="grid-2">
                <div class="form-group">
                  <label class="form-label" for="otp-new-pw">New Password</label>
                  <div class="password-field-wrap">
                    <input type="password" class="form-input" id="otp-new-pw" placeholder="Min 6 characters" required />
                    <button type="button" class="password-toggle-btn" id="btn-toggle-otp-pw" aria-label="Show password">${icons.eye(15)}</button>
                  </div>
                </div>
                <div class="form-group">
                  <label class="form-label" for="otp-confirm-pw">Confirm Password</label>
                  <input type="password" class="form-input" id="otp-confirm-pw" placeholder="Re-enter password" required />
                </div>
              </div>
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:14px;">
                <button type="button" class="btn btn-outline btn-sm" id="btn-resend-admin-otp">Resend OTP</button>
                <div style="display:flex;gap:8px;">
                  <button type="button" class="btn btn-outline" id="modal-cancel-btn">Cancel</button>
                  <button type="button" class="btn btn-primary" id="btn-reset-admin-pw">Verify OTP &amp; Reset</button>
                </div>
              </div>
            `
        }
      `);

      document.getElementById("modal-close-btn")?.addEventListener("click", () => this.closeModal());
      document.getElementById("modal-cancel-btn")?.addEventListener("click", () => this.closeModal());

      const triggerSendOtp = async () => {
        const emailInput = document.getElementById("otp-admin-email");
        if (emailInput) targetEmail = emailInput.value.trim();
        try {
          const res = await apiRequest("/api/auth/admin-forgot-otp", {
            method: "POST",
            body: JSON.stringify({ email: targetEmail }),
          });
          stage = 2;
          statusMsg = res.message || `OTP sent to ${targetEmail}`;
          demoOtpHint = res.demoOtp || "";
          renderOtpModal();
        } catch (err) {
          renderOtpModal(err.message);
        }
      };

      document.getElementById("btn-send-admin-otp")?.addEventListener("click", triggerSendOtp);
      document.getElementById("btn-resend-admin-otp")?.addEventListener("click", triggerSendOtp);

      document.getElementById("btn-toggle-otp-pw")?.addEventListener("click", () => {
        const inp = document.getElementById("otp-new-pw");
        const btn = document.getElementById("btn-toggle-otp-pw");
        if (!inp || !btn) return;
        const show = inp.type === "password";
        inp.type = show ? "text" : "password";
        btn.innerHTML = show ? icons.eyeOff(15) : icons.eye(15);
      });

      document.getElementById("btn-reset-admin-pw")?.addEventListener("click", async () => {
        const otp = document.getElementById("otp-code-input")?.value.trim() || "";
        const newPassword = document.getElementById("otp-new-pw")?.value || "";
        const confirmPw = document.getElementById("otp-confirm-pw")?.value || "";
        if (!otp || !newPassword) {
          renderOtpModal("Enter both the 6-digit OTP and your new password.");
          return;
        }
        if (newPassword !== confirmPw) {
          renderOtpModal("Passwords do not match.");
          return;
        }
        try {
          await apiRequest("/api/auth/admin-reset-password", {
            method: "POST",
            body: JSON.stringify({ email: targetEmail, otp, newPassword }),
          });
          this.closeModal();
          const emailField = document.getElementById("login-email");
          const pwField = document.getElementById("login-password");
          if (emailField) emailField.value = targetEmail;
          if (pwField) pwField.value = newPassword;
          this.toast("Admin password reset successfully. You can sign in now.", "success");
        } catch (err) {
          renderOtpModal(err.message);
        }
      });
    };

    renderOtpModal();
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
                    <div class="popover-anchor">
                      <button class="icon-btn" id="btn-admin-bell" title="Notifications &amp; retake requests">
                        ${icons.bell(15)}
                        <span class="notif-dot" id="header-notif-badge" style="display:none;"></span>
                      </button>
                    </div>
                  `
                  : isTeacher
                  ? `
                    <button class="search-trigger" id="btn-teacher-search">
                      <span style="display:inline-flex;align-items:center;gap:7px;">${icons.search(14)} Search my courses</span>
                      <span class="kbd-badge">⌘ K</span>
                    </button>
                    <div class="popover-anchor">
                      <button class="icon-btn" id="btn-teacher-bell" title="Notifications &amp; retake requests">
                        ${icons.bell(15)}
                        <span class="notif-dot" id="header-notif-badge" style="display:none;"></span>
                      </button>
                    </div>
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
    document.getElementById("btn-teacher-bell")?.addEventListener("click", (e) => {
      e.stopPropagation();
      this.toggleHeaderNotifications(e.currentTarget.parentElement, false);
    });
    document.getElementById("btn-admin-search")?.addEventListener("click", () => this.navigate("admin", "people"));
    document.getElementById("btn-admin-bell")?.addEventListener("click", (e) => {
      e.stopPropagation();
      this.toggleHeaderNotifications(e.currentTarget.parentElement, true);
    });

    if (isAdmin || isTeacher) {
      this.refreshNotificationBadge(isAdmin);
    }

    const content = document.getElementById("panel-content");
    if (isAdmin) {
      await this.adminCtrl.renderTab(this.tab, content);
    } else if (isTeacher) {
      await this.teacherCtrl.renderTab(this.tab, content);
    } else {
      await this.studentCtrl.renderTab(this.tab, content);
    }
  }

  async refreshNotificationBadge(isAdmin) {
    try {
      const data = await apiRequest(isAdmin ? "/api/admin/notifications" : "/api/teacher/notifications");
      const badge = document.getElementById("header-notif-badge");
      if (!badge) return;
      const count = Number(data.unreadCount || 0);
      if (count > 0) {
        badge.className = "notif-count-badge";
        badge.textContent = count > 9 ? "9+" : String(count);
        badge.style.display = "inline-flex";
      } else {
        badge.style.display = "none";
      }
    } catch {
      // ignore
    }
  }

  async toggleHeaderNotifications(anchor, isAdmin) {
    const existing = document.getElementById("header-notif-popover");
    if (existing) {
      existing.remove();
      return;
    }

    const pop = document.createElement("div");
    pop.id = "header-notif-popover";
    pop.className = "notif-popover";
    pop.innerHTML = `
      <div class="notif-popover-hdr">
        <span>Notifications &amp; Retake Requests</span>
        <button class="text-link-btn" id="notif-view-live">Open live monitor</button>
      </div>
      <div id="notif-pop-body" style="padding:14px;font-size:12.5px;color:var(--text-muted);">Loading notifications...</div>
    `;
    anchor.appendChild(pop);

    document.getElementById("notif-view-live")?.addEventListener("click", () => {
      pop.remove();
      this.navigate(isAdmin ? "admin" : "teacher", "live");
    });

    const loadPop = async () => {
      const data = await apiRequest(isAdmin ? "/api/admin/notifications" : "/api/teacher/notifications");
      const body = document.getElementById("notif-pop-body");
      if (!body) return;
      const retakes = data.retakeRequests || [];
      const events = data.events || [];
      if (retakes.length === 0 && events.length === 0) {
        body.innerHTML = `<div style="padding:6px 0;">No pending retake requests or proctoring alerts.</div>`;
        return;
      }
      body.style.padding = "0";
      body.innerHTML = `
        ${retakes
          .map(
            (r) => `
          <div class="notif-popover-item" style="background:var(--blue-50);">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;">
              <strong style="color:var(--text-primary);">Retake Request · ${escapeHtml(r.student_name)}</strong>
              <span class="pill pill-amber">Pending</span>
            </div>
            <div class="row-sub" style="margin-bottom:4px;">${escapeHtml(r.exam_title)} (${escapeHtml(r.course_code)})</div>
            <div style="font-size:12px;color:var(--text-secondary);margin-bottom:8px;">Reason: "${escapeHtml(r.reason)}"</div>
            <div style="display:flex;gap:6px;">
              <button class="btn btn-primary btn-sm" data-pop-retake="APPROVE" data-rid="${escapeHtml(r.id)}">Approve Retake</button>
              <button class="btn btn-outline btn-sm" data-pop-retake="REJECT" data-rid="${escapeHtml(r.id)}">Decline</button>
            </div>
          </div>
        `
          )
          .join("")}
        ${events
          .slice(0, 4)
          .map(
            (ev) => `
          <div class="notif-popover-item">
            <div class="row-primary" style="font-size:12.5px;">${escapeHtml(ev.student_name)} · ${escapeHtml(ev.event_type)}</div>
            <div class="row-sub">${escapeHtml(ev.details)}</div>
          </div>
        `
          )
          .join("")}
      `;

      body.querySelectorAll("[data-pop-retake]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const decision = btn.dataset.popRetake;
          const rid = btn.dataset.rid;
          const endpoint = isAdmin ? `/api/admin/retakes/${rid}/decision` : `/api/teacher/retakes/${rid}/decision`;
          await apiRequest(endpoint, { method: "POST", body: JSON.stringify({ decision }) });
          this.toast(decision === "APPROVE" ? "Retake approved; student can now take the exam" : "Retake request declined", "success");
          await this.refreshNotificationBadge(isAdmin);
          await loadPop();
          if (this.tab === "live") {
            this.navigate(isAdmin ? "admin" : "teacher", "live");
          }
        });
      });
    };

    await loadPop();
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
