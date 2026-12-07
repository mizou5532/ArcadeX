import { useNavigate } from 'react-router-dom';
import { accountOwner, addPerson, MAX_PEOPLE } from '@shared/friend-links';
import type { FriendAccount } from '@shared/types';
import { personPath, useFriendLinks, useSetFriendLinks } from '../hooks';
import { AccountForm } from './FriendAccounts';
import { H2, MUTED, CARD } from './ProfileCard';
import { t } from '@shared/i18n';

/**
 * « Ajouter un ami » (spec 2026-12-06-amis-multiplateformes §5.2) : un nom et un premier compte hors Steam
 * créent sa fiche, qui s'ouvre aussitôt pour associer ses autres comptes.
 */
export function AddFriendForm({ onCancel }: { onCancel: () => void }) {
  const { data } = useFriendLinks();
  const save = useSetFriendLinks();
  const navigate = useNavigate();

  const add = async (a: FriendAccount, name: string): Promise<string | null> => {
    const links = data ?? [];
    const owner = accountOwner(links, a);
    if (owner) return t('Ce compte est déjà associé à {name}.', { name: owner.name });
    if (links.length >= MAX_PEOPLE) return t('Tu as déjà {MAX_PEOPLE} amis enregistrés : retire une fiche pour en ajouter une.', { MAX_PEOPLE });
    let id = '';
    try {
      await save((cur) => {
        const added = addPerson(cur, name, a, new Date());
        id = added.id;
        return added.links;
      });
    } catch {
      return t('Impossible d’enregistrer cet ami. Réessaie.');
    }
    navigate(personPath(id));
    return null;
  };

  return (
    <section aria-label={t('Ajouter un ami')} className={CARD}>
      <h2 className={H2}>{t('Ajouter un ami')}</h2>
      <p className={MUTED}>{t('Son nom et un premier compte : tu pourras associer ses autres comptes sur sa fiche.')}</p>
      <AccountForm withName submitLabel={t('Ajouter')} onSubmit={add} onCancel={onCancel} />
    </section>
  );
}
