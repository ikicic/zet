module.exports = async function recoveryTests() {
  const { load, act, createElement, createRoot } = window.recoveryModules;
  const { formatMapFailureMessage } = load("./MapFailureMessage");
  const check = (condition, message) => {
    if (!condition) throw new Error(message);
  };
  const passed = [];
  const parseReport = (message) =>
    JSON.parse(
      message.slice(
        message.indexOf("Tehnički podaci:\n") + "Tehnički podaci:\n".length,
      ),
    );
  const probe = (render) => ({
    contextCreated: true,
    render,
    requestedAttributes: {},
    creationErrors: [],
  });
  const normal = {
    initialization: {
      step: "vehicle layers",
      mapPreviouslyRendered: true,
      contextLossObserved: true,
      contextRestorationObserved: true,
    },
    error: {
      name: "Error",
      message: { message: "shader failed", statusMessage: "driver error" },
    },
    diagnostics: {
      failureStage: "map-layers",
      webgl1: { map: probe("passed") },
      webgl2: { map: probe("failed") },
      environment: { userAgent: "test" },
      maplibreVersion: "test",
      frontendBundle: "bundle.test.js",
    },
  };
  check(
    JSON.stringify(parseReport(formatMapFailureMessage(normal))) ===
      JSON.stringify(normal),
    "Small report was changed",
  );
  const hugeText = '"\\\n😀'.repeat(20000);
  let nested = { message: "deep failure" };
  for (let i = 0; i < 12000; i++) nested = { child: nested };
  for (const message of [
    hugeText,
    { message: "shader failed", details: hugeText },
    nested,
    Object.fromEntries(
      Array.from({ length: 5000 }, (_, i) => [
        "detail" + i,
        hugeText.slice(0, 200),
      ]),
    ),
  ]) {
    const failure = {
      ...normal,
      error: { name: "Error", message, stack: [hugeText] },
      diagnostics: {
        ...normal.diagnostics,
        environment: { userAgent: hugeText },
        webgl2: {
          map: {
            ...probe("failed"),
            error: { name: "Error", message },
            details: { large: message },
          },
          relaxed: {
            ...probe("not-run"),
            contextCreated: false,
            creationErrors: [hugeText],
          },
        },
      },
    };
    const text = formatMapFailureMessage(failure);
    check(
      (text + "\n\n" + "x".repeat(1000)).length <= 20000,
      "Report did not leave 1000 characters for the user",
    );
    const report = parseReport(text);
    check(
      report.truncated && report.error.name === "Error",
      "Missing truncation marker or original error",
    );
    check(
      report.initialization.mapPreviouslyRendered === true,
      "Truncated report lost the previous render flag",
    );
    check(
      report.diagnostics.webgl1.map.render === "passed" &&
        report.diagnostics.webgl2.map.render === "failed" &&
        report.diagnostics.webgl2.relaxed.contextCreated === false,
      "Probe outcomes were lost",
    );
    if (message.message === "shader failed")
      check(
        report.error.message.message === "shader failed",
        "Structured original failure was lost",
      );
  }
  passed.push(
    "Oversized/deep/escaped diagnostic reports stay valid JSON under 19000 characters and retain probe outcomes",
  );

  const original = {
    Map: window.maplibregl.Map,
    WebSocket: window.WebSocket,
    fetch: window.fetch,
    random: Math.random,
  };
  const vehicleModule = load("./VehicleLayer");
  const originalVehicleLayer = vehicleModule.VehicleLayer;
  const marker = load("./WebGLMarkerRenderer").WebGLMarkerRenderer;
  const originalOnAdd = marker.prototype.onAdd;
  const meta = document.createElement("meta");
  meta.name = "app-version";
  meta.content = "a".repeat(20);
  document.head.append(meta);
  const container = document.createElement("div");
  container.style.cssText = "width:500px;height:400px";
  document.body.append(container);
  let root,
    socket,
    layer,
    callbacks,
    map,
    pageFetches = 0;
  const sockets = [];
  const reportField = () =>
    container.querySelector(".feedback-form > textarea");
  const submissions = [];
  const staticData = {
    shapes: {
      ids: ["a", "b"],
      compressedLats: [
        [0, 100],
        [100, 100],
      ],
      compressedLons: [
        [0, 100],
        [100, 100],
      ],
      stopIndexDeltas: [[0], [0]],
    },
    stops: { latDeltas: [0], lonDeltas: [0] },
  };
  window.WebSocket = class {
    constructor(url) {
      this.url = url;
      this.listeners = {};
      sockets.push(this);
      socket = this;
    }
    addEventListener(type, listener) {
      (this.listeners[type] ??= []).push(listener);
    }
    emit(type, data) {
      for (const fn of this.listeners[type] || [])
        fn({ data: JSON.stringify(data) });
    }
    close() {
      this.emit("close");
    }
  };
  window.fetch = async (url, options = {}) => {
    if (String(url).endsWith("/api/feedback")) {
      submissions.push(JSON.parse(options.body));
      return { ok: true, json: async () => ({}) };
    }
    if (options.cache === "reload") {
      pageFetches++;
      // Keep the test in this document while verifying an attempted recovery.
      return {
        ok: true,
        text: async () =>
          '<meta name="app-version" content="not-yet-deployed">',
      };
    }
    const data = String(url).includes("/big/")
      ? staticData
      : { routes: { ids: [2, 3] } };
    return {
      ok: true,
      json: async () => data,
      text: async () => JSON.stringify(data),
    };
  };
  const component = load("./Map").Map;
  const waitFor = async (condition, description, timeout = 5000) => {
    const deadline = Date.now() + timeout;
    while (!condition()) {
      if (Date.now() > deadline) throw new Error("Timed out: " + description);
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
    }
  };
  const mount = async () => {
    root = createRoot(container);
    await act(async () => root.render(createElement(component)));
  };
  const unmount = async () => {
    if (root) {
      await act(async () => root.unmount());
      root = null;
    }
  };
  const realMap = () => {
    window.maplibregl.Map = class extends original.Map {
      constructor(options) {
        super({ ...options, style: { version: 8, sources: {}, layers: [] } });
        map = this;
      }
    };
  };
  const withoutCanvas2D = (fn) => {
    const proto = HTMLCanvasElement.prototype;
    const getContext = proto.getContext;
    proto.getContext = function (type, options) {
      return type === "2d" ? null : getContext.call(this, type, options);
    };
    try {
      fn();
    } finally {
      proto.getContext = getContext;
    }
  };
  try {
    const { MapUnavailable } = load("./MapUnavailable");
    const { describeError } = load("./GraphicsDiagnostics");
    const blocked = "Web page caused context loss and was blocked";
    const creationFailure = (statusMessage) => ({
      error: describeError(
        new Error(
          JSON.stringify({
            message: "Failed to initialize WebGL",
            type: "webglcontextcreationerror",
            statusMessage,
          }),
        ),
      ),
    });
    const blockedProbe = {
      ...probe("not-run"),
      contextCreated: false,
      creationErrors: [blocked],
    };
    for (const failure of [
      creationFailure(blocked),
      {
        ...normal,
        diagnostics: {
          ...normal.diagnostics,
          webgl1: { map: blockedProbe, relaxed: blockedProbe },
          webgl2: { map: blockedProbe, relaxed: blockedProbe },
        },
      },
    ]) {
      root = createRoot(container);
      await act(() =>
        root.render(
          createElement(MapUnavailable, {
            failure,
            onRetry: () => {
              throw new Error("Report interrupted");
            },
          }),
        ),
      );
      const details = container.querySelector("details");
      check(
        details &&
          !details.open &&
          container.innerText.includes("greške u svojem grafičkom sustavu") &&
          container.innerText.includes("Procijenjeno vrijeme čekanja") &&
          container.querySelector(".recovery-countdown")?.textContent ===
            "2:00" &&
          container.innerText.includes("ponovno pokrenuti preglednik") &&
          !reportField().checkVisibility() &&
          !submissions.length,
        "Temporary WebGL block should show recovery advice and collapsed feedback",
      );
      await act(() => details.querySelector("summary").click());
      const message = reportField().value;
      check(
        details.open &&
          reportField().checkVisibility() &&
          message === formatMapFailureMessage(failure),
        "Expanding the report lost the original diagnostics",
      );
      await act(() => container.querySelector(".feedback-submit").click());
      const sent = submissions.pop();
      check(
        sent?.kind === "map-error" && sent.message === message,
        "Expanded WebGL report could not be submitted",
      );
      await unmount();
    }
    const disabled = "WebGL disabled, see about:support for why";
    const policy = "disabled by site settings policy.";
    const disabledProbe = { ...blockedProbe, creationErrors: [disabled] };
    for (const failure of [
      creationFailure(disabled),
      creationFailure(policy),
      {
        ...normal,
        diagnostics: {
          ...normal.diagnostics,
          webgl1: { map: disabledProbe },
          webgl2: { map: disabledProbe },
        },
      },
    ]) {
      root = createRoot(container);
      await act(() => root.render(createElement(MapUnavailable, { failure })));
      const summary = container.querySelector("summary");
      check(
        container.innerText.includes("isključen WebGL") &&
          container.innerText.includes("u drugom pregledniku") &&
          !container.innerText.includes("pošaljite prijavu") &&
          summary?.textContent === "Tehnički podaci i prijava greške" &&
          !container.querySelector(".recovery-countdown") &&
          !reportField().checkVisibility(),
        "Disabled WebGL should give browser advice without requesting a report",
      );
      await act(() => summary.click());
      check(
        reportField().checkVisibility() &&
          reportField().value === formatMapFailureMessage(failure) &&
          !container.querySelector(".feedback-submit").disabled,
        "Technical details should still allow optional feedback",
      );
      await unmount();
    }
    root = createRoot(container);
    await act(() =>
      root.render(
        createElement(MapUnavailable, {
          failure: {
            ...normal,
            diagnostics: {
              ...normal.diagnostics,
              webgl2: { map: disabledProbe },
            },
          },
        }),
      ),
    );
    check(
      container.innerText.includes("Došlo je do greške"),
      "A working WebGL version was reported as disabled",
    );
    await unmount();
    passed.push(
      "Temporary WebGL blocks show retry advice and expandable reports",
      "Disabled WebGL suggests another browser without requesting feedback",
    );

    for (const scenario of [
      "constructor",
      "allocation",
      "context loss",
      "atlas",
    ]) {
      const lost = scenario === "context loss";
      const failureStage =
        scenario === "constructor" ? "map-constructor" : "map-layers";
      if (failureStage === "map-constructor")
        window.maplibregl.Map = class {
          constructor() {
            throw new Error("Injected constructor failure");
          }
        };
      else if (scenario === "atlas") {
        realMap();
        // Atlas sizing first needs a 2D context to measure route labels.
        vehicleModule.VehicleLayer = class extends originalVehicleLayer {
          ensureAtlas() {
            withoutCanvas2D(() => super.ensureAtlas());
          }
        };
      } else {
        realMap();
        marker.prototype.onAdd = function (map, gl) {
          if (lost) gl.getExtension("WEBGL_lose_context").loseContext();
          else gl.createShader = () => null;
          originalOnAdd.call(this, map, gl);
        };
      }
      await mount();
      await waitFor(
        () => container.querySelector("textarea"),
        "failure feedback",
        lost ? 12000 : 5000,
      );
      const report = parseReport(reportField().value);
      check(
        report.diagnostics.failureStage === failureStage,
        "Failure stage was misreported",
      );
      check(
        report.initialization.mapPreviouslyRendered === false,
        "Startup failure incorrectly reported a working map",
      );
      if (scenario === "atlas") {
        check(
          report.initialization.step === "vehicle layers" &&
            report.error.message ===
              "Could not create 2D context for marker label measurement" &&
            !report.initialization.contextLossObserved,
          "Unexpected marker canvas report: " + JSON.stringify(report.error),
        );
        passed.push(
          "Feedback identifies a missing 2D context during marker label measurement",
        );
      } else if (failureStage === "map-layers") {
        check(
          report.initialization.step === "vehicle layers" &&
            report.error.contextLost === lost &&
            report.initialization.contextLossObserved === lost &&
            report.initialization.contextRestorationObserved === false &&
            /^Could not (allocate|compile) marker vertex shader/.test(
              report.error.message,
            ),
          "Unexpected layer failure: " +
            JSON.stringify([report.initialization, report.error]),
        );
      } else {
        check(
          report.initialization.step === "map constructor" &&
            report.error.message.includes("Injected"),
          "Original constructor failure was lost",
        );
      }
      check(
        !container.querySelector("button.feedback-submit").disabled,
        "Generated report cannot be submitted",
      );
      check(
        new URL(socket.url).searchParams.get("appUpdates") === "1",
        "Map failure prevented the update connection",
      );
      const before = pageFetches;
      // Only force the rollout decision. MapLibre needs unique random worker IDs.
      await act(async () => {
        Math.random = () => 0.05;
        try {
          socket.emit("message", {
            type: "app-version",
            version: "b".repeat(20),
          });
        } finally {
          Math.random = original.random;
        }
      });
      check(
        pageFetches === before + 1,
        "Untouched failure feedback prevented update recovery",
      );
      if (scenario === "constructor" || scenario === "atlas") {
        const description = container.querySelector(
          ".feedback-description textarea",
        );
        const details = reportField().value;
        if (scenario === "constructor") {
          container.style.width = "960px";
          check(
            description.offsetWidth === 576 &&
              reportField().offsetHeight >= 150,
            "Unexpected desktop map feedback dimensions",
          );
          check(
            [
              description,
              reportField(),
              container.querySelector(".feedback-email"),
            ].every((field) => getComputedStyle(field).fontSize === "14px"),
            "Map feedback fields should use the original font size",
          );
          container.style.width = "320px";
          check(
            container.scrollWidth <= 320,
            "Map feedback overflows a narrow screen",
          );
          container.style.width = "500px";
        }
        const note = "Karta se zamrznula nakon povećavanja.";
        if (scenario === "atlas") {
          const setter = Object.getOwnPropertyDescriptor(
            HTMLTextAreaElement.prototype,
            "value",
          ).set;
          await act(async () => {
            setter.call(description, note);
            description.dispatchEvent(new Event("input", { bubbles: true }));
          });
        }
        await act(async () =>
          container.querySelector("button.feedback-submit").click(),
        );
        const sent = submissions.pop();
        check(
          sent?.kind === "map-error" &&
            sent.message ===
              (scenario === "atlas" ? note + "\n\n" : "") + details,
          "Optional description or technical details were lost",
        );
        check(
          !description.value && !reportField().value,
          "Sent feedback was not cleared",
        );
      }
      await unmount();
      marker.prototype.onAdd = originalOnAdd;
      vehicleModule.VehicleLayer = originalVehicleLayer;
    }
    passed.push(
      "Map reports submit with or without a separate user description",
      "Constructor and custom-renderer failures show submittable diagnostics and still receive startup updates",
    );

    realMap();
    let interrupted = false;
    marker.prototype.onAdd = (map, gl) => {
      marker.prototype.onAdd = originalOnAdd;
      const extension = gl.getExtension("WEBGL_lose_context");
      map.once("webglcontextlost", () => {
        interrupted = true;
        setTimeout(() => extension.restoreContext(), 0);
      });
      extension.loseContext();
      throw new Error("Context lost during marker initialization");
    };
    await mount();
    await waitFor(
      () => interrupted && map.loaded() && map.getLayer("vehicle-trajectories"),
      "recovery after interrupted layer initialization",
    );
    check(
      map.getLayer("vehicle-markers") && !container.querySelector("textarea"),
      "Transient initialization loss left the map unavailable",
    );
    passed.push("WebGL loss during initial layer setup recovers");
    const rendered = map.once("render");
    map.triggerRepaint();
    await rendered;
    marker.prototype.onAdd = function (map, gl) {
      gl.getExtension("WEBGL_lose_context").loseContext();
      originalOnAdd.call(this, map, gl);
    };
    const nextLoss = map
      .getCanvas()
      .getContext("webgl2")
      .getExtension("WEBGL_lose_context");
    const lostAgain = map.once("webglcontextlost");
    nextLoss.loseContext();
    await lostAgain;
    await new Promise((resolve) => setTimeout(resolve, 0));
    nextLoss.restoreContext();
    await waitFor(
      () => container.querySelector("textarea"),
      "failed layer restoration",
      12000,
    );
    const restoredReport = parseReport(reportField().value);
    check(
      restoredReport.initialization.step === "vehicle layers" &&
        restoredReport.initialization.mapPreviouslyRendered === true &&
        restoredReport.initialization.contextRestorationObserved === true &&
        restoredReport.error.contextLost === true &&
        restoredReport.error.message.includes("marker vertex shader"),
      "A second loss during restoration hid the shader error or earlier render",
    );
    passed.push("Failed layer restoration preserves the previous render flag");
    marker.prototype.onAdd = originalOnAdd;
    await unmount();

    vehicleModule.VehicleLayer = class extends originalVehicleLayer {
      constructor(map, options) {
        super(map, options);
        layer = this;
        callbacks = options;
      }
    };
    await mount();
    await waitFor(() => layer, "vehicle layer before pixel ratio change");
    const firstFrame = map.once("render");
    map.triggerRepaint();
    await firstFrame;
    layer.atlasDpr = -1; // Force atlas rebuilding on the next frame.
    await act(async () => withoutCanvas2D(() => map.redraw()));
    await waitFor(() => reportField(), "atlas rebuild feedback");
    const redrawReport = parseReport(reportField().value);
    check(
      redrawReport.initialization.step === "marker rendering" &&
        redrawReport.initialization.mapPreviouslyRendered === true &&
        redrawReport.error.message.includes("marker label measurement"),
      "A later marker canvas failure bypassed feedback",
    );
    passed.push("Marker canvas failures during redraw offer feedback");
    await unmount();
    const setHidden = (hidden) => {
      if (hidden) {
        Object.defineProperty(document, "visibilityState", {
          configurable: true,
          value: "hidden",
        });
      } else {
        delete document.visibilityState;
      }
      document.dispatchEvent(new Event("visibilitychange"));
    };
    const feed = (present, trip = "first", route = 2, shape = "a") => ({
      timestamp: Date.now() / 1000,
      activeStaticKey: "recovery-test",
      vehicles: {
        vehicleIds: present ? ["102202"] : [],
        tripIds: present ? [trip] : [],
        blockIds: present ? ["206"] : [],
        routeIds: present ? [route] : [],
        shapeIds: present ? [shape] : [],
        timestamps: present ? [0] : [],
        compressedLats: present ? [[0]] : [],
        compressedLons: present ? [[0]] : [],
        directionDegrees: present ? [null] : [],
      },
    });
    // Simulate Chromium refusing new WebGL contexts, then allowing them
    // again. The active socket should supply the first restored frame.
    const proto = HTMLCanvasElement.prototype;
    const getContext = proto.getContext;
    let creationError = blocked;
    let attempts = 0;
    let probes = 0;
    layer = null;
    proto.getContext = function (type, options) {
      if (type === "webgl" || type === "webgl2") {
        if (this.classList.contains("maplibregl-canvas")) {
          attempts++;
        }
        if (this.width === 1 && this.height === 1) {
          probes++;
        }
        if (creationError) {
          this.dispatchEvent(
            new WebGLContextEvent("webglcontextcreationerror", {
              statusMessage: creationError,
            }),
          );
          return null;
        }
      }
      return getContext.call(this, type, options);
    };
    try {
      await mount();
      await waitFor(
        () => container.querySelector("details"),
        "temporary WebGL block",
      );
      const details = container.querySelector("details");
      const socketCount = sockets.length;
      const initialAttempts = attempts;
      await act(async () => socket.emit("message", feed(false)));
      await act(async () => socket.emit("message", feed(true)));
      const countdown = () => container.querySelector(".recovery-countdown");
      await waitFor(
        () => countdown()?.textContent === "1:59",
        "first second of the estimated wait",
      );
      // Simulate spending more than two minutes in the background. The
      // estimate should expire on return, but retries must continue.
      const realNow = Date.now;
      try {
        setHidden(true);
        Date.now = () => realNow() + 121000;
        await act(() => setHidden(false));
        check(
          !countdown() && container.innerText.includes("dulje od očekivanog"),
          "The estimate restarted or froze after a long background stay",
        );
      } finally {
        Date.now = realNow;
      }
      const probesAtExpiry = probes;
      await waitFor(
        () => probes > probesAtExpiry,
        "automatic WebGL retry after the estimate expired",
        7000,
      );
      check(
        attempts === initialAttempts && !layer,
        "Rebuilt MapLibre while still blocked",
      );
      details.querySelector("summary").click();
      const before = probes;
      creationError = null;
      setHidden(true);
      setHidden(false);
      check(probes === before && details.open, "Recovery interrupted feedback");
      setHidden(true);
      details.querySelector("summary").click();
      await new Promise((resolve) => setTimeout(resolve, 30));
      check(probes === before, "Recovery probed a hidden tab");
      details.querySelector("summary").click();
      setHidden(false);
      check(probes === before && details.open, "Recovery interrupted feedback");
      // Only the toggle event can resume the paused retry loop here.
      details.querySelector("summary").click();
      await waitFor(
        () => layer?.lastRendered[0]?.vehicle?.vehicleId === "102202",
        "automatic recovery with the latest feed",
      );
      check(
        sockets.length === socketCount &&
          attempts === initialAttempts + 1 &&
          !container.querySelector(".map-unavailable"),
        "Automatic recovery duplicated the socket or map",
      );
      const after = probes;
      setHidden(true);
      setHidden(false);
      check(probes === after, "WebGL checks continued after recovery");
      passed.push(
        "Temporary WebGL blocks retry automatically without interrupting feedback or reconnecting",
      );
      // A working map fails, then the temporary block becomes a policy
      // restriction. The report must remember the earlier frame.
      creationError = blocked;
      await act(async () =>
        callbacks.onCanvasError(new Error("Canvas failed")),
      );
      await waitFor(
        () => container.querySelector("details"),
        "temporary block after a rendered frame",
      );
      creationError = policy;
      await waitFor(
        () => container.innerText.includes("isključen WebGL"),
        "permanent WebGL failure after a temporary block",
      );
      const policyReport = parseReport(reportField().value);
      check(
        !reportField().checkVisibility() &&
          policyReport.initialization.mapPreviouslyRendered &&
          policyReport.diagnostics.webgl2.map.creationErrors.includes(
            creationError,
          ),
        "Retry lost the previous render flag or the new restriction",
      );
      passed.push(
        "A policy restriction replaces automatic retries with updated feedback",
      );
    } finally {
      proto.getContext = getContext;
      delete document.visibilityState;
      await unmount();
    }
    layer = null;
    await mount();
    await act(async () =>
      socket.emit("message", { type: "app-version", version: meta.content }),
    );
    await waitFor(() => layer, "vehicle layer");
    const pageHeight = document.documentElement.scrollHeight;
    await act(async () =>
      container.querySelector('button[title="Filtar"]').click(),
    );
    check(
      container
        .querySelector(".overlay")
        .textContent.includes("Podaci o linijama još nisu dostupni."),
      "Filter without feed data did not show its unavailable message in a dialog",
    );
    check(
      getComputedStyle(container.querySelector(".overlay")).position ===
        "fixed" && document.documentElement.scrollHeight === pageHeight,
      "Opening the filter without feed data added page overflow",
    );
    await act(async () =>
      container.querySelector(".overlay-close-button").click(),
    );
    check(
      !container.querySelector(".overlay"),
      "Unavailable filter dialog could not close",
    );
    await act(async () =>
      container.querySelector('button[title="Filtar"]').click(),
    );
    await act(async () => socket.emit("message", feed(true)));
    await waitFor(
      () => container.querySelectorAll(".filter-checkbox").length === 2,
      "filter routes arriving while the dialog is open",
    );
    await act(async () =>
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })),
    );
    check(
      !container.querySelector(".overlay"),
      "Loaded filter dialog could not close with Escape",
    );
    await act(async () => callbacks.onVehicleClick(layer.vehicles[0]));
    await waitFor(() => layer.selectedShape?.id === "a", "selected shape");
    check(
      layer.selectedVehicle === layer.vehicles[0],
      "Clicked vehicle was not passed to the renderer",
    );
    const gl = map.getCanvas().getContext("webgl2");
    const loss = gl.getExtension("WEBGL_lose_context");
    const errors = [];
    const recordError = (event) => errors.push(event.error.message);
    map.on("error", recordError);
    for (const route of [3, 2]) {
      const previousLayer = layer;
      const shape = route === 3 ? "b" : "a";
      const lost = map.once("webglcontextlost");
      loss.loseContext();
      await lost;
      // Let the browser finish dispatching the cancelable loss event.
      await new Promise((resolve) => setTimeout(resolve, 0));
      await act(async () =>
        socket.emit("message", feed(true, "new", route, shape)),
      );
      loss.restoreContext();
      await waitFor(() => layer !== previousLayer, "rebuilt vehicle layers");
      await waitFor(
        () => layer.selectedShape?.id === shape,
        "latest vehicle shape",
      );
      await waitFor(
        () =>
          map.loaded() &&
          layer.lastRendered[0]?.vehicle === layer.selectedVehicle,
        "restored map to render the selected vehicle",
      );
      check(
        layer.highlightedRouteId === route &&
          layer.selectedVehicle === layer.vehicles[0] &&
          layer.vehicles[0].routeId === route,
        "Restored map lost the selected vehicle or used stale data",
      );
      check(
        map.getLayersOrder().join(",") ===
          "collision-proxy,vehicle-trajectories,vehicle-markers" &&
          map.hasImage("ghost-marker") &&
          map.getSource("collision-proxy"),
        "Restored map lost layers, ordering or collision data",
      );
      check(
        layer.markerLayer.program &&
          layer.trajectoryLayer.program &&
          gl.isProgram(layer.markerLayer.program) &&
          gl.isProgram(layer.trajectoryLayer.program),
        "Restored custom layers lack valid WebGL programs",
      );
    }
    map.off("error", recordError);
    check(!errors.length, "Map errors during recovery: " + errors.join(", "));
    passed.push(
      "Repeated WebGL recovery restores vehicle layers, live updates and selection",
    );
    // The browser can restore WebGL while MapLibre's style reload is still
    // waiting for an animation frame in a background tab.
    const beforeHiding = layer;
    const requestFrame = window.requestAnimationFrame;
    const pendingFrames = [];
    const lostBeforeHiding = map.once("webglcontextlost");
    loss.loseContext();
    await lostBeforeHiding;
    try {
      setHidden(true);
      window.requestAnimationFrame = (callback) =>
        -pendingFrames.push(callback);
      const restored = map.once("webglcontextrestored");
      await new Promise((resolve) => setTimeout(resolve, 0));
      loss.restoreContext();
      await restored;
      await new Promise((resolve) => setTimeout(resolve, 10400));
      check(
        pendingFrames.length &&
          layer === beforeHiding &&
          !container.querySelector(".map-unavailable"),
        "Hidden map timed out while waiting for a frame after WebGL restoration",
      );
    } finally {
      window.requestAnimationFrame = requestFrame;
      setHidden(false);
      for (const callback of pendingFrames)
        window.requestAnimationFrame(callback);
    }
    await waitFor(
      () =>
        layer !== beforeHiding &&
        map.loaded() &&
        layer.lastRendered[0]?.vehicle === layer.selectedVehicle,
      "vehicle rendering after the tab became visible",
    );
    passed.push(
      "Background WebGL restoration waits for visible animation frames",
    );
    await act(async () => socket.emit("message", feed(false)));
    check(
      layer.selectedVehicle === null,
      "Feed gap retained a stale selected marker",
    );
    check(layer.highlightedRouteId === 2, "Feed gap lost route highlight");
    check(
      !container.querySelector(".filter-ctrl .no-markers"),
      "Empty feed incorrectly triggered the filter warning",
    );
    await act(async () => socket.emit("message", feed(true, "second", 3, "b")));
    await waitFor(
      () => layer.selectedShape?.id === "b",
      "returned vehicle shape",
    );
    check(
      layer.highlightedRouteId === 3 &&
        layer.selectedVehicle === layer.vehicles[0],
      "Selection did not recover across gap and route/trip change",
    );
    await act(async () => socket.emit("message", feed(false)));
    await act(async () => callbacks.onNothingClick());
    await act(async () => socket.emit("message", feed(true)));
    check(
      layer.highlightedRouteId === null && layer.selectedVehicle === null,
      "Explicit deselection was forgotten",
    );
    // The map must age without receiving another WebSocket message.
    const now = Date.now;
    const outageStart = now();
    try {
      Date.now = () => outageStart;
      const healthyFeed = feed(true);
      healthyFeed.vehicles.reportDelays = [8];
      await act(async () => socket.emit("message", healthyFeed));
      await act(async () => callbacks.onVehicleClick(layer.vehicles[0]));
      check(layer.feedAge === 0, "Healthy feed already aged");
      Date.now = () => outageStart + 120000;
      await act(
        async () => new Promise((resolve) => setTimeout(resolve, 5100)),
      );
      check(
        layer.feedAge === 90,
        "No-message outage did not age marker colors through the timer",
      );
      check(
        container
          .querySelector(".vehicle-delay-tooltip")
          .textContent.includes("2 min 8 s"),
        "Tooltip did not age alongside marker colors without messages",
      );
      const recoveredFeed = feed(true);
      recoveredFeed.vehicles.reportDelays = [8];
      await act(async () => socket.emit("message", recoveredFeed));
      check(
        layer.feedAge === 0 &&
          !container.querySelector(".vehicle-delay-tooltip"),
        "Fresh feed did not recover marker colors and tooltip",
      );
    } finally {
      Date.now = now;
    }
    passed.push(
      "Vehicle colors and delay tooltip age without messages and recover with a fresh feed",
    );
    // Ordinary MapLibre errors must not replace a working map with diagnostics.
    await act(async () =>
      map.fire("error", { error: new Error("Tile unavailable") }),
    );
    check(
      !container.querySelector(".map-unavailable"),
      "Tile failure triggered the fatal error screen",
    );
    passed.push(
      "Real map selection recovers after a feed gap, follows the new route/shape and respects explicit deselection",
    );
    // A loss that starts in a hidden tab must still time out once visible.
    const lostWhileHidden = map.once("webglcontextlost");
    let visibleAt;
    try {
      setHidden(true);
      loss.loseContext();
      await lostWhileHidden;
      // Counting this hidden time would show feedback before nine visible seconds.
      await new Promise((resolve) => setTimeout(resolve, 1500));
    } finally {
      visibleAt = performance.now();
      setHidden(false);
    }
    await waitFor(
      () => container.querySelector("textarea"),
      "feedback after permanent context loss",
      12000,
    );
    // Check the first appearance, allowing a small margin for clock precision.
    const visibleMs = performance.now() - visibleAt;
    check(
      visibleMs >= 9900,
      `Recovery feedback appeared too early after ${Math.round(visibleMs)} visible ms`,
    );
    const report = parseReport(reportField().value);
    check(
      report.error.message.includes("WebGL context recovery timed out") &&
        report.initialization.step === "context recovery" &&
        report.initialization.mapPreviouslyRendered === true &&
        report.initialization.contextLossObserved === true &&
        report.initialization.contextRestorationObserved === false &&
        !container.querySelector("button.feedback-submit").disabled,
      "Unrecoverable context loss did not produce submittable feedback",
    );
    passed.push("Permanent WebGL loss offers a feedback report");
    await unmount();
    return passed;
  } finally {
    await unmount();
    window.maplibregl.Map = original.Map;
    window.WebSocket = original.WebSocket;
    window.fetch = original.fetch;
    Math.random = original.random;
    marker.prototype.onAdd = originalOnAdd;
    vehicleModule.VehicleLayer = originalVehicleLayer;
    meta.remove();
    container.remove();
  }
};
