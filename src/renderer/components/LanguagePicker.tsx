import { Languages } from 'lucide-react';
import { LANGUAGES, LANGUAGE_LABEL, LANGUAGE_NAMES, getLanguage } from '@shared/i18n';
import { chooseLanguage } from '../i18n';

/** « Language / Langue » : libellé lisible dans les deux langues, pour qu'on le trouve sans lire l'autre. */
export function LanguagePicker() {
  const current = getLanguage();
  return (
    <div className="flex items-center gap-3">
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-subtle">
        <Languages size={14} aria-hidden />
        {LANGUAGE_LABEL}
      </span>
      <div role="radiogroup" aria-label={LANGUAGE_LABEL} className="flex gap-1.5">
        {LANGUAGES.map((l) => (
          <button
            key={l}
            type="button"
            role="radio"
            aria-checked={current === l}
            lang={l}
            onClick={() => void chooseLanguage(l)}
            className={`h-8 cursor-pointer rounded-full px-3 text-xs font-semibold ${current === l ? 'bg-text text-on-light' : 'border border-fg/10 text-soft hover:bg-fg/10'}`}
          >
            {LANGUAGE_NAMES[l]}
          </button>
        ))}
      </div>
    </div>
  );
}
