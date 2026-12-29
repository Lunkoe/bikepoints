# Bikepoints

Visualiseur automnal des points remarquables, lieux inédits, cimetières (repères d'eau) et magasins **Lidl / E.Leclerc** de **France** et de **Belgique** directement sur la carte **Komoot**.

## Installation

1. Installer l'extension **[Tampermonkey](https://www.tampermonkey.net/)** dans votre navigateur (Firefox, Chrome, Edge…).
2. Cliquer sur le lien d'installation :

   **[➡️ Installer Bikepoints](https://raw.githubusercontent.com/Lunkoe/bikepoints/main/bikepoints.user.js)**

3. Valider dans la fenêtre Tampermonkey (**Installer**).
4. Ouvrir [Komoot](https://www.komoot.fr/) — la barre **Bikepoints** apparaît en haut à gauche.

> Sur Chrome/Edge, si Tampermonkey vous le demande, activez le **Mode développeur** dans les paramètres des extensions du navigateur.

## Fonctionnalités

- **Points remarquables (FR + BE)** : 27 catégories Wikidata (UNESCO, Plus Beaux Villages de France et de Wallonie, Plus Beaux Détours, panoramas, cols, gorges, cascades, sources, arbres remarquables, mégalithes, ruines, lavoirs, moulins, châteaux, abbayes, cathédrales, phares, grottes, lacs, réserves naturelles, plages, barrages, ponts, monuments…).
- **Hiérarchie à 5 niveaux** : sélection exacte par niveau (`★★★ Mythique`, `★★ Majeur`, `★ Notable`, `Méconnu`, `Local`) et filtre d'altitude (`≥ 500 m` à `≥ 2 000 m`).
- **Multi-sélection géographique** : choisissez librement une ou plusieurs régions françaises, départements ou provinces belges (ombrage focus sur 1 zone, teinte douce sur plusieurs).
- **Ravitaillement en 1 clic** :
  - **Cimetières** (points d'eau, chargés automatiquement depuis Wikidata par zone).
  - **Lidl & E.Leclerc** alimentaires (icônes carrées dédiées, préchargés depuis `stores-data.js`).
- **Suivi & export** : marquer les lieux visités (progression par zone), sauvegarde/import JSON des visités, export GPX (waypoints).
- **Compatible tous fonds de carte** (vectoriels et raster comme *OpenCycleMap*).

## Raccourcis

- **Survol** : aperçu de la fiche du point.
- **Clic** ou touche **`P`** : fixer la fiche.
- **Touche `Échap`** : fermer la fiche ou le volet.
- **Glisser `⠿` / double-clic sur un en-tête** : déplacer / replacer une fenêtre.

## Mises à jour

- **Script** : automatiques via Tampermonkey à chaque changement de `@version`.
- **Magasins (`stores-data.js`)** : régénérable localement avec Node.js 18+ via `node build-stores.mjs`.

## Sources & licences

- Points d'intérêt et cimetières : **[Wikidata](https://www.wikidata.org/)** (CC0)
- Magasins Lidl / E.Leclerc : **© contributeurs [OpenStreetMap](https://www.openstreetmap.org/copyright)** (ODbL)
- Contours administratifs : IGN (`france-geojson`), **[geoBoundaries](https://www.geoboundaries.org/)** (BEL/ADM0, CC BY 4.0) et ODWB (provinces belges)
