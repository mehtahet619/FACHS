(() => {
  "use strict";

  const SHARE_TEXT = "Bhai abhi to gym chalne";
  const XP_PER_LEVEL = 500;
  const REFRESH_INTERVAL_MS = 30_000;
  let activeSync = null;

  function friendsVisible() {
    return !document.hidden && document.getElementById("screen-friends")?.classList.contains("active");
  }

  function rewardIcon(paths) {
    return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
  }

  function updateXpDisplay(xp, currentStreak, rank) {
    const card = document.getElementById("fitos-gamification-card");
    const level = Math.floor(xp / XP_PER_LEVEL) + 1;
    const progress = xp % XP_PER_LEVEL;
    const total = card.querySelector("#fitos-gamification-xp");
    total.querySelector("strong").textContent = xp.toLocaleString();
    total.classList.toggle("is-long", xp >= 100000);
    card.querySelector("#fitos-gamification-level").textContent = "Level " + level + " · Rank #" + rank;
    const percent = Math.floor(progress * 100 / XP_PER_LEVEL) + "%";
    const next = (XP_PER_LEVEL - progress) + " XP to Level " + (level + 1);
    const track = card.querySelector(".reward-track");
    track.setAttribute("aria-valuenow", String(progress));
    track.setAttribute("aria-valuetext", next);
    card.querySelector("#fitos-gamification-progress").style.width = percent;
    card.querySelector("#fitos-gamification-next").textContent = next;
    card.querySelector(".reward-percent").textContent = percent;
    card.querySelector("#fitos-gamification-consistency").textContent =
      (currentStreak == null ? "Streak unavailable" : currentStreak + "-day streak");
  }

  function renderLeaderboard(data, rows) {
    const members = Array.isArray(data?.members) ? data.members : [];
    if (!rows) return data;
    rows.replaceChildren();
    rows.className = "fitos-friend-grid";
    members.forEach((member, index) => {
      const item = document.createElement("article");
      item.className = "fitos-friend-card" + (member.isYou ? " is-you" : "");
      const rank = document.createElement("span");
      rank.className = "fitos-friend-rank";
      rank.textContent = "#" + (index + 1);
      const avatar = document.createElement("span");
      avatar.className = "fitos-friend-avatar";
      avatar.setAttribute("aria-hidden", "true");
      const displayName = member.name?.trim() || "FACHS member";
      const words = displayName.split(/\s+/);
      const initials = words.length === 1 ? words : [words[0], words[words.length - 1]];
      avatar.textContent = initials.map(word => Array.from(word)[0]).join("").toUpperCase();
      const name = document.createElement("div");
      name.className = "fitos-friend-name";
      name.textContent = displayName;
      if (member.isYou) {
        const you = document.createElement("span");
        you.textContent = " (You)";
        name.append(you);
      }
      const stats = document.createElement("div");
      stats.className = "fitos-friend-stats";
      const xp = document.createElement("strong");
      xp.textContent = (Number(member.xp) || 0).toLocaleString() + " XP";
      stats.append(xp);
      item.append(rank, avatar, name, stats);
      rows.appendChild(item);
    });
    if (!members.some(member => !member.isYou)) {
      const empty = document.createElement("div");
      empty.className = "fitos-friends-empty";
      empty.textContent = "No friends linked yet. Invite a friend to compare XP.";
      rows.appendChild(empty);
    }
    return data;
  }

  async function syncFriends() {
    const session = window.AuthState;
    if (session?.status !== "AUTHENTICATED") return;
    const pending = sessionStorage.getItem("fitos_pending_invite");
    if (!pending && !friendsVisible()) return;
    const generation = session.generation;
    if (activeSync?.generation === generation) return;

    const request = { generation, loadingBoard: false };
    activeSync = request;
    const isCurrent = () => activeSync === request && session.generation === generation && session.status === "AUTHENTICATED";
    let inviteMessage = "";
    try {
      if (pending) {
        try {
          await Api.post("/friends/accept-invite", { code: pending });
          inviteMessage = "Friend connected.";
        } catch (error) {
          if (![400, 404, 409].includes(error.status)) throw error;
          inviteMessage = error.message || "This friend invite could not be accepted.";
        }
        if (!isCurrent()) return;
        if (sessionStorage.getItem("fitos_pending_invite") === pending) sessionStorage.removeItem("fitos_pending_invite");
      }
      if (!friendsVisible()) return;
      render();
      request.loadingBoard = true;
      const board = await Api.get("/friends/leaderboard");
      if (!isCurrent() || !friendsVisible()) return;
      const own = board.members.find(member => member.isYou && member.id === session.user.id);
      if (!own || !Number.isFinite(own.xp)) throw new Error("Missing XP for the signed-in account.");

      // Paint both views together from the same completed-workout snapshot.
      renderLeaderboard(board, document.getElementById("fitos-private-friend-rows"));
      updateXpDisplay(own.xp, board.currentStreak, board.members.indexOf(own) + 1);
      const shareButton = document.getElementById("fitos-gamification-share");
      shareButton.dataset.inviteUrl = board.inviteUrl || "";
      shareButton.disabled = !board.inviteUrl;
      document.getElementById("fitos-gamification-status").textContent = inviteMessage;
    } catch (error) {
      if (!isCurrent()) return;
      if (friendsVisible()) {
        render();
        const rows = document.getElementById("fitos-private-friend-rows");
        if (!rows.childElementCount) rows.textContent = "Friends leaderboard is temporarily unavailable.";
        document.getElementById("fitos-gamification-status").textContent = "Could not sync XP. Retrying shortly.";
      }
      console.warn("[FACHS] Could not sync the friend leaderboard.", error);
    } finally {
      if (activeSync === request) activeSync = null;
    }
  }

  function render() {
    const host = document.getElementById("friends-content");
    if (!host || document.getElementById("fitos-gamification-card")) return;
    const card = document.createElement("section");
    card.id = "fitos-gamification-card";
    card.className = "fitos-gamification-card";
    card.setAttribute("aria-label", "Your XP and level");
    card.innerHTML = `
      <div class="reward-summary">
        <div class="reward-score">
          <div class="reward-level">
            ${rewardIcon('<path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H3v1a5 5 0 0 0 5 5m9-6h4v1a5 5 0 0 1-5 5m-4 2v4m-4 3h8l-1-3H9z"/>')}
            <span id="fitos-gamification-level">Your progress</span>
          </div>
          <div id="fitos-gamification-xp"><strong>…</strong> XP</div>
        </div>
        <div class="reward-emblem" aria-hidden="true">
          <svg viewBox="0 0 112 112" fill="none">
            <defs>
              <linearGradient id="reward-rim" x1="20%" y1="0%" x2="80%" y2="100%">
                <stop stop-color="#e3ffda"/><stop offset=".27" stop-color="#55d79e"/>
                <stop offset=".56" stop-color="#178571"/><stop offset=".8" stop-color="#8af7c7"/>
                <stop offset="1" stop-color="#259277"/>
              </linearGradient>
              <linearGradient id="reward-center" x2="0" y2="1">
                <stop stop-color="#164d42"/><stop offset="1" stop-color="#07251f"/>
              </linearGradient>
              <path id="reward-hex" d="M49 6q7-4 14 0l33 19q7 4 7 12v38q0 8-7 12l-33 19q-7 4-14 0L16 87q-7-4-7-12V37q0-8 7-12z"/>
            </defs>
            <use href="#reward-hex" fill="#0d6255" y="3"/>
            <use href="#reward-hex" fill="url(#reward-rim)"/>
            <use href="#reward-hex" transform="translate(5.6 5.6) scale(.9)" fill="url(#reward-center)" stroke="#094031" stroke-width="2"/>
            <use href="#reward-hex" transform="translate(10.08 10.08) scale(.82)" stroke="url(#reward-rim)" opacity=".55"/>
          </svg>
          <img src="/assets/site-logo.png" alt="" width="96" height="96">
        </div>
      </div>
      <div class="reward-track" role="progressbar" aria-label="Level progress" aria-valuemin="0" aria-valuemax="${XP_PER_LEVEL}">
        <span id="fitos-gamification-progress"></span>
      </div>
      <div class="reward-line reward-caption">
        <span id="fitos-gamification-next"></span>
        <span class="reward-percent"></span>
      </div>
      <div class="reward-line reward-footer">
        <span class="reward-streak">
          ${rewardIcon('<path d="M12 22a8 8 0 0 0 8-8c0-3-1.4-5.8-4-8 0 2-1 3.6-2.2 4.3C14.5 7 12.7 3.5 9 2c1 6-5 7.5-5 12a8 8 0 0 0 8 8z"/><path d="M9 19a3 3 0 0 0 6 0c0-2.2-1.8-3.4-3-5-1.4 2.3-3 3-3 5z"/>')}
          <span id="fitos-gamification-consistency"></span>
        </span>
        <button type="button" aria-haspopup="dialog">How to earn XP ${rewardIcon('<path d="m9 6 6 6-6 6"/>')}</button>
      </div>
      <dialog aria-labelledby="reward-title">
        <h2 id="reward-title">How to earn XP</h2>
        <p>Every ${XP_PER_LEVEL} XP takes you up one level.</p>
        <div class="reward-line">Complete a workout <strong>+100 XP</strong></div>
        <div class="reward-line">Train on a consecutive day <strong>+25 XP</strong></div>
        <form method="dialog"><button class="reward-action">Done</button></form>
      </dialog>`;
    const guide = card.querySelector("dialog");
    card.querySelector("[aria-haspopup]").addEventListener("click", () => guide.showModal());
    host.appendChild(card);

    const board = document.createElement("section");
    board.id = "fitos-private-leaderboard";
    board.className = "fitos-private-leaderboard";
    board.setAttribute("aria-labelledby", "reward-board-title");
    board.innerHTML = `
      <div class="reward-line reward-heading">
        <h2 id="reward-board-title">Friends leaderboard</h2>
        <span>All time</span>
      </div>`;
    const rows = document.createElement("div");
    rows.id = "fitos-private-friend-rows";
    rows.textContent = "Loading leaderboard…";
    board.appendChild(rows);
    const addFriend = document.createElement("details");
    addFriend.className = "fitos-add-friend";
    addFriend.innerHTML = `
      <summary>
        ${rewardIcon('<path d="m10 14 4-4M8 11l-2 2a4.25 4.25 0 0 0 6 6l2-2m2-4 2-2a4.25 4.25 0 0 0-6-6l-2 2"/>')}
        Add a friend by invite link
        ${rewardIcon('<path d="m6 9 6 6 6-6"/>')}
      </summary>
      <form>
        <label for="fitos-friend-link">Your friend's invite link</label>
        <input id="fitos-friend-link" name="invite" required autocomplete="off" spellcheck="false" placeholder="Paste the FACHS invite link">
        <button class="reward-action" type="submit">Add friend</button>
        <p role="status"></p>
      </form>`;
    const invite = document.createElement("button");
    invite.type = "button";
    invite.id = "fitos-gamification-share";
    invite.disabled = true;
    invite.className = "reward-action";
    invite.innerHTML = `
      ${rewardIcon('<circle cx="9" cy="7" r="4"/><path d="M2 21v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2m3-13v6m-3-3h6"/>')}
      <span>Invite friends</span>`;
    const status = document.createElement("p");
    status.id = "fitos-gamification-status";
    status.setAttribute("role", "status");
    board.append(invite, status, addFriend);
    host.appendChild(board);

    const form = addFriend.querySelector("form");
    addFriend.addEventListener("toggle", () => {
      if (addFriend.open) form.scrollIntoView({ block: "center" });
    });
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const input = form.elements.namedItem("invite");
      const message = form.querySelector("[role=status]");
      let code = input.value.trim();
      if (!/^[a-f0-9]{36}$/i.test(code)) {
        try {
          const url = new URL(code);
          const hosts = ["fachs.fit", "www.fachs.fit", "adaptive-fit-web.onrender.com", location.hostname];
          code = hosts.includes(url.hostname) ? url.searchParams.get("invite") || "" : "";
        } catch { code = ""; }
      }
      if (!/^[a-f0-9]{36}$/i.test(code)) {
        message.textContent = "Paste the invite link from your friend’s FACHS Rewards screen.";
        form.scrollIntoView({ block: "center" });
        return;
      }
      const submit = form.querySelector("button");
      submit.disabled = true;
      message.textContent = "Connecting…";
      try {
        await Api.post("/friends/accept-invite", { code });
        if (!form.isConnected) return;
        message.textContent = "Friend connected.";
        input.value = "";
        openFriends();
      } catch (error) {
        message.textContent = error.message || "Could not connect this friend. Try again.";
      } finally {
        submit.disabled = false;
        if (form.isConnected && addFriend.open && friendsVisible()) form.scrollIntoView({ block: "center" });
      }
    });

    let copyTimeout;
    invite.addEventListener("click", async () => {
      const inviteUrl = invite.dataset.inviteUrl;
      if (!inviteUrl) return;
      if (navigator.share) {
        try {
          await navigator.share({ title: "FACHS", text: SHARE_TEXT, url: inviteUrl });
          return;
        } catch (error) {
          if (error?.name === "AbortError" || !invite.isConnected) return;
        }
      }
      const text = SHARE_TEXT + "\n" + inviteUrl;
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(text);
          const label = invite.querySelector("span");
          label.textContent = "Invite copied!";
          clearTimeout(copyTimeout);
          copyTimeout = setTimeout(() => { label.textContent = "Invite friends"; }, 2200);
          return;
        } catch { /* Fall back to a selectable invite link. */ }
      }
      window.prompt("Copy your invite:", text);
    });
  }

  function openFriends() {
    // A request started before reopening the tab may predate a completed workout.
    if (activeSync?.loadingBoard) activeSync = null;
    void syncFriends();
  }

  window.addEventListener("fitos:authenticated", () => {
    document.getElementById("friends-content")?.replaceChildren();
    void syncFriends();
  });
  window.addEventListener("fitos:friends-opened", openFriends);
  window.addEventListener("focus", () => { void syncFriends(); });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void syncFriends();
  });
  window.setInterval(() => {
    if (friendsVisible()) void syncFriends();
  }, REFRESH_INTERVAL_MS);

  void syncFriends();
})();
