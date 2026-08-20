/*
  utils.js — 화면 공용 유틸리티
  이스케이프, 날짜 포맷, 마감 배지 계산, 모달 컨트롤러, 토스트, 공용 상수를 모은다.
  다른 화면 스크립트(identity.js / task-modal.js / board.js / trash.js / app.js)가 이 파일에 의존한다.
*/

(function () {
  "use strict";

  const STATUSES = ["todo", "in-progress", "done"];
  const STATUS_LABELS = { todo: "할일", "in-progress": "진행중", done: "완료" };
  const PRIORITIES = ["high", "medium", "low"];
  const PRIORITY_LABELS = { high: "높음", medium: "보통", low: "낮음" };
  const PRIORITY_ORDER = { high: 0, medium: 1, low: 2 };
  const DONE_VISIBLE_MS = 14 * 24 * 60 * 60 * 1000; // 칸반 완료 열: 최근 14일

  // ── HTML 이스케이프 ─────────────────────────────────────────
  // 사용자가 입력한 값을 template literal로 화면에 꽂아 넣기 전에는 항상 이 함수를 거친다.
  function escHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // ── 날짜 ────────────────────────────────────────────────────
  function formatDateTime(iso) {
    const d = new Date(iso);
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function formatDueShort(dateStr) {
    const [, m, d] = dateStr.split("-");
    return `${Number(m)}/${Number(d)}`;
  }

  // "YYYY-MM-DD" 문자열을 브라우저 로컬 자정 기준 Date로 만든다.
  // new Date("YYYY-MM-DD")는 UTC 자정으로 해석되어 시간대에 따라 하루가 밀릴 수 있어 직접 분해한다.
  function parseLocalDate(dateStr) {
    const [y, m, d] = dateStr.split("-").map(Number);
    return new Date(y, m - 1, d);
  }

  function todayLocal() {
    const t = new Date();
    t.setHours(0, 0, 0, 0);
    return t;
  }

  // 마감 긴급 배지: 완료됐거나 마감일이 없으면 없음.
  // 지남(빨강) / 오늘·D-3 이내(주황) / 그 외 없음. 시간대 계산은 "브라우저의 오늘"만 사용한다.
  function getDueBadge(task) {
    if (task.status === "done" || !task.due_date) return null;

    const today = todayLocal();
    const due = parseLocalDate(task.due_date);
    due.setHours(0, 0, 0, 0);

    const diffDays = Math.round((due - today) / (24 * 60 * 60 * 1000));

    if (diffDays < 0) return { level: "danger", text: `${Math.abs(diffDays)}일 지남` };
    if (diffDays === 0) return { level: "warning", text: "오늘 마감" };
    if (diffDays <= 3) return { level: "warning", text: `D-${diffDays}` };
    return null;
  }

  // ── 모달 컨트롤러 + 전역 Esc 처리 ────────────────────────────
  const registeredModals = [];

  function createModalController(backdropEl, closeBtnEl) {
    function open({ closable = true } = {}) {
      backdropEl.hidden = false;
      backdropEl.dataset.closable = closable ? "1" : "0";
      if (closeBtnEl) closeBtnEl.hidden = !closable;
      document.body.style.overflow = "hidden";
    }
    function close() {
      backdropEl.hidden = true;
      document.body.style.overflow = "";
    }
    function isOpenAndClosable() {
      return !backdropEl.hidden && backdropEl.dataset.closable === "1";
    }

    if (closeBtnEl) closeBtnEl.addEventListener("click", close);
    backdropEl.addEventListener("click", (e) => {
      if (e.target === backdropEl && backdropEl.dataset.closable === "1") close();
    });

    const controller = { open, close, isOpenAndClosable };
    registeredModals.push(controller);
    return controller;
  }

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    const openClosable = registeredModals.find((m) => m.isOpenAndClosable());
    if (openClosable) openClosable.close();
  });

  // ── 토스트 ──────────────────────────────────────────────────
  let toastTimer = null;

  function showToast(message) {
    const toast = document.getElementById("app-toast");
    if (!toast) return;
    toast.textContent = message;
    toast.hidden = false;
    requestAnimationFrame(() => toast.classList.add("app-toast--visible"));

    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove("app-toast--visible");
      setTimeout(() => {
        toast.hidden = true;
      }, 200);
    }, 3000);
  }

  window.Utils = {
    STATUSES,
    STATUS_LABELS,
    PRIORITIES,
    PRIORITY_LABELS,
    PRIORITY_ORDER,
    DONE_VISIBLE_MS,
    escHtml,
    formatDateTime,
    formatDueShort,
    parseLocalDate,
    todayLocal,
    getDueBadge,
    createModalController,
    showToast,
  };
})();
