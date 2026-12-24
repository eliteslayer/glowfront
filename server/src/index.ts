import { startServer } from './server';

const port = Number(process.env.PORT ?? 8080);
startServer({ port }).then((s) => {
  console.log(`Glowfront server listening on :${s.port}`);
  const stop = () => s.close().then(() => process.exit(0));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
});
