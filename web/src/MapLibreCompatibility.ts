import { getWorkerUrl, setWorkerUrl } from "maplibre-gl";

// Keep this self-contained. MapLibre's workers run it in their own JS realm.
function installPolyfills() {
  if (typeof Object.hasOwn !== "function") {
    Object.defineProperty(Object, "hasOwn", {
      configurable: true,
      writable: true,
      value(object: object, key: PropertyKey) {
        return Object.prototype.hasOwnProperty.call(object, key);
      },
    });
  }

  if (typeof Array.prototype.at !== "function") {
    Object.defineProperty(Array.prototype, "at", {
      configurable: true,
      writable: true,
      value(this: ArrayLike<unknown>, index: number) {
        const length = Math.min(
          Math.max(Math.trunc(+this.length) || 0, 0),
          Number.MAX_SAFE_INTEGER,
        );
        const offset = Math.trunc(+index) || 0;
        const position = offset < 0 ? length + offset : offset;
        if (position >= 0 && position < length) return this[position];
      },
    });
  }
}

if (
  typeof Object.hasOwn !== "function" ||
  typeof Array.prototype.at !== "function"
) {
  installPolyfills();
  // Run before MapLibre handles its first request, including in replacement workers.
  const worker = new Blob(
    [
      `"use strict"; (${installPolyfills})(); importScripts(${JSON.stringify(getWorkerUrl())});`,
    ],
    { type: "text/javascript" },
  );
  setWorkerUrl(URL.createObjectURL(worker));
}
