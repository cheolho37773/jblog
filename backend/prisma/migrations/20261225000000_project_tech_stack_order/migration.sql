-- 프로젝트 안의 기술스택 순서 (M4-01, 백엔드 §3). 기존 연결은 모두 0이고 이전 backend와도 호환된다.
-- AlterTable
ALTER TABLE "project_tech_stacks" ADD COLUMN "sort_order" INTEGER NOT NULL DEFAULT 0;
