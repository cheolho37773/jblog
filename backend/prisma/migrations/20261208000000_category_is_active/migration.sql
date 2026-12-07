-- 카테고리 활성 여부 (M3-17, 백엔드 §3.2·§5.1-a). false면 카테고리와 그 글을 공개에서 숨긴다.
-- 기본값 true로 추가하므로 기존 카테고리는 모두 활성이다.
ALTER TABLE "categories" ADD COLUMN "is_active" BOOLEAN NOT NULL DEFAULT true;
