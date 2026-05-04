import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import { listVoicesUniversal } from 'edge-tts-universal';
import { GoogleGenAI } from "@google/genai";
import { execFile } from "child_process";
import { promisify } from "util";

const execFileAsync = promisify(execFile);

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '50mb' }));

  // AI Enhance API
  app.post("/api/enhance", async (req, res) => {
    try {
      const { text } = req.body;
      if (!text) return res.status(400).json({ error: "Text is required" });

      if (!process.env.GEMINI_API_KEY) {
         return res.status(500).json({ error: "Gemini API key is missing. Please configure it in the secrets pane." });
      }

      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const prompt = `Rewrite the following script to make it more emotional, expressive, and engaging for a voice-over. Add appropriate pauses using punctuation (like '...', '—', '!', '?') to guide the text-to-speech engine's pacing and tone. Do not use any SSML tags, only pure text and punctuation. Do not add any introductory or concluding conversational text, just output the enhanced script.

Original Script:
${text}`;

      const response = await ai.models.generateContent({
          model: 'gemini-2.5-flash',
          contents: prompt
      });
      
      const enhancedText = response.text?.trim() || text;
      res.json({ text: enhancedText });
    } catch (err: any) {
      console.error("AI Enhance Error:", err);
      res.status(500).json({ error: err.message });
    }
  });

  // Edge TTS API
  app.get("/api/voices", async (req, res) => {
    try {
      const voices = await listVoicesUniversal();
      res.json(voices);
    } catch (err: any) {
      console.error("Error fetching voices:", err);
      res.status(500).json({ error: err.message });
    }
  });

  app.post("/api/tts", async (req, res) => {
    try {
      console.log("TTS REQUEST STARTED");
      const { text, voice, volume, rate, pitch, returnSrt } = req.body;
      
      if (!text) {
        return res.status(400).json({ error: "Text is required" });
      }

      console.log("Spawning tts-worker with text length:", text.length);
      const argsData = JSON.stringify({ text, voice, volume, rate, pitch, returnSrt });
      
      const workerPath = path.join(process.cwd(), "tts-worker.mjs");
      const { stdout, stderr } = await execFileAsync(process.execPath, [workerPath, argsData], {
          maxBuffer: 1024 * 1024 * 10, // 10MB buffer for output
          env: {
              PATH: process.env.PATH,
              NODE_ENV: 'production'
          }
      });

      const resultStr = stdout.trim().split('\n').pop();
      if (!resultStr) {
          throw new Error("Worker returned empty result.");
      }

      let parsed;
      try {
          parsed = JSON.parse(resultStr);
      } catch (e) {
          throw new Error("Failed to parse worker output. Output: " + stdout.substring(0, 500));
      }

      if (!parsed.success) {
          throw new Error(JSON.stringify(parsed));
      }

      res.status(200).json({
        audioBase64: parsed.audioBase64,
        srt: parsed.srt
      });
    } catch (err: any) {
      console.error("TTS Error:", err.message || err);
      res.status(500).json({ error: err.message || "Unknown error" });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
