(() => {
  const total = document.getElementById("community-total");
  const source = document.getElementById("community-source");
  const update = document.getElementById("community-update");
  if (!total || !source || !update || !window.API_BASE) return;

  // The January 2 figure is a dated company report. Keep it separate
  // from later signups so refreshes can never count the same users twice.
  const reported = Number(total.textContent.replace(/,/g, ""));
  if (!Number.isSafeInteger(reported) || reported < 0) return;
  const format = new Intl.NumberFormat("en-IN");
  const date = new Intl.DateTimeFormat("en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata"
  });
  const start = "2027-01-03T00:00:00+05:30";
  const refreshMs = 10 * 60 * 1000;
  let lastCheck = 0;
  async function refresh() {
    if (document.hidden || Date.now() < Date.parse(start) || Date.now() - lastCheck < refreshMs) return;
    lastCheck = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(window.API_BASE + "/community/registrations", {
        signal: controller.signal, credentials: "omit"
      });
      if (!response.ok) return;
      const { since, newVerified, asOf } = await response.json();
      if (since !== start || !Number.isSafeInteger(newVerified) || newVerified < 0 ||
          !Number.isSafeInteger(reported + newVerified) || typeof asOf !== "string" ||
          !(Date.parse(asOf) >= Date.parse(start))) return;
      const asOfDate = date.format(new Date(asOf));
      const detail = format.format(newVerified) + " new verified " +
        (newVerified === 1 ? "signup" : "signups") + " since 2 Jan 2027";
      total.textContent = format.format(reported + newVerified);
      source.textContent = format.format(reported) + " reported by FACHS on 2 Jan 2027";
      update.textContent = detail + " · Updated " + asOfDate;
      update.hidden = false;
    } catch {
      // Keep the last dated figure if the API is slow or unavailable.
    } finally {
      clearTimeout(timeout);
    }
  }

  void refresh();
  window.setInterval(refresh, refreshMs);
  document.addEventListener("visibilitychange", refresh);
})();
