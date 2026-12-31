# Bikepoints

Userscript Tampermonkey qui superpose des points d'intérêt, les cimetières (repères d'eau) et les magasins Lidl / E.Leclerc sur Komoot, pour la France métropolitaine et la Belgique.

Visualiseur uniquement : pas de calcul d'itinéraire, pas d'analyse GPX de trace.

## Installation

1. Installer [Tampermonkey](https://www.tampermonkey.net/).
2. Ouvrir [bikepoints.user.js](https://raw.githubusercontent.com/Lunkoe/bikepoints/main/bikepoints.user.js) et confirmer l'installation.
3. Ouvrir [komoot.fr](https://www.komoot.fr/) (`.com`, `.fr`, `.de`, `.nl`). Au premier lancement, cliquer sur **Charger Wikidata** dans le panneau.

Sur Chrome/Edge, Tampermonkey peut demander d'activer le mode développeur dans la page des extensions.

Les mises à jour du script sont gérées par Tampermonkey via `@updateURL` / `@downloadURL` dès que `@version` est incrémenté dans `src/header.js`.

## Ce qui est affiché

- **Points d'intérêt (27 catégories, Wikidata)** : UNESCO, Plus Beaux Villages (FR et Wallonie), Plus Beaux Détours, cols, panoramas, gorges, cascades, sources, grottes, caps/falaises, phares, lacs/étangs, parcs/réserves, plages, barrages, arbres remarquables, mégalithes, ruines/villages oubliés, lavoirs, moulins, châteaux, abbayes, cathédrales, ponts/viaducs, sites archéologiques, jardins, monuments.
- **Cimetières (`cemeteries-data.json`)** : désactivés par défaut, chargés au premier clic sur **Cimetières** et affichés à partir du zoom 8 dans une couche dédiée (`frpts-cem`), hors de la liste et de la barre de progression. Un clic ouvre une fiche minimale avec lien vers OSM.
- **Lidl & E.Leclerc (`stores-data.json`)** : désactivés par défaut, chargés au premier clic sur **Lidl/Leclerc** et affichés à partir du zoom 7 avec des icônes `<canvas>` (`L` bleu / `E` orange, compatibles avec les fonds raster sans `glyphs` comme OpenCycleMap). Les branches non alimentaires (Drive, Brico, Auto, etc.) et les fermetures connues sont filtrées. Bouton **Masquer** sur la fiche pour ignorer localement un magasin fermé non encore mis à jour dans OSM, et lien direct vers l'objet OSM.

## Utilisation

- **Zones** : multi-sélection libre des régions françaises, départements, provinces belges et de la Belgique. Sans sous-zone cochée dans une région, toute la région est incluse. Une zone unique applique un ombrage autour ; plusieurs zones appliquent une teinte douce.
- **Filtres** : 5 niveaux indépendants (`Mythique`, `Majeur`, `Notable`, `Méconnu`, `Local`), filtre d'altitude (`≥ 500` à `≥ 2 000 m`), statut (`À voir` / `Visités`), raccourcis (`Tout`, `Inédits`, `Nature`, `Patrimoine`). Les compteurs reflètent la sélection en cours et les catégories à `0` sont masquées.
- **Liste** : recherche texte (inclut `lidl`/`leclerc` quand le layer magasins est actif), filtre sur la vue courante (`Vue`), tris (`Importance`, `Altitude`, `Nom`, `Proximité`).
- **Suivi et export** : marquage `Visité` (sauvegardé en local, export/import JSON) et export GPX en waypoints des points affichés (cimetières omis au-delà de 2 000 pour éviter les fichiers trop lourds).
- **Raccourcis** : survol pour aperçu, clic ou `P` pour épingler la fiche, `Échap` pour fermer la fiche / le menu / le volet, glisser `⠿` pour déplacer, double-clic sur un en-tête pour replacer.

La touche `P` et les préfixes `frp` / `frpts-` / `__francePoiKomootMap` évitent tout conflit si `COTACOL0` est installé sur le même profil.

## Structure du dépôt

```text
.
├── bikepoints.user.js     # build distribué (généré, ne pas éditer à la main)
├── stores-data.json       # Lidl & E.Leclerc FR+BE (chargé à la demande)
├── cemeteries-data.json   # cimetières FR+BE (chargé à la demande, [lng, lat, ...])
├── build.mjs              # concatène src/*.js -> bikepoints.user.js
├── build-data.mjs         # régénère stores-data.json et cemeteries-data.json
└── src/
    ├── header.js          # en-tête Tampermonkey et @version
    ├── config.js          # URLs, catégories, requêtes SPARQL, paliers, presets
    ├── geo.js             # haversine, point-in-polygon, masque RFC 7946, helpers OSM
    ├── storage.js         # IndexedDB, visited, download
    ├── data.js            # chargement Wikidata / JSON lazy, frontières, facettes
    ├── map.js             # hook MapLibre, icônes canvas, couches, événements
<<<<<<< HEAD
    └── ui.js              # styles, barre, menu Zones, volet, fiche, actions
=======
    └── ui.js              # styles, barre, menu Zones, volet, fiche, actions
>>>>>>> 748207b833028eb12ee0fa1d72d15c2fbe1a1819
