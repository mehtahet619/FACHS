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
];
for (const filename of siteFiles) {
  const filePath = path.join(__dirname, "..", "frontend", filename);
  const siteSource = fs.readFileSync(filePath, "utf8");
  fs.writeFileSync(filePath, siteSource.replaceAll("https://adaptive-fit-web.onrender.com", publicSiteOrigin), "utf8");
}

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
const routeSetup = '<script>window.FACHS_FULL_APP = location.pathname !== "/" || new URLSearchParams(location.search).has("invite"); try { window.FACHS_FULL_APP = window.FACHS_FULL_APP || sessionStorage.getItem("fitos_open_rewards_after_invite") === "1"; } catch { window.FACHS_FULL_APP = true; }</script>';
html = replaceRequired(html, /<link rel="stylesheet" href="styles\.css[^"]*" \/>/, tag => routeSetup + "\n" + tag);
html = replaceRequired(html, /<link rel="stylesheet" href="https:\/\/unpkg\.com\/leaflet@1\.9\.4\/dist\/leaflet\.css"[^>]*\/>/, "");
html = replaceRequired(html, /<link rel="stylesheet" href="food-tracker\.css[^"]*" \/>/, "");
const conditionalCss = '<script>if (window.FACHS_FULL_APP) { for (const item of [{href:"https://unpkg.com/leaflet@1.9.4/dist/leaflet.css",integrity:"sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY="},{href:"/food-tracker.css?v=fitos-food-ui-v3"}]) { const link=document.createElement("link"); link.rel="stylesheet"; link.href=item.href; if(item.integrity){link.integrity=item.integrity;link.crossOrigin="anonymous";} document.head.append(link); } }</script>';
html = replaceRequired(html, /<script type="application\/ld\+json">/, conditionalCss + '\n<script type="application/ld+json">');

// Inert markup prevents unused protected screens from occupying the live DOM.
const firstScript = '<script src="https://cdnjs.cloudflare.com/ajax/libs/jsqr/1.4.0/jsQR.js">';
const shellStart = html.indexOf("<!-- ============ PUBLIC HELP CENTER ============ -->");
const scriptsStart = html.indexOf(firstScript, shellStart);
const shellEnd = html.lastIndexOf("</div>", scriptsStart);
if (shellStart < 0 || scriptsStart < 0 || shellEnd <= shellStart) throw new Error("FACHS application shell boundaries changed");
const shell = html.slice(shellStart, shellEnd);
if (/<script\b/i.test(shell)) throw new Error("Unexpected application shell script");
html = html.slice(0, shellStart) + '<template id="fachs-app-shell">' + shell + '</template>\n<script>if (window.FACHS_FULL_APP) { const shell = document.getElementById("fachs-app-shell"); shell.replaceWith(shell.content); }</script>\n' + html.slice(shellEnd);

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
const fullScripts = full.map(tag => ({ src: tag[1], integrity: tag[2].match(/integrity="([^"]+)"/)?.[1] || "" }));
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
fs.writeFileSync(llmsPath, fs.readFileSync(llmsPath, "utf8").replaceAll("https://adaptive-fit-web.onrender.com", publicSiteOrigin), "utf8");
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
