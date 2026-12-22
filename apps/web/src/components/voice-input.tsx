'use client';

import { Mic, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button, Modal } from './ui';

/** The part of the browser's speech recognition that is used here. TypeScript does not know it yet. */
interface Recognition { lang: string; continuous: boolean; interimResults: boolean; start(): void; stop(): void; abort(): void; onresult: ((e: any) => void) | null; onerror: ((e: any) => void) | null; onend: (() => void) | null }
const engine = (): (new () => Recognition) | null => (typeof window === 'undefined' ? null : ((window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition ?? null));
const WHY: Record<string, string> = { 'not-allowed': 'The browser has no permission to use the microphone.', 'service-not-allowed': 'The browser has no permission to use the microphone.', 'audio-capture': 'No microphone was found.', network: 'The speech service of your browser cannot be reached.', 'no-speech': 'Nothing was heard.', 'language-not-supported': 'Your browser cannot write this language down.' };
let agreed = false;

/**
 * Speaks into the answer box through the browser's own speech recognition. It starts only after a clear yes and shows while it
 * listens. CareerOS keeps no sound. The button is missing where the browser cannot do it.
 */
export function VoiceInput({ onText }: { onText: (text: string) => void }) {
  const [can, setCan] = useState(false);
  const [ask, setAsk] = useState(false);
  const [on, setOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<Recognition | null>(null);
  const put = useRef(onText);
  put.current = onText;
  useEffect(() => { setCan(!!engine()); return () => rec.current?.abort(); }, []);
  if (!can) return null;
  const start = () => {
    agreed = true;
    setAsk(false);
    setError(null);
    const r = new (engine()!)();
    r.lang = navigator.language || 'en-US';
    r.continuous = true;
    r.interimResults = false;
    r.onresult = (e) => { for (let k = e.resultIndex; k < e.results.length; k++) if (e.results[k].isFinal) put.current(String(e.results[k][0].transcript).trim()); };
    r.onerror = (e) => { if (e.error !== 'aborted') setError(WHY[e.error] ?? 'Speech did not work. You can type your answer.'); };
    r.onend = () => { rec.current = null; setOn(false); };
    rec.current = r;
    try { r.start(); setOn(true); } catch { setError('Speech did not work. You can type your answer.'); }
  };
  return (
    <>
      {on ? <Button onClick={() => rec.current?.stop()}><Square className="size-3.5 fill-current text-accent" /> Stop listening</Button> : <Button onClick={() => (agreed ? start() : setAsk(true))}><Mic className="size-4" /> Use voice</Button>}
      {on && <span role="status" className="text-xs font-semibold text-accent">Listening…</span>}
      {error && <span role="alert" className="text-xs text-warn">{error}</span>}
      <Modal open={ask} onClose={() => setAsk(false)} title="Speak your answer">
        <div className="space-y-3 text-sm">
          <p>Your browser writes down what you say. For that, some browsers send the sound to their maker: Chrome to Google, Edge to Microsoft.</p>
          <p>CareerOS records no sound. Only the text in the answer box is kept, and only after you press “Get feedback”. You can change it before.</p>
          <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setAsk(false)}>Keep typing</Button><Button variant="primary" onClick={start}>Start listening</Button></div>
        </div>
      </Modal>
    </>
  );
}
