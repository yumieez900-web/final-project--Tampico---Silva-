const $ = (s) => document.querySelector(s);

const get = (key) => JSON.parse(localStorage.getItem(key) || "null");

const set = (key, value) => localStorage.setItem(key, JSON.stringify(value));

let users = get("cluborg-users") || [];
let currentUser = get("cluborg-current-user");
let clubs = get("cluborg-clubs") || [];

// make sure the logged-in user is the latest saved copy of their account
if (currentUser) {
  const fresh = users.find((u) => u.id === currentUser.id);
  if (fresh) currentUser = fresh;
}

let activeClub = null;
let activeTab = "overview";
let activePostDetail = null;

// ✦ NEW: biggest video allowed (browser storage is small)
const MAX_VIDEO_BYTES = 2.5 * 1024 * 1024;

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c],
  );

const uid = () => "id" + Date.now() + Math.random().toString(16).slice(2);



// =========================================================
// NOTIFICATIONS — stored on each user's account
// =========================================================

function saveUserNotifications(user) {
  if (!user) return;

  users = users.map((u) => (u.id === user.id ? user : u));
  set("cluborg-users", users);

  if (currentUser?.id === user.id) {
    currentUser = user;
    set("cluborg-current-user", currentUser);
  }
}

function addUserNotification(userId, title, message, clubId = "") {
  if (!userId) return;

  const recipient = users.find((u) => u.id === userId);
  if (!recipient) return;

  if (!Array.isArray(recipient.notifications)) {
    recipient.notifications = [];
  }

  recipient.notifications.unshift({
    id: uid(),
    title,
    message,
    clubId,
    createdAt: Date.now(),
    read: false,
  });

  recipient.notifications = recipient.notifications.slice(0, 50);
  saveUserNotifications(recipient);
  renderNotifications();
}

function notifyOtherClubMembers(club, title, message) {
  if (!club || !Array.isArray(club.members)) return;

  club.members.forEach((member) => {
    if (member.id !== currentUser?.id) {
      addUserNotification(member.id, title, message, club.id);
    }
  });
}

function renderNotifications() {
  const count = $("#notificationCount");
  const list = $("#notificationList");
  const button = $("#notificationBtn");

  if (!count || !list || !button) return;

  const savedUser = currentUser
    ? users.find((u) => u.id === currentUser.id)
    : null;

  const notifications = Array.isArray(savedUser?.notifications)
    ? savedUser.notifications
    : [];

  const unread = notifications.filter((item) => !item.read).length;
  count.textContent = unread ? String(unread) : "";
  count.style.display = unread ? "inline-flex" : "none";

  button.title = currentUser
    ? "Notifications"
    : "Log in to view notifications";

  if (!currentUser) {
    list.innerHTML =
      '<p class="notification-empty">Log in to view your notifications.</p>';
    return;
  }

  if (!notifications.length) {
    list.innerHTML =
      '<p class="notification-empty">You\'re all caught up!</p>';
    return;
  }

  list.innerHTML = notifications.map((item) => `
    <div class="notification-item ${item.read ? "" : "unread"}">
      <p><strong>${esc(item.title)}</strong></p>
      <p>${esc(item.message)}</p>
      <small>${new Date(item.createdAt).toLocaleString()}</small>
    </div>
  `).join("");
}

function markAllNotificationsRead() {
  if (!currentUser) return;

  const user = users.find((u) => u.id === currentUser.id);
  if (!user || !Array.isArray(user.notifications)) return;

  user.notifications.forEach((item) => {
    item.read = true;
  });

  saveUserNotifications(user);
  renderNotifications();
}


// ✦ CHANGED: save() now tells you if the browser storage is full
function save() {
  try {
    set("cluborg-clubs", clubs);
    return true;
  } catch (err) {
    toast(
      "Browser storage is full. Try a smaller photo/video or delete old posts.",
    );
    return false;
  }
}

function toast(msg) {
  const t = $("#toast");
  if (!t) return;

  t.textContent = msg;
  t.classList.add("show");

  setTimeout(() => t.classList.remove("show"), 2300);
}

function openModal(html) {
  $("#modalContent").innerHTML = html;
  $("#modalBackdrop").classList.add("show");
}

function closeModal() {
  $("#modalBackdrop").classList.remove("show");
  activePostDetail = null;
}

function avatarHTML(user) {
  return user?.avatar
    ? `<img class="tiny-avatar" src="${user.avatar}" alt="">`
    : "👤";
}

function updateHeader() {
  if (!$("#welcomeUser")) return;

  $("#welcomeUser").textContent = currentUser
    ? `Hi, ${currentUser.name}`
    : "Guest";

  $("#accountBtn").textContent = currentUser?.avatar
    ? ""
    : currentUser?.name?.[0]?.toUpperCase() || "?";

  if (currentUser?.avatar) {
    $("#accountBtn").style.backgroundImage = `url(${currentUser.avatar})`;
    $("#accountBtn").style.backgroundSize = "cover";
    $("#accountBtn").style.color = "transparent";
  } else {
    $("#accountBtn").style.backgroundImage = "";
    $("#accountBtn").style.color = "#281744";
  }
  renderNotifications();
}

// =========================================================
// ACCOUNTS — SIGN UP, LOG IN, PASSWORDS
// =========================================================

// hash a password (the account id is used as a salt)
async function hashPassword(password, salt) {
  const text = `cluborg:${salt}:${password}`;

  if (window.crypto && crypto.subtle) {
    const data = new TextEncoder().encode(text);
    const buf = await crypto.subtle.digest("SHA-256", data);

    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  // fallback for very old browsers
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return "x" + h;
}

// read an image file as a data URL
function readFile(file) {
  return new Promise((resolve) => {
    if (!file || !file.size) return resolve("");

    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.readAsDataURL(file);
  });
}

// find a saved account by name (not case sensitive)
function findUserByName(name) {
  return users.find(
    (u) => u.name.trim().toLowerCase() === name.trim().toLowerCase(),
  );
}

// show an error message inside the account form
function authError(msg) {
  const e = $("#authError");
  if (e) e.textContent = msg;
}

// start a session for a user (log them in)
function startSession(user, message) {
  currentUser = user;
  set("cluborg-current-user", currentUser);

  updateHeader();
  closeModal();
  render();

  toast(message);

  renderNotifications();
}

// opens the login/sign-up screen, or the profile if logged in
function accountForm(mode = "login") {
  if (currentUser) {
    profileView();
  } else {
    authView(mode);
  }
}

// LOG IN / CREATE ACCOUNT SCREEN
function authView(mode = "login") {
  const isLogin = mode === "login";

  openModal(`
    <p class="eyebrow">YOUR CLUBORG ACCOUNT</p>

    <h2>${isLogin ? "Welcome back" : "Create your account"}</h2>

    <p class="modal-sub">
      ${
        isLogin
          ? "Log in with your name and password to get back to your clubs."
          : "Pick a name and a password. Your account is saved in this browser, so you can log back in anytime."
      }
    </p>

    <div class="tabs" style="margin-top:0">
      <button type="button" class="tab ${isLogin ? "active" : ""}" id="showLogin">
        Log in
      </button>
      <button type="button" class="tab ${!isLogin ? "active" : ""}" id="showSignup">
        Create account
      </button>
    </div>

    <form id="authForm">

      <div class="field">
        <label>Your name</label>
        <input
          name="name"
          required
          maxlength="40"
          autocomplete="username"
          placeholder="Enter your name"
        >
      </div>

      <div class="field">
        <label>Password</label>
        <input
          name="password"
          type="password"
          required
          minlength="4"
          maxlength="64"
          autocomplete="${isLogin ? "current-password" : "new-password"}"
          placeholder="${isLogin ? "Enter your password" : "Create a password (min 4 characters)"}"
        >
      </div>

      ${
        isLogin
          ? ""
          : `
        <div class="field">
          <label>Confirm password</label>
          <input
            name="confirm"
            type="password"
            required
            minlength="4"
            maxlength="64"
            autocomplete="new-password"
            placeholder="Type the password again"
          >
        </div>

        <div class="field">
          <label>Choose profile picture</label>
          <input type="file" name="avatar" accept="image/*">
          <small class="muted">Optional — choose a photo from your device.</small>
        </div>
      `
      }

      <p id="authError" class="muted" style="color:#f4a9c3;min-height:16px"></p>

      <div class="modal-actions">
        <button class="btn primary">
          ${isLogin ? "Log in" : "Create account ✦"}
        </button>
      </div>

    </form>
  `);

  $("#showLogin").onclick = () => authView("login");
  $("#showSignup").onclick = () => authView("signup");

  $("#authForm").onsubmit = async (e) => {
    e.preventDefault();

    const f = new FormData(e.target);
    const name = f.get("name").trim();
    const password = f.get("password");

    if (!name) return authError("Please enter your name.");

    // ---------- LOG IN ----------
    if (isLogin) {
      const user = findUserByName(name);

      if (!user) {
        return authError(
          "No account found with that name. Try 'Create account'.",
        );
      }

      const hash = await hashPassword(password, user.id);

      // old demo accounts had no password: the first one entered becomes it
      if (!user.passHash) {
        user.passHash = hash;
        set("cluborg-users", users);
      } else if (user.passHash !== hash) {
        return authError("Wrong password. Please try again.");
      }

      return startSession(user, `Welcome back, ${user.name}!`);
    }

    // ---------- CREATE ACCOUNT ----------
    if (findUserByName(name)) {
      return authError("That name is already taken. Choose another name.");
    }

    if (password.length < 4) {
      return authError("Password must be at least 4 characters.");
    }

    if (password !== f.get("confirm")) {
      return authError("Passwords do not match.");
    }

    const avatar = await readFile(f.get("avatar"));
    const id = uid();

    const user = {
      id,
      name,
      avatar,
      passHash: await hashPassword(password, id),
    };

    users.push(user);
    set("cluborg-users", users);

    startSession(user, "Account created. Welcome to ClubOrg!");
  };
}

// PROFILE SCREEN (when logged in)
function profileView() {
  openModal(`
    <p class="eyebrow">YOUR CLUBORG PROFILE</p>

    <h2>Your account</h2>

    <p class="modal-sub">
      Your account is saved. When you log out you can log back in
      anytime with your name and password.
    </p>

    <form id="profileForm">

      <div class="field">
        <label>Your name</label>
        <input
          name="name"
          required
          maxlength="40"
          value="${esc(currentUser.name)}"
        >
      </div>

      <div class="field">
        <label>Change profile picture</label>
        <input type="file" name="avatar" accept="image/*">
        <small class="muted">Optional — leave empty to keep your current photo.</small>
      </div>

      <div class="field">
        <label>New password</label>
        <input
          name="password"
          type="password"
          minlength="4"
          maxlength="64"
          autocomplete="new-password"
          placeholder="Leave empty to keep your current password"
        >
      </div>

      <p id="authError" class="muted" style="color:#f4a9c3;min-height:16px"></p>

      <button type="button" id="logoutBtn" class="btn ghost">Log out</button>

      <div class="modal-actions">
        <button class="btn primary">Save profile</button>
      </div>

    </form>
  `);

  $("#profileForm").onsubmit = async (e) => {
    e.preventDefault();

    const f = new FormData(e.target);
    const name = f.get("name").trim();
    const password = f.get("password");

    if (!name) return authError("Please enter your name.");

    const other = findUserByName(name);

    if (other && other.id !== currentUser.id) {
      return authError("That name is already taken.");
    }

    if (password && password.length < 4) {
      return authError("Password must be at least 4 characters.");
    }

    const newAvatar = await readFile(f.get("avatar"));

    const updated = {
      ...currentUser,
      name,
      avatar: newAvatar || currentUser.avatar || "",
    };

    if (password) {
      updated.passHash = await hashPassword(password, updated.id);
    }

    users = users.map((u) => (u.id === updated.id ? updated : u));
    set("cluborg-users", users);

    startSession(updated, "Profile saved!");
  };

  // logging out keeps the account saved in "cluborg-users"
  $("#logoutBtn").onclick = () => {
    currentUser = null;

    localStorage.removeItem("cluborg-current-user");

    updateHeader();
    closeModal();
    render();

    toast("Logged out. Your account is saved — log in anytime.");
  };
}

function requireUser() {
  if (currentUser) return true;

  accountForm("login");
  toast("Please log in or create an account first.");

  return false;
}

// CREATE CLUB

function createForm() {
  if (!requireUser()) return;

  openModal(`
    <p class="eyebrow">START A COMMUNITY</p>

    <h2>Create your club</h2>

    <p class="modal-sub">
      Start with an empty club space.
      You can invite people and customize permissions.
    </p>

    <form id="clubForm">

      <div class="form-grid">

        <div class="field">
          <label>Club name *</label>
          <input
            name="name"
            required
            maxlength="45"
            placeholder="Photography Club"
          >
        </div>

        <div class="field">
          <label>Category *</label>

          <select name="category" required>
            <option value="">Choose category</option>
            ${[
              "Arts",
              "Academic",
              "Technology",
              "Sports",
              "Community",
              "Media",
              "Other",
            ]
              .map((x) => `<option>${x}</option>`)
              .join("")}
          </select>
        </div>

        <div class="field full">
          <label>Description *</label>

          <textarea
            name="desc"
            required
            maxlength="240"
            placeholder="What is your club about?"
          ></textarea>
        </div>

        <div class="field">
          <label>Club icon</label>
          <input name="icon" value="✦" maxlength="4">
        </div>

        <div class="field">
          <label>Main club photo (optional)</label>
          <input
            name="cover"
            type="file"
            accept="image/*"
          >
        </div>

      </div>

      <div class="modal-actions">
        <button type="button" class="btn ghost cancel">
          Cancel
        </button>

        <button class="btn primary">
          Create club ✦
        </button>
      </div>

    </form>
  `);

  $(".cancel").onclick = closeModal;

  $("#clubForm").onsubmit = (e) => {
    e.preventDefault();

    const f = new FormData(e.target);
    const file = f.get("cover");

    const make = (cover) => {
      const c = {
        id: uid(),

        name: f.get("name").trim(),
        category: f.get("category"),
        desc: f.get("desc").trim(),
        icon: f.get("icon") || "✦",

        creatorId: currentUser.id,
        creatorName: currentUser.name,

        cover: cover || "",

        members: [
          {
            id: currentUser.id,
            name: currentUser.name,
            role: "creator",
            title: "",
          },
        ],

        officers: [],

        officerPerms: {
          manageCover: false,
          moderateChat: false,
          managePosts: false,
        },

        posts: [],
        notes: [],
        tasks: [],
        messages: [],
        requests: [],
      };

      clubs.unshift(c);

      save();
      closeModal();
      render();

      toast("Your club was created!");

      openClub(c.id);
    };

    if (file && file.size) {
      const r = new FileReader();

      r.onload = () => make(r.result);
      r.readAsDataURL(file);
    } else {
      make("");
    }
  };
}

// MEMBER AND PERMISSION CHECKS

function member(c) {
  return c.members.find((m) => m.id === currentUser?.id);
}

function isCreator(c) {
  return c.creatorId === currentUser?.id;
}

function isOfficer(c) {
  return c.officers.some((o) => o.id === currentUser?.id);
}

function can(c, perm) {
  return isCreator(c) || (isOfficer(c) && !!c.officerPerms?.[perm]);
}

// creator or officer can review join requests
function isStaff(c) {
  return !!currentUser && (isCreator(c) || isOfficer(c));
}

// ✦ NEW: who may delete a post (photo / video / update)?
// the person who posted it, the creator, or an officer
// (only if the creator turned on the officer delete permission)
function canDeletePost(c, p) {
  return (
    !!currentUser && (p.authorId === currentUser.id || can(c, "managePosts"))
  );
}

// ✦ NEW: who may delete a note? same rule as posts
function canDeleteNote(c, n) {
  return (
    !!currentUser && (n.authorId === currentUser.id || can(c, "managePosts"))
  );
}

// ✦ NEW: show a photo or a video depending on what was uploaded
function mediaHTML(p, extraClass = "") {
  if (!p.image) return "";

  if (String(p.image).startsWith("data:video")) {
    return `<video class="post-photo post-video ${extraClass}" src="${p.image}" controls preload="metadata"></video>`;
  }

  return `<img class="post-photo ${extraClass}" src="${p.image}" alt="Club post photo">`;
}

// the current user's own pending/declined request for a club
function myRequest(c) {
  if (!currentUser) return null;
  return (
    (c.requests || []).find(
      (r) => r.userId === currentUser.id && r.status !== "accepted",
    ) || null
  );
}

// number of pending requests
function pendingCount(c) {
  return (c.requests || []).filter((r) => r.status === "pending").length;
}

// MAIN PAGE RENDERING

function render() {
  updateHeader();

  const q = ($("#searchInput")?.value || "").toLowerCase();
  const cat = $("#categoryFilter")?.value || "All";

  const filtered = clubs.filter(
    (c) =>
      (cat === "All" || c.category === cat) &&
      `${c.name} ${c.desc}`.toLowerCase().includes(q),
  );

  // DISCOVER CLUBS

  if ($("#clubGrid")) {
    $("#clubGrid").innerHTML =
      filtered
        .map(
          (c) => `
            <article
              class="club-card"
              data-open="${c.id}"
              tabindex="0"
              role="button"
              aria-label="Open ${esc(c.name)} club"
            >

              <div
                class="club-cover"
                style="${c.cover ? `background-image:url('${c.cover}')` : ""}"
              ></div>

              <div class="club-top">
                <div class="club-icon">${esc(c.icon)}</div>
                <span class="pill">${esc(c.category)}</span>
              </div>

              <h3>${esc(c.name)}</h3>

              <p>${esc(c.desc)}</p>

              <div class="club-foot">
                <small>♧ ${c.members.length} members</small>

                <button type="button" data-open="${c.id}">
                  View club ↗
                </button>
              </div>

            </article>
          `,
        )
        .join("") ||
      `
        <div class="empty-state">
          <div>✧</div>
          <h3>No clubs yet</h3>
          <p>
            Be the first to create a club
            for your campus community.
          </p>
          <button class="btn primary" id="emptyCreate">
            Create a club
          </button>
        </div>
      `;
  }

  // MY CLUBS

  const joined = clubs.filter((c) => member(c));

  if ($("#myClubs")) {
    $("#myClubs").innerHTML = joined.length
      ? `
        <div class="my-list">
          ${joined
            .map((c) => {
              const pend = isStaff(c) ? pendingCount(c) : 0;
              const m = member(c);

              return `
            <div class="my-item">

              <h3>${esc(c.icon)} ${esc(c.name)}</h3>

              <p>
                ${c.members.length} members ·
                ${esc(m.role)}${m.title ? " · " + esc(m.title) : ""}
                ${pend ? ` · <span class="notify-dot">🔔 ${pend} pending</span>` : ""}
              </p>

              <button
                class="btn ghost small"
                data-open="${c.id}"
              >
                Open workspace ↗
              </button>

            </div>
          `;
            })
            .join("")}
        </div>
      `
      : `
        <div class="empty-state">
          <div>✧</div>
          <h3>Your orbit starts here</h3>
          <p>Create a club or join one to see it here.</p>
          <button class="btn primary" id="emptyCreate">
            Create your first club
          </button>
        </div>
      `;
  }

  // STATISTICS

  if ($("#statClubs")) {
    $("#statClubs").textContent = clubs.length;
  }

  if ($("#statMembers")) {
    $("#statMembers").textContent = clubs.reduce(
      (n, c) => n + c.members.length,
      0,
    );
  }

  // COMMUNITY FEED

  if ($("#feedGrid")) {
    const posts = clubs
      .flatMap((c) =>
        (c.posts || [])
          .filter((p) => p.visibility === "public")
          .map((p) => ({ c, p })),
      )
      .sort((a, b) => b.p.created - a.p.created);

    $("#feedGrid").innerHTML = posts.length
      ? posts.map(({ c, p }) => postHTML(c, p, true)).join("")
      : `
        <div class="empty-state">
          <div>✧</div>
          <h3>Your feed is waiting</h3>
          <p>
            Public club posts will appear here
            once members start sharing.
          </p>
        </div>
      `;
  }
}

// POST DISPLAY

function timeAgo(ts) {
  if (!ts) return "";

  const s = Math.floor((Date.now() - ts) / 1000);

  if (s < 60) return "Just now";
  if (s < 3600) return Math.floor(s / 60) + " min ago";
  if (s < 86400) return Math.floor(s / 3600) + " hr ago";

  return new Date(ts).toLocaleDateString();
}

function postHTML(c, p, feed = false) {
  const authorUser =
    users.find((u) => u.id === p.authorId) ||
    (currentUser?.id === p.authorId ? currentUser : null);

  const author =
    c.members.find((m) => m.id === p.authorId)?.name ||
    authorUser?.name ||
    p.authorName ||
    "Member";

  const avatar = authorUser?.avatar
    ? `<img class="post-avatar" src="${authorUser.avatar}" alt="${esc(author)}">`
    : `<div class="post-avatar placeholder">${esc(author[0]?.toUpperCase() || "?")}</div>`;

  const likes = Array.isArray(p.likes) ? p.likes : [];
  const comments = Array.isArray(p.comments) ? p.comments : [];
  const liked = !!currentUser && likes.includes(currentUser.id);

  const visibility =
    p.visibility === "public"
      ? "🌐 Public"
      : p.visibility === "club"
        ? "👥 Club members"
        : "🔒 Specific member";

  return `
    <article
      class="post-card ${feed ? "is-feed" : ""}"
      ${
        feed
          ? `data-view-post="${c.id}|${p.id}" tabindex="0" role="button" aria-label="View post from ${esc(c.name)}"`
          : ""
      }
    >
      <div class="post-head">
        ${avatar}
        <div class="post-meta">
          <b class="post-author">${esc(author)}</b>
          <span class="post-sub">
            <button type="button" class="text-link" data-open="${c.id}">${esc(c.name)}</button>
            · ${timeAgo(p.created)} · ${visibility}
          </span>
        </div>
      </div>

      ${p.text ? `<p class="post-text">${esc(p.text)}</p>` : ""}
      ${mediaHTML(p)}

      <div class="post-actions">
        ${
          feed
            ? `
              <button type="button" class="mini-btn ${liked ? "liked" : ""}" data-like-post="${c.id}|${p.id}">
                ${liked ? "♥ Liked" : "♡ Like"} · ${likes.length}
              </button>
              <button type="button" class="mini-btn" data-view-post="${c.id}|${p.id}">
                💬 Comment · ${comments.length}
              </button>
              <button type="button" class="mini-btn" data-open="${c.id}">Visit club ↗</button>
            `
            : ""
        }
        ${
          !feed && canDeletePost(c, p)
            ? `<button type="button" class="mini-btn" data-delete-post="${p.id}">Delete post</button>`
            : ""
        }
      </div>

      ${feed ? `<p class="post-hint">Click the post to view the discussion</p>` : ""}
    </article>
  `;
}

// POST DETAILS, LIKES AND COMMENTS

function renderPostDetail(clubId, postId) {
  const c = clubs.find((club) => club.id === clubId);
  const p = c?.posts?.find((post) => post.id === postId);

  if (!c || !p) {
    closeModal();
    return;
  }

  activePostDetail = { clubId, postId };

  if (!Array.isArray(p.likes)) p.likes = [];
  if (!Array.isArray(p.comments)) p.comments = [];

  const authorUser =
    users.find((u) => u.id === p.authorId) ||
    (currentUser?.id === p.authorId ? currentUser : null);

  const author =
    c.members.find((m) => m.id === p.authorId)?.name ||
    authorUser?.name ||
    p.authorName ||
    "Member";

  const commentsHTML = p.comments.length
    ? p.comments
        .map(
          (comment) => `
        <div class="feed-comment">
          <b>${esc(comment.authorName || "Member")}</b>
          <p>${esc(comment.text)}</p>
          <small>${timeAgo(comment.created)}</small>
        </div>
      `,
        )
        .join("")
    : `<p class="muted">No comments yet. Start the conversation!</p>`;

  const liked = !!currentUser && p.likes.includes(currentUser.id);

  openModal(`
    <div class="post-detail">
      <p class="eyebrow">COMMUNITY POST</p>
      <h2>${esc(c.name)}</h2>
      <p class="modal-sub">Posted by ${esc(author)} · ${timeAgo(p.created)}</p>

      ${p.text ? `<p class="post-text">${esc(p.text)}</p>` : ""}
      ${mediaHTML(p, "detail-photo")}

      <div class="post-actions detail-actions">
        <button type="button" class="mini-btn ${liked ? "liked" : ""}" data-like-post="${c.id}|${p.id}">
          ${liked ? "♥ Liked" : "♡ Like"} · ${p.likes.length}
        </button>
        <button type="button" class="mini-btn" data-open="${c.id}">Visit club ↗</button>
      </div>

      <h3 class="comments-heading">Comments (${p.comments.length})</h3>
      <div class="feed-comments">${commentsHTML}</div>

      <form id="feedCommentForm" class="feed-comment-form">
        <label for="feedCommentInput">Add a comment</label>
        <textarea
          id="feedCommentInput"
          name="comment"
          maxlength="500"
          required
          placeholder="Write something kind..."
        ></textarea>
        <button class="btn primary small" type="submit">Post comment</button>
      </form>

      ${!currentUser ? `<p class="muted">Log in to like or comment on posts.</p>` : ""}
    </div>
  `);

  const form = $("#feedCommentForm");

  if (form) {
    form.onsubmit = (e) => {
      e.preventDefault();

      if (!requireUser()) return;

      const commentText = new FormData(form).get("comment").trim();

      if (!commentText) return;

      p.comments.push({
        id: uid(),
        authorId: currentUser.id,
        authorName: currentUser.name,
        text: commentText,
        created: Date.now(),
      });

      save();
      render();
      renderPostDetail(clubId, postId);

      toast("Comment added!");
    };
  }
}

// OPEN CLUB WORKSPACE

function openClub(id) {
  activeClub = clubs.find((c) => c.id === id);

  if (!activeClub) return;

  activeTab = "overview";
  renderDetail();
}

// form where a user explains why they want to join
function joinRequestForm(c) {
  if (!requireUser()) return;

  if (member(c)) {
    toast("You are already a member.");
    return;
  }

  const existing = myRequest(c);

  if (existing && existing.status === "pending") {
    toast("You already have a pending request.");
    activeTab = "requests";
    renderDetail();
    return;
  }

  openModal(`
    <p class="eyebrow">JOIN REQUEST</p>

    <h2>Request to join ${esc(c.icon)} ${esc(c.name)}</h2>

    <p class="modal-sub">
      Tell the club creator and officers why you want to join.
      They can accept, decline, or reply to you with questions.
    </p>

    <form id="joinForm">

      <div class="field">
        <label>Why do you want to join? *</label>
        <textarea
          name="message"
          required
          maxlength="500"
          placeholder="Introduce yourself and share why you'd like to join..."
        ></textarea>
      </div>

      <div class="modal-actions">
        <button type="button" class="btn ghost" id="cancelJoin">
          Cancel
        </button>
        <button class="btn primary">Send request ✦</button>
      </div>

    </form>
  `);

  $("#cancelJoin").onclick = () => renderDetail();

  $("#joinForm").onsubmit = (e) => {
    e.preventDefault();

    const message = new FormData(e.target).get("message").trim();

    if (!message) return;

    // remove an older declined request so the user can apply again
    c.requests = c.requests.filter(
      (r) => !(r.userId === currentUser.id && r.status === "declined"),
    );

    c.requests.unshift({
      id: uid(),
      userId: currentUser.id,
      userName: currentUser.name,
      message,
      status: "pending",
      created: Date.now(),
      replies: [],
      decidedBy: "",
      decidedAt: null,
    });

    addUserNotification(
  c.creatorId,
  "New join request",
  `${currentUser.name} requested to join ${c.name}.`,
  c.id
);

    save();
    render();

    activeTab = "requests";
    renderDetail();

    toast("Join request sent!");
  };
}

// one request card with its conversation
function requestThreadHTML(c, r, staffView) {
  const replies = Array.isArray(r.replies) ? r.replies : [];

  const label =
    {
      pending: "⏳ Pending",
      accepted: "✅ Accepted",
      declined: "❌ Declined",
    }[r.status] || r.status;

  return `
    <div class="request-card ${r.status}">

      <div class="request-head">
        <b>${esc(r.userName)}</b>
        <small>${timeAgo(r.created)}</small>
        <span class="status-pill ${r.status}">${label}</span>
      </div>

      <div class="request-msg">
        <small>Why ${staffView ? "they want" : "you want"} to join</small>
        <p>${esc(r.message)}</p>
      </div>

      ${
        replies.length
          ? `
        <div class="request-thread">
          ${replies
            .map(
              (rp) => `
            <div class="request-reply ${rp.byStaff ? "staff" : "applicant"}">
              <small>
                ${esc(rp.authorName)} ·
                ${rp.byStaff ? esc(rp.roleLabel || "Officer") : "Applicant"} ·
                ${timeAgo(rp.created)}
              </small>
              <p>${esc(rp.text)}</p>
            </div>
          `,
            )
            .join("")}
        </div>
      `
          : ""
      }

      ${
        r.status === "pending"
          ? `
        <form class="reply-form" data-reply-form="${r.id}">
          <input
            name="reply"
            required
            maxlength="400"
            placeholder="${staffView ? "Reply to the applicant..." : "Reply to the club..."}"
          >
          <button class="btn primary small">Send</button>
        </form>
      `
          : ""
      }

      ${
        staffView && r.status === "pending"
          ? `
        <div class="request-actions">
          <button type="button" class="btn primary small" data-accept-request="${r.id}">
            ✓ Accept
          </button>
          <button type="button" class="btn ghost small" data-decline-request="${r.id}">
            ✕ Decline
          </button>
        </div>
      `
          : ""
      }

      ${
        r.status !== "pending" && r.decidedBy
          ? `<small class="muted">Decided by ${esc(r.decidedBy)} · ${timeAgo(r.decidedAt)}</small>`
          : ""
      }

    </div>
  `;
}

function renderDetail() {
  const c = activeClub;
  if (!c) return;

  const joined = !!member(c);

  // Support clubs saved before some newer fields existed.

  if (!Array.isArray(c.members)) c.members = [];
  if (!Array.isArray(c.officers)) c.officers = [];
  if (!c.officerPerms) {
    c.officerPerms = {
      manageCover: false,
      moderateChat: false,
      managePosts: false,
    };
  }

  if (!Array.isArray(c.posts)) c.posts = [];
  if (!Array.isArray(c.notes)) c.notes = [];
  if (!Array.isArray(c.tasks)) c.tasks = [];
  if (!Array.isArray(c.messages)) c.messages = [];
  if (!Array.isArray(c.requests)) c.requests = [];

  // "requests" tab appears for creator/officers and for applicants
  const staff = isStaff(c);
  const mine = !joined ? myRequest(c) : null;

  const tabs = ["overview", "posts", "notes", "tasks", "members", "chat"];

  if (staff || mine) tabs.push("requests");

  tabs.push("settings");

  if (!tabs.includes(activeTab)) activeTab = "overview";

  const tabLabel = (t) => {
    if (t === "requests") {
      const n = staff ? pendingCount(c) : 0;
      return `Requests${n ? ` <span class="tab-badge">${n}</span>` : ""}`;
    }
    return t[0].toUpperCase() + t.slice(1);
  };

  // join area depends on request status
  let joinArea = "";

  if (!joined) {
    if (mine && mine.status === "pending") {
      joinArea = `<p class="join-note pending">⏳ Your join request is pending. Check the Requests tab to chat with the club.</p>`;
    } else if (mine && mine.status === "declined") {
      joinArea = `
        <p class="join-note declined">❌ Your last request was declined.</p>
        <button type="button" class="btn primary small" id="joinBtn">
          Request again
        </button>
      `;
    } else {
      joinArea = `
        <button type="button" class="btn primary small" id="joinBtn">
          Request to join
        </button>
      `;
    }
  }

  openModal(`
    <p class="eyebrow">
      ${esc(c.category).toUpperCase()} COMMUNITY
    </p>

    <h2>${esc(c.icon)} ${esc(c.name)}</h2>

    <p class="modal-sub">${esc(c.desc)}</p>

    <div
      class="detail-banner"
      style="background-image:${
        c.cover
          ? `url('${c.cover}')`
          : "linear-gradient(135deg,#7656a6,#d09adf)"
      }"
    ></div>

    ${
      can(c, "manageCover")
        ? `
          <label class="photo-upload">
            Change main club photo
            <input
              id="coverInput"
              type="file"
              accept="image/*"
            >
          </label>
        `
        : ""
    }

    ${joinArea}

    <div class="tabs">
      ${tabs
        .map(
          (t) => `
        <button
          class="tab ${activeTab === t ? "active" : ""}"
          data-tab="${t}"
        >
          ${tabLabel(t)}
        </button>
      `,
        )
        .join("")}
    </div>

    <div class="tab-content">
      ${tabHTML(c, joined)}
    </div>
  `);

  $("#modalContent")
    .querySelectorAll("[data-tab]")
    .forEach((b) => {
      b.onclick = () => {
        activeTab = b.dataset.tab;
        renderDetail();
      };
    });

  wireTab();
}

// CLUB TABS

function tabHTML(c, joined) {
  // OVERVIEW

  if (activeTab === "overview") {
    return `
      <p class="muted">
        Created by ${
          c.creatorId === currentUser?.id ? "You" : esc(c.creatorName)
        }
        · ${c.members.length} members
      </p>

      <p class="muted" style="margin-top:8px">
        Officers:
        ${
          c.officers
            .map((o) => {
              const m = c.members.find((x) => x.id === o.id);
              return esc(o.name) + (m?.title ? ` (${esc(m.title)})` : "");
            })
            .join(", ") || "None assigned yet"
        }
      </p>

      <div class="photo-grid">
        ${
          c.posts
            .filter((p) => p.image)
            .slice(0, 6)
            .map((p) =>
              // ✦ CHANGED: videos also show in the grid
              String(p.image).startsWith("data:video")
                ? `
                <video
                  src="${p.image}"
                  muted
                  preload="metadata"
                  data-view-post="${c.id}|${p.id}"
                  title="Click to open this post"
                  tabindex="0"
                  role="button"
                ></video>
              `
                : `
                <img
                  src="${p.image}"
                  alt="Open post"
                  data-view-post="${c.id}|${p.id}"
                  title="Click to open this post"
                  tabindex="0"
                  role="button"
                >
              `,
            )
            .join("") ||
          '<p class="muted">Photos and videos shared by members will appear here.</p>'
        }
      </div>
    `;
  }

  // POSTS

  if (activeTab === "posts") {
    return `
      ${
        joined
          ? `
            <form id="postForm">

              <div class="field">
                <label>Share a photo, video or update</label>
                <textarea
                  name="text"
                  placeholder="What's happening in your club?"
                ></textarea>
              </div>

              <div class="field">
                <label>Add photo or video (optional)</label>
                <input
                  name="image"
                  type="file"
                  accept="image/*,video/*"
                >
                <small class="muted">Videos can be up to 2.5 MB.</small>
              </div>

              <div class="field">
                <label>Who can see this post?</label>

                <select name="visibility" id="visibility">
                  <option value="public">
                    Public — everyone on ClubOrg
                  </option>

                  <option value="club">
                    Private — members of this club
                  </option>

                  <option value="specific">
                    Specific club member
                  </option>
                </select>
              </div>

              <div
                class="field"
                id="specificWrap"
                style="display:none"
              >
                <label>Select member</label>

                <select name="specific">
                  ${c.members
                    .filter((m) => m.id !== currentUser.id)
                    .map(
                      (m) => `
                        <option value="${m.id}">
                          ${esc(m.name)}
                        </option>
                      `,
                    )
                    .join("")}
                </select>
              </div>

              <button class="btn primary small">
                ＋ Publish post
              </button>

            </form>
          `
          : '<p class="muted">Join this club to see its members-only posts and share updates.</p>'
      }

      <div style="margin-top:12px">

        ${
          c.posts
            .filter(
              (p) =>
                p.visibility === "public" ||
                (joined &&
                  (p.visibility === "club" ||
                    (p.visibility === "specific" &&
                      (p.authorId === currentUser?.id ||
                        p.specificId === currentUser?.id)))),
            )
            .sort((a, b) => b.created - a.created)
            .map((p) => postHTML(c, p))
            .join("") || '<p class="muted">No posts to show yet.</p>'
        }

      </div>
    `;
  }

  // NOTES

  if (activeTab === "notes") {
    return `
      ${
        joined
          ? `
            <form id="noteForm">

              <div class="field">
                <label>New club note / announcement</label>

                <textarea
                  name="note"
                  required
                  placeholder="Meeting details, reminders, announcements..."
                ></textarea>
              </div>

              <button class="btn primary small">
                ＋ Save note
              </button>

            </form>
          `
          : '<p class="muted">Join this club to view its notes.</p>'
      }

      ${
        joined
          ? c.notes
              .map(
                (n) => `
              <div class="post-card">

                <div class="post-head">
                  <b>${esc(n.authorName)}</b>
                  <small>${new Date(n.created).toLocaleString()}</small>
                </div>

                <p>${esc(n.text)}</p>

                ${
                  canDeleteNote(c, n)
                    ? `<button class="mini-btn" data-delete-note="${n.id}">Delete</button>`
                    : ""
                }

              </div>
            `,
              )
              .join("")
          : ""
      }
    `;
  }

  // TASKS

  if (activeTab === "tasks") {
    return joined
      ? `
        <form id="taskForm">

          <div class="field">
            <label>Task title</label>
            <input
              name="title"
              required
              placeholder="What needs to be done?"
            >
          </div>

          <div class="field">
            <label>Deadline</label>
            <input name="date" type="date">
          </div>

          <button class="btn primary small">
            ＋ Add task
          </button>

        </form>

        ${c.tasks
          .map(
            (t) => `
            <div class="list-row">

              <label>
                <input
                  type="checkbox"
                  data-task="${t.id}"
                  ${t.done ? "checked" : ""}
                >

                ${esc(t.title)}

                <small>${t.date || "No deadline"}</small>
              </label>

              ${
                t.authorId === currentUser.id || isCreator(c)
                  ? `<button data-delete-task="${t.id}">Delete</button>`
                  : ""
              }

            </div>
          `,
          )
          .join("")}
      `
      : '<p class="muted">Join this club to view tasks.</p>';
  }

  // MEMBERS

  if (activeTab === "members") {
    return `
      <p class="muted">
        Club members and assigned roles.
        ${isCreator(c) ? "As creator you can make officers and give any member a custom role (e.g. Treasurer, Secretary)." : ""}
      </p>

      ${c.members
        .map(
          (m) => `
          <div class="list-row member-row">

            <span>
              ${esc(m.name)}
              ${
                m.id === c.creatorId
                  ? "· Creator"
                  : m.role === "officer"
                    ? "· Officer"
                    : "· Member"
              }
              ${m.title ? `<span class="role-tag">${esc(m.title)}</span>` : ""}
            </span>

            ${
              isCreator(c) && m.id !== c.creatorId
                ? `
                  <div class="member-controls">

                    <input
                      class="role-input"
                      data-role-input="${m.id}"
                      value="${esc(m.title || "")}"
                      maxlength="30"
                      placeholder="Assign role..."
                    >

                    <button data-save-title="${m.id}">
                      Set role
                    </button>

                    <button data-toggle-officer="${m.id}">
                      ${m.role === "officer" ? "Remove officer" : "Make officer"}
                    </button>

                  </div>
                `
                : ""
            }

          </div>
        `,
        )
        .join("")}
    `;
  }

  // REQUESTS TAB

  if (activeTab === "requests") {
    // Creator / officers: review everything
    if (isStaff(c)) {
      const pending = c.requests.filter((r) => r.status === "pending");
      const past = c.requests.filter((r) => r.status !== "pending");

      return `
        <p class="muted">
          People who asked to join this club. Read their message,
          reply if you have questions, then accept or decline.
        </p>

        <h3 class="req-heading">Pending (${pending.length})</h3>

        ${
          pending.map((r) => requestThreadHTML(c, r, true)).join("") ||
          '<p class="muted">No pending requests right now.</p>'
        }

        ${
          past.length
            ? `
          <h3 class="req-heading">Past requests</h3>
          ${past.map((r) => requestThreadHTML(c, r, true)).join("")}
        `
            : ""
        }
      `;
    }

    // Applicant: see only own request
    const mine = myRequest(c);

    return mine
      ? `
        <p class="muted">
          Your request to join this club. The creator and officers
          can reply here with questions.
        </p>
        ${requestThreadHTML(c, mine, false)}
      `
      : '<p class="muted">You have no join request for this club.</p>';
  }

  // CHAT

  if (activeTab === "chat") {
    return joined
      ? `
        <div class="chat-box" id="chatBox">

          ${
            c.messages
              .map(
                (m) => `
              <div class="chat-message ${
                m.authorId === currentUser.id ? "mine" : ""
              }">

                <small>
                  ${esc(m.authorName)} ·
                  ${new Date(m.created).toLocaleTimeString()}
                </small>

                ${esc(m.text)}

                ${
                  m.authorId === currentUser.id || can(c, "moderateChat")
                    ? `
                      <div>
                        <button
                          class="mini-btn"
                          data-delete-message="${m.id}"
                        >
                          Delete message
                        </button>
                      </div>
                    `
                    : ""
                }

              </div>
            `,
              )
              .join("") || '<p class="muted">No messages yet. Say hello!</p>'
          }

        </div>

        <form id="chatForm" class="chat-compose">

          <input
            name="message"
            required
            maxlength="500"
            placeholder="Write a message..."
          >

          <button class="btn primary small">Send</button>

        </form>

        ${
          can(c, "moderateChat")
            ? '<p class="muted" style="margin-top:8px">You can moderate and delete messages in this chat.</p>'
            : ""
        }
      `
      : '<p class="muted">Join this club to access its group chat.</p>';
  }

  // SETTINGS

  return `
    <p class="muted">
      Only the creator can change club-wide permissions
      and delete the club.
    </p>

    ${
      isCreator(c)
        ? `
          <div class="field">
            <label>Club main photo authority</label>

            <label class="checkline">
              <input
                type="checkbox"
                id="offCover"
                ${c.officerPerms.manageCover ? "checked" : ""}
              >
              Officers can change the main club photo
            </label>
          </div>

          <div class="field">
            <label>Post moderation authority</label>

            <label class="checkline">
              <input
                type="checkbox"
                id="offPosts"
                ${c.officerPerms.managePosts ? "checked" : ""}
              >
              Officers can delete any club post, photo, video or note
            </label>
          </div>

          <div class="field">
            <label>Chat authority</label>

            <label class="checkline">
              <input
                type="checkbox"
                id="offChat"
                ${c.officerPerms.moderateChat ? "checked" : ""}
              >
              Officers can delete any chat message
            </label>
          </div>

          <hr>

          <h3>Delete club</h3>

          <p class="muted">
            Permanently delete this club, including its
            posts, notes, tasks, members and messages.
            This action cannot be undone.
          </p>

          <button
            class="btn"
            id="deleteClubBtn"
            style="background:#a83e67;color:white"
          >
            Delete this club
          </button>
        `
        : `
          <p class="muted">
            Only the club creator can change permissions
            or delete this club.
          </p>

          ${
            isOfficer(c)
              ? `
            <p class="muted" style="margin-top:8px">
              ${
                c.officerPerms.managePosts
                  ? "✅ The creator allowed you to delete any post, photo, video or note."
                  : "ℹ️ You can delete only your own posts and notes. The creator has not given officers permission to delete others'."
              }
            </p>
          `
              : ""
          }

          ${
            joined
              ? `
            <hr>

            <h3>Leave club</h3>

            <p class="muted">
              You will no longer be a member of this club or see its
              members-only content. You can send a new join request later.
            </p>

            <button
              class="btn"
              id="leaveClubBtn"
              style="background:#a83e67;color:white"
            >
              Leave this club
            </button>
          `
              : ""
          }
        `
    }
  `;
}

// CONNECT TAB BUTTONS AND FORMS

function wireTab() {
  const c = activeClub;

  const on = (id, fn) => {
    const e = $("#" + id);
    if (e) e.onclick = fn;
  };

  // JOIN CLUB: opens a request form instead of joining instantly

  on("joinBtn", () => {
    joinRequestForm(c);
  });

  // SEND A REPLY IN A JOIN-REQUEST CONVERSATION

  $("#modalContent")
    .querySelectorAll("[data-reply-form]")
    .forEach((form) => {
      form.onsubmit = (e) => {
        e.preventDefault();

        if (!requireUser()) return;

        const r = c.requests.find((x) => x.id === form.dataset.replyForm);

        if (!r || r.status !== "pending") return;

        const staff = isStaff(c);

        // only staff or the applicant may reply
        if (!staff && r.userId !== currentUser.id) return;

        const text = new FormData(form).get("reply").trim();

        if (!text) return;

        if (!Array.isArray(r.replies)) r.replies = [];

        r.replies.push({
          id: uid(),
          authorId: currentUser.id,
          authorName: currentUser.name,
          byStaff: staff,
          roleLabel: isCreator(c) ? "Creator" : "Officer",
          text,
          created: Date.now(),
        });

        save();
        renderDetail();

        toast("Reply sent.");
      };
    });

  // ACCEPT A JOIN REQUEST

  $("#modalContent")
    .querySelectorAll("[data-accept-request]")
    .forEach((b) => {
      b.onclick = () => {
        if (!isStaff(c)) {
          toast("Only the creator or officers can accept requests.");
          return;
        }

        const r = c.requests.find((x) => x.id === b.dataset.acceptRequest);

        if (!r || r.status !== "pending") return;

        if (!c.members.some((m) => m.id === r.userId)) {
          c.members.push({
            id: r.userId,
            name: r.userName,
            role: "member",
            title: "",
          });
        }

        r.status = "accepted";
        r.decidedBy = currentUser.name;
        r.decidedAt = Date.now();

        addUserNotification(
         r.userId,
        "Join request accepted",
         `Your request to join ${c.name} was accepted. Welcome to the club!`,
          c.id
);

        save();
        render();
        renderDetail();

        toast(`${r.userName} is now a member!`);
      };
    });

  // DECLINE A JOIN REQUEST

  $("#modalContent")
    .querySelectorAll("[data-decline-request]")
    .forEach((b) => {
      b.onclick = () => {
        if (!isStaff(c)) {
          toast("Only the creator or officers can decline requests.");
          return;
        }

        const r = c.requests.find((x) => x.id === b.dataset.declineRequest);

        if (!r || r.status !== "pending") return;

        r.status = "declined";
        r.decidedBy = currentUser.name;
        r.decidedAt = Date.now();
        
        addUserNotification(
         r.userId,
       "Join request update",
       `Your request to join ${c.name} was declined.`,
         c.id
);
        save();
        render();
        renderDetail();

        toast("Request declined.");
      };
    });

  // ASSIGN A CUSTOM ROLE TO A MEMBER (CREATOR ONLY)

  $("#modalContent")
    .querySelectorAll("[data-save-title]")
    .forEach((b) => {
      b.onclick = () => {
        if (!isCreator(c)) {
          toast("Only the creator can assign roles.");
          return;
        }

        const id = b.dataset.saveTitle;
        const input = $("#modalContent").querySelector(
          `[data-role-input="${id}"]`,
        );
        const m = c.members.find((x) => x.id === id);

        if (m && input) {
          m.title = input.value.trim();

          save();
          render();
          renderDetail();

          toast(m.title ? `Role "${m.title}" assigned.` : "Role removed.");
        }
      };
    });

  // CHANGE CLUB COVER PHOTO

  const cover = $("#coverInput");

  if (cover) {
    cover.onchange = () => {
      const f = cover.files[0];
      if (!f) return;

      const r = new FileReader();

      r.onload = () => {
        c.cover = r.result;

        save();
        renderDetail();

        toast("Main photo updated.");
      };

      r.readAsDataURL(f);
    };
  }

  // SPECIFIC POST VISIBILITY

  const vis = $("#visibility");
  const sw = $("#specificWrap");

  if (vis) {
    vis.onchange = () => {
      sw.style.display = vis.value === "specific" ? "block" : "none";
    };
  }

  // CREATE POST (photo, video or text)

  const pf = $("#postForm");

  if (pf) {
    pf.onsubmit = (e) => {
      e.preventDefault();

      const f = new FormData(pf);
      const file = f.get("image");
      const hasFile = !!(file && file.size);
      const text = f.get("text").trim();

      // ✦ NEW: checks before publishing
      if (!text && !hasFile) {
        toast("Write something or add a photo/video.");
        return;
      }

      if (hasFile) {
        const isImage = file.type.startsWith("image/");
        const isVideo = file.type.startsWith("video/");

        if (!isImage && !isVideo) {
          toast("Please choose a photo or a video.");
          return;
        }

        if (isVideo && file.size > MAX_VIDEO_BYTES) {
          toast("That video is too big. Please use one under 2.5 MB.");
          return;
        }
      }

      const add = (image) => {
        const visibility = f.get("visibility");

        c.posts.push({
          id: uid(),
          authorId: currentUser.id,
          authorName: currentUser.name,
          text,
          image,
          visibility,
          specificId: visibility === "specific" ? f.get("specific") : "",
          created: Date.now(),
          likes: [],
          comments: [],
        });

        // ✦ NEW: if the browser storage is full, undo the post
        if (!save()) {
          c.posts.pop();
          return;
        }

        render();
        renderDetail();

        toast("Post published!");
      };

      if (hasFile) {
        const r = new FileReader();

        r.onload = () => add(r.result);
        r.readAsDataURL(file);
      } else {
        add("");
      }
    };
  }

  // ✦ CHANGED: DELETE POSTS — the author, the creator, or an officer
  // (only if the creator allowed officers to delete posts)

  $("#modalContent")
    .querySelectorAll("[data-delete-post]")
    .forEach((b) => {
      b.onclick = () => {
        const p = c.posts.find((x) => x.id === b.dataset.deletePost);

        if (!p) return;

        if (!canDeletePost(c, p)) {
          toast("You don't have permission to delete this post.");
          return;
        }

        if (!confirm("Delete this post? This can't be undone.")) return;

        c.posts = c.posts.filter((x) => x.id !== p.id);

        save();
        renderDetail();
        render();

        toast("Post deleted.");
      };
    });

  // CREATE NOTES

  const nf = $("#noteForm");

  if (nf) {
    nf.onsubmit = (e) => {
      e.preventDefault();

      const text = new FormData(nf).get("note").trim();

      if (text) {
        c.notes.unshift({
          id: uid(),
          authorId: currentUser.id,
          authorName: currentUser.name,
          text,
          created: Date.now(),
        });

        save();
        renderDetail();

        toast("Note saved.");
      }
    };
  }

  // ✦ CHANGED: DELETE NOTES — the author, the creator, or an officer
  // (only if the creator allowed officers to delete posts)

  $("#modalContent")
    .querySelectorAll("[data-delete-note]")
    .forEach((b) => {
      b.onclick = () => {
        const n = c.notes.find((x) => x.id === b.dataset.deleteNote);

        if (!n) return;

        if (!canDeleteNote(c, n)) {
          toast("You don't have permission to delete this note.");
          return;
        }

        if (!confirm("Delete this note? This can't be undone.")) return;

        c.notes = c.notes.filter((x) => x.id !== n.id);

        save();
        renderDetail();

        toast("Note deleted.");
      };
    });


  // CREATE TASKS

const tf = $("#taskForm");

if (tf) {
  tf.onsubmit = (e) => {
    e.preventDefault();

    const f = new FormData(tf);
    const taskTitle = f.get("title").trim();

    if (!taskTitle) return;

    c.tasks.push({
      id: uid(),
      title: taskTitle,
      date: f.get("date"),
      done: false,
      authorId: currentUser.id,
    });

    notifyOtherClubMembers(
      c,
      "New club task",
      `${currentUser.name} added a task: ${taskTitle}`
    );

    save();
    renderDetail();

    toast("Task added!");
  };
}

  // COMPLETE TASKS

  $("#modalContent")
    .querySelectorAll("[data-task]")
    .forEach((b) => {
      b.onchange = () => {
        const t = c.tasks.find((t) => t.id === b.dataset.task);

        if (t) {
          t.done = b.checked;

          notifyOtherClubMembers(
  c,
  b.checked ? "Task completed" : "Task reopened",
  `${currentUser.name} ${b.checked ? "completed" : "reopened"} the task: ${t.title}`
);
          save();
          renderDetail();
        }
      };
    });

  // DELETE TASKS

  $("#modalContent")
    .querySelectorAll("[data-delete-task]")
    .forEach((b) => {
      b.onclick = () => {
        c.tasks = c.tasks.filter((t) => t.id !== b.dataset.deleteTask);

        save();
        renderDetail();
      };
    });

  // ASSIGN OFFICERS

  $("#modalContent")
    .querySelectorAll("[data-toggle-officer]")
    .forEach((b) => {
      b.onclick = () => {
        if (!isCreator(c)) return;

        const m = c.members.find((m) => m.id === b.dataset.toggleOfficer);

        if (m) {
          m.role = m.role === "officer" ? "member" : "officer";

          if (m.role === "officer" && !c.officers.some((o) => o.id === m.id)) {
            c.officers.push({
              id: m.id,
              name: m.name,
            });
          }

          if (m.role === "member") {
            c.officers = c.officers.filter((o) => o.id !== m.id);
          }

          save();
          render();
          renderDetail();
        }
      };
    });

  // SEND CHAT MESSAGE

  const cf = $("#chatForm");

  if (cf) {
    cf.onsubmit = (e) => {
      e.preventDefault();

      const text = new FormData(cf).get("message").trim();

      if (text) {
        c.messages.push({
          id: uid(),
          authorId: currentUser.id,
          authorName: currentUser.name,
          text,
          created: Date.now(),
        });

        save();
        renderDetail();

        const box = $("#chatBox");

        if (box) {
          box.scrollTop = box.scrollHeight;
        }
      }
    };
  }

  // DELETE CHAT MESSAGES

  $("#modalContent")
    .querySelectorAll("[data-delete-message]")
    .forEach((b) => {
      b.onclick = () => {
        c.messages = c.messages.filter((m) => m.id !== b.dataset.deleteMessage);

        save();
        renderDetail();
      };
    });

  // LEAVE CLUB (any member except the creator)

  const leaveClubBtn = $("#leaveClubBtn");

  if (leaveClubBtn) {
    leaveClubBtn.onclick = () => {
      if (isCreator(c)) {
        toast("The creator can't leave. Delete the club instead.");
        return;
      }

      if (!member(c)) return;

      const confirmed = confirm(`Are you sure you want to leave "${c.name}"?`);

      if (!confirmed) return;

      c.members = c.members.filter((m) => m.id !== currentUser.id);
      c.officers = c.officers.filter((o) => o.id !== currentUser.id);

      save();
      render();

      activeTab = "overview";
      renderDetail();

      toast("You left the club.");
    };
  }

  // DELETE CLUB — CREATOR ONLY

  const deleteClubBtn = $("#deleteClubBtn");

  if (deleteClubBtn) {
    deleteClubBtn.onclick = () => {
      if (!isCreator(c)) {
        toast("Only the club creator can delete this club.");
        return;
      }

      const confirmed = confirm(
        `Are you sure you want to permanently delete "${c.name}"?`,
      );

      if (!confirmed) return;

      clubs = clubs.filter((club) => club.id !== c.id);

      save();
      closeModal();
      render();

      activeClub = null;

      toast("Club successfully deleted.");
    };
  }

  // OFFICER PERMISSIONS

  const oc = $("#offCover");
  const op = $("#offPosts");
  const oh = $("#offChat");

  [
    [oc, "manageCover"],
    [op, "managePosts"],
    [oh, "moderateChat"],
  ].forEach(([el, key]) => {
    if (el) {
      el.onchange = () => {
        c.officerPerms[key] = el.checked;

        save();
        toast("Officer permissions updated.");
      };
    }
  });
}

// GLOBAL EVENT LISTENERS

document.addEventListener("click", (e) => {
  // ✦ NEW: clicking a video's controls should play it, not open the post
  const clickedVideo = e.target.closest("video");

  if (clickedVideo && !clickedVideo.closest(".photo-grid")) {
    return;
  }

  // CREATE CLUB FROM DYNAMIC EMPTY-STATE BUTTONS

  const emptyCreate = e.target.closest("#emptyCreate");

  if (emptyCreate) {
    e.preventDefault();
    e.stopPropagation();

    createForm();
    return;
  }

  // LIKE OR UNLIKE A POST

  const likeButton = e.target.closest("[data-like-post]");

  if (likeButton) {
    e.preventDefault();
    e.stopPropagation();

    if (!requireUser()) return;

    const [clubId, postId] = likeButton.dataset.likePost.split("|");

    const c = clubs.find((club) => club.id === clubId);
    const p = c?.posts?.find((post) => post.id === postId);

    if (!p) return;

    if (!Array.isArray(p.likes)) {
      p.likes = [];
    }

    if (p.likes.includes(currentUser.id)) {
      p.likes = p.likes.filter((id) => id !== currentUser.id);
    } else {
      p.likes.push(currentUser.id);
    }

    save();
    render();

    if (
      activePostDetail?.clubId === clubId &&
      activePostDetail?.postId === postId
    ) {
      renderPostDetail(clubId, postId);
    }

    return;
  }

  // OPEN CLUB

  const openButton = e.target.closest("[data-open]");

  if (openButton) {
    e.preventDefault();
    e.stopPropagation();

    openClub(openButton.dataset.open);
    return;
  }

  // OPEN POST DETAILS

  const viewButton = e.target.closest("[data-view-post]");

  if (viewButton) {
    e.preventDefault();
    e.stopPropagation();

    const [clubId, postId] = viewButton.dataset.viewPost.split("|");

    renderPostDetail(clubId, postId);
    return;
  }

  // CLICK ANYWHERE ON A FEED POST

  const postCard = e.target.closest(".post-card[data-view-post]");

  if (postCard) {
    const [clubId, postId] = postCard.dataset.viewPost.split("|");

    renderPostDetail(clubId, postId);
  }
});

// KEYBOARD ACCESS FOR CLUB CARDS AND POSTS

document.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" && e.key !== " ") {
    return;
  }

  // OPEN CLUB CARD WITH KEYBOARD

  const clubCard = e.target.closest(".club-card[data-open]");

  if (clubCard && e.target === clubCard) {
    e.preventDefault();
    openClub(clubCard.dataset.open);
    return;
  }

  // OPEN FEED POST WITH KEYBOARD

  if (e.target.matches(".post-card[data-view-post]")) {
    e.preventDefault();

    const [clubId, postId] = e.target.dataset.viewPost.split("|");

    renderPostDetail(clubId, postId);
    return;
  }

  // OPEN PHOTO / VIDEO IN CLUB OVERVIEW WITH KEYBOARD

  if (e.target.matches(".photo-grid [data-view-post]")) {
    e.preventDefault();

    const [clubId, postId] = e.target.dataset.viewPost.split("|");

    renderPostDetail(clubId, postId);
  }
});

// MODAL CONTROLS

$("#closeModal")?.addEventListener("click", closeModal);

$("#modalBackdrop")?.addEventListener("click", (e) => {
  if (e.target.id === "modalBackdrop") {
    closeModal();
  }
});

// ACCOUNT BUTTON
// opens login/sign-up when logged out, profile when logged in

$("#accountBtn")?.addEventListener("click", () => accountForm("login"));

// NOTIFICATION BUTTONS

$("#notificationBtn")?.addEventListener("click", () => {
  if (!currentUser) {
    accountForm("login");
    toast("Please log in to view your notifications.");
    return;
  }

  const panel = $("#notificationPanel");
  panel?.classList.toggle("show");

  $("#notificationBtn")?.setAttribute(
    "aria-expanded",
    panel?.classList.contains("show") ? "true" : "false"
  );

  renderNotifications();
});

$("#markAllRead")?.addEventListener(
  "click",
  markAllNotificationsRead
);

document.addEventListener("click", (e) => {
  const wrapper = $(".notification-wrapper");
  const panel = $("#notificationPanel");

  if (wrapper && panel && !wrapper.contains(e.target)) {
    panel.classList.remove("show");

    $("#notificationBtn")?.setAttribute(
      "aria-expanded",
      "false"
    );
  }
});
// CREATE BUTTONS

$("#createBtn")?.addEventListener("click", createForm);

$("#heroCreate")?.addEventListener("click", createForm);

// SEARCH AND FILTER

$("#searchInput")?.addEventListener("input", render);

$("#categoryFilter")?.addEventListener("change", render);

// START WEBSITE

render();
renderNotifications();