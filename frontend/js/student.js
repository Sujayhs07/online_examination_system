import { apiRequest } from "./api.js";
import { AntiCheatMonitor, runReadinessDiagnostics } from "./anticheat.js";
import { icons } from "./icons.js";

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatClock(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

export class StudentController {
  constructor(app) {
    this.app = app;
    this.monitor = null;
    this.timerInterval = null;
    this.heartbeatInterval = null;
    this.examState = null;
    this.lastReceipt = null;
  }

  cleanupActiveExam() {
    if (this.timerInterval) clearInterval(this.timerInterval);
    if (this.heartbeatInterval) clearInterval(this.heartbeatInterval);
    this.timerInterval = null;
    this.heartbeatInterval = null;
    if (this.monitor) {
      this.monitor.stop();
      this.monitor = null;
    }
  }

  async renderTab(tab, container) {
    this.cleanupActiveExam();
    if (tab === "overview") return this.renderOverview(container);
    if (tab === "exams") return this.renderMyExams(container);
    if (tab === "results") return this.renderMyResults(container);
    if (tab === "help") return this.renderHelpCenter(container);
    return this.renderOverview(container);
  }

  async renderOverview(container) {
    const data = await apiRequest("/api/student/overview");
    const next = data.nextExam;

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Student overview</h1>
          <p class="page-subtitle">Find your upcoming exams, submission receipts, and released results.</p>
        </div>
        <div class="date-chip">${icons.calendar(14)} <span>${escapeHtml(data.dateLabel)}</span></div>
      </div>

      ${
        next
          ? `
        <section class="navy-hero">
          <div>
            <div class="eyebrow">NEXT EXAM</div>
            <h2 class="hero-title">${escapeHtml(next.title)}</h2>
            <p class="hero-sub">${escapeHtml(next.course_code)} · ${escapeHtml(next.course_name)} &nbsp;/&nbsp; ${escapeHtml(next.teacher_name)}</p>
            <button class="btn btn-white" data-open-instructions="${escapeHtml(next.id)}">
              View exam instructions
            </button>
          </div>
          <div class="navy-inset-card">
            <div class="eyebrow" style="margin-bottom:4px;">${icons.clock(13)} <span>${escapeHtml(next.starts_label.toUpperCase())} EDT</span></div>
            <div class="navy-inset-title">${next.duration_minutes} minutes · ${next.question_count} questions</div>
            <div class="navy-inset-meta">${next.attempt?.submitted_at ? "Attempt submitted · Marks evaluated." : "Fullscreen & 3-strike protection enforced."}</div>
          </div>
        </section>
      `
          : ""
      }

      <div class="grid-2-1">
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Upcoming exams</h3>
              <p class="card-sub">All times shown in EDT</p>
            </div>
            <button class="btn btn-outline btn-sm" data-nav-student="exams">View my exams</button>
          </div>
          <div>
            ${data.upcomingExams
              .map((ex) => {
                const isToday = ex.status === "READY";
                const submitted = Boolean(ex.attempt?.submitted_at);
                const pillClass = submitted ? "pill-green" : isToday ? "pill-blue" : "pill-gray";
                const pillText = submitted ? "Submitted" : isToday ? "Today" : "Scheduled";
                return `
                  <div class="list-item-row clickable-row" data-open-instructions="${escapeHtml(ex.id)}">
                    <div>
                      <div class="row-primary">${escapeHtml(ex.title)}</div>
                      <div class="row-sub">${escapeHtml(ex.course_code)} · ${ex.duration_minutes} min · ${ex.question_count} Qs</div>
                    </div>
                    <div style="display:flex;align-items:center;gap:14px;">
                      <span style="font-size:12.5px;color:var(--text-muted);">${escapeHtml(ex.starts_label)}</span>
                      <span class="pill ${pillClass}">${pillText}</span>
                      <span style="color:var(--text-faint);display:inline-flex;">${icons.chevronRight(14)}</span>
                    </div>
                  </div>
                `;
              })
              .join("")}
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Recent activity</h3>
              <p class="card-sub">Your latest submissions and results</p>
            </div>
          </div>
          <div>
            ${data.recentActivity
              .slice(0, 3)
              .map((item) => {
                const released = item.status === "RELEASED";
                return `
                  <div class="info-stack-row">
                    <span class="soft-icon-box ${released ? "soft-icon-green" : "soft-icon-blue"}">
                      ${released ? icons.clipboard(14) : icons.check(14)}
                    </span>
                    <div>
                      <div class="row-primary" style="font-size:13px;">${escapeHtml(item.title)}</div>
                      <div class="row-sub">${
                        released
                          ? `Marks · ${item.score} / ${item.max_score}`
                          : "Submitted · Grade pending"
                      }</div>
                    </div>
                  </div>
                `;
              })
              .join("")}
          </div>
          <div style="margin-top:12px;">
            <button class="text-link-btn" data-nav-student="results">View my results ${icons.arrowRight(13)}</button>
          </div>
        </div>
      </div>

      <div class="card bottom-banner">
        <div style="display:flex;align-items:center;gap:12px;">
          <span class="soft-icon-box soft-icon-blue">${icons.helpCircle(15)}</span>
          <div>
            <div class="row-primary" style="font-size:13.5px;">Need help before an exam?</div>
            <div class="row-sub">Find guidance on fullscreen mode, three-strike policy, and accommodations.</div>
          </div>
        </div>
        <button class="text-link-btn" data-nav-student="help">Visit help center ${icons.arrowRight(13)}</button>
      </div>
    `;

    container.querySelectorAll("[data-open-instructions]").forEach((el) => {
      el.addEventListener("click", () => this.openInstructions(el.dataset.openInstructions));
    });
    container.querySelectorAll("[data-nav-student]").forEach((el) => {
      el.addEventListener("click", () => this.app.navigate("student", el.dataset.navStudent));
    });
  }

  async renderMyExams(container) {
    const data = await apiRequest("/api/student/exams");
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">My exams</h1>
          <p class="page-subtitle">All published exams for your enrolled courses at Westbridge University.</p>
        </div>
        <div class="date-chip">${icons.calendar(14)} <span>Wed, 16 Sep 2026</span></div>
      </div>

      <div class="card">
        <table class="data-table">
          <thead>
            <tr>
              <th>Assessment</th>
              <th>Schedule</th>
              <th>Duration</th>
              <th>Questions</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${data.exams
              .map((ex) => {
                const submitted = Boolean(ex.attempt?.submitted_at);
                const inProg = ex.attempt && !submitted;
                const pill = submitted
                  ? `<span class="pill pill-green"><span class="pill-dot"></span>Submitted (${ex.attempt.raw_score ?? 0}/${ex.attempt.max_score ?? ex.question_count})</span>`
                  : inProg
                  ? `<span class="pill pill-amber"><span class="pill-dot"></span>In progress</span>`
                  : ex.status === "READY"
                  ? `<span class="pill pill-blue"><span class="pill-dot"></span>Ready today</span>`
                  : `<span class="pill pill-gray"><span class="pill-dot"></span>Scheduled</span>`;
                return `
                  <tr class="clickable-row" data-open-instructions="${escapeHtml(ex.id)}">
                    <td>
                      <div class="row-primary">${escapeHtml(ex.title)}</div>
                      <div class="row-sub">${escapeHtml(ex.course_code)} · ${escapeHtml(ex.course_name)} · ${escapeHtml(ex.teacher_name)}</div>
                    </td>
                    <td>${escapeHtml(ex.starts_label)}</td>
                    <td>${ex.duration_minutes} min</td>
                    <td>${ex.question_count}</td>
                    <td>${pill}</td>
                    <td style="text-align:right;">
                      <button class="btn btn-outline btn-sm" data-open-instructions="${escapeHtml(ex.id)}">
                        ${submitted ? (ex.retakeRequest?.status === "PENDING" ? "Retake pending" : "View marks") : inProg ? "Resume" : "Instructions"}
                      </button>
                    </td>
                  </tr>
                `;
              })
              .join("")}
          </tbody>
        </table>
      </div>
    `;

    container.querySelectorAll("[data-open-instructions]").forEach((el) => {
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        this.openInstructions(el.dataset.openInstructions);
      });
    });
  }

  async renderMyResults(container) {
    const data = await apiRequest("/api/student/results");
    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">My results</h1>
          <p class="page-subtitle">Evaluated marks out of total exam questions (solutions stay hidden to protect exam integrity).</p>
        </div>
        <div class="date-chip">${icons.calendar(14)} <span>Wed, 16 Sep 2026</span></div>
      </div>

      <div class="card">
        <table class="data-table">
          <thead>
            <tr>
              <th>Assessment</th>
              <th>Submitted</th>
              <th>Status</th>
              <th>Marks</th>
              <th>Notes</th>
            </tr>
          </thead>
          <tbody>
            ${
              data.results.length === 0
                ? `<tr><td colspan="5" style="color:var(--text-muted);padding:20px 0;">No submissions yet.</td></tr>`
                : data.results
                    .map((r) => {
                      const released = r.status === "RELEASED";
                      const badge = released
                        ? `<span class="pill pill-green"><span class="pill-dot"></span>Evaluated</span>`
                        : `<span class="pill pill-blue"><span class="pill-dot"></span>Grade pending</span>`;
                      return `
                        <tr>
                          <td>
                            <div class="row-primary">${escapeHtml(r.title)}</div>
                            <div class="row-sub">${escapeHtml(r.course_code)}</div>
                          </td>
                          <td>${escapeHtml(r.submitted_label)}</td>
                          <td>${badge}</td>
                          <td><strong>${released ? `${r.score} / ${r.max_score}` : "Pending"}</strong></td>
                          <td style="max-width:320px;color:var(--text-secondary);font-size:12.5px;">${
                            released && r.feedback ? escapeHtml(r.feedback) : "Pending teacher evaluation."
                          }</td>
                        </tr>
                      `;
                    })
                    .join("")
            }
          </tbody>
        </table>
      </div>
    `;
  }

  async renderHelpCenter(container) {
    const data = await apiRequest("/api/student/tickets");
    const tickets = data.tickets || [];

    container.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Help center & support tickets</h1>
          <p class="page-subtitle">Strict anti-cheating rules, readiness guidance, and direct ticket escalation to Admin.</p>
        </div>
      </div>

      <div class="grid-2" style="margin-bottom:16px;">
        <div class="card">
          <h3 class="card-title">Raise a ticket to Admin</h3>
          <p class="card-sub" style="margin-bottom:14px;">Report accidental strikes, exam access issues, or technical problems</p>

          <form id="stu-ticket-form">
            <div class="grid-2">
              <div class="form-group">
                <label class="form-label">Problem category</label>
                <select class="form-select" id="stu-tkt-cat">
                  <option value="Accidental Strike / Re-enable">Accidental Strike / Re-enable</option>
                  <option value="Technical / Fullscreen">Technical / Fullscreen</option>
                  <option value="Exam Access / Enrollment">Exam Access / Enrollment</option>
                  <option value="Grading / Marks Query">Grading / Marks Query</option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label">Priority</label>
                <select class="form-select" id="stu-tkt-prio">
                  <option value="HIGH">High (Urgent / Active Exam)</option>
                  <option value="MEDIUM" selected>Medium</option>
                  <option value="LOW">Low</option>
                </select>
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Subject</label>
              <input class="form-input" id="stu-tkt-subj" placeholder="e.g. Accidental tab switch during Bio 201 Midterm" required />
            </div>
            <div class="form-group">
              <label class="form-label">Describe the problem</label>
              <textarea class="form-textarea" id="stu-tkt-desc" rows="3" placeholder="Explain what happened and include the exam title if applicable..." required></textarea>
            </div>
            <button type="submit" class="btn btn-primary">Submit ticket to Admin</button>
          </form>
        </div>

        <div class="card">
          <h3 class="card-title">My support tickets (${tickets.length})</h3>
          <p class="card-sub" style="margin-bottom:14px;">Track Admin responses and ticket resolution status</p>
          <div style="max-height:320px;overflow-y:auto;">
            ${
              tickets.length === 0
                ? `<p class="row-sub">No support tickets submitted yet.</p>`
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

      <div class="grid-2">
        <div class="card">
          <h3 class="card-title">Strict 3-strike anti-cheating policy</h3>
          <p class="card-sub" style="margin-bottom:14px;">Enforced automatically during every active exam</p>
          <div class="info-stack-row">
            <span class="soft-icon-box soft-icon-blue">${icons.lock(14)}</span>
            <div>
              <div class="row-primary">Automatic fullscreen mode</div>
              <div class="row-sub">Fullscreen begins as soon as you click Start exam. Exiting fullscreen hides the exam and issues a strike.</div>
            </div>
          </div>
          <div class="info-stack-row">
            <span class="soft-icon-box soft-icon-red">${icons.alertTriangle(14)}</span>
            <div>
              <div class="row-primary">Three strikes = automatic submission</div>
              <div class="row-sub">Tab switches, window blurs, copy/paste, right-click, PrintScreen, DevTools shortcuts, or multi-monitor setups each trigger a strike. Strike 3 submits your exam immediately.</div>
            </div>
          </div>
        </div>

        <div class="card">
          <h3 class="card-title">Instant marks & technical recovery</h3>
          <p class="card-sub" style="margin-bottom:14px;">What happens after submission or connection drops</p>
          <div class="info-stack-row">
            <span class="soft-icon-box soft-icon-green">${icons.check(14)}</span>
            <div>
              <div class="row-primary">Instant evaluation</div>
              <div class="row-sub">Immediately after submission, your answers are evaluated against the teacher's stored solutions and your marks out of total questions are displayed.</div>
            </div>
          </div>
          <div class="info-stack-row">
            <span class="soft-icon-box soft-icon-amber">${icons.clock(14)}</span>
            <div>
              <div class="row-primary">Server-side timer & autosave</div>
              <div class="row-sub">Every answer saves automatically. If time runs out, your saved responses are submitted and evaluated automatically.</div>
            </div>
          </div>
        </div>
      </div>
    `;

    document.getElementById("stu-ticket-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      await apiRequest("/api/student/tickets", {
        method: "POST",
        body: JSON.stringify({
          category: document.getElementById("stu-tkt-cat").value,
          priority: document.getElementById("stu-tkt-prio").value,
          subject: document.getElementById("stu-tkt-subj").value.trim(),
          description: document.getElementById("stu-tkt-desc").value.trim(),
        }),
      });
      this.app.toast("Support ticket sent to Admin", "success");
      this.renderHelpCenter(container);
    });
  }

  async openInstructions(examId) {
    this.cleanupActiveExam();
    const { exam } = await apiRequest(`/api/student/exams/${examId}/instructions`);
    const diag = await runReadinessDiagnostics();
    const policy = exam.proctoring_policy || {};
    const maxStrikes = Number(policy.maxStrikes || 3);
    const alreadySubmitted = Boolean(exam.attempt?.submitted_at);

    this.app.renderExamShell({
      examTitle: exam.title,
      examSub: `${exam.course_code} · Westbridge University`,
      rightBadge: `<span class="pill pill-blue">${alreadySubmitted ? "Attempt completed" : "Before you start"}</span>`,
      bodyHtml: `
        <div class="exam-main">
          <div style="margin-bottom:18px;">
            <button class="text-link-btn" id="btn-back-exams" style="margin-bottom:12px;">
              ${icons.chevronLeft(14)} Back to my exams
            </button>
            <div class="eyebrow" style="color:var(--blue-600);margin-bottom:4px;">${escapeHtml(exam.course_code)} / ASSESSMENT</div>
            <h1 class="page-title" style="font-size:26px;">Exam instructions</h1>
            <p class="page-subtitle">Review the timing, strict anti-cheating rules, and readiness checks before starting your attempt.</p>
          </div>

          ${
            exam.attempt?.pending_warning
              ? `<div class="alert-box" style="background:var(--green-50);border-color:var(--green-200);color:var(--green-700);margin-bottom:16px;">
                  ${icons.check(16)} <span><strong>Exam Re-Enabled:</strong> ${escapeHtml(exam.attempt.pending_warning)}</span>
                </div>`
              : ""
          }

          <div class="grid-2-1">
            <div class="card">
              <div class="card-header">
                <div>
                  <h3 class="card-title">What to expect</h3>
                  <p class="card-sub">Fullscreen mode starts automatically when you select Start exam.</p>
                </div>
              </div>

              <div class="meta-strip">
                <div>
                  <div class="meta-strip-label">DURATION</div>
                  <div class="meta-strip-value">${exam.duration_minutes} minutes</div>
                </div>
                <div>
                  <div class="meta-strip-label">QUESTIONS</div>
                  <div class="meta-strip-value">${exam.question_count} multiple choice</div>
                </div>
                <div>
                  <div class="meta-strip-label">STRIKE LIMIT</div>
                  <div class="meta-strip-value">${maxStrikes} strikes (auto-submit)</div>
                </div>
              </div>

              <div style="border-top:1px solid var(--border-subtle);padding-top:10px;">
                <div class="rule-row">
                  <span class="rule-num">1</span>
                  <div>
                    <div class="row-primary">Mandatory fullscreen & locked environment</div>
                    <div class="row-sub">Fullscreen starts immediately. Copy, paste, right-click, PrintScreen, and developer tools shortcuts are blocked.</div>
                  </div>
                </div>
                <div class="rule-row">
                  <span class="rule-num">2</span>
                  <div>
                    <div class="row-primary">Strict ${maxStrikes}-strike auto-submission rule</div>
                    <div class="row-sub">Exiting fullscreen, switching tabs/apps, or triggering restricted actions counts as a strike. Reaching ${maxStrikes} strikes automatically submits your exam.</div>
                  </div>
                </div>
                <div class="rule-row">
                  <span class="rule-num">3</span>
                  <div>
                    <div class="row-primary">Instant marks evaluation after submit</div>
                    <div class="row-sub">Teacher solutions stay hidden before and during the exam. Right after submission, your marks out of ${exam.question_count} questions are evaluated and displayed.</div>
                  </div>
                </div>
              </div>
            </div>

            <div class="card">
              <div class="card-header">
                <div>
                  <h3 class="card-title">Readiness check</h3>
                  <p class="card-sub">Check your setup before the timer starts.</p>
                </div>
              </div>

              <div>
                <div class="info-stack-row">
                  <span class="soft-icon-box soft-icon-green">${icons.check(14)}</span>
                  <div>
                    <div class="row-primary" style="font-size:13px;">Exam window open</div>
                    <div class="row-sub">Start window: ${escapeHtml(exam.window_label)}</div>
                  </div>
                </div>
                <div class="info-stack-row">
                  <span class="soft-icon-box soft-icon-green">${icons.check(14)}</span>
                  <div>
                    <div class="row-primary" style="font-size:13px;">Fullscreen & connection ready</div>
                    <div class="row-sub">${diag.fullscreenSupported ? "Fullscreen supported · Connected" : "Connected to SecureExam"}</div>
                  </div>
                </div>
                <div class="info-stack-row">
                  <span class="soft-icon-box ${diag.singleMonitor ? "soft-icon-green" : "soft-icon-amber"}">
                    ${diag.singleMonitor ? icons.check(14) : icons.alertTriangle(14)}
                  </span>
                  <div>
                    <div class="row-primary" style="font-size:13px;">Single display verification</div>
                    <div class="row-sub">${diag.singleMonitor ? "Single display confirmed" : "Extended monitor detected (counts as strike)"}</div>
                  </div>
                </div>
              </div>

              <div style="border-top:1px solid var(--border-subtle);margin-top:14px;padding-top:14px;">
                ${
                  alreadySubmitted
                    ? `
                      <button class="btn btn-primary" style="width:100%;margin-bottom:8px;" id="btn-view-receipt">
                        View marks & receipt
                      </button>
                      ${
                        exam.retakeRequest?.status === "PENDING"
                          ? `<div class="alert-box" style="background:var(--amber-50);border-color:var(--amber-200);color:var(--amber-700);font-size:12px;margin:8px 0 0;">
                              ${icons.clock(14)} <span>Retake permission requested (${escapeHtml(exam.retakeRequest.target_role)}). Waiting for Teacher/Admin approval.</span>
                            </div>`
                          : `
                            ${
                              exam.retakeRequest?.status === "REJECTED"
                                ? `<div class="alert-box" style="background:var(--red-50);border-color:var(--red-200);color:var(--red-700);font-size:12px;margin-bottom:8px;">
                                    ${icons.alertTriangle(14)} <span>Retake declined${exam.retakeRequest.reviewed_by ? ` by ${escapeHtml(exam.retakeRequest.reviewed_by)}` : ""}${exam.retakeRequest.review_note ? `: ${escapeHtml(exam.retakeRequest.review_note)}` : "."}</span>
                                  </div>`
                                : ""
                            }
                            <button class="btn btn-outline" style="width:100%;" id="btn-request-retake">
                              Request retake permission
                            </button>
                          `
                      }
                    `
                    : `
                      <button class="btn btn-primary" style="width:100%;" id="btn-start-exam">
                        ${icons.arrowRight(14)} ${exam.attempt ? "Resume exam in fullscreen" : "Start exam in fullscreen"}
                      </button>
                    `
                }
                <p class="row-sub" style="text-align:center;margin-top:10px;">
                  ${alreadySubmitted ? "Students cannot self-retake submitted exams without Teacher or Admin approval." : "Starting enters fullscreen immediately and uses your attempt."}
                </p>
              </div>
            </div>
          </div>
        </div>
      `,
    });

    document.getElementById("btn-back-exams")?.addEventListener("click", () => {
      this.app.navigate("student", "exams");
    });

    document.getElementById("btn-start-exam")?.addEventListener("click", async () => {
      // Request fullscreen synchronously inside the user click gesture with a short fallback timeout
      let fsOk = Boolean(document.fullscreenElement);
      let fsTimedOut = false;
      try {
        if (!fsOk && document.documentElement.requestFullscreen) {
          const outcome = await Promise.race([
            document.documentElement.requestFullscreen().then(() => "ok"),
            new Promise((resolve) => setTimeout(() => resolve("timeout"), 350)),
          ]);
          fsOk = Boolean(document.fullscreenElement) || outcome === "ok";
          fsTimedOut = outcome === "timeout" && !document.fullscreenElement;
        } else if (!document.documentElement.requestFullscreen) {
          fsTimedOut = true;
        }
      } catch {
        fsOk = false;
      }
      if (fsTimedOut) {
        fsOk = true;
        this.app.toast("Fullscreen blocked by browser view; tab & focus lockdown active.", "warn");
      }
      this.startExam(exam.id, false, fsOk);
    });

    document.getElementById("btn-request-retake")?.addEventListener("click", () => {
      this.openRetakeRequestModal(exam);
    });

    document.getElementById("btn-view-receipt")?.addEventListener("click", async () => {
      const { receipt } = await apiRequest(`/api/student/attempts/${exam.attempt.id}/receipt`);
      this.renderSubmitted(receipt);
    });
  }

  openRetakeRequestModal(exam) {
    this.app.showModal(`
      <div class="modal-header">
        <div>
          <h3 class="card-title" style="font-size:17px;">Request Exam Retake Permission</h3>
          <p class="card-sub">${escapeHtml(exam.title)} · Requires Teacher or Admin approval</p>
        </div>
        <button class="btn btn-outline btn-sm" id="modal-close-btn">Close</button>
      </div>

      <div class="form-group">
        <label class="form-label" for="retake-target">Request permission from</label>
        <select class="form-select" id="retake-target">
          <option value="BOTH">Both Teacher (${escapeHtml(exam.teacher_name)}) &amp; Admin</option>
          <option value="TEACHER">Teacher only (${escapeHtml(exam.teacher_name)})</option>
          <option value="ADMIN">Admin only (Assessment Admin)</option>
        </select>
      </div>

      <div class="form-group">
        <label class="form-label" for="retake-reason">Reason for retake request</label>
        <textarea class="form-textarea" id="retake-reason" rows="3" placeholder="Explain why you need permission to retake this exam (e.g. accidental submission, power/network interruption)..." required></textarea>
      </div>

      <div id="retake-err" style="color:var(--red-700);font-size:12.5px;margin-bottom:10px;display:none;"></div>

      <div style="display:flex;justify-content:flex-end;gap:10px;">
        <button class="btn btn-outline" id="modal-cancel-btn">Cancel</button>
        <button class="btn btn-primary" id="btn-submit-retake-req">Send Permission Request</button>
      </div>
    `);

    document.getElementById("modal-close-btn")?.addEventListener("click", () => this.app.closeModal());
    document.getElementById("modal-cancel-btn")?.addEventListener("click", () => this.app.closeModal());
    document.getElementById("btn-submit-retake-req")?.addEventListener("click", async () => {
      const targetRole = document.getElementById("retake-target").value;
      const reason = document.getElementById("retake-reason").value.trim();
      const errEl = document.getElementById("retake-err");
      if (!reason) {
        errEl.textContent = "Please enter a reason for your retake request.";
        errEl.style.display = "block";
        return;
      }
      try {
        await apiRequest(`/api/student/exams/${exam.id}/request-retake`, {
          method: "POST",
          body: JSON.stringify({ targetRole, reason }),
        });
        this.app.closeModal();
        this.app.toast("Retake permission request sent to Teacher / Admin notifications", "success");
        this.openInstructions(exam.id);
      } catch (err) {
        errEl.textContent = err.message;
        errEl.style.display = "block";
      }
    });
  }

  async startExam(examId, retakeDemo = false, initialFullscreen = false) {
    const payload = await apiRequest(`/api/student/exams/${examId}/start`, {
      method: "POST",
      body: JSON.stringify({ takeoverSession: true, retakeDemo }),
    });

    this.examState = {
      attempt: payload.attempt,
      exam: payload.exam,
      questions: payload.questions,
      currentIndex: 0,
      remainingSeconds: payload.attempt.remainingSeconds,
      saveState: "saved",
      questionOpenedAt: Date.now(),
      fullscreenActive: Boolean(document.fullscreenElement) || initialFullscreen,
      sessionConflict: false,
      lastStrikeBanner: null,
    };

    this.monitor = new AntiCheatMonitor({
      policy: payload.exam.policy,
      onFullscreenChange: (inFs) => {
        if (!this.examState) return;
        this.examState.fullscreenActive = inFs;
        this.renderActiveExamBody();
      },
      onViolation: async (eventType, details) => {
        if (!this.examState) return;
        try {
          const res = await apiRequest(`/api/student/attempts/${this.examState.attempt.id}/event`, {
            method: "POST",
            body: JSON.stringify({
              sessionToken: this.examState.attempt.sessionToken,
              eventType,
              details,
              countsAsStrike: true,
            }),
          });
          this.examState.attempt.suspicionScore = res.suspicionScore;
          this.examState.attempt.strikeCount = res.strikeCount;
          this.examState.attempt.maxStrikes = res.maxStrikes;
          this.updateStrikePill();

          if (res.autoSubmitted && res.receipt) {
            this.cleanupActiveExam();
            this.examState = null;
            this.app.toast("3/3 integrity strikes reached. Exam automatically submitted.", "danger");
            this.renderSubmitted(res.receipt);
            return;
          }

          this.examState.lastStrikeBanner = {
            strike: res.strikeCount,
            max: res.maxStrikes,
            details,
          };
          this.app.toast(`Strike ${res.strikeCount}/${res.maxStrikes}: ${details}`, "danger");
          this.renderActiveExamBody();
        } catch {
          // ignore if session conflicted
        }
      },
    });

    this.monitor.start();
    this.startTimers();
    this.renderActiveExam();
    if (payload.attempt.pendingWarning) {
      this.app.toast(payload.attempt.pendingWarning, "success");
    }
  }

  updateStrikePill() {
    const pill = document.getElementById("exam-strike-pill");
    if (!pill || !this.examState) return;
    const count = this.examState.attempt.strikeCount || 0;
    const max = this.examState.attempt.maxStrikes || 3;
    pill.className = `strike-pill ${count >= 2 ? "danger" : count === 1 ? "warn" : ""}`;
    pill.innerHTML = `${icons.alertTriangle(13)} <span>Strikes: ${count} / ${max}</span>`;
  }

  startTimers() {
    if (this.timerInterval) clearInterval(this.timerInterval);
    if (this.heartbeatInterval) clearInterval(this.heartbeatInterval);

    this.timerInterval = setInterval(() => {
      if (!this.examState) return;
      this.examState.remainingSeconds = Math.max(0, this.examState.remainingSeconds - 1);
      const pill = document.getElementById("exam-timer-pill");
      if (pill) {
        pill.innerHTML = `${icons.clock(14)} <span>${formatClock(this.examState.remainingSeconds)} remaining</span>`;
        if (this.examState.remainingSeconds <= 300) pill.classList.add("urgent");
      }
      if (this.examState.remainingSeconds <= 0) {
        this.submitExam(true);
      }
    }, 1000);

    this.heartbeatInterval = setInterval(async () => {
      if (!this.examState) return;
      try {
        const res = await apiRequest(`/api/student/attempts/${this.examState.attempt.id}/heartbeat`, {
          method: "POST",
          body: JSON.stringify({ sessionToken: this.examState.attempt.sessionToken }),
        });
        if (res.autoSubmitted && res.receipt) {
          this.app.toast("Exam finalized automatically.", "danger");
          this.cleanupActiveExam();
          this.examState = null;
          this.renderSubmitted(res.receipt);
          return;
        }
        this.examState.remainingSeconds = res.remainingSeconds;
        this.examState.attempt.strikeCount = res.strikeCount ?? this.examState.attempt.strikeCount;
        this.updateStrikePill();
        if (res.warning) {
          this.app.toast(`Proctor message: ${res.warning}`, "danger");
        }
      } catch (err) {
        if (err.status === 409) {
          this.examState.sessionConflict = true;
          this.renderActiveExamBody();
        }
      }
    }, 5000);
  }

  renderActiveExam() {
    const { exam, attempt, remainingSeconds } = this.examState;
    const count = attempt.strikeCount || 0;
    const max = attempt.maxStrikes || 3;
    this.app.renderExamShell({
      examTitle: exam.title,
      examSub: `${exam.courseCode} · Westbridge University`,
      rightBadge: `
        <div class="strike-pill ${count >= 2 ? "danger" : count === 1 ? "warn" : ""}" id="exam-strike-pill">
          ${icons.alertTriangle(13)} <span>Strikes: ${count} / ${max}</span>
        </div>
        <div class="timer-pill ${remainingSeconds <= 300 ? "urgent" : ""}" id="exam-timer-pill">
          ${icons.clock(14)} <span>${formatClock(remainingSeconds)} remaining</span>
        </div>
      `,
      bodyHtml: `<div class="exam-main" id="active-exam-root"></div>`,
    });
    this.renderActiveExamBody();
  }

  renderActiveExamBody() {
    const root = document.getElementById("active-exam-root");
    if (!root || !this.examState) return;

    const { exam, attempt, questions, currentIndex, saveState, fullscreenActive, sessionConflict, lastStrikeBanner } = this.examState;
    const q = questions[currentIndex];
    const answeredCount = questions.filter((item) => item.selectedIndex !== null).length;
    const pct = Math.round((answeredCount / Math.max(questions.length, 1)) * 100);
    const letters = ["A", "B", "C", "D", "E"];
    const needsFsLock = exam.policy?.fullscreenRequired !== false && !fullscreenActive;
    const strikes = attempt.strikeCount || 0;
    const maxStrikes = attempt.maxStrikes || 3;

    const watermarkHtml =
      exam.policy?.watermarkEnabled !== false
        ? `<div class="watermark-layer" aria-hidden="true">${Array.from({ length: 18 })
            .map(() => `<span class="watermark-item">${escapeHtml(this.app.currentUser.email)} · ${escapeHtml(attempt.id)}</span>`)
            .join("")}</div>`
        : "";

    root.innerHTML = `
      ${watermarkHtml}

      ${
        sessionConflict
          ? `
        <div class="lock-overlay">
          <div class="lock-modal">
            <span class="soft-icon-box soft-icon-red" style="width:44px;height:44px;margin:0 auto 12px;">${icons.alertTriangle(20)}</span>
            <h2 style="margin:0 0 8px;font-size:19px;">Session moved to another window</h2>
            <p style="color:var(--text-muted);font-size:13px;margin:0 0 18px;">
              Single-session protection detected that this attempt was opened in another browser tab or device.
            </p>
            <button class="btn btn-primary" id="btn-session-return">Return to My exams</button>
          </div>
        </div>
      `
          : needsFsLock
          ? `
        <div class="lock-overlay">
          <div class="lock-modal">
            <span class="soft-icon-box soft-icon-red" style="width:44px;height:44px;margin:0 auto 12px;">${icons.lock(20)}</span>
            <h2 style="margin:0 0 8px;font-size:19px;">Fullscreen mode required</h2>
            <p style="color:var(--text-muted);font-size:13px;margin:0 0 10px;">
              Questions stay hidden until fullscreen mode is active. Exiting fullscreen counts toward your 3-strike auto-submit limit.
            </p>
            <p style="font-size:12.5px;font-weight:700;color:var(--red-700);margin:0 0 18px;">
              Current strikes: ${strikes} of ${maxStrikes}
            </p>
            <button class="btn btn-primary" id="btn-reenter-fs">Enter fullscreen to continue</button>
          </div>
        </div>
      `
          : ""
      }

      ${
        lastStrikeBanner
          ? `
        <div class="alert-box" style="background:${lastStrikeBanner.strike >= 2 ? "var(--red-50)" : "var(--amber-50)"};border-color:${lastStrikeBanner.strike >= 2 ? "var(--red-200)" : "var(--amber-200)"};justify-content:space-between;">
          <div style="display:flex;align-items:center;gap:10px;">
            <span style="color:${lastStrikeBanner.strike >= 2 ? "var(--red-700)" : "var(--amber-700)"};">${icons.alertTriangle(16)}</span>
            <span style="font-size:12.5px;color:${lastStrikeBanner.strike >= 2 ? "var(--red-700)" : "var(--amber-700)"};">
              <strong>Integrity Strike ${lastStrikeBanner.strike} of ${lastStrikeBanner.max}:</strong> ${escapeHtml(lastStrikeBanner.details)}.
              ${lastStrikeBanner.max - lastStrikeBanner.strike === 1 ? "<strong> Final warning: one more violation will auto-submit your exam!</strong>" : ""}
            </span>
          </div>
          <button class="btn btn-outline btn-sm" id="btn-dismiss-strike">Acknowledge</button>
        </div>
      `
          : ""
      }

      <div style="display:flex;align-items:flex-end;justify-content:space-between;gap:12px;margin-bottom:16px;">
        <div>
          <div class="eyebrow" style="color:var(--blue-600);margin-bottom:3px;">EXAM IN PROGRESS · FULLSCREEN LOCKED</div>
          <h1 class="page-title" style="margin:0;">Question ${q.number} of ${questions.length}</h1>
        </div>
        <span class="pill ${saveState === "saving" ? "pill-amber" : "pill-green"}">
          ${icons.check(13)} ${saveState === "saving" ? "Saving answer..." : "All changes saved"}
        </span>
      </div>

      <div class="grid-2-1">
        <div class="card question-card">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">
            <span style="font-size:11px;font-weight:700;letter-spacing:0.06em;color:var(--text-muted);">SINGLE ANSWER</span>
            <span class="pill pill-gray">${q.points} ${q.points === 1 ? "point" : "points"}</span>
          </div>

          <h2 style="margin:0 0 6px;font-size:18px;font-weight:700;line-height:1.4;">${escapeHtml(q.prompt)}</h2>
          <p class="row-sub" style="margin:0;">Select one answer.</p>

          <div class="option-list">
            ${q.options
              .map((opt, idx) => {
                const selected = q.selectedIndex === opt.optionKey;
                return `
                  <button class="option-card ${selected ? "selected" : ""}" data-select-opt="${opt.optionKey}">
                    <span class="radio-dot"></span>
                    <span><strong>${letters[idx] || idx + 1}.</strong> &nbsp;${escapeHtml(opt.text)}</span>
                  </button>
                `;
              })
              .join("")}
          </div>

          <div class="question-actions">
            <button class="btn btn-outline" id="btn-prev-q" ${currentIndex === 0 ? "disabled" : ""}>
              Previous
            </button>
            <div style="display:flex;align-items:center;gap:10px;">
              <button class="btn btn-outline" id="btn-flag-q">
                ${icons.flag(13)} ${q.isFlagged ? "Flagged" : "Flag for review"}
              </button>
              ${
                currentIndex < questions.length - 1
                  ? `<button class="btn btn-primary" id="btn-next-q">${icons.arrowRight(14)} Next question</button>`
                  : `<button class="btn btn-primary" id="btn-open-review">${icons.clipboard(14)} Review & submit</button>`
              }
            </div>
          </div>
        </div>

        <div class="card">
          <div style="margin-bottom:6px;">
            <h3 class="card-title">Question navigator</h3>
            <p class="card-sub">${answeredCount} of ${questions.length} answered</p>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${pct}%;"></div>
          </div>

          <div class="nav-grid-5x4">
            ${questions
              .map((item, idx) => {
                const isCurr = idx === currentIndex;
                const isFlagged = item.isFlagged;
                const isAnswered = item.selectedIndex !== null;
                let cls = "q-tile";
                if (isCurr) cls += " current";
                else if (isFlagged) cls += " flagged";
                else if (isAnswered) cls += " answered";
                const icon = !isCurr && isFlagged ? icons.clock(11) : !isCurr && isAnswered ? icons.check(11) : "";
                return `<button class="${cls}" data-jump-q="${idx}">${item.number} ${icon}</button>`;
              })
              .join("")}
          </div>

          <div class="legend-grid">
            <span class="pill pill-green">Answered</span>
            <span class="pill pill-amber">Flagged</span>
            <span class="pill pill-blue">Current</span>
            <span class="pill pill-gray">Unanswered</span>
          </div>

          <button class="btn btn-outline" style="width:100%;" id="btn-review-sidebar">
            ${icons.clipboard(14)} Review answers
          </button>
          <p class="row-sub" style="text-align:center;margin-top:8px;">Check unanswered questions before submitting.</p>

          <div class="strike-info-box ${strikes >= 2 ? "danger" : strikes === 1 ? "warn" : ""}">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
              <strong style="font-size:12.5px;">Integrity strike monitor</strong>
              <span class="pill ${strikes >= 2 ? "pill-red" : strikes === 1 ? "pill-amber" : "pill-green"}">
                ${strikes} / ${maxStrikes} strikes
              </span>
            </div>
            <div class="strike-meter">
              ${Array.from({ length: maxStrikes })
                .map(
                  (_, i) =>
                    `<div class="strike-pip ${i < strikes ? (strikes >= maxStrikes - 1 ? "hit-red" : "hit-amber") : ""}">Strike ${i + 1}</div>`
                )
                .join("")}
            </div>
            <p class="row-sub" style="margin:8px 0 0;line-height:1.45;">
              <strong>What happens at ${maxStrikes} strikes?</strong> Exiting fullscreen, switching tabs/apps, or using blocked shortcuts adds 1 strike. Reaching <strong>${maxStrikes}/${maxStrikes} strikes</strong> immediately auto-submits your exam. If triggered by mistake, your teacher can re-enable your exam.
            </p>
          </div>
        </div>
      </div>
    `;

    document.getElementById("btn-dismiss-strike")?.addEventListener("click", () => {
      this.examState.lastStrikeBanner = null;
      this.renderActiveExamBody();
    });

    document.getElementById("btn-session-return")?.addEventListener("click", () => {
      this.cleanupActiveExam();
      this.app.navigate("student", "exams");
    });

    document.getElementById("btn-reenter-fs")?.addEventListener("click", async () => {
      const ok = await this.monitor.requestFullscreen();
      this.examState.fullscreenActive = ok;
      this.renderActiveExamBody();
    });

    root.querySelectorAll("[data-select-opt]").forEach((btn) => {
      btn.addEventListener("click", () => this.selectOption(Number(btn.dataset.selectOpt)));
    });

    root.querySelectorAll("[data-jump-q]").forEach((btn) => {
      btn.addEventListener("click", () => this.jumpToQuestion(Number(btn.dataset.jumpQ)));
    });

    document.getElementById("btn-prev-q")?.addEventListener("click", () => this.jumpToQuestion(currentIndex - 1));
    document.getElementById("btn-next-q")?.addEventListener("click", () => this.jumpToQuestion(currentIndex + 1));
    document.getElementById("btn-flag-q")?.addEventListener("click", () => this.toggleFlag());
    document.getElementById("btn-open-review")?.addEventListener("click", () => this.openReviewModal());
    document.getElementById("btn-review-sidebar")?.addEventListener("click", () => this.openReviewModal());
  }

  async selectOption(optionKey) {
    const q = this.examState.questions[this.examState.currentIndex];
    const delta = Math.max(1, Math.round((Date.now() - this.examState.questionOpenedAt) / 1000));
    this.examState.questionOpenedAt = Date.now();
    q.selectedIndex = optionKey;
    this.examState.saveState = "saving";
    this.renderActiveExamBody();

    const res = await apiRequest(`/api/student/attempts/${this.examState.attempt.id}/answer`, {
      method: "POST",
      body: JSON.stringify({
        sessionToken: this.examState.attempt.sessionToken,
        questionId: q.id,
        selectedIndex: optionKey,
        timeDelta: delta,
      }),
    });

    if (res.autoSubmitted && res.receipt) {
      this.cleanupActiveExam();
      this.examState = null;
      this.renderSubmitted(res.receipt);
      return;
    }

    if (this.examState) {
      this.examState.saveState = "saved";
      this.renderActiveExamBody();
    }
  }

  async toggleFlag() {
    const q = this.examState.questions[this.examState.currentIndex];
    q.isFlagged = !q.isFlagged;
    this.renderActiveExamBody();

    await apiRequest(`/api/student/attempts/${this.examState.attempt.id}/flag`, {
      method: "POST",
      body: JSON.stringify({
        sessionToken: this.examState.attempt.sessionToken,
        questionId: q.id,
        flagged: q.isFlagged,
      }),
    });
  }

  jumpToQuestion(idx) {
    if (idx < 0 || idx >= this.examState.questions.length) return;
    this.examState.currentIndex = idx;
    this.examState.questionOpenedAt = Date.now();
    this.renderActiveExamBody();
  }

  openReviewModal() {
    const { questions } = this.examState;
    const answered = questions.filter((q) => q.selectedIndex !== null).length;
    const flagged = questions.filter((q) => q.isFlagged).length;
    const unanswered = questions.length - answered;

    this.app.showModal(`
      <div class="modal-header">
        <div>
          <h3 class="card-title" style="font-size:17px;">Review your answers</h3>
          <p class="card-sub">${answered} answered · ${flagged} flagged · ${unanswered} unanswered</p>
        </div>
        <button class="btn btn-outline btn-sm" id="modal-close-btn">Close</button>
      </div>

      <div class="nav-grid-5x4" style="grid-template-columns:repeat(5, 1fr);margin-bottom:18px;">
        ${questions
          .map((q, idx) => {
            const cls = q.isFlagged ? "flagged" : q.selectedIndex !== null ? "answered" : "";
            return `<button class="q-tile ${cls}" data-modal-jump="${idx}">Q${q.number}</button>`;
          })
          .join("")}
      </div>

      ${
        unanswered > 0
          ? `<div class="alert-box" style="background:var(--amber-50);border-color:var(--amber-200);">
              <span style="color:var(--amber-700);">${icons.alertTriangle(16)}</span>
              <span style="font-size:12.5px;color:var(--amber-700);">You still have <strong>${unanswered}</strong> unanswered question(s). Click any tile above to revisit it.</span>
            </div>`
          : ""
      }

      <div style="display:flex;justify-content:flex-end;gap:10px;">
        <button class="btn btn-outline" id="modal-cancel-submit">Continue exam</button>
        <button class="btn btn-primary" id="modal-confirm-submit">Submit exam</button>
      </div>
    `);

    document.getElementById("modal-close-btn")?.addEventListener("click", () => this.app.closeModal());
    document.getElementById("modal-cancel-submit")?.addEventListener("click", () => this.app.closeModal());
    document.querySelectorAll("[data-modal-jump]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.app.closeModal();
        this.jumpToQuestion(Number(btn.dataset.modalJump));
      });
    });
    document.getElementById("modal-confirm-submit")?.addEventListener("click", () => {
      this.app.closeModal();
      this.submitExam(false);
    });
  }

  async submitExam(isAuto = false) {
    if (!this.examState) return;
    const { attempt } = this.examState;
    this.examState = null;
    this.cleanupActiveExam();

    const res = await apiRequest(`/api/student/attempts/${attempt.id}/submit`, {
      method: "POST",
      body: JSON.stringify({ sessionToken: attempt.sessionToken, auto: isAuto }),
    });

    this.renderSubmitted(res.receipt);
  }

  renderSubmitted(receipt) {
    this.lastReceipt = receipt;
    const threeStrikes = receipt.autoSubmitReason === "THREE_STRIKES";
    const marksScored = receipt.marksScored ?? 0;
    const totalMarks = receipt.totalMarks ?? receipt.totalQuestions ?? 0;
    const totalQs = receipt.totalQuestions ?? totalMarks;

    this.app.renderExamShell({
      examTitle: receipt.examTitle,
      examSub: `${receipt.courseCode} · Westbridge University`,
      rightBadge: `<span class="pill ${threeStrikes ? "pill-amber" : "pill-green"}">${threeStrikes ? icons.alertTriangle(13) : icons.check(13)} ${threeStrikes ? "Auto-submitted (3 strikes)" : "Submitted"}</span>`,
      bodyHtml: `
        <div class="exam-main narrow">
          <div class="card" style="padding:28px;">
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:14px;">
              <span class="soft-icon-box ${threeStrikes ? "soft-icon-amber" : "soft-icon-green"}" style="width:32px;height:32px;">
                ${threeStrikes ? icons.alertTriangle(16) : icons.check(16)}
              </span>
              <span class="eyebrow" style="color:${threeStrikes ? "var(--amber-700)" : "var(--green-700)"};margin:0;">
                ${threeStrikes ? "AUTO-SUBMITTED · 3 INTEGRITY STRIKES" : "SUBMISSION CONFIRMED"}
              </span>
            </div>

            <h1 class="page-title" style="font-size:26px;margin-bottom:8px;">Exam submitted</h1>
            <p class="page-subtitle" style="font-size:13.5px;">
              ${
                threeStrikes
                  ? `Your attempt for ${escapeHtml(receipt.examTitle)} was automatically submitted after reaching 3 of 3 integrity strikes.`
                  : `Your answers for ${escapeHtml(receipt.examTitle)} were received and evaluated against the instructor's key.`
              }
            </p>

            <div class="score-highlight-box">
              <div>
                <div class="eyebrow" style="color:var(--blue-600);margin-bottom:2px;">EVALUATED MARKS</div>
                <div style="font-size:13px;color:var(--text-secondary);">
                  Scored out of ${totalQs} question${totalQs === 1 ? "" : "s"} entered by the teacher
                </div>
              </div>
              <div class="score-big">${marksScored} / ${totalMarks}</div>
            </div>

            <div class="receipt-box">
              <div class="receipt-row">
                <span>Submitted at</span>
                <strong>${escapeHtml(receipt.submittedAtLabel)}</strong>
              </div>
              <div class="receipt-row">
                <span>Answers received</span>
                <strong>${receipt.answersReceived} of ${totalQs}</strong>
              </div>
              <div class="receipt-row">
                <span>Integrity strikes</span>
                <strong>${receipt.strikeCount ?? 0} of ${receipt.maxStrikes ?? 3}</strong>
              </div>
              <div class="receipt-row">
                <span>Receipt ID</span>
                <strong>${escapeHtml(receipt.receiptId)}</strong>
              </div>
            </div>

            <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
              <button class="btn btn-primary" id="btn-submitted-exams">Back to my exams</button>
              <button class="btn btn-outline" id="btn-download-receipt">${icons.download(14)} Download receipt</button>
            </div>
          </div>

          <div class="card" style="margin-top:14px;padding:18px 24px;">
            <h3 class="card-title" style="margin-bottom:4px;">Result summary</h3>
            <p class="card-sub" style="margin-bottom:12px;">Your marks (${marksScored} / ${totalMarks}) have been recorded under My results. Individual question solutions remain hidden.</p>
            <button class="text-link-btn" id="btn-submitted-results">Go to my results ${icons.arrowRight(13)}</button>
          </div>
        </div>
      `,
    });

    document.getElementById("btn-submitted-exams")?.addEventListener("click", () => this.app.navigate("student", "exams"));
    document.getElementById("btn-submitted-results")?.addEventListener("click", () => this.app.navigate("student", "results"));
    document.getElementById("btn-download-receipt")?.addEventListener("click", () => {
      const content = [
        "SecureExam · Westbridge University",
        "OFFICIAL SUBMISSION RECEIPT",
        "----------------------------------------",
        `Student: ${this.app.currentUser.name} (${this.app.currentUser.email})`,
        `Assessment: ${receipt.examTitle} (${receipt.courseCode})`,
        `Submitted At: ${receipt.submittedAtLabel}`,
        `Answers Received: ${receipt.answersReceived} of ${totalQs}`,
        `Evaluated Marks: ${marksScored} / ${totalMarks}`,
        `Integrity Strikes: ${receipt.strikeCount ?? 0} of ${receipt.maxStrikes ?? 3}`,
        `Receipt ID: ${receipt.receiptId}`,
      ].join("\n");
      const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${receipt.receiptId}.txt`;
      a.click();
      URL.revokeObjectURL(url);
      this.app.toast("Receipt downloaded", "success");
    });
  }
}
