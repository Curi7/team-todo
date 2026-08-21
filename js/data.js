/*
  data.js — 데이터 계층 (Supabase 버전, 2부)
  화면 코드(app.js 등)는 이 파일이 내보내는 Members / Tasks / Comments 함수만 통해
  데이터를 읽고 쓴다. supabaseClient(js/supabase-client.js)를 직접 건드리지 않는다.

  1부 localStorage 버전은 js/data.local.js에 그대로 남아있다(롤백용).
  함수 이름·인자·반환 형태는 그 버전과 완전히 동일하다 (prd.md 5.3 참조).

  불변 규칙:
    1. 모든 함수는 async로 선언하고 Promise를 반환한다.
    2. 입력값 검증(필수값, 글자 수, 중복)은 create/update 안에서만 수행한다.
    3. id는 DB가 생성하는 UUID를 그대로 쓴다(클라이언트에서 만들지 않는다).
    4. 검증 실패 시 Error를 throw한다 (호출부에서 try/catch로 받는다).
*/

(function () {
  "use strict";

  const POSITIONS = ["부장", "차장", "과장", "대리", "주임", "사원"];

  const AVATAR_COLORS = [
    "#7C3AED", "#4F46E5", "#2563EB", "#0891B2", "#059669",
    "#65A30D", "#D97706", "#DC2626", "#DB2777", "#9333EA",
  ];

  function db() {
    return window.supabaseClient;
  }

  function now() {
    return new Date().toISOString();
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

  // Supabase 호출 결과의 error를 일반 Error로 변환해 던진다.
  // Postgres unique violation(23505)은 명단 중복 등록의 마지막 방어선이므로 안내문으로 매핑한다.
  function throwIfError(error, fallback) {
    if (!error) return;
    if (error.code === "23505") {
      throw fieldError("이미 등록되어 있습니다. 목록에서 선택해주세요.", "duplicate");
    }
    throw new Error(fallback || error.message || "연결에 문제가 있습니다.");
  }

  // ── Members ──────────────────────────────────────────────

  const Members = {
    POSITIONS: POSITIONS.slice(),

    async list() {
      const { data, error } = await db().from("members").select("*");
      throwIfError(error, "명단을 불러오지 못했습니다.");
      return data || [];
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

      const members = await Members.list();

      const isDuplicate = members.some(
        (m) => dedupeKey(m.name) === dedupeKey(cleanName) && m.position === position
      );
      if (isDuplicate) {
        throw fieldError("이미 등록되어 있습니다. 목록에서 선택해주세요.", "duplicate");
      }

      const color = AVATAR_COLORS[members.length % AVATAR_COLORS.length];

      const { data, error } = await db()
        .from("members")
        .insert({ name: cleanName, position, color })
        .select()
        .single();
      throwIfError(error, "등록하지 못했습니다. 다시 시도해주세요.");
      return data;
    },

    async remove(id) {
      const { data: target, error: findError } = await db()
        .from("members")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      throwIfError(findError, "명단에서 대상을 찾을 수 없습니다.");
      if (!target) {
        throw new Error("명단에서 대상을 찾을 수 없습니다.");
      }

      const inUse = await Members.isInUse(displayNameOf(target));
      if (inUse) {
        throw new Error("사용 이력이 있어 삭제할 수 없습니다.");
      }

      const { data, error } = await db().from("members").delete().eq("id", id).select();
      throwIfError(error, "삭제하지 못했습니다. 다시 시도해주세요.");
      if (!data || data.length === 0) {
        // RLS(m_delete)가 막은 경우(예: 삭제 확인 이후 방금 사용 이력이 생긴 경우)
        throw new Error("사용 이력이 있어 삭제할 수 없습니다.");
      }
      return true;
    },

    async isInUse(displayName) {
      // 휴지통(is_deleted=true)에 있는 할일·댓글도 포함해서 검사 — tasks/comments 테이블은
      // 소프트 삭제만 하므로 필터 없이 조회하는 것 자체가 이미 휴지통 항목을 포함한다.
      const [assigneeHit, createdByHit, commentHit] = await Promise.all([
        db().from("tasks").select("id", { head: true, count: "exact" }).eq("assignee", displayName),
        db().from("tasks").select("id", { head: true, count: "exact" }).eq("created_by", displayName),
        db().from("comments").select("id", { head: true, count: "exact" }).eq("author", displayName),
      ]);
      throwIfError(assigneeHit.error, "사용 이력을 확인하지 못했습니다.");
      throwIfError(createdByHit.error, "사용 이력을 확인하지 못했습니다.");
      throwIfError(commentHit.error, "사용 이력을 확인하지 못했습니다.");

      return (assigneeHit.count || 0) > 0 || (createdByHit.count || 0) > 0 || (commentHit.count || 0) > 0;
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
      const { data, error } = await db().from("tasks").select("*").eq("is_deleted", false);
      throwIfError(error, "할일을 불러오지 못했습니다.");
      return data || [];
    },

    async listDeleted() {
      const { data, error } = await db().from("tasks").select("*").eq("is_deleted", true);
      throwIfError(error, "휴지통을 불러오지 못했습니다.");
      return data || [];
    },

    async create(data = {}) {
      assertTaskFields(data);
      if (!normalizeSpace(data.created_by)) {
        throw new Error("작성자 정보가 없습니다.");
      }

      const payload = {
        title: normalizeSpace(data.title),
        description: data.description ? String(data.description) : "",
        assignee: normalizeSpace(data.assignee),
        created_by: normalizeSpace(data.created_by),
        category: data.category ? normalizeSpace(data.category) : "",
        priority: data.priority || "medium",
        due_date: data.due_date || null,
        status: data.status || "todo",
        updated_by: normalizeSpace(data.created_by),
      };

      const { data: task, error } = await db().from("tasks").insert(payload).select().single();
      throwIfError(error, "저장하지 못했습니다. 다시 시도해주세요.");
      return task;
    },

    async update(id, data = {}) {
      assertTaskFields(data, { partial: true });

      const { data: before, error: findError } = await db()
        .from("tasks")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      throwIfError(findError, "할일을 찾을 수 없습니다.");
      if (!before) {
        throw new Error("할일을 찾을 수 없습니다.");
      }

      // create()와 동일하게 저장 전 문자열 필드를 정리한다
      const patch = { ...data };
      delete patch.updated_by;
      if (patch.title !== undefined) patch.title = normalizeSpace(patch.title);
      if (patch.assignee !== undefined) patch.assignee = normalizeSpace(patch.assignee);
      if (patch.category !== undefined) {
        patch.category = patch.category ? normalizeSpace(patch.category) : "";
      }
      if (patch.description !== undefined) {
        patch.description = patch.description ? String(patch.description) : "";
      }

      if (data.status !== undefined && data.status !== before.status) {
        if (data.status === "done") {
          patch.completed_at = now();
        } else if (before.status === "done") {
          patch.completed_at = null;
        }
      }

      patch.updated_at = now();
      if (data.updated_by) {
        patch.updated_by = normalizeSpace(data.updated_by);
      }

      const { data: after, error } = await db()
        .from("tasks")
        .update(patch)
        .eq("id", id)
        .select()
        .single();
      throwIfError(error, "저장하지 못했습니다. 다시 시도해주세요.");
      return after;
    },

    async softDelete(id) {
      const { data, error } = await db()
        .from("tasks")
        .update({ is_deleted: true, updated_at: now() })
        .eq("id", id)
        .select()
        .maybeSingle();
      throwIfError(error, "삭제하지 못했습니다. 다시 시도해주세요.");
      if (!data) {
        throw new Error("할일을 찾을 수 없습니다.");
      }
      return data;
    },

    async restore(id) {
      const { data, error } = await db()
        .from("tasks")
        .update({ is_deleted: false, updated_at: now() })
        .eq("id", id)
        .select()
        .maybeSingle();
      throwIfError(error, "복원하지 못했습니다. 다시 시도해주세요.");
      if (!data) {
        throw new Error("할일을 찾을 수 없습니다.");
      }
      return data;
    },
  };

  // ── Comments ─────────────────────────────────────────────

  const Comments = {
    async listByTask(taskId) {
      const { data, error } = await db()
        .from("comments")
        .select("*")
        .eq("task_id", taskId)
        .order("created_at", { ascending: true });
      throwIfError(error, "댓글을 불러오지 못했습니다.");
      return data || [];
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

      const { data, error } = await db()
        .from("comments")
        .insert({ task_id: taskId, author: normalizeSpace(author), content: cleanContent })
        .select()
        .single();
      throwIfError(error, "댓글을 등록하지 못했습니다. 다시 시도해주세요.");
      return data;
    },

    async remove(id) {
      const { data, error } = await db().from("comments").delete().eq("id", id).select();
      throwIfError(error, "댓글을 삭제하지 못했습니다. 다시 시도해주세요.");
      if (!data || data.length === 0) {
        throw new Error("댓글을 찾을 수 없습니다.");
      }
      return true;
    },
  };

  // ── 콘솔 테스트용 전역 노출 ──────────────────────────────
  window.Members = Members;
  window.Tasks = Tasks;
  window.Comments = Comments;
})();
