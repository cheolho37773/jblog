-- 공개 메인메뉴 표시 여부 (M3-19, 백엔드 §3.2·§5.1-c). Home은 항상 표시라 행이 없다.
-- CreateEnum
CREATE TYPE "site_menu_key" AS ENUM ('BLOG', 'PROJECTS', 'ABOUT', 'CONTACT');

-- CreateTable
CREATE TABLE "site_menus" (
    "key" "site_menu_key" NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "site_menus_pkey" PRIMARY KEY ("key")
);

-- 처음에는 네 메뉴 모두 표시한다.
INSERT INTO "site_menus" ("key", "is_active") VALUES ('BLOG', true);
INSERT INTO "site_menus" ("key", "is_active") VALUES ('PROJECTS', true);
INSERT INTO "site_menus" ("key", "is_active") VALUES ('ABOUT', true);
INSERT INTO "site_menus" ("key", "is_active") VALUES ('CONTACT', true);
