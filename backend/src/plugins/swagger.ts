import fp from 'fastify-plugin';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import type { FastifyInstance } from 'fastify';

export const swaggerPlugin = fp(async (app: FastifyInstance) => {
  await app.register(swagger, {
    openapi: {
      info: {
        title: 'File Service API',
        description:
          'Streaming file uploads with asynchronous image/PDF processing, signed downloads and signed webhooks.',
        version: '1.0.0',
      },
      servers: [{ url: app.config.PUBLIC_BASE_URL }],
      components: {
        securitySchemes: {
          bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        },
      },
      security: [{ bearerAuth: [] }],
      tags: [
        { name: 'auth' },
        { name: 'files' },
        { name: 'downloads' },
        { name: 'webhooks' },
        { name: 'admin' },
        { name: 'health' },
      ],
    },
  });

  await app.register(swaggerUi, { routePrefix: '/docs' });
});
