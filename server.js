// server.js
// Unified server for all asteroid projects
// Serves main front page + subprojects + API endpoints

const express = require("express");
const path = require("path");
const fs = require("fs");
const cors = require("cors");
const axios = require("axios");
const nodemailer = require("nodemailer");

// Node-fetch dynamic import
const fetchFn = (...args) => import("node-fetch").then(({default: fetch}) => fetch(...args));

const app = express();
const PORT = 3000;

// Middleware
app.use(cors());
app.use(express.json());

// -------------------------
// Serve main front page
// -------------------------
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

// -------------------------
// Serve static files (all subprojects in public/)
// -------------------------
app.use(express.static(path.join(__dirname, "public")));

// -------------------------
// NASA API Key
// -------------------------
const NASA_API_KEY = "XMu8tUgR4mdsrFjOtAdpjxbbgOSBCvb1SwoMokeH";

// ===================== ASTEROID INFO (Sentry Proxy) =====================
app.get("/api/sentry", async (req, res) => {
  try {
    const qs = new URLSearchParams(req.query).toString();
    const url = "https://ssd-api.jpl.nasa.gov/sentry.api" + (qs ? "?" + qs : "");
    const r = await fetchFn(url);
    if (!r.ok) {
      const txt = await r.text();
      return res.status(502).send({ error: "Upstream failure", status: r.status, body: txt });
    }
    const json = await r.json();
    res.json(json);
  } catch (err) {
    console.error(err);
    res.status(500).send({ error: "proxy_error", message: err.message });
  }
});

app.get("/api/sentry-csv", async (_, res) => {
  try {
    const url = "https://cneos.jpl.nasa.gov/sentry/vi.csv";
    const r = await fetchFn(url);
    if (!r.ok) {
      const txt = await r.text();
      return res.status(502).send({ error: "csv_upstream_failure", status: r.status, body: txt });
    }
    const txt = await r.text();
    res.set("Content-Type", "text/csv").send(txt);
  } catch (err) {
    console.error(err);
    res.status(500).send({ error: "csv_fetch_failed", message: err.message });
  }
});

// ===================== LATEST ASTEROIDS VISUALIZATION =====================
app.get("/api/asteroids", async (req, res) => {
  const url = `https://api.nasa.gov/neo/rest/v1/feed?start_date=2025-08-25&end_date=2025-08-31&api_key=${NASA_API_KEY}`;
  try {
    const response = await axios.get(url);
    const data = response.data;

    const asteroids = [];
    for (const date in data.near_earth_objects) {
      for (const obj of data.near_earth_objects[date]) {
        asteroids.push({
          name: obj.name,
          date: date,
          diameter_min_m: obj.estimated_diameter.meters.estimated_diameter_min,
          diameter_max_m: obj.estimated_diameter.meters.estimated_diameter_max,
          velocity_km_s: obj.close_approach_data[0].relative_velocity.kilometers_per_second,
          miss_distance_km: obj.close_approach_data[0].miss_distance.kilometers,
        });
      }
    }

    res.json(asteroids);
  } catch (error) {
    console.error(error);
    res.status(500).send("Error fetching data from NASA API");
  }
});

// ===================== NASA NOTIFICATION (Email Alerts) =====================
const transporter = nodemailer.createTransport({
  service: "gmail",
  auth: {
    user: "shadmanyaser959@gmail.com", // your email
    pass: "oyit tvpc vqvn vqba",       // app password
  },
});

app.post("/subscribe", (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ message: "Email is required" });

  let subscribers = [];
  if (fs.existsSync("subscribers.json")) {
    subscribers = JSON.parse(fs.readFileSync("subscribers.json"));
  }

  if (!subscribers.includes(email)) {
    subscribers.push(email);
    fs.writeFileSync("subscribers.json", JSON.stringify(subscribers, null, 2));
    console.log("📩 New subscriber added:", email);
  } else {
    console.log("⚠️ Email already subscribed:", email);
  }

  res.json({ message: `Subscribed ${email} for asteroid alerts!` });
});

function sendAlertEmails(hazardousAsteroids) {
  if (!fs.existsSync("subscribers.json")) return;

  const subscribers = JSON.parse(fs.readFileSync("subscribers.json"));
  if (subscribers.length === 0) return;

  const message = `🚨 WARNING! NASA detected ${hazardousAsteroids.length} potentially hazardous asteroid(s) approaching Earth today!`;

  subscribers.forEach((email) => {
    transporter.sendMail(
      {
        from: "shadmanyaser959@gmail.com",
        to: email,
        subject: "🚨 Asteroid Impact Alert",
        text: message,
      },
      (err, info) => {
        if (err) console.error("❌ Failed to send email:", err);
        else console.log("✅ Alert sent to:", email);
      }
    );
  });
}

app.get("/check-asteroids", async (req, res) => {
  try {
    const today = new Date().toISOString().split("T")[0];
    const url = `https://api.nasa.gov/neo/rest/v1/feed?start_date=${today}&end_date=${today}&api_key=${NASA_API_KEY}`;

    const response = await fetchFn(url);
    const data = await response.json();

    let hazardous = [];
    Object.values(data.near_earth_objects).forEach((dayAsteroids) => {
      dayAsteroids.forEach((asteroid) => {
        if (asteroid.is_potentially_hazardous_asteroid) hazardous.push(asteroid);
      });
    });

    if (hazardous.length > 0) {
      sendAlertEmails(hazardous);
      res.json({ message: `🚨 Sent alerts to subscribers. Hazardous count: ${hazardous.length}` });
    } else {
      res.json({ message: "✅ No hazardous asteroids today." });
    }
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to check asteroids" });
  }
});

app.get("/send-test-alert", (req, res) => {
  if (!fs.existsSync("subscribers.json")) return res.json({ message: "No subscribers.json file found" });

  const subscribers = JSON.parse(fs.readFileSync("subscribers.json", "utf-8"));
  if (subscribers.length === 0) return res.json({ message: "No subscribers found" });

  const fakeAsteroid = {
    name: "Test Asteroid 2025-AB",
    velocity: "25 km/s",
    diameter: "350 m",
    missDistance: "500,000 km",
    hazardous: true,
  };

  const message = `🚨 DEMO ALERT 🚨
Asteroid: ${fakeAsteroid.name}
Velocity: ${fakeAsteroid.velocity}
Diameter: ${fakeAsteroid.diameter}
Miss Distance: ${fakeAsteroid.missDistance}
Hazardous: ${fakeAsteroid.hazardous}`;

  subscribers.forEach((email) => {
    transporter.sendMail(
      {
        from: "shadmanyaser959@gmail.com",
        to: email,
        subject: "🚨 DEMO: Asteroid Alert System Test",
        text: message,
      },
      (err, info) => {
        if (err) console.error("❌ Failed to send email:", err);
        else console.log("✅ Test alert sent to:", email);
      }
    );
  });

  res.json({ message: `Demo alert sent to ${subscribers.length} subscribers!` });
});

// -------------------------
// Catch-all for 404s (optional)
// -------------------------
app.use((req, res) => {
  res.status(404).sendFile(path.join(__dirname, "public", "404.html"));
});

// -------------------------
// Start unified server
// -------------------------
app.listen(PORT, () => {
  console.log(`🚀 Unified server running at http://localhost:${PORT}`);
});
