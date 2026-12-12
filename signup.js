const crypto = require("crypto");

const SECRET_KEY = "252376133444c2c3538215b98a1e081a0cfaa3c6c946663340b3ba89ea357957";
const UPSTASH_URL = "https://magical-coyote-223460.upstash.io";
const UPSTASH_TOKEN = "gQAAAAAAA2jkAAIgcDEyOWZlZTI5MzM1YmY0M2I5YTA4MWI3ODc5NjJjNmNiMQ";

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

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const withSecret = crypto.createHmac("sha256", SECRET_KEY).update(password).digest("hex");
  const hash = crypto.scryptSync(withSecret, salt, 64).toString("hex");
  return salt + ":" + hash;
}

function getAge(birthday) {
  const birthDate = new Date(birthday);
  const today = new Date();
  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDifference = today.getMonth() - birthDate.getMonth();
  if (monthDifference < 0 || (monthDifference === 0 && today.getDate() < birthDate.getDate())) {
    age--;
  }
  return age;
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Use the Join form to sign up." });
  }

  let form;
  try {
    form = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
  } catch {
    return res.status(400).json({ error: "Something went wrong sending the form." });
  }

  const email = String(form.email || "").trim();
  const birthday = String(form.birthday || "").trim();
  const username = String(form.username || "").trim();
  const password = String(form.password || "");

  if (!email || !birthday || !username || !password) {
    return res.status(400).json({ error: "Please fill in every box." });
  }
  if (email.length > 200 || username.length > 200 || password.length > 200) {
    return res.status(400).json({ error: "That's too long! Please use something shorter." });
  }
  if (isNaN(new Date(birthday))) {
    return res.status(400).json({ error: "That birthday doesn't look right." });
  }
  if (getAge(birthday) < 13) {
    return res.status(403).json({ error: "Sorry, you have to be 13+ to use HatArt for now :(" });
  }

  const nameKey = username.toLowerCase();
  const emailKey = email.toLowerCase();
  const account = JSON.stringify({
    username: username,
    email: email,
    password: hashPassword(password),
  });

  let claimedName = false;
  try {
    const nameFree = await redis(["HSETNX", "logins", nameKey, account]);
    if (nameFree === 0) {
      return res.status(409).json({ error: "That username is already taken. Try another one!" });
    }
    claimedName = true;

    const emailFree = await redis(["HSETNX", "emails", emailKey, username]);
    if (emailFree === 0) {
      await redis(["HDEL", "logins", nameKey]);
      return res.status(409).json({ error: "There's already an account with that email." });
    }
  } catch (err) {
    console.error("Sign-up failed:", err.message);
    if (claimedName) {
      await redis(["HDEL", "logins", nameKey]).catch(() => {});
    }
    return res.status(500).json({ error: "We couldn't save your account. Please try again later." });
  }

  console.log("New account saved:", username);
  return res.status(201).json({ username: username });
};

