/** Genres proposés dans l’admin (on peut aussi en créer d’autres). Les libellés sont traduits par le dictionnaire. */
export const GENRES = [
  'Vengeance', 'Retour de la légende', 'Romance', 'PDG milliardaire', 'Mariage arrangé', 'Identité cachée',
  'Trahison', 'Drame familial', 'Seconde chance', 'Amour interdit', 'Action', 'Aventure', 'Fantastique',
  'Loup-garou', 'Vampire', 'Horreur', 'Thriller', 'Mystère', 'Comédie', 'Historique', 'Adulte (+18)',
  // Films et vidéos one shot
  'Humour', 'Éducatif', 'Documentaire', 'Musique', 'Sport', 'Cuisine', 'Lifestyle',
];

export const genreUrl = (g: string) => `/genre/${encodeURIComponent(g)}`;
