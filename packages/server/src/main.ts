import { startServer } from "./app";

const port = Number(process.env.PORT ?? 2567);
await startServer(port);
console.log(`Криптид: сервер запущен, откройте http://localhost:${port}`);
