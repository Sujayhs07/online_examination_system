export class AntiCheatMonitor {
  constructor({ policy = {}, onViolation, onFullscreenChange }) {
    this.policy = policy;
    this.onViolation = onViolation || (() => {});
    this.onFullscreenChange = onFullscreenChange || (() => {});
    this.active = false;
    this.blurStartedAt = null;
    this.lastStrikeAt = 0;
    this.devtoolsTimer = null;
    this.handlers = [];
  }

  emitStrike(eventType, details) {
    if (!this.active) return;
    const now = Date.now();
    // Prevent a single physical action (e.g. Alt+Tab firing both blur & visibilitychange) from double-counting
    if (now - this.lastStrikeAt < 1800) return;
    this.lastStrikeAt = now;
    this.onViolation(eventType, details);
  }

  start() {
    if (this.active) return;
    this.active = true;

    const add = (target, event, fn, opts) => {
      target.addEventListener(event, fn, opts);
      this.handlers.push(() => target.removeEventListener(event, fn, opts));
    };

    if (this.policy.tabSwitchDetection !== false) {
      add(document, "visibilitychange", () => {
        if (!this.active) return;
        if (document.hidden) {
          this.blurStartedAt = Date.now();
          this.emitStrike("TAB_SWITCH", "Switched away from the exam tab");
        } else {
          this.blurStartedAt = null;
        }
      });

      add(window, "blur", () => {
        if (!this.active) return;
        this.blurStartedAt = Date.now();
        this.emitStrike("WINDOW_BLUR", "Exam window lost focus or switched application");
      });

      add(window, "focus", () => {
        this.blurStartedAt = null;
      });
    }

    if (this.policy.blockClipboard !== false) {
      for (const evt of ["copy", "cut", "paste", "contextmenu", "dragstart"]) {
        add(document, evt, (e) => {
          if (!this.active) return;
          e.preventDefault();
          this.emitStrike("CLIPBOARD_ATTEMPT", `Restricted ${evt} action attempted during exam`);
        });
      }
    }

    if (this.policy.blockDevtools !== false) {
      add(document, "keydown", (e) => {
        if (!this.active) return;
        const key = e.key?.toUpperCase();
        const ctrl = e.ctrlKey || e.metaKey;
        const isDevtools =
          e.key === "F12" ||
          (ctrl && e.shiftKey && ["I", "J", "C", "K"].includes(key)) ||
          (ctrl && key === "U");
        const isRestrictedCombo = ctrl && ["C", "V", "X", "A", "P", "S", "F"].includes(key);
        const isPrintScreen = e.key === "PrintScreen";

        if (isDevtools) {
          e.preventDefault();
          this.emitStrike("DEVTOOLS_SHORTCUT", `Developer tools shortcut blocked (${e.key})`);
        } else if (isPrintScreen) {
          e.preventDefault();
          this.emitStrike("CLIPBOARD_ATTEMPT", "Screen capture shortcut (PrintScreen) blocked");
        } else if (isRestrictedCombo) {
          e.preventDefault();
          this.emitStrike("CLIPBOARD_ATTEMPT", `Restricted shortcut (${ctrl ? "Ctrl+" : ""}${key}) blocked`);
        }
      });

      this.devtoolsTimer = setInterval(() => {
        if (!this.active || !document.fullscreenElement) return;
        const widthGap = Math.abs(window.outerWidth - window.innerWidth);
        const heightGap = Math.abs(window.outerHeight - window.innerHeight);
        if (widthGap > 220 || heightGap > 220) {
          this.emitStrike("DEVTOOLS_OPEN", "Browser developer tools panel detected");
        }
      }, 2500);
    }

    add(document, "fullscreenchange", () => {
      if (!this.active) return;
      const inFs = Boolean(document.fullscreenElement);
      this.onFullscreenChange(inFs);
      if (!inFs && this.policy.fullscreenRequired !== false) {
        this.emitStrike("FULLSCREEN_EXIT", "Exited mandatory fullscreen exam mode");
      }
    });

    add(window, "beforeunload", (e) => {
      if (!this.active) return;
      e.preventDefault();
      e.returnValue = "";
    });

    if (this.policy.multiMonitorCheck !== false && window.screen?.isExtended) {
      this.emitStrike("MULTI_MONITOR", "Extended multi-monitor display detected");
    }
  }

  async requestFullscreen() {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await Promise.race([
          document.documentElement.requestFullscreen().then(() => true),
          new Promise((resolve) => setTimeout(() => resolve(Boolean(document.fullscreenElement)), 350)),
        ]);
        return Boolean(document.fullscreenElement);
      }
      return Boolean(document.fullscreenElement);
    } catch {
      return false;
    }
  }

  async exitFullscreen() {
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      // ignore
    }
  }

  stop() {
    this.active = false;
    if (this.devtoolsTimer) {
      clearInterval(this.devtoolsTimer);
      this.devtoolsTimer = null;
    }
    for (const unbind of this.handlers) unbind();
    this.handlers = [];
    this.exitFullscreen();
  }
}

export async function runReadinessDiagnostics() {
  const checks = {
    browserSupported: typeof window.fetch === "function" && typeof document.visibilityState === "string",
    fullscreenSupported: Boolean(document.documentElement.requestFullscreen),
    singleMonitor: window.screen && "isExtended" in window.screen ? !window.screen.isExtended : true,
    virtualCameraDetected: false,
  };

  try {
    if (navigator.mediaDevices?.enumerateDevices) {
      const devices = await navigator.mediaDevices.enumerateDevices();
      checks.virtualCameraDetected = devices.some((d) =>
        /obs|virtual|manycam|snap camera/i.test(d.label || "")
      );
    }
  } catch {
    // ignore
  }

  return checks;
}
