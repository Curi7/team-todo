/*
  trash.js — 휴지통 모달
  Tasks.listDeleted() / Tasks.restore()만 통해 데이터를 다룬다.
*/

(function () {
  "use strict";

  let els = {};
  let modal;

  function cacheEls() {
    els = {
      button: document.getElementById("trash-button"),
      backdrop: document.getElementById("trash-modal-backdrop"),
      close: document.getElementById("trash-modal-close"),
      list: document.getElementById("trash-list"),
    };
  }

  async function render() {
    const deleted = await Tasks.listDeleted();
    const sorted = [...deleted].sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
    els.list.innerHTML = "";

    if (sorted.length === 0) {
      const empty = document.createElement("p");
      empty.className = "trash-list__empty";
      empty.textContent = "삭제된 할일이 없습니다";
      els.list.appendChild(empty);
      return;
    }

    sorted.forEach((task) => {
      const item = document.createElement("div");
      item.className = "trash-item";

      const info = document.createElement("div");
      info.className = "trash-item__info";
      const title = document.createElement("span");
      title.className = "trash-item__title";
      title.textContent = task.title;
      const meta = document.createElement("span");
      meta.className = "trash-item__meta";
      meta.textContent = task.assignee;
      info.appendChild(title);
      info.appendChild(meta);

      const restoreBtn = document.createElement("button");
      restoreBtn.type = "button";
      restoreBtn.className = "btn btn--ghost";
      restoreBtn.textContent = "복원";
      restoreBtn.addEventListener("click", () => handleRestore(task.id));

      item.appendChild(info);
      item.appendChild(restoreBtn);
      els.list.appendChild(item);
    });
  }

  async function handleRestore(taskId) {
    try {
      await Tasks.restore(taskId);
      await render();
      await Board.refresh();
    } catch (err) {
      Utils.showToast(err.message);
    }
  }

  function init() {
    cacheEls();
    modal = Utils.createModalController(els.backdrop, els.close);
    els.button.addEventListener("click", async () => {
      await render();
      modal.open({ closable: true });
    });
  }

  window.Trash = { init };
})();
