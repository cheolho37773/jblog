import { createVisitorHash } from './visitor-hash';

const INPUT = {
  ip: '198.51.100.7',
  userAgent: 'Mozilla/5.0 (unit)',
  salt: 'unit-dummy-visitor-hash-value-000001',
  date: '2027-01-03',
};
const SHA256_HEX = /^[0-9a-f]{64}$/;

describe('createVisitorHash (백엔드 §5.2)', () => {
  it('같은 입력은 같은 SHA-256 hex 값이다', () => {
    expect(createVisitorHash(INPUT)).toMatch(SHA256_HEX);
    expect(createVisitorHash(INPUT)).toBe(createVisitorHash({ ...INPUT }));
  });

  it.each([
    ['ip', '198.51.100.8'],
    ['userAgent', 'Mozilla/5.0 (other)'],
    ['salt', 'unit-dummy-visitor-hash-value-000002'],
    ['date', '2027-01-04'],
  ])('%s 가 다르면 값이 다르다', (field, value) => {
    expect(createVisitorHash({ ...INPUT, [field]: value })).not.toBe(createVisitorHash(INPUT));
  });

  it('IP 와 User-Agent 의 경계가 옮겨져도 같은 값이 되지 않는다', () => {
    const left = createVisitorHash({ ...INPUT, ip: '198.51.100.1', userAgent: '2 agent' });
    const right = createVisitorHash({ ...INPUT, ip: '198.51.100.12', userAgent: ' agent' });

    expect(left).not.toBe(right);
  });
});
