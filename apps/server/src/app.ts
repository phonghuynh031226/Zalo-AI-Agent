import Fastify from 'fastify';

export function buildApp(zaloStatus: () => string) {
  const app = Fastify({ logger: false });
  app.get('/health', async (_request, reply) => {
    const zalo = zaloStatus();
    return reply.code(zalo === 'online' ? 200 : 503).send({ status: zalo === 'online' ? 'ok' : 'degraded', zalo });
  });
  return app;
}
