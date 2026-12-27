import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import preact from "@preact/preset-vite";
import { defineConfig, type Plugin } from "vite";

const PAGES = ["calculator", "blueprint", "prices", "economy", "drops", "farming", "weapons", "ships", "resources", "changelog"];
const NAV = [
  ["calculator", "Calculator"],
  ["blueprint", "Blueprint cost"],
  ["prices", "Prices"],
  ["economy", "Economy"],
  ["drops", "Drops"],
  ["farming", "Farming"],
  ["weapons", "Weapons"],
  ["ships", "Ships"],
] as const;
const icon = (name: string) => readFileSync(resolve(import.meta.dirname, `node_modules/lucide-static/icons/${name}.svg`), "utf8").replace(/<!--.*?-->/s, "");

const HEAD = `
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="theme-color" content="#181a18" />
    <link rel="icon" type="image/png" href="/images/diamondWrench.png" />`;
const ANALYTICS = `
    <script async src="https://www.googletagmanager.com/gtag/js?id=G-QJ031LC0LP"></script>
    <script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag("js",new Date());gtag("config","G-QJ031LC0LP");</script>`;
const ADS = `
    <meta name="google-adsense-account" content="ca-pub-4972043844070417" />
    <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-4972043844070417" crossorigin="anonymous"></script>`;

/** Puts the shared head, navigation and footer in every page, so they show before any script runs. */
function shell(production: boolean): Plugin {
  return {
    name: "shell",
    transformIndexHtml: {
      order: "pre",
      handler(html) {
        const page = /data-page="(\w+)"/.exec(html)?.[1];
        const links = NAV.map(([key, label]) => `<li><a href="/${key}/"${key === page ? ' aria-current="page"' : ""}>${label}</a></li>`).join("");
        return html
          .replace("<!--head-->", HEAD + (production ? ANALYTICS + (page === "home" ? ADS : "") : ""))
          .replace("<!--header-->", `<header class="top"><a class="brand" href="/">DSA Tool</a><nav aria-label="Tools"><ul>${links}</ul></nav><details class="menu"><summary aria-label="Menu">${icon("menu")}</summary><ul>${links}</ul></details></header>`)
          .replace("<!--footer-->", `<footer class="bottom"><p>Not affiliated with drednot.io. Game icons and data belong to its developer.</p><ul><li><a href="/resources/">Resources</a></li><li><a href="/changelog/">Changelog</a></li><li><a href="/privacyPolicy.html">Privacy</a></li><li><a href="mailto:contact@dsatool.com">contact@dsatool.com</a></li></ul></footer>`);
      },
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [preact(), shell(mode === "production")],
  publicDir: "static",
  input: ["index.html", "privacyPolicy.html", ...PAGES.map((p) => `${p}/index.html`)],
}));
