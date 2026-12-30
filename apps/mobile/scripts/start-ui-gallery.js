#!/usr/bin/env node
// `npm run ui:gallery`: serves the development-only component gallery to Expo Go.
// It picks a free port (so a Metro you already run is left alone), loads no .env
// file and needs no backend or account of the product.
/* global __dirname */
const { spawn } = require("node:child_process");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");

const FIRST_PORT = 8090;
const mobile = path.resolve(__dirname, "..");

const isFree = (port) =>
  new Promise((resolve) => {
    const server = net.createServer();

    server.once("error", () => resolve(false));
    server.once("listening", () => server.close(() => resolve(true)));
    server.listen(port);
  });

async function freePort() {
  for (let port = FIRST_PORT; port < FIRST_PORT + 50; port += 1) {
    if (await isFree(port)) return port;
  }

  throw new Error(`No free port between ${FIRST_PORT} and ${FIRST_PORT + 49}.`);
}

const lanAddress = () =>
  Object.values(os.networkInterfaces())
    .flat()
    .find((entry) => entry && entry.family === "IPv4" && !entry.internal)?.address;

async function main() {
  const port = await freePort();
  const address = lanAddress();

  console.log(`UI Gallery: ${address ? `exp://${address}:${port}` : `port ${port} (no LAN address found)`}`);
  console.log("A physical iPhone needs Expo Go signed in to the same Expo account as `npx expo login`.");
  console.log("Stop with Ctrl+C.\n");

  const cli = require.resolve("expo/bin/cli", { paths: [mobile] });
  const child = spawn(process.execPath, [cli, "start", "gallery", "--go", "--lan", "--port", String(port), ...process.argv.slice(2)], {
    cwd: mobile,
    env: { ...process.env, EXPO_NO_DOTENV: "1" },
    stdio: "inherit",
  });

  child.on("exit", (code) => process.exit(code ?? 0));
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
