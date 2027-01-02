/**
 * 자동 생성 파일입니다. 직접 수정하지 마세요.
 * 원본: backend/openapi.json
 * 명령: pnpm gen:api-types
 * 원본이 바뀌면 명령을 다시 실행해 이 파일을 갱신합니다.
 */

export interface paths {
    "/api/admin/categories": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 카테고리 목록 (비활성 포함, sortOrder·id 순, 글 수 포함) */
        get: operations["AdminCategoriesController_list"];
        put?: never;
        /** 카테고리 생성 (맨 뒤에 추가) */
        post: operations["AdminCategoriesController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/categories/order": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** 카테고리 순서 변경 (모든 id를 원하는 순서로) */
        patch: operations["AdminCategoriesController_reorder"];
        trace?: never;
    };
    "/api/admin/categories/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** 카테고리 삭제 (이 카테고리를 쓰는 글은 postAction대로 처리) */
        delete: operations["AdminCategoriesController_remove"];
        options?: never;
        head?: never;
        /** 카테고리 수정 (보낸 필드만, 활성 토글 포함) */
        patch: operations["AdminCategoriesController_update"];
        trace?: never;
    };
    "/api/admin/experiences": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 경력 목록 (공개와 같은 순서) */
        get: operations["AdminExperiencesController_list"];
        put?: never;
        /** 경력 생성 (맨 뒤에 추가) */
        post: operations["AdminExperiencesController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/experiences/order": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** 경력 순서 변경 (모든 id를 원하는 순서로) */
        patch: operations["AdminExperiencesController_reorder"];
        trace?: never;
    };
    "/api/admin/experiences/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** 경력 삭제 */
        delete: operations["AdminExperiencesController_remove"];
        options?: never;
        head?: never;
        /** 경력 수정 (보낸 필드만) */
        patch: operations["AdminExperiencesController_update"];
        trace?: never;
    };
    "/api/admin/media": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 미디어 목록 (사용처 수 포함) */
        get: operations["MediaController_list"];
        put?: never;
        /** 파일 업로드 (MIME·매직바이트 검증, 10MB 이하) */
        post: operations["MediaController_upload"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/media/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** 미디어 삭제 (사용 중이면 409) */
        delete: operations["MediaController_remove"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/media/{id}/usages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 미디어 사용처 목록 (이름 포함, 삭제 거부 때와 같은 범위) */
        get: operations["MediaController_listUsages"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/posts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 글 목록 (상태 필터·제목 검색) */
        get: operations["AdminPostsController_list"];
        put?: never;
        /** 글 생성 (발행되지 않은 상태로 저장) */
        post: operations["AdminPostsController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/posts/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 글 상세 (공개본 + 작업본) */
        get: operations["AdminPostsController_detail"];
        put?: never;
        post?: never;
        /** 글 삭제 */
        delete: operations["AdminPostsController_remove"];
        options?: never;
        head?: never;
        /** 발행한 적 없는 글 직접 수정 (발행된 글은 작업본을 쓴다) */
        patch: operations["AdminPostsController_update"];
        trace?: never;
    };
    "/api/admin/posts/{id}/draft": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /** 발행된 글의 작업본 저장 (최초 생성 또는 재저장) */
        put: operations["AdminPostsController_saveDraft"];
        post?: never;
        /** 작업본 폐기 */
        delete: operations["AdminPostsController_discardDraft"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/posts/{id}/draft/publish": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 작업본을 공개본에 반영 */
        post: operations["AdminPostsController_publishDraft"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/posts/{id}/featured": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** 추천 글 설정·해제 (작업본과 무관하게 공개본에 바로 반영) */
        patch: operations["AdminPostsController_setFeatured"];
        trace?: never;
    };
    "/api/admin/posts/{id}/publish": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 발행 (publishedAt이 미래면 예약) */
        post: operations["AdminPostsController_publish"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/posts/{id}/schedule": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 예약 시각 변경 (예약 상태인 글만) */
        post: operations["AdminPostsController_changeSchedule"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/posts/{id}/slug": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** slug 변경 (이전 slug는 redirect용으로 보존) */
        post: operations["AdminPostsController_changeSlug"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/posts/{id}/unpublish": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 비공개 전환 (작업본이 있으면 합칠지 버릴지 선택) */
        post: operations["AdminPostsController_unpublish"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/profile": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 프로필 조회 (아직 입력 전이면 404, 화면은 빈 폼) */
        get: operations["AdminProfileController_get"];
        /** 프로필 전체 교체 (없으면 만든다) */
        put: operations["AdminProfileController_replace"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/projects": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 프로젝트 목록 (비공개 포함, sortOrder·id 순) */
        get: operations["AdminProjectsController_list"];
        put?: never;
        /** 프로젝트 생성 (맨 뒤에 추가) */
        post: operations["AdminProjectsController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/projects/order": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** 프로젝트 순서 변경 (모든 id를 원하는 순서로) */
        patch: operations["AdminProjectsController_reorder"];
        trace?: never;
    };
    "/api/admin/projects/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 프로젝트 상세 (원문·기술스택 포함) */
        get: operations["AdminProjectsController_detail"];
        put?: never;
        post?: never;
        /** 프로젝트 삭제 */
        delete: operations["AdminProjectsController_remove"];
        options?: never;
        head?: never;
        /** 프로젝트 수정 (보낸 필드만, techStackIds를 보내면 연결 전체 교체) */
        patch: operations["AdminProjectsController_update"];
        trace?: never;
    };
    "/api/admin/revalidate/all": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 전체 캐시 갱신 요청 (비동기) */
        post: operations["RevalidateController_revalidateAll"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/revalidate/events": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 캐시 갱신 이벤트 목록 */
        get: operations["RevalidateController_listEvents"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/revalidate/events/{id}/retry": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 실패한 이벤트 재시도 */
        post: operations["RevalidateController_retry"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/security": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 최근 로그인 기록 20건과 활성 세션 목록 */
        get: operations["SecurityController_overview"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/security/sessions/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** 세션 하나 폐기 (refresh 토큰 ID) */
        delete: operations["SecurityController_revokeSession"];
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/site-menus": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 메인메뉴 표시 여부 (공개 조회와 같은 형식·순서) */
        get: operations["AdminSiteMenusController_list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/site-menus/{key}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** 메뉴 표시 여부 변경 (행이 없으면 만든다, 같은 값이면 이벤트 없음) */
        patch: operations["AdminSiteMenusController_update"];
        trace?: never;
    };
    "/api/admin/site-settings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 공개 화면 테마와 Home 섹션 표시 설정 (공개 조회와 같은 형식) */
        get: operations["AdminSiteSettingsController_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** 사이트 설정 변경: 보낸 필드만 바꾼다, 빈 요청은 400 (행이 없으면 만든다, 모두 같은 값이면 이벤트 없음) */
        patch: operations["AdminSiteSettingsController_update"];
        trace?: never;
    };
    "/api/admin/tech-stacks": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 기술스택 목록 (?scope 목록만, 생략하면 ABOUT. sortOrder·id 순, 연결된 프로젝트 수 포함) */
        get: operations["AdminTechStacksController_list"];
        put?: never;
        /** 기술스택 생성 (맨 뒤에 추가) */
        post: operations["AdminTechStacksController_create"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/admin/tech-stacks/order": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** 기술스택 순서 변경 (그 목록의 모든 id를 원하는 순서로) */
        patch: operations["AdminTechStacksController_reorder"];
        trace?: never;
    };
    "/api/admin/tech-stacks/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** 기술스택 삭제 (프로젝트 연결도 함께 지워진다) */
        delete: operations["AdminTechStacksController_remove"];
        options?: never;
        head?: never;
        /** 기술스택 수정 (보낸 필드만) */
        patch: operations["AdminTechStacksController_update"];
        trace?: never;
    };
    "/api/auth/github": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** GitHub 로그인 시작 (state 발급 후 GitHub authorize로 이동) */
        get: operations["AuthController_startGithubLogin"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/auth/github/callback": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** GitHub OAuth 콜백 (허용 목록 확인 후 쿠키 발급) */
        get: operations["AuthController_handleGithubCallback"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/auth/logout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 로그아웃 (all=true면 모든 기기) */
        post: operations["AuthController_logout"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/auth/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 현재 로그인한 관리자 */
        get: operations["AuthController_me"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/auth/refresh": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 토큰 갱신 (refresh 쿠키 jb_rt, 원자적 회전) */
        post: operations["AuthController_refresh"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/categories": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 활성 카테고리 목록 (sortOrder 순, 공개 글 수 포함) */
        get: operations["CategoriesController_list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/experiences": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 경력 목록 (sortOrder, startedOn 내림차순, id 순, 없으면 빈 배열) */
        get: operations["PortfolioController_experiences"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/health": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["HealthController_check"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/health/live": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["HealthController_live"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/posts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 발행된 글 목록 */
        get: operations["PostsController_list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/posts/{slug}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 글 상세 (이전·다음 글, 관련 글 포함) */
        get: operations["PostsController_detail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/posts/{slug}/views": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 조회 기록 (같은 방문자는 한국 시간 기준 하루 1회)
         * @description 이미 센 방문자, 봇, 로그인한 관리자도 204를 받지만 세지 않는다. FEATURE_REACTIONS가 꺼져 있으면 404
         */
        post: operations["PostViewsController_record"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/profile": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 프로필 (행이 없으면 404 PROFILE_NOT_FOUND) */
        get: operations["PortfolioController_profile"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/projects": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 공개 프로젝트 목록 (sortOrder·id 순, 기술스택은 앞 3개까지) */
        get: operations["PortfolioController_projects"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/projects/{slug}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 공개 프로젝트 상세 (메타만, 원문 없음) */
        get: operations["PortfolioController_project"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/search": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 글 검색 (백엔드 §5.4) */
        get: operations["SearchController_search"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/site-menus": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 공개 메인메뉴 표시 여부 (HOME·BLOG·PROJECTS·ABOUT·CONTACT 순) */
        get: operations["SiteMenusController_list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/site-settings": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 공개 화면 테마(LIGHT·DARK·SYSTEM)와 Home 섹션 표시 설정. 설정이 없으면 SYSTEM·모두 꺼짐 */
        get: operations["SiteSettingsController_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/tags": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 태그 목록 (발행 글 수 포함) */
        get: operations["TagsController_list"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/tech-stacks": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 기술스택 목록 (sortOrder·id 순, 없으면 빈 배열) */
        get: operations["PortfolioController_techStacks"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/internal/posts/{slug}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 글 원문 조회 (내부 전용) */
        get: operations["InternalPostsController_detail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/internal/projects/{slug}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 프로젝트 원문 조회 (내부 전용) */
        get: operations["InternalProjectsController_detail"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/uploads/{key}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 업로드 파일 내려받기 (공개, 스트리밍) */
        get: operations["UploadsController_download"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        AdminCategoryDto: {
            /** @description 공개본 카테고리는 다르고 작업본만 이 카테고리를 고른 글 수 */
            draftOnlyCount: number;
            id: number;
            /** @description false면 카테고리와 그 글을 공개에서 숨긴다 */
            isActive: boolean;
            /** @example 백엔드 */
            name: string;
            /** @description 공개본 카테고리가 이것인 글 수(모든 상태) */
            postCount: number;
            /** @example backend */
            slug: string;
            /** @description 목록 순서(작을수록 앞) */
            sortOrder: number;
        };
        AdminExperienceDto: {
            company: string;
            description: string;
            /**
             * Format: date
             * @description null이면 현재 진행 중(Present)
             */
            endedOn: string | null;
            id: number;
            logoUrl: string | null;
            role: string;
            /** @description 목록 순서(작을수록 앞) */
            sortOrder: number;
            /** Format: date */
            startedOn: string;
        };
        AdminPostDetailDto: {
            draft: components["schemas"]["PostDraftDto"] | null;
            post: components["schemas"]["AdminPostDto"];
        };
        AdminPostDto: {
            categoryId: number | null;
            contentMd: string;
            coverImageUrl: string | null;
            /** Format: date-time */
            createdAt: string;
            excerpt: string | null;
            id: number;
            isFeatured: boolean;
            /** Format: date-time */
            publishedAt: string | null;
            readingMinutes: number;
            seoDescription: string | null;
            seoTitle: string | null;
            slug: string;
            state: components["schemas"]["AdminPostState"];
            tags: components["schemas"]["TagRefDto"][];
            title: string;
            /** Format: date-time */
            updatedAt: string;
            /** @description 낙관적 잠금 버전 */
            version: number;
        };
        AdminPostListResponseDto: {
            items: components["schemas"]["AdminPostSummaryDto"][];
            /** @example 1 */
            page: number;
            /** @example 20 */
            size: number;
            /** @example 0 */
            totalItems: number;
            /** @example 0 */
            totalPages: number;
        };
        /** @enum {string} */
        AdminPostState: "DRAFT" | "PUBLISHED" | "SCHEDULED";
        AdminPostSummaryDto: {
            category: components["schemas"]["CategoryRefDto"] | null;
            /**
             * Format: date-time
             * @description 작업본의 마지막 저장 시각. 작업본이 없으면 null (작업본 저장은 updatedAt을 바꾸지 않는다)
             */
            draftUpdatedAt: string | null;
            /** @description 작업본이 있는지 */
            hasDraft: boolean;
            id: number;
            isFeatured: boolean;
            /** Format: date-time */
            publishedAt: string | null;
            slug: string;
            state: components["schemas"]["AdminPostState"];
            title: string;
            /** Format: date-time */
            updatedAt: string;
            /** @description 낙관적 잠금 버전 */
            version: number;
        };
        AdminProfileDto: {
            avatarUrl: string | null;
            bio: string;
            /** @example dev@example.com */
            email: string;
            /** @description `**강조**`와 줄바꿈을 쓸 수 있다 */
            headline: string;
            intro: string;
            /** @example 홍길동 */
            name: string;
            resumeUrl: string | null;
            socialLinks: components["schemas"]["SocialLinkDto"][];
            /** @example Backend Developer */
            title: string;
            /** Format: date-time */
            updatedAt: string;
        };
        AdminProjectDto: {
            contentMd: string | null;
            demoUrl: string | null;
            /** Format: date */
            endedOn: string | null;
            githubUrl: string | null;
            id: number;
            isFeatured: boolean;
            isPublished: boolean;
            role: string | null;
            slug: string;
            /** @description 목록 순서(작을수록 앞) */
            sortOrder: number;
            /** Format: date */
            startedOn: string | null;
            summary: string;
            /** @description 관리자가 고른 순서 */
            techStacks: components["schemas"]["AdminProjectTechStackDto"][];
            thumbnailUrl: string | null;
            title: string;
            /** Format: date-time */
            updatedAt: string;
        };
        AdminProjectListItemDto: {
            id: number;
            isFeatured: boolean;
            isPublished: boolean;
            slug: string;
            /** @description 목록 순서(작을수록 앞) */
            sortOrder: number;
            summary: string;
            thumbnailUrl: string | null;
            title: string;
            /** Format: date-time */
            updatedAt: string;
        };
        AdminProjectTechStackDto: {
            iconKey: string;
            id: number;
            name: string;
            slug: string;
        };
        AdminTechStackDto: {
            /** @description Language / Framework / DB / Infra 같은 묶음 */
            category: string | null;
            /**
             * @description simple-icons slug
             * @example typescript
             */
            iconKey: string;
            id: number;
            /** @example TypeScript */
            name: string;
            /** @description 연결된 프로젝트 수(공개 여부와 무관) */
            projectCount: number;
            /** @enum {string} */
            scope: "ABOUT" | "PROJECT";
            /** @description 홈의 "EXPERIENCE WITH"에 보일지 */
            showOnHome: boolean;
            /** @example typescript */
            slug: string;
            /** @description 목록 순서(작을수록 앞) */
            sortOrder: number;
        };
        CategoryOrderOutdatedErrorDto: {
            categories: components["schemas"]["AdminCategoryDto"][];
            /** @example SERVICE_UNAVAILABLE */
            code: string;
            message: string;
            /** @example /api/health */
            path: string;
            /** @example 503 */
            statusCode: number;
            /** Format: date-time */
            timestamp: string;
        };
        /** @enum {string} */
        CategoryPostAction: "UNSET" | "MOVE" | "DELETE_POSTS";
        CategoryPostCountsErrorDto: {
            /** @example SERVICE_UNAVAILABLE */
            code: string;
            /** @description 공개본 카테고리는 다르고 작업본만 이 카테고리를 고른 글 수 */
            draftOnlyCount: number;
            message: string;
            /** @example /api/health */
            path: string;
            /** @description 공개본 카테고리가 이것인 글 수(모든 상태) */
            postCount: number;
            /** @example 503 */
            statusCode: number;
            /** Format: date-time */
            timestamp: string;
        };
        CategoryRefDto: {
            /** @example 백엔드 */
            name: string;
            /** @example backend */
            slug: string;
        };
        CategoryWithCountDto: {
            /** @example 백엔드 */
            name: string;
            /**
             * @description 발행된 글 수
             * @example 0
             */
            postCount: number;
            /** @example backend */
            slug: string;
        };
        ChangeScheduleDto: {
            expectedVersion: number;
            /**
             * Format: date-time
             * @description 미래 시각 (서비스에서 검사)
             */
            publishedAt: string;
        };
        ChangeSlugDto: {
            expectedVersion: number;
            slug: string;
        };
        CreateCategoryDto: {
            /** @default true */
            isActive: boolean;
            /**
             * @description 앞뒤 공백을 뺀 뒤 1~50자. 다른 카테고리와 정확히 같으면 409 CATEGORY_NAME_TAKEN
             * @example 백엔드
             */
            name: string;
            /**
             * @description 없으면 이름으로 만들고(남는 글자가 없으면 category-<id>), 겹치면 -2, -3을 붙인다. 직접 적은 slug가 겹치면 409 CATEGORY_SLUG_TAKEN
             * @example backend
             */
            slug?: string;
        };
        CreateExperienceDto: {
            company: string;
            description: string;
            /**
             * Format: date
             * @description null이면 현재(Present)
             */
            endedOn?: string | null;
            logoUrl?: string | null;
            role: string;
            /** Format: date */
            startedOn: string;
        };
        CreatePostDto: {
            /** @description `null` = 비우기(PATCH) / 없음(생성·작업본) */
            categoryId?: number | null;
            /** @description Markdown 원문 */
            contentMd: string;
            /** @description `null` = 비우기(PATCH) / 없음(생성·작업본) */
            coverImageUrl?: string | null;
            /** @description `null` = 비우기(PATCH) / 없음(생성·작업본) */
            excerpt?: string | null;
            isFeatured?: boolean;
            /** @description `null` = 비우기(PATCH) / 없음(생성·작업본) */
            seoDescription?: string | null;
            /** @description `null` = 비우기(PATCH) / 없음(생성·작업본) */
            seoTitle?: string | null;
            /** @description 없으면 title로 만들고, 충돌하면 -2, -3을 붙인다 */
            slug?: string;
            /** @description 태그 이름 배열 (없으면 새로 만든다) */
            tags: string[];
            title: string;
        };
        CreateProjectDto: {
            contentMd?: string | null;
            demoUrl?: string | null;
            /**
             * Format: date
             * @description null이면 진행 중
             */
            endedOn?: string | null;
            githubUrl?: string | null;
            /** @default false */
            isFeatured: boolean;
            /** @default false */
            isPublished: boolean;
            role?: string | null;
            /** @description 없으면 제목으로 만들고(남는 글자가 없으면 project-<id>), 겹치면 -2, -3을 붙인다. 직접 적은 slug가 겹치면 409 PROJECT_SLUG_TAKEN */
            slug?: string;
            /** Format: date */
            startedOn?: string | null;
            /** @description 카드용 한 줄 설명 */
            summary: string;
            /** @description 프로젝트에 연결할 기술스택 id. 배열 순서 = 카드에 보이는 순서(앞 3개). 중복 불가 */
            techStackIds?: number[];
            /** @description 공개(isPublished)하려면 필수. 없으면 422 THUMBNAIL_REQUIRED */
            thumbnailUrl?: string | null;
            /** @example 개인 블로그 */
            title: string;
        };
        CreateTechStackDto: {
            category?: string | null;
            /**
             * @description simple-icons slug
             * @example typescript
             */
            iconKey: string;
            /** @description 겹치면 409 TECH_STACK_NAME_TAKEN */
            name: string;
            /** @enum {string} */
            scope?: "ABOUT" | "PROJECT";
            /** @description 없으면 ABOUT은 true, PROJECT는 false. PROJECT에 true를 보내면 400 VALIDATION_FAILED */
            showOnHome?: boolean;
            /** @description 없으면 이름으로 만들고(남는 글자가 없으면 tech-<id>), 겹치면 -2, -3을 붙인다. 직접 적은 slug가 겹치면 409 TECH_STACK_SLUG_TAKEN */
            slug?: string;
        };
        ErrorResponseDto: {
            /** @example SERVICE_UNAVAILABLE */
            code: string;
            message: string;
            /** @example /api/health */
            path: string;
            /** @example 503 */
            statusCode: number;
            /** Format: date-time */
            timestamp: string;
        };
        ExperienceDto: {
            company: string;
            description: string;
            /**
             * Format: date
             * @description null이면 현재 진행 중(Present)
             */
            endedOn: string | null;
            id: number;
            logoUrl: string | null;
            role: string;
            /** Format: date */
            startedOn: string;
        };
        ExperienceOrderOutdatedErrorDto: {
            /** @example SERVICE_UNAVAILABLE */
            code: string;
            items: components["schemas"]["AdminExperienceDto"][];
            message: string;
            /** @example /api/health */
            path: string;
            /** @example 503 */
            statusCode: number;
            /** Format: date-time */
            timestamp: string;
        };
        HealthLiveResponseDto: {
            /** @example ok */
            status: string;
        };
        HealthResponseDto: {
            /**
             * @example {
             *       "database": {
             *         "status": "up"
             *       }
             *     }
             */
            details: {
                [key: string]: {
                    [key: string]: unknown;
                };
            };
            /** @example {} */
            error: {
                [key: string]: {
                    [key: string]: unknown;
                };
            };
            /**
             * @example {
             *       "database": {
             *         "status": "up"
             *       }
             *     }
             */
            info: {
                [key: string]: {
                    [key: string]: unknown;
                };
            };
            /** @example ok */
            status: string;
        };
        InternalPostDto: {
            category: components["schemas"]["CategoryRefDto"] | null;
            /** @description 마크다운 원문 */
            contentMd: string;
            coverImageUrl: string | null;
            excerpt: string;
            isFeatured: boolean;
            /** @example 0 */
            likeCount: number;
            /**
             * Format: date-time
             * @description 발행 시각 (ISO 8601)
             */
            publishedAt: string;
            /** @example 5 */
            readingMinutes: number;
            seoDescription: string | null;
            seoTitle: string | null;
            /** @example hello-world */
            slug: string;
            tags: components["schemas"]["TagRefDto"][];
            /** @example 첫 번째 글 */
            title: string;
            /** Format: date-time */
            updatedAt: string;
            /** @example 1 */
            version: number;
            /** @example 0 */
            viewCount: number;
        };
        InternalPostRedirectDto: {
            /**
             * @description 새 slug
             * @example hello-world
             */
            redirectTo: string;
        };
        InternalPostResponseDto: {
            next: components["schemas"]["PostLinkDto"] | null;
            post: components["schemas"]["InternalPostDto"];
            prev: components["schemas"]["PostLinkDto"] | null;
            related: components["schemas"]["PostSummaryDto"][];
        };
        InternalProjectDetailDto: {
            contentMd: string | null;
            demoUrl: string | null;
            /**
             * Format: date
             * @description null이면 진행 중
             */
            endedOn: string | null;
            githubUrl: string | null;
            isFeatured: boolean;
            role: string | null;
            slug: string;
            /** Format: date */
            startedOn: string | null;
            /** @description 카드용 한 줄 설명(최대 60자) */
            summary: string;
            /** @description 목록(카드)에서는 고른 순서의 앞 3개까지, 상세에서는 전부 */
            techStacks: components["schemas"]["ProjectTechStackDto"][];
            /** @description 공개 프로젝트는 항상 썸네일이 있다 */
            thumbnailUrl: string;
            title: string;
            /** Format: date-time */
            updatedAt: string;
        };
        InternalProjectDto: {
            project: components["schemas"]["InternalProjectDetailDto"];
        };
        LoginAuditDto: {
            /** Format: date-time */
            createdAt: string;
            githubLogin: string | null;
            /**
             * @description BigInt ID는 문자열
             * @example 1
             */
            id: string;
            /** @enum {string} */
            result: "SUCCESS" | "DENIED" | "ERROR";
            userAgent: string | null;
        };
        MeDto: {
            avatarUrl: string | null;
            githubLogin: string;
            /** Format: uuid */
            id: string;
        };
        MediaDto: {
            /** Format: date-time */
            createdAt: string;
            /** @description 이미지만 */
            height: number | null;
            /** Format: uuid */
            id: string;
            /** @enum {string} */
            kind: "IMAGE" | "DOCUMENT";
            /** @example image/webp */
            mimeType: string;
            originalName: string;
            sizeBytes: number;
            /** @example /uploads/2026/11/0b3f.webp */
            url: string;
            /** @description 이미지만 */
            width: number | null;
        };
        MediaInUseErrorDto: {
            /** @example SERVICE_UNAVAILABLE */
            code: string;
            message: string;
            /** @example /api/health */
            path: string;
            /** @example 503 */
            statusCode: number;
            /** Format: date-time */
            timestamp: string;
            usages: components["schemas"]["MediaUsageDto"][];
        };
        MediaListItemDto: {
            /** Format: date-time */
            createdAt: string;
            /** @description 이미지만 */
            height: number | null;
            /** Format: uuid */
            id: string;
            /** @enum {string} */
            kind: "IMAGE" | "DOCUMENT";
            /** @example image/webp */
            mimeType: string;
            originalName: string;
            sizeBytes: number;
            /** @example /uploads/2026/11/0b3f.webp */
            url: string;
            /** @description 사용처 수 */
            usageCount: number;
            /** @description 이미지만 */
            width: number | null;
        };
        MediaListResponseDto: {
            items: components["schemas"]["MediaListItemDto"][];
            /** @example 1 */
            page: number;
            /** @example 20 */
            size: number;
            /** @example 0 */
            totalItems: number;
            /** @example 0 */
            totalPages: number;
        };
        MediaUsageDto: {
            /** @description 소유 대상 ID (글 ID, 작업본 ID 등) */
            ownerId: string;
            /** @enum {string} */
            ownerType: "post" | "post_draft" | "project" | "experience" | "profile";
        };
        MediaUsageItemDto: {
            /** @description 소유 대상 ID (글 ID, 작업본 ID 등) */
            ownerId: string;
            /** @enum {string} */
            ownerType: "post" | "post_draft" | "project" | "experience" | "profile";
            /** @description 글·작업본이 속한 글 ID */
            postId: number | null;
            /** @description 글·작업본·프로젝트는 제목, 경력은 회사 이름, 프로필·대상 없음은 null */
            title: string | null;
        };
        MediaUsageListResponseDto: {
            items: components["schemas"]["MediaUsageItemDto"][];
        };
        PostConflictErrorDto: {
            /** @example SERVICE_UNAVAILABLE */
            code: string;
            latest: components["schemas"]["AdminPostDetailDto"];
            message: string;
            /** @example /api/health */
            path: string;
            /** @example 503 */
            statusCode: number;
            /** Format: date-time */
            timestamp: string;
        };
        PostDetailDto: {
            category: components["schemas"]["CategoryRefDto"] | null;
            coverImageUrl: string | null;
            excerpt: string;
            isFeatured: boolean;
            /** @example 0 */
            likeCount: number;
            /**
             * Format: date-time
             * @description 발행 시각 (ISO 8601)
             */
            publishedAt: string;
            /** @example 5 */
            readingMinutes: number;
            seoDescription: string | null;
            seoTitle: string | null;
            /** @example hello-world */
            slug: string;
            tags: components["schemas"]["TagRefDto"][];
            /** @example 첫 번째 글 */
            title: string;
            /** Format: date-time */
            updatedAt: string;
            /** @example 0 */
            viewCount: number;
        };
        PostDetailResponseDto: {
            next: components["schemas"]["PostLinkDto"] | null;
            post: components["schemas"]["PostDetailDto"];
            prev: components["schemas"]["PostLinkDto"] | null;
            related: components["schemas"]["PostSummaryDto"][];
        };
        PostDraftDto: {
            /** @description 작업본을 만든 시점의 공개본 version */
            baseVersion: number;
            categoryId: number | null;
            contentMd: string;
            coverImageUrl: string | null;
            /**
             * Format: uuid
             * @description 작업본 ID. 폐기 후 재생성하면 달라진다
             */
            draftId: string;
            excerpt: string | null;
            seoDescription: string | null;
            seoTitle: string | null;
            tags: string[];
            title: string;
            /** Format: date-time */
            updatedAt: string;
            /** @description 작업본 자체의 낙관적 잠금 버전 */
            version: number;
        };
        PostLinkDto: {
            /** @example hello-world */
            slug: string;
            /** @example 첫 번째 글 */
            title: string;
        };
        PostListResponseDto: {
            items: components["schemas"]["PostSummaryDto"][];
            /** @example 1 */
            page: number;
            /** @example 9 */
            size: number;
            /** @example 0 */
            totalItems: number;
            /** @example 0 */
            totalPages: number;
        };
        PostSummaryDto: {
            category: components["schemas"]["CategoryRefDto"] | null;
            coverImageUrl: string | null;
            excerpt: string;
            /** @example 0 */
            likeCount: number;
            /**
             * Format: date-time
             * @description 발행 시각 (ISO 8601)
             */
            publishedAt: string;
            /** @example 5 */
            readingMinutes: number;
            /** @example hello-world */
            slug: string;
            /** @example 첫 번째 글 */
            title: string;
            /** @example 0 */
            viewCount: number;
        };
        ProfileDto: {
            avatarUrl: string | null;
            bio: string;
            /** @example dev@example.com */
            email: string;
            /** @description `**강조**`와 줄바꿈을 쓸 수 있다 */
            headline: string;
            intro: string;
            /** @example 홍길동 */
            name: string;
            resumeUrl: string | null;
            socialLinks: components["schemas"]["SocialLinkDto"][];
            /** @example Backend Developer */
            title: string;
        };
        ProjectDetailDto: {
            demoUrl: string | null;
            /**
             * Format: date
             * @description null이면 진행 중
             */
            endedOn: string | null;
            githubUrl: string | null;
            isFeatured: boolean;
            role: string | null;
            slug: string;
            /** Format: date */
            startedOn: string | null;
            /** @description 카드용 한 줄 설명(최대 60자) */
            summary: string;
            /** @description 목록(카드)에서는 고른 순서의 앞 3개까지, 상세에서는 전부 */
            techStacks: components["schemas"]["ProjectTechStackDto"][];
            /** @description 공개 프로젝트는 항상 썸네일이 있다 */
            thumbnailUrl: string;
            title: string;
            /** Format: date-time */
            updatedAt: string;
        };
        ProjectOrderOutdatedErrorDto: {
            /** @example SERVICE_UNAVAILABLE */
            code: string;
            items: components["schemas"]["AdminProjectListItemDto"][];
            message: string;
            /** @example /api/health */
            path: string;
            /** @example 503 */
            statusCode: number;
            /** Format: date-time */
            timestamp: string;
        };
        ProjectSummaryDto: {
            /**
             * Format: date
             * @description null이면 진행 중
             */
            endedOn: string | null;
            isFeatured: boolean;
            role: string | null;
            slug: string;
            /** Format: date */
            startedOn: string | null;
            /** @description 카드용 한 줄 설명(최대 60자) */
            summary: string;
            /** @description 목록(카드)에서는 고른 순서의 앞 3개까지, 상세에서는 전부 */
            techStacks: components["schemas"]["ProjectTechStackDto"][];
            /** @description 공개 프로젝트는 항상 썸네일이 있다 */
            thumbnailUrl: string;
            title: string;
        };
        ProjectTechStackDto: {
            iconKey: string;
            name: string;
            slug: string;
        };
        PublishDraftDto: {
            confirmedPostVersion?: number;
            /** Format: uuid */
            draftId: string;
            expectedVersion: number;
            force?: boolean;
        };
        PublishPostDto: {
            expectedVersion: number;
            /**
             * Format: date-time
             * @description 미래면 예약 발행, 없으면 지금
             */
            publishedAt?: string;
        };
        ReorderCategoriesDto: {
            /** @description 모든 카테고리 id를 원하는 순서로 한 번씩. 서버의 카테고리 집합과 다르면 409 CATEGORY_ORDER_OUTDATED */
            ids: number[];
        };
        ReorderIdsDto: {
            /** @description 모든 id를 원하는 순서로 한 번씩. 서버의 집합과 다르면 409 *_ORDER_OUTDATED */
            ids: number[];
        };
        RevalidateEventDto: {
            attempts: number;
            /** Format: date-time */
            createdAt: string;
            /**
             * @description BigInt ID는 문자열
             * @example 1
             */
            id: string;
            lastError: string | null;
            /** Format: date-time */
            nextAttemptAt: string;
            /** Format: date-time */
            processedAt: string | null;
            /** @example post.publish */
            reason: string;
            /** @enum {string} */
            status: "PENDING" | "DONE" | "FAILED";
            /**
             * @example [
             *       "posts",
             *       "post:my-slug"
             *     ]
             */
            tags: string[];
        };
        RevalidateEventListResponseDto: {
            items: components["schemas"]["RevalidateEventDto"][];
            /** @example 1 */
            page: number;
            /** @example 20 */
            size: number;
            /** @example 0 */
            totalItems: number;
            /** @example 0 */
            totalPages: number;
        };
        SaveDraftDto: {
            /** @description `null` = 비우기(PATCH) / 없음(생성·작업본) */
            categoryId?: number | null;
            /** @description Markdown 원문 */
            contentMd: string;
            /** @description `null` = 비우기(PATCH) / 없음(생성·작업본) */
            coverImageUrl?: string | null;
            /**
             * Format: uuid
             * @description 재저장: 작업본 ID
             */
            draftId?: string;
            /** @description `null` = 비우기(PATCH) / 없음(생성·작업본) */
            excerpt?: string | null;
            /** @description 최초 생성: 공개본 version */
            expectedPostVersion?: number;
            /** @description 재저장: 작업본 version */
            expectedVersion?: number;
            /** @description `null` = 비우기(PATCH) / 없음(생성·작업본) */
            seoDescription?: string | null;
            /** @description `null` = 비우기(PATCH) / 없음(생성·작업본) */
            seoTitle?: string | null;
            /** @description 태그 이름 배열 (없으면 새로 만든다) */
            tags: string[];
            title: string;
        };
        SecurityOverviewDto: {
            /** @description 최근 20건 */
            loginAudits: components["schemas"]["LoginAuditDto"][];
            sessions: components["schemas"]["SessionDto"][];
        };
        SessionDto: {
            /** Format: date-time */
            createdAt: string;
            /** @description 지금 요청에 쓰인 세션인지 */
            current: boolean;
            /** Format: date-time */
            expiresAt: string;
            /**
             * Format: uuid
             * @description refresh 토큰 ID
             */
            id: string;
        };
        SetFeaturedDto: {
            expectedVersion: number;
            isFeatured: boolean;
        };
        SiteMenuDto: {
            /** @description false면 공개 Navbar·Footer에서 숨긴다(페이지는 그대로 열린다) */
            isActive: boolean;
            /** @enum {string} */
            key: "HOME" | "BLOG" | "PROJECTS" | "ABOUT" | "CONTACT";
        };
        SiteSettingsDto: {
            /**
             * @description 공개 화면 테마. 설정이 없으면 SYSTEM
             * @enum {string}
             */
            publicTheme: "LIGHT" | "DARK" | "SYSTEM";
            /** @description Home 프로필 소개 섹션 표시. 설정이 없으면 false */
            showHomeProfile: boolean;
            /** @description Home 대표 프로젝트 섹션 표시. 설정이 없으면 false */
            showHomeProjects: boolean;
            /** @description Home 기술 로고 섹션 표시. 설정이 없으면 false */
            showHomeTechStacks: boolean;
        };
        SlugReservedErrorDto: {
            /** @example SERVICE_UNAVAILABLE */
            code: string;
            message: string;
            /** @example /api/health */
            path: string;
            /** @example 503 */
            statusCode: number;
            /**
             * @example [
             *       "my-post-2",
             *       "my-post-3"
             *     ]
             */
            suggestions: string[];
            /** Format: date-time */
            timestamp: string;
        };
        SocialLinkDto: {
            /** @enum {string} */
            type: "github" | "linkedin" | "x" | "youtube" | "website";
            /** @example https://github.com/example */
            url: string;
        };
        TagRefDto: {
            /** @example NestJS */
            name: string;
            /** @example nestjs */
            slug: string;
        };
        TagWithCountDto: {
            /** @example NestJS */
            name: string;
            /**
             * @description 발행된 글 수
             * @example 0
             */
            postCount: number;
            /** @example nestjs */
            slug: string;
        };
        TechStackDto: {
            /** @description Language / Framework / DB / Infra 같은 묶음 */
            category: string | null;
            /**
             * @description simple-icons slug
             * @example typescript
             */
            iconKey: string;
            /** @example TypeScript */
            name: string;
            /** @example typescript */
            slug: string;
        };
        TechStackOrderDto: {
            /** @description 모든 id를 원하는 순서로 한 번씩. 서버의 집합과 다르면 409 *_ORDER_OUTDATED */
            ids: number[];
            /** @enum {string} */
            scope?: "ABOUT" | "PROJECT";
        };
        TechStackOrderOutdatedErrorDto: {
            /** @example SERVICE_UNAVAILABLE */
            code: string;
            items: components["schemas"]["AdminTechStackDto"][];
            message: string;
            /** @example /api/health */
            path: string;
            /** @example 503 */
            statusCode: number;
            /** Format: date-time */
            timestamp: string;
        };
        UnpublishPostDto: {
            /** @description force 확인 시점에 본 공개본 version */
            confirmedPostVersion?: number;
            /** Format: uuid */
            draftId?: string;
            expectedDraftVersion?: number;
            expectedVersion: number;
            /** @description 작업본의 기준이 오래돼도 덮어쓴다는 확인 */
            force?: boolean;
            /** @description 작업본을 공개본에 합친 뒤 비공개할지 */
            mergeDraft?: boolean;
        };
        UpdateCategoryDto: {
            /** @description false면 카테고리와 그 글을 공개에서 숨긴다(확인 없이 반영) */
            isActive?: boolean;
            /**
             * @description 앞뒤 공백을 뺀 뒤 1~50자. 다른 카테고리와 정확히 같으면 409 CATEGORY_NAME_TAKEN
             * @example 백엔드
             */
            name?: string;
            /**
             * @description 다른 카테고리와 겹치면 409 CATEGORY_SLUG_TAKEN. 이전 slug는 예약하지 않는다
             * @example backend
             */
            slug?: string;
        };
        UpdateDraftPostDto: {
            /** @description `null` = 비우기(PATCH) / 없음(생성·작업본) */
            categoryId?: number | null;
            /** @description Markdown 원문 */
            contentMd?: string;
            /** @description `null` = 비우기(PATCH) / 없음(생성·작업본) */
            coverImageUrl?: string | null;
            /** @description `null` = 비우기(PATCH) / 없음(생성·작업본) */
            excerpt?: string | null;
            expectedVersion: number;
            isFeatured?: boolean;
            /** @description `null` = 비우기(PATCH) / 없음(생성·작업본) */
            seoDescription?: string | null;
            /** @description `null` = 비우기(PATCH) / 없음(생성·작업본) */
            seoTitle?: string | null;
            slug?: string;
            /** @description 태그 이름 배열 (없으면 새로 만든다) */
            tags?: string[];
            title?: string;
        };
        UpdateExperienceDto: {
            company?: string;
            description?: string;
            /** Format: date */
            endedOn?: string | null;
            logoUrl?: string | null;
            role?: string;
            /** Format: date */
            startedOn?: string;
        };
        UpdateProfileDto: {
            avatarUrl: string | null;
            bio: string;
            /** Format: email */
            email: string;
            /** @description `**강조**`와 줄바꿈을 쓸 수 있다 */
            headline: string;
            intro: string;
            name: string;
            resumeUrl: string | null;
            socialLinks: components["schemas"]["SocialLinkDto"][];
            title: string;
        };
        UpdateProjectDto: {
            contentMd?: string | null;
            demoUrl?: string | null;
            /** Format: date */
            endedOn?: string | null;
            githubUrl?: string | null;
            isFeatured?: boolean;
            isPublished?: boolean;
            role?: string | null;
            /** @description 다른 프로젝트와 겹치면 409 PROJECT_SLUG_TAKEN */
            slug?: string;
            /** Format: date */
            startedOn?: string | null;
            summary?: string;
            /** @description 프로젝트에 연결할 기술스택 id. 배열 순서 = 카드에 보이는 순서(앞 3개). 중복 불가 */
            techStackIds?: number[];
            /** @description 공개 중인 프로젝트를 null로 비우면 422 THUMBNAIL_REQUIRED */
            thumbnailUrl?: string | null;
            title?: string;
        };
        UpdateSiteMenuDto: {
            /** @description 필수 불리언. 문자열·숫자는 변환 없이 400 */
            isActive: boolean;
        };
        UpdateSiteSettingsDto: {
            /**
             * @description 대소문자까지 정확히 일치해야 하며 변환하지 않는다. 생략하면 바꾸지 않는다
             * @enum {string}
             */
            publicTheme?: "LIGHT" | "DARK" | "SYSTEM";
            /** @description Home 프로필 소개 섹션 표시. 불리언만 받고 변환하지 않는다 */
            showHomeProfile?: boolean;
            /** @description Home 대표 프로젝트 섹션 표시. 불리언만 받고 변환하지 않는다 */
            showHomeProjects?: boolean;
            /** @description Home 기술 로고 섹션 표시. 불리언만 받고 변환하지 않는다 */
            showHomeTechStacks?: boolean;
        };
        UpdateTechStackDto: {
            category?: string | null;
            iconKey?: string;
            name?: string;
            /** @description PROJECT 기술에 true를 보내면 400 VALIDATION_FAILED */
            showOnHome?: boolean;
            slug?: string;
        };
        UploadMediaDto: {
            /** Format: binary */
            file: string;
            /** @enum {string} */
            kind: "image" | "document";
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    AdminCategoriesController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminCategoryDto"][];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    AdminCategoriesController_create: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateCategoryDto"];
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminCategoryDto"];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CATEGORY_NAME_TAKEN · CATEGORY_SLUG_TAKEN */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    AdminCategoriesController_reorder: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReorderCategoriesDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminCategoryDto"][];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CATEGORY_ORDER_OUTDATED */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CategoryOrderOutdatedErrorDto"];
                };
            };
        };
    };
    AdminCategoriesController_remove: {
        parameters: {
            query?: {
                /** @description 이 카테고리를 쓰는 글이 있으면 필수(없으면 409 CATEGORY_HAS_POSTS) */
                postAction?: components["schemas"]["CategoryPostAction"];
                /** @description MOVE의 이동 대상 카테고리(필수, 삭제 대상과 달라야 한다). 다른 postAction에서는 보내지 않는다 */
                targetCategoryId?: number;
                /** @description DELETE_POSTS에서 필수: 화면이 보여 준 postCount. 실행 시점의 수와 다르면 409 CATEGORY_POSTS_CHANGED. 다른 postAction에서는 보내지 않는다 */
                expectedPostCount?: number;
            };
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CATEGORY_NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CATEGORY_HAS_POSTS · CATEGORY_POSTS_CHANGED */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CategoryPostCountsErrorDto"];
                };
            };
        };
    };
    AdminCategoriesController_update: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateCategoryDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminCategoryDto"];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CATEGORY_NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CATEGORY_NAME_TAKEN · CATEGORY_SLUG_TAKEN */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    AdminExperiencesController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminExperienceDto"][];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    AdminExperiencesController_create: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateExperienceDto"];
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminExperienceDto"];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    AdminExperiencesController_reorder: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReorderIdsDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminExperienceDto"][];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description EXPERIENCE_ORDER_OUTDATED */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExperienceOrderOutdatedErrorDto"];
                };
            };
        };
    };
    AdminExperiencesController_remove: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description EXPERIENCE_NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    AdminExperiencesController_update: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateExperienceDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminExperienceDto"];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description EXPERIENCE_NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    MediaController_list: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                kind?: "image" | "document";
                /** @description true면 사용처 0건만 */
                unused?: boolean;
                /** @description 원래 파일 이름 검색어 */
                q?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MediaListResponseDto"];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    MediaController_upload: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": components["schemas"]["UploadMediaDto"];
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MediaDto"];
                };
            };
            /** @description MEDIA_INVALID */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description MEDIA_TOO_LARGE */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description MEDIA_STORAGE_UNAVAILABLE */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    MediaController_remove: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description MEDIA_NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description MEDIA_IN_USE */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MediaInUseErrorDto"];
                };
            };
        };
    };
    MediaController_listUsages: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MediaUsageListResponseDto"];
                };
            };
            /** @description 경로 id 검증 실패 (VALIDATION_FAILED) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description MEDIA_NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    AdminPostsController_list: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                status?: "all" | "published" | "draft" | "scheduled" | "editing";
                /** @description 제목 검색어 */
                q?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminPostListResponseDto"];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    AdminPostsController_create: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreatePostDto"];
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminPostDetailDto"];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description SLUG_RESERVED */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SlugReservedErrorDto"];
                };
            };
        };
    };
    AdminPostsController_detail: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminPostDetailDto"];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description POST_NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    AdminPostsController_remove: {
        parameters: {
            query: {
                expectedVersion: number;
            };
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description POST_NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description VERSION_CONFLICT */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PostConflictErrorDto"];
                };
            };
        };
    };
    AdminPostsController_update: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateDraftPostDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminPostDetailDto"];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description POST_NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description VERSION_CONFLICT · POST_PUBLISHED_USE_DRAFT · SLUG_RESERVED */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PostConflictErrorDto"] | components["schemas"]["SlugReservedErrorDto"];
                };
            };
        };
    };
    AdminPostsController_saveDraft: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SaveDraftDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminPostDetailDto"];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description POST_NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description DRAFT_EXISTS · POST_CHANGED · DRAFT_REPLACED · VERSION_CONFLICT · POST_NOT_PUBLISHED */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PostConflictErrorDto"];
                };
            };
        };
    };
    AdminPostsController_discardDraft: {
        parameters: {
            query: {
                draftId: string;
                expectedVersion: number;
            };
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminPostDetailDto"];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description POST_NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description DRAFT_REPLACED · VERSION_CONFLICT */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PostConflictErrorDto"];
                };
            };
        };
    };
    AdminPostsController_publishDraft: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PublishDraftDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminPostDetailDto"];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description POST_NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description DRAFT_REPLACED · VERSION_CONFLICT · DRAFT_BASE_OUTDATED */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PostConflictErrorDto"];
                };
            };
        };
    };
    AdminPostsController_setFeatured: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SetFeaturedDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminPostDetailDto"];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description POST_NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description VERSION_CONFLICT · POST_NOT_PUBLISHED */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PostConflictErrorDto"];
                };
            };
        };
    };
    AdminPostsController_publish: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PublishPostDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminPostDetailDto"];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description POST_NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description VERSION_CONFLICT · POST_ALREADY_PUBLISHED */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PostConflictErrorDto"];
                };
            };
        };
    };
    AdminPostsController_changeSchedule: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ChangeScheduleDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminPostDetailDto"];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description POST_NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description VERSION_CONFLICT · POST_NOT_SCHEDULED */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PostConflictErrorDto"];
                };
            };
        };
    };
    AdminPostsController_changeSlug: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ChangeSlugDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminPostDetailDto"];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description POST_NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description VERSION_CONFLICT · SLUG_RESERVED · POST_NOT_PUBLISHED */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PostConflictErrorDto"] | components["schemas"]["SlugReservedErrorDto"];
                };
            };
        };
    };
    AdminPostsController_unpublish: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UnpublishPostDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminPostDetailDto"];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description POST_NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description VERSION_CONFLICT · DRAFT_EXISTS · DRAFT_REPLACED · DRAFT_BASE_OUTDATED · POST_NOT_PUBLISHED */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PostConflictErrorDto"];
                };
            };
        };
    };
    AdminProfileController_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminProfileDto"];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description PROFILE_NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    AdminProfileController_replace: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateProfileDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminProfileDto"];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    AdminProjectsController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminProjectListItemDto"][];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    AdminProjectsController_create: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateProjectDto"];
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminProjectDto"];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description PROJECT_SLUG_TAKEN */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description THUMBNAIL_REQUIRED */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    AdminProjectsController_reorder: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReorderIdsDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminProjectListItemDto"][];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description PROJECT_ORDER_OUTDATED */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProjectOrderOutdatedErrorDto"];
                };
            };
        };
    };
    AdminProjectsController_detail: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminProjectDto"];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description PROJECT_NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    AdminProjectsController_remove: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description PROJECT_NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    AdminProjectsController_update: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateProjectDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminProjectDto"];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description PROJECT_NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description PROJECT_SLUG_TAKEN */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description THUMBNAIL_REQUIRED */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    RevalidateController_revalidateAll: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    RevalidateController_listEvents: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                status?: "PENDING" | "DONE" | "FAILED";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RevalidateEventListResponseDto"];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    RevalidateController_retry: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description EVENT_NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    SecurityController_overview: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SecurityOverviewDto"];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    SecurityController_revokeSession: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path: {
                id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description SESSION_NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    AdminSiteMenusController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SiteMenuDto"][];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    AdminSiteMenusController_update: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path: {
                key: "HOME" | "BLOG" | "PROJECTS" | "ABOUT" | "CONTACT";
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateSiteMenuDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SiteMenuDto"];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description SITE_MENU_NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    AdminSiteSettingsController_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SiteSettingsDto"];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    AdminSiteSettingsController_update: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateSiteSettingsDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SiteSettingsDto"];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    AdminTechStacksController_list: {
        parameters: {
            query?: {
                scope?: "ABOUT" | "PROJECT";
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminTechStackDto"][];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    AdminTechStacksController_create: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateTechStackDto"];
            };
        };
        responses: {
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminTechStackDto"];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description TECH_STACK_NAME_TAKEN · TECH_STACK_SLUG_TAKEN */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    AdminTechStacksController_reorder: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TechStackOrderDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminTechStackDto"][];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description TECH_STACK_ORDER_OUTDATED */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TechStackOrderOutdatedErrorDto"];
                };
            };
        };
    };
    AdminTechStacksController_remove: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description TECH_STACK_NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    AdminTechStacksController_update: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path: {
                id: number;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateTechStackDto"];
            };
        };
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["AdminTechStackDto"];
                };
            };
            /** @description VALIDATION_FAILED */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description TECH_STACK_NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description TECH_STACK_NAME_TAKEN · TECH_STACK_SLUG_TAKEN */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    AuthController_startGithubLogin: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description GitHub authorize로 redirect */
            302: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description TOO_MANY_REQUESTS */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    AuthController_handleGithubCallback: {
        parameters: {
            query: {
                code: string;
                state: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description /admin 으로 redirect. 실패하면 /admin/login?error=not_allowed 또는 ?error=failed */
            302: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description TOO_MANY_REQUESTS */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    AuthController_logout: {
        parameters: {
            query?: {
                /** @description true면 모든 기기에서 로그아웃(tokenVersion 증가) */
                all?: boolean;
            };
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    AuthController_me: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["MeDto"];
                };
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    AuthController_refresh: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 새 쿠키 발급 */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description UNAUTHORIZED */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description REFRESH_IN_PROGRESS */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    CategoriesController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CategoryWithCountDto"][];
                };
            };
        };
    };
    PortfolioController_experiences: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ExperienceDto"][];
                };
            };
        };
    };
    HealthController_check: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description DB 연결 정상 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HealthResponseDto"];
                };
            };
            /** @description DB 연결 실패 */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    HealthController_live: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 프로세스가 요청을 받을 수 있음 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HealthLiveResponseDto"];
                };
            };
        };
    };
    PostsController_list: {
        parameters: {
            query?: {
                page?: number;
                size?: number;
                /** @description 카테고리 slug */
                category?: string;
                /** @description 태그 slug */
                tag?: string;
                /** @description 추천 글만 */
                featured?: boolean;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PostListResponseDto"];
                };
            };
            /** @description 쿼리 검증 실패 (VALIDATION_FAILED) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    PostsController_detail: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 글 slug */
                slug: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PostDetailResponseDto"];
                };
            };
            /** @description 이전 slug로 요청함. Location 헤더가 새 경로를 가리킨다 */
            301: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description 글 없음 (POST_NOT_FOUND) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    PostViewsController_record: {
        parameters: {
            query?: never;
            header: {
                /** @description CSRF 방어용 고정 헤더. 값은 jblog. 없으면 403 CSRF_REQUIRED */
                "X-Requested-With": "jblog";
            };
            path: {
                /** @description 글의 현재 slug */
                slug: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 처리됨 (센 것인지는 알려 주지 않는다) */
            204: {
                headers: {
                    [name: string]: unknown;
                };
                content?: never;
            };
            /** @description CSRF_REQUIRED */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 공개된 글이 없음 (POST_NOT_FOUND) 또는 기능이 꺼져 있음 */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 1분에 30회 초과 (TOO_MANY_REQUESTS) */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    PortfolioController_profile: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProfileDto"];
                };
            };
            /** @description PROFILE_NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    PortfolioController_projects: {
        parameters: {
            query?: {
                /** @description "true"면 Home 노출(Featured) 프로젝트만. 그 밖의 값은 필터 없음 */
                featured?: string;
                /** @description 기술스택 slug. 이 기술을 쓰는 프로젝트만. 형식에 맞지 않거나 없는 slug면 빈 배열 */
                tech?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProjectSummaryDto"][];
                };
            };
        };
    };
    PortfolioController_project: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                slug: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ProjectDetailDto"];
                };
            };
            /** @description PROJECT_NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    SearchController_search: {
        parameters: {
            query: {
                page?: number;
                size?: number;
                /** @description 검색어 (2자 이상) */
                q: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PostListResponseDto"];
                };
            };
            /** @description 쿼리 검증 실패 (VALIDATION_FAILED) */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    SiteMenusController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SiteMenuDto"][];
                };
            };
        };
    };
    SiteSettingsController_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SiteSettingsDto"];
                };
            };
        };
    };
    TagsController_list: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TagWithCountDto"][];
                };
            };
        };
    };
    PortfolioController_techStacks: {
        parameters: {
            query?: {
                /** @description "true"면 홈의 EXPERIENCE WITH에 노출하는 기술만. 그 밖의 값은 필터 없음 */
                home?: string;
                /** @description "PROJECT"면 프로젝트용 기술 목록. 그 밖의 값·생략은 About 목록(400을 내지 않는다) */
                scope?: string;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TechStackDto"][];
                };
            };
        };
    };
    InternalPostsController_detail: {
        parameters: {
            query?: never;
            header: {
                /** @description 내부 API 키 */
                "X-Internal-Key": string;
            };
            path: {
                /** @description 글 slug (이전 slug면 redirectTo 응답) */
                slug: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InternalPostResponseDto"] | components["schemas"]["InternalPostRedirectDto"];
                };
            };
            /** @description 키 없음·불일치 (UNAUTHORIZED) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description 글 없음 (POST_NOT_FOUND) */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    InternalProjectsController_detail: {
        parameters: {
            query?: never;
            header: {
                /** @description 내부 API 키 */
                "X-Internal-Key": string;
            };
            path: {
                slug: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["InternalProjectDto"];
                };
            };
            /** @description 키 없음·불일치 (UNAUTHORIZED) */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description PROJECT_NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
    UploadsController_download: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                /** @description 예: 2026/12/{uuid}.webp, docs/{uuid}.pdf */
                key: unknown;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 파일 본문(webp·gif·pdf) */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/octet-stream": string;
                };
            };
            /** @description MEDIA_NOT_FOUND */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
            /** @description MEDIA_STORAGE_UNAVAILABLE */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponseDto"];
                };
            };
        };
    };
}
