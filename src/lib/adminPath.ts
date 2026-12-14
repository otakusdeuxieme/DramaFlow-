/** Adresse de l’espace super administrateur, définie dans les variables d’environnement de l’hébergeur
 *  (VITE_ADMIN_PATH), jamais dans le dépôt. La vraie protection reste côté serveur : compte super admin obligatoire. */
const raw = (import.meta.env.VITE_ADMIN_PATH as string | undefined)?.trim().replace(/^\/+|\/+$/g, '');
export const ADMIN = `/${raw || 'admin'}`;
