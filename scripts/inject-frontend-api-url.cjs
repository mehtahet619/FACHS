const fs = require("node:fs");
const path = require("node:path");

const apiBaseUrl = process.env.API_BASE_URL;
if (!apiBaseUrl || !/^https:\/\//i.test(apiBaseUrl)) {
  throw new Error("Set API_BASE_URL to the HTTPS URL of the FACHS API service.");
}
const publicSiteUrl = process.env.PUBLIC_SITE_URL;
const ga4MeasurementId = process.env.GA4_MEASUREMENT_ID || "";
const clarityProjectId = process.env.CLARITY_PROJECT_ID || "";
if (ga4MeasurementId && !/^G-[A-Z0-9]+$/i.test(ga4MeasurementId)) {
  throw new Error("GA4_MEASUREMENT_ID must look like G-XXXXXXXXXX.");
}
if (clarityProjectId && !/^[a-z0-9]+$/i.test(clarityProjectId)) {
  throw new Error("CLARITY_PROJECT_ID must contain only letters and numbers.");
}
if (!publicSiteUrl) {
  throw new Error("Set PUBLIC_SITE_URL to the canonical HTTPS origin of the FACHS website.");
}
let publicSiteOrigin;
try {
  const parsedPublicSiteUrl = new URL(publicSiteUrl);
  if (parsedPublicSiteUrl.protocol !== "https:" || parsedPublicSiteUrl.username || parsedPublicSiteUrl.password || parsedPublicSiteUrl.pathname !== "/" || parsedPublicSiteUrl.search || parsedPublicSiteUrl.hash) {
    throw new Error();
  }
  publicSiteOrigin = parsedPublicSiteUrl.origin;
} catch {
  throw new Error("PUBLIC_SITE_URL must be an HTTPS origin without a path, query, or credentials.");
}

const configPath = path.join(__dirname, "..", "frontend", "config.js");
const source = fs.readFileSync(configPath, "utf8");
fs.writeFileSync(
  configPath,
  source
    .replace("__API_BASE_URL__", apiBaseUrl.replace(/\/$/, ""))
    .replace("__PUBLIC_SITE_URL__", publicSiteOrigin)
    .replace("__GA4_MEASUREMENT_ID__", ga4MeasurementId)
    .replace("__CLARITY_PROJECT_ID__", clarityProjectId),
  "utf8",
);

const siteFiles = [
  "index.html",
  "app.js",
  "robots.txt",
  "sitemap.xml",
  "workout-planner.html",
  "about-fachs.html",
  "terms.html",
  "privacy.html",
  "404.html",
  "sponsor.html",
  "llms.txt",
];
for (const filename of siteFiles) {
  const filePath = path.join(__dirname, "..", "frontend", filename);
  const siteSource = fs.readFileSync(filePath, "utf8");
  // The production domain is the source default; support alternate build origins.
  const normalized = siteSource.replace(/https:\/\/(?:adaptive-fit-web\.onrender\.com|fachs\.fit)(?=\/|["'\s<]|$)/g, publicSiteOrigin);
  fs.writeFileSync(filePath, normalized, "utf8");
}

// Fail the build if public crawl signals disagree. Private routes remain noindex.
const publicPages = [
  ["index.html", "/"],
  ["workout-planner.html", "/workout-planner"],
  ["about-fachs.html", "/about-fachs"],
  ["terms.html", "/terms"],
  ["privacy.html", "/privacy"],
];
const seoDir = path.join(__dirname, "..", "frontend");
const readSeo = filename => fs.readFileSync(path.join(seoDir, filename), "utf8");
const sitemapUrls = [...readSeo("sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
const expectedUrls = publicPages.map(([, route]) => publicSiteOrigin + route);
if (sitemapUrls.length !== expectedUrls.length || expectedUrls.some(url => !sitemapUrls.includes(url))) {
  throw new Error("FACHS sitemap does not match canonical public pages");
}
if (!readSeo("robots.txt").split(/\r?\n/).includes("Sitemap: " + publicSiteOrigin + "/sitemap.xml")) {
  throw new Error("FACHS robots.txt sitemap origin mismatch");
}
for (const [filename, route] of publicPages) {
  const html = readSeo(filename);
  if (!html.includes('<link rel="canonical" href="' + publicSiteOrigin + route + '" />') ||
      !/<meta name="robots" content="index, follow(?:, [^"]+)?"\s*\/>/.test(html)) {
    throw new Error("FACHS canonical or indexability mismatch: " + filename);
  }
}
console.log("Validated canonical crawl signals for all five public pages.");

// Redirect legacy Render page URLs to the verified public origin, without
// changing Render's host-independent rewrite rules or affecting local builds.
// Insert after canonical URL substitution so the legacy host check stays intact.
if (publicSiteOrigin === "https://fachs.fit") {
  const legacyRedirect = '<script>if (location.hostname === "adaptive-fit-web.onrender.com") { location.replace("https://fachs.fit" + location.pathname + location.search + location.hash); }</script>';
  const frontendDir = path.join(__dirname, "..", "frontend");
  for (const filename of fs.readdirSync(frontendDir)) {
    if (!filename.endsWith(".html")) continue;
    const filePath = path.join(frontendDir, filename);
    const html = fs.readFileSync(filePath, "utf8");
    // Skip non-page HTML files such as search engine verification tokens.
    if (!/<head\b[^>]*>/i.test(html) || html.includes(legacyRedirect)) continue;
    fs.writeFileSync(filePath, html.replace(/<head\b[^>]*>/i, (head) => head + "\n" + legacyRedirect), "utf8");
  }
}

console.log(`Configured frontend API endpoint: ${new URL(apiBaseUrl).origin}`);
console.log(`Configured canonical website origin: ${publicSiteOrigin}`);

// Public sponsorship contact only; payment credentials remain on the API server.
const sponsorConfig = {
  contactEmail: (process.env.SPONSOR_CONTACT_EMAIL || "").trim(),
};
fs.writeFileSync(path.join(__dirname, "..", "frontend", "sponsor-config.js"), "window.FACHS_SPONSOR_CONFIG = " + JSON.stringify(sponsorConfig) + ";\n", "utf8");


// Avoid loading authenticated-app resources on ordinary public homepage visits.
const frontendDir = path.join(__dirname, "..", "frontend");
const indexPath = path.join(frontendDir, "index.html");
let html = fs.readFileSync(indexPath, "utf8");
const appSource = fs.readFileSync(path.join(frontendDir, "app.js"), "utf8");
const start = appSource.indexOf("/* ---------------- Theme preference + movable control ---------------- */");
const end = appSource.indexOf("/* ---------------- Kickoff ---------------- */", start);
if (start < 0 || end <= start) throw new Error("FACHS public interaction markers changed");
const publicJs = 'function trackMarketingEvent(eventName, placement) { window.dispatchEvent(new CustomEvent("fitos:conversion", { detail: { eventName, placement } })); }\n' + appSource.slice(start, end);
fs.writeFileSync(path.join(frontendDir, "landing-public.js"), publicJs, "utf8");

function replaceRequired(source, pattern, replacement) {
  if (!pattern.test(source)) throw new Error("FACHS landing marker missing: " + pattern);
  return source.replace(pattern, replacement);
}
const routeSetup = '<script>window.FACHS_FULL_APP = location.pathname !== "/" || new URLSearchParams(location.search).has("invite"); try { window.FACHS_FULL_APP = window.FACHS_FULL_APP || sessionStorage.getItem("fitos_open_rewards_after_invite") === "1"; } catch { /* Keep the URL-based route decision when storage is unavailable. */ }</script>';
html = replaceRequired(html, /<link rel="stylesheet" href="styles\.css[^"]*" \/>/, tag => routeSetup + "\n" + tag);
html = replaceRequired(html, /<link rel="stylesheet" href="https:\/\/unpkg\.com\/leaflet@1\.9\.4\/dist\/leaflet\.css"[^>]*\/>/, "");
html = replaceRequired(html, /<link rel="stylesheet" href="food-tracker\.css[^"]*" \/>/, "");
const conditionalCss = '<script>if (window.FACHS_FULL_APP) { for (const item of [{href:"https://unpkg.com/leaflet@1.9.4/dist/leaflet.css",integrity:"sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY="},{href:"/food-tracker.css?v=fitos-food-ui-v3"}]) { const link=document.createElement("link"); link.rel="stylesheet"; link.href=item.href; if(item.integrity){link.integrity=item.integrity;link.crossOrigin="anonymous";} document.head.append(link); } }</script>';
html = replaceRequired(html, /<script type="application\/ld\+json">/, conditionalCss + '\n<script type="application/ld+json">');

// Separate protected-screen markup from the initial HTML response.
const firstScript = '<script src="https://cdnjs.cloudflare.com/ajax/libs/jsqr/1.4.0/jsQR.js">';
const shellStart = html.indexOf("<!-- ============ PUBLIC HELP CENTER ============ -->");
const scriptsStart = html.indexOf(firstScript, shellStart);
const shellEnd = html.lastIndexOf("</div>", scriptsStart);
if (shellStart < 0 || scriptsStart < 0 || shellEnd <= shellStart) throw new Error("FACHS application shell boundaries changed");
const shell = html.slice(shellStart, shellEnd);
if (/<script\b/i.test(shell)) throw new Error("Unexpected application shell script");
// Publish application markup separately. Only app/invite routes request it.
// A same-origin parser-blocking loader preserves the existing DOM-before-app.js
// initialization contract; the ordinary homepage never downloads this asset.
const shellMarker = "<!-- FACHS client application entry -->";
const shellVersion = require("node:crypto").createHash("sha256").update(shell).digest("hex").slice(0,12);
const shellName = "app-shell-" + shellVersion + ".js";
const shellSource = "document.currentScript.insertAdjacentHTML('beforebegin', " + JSON.stringify(shell) + ");\n";
new (require("node:vm").Script)(shellSource);
fs.writeFileSync(path.join(frontendDir, shellName), shellSource, "utf8");
const scriptTag = '<script src="/' + shellName + '"></script>';
const shellLoader = '<script>if (window.FACHS_FULL_APP) document.write(' + JSON.stringify(scriptTag).replace(/<\//g, "<\\/") + ');</script>';
html = html.slice(0, shellStart) + shellMarker + "\n" + shellLoader + "\n" + html.slice(shellEnd);
if (html.includes('id="screen-auth"') || html.includes('id="today-greeting"') || html.includes('id="not-found-title"') || html.includes('id="login-otp-email-masked"') || html.includes('<template id="fachs-app-shell">') || html.includes(shell)) {
  throw new Error("Application markup leaked into public HTML");
}
const mainNav = html.match(/<nav id="site-navigation"[^>]*>([\s\S]*?)<\/nav>/)?.[1] || "";
for (const route of ["/workout-planner", "/about-fachs"]) {
  if (!mainNav.includes('href="' + route + '"')) throw new Error("Missing public navigation link: " + route);
}
console.log("Validated clean public markup and separate application shell.");

// Delay the existing video until visible, keeping the original player.
html = replaceRequired(html, /src="https:\/\/www\.youtube-nocookie\.com\/embed\/Y5rbpn0z6Ow"/, 'data-fachs-video="https://www.youtube-nocookie.com/embed/Y5rbpn0z6Ow"');
const oldStart = html.indexOf(firstScript);
const oldEnd = html.indexOf("</body>", oldStart);
if (oldStart < 0 || oldEnd <= oldStart) throw new Error("FACHS script boundaries changed");
const oldScripts = html.slice(oldStart, oldEnd);
const tags = [...oldScripts.matchAll(/<script src="([^"]+)"([^>]*)><\/script>/g)];
if (tags.length !== 13 || oldScripts.replace(/<script src="([^"]+)"([^>]*)><\/script>/g, "").trim()) throw new Error("Unexpected FACHS script list");
const publicNames = new Set(["config.js", "analytics.js", "hourly-active-users.js", "api.js", "pricing-guesses.js"]);
const common = tags.filter(tag => publicNames.has(tag[1].split("?")[0]));
const full = tags.filter(tag => !publicNames.has(tag[1].split("?")[0]));
if (common.length !== publicNames.size) throw new Error("Missing FACHS public dependency");
full.sort((a,b) => Number(a[2].includes("defer")) - Number(b[2].includes("defer")));
// Cache-bust the authenticated application whenever its actual content changes.
const appVersion = require("node:crypto").createHash("sha256").update(appSource).digest("hex").slice(0,12);
const fullScripts = full.map(tag => ({
  src: tag[1].split("?")[0] === "app.js" ? "/app.js?v=" + appVersion : tag[1],
  integrity: tag[2].match(/integrity="([^"]+)"/)?.[1] || "",
}));
const version = require("node:crypto").createHash("sha256").update(publicJs).update(JSON.stringify(fullScripts)).digest("hex").slice(0,12);
const bootstrap = '(() => {\n' +
  'const video = document.querySelector("[data-fachs-video]");\n' +
  'if (video) { const load = () => { video.src = video.dataset.fachsVideo; delete video.dataset.fachsVideo; }; if ("IntersectionObserver" in window) { const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) { load(); observer.disconnect(); } }); observer.observe(video); } else { load(); } }\n' +
  'const scripts = window.FACHS_FULL_APP ? ' + JSON.stringify(fullScripts) + ' : [{src:"/landing-public.js?v=' + version + '"}];\n' +
  'for (const item of scripts) { const script = document.createElement("script"); script.async = false; script.src = item.src; if (item.integrity) { script.integrity = item.integrity; script.crossOrigin = "anonymous"; } document.body.append(script); }\n' +
  '})();\n';
fs.writeFileSync(path.join(frontendDir, "landing-bootstrap.js"), bootstrap, "utf8");
html = html.slice(0, oldStart) + common.map(tag => '<script defer src="' + tag[1] + '"></script>').join("\n") + '\n<script defer src="/landing-bootstrap.js?v=' + version + '"></script>\n' + html.slice(oldEnd);

// Advertise genuine public documentation, never a fictitious callable API.
const llmsPath = path.join(frontendDir, "llms.txt");
if (!fs.readFileSync(llmsPath, "utf8").includes(publicSiteOrigin + "/workout-planner")) {
  throw new Error("Missing public workout planner in FACHS documentation");
}
const wellKnown = path.join(frontendDir, ".well-known");
fs.mkdirSync(wellKnown, { recursive: true });
const ardManifest = { entries: [{
  identifier: "urn:air:" + new URL(publicSiteOrigin).hostname + ":product-documentation",
  displayName: "FACHS public product documentation",
  type: "text/plain",
  url: publicSiteOrigin + "/llms.txt",
  description: "Public documentation of FACHS workout planning, equipment, nutrition and account guidance, not a callable API.",
  representativeQueries: ["How does FACHS adapt workouts to gym equipment?", "What nutrition tracking features does FACHS provide?", "Where can I find FACHS help and privacy information?"]
}] };
fs.writeFileSync(path.join(wellKnown, "ard.json"), JSON.stringify(ardManifest, null, 2) + "\n", "utf8");
html = html.replace("</head>", '<link rel="ard" href="/.well-known/ard.json" />\n</head>');
fs.writeFileSync(indexPath, html, "utf8");
console.log("Prepared route-aware FACHS homepage and ARD manifest.");

// Validate the delivered public HTML, after the authenticated shell is removed.
const titles = new Set();
const descriptions = new Set();
for (const [filename, route] of publicPages) {
  const page = readSeo(filename);
  const title = page.match(/<title>([^<]+)<\/title>/i)?.[1].trim();
  const description = page.match(/<meta name="description" content="([^"]+)"/i)?.[1].trim();
  if (!title || !description || titles.has(title) || descriptions.has(description)) {
    throw new Error("Missing or duplicate public title or description: " + filename);
  }
  titles.add(title);
  descriptions.add(description);
  if ((page.match(/<h1\b/gi) || []).length !== 1 ||
      !page.includes('property="og:url" content="' + publicSiteOrigin + route + '"') ||
      !page.includes('property="og:image" content="' + publicSiteOrigin + '/') ||
      !/<script\b[^>]* src="\/?analytics\.js(?:\?[^"]*)?"/.test(page)) {
    throw new Error("Public heading, share metadata or analytics missing: " + filename);
  }
  if (route !== "/" && !html.includes('href="' + route + '"')) {
    throw new Error("Public URL is missing from homepage navigation: " + route);
  }
  const schema = [...page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/gi)];
  for (const entry of schema) JSON.parse(entry[1]);
  if (["/", "/about-fachs", "/workout-planner"].includes(route) && !schema.length) {
    throw new Error("Missing public structured data: " + filename);
  }
}
console.log("Checked page titles, descriptions, H1s, public links, sharing metadata and JSON-LD.");


// Optimize only generated frontend output. The original source images and full
// app stylesheet remain in the repository. If tooling is unavailable, publish
// the previous working page rather than a partially optimized one.
async function optimizeLandingAssets() {
  const os = require("node:os");
  const { execFileSync } = require("node:child_process");
  const { createHash } = require("node:crypto");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fachs-assets-"));
  const digest = data => createHash("sha256").update(data).digest("hex").slice(0, 12);
  try {
    execFileSync(process.platform === "win32" ? "npm.cmd" : "npm", [
      "install", "--prefix", tmp, "--no-save", "--no-package-lock", "--no-audit",
      "--no-fund", "sharp@0.35.6", "clean-css@5.3.3", "purgecss@7.0.2"
    ], { stdio: "inherit", timeout: 120000 });
    const sharp = require(path.join(tmp, "node_modules", "sharp"));
    const CleanCSS = require(path.join(tmp, "node_modules", "clean-css"));
    const { PurgeCSS } = require(path.join(tmp, "node_modules", "purgecss"));
    const assets = path.join(frontendDir, "assets");
    const sourceGym = path.join(assets, "gym-intro.webp");
    const sourceLogo = path.join(assets, "site-logo.png");

    // Fingerprinted responsive images keep long-lived CDN caches safe.
    async function variant(source, stem, width, quality, lossless = false) {
      let pipeline = sharp(source).resize({ width, withoutEnlargement: true });
      const result = await pipeline.webp(lossless ? { lossless: true, effort: 6 } : { quality, effort: 5 }).toBuffer({ resolveWithObject: true });
      const name = stem + "-" + result.info.width + "-" + digest(result.data) + ".webp";
      fs.writeFileSync(path.join(assets, name), result.data);
      console.log("FACHS image " + name + ": " + result.data.length + " bytes");
      return { url: "/assets/" + name, width: result.info.width };
    }
    const gym = await Promise.all([480, 640, 960, 1280, 1536].map(w => variant(sourceGym, "gym-responsive", w, 76)));
    const logos = await Promise.all([48, 96, 192].map(w => variant(sourceLogo, "logo-responsive", w, 100, true)));
    const srcset = list => [...new Map(list.map(x => [x.width, x])).values()].map(x => x.url + " " + x.width + "w").join(", ");
    let page = fs.readFileSync(indexPath, "utf8");
    const split = page.indexOf(shellMarker);
    if (split < 0) throw new Error("Missing application entry marker");
    let publicPage = page.slice(0, split);
    const privatePage = page.slice(split);
    const gymSizes = "(max-width: 720px) calc(100vw - 36px), (max-width: 1000px) 45vw, 620px";
    const beforeImages = publicPage;
    publicPage = publicPage.replace(/<img src="assets\/gym-intro\.webp"([^>]*?)\/>/g, (_, attributes) =>
      '<img src="' + gym[2].url + '" srcset="' + srcset(gym) + '" sizes="' + gymSizes + '"' + attributes + '/>');
    publicPage = publicPage.replace(/<img src="assets\/site-logo\.png"([^>]*?)\/>/g, (_, attributes) => {
      const width = Number(attributes.match(/\bwidth="(\d+)"/)?.[1] || 64);
      return '<img src="' + logos[1].url + '" srcset="' + srcset(logos) + '" sizes="' + width + 'px"' + attributes + '/>';
    });
    if (publicPage === beforeImages || !publicPage.includes(gym[0].url) || !publicPage.includes(logos[0].url)) throw new Error("Image replacement failed");
    fs.writeFileSync(indexPath, publicPage + privatePage, "utf8");
    // Reuse the small WebP variants for standalone headers. Keep the PNG
    // URL in share cards and JSON-LD, where a full-size logo is appropriate.
    for (const filename of ["about-fachs.html", "workout-planner.html", "terms.html", "privacy.html", "sponsor.html"]) {
      const page = readSeo(filename);
      const optimized = page.replace(/<img src="\/assets\/site-logo\.png"/g,
        '<img src="' + logos[1].url + '" srcset="' + srcset(logos) + '" sizes="40px"');
      fs.writeFileSync(path.join(frontendDir, filename), optimized, "utf8");
    }
    console.log("FACHS responsive images ready.");

    // Purge only the ordinary public homepage. Preserve interactive state
    // classes, consent UI, theme variants, and CSS variables/animations.
    const cssPath = path.join(frontendDir, "styles.css");
    const originalCss = fs.readFileSync(cssPath, "utf8");
    const contents = [{ raw: publicPage, extension: "html" }, ...[
      "landing-public.js", "analytics.js", "pricing-guesses.js", "hourly-active-users.js", "landing-bootstrap.js"
    ].map(name => ({ raw: fs.readFileSync(path.join(frontendDir, name), "utf8"), extension: "js" }))];
    let purgedCss = originalCss;
    try {
    const [purged] = await new PurgeCSS().purge({
      content: contents,
      css: [{ raw: originalCss }],
      defaultExtractor: text => text.match(/[A-Za-z0-9_-]+/g) || [],
      safelist: { standard: ["html", "body", "active", "hidden", "dark", "light", /^is-/, /^fitos-consent/, /^fitos-cookie/], greedy: [/data-theme/, /aria-expanded/, /aria-pressed/] },
      dynamicAttributes: ["data-theme", "aria-expanded", "aria-pressed", "aria-hidden", "data-view"],
      fontFace: false, keyframes: false, variables: false
    });
    purgedCss = purged.css;
    } catch (error) { console.warn("FACHS CSS selector pruning skipped: " + error.message); }
    const minify = css => {
      const output = new CleanCSS({ level: { 1: { all: false, removeWhitespace: true, specialComments: 0 } }, inline: ["none"] }).minify(css);
      if (output.errors.length || !output.styles) throw new Error("CSS minification failed: " + output.errors.join("; "));
      return output.styles;
    };
    let landingCss = minify(purgedCss);
    const fullCss = minify(originalCss);
    for (const required of [".landing-hero", ".hero-scene", ".site-menu-toggle", ".theme-toggle", ".site-navigation", ".fitos-consent-banner", ".price-guess"]) {
      if (originalCss.includes(required) && !landingCss.includes(required)) { console.warn("FACHS CSS selector retained via full stylesheet: " + required); landingCss = fullCss; break; }
    }
    if (landingCss.length >= fullCss.length) landingCss = fullCss;
    const publicCssName = "landing-" + digest(landingCss) + ".css";
    const fullCssName = "app-" + digest(fullCss) + ".css";
    fs.writeFileSync(path.join(frontendDir, publicCssName), landingCss);
    fs.writeFileSync(path.join(frontendDir, fullCssName), fullCss);
    // A late href swap lets Chrome paint the unstyled landing markup on login.
    // Emit one parser-blocking link using only build-generated asset names.
    const stylesheet = name => `<link id="fachs-main-css" rel="stylesheet" href="/${name}" />`;
    const routeStyles = [
      `<script>document.write(window.FACHS_FULL_APP ? ${JSON.stringify(stylesheet(fullCssName))} : ${JSON.stringify(stylesheet(publicCssName))});</script>`,
      `<noscript>${stylesheet(publicCssName)}</noscript>`
    ].join("\n");
    publicPage = replaceRequired(publicPage, /<link rel="stylesheet" href="styles\.css[^"]*" \/>/, routeStyles);
    fs.writeFileSync(indexPath, publicPage + privatePage, "utf8");
    console.log("FACHS CSS: " + originalCss.length + " original bytes; " + fullCss.length + " full minified bytes; " + landingCss.length + " public minified bytes");
    console.log("FACHS responsive images and route-aware styles ready.");
  } catch (error) {
    console.warn("FACHS optional asset optimization skipped: " + error.message);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
optimizeLandingAssets().catch(error => console.warn("FACHS asset optimization skipped: " + error.message));
