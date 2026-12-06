import fp from 'fastify-plugin';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { AppError, isAppError } from '../shared/errors';

const PROBLEM_CONTENT_TYPE = 'application/problem+json';

function sendProblem(
  reply: FastifyReply,
  request: FastifyRequest,
  status: number,
  code: string,
  title: string,
  detail: string,
  extra?: Record<string, unknown>,
): FastifyReply {
  return reply
    .code(status)
    .type(PROBLEM_CONTENT_TYPE)
    .send({
      type: 'about:blank',
      title,
      status,
      detail,
      code,
      requestId: request.id,
      ...(extra ?? {}),
    });
}

export const errorsPlugin = fp(async (app: FastifyInstance) => {
  app.setErrorHandler((error, request, reply) => {
    if (reply.sent) {
      request.log.error({ err: error }, 'Error after response was sent');
      return;
    }

    if (isAppError(error)) {
      sendProblem(reply, request, error.httpStatus, error.code, error.message, error.message, error.details);
      return;
    }

    const fastifyError = error as { validation?: unknown; code?: string; statusCode?: number; message?: string };

    if (fastifyError.validation) {
      sendProblem(reply, request, 400, 'VALIDATION_ERROR', 'Validation failed', fastifyError.message ?? 'Validation failed', {
        validation: fastifyError.validation,
      });
      return;
    }

    if (fastifyError.code === 'FST_REQ_FILE_TOO_LARGE') {
      sendProblem(reply, request, 413, 'FILE_TOO_LARGE', 'File too large', 'The uploaded file exceeds the limit');
      return;
    }

    if (
      fastifyError.code === 'FST_FILES_LIMIT' ||
      fastifyError.code === 'FST_PARTS_LIMIT' ||
      fastifyError.code === 'FST_FIELDS_LIMIT' ||
      fastifyError.code === 'FST_INVALID_MULTIPART_CONTENT_TYPE' ||
      fastifyError.code === 'FST_MULTIPLE_FILE_FIELDS'
    ) {
      sendProblem(reply, request, 400, 'INVALID_MULTIPART', 'Invalid multipart request', fastifyError.message ?? 'Invalid multipart request');
      return;
    }

    if (fastifyError.code === '23505') {
      sendProblem(reply, request, 409, 'CONFLICT', 'Conflict', 'The resource already exists');
      return;
    }

    if (fastifyError.code === '22P02') {
      sendProblem(reply, request, 400, 'INVALID_IDENTIFIER', 'Invalid identifier', 'The identifier is not a valid UUID');
      return;
    }

    if (fastifyError.statusCode && fastifyError.statusCode < 500) {
      sendProblem(
        reply,
        request,
        fastifyError.statusCode,
        'REQUEST_ERROR',
        'Request error',
        fastifyError.message ?? 'Request could not be processed',
      );
      return;
    }

    request.log.error({ err: error, requestId: request.id }, 'Unhandled request error');
    sendProblem(reply, request, 500, 'INTERNAL_ERROR', 'Internal server error', 'An unexpected error occurred');
  });

  app.setNotFoundHandler((request, reply) => {
    sendProblem(reply, request, 404, 'NOT_FOUND', 'Not found', `Route ${request.method} ${request.url} not found`);
  });
});

export { AppError };
