import { Server } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import express from "express";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CryptidRoom } from "./room";

const here = dirname(fileURLToPath(import.meta.url));
export const CLIENT_DIST = join(here, "../../client/dist");

/** HTTP-сервер: собранный клиент + комнаты Colyseus на одном порту. */
export async function startServer(port: number) {
  const app = express();
  // Пока открыта вкладка с игрой, клиент раз в несколько минут стучится сюда,
  // чтобы бесплатный хостинг не усыпил сервер посреди партии.
  app.get("/ping", (_req, res) => {
    res.set("Cache-Control", "no-store").send("ok");
  });
  if (existsSync(CLIENT_DIST)) app.use(express.static(CLIENT_DIST));
  const httpServer = createServer(app);
  const gameServer = new Server({ transport: new WebSocketTransport({ server: httpServer }), greet: false });
  gameServer.define("cryptid", CryptidRoom);
  await gameServer.listen(port);
  return gameServer;
}
