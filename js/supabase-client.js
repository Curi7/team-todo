/*
  supabase-client.js — Supabase 프로젝트 연결 설정
  data.js가 이 파일이 만든 window.supabaseClient 하나만 통해 DB에 접근한다.

  아래 두 값은 Supabase 대시보드 → Project Settings → API 에서 확인할 수 있다.
  anon key는 RLS로 보호되는 공개용 키라 프런트엔드 코드에 그대로 둬도 된다
  (prd.md 6장 "Supabase anon key 외 비밀값은 코드에 두지 않는다" 참조).
*/
(function () {
  "use strict";

  const SUPABASE_URL = "https://ormaoaridmtlumvtwxic.supabase.co";
  const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9ybWFvYXJpZG10bHVtdnR3eGljIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODcyNjk4MTAsImV4cCI6MjEwMjg0NTgxMH0.iK8gVscqZ27F8m-4M5AtvCeVb_vjdiOBvzLfmvEdn3I";

  if (!window.supabase || !window.supabase.createClient) {
    throw new Error(
      "Supabase 클라이언트 라이브러리가 로드되지 않았습니다. index.html의 CDN <script> 태그를 확인하세요."
    );
  }

  window.supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
})();
