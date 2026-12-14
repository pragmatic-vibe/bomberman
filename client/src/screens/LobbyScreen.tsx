import { useEffect, useMemo, useRef, useState } from 'react';
import type { PlayerColorId } from '@shared/constants';
import type { RoomState } from '@shared/types';
import { BrandMark } from '../components/BrandMark';
import { ColorPicker } from '../components/ColorPicker';
import {
  ArrowLeftIcon,
  BotIcon,
  CheckIcon,
  CopyIcon,
  CrownIcon,
  FlameIcon,
  MinusIcon,
  PlayIcon,
  PlusIcon,
  ShieldIcon,
  UsersIcon,
} from '../components/Icons';
import { MuteButton } from '../components/MuteButton';
import { PlayerAvatar } from '../components/PlayerAvatar';

interface LobbyScreenProps {
  room: RoomState;
  localPlayerId: string;
  muted: boolean;
  onToggleMute: () => void;
  onLeave: () => void;
  onToggleReady: (ready: boolean) => void;
  onAddBot: () => void;
  onRemoveBot: (botId?: string) => void;
  onStartGame: () => void;
  onUpdateColor: (colorId: PlayerColorId) => void;
  onNotify: (message: string) => void;
}

function fallbackCopy(text: string): boolean {
  try {
    const textArea = document.createElement('textarea');
    textArea.value = text;
    textArea.setAttribute('readonly', '');
    textArea.style.position = 'fixed';
    textArea.style.opacity = '0';
    document.body.appendChild(textArea);
    textArea.select();
    const ok = document.execCommand('copy');
    textArea.remove();
    return ok;
  } catch {
    return false;
  }
}

export function LobbyScreen({
  room,
  localPlayerId,
  muted,
  onToggleMute,
  onLeave,
  onToggleReady,
  onAddBot,
  onRemoveBot,
  onStartGame,
  onUpdateColor,
  onNotify,
}: LobbyScreenProps) {
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    },
    [],
  );

  const localPlayer = room.players.find((player) => player.id === localPlayerId);
  const isHost = room.hostId === localPlayerId;
  const bots = useMemo(() => room.players.filter((player) => player.isBot), [room.players]);

  const unreadyPlayers = room.players.filter(
    (player) => !player.isBot && player.id !== room.hostId && !player.ready,
  );
  const enoughPlayers = room.players.length >= room.minPlayers;
  const canStart = isHost && enoughPlayers && unreadyPlayers.length === 0;
  const isFull = room.players.length >= room.maxPlayers;
  const otherColors = room.players
    .filter((player) => player.id !== localPlayerId)
    .map((player) => player.colorId);

  const copyCode = async () => {
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(room.code);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) ok = fallbackCopy(room.code);

    if (ok) {
      setCopied(true);
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 1800);
    } else {
      onNotify(`Could not copy automatically — the room code is ${room.code}.`);
    }
  };

  const emptySlots = Math.max(0, room.maxPlayers - room.players.length);
  const hostName = room.players.find((player) => player.id === room.hostId)?.nickname ?? 'Host';

  return (
    <main className="relative mx-auto flex min-h-screen w-full max-w-5xl flex-col px-4 pb-10 pt-5 sm:px-6 sm:pt-7">
      <header className="flex items-center justify-between gap-3">
        <BrandMark compact />
        <div className="flex items-center gap-2">
          <span className="hidden sm:inline-flex">
            <span className="pill pill-cyan">
              <UsersIcon className="h-3.5 w-3.5" />
              Lobby · {room.players.length}/{room.maxPlayers}
            </span>
          </span>
          <MuteButton muted={muted} onToggle={onToggleMute} />
          <button type="button" className="btn btn-ghost btn-sm" onClick={onLeave}>
            <ArrowLeftIcon className="h-4 w-4" />
            <span className="hidden sm:inline">Leave</span>
          </button>
        </div>
      </header>

      {/* Room code banner */}
      <section className="panel relative mt-5 overflow-hidden p-5 animate-slide-up sm:p-6">
        <div
          className="pointer-events-none absolute -left-20 -top-24 h-64 w-64 rounded-full opacity-25 blur-3xl"
          style={{ background: 'radial-gradient(circle, #ff9b4a, transparent 68%)' }}
        />
        <div className="relative flex flex-col justify-between gap-5 md:flex-row md:items-center">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="eyebrow">Private arena code</span>
              <span className="pill pill-amber">
                <span className="status-dot animate-pulse text-amber-300" />
                Waiting in lobby
              </span>
            </div>
            <div className="mt-3 flex items-center gap-2 sm:gap-2.5" aria-label={`Room code ${room.code}`}>
              {room.code.split('').map((letter, index) => (
                <span key={`${letter}-${index}`} className="code-tile">
                  {letter}
                </span>
              ))}
              <button
                type="button"
                onClick={copyCode}
                className={`btn btn-sm ml-2 whitespace-nowrap ${copied ? 'btn-secondary !border-emerald-300/40 !text-emerald-200' : 'btn-secondary'}`}
                aria-label="Copy room code"
              >
                {copied ? <CheckIcon className="h-4 w-4" /> : <CopyIcon className="h-4 w-4" />}
                {copied ? 'Copied!' : 'Copy code'}
              </button>
            </div>
            <p className="mt-3 max-w-lg text-xs font-semibold leading-relaxed text-slate-400 sm:text-sm">
              Share this code with friends so they can join from the main menu — or add AI bots and
              jump straight into the action.
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-3 rounded-2xl border border-white/10 bg-black/25 px-4 py-3.5">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-orange-400/12 text-orange-300">
              <CrownIcon className="h-5 w-5" />
            </span>
            <div>
              <div className="eyebrow">Hosted by</div>
              <div className="mt-0.5 max-w-[10rem] truncate text-sm font-extrabold text-white">
                {hostName}
                {room.hostId === localPlayerId ? ' (you)' : ''}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="mt-5 grid items-start gap-5 lg:grid-cols-[1fr_340px]">
        {/* Players */}
        <div className="panel p-5 animate-slide-up sm:p-6">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <div className="eyebrow">Squad</div>
              <h2 className="mt-1 font-display text-xl font-black text-white sm:text-2xl">
                Bombers in room
              </h2>
            </div>
            <span className="text-xs font-bold text-slate-400">
              {room.players.length} of {room.maxPlayers} seats filled · {room.minPlayers}–{room.maxPlayers} players
            </span>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            {room.players.map((player) => {
              const playerIsHost = player.id === room.hostId;
              const isLocal = player.id === localPlayerId;
              const statusLabel = player.isBot || playerIsHost || player.ready ? 'Ready' : 'Not ready';
              return (
                <div
                  key={player.id}
                  className={`relative flex items-center gap-3 rounded-2xl border p-3.5 transition-colors ${
                    isLocal
                      ? 'border-orange-300/35 bg-orange-400/[0.07]'
                      : 'border-white/10 bg-white/[0.035]'
                  }`}
                >
                  <PlayerAvatar colorId={player.colorId} size="lg" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-extrabold text-white sm:text-[0.95rem]">
                        {player.nickname}
                      </span>
                      {isLocal && (
                        <span className="rounded-md bg-orange-400/20 px-1.5 py-0.5 text-[0.58rem] font-black uppercase tracking-wider text-orange-200">
                          You
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      {playerIsHost && (
                        <span className="pill pill-amber !px-2 !py-0.5 !text-[0.62rem]">
                          <CrownIcon className="h-3 w-3" /> Host
                        </span>
                      )}
                      {player.isBot && (
                        <span className="pill pill-cyan !px-2 !py-0.5 !text-[0.62rem]">
                          <BotIcon className="h-3 w-3" /> AI Bot
                        </span>
                      )}
                      {player.isBot || playerIsHost ? (
                        <span className="pill pill-green !px-2 !py-0.5 !text-[0.62rem]">
                          <span className="status-dot text-emerald-400" />
                          {statusLabel}
                        </span>
                      ) : player.ready ? (
                        <span className="pill pill-green !px-2 !py-0.5 !text-[0.62rem]">
                          <CheckIcon className="h-3 w-3" /> Ready
                        </span>
                      ) : (
                        <span className="pill !px-2 !py-0.5 !text-[0.62rem] !text-slate-400">
                          <span className="h-1.5 w-1.5 rounded-full bg-slate-500" />
                          Not ready
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {Array.from({ length: emptySlots }).map((_, index) => (
              <div
                key={`empty-${index}`}
                className="flex min-h-[86px] items-center gap-3 rounded-2xl border border-dashed border-white/12 bg-black/10 p-3.5 text-slate-500"
              >
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full border border-dashed border-white/15 text-lg font-black">
                  +
                </span>
                <div>
                  <div className="text-sm font-extrabold text-slate-400">Open slot</div>
                  <div className="mt-0.5 text-xs font-semibold text-slate-500">
                    Invite a friend or add a bot
                  </div>
                </div>
              </div>
            ))}
          </div>

          {localPlayer && (
            <div className="mt-5 rounded-2xl border border-white/10 bg-black/20 p-4">
              <ColorPicker
                label="Switch your color"
                value={localPlayer.colorId}
                usedColors={otherColors}
                onChange={onUpdateColor}
              />
              <p className="mt-2.5 text-[0.7rem] font-semibold text-slate-500">
                Colors already claimed by another bomber are locked.
              </p>
            </div>
          )}
        </div>

        {/* Controls */}
        <aside className="grid gap-4">
          <div className="panel p-5 animate-slide-up sm:p-6">
            {isHost ? (
              <>
                <div className="eyebrow">Host controls</div>
                <h2 className="mt-1 font-display text-xl font-black text-white">Ready the arena</h2>

                <div className="mt-4 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={onAddBot}
                    disabled={isFull}
                    title={isFull ? 'Room is full' : 'Add an AI bot'}
                  >
                    <PlusIcon className="h-4 w-4 text-emerald-300" />
                    Add AI Bot
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => onRemoveBot()}
                    disabled={bots.length === 0}
                    title={bots.length === 0 ? 'No bots in room' : 'Remove last AI bot'}
                  >
                    <MinusIcon className="h-4 w-4 text-rose-300" />
                    Remove Bot
                  </button>
                </div>

                <button
                  type="button"
                  className="btn btn-primary btn-lg mt-3.5 w-full"
                  onClick={onStartGame}
                  disabled={!canStart}
                >
                  <PlayIcon className="h-5 w-5" />
                  Start Match
                </button>

                <div className="mt-3.5 rounded-xl border border-white/8 bg-black/20 px-3.5 py-3 text-xs font-semibold leading-relaxed text-slate-400">
                  {!enoughPlayers ? (
                    <>
                      <span className="font-extrabold text-amber-200">Need at least {room.minPlayers} bombers.</span>{' '}
                      Invite a friend with the room code or add an AI bot to play solo.
                    </>
                  ) : unreadyPlayers.length > 0 ? (
                    <>
                      <span className="font-extrabold text-amber-200">Waiting on ready-ups:</span>{' '}
                      {unreadyPlayers.map((player) => player.nickname).join(', ')}.
                    </>
                  ) : (
                    <>
                      <span className="font-extrabold text-emerald-300">All bombers are ready!</span>{' '}
                      Launch the match whenever you are.
                    </>
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="eyebrow">Your status</div>
                <h2 className="mt-1 font-display text-xl font-black text-white">
                  {localPlayer?.ready ? "You're locked in" : 'Ready up!'}
                </h2>
                <p className="mt-2 text-xs font-semibold leading-relaxed text-slate-400">
                  The host can launch once every player in the squad is ready.
                </p>

                <button
                  type="button"
                  className={`btn btn-lg mt-4 w-full ${localPlayer?.ready ? 'btn-secondary !border-emerald-300/35 !text-emerald-200' : 'btn-primary'}`}
                  onClick={() => onToggleReady(!localPlayer?.ready)}
                >
                  {localPlayer?.ready ? (
                    <>
                      <CheckIcon className="h-5 w-5" />
                      Ready! Tap to cancel
                    </>
                  ) : (
                    <>
                      <FlameIcon className="h-5 w-5" />
                      I&apos;m Ready!
                    </>
                  )}
                </button>

                <div className="mt-3.5 flex items-center gap-2.5 rounded-xl border border-white/8 bg-black/20 px-3.5 py-3 text-xs font-semibold text-slate-400">
                  <span className="relative flex h-2 w-2 shrink-0">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-300 opacity-60" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-amber-300" />
                  </span>
                  Waiting for {hostName} to start the match…
                </div>
              </>
            )}
          </div>

          <div className="panel-soft p-4">
            <div className="eyebrow mb-3">Launch checklist</div>
            <ul className="space-y-2.5 text-xs font-semibold">
              <li className="flex items-center gap-2.5">
                <span
                  className={`grid h-5 w-5 place-items-center rounded-full ${
                    enoughPlayers ? 'bg-emerald-400/20 text-emerald-300' : 'bg-white/8 text-slate-500'
                  }`}
                >
                  {enoughPlayers ? <CheckIcon className="h-3 w-3" /> : <span className="h-1.5 w-1.5 rounded-full bg-slate-500" />}
                </span>
                <span className={enoughPlayers ? 'text-slate-200' : 'text-slate-400'}>
                  At least {room.minPlayers} bombers ({room.players.length}/{room.minPlayers})
                </span>
              </li>
              <li className="flex items-center gap-2.5">
                <span
                  className={`grid h-5 w-5 place-items-center rounded-full ${
                    unreadyPlayers.length === 0
                      ? 'bg-emerald-400/20 text-emerald-300'
                      : 'bg-white/8 text-slate-500'
                  }`}
                >
                  {unreadyPlayers.length === 0 ? (
                    <CheckIcon className="h-3 w-3" />
                  ) : (
                    <span className="h-1.5 w-1.5 rounded-full bg-slate-500" />
                  )}
                </span>
                <span className={unreadyPlayers.length === 0 ? 'text-slate-200' : 'text-slate-400'}>
                  Every guest is ready
                </span>
              </li>
              <li className="flex items-center gap-2.5">
                <span className="grid h-5 w-5 place-items-center rounded-full bg-white/8 text-slate-400">
                  <PlayIcon className="h-2.5 w-2.5" />
                </span>
                <span className="text-slate-400">Host launches the match</span>
              </li>
            </ul>
          </div>

          <div className="panel-soft flex items-start gap-3 p-4">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-sky-400/12 text-sky-300">
              <ShieldIcon className="h-5 w-5" />
            </span>
            <p className="text-xs font-semibold leading-relaxed text-slate-400">
              Every match has a 2-minute clock. At <span className="font-extrabold text-rose-200">0:30</span>,
              sudden-death blocks start falling and don&apos;t stop.
            </p>
          </div>
        </aside>
      </section>
    </main>
  );
}
