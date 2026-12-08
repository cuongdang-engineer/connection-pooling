import { readdirSync, writeFileSync } from "node:fs";
import { dirname, join, basename } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import puppeteer from "puppeteer-core";
import gifenc from "gifenc";
import { PNG } from "pngjs";

const { GIFEncoder, quantize, applyPalette } = gifenc;

const ROOT = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(ROOT, "..", "assets");
const FPS = Number(process.env.FPS ?? 15);
const WIDTH = 800;
const HEIGHT = 450;
const PALETTE_SAMPLE_EVERY = 6;
const TRANSPARENT_INDEX = 255;
const CHROME_PATH = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const requested = process.argv.slice(2);
const pages = readdirSync(ROOT)
  .filter((file) => file.endsWith(".html"))
  .map((file) => basename(file, ".html"))
  .filter((name) => requested.length === 0 || requested.includes(name));

const browser = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, protocolTimeout: 30000 });

try {
  for (const name of pages) {
    const frames = await captureFrames(name);
    const gif = encodeGif(frames);
    const outFile = join(OUT_DIR, `${name}.gif`);
    writeFileSync(outFile, gif);
    console.log(`${name}: ${frames.length} frames, ${(gif.length / 1024).toFixed(0)} KB -> ${outFile}`);
  }
} finally {
  await browser.close();
}

async function captureFrames(name) {
  const page = await browser.newPage();
  await page.setViewport({ width: WIDTH, height: HEIGHT, deviceScaleFactor: 1 });
  const url = `${pathToFileURL(join(ROOT, `${name}.html`)).href}?export`;
  await page.goto(url, { waitUntil: "load" });
  const duration = await page.evaluate(() => window.DURATION);
  const frameCount = Math.ceil(duration * FPS);
  const stage = await page.$("#stage");
  const frames = [];
  for (let i = 0; i < frameCount; i++) {
    await page.evaluate((time) => { window.tl.time(time, false); }, i / FPS);
    const png = PNG.sync.read(await stage.screenshot({ type: "png" }));
    frames.push(new Uint8Array(png.data));
  }
  await page.close();
  return frames;
}

function encodeGif(frames) {
  const palette = buildPalette(frames);
  const encoder = GIFEncoder();
  const delay = Math.round(1000 / FPS);
  let previous = null;
  frames.forEach((rgba, i) => {
    const indexed = applyPalette(rgba, palette);
    const pixels = previous ? maskUnchanged(indexed, previous) : indexed;
    encoder.writeFrame(pixels, WIDTH, HEIGHT, {
      palette: i === 0 ? palette : undefined,
      delay,
      transparent: previous !== null,
      transparentIndex: TRANSPARENT_INDEX,
      dispose: 1,
    });
    previous = indexed;
  });
  encoder.finish();
  return encoder.bytes();
}

function buildPalette(frames) {
  const samples = frames.filter((_, i) => i % PALETTE_SAMPLE_EVERY === 0);
  const combined = new Uint8Array(samples.length * samples[0].length);
  samples.forEach((frame, i) => combined.set(frame, i * frame.length));
  const palette = quantize(combined, TRANSPARENT_INDEX);
  while (palette.length < TRANSPARENT_INDEX) palette.push([0, 0, 0]);
  palette.push([255, 0, 255]);
  return palette;
}

function maskUnchanged(indexed, previous) {
  const masked = new Uint8Array(indexed.length);
  for (let i = 0; i < indexed.length; i++) {
    masked[i] = indexed[i] === previous[i] ? TRANSPARENT_INDEX : indexed[i];
  }
  return masked;
}
