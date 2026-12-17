# Battle M-N-J

Petit jeu de labyrinthe pour 3 joueurs (Mathor, Nohack, Julkan) : ramasser les chocolats en évitant
les 2 fantômes et leurs tétines. Première touche : l'avatar devient « bébé ».
Deuxième touche : fin de partie, score enregistré dans Firestore, affichage du top 10.

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html`, `style.css` | Page et écrans |
| `js/main.js` | Choix du joueur, contrôles, enregistrement du score, top 10 |
| `js/game.js` | Logique du jeu (labyrinthe, fantômes, tétines), sans dessin |
| `js/renderer3d.js` | Rendu 3D (Three.js chargé depuis un CDN) : caméra qui suit le joueur, mini-carte |
| `js/sounds.js` | Sons synthétisés (Web Audio, aucun fichier) ; bouton 🔊 ou touche M pour couper |
| `js/scores.js` | Lecture / écriture Firestore (collection `scores`) |
| `js/firebase-config.js` | Configuration Firebase **à compléter** |
| `firestore.rules` | Règles de sécurité à coller dans la console Firebase |
| `avatars/` | Avatars des joueurs |

## Mise en route

### 1. Configuration Firebase
1. Console Firebase → ⚙ *Paramètres du projet* → *Général* → *Vos applications* → icône **`</>`** (Web).
2. Donner un nom (ex. `choco-labyrinthe`), **sans** cocher Firebase Hosting → *Enregistrer l'application*.
3. Copier les valeurs de `firebaseConfig` dans `js/firebase-config.js`.

### 2. Règles Firestore
Console Firebase → *Firestore Database* → onglet *Règles* → remplacer le contenu par celui de
`firestore.rules` → *Publier*.

Les règles autorisent la lecture et l'ajout d'un score (joueur M/N/J, score entier 0–100 000,
date serveur), et interdisent la modification et la suppression.

### 3. Avatars
Déposer dans `avatars/` des PNG carrés (idéalement 256×256, fond transparent) :

| Fichier | Utilisé pour | S'il manque |
|---|---|---|
| `M.png`, `N.png`, `J.png` | Écran de choix du joueur | Initiale dans un rond de couleur |
| `M2.png`, `N2.png`, `J2.png` | Pendant la partie (gros plan du visage) : le joueur et les fantômes des deux autres | Image de l'écran de départ, sinon l'initiale ; pour un fantôme, l'aspect « drap » classique |
| `M2BB.png`, `N2BB.png`, `J2BB.png` | Version bébé, après la première touche | Bonnet et tétine ajoutés sur l'avatar de la partie |

Les noms affichés et les couleurs se changent dans `PLAYERS` (début de `js/main.js`).
Les identifiants `M`, `N`, `J` doivent rester alignés avec `firestore.rules`.

### 4. Test en local
Les modules JavaScript ne fonctionnent pas en ouvrant le fichier directement : il faut un petit serveur.

```powershell
python -m http.server 8765
```

puis ouvrir http://localhost:8765.

### 5. Publication sur GitHub Pages
1. Créer un dépôt GitHub (ex. `battle-mnj`) et y pousser ce dossier.
2. *Settings* → *Pages* → *Source* : *Deploy from a branch*, branche `main`, dossier `/ (root)`.
3. Le jeu est servi à `https://<compte>.github.io/battle-mnj/`.

## Règles du jeu
- Chocolat : 10 points.
- Labyrinthe vidé : bonus de 200 × niveau, puis niveau suivant (fantômes plus rapides et tirant plus souvent).
- Les fantômes tirent une tétine quand ils vous voient dans la même ligne ou colonne.
- Après la première touche : 2,5 secondes d'invincibilité et retour des fantômes à leur point de départ.
