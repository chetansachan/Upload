import { Value } from '@sinclair/typebox/value';
import { describe, expect, it } from 'vitest';
import { TASK_NAMES, getTaskDefinition, taskRegistry } from '../../src/processing/registry';

describe('task registry', () => {
  it('registers every task name', () => {
    expect(TASK_NAMES.sort()).toEqual(
      ['compress', 'inspect', 'pdf_info', 'pdf_preview', 'pdf_text', 'scan', 'thumbnail'].sort(),
    );
  });

  it('routes tasks to the correct queue', () => {
    expect(taskRegistry.scan.queue).toBe('scan');
    expect(taskRegistry.inspect.queue).toBe('image');
    expect(taskRegistry.thumbnail.queue).toBe('image');
    expect(taskRegistry.compress.queue).toBe('image');
    expect(taskRegistry.pdf_info.queue).toBe('pdf');
    expect(taskRegistry.pdf_text.queue).toBe('pdf');
    expect(taskRegistry.pdf_preview.queue).toBe('pdf');
  });

  it('validates thumbnail parameters', () => {
    expect(Value.Check(taskRegistry.thumbnail.params, {})).toBe(true);
    expect(Value.Check(taskRegistry.thumbnail.params, { widths: [128, 320, 640] })).toBe(true);
    expect(Value.Check(taskRegistry.thumbnail.params, { widths: [1] })).toBe(false);
    expect(Value.Check(taskRegistry.thumbnail.params, { widths: Array(9).fill(320) })).toBe(false);
    expect(Value.Check(taskRegistry.thumbnail.params, { widths: 'wide' })).toBe(false);
    expect(Value.Check(taskRegistry.thumbnail.params, { unexpected: true })).toBe(false);
  });

  it('rejects unknown parameters for no-param tasks', () => {
    expect(Value.Check(taskRegistry.inspect.params, {})).toBe(true);
    expect(Value.Check(taskRegistry.inspect.params, { foo: 1 })).toBe(false);
  });

  it('exposes retry policies and timeouts', () => {
    for (const definition of Object.values(taskRegistry)) {
      expect(definition.retry.attempts).toBeGreaterThan(0);
      expect(definition.retry.baseDelayMs).toBeGreaterThan(0);
      expect(definition.timeoutMs).toBeGreaterThan(0);
    }
  });

  it('returns null for unknown tasks', () => {
    expect(getTaskDefinition('not-a-task')).toBeNull();
    expect(getTaskDefinition('thumbnail')).not.toBeNull();
  });
});
