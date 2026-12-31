-- 기술스택을 About용(ABOUT)과 프로젝트용(PROJECT) 두 목록으로 나눈다 (M4-09b, 백엔드 §3).

-- CreateEnum
CREATE TYPE "tech_stack_scope" AS ENUM ('ABOUT', 'PROJECT');

-- 1단계: 열 추가. DEFAULT 덕분에 기존 행은 모두 ABOUT이 되고, 값을 안 보내는 이전 backend도 그대로 동작한다.
ALTER TABLE "tech_stacks" ADD COLUMN "scope" "tech_stack_scope" NOT NULL DEFAULT 'ABOUT';

-- 2단계: 유일 제약을 목록 안으로 좁힌다. 다음 단계의 복사본이 원본과 같은 이름·slug를 가지므로
-- 복사보다 먼저 바꿔야 한다.
DROP INDEX "tech_stacks_name_key";
DROP INDEX "tech_stacks_slug_key";
CREATE UNIQUE INDEX "tech_stacks_scope_name_key" ON "tech_stacks"("scope", "name");
CREATE UNIQUE INDEX "tech_stacks_scope_slug_key" ON "tech_stacks"("scope", "slug");

-- 3단계: 기존 기술마다 PROJECT 복사본을 만든다(id는 시퀀스가 새로 준다). Home 로고 줄은 ABOUT 전용이라
-- show_on_home는 false다. 연결을 옮기기 전에 복사본이 있어야 한다. 목록은 sort_order·id 순이라, sort_order가 같은
-- 기술의 순서도 그대로이도록 원본 id 순으로 넣는다.
INSERT INTO "tech_stacks" ("scope", "name", "slug", "icon_key", "category", "show_on_home", "sort_order")
SELECT 'PROJECT', "name", "slug", "icon_key", "category", false, "sort_order"
  FROM "tech_stacks"
 WHERE "scope" = 'ABOUT'
 ORDER BY "id";

-- 4단계: 프로젝트 연결을 복사본으로 옮긴다. 이 시점의 연결은 모두 ABOUT 원본을 가리키며, 원본과 복사본은
-- 같은 slug라 slug로 짝을 짓는다. 연결 행(sort_order 포함)은 새로 만들지 않고 가리키는 id만 바꿔 프로젝트 안 순서를 지킨다.
UPDATE "project_tech_stacks" AS link
   SET "tech_stack_id" = copy."id"
  FROM "tech_stacks" AS original
  JOIN "tech_stacks" AS copy ON copy."slug" = original."slug" AND copy."scope" = 'PROJECT'
 WHERE link."tech_stack_id" = original."id"
   AND original."scope" = 'ABOUT';
