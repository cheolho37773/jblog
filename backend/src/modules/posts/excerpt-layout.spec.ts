import { buildAutoExcerpt } from './excerpt';

// M3-11b ① 선작성 (지시서 동작 규약 9): 자동 요약은 이미지 배치 표시와 갤러리 표시 줄을 글자로 세지 않는다.
// - 배치 표시: 이미지 토큰 바로 뒤 글자로 시작하는 `{키=값 …}`(규약 1 모양). 값이 허용 목록 밖이어도 모양이 맞으면 뺀다.
// - 갤러리 표시: 한 줄 전체가 `:::gallery` 또는 `:::`인 줄. 갤러리가 성립하는지와 무관하게 뺀다.
// - 그 밖의 글자(이미지와 상관없는 {…}, 줄 중간의 :::)는 지금처럼 센다.

const IMAGE = '![설명](/uploads/a.webp)';

describe('자동 요약: 이미지 배치 표시 {…}', () => {
  it('이미지 바로 뒤 배치 표시는 요약에 들어가지 않는다', () => {
    expect(buildAutoExcerpt(`앞 문장 ${IMAGE}{width=50% align=left} 뒤 문장`)).toBe(
      '앞 문장 뒤 문장',
    );
  });

  it('캡션 이미지 뒤 배치 표시도 뺀다', () => {
    expect(buildAutoExcerpt(`앞 문장 ![설명](/uploads/a.webp "캡션"){width=25%} 뒤 문장`)).toBe(
      '앞 문장 뒤 문장',
    );
  });

  it('배치 표시만 있는 이미지 문단은 요약에 아무 글자도 보태지 않는다', () => {
    expect(buildAutoExcerpt(`${IMAGE}{width=50%}\n\n본문 시작`)).toBe('본문 시작');
  });

  it('값이 허용 목록 밖이어도 모양이 규약 1과 같으면 뺀다', () => {
    expect(buildAutoExcerpt(`${IMAGE}{width=40% float=left} 뒤 문장`)).toBe('뒤 문장');
  });

  it('링크로 감싼 이미지의 배치 표시도 뺀다', () => {
    expect(buildAutoExcerpt(`[${IMAGE}{width=50%}](https://example.com) 뒤 문장`)).toBe('뒤 문장');
  });

  it.each([['{}'], ['{ }'], ['{width}'], ['{width=}'], ['{Width=50%}']])(
    '이미지 뒤라도 규약 1 모양이 아닌 %s 는 글자로 센다',
    (literal) => {
      expect(buildAutoExcerpt(`앞 ${IMAGE}${literal} 뒤`)).toBe(`앞 ${literal} 뒤`);
    },
  );

  it('이미지 뒤에 공백이 있으면 배치 표시가 아니라 글자로 센다', () => {
    expect(buildAutoExcerpt(`앞 ${IMAGE} {width=50%} 뒤`)).toBe('앞 {width=50%} 뒤');
  });

  it('이미지와 상관없는 {…} 글은 지금처럼 센다', () => {
    expect(buildAutoExcerpt('설정은 {width=50%} 처럼 씁니다')).toBe(
      '설정은 {width=50%} 처럼 씁니다',
    );
  });
});

describe('자동 요약: 갤러리 표시 줄', () => {
  it('성립하는 갤러리의 :::gallery · ::: 줄은 요약에 들어가지 않는다', () => {
    const md = `앞 문장\n\n:::gallery\n${IMAGE}\n![둘](/uploads/b.webp)\n:::\n\n뒤 문장`;

    expect(buildAutoExcerpt(md)).toBe('앞 문장 뒤 문장');
  });

  it('앞뒤 공백이 있는 표시 줄도 뺀다', () => {
    const md = `앞 문장\n\n  :::gallery  \n${IMAGE}\n![둘](/uploads/b.webp)\n  :::  \n\n뒤 문장`;

    expect(buildAutoExcerpt(md)).toBe('앞 문장 뒤 문장');
  });

  it('갤러리 안 이미지 뒤 배치 표시도 뺀다', () => {
    const md = `:::gallery\n${IMAGE}{width=25%}\n![둘](/uploads/b.webp){align=left}\n:::\n\n본문`;

    expect(buildAutoExcerpt(md)).toBe('본문');
  });

  it('닫는 :::가 없어 갤러리가 성립하지 않아도 표시 줄은 뺀다', () => {
    expect(buildAutoExcerpt(`:::gallery\n${IMAGE}\n\n본문`)).toBe('본문');
  });

  it('이미지가 1장이어서 성립하지 않아도 표시 줄은 뺀다', () => {
    expect(buildAutoExcerpt(`:::gallery\n${IMAGE}\n:::\n\n본문`)).toBe('본문');
  });

  it('갤러리 사이에 섞인 글자는 표시 줄이 아니므로 지금처럼 센다', () => {
    expect(buildAutoExcerpt(`:::gallery\n사이 글자\n${IMAGE}\n:::`)).toBe('사이 글자');
  });

  it('한 줄 전체가 아닌 :::gallery 설명 줄은 글자로 센다', () => {
    expect(buildAutoExcerpt(':::gallery 설명\n본문')).toBe(':::gallery 설명 본문');
  });

  it('줄 중간의 :::는 글자로 센다', () => {
    expect(buildAutoExcerpt('값 a ::: 값 b')).toBe('값 a ::: 값 b');
  });

  it('코드 블록 안의 갤러리·배치 표시는 코드 블록 규칙(통째로 제외)을 따른다', () => {
    const md = `앞 문장\n\n\`\`\`md\n:::gallery\n${IMAGE}{width=50%}\n:::\n\`\`\`\n\n뒤 문장`;

    expect(buildAutoExcerpt(md)).toBe('앞 문장 뒤 문장');
  });
});

// Codex r1 재현 (오케스트레이터 판정 4·6): 이스케이프한 중괄호와 탭 구분자.
describe('Codex r1 재현: 자동 요약의 이스케이프 `\\{`와 탭 구분 표시', () => {
  it('탭으로 구분한 배치 표시도 요약에서 뺀다(판정 6)', () => {
    expect(buildAutoExcerpt(`앞 ${IMAGE}{width=50%\talign=left} 뒤`)).toBe('앞 뒤');
  });

  it('탭만 구분자로 쓴 표시를 이미지 문단에서 뺀다(판정 6)', () => {
    expect(buildAutoExcerpt(`${IMAGE}{width=50%\talign=left}\n\n본문`)).toBe('본문');
  });

  it('이스케이프한 \\{ 는 배치 표시가 아니므로 글자로 센다(판정 4)', () => {
    expect(buildAutoExcerpt(`앞 ${IMAGE}\\{width=50%} 뒤`)).toContain('{width=50%}');
  });

  it('괄호가 든 주소 이미지 뒤 배치 표시도 요약에서 뺀다(판정 1·5)', () => {
    expect(buildAutoExcerpt('앞 ![a](/a(b).png){width=50%} 뒤')).toBe('앞 뒤');
  });

  it('캡션 안 )가 든 이미지 뒤 배치 표시도 요약에서 뺀다(판정 1·5)', () => {
    expect(buildAutoExcerpt('앞 ![a](/a.png "caption )"){width=50%} 뒤')).toBe('앞 뒤');
  });

  it('<…> 주소 이미지 뒤 배치 표시도 요약에서 뺀다(판정 1·5)', () => {
    expect(buildAutoExcerpt('앞 ![a](</a b).png>){width=50%} 뒤')).toBe('앞 뒤');
  });
});

// Codex r1 수정 검증: 여러 줄 alt 이미지와 인라인 코드 속 표시 글자.
describe('Codex r1 검증: 자동 요약의 여러 줄 alt와 인라인 코드', () => {
  // 구현 결함 재현: 현재 `앞 {width=50%} 뒤`가 나온다. 수정되면 it.failing을 it으로 바꾼다.
  it('alt가 여러 줄에 걸친 이미지 뒤 배치 표시도 요약에서 뺀다', () => {
    expect(buildAutoExcerpt('앞 ![첫 줄\n둘째 줄](/uploads/a.webp){width=50%} 뒤')).toBe('앞 뒤');
  });

  // 구현 결함 재현: 현재 `예시 ![a](x) 끝`(코드 안 표시가 지워짐). 수정되면 it.failing을 it으로 바꾼다.
  it('인라인 코드 안에 쓴 배치 표시 글자는 요약에서 지우지 않는다', () => {
    expect(buildAutoExcerpt('예시 `![a](x){width=50%}` 끝')).toContain('![a](x){width=50%}');
  });

  it('인라인 코드 안의 :::gallery 글자는 요약에서 지우지 않는다', () => {
    expect(buildAutoExcerpt('예시 `:::gallery` 끝')).toContain(':::gallery');
  });
});

// Codex r2 재현 (오케스트레이터 판정 1): 원문을 고쳐 다시 파싱하지 않고 원래 파싱 결과에서 표시만 뺀다.
// 현재 구현은 표시 줄을 빈 줄로 바꾼 뒤 재파싱해 문단·코드 구조가 바뀐다. 수정되면 it.failing을 it으로 바꾼다.
describe('Codex r2 재현: 자동 요약은 문단·코드 구조를 바꾸지 않는다', () => {
  it('문단 연속 줄이 들여쓰기여도 표시 줄 뒤 글자는 요약에 남는다', () => {
    expect(buildAutoExcerpt('앞\n:::gallery\n    보존할 문장')).toContain('보존할 문장');
  });

  it('여러 줄 인라인 코드 안의 ::: 줄은 지우지 않는다', () => {
    expect(buildAutoExcerpt('예시 `a\n:::\nb` 끝')).toContain(':::');
  });

  it('여러 줄 인라인 코드 안의 :::gallery 줄은 지우지 않는다', () => {
    expect(buildAutoExcerpt('예시 `a\n:::gallery\nb` 끝')).toContain(':::gallery');
  });
});

// Codex r2 재현 (판정 1·4): 이스케이프한 갤러리 표시 줄은 글자다.
describe('Codex r2 재현: 자동 요약의 이스케이프한 갤러리 표시 줄', () => {
  it('끝 줄을 \\::: 로 쓰면 그 줄은 글자로 센다(회귀 보호: 토큰 기준 수정 뒤에도 유지)', () => {
    expect(buildAutoExcerpt(`:::gallery\n${IMAGE}\n![둘](/uploads/b.webp)\n\\:::`)).toContain(
      ':::',
    );
  });

  it('시작 줄을 \\:::gallery 로 쓰면 그 줄은 글자로 센다(회귀 보호)', () => {
    expect(buildAutoExcerpt(`\\:::gallery\n${IMAGE}\n![둘](/uploads/b.webp)\n:::`)).toContain(
      ':::gallery',
    );
  });
});

// Codex r2 재현 (판정 1): 여러 줄 캡션 이미지.
describe('Codex r2 재현: 자동 요약의 여러 줄 캡션 이미지', () => {
  it('주소와 캡션 사이가 줄바꿈이고 캡션에 )가 있어도 뒤 배치 표시를 뺀다', () => {
    expect(buildAutoExcerpt('앞 ![a](x\n"caption )"){width=50%} 뒤')).toBe('앞 뒤');
  });
});

// Codex r3 재현 (오케스트레이터 판정 1): 값에 \·&·* 가 있으면 배치 표시가 아니라 글자다.
// 이전(r2 판정 3) 기대인 "표시만 지움"은 이 규칙으로 대체됐다.
describe('Codex r3 재현: 자동 요약의 엄격한 표시 문법', () => {
  it.each([
    ['이스케이프한 \\%', '{width=50\\% align=left}', '{width=50% align=left}'],
    ['서식 기호 *', '{width=50% foo=*bar*}', '{width=50% foo=bar}'],
  ])('값에 %s 가 있으면 배치 표시가 아니므로 글자로 센다', (_name, marker, shown) => {
    expect(buildAutoExcerpt(`앞 ${IMAGE}${marker} 뒤`)).toBe(`앞 ${shown} 뒤`);
  });

  it.each([
    ['&', '{width=50% foo=a&b}'],
    ['값 안의 =', '{width=50%=garbage}'],
  ])('값에 %s 가 있으면 배치 표시가 아니므로 글자 그대로 센다', (_name, marker) => {
    expect(buildAutoExcerpt(`앞 ${IMAGE}${marker} 뒤`)).toBe(`앞 ${marker} 뒤`);
  });

  it('문법에 맞는 중복 키 표시는 값과 무관하게 뺀다', () => {
    expect(buildAutoExcerpt(`앞 ${IMAGE}{width=50% width=40%} 뒤`)).toBe('앞 뒤');
  });

  it('원문 줄이 :::gallery 가 아니라 :::gallery&#10; 이면 갤러리 표시 줄이 아니라 글자다', () => {
    const md = `:::gallery&#10;${IMAGE}\n![둘](/uploads/b.webp)\n:::`;

    expect(buildAutoExcerpt(md)).toContain(':::gallery');
  });
});

// Codex r5 재현 (오케스트레이터 판정 1): 줄 끝 백슬래시 줄은 표시 줄이 아니라 글자다. 수정되면 it.failing을 it으로 바꾼다.
describe('Codex r5 재현: 자동 요약의 줄 끝 백슬래시 갤러리 표시 줄', () => {
  it(':::gallery\\ 줄은 글자로 남는다', () => {
    const md = `:::gallery\\\n${IMAGE}\n![둘](/uploads/b.webp)\n:::`;

    expect(buildAutoExcerpt(md)).toContain(':::gallery');
  });

  it('줄 끝 공백 두 칸이 있는 :::gallery 줄은 표시 줄로 뺀다(회귀 보호)', () => {
    expect(buildAutoExcerpt(`:::gallery  \n${IMAGE}\n![둘](/uploads/b.webp)\n:::\n\n본문`)).toBe(
      '본문',
    );
  });
});

// Codex r5 회귀 보호: 백슬래시 줄바꿈 줄 판정은 인라인 코드·여러 줄 alt·들여쓴 연속 줄에서도 어긋나지 않는다.
describe('Codex r5 회귀: 자동 요약의 백슬래시 줄바꿈 갤러리 표시 줄', () => {
  it.each([
    [
      '코드 안·밖 모두 :::gallery\\ 줄은 글자',
      '앞 `a\n:::gallery\\\nb` 중\n:::gallery\\\n끝',
      '앞 a :::gallery\\ b 중 :::gallery 끝',
    ],
    [
      '공백 두 칸 줄은 코드 밖에서만 표시 줄',
      '앞 `a\n:::gallery  \nb` 중\n:::gallery  \n끝',
      '앞 a :::gallery b 중 끝',
    ],
    [
      '여러 줄 alt 이미지 뒤 :::gallery\\ 줄',
      '앞 ![첫\n둘](/a.png)\n:::gallery\\\n끝',
      '앞 :::gallery 끝',
    ],
    ['들여쓴 연속 줄', '앞\n:::gallery\\\n   뒤', '앞 :::gallery 뒤'],
  ])('%s', (_name, md, expected) => {
    expect(buildAutoExcerpt(md)).toBe(expected);
  });
});
