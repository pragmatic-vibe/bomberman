import type { MatchResults, PlayerResult, RoomState } from '@shared/types';
import {
  ArrowLeftIcon,
  BotIcon,
  CrownIcon,
  HomeIcon,
  PlayIcon,
  SparklesIcon,
  TrophyIcon,
} from './Icons';
import { PlayerAvatar } from './PlayerAvatar';

interface ResultsOverlayProps {
  results: MatchResults;
  room: RoomState;
  localPlayerId: string | null;
  onPlayAgain: () => void;
  onReturnToLobby: () => void;
  onLeave: () => void;
}

function ordinal(placement: number): string {
  if (placement === 1) return '1st';
  if (placement === 2) return '2nd';
  if (placement === 3) return '3rd';
  return `${placement}th`;
}

function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

const PODIUM_ORDER: Record<number, string> = {
  1: 'order-2',
  2: 'order-1',
  3: 'order-3',
};

export function ResultsOverlay({
  results,
  room,
  localPlayerId,
  onPlayAgain,
  onReturnToLobby,
  onLeave,
}: ResultsOverlayProps) {
  const isHost = room.hostId === localPlayerId;
  const localResult = results.standings.find((row) => row.playerId === localPlayerId) ?? null;
  const winner = results.standings.find((row) => row.playerId === results.winnerId) ?? null;
  const localWon = results.winnerId !== null && results.winnerId === localPlayerId;
  const hostName = room.players.find((player) => player.id === room.hostId)?.nickname ?? 'the host';
  const connectedPlayerIds = new Set(room.players.map((player) => player.id));
  const canPlayAgain = isHost && room.players.length >= room.minPlayers;

  const topThree = results.standings.filter((row) => row.placement <= 3);
  const podiumRows: (PlayerResult | undefined)[] = [topThree[1], topThree[0], topThree[2]];

  const eyebrow = results.isDraw ? "It's a draw" : localWon ? 'Victory!' : 'Match complete';
  const headline = results.isDraw
    ? 'Nobody takes the crown!'
    : localWon
      ? 'You own the arena!'
      : `${winner?.nickname ?? 'The winner'} wins!`;
  const subtitle = results.isDraw
    ? results.reason === 'timeout'
      ? 'Time ran out with multiple bombers still standing. Nobody claimed the arena.'
      : 'The final blast caught everyone at once. Nobody walks away with the crown.'
    : localWon
      ? `Last bomber standing with ${localResult?.kills ?? 0} elimination${(localResult?.kills ?? 0) === 1 ? '' : 's'} and ${localResult?.cratesBroken ?? 0} crates smashed.`
      : 'Last bomber standing. Grab a breath, then run it back for revenge.';

  const podiumHeight = (placement: number): string => {
    if (placement === 1) return 'h-32 sm:h-40';
    if (placement === 2) return 'h-24 sm:h-32';
    return 'h-20 sm:h-24';
  };
  const podiumTone = (placement: number): string => {
    if (placement === 1) return 'podium-first';
    if (placement === 2) return 'podium-second';
    return 'podium-third';
  };

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-[#040812]/80 backdrop-blur-md animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="results-heading"
    >
      <div className="flex min-h-full items-start justify-center p-3 sm:items-center sm:p-6">
        <div className="panel relative my-2 w-full max-w-3xl overflow-hidden p-5 animate-slide-up sm:my-4 sm:p-8">
          {/* Decorative glow */}
          <div
            className="pointer-events-none absolute -left-24 -top-28 h-72 w-72 rounded-full opacity-30 blur-3xl"
            style={{
              background: results.isDraw
                ? 'radial-gradient(circle, #7dd3fc, transparent 68%)'
                : 'radial-gradient(circle, #ffb347, transparent 68%)',
            }}
          />
          <div
            className="pointer-events-none absolute -right-24 -top-20 h-64 w-64 rounded-full opacity-20 blur-3xl"
            style={{ background: 'radial-gradient(circle, #ff5d73, transparent 68%)' }}
          />

          <div className="relative text-center">
            <div className="flex items-center justify-center gap-2">
              <span className={`pill ${localWon ? 'pill-amber' : results.isDraw ? 'pill-cyan' : 'pill-green'}`}>
                {results.isDraw ? (
                  <SparklesIcon className="h-3.5 w-3.5" />
                ) : localWon ? (
                  <TrophyIcon className="h-3.5 w-3.5" />
                ) : (
                  <CrownIcon className="h-3.5 w-3.5" />
                )}
                {eyebrow}
              </span>
              <span className="pill">
                {formatDuration(results.durationMs)} · {results.standings.length} bombers
              </span>
            </div>

            <h2
              id="results-heading"
              className={`title-glow mt-4 font-display text-3xl font-black leading-[0.95] sm:text-5xl ${
                localWon ? 'text-fire' : 'text-white'
              }`}
            >
              {headline}
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-xs font-semibold leading-relaxed text-slate-300/90 sm:text-sm">
              {subtitle}
            </p>
          </div>

          {/* Podium */}
          <div className="relative mt-7 grid grid-cols-3 items-end gap-2 sm:gap-4">
            {podiumRows.map((row, columnIndex) => {
              if (!row) {
                return <div key={`empty-${columnIndex}`} className={PODIUM_ORDER[columnIndex + 1]} />;
              }
              const rowIsWinner = !results.isDraw && row.playerId === results.winnerId;
              const rowIsLocal = row.playerId === localPlayerId;
              return (
                <div
                  key={row.playerId}
                  className={`flex min-w-0 flex-col items-center ${PODIUM_ORDER[row.placement] ?? 'order-3'}`}
                >
                  <div className="relative mb-2">
                    <PlayerAvatar
                      colorId={row.colorId}
                      size={row.placement === 1 ? 'xl' : 'lg'}
                      className={rowIsWinner ? 'ring-2 ring-amber-300 ring-offset-2 ring-offset-[#0b1325]' : ''}
                    />
                    {rowIsWinner && (
                      <span className="absolute -right-2 -top-2 grid h-7 w-7 rotate-12 place-items-center rounded-full border border-amber-200/70 bg-gradient-to-br from-amber-200 to-orange-500 text-amber-950 shadow-lg">
                        <CrownIcon className="h-4 w-4" />
                      </span>
                    )}
                  </div>
                  <div className="flex w-full items-center justify-center gap-1.5 px-1">
                    <span className="truncate text-xs font-extrabold text-white sm:text-sm">{row.nickname}</span>
                  </div>
                  <div className="mb-2 mt-0.5 flex items-center gap-1 text-[0.62rem] font-extrabold uppercase tracking-wider text-slate-400">
                    {row.isBot && <BotIcon className="h-3 w-3" />}
                    {rowIsLocal ? <span className="text-orange-300">You</span> : row.isBot ? 'AI Bot' : 'Bomber'}
                  </div>
                  <div className={`podium-block w-full px-2 pb-3 pt-2.5 ${podiumTone(row.placement)} ${podiumHeight(row.placement)}`}>
                    <div className="text-[0.6rem] font-black uppercase tracking-[0.16em] text-white/65">
                      {ordinal(row.placement)}
                    </div>
                    <div className="font-display text-2xl font-black leading-none text-white sm:text-4xl">
                      {row.placement}
                    </div>
                    <div className="mt-2 flex items-center gap-2 text-[0.62rem] font-extrabold uppercase tracking-wider text-white/75">
                      <span>{row.kills} kills</span>
                      <span className="h-1 w-1 rounded-full bg-white/35" />
                      <span>{row.cratesBroken} crates</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Full scoreboard — table on tablet/desktop */}
          <div className="mt-6 hidden overflow-hidden rounded-2xl border border-white/10 bg-black/25 sm:block">
            <div className="overflow-x-auto">
              <table className="stat-table w-full min-w-[500px] border-collapse">
                <thead>
                  <tr>
                    <th>Bomber</th>
                    <th>Kills</th>
                    <th>Crates Broken</th>
                    <th>Power-ups</th>
                    <th>Survived</th>
                  </tr>
                </thead>
                <tbody>
                  {results.standings.map((row) => {
                    const rowIsWinner = !results.isDraw && row.playerId === results.winnerId;
                    const rowIsLocal = row.playerId === localPlayerId;
                    const stillInRoom = connectedPlayerIds.has(row.playerId);
                    return (
                      <tr key={row.playerId} className={rowIsLocal ? 'bg-orange-400/[0.08]' : undefined}>
                        <td>
                          <div className="flex items-center gap-2.5">
                            <span className="w-5 shrink-0 text-center font-mono text-xs font-black text-slate-500">
                              {row.placement}
                            </span>
                            <PlayerAvatar colorId={row.colorId} size="sm" dimmed={!stillInRoom} />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="max-w-[9rem] truncate font-extrabold text-white sm:max-w-[12rem]">
                                  {row.nickname}
                                </span>
                                {rowIsWinner && <CrownIcon className="h-3.5 w-3.5 shrink-0 text-amber-300" />}
                                {rowIsLocal && (
                                  <span className="rounded bg-orange-400/20 px-1.5 py-0.5 text-[0.55rem] font-black uppercase tracking-wider text-orange-200">
                                    You
                                  </span>
                                )}
                                {row.isBot && (
                                  <span className="rounded bg-sky-400/15 px-1.5 py-0.5 text-[0.55rem] font-black uppercase tracking-wider text-sky-300">
                                    Bot
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="text-white">{row.kills}</td>
                        <td className="text-white">{row.cratesBroken}</td>
                        <td className="text-white">{row.powerUpsCollected}</td>
                        <td className="font-mono text-slate-300">{formatDuration(row.survivedMs)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Full scoreboard — compact stacked cards on phones */}
          <div className="mt-6 overflow-hidden rounded-2xl border border-white/10 bg-black/25 p-1.5 sm:hidden">
            {results.standings.map((row) => {
              const rowIsWinner = !results.isDraw && row.playerId === results.winnerId;
              const rowIsLocal = row.playerId === localPlayerId;
              return (
                <div
                  key={row.playerId}
                  className={`flex items-center gap-2.5 rounded-xl px-2 py-2.5 ${
                    rowIsLocal ? 'bg-orange-400/[0.08]' : ''
                  }`}
                >
                  <span className="w-5 shrink-0 text-center font-mono text-xs font-black text-slate-500">
                    {row.placement}
                  </span>
                  <PlayerAvatar colorId={row.colorId} size="sm" dimmed={!connectedPlayerIds.has(row.playerId)} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="max-w-[8.5rem] truncate text-sm font-extrabold text-white">
                        {row.nickname}
                      </span>
                      {rowIsWinner && <CrownIcon className="h-3.5 w-3.5 shrink-0 text-amber-300" />}
                      {rowIsLocal && (
                        <span className="rounded bg-orange-400/20 px-1.5 py-0.5 text-[0.55rem] font-black uppercase tracking-wider text-orange-200">
                          You
                        </span>
                      )}
                      {row.isBot && (
                        <span className="rounded bg-sky-400/15 px-1.5 py-0.5 text-[0.55rem] font-black uppercase tracking-wider text-sky-300">
                          Bot
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[0.66rem] font-bold text-slate-400">
                      <span>
                        <span className="text-white">{row.kills}</span> Kills
                      </span>
                      <span>
                        <span className="text-white">{row.cratesBroken}</span> Crates
                      </span>
                      <span>
                        <span className="text-white">{row.powerUpsCollected}</span> Power-ups
                      </span>
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-xs font-bold text-slate-300">
                    {formatDuration(row.survivedMs)}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Actions */}
          {isHost ? (
            <div className="mt-6">
              <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-center">
                <button type="button" className="btn btn-secondary btn-lg" onClick={onReturnToLobby}>
                  <HomeIcon className="h-5 w-5 text-sky-300" />
                  Return to Lobby
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-lg sm:min-w-[220px]"
                  onClick={onPlayAgain}
                  disabled={!canPlayAgain}
                >
                  <PlayIcon className="h-5 w-5" />
                  Play Again
                </button>
              </div>
              {!canPlayAgain && (
                <p className="mt-3 text-center text-xs font-bold text-amber-200/80">
                  A rematch needs at least {room.minPlayers} bombers. Return to the lobby to add a bot or invite a friend.
                </p>
              )}
              <div className="mt-4 text-center">
                <button type="button" className="btn btn-ghost btn-sm" onClick={onLeave}>
                  <ArrowLeftIcon className="h-4 w-4" />
                  Leave Room
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-6 grid gap-3">
              <div className="flex items-center justify-center gap-2.5 rounded-2xl border border-white/10 bg-black/25 px-4 py-3.5 text-center text-xs font-bold text-slate-300 sm:text-sm">
                <span className="relative flex h-2 w-2 shrink-0">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-300 opacity-60" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-amber-300" />
                </span>
                Waiting for {hostName} to start a rematch or return to the lobby…
              </div>
              <div className="flex justify-center">
                <button type="button" className="btn btn-ghost btn-sm" onClick={onLeave}>
                  <ArrowLeftIcon className="h-4 w-4" />
                  Leave Room
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
