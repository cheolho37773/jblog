import { Injectable, type OnModuleInit } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import { DiscoveryService, MetadataScanner } from '@nestjs/core';
import { resolveAuthMethod } from './auth-method.resolver';

interface RouteViolation {
  route: string;
  reason: string;
}

function isRouteHandler(handler: unknown): handler is object {
  return typeof handler === 'function' && Reflect.getMetadata(PATH_METADATA, handler) !== undefined;
}

// 부팅 시 모든 라우트의 인증 방식 메타데이터를 검사한다(백엔드 §5.6, M3-02 규약 1).
// 요청 때 잡으면 잘못 붙인 라우트가 이미 열려 있으므로, 위반이 하나라도 있으면 앱 시작(init)을 실패시킨다.
@Injectable()
export class AuthMetadataValidator implements OnModuleInit {
  constructor(
    private readonly discovery: DiscoveryService,
    private readonly scanner: MetadataScanner,
  ) {}

  onModuleInit(): void {
    const violations = this.discovery.getControllers().flatMap(({ metatype }) => {
      return metatype ? this.findViolations(metatype as new () => object) : [];
    });
    if (violations.length === 0) return;

    const details = violations.map(({ route, reason }) => `${route}: ${reason}`).join('; ');
    throw new Error(`인증 방식 데코레이터 규칙 위반 (라우트마다 하나): ${details}`);
  }

  private findViolations(controller: new () => object): RouteViolation[] {
    const prototype = controller.prototype as Record<string, unknown>;
    return this.scanner.getAllMethodNames(prototype).flatMap((name) => {
      const handler = prototype[name];
      if (!isRouteHandler(handler)) return [];
      const resolution = resolveAuthMethod(controller, handler);
      return resolution.ok
        ? []
        : [{ route: `${controller.name}.${name}`, reason: resolution.reason }];
    });
  }
}
