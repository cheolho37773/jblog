-- Home도 켜고 끈다 (M3-19b). HOME 행은 넣지 않는다: 행이 없으면 활성이고, 같은 트랜잭션에서는 새 enum 값을 쓸 수 없다.
ALTER TYPE "site_menu_key" ADD VALUE 'HOME' BEFORE 'BLOG';
