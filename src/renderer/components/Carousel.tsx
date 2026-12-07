import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { imageSrc } from '../image-src';
import { t } from '@shared/i18n';

export function Carousel({ screenshots, title }: { screenshots: string[]; title: string }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const dragRef = useRef<{ active: boolean; startX: number; scrollLeft: number; moved: boolean }>({
    active: false,
    startX: 0,
    scrollLeft: 0,
    moved: false,
  });

  useEffect(() => {
    if (lightboxIndex === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxIndex(null);
      else if (e.key === 'ArrowRight') {
        setLightboxIndex((i) => (i === null ? null : (i + 1) % screenshots.length));
      } else if (e.key === 'ArrowLeft') {
        setLightboxIndex((i) => (i === null ? null : (i - 1 + screenshots.length) % screenshots.length));
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [lightboxIndex, screenshots.length]);

  if (screenshots.length === 0) return null;

  const scrollBy = (dir: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(300, el.clientWidth * 0.7), behavior: 'smooth' });
  };

  return (
    <div className="relative">
      <div
        ref={trackRef}
        onMouseDown={(e) => {
          const el = trackRef.current;
          if (!el) return;
          dragRef.current = { active: true, startX: e.clientX, scrollLeft: el.scrollLeft, moved: false };
        }}
        onMouseMove={(e) => {
          const d = dragRef.current;
          const el = trackRef.current;
          if (!d.active || !el) return;
          const delta = e.clientX - d.startX;
          if (Math.abs(delta) > 5) d.moved = true;
          el.scrollLeft = d.scrollLeft - delta;
        }}
        onMouseUp={() => {
          dragRef.current.active = false;
        }}
        onMouseLeave={() => {
          dragRef.current.active = false;
        }}
        className="flex gap-3.5 overflow-x-auto pb-1 select-none"
      >
        {screenshots.map((src, i) => (
          <button
            key={`${src}-${i}`}
            type="button"
            onClick={() => {
              if (!dragRef.current.moved) setLightboxIndex(i);
            }}
            aria-label={t('Agrandir la capture {n} de {title}', { n: i + 1, title })}
            className="w-[calc((100%-28px)/3)] min-w-[240px] shrink-0 cursor-pointer overflow-hidden rounded-[14px] bg-surface p-0 transition-transform duration-200 hover:scale-[1.02]"
          >
            <img
              src={imageSrc(src)}
              alt={t('Capture d’écran {n}', { n: i + 1 })}
              loading="lazy"
              draggable={false}
              className="block aspect-video w-full object-cover"
            />
          </button>
        ))}
      </div>

      {screenshots.length > 3 && (
        <>
          <button
            type="button"
            aria-label={t('Captures précédentes')}
            onClick={() => scrollBy(-1)}
            className="glass ghost absolute left-2 top-1/2 flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-fg/15 text-text"
          >
            <ChevronLeft size={18} />
          </button>
          <button
            type="button"
            aria-label={t('Captures suivantes')}
            onClick={() => scrollBy(1)}
            className="glass ghost absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-fg/15 text-text"
          >
            <ChevronRight size={18} />
          </button>
        </>
      )}

      {lightboxIndex !== null && (
        <div
          role="dialog"
          aria-label={t("Capture d'écran")}
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-8 backdrop-blur-md"
          onMouseDown={(e) => e.target === e.currentTarget && setLightboxIndex(null)}
        >
          <button
            type="button"
            aria-label={t('Fermer')}
            onClick={() => setLightboxIndex(null)}
            className="ghost absolute right-6 top-6 flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-fg/15 bg-surface/80 text-text"
          >
            <X size={20} />
          </button>

          {screenshots.length > 1 && (
            <button
              type="button"
              aria-label={t('Capture précédente')}
              onClick={() => setLightboxIndex((lightboxIndex - 1 + screenshots.length) % screenshots.length)}
              className="ghost absolute left-6 flex h-12 w-12 cursor-pointer items-center justify-center rounded-full border border-fg/15 bg-surface/80 text-text"
            >
              <ChevronLeft size={22} />
            </button>
          )}

          <img
            src={imageSrc(screenshots[lightboxIndex])}
            alt={t('Capture d’écran {n}', { n: lightboxIndex + 1 })}
            className="max-h-[84vh] max-w-[88vw] rounded-[18px] object-contain shadow-[0_30px_90px_rgba(0,0,0,.8)]"
          />

          {screenshots.length > 1 && (
            <button
              type="button"
              aria-label={t('Capture suivante')}
              onClick={() => setLightboxIndex((lightboxIndex + 1) % screenshots.length)}
              className="ghost absolute right-6 flex h-12 w-12 cursor-pointer items-center justify-center rounded-full border border-fg/15 bg-surface/80 text-text"
            >
              <ChevronRight size={22} />
            </button>
          )}

          <span className="absolute bottom-6 rounded-full bg-surface/80 px-4 py-1.5 text-sm font-medium text-soft">
            {lightboxIndex + 1} / {screenshots.length}
          </span>
        </div>
      )}
    </div>
  );
}
