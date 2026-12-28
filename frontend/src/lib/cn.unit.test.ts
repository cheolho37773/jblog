import { describe, expect, it } from 'vitest';
import { cn } from './cn';

// 타이포 유틸(font-size)과 색 유틸이 같은 text-* 접두어라 서로 지우지 않아야 한다.
describe('cn: 타이포 유틸과 색 유틸 구분', () => {
  it.each([
    'text-on-primary',
    'text-primary-text',
    'text-danger',
    'text-toggle-knob-icon',
    'text-strong',
  ])('%s는 text-b4와 함께 남는다', (colorClass) => {
    expect(cn('text-b4', colorClass)).toBe(`text-b4 ${colorClass}`);
    expect(cn(colorClass, 'text-b4')).toBe(`${colorClass} text-b4`);
  });

  it('같은 그룹끼리는 뒤의 것만 남는다', () => {
    expect(cn('text-b4', 'text-b5')).toBe('text-b5');
    expect(cn('text-strong', 'text-danger')).toBe('text-danger');
  });

  // M4-05c0: 프로젝트 카드 타이포 3종
  describe.each(['text-project-label', 'text-project-title', 'text-badge-sm'])('%s', (typo) => {
    it.each(['text-muted', 'text-strong', 'text-primary-text'])(
      '색 유틸 %s와 함께 남는다',
      (colorClass) => {
        expect(cn(typo, colorClass)).toBe(`${typo} ${colorClass}`);
        expect(cn(colorClass, typo)).toBe(`${colorClass} ${typo}`);
      },
    );

    it('다른 타이포 유틸과는 뒤의 것만 남는다', () => {
      expect(cn(typo, 'text-b4')).toBe('text-b4');
      expect(cn('text-b4', typo)).toBe(typo);
    });
  });

  // M4-U1: 관리자·로그인 타이포 5종, 모서리 2종
  describe.each([
    'text-admin-title',
    'text-admin-group',
    'text-login-title',
    'text-login-brand',
    'text-login-logo',
  ])('%s', (typo) => {
    it.each(['text-muted', 'text-strong', 'text-on-primary', 'text-status-danger-text'])(
      '색 유틸 %s와 함께 남는다',
      (colorClass) => {
        expect(cn(typo, colorClass)).toBe(`${typo} ${colorClass}`);
        expect(cn(colorClass, typo)).toBe(`${colorClass} ${typo}`);
      },
    );

    it('다른 타이포 유틸과는 뒤의 것만 남는다', () => {
      expect(cn(typo, 'text-b4')).toBe('text-b4');
      expect(cn('text-b4', typo)).toBe(typo);
    });
  });

  describe.each(['rounded-admin-control', 'rounded-admin-panel'])('%s', (radius) => {
    it('rounded-md와 함께 쓰면 뒤의 것만 남는다', () => {
      expect(cn(radius, 'rounded-md')).toBe('rounded-md');
      expect(cn('rounded-md', radius)).toBe(radius);
    });

    it('다른 모서리 변종(rounded-lg)과도 뒤의 것만 남는다', () => {
      expect(cn('rounded-lg', radius)).toBe(radius);
    });
  });

  it('관리자 모서리 두 종류끼리도 뒤의 것만 남는다', () => {
    expect(cn('rounded-admin-control', 'rounded-admin-panel')).toBe('rounded-admin-panel');
  });
});
