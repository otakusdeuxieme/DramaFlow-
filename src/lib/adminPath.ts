/** Adresse de l’espace super administrateur, définie dans les variables d’environnement de l’hébergeur
 *  (VITE_ADMIN_PATH), jamais dans le dépôt. La vraie protection reste côté serveur : compte super admin obligatoire. */
const raw = (import.meta.env.VITE_ADMIN_PATH as string | undefined)?.trim().replace(/^\/+|\/+$/g, '');
export const ADMIN = `/${raw || 'admin'}`;

/** Version embarquée dans l’application Android : aucun espace admin à l’intérieur. */
export const APP_BUILD = import.meta.env.VITE_APP_BUILD === 'android';
export const HAS_ADMIN = !APP_BUILD;
