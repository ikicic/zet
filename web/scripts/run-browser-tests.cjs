const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const { spawn } = require("node:child_process");

module.exports = async function runBrowserTests(serve, name) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "zet-graphics-test-"));
  let reportResult;
  const server = http.createServer((request, response) => {
    if (request.url === "/result" && request.method === "POST") {
      let body = "";
      request.on("data", (chunk) => {
        body += chunk;
      });
      request.on("end", () => {
        response.end("OK");
        reportResult(body);
      });
      return;
    }
    serve(request, response);
  });
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    const child = spawn(process.env.CHROME_BIN || "google-chrome", [
      "--headless",
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--no-first-run",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      `--user-data-dir=${profile}`,
      `http://127.0.0.1:${server.address().port}`,
    ]);
    let stderr = "";
    child.stdout.resume();
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    // Use wall-clock time: virtual-time budgets can expire before asynchronous
    // MapLibre animation frames run. Chrome posts the result when tests finish.
    let timeout;
    const exited = new Promise((resolve) => child.once("close", resolve));
    const result = await new Promise((resolve, reject) => {
      reportResult = (body) => {
        try {
          resolve(JSON.parse(body));
        } catch (error) {
          reject(error);
        }
      };
      child.once("error", reject);
      child.once("exit", (code) =>
        reject(new Error(`Chrome exited (${code}): ${stderr}`)),
      );
      timeout = setTimeout(
        () => reject(new Error(`${name} tests timed out: ${stderr}`)),
        90000,
      );
    }).finally(async () => {
      clearTimeout(timeout);
      child.kill("SIGKILL");
      await exited;
    });
    assert.ok(!result.error, result.error);
    console.log(result.passed.join("\n"));
    console.log(`${result.passed.length} ${name} tests passed.`);
  } finally {
    server.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
};
