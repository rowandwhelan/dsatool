import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { preview } from "vite";

const server = await preview({ preview: { host: "127.0.0.1", port: 0, open: false } });
const base = server.resolvedUrls.local[0];
const errors = [];
let browser;

async function open(options) {
  const page = await browser.newPage({ baseURL: base, viewport: { width: 1366, height: 844 }, ...options });
  page.setDefaultTimeout(20000);
  page.on("pageerror", (err) => errors.push(`${page.url()} ${err.message}`));
  page.on("response", (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`));
  await page.route("**/*", (route) => {
    const url = route.request().url();
    return url.startsWith(base) || url.startsWith("data:") ? route.continue() : route.abort();
  });
  const el = (selector) => page.locator(selector);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const select = (name) => page.getByRole("radio", { name, exact: true }).check();
  const ready = async () => {
    await el("main h1").first().waitFor();
    if (await el("body[data-page=home]").count()) await el(".ranking").waitFor();
    await page.waitForFunction(() => !document.querySelector("main .bone"));
    await page.evaluate(() => document.fonts.ready);
  };
  const visit = async (path) => {
    await page.goto(path);
    await ready();
  };
  /** Removes the data inside pages, so that every file has to be downloaded. */
  const withoutData = () =>
    page.route(
      (url) => url.href.startsWith(base) && url.pathname.endsWith("/"),
      async (route) => {
        const response = await route.fetch();
        const body = (await response.text())
          .replace(/<script type="application\/json" data-file=.*?<\/script>/gs, "")
          .replace(/<main id="app">.*<\/main>/s, '<main id="app"></main>');
        await route.fulfill({ response, body });
      },
    );
  async function layout() {
    const clipped = await page.evaluate(() =>
      [
        document.documentElement,
        ...document.querySelectorAll(
          ".scroll,.panel,.card,.chart,.segments,.summary,.head,.readout,.trace b,.trace button,.farm-chart,.drop-results,.ship-count,.blueprint-value,.drawing,.chips,.picks label,td,th",
        ),
      ]
        .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 1)
        .map((e) => [e.className || e.tagName, e.textContent.slice(0, 30), e.scrollWidth - e.clientWidth]),
    );
    assert.deepEqual(clipped, [], page.url() + " " + JSON.stringify(clipped));
  }
  return { page, el, button, select, ready, visit, layout, withoutData };
}

const PATHS = [
  "/",
  "blueprint/",
  "ships/",
  "prices/",
  "economy/",
  "farming/",
  "drops/",
  "weapons/",
  "resources/",
  "changelog/",
  "privacyPolicy.html",
  "404.html",
];
const widths = [320, 390, 768, 1000, 1366, 1700];
async function checkWidths() {
  for (let width; (width = widths.shift());) {
    const { page, el, select, ready, visit, layout } = await open({ viewport: { width, height: 844 } });
    for (const path of PATHS) {
      await visit(path);
      assert.equal(await el("main [role=alert]").count(), 0, path);
      await layout();
      const links = el("#rail nav a");
      assert.equal(await links.count(), 9);
      const current = el("#rail nav [aria-current]");
      if (await current.count()) {
        const box = await current.boundingBox();
        assert.ok(box.x >= -1 && box.x + box.width <= width + 1, `The current tool is out of view on ${path}`);
        assert.ok(box.height >= 44);
      }
      // A name must never break inside a word.
      const broken = await page.evaluate(() =>
        [...document.querySelectorAll(".item > span:last-child")].flatMap((e) => {
          const text = [...e.childNodes].find((n) => n.nodeType === 3 && n.length > 1);
          return [...(text?.data.matchAll(/\S{1,11}(?!\S)(?<!\S{12})/g) ?? [])].flatMap(({ 0: word, index }) => {
            const range = document.createRange();
            range.setStart(text, index);
            range.setEnd(text, index + word.length);
            return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1 ? [word] : [];
          });
        }),
      );
      assert.deepEqual(broken, [], path);
      if (path === "/") {
        for (const board of ["Ammo use", "Most collected"]) {
          await select(board);
          await ready();
          await layout();
        }
      }
    }
    console.log("Layout passed at", width);
    await page.close();
  }
}

async function checkCalculator() {
  const { page, el, button, select, ready, visit, layout } = await open();
  await visit("/");
  const total = async (i) => el(".summary dd").nth(i).innerText();
  const text = await el(".workbench").innerText();
  assert.doesNotMatch(text, /unknown|estimate|at least|N\/A|wiki|does not publish/i);
  assert.deepEqual([await total(0), await total(1), await total(2)], ["28", "15,000", "1,867"]);

  // The hull bar and the number fields change the same ship.
  const bar = page.getByRole("slider", { name: "Thrusters on the hull" });
  const box = await bar.boundingBox();
  await page.mouse.move(box.x + box.width * 0.3, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + 10, { steps: 4 });
  await page.mouse.up();
  assert.equal(await page.getByLabel("Thrusters", { exact: true }).inputValue(), "20");
  assert.equal(await total(0), "20");
  await bar.press("ArrowLeft");
  assert.equal(await total(0), "21");
  // The answer that players use the tool for: how many thrusters reach top speed.
  await page.getByLabel("Thrusters", { exact: true }).fill("5");
  assert.match(await el(".card.hull").innerText(), /Thrusters for top speed\s+Use them\s*12/);
  await button("Use them").click();
  assert.match(await el(".card.hull").innerText(), /Top speed\s+60 of 60/);
  await button("Increase Width").click();
  assert.equal(await page.getByLabel("Width", { exact: true }).inputValue(), "31");
  await page.getByLabel("Width", { exact: true }).fill("0");
  assert.match(await el(".fight > p").innerText(), /width/);
  await button("Reset").click();
  assert.equal(await total(0), "28");

  // Every ammo and cannon gives a result.
  for (const group of ["Ammo", "Cannon"]) {
    const choices = page.getByRole("group", { name: group, exact: true }).getByRole("radio");
    for (let i = 0; i < (await choices.count()); i++) {
      await choices.nth(i).check();
      assert.match(await total(2), /^[1-9][\d,]*( to [\d,]+)?$/, `${group} ${i}`);
      await layout();
    }
  }
  await button("Reset").click();
  await select("Beta Sniper");
  await page.getByLabel("Bounces", { exact: true }).fill("2");
  assert.equal(await total(2), "2,333 to 3,733");
  await select("Within 2 blocks");
  assert.equal(await total(2), "700 to 1,400");

  await button("Add battery").click();
  await page.getByLabel("Tanks 2", { exact: true }).fill("4");
  await page.getByLabel("Active projectors").selectOption("1");
  assert.equal(await total(1), "9,000");
  await layout();

  // A refresh, another page and Back must all keep the ship.
  await page.waitForFunction(() => /projector=1/.test(location.search));
  const shared = page.url();
  await page.reload();
  await ready();
  assert.equal(await total(1), "9,000");
  await visit("drops/");
  await page.goBack();
  await ready();
  assert.equal(page.url(), shared);
  assert.equal(await total(1), "9,000");
  // Other choices on the page share the address without disturbing the ship.
  await select("Ammo use");
  assert.match(page.url(), /board=weapons/);
  await button("Reset").click();
  await page.waitForFunction(() => location.search === "?board=weapons");
  await select("Most traded");
  // Old calculator addresses still work.
  await page.goto("calculator/?w=45");
  await page.waitForURL((url) => url.pathname === "/" && url.search === "?w=45");
  await ready();
  assert.equal(await page.getByLabel("Width", { exact: true }).inputValue(), "45");

  // Copy straight after a change, before the address bar has caught up. The button must not change size.
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const copy = el(".copy-link");
  const before = await copy.boundingBox();
  await page.evaluate(() => {
    document.querySelector('.picks input[aria-label="Punch"]').click();
    return new Promise(requestAnimationFrame).then(() => document.querySelector(".copy-link").click());
  });
  await page.waitForFunction(() => document.querySelector(".copy-link .button-text").textContent === "Copied");
  assert.deepEqual(await copy.boundingBox(), before);
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), new URL("?w=45&ammo=punch", base).href);
  console.log("Calculator passed");
  await page.close();
}

async function checkHome() {
  const { page, el, button, select, ready, visit, withoutData } = await open();
  await visit("/");
  const prices = await page.evaluate(() => fetch("/data/prices.json").then((r) => r.json()));
  assert.equal(await el(".ranking tbody tr").count(), prices.prices.length, "The ranking must show every traded item");

  // Point at a price line to read it.
  const spark = el(".ranking .spark").first();
  await spark.scrollIntoViewIfNeeded();
  const line = await spark.boundingBox();
  await page.mouse.move(line.x + 8, line.y + 12);
  const first = await el(".spark-tip").innerText();
  assert.match(first, /flux\s+\w{3} \d+, \d{4}/);
  await page.mouse.move(line.x + line.width - 8, line.y + 12);
  assert.notEqual(await el(".spark-tip").innerText(), first);
  await page.mouse.move(0, 0);
  assert.equal(await el(".spark-tip").count(), 0);

  const activity = el(".activity .chart");
  const days = async () => Number(await activity.getAttribute("aria-valuemax"));
  assert.equal(await days(), 30);
  await activity.press("Home");
  assert.equal(await activity.getAttribute("aria-valuenow"), "1");
  const plot = await el(".activity .u-over").boundingBox();
  await page.mouse.move(plot.x + plot.width * 0.2, plot.y + 40);
  await page.mouse.down();
  await page.mouse.move(plot.x + plot.width * 0.6, plot.y + 40, { steps: 5 });
  await page.mouse.up();
  await button("Show all days").waitFor();
  assert.ok((await days()) < 20);
  await button("Show all days").click();
  assert.equal(await days(), 30);
  await select("1 year");
  assert.ok((await days()) > 300);

  for (const [name, target, content] of [
    ["Most traded", "/prices/?item=", ".converter"],
    ["Ammo use", "/weapons/?lines=", ".trace"],
    ["Most collected", "/farming/?item=", ".farm-chart"],
  ]) {
    await select(name);
    await ready();
    const row = el(".ranking tbody tr").first();
    const destination = await row.locator("a").first().getAttribute("href");
    assert.ok(destination.startsWith(target));
    // The whole row is the target, not only the name.
    await row.locator("td").last().click();
    await el(content).first().waitFor();
    assert.equal(page.url(), new URL(destination, base).href);
    await page.goBack();
    await ready();
    assert.ok(await page.getByRole("radio", { name, exact: true }).isChecked());
  }

  // One failed file must not take the rest of the page with it, and must recover.
  await withoutData();
  await page.route("**/data/prices.json", (route) => route.abort());
  await page.goto("/");
  await el(".ranking [role=alert]").waitFor();
  await activity.waitFor();
  await el(".supply").first().waitFor();
  await page.unroute("**/data/prices.json");
  await button("Try again").click();
  await el(".ranking tbody tr").first().waitFor();
  console.log("Home passed");
  await page.close();

  const touch = await open({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  await touch.visit("economy/");
  const chart = touch.el(".chart");
  const bounds = await chart.boundingBox();
  const end = await chart.getAttribute("aria-valuemax");
  await touch.page.touchscreen.tap(bounds.x + 80, bounds.y + 100);
  await touch.page.waitForFunction((last) => document.querySelector(".chart")?.getAttribute("aria-valuenow") !== last, end);
  assert.equal(
    await touch
      .el(".trace")
      .first()
      .evaluate((e) => getComputedStyle(e).animationName),
    "none",
  );
  await touch.page.close();
  console.log("Touch and reduced motion passed");
}

async function checkData() {
  const { page, el, button, select, ready, visit, layout, withoutData } = await open();
  // Economy
  await visit("economy/?items=1,1,5,99999999");
  assert.equal(await el(".trace").count(), 2);
  await button("Remove Iron").click();
  assert.equal(await el(".trace").count(), 1);
  // A row that is no longer selected keeps its empty checkbox.
  const box = el("tbody tr").first().locator(".swatch");
  assert.notEqual(await box.evaluate((e) => getComputedStyle(e).borderTopColor), "rgba(0, 0, 0, 0)");
  await button("Scanners").click();
  await ready();
  await page.waitForFunction(() => document.querySelectorAll(".trace").length === 3);
  await visit("economy/?items=1,2,4,5,6,226");
  assert.equal(await el(".trace").count(), 6);
  assert.ok(await el("tbody button:disabled").count());
  await page.getByLabel("Log scale").check();
  await layout();
  await page.getByLabel("From").fill("2026-01-01");
  await page.getByLabel("to", { exact: true }).fill("2026-01-31");
  await page.waitForFunction(() => document.querySelector(".chart").getAttribute("aria-valuemax") === "31");
  assert.match(page.url(), /from=2026-01-01&to=2026-01-31/);
  await select("30 days");
  await page.waitForFunction(() => document.querySelector(".chart").getAttribute("aria-valuemax") === "30");
  assert.doesNotMatch(page.url(), /from=/);
  await button("Clear all").click();
  await el(".plot-empty").waitFor();

  // Weapons
  await visit("weapons/?lines=Standard%20Ammo");
  assert.equal(await el(".trace").count(), 1);
  await select("Both");
  assert.ok((await el(".trace").count()) > 1);
  await select("Ammo");
  assert.equal(await el(".trace").count(), 1);
  await select("90 days");
  await ready();
  assert.equal(await el(".chart").getAttribute("aria-valuemax"), "90");
  await layout();

  // Prices
  await visit("prices/");
  await select("Items per flux");
  await page.getByRole("searchbox").fill("iron");
  const iron = page.getByRole("row", { name: /^Iron / }).first();
  assert.ok(Number(await iron.locator("b").innerText()) > 1);
  await select("Flux per item");
  assert.ok(Number(await iron.locator("b").innerText()) < 1);
  await page.getByRole("searchbox").fill("impossible item xyz");
  assert.match(await el("main").innerText(), /No items match/);
  await button("Clear filters").click();
  await page.evaluate(() => scrollTo(0, 600));
  await el("tbody tr").nth(12).locator("td").last().click();
  await button("All prices").waitFor();
  await page.goBack();
  assert.ok((await page.evaluate(() => scrollY)) > 300, "Back must return to the same place in the list");
  await visit("prices/?item=1");
  await page.getByLabel("Item quantity").fill("50");
  const converted = await page.getByLabel("Flux amount").inputValue();
  assert.ok(Number(converted) > 0);
  await page.getByLabel("Flux amount").fill(String(Number(converted) * 2));
  assert.ok(Math.abs(Number(await page.getByLabel("Item quantity").inputValue()) - 100) < 1);
  await layout();

  // A broken catalog shows an error that can recover.
  await withoutData();
  const catalog = "**/data/items.json";
  await page.route(catalog, (r) => r.fulfill({ json: null }));
  await page.goto("economy/");
  await el("[role=alert]").first().waitFor();
  await page.unroute(catalog);
  await button("Try again").first().click();
  await el(".chart").waitFor();
  await ready();
  assert.equal(await el("[role=alert]").count(), 0);
  console.log("Economy, weapons and prices passed");
  await page.close();
}

async function checkShipsAndBlueprints() {
  const { page, el, button, select, ready, visit, layout } = await open();
  // The list of every ship is large. It must wait until someone needs it.
  const loaded = [];
  page.on("request", (r) => r.url().includes("/data/ships/") && loaded.push(new URL(r.url()).pathname));
  await visit("ships/");
  assert.equal(await el("tbody tr").count(), 50);
  assert.deepEqual(loaded, []);
  const code = await el(".ship-results code").nth(3).textContent();
  await page.getByRole("searchbox").fill(code);
  await page.waitForFunction((c) => document.querySelector("tbody code")?.textContent === c, code);
  assert.deepEqual(loaded, ["/data/ships/index.json"]);
  await page.getByRole("searchbox").press("Enter");
  await el(".ship-body table").waitFor();
  await select("Activity");
  await layout();
  await page.goBack();
  await el(".ship-results").waitFor();
  assert.equal(await page.getByRole("searchbox").inputValue(), code);
  await page.getByRole("searchbox").fill("");
  await button("Next page").click();
  await page.waitForFunction(
    () => /Page 2 of/.test(document.body.innerText) && document.querySelectorAll("tbody tr").length === 50,
  );
  await visit("ships/?ship=FFFFFFFF");
  assert.match(await el("main").innerText(), /No ship with the code \{FFFFFFFF\}/);

  // Blueprints
  // Tall enough to point at the bottom of the drawing without scrolling.
  await page.setViewportSize({ width: 1366, height: 1500 });
  await visit("blueprint/");
  await button("Load example").click();
  await el(".drawing svg").waitFor();
  assert.match(await el(".blueprint-value").innerText(), /32 by 32/);
  const painted = await el(".drawing canvas").evaluate((canvas) => {
    const pixels = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
    const colors = new Set();
    for (let i = 0; i < pixels.length; i += 4 * 97)
      if (pixels[i + 3]) colors.add((pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2]);
    return colors.size;
  });
  assert.ok(painted > 50, `The drawing has only ${painted} colors`);
  await el("tbody tr").first().hover();
  await page.waitForFunction(() => document.querySelectorAll(".drawing rect").length === 16);
  const target = await el(".drawing rect").first().boundingBox();
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2);
  await page.waitForFunction(() => /Iron Block/.test(document.querySelector(".drawing-tip")?.textContent ?? ""));
  await layout();
  await select("Materials");
  assert.ok(await el("tbody tr").count());
  await button("Clear").click();
  await el("textarea").fill("bad blueprint");
  await el("textarea[aria-invalid=true]").waitFor();
  assert.equal(await el("main table").count(), 0);

  // Farming and drops
  await visit("farming/");
  await el("[aria-haspopup=listbox]").click();
  await page.getByRole("combobox", { name: "Find an item" }).fill("iron");
  await page.keyboard.press("Enter");
  assert.match(page.url(), /item=1(&|$)/);
  await select("Zones");
  const zone = (await el(".farm-row .farm-source").first().innerText()).trim();
  await el("button.farm-row").first().click();
  await button(`Show every zone, not only ${zone}`).waitFor();
  const zones = await el(".farm-source small").allInnerTexts();
  assert.ok(zones.length && zones.every((z) => z === zone));
  await page.goBack();
  await el("button.farm-row").first().waitFor();
  await visit("drops/");
  await page.getByRole("searchbox").fill("no such bot xyz");
  await button("Clear filters").click();
  await button("The Coward").click();
  assert.equal(await el(".drop-source").count(), 1);
  await ready();
  console.log("Ships, blueprints, farming and drops passed");
  await page.close();
}

const parts = {
  layout: () => Promise.all([checkWidths(), checkWidths()]),
  calculator: checkCalculator,
  home: checkHome,
  data: checkData,
  ships: checkShipsAndBlueprints,
};
const wanted = process.argv.slice(2);
try {
  for (const name of wanted)
    if (!parts[name]) throw new Error(`No part named ${name}. Choose from ${Object.keys(parts).join(", ")}`);
  browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--mute-audio", "--disable-gpu"] });
  // The parts do not share a tab, so they run side by side.
  await Promise.all(Object.entries(parts).map(([name, run]) => (!wanted.length || wanted.includes(name) ? run() : null)));
  assert.deepEqual(errors, []);
  console.log("No runtime errors or missing files");
} catch (error) {
  console.error(error);
  if (errors.length) console.error("Also seen:", errors);
  process.exitCode = 1;
}
// Chrome can take a minute to close on a busy machine. Leaving ends it either way.
await Promise.race([Promise.allSettled([browser?.close(), server.close()]), new Promise((done) => setTimeout(done, 3000))]);
process.exit();
