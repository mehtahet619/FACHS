(() => {
  "use strict";

  const SHARE_TEXT = "Bhai abhi to gym chalne";
  const XP_PER_LEVEL = 500;
  const REFRESH_INTERVAL_MS = 30_000;
  let activeSync = null;

  function friendsVisible() {
    return !document.hidden && document.getElementById("screen-friends")?.classList.contains("active");
  }

  function updateXpDisplay(xp, currentStreak, rank) {
    const card = document.getElementById("fitos-gamification-card");
    const level = Math.floor(xp / XP_PER_LEVEL) + 1;
    const progress = xp % XP_PER_LEVEL;
    card.querySelector("#fitos-gamification-xp").textContent = xp.toLocaleString() + " XP";
    card.querySelector("#fitos-gamification-level").textContent = "Level " + level + " · Rank #" + rank;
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
    if (!members.some(member => !member.isYou)) {
      const empty = document.createElement("div");
      empty.className = "fitos-friends-empty";
      empty.textContent = "No friends linked yet. Share your invite, or add a friend using their link.";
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
          <button type="button" class="fitos-gamification-share" id="fitos-gamification-share" disabled>Invite friends</button>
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
    const addFriend = document.createElement("details");
    addFriend.className = "fitos-add-friend";
    addFriend.innerHTML = `
      <summary>Add a friend by invite link</summary>
      <form>
        <label for="fitos-friend-link">Your friend's invite link</label>
        <input id="fitos-friend-link" name="invite" required autocomplete="off" spellcheck="false" placeholder="Paste the FACHS invite link">
        <button class="btn btn-mint" type="submit">Add friend</button>
        <p role="status"></p>
      </form>`;
    board.appendChild(addFriend);
    host.appendChild(board);

    const form = addFriend.querySelector("form");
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
      }
    });

    const shareButton = document.getElementById("fitos-gamification-share");
    shareButton.addEventListener("click", async () => {
      const inviteUrl = shareButton.dataset.inviteUrl;
      if (!inviteUrl) return;
      if (navigator.share) {
        try {
          await navigator.share({ title: "FACHS", text: SHARE_TEXT, url: inviteUrl });
          return;
        } catch (error) {
          if (error?.name === "AbortError" || !shareButton.isConnected) return;
        }
      }
      const text = SHARE_TEXT + "\n" + inviteUrl;
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(text);
          shareButton.textContent = "Copied!";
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
