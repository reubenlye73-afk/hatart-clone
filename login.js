
const crypto = require("crypto");

const SECRET_KEY = "252376133444c2c3538215b98a1e081a0cfaa3c6c946663340b3ba89ea357957";
const UPSTASH_URL = "https://magical-coyote-223460.upstash.io";
const UPSTASH_TOKEN = "gQAAAAAAA2jkAAIgcDEyOWZlZTI5MzM1YmY0M2I5YTA4MWI3ODc5NjJjNmNiMQ";

const MAX_TRIES = 10;
const LOCK_SECONDS = 15 * 60;

async function redis(command) {
  const response = await fetch(UPSTASH_URL, {
    method: "POST",
    headers: { Authorization: "Bearer " + UPSTASH_TOKEN },
    body: JSON.stringify(command),
  });
  const data = await response.json();
  if (data.error) throw new Error("Upstash said: " + data.error);
  return data.result;
}

function checkPassword(password, stored) {
  const [salt, hash] = String(stored || "").split(":");
  if (!salt || !hash) return false;
  const withSecret = crypto.createHmac("sha256", SECRET_KEY).update(password).digest("hex");
  const attempt = crypto.scryptSync(withSecret, salt, 64);
  const saved = Buffer.from(hash, "hex");
  return saved.length === attempt.length && crypto.timingSafeEqual(saved, attempt);
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Use the Sign In form to sign in." });
  }

  let form;
  try {
    form = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
  } catch {
    return res.status(400).json({ error: "Something went wrong sending the form." });
  }

  const username = String(form.username || "").trim();
  const password = String(form.password || "");

  if (!username || !password) {
    return res.status(400).json({ error: "Please fill in every box." });
  }
  if (username.length > 200 || password.length > 200) {
    return res.status(400).json({ error: "That's too long! Please use something shorter." });
  }

  const nameKey = username.toLowerCase();
  const triesKey = "tries:" + nameKey;

  try {
    const tries = Number(await redis(["GET", triesKey])) || 0;
    if (tries >= MAX_TRIES) {
      return res.status(429).json({ error: "Too many wrong tries. Please wait 15 minutes and try again." });
    }

    const saved = await redis(["HGET", "logins", nameKey]);
    let account = null;
    try {
      account = saved ? JSON.parse(saved) : null;
    } catch {
      account = null;
    }

    if (!account || !checkPassword(password, account.password)) {
      const count = await redis(["INCR", triesKey]);
      if (count === 1) await redis(["EXPIRE", triesKey, LOCK_SECONDS]);
      return res.status(401).json({ error: "Wrong username or password." });
    }

    await redis(["DEL", triesKey]);
    return res.status(200).json({ username: account.username });
  } catch (err) {
    console.error("Sign-in failed:", err.message);
    return res.status(500).json({ error: "We couldn't sign you in right now. Please try again later." });
  }
};
