import { isBotUserAgent } from './bot-user-agent';

describe('isBotUserAgent (백엔드 §5.2 봇 필터)', () => {
  it.each([
    'Mozilla/5.0 (compatible; Googlebot/2.1)',
    'SomeCrawler/1.0',
    'Baiduspider/2.0',
    'Slack-LinkPreview 1.0',
    'BOT',
  ])('%s 는 봇이다', (userAgent) => {
    expect(isBotUserAgent(userAgent)).toBe(true);
  });

  it.each(['Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Safari/605.1.15', ''])(
    '"%s" 는 봇이 아니다',
    (userAgent) => {
      expect(isBotUserAgent(userAgent)).toBe(false);
    },
  );
});
