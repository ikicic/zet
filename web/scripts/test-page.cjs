// Exercise the actual production entry point and DOM without sending real data.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const webpack = require("webpack");
const config = require("../webpack.config.js");
const runBrowserTests = require("./run-browser-tests.cjs");

async function pageTests() {
  const passed = [];
  const originalFetch = window.fetch.bind(window);
  const errors = [];
  addEventListener("error", (event) => errors.push(event.message));
  addEventListener("unhandledrejection", (event) =>
    errors.push(String(event.reason)),
  );
  const check = (ok, message) => {
    if (!ok) throw new Error(message);
  };
  const find = (selector) => document.querySelector(selector);
  const wait = async (condition, name) => {
    const deadline = performance.now() + 6000;
    while (!condition()) {
      check(!errors.length, errors.join("\n"));
      check(performance.now() < deadline, "Timed out waiting for " + name);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };
  const click = async (selector) => {
    await wait(() => find(selector), selector);
    find(selector).click();
  };
  const edit = (selector, value) => {
    const field = find(selector);
    const set = Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(field),
      "value",
    ).set;
    set.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const close = async (selector) => {
    await click(selector);
    await wait(() => !find(".overlay"), "closed dialog");
  };
  const sockets = [];
  window.WebSocket = class extends EventTarget {
    constructor(url) {
      super();
      this.url = new URL(url);
      sockets.push(this);
    }
    sendToPage(data) {
      this.dispatchEvent(
        new MessageEvent("message", { data: JSON.stringify(data) }),
      );
    }
    close() {
      this.dispatchEvent(new Event("close"));
    }
  };
  const feed = (age = 0) => {
    sockets[sockets.length - 1].sendToPage({
      timestamp: Date.now() / 1000 - age,
      activeStaticKey: "test",
      vehicles: {
        vehicleIds: ["123"],
        tripIds: ["a"],
        blockIds: ["b"],
        routeIds: [2],
        shapeIds: ["s"],
        timestamps: [0],
        compressedLats: [[0]],
        compressedLons: [[0]],
        directionDegrees: [0],
      },
    });
  };
  let news,
    newsRequests = 0;
  const submissions = [];
  window.fetch = async (url, options) => {
    const { pathname } = new URL(url.url ?? url, location.href);
    if (pathname === "/static/small/v0/test") {
      return { json: async () => ({ routes: { ids: [2, 3, 101, 102] } }) };
    }
    if (pathname === "/news") {
      newsRequests++;
      return { ok: true, status: news ? 200 : 204, json: async () => news };
    }
    if (pathname === "/api/feedback") {
      submissions.push(JSON.parse(options.body));
      return {
        ok: submissions.length > 1,
        json: async () => ({ error: "Try again" }),
      };
    }
    if (pathname.startsWith("/style.")) return originalFetch(url, options);
    throw new Error("Unexpected request " + pathname);
  };

  const trackingKey = "zet-location-tracking-enabled";
  const seenKey = "zet-news-seen-version-v1";
  localStorage.setItem(trackingKey, "1");
  localStorage.setItem(
    "zet-filter-state",
    JSON.stringify({ selection: [101], enabled: true }),
  );
  localStorage.setItem("zet-news-snapshot-v1", "legacy");
  let watching = false;
  navigator.permissions.query = async () => ({ state: "granted" });
  navigator.geolocation.watchPosition = (success) => {
    watching = true;
    setTimeout(
      () =>
        success({
          coords: { latitude: 45.815, longitude: 15.9819, accuracy: 10 },
          timestamp: Date.now(),
        }),
      0,
    );
    return 17;
  };
  navigator.geolocation.clearWatch = (id) => {
    if (id === 17) watching = false;
  };

  history.replaceState(null, "", "?perf=1");
  await wait(
    () => sockets.length && find(".filter-ctrl .switch"),
    "saved filter",
  );
  check(
    sockets.length === 1 &&
      sockets[0].url.searchParams.get("appUpdates") === "1",
    "Expected one initial update connection",
  );
  feed();
  await wait(
    () => find(".filter-ctrl .no-markers"),
    "filter hiding all vehicles",
  );
  await wait(
    () =>
      find(".perf-overlay")?.textContent.includes("Atlas") &&
      !find(".perf-overlay").textContent.includes("—"),
    "atlas and pixel ratio stats",
  );
  await wait(
    () => watching && find(".maplibregl-user-location-dot"),
    "restored location tracking",
  );
  await click(".maplibregl-ctrl-geolocate");
  await wait(
    () => !watching && !localStorage.getItem(trackingKey),
    "stop tracking",
  );
  passed.push(
    "Map starts with the saved filter, location tracking and performance overlay",
  );

  await click(".filter-ctrl .switch");
  await wait(
    () =>
      !find(".filter-ctrl .no-markers") &&
      !find(".filter-ctrl .switch").checked,
    "temporarily disabled filter",
  );
  await click('button[title="Filtar"]');
  const categories = () => document.querySelectorAll(".filter-tri-checkbox");
  const routes = () =>
    Array.from(document.querySelectorAll(".filter-checkbox"));
  await wait(() => categories()[1]?.indeterminate, "partial bus selection");
  check(
    routes()[2].checked && !routes()[0].checked,
    "Saved route selection changed",
  );
  categories()[1].click();
  await wait(
    () =>
      categories()[1].checked && routes()[3].checked && find(".switch").checked,
    "select all buses and re-enable filtering",
  );
  categories()[0].click();
  await wait(
    () => routes().every((box) => box.checked) && !find(".no-markers"),
    "all routes",
  );
  categories()[0].click();
  await wait(
    () => !routes()[0].checked && !routes()[1].checked && routes()[2].checked,
    "clear just the tram category",
  );
  categories()[0].click();
  await wait(() => routes().every((box) => box.checked), "restore trams");
  routes()[1].click();
  await wait(() => categories()[0].indeterminate, "partial tram selection");
  check(
    JSON.parse(localStorage.getItem("zet-filter-state")).selection.length === 3,
    "Individual route edits were not persisted",
  );
  await click(".filter-reset-button");
  await wait(
    () =>
      !find(".switch") &&
      find(".filter-reset-button").disabled &&
      !routes().some((box) => box.checked),
    "reset routes",
  );
  await close(".overlay");
  passed.push(
    "Route toggles, tri-state categories, warning, persistence and reset work",
  );

  const now = Math.floor(Date.now() / 1000);
  const status = (version) =>
    sockets[0].sendToPage({ type: "news-status", version, latestAt: now });
  const first = "a".repeat(16),
    second = "b".repeat(16);
  const unseen = () => !find(".news-control-dot").hidden;
  status(first);
  await wait(
    () => JSON.parse(localStorage.getItem(seenKey)) === first,
    "first news version",
  );
  check(
    !unseen() && !localStorage.getItem("zet-news-snapshot-v1"),
    "Incorrect initial news badge or storage",
  );
  status(second);
  await wait(unseen, "unread news");
  await click(".news-control button");
  await wait(
    () => find(".news-overlay")?.textContent.includes("Nema pronađenih"),
    "empty news",
  );
  await close(".news-close-button");
  const item = {
    id: "1",
    kind: "traffic",
    publishedAt: now,
    title: "Linija 2",
    url: "https://zet.hr/test",
    summaryHtml: "<strong>Izmjena</strong>",
  };
  news = {
    version: second,
    fetchedAt: now,
    items: [{ ...item, summaryHtml: '<b class="bad">Invalid</b>' }],
  };
  await click(".news-control button");
  await wait(
    () => find(".news-overlay")?.textContent.includes("pogreške"),
    "invalid news rejected",
  );
  await close(".news-close-button");
  news.items = [
    item,
    { ...item, id: "2", kind: "app", title: "Aplikacija", url: null },
  ];
  await click(".news-control button");
  await wait(
    () => find(".news-item-summary strong") && !unseen(),
    "safe news content and badge reset",
  );
  check(
    find(".news-item a").href === item.url &&
      find(".news-item-app .news-item-title") &&
      JSON.parse(localStorage.getItem(seenKey)) === second,
    "News links, app notices or read state missing",
  );
  await close(".news-close-button");
  await click(".news-control button");
  await wait(() => find(".news-list"), "cached news");
  check(newsRequests === 3, "Reopening unchanged news refetched it");
  await close(".overlay");
  passed.push(
    "News handles badges, empty and invalid responses, safe summaries and cached reopening",
  );

  await click('button[title="Informacije"]');
  await wait(() => find(".feedback-submit"), "info form");
  check(
    find('a[href="/privacy.html"]') &&
      find(".feedback-submit").disabled &&
      !find(".feedback-description"),
    "Info links or general feedback invalid",
  );
  edit(".feedback-textarea", "  Moja poruka  ");
  edit(".feedback-email", "test@example.invalid");
  await wait(() => !find(".feedback-submit").disabled, "feedback input");
  await click(".feedback-submit");
  await wait(() => find(".feedback-status-error"), "failed submission");
  check(
    find(".feedback-textarea").value.trim() === "Moja poruka",
    "Failed submit cleared feedback",
  );
  await click(".feedback-submit");
  await wait(() => find(".feedback-status-success"), "retried feedback");
  check(
    submissions.length === 2 &&
      submissions.every(
        (s) =>
          s.kind === "feedback" &&
          s.message === "Moja poruka" &&
          s.email === "test@example.invalid",
      ) &&
      !find(".feedback-email").value &&
      !find(".feedback-textarea").value,
    "Feedback payload or reset failed",
  );
  await close(".overlay-close-button");
  await click('button[title="Informacije"]');
  await wait(() => find(".feedback-submit"), "reopened info form");
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  await wait(() => !find(".overlay"), "immediate Escape dismissal");
  passed.push(
    "Info closes on Escape and failed feedback with optional email can be retried",
  );

  feed(60);
  await wait(() => find(".stale-dot-orange"), "stale feed");
  // Browsers send bubbling over/out events as well as direct enter/leave.
  find(".stale-dot").dispatchEvent(
    new MouseEvent("mouseover", { bubbles: true }),
  );
  find(".stale-dot").dispatchEvent(new MouseEvent("mouseenter"));
  await wait(() => find(".stale-message"), "hover over stale alert");
  find(".stale-dot").dispatchEvent(
    new MouseEvent("mouseout", { bubbles: true }),
  );
  find(".stale-dot").dispatchEvent(new MouseEvent("mouseleave"));
  await wait(() => !find(".stale-message"), "leave stale alert");
  await click(".stale-dot");
  await wait(
    () => find(".stale-message")?.textContent.includes("1 min"),
    "elapsed time",
  );
  document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  await wait(() => !find(".stale-message"), "outside click");
  feed(185);
  await wait(() => find(".stale-dot-red"), "critical feed");
  sockets[0].close();
  await wait(() => sockets.length === 2, "WebSocket reconnect");
  check(
    !sockets[1].url.searchParams.has("appUpdates"),
    "Reconnect requested a startup update",
  );
  feed();
  await wait(() => !find(".stale-indicator"), "recovered feed");
  check(!errors.length, errors.join("\n"));
  passed.push(
    "Stale and critical alerts clear when live data resumes after reconnect",
  );
  return passed;
}

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zet-page-"));
  try {
    const production = config({}, { mode: "production" });
    const style = path.join(dir, "style.json");
    fs.writeFileSync(
      style,
      JSON.stringify({ version: 8, sources: {}, layers: [] }),
    );
    const compiler = webpack({
      ...production,
      mode: "production",
      context: path.resolve(__dirname, ".."),
      output: { ...production.output, path: dir },
      resolve: {
        ...production.resolve,
        alias: { "../BUILD/style.json$": style },
      },
    });
    const stats = await new Promise((resolve, reject) =>
      compiler.run((error, stats) =>
        compiler.close((closeError) =>
          error || closeError ? reject(error || closeError) : resolve(stats),
        ),
      ),
    );
    if (stats.hasErrors()) throw new Error(stats.toString("errors-only"));
    const html = fs.readFileSync(path.join(dir, "index.html"), "utf8").replace(
      "</head>",
      `<script>
      const finish = fetch.bind(window, "/result");
      (${pageTests.toString()})().then(passed => ({passed}), error => ({error:error.stack}))
        .then(result => finish({method:"POST",body:JSON.stringify(result)}));
    </script></head>`,
    );
    await runBrowserTests((req, res) => {
      if (req.url === "/") {
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.end(html);
      } else if (
        /^\/(bundle\.[a-f0-9]+\.js|style\.[a-f0-9]+\.json)$/.test(req.url)
      ) {
        res.setHeader(
          "Content-Type",
          req.url.endsWith(".js")
            ? "application/javascript"
            : "application/json",
        );
        res.end(fs.readFileSync(path.join(dir, req.url.slice(1))));
      } else res.writeHead(404).end();
    }, "production page");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
