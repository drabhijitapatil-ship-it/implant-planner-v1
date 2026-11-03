"""Generate per-scene voice-over with OpenAI TTS (Emergent key)."""
import asyncio, json, os, sys
from dotenv import load_dotenv
from emergentintegrations.llm.openai import OpenAITextToSpeech

load_dotenv("/app/backend/.env")
SCRIPT = json.load(open("/app/video/demo/script_demo.json"))
INSTR = ("Speak in a natural Indian English accent, as a calm, confident, professional female presenter from India addressing senior academic management. "
         "Steady, moderately brisk pace, warm but formal, clear articulation, short natural pauses between phrases.")


async def main():
    tts = OpenAITextToSpeech(api_key=os.getenv("EMERGENT_LLM_KEY"))
    only = sys.argv[1:]
    for s in SCRIPT:
        if only and s["id"] not in only:
            continue
        audio = await tts.generate_speech(text=s["tts"], model="gpt-4o-mini-tts", voice="shimmer",
                                          instructions=INSTR, response_format="wav")
        open(f"/app/video/audio/{s['id']}.wav", "wb").write(audio)
        print("ok", s["id"])

asyncio.run(main())
