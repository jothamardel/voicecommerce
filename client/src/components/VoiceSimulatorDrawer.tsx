import { useEffect, useRef, useState } from 'react';
import type { CallMode, HubState, SimulatorLaunch } from '../types';

interface Props {
  launch: SimulatorLaunch | null;
  state: HubState | null;
  onClose: () => void;
  onStateMutated: () => void;
}

interface ChatItem {
  id: string;
  role: 'agent' | 'caller' | 'tool' | 'system';
  text: string;
  toolOk?: boolean;
  toolName?: string;
}

const QUICK_REPLIES: Record<CallMode, string[]> = {
  inbound: [
    'I want to sell 25 bags of onions at 32000 naira in Mangu, my name is Bitrus',
    'I want to buy 3 bags of maize delivered to Rayfield, my name is Tunde',
    'Yes, confirm please',
  ],
  farmer_prep: ['Yes, I can bring it today by 3pm', 'Yes, confirm'],
  dispatch: ['Yes I accept, I will pick up in 30 minutes', 'Yes, lock me in'],
  check_in: ['I have 15 left and the price is the same', 'Yes, update it'],
};

const MODE_LABELS: Record<CallMode, string> = {
  inbound: 'Inbound Hotline',
  farmer_prep: 'Farmer Prep Call',
  dispatch: 'Driver Dispatch Call',
  check_in: 'Stock Check Call',
};

/**
 * Non-modal docked Voice Agent Simulator that speaks the exact Twilio ConversationRelay
 * WebSocket JSON protocol (`setup`, `prompt`, `dtmf`, `interrupt` -> `text`) on `/ws`.
 */
export function VoiceSimulatorDrawer({ launch, state, onClose, onStateMutated }: Props) {
  const [mode, setMode] = useState<CallMode>('inbound');
  const [connected, setConnected] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [aiBanner, setAiBanner] = useState<string>('Connecting…');
  const [items, setItems] = useState<ChatItem[]>([]);
  const [draft, setDraft] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!launch) {
      wsRef.current?.close();
      wsRef.current = null;
      return;
    }

    setMode(launch.mode);
    setItems([]);
    setConnected(false);
    setThinking(true);
    setAiBanner('Connecting to /ws…');

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const qs = new URLSearchParams({ source: 'simulator', mode: launch.mode });
    if (launch.orderId) qs.set('orderId', launch.orderId);
    if (launch.listingId) qs.set('listingId', launch.listingId);
    if (launch.driverId) qs.set('driverId', launch.driverId);

    const ws = new WebSocket(`${proto}//${window.location.host}/ws?${qs.toString()}`);
    wsRef.current = ws;

    ws.onopen = () => {
      setConnected(true);
      // Send the exact Twilio ConversationRelay `setup` frame.
      ws.send(
        JSON.stringify({
          type: 'setup',
          callSid: `SIM-${Date.now().toString(36)}`,
          from: '+15550100001',
          to: state?.config.twilioNumber || '+15550199999',
          customParameters: {
            mode: launch.mode,
            ...(launch.orderId ? { orderId: launch.orderId } : {}),
            ...(launch.listingId ? { listingId: launch.listingId } : {}),
            ...(launch.driverId ? { driverId: launch.driverId } : {}),
          },
        }),
      );
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as {
          type: string;
          token?: string;
          event?: string;
          aiLive?: boolean;
          aiModel?: string;
          tool?: { tool: string; ok: boolean; summary: string };
        };
        if (msg.type === 'meta' && msg.event === 'ready') {
          setAiBanner(msg.aiLive ? `OpenAI · ${msg.aiModel}` : 'Offline Agent Fallback (no OPENAI_API_KEY)');
          return;
        }
        if (msg.type === 'meta' && msg.event === 'tool' && msg.tool) {
          setItems((prev) => [
            ...prev,
            {
              id: `t-${Date.now()}-${Math.random()}`,
              role: 'tool',
              toolName: msg.tool!.tool,
              toolOk: msg.tool!.ok,
              text: msg.tool!.summary,
            },
          ]);
          onStateMutated();
          return;
        }
        if (msg.type === 'text' && msg.token) {
          setThinking(false);
          setItems((prev) => [...prev, { id: `a-${Date.now()}-${Math.random()}`, role: 'agent', text: msg.token! }]);
        }
      } catch {
        // ignore non-JSON frames
      }
    };

    ws.onclose = () => {
      setConnected(false);
      setThinking(false);
    };

    ws.onerror = () => {
      setAiBanner('WebSocket error — ensure backend is running');
      setThinking(false);
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
    // Reconnect whenever launch identity changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [launch?.mode, launch?.orderId, launch?.listingId, launch?.driverId]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [items, thinking]);

  if (!launch) return null;

  function sendPrompt(text: string) {
    const trimmed = text.trim();
    const ws = wsRef.current;
    if (!trimmed || !ws || ws.readyState !== WebSocket.OPEN) return;

    setItems((prev) => [...prev, { id: `c-${Date.now()}`, role: 'caller', text: trimmed }]);
    setDraft('');
    setThinking(true);
    ws.send(JSON.stringify({ type: 'prompt', voicePrompt: trimmed, last: true }));
  }

  function sendDtmf(digit: '1' | '2') {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    setItems((prev) => [
      ...prev,
      { id: `d-${Date.now()}`, role: 'caller', text: `[DTMF ${digit} · ${digit === '1' ? 'Yes' : 'No'}]` },
    ]);
    setThinking(true);
    ws.send(JSON.stringify({ type: 'dtmf', digit }));
  }

  return (
    <aside
      aria-label="Voice Agent Simulator"
      className="fixed inset-x-0 bottom-0 sm:inset-x-auto sm:bottom-4 sm:right-4 z-40 w-full sm:w-[27rem] rounded-t-3xl sm:rounded-2xl border-t sm:border border-canopy-mid bg-canopy-deep text-cream shadow-2xl flex flex-col max-h-[82dvh] sm:max-h-[min(36rem,calc(100dvh-5rem))] vc-safe-bottom sm:pb-0"
    >
      <div aria-hidden="true" className="sm:hidden flex justify-center pt-2">
        <span className="h-1 w-10 rounded-full bg-white/25" />
      </div>
      {/* Header */}
      <div className="px-4 py-3 border-b border-white/10 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className={`h-2 w-2 rounded-full ${connected ? 'bg-amber vc-pulse-amber' : 'bg-white/30'}`} />
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber">
              {MODE_LABELS[mode]}
            </span>
          </div>
          <p className="mt-0.5 text-sm font-bold text-cream truncate">
            {launch.title ?? 'Voice Agent Simulator (/ws)'}
          </p>
          <p className="text-[11px] text-cream/65 truncate">{aiBanner}</p>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Hang up and close simulator"
          className="rounded-lg bg-alert/80 px-2.5 py-1.5 text-[11px] font-bold text-white transition-colors hover:bg-alert shrink-0"
        >
          Hang Up
        </button>
      </div>

      {/* Transcript */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto vc-scroll p-4 space-y-2.5 min-h-[12rem]">
        {items.map((item) => {
          if (item.role === 'tool') {
            return (
              <div
                key={item.id}
                className={`rounded-lg border px-2.5 py-1.5 font-mono text-[11px] ${
                  item.toolOk
                    ? 'border-sky-400/30 bg-sky-400/15 text-sky-100'
                    : 'border-alert/40 bg-alert/20 text-red-200'
                }`}
              >
                <span className="font-bold">{item.toolName}</span> → {item.text}
              </div>
            );
          }
          const isCaller = item.role === 'caller';
          return (
            <div key={item.id} className={`flex ${isCaller ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed ${
                  isCaller
                    ? 'bg-amber text-canopy-deep font-medium rounded-br-sm'
                    : 'bg-white/10 text-cream rounded-bl-sm'
                }`}
              >
                {item.text}
              </div>
            </div>
          );
        })}

        {thinking && (
          <div className="flex justify-start">
            <span className="rounded-2xl bg-white/10 px-3 py-1.5 text-xs text-cream/70">Agent speaking…</span>
          </div>
        )}
      </div>

      {/* Quick Replies + DTMF */}
      <div className="px-4 py-2 border-t border-white/10 space-y-2 bg-black/15">
        <div className="flex flex-wrap gap-1.5">
          {QUICK_REPLIES[mode].map((sample) => (
            <button
              key={sample}
              type="button"
              disabled={!connected || thinking}
              onClick={() => sendPrompt(sample)}
              className="rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] text-cream/90 transition-colors hover:border-amber/60 hover:text-amber disabled:opacity-40 text-left truncate max-w-full"
            >
              “{sample}”
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] uppercase tracking-wider text-cream/55">DTMF:</span>
          <button
            type="button"
            disabled={!connected || thinking}
            onClick={() => sendDtmf('1')}
            className="rounded bg-white/10 px-2 py-0.5 font-mono text-[11px] text-cream hover:bg-white/20 disabled:opacity-40"
          >
            1 (Yes)
          </button>
          <button
            type="button"
            disabled={!connected || thinking}
            onClick={() => sendDtmf('2')}
            className="rounded bg-white/10 px-2 py-0.5 font-mono text-[11px] text-cream hover:bg-white/20 disabled:opacity-40"
          >
            2 (No)
          </button>
        </div>
      </div>

      {/* Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendPrompt(draft);
        }}
        className="p-3 border-t border-white/10 flex items-center gap-2"
      >
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={!connected}
          placeholder="Speak as the caller…"
          aria-label="Simulated caller speech"
          className="flex-1 min-w-0 rounded-xl border border-white/15 bg-white/10 px-3 py-2.5 sm:py-2 text-base sm:text-xs text-cream placeholder:text-cream/45 focus:border-amber focus:outline-none"
        />
        <button
          type="submit"
          disabled={!connected || !draft.trim() || thinking}
          className="rounded-xl bg-amber px-4 py-2.5 sm:py-2 text-xs font-bold text-canopy-deep transition-colors hover:bg-amber/90 disabled:opacity-40 shrink-0"
        >
          Send
        </button>
      </form>
    </aside>
  );
}

