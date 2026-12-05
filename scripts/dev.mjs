import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

process.chdir(join(dirname(fileURLToPath(import.meta.url)), ".."));

const isWindows = process.platform === "win32";
const isMac = process.platform === "darwin";
const macAppBinary = "/Applications/Tailscale.app/Contents/MacOS/Tailscale";
const tailscaleBinary =
  isMac && existsSync(macAppBinary) ? macAppBinary : "tailscale";

function tailscaleJson(args) {
  return JSON.parse(
    execFileSync(tailscaleBinary, [...args, "--json"], { encoding: "utf8" }),
  );
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

let status;
try {
  status = tailscaleJson(["status"]);
} catch {
  fail("Tailscale isn't installed or isn't running.");
}
if (status.BackendState !== "Running") {
  fail(
    isWindows || isMac
      ? "Tailscale isn't connected. Connect it from the Tailscale app."
      : "Tailscale isn't connected. Run: sudo tailscale up",
  );
}

const host = status.Self.DNSName.replace(/\.$/, "");
const address = status.Self.TailscaleIPs.find((ip) => !ip.includes(":"));

const serveStatus = tailscaleJson(["serve", "status"]);
const routes = [
  [443, 8081],
  [8443, 3000],
  [8444, 4000],
  [8445, 3001],
  [8446, 3030],
];

function proxiesTo(proxyTarget, localPort) {
  try {
    const target = new URL(proxyTarget);
    return (
      target.protocol === "http:" &&
      ["127.0.0.1", "localhost"].includes(target.hostname) &&
      target.port === String(localPort)
    );
  } catch {
    return false;
  }
}

function canListen(port, listenHost) {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once("error", () => resolve(false));
    probe.listen(port, listenHost, () => probe.close(() => resolve(true)));
  });
}

for (const [httpsPort, localPort] of routes) {
  const proxyTarget =
    serveStatus.Web?.[`${host}:${httpsPort}`]?.Handlers?.["/"]?.Proxy;
  if (!proxiesTo(proxyTarget, localPort)) {
    fail(
      `Tailscale should send https port ${httpsPort} to local port ${localPort}. Run: tailscale serve --bg --https=${httpsPort} ${localPort}`,
    );
  }
  const portFree =
    (await canListen(localPort, "127.0.0.1")) && (await canListen(localPort));
  if (!portFree) {
    fail(
      `Port ${localPort} is already in use. Stop the other dev process first.`,
    );
  }
}

try {
  execFileSync("docker", ["start", "mz-redis", "mz-rabbit"], {
    stdio: ["ignore", "ignore", "inherit"],
  });
} catch (error) {
  fail(
    error.code === "ENOENT"
      ? "Docker isn't installed or isn't on PATH."
      : "Couldn't start the mz-redis and mz-rabbit containers (see Docker's message above).",
  );
}

function pnpmCommand(args) {
  const pnpmPath = process.env.npm_execpath;
  if (!pnpmPath) return ["pnpm", args];
  if (/\.[cm]?js$/.test(pnpmPath))
    return [process.execPath, [pnpmPath, ...args]];
  return [pnpmPath, args];
}

const [command, commandArgs] = pnpmCommand([
  "exec",
  "turbo",
  "run",
  "dev",
  ...process.argv.slice(2),
]);

const turbo = spawn(command, commandArgs, {
  env: {
    ...process.env,
    VOICE_ENDPOINT: `wss://${host}:8446`,
    ANNOUNCED_IP: address,
    EXPO_PUBLIC_API_URL: `https://${host}:8443`,
    EXPO_PUBLIC_WS_URL: `wss://${host}:8444`,
    EXPO_PUBLIC_CDN_URL: `https://${host}:8445`,
    EXPO_PACKAGER_PROXY_URL: `https://${host}`,
  },
  stdio: "inherit",
});

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => turbo.kill(signal));
}

turbo.on("error", (error) => fail(`Couldn't start turbo: ${error.message}`));
turbo.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
