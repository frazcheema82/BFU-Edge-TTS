import { Communicate, SubMaker } from 'edge-tts-universal';

async function run() {
  const data = process.argv[2];
  if (!data) return;
  const { text, voice, volume, rate, pitch, returnSrt } = JSON.parse(data);

  try {
    const communicate = new Communicate(text, {
      voice: voice || 'en-US-AriaNeural',
      volume: volume || '+0%',
      rate: rate || '+0%',
      pitch: pitch || '+0Hz'
    });

    let audioBuffers = [];
    let submaker = returnSrt ? new SubMaker() : null;

    let audioCount = 0;
    for await (const chunk of communicate.stream()) {
      if (chunk.type === "audio" && chunk.data) {
        audioBuffers.push(Buffer.from(chunk.data));
        audioCount++;
      } else if (returnSrt && submaker && (chunk.type === "WordBoundary" || chunk.type === "SentenceBoundary")) {
        submaker.feed(chunk);
      }
    }

    if (audioCount === 0) {
       throw new Error("No audio was received (chunks: 0)");
    }

    const combinedBuffer = Buffer.concat(audioBuffers);
    const audioBase64 = combinedBuffer.toString('base64');
    const srt = submaker ? submaker.getSrt() : undefined;

    process.stdout.write(JSON.stringify({ 
       success: true, 
       audioBase64, 
       srt 
    }));
  } catch (err) {
    process.stdout.write(JSON.stringify({ 
       success: false, 
       error: err.message,
       stack: err.stack
    }));
  }
}

run();
