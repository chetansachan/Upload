import { AppError } from '../../shared/errors';
import { getTaskDefinition } from '../../processing/registry';
import type { TaskName } from '../../processing/types';
import { DEFAULT_TASKS, TASKS_BY_KIND } from '../../config/limits';
import type { FileKind } from '../../config/mime';

export function resolveTaskNames(input: {
  requested: string[] | undefined;
  kind: FileKind;
  scanEnabled: boolean;
}): TaskName[] {
  const allowed = new Set<string>(TASKS_BY_KIND[input.kind]);
  if (input.scanEnabled) allowed.add('scan');

  const requested =
    input.requested && input.requested.length > 0
      ? [...input.requested]
      : [...DEFAULT_TASKS[input.kind]];

  if (input.scanEnabled) requested.push('scan');

  const out: TaskName[] = [];
  for (const name of requested) {
    if (!allowed.has(name)) {
      throw new AppError('INVALID_TASK', 400, `Task "${name}" is not supported for ${input.kind} files`, {
        allowed: [...allowed],
      });
    }
    if (!getTaskDefinition(name)) {
      throw new AppError('INVALID_TASK', 400, `Unknown task "${name}"`);
    }
    if (!out.includes(name as TaskName)) out.push(name as TaskName);
  }

  if (out.length === 0) throw new AppError('INVALID_TASK', 400, 'At least one task is required');
  return out;
}

export interface ParsedVariant {
  kind: 'original' | string;
  variant: string;
}

const VARIANT_PATTERN = /^[a-z0-9_]+(:[a-z0-9_-]+)?$/;

export function parseVariant(input: string): ParsedVariant {
  if (input === 'original') return { kind: 'original', variant: 'default' };
  if (!VARIANT_PATTERN.test(input)) {
    throw new AppError('INVALID_VARIANT', 400, 'Invalid variant selector');
  }
  const [kind, variant] = input.split(':');
  if (!kind) throw new AppError('INVALID_VARIANT', 400, 'Invalid variant selector');
  return { kind, variant: variant ?? 'default' };
}

export function variantLabel(parsed: ParsedVariant): string {
  return parsed.kind === 'original' ? 'original' : `${parsed.kind}:${parsed.variant}`;
}
