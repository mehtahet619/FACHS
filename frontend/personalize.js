// Shared setup cards. Keep unsaved answers in this view, never in browser storage.
window.FachsSetup = (() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const icons = {
    muscle_gain: "M3 8v8m3-10v12m12-12v12m3-10v8M6 12h12",
    fat_loss: "M12 3c1 4-4 5-4 9-1-1-2-3-2-4C1 17 8 21 12 21s11-5 5-13c0 2-1 3-2 4 1-5-1-8-3-9Z",
    body_recomposition: "M4 11a8 8 0 0 1 14-5l2 2m0-5v5h-5m5 5a8 8 0 0 1-14 5l-2-2m0 5v-5h5",
    strength: "m13 2-9 12h7l-1 8 10-13h-8z",
    general_fitness: "M3 12h4l3-7 4 14 3-7h4M5 7a8 8 0 0 1 14 0M5 17a8 8 0 0 0 14 0",
    endurance: "M5 17a9 9 0 1 1 14 0M12 13l5-5M4 21h16",
    next: "M5 12h14m-6-6 6 6-6 6", back: "M19 12H5m6 6-6-6 6-6",
    check: "M4 12l5 5L20 6", sleep: "M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z",
  };
  const icon = key => `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[key]}"/></svg>`;
  const goals = { muscle_gain:"Build muscle", strength:"Get stronger", fat_loss:"Lose fat", body_recomposition:"Lose fat & build muscle", endurance:"Build endurance", general_fitness:"Stay fit" };
  const gender = {female:"Female", male:"Male", non_binary:"Non-binary", other:"Other", prefer_not_to_say:"Prefer not to say"};
  const activity = {sedentary:"Mostly sitting", light:"Lightly active", moderate:"Often moving", very_active:"Very active"};
  const experience = { new:"Just starting", under_3m:"Under 3 months", "3_6m":"3–6 months", "6_12m":"6–12 months", "1_3y":"1–3 years", "3y_plus":"3+ years" };
  const challenge = { easy:"Easy", moderate:"Moderate", challenging:"Challenging", auto:"Let FACHS decide" };
  const equipment = { machines:"Machines", dumbbells:"Dumbbells", barbells:"Barbells", cables:"Cables", kettlebells:"Kettlebells", bodyweight:"Bodyweight", bands:"Bands" };
  const protect = {knees:"Knees", shoulders:"Shoulders", lower_back:"Lower back", neck:"Neck", wrists:"Wrists", elbows:"Elbows", hips:"Hips", ankles:"Ankles"};
  const avoid = {jumping:"Jumping", running:"Running", deep_squats:"Deep squats", overhead:"Overhead lifts", heavy:"Heavy lifting", hip_thrusts:"Hip thrusts & bridges", hip_machines:"Hip abduction / adduction", lunges:"Lunges", prone:"Face-down positions", deadlifts:"Deadlifts", bending:"Bending forward", kneeling:"Kneeling"};
  const restrictions = {low_impact:"Low impact only", light_load:"Light loads only", no_twisting:"No twisting", no_spinal_load:"No spinal loading", no_overhead:"No overhead lifts", hold:"Other or pause training"};
  const diet = {vegetarian:"Vegetarian", jain:"Jain", vegan:"Vegan", eggetarian:"Eggetarian", non_vegetarian:"Non-vegetarian"};
  const choices = (name, title, items, value, multi = false, style = "") => `
    <fieldset class="fp-group ${style}"><legend>${title}</legend><div class="fp-options">${Object.entries(items).map(([key,label]) =>
      `<label class="fp-tile"><input type="${multi ? "checkbox" : "radio"}" name="${name}" value="${key}" ${(multi ? value?.includes(key) : String(value) === key) ? "checked" : ""}>
      ${style === "fp-goals" ? icon(key) : ""}<span>${esc(label)}</span></label>`).join("")}</div></fieldset>`;
  const field = (key, label, value, opts = "") => `<div class="fp-input"><label for="ob-${key}">${label}</label><input id="ob-${key}" name="${key}" value="${esc(value)}" ${opts}></div>`;
  const number = (key, label, value, max, step = "1", required = true) => field(key, label, value,
    `type="number" inputmode="${step === "1" ? "numeric" : "decimal"}" min="${step}" max="${max}" step="${step}" ${required ? "required" : ""}`);
  const fold = (title, html, count = 0) => `<details class="fp-fold"><summary>${title}<span class="fp-count">${count || ""}</span></summary>${html}</details>`;
  const info = (root, message) => {
    const el = root.querySelector(".fp-error");
    el.textContent = message || "";
    if (message) el.focus();
  };
  const error = '<p class="fp-error" role="alert" tabindex="-1"></p>';
  let busyDialog;
  function prompt(title, subtitle, body, confirm, onSave, skip = false) {
    if (busyDialog) return Promise.resolve(null);
    const dialog = document.createElement("dialog");
    busyDialog = dialog;
    dialog.className = "fp fp-sheet";
    dialog.setAttribute("data-clarity-mask", "true");
    dialog.setAttribute("aria-labelledby", "fp-question");
    dialog.innerHTML = `<form>
      <div class="fp-top"><b class="fp-eyebrow">${skip ? "TODAY’S SESSION" : "FOOD PREFERENCES"}</b><button type="button" class="fp-close" aria-label="Cancel">×</button></div>
      <h2 id="fp-question">${title}</h2><p class="fp-hint">${subtitle}</p>${body}${error}
      <button class="fp-primary" type="submit">${confirm} ${icon("next")}</button>
      ${skip ? '<button type="button" class="fp-text" data-skip>Skip this time</button>' : ""}</form>`;
    document.body.append(dialog);
    const form = dialog.querySelector("form");
    return new Promise(resolve => {
      function finish(value) {
        if (!dialog.isConnected) return;
        dialog.close?.();
        dialog.remove();
        busyDialog = null;
        resolve(value);
      }
      dialog.addEventListener("cancel", e => { e.preventDefault(); finish(null); });
      dialog.querySelector(".fp-close").onclick = () => finish(null);
      dialog.querySelector("[data-skip]")?.addEventListener("click", () => finish({sleep:"skip", stress:"skip"}));
      form.onsubmit = async event => {
        event.preventDefault();
        const btn = form.querySelector('[type="submit"]');
        btn.disabled = true;
        try { finish(await onSave(new FormData(form))); }
        catch (err) { info(form, err.message || "Please try again."); btn.disabled = false; }
      };
      if (dialog.showModal) dialog.showModal();
      else dialog.setAttribute("open", "");
    });
  }

  function checkIn() {
    return prompt("How are you feeling?", "Two quick taps help us adjust the effort today. These answers stay out of your saved profile.",
      choices("sleep", "Sleep last night", {under_5:"<5 h", "5_6":"5–6 h", "6_7":"6–7 h", "7_8":"7–8 h", "8_plus":"8+ h"}, null, false, "fp-equal") +
      choices("stress", "Stress right now", {low:"Low",moderate:"Moderate",high:"High",variable:"Varies"}, null, false, "fp-equal"),
      "Build my workout", data => ({sleep: data.get("sleep") || "skip", stress: data.get("stress") || "skip"}), true);
  }

  async function food(profile, save) {
    return prompt("What works for you?", "We’ll remember these choices for future suggestions. You can edit them in Food nearby.",
      choices("diet", "Diet", diet, profile.dietaryPref) +
      choices("meals", "Usual meals per day", {2:"2",3:"3",4:"4",5:"5+"}, profile.meals, false, "fp-equal") +
      field("allergies", "Food allergies (optional)", (profile.allergies || []).join(", "), 'maxlength="500" placeholder="Milk, peanuts, soy…"') +
      '<p class="fp-note">Separate allergies with commas. Menus can miss ingredients. Always confirm allergens with the restaurant.</p>',
      "Save preferences", async data => {
        if (!data.get("diet") || !data.get("meals")) throw new Error("Choose your diet and usual number of meals.");
        const allergies = [...new Set(String(data.get("allergies")).split(",").map(a => a.trim()).filter(Boolean))];
        return save({dietaryPref:data.get("diet"), meals:Number(data.get("meals")), allergies});
      });
  }

  function mount(host, profile, signup, onSave) {
    const p = profile || {};
    const pref = p.preferences || {};
    const overview = () => {
      const limits = [ ...(pref.protect || []).map(k => protect[k]), ...(pref.avoid || []).map(k => avoid[k]), ...(pref.restrictions || []).map(k => restrictions[k]) ];
      host.innerHTML = `<h1>Your training profile</h1><p class="fp-hint">${esc(p.name)} · ${esc(goals[p.primaryGoal])}</p>
        <dl class="fp-summary">${[
          ["About you", [gender[p.gender], p.age && p.age+" yrs", p.heightCm && p.heightCm+" cm",p.weightKg && p.weightKg+" kg"].filter(Boolean).join(" · ")],
          ["Target", pref.targetWeightKg ? pref.targetWeightKg+" kg" : "No target set"],
          ["Training", [experience[pref.experience] || p.fitnessLevel, challenge[pref.challenge], activity[pref.activity]].filter(Boolean).join(" · ")],
          ["Equipment", pref.equipment?.map(k=>equipment[k]).join(", ") || "Any available"],
          ["Comfort", [{yes:"Floor exercises OK", sometimes:"Occasional floor work", no:"No floor exercises"}[pref.floor], {familiar:"Familiar movements", balanced:"Balanced variety", new:"More variety"}[pref.variety]].filter(Boolean).join(" · ") || "No preference"],
          ["Limits", limits.join(", ") || "None selected"],
          ["Schedule", `${p.daysPerWeek} days a week · ${p.sessionMinutes} min`],
        ].map(([label, value]) => `<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`).join("")}</dl>
        <button class="fp-primary" id="onboarding-edit">${p.preferences ? "Edit profile" : "Personalise my workouts"} ${icon("next")}</button>`;
      $("onboarding-edit").onclick = edit;
    };
    function edit() {
      const steps = ["What’s your main goal?", "A little about you", "Find your pace", "What feels comfortable?"];
      const hints = ["Choose the result that matters most to you.", "Your measurements help estimate your nutrition targets. Your exercise choices are yours.", "We’ll use this to set your starting effort.", "Open only what matters to you. Leave the rest as it is."];
      const nameField = field("name", "Name", p.name, 'required autocomplete="name" maxlength="120"');
      host.innerHTML = `<form novalidate>
        <div class="fp-progress"><div role="progressbar" aria-label="Setup progress" aria-valuemin="1" aria-valuemax="4">${steps.map(() => "<i></i>").join("")}</div><b></b></div>
        <h1 tabindex="-1"></h1><p class="fp-hint"></p>
        <section>${choices("goal","Primary goal",goals,p.primaryGoal,false,"fp-goals")}</section>
        <section hidden>
          ${signup && p.name ? "" : nameField}
          ${choices("gender","Gender",gender,p.gender)}
          <div class="fp-grid">
            ${number("age","Age",p.age,120)}
            ${number("height","Height (cm)",p.heightCm,300,"0.1")}
            ${number("weight","Weight (kg)",p.weightKg,700,"0.1")}
            ${number("target","Target kg · optional",pref.targetWeightKg,700,"0.1",false)}
          </div>
        </section>
        <section hidden>
          ${choices("activity","How active are you outside the gym?",activity,pref.activity)}
          ${choices("experience","How long have you been training?",experience,pref.experience)}
          ${choices("challenge","How hard should workouts feel?",challenge,pref.challenge || "auto")}
        </section>
        <section hidden>
          ${fold("Areas to protect",choices("protect","Which areas need extra care?",protect,pref.protect,true),pref.protect?.length)}
          ${fold("Movements to leave out",choices("avoid","Choose any you’d rather skip",avoid,pref.avoid,true),pref.avoid?.length)}
          ${fold("Professional restrictions",choices("restrictions","What limits were you given?",restrictions,pref.restrictions,true) +
            '<p class="fp-note">If a restriction isn’t covered, choose “Other or pause training”. FACHS will pause generation until you update it.</p>',pref.restrictions?.length)}
          ${fold("Equipment & preferences · optional",choices("equipment","Only use these types of equipment",equipment,pref.equipment,true) +
            '<p class="fp-note">Leave blank to use any equipment available at your gym.</p>' +
            choices("floor","Comfortable with floor exercises?",{yes:"Yes",sometimes:"Sometimes",no:"No",any:"No preference"},pref.floor || "any") +
            choices("variety","Exercise variety",{familiar:"Familiar",balanced:"Balanced",new:"More variety",any:"No preference"},pref.variety || "any"))}
          ${fold("Schedule & budget · optional", `<div class="fp-grid">
            ${number("days","Days per week",p.daysPerWeek || 3,7)}
            ${number("session","Minutes per session",p.sessionMinutes || 60,180)}
            ${field("budget","Daily food budget (₹)",p.dailyBudget ?? "",'type="number" min="0" step="any" inputmode="decimal"')}
            </div>`)}
          <p class="fp-note">These filters help us choose exercises. Follow your clinician’s guidance. Change your preferences in Profile at any time.</p>
        </section>
        ${error}
        <div class="fp-navigation"><button type="button" class="fp-back" aria-label="Previous step">${icon("back")}</button>
        <button class="fp-primary" id="onboarding-submit" type="submit"></button></div>
        ${signup ? "" : '<button type="button" class="fp-text" id="onboarding-cancel">Cancel changes</button>'}
      </form>`;
      const form = host.querySelector("form");
      const sections = [...form.querySelectorAll("section")];
      const submit = $("onboarding-submit");
      const back = form.querySelector(".fp-back");
      let step = 0;
      const draw = () => {
        sections.forEach((section,i) => section.hidden = i !== step);
        form.querySelector("h1").textContent = steps[step];
        form.querySelector(".fp-hint").textContent = hints[step];
        form.querySelector(".fp-progress b").textContent = (step + 1) + " / 4";
        form.querySelector(".fp-progress div").setAttribute("aria-valuenow",step + 1);
        form.querySelectorAll(".fp-progress i").forEach((bar,i) => bar.classList.toggle("on", i <= step));
        back.hidden = step === 0;
        submit.innerHTML = (step === 3 ? (signup ? "Start using FACHS" : "Save changes") : "Continue") + icon(step === 3 ? "check" : "next");
        info(form);
        host.closest(".screen").scrollTop = 0;
        form.querySelector("h1").focus({preventScroll:true});
      };
      form.onchange = event => {
        const details = event.target.closest("details");
        if (details) details.querySelector(".fp-count").textContent = details.querySelectorAll("input[type=checkbox]:checked").length || "";
        info(form);
      };
      back.onclick = () => { if (step > 0) { step--; draw(); } };
      if (!signup) $("onboarding-cancel").onclick = overview;
      form.onsubmit = async event => {
        event.preventDefault();
        const data = new FormData(form);
        const required = [["goal"],["gender"],["activity","experience","challenge"],[]][step];
        if (required.some(name => !data.get(name))) return info(form,"Pick an answer for each group to continue.");
        $("ob-session").min = 15;
        if (step === 1 && $("ob-name") && !$("ob-name").value.trim()) return info(form,"Enter your name.");
        const invalid = [...sections[step].querySelectorAll("input")].find(i => !i.checkValidity());
        if (invalid) {
          if (invalid.closest("details")) invalid.closest("details").open = true;
          invalid.reportValidity();
          return;
        }
        if (step < 3) { step++; draw(); return; }
        const exp = data.get("experience");
        const payload = {
          name: String(data.get("name") || p.name).trim(), age: Number(data.get("age")), gender: data.get("gender"),
          heightCm: Number(data.get("height")), weightKg: Number(data.get("weight")), primaryGoal: data.get("goal"),
          fitnessLevel: ["new","under_3m","3_6m"].includes(exp) ? "beginner" : exp === "3y_plus" ? "advanced" : "intermediate",
          daysPerWeek: Number(data.get("days")), sessionMinutes: Number(data.get("session")), dailyBudget: Number(data.get("budget")),
          preferences: {
            targetWeightKg: Number(data.get("target")) || null, experience:exp, activity:data.get("activity"), challenge:data.get("challenge"),
            protect:data.getAll("protect"), avoid:data.getAll("avoid"), restrictions:data.getAll("restrictions"), equipment:data.getAll("equipment"),
            floor:data.get("floor")==="any" ? undefined : data.get("floor"),
            variety:data.get("variety")==="any" ? undefined : data.get("variety"),
          },
        };
        submit.disabled = back.disabled = true;
        if ($("onboarding-cancel")) $("onboarding-cancel").disabled = true;
        submit.textContent = "Saving…";
        try { await onSave(payload); }
        catch (e) {
          submit.disabled = back.disabled = false;
          if ($("onboarding-cancel")) $("onboarding-cancel").disabled = false;
          draw();
          info(form, e.message || "Couldn’t save. Try again.");
        }
      };
      draw();
    }
    if (signup) edit(); else overview();
  }
  return { mount, checkIn, food, close: () => busyDialog?.querySelector(".fp-close")?.click() };
})();
