-- 공개 화면 테마 설정 (M4-T2, 백엔드 §3·§5.1-d). 행은 만들지 않는다(행이 없으면 SYSTEM).
-- CreateEnum
CREATE TYPE "public_theme" AS ENUM ('LIGHT', 'DARK', 'SYSTEM');

-- CreateTable
CREATE TABLE "site_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "public_theme" "public_theme" NOT NULL DEFAULT 'SYSTEM',
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "site_settings_pkey" PRIMARY KEY ("id")
);
