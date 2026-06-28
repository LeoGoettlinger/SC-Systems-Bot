(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  /* Mobile sidebar */
  const sidebar = $("#sidebar");
  const overlay = $("#sidebarOverlay");
  const menuToggle = $("#menuToggle");
  if (menuToggle && sidebar && overlay) {
    menuToggle.addEventListener("click", () => {
      sidebar.classList.toggle("open");
      overlay.classList.toggle("open");
    });
    overlay.addEventListener("click", () => {
      sidebar.classList.remove("open");
      overlay.classList.remove("open");
    });
  }

  /* Live bot status in sidebar + topbar */
  async function refreshStats() {
    try {
      const r = await fetch("/api/stats");
      if (!r.ok) return;
      const d = await r.json();
      const pingEl = $("#topPing");
      if (pingEl) pingEl.textContent = `${d.ping}ms · ${d.uptimeFmt || d.uptime + "s"}`;
      const botName = $("#botName");
      const botUptime = $("#botUptime");
      const botAvatar = $("#botAvatar");
      if (botName && d.botTag) botName.textContent = d.botTag;
      if (botUptime) botUptime.textContent = `Uptime ${d.uptimeFmt || "—"}`;
      if (botAvatar && d.botAvatar) {
        botAvatar.src = d.botAvatar;
        botAvatar.hidden = false;
      }
      /* Home stat cards */
      const map = {
        "s-guilds": d.guilds,
        "s-act": d.activated,
        "s-inact": d.inactive,
        "s-keys": d.keys,
        "s-mod": d.enabledModules ?? d.modules,
        "s-avg": d.avgCommandsPerGuild ?? "—",
        "s-ping": d.ping + "ms",
        "s-mem": d.memoryMb + "MB",
        "s-members": d.members?.toLocaleString?.() ?? d.members,
        "s-near": d.nearLimit,
      };
      for (const [id, val] of Object.entries(map)) {
        const el = document.getElementById(id);
        if (el && val !== undefined) el.textContent = val;
      }
    } catch {
      /* offline */
    }
  }
  refreshStats();
  setInterval(refreshStats, 8000);

  /* Table search filter */
  window.scFilterTable = (inputId, tableId) => {
    const input = document.getElementById(inputId);
    const table = document.getElementById(tableId);
    if (!input || !table) return;
    input.addEventListener("input", () => {
      const q = input.value.toLowerCase();
      $$("tbody tr", table).forEach((row) => {
        row.style.display = row.textContent.toLowerCase().includes(q) ? "" : "none";
      });
    });
  };

  /* Filter pills */
  window.scFilterPills = (tableId) => {
    const table = document.getElementById(tableId);
    if (!table) return;
    $$(".filter-pill").forEach((pill) => {
      pill.addEventListener("click", () => {
        $$(".filter-pill").forEach((p) => p.classList.remove("active"));
        pill.classList.add("active");
        const f = pill.dataset.filter;
        $$("tbody tr", table).forEach((row) => {
          if (f === "all") row.style.display = "";
          else row.style.display = row.dataset.status === f ? "" : "none";
        });
      });
    });
  };

  /* Copy key */
  window.scCopy = async (text, btn) => {
    try {
      await navigator.clipboard.writeText(text);
      if (btn) {
        const orig = btn.textContent;
        btn.textContent = "Copied!";
        setTimeout(() => (btn.textContent = orig), 1500);
      }
    } catch {
      prompt("Copy:", text);
    }
  };

  /* Tabs */
  window.scTabs = () => {
    $$(".tab-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const tab = btn.dataset.tab;
        $$(".tab-btn").forEach((b) => b.classList.remove("active"));
        $$(".tab-panel").forEach((p) => p.classList.remove("active"));
        btn.classList.add("active");
        const panel = document.getElementById(`tab-${tab}`);
        if (panel) panel.classList.add("active");
      });
    });
  };

  /* Module scope toggle (keys page) */
  const scope = $("#modScope");
  const pick = $("#modPick");
  if (scope && pick) {
    scope.addEventListener("change", () => {
      pick.style.display = scope.value === "pick" ? "grid" : "none";
    });
  }

  /* Log auto-refresh */
  const logEl = $("#logTail");
  if (logEl) {
    const colorize = (text) =>
      text
        .split("\n")
        .map((line) => {
          if (/error|fail/i.test(line)) return `<span class="log-line-error">${escapeHtml(line)}</span>`;
          if (/warn/i.test(line)) return `<span class="log-line-warn">${escapeHtml(line)}</span>`;
          if (/info|ready|logged in/i.test(line)) return `<span class="log-line-info">${escapeHtml(line)}</span>`;
          return escapeHtml(line);
        })
        .join("\n");

    function escapeHtml(s) {
      return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }

    async function refreshLog() {
      try {
        const r = await fetch("/api/logs/tail");
        if (!r.ok) return;
        const d = await r.json();
        if (d.tail !== undefined) {
          logEl.innerHTML = colorize(d.tail) || "No logs yet.";
          logEl.scrollTop = logEl.scrollHeight;
        }
      } catch {
        /* */
      }
    }
    if (logEl.dataset.autorefresh === "true") {
      refreshLog();
      setInterval(refreshLog, 5000);
    }
  }

  /* Confirm destructive forms */
  document.addEventListener("submit", (e) => {
    const form = e.target.closest?.("form[data-confirm]");
    if (!form) return;
    if (!confirm(form.dataset.confirm || "Are you sure?")) e.preventDefault();
  });

  document.addEventListener("DOMContentLoaded", () => {
    scTabs();
  });
})();
