import { useNavigate } from 'react-router-dom';
import { accountOwner, addPerson, MAX_PEOPLE } from '@shared/friend-links';
import type { FriendAccount } from '@shared/types';
import { personPath, useFriendLinks, useSetFriendLinks } from '../hooks';
import { AccountForm } from './FriendAccounts';
import { H2, MUTED, CARD } from './ProfileCard';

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
    if (owner) return `Ce compte est déjà associé à ${owner.name}.`;
    if (links.length >= MAX_PEOPLE) return `Tu as déjà ${MAX_PEOPLE} amis enregistrés : retire une fiche pour en ajouter une.`;
    let id = '';
    try {
      await save((cur) => {
        const added = addPerson(cur, name, a, new Date());
        id = added.id;
        return added.links;
      });
    } catch {
      return 'Impossible d’enregistrer cet ami. Réessaie.';
    }
    navigate(personPath(id));
    return null;
  };

  return (
    <section aria-label="Ajouter un ami" className={CARD}>
      <h2 className={H2}>Ajouter un ami</h2>
      <p className={MUTED}>Son nom et un premier compte : tu pourras associer ses autres comptes sur sa fiche.</p>
      <AccountForm withName submitLabel="Ajouter" onSubmit={add} onCancel={onCancel} />
    </section>
  );
}
