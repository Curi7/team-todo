/*
  task-modal.js — 할일 등록 / 상세 / 수정 모달 + 댓글 + 삭제
  Tasks.* / Comments.* / Members.* 함수만 통해 데이터를 다룬다.
  저장에 성공했을 때만 Board.refresh()를 호출해 칸반/리스트를 갱신한다.
*/

(function () {
  "use strict";

  const { STATUS_LABELS, PRIORITY_LABELS, formatDateTime } = Utils;

  let els = {};
  let modal;
  let mode = "create"; // "create" | "view" | "edit"
  let currentTask = null; // 상세/수정 중인 할일(캐시 없이 이 변수 하나로 관리)

  function cacheEls() {
    els = {
      newTaskButton: document.getElementById("new-task-button"),
      backdrop: document.getElementById("task-modal-backdrop"),
      close: document.getElementById("task-modal-close"),
      title: document.getElementById("task-modal-title"),

      view: document.getElementById("task-view"),
      viewStatusBadge: document.getElementById("task-view-status-badge"),
      viewPriorityBadge: document.getElementById("task-view-priority-badge"),
      viewDescription: document.getElementById("task-view-description"),
      viewAssignee: document.getElementById("task-view-assignee"),
      viewCategory: document.getElementById("task-view-category"),
      viewDue: document.getElementById("task-view-due"),
      viewCreatedBy: document.getElementById("task-view-created-by"),
      viewUpdated: document.getElementById("task-view-updated"),
      editBtn: document.getElementById("task-edit-btn"),
      deleteBtn: document.getElementById("task-delete-btn"),

      form: document.getElementById("task-form"),
      titleInput: document.getElementById("task-title-input"),
      titleError: document.getElementById("task-title-error"),
      descriptionInput: document.getElementById("task-description-input"),
      assigneeSelect: document.getElementById("task-assignee-select"),
      assigneeError: document.getElementById("task-assignee-error"),
      prioritySelect: document.getElementById("task-priority-select"),
      categoryInput: document.getElementById("task-category-input"),
      categoryChips: document.getElementById("task-category-chips"),
      dueInput: document.getElementById("task-due-input"),
      statusField: document.getElementById("task-status-field"),
      statusSelect: document.getElementById("task-status-select"),
      cancelBtn: document.getElementById("task-cancel-btn"),
      submitBtn: document.getElementById("task-submit-btn"),

      commentList: document.getElementById("task-comment-list"),
      commentForm: document.getElementById("task-comment-form"),
      commentInput: document.getElementById("task-comment-input"),
      commentError: document.getElementById("task-comment-error"),
    };
  }

  async function findMemberByDisplayName(name) {
    const members = await Members.list();
    return members.find((m) => Identity.displayName(m) === name) || null;
  }

  // ── 담당자 옵션 / 카테고리 칩 ─────────────────────────────────

  async function populateAssigneeOptions() {
    const members = Identity.sortMembers(await Members.list());
    els.assigneeSelect.innerHTML = '<option value="">담당자 선택</option>';
    members.forEach((m) => {
      const opt = document.createElement("option");
      opt.value = Identity.displayName(m);
      opt.textContent = Identity.displayName(m);
      els.assigneeSelect.appendChild(opt);
    });
  }

  async function refreshCategoryChips() {
    const tasks = await Tasks.list();
    const categories = [...new Set(tasks.map((t) => t.category).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, "ko")
    );
    els.categoryChips.innerHTML = "";
    categories.forEach((cat) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "chip";
      chip.textContent = cat;
      chip.addEventListener("click", () => {
        els.categoryInput.value = cat;
      });
      els.categoryChips.appendChild(chip);
    });
  }

  // ── 폼 상태 ────────────────────────────────────────────────

  function clearFieldErrors() {
    els.titleError.textContent = "";
    els.assigneeError.textContent = "";
  }

  function resetForm() {
    els.titleInput.value = "";
    els.descriptionInput.value = "";
    els.categoryInput.value = "";
    els.prioritySelect.value = "medium";
    els.dueInput.value = "";
    els.statusSelect.value = "todo";
    els.assigneeSelect.value = "";
  }

  function fillForm(task) {
    els.titleInput.value = task.title;
    els.descriptionInput.value = task.description || "";
    els.categoryInput.value = task.category || "";
    els.prioritySelect.value = task.priority;
    els.dueInput.value = task.due_date || "";
    els.statusSelect.value = task.status;
    els.assigneeSelect.value = task.assignee;
  }

  // ── 열기 ───────────────────────────────────────────────────

  async function openCreate() {
    mode = "create";
    currentTask = null;
    clearFieldErrors();
    await populateAssigneeOptions();
    await refreshCategoryChips();

    els.title.textContent = "새 할일";
    els.view.hidden = true;
    els.form.hidden = false;
    els.statusField.hidden = true;
    els.submitBtn.textContent = "등록";
    resetForm();

    modal.open({ closable: true });
  }

  async function renderView(task) {
    els.title.textContent = task.title;

    els.viewStatusBadge.textContent = STATUS_LABELS[task.status];
    els.viewStatusBadge.className = `badge badge--status-${task.status}`;
    els.viewPriorityBadge.textContent = PRIORITY_LABELS[task.priority];
    els.viewPriorityBadge.className = `badge badge--priority-${task.priority}`;

    els.viewDescription.textContent = task.description || "설명 없음";

    const assigneeMember = await findMemberByDisplayName(task.assignee);
    els.viewAssignee.innerHTML = "";
    const avatar = document.createElement("span");
    avatar.className = "avatar avatar--sm";
    avatar.style.background = assigneeMember ? assigneeMember.color : "#9ca3af";
    avatar.textContent = task.assignee.charAt(0);
    const label = document.createElement("span");
    label.textContent = task.assignee;
    els.viewAssignee.appendChild(avatar);
    els.viewAssignee.appendChild(label);

    els.viewCategory.textContent = task.category || "-";

    const dueBadge = Utils.getDueBadge(task);
    els.viewDue.innerHTML = "";
    els.viewDue.appendChild(document.createTextNode(task.due_date || "없음"));
    if (dueBadge) {
      const badge = document.createElement("span");
      badge.className = `badge badge--due-${dueBadge.level}`;
      badge.textContent = dueBadge.text;
      els.viewDue.appendChild(badge);
    }

    els.viewCreatedBy.textContent = task.created_by;

    const updatedByText = task.updated_by ? `${task.updated_by} · ` : "";
    els.viewUpdated.textContent = `마지막 수정: ${updatedByText}${formatDateTime(task.updated_at)}`;
  }

  async function openDetail(task) {
    mode = "view";
    currentTask = task;
    clearFieldErrors();

    await renderView(task);
    els.view.hidden = false;
    els.form.hidden = true;

    modal.open({ closable: true });
    await renderCommentList(task.id);
  }

  async function switchToEditMode() {
    if (!currentTask) return;

    mode = "edit";
    clearFieldErrors();
    await populateAssigneeOptions();
    await refreshCategoryChips();
    fillForm(currentTask);

    els.title.textContent = "할일 수정";
    els.view.hidden = true;
    els.form.hidden = false;
    els.statusField.hidden = false;
    els.submitBtn.textContent = "저장";
  }

  function handleCancel() {
    if (mode === "edit" && currentTask) {
      openDetail(currentTask);
      return;
    }
    modal.close();
  }

  async function handleDelete() {
    if (!currentTask) return;
    if (!confirm("삭제하시겠습니까?")) return;

    try {
      await Tasks.softDelete(currentTask.id);
      modal.close();
      await Board.refresh();
    } catch (err) {
      Utils.showToast(err.message);
    }
  }

  async function handleFormSubmit(e) {
    e.preventDefault();
    clearFieldErrors();

    const payload = {
      title: els.titleInput.value,
      description: els.descriptionInput.value,
      assignee: els.assigneeSelect.value,
      category: els.categoryInput.value,
      priority: els.prioritySelect.value,
      due_date: els.dueInput.value || null,
    };

    try {
      if (mode === "create") {
        payload.created_by = Identity.getCurrentUserDisplayName();
        await Tasks.create(payload);
      } else {
        payload.status = els.statusSelect.value;
        payload.updated_by = Identity.getCurrentUserDisplayName();
        await Tasks.update(currentTask.id, payload);
      }
      modal.close();
      await Board.refresh();
    } catch (err) {
      if (err.field === "title") els.titleError.textContent = err.message;
      else if (err.field === "assignee") els.assigneeError.textContent = err.message;
      else Utils.showToast(err.message);
    }
  }

  // ── 댓글 ───────────────────────────────────────────────────

  async function renderCommentList(taskId) {
    const comments = await Comments.listByTask(taskId); // data.js에서 이미 오래된 순 정렬
    els.commentList.innerHTML = "";

    if (comments.length === 0) {
      const empty = document.createElement("p");
      empty.className = "comment-list__empty";
      empty.textContent = "아직 댓글이 없습니다";
      els.commentList.appendChild(empty);
      return;
    }

    const currentUserDisplayName = Identity.getCurrentUserDisplayName();

    for (const comment of comments) {
      const item = document.createElement("div");
      item.className = "comment-item";

      const authorMember = await findMemberByDisplayName(comment.author);
      const avatar = document.createElement("span");
      avatar.className = "avatar avatar--sm";
      avatar.style.background = authorMember ? authorMember.color : "#9ca3af";
      avatar.textContent = comment.author.charAt(0);

      const body = document.createElement("div");
      body.className = "comment-item__body";

      const header = document.createElement("div");
      header.className = "comment-item__header";

      const authorSpan = document.createElement("span");
      authorSpan.className = "comment-item__author";
      authorSpan.textContent = comment.author;

      const timeSpan = document.createElement("span");
      timeSpan.className = "comment-item__time";
      timeSpan.textContent = formatDateTime(comment.created_at);

      header.appendChild(authorSpan);
      header.appendChild(timeSpan);

      if (currentUserDisplayName && comment.author === currentUserDisplayName) {
        const deleteBtn = document.createElement("button");
        deleteBtn.type = "button";
        deleteBtn.className = "comment-item__delete";
        deleteBtn.textContent = "삭제";
        deleteBtn.addEventListener("click", () => handleDeleteComment(comment.id, taskId));
        header.appendChild(deleteBtn);
      }

      const content = document.createElement("p");
      content.className = "comment-item__content";
      content.textContent = comment.content;

      body.appendChild(header);
      body.appendChild(content);

      item.appendChild(avatar);
      item.appendChild(body);
      els.commentList.appendChild(item);
    }
  }

  async function handleDeleteComment(commentId, taskId) {
    try {
      await Comments.remove(commentId);
      await renderCommentList(taskId);
      await Board.refresh();
    } catch (err) {
      Utils.showToast(err.message);
    }
  }

  async function handleCommentFormSubmit(e) {
    e.preventDefault();
    els.commentError.textContent = "";

    try {
      await Comments.create({
        taskId: currentTask.id,
        author: Identity.getCurrentUserDisplayName(),
        content: els.commentInput.value,
      });
      els.commentInput.value = "";
      await renderCommentList(currentTask.id);
      await Board.refresh();
    } catch (err) {
      if (err.field === "content") els.commentError.textContent = err.message;
      else Utils.showToast(err.message);
    }
  }

  function init() {
    cacheEls();
    modal = Utils.createModalController(els.backdrop, els.close);

    els.newTaskButton.addEventListener("click", openCreate);
    els.editBtn.addEventListener("click", switchToEditMode);
    els.deleteBtn.addEventListener("click", handleDelete);
    els.cancelBtn.addEventListener("click", handleCancel);
    els.form.addEventListener("submit", handleFormSubmit);
    els.commentForm.addEventListener("submit", handleCommentFormSubmit);
  }

  window.TaskModal = { init, openCreate, openDetail };
})();
