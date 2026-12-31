type RawValue = string | string[] | undefined;

export type ProjectQuery = { tech?: string };

const PROJECTS_PATH = '/projects';

/** `/projects` 쿼리를 정규화한다. 같은 키가 여러 번 오면 첫 값만 쓰고, 빈 문자열은 값이 없는 것으로 본다. */
export function parseProjectQuery(raw: { tech?: RawValue }): ProjectQuery {
  const tech = Array.isArray(raw.tech) ? raw.tech[0] : raw.tech;
  return tech ? { tech } : {};
}

/** 목록 canonical 경로. 기술 필터가 있으면 그 필터까지 포함한다. */
export function projectsCanonicalPath({ tech }: ProjectQuery): string {
  if (!tech) return PROJECTS_PATH;
  return `${PROJECTS_PATH}?tech=${encodeURIComponent(tech)}`;
}
