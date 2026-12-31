-- Home 포트폴리오 섹션 표시 설정 (M4-05a, 백엔드 §3·§5.1-d). 열 추가만, 행은 만들지 않는다.
-- 기존 행은 세 값이 false(꺼짐)가 되고 테마는 그대로다.
-- AlterTable
ALTER TABLE "site_settings" ADD COLUMN "show_home_profile" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "site_settings" ADD COLUMN "show_home_tech_stacks" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "site_settings" ADD COLUMN "show_home_projects" BOOLEAN NOT NULL DEFAULT false;
