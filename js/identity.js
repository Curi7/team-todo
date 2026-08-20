/*
  identity.js — 이름 선택 모달
  Members.* 함수만 통해 데이터를 다룬다. "지금 선택된 내 이름(id)"만 예외적으로
  이 파일에서 localStorage에 직접 보관한다(DB로 갈 데이터가 아닌 화면 상태이기 때문).
*/

(function () {
  "use strict";

  const CURRENT_USER_KEY = "deptTodo.currentUserId";

  let els = {};
  let modal;
  let currentUser = null;

  function getCurrentUserId() {
    return localStorage.getItem(CURRENT_USER_KEY);
  }
  function setCurrentUserId(id) {
    localStorage.setItem(CURRENT_USER_KEY, id);
  }
  function clearCurrentUserId() {
    localStorage.removeItem(CURRENT_USER_KEY);
  }

  function displayName(member) {
    return `${member.name} ${member.position}`;
  }

  function sortMembers(members) {
    const order = Members.POSITIONS;
    return [...members].sort((a, b) => {
      const posDiff = order.indexOf(a.position) - order.indexOf(b.position);
      if (posDiff !== 0) return posDiff;
      return a.name.localeCompare(b.name, "ko");
    });
  }

  function cacheEls() {
    els = {
      backdrop: document.getElementById("identity-modal-backdrop"),
      close: document.getElementById("identity-modal-close"),
      list: document.getElementById("identity-member-list"),
      addToggle: document.getElementById("identity-add-toggle"),
      form: document.getElementById("identity-add-form"),
      nameInput: document.getElementById("identity-name-input"),
      positionSelect: document.getElementById("identity-position-select"),
      nameError: document.getElementById("identity-name-error"),
      positionError: document.getElementById("identity-position-error"),
      duplicateError: document.getElementById("identity-duplicate-error"),
      headerButton: document.getElementById("header-user-button"),
      headerAvatar: document.getElementById("header-user-avatar"),
      headerLabel: document.getElementById("header-user-label"),
    };
  }

  function clearFieldErrors() {
    els.nameError.textContent = "";
    els.positionError.textContent = "";
    els.duplicateError.textContent = "";
  }

  function populatePositionOptions() {
    Members.POSITIONS.forEach((pos) => {
      const opt = document.createElement("option");
      opt.value = pos;
      opt.textContent = pos;
      els.positionSelect.appendChild(opt);
    });
  }

  function openAddForm() {
    els.form.hidden = false;
  }

  function closeAddForm() {
    els.form.hidden = true;
    els.nameInput.value = "";
    els.positionSelect.value = "";
    clearFieldErrors();
  }

  async function renderMemberList() {
    const members = sortMembers(await Members.list());
    els.list.innerHTML = "";

    if (members.length === 0) {
      const empty = document.createElement("p");
      empty.className = "member-list__empty";
      empty.textContent = "첫 사용자시네요. 이름을 등록해주세요.";
      els.list.appendChild(empty);
      els.addToggle.hidden = true;
      openAddForm();
      return;
    }

    els.addToggle.hidden = false;

    const inUseFlags = await Promise.all(members.map((m) => Members.isInUse(displayName(m))));

    members.forEach((member, i) => {
      const item = document.createElement("div");
      item.className = "member-item";

      const selectBtn = document.createElement("button");
      selectBtn.type = "button";
      selectBtn.className = "member-item__select";

      const avatar = document.createElement("span");
      avatar.className = "avatar";
      avatar.style.background = member.color;
      avatar.textContent = member.name.charAt(0);

      const label = document.createElement("span");
      label.textContent = displayName(member);

      selectBtn.appendChild(avatar);
      selectBtn.appendChild(label);
      selectBtn.addEventListener("click", () => selectMember(member));

      const deleteBtn = document.createElement("button");
      deleteBtn.type = "button";
      deleteBtn.className = "member-item__delete";
      deleteBtn.textContent = "삭제";
      deleteBtn.setAttribute("aria-label", `${displayName(member)} 명단에서 삭제`);
      if (inUseFlags[i]) {
        deleteBtn.disabled = true;
        deleteBtn.title = "사용 중인 이름은 삭제할 수 없습니다";
      } else {
        deleteBtn.title = "명단에서 삭제";
      }
      deleteBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        handleDeleteMember(member);
      });

      item.appendChild(selectBtn);
      item.appendChild(deleteBtn);
      els.list.appendChild(item);
    });
  }

  async function handleDeleteMember(member) {
    try {
      await Members.remove(member.id);
      if (getCurrentUserId() === member.id) {
        clearCurrentUserId();
        currentUser = null;
        updateHeaderUser(null);
      }
      await renderMemberList();
    } catch (err) {
      Utils.showToast(err.message);
    }
  }

  async function handleFormSubmit(e) {
    e.preventDefault();
    clearFieldErrors();

    try {
      const member = await Members.create({
        name: els.nameInput.value,
        position: els.positionSelect.value,
      });
      closeAddForm();
      await selectMember(member);
    } catch (err) {
      if (err.field === "name") els.nameError.textContent = err.message;
      else if (err.field === "position") els.positionError.textContent = err.message;
      else if (err.field === "duplicate") els.duplicateError.textContent = err.message;
      else Utils.showToast(err.message);
    }
  }

  async function selectMember(member) {
    currentUser = member;
    setCurrentUserId(member.id);
    updateHeaderUser(member);
    modal.close();
    if (window.Board) await window.Board.refresh();
  }

  function updateHeaderUser(member) {
    if (member) {
      els.headerAvatar.hidden = false;
      els.headerAvatar.style.background = member.color;
      els.headerAvatar.textContent = member.name.charAt(0);
      els.headerLabel.textContent = displayName(member);
    } else {
      els.headerAvatar.hidden = true;
      els.headerAvatar.style.background = "";
      els.headerAvatar.textContent = "";
      els.headerLabel.textContent = "이름 선택";
    }
  }

  async function init() {
    cacheEls();
    modal = Utils.createModalController(els.backdrop, els.close);
    populatePositionOptions();

    els.addToggle.addEventListener("click", () => {
      if (els.form.hidden) openAddForm();
      else closeAddForm();
    });
    els.form.addEventListener("submit", handleFormSubmit);

    els.headerButton.addEventListener("click", async () => {
      await renderMemberList();
      modal.open({ closable: true });
    });

    await renderMemberList();

    const members = await Members.list();
    const found = members.find((m) => m.id === getCurrentUserId());

    if (found) {
      currentUser = found;
      updateHeaderUser(found);
    } else {
      currentUser = null;
      updateHeaderUser(null);
      modal.open({ closable: false });
    }
  }

  window.Identity = {
    init,
    getCurrentUser: () => currentUser,
    getCurrentUserDisplayName: () => (currentUser ? displayName(currentUser) : ""),
    sortMembers,
    displayName,
  };
})();
