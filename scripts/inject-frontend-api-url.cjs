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
