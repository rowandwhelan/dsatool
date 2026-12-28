import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { preview } from "vite";

const server = await preview({ preview: { host: "127.0.0.1", port: 0, open: false } });
const base = server.resolvedUrls.local[0];
const errors = [];
let browser;
try {
  browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--mute-audio", "--disable-gpu"] });
  async function open(options) {
    const page = await browser.newPage({ baseURL: base, ...options });
    page.setDefaultTimeout(15000);
    page.on("pageerror", (err) => errors.push(err.message));
    await page.route("**/*", (route) => (route.request().url().startsWith(base) ? route.continue() : route.abort()));
    return { page, ...helpers(page) };
  }
  function helpers(page) {
    const el = (selector) => page.locator(selector);
    const button = (name) => page.getByRole("button", { name, exact: true });
    const select = (name) => page.getByRole("radio", { name, exact: true }).check();
    const ready = async () => {
      await el("main h1").first().waitFor();
      await page.waitForFunction(() => !document.querySelector("main .bone"));
      await page.evaluate(() => document.fonts.ready);
    };
    const visit = async (path) => {
      await page.goto(path);
      await ready();
    };
    async function layout() {
      const clipped = await page.evaluate(() =>
        [
          document.documentElement,
          ...document.querySelectorAll(
            ".scroll,.panel,.chart,.segments,.summary,.head,.readout,.trace b,.trace button,.farm-chart,.drop-results,.nav-inner,.board,.board a,.ship-count,td,th",
          ),
        ]
          .filter((e) => e.clientWidth && e.scrollWidth > e.clientWidth + 1)
          .map((e) => [e.className || e.tagName, e.scrollWidth - e.clientWidth]),
      );
      assert.deepEqual(clipped, [], page.url() + " " + JSON.stringify(clipped));
    }

    return { el, button, select, ready, visit, layout };
  }

  async function checkWidth(width) {
    const { page, el, select, ready, visit, layout } = await open({ viewport: { width, height: 844 } });
    for (const path of [
      "/",
      "calculator/",
      "blueprint/",
      "economy/",
      "weapons/",
      "prices/",
      "farming/",
      "drops/",
      "ships/",
      "resources/",
      "changelog/",
      "privacyPolicy.html",
      "404.html",
    ]) {
      await visit(path);
      assert.equal(await el("main [role=alert]").count(), 0, path);
      await layout();
      if (path === "/") {
        const links = el("#rail nav a:visible");
        assert.equal(await links.count(), 8);
        assert.ok(await links.evaluateAll((list) => list.every((link) => link.getBoundingClientRect().height >= 44)));
        for (const board of ["Ammo use", "Most collected"]) {
          await select(board);
          await ready();
          await layout();
        }
      }
      if (path === "weapons/") {
        const lines = await el("th[aria-sort] button").evaluate((button) => {
          const range = document.createRange();
          range.selectNodeContents(button.firstChild);
          return range.getClientRects().length;
        });
        assert.equal(lines, 1, "Daily shot count label wrapped");
        await select("Both");
        await layout();
      }
    }
    console.log("Layout passed at", width);
    await page.close();
  }
  const widths = [320, 390, 768, 960, 1366];
  async function checkWidths() {
    for (let width; (width = widths.shift());) await checkWidth(width);
  }

  async function checkInteractions() {
    const { page, el, button, select, ready, visit, layout } = await open();

    // Loading ship reports should leave the already usable ranking tabs in place.
    await page.setViewportSize({ width: 320, height: 844 });
    const shipDays = "**/data/economy/days.json";
    const shipCounts = "**/data/economy/ships.json";
    let resume;
    const paused = new Promise((resolve) => {
      resume = resolve;
    });
    await page.route(shipDays, async (route) => {
      await paused;
      await route.fulfill({ json: ["2026-03-01", "2026-03-07", "2026-03-08", "2026-03-10"] });
    });
    await page.route(shipCounts, (route) => route.fulfill({ json: [900, 1100, 1200, 1000] }));
    await page.goto("/?range=7");
    await el(".board a").first().waitFor();
    await page.evaluate(() => document.fonts.ready);
    const rankingTop = async () => (await el(".ranking").boundingBox()).y;
    const loadingTop = await rankingTop();
    resume();
    await ready();
    assert.ok(Math.abs((await rankingTop()) - loadingTop) < 1, "Rankings moved after ship counts loaded");
    assert.equal(await el(".daily-change").count(), 0);
    assert.equal(await el(".activity .chart").getAttribute("aria-valuemax"), "3");
    await el(".activity .chart").press("ArrowLeft");
    assert.match(await el(".daily-change").innerText(), /100 more/);
    await page.unroute(shipDays);
    await page.unroute(shipCounts);
    await page.setViewportSize({ width: 1366, height: 844 });
    await visit("/");
    const activity = el(".activity .chart");
    // Count visible columns in the canvas, independently of the highlight overlay.
    const painted = await activity.locator("canvas").evaluate((canvas) => {
      const ctx = canvas.getContext("2d");
      const rgb = getComputedStyle(document.documentElement).getPropertyValue("--column").trim();
      const sample = document.createElement("canvas").getContext("2d");
      sample.fillStyle = rgb;
      sample.fillRect(0, 0, 1, 1);
      const [r, g, b] = sample.getImageData(0, 0, 1, 1).data;
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let prev = false,
        runs = 0;
      for (let x = 0; x < canvas.width; x++) {
        let filled = false;
        for (let p = x * 4; p < pixels.length; p += 4 * canvas.width) {
          if (pixels[p] === r && pixels[p + 1] === g && pixels[p + 2] === b && pixels[p + 3] === 255) {
            filled = true;
            break;
          }
        }
        if (filled && !prev) runs++;
        prev = filled;
      }
      return runs;
    });
    assert.ok(painted > 1, "Only the selected day was visible");
    const selectedColumn = el(".active-column");
    const initialX = (await selectedColumn.boundingBox()).x;
    await activity.press("Home");
    assert.ok((await selectedColumn.boundingBox()).x < initialX);
    await activity.press("End");
    for (const [label, length] of [
      ["7 days", 7],
      ["1 year", 365],
    ]) {
      await select(label);
      const points = Number(await activity.getAttribute("aria-valuemax"));
      assert.ok(points > 0 && points <= length);
      if (length === 7) assert.equal(points, 7);
      else assert.ok(points > 7);
      await activity.press("Home");
      assert.equal(await activity.getAttribute("aria-valuenow"), "1");
      assert.ok((await activity.getAttribute("aria-valuetext")).startsWith(await el(".ship-count time").innerText()));
      await activity.press("End");
    }
    for (const [name, target, content] of [
      ["Most traded", "/prices/?item=", ".converter"],
      ["Ammo use", "/weapons/?lines=", ".trace"],
      ["Most collected", "/farming/?item=", ".farm-chart"],
    ]) {
      await select(name);
      await ready();
      const first = el(".board a").first();
      const destination = await first.getAttribute("href");
      assert.ok(destination.startsWith(target));
      await first.click();
      await el(content).first().waitFor();
      assert.equal(page.url(), new URL(destination, base).href);
      await page.goBack();
      await ready();
      assert.ok(await page.getByRole("radio", { name, exact: true }).isChecked());
      assert.ok(await page.getByRole("radio", { name: "1 year" }).isChecked());
    }
    console.log("Activity, rankings and navigation passed");

    await page.route("**/data/prices.json", (route) => route.abort());
    await visit("/");
    await el(".ranking [role=alert]").waitFor();
    await activity.waitFor();
    await select("Ammo use");
    await el(".board a").first().waitFor();
    await select("Most traded");
    await el(".ranking [role=alert]").waitFor();
    await page.unroute("**/data/prices.json");
    await button("Try again").click();
    await el(".board a").first().waitFor();
    await el(".activity h1 a").click();
    await el(".ship-results").waitFor();

    const touch = await browser.newPage({
      baseURL: base,
      isMobile: true,
      hasTouch: true,
      viewport: { width: 390, height: 844 },
      reducedMotion: "reduce",
    });
    await touch.goto("economy/");
    const chart = touch.locator(".chart");
    await chart.waitFor();
    const bounds = await chart.boundingBox();
    const end = await chart.getAttribute("aria-valuemax");
    await touch.touchscreen.tap(bounds.x + 80, bounds.y + 100);
    await touch.waitForFunction((last) => document.querySelector(".chart")?.getAttribute("aria-valuenow") !== last, end);
    assert.equal(await touch.locator("main").evaluate((e) => getComputedStyle(e).animationName), "none");
    await touch.close();
    console.log("Touch and reduced motion passed");
    await page.setViewportSize({ width: 320, height: 740 });
    await visit("calculator/");
    await button("Menu").click();
    await button("Close menu").waitFor();
    await page.keyboard.press("Escape");
    assert.equal(await page.evaluate(() => document.activeElement.id), "open-menu");
    await button("Increase Width").click();
    assert.equal(await page.getByLabel("Width", { exact: true }).inputValue(), "31");
    await button("Decrease Width").click();
    assert.equal(await page.getByLabel("Width", { exact: true }).inputValue(), "30");
    await button("Increase Thrusters").click();
    assert.equal(await el(".summary dd").first().innerText(), "27");
    await button("Decrease Thrusters").click();
    assert.equal(await el(".summary dd").first().innerText(), "28");
    await page.getByLabel("Width", { exact: true }).fill("0");
    assert.match(await el(".summary").innerText(), /N\/A/);
    await button("Reset").click();
    await select("Weapons");
    const fire = page.getByLabel(/Time spent firing/);
    await fire.press("Home");
    assert.equal(await el(".summary dd").last().innerText(), "0");
    await fire.press("End");
    await el(".settings select").last().selectOption("betaSniper");
    await page.getByLabel("Bounces", { exact: true }).fill("2");
    assert.equal(await el(".summary dd").last().innerText(), "2,333 to 3,733");
    await page.getByLabel(/within 2 world/).check();
    assert.equal(await el(".summary dd").last().innerText(), "700 to 1,400");
    await layout();
    await select("Shields");
    await button("Add battery").click();
    await page.getByLabel("Tanks 2", { exact: true }).fill("4");
    await page.getByLabel("Active projectors").selectOption("1");
    assert.equal(await el(".summary dd").nth(1).innerText(), "9,000");
    await page.getByLabel(/Generator use/).press("Home");
    assert.match(await el("#supplies").innerText(), /Shield Core\s*0/);
    await layout();
    // A refresh, another page and Back must all keep the ship.
    await page.waitForFunction(() => /projector=1/.test(location.search) && /load=0(&|$)/.test(location.search));
    const shared = page.url();
    await page.reload();
    await ready();
    assert.equal(await el(".summary dd").nth(1).innerText(), "9,000");
    await visit("drops/");
    await page.goBack();
    await ready();
    assert.equal(page.url(), shared);
    assert.equal(await el(".summary dd").nth(1).innerText(), "9,000");
    await button("Reset").click();
    assert.equal(await el(".summary dd").nth(1).innerText(), "15,000");
    await page.waitForFunction(() => location.search === "");
    // Every ammo gives a number, clearing the field restores the default, and only burst cannons need input.
    await visit("calculator/");
    assert.doesNotMatch(await el("main").innerText(), /Unknown|Set rate|At least/);
    await select("Weapons");
    const ammoList = el(".settings select").last();
    for (const ammo of await ammoList.locator("option").evaluateAll((list) => list.map((o) => o.value))) {
      await ammoList.selectOption(ammo);
      assert.match(await el(".summary dd").last().innerText(), /^[\d,]+( to [\d,]+)?$/, ammo);
      await layout();
    }
    await ammoList.selectOption("flak");
    const hit = page.getByLabel("Damage per full hit", { exact: true });
    const standardFlak = await el(".summary dd").last().innerText();
    await hit.fill("600");
    assert.notEqual(await el(".summary dd").last().innerText(), standardFlak);
    await hit.fill("");
    await hit.blur();
    assert.equal(await hit.inputValue(), "300");
    assert.equal(await el(".summary dd").last().innerText(), standardFlak);
    // The button must not change size when its label does.
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.setViewportSize({ width: 1366, height: 844 });
    const copy = el(".copy-link");
    const before = await copy.boundingBox();
    // Copy straight after a change, before the address bar has caught up.
    await page.evaluate(() => {
      const list = [...document.querySelectorAll(".settings select")].at(-1);
      list.value = "punch";
      list.dispatchEvent(new Event("change", { bubbles: true }));
      return Promise.resolve()
        .then(() => new Promise(requestAnimationFrame))
        .then(() => document.querySelector(".copy-link").click());
    });
    await page.waitForFunction(() => document.querySelector(".copy-link .button-text").textContent === "Copied");
    assert.deepEqual(await copy.boundingBox(), before);
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), new URL("calculator/?ammo=punch", base).href);
    await page.setViewportSize({ width: 320, height: 740 });
    await layout();
    await el(".settings select").first().selectOption("burst");
    await button("Set rate").click();
    await page.waitForFunction(() => document.activeElement?.placeholder === "Not set");
    console.log("Ship controls passed");

    await visit("economy/?items=1,1,5,99999999");
    await el(".chart").waitFor();
    assert.equal(await el(".trace").count(), 2);
    const last = Number(await el(".chart").getAttribute("aria-valuemax"));
    await el(".chart").press("ArrowLeft");
    assert.equal(Number(await el(".chart").getAttribute("aria-valuenow")), last - 1);
    await el(".chart").press("Home");
    assert.equal(await el(".chart").getAttribute("aria-valuenow"), "1");
    await button("Remove Iron").click();
    await ready();
    assert.equal(await el(".trace").count(), 1);
    await visit("economy/?items=1,2,4,5,6,226");
    await el(".chart").waitFor();
    assert.equal(await el(".trace").count(), 6);
    assert.ok(await el("tbody button:disabled").count());
    await page.getByLabel("Log scale").check();
    await layout();
    await button("Clear all").click();
    await el(".plot-empty").waitFor();
    assert.equal(await el("tbody button:disabled").count(), 0);
    await visit("weapons/?lines=Standard%20Ammo");
    assert.equal(await el(".trace").count(), 1);
    await page.waitForFunction(
      () => document.querySelectorAll("tbody tr").length === document.querySelectorAll("tbody img").length,
    );
    await select("Both");
    assert.ok((await el(".trace").count()) > 1);
    await select("Ammo");
    assert.equal(await el(".trace").count(), 1);
    await select("Shots per day");
    await layout();
    console.log("Chart controls passed");

    await visit("prices/");
    await el(".price-head summary").click();
    await el(".price-head details[open] .note").first().waitFor();
    await layout();
    await el(".price-head summary").click();
    await page.evaluate(() => scrollTo(0, 600));
    const sticky = await el("thead").boundingBox();
    assert.ok(Math.abs(sticky.y - (await el(".mobile").boundingBox()).height) < 2);
    await page.evaluate(() => scrollTo(0, 0));
    await page.getByRole("searchbox").fill("Explosives");
    await el("tbody tr").first().waitFor();
    assert.doesNotMatch(await el("main").innerText(), /No items match/);
    await el("tbody tr").first().locator("td").last().click();
    await button("All prices").waitFor();
    assert.match(page.url(), /item=/);
    await page.goBack();
    assert.equal(await page.getByRole("searchbox").inputValue(), "Explosives");
    await page.getByRole("searchbox").fill("impossible item xyz");
    assert.match(await el("main").innerText(), /No items match/);
    await button("Clear search").click();
    assert.equal(await page.getByRole("searchbox").inputValue(), "");
    assert.equal(await page.evaluate(() => document.activeElement.type), "search");
    await visit("prices/?item=1");
    await el(".converter").waitFor();
    assert.ok((await el(".quote h1").first().boundingBox()).y < 350);
    await page.getByLabel("Item quantity").fill("50");
    const converted = await page.getByLabel("Flux amount").inputValue();
    assert.ok(Number(converted) > 0);
    await page.getByLabel("Flux amount").fill(String(Number(converted) * 2));
    assert.ok(Math.abs(Number(await page.getByLabel("Item quantity").inputValue()) - 100) < 1);
    await page.getByLabel("Flux amount").fill("");
    assert.equal(await page.getByLabel("Item quantity").inputValue(), "");
    await layout();
    console.log("Price drill down passed");

    await visit("farming/");
    await el("[aria-haspopup=listbox]").click();
    await page.getByRole("combobox", { name: "Find an item" }).fill("iron");
    await page.keyboard.press("Enter");
    await el(".farm-chart").waitFor();
    assert.match(page.url(), /item=1(&|$)/);
    await select("Zones");
    await layout();
    await visit("drops/");
    await page.getByRole("searchbox").fill("no such bot xyz");
    await button("Clear filters").click();
    await el(".drop-results").waitFor();
    await visit("ships/");
    const code = await el(".ship-results code").first().textContent();
    await page.getByRole("searchbox").fill(code);
    await page.getByRole("searchbox").press("Enter");
    await el(".ship-details").waitFor();
    await select("Activity");
    await layout();
    await page.goBack();
    await el(".ship-results").waitFor();
    assert.equal(await page.getByRole("searchbox").inputValue(), code);
    console.log("Farming, drops and ship history passed");

    const prices = "**/data/prices.json";
    await page.route(prices, (r) => r.abort());
    await visit("blueprint/");
    await button("Load example").click();
    await el("main table").first().waitFor();
    assert.match(await el("main").innerText(), /3 flux/);
    await page.unroute(prices);
    await button("Try again").click();
    await ready();
    assert.equal(await el("[role=alert]").count(), 0);
    await layout();
    await button("Clear").click();
    await el("textarea").fill("bad blueprint");
    await el("textarea[aria-invalid=true]").waitFor();
    assert.equal(await el("main table").count(), 0);
    const catalog = "**/data/items.json";
    await page.route(catalog, (r) => r.fulfill({ json: null }));
    await page.goto("economy/");
    await el("[role=alert]").first().waitFor();
    await page.unroute(catalog);
    await button("Try again").first().click();
    await el(".chart").waitFor();
    await ready();
    assert.equal(await el("[role=alert]").count(), 0);
    console.log("Blueprint and retry checks passed");
  }

  // These do not share a tab. More of them would compete for the processor and look like failures.
  await Promise.all([checkInteractions(), checkWidths(), checkWidths()]);
  assert.deepEqual(errors, []);
  console.log("No runtime errors");
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
// Chrome can take a minute to close on a busy machine. Leaving ends it either way.
await Promise.race([Promise.allSettled([browser?.close(), server.close()]), new Promise((done) => setTimeout(done, 3000))]);
process.exit();
