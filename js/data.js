/*
  data.js — 데이터 계층 (지금은 localStorage 버전)
  화면 코드(app.js)는 이 파일이 내보내는 Members / Tasks / Comments 함수만 통해
  데이터를 읽고 쓴다. localStorage를 직접 건드리지 않는다.

  나중에 Supabase로 교체할 때는 이 파일 하나만 같은 이름·같은 반환 형태로
  다시 짜면 된다 (prd.md 5.3 데이터 계층 인터페이스 참조).

  불변 규칙:
    1. 모든 함수는 async로 선언하고 Promise를 반환한다.
    2. 입력값 검증(필수값, 글자 수, 중복)은 create/update 안에서만 수행한다.
    3. id는 UUID 형식을 사용한다.
    4. 검증 실패 시 Error를 throw한다 (호출부에서 try/catch로 받는다).
*/

(function () {
  "use strict";

  const STORAGE_KEYS = {
    members: "deptTodo.members",
    tasks: "deptTodo.tasks",
    comments: "deptTodo.comments",
  };

  const POSITIONS = ["부장", "차장", "과장", "대리", "주임", "사원"];

  const AVATAR_COLORS = [
    "#7C3AED", "#4F46E5", "#2563EB", "#0891B2", "#059669",
    "#65A30D", "#D97706", "#DC2626", "#DB2777", "#9333EA",
  ];

  // ── 공용 유틸 ────────────────────────────────────────────

  function uuid() {
    if (typeof crypto !== "undefined" && crypto.randomUUID) {
      return crypto.randomUUID();
    }
    // crypto.randomUUID를 못 쓰는 구형 환경을 위한 대체 구현
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === "x" ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function now() {
    return new Date().toISOString();
  }

  // 콘솔에서 DataDebug.forceReadError / forceWriteError 를 true로 바꾸면
  // 실패 상황(예외 화면 · 저장 실패 토스트)을 일부러 재현해볼 수 있다.
  // 예: DataDebug.forceWriteError = true 후 할일을 저장해보면 토스트 + 롤백을 확인할 수 있다.
  const DataDebug = {
    forceReadError: false,
    forceWriteError: false,
  };

  function readAll(key) {
    if (DataDebug.forceReadError) {
      throw new Error("연결에 문제가 있습니다.");
    }
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : [];
    } catch (e) {
      return [];
    }
  }

  function writeAll(key, list) {
    if (DataDebug.forceWriteError) {
      throw new Error("저장하지 못했습니다. 다시 시도해주세요.");
    }
    localStorage.setItem(key, JSON.stringify(list));
  }

  function normalizeSpace(text) {
    return String(text || "").trim().replace(/\s+/g, " ");
  }

  function displayNameOf(member) {
    return `${member.name} ${member.position}`;
  }

  // 공백을 전부 무시하고 비교하기 위한 키 ("김 철수" === "김철수")
  function dedupeKey(text) {
    return String(text || "").replace(/\s+/g, "").toLowerCase();
  }

  // 어느 입력칸의 에러인지(field)를 함께 담아 throw한다 → 화면에서 해당 칸 아래에 표시
  function fieldError(message, field) {
    const err = new Error(message);
    err.field = field;
    return err;
  }

  // ── Members ──────────────────────────────────────────────

  const Members = {
    POSITIONS: POSITIONS.slice(),

    async list() {
      return readAll(STORAGE_KEYS.members);
    },

    async create({ name, position } = {}) {
      const cleanName = normalizeSpace(name);

      if (!cleanName) {
        throw fieldError("이름을 입력해주세요.", "name");
      }
      if (cleanName.length > 10) {
        throw fieldError("이름은 10자 이내로 입력해주세요.", "name");
      }
      if (!/[a-zA-Z가-힣]/.test(cleanName)) {
        throw fieldError("이름에 숫자나 특수문자만 사용할 수 없습니다.", "name");
      }
      if (!position || !POSITIONS.includes(position)) {
        throw fieldError("직급을 선택해주세요.", "position");
      }

      const members = readAll(STORAGE_KEYS.members);

      const isDuplicate = members.some(
        (m) => dedupeKey(m.name) === dedupeKey(cleanName) && m.position === position
      );
      if (isDuplicate) {
        throw fieldError("이미 등록되어 있습니다. 목록에서 선택해주세요.", "duplicate");
      }

      const member = {
        id: uuid(),
        name: cleanName,
        position,
        color: AVATAR_COLORS[members.length % AVATAR_COLORS.length],
        created_at: now(),
      };

      members.push(member);
      writeAll(STORAGE_KEYS.members, members);
      return member;
    },

    async remove(id) {
      const members = readAll(STORAGE_KEYS.members);
      const target = members.find((m) => m.id === id);
      if (!target) {
        throw new Error("명단에서 대상을 찾을 수 없습니다.");
      }

      const inUse = await Members.isInUse(displayNameOf(target));
      if (inUse) {
        throw new Error("사용 이력이 있어 삭제할 수 없습니다.");
      }

      writeAll(STORAGE_KEYS.members, members.filter((m) => m.id !== id));
      return true;
    },

    async isInUse(displayName) {
      const tasks = readAll(STORAGE_KEYS.tasks); // 휴지통(is_deleted=true)에 있는 항목도 포함해서 검사
      const comments = readAll(STORAGE_KEYS.comments);

      const usedInTasks = tasks.some(
        (t) => t.assignee === displayName || t.created_by === displayName
      );
      const usedInComments = comments.some((c) => c.author === displayName);

      return usedInTasks || usedInComments;
    },
  };

  // ── Tasks ────────────────────────────────────────────────

  const PRIORITIES = ["high", "medium", "low"];
  const STATUSES = ["todo", "in-progress", "done"];

  function assertTaskFields(data, { partial } = { partial: false }) {
    if (!partial || data.title !== undefined) {
      const title = normalizeSpace(data.title);
      if (!title) {
        throw fieldError("제목을 입력해주세요.", "title");
      }
      if (title.length > 100) {
        throw fieldError("제목은 100자를 넘을 수 없습니다.", "title");
      }
    }
    if (data.description !== undefined && data.description !== null) {
      if (String(data.description).length > 500) {
        throw fieldError("설명은 500자를 넘을 수 없습니다.", "description");
      }
    }
    if (!partial || data.assignee !== undefined) {
      if (!normalizeSpace(data.assignee)) {
        throw fieldError("담당자를 선택해주세요.", "assignee");
      }
    }
    if (data.priority !== undefined && !PRIORITIES.includes(data.priority)) {
      throw fieldError("우선순위 값이 올바르지 않습니다.", "priority");
    }
    if (data.status !== undefined && !STATUSES.includes(data.status)) {
      throw fieldError("상태 값이 올바르지 않습니다.", "status");
    }
  }

  const Tasks = {
    async list() {
      return readAll(STORAGE_KEYS.tasks).filter((t) => !t.is_deleted);
    },

    async listDeleted() {
      return readAll(STORAGE_KEYS.tasks).filter((t) => t.is_deleted);
    },

    async create(data = {}) {
      assertTaskFields(data);
      if (!normalizeSpace(data.created_by)) {
        throw new Error("작성자 정보가 없습니다.");
      }

      const timestamp = now();
      const task = {
        id: uuid(),
        title: normalizeSpace(data.title),
        description: data.description ? String(data.description) : "",
        assignee: normalizeSpace(data.assignee),
        created_by: normalizeSpace(data.created_by),
        category: data.category ? normalizeSpace(data.category) : "",
        priority: data.priority || "medium",
        due_date: data.due_date || null,
        status: data.status || "todo",
        completed_at: null,
        is_deleted: false,
        created_at: timestamp,
        updated_at: timestamp,
        updated_by: normalizeSpace(data.created_by),
      };

      const tasks = readAll(STORAGE_KEYS.tasks);
      tasks.push(task);
      writeAll(STORAGE_KEYS.tasks, tasks);
      return task;
    },

    async update(id, data = {}) {
      assertTaskFields(data, { partial: true });

      const tasks = readAll(STORAGE_KEYS.tasks);
      const index = tasks.findIndex((t) => t.id === id);
      if (index === -1) {
        throw new Error("할일을 찾을 수 없습니다.");
      }

      const before = tasks[index];

      // create()와 동일하게 저장 전 문자열 필드를 정리한다
      const patch = { ...data };
      if (patch.title !== undefined) patch.title = normalizeSpace(patch.title);
      if (patch.assignee !== undefined) patch.assignee = normalizeSpace(patch.assignee);
      if (patch.category !== undefined) {
        patch.category = patch.category ? normalizeSpace(patch.category) : "";
      }
      if (patch.description !== undefined) {
        patch.description = patch.description ? String(patch.description) : "";
      }

      const after = { ...before, ...patch };

      if (data.status !== undefined && data.status !== before.status) {
        if (data.status === "done") {
          after.completed_at = now();
        } else if (before.status === "done") {
          after.completed_at = null;
        }
      }

      after.updated_at = now();
      if (data.updated_by) {
        after.updated_by = normalizeSpace(data.updated_by);
      }

      tasks[index] = after;
      writeAll(STORAGE_KEYS.tasks, tasks);
      return after;
    },

    async softDelete(id) {
      const tasks = readAll(STORAGE_KEYS.tasks);
      const index = tasks.findIndex((t) => t.id === id);
      if (index === -1) {
        throw new Error("할일을 찾을 수 없습니다.");
      }
      tasks[index] = { ...tasks[index], is_deleted: true, updated_at: now() };
      writeAll(STORAGE_KEYS.tasks, tasks);
      return tasks[index];
    },

    async restore(id) {
      const tasks = readAll(STORAGE_KEYS.tasks);
      const index = tasks.findIndex((t) => t.id === id);
      if (index === -1) {
        throw new Error("할일을 찾을 수 없습니다.");
      }
      tasks[index] = { ...tasks[index], is_deleted: false, updated_at: now() };
      writeAll(STORAGE_KEYS.tasks, tasks);
      return tasks[index];
    },
  };

  // ── Comments ─────────────────────────────────────────────

  const Comments = {
    async listByTask(taskId) {
      return readAll(STORAGE_KEYS.comments)
        .filter((c) => c.task_id === taskId)
        .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    },

    async create({ taskId, author, content } = {}) {
      const cleanContent = String(content || "").trim();
      if (!cleanContent) {
        throw fieldError("댓글 내용을 입력해주세요.", "content");
      }
      if (cleanContent.length > 500) {
        throw fieldError("댓글은 500자를 넘을 수 없습니다.", "content");
      }
      if (!taskId) {
        throw new Error("댓글을 달 할일이 지정되지 않았습니다.");
      }
      if (!normalizeSpace(author)) {
        throw new Error("작성자 정보가 없습니다.");
      }

      const comment = {
        id: uuid(),
        task_id: taskId,
        author: normalizeSpace(author),
        content: cleanContent,
        created_at: now(),
      };

      const comments = readAll(STORAGE_KEYS.comments);
      comments.push(comment);
      writeAll(STORAGE_KEYS.comments, comments);
      return comment;
    },

    async remove(id) {
      const comments = readAll(STORAGE_KEYS.comments);
      const target = comments.find((c) => c.id === id);
      if (!target) {
        throw new Error("댓글을 찾을 수 없습니다.");
      }
      writeAll(STORAGE_KEYS.comments, comments.filter((c) => c.id !== id));
      return true;
    },
  };

  // ── 콘솔 테스트용 전역 노출 ──────────────────────────────
  window.Members = Members;
  window.Tasks = Tasks;
  window.Comments = Comments;
  window.DataDebug = DataDebug;
})();
