(() => {
  "use strict";

  const SHARE_TEXT = "Bhai abhi to gym chalne";
  const XP_PER_LEVEL = 500;
  const REFRESH_INTERVAL_MS = 30_000;
  let activeSync = null;

  function friendsVisible() {
    return !document.hidden && document.getElementById("screen-friends")?.classList.contains("active");
  }

  function updateXpDisplay(xp, currentStreak) {
    const card = document.getElementById("fitos-gamification-card");
    const level = Math.floor(xp / XP_PER_LEVEL) + 1;
    const progress = xp % XP_PER_LEVEL;
    card.querySelector("#fitos-gamification-xp").textContent = xp.toLocaleString() + " XP";
    card.querySelector("#fitos-gamification-level").textContent = "Level " + level;
    card.querySelector("#fitos-gamification-progress").style.width = (progress / XP_PER_LEVEL * 100) + "%";
    card.querySelector("#fitos-gamification-next").textContent = (XP_PER_LEVEL - progress) + " XP to next level";
    card.querySelector("#fitos-gamification-workouts").textContent =
      "Your total XP is saved to your FACHS account";
    card.querySelector("#fitos-gamification-consistency").textContent =
      (currentStreak == null ? "Streak unavailable" : currentStreak + " day current streak") + " · XP synced from database";
  }

  function renderLeaderboard(data, rows) {
    const members = Array.isArray(data?.members) ? data.members : [];
    if (!rows) return data;
    rows.replaceChildren();
    rows.className = "fitos-friend-grid";
    if (!members.length) {
      const empty = document.createElement("div");
      empty.className = "fitos-friends-empty";
      empty.textContent = "No leaderboard entries yet. Invite a friend to start comparing workouts.";
      rows.appendChild(empty);
    }
    members.forEach((member, index) => {
      const item = document.createElement("article");
      item.className = "fitos-friend-card" + (member.isYou ? " is-you" : "");
      const top = document.createElement("div");
      top.className = "fitos-friend-card-top";
      const rank = document.createElement("span");
      rank.className = "fitos-friend-rank";
      rank.textContent = "#" + (index + 1);
      const avatar = document.createElement("span");
      avatar.className = "fitos-friend-avatar";
      avatar.textContent = (member.name || "F").trim().charAt(0).toUpperCase();
      top.append(rank, avatar);
      const name = document.createElement("div");
      name.className = "fitos-friend-name";
      name.textContent = (member.name || "FACHS member") + (member.isYou ? " (You)" : "");
      const stats = document.createElement("div");
      stats.className = "fitos-friend-stats";
      const xp = document.createElement("strong");
      xp.textContent = (Number(member.xp) || 0).toLocaleString() + " XP";
      stats.append(xp);
      item.append(top, name, stats);
      rows.appendChild(item);
    });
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
        } catch (error) {
          if (![400, 404, 409].includes(error.status)) throw error;
          inviteMessage = error.status === 409 ? "This friend link is already connected." : "This friend invite link is invalid or no longer available.";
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
      updateXpDisplay(own.xp, board.currentStreak);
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
    card.setAttribute("aria-label", "FACHS gamification");
    card.innerHTML = `
      <div class="fitos-gamification-top">
        <div>
          <div class="fitos-gamification-eyebrow">FACHS REWARDS</div>
          <div class="fitos-gamification-xp" id="fitos-gamification-xp">Calculating XP…</div>
          <div class="fitos-gamification-level" id="fitos-gamification-level">Level 1</div>
        </div>
        <div class="fitos-gamification-invite">
          <div class="fitos-gamification-invite-copy">Akele hi aage badh gaya? Apne doston ko bhi saath le chalo.</div>
          <div class="fitos-gamification-friends" aria-hidden="true"><span></span><span></span><span></span></div>
          <button type="button" class="fitos-gamification-share" id="fitos-gamification-share">Invite friends</button>
        </div>
      </div>
      <div class="fitos-gamification-track"><span id="fitos-gamification-progress"></span></div>
      <div class="fitos-gamification-next" id="fitos-gamification-next">500 XP to next level</div>
      <div class="fitos-gamification-recent" id="fitos-gamification-workouts">Loading completed workouts…</div>
      <div class="fitos-gamification-recent" id="fitos-gamification-consistency">Calculating consistency…</div>
      <p class="fitos-gamification-note" id="fitos-gamification-status" aria-live="polite"></p>
      <details class="fitos-gamification-rules">
        <summary>How to earn XP</summary>
        <ul>
          <li>Complete a workout <strong>+100 XP</strong></li>
          <li>Train on a consecutive day <strong>+25 bonus XP</strong></li>
        </ul>
      </details>`;
    host.appendChild(card);

    const board = document.createElement("section");
    board.id = "fitos-private-leaderboard";
    board.className = "fitos-private-leaderboard";
    const heading = document.createElement("h3");
    heading.textContent = "My friends leaderboard";
    board.appendChild(heading);
    const rows = document.createElement("div");
    rows.id = "fitos-private-friend-rows";
    rows.textContent = "Loading private leaderboard…";
    board.appendChild(rows);
    host.appendChild(board);

    document.getElementById("fitos-gamification-share").addEventListener("click", async () => {
      const generation = window.AuthState.generation;
      let inviteUrl;
      const message = SHARE_TEXT;
      const button = document.getElementById("fitos-gamification-share");
      try {
        const data = await Api.get("/friends/leaderboard");
        if (window.AuthState.generation !== generation || !button.isConnected) return;
        if (!data?.inviteUrl) throw new Error("The server did not return your permanent invite link.");
        inviteUrl = data.inviteUrl;
      } catch (error) {
        const status = document.getElementById("fitos-gamification-status");
        if (status) status.textContent = "Your unique invite link could not be loaded. Please try again.";
        console.warn("[FACHS] Invite link unavailable", error);
        return;
      }
      try {
        if (navigator.share) await navigator.share({ title: "FACHS", text: message, url: inviteUrl });
        else if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(message + "\n" + inviteUrl);
          button.textContent = "Copied!";
        } else {
          window.prompt("Copy your invite:", message + "\n" + inviteUrl);
        }
      } catch (error) {
        if (error?.name !== "AbortError") console.warn("[FACHS] Share unavailable.", error);
      }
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
