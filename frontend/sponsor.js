(() => {
  const config = window.FACHS_SPONSOR_CONFIG || {};
  const payment = document.getElementById("sponsor-payment");
  try {
    const url = new URL(config.paymentUrl);
    if (url.protocol === "https:" && ["pages.razorpay.com", "rzp.io", "pages.rzp.io"].includes(url.hostname) && !url.username && !url.password && !url.port && url.pathname !== "/") {
      payment.href = url.href;
      payment.hidden = false;
      document.getElementById("sponsor-status").hidden = true;
    }
  } catch { /* Leave checkout unavailable without a valid configured URL. */ }
  const email = config.contactEmail;
  if (typeof email === "string" && /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(email)) {
    const contact = document.getElementById("sponsor-contact");
    contact.href = "mailto:" + email + "?subject=FACHS%20sponsorship";
    contact.hidden = false;
    document.getElementById("sponsor-contact-status").hidden = true;
  }
})();
