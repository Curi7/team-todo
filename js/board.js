/*
  board.js — 칸반/리스트 보드: 렌더링, 검색·필터, 정렬, 지연 배너, 로딩/에러/빈 상태
  Tasks.* / Members.* / Comments.* 함수만 통해 데이터를 다룬다.
  검색·필터는 이미 불러온 allTasks 캐시 위에서만 동작하고, 다시 불러오지 않는다.
*/

(function () {
  "use strict";

  const { STATUSES, STATUS_LABELS, PRIORITY_LABELS, PRIORITY_ORDER, DONE_VISIBLE_MS, escHtml, formatDueShort } =
    Utils;

  const SORT_LABELS = { assignee: "담당자", priority: "우선순위", due_date: "마감일" };

  let els = {};
  let allTasks = [];
  let allMembers = [];
  let commentCounts = {};

  let currentView = "kanban"; // "kanban" | "list"
  let listSortKey = null;
  let listSortDir = "asc";

  let filters = { search: "", status: "", priority: "", assignee: "", category: "", dueUrgency: null };

  function memberByDisplayName(name) {
    return allMembers.find((m) => Identity.displayName(m) === name) || null;
  }

  // ── DOM 캐싱 ────────────────────────────────────────────────
  function cacheEls() {
    els = {
      viewTabKanban: document.getElementById("view-tab-kanban"),
      viewTabList: document.getElementById("view-tab-list"),

      searchInput: document.getElementById("search-input"),
      filterStatus: document.getElementById("filter-status"),
      filterPriority: document.getElementById("filter-priority"),
      filterAssignee: document.getElementById("filter-assignee"),
      filterCategory: document.getElementById("filter-category"),
      filterResetButton: document.getElementById("filter-reset-button"),

      banner: document.getElementById("delay-banner"),
      bannerButton: document.getElementById("delay-banner-button"),
      bannerText: document.getElementById("delay-banner-text"),

      loading: document.getElementById("board-loading"),
      error: document.getElementById("board-error"),
      retryButton: document.getElementById("board-retry-button"),
      empty: document.getElementById("board-empty"),
      emptyCreateButton: document.getElementById("board-empty-create-button"),
      filteredEmpty: document.getElementById("board-filtered-empty"),
      filteredEmptyResetButton: document.getElementById("board-filtered-reset-button"),

      kanbanBoard: document.getElementById("kanban-board"),
      kanbanColumns: {
        todo: document.getElementById("column-todo"),
        "in-progress": document.getElementById("column-in-progress"),
        done: document.getElementById("column-done"),
      },
      kanbanCounts: {
        todo: document.getElementById("count-todo"),
        "in-progress": document.getElementById("count-in-progress"),
        done: document.getElementById("count-done"),
      },

      listView: document.getElementById("list-view"),
      listBody: document.getElementById("list-view-body"),
    };
  }

  // ── 정렬 ────────────────────────────────────────────────────
  function compareDefault(a, b) {
    const p = PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
    if (p !== 0) return p;
    const aDue = a.due_date ? new Date(a.due_date).getTime() : Infinity;
    const bDue = b.due_date ? new Date(b.due_date).getTime() : Infinity;
    if (aDue !== bDue) return aDue - bDue;
    return new Date(b.created_at) - new Date(a.created_at);
  }

  function compareForList(a, b) {
    if (!listSortKey) return compareDefault(a, b);

    let result = 0;
    if (listSortKey === "due_date") {
      const aDue = a.due_date ? new Date(a.due_date).getTime() : Infinity;
      const bDue = b.due_date ? new Date(b.due_date).getTime() : Infinity;
      result = aDue === bDue ? 0 : aDue - bDue;
    } else if (listSortKey === "priority") {
      result = PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
    } else if (listSortKey === "assignee") {
      result = a.assignee.localeCompare(b.assignee, "ko");
    }
    return listSortDir === "desc" ? -result : result;
  }

  // ── 검색·필터 ───────────────────────────────────────────────
  function getFilteredTasks() {
    return allTasks.filter((t) => {
      if (filters.search) {
        const q = filters.search.toLowerCase();
        const hit = t.title.toLowerCase().includes(q) || t.assignee.toLowerCase().includes(q);
        if (!hit) return false;
      }
      if (filters.status && t.status !== filters.status) return false;
      if (filters.priority && t.priority !== filters.priority) return false;
      if (filters.assignee && t.assignee !== filters.assignee) return false;
      if (filters.category && t.category !== filters.category) return false;
      if (filters.dueUrgency) {
        const badge = Utils.getDueBadge(t);
        const wantLevel = filters.dueUrgency === "overdue" ? "danger" : "warning";
        if (!badge || badge.level !== wantLevel) return false;
      }
      return true;
    });
  }

  function syncFilterInputsFromState() {
    els.searchInput.value = filters.search;
    els.filterStatus.value = filters.status;
    els.filterPriority.value = filters.priority;
    els.filterAssignee.value = filters.assignee;
    els.filterCategory.value = filters.category;
  }

  function resetFilters() {
    filters = { search: "", status: "", priority: "", assignee: "", category: "", dueUrgency: null };
    syncFilterInputsFromState();
    render();
  }

  async function refreshFilterOptions() {
    const members = Identity.sortMembers(allMembers);
    els.filterAssignee.innerHTML = '<option value="">담당자 전체</option>';
    members.forEach((m) => {
      const opt = document.createElement("option");
      opt.value = Identity.displayName(m);
      opt.textContent = Identity.displayName(m);
      els.filterAssignee.appendChild(opt);
    });
    els.filterAssignee.value = filters.assignee;
    if (els.filterAssignee.value !== filters.assignee) filters.assignee = ""; // 명단에서 사라진 경우

    const categories = [...new Set(allTasks.map((t) => t.category).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, "ko")
    );
    els.filterCategory.innerHTML = '<option value="">카테고리 전체</option>';
    categories.forEach((cat) => {
      const opt = document.createElement("option");
      opt.value = cat;
      opt.textContent = cat;
      els.filterCategory.appendChild(opt);
    });
    els.filterCategory.value = filters.category;
    if (els.filterCategory.value !== filters.category) filters.category = "";
  }

  // ── 지연 배너 ───────────────────────────────────────────────
  function renderBanner() {
    const me = Identity.getCurrentUserDisplayName();
    if (!me) {
      els.banner.hidden = true;
      return;
    }

    let overdueCount = 0;
    let soonCount = 0;
    allTasks
      .filter((t) => t.assignee === me)
      .forEach((t) => {
        const badge = Utils.getDueBadge(t);
        if (!badge) return;
        if (badge.level === "danger") overdueCount++;
        else soonCount++;
      });

    if (overdueCount === 0 && soonCount === 0) {
      els.banner.hidden = true;
      return;
    }

    els.bannerText.textContent = `내 담당 중 지연 ${overdueCount}건 · 마감 임박 ${soonCount}건`;
    els.banner.dataset.overdue = String(overdueCount);
    els.banner.hidden = false;
  }

  // ── 상태 변경(공용: 드래그 + 드롭다운) ────────────────────────
  async function changeTaskStatus(taskId, newStatus, onFailure) {
    try {
      await Tasks.update(taskId, { status: newStatus, updated_by: Identity.getCurrentUserDisplayName() });
      await refresh();
    } catch (err) {
      if (onFailure) onFailure();
      Utils.showToast(err.message);
    }
  }

  // ── 칸반 카드 ──────────────────────────────────────────────
  function buildTaskCard(task, commentCount) {
    const card = document.createElement("div");
    card.className = "task-card";
    card.draggable = true;
    card.dataset.taskId = task.id;

    const top = document.createElement("div");
    top.className = "task-card__top";

    const priorityBadge = document.createElement("span");
    priorityBadge.className = `badge badge--priority-${task.priority}`;
    priorityBadge.textContent = PRIORITY_LABELS[task.priority];
    top.appendChild(priorityBadge);

    if (task.category) {
      const cat = document.createElement("span");
      cat.className = "task-card__category";
      cat.textContent = task.category;
      top.appendChild(cat);
    }

    const title = document.createElement("h4");
    title.className = "task-card__title";
    title.textContent = task.title;

    const meta = document.createElement("div");
    meta.className = "task-card__meta";
    const assigneeMember = memberByDisplayName(task.assignee);
    const avatar = document.createElement("span");
    avatar.className = "avatar avatar--sm";
    avatar.style.background = assigneeMember ? assigneeMember.color : "#9ca3af";
    avatar.textContent = task.assignee.charAt(0);
    const assigneeLabel = document.createElement("span");
    assigneeLabel.textContent = task.assignee;
    meta.appendChild(avatar);
    meta.appendChild(assigneeLabel);

    const footer = document.createElement("div");
    footer.className = "task-card__footer";

    const dueWrap = document.createElement("span");
    dueWrap.className = "task-card__due";
    if (task.due_date) {
      dueWrap.appendChild(document.createTextNode(`${formatDueShort(task.due_date)} 마감 `));
    }
    const dueBadge = Utils.getDueBadge(task);
    if (dueBadge) {
      const badge = document.createElement("span");
      badge.className = `badge badge--due-${dueBadge.level}`;
      badge.textContent = dueBadge.text;
      dueWrap.appendChild(badge);
    }
    if (commentCount > 0) {
      dueWrap.appendChild(document.createTextNode(`  💬 ${commentCount}`));
    }
    footer.appendChild(dueWrap);

    const statusSelect = document.createElement("select");
    statusSelect.className = "task-card__status-select";
    STATUSES.forEach((status) => {
      const opt = document.createElement("option");
      opt.value = status;
      opt.textContent = STATUS_LABELS[status];
      if (status === task.status) opt.selected = true;
      statusSelect.appendChild(opt);
    });
    statusSelect.addEventListener("click", (e) => e.stopPropagation());
    statusSelect.addEventListener("change", (e) => {
      e.stopPropagation();
      const previous = task.status;
      changeTaskStatus(task.id, e.target.value, () => {
        e.target.value = previous;
      });
    });
    footer.appendChild(statusSelect);

    card.appendChild(top);
    card.appendChild(title);
    card.appendChild(meta);
    card.appendChild(footer);

    card.addEventListener("click", (e) => {
      if (e.target.closest("select")) return;
      TaskModal.openDetail(task);
    });
    card.addEventListener("dragstart", (e) => {
      e.dataTransfer.setData("text/plain", task.id);
      e.dataTransfer.effectAllowed = "move";
      card.classList.add("task-card--dragging");
    });
    card.addEventListener("dragend", () => card.classList.remove("task-card--dragging"));

    return card;
  }

  function renderKanban(filtered) {
    const nowMs = Date.now();
    const grouped = {
      todo: filtered.filter((t) => t.status === "todo"),
      "in-progress": filtered.filter((t) => t.status === "in-progress"),
      done: filtered.filter(
        (t) =>
          t.status === "done" &&
          t.completed_at &&
          nowMs - new Date(t.completed_at).getTime() <= DONE_VISIBLE_MS
      ),
    };

    STATUSES.forEach((status) => {
      const list = [...grouped[status]].sort(compareDefault);
      const body = els.kanbanColumns[status];
      body.innerHTML = "";

      if (list.length === 0) {
        const empty = document.createElement("p");
        empty.className = "kanban-column__empty";
        empty.textContent = "할일이 없습니다";
        body.appendChild(empty);
      } else {
        list.forEach((task) => body.appendChild(buildTaskCard(task, commentCounts[task.id] || 0)));
      }

      els.kanbanCounts[status].textContent = String(list.length);
    });
  }

  function initKanbanDragDrop() {
    STATUSES.forEach((status) => {
      const body = els.kanbanColumns[status];
      body.addEventListener("dragover", (e) => {
        e.preventDefault();
        body.classList.add("kanban-column__body--dragover");
      });
      body.addEventListener("dragleave", () => {
        body.classList.remove("kanban-column__body--dragover");
      });
      body.addEventListener("drop", (e) => {
        e.preventDefault();
        body.classList.remove("kanban-column__body--dragover");
        const taskId = e.dataTransfer.getData("text/plain");
        if (taskId) changeTaskStatus(taskId, status);
      });
    });
  }

  // ── 리스트 뷰 ──────────────────────────────────────────────
  function updateSortIndicators() {
    document.querySelectorAll(".sortable").forEach((th) => {
      const key = th.dataset.sort;
      const arrow = key === listSortKey ? (listSortDir === "asc" ? " ▲" : " ▼") : "";
      th.textContent = SORT_LABELS[key] + arrow;
    });
  }

  function buildListRowHtml(task, commentCount) {
    const member = memberByDisplayName(task.assignee);
    const avatarColor = member ? member.color : "#9ca3af";
    const dueBadge = Utils.getDueBadge(task);
    const dueBadgeHtml = dueBadge
      ? ` <span class="badge badge--due-${dueBadge.level}">${escHtml(dueBadge.text)}</span>`
      : "";
    const statusOptions = STATUSES.map(
      (s) => `<option value="${s}" ${s === task.status ? "selected" : ""}>${STATUS_LABELS[s]}</option>`
    ).join("");

    return `
      <tr class="task-row" data-task-id="${escHtml(task.id)}">
        <td data-label="제목"><span class="task-row__title">${escHtml(task.title)}</span></td>
        <td data-label="담당자">
          <span class="avatar avatar--sm" style="background:${escHtml(avatarColor)}">${escHtml(task.assignee.charAt(0))}</span>
          <span>${escHtml(task.assignee)}</span>
        </td>
        <td data-label="우선순위"><span class="badge badge--priority-${task.priority}">${PRIORITY_LABELS[task.priority]}</span></td>
        <td data-label="마감일">${task.due_date ? escHtml(task.due_date) : "-"}${dueBadgeHtml}</td>
        <td data-label="상태">
          <select class="list-status-select" data-task-id="${escHtml(task.id)}" data-current-status="${task.status}">
            ${statusOptions}
          </select>
        </td>
        <td data-label="댓글">${commentCount > 0 ? `💬 ${commentCount}` : "-"}</td>
      </tr>
    `;
  }

  function renderListView(filtered) {
    const sorted = [...filtered].sort(compareForList);
    updateSortIndicators();

    els.listBody.innerHTML = sorted.map((task) => buildListRowHtml(task, commentCounts[task.id] || 0)).join("");

    els.listBody.querySelectorAll(".task-row").forEach((row) => {
      row.addEventListener("click", (e) => {
        if (e.target.closest("select")) return;
        const task = allTasks.find((t) => t.id === row.dataset.taskId);
        if (task) TaskModal.openDetail(task);
      });
    });

    els.listBody.querySelectorAll(".list-status-select").forEach((select) => {
      select.addEventListener("click", (e) => e.stopPropagation());
      select.addEventListener("change", (e) => {
        e.stopPropagation();
        const previous = select.dataset.currentStatus;
        changeTaskStatus(select.dataset.taskId, e.target.value, () => {
          e.target.value = previous;
        });
      });
    });
  }

  // ── 뷰 전환 ────────────────────────────────────────────────
  function setView(view) {
    currentView = view;
    els.viewTabKanban.classList.toggle("view-tab--active", view === "kanban");
    els.viewTabList.classList.toggle("view-tab--active", view === "list");
    render();
  }

  // ── 상태 화면(로딩/에러/빈/필터결과없음) + 실제 보드 ───────────
  function hideAllStates() {
    els.loading.hidden = true;
    els.error.hidden = true;
    els.empty.hidden = true;
    els.filteredEmpty.hidden = true;
    els.kanbanBoard.hidden = true;
    els.listView.hidden = true;
  }

  async function getCommentCounts(tasks) {
    const entries = await Promise.all(
      tasks.map(async (t) => [t.id, (await Comments.listByTask(t.id)).length])
    );
    return Object.fromEntries(entries);
  }

  function render() {
    const filtered = getFilteredTasks();
    hideAllStates();

    if (allTasks.length === 0) {
      els.empty.hidden = false;
      return;
    }
    if (filtered.length === 0) {
      els.filteredEmpty.hidden = false;
      return;
    }

    if (currentView === "kanban") {
      els.kanbanBoard.hidden = false;
      renderKanban(filtered);
    } else {
      els.listView.hidden = false;
      renderListView(filtered);
    }
  }

  async function refresh() {
    hideAllStates();
    els.loading.hidden = false;

    try {
      allTasks = await Tasks.list();
      allMembers = await Members.list();
    } catch (err) {
      hideAllStates();
      els.error.hidden = false;
      return;
    }

    commentCounts = await getCommentCounts(allTasks);
    renderBanner();
    await refreshFilterOptions();
    render();
  }

  // ── 초기화 ──────────────────────────────────────────────────
  async function init() {
    cacheEls();

    currentView = window.matchMedia("(max-width: 640px)").matches ? "list" : "kanban";
    els.viewTabKanban.classList.toggle("view-tab--active", currentView === "kanban");
    els.viewTabList.classList.toggle("view-tab--active", currentView === "list");

    els.viewTabKanban.addEventListener("click", () => setView("kanban"));
    els.viewTabList.addEventListener("click", () => setView("list"));

    els.searchInput.addEventListener("input", (e) => {
      filters.search = e.target.value;
      filters.dueUrgency = null; // 지연 배너로 걸린 숨은 필터는 사용자가 다른 필터를 직접 바꾸면 해제
      render();
    });
    els.filterStatus.addEventListener("change", (e) => {
      filters.status = e.target.value;
      filters.dueUrgency = null;
      render();
    });
    els.filterPriority.addEventListener("change", (e) => {
      filters.priority = e.target.value;
      filters.dueUrgency = null;
      render();
    });
    els.filterAssignee.addEventListener("change", (e) => {
      filters.assignee = e.target.value;
      filters.dueUrgency = null;
      render();
    });
    els.filterCategory.addEventListener("change", (e) => {
      filters.category = e.target.value;
      filters.dueUrgency = null;
      render();
    });
    els.filterResetButton.addEventListener("click", resetFilters);
    els.filteredEmptyResetButton.addEventListener("click", resetFilters);

    els.retryButton.addEventListener("click", refresh);
    els.emptyCreateButton.addEventListener("click", () => TaskModal.openCreate());

    els.bannerButton.addEventListener("click", () => {
      const overdue = Number(els.banner.dataset.overdue || 0);
      filters.assignee = Identity.getCurrentUserDisplayName();
      filters.dueUrgency = overdue > 0 ? "overdue" : "soon";
      syncFilterInputsFromState();
      render();
    });

    document.querySelectorAll(".sortable").forEach((th) => {
      th.addEventListener("click", () => {
        const key = th.dataset.sort;
        if (listSortKey === key) {
          listSortDir = listSortDir === "asc" ? "desc" : "asc";
        } else {
          listSortKey = key;
          listSortDir = "asc";
        }
        render();
      });
    });

    initKanbanDragDrop();

    await refresh();
  }

  window.Board = { init, refresh };
})();
