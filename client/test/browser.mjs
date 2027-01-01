// Run with a production bundle built for demo-agronex and both local Firebase emulators.
import { chromium } from "playwright";
import { preview } from "vite";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { readFileSync, readdirSync } from "node:fs";
import { deleteApp, initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword } from "firebase/auth";
import {
  collection, connectFirestoreEmulator, doc, getDocsFromServer, getFirestore, writeBatch,
} from "firebase/firestore";

const root = fileURLToPath(new URL("../", import.meta.url));
const outDir = process.env.TEST_DIST || `${root}/dist`;
const assets = `${outDir}/assets`;
const bundle = readdirSync(assets).filter(f => f.endsWith(".js")).map(f => readFileSync(`${assets}/${f}`, "utf8")).join("");
assert.ok(bundle.includes("demo-agronex") && bundle.includes("http://127.0.0.1:5077"), "Use the local emulator build");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const server = await preview({ root, build: { outDir }, preview: { host: "127.0.0.1", port: 4173, strictPort: true } });
const page = await browser.newPage({ permissions: [], viewport: { width: 1440, height: 900 } });
page.setDefaultTimeout(15000);
const errors = [];
const requests = [];
const scanPath = process.env.TEST_DIRECT_ML === "true" ? "/external/predict" : "/disease";
let scanFailure = true;
let interruptStream = true;
page.on("pageerror", error => errors.push(error.name));
page.on("console", message => { if (message.type() === "error") errors.push(message.text().split(":")[0].slice(0, 80)); });
page.on("requestfailed", req => {
  if (req.failure()?.errorText !== "net::ERR_ABORTED") errors.push(`Failed: ${new URL(req.url()).pathname}`);
});
page.on("response", res => { if (res.status() >= 400) errors.push(`${res.status()}: ${new URL(res.url()).pathname}`); });
page.on("dialog", dialog => dialog.accept());

const forecast = Array.from({ length: 5 }, (_, i) => ({
  date: `2026-12-${20 + i}`, temperature: { max: 30, min: 20 }, rainfall: 1, condition: "Clear",
}));
await page.route("**/*", async route => {
  const req = route.request();
  const url = new URL(req.url());
  const path = url.pathname;
  requests.push(path);
  if (url.hostname !== "127.0.0.1" || !["4173", "5077", "8080", "9099"].includes(url.port)) {
    errors.push(`External request to ${url.hostname}`);
    return route.abort();
  }
  if (path === "/api/market-prices") return route.fulfill({ json: { records: [
    { commodity: "Rice", market: "Test market", min_price: "100", modal_price: "110", max_price: "120" },
  ] } });
  if (url.port !== "5077") return route.continue();
  const headers = { "Access-Control-Allow-Origin": "http://127.0.0.1:4173" };
  if (path === "/weather") return route.fulfill({ headers, json: { temperature: 27, humidity: 60, windSpeed: 12, rainfall: 1, condition: "Clear", forecast } });
  if (path === "/alerts") return route.fulfill({ headers, json: [] });
  if (path === "/health") return route.fulfill({ headers, json: { status: "ok" } });
  if (path === "/external/predict") {
    if (req.headers().authorization) errors.push("Sent credentials to a separate ML provider");
  } else if (!req.headers().authorization?.startsWith("Bearer ")) errors.push("Missing authorization");
  if (path === "/chat/stream" && interruptStream) {
    interruptStream = false;
    return route.fulfill({ headers, contentType: "text/event-stream",
      body: 'event: token\ndata: {"content":"Partial reply"}\n\n' });
  }
  if (path === "/chat/stream") return route.fulfill({ headers, contentType: "text/event-stream",
    body: 'event: token\ndata: {"content":"Test irrigation answer"}\n\nevent: done\ndata: {}\n\n' });
  if (path === "/chat") return route.fulfill({ headers, json: { reply: "Private reply" } });
  if (path === scanPath) {
    if (scanFailure) {
      scanFailure = false;
      return route.fulfill({ headers, json: { crop: "rice" } });
    }
    // The original Space returned only score. New releases also include confidence.
    return route.fulfill({ headers, json: { crop: "rice", disease: "Healthy leaf", score: 0.98, severity: "healthy" } });
  }
  return route.abort();
});

const click = name => page.getByRole("button", { name, exact: true }).click();
const nav = name => page.getByRole("navigation").getByRole("button", { name, exact: true }).click();
const visible = text => page.getByText(text, { exact: true }).first().waitFor();
const email = `farmer-${Date.now()}@example.test`;
const password = "DemoOnly-123";
const fixture = initializeApp({ projectId: "demo-agronex", apiKey: "demo" });
const auth = getAuth(fixture);
const db = getFirestore(fixture);
connectAuthEmulator(auth, "http://127.0.0.1:9099");
connectFirestoreEmulator(db, "127.0.0.1", 8080);
async function seedLargeHistory() {
  const { user } = await signInWithEmailAndPassword(auth, email, password);
  const threads = collection(db, "users", user.uid, "chatThreads");
  const batch = writeBatch(db);
  for (let i = 0; i < 20; i++) {
    batch.set(doc(threads, `legacy${i}`), { title: "Legacy", updatedAt: new Date(i) });
  }
  const messages = collection(threads, "legacy0", "messages");
  for (let i = 0; i < 251; i++) {
    batch.set(doc(messages), { role: "user", content: `Record ${i}`, timestamp: new Date(i) });
  }
  await batch.commit();
  return messages;
}
const submit = () => page.locator("form button[type=submit]").click();
const reviewDir = process.env.REVIEW_DIR;
const viewports = [[1440, 900], [768, 1024], [390, 844], [360, 800]];
async function review(name, sizes = viewports) {
  if (!reviewDir) return;
  const original = page.viewportSize();
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    if (name === "home") {
      await page.waitForFunction(() => {
        const slot = document.querySelector("#hero-view").getBoundingClientRect();
        const canvas = document.querySelector(".farm-layer canvas");
        if (!canvas) return !!document.querySelector(".farm-layer.fallback");
        const rect = canvas.getBoundingClientRect();
        return Math.abs(rect.width - slot.width) < 1 && Math.abs(rect.height - slot.height) < 1;
      });
    }
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    if (name === "home" && await page.locator(".farm-layer canvas").count()) {
      const clipped = await page.locator(".instruments .label:visible").evaluateAll(labels =>
        labels.some(label => {
          const box = label.getBoundingClientRect();
          const farm = label.closest(".farm-layer").getBoundingClientRect();
          return box.left < farm.left || box.top < farm.top || box.right > farm.right || box.bottom > farm.bottom;
        }));
      if (clipped) errors.push(`Farm labels clipped at ${width}`);
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (overflow > 0) errors.push(`${name} overflows by ${overflow}px at ${width}`);
    await page.screenshot({ path: `${reviewDir}/${name}-${width}.png`, animations: "disabled" });
  }
  await page.setViewportSize(original);
}
async function signup(address) {
  await click("Get Started");
  await page.locator("#username").waitFor();
  if (address === email) await review("signup", [viewports[0], viewports[2]]);
  await page.fill("#username", "Demo farmer");
  await page.fill("#signup-email", address);
  await page.fill("#signup-password", password);
  await page.fill("#confirm-password", password);
  await submit();
  await visible("27°C");
}
const fitsScreen = async () => assert.equal(await page.evaluate(() =>
  document.documentElement.scrollWidth <= window.innerWidth), true, "Mobile view overflows the screen");
try {
  await page.goto("http://127.0.0.1:4173");
  if (reviewDir) {
    await page.locator('.farm-layer[data-ready="true"]').waitFor();
    console.log("Farm:", await page.locator(".farm-layer canvas").count() ? "WebGL" : "fallback");
    await click("Pause animations");
    for (const mode of ["Cloudy","Rainy","Sunset","Night","Sunny"]) {
      await click(mode);
      assert.equal(await page.getByRole("button", { name:mode, exact:true }).getAttribute("aria-pressed"), "true");
    }
    await review("home");
    if (await page.locator(".farm-layer canvas").count()) await click("Inspect AI drone");
    else await click("View Interactive Demo");
    await click("Reset view");
    await page.setViewportSize({ width: 390, height: 844 });
    await click("Open menu");
    await page.locator("#navigation").getByText("Sign In").click();
    await page.locator("#email").waitFor();
    await review("login", [viewports[2]]);
    await click("Back to home");
    await page.setViewportSize({ width:1440, height:900 });
    console.log("PASS farm controls, mobile menu and sign-in navigation");
  }
  await signup(email);
  await review("dashboard");
  assert.equal(requests.some(path => path.includes("/AIAssistant-")), false);
  await click("Open profile menu");
  await click("Edit Profile");
  await page.getByLabel("Username", { exact: true }).fill("Test profile");
  await click("Save");
  await visible("Test profile");
  await click("Open profile menu");
  console.log("PASS signup, dashboard and deferred chat");
  await nav("Weather & Irrigation");
  await visible("5-Day Forecast");
  await review("weather", [viewports[1], viewports[3]]);
  await nav("Market Prices");
  await visible("Test market");
  await review("market", [viewports[3]]);
  await nav("Yield Prediction");
  await page.selectOption("#crop-select", "Rice");
  await click("Predict");
  await visible("52.1 quintals/hectare");
  await review("yield", [viewports[3]]);
  await page.selectOption("#crop-select", "Corn");
  assert.equal(await page.getByText("52.1 quintals/hectare").count(), 0);
  await nav("Disease Detection");
  await page.setInputFiles("#image-upload", `${root}/src/images/farm2.jpg`);
  await click("Analyze Image");
  await visible("Invalid analysis response. Please try again.");
  assert.equal(requests.filter(path => path === scanPath).length, 1);
  await click("Analyze Image");
  await visible("Healthy leaf");
  await visible("98.0%");
  await review("scan", [viewports[1], viewports[3]]);
  console.log("PASS forecast, market, yield and scan");
  await nav("Farm Logbook");
  await click("Add Record");
  await review("record", [viewports[3]]);
  await page.locator("form input[type=text]").first().fill("Rice");
  await page.locator("form input[type=date]").first().fill("2025-01-01");
  await page.locator("form input[type=date]").last().fill("2030-01-01");
  await page.locator("form input[type=number]").fill("2");
  await submit();
  await visible("Record added successfully");
  await click("Edit Rice");
  await page.locator("form input[type=number]").fill("3");
  await submit();
  await visible("Record updated successfully");
  await nav("Dashboard");
  await visible("New crop record added");
  await visible("Disease scan completed");
  await nav("Community");
  await click("New Post");
  await page.getByPlaceholder("What's your question or topic?").fill("Rice planting");
  await page.getByPlaceholder("Share your thoughts...").fill("When to plant?");
  await submit();
  await visible("Post created successfully!");
  await review("community", [viewports[0], viewports[3]]);
  await click("Like this post, currently 0 likes");
  await click("Comment");
  await page.getByLabel("Reply text input").fill("Demo reply");
  await submit();
  await visible("Reply posted successfully");
  await click("View 1 replies");
  await page.getByText("Demo reply").waitFor();
  await click("Delete post");
  await click("Delete");
  await visible("Post deleted successfully!");
  console.log("PASS logbook, activity, community post, like and reply");
  await nav("Settings");
  if (reviewDir) {
    await page.getByLabel("Theme", {exact:true}).selectOption("dark");
    await page.locator('html[data-theme="dark"]').waitFor();
    await visible("Saved");
    await page.evaluate(() => window.scrollTo(0,0));
    await review("settings", [viewports[1], viewports[3]]);
    await page.getByLabel("Theme", {exact:true}).selectOption("light");
    await page.locator('html[data-theme="light"]').waitFor();
    await visible("Saved");
  }
  await click("Open chat");
  await page.getByLabel("Message", { exact: true }).fill("First attempt");
  await click("Send message");
  await visible("Chat stream ended before the reply was complete.");
  assert.equal(await page.getByText("Partial reply").count(), 0);
  await page.getByLabel("Message", { exact: true }).fill("Irrigation");
  await click("Send message");
  await visible("Test irrigation answer");
  await review("assistant", [viewports[2]]);
  await click("Close chat");
  await page.getByRole("checkbox", { name: /Save chat history/ }).uncheck();
  await page.getByRole("checkbox", { name: /Streaming responses/ }).uncheck();
  await visible("Saved");
  await click("Open chat");
  await page.getByLabel("Message", { exact: true }).fill("Private question");
  await click("Send message");
  await visible("Private reply");
  await click("Close chat");
  const download = page.waitForEvent("download");
  await click("Export profile, settings and chats");
  const data = JSON.parse(readFileSync(await (await download).path(), "utf8"));
  assert.equal(data.chatThreads.length, 1);
  assert.deepEqual(data.chatThreads[0].messages.map(m => m.content), ["First attempt", "Irrigation", "Test irrigation answer"]);
  const seeded = await seedLargeHistory();
  const large = page.waitForEvent("download");
  await click("Export profile, settings and chats");
  const history = JSON.parse(readFileSync(await (await large).path(), "utf8")).chatThreads;
  assert.equal(history.length, 21);
  assert.equal(history.find(entry => entry.thread.id === "legacy0").messages.length, 251);
  await click("Clear chats and reset settings");
  await visible("Chat history deleted and settings reset.");
  assert.equal((await getDocsFromServer(seeded)).empty, true);
  assert.equal(await page.getByRole("checkbox", { name: /Save chat history/ }).isChecked(), false);
  const afterClear = page.waitForEvent("download");
  await click("Export profile, settings and chats");
  assert.deepEqual(JSON.parse(readFileSync(await (await afterClear).path(), "utf8")).chatThreads, []);
  console.log("PASS interrupted/successful streaming, ephemeral chat, export and clearing 21 threads including 251 messages");
  await click("Logout");
  await signup(`other-${email}`);
  assert.equal(await page.getByText("Disease scan completed").count(), 0);
  await nav("Farm Logbook");
  await visible("No records yet. Start logging!");
  await nav("Settings");
  await click("Logout");
  await page.evaluate(() => localStorage.clear());
  await click("Sign In");
  await page.fill("#email", email);
  await page.fill("#password", password);
  await submit();
  await visible("27°C");
  await page.setViewportSize({ width: 390, height: 844 });
  await fitsScreen();
  await click("Open menu");
  await nav("Farm Logbook");
  await page.getByText(/3 hectares/).waitFor();
  await fitsScreen();
  await click("Delete Rice");
  await click("Delete");
  await visible("Record deleted successfully");
  console.log("PASS two-account isolation, mobile navigation, cloud restore and deletion");
  assert.deepEqual(errors, []);
  console.log("PASS browser console and network checks");
} catch (error) {
  console.error("Browser errors:", errors, "Last paths:", requests.slice(-6));
  console.error((await page.locator("body").innerText()).slice(-500));
  throw error;
} finally {
  await deleteApp(fixture);
  await browser.close();
  server.httpServer.close();
}
