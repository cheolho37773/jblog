import { AUTO_EXCERPT_LENGTH, buildAutoExcerpt } from './excerpt';

// Issue #60 회귀(M3-05 규약 8-②): 자동 요약이 Markdown 파서 기준으로 코드 블록을 걷어낸다.
// 기존 동작은 excerpt.spec.ts 가 계속 확인한다.
describe('buildAutoExcerpt 코드 블록 (Markdown 파서 기준)', () => {
  it('들여쓴 펜스(공백 1~3칸)도 코드 블록으로 제외한다', () => {
    const md = '앞 문장\n\n  ```ts\nconst code = 1;\n  ```\n\n뒤 문장';
    expect(buildAutoExcerpt(md)).toBe('앞 문장 뒤 문장');
  });

  it('공백 3칸 들여쓴 물결표 펜스도 제외한다', () => {
    const md = '앞 문장\n\n   ~~~\nsecret code\n   ~~~\n\n뒤 문장';
    expect(buildAutoExcerpt(md)).toBe('앞 문장 뒤 문장');
  });

  it('목록 안에 들여쓴 펜스도 제외한다', () => {
    const md = '- 항목\n\n    ```js\n    hidden();\n    ```\n\n뒤 문장';
    const result = buildAutoExcerpt(md);
    expect(result).toContain('항목');
    expect(result).toContain('뒤 문장');
    expect(result).not.toContain('hidden');
  });

  it('백틱 4개 펜스 안의 백틱 3개 펜스는 코드 내용이므로 닫는 펜스가 아니다', () => {
    const md = '앞 문장\n\n````md\n```js\ninner();\n```\nstill code\n````\n\n뒤 문장';
    expect(buildAutoExcerpt(md)).toBe('앞 문장 뒤 문장');
  });

  it('물결표 펜스 안의 백틱 펜스는 코드 내용이다', () => {
    const md = '앞 문장\n\n~~~\n```\ninner();\n```\nstill code\n~~~\n\n뒤 문장';
    expect(buildAutoExcerpt(md)).toBe('앞 문장 뒤 문장');
  });

  it('백틱 펜스 안의 물결표 펜스는 코드 내용이다', () => {
    const md = '앞 문장\n\n```\n~~~\ninner();\n~~~\nstill code\n```\n\n뒤 문장';
    expect(buildAutoExcerpt(md)).toBe('앞 문장 뒤 문장');
  });

  it('여는 펜스보다 긴 닫는 펜스도 블록을 닫는다', () => {
    const md = '앞 문장\n\n```\ncode\n`````\n\n뒤 문장';
    expect(buildAutoExcerpt(md)).toBe('앞 문장 뒤 문장');
  });

  it('닫는 펜스가 없으면 문서 끝까지 코드 블록이다 (CommonMark)', () => {
    const md = '앞 문장\n\n```\nnever closed\nmore code';
    expect(buildAutoExcerpt(md)).toBe('앞 문장');
  });

  it('코드 블록 안의 헤딩·목록 기호 같은 Markdown 문법은 요약에 새지 않는다', () => {
    const md = '```md\n# not heading\n- not list\n```\n\n실제 본문';
    expect(buildAutoExcerpt(md)).toBe('실제 본문');
  });

  it('여러 코드 블록이 있어도 사이의 본문은 남긴다', () => {
    const md = '가\n\n```\na\n```\n\n나\n\n~~~\nb\n~~~\n\n다';
    expect(buildAutoExcerpt(md)).toBe('가 나 다');
  });

  it('결과는 여전히 공백 하나로 정리하고 160자로 자른다', () => {
    const md = `${'가'.repeat(AUTO_EXCERPT_LENGTH + 40)}\n\n  \`\`\`\ncode\n  \`\`\``;
    expect(buildAutoExcerpt(md)).toBe('가'.repeat(AUTO_EXCERPT_LENGTH));
  });
});
