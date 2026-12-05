import { spawn } from "node:child_process";
import { evaluateTestEnvironment } from "./test-env-loader";

const result = evaluateTestEnvironment({ requireMutations: true });
if (!result.ok || result.sanitizedConfig.expectedBranch !== "portfolio-dev-testing") {
  console.error("Isolation verification failed:", result.errors.join("; "));
  process.exit(1);
}

const port = String(result.sanitizedConfig.port);
const child = spawn("npx", ["next", "start", "-H", "127.0.0.1", "-p", port], {
  cwd: process.cwd(),
  env: result.runtimeEnv,
  stdio: "inherit",
});

child.on("error", (err) => {
  console.error("Isolated server failed to start:", err.message);
  process.exit(1);
});

child.on("exit", (code, signal) => {
  if (signal) {
    console.error(`Isolated server exited due to signal: ${signal}`);
    process.exit(1);
  }
  process.exit(code ?? 0);
});

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    child.kill(sig);
  });
}
