import { ChevronDown, ChevronUp, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { formatDuration } from '../../shared/api';
import type { QueueBucket, QueueContextMeta, QueueItem } from './queueEngine';

interface UpNextSectionsProps {
  userQueue: QueueItem[];
  contextTracks: QueueItem[];
  contextIndex: number;
  contextMeta: QueueContextMeta | null;
  autoplayTracks: QueueItem[];
  autoplayEnabled: boolean;
  repeatMode: 'off' | 'all' | 'one';
  compact?: boolean;
  onPlayItem: (bucket: QueueBucket, uid: string) => void;
  onRemoveItem: (bucket: QueueBucket, uid: string) => void;
  onMoveItem: (bucket: QueueBucket, fromIndex: number, toIndex: number) => void;
  onClearUserQueue: () => void;
}

export function UpNextSections({
  userQueue,
  contextTracks,
  contextIndex,
  contextMeta,
  autoplayTracks,
  autoplayEnabled,
  repeatMode,
  compact = false,
  onPlayItem,
  onRemoveItem,
  onMoveItem,
  onClearUserQueue,
}: UpNextSectionsProps) {
  const [dragState, setDragState] = useState<{ bucket: QueueBucket; index: number } | null>(null);
  const upcomingContext = contextTracks.slice(Math.max(0, contextIndex + 1));
  const hasAnything = userQueue.length > 0 || upcomingContext.length > 0 || autoplayTracks.length > 0;

  if (!hasAnything) {
    return (
      <div className="py-8 text-center space-y-1.5">
        <p className={`font-semibold text-white/75 ${compact ? 'text-xs' : 'text-sm'}`}>Nothing queued yet</p>
        <p className={`${compact ? 'text-[11px]' : 'text-xs'} text-brand-muted`}>
          {repeatMode !== 'off'
            ? `Repeat ${repeatMode} is active.`
            : autoplayEnabled
              ? 'Autoplay will line up similar tracks when this song ends.'
              : 'Add tracks to queue or turn on Autoplay in Settings.'}
        </p>
      </div>
    );
  }

  const renderBucket = (
    bucket: QueueBucket,
    title: string,
    items: QueueItem[],
    baseOffset = 0,
    action?: React.ReactNode,
  ) => {
    if (!items.length) return null;
    return (
      <section className="space-y-1">
        <div className="flex items-center justify-between px-2 pt-2 pb-1">
          <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-brand-muted truncate">
            {title}
          </p>
          {action}
        </div>
        {items.map((item, localIdx) => {
          const actualIdx = baseOffset + localIdx;
          const isDragging = dragState?.bucket === bucket && dragState.index === actualIdx;
          return (
            <div
              key={item.uid}
              draggable
              onDragStart={() => setDragState({ bucket, index: actualIdx })}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (dragState && dragState.bucket === bucket && dragState.index !== actualIdx) {
                  onMoveItem(bucket, dragState.index, actualIdx);
                }
                setDragState(null);
              }}
              onDragEnd={() => setDragState(null)}
              onClick={() => onPlayItem(bucket, item.uid)}
              className={`group flex items-center gap-2.5 px-2.5 py-2 rounded-xl cursor-pointer transition-colors ${
                isDragging ? 'opacity-45' : 'hover:bg-white/[0.07]'
              }`}
            >
              <img
                src={item.track.cover_url}
                alt={item.track.title}
                loading="lazy"
                decoding="async"
                className={`${compact ? 'w-9 h-9' : 'w-10 h-10'} rounded-lg object-cover bg-white/[0.05] shrink-0`}
              />
              <div className="min-w-0 flex-1">
                <p className={`${compact ? 'text-xs' : 'text-sm'} font-semibold truncate text-white/90`}>
                  {item.track.title}
                </p>
                <p className="text-[11px] text-brand-muted truncate">{item.track.artist_name}</p>
              </div>
              <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                {!compact && (
                  <span className="font-mono text-[11px] text-white/40 tabular-nums mr-1 group-hover:hidden">
                    {formatDuration(item.track.duration_sec)}
                  </span>
                )}
                {localIdx > 0 && (
                  <button
                    type="button"
                    onClick={() => onMoveItem(bucket, actualIdx, actualIdx - 1)}
                    className="p-1 text-brand-muted opacity-75 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 hover:text-white cursor-pointer"
                    aria-label="Move up"
                  >
                    <ChevronUp className="w-3.5 h-3.5" />
                  </button>
                )}
                {localIdx < items.length - 1 && (
                  <button
                    type="button"
                    onClick={() => onMoveItem(bucket, actualIdx, actualIdx + 1)}
                    className="p-1 text-brand-muted opacity-75 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 hover:text-white cursor-pointer"
                    aria-label="Move down"
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onRemoveItem(bucket, item.uid)}
                  className="p-1 text-brand-muted opacity-75 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 hover:text-red-300 cursor-pointer"
                  aria-label="Remove from queue"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </section>
    );
  };

  const contextLabel = contextMeta?.title
    ? `Next from: ${contextMeta.title}`
    : 'Next in Context';

  return (
    <div className="space-y-2">
      {renderBucket(
        'user',
        'Playing Next',
        userQueue,
        0,
        userQueue.length > 0 ? (
          <button
            type="button"
            onClick={onClearUserQueue}
            className="text-[10px] font-semibold text-brand-muted hover:text-white cursor-pointer"
          >
            Clear queue
          </button>
        ) : undefined,
      )}
      {renderBucket('context', contextLabel, upcomingContext, Math.max(0, contextIndex + 1))}
      {repeatMode === 'off' && renderBucket('autoplay', 'Autoplay · Similar Tracks', autoplayTracks, 0)}
    </div>
  );
}
