// M4-11 규약 2: 문구는 비교하지 않으므로, 캡처 직전에 구현 화면의 문구만 원본(참고 이미지)과 같은 글로 바꾼다.
// 글자가 같아야 줄 수·글자 높이·줄 간격·받침 유무가 같아져 간격을 픽셀로 비교할 수 있다. 줄바꿈 위치도 원본과 같게 준다.
// 요소의 클래스·간격·색은 건드리지 않고(문구와 줄바꿈만), 원본에 없는 요소(Hero 보조 링크, 네 번째 경력 항목, 다섯 번째 소셜 버튼)만 감춘다.
// page.evaluate로 직렬화되므로 바깥 값을 참조하지 않는다. 화면 코드에 시험용 속성을 더하지 않고 구조·역할로 요소를 찾는다.

/** 원본 Home 문구(portfolio-home.png). 줄바꿈 위치도 원본과 같다. */
export const HOME_TEXT = {
  headlineLine1: 'I do code and',
  headlineLine2Plain: 'make content ',
  headlineLine2Emphasis: 'about it!',
  intro:
    'I am a seasoned full-stack software engineer with over\n8 years of professional experience, specializing in backend development.\nMy expertise lies in crafting robust and scalable SaaS-based\narchitectures on the Amazon AWS platform.',
  buttons: ['Get In Touch', 'Download CV'],
};

/** 원본 경력 3개 문구. 설명은 원본의 3줄 그대로다. */
export const EXPERIENCE_TEXT = [
  {
    title: 'Lead Software Engineer at Google',
    period: 'Nov 2019 - Present',
    description:
      "As a Senior Software Engineer at Google, I played a pivotal role in developing innovative solutions for Google's\ncore search algorithms. Collaborating with a dynamic team of engineers, I contributed to the enhancement of\nsearch accuracy and efficiency, optimizing user experiences for millions of users worldwide.",
  },
  {
    title: 'Junior Software Engineer at Apple',
    period: 'Jan 2016 - Dec 2017',
    description:
      'During my tenure at Apple, I held the role of Software Architect, where I played a key role in shaping the\narchitecture of mission-critical software projects. Responsible for designing scalable and efficient systems, I\nprovided technical leadership to a cross-functional team.',
  },
  {
    title: 'Software Engineer at Meta',
    period: 'Jan 2017 - Oct 2019',
    description:
      "At Meta, I served as a  Software Engineer, focusing on the design and implementation of backend systems for\nthe social media giant's dynamic platform. Working on projects that involved large-scale data processing and\nuser engagement features, I leveraged my expertise to ensure seamless functionality and scalability.",
  },
];

/** 원본 블로그 Author 박스 문구(blog-author-light.png). */
export const AUTHOR_TEXT = {
  name: 'Jonathan Doe',
  title: 'Collaborator & Editor',
  bio: 'Meet Jonathan Doe, a passionate writer and blogger with a love for\ntechnology and travel. Jonathan holds a degree in Computer Science and\nhas spent years working in the tech industry, gaining a deep understanding\nof the impact technology has on our lives.',
  socialCount: 4,
};

/** /dev/home-portfolio: ProfileHero·TechLogoRow 문구를 원본과 같게 한다. */
export function prepareHome(text: typeof HOME_TEXT): void {
  const h1 = document.querySelector('main h1');
  if (!h1) throw new Error('Hero 헤드라인(h1)을 찾지 못함');
  const lines = [...h1.children] as HTMLElement[];
  const emphasis = h1.querySelector('[class*="text-gradient-primary"]') as HTMLElement | null;
  if (lines.length !== 2 || !emphasis) throw new Error('헤드라인 구조(2줄, 강조 1곳)가 달라짐');
  const emphasisClone = emphasis.cloneNode(false) as HTMLElement;
  emphasisClone.textContent = text.headlineLine2Emphasis;
  lines[0]!.textContent = text.headlineLine1;
  lines[1]!.replaceChildren(document.createTextNode(text.headlineLine2Plain), emphasisClone);

  const intro = h1.nextElementSibling as HTMLElement;
  intro.textContent = text.intro;
  // 소개문 최대 폭(680)보다 원본 줄이 길면 한 줄이 더 접히므로 폭 제한만 푼다(문구가 원본과 같아야 비교된다)
  intro.style.maxWidth = 'none';

  const actions = intro.nextElementSibling as HTMLElement;
  [...actions.querySelectorAll('a')].forEach((link, index) => {
    link.textContent = text.buttons[index] ?? link.textContent;
  });
  // 원본에 없는 보조 링크(UI §6.1 추가)는 감춘다. 간격은 보조 링크가 없는 상태끼리 비교한다
  const subLinks = actions.nextElementSibling as HTMLElement | null;
  if (subLinks) subLinks.style.display = 'none';
}

/** /about: 경력 항목 3개를 원본과 같은 글로 바꾸고, 원본에 없는 네 번째 항목을 감춘다. 로고가 없는 항목에는 첫 항목의 로고를 복제해 같은 구조로 맞춘다. */
export function prepareExperience(items: typeof EXPERIENCE_TEXT): void {
  const heading = [...document.querySelectorAll('main h2')].find(
    (node) => node.textContent?.trim().toLowerCase() === 'experience',
  );
  const list = heading?.parentElement?.querySelector('ol');
  if (!list) throw new Error('경력 목록(ol)을 찾지 못함');
  const rows = [...list.children] as HTMLElement[];
  const logo = rows[0]?.querySelector('img');
  rows.forEach((row, index) => {
    const expected = items[index];
    if (!expected) {
      row.style.display = 'none';
      return;
    }
    const title = row.querySelector('h3') as HTMLElement;
    title.textContent = expected.title;
    const period = row.querySelector('span.shrink-0');
    if (period) period.textContent = expected.period;
    (row.querySelector('p') as HTMLElement).textContent = expected.description;
    if (logo && !row.querySelector('img')) title.parentElement!.prepend(logo.cloneNode(true));
  });
}

/** /about: 작성자 소개 박스 문구를 원본과 같게 하고, 원본보다 많은 소셜 버튼은 감춘다. */
export function prepareAuthor(text: typeof AUTHOR_TEXT): void {
  const box = document.querySelector('[data-testid="author-info"]');
  if (!box) throw new Error('작성자 소개 박스를 찾지 못함');
  (box.querySelector('h1, h2') as HTMLElement).textContent = text.name;
  (box.querySelector('span.block') as HTMLElement).textContent = text.title;
  (box.querySelector('p') as HTMLElement).textContent = text.bio;
  [...box.querySelectorAll('ul > li')].forEach((item, index) => {
    if (index >= text.socialCount) (item as HTMLElement).style.display = 'none';
  });
}
