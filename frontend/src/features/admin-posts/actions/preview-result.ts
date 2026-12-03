import type { ReactNode } from 'react';

export type PreviewFailure = 'unauthorized' | 'too_large';

export type PreviewResult = { ok: true; node: ReactNode } | { ok: false; reason: PreviewFailure };
