import { expect } from "@playwright/test";

// Notes everything that goes wrong in a page: console errors, crashes, failed requests and error answers.
export class Watch {
  constructor(page) {
    this.found = [];
    this.allowed = [];
    this.waiting = new Set(); // calls to the API that have no answer yet

    page.on("console", (m) => m.type() === "error" && this.found.push(`Console error: ${m.text()} at ${m.location().url}`));
    page.on("pageerror", (error) => this.found.push(`Page crashed: ${error.message}`));
    page.on("response", (r) => r.status() >= 400 && this.found.push(`Answer ${r.status()}: ${r.request().method()} ${r.url()}`));

    page.on("request", (r) => ["fetch", "xhr"].includes(r.resourceType()) && this.waiting.add(r));
    page.on("requestfinished", (r) => this.waiting.delete(r));
    page.on("requestfailed", (r) => {
      this.waiting.delete(r);
      const reason = r.failure()?.errorText;
      // The browser reports this when a test leaves a page before a request has finished. The app did nothing wrong.
      if (reason !== "net::ERR_ABORTED") this.found.push(`Request failed (${reason}): ${r.method()} ${r.url()}`);
    });
  }

  // For an error that a test causes on purpose
  allow(pattern) {
    this.allowed.push(pattern);
  }

  get problems() {
    return this.found.filter((text) => !this.allowed.some((pattern) => pattern.test(text)));
  }

  // Waits until every API call of the page has an answer
  async settled() {
    await expect.poll(() => [...this.waiting].map((r) => `${r.method()} ${r.url()}`), { message: "API calls still waiting for an answer" }).toEqual([]);
  }
}
