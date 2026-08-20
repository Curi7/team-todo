/*
  app.js — 진입점
  각 화면 모듈(Identity / TaskModal / Trash / Board)을 초기화 순서대로 띄운다.
  실제 렌더링·이벤트 로직은 해당 모듈 파일에 있다.
*/

(function () {
  "use strict";

  // 이번 단계에서 아직 다루지 않는 버튼(새로고침 — FR-09, 개발 2부)
  function initHeaderPlaceholders() {
    document.querySelectorAll("[data-placeholder-action]").forEach((button) => {
      button.addEventListener("click", () => {
        console.log(`[placeholder] "${button.textContent.trim()}" 버튼 — 추후 구현 예정`);
      });
    });
  }

  document.addEventListener("DOMContentLoaded", async () => {
    initHeaderPlaceholders();

    await Identity.init();
    TaskModal.init();
    Trash.init();
    await Board.init();
  });
})();
